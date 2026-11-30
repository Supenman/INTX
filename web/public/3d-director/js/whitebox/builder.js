// 单张图 + 深度图 → 白模（纯计算，无 DOM / THREE 依赖，可在 Node 中测试）
// 流程：反投影点云 → 法线 → RANSAC 地面(标定相机高度/俯仰) → 曼哈顿对齐 → 地面/墙/天花板平面 → 物体(连通域→高度平台→盒体/圆柱) → 深度起伏壳
const DEG = Math.PI / 180;
export const DEFAULTS = { kind: 'indoor', fovH: 70, camHeight: 0, gridW: 192, manhattan: true, relief: true, objects: true, minObjCells: 14, maxDepth: 0 };

// ---------- 小工具 ----------
function percentile(arr, p) { if (!arr.length) return 0; const a = Float32Array.from(arr).sort(); return a[Math.min(a.length - 1, Math.max(0, Math.floor(p * (a.length - 1))))]; }
function rotY(a) { const c = Math.cos(a), s = Math.sin(a); return [c, 0, s, 0, 1, 0, -s, 0, c]; }
function mulMat(A, B) { const R = new Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) R[i * 3 + j] = A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j]; return R; }
function mulVec(M, x, y, z) { return [M[0] * x + M[1] * y + M[2] * z, M[3] * x + M[4] * y + M[5] * z, M[6] * x + M[7] * y + M[8] * z]; }
function rodrigues(from, to) { // from,to 单位向量 -> 旋转矩阵（from→to）
  const [ax, ay, az] = [from[1] * to[2] - from[2] * to[1], from[2] * to[0] - from[0] * to[2], from[0] * to[1] - from[1] * to[0]];
  const s = Math.hypot(ax, ay, az), c = from[0] * to[0] + from[1] * to[1] + from[2] * to[2];
  if (s < 1e-8) return c > 0 ? [1, 0, 0, 0, 1, 0, 0, 0, 1] : [1, 0, 0, 0, -1, 0, 0, 0, -1];
  const x = ax / s, y = ay / s, z = az / s, t = 1 - c;
  return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
}
function planeFit(pts) { // pts: [[x,y,z,w]] -> {n:[3], c, mean}
  let sw = 0, mx = 0, my = 0, mz = 0; for (const p of pts) { const w = p[3] ?? 1; sw += w; mx += p[0] * w; my += p[1] * w; mz += p[2] * w; } mx /= sw; my /= sw; mz /= sw;
  let xx = 0, xy = 0, xz = 0, yy = 0, yz = 0, zz = 0;
  for (const p of pts) { const w = p[3] ?? 1, x = p[0] - mx, y = p[1] - my, z = p[2] - mz; xx += w * x * x; xy += w * x * y; xz += w * x * z; yy += w * y * y; yz += w * y * z; zz += w * z * z; }
  const n = smallestEigenvector([xx, xy, xz, xy, yy, yz, xz, yz, zz]);
  return { n, c: n[0] * mx + n[1] * my + n[2] * mz, mean: [mx, my, mz] };
}
function smallestEigenvector(A) { // Jacobi
  let a = A.slice(), v = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  for (let it = 0; it < 30; it++) {
    let p = 0, q = 1, m = Math.abs(a[1]); if (Math.abs(a[2]) > m) { p = 0; q = 2; m = Math.abs(a[2]); } if (Math.abs(a[5]) > m) { p = 1; q = 2; m = Math.abs(a[5]); }
    if (m < 1e-12) break;
    const th = (a[q * 3 + q] - a[p * 3 + p]) / (2 * a[p * 3 + q]); const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)); const c = 1 / Math.sqrt(t * t + 1), s = t * c;
    for (let k = 0; k < 3; k++) { const akp = a[k * 3 + p], akq = a[k * 3 + q]; a[k * 3 + p] = c * akp - s * akq; a[k * 3 + q] = s * akp + c * akq; }
    for (let k = 0; k < 3; k++) { const apk = a[p * 3 + k], aqk = a[q * 3 + k]; a[p * 3 + k] = c * apk - s * aqk; a[q * 3 + k] = s * apk + c * aqk; }
    for (let k = 0; k < 3; k++) { const vkp = v[k * 3 + p], vkq = v[k * 3 + q]; v[k * 3 + p] = c * vkp - s * vkq; v[k * 3 + q] = s * vkp + c * vkq; }
  }
  let mi = 0; for (let i = 1; i < 3; i++) if (a[i * 3 + i] < a[mi * 3 + mi]) mi = i;
  return [v[mi], v[3 + mi], v[6 + mi]];
}
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

// ---------- 主函数 ----------
export function buildWhitebox(input, opt = {}) {
  const o = { ...DEFAULTS, ...opt }; const indoor = o.kind === 'indoor';
  const { depth, w, h } = input; const rand = rng(12345);
  // 1) 网格化 + 深度预处理
  const gw = Math.min(o.gridW, w), gh = Math.max(8, Math.round(gw * h / w)); const N = gw * gh;
  const D = new Float32Array(N); const sx = w / gw, sy = h / gh;
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
    let s = 0, c = 0; const x0 = Math.floor(i * sx), x1 = Math.max(x0 + 1, Math.floor((i + 1) * sx)), y0 = Math.floor(j * sy), y1 = Math.max(y0 + 1, Math.floor((j + 1) * sy));
    for (let y = y0; y < y1 && y < h; y++) for (let x = x0; x < x1 && x < w; x++) { s += depth[y * w + x]; c++; }
    D[j * gw + i] = s / Math.max(1, c);
  }
  if (!input.metric) { // 相对深度（视差）→ 近似深度
    const arr = Array.from(D); const lo = percentile(arr, 0.02), hi = percentile(arr, 0.98);
    const near = indoor ? 1.2 : 4, far = indoor ? 12 : 60;
    for (let i = 0; i < N; i++) { const t = Math.min(1, Math.max(0, (D[i] - lo) / Math.max(1e-6, hi - lo))); D[i] = 1 / (t * (1 / near - 1 / far) + 1 / far); }
  }
  const dmax = (o.maxDepth || input.maxDepth || 0); const skyCut = dmax > 0 ? dmax * 0.93 : Infinity;
  const valid = new Uint8Array(N); for (let i = 0; i < N; i++) valid[i] = D[i] > 0.05 && D[i] < skyCut ? 1 : 0;
  let skyCells = 0;
  if (input.rgb && !indoor) { // 颜色 + 深度 + 与顶边连通 的天空掩码
    const rgb = input.rgb; const cand = new Uint8Array(N);
    for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
      let r = 0, g = 0, b = 0, c = 0; const x0 = Math.floor(i * sx), x1 = Math.max(x0 + 1, Math.floor((i + 1) * sx)), y0 = Math.floor(j * sy), y1 = Math.max(y0 + 1, Math.floor((j + 1) * sy));
      for (let y = y0; y < y1 && y < h; y++) for (let x = x0; x < x1 && x < w; x++) { const q = (y * w + x) * 3; r += rgb[q]; g += rgb[q + 1]; b += rgb[q + 2]; c++; }
      r /= 255 * c; g /= 255 * c; b /= 255 * c; const v = Math.max(r, g, b), sat = v > 0 ? (v - Math.min(r, g, b)) / v : 0; const k = j * gw + i;
      const blue = b > r + 0.05 && b >= g - 0.03 && v > 0.42; const white = v > 0.78 && sat < 0.22;
      cand[k] = (blue || white) && (dmax ? D[k] > 0.3 * dmax : true) ? 1 : 0;
    }
    const st = []; const mark = new Uint8Array(N);
    for (let i = 0; i < gw; i++) if (cand[i]) { st.push(i); mark[i] = 1; }
    while (st.length) { const k = st.pop(); const i = k % gw, j = (k / gw) | 0; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const ni = i + di, nj = j + dj; if (ni < 0 || nj < 0 || ni >= gw || nj >= gh) continue; const kk = nj * gw + ni; if (cand[kk] && !mark[kk]) { mark[kk] = 1; st.push(kk); } } }
    for (let k = 0; k < N; k++) if (mark[k]) { valid[k] = 0; skyCells++; }
    // 仍然很远的顶部区域也视作天空
    if (dmax) for (let k = 0; k < N; k++) if (D[k] > 0.8 * dmax) valid[k] = 0;
  }
  // 2) 反投影（相机系：x 右, y 上, 看向 -z）
  const f = (gw / 2) / Math.tan(o.fovH * DEG / 2), cx = gw / 2, cy = gh / 2;
  const P = new Float32Array(N * 3);
  const setP = (sc = 1) => { for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) { const k = j * gw + i, d = D[k] * sc; P[k * 3] = ((i + 0.5 - cx) / f) * d; P[k * 3 + 1] = -((j + 0.5 - cy) / f) * d; P[k * 3 + 2] = -d; } };
  setP();
  // 3) 法线（视差二阶差分判平面连续）
  const Nrm = new Float32Array(N * 3); const nValid = new Uint8Array(N); const S = 2;
  const inv = (k) => 1 / D[k];
  for (let j = S; j < gh - S; j++) for (let i = S; i < gw - S; i++) {
    const k = j * gw + i; if (!valid[k]) continue; const kl = k - S, kr = k + S, ku = k - S * gw, kd = k + S * gw;
    if (!valid[kl] || !valid[kr] || !valid[ku] || !valid[kd]) continue;
    const ik = inv(k); const th = 0.035 + 0.0; if (Math.abs(inv(kl) + inv(kr) - 2 * ik) > th * ik * 2 || Math.abs(inv(ku) + inv(kd) - 2 * ik) > th * ik * 2) continue;
    const tx = P[kr * 3] - P[kl * 3], ty = P[kr * 3 + 1] - P[kl * 3 + 1], tz = P[kr * 3 + 2] - P[kl * 3 + 2];
    const ux = P[kd * 3] - P[ku * 3], uy = P[kd * 3 + 1] - P[ku * 3 + 1], uz = P[kd * 3 + 2] - P[ku * 3 + 2];
    let nx = ty * uz - tz * uy, ny = tz * ux - tx * uz, nz = tx * uy - ty * ux; const l = Math.hypot(nx, ny, nz); if (l < 1e-9) continue; nx /= l; ny /= l; nz /= l;
    if (nx * P[k * 3] + ny * P[k * 3 + 1] + nz * P[k * 3 + 2] > 0) { nx = -nx; ny = -ny; nz = -nz; }
    Nrm[k * 3] = nx; Nrm[k * 3 + 1] = ny; Nrm[k * 3 + 2] = nz; nValid[k] = 1;
  }
  // 4) 地面 RANSAC
  const cand = []; for (let j = Math.floor(gh * 0.3); j < gh; j++) for (let i = 0; i < gw; i++) { const k = j * gw + i; if (nValid[k] && Nrm[k * 3 + 1] > 0.6) cand.push(k); }
  let floor = null; const stats = { valid: valid.reduce((a, b) => a + b, 0), floorCand: cand.length };
  if (cand.length > 60) {
    let best = null;
    for (let it = 0; it < 500; it++) {
      const a = cand[(rand() * cand.length) | 0], b = cand[(rand() * cand.length) | 0], c = cand[(rand() * cand.length) | 0]; if (a === b || b === c || a === c) continue;
      const v1 = [P[b * 3] - P[a * 3], P[b * 3 + 1] - P[a * 3 + 1], P[b * 3 + 2] - P[a * 3 + 2]], v2 = [P[c * 3] - P[a * 3], P[c * 3 + 1] - P[a * 3 + 1], P[c * 3 + 2] - P[a * 3 + 2]];
      let n = [v1[1] * v2[2] - v1[2] * v2[1], v1[2] * v2[0] - v1[0] * v2[2], v1[0] * v2[1] - v1[1] * v2[0]]; const l = Math.hypot(...n); if (l < 1e-9) continue; n = n.map((x) => x / l); if (n[1] < 0) n = n.map((x) => -x); if (n[1] < 0.7) continue;
      const cc = n[0] * P[a * 3] + n[1] * P[a * 3 + 1] + n[2] * P[a * 3 + 2]; let score = 0;
      for (const k of cand) { const d = Math.abs(n[0] * P[k * 3] + n[1] * P[k * 3 + 1] + n[2] * P[k * 3 + 2] - cc); if (d < 0.03 * D[k] + 0.03) score += D[k] * D[k]; }
      if (!best || score > best.score) best = { n, c: cc, score };
    }
    if (best) {
      let pl = best; for (let r = 0; r < 3; r++) { // 精修
        const pts = []; for (const k of cand) { const d = Math.abs(pl.n[0] * P[k * 3] + pl.n[1] * P[k * 3 + 1] + pl.n[2] * P[k * 3 + 2] - pl.c); if (d < 0.03 * D[k] + 0.03) pts.push([P[k * 3], P[k * 3 + 1], P[k * 3 + 2], D[k] * D[k]]); }
        if (pts.length < 30) break; const fp = planeFit(pts); if (fp.n[1] < 0) { fp.n = fp.n.map((x) => -x); fp.c = -fp.c; } pl = { n: fp.n, c: fp.c, score: pts.length };
      }
      if (pl.c < -0.05) { floor = pl; stats.floorInliers = pl.score; }
    }
  }
  let n_f = floor ? floor.n : [0, 1, 0]; let hEst = floor ? -floor.c : (indoor ? 1.5 : 1.7);
  stats.floorFound = !!floor; stats.hEst = hEst; stats.pitchDeg = Math.acos(Math.min(1, n_f[1])) / DEG;
  // 相机高度归一（缩放整个场景）
  const camH = o.camHeight > 0 ? o.camHeight : (indoor ? 1.4 : 1.6);
  const scale = camH / Math.max(0.2, hEst); stats.scale = scale; stats.camHeight = camH;
  setP(scale); for (let k = 0; k < N; k++) D[k] *= scale;
  // 5) 对齐到世界（地面 y=0）
  const R1 = rodrigues(n_f, [0, 1, 0]);
  const W = new Float32Array(N * 3), NW = new Float32Array(N * 3);
  for (let k = 0; k < N; k++) {
    const p = mulVec(R1, P[k * 3], P[k * 3 + 1], P[k * 3 + 2]); W[k * 3] = p[0]; W[k * 3 + 1] = p[1] + camH; W[k * 3 + 2] = p[2];
    if (nValid[k]) { const n = mulVec(R1, Nrm[k * 3], Nrm[k * 3 + 1], Nrm[k * 3 + 2]); NW[k * 3] = n[0]; NW[k * 3 + 1] = n[1]; NW[k * 3 + 2] = n[2]; }
  }
  let Rw = R1;
  if (o.manhattan) { // 曼哈顿偏航
    let C = 0, Sn = 0, cnt = 0; for (let k = 0; k < N; k++) { if (!nValid[k] || Math.abs(NW[k * 3 + 1]) > 0.3) continue; const th = Math.atan2(NW[k * 3 + 2], NW[k * 3]); const wt = D[k] * D[k]; C += wt * Math.cos(4 * th); Sn += wt * Math.sin(4 * th); cnt++; }
    if (cnt > 40) { const phi = Math.atan2(Sn, C) / 4; const R2 = rotY(phi); stats.yawDeg = phi / DEG;
      for (let k = 0; k < N; k++) { const p = mulVec(R2, W[k * 3], W[k * 3 + 1] - camH, W[k * 3 + 2]); W[k * 3] = p[0]; W[k * 3 + 1] = p[1] + camH; W[k * 3 + 2] = p[2]; if (nValid[k]) { const n = mulVec(R2, NW[k * 3], NW[k * 3 + 1], NW[k * 3 + 2]); NW[k * 3] = n[0]; NW[k * 3 + 1] = n[1]; NW[k * 3 + 2] = n[2]; } }
      Rw = mulMat(R2, R1); }
  }
  // 6) 点分类
  const CL = new Uint8Array(N); // 0 未分类/物体 1 地面 2 天花板 3 墙(候选)
  const dist = (k) => Math.hypot(W[k * 3], W[k * 3 + 2]);
  const ceilVals = [];
  for (let k = 0; k < N; k++) { if (!valid[k]) continue; if (nValid[k] && NW[k * 3 + 1] < -0.7 && W[k * 3 + 1] > 1.5) ceilVals.push(W[k * 3 + 1]); }
  let ceilH = 0; if (indoor && ceilVals.length > stats.valid * 0.012) ceilH = percentile(ceilVals, 0.5);
  stats.ceilH = ceilH;
  const wallPts = [[], [], [], []]; // 按轴向 0:+x 1:+z 2:-x 3:-z（法线方向）
  const axisOf = new Int8Array(N).fill(-1); const offs = new Float32Array(N);
  for (let k = 0; k < N; k++) {
    if (!valid[k]) continue; const y = W[k * 3 + 1], d = dist(k);
    if (y < 0.07 + 0.01 * d || (nValid[k] && NW[k * 3 + 1] > 0.8 && Math.abs(y) < 0.1 + 0.03 * d)) { CL[k] = 1; continue; }
    if (ceilH && nValid[k] && NW[k * 3 + 1] < -0.7 && Math.abs(y - ceilH) < 0.25 + 0.02 * d) { CL[k] = 2; continue; }
    if (nValid[k] && Math.abs(NW[k * 3 + 1]) < 0.4) {
      const th = Math.atan2(NW[k * 3 + 2], NW[k * 3]); let a = Math.round(th / (Math.PI / 2)); const dev = Math.abs(th - a * Math.PI / 2); a = ((a % 4) + 4) % 4;
      if (dev < 0.5) { axisOf[k] = a; const ax = Math.cos(a * Math.PI / 2), az = Math.sin(a * Math.PI / 2); offs[k] = W[k * 3] * ax + W[k * 3 + 2] * az; wallPts[a].push(k); CL[k] = 3; }
    }
  }
  // 7) 墙：每个轴向做加权直方图找峰，再用最小二乘拟合竖直平面（允许略微偏航），并重新收集内点
  const walls = []; const bw = indoor ? 0.18 : 0.6; let totalW = 0; for (let k = 0; k < N; k++) if (valid[k]) totalW += D[k] * D[k];
  const isHoriz = (k) => nValid[k] && Math.abs(NW[k * 3 + 1]) < 0.45;
  const taken = new Uint8Array(N);
  for (let a = 0; a < 4; a++) {
    const idxs = wallPts[a]; if (idxs.length < 30) continue;
    let lo = Infinity, hi = -Infinity; for (const k of idxs) { lo = Math.min(lo, offs[k]); hi = Math.max(hi, offs[k]); }
    const nb = Math.max(3, Math.ceil((hi - lo) / bw) + 1); const hist = new Float32Array(nb);
    for (const k of idxs) hist[Math.min(nb - 1, Math.floor((offs[k] - lo) / bw))] += D[k] * D[k];
    const sm = new Float32Array(nb); for (let i = 0; i < nb; i++) sm[i] = (hist[Math.max(0, i - 1)] + 2 * hist[i] + hist[Math.min(nb - 1, i + 1)]) / 4;
    for (let rep = 0; rep < 8; rep++) {
      let bi = -1, bv = 0; for (let i = 0; i < nb; i++) if (sm[i] > bv) { bv = sm[i]; bi = i; }
      if (bi < 0 || bv < totalW * (indoor ? 0.012 : 0.006)) break;
      const center = lo + (bi + 0.5) * bw; for (let i = Math.max(0, bi - 2); i <= Math.min(nb - 1, bi + 2); i++) sm[i] = 0;
      let ins = idxs.filter((k) => !taken[k] && Math.abs(offs[k] - center) < bw * 1.6 + 0.02 * dist(k)); if (ins.length < 25) continue;
      // 拟合竖直平面（XZ 内线性拟合）
      let n = [Math.cos(a * Math.PI / 2), Math.sin(a * Math.PI / 2)], sOff = center;
      for (let it = 0; it < 3; it++) {
        let sw = 0, mx = 0, mz = 0; for (const k of ins) { const wgt = D[k] * D[k]; sw += wgt; mx += wgt * W[k * 3]; mz += wgt * W[k * 3 + 2]; } mx /= sw; mz /= sw;
        let cxx = 0, cxz = 0, czz = 0; for (const k of ins) { const wgt = D[k] * D[k], x = W[k * 3] - mx, z = W[k * 3 + 2] - mz; cxx += wgt * x * x; cxz += wgt * x * z; czz += wgt * z * z; }
        const ang = 0.5 * Math.atan2(2 * cxz, cxx - czz); let tx = Math.cos(ang), tz = Math.sin(ang); let nx = -tz, nz = tx; if (nx * n[0] + nz * n[1] < 0) { nx = -nx; nz = -nz; }
        if (Math.acos(Math.min(1, nx * Math.cos(a * Math.PI / 2) + nz * Math.sin(a * Math.PI / 2))) < 0.2) { n = [nx, nz]; } sOff = n[0] * mx + n[1] * mz;
        // 重新收集内点
        const tol = (indoor ? 0.22 : 0.45) + 0.02 * 1; const re = [];
        for (let k = 0; k < N; k++) { if (!valid[k] || taken[k] || !isHoriz(k) || CL[k] === 1 || CL[k] === 2) continue; const hn = Math.hypot(NW[k * 3], NW[k * 3 + 2]); if (hn < 1e-3) continue;
          if ((NW[k * 3] * n[0] + NW[k * 3 + 2] * n[1]) / hn < 0.87) continue; const dd = Math.abs(W[k * 3] * n[0] + W[k * 3 + 2] * n[1] - sOff); if (dd < tol + 0.022 * dist(k)) re.push(k); }
        if (re.length >= 25) ins = re;
      }
      const tvec = [-n[1], n[0]]; const ys = ins.map((k) => W[k * 3 + 1]); const ts = ins.map((k) => W[k * 3] * tvec[0] + W[k * 3 + 2] * tvec[1]);
      const y2 = percentile(ys, 0.03), y98 = percentile(ys, 0.97); const span = y98 - Math.max(0, y2); if (span < (indoor ? 1.0 : 1.8)) continue;
      const t0 = percentile(ts, 0.02), t1 = percentile(ts, 0.98); if (t1 - t0 < 0.8) continue;
      let sw = 0; for (const k of ins) sw += D[k] * D[k]; if (sw < totalW * (indoor ? 0.01 : 0.005)) continue;
      for (const k of ins) taken[k] = 1;
      walls.push({ n, s: sOff, tv: tvec, t0, t1, y0: 0, y1: ceilH && y98 > ceilH - 0.8 ? ceilH : y98, count: ins.length, weight: sw, ids: ins });
    }
  }
  // 墙角吸附：与非平行的墙求交，端点靠近交线则延伸到交线
  for (const A of walls) for (const B of walls) {
    if (A === B) continue; const det = A.n[0] * B.n[1] - A.n[1] * B.n[0]; if (Math.abs(det) < 0.35) continue;
    const px = (A.s * B.n[1] - B.s * A.n[1]) / det, pz = (A.n[0] * B.s - B.n[0] * A.s) / det;
    const tA = px * A.tv[0] + pz * A.tv[1], tB = px * B.tv[0] + pz * B.tv[1]; const tolr = indoor ? 0.9 : 4.0;
    if (tB < Math.min(B.t0, B.t1) - tolr || tB > Math.max(B.t0, B.t1) + tolr) continue;
    const gap0 = Math.abs(tA - A.t0), gap1 = Math.abs(tA - A.t1); if (gap0 < tolr && gap0 <= gap1) A.t0 = tA; else if (gap1 < tolr) A.t1 = tA;
  }
  const wallMask = new Uint8Array(N); for (const wl of walls) for (const k of wl.ids) wallMask[k] = 1;
  for (let k = 0; k < N; k++) if (CL[k] === 3 && !wallMask[k]) CL[k] = 0; for (let k = 0; k < N; k++) if (wallMask[k]) CL[k] = 3;
  // 8) 物体
  const prims = [];
  if (o.objects) {
    const objMask = new Uint8Array(N); let objCount = 0;
    for (let k = 0; k < N; k++) if (valid[k] && CL[k] === 0 && W[k * 3 + 1] > 0.12) { objMask[k] = 1; objCount++; }
    stats.objCells = objCount;
    const comp = new Int32Array(N).fill(-1); const comps = [];
    for (let k0 = 0; k0 < N; k0++) {
      if (!objMask[k0] || comp[k0] >= 0) continue; const id = comps.length, stack = [k0], cells = []; comp[k0] = id;
      while (stack.length) {
        const k = stack.pop(); cells.push(k); const i = k % gw, j = (k / gw) | 0;
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const ni = i + di, nj = j + dj; if (ni < 0 || nj < 0 || ni >= gw || nj >= gh) continue; const kk = nj * gw + ni; if (!objMask[kk] || comp[kk] >= 0) continue;
          const ra = Math.abs(D[k] - D[kk]) / Math.min(D[k], D[kk]); if (ra > 0.07 + (dj !== 0 ? 0.03 : 0)) continue; comp[kk] = id; stack.push(kk);
        }
      }
      comps.push(cells);
    }
    stats.comps = comps.length;
    for (const cells of comps) {
      if (cells.length < o.minObjCells) continue;
      const med = percentile(cells.map(dist), 0.5);
      const cs = Math.min(indoor ? 0.35 : 1.0, Math.max(0.1, 0.022 * med + 0.04));
      const sub = footprintPrims(cells, W, D, cs, walls, indoor, dist);
      for (const pr of sub) prims.push(pr);
    }
    // 过滤：太小的去掉；被更大盒体完全包含的去掉
    const minSize = o.minSize ?? (indoor ? 0.22 : 0.9);
    const keep = prims.filter((p) => { const dim = p.type === 'cyl' ? Math.max(p.r * 2, p.h) : Math.max(...p.s); return dim >= minSize; });
    const fp = (p) => p.type === 'cyl' ? { x0: p.c[0] - p.r, x1: p.c[0] + p.r, z0: p.c[2] - p.r, z1: p.c[2] + p.r, top: p.c[1] + p.h / 2 } : (() => { const hx = (Math.abs(Math.cos(p.ry)) * p.s[0] + Math.abs(Math.sin(p.ry)) * p.s[2]) / 2, hz = (Math.abs(Math.sin(p.ry)) * p.s[0] + Math.abs(Math.cos(p.ry)) * p.s[2]) / 2; return { x0: p.c[0] - hx, x1: p.c[0] + hx, z0: p.c[2] - hz, z1: p.c[2] + hz, top: p.c[1] + p.s[1] / 2 }; })();
    const rects = keep.map(fp); const dead = new Set();
    for (let i = 0; i < keep.length; i++) for (let j = 0; j < keep.length; j++) {
      if (i === j || dead.has(j) || dead.has(i)) continue; const a = rects[i], b = rects[j]; const m = 0.08;
      if (b.x0 >= a.x0 - m && b.x1 <= a.x1 + m && b.z0 >= a.z0 - m && b.z1 <= a.z1 + m && b.top <= a.top + 0.1 && (a.x1 - a.x0) * (a.z1 - a.z0) > (b.x1 - b.x0) * (b.z1 - b.z0) * 1.05) dead.add(j);
    }
    prims.length = 0; keep.forEach((p, i) => { if (!dead.has(i)) prims.push(p); });
  }
  // 9) 地面/天花板/墙 基本体
  const extX = [Infinity, -Infinity], extZ = [Infinity, -Infinity];
  for (let k = 0; k < N; k++) if (valid[k]) { extX[0] = Math.min(extX[0], W[k * 3]); extX[1] = Math.max(extX[1], W[k * 3]); extZ[0] = Math.min(extZ[0], W[k * 3 + 2]); extZ[1] = Math.max(extZ[1], W[k * 3 + 2]); }
  const fl = []; for (let k = 0; k < N; k++) if (CL[k] === 1) fl.push(k);
  const fx = fl.map((k) => W[k * 3]), fz = fl.map((k) => W[k * 3 + 2]);
  const fx0 = fl.length ? percentile(fx, 0.01) : extX[0], fx1 = fl.length ? percentile(fx, 0.99) : extX[1], fz0 = fl.length ? percentile(fz, 0.01) : extZ[0], fz1 = fl.length ? percentile(fz, 0.99) : extZ[1];
  const m = indoor ? 0.4 : 2;
  const base = [];
  base.push({ type: 'box', kind: 'floor', c: [(fx0 + fx1) / 2, -0.04, (fz0 + fz1) / 2], s: [fx1 - fx0 + 2 * m, 0.08, fz1 - fz0 + 2 * m], ry: 0 });
  if (ceilH) { const cl = []; for (let k = 0; k < N; k++) if (CL[k] === 2) cl.push(k); const cx = cl.map((k) => W[k * 3]), cz = cl.map((k) => W[k * 3 + 2]);
    if (cl.length > 20) { const x0 = percentile(cx, 0.02), x1 = percentile(cx, 0.98), z0 = percentile(cz, 0.02), z1 = percentile(cz, 0.98); base.push({ type: 'box', kind: 'ceiling', c: [(x0 + x1) / 2, ceilH + 0.04, (z0 + z1) / 2], s: [x1 - x0 + 2 * m, 0.08, z1 - z0 + 2 * m], ry: 0 }); } }
  const thick = indoor ? 0.12 : 0.4;
  for (const wl of walls) {
    const t0 = Math.min(wl.t0, wl.t1), t1 = Math.max(wl.t0, wl.t1); const tm = (t0 + t1) / 2; const len = t1 - t0 + 0.2;
    const sx = wl.s - thick / 2; const cxw = wl.n[0] * sx + wl.tv[0] * tm, czw = wl.n[1] * sx + wl.tv[1] * tm; const hgt = wl.y1 - wl.y0;
    base.push({ type: 'box', kind: 'wall', c: [cxw, wl.y0 + hgt / 2, czw], s: [thick, hgt, len], ry: -Math.atan2(wl.n[1], wl.n[0]), area: len * hgt });
  }
  // 10) 深度起伏壳
  let relief = null;
  if (o.relief) {
    const verts = new Float32Array(N * 3); for (let k = 0; k < N; k++) { verts[k * 3] = W[k * 3]; verts[k * 3 + 1] = W[k * 3 + 1]; verts[k * 3 + 2] = W[k * 3 + 2]; }
    const idx = [];
    for (let j = 0; j < gh - 1; j++) for (let i = 0; i < gw - 1; i++) {
      const a = j * gw + i, b = a + 1, c = a + gw, d = c + 1; if (!(valid[a] && valid[b] && valid[c] && valid[d])) continue;
      const ia = 1 / D[a]; const th = 0.1; if (Math.abs(1 / D[b] - ia) > th * ia || Math.abs(1 / D[c] - ia) > th * ia || Math.abs(1 / D[d] - ia) > th * ia) continue;
      idx.push(a, c, b, b, c, d);
    }
    relief = { gw, gh, verts, index: Uint32Array.from(idx) };
  }
  const camera = { pos: [0, camH, 0], rot: Rw, fovH: o.fovH, fovV: 2 * Math.atan(Math.tan(o.fovH * DEG / 2) * gh / gw) / DEG, aspect: w / h };
  return { camera, prims: [...base, ...prims], relief, stats: { ...stats, skyCells, walls: walls.length, prims: prims.length, kind: o.kind }, grid: { gw, gh } };
}

// ---------- 物体：高度场 → 平台 → 盒体 / 圆柱 ----------
function footprintPrims(cells, W, D, cs, walls, indoor, dist) {
  // 高度场
  const map = new Map(); let minx = Infinity, minz = Infinity;
  for (const k of cells) { minx = Math.min(minx, W[k * 3]); minz = Math.min(minz, W[k * 3 + 2]); }
  const key = (ix, iz) => ix * 65536 + iz;
  for (const k of cells) { const ix = Math.floor((W[k * 3] - minx) / cs), iz = Math.floor((W[k * 3 + 2] - minz) / cs); const kk = key(ix, iz); let c = map.get(kk); if (!c) { c = { ix, iz, ys: [], ids: [] }; map.set(kk, c); } c.ys.push(W[k * 3 + 1]); c.ids.push(k); }
  const cellList = []; for (const c of map.values()) { if (c.ys.length < 2) continue; c.top = percentile(c.ys, 0.92); c.bot = percentile(c.ys, 0.05); cellList.push(c); }
  if (!cellList.length) return [];
  const byKey = new Map(cellList.map((c) => [key(c.ix, c.iz), c])); const seen = new Set(); const out = [];
  for (const c0 of cellList) {
    if (seen.has(c0)) continue; const reg = [c0], st = [c0]; seen.add(c0);
    while (st.length) { const c = st.pop(); for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const n = byKey.get(key(c.ix + dx, c.iz + dz)); if (!n || seen.has(n)) continue; if (Math.abs(n.top - c.top) < Math.max(0.2, 0.08 * c.top)) { seen.add(n); reg.push(n); st.push(n); } } }
    if (reg.length < 2) continue;
    splitRegion(reg, cs, minx, minz, W, walls, indoor, out, 0);
  }
  return out;
}
function splitRegion(reg, cs, minx, minz, W, walls, indoor, out, depthLvl) {
  let i0 = Infinity, i1 = -Infinity, j0 = Infinity, j1 = -Infinity; for (const c of reg) { i0 = Math.min(i0, c.ix); i1 = Math.max(i1, c.ix); j0 = Math.min(j0, c.iz); j1 = Math.max(j1, c.iz); }
  const nx = i1 - i0 + 1, nz = j1 - j0 + 1; const fill = reg.length / (nx * nz);
  if (fill < 0.55 && depthLvl < 3 && reg.length > 8) { // 沿较长轴在计数最低处切分
    const alongX = nx >= nz; const prof = new Array(alongX ? nx : nz).fill(0); for (const c of reg) prof[alongX ? c.ix - i0 : c.iz - j0]++;
    let bi = -1, bv = Infinity; const L = prof.length; for (let i = Math.ceil(L * 0.2); i <= Math.floor(L * 0.8); i++) if (prof[i] < bv) { bv = prof[i]; bi = i; }
    if (bi > 0) { const A = [], B = []; for (const c of reg) ((alongX ? c.ix - i0 : c.iz - j0) < bi ? A : B).push(c); if (A.length >= 2 && B.length >= 2) { splitRegion(A, cs, minx, minz, W, walls, indoor, out, depthLvl + 1); splitRegion(B, cs, minx, minz, W, walls, indoor, out, depthLvl + 1); return; } }
  }
  // 点集合
  const ids = []; for (const c of reg) for (const k of c.ids) ids.push(k);
  const tops = reg.map((c) => c.top), bots = reg.map((c) => c.bot);
  const top = percentile(tops, 0.85); let bot = percentile(bots, 0.1); if (bot < 0.3 || (top - bot > 1.6 && bot < 0.45 * top)) bot = 0;
  if (top - bot < 0.12) return;
  // 圆柱检测（Kåsa 拟合）
  const xs = ids.map((k) => W[k * 3]), zs = ids.map((k) => W[k * 3 + 2]);
  const circ = fitCircle(xs, zs);
  const x0 = percentile(xs, 0.03), x1 = percentile(xs, 0.97), z0 = percentile(zs, 0.03), z1 = percentile(zs, 0.97);
  const ext = Math.max(x1 - x0, z1 - z0);
  if (circ && ids.length > 18 && circ.r > 0.08 && circ.r < (indoor ? 1.0 : 2.5) && circ.r < ext * 1.15 && circ.rms < 0.16 * circ.r && circ.cover > 1.4 && (top - bot) > circ.r * 0.6) {
    out.push({ type: 'cyl', kind: 'object', c: [circ.cx, (top + bot) / 2, circ.cz], r: circ.r, h: top - bot }); return;
  }
  // 盒体：最小面积矩形（偏向 0°）
  let bestA = 0, bestArea = Infinity, bx = null; const pts = ids.map((k, i) => [xs[i], zs[i]]);
  for (let a = 0; a < 90; a += 7.5) {
    const r = a * DEG, c = Math.cos(r), s = Math.sin(r); const us = pts.map((p) => p[0] * c + p[1] * s), vs = pts.map((p) => -p[0] * s + p[1] * c);
    const u0 = percentile(us, 0.03), u1 = percentile(us, 0.97), v0 = percentile(vs, 0.03), v1 = percentile(vs, 0.97); const area = (u1 - u0) * (v1 - v0) * (a === 0 ? 0.85 : 1);
    if (area < bestArea) { bestArea = area; bestA = a; bx = { u0, u1, v0, v1 }; }
  }
  const r = bestA * DEG, c = Math.cos(r), s = Math.sin(r);
  let { u0, u1, v0, v1 } = bx; // 局部坐标 u=x c + z s, v=-x s + z c
  // 遮挡补全：沿远离相机方向延伸
  const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2; const cwx = cu * c - cv * s, cwz = cu * s + cv * c; // 局部中心回到世界
  const L = Math.hypot(cwx, cwz) || 1; const dirw = [cwx / L, cwz / L]; const dloc = [dirw[0] * c + dirw[1] * s, -dirw[0] * s + dirw[1] * c];
  const wu = u1 - u0, wv = v1 - v0; const targetDepth = Math.min(indoor ? 1.0 : 5, Math.max(0.35, 0.6 * Math.max(Math.min(wu, wv), Math.max(wu, wv) * 0.6)));
  let eu = 0, ev = 0;
  if (Math.abs(dloc[0]) >= Math.abs(dloc[1])) { if (wu < targetDepth) eu = targetDepth - wu; if (dloc[0] > 0) u1 += eu; else u0 -= eu; }
  else { if (wv < targetDepth) ev = targetDepth - wv; if (dloc[1] > 0) v1 += ev; else v0 -= ev; }
  const lu = Math.max(0.12, u1 - u0), lv = Math.max(0.12, v1 - v0); const cu2 = (u0 + u1) / 2, cv2 = (v0 + v1) / 2;
  out.push({ type: 'box', kind: 'object', c: [cu2 * c - cv2 * s, (top + bot) / 2, cu2 * s + cv2 * c], s: [lu, top - bot, lv], ry: -r });
}
function fitCircle(xs, zs) {
  const n = xs.length; if (n < 8) return null; let mx = 0, mz = 0; for (let i = 0; i < n; i++) { mx += xs[i]; mz += zs[i]; } mx /= n; mz /= n;
  let Suu = 0, Suv = 0, Svv = 0, Suuu = 0, Svvv = 0, Suvv = 0, Svuu = 0;
  for (let i = 0; i < n; i++) { const u = xs[i] - mx, v = zs[i] - mz; Suu += u * u; Suv += u * v; Svv += v * v; Suuu += u * u * u; Svvv += v * v * v; Suvv += u * v * v; Svuu += v * u * u; }
  const det = Suu * Svv - Suv * Suv; if (Math.abs(det) < 1e-9) return null;
  const uc = (Suuu * Svv + Suvv * Svv - Svvv * Suv - Svuu * Suv) / (2 * det) * 0 + ((Suuu + Suvv) * Svv - (Svvv + Svuu) * Suv) / (2 * det);
  const vc = ((Svvv + Svuu) * Suu - (Suuu + Suvv) * Suv) / (2 * det);
  const cx = uc + mx, cz = vc + mz; let rs = 0; const rr = []; for (let i = 0; i < n; i++) rr.push(Math.hypot(xs[i] - cx, zs[i] - cz)); const r = rr.reduce((a, b) => a + b, 0) / n;
  for (const q of rr) rs += (q - r) * (q - r); const rms = Math.sqrt(rs / n);
  // 角度覆盖
  const angs = xs.map((x, i) => Math.atan2(zs[i] - cz, x - cx)).sort((a, b) => a - b); let maxGap = 0; for (let i = 1; i < angs.length; i++) maxGap = Math.max(maxGap, angs[i] - angs[i - 1]); maxGap = Math.max(maxGap, angs[0] + 2 * Math.PI - angs[angs.length - 1]);
  return { cx, cz, r, rms, cover: 2 * Math.PI - maxGap };
}
