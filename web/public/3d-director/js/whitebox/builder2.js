// “贴合轮廓”白模（纯计算，无 DOM / THREE 依赖，可在 Node 中测试）
// 思路（参考单图分片平面重建 PlaneRCNN/PlaneRecTR 的做法，用现有米制深度 + 经典几何实现）：
//  1) 深度 → 点云 → 法线；地面 RANSAC 标定高度/俯仰；曼哈顿对齐（房间/街道主方向）
//  2) 按法线把像素分成 地面/天花板/四个朝向的竖直面/其它，并按平面偏移量做区域生长 → 分片平面
//  3) 大块竖直平面 = 墙/建筑立面：按“天际线”轮廓生成并加厚成实体
//  4) 其余连通块 = 物体：可见表面（平面部分严格拍平），沿离开相机的主轴拉伸到背面，形成实心体块
//  5) 线条：物体轮廓线/折边线 + 原图检测到的直线（画框、窗框、柜门、地砖、路面标线……）贴到对应三维表面
import { detectLines } from './lines2d.js';
import { reliefPieces } from './builder3.js';
import { cardPieces } from './cards.js';
import { traceLoops, simplifyClosed, polyArea, triangulateLoops, rasterize, orthogonalize, morph, dropSmall, footprintPolys } from './geom2d.js';

const DEG = Math.PI / 180;
export const DEFAULTS2 = { kind: 'indoor', fovH: 70, camHeight: 0, gridW: 320, maxDepth: 0, lines: false, minPieceCells: 16, style: 'guide' };
const AX = [[0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]];

// ---------- 小工具 ----------
function pctl(arr, p) { if (!arr.length) return 0; const a = Float32Array.from(arr).sort(); return a[Math.min(a.length - 1, Math.max(0, Math.floor(p * (a.length - 1))))]; }
function mulVec(M, x, y, z) { return [M[0] * x + M[1] * y + M[2] * z, M[3] * x + M[4] * y + M[5] * z, M[6] * x + M[7] * y + M[8] * z]; }
function mulMat(A, B) { const R = new Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) R[i * 3 + j] = A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j]; return R; }
function rotY(a) { const c = Math.cos(a), s = Math.sin(a); return [c, 0, s, 0, 1, 0, -s, 0, c]; }
function rodrigues(from, to) {
  const [ax, ay, az] = [from[1] * to[2] - from[2] * to[1], from[2] * to[0] - from[0] * to[2], from[0] * to[1] - from[1] * to[0]];
  const s = Math.hypot(ax, ay, az), c = from[0] * to[0] + from[1] * to[1] + from[2] * to[2];
  if (s < 1e-8) return c > 0 ? [1, 0, 0, 0, 1, 0, 0, 0, 1] : [1, 0, 0, 0, -1, 0, 0, 0, -1];
  const x = ax / s, y = ay / s, z = az / s, t = 1 - c;
  return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
}
function planeFit(pts) {
  let sw = 0, mx = 0, my = 0, mz = 0; for (const p of pts) { const w = p[3] ?? 1; sw += w; mx += p[0] * w; my += p[1] * w; mz += p[2] * w; } mx /= sw; my /= sw; mz /= sw;
  let xx = 0, xy = 0, xz = 0, yy = 0, yz = 0, zz = 0;
  for (const p of pts) { const w = p[3] ?? 1, x = p[0] - mx, y = p[1] - my, z = p[2] - mz; xx += w * x * x; xy += w * x * y; xz += w * x * z; yy += w * y * y; yz += w * y * z; zz += w * z * z; }
  const A = [xx, xy, xz, xy, yy, yz, xz, yz, zz]; let a = A.slice(), v = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  for (let it = 0; it < 30; it++) {
    let p = 0, q = 1, m = Math.abs(a[1]); if (Math.abs(a[2]) > m) { p = 0; q = 2; m = Math.abs(a[2]); } if (Math.abs(a[5]) > m) { p = 1; q = 2; m = Math.abs(a[5]); }
    if (m < 1e-12) break;
    const th = (a[q * 3 + q] - a[p * 3 + p]) / (2 * a[p * 3 + q]); const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)); const c = 1 / Math.sqrt(t * t + 1), s = t * c;
    for (let k = 0; k < 3; k++) { const akp = a[k * 3 + p], akq = a[k * 3 + q]; a[k * 3 + p] = c * akp - s * akq; a[k * 3 + q] = s * akp + c * akq; }
    for (let k = 0; k < 3; k++) { const apk = a[p * 3 + k], aqk = a[q * 3 + k]; a[p * 3 + k] = c * apk - s * aqk; a[q * 3 + k] = s * apk + c * aqk; }
    for (let k = 0; k < 3; k++) { const vkp = v[k * 3 + p], vkq = v[k * 3 + q]; v[k * 3 + p] = c * vkp - s * vkq; v[k * 3 + q] = s * vkp + c * vkq; }
  }
  let mi = 0; for (let i = 1; i < 3; i++) if (a[i * 3 + i] < a[mi * 3 + mi]) mi = i;
  const n = [v[mi], v[3 + mi], v[6 + mi]]; return { n, c: n[0] * mx + n[1] * my + n[2] * mz };
}
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
// Douglas-Peucker（2D 点数组 [[x,y],...]），返回保留的下标
function dpIndices(pts, tol) {
  const n = pts.length; if (n <= 2) return pts.map((_, i) => i); const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1; const st = [[0, n - 1]];
  while (st.length) { const [a, b] = st.pop(); const [x0, y0] = pts[a], [x1, y1] = pts[b]; const L = Math.hypot(x1 - x0, y1 - y0); let md = 0, mi = -1;
    for (let i = a + 1; i < b; i++) { const [x, y] = pts[i]; const d = L < 1e-9 ? Math.hypot(x - x0, y - y0) : Math.abs((x - x0) * (y1 - y0) - (y - y0) * (x1 - x0)) / L; if (d > md) { md = d; mi = i; } }
    if (md > tol && mi > 0) { keep[mi] = 1; st.push([a, mi], [mi, b]); } }
  const out = []; for (let i = 0; i < n; i++) if (keep[i]) out.push(i); return out;
}
function convexHull(pts) { // [[x,z]] → 逆时针凸包
  const P = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]); if (P.length < 3) return P;
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); const lo = [], up = [];
  for (const p of P) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  up.pop(); lo.pop(); return lo.concat(up);
}

// ---------- 主函数 ----------
// input: { depth(Float32Array w*h), w, h, metric, maxDepth, rgb(Uint8Array w*h*3, 可选), gray: {data,w,h}（直线检测用，可选） }
export function buildFitted(input, opt = {}) {
  const o = { ...DEFAULTS2, ...opt }; const indoor = o.kind === 'indoor'; const T0 = Date.now();
  const guide = o.style !== 'fitted'; // 引导视频（简洁）模式：只保留主要体块，不规则物体用简单几何概括
  const { depth, w, h } = input; const rand = rng(4242); const stats = { mode: 'fitted', kind: o.kind };
  // ===== 1) 网格采样 + 中值滤波 =====
  const gw = Math.min(o.gridW, w), gh = Math.max(8, Math.round(gw * h / w)), N = gw * gh;
  const D0 = new Float32Array(N);
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) { const x = Math.min(w - 1, Math.floor((i + 0.5) * w / gw)), y = Math.min(h - 1, Math.floor((j + 0.5) * h / gh)); D0[j * gw + i] = depth[y * w + x]; }
  const D = new Float32Array(N); const tmp = new Float32Array(9);
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) { let c = 0; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const ii = Math.min(gw - 1, Math.max(0, i + di)), jj = Math.min(gh - 1, Math.max(0, j + dj)); tmp[c++] = D0[jj * gw + ii]; } D[j * gw + i] = tmp.slice(0, c).sort()[c >> 1]; }
  if (!input.metric) { const arr = Array.from(D); const lo = pctl(arr, 0.02), hi = pctl(arr, 0.98); const near = indoor ? 1.2 : 4, far = indoor ? 12 : 60; for (let k = 0; k < N; k++) { const t = Math.min(1, Math.max(0, (D[k] - lo) / Math.max(1e-6, hi - lo))); D[k] = 1 / (t * (1 / near - 1 / far) + 1 / far); } }
  const dmax = o.maxDepth || input.maxDepth || 0; const skyCut = dmax > 0 ? dmax * 0.93 : Infinity;
  const valid = new Uint8Array(N); for (let k = 0; k < N; k++) valid[k] = D[k] > 0.05 && D[k] < skyCut ? 1 : 0;
  // 天空（室外）：颜色 + 与顶边连通
  const cellRGB = new Float32Array(N * 3);
  if (input.rgb) { const rgb = input.rgb; const sx = w / gw, sy = h / gh;
    for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) { let r = 0, g = 0, b = 0, c = 0; const x0 = Math.floor(i * sx), x1 = Math.max(x0 + 1, Math.floor((i + 1) * sx)), y0 = Math.floor(j * sy), y1 = Math.max(y0 + 1, Math.floor((j + 1) * sy));
      for (let y = y0; y < y1 && y < h; y++) for (let x = x0; x < x1 && x < w; x++) { const q = (y * w + x) * 3; r += rgb[q]; g += rgb[q + 1]; b += rgb[q + 2]; c++; } const k = j * gw + i; cellRGB[k * 3] = r / (255 * c); cellRGB[k * 3 + 1] = g / (255 * c); cellRGB[k * 3 + 2] = b / (255 * c); } }
  let skyCells = 0; const skyMask = new Uint8Array(N);
  if (input.rgb && !indoor) {
    const cand = new Uint8Array(N); for (let k = 0; k < N; k++) { const r = cellRGB[k * 3], g = cellRGB[k * 3 + 1], b = cellRGB[k * 3 + 2]; const v = Math.max(r, g, b), sat = v > 0 ? (v - Math.min(r, g, b)) / v : 0; const blue = b > r + 0.05 && b >= g - 0.03 && v > 0.42; const white = v > 0.78 && sat < 0.22; cand[k] = (blue || white) && (dmax ? D[k] > 0.3 * dmax : true) ? 1 : 0; }
    const st = []; const mark = new Uint8Array(N); for (let i = 0; i < gw; i++) if (cand[i]) { st.push(i); mark[i] = 1; }
    while (st.length) { const k = st.pop(); const i = k % gw, j = (k / gw) | 0; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const ni = i + di, nj = j + dj; if (ni < 0 || nj < 0 || ni >= gw || nj >= gh) continue; const kk = nj * gw + ni; if (cand[kk] && !mark[kk]) { mark[kk] = 1; st.push(kk); } } }
    for (let k = 0; k < N; k++) if (mark[k]) { skyMask[k] = 1; if (valid[k]) { valid[k] = 0; skyCells++; } }
    if (dmax) for (let k = 0; k < N; k++) if (D[k] > 0.8 * dmax) valid[k] = 0;
  }
  // 边缘保持平滑（只在连续表面内部平均）
  const Ds = Float32Array.from(D);
  for (let it = 0; it < 2; it++) { const Tm = Ds.slice(); for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) { const k = j * gw + i; if (!valid[k]) continue; let s = 0, c = 0; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= gw || jj >= gh) continue; const kk = jj * gw + ii; if (!valid[kk] || Math.abs(Tm[kk] - Tm[k]) > 0.03 * Tm[k]) continue; s += Tm[kk]; c++; } Ds[k] = s / c; } }
  // ===== 2) 反投影（相机系：x 右, y 上, 看向 -z）=====
  const f = (gw / 2) / Math.tan(o.fovH * DEG / 2), cx = gw / 2, cy = gh / 2;
  const P = new Float32Array(N * 3); const setP = (sc) => { for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) { const k = j * gw + i, d = Ds[k] * sc; P[k * 3] = ((i + 0.5 - cx) / f) * d; P[k * 3 + 1] = -((j + 0.5 - cy) / f) * d; P[k * 3 + 2] = -d; } }; setP(1);
  // ===== 3) 法线 =====
  const Nrm = new Float32Array(N * 3); const nValid = new Uint8Array(N); const S = 2; const inv = (k) => 1 / Ds[k];
  for (let j = S; j < gh - S; j++) for (let i = S; i < gw - S; i++) {
    const k = j * gw + i; if (!valid[k]) continue; const kl = k - S, kr = k + S, ku = k - S * gw, kd = k + S * gw;
    if (!valid[kl] || !valid[kr] || !valid[ku] || !valid[kd]) continue; const ik = inv(k);
    if (Math.abs(inv(kl) + inv(kr) - 2 * ik) > 0.07 * ik || Math.abs(inv(ku) + inv(kd) - 2 * ik) > 0.07 * ik) continue;
    const tx = P[kr * 3] - P[kl * 3], ty = P[kr * 3 + 1] - P[kl * 3 + 1], tz = P[kr * 3 + 2] - P[kl * 3 + 2];
    const ux = P[kd * 3] - P[ku * 3], uy = P[kd * 3 + 1] - P[ku * 3 + 1], uz = P[kd * 3 + 2] - P[ku * 3 + 2];
    let nx = ty * uz - tz * uy, ny = tz * ux - tx * uz, nz = tx * uy - ty * ux; const l = Math.hypot(nx, ny, nz); if (l < 1e-12) continue; nx /= l; ny /= l; nz /= l;
    if (nx * P[k * 3] + ny * P[k * 3 + 1] + nz * P[k * 3 + 2] > 0) { nx = -nx; ny = -ny; nz = -nz; }
    Nrm[k * 3] = nx; Nrm[k * 3 + 1] = ny; Nrm[k * 3 + 2] = nz; nValid[k] = 1;
  }
  // 3x3 法线平均（同一连续表面内）
  { const T = Nrm.slice(); for (let j = 1; j < gh - 1; j++) for (let i = 1; i < gw - 1; i++) { const k = j * gw + i; if (!nValid[k]) continue; let x = 0, y = 0, z = 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const kk = k + dj * gw + di; if (!nValid[kk] || Math.abs(Ds[kk] - Ds[k]) > 0.03 * Ds[k]) continue; const d = T[kk * 3] * T[k * 3] + T[kk * 3 + 1] * T[k * 3 + 1] + T[kk * 3 + 2] * T[k * 3 + 2]; if (d < 0.8) continue; x += T[kk * 3]; y += T[kk * 3 + 1]; z += T[kk * 3 + 2]; }
    const l = Math.hypot(x, y, z) || 1; Nrm[k * 3] = x / l; Nrm[k * 3 + 1] = y / l; Nrm[k * 3 + 2] = z / l; } }
  // ===== 4) 地面 RANSAC → 相机高度/俯仰 =====
  const cand = []; for (let j = Math.floor(gh * 0.3); j < gh; j++) for (let i = 0; i < gw; i++) { const k = j * gw + i; if (nValid[k] && Nrm[k * 3 + 1] > 0.6) cand.push(k); }
  let floor = null; const below = []; for (let j = Math.floor(gh * 0.25); j < gh; j += 2) for (let i = 0; i < gw; i += 2) { const k = j * gw + i; if (valid[k] && nValid[k] && Nrm[k * 3 + 1] > 0.6) below.push(k); } const belowW = 4; // 下采样 2x2 → 权重补回
  if (cand.length > 60) {
    let best = null;
    for (let it = 0; it < 500; it++) {
      const a = cand[(rand() * cand.length) | 0], b = cand[(rand() * cand.length) | 0], c = cand[(rand() * cand.length) | 0]; if (a === b || b === c || a === c) continue;
      const v1 = [P[b * 3] - P[a * 3], P[b * 3 + 1] - P[a * 3 + 1], P[b * 3 + 2] - P[a * 3 + 2]], v2 = [P[c * 3] - P[a * 3], P[c * 3 + 1] - P[a * 3 + 1], P[c * 3 + 2] - P[a * 3 + 2]];
      let n = [v1[1] * v2[2] - v1[2] * v2[1], v1[2] * v2[0] - v1[0] * v2[2], v1[0] * v2[1] - v1[1] * v2[0]]; const l = Math.hypot(...n); if (l < 1e-9) continue; n = n.map((x) => x / l); if (n[1] < 0) n = n.map((x) => -x); if (n[1] < 0.7) continue;
      const cc = n[0] * P[a * 3] + n[1] * P[a * 3 + 1] + n[2] * P[a * 3 + 2]; if (cc > -0.05) continue; let score = 0;
      for (const k of cand) { const d = Math.abs(n[0] * P[k * 3] + n[1] * P[k * 3 + 1] + n[2] * P[k * 3 + 2] - cc); if (d < 0.03 * Ds[k] + 0.03) score += Ds[k]; }
      // 自由空间约束：真正的地面下面不应该还有大片朝上的面（斜着切过地面/台面的错误平面会被罚掉）
      for (const k of below) { const d = n[0] * P[k * 3] + n[1] * P[k * 3 + 1] + n[2] * P[k * 3 + 2] - cc; if (d < -(0.05 * Ds[k] + 0.1)) score -= 3 * Ds[k] * belowW; }
      if (!best || score > best.score) best = { n, c: cc, score };
    }
    if (best) { let pl = best; for (let r = 0; r < 3; r++) { const pts = []; for (const k of cand) { const d = Math.abs(pl.n[0] * P[k * 3] + pl.n[1] * P[k * 3 + 1] + pl.n[2] * P[k * 3 + 2] - pl.c); if (d < 0.03 * Ds[k] + 0.03) pts.push([P[k * 3], P[k * 3 + 1], P[k * 3 + 2], Ds[k] * Ds[k]]); } if (pts.length < 30) break; const fp = planeFit(pts); if (fp.n[1] < 0) { fp.n = fp.n.map((x) => -x); fp.c = -fp.c; } pl = { n: fp.n, c: fp.c, score: pts.length }; } if (pl.c < -0.05) floor = pl; }
  }
  const n_f = floor ? floor.n : [0, 1, 0]; let hEst = floor ? -floor.c : (indoor ? 1.5 : 1.7);
  // 地面 = 最低的一层有足够面积的水平面（RANSAC 可能选中舞台/台阶/平台顶面）
  if (floor) { const ys = [], ws = []; for (let k = 0; k < N; k++) { if (!nValid[k]) continue; const d = Nrm[k * 3] * n_f[0] + Nrm[k * 3 + 1] * n_f[1] + Nrm[k * 3 + 2] * n_f[2]; if (d < 0.92) continue; const y = P[k * 3] * n_f[0] + P[k * 3 + 1] * n_f[1] + P[k * 3 + 2] * n_f[2] + hEst; if (y > hEst - 0.3) continue; ys.push(y); ws.push(Ds[k] * Ds[k]); }
    if (ys.length > 50) { const bw = Math.max(0.05, 0.02 * hEst); let lo = Math.min(...ys); lo = Math.max(lo, -hEst * 4); const nb = Math.max(4, Math.ceil((hEst - lo) / bw) + 2); const hist = new Float64Array(nb); ys.forEach((y, i) => { if (y >= lo) hist[Math.min(nb - 1, Math.floor((y - lo) / bw))] += ws[i]; });
      const sm = hist.map((v, i) => (hist[Math.max(0, i - 1)] + 2 * v + hist[Math.min(nb - 1, i + 1)]) / 4); let mx = 0; for (const v of sm) mx = Math.max(mx, v);
      let tot = 0; for (const v of hist) tot += v; for (let i = 0; i < nb; i++) { const isPeak = sm[i] >= 0.25 * mx && sm[i] * 3 >= tot * 0.03 && sm[i] >= sm[Math.max(0, i - 1)] && sm[i] >= sm[Math.min(nb - 1, i + 1)]; if (!isPeak) continue; const yl = lo + (i + 0.5) * bw; if (yl < -0.15 && -yl <= Math.max(0.6, 0.5 * hEst)) { let cntL = 0; ys.forEach((y) => { if (Math.abs(y - yl) < 2 * bw) cntL++; }); if (cntL >= N * 0.02) { hEst -= yl; stats.floorLowered = +(-yl).toFixed(2); } } break; } } }
  stats.floorFound = !!floor; stats.hEst = hEst; stats.pitchDeg = Math.acos(Math.min(1, n_f[1])) / DEG;
  // 尺度：优先相信米制深度测得的拍摄高度（室内限制在人眼高度附近；室外允许高处/俯拍）
  // 室外：近似平视（俯仰小）时米制深度常把尺度估大，按人眼/车载高度限制；明显俯拍时才允许高机位
  const pitch0 = Math.acos(Math.min(1, n_f[1])) / DEG; const outMax = pitch0 < 10 ? 3 : pitch0 < 25 ? 3 + (pitch0 - 10) / 15 * 9 : Math.min(60, 12 + (pitch0 - 25) * 3.2);
  const camH = o.camHeight > 0 ? o.camHeight : (indoor ? Math.min(2.2, Math.max(1.1, hEst)) : Math.min(outMax, Math.max(1.3, hEst))); const scale = camH / Math.max(0.2, hEst); stats.scale = scale; stats.camHeight = camH;
  for (let k = 0; k < N; k++) { D[k] *= scale; Ds[k] *= scale; } setP(1);
  // ===== 5) 世界坐标（地面 y=0）+ 曼哈顿偏航 =====
  const R1 = rodrigues(n_f, [0, 1, 0]); let Rw = R1;
  const W = new Float32Array(N * 3), NW = new Float32Array(N * 3);
  const toWorld = (R) => { for (let k = 0; k < N; k++) { const p = mulVec(R, P[k * 3], P[k * 3 + 1], P[k * 3 + 2]); W[k * 3] = p[0]; W[k * 3 + 1] = p[1] + camH; W[k * 3 + 2] = p[2]; if (nValid[k]) { const n = mulVec(R, Nrm[k * 3], Nrm[k * 3 + 1], Nrm[k * 3 + 2]); NW[k * 3] = n[0]; NW[k * 3 + 1] = n[1]; NW[k * 3 + 2] = n[2]; } } };
  toWorld(R1);
  { let C = 0, Sn = 0, cnt = 0; for (let k = 0; k < N; k++) { if (!nValid[k] || Math.abs(NW[k * 3 + 1]) > 0.3) continue; const th = Math.atan2(NW[k * 3 + 2], NW[k * 3]); const wt = Ds[k] * Ds[k]; C += wt * Math.cos(4 * th); Sn += wt * Math.sin(4 * th); cnt++; }
    if (cnt > 40) { const phi = Math.atan2(Sn, C) / 4; stats.yawDeg = phi / DEG; Rw = mulMat(rotY(phi), R1); toWorld(Rw); } }
  const camPos = [0, camH, 0];
  // 射线方向（世界系，未归一化）
  const ray = (gx, gy) => mulVec(Rw, (gx - cx) / f, -(gy - cy) / f, -1);
  const dist = (k) => Math.hypot(W[k * 3], W[k * 3 + 1] - camH, W[k * 3 + 2]);
  // ===== 6) 法线主轴标签 + 分片平面区域生长 =====
  const lab = new Uint8Array(N).fill(255); const off = new Float32Array(N);
  // 竖直面方向：曼哈顿四向 + 自动检测的其它主方向（弯街、斜墙、圆形场地的立面）
  const AXD = AX.map((a) => a.slice()); const OTHER = 250;
  { const nb = 72, hist = new Float64Array(nb); let tot = 0; for (let k = 0; k < N; k++) { if (!nValid[k] || Math.abs(NW[k * 3 + 1]) > 0.3) continue; const th = Math.atan2(NW[k * 3 + 2], NW[k * 3]); const b = ((Math.floor((th + Math.PI) / (2 * Math.PI) * nb) % nb) + nb) % nb; const wt = Ds[k] * Ds[k]; hist[b] += wt; tot += wt; }
    const sm = new Float64Array(nb); for (let b = 0; b < nb; b++) sm[b] = (hist[(b + nb - 1) % nb] + 2 * hist[b] + hist[(b + 1) % nb]) / 4;
    for (let rep = 0; rep < 8 && tot > 0; rep++) { let bi = 0; for (let b = 1; b < nb; b++) if (sm[b] > sm[bi]) bi = b; if (sm[bi] < tot * 0.035) break; const th = (bi + 0.5) / nb * 2 * Math.PI - Math.PI; for (let d = -4; d <= 4; d++) sm[(bi + d + nb) % nb] = 0;
      const v = [Math.cos(th), 0, Math.sin(th)]; if (AXD.some((a) => a[0] * v[0] + a[2] * v[2] > Math.cos(14 * DEG))) continue; AXD.push(v); }
    stats.extraDirs = AXD.length - 6; }
  for (let k = 0; k < N; k++) { if (!valid[k]) continue; if (!nValid[k]) { lab[k] = OTHER; continue; } let ba = OTHER, bd = 0.93; for (let a = 0; a < AXD.length; a++) { const d = NW[k * 3] * AXD[a][0] + NW[k * 3 + 1] * AXD[a][1] + NW[k * 3 + 2] * AXD[a][2]; if (d > bd) { bd = d; ba = a; } } lab[k] = ba; if (ba !== OTHER) off[k] = W[k * 3] * AXD[ba][0] + W[k * 3 + 1] * AXD[ba][1] + W[k * 3 + 2] * AXD[ba][2]; }
  const tolOf = (k) => (indoor ? 0.012 : 0.018) * dist(k) + (indoor ? 0.02 : 0.05);
  const seg = new Int32Array(N).fill(-1); let segs = [];
  for (let k0 = 0; k0 < N; k0++) {
    if (lab[k0] >= OTHER || seg[k0] >= 0) continue; const id = segs.length; const st = [k0]; const cells = []; seg[k0] = id; let sum = 0;
    while (st.length) { const k = st.pop(); cells.push(k); sum += off[k]; const i = k % gw, j = (k / gw) | 0; const mean = sum / cells.length;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const ni = i + di, nj = j + dj; if (ni < 0 || nj < 0 || ni >= gw || nj >= gh) continue; const kk = nj * gw + ni; if (seg[kk] >= 0 || lab[kk] !== lab[k0]) continue; const t = tolOf(kk); if (Math.abs(off[kk] - off[k]) > t || Math.abs(off[kk] - mean) > 2.5 * t) continue; seg[kk] = id; st.push(kk); } }
    segs.push({ id, ax: lab[k0], cells });
  }
  const minSeg = Math.max(6, Math.round(N * 0.0004));
  for (const s of segs) if (s.cells.length < minSeg) { for (const k of s.cells) { seg[k] = -1; lab[k] = OTHER; } s.dead = true; }
  // 合并：相邻、同主轴、偏移接近
  const par = segs.map((s) => s.id); const find = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  const segOff = (s) => { const v = s.cells.map((k) => off[k]); return pctl(v, 0.5); };
  for (const s of segs) if (!s.dead) s.off = segOff(s);
  for (let k = 0; k < N; k++) { const a = seg[k]; if (a < 0) continue; const i = k % gw; for (const kk of [i + 1 < gw ? k + 1 : -1, k + gw < N ? k + gw : -1]) { if (kk < 0) continue; const b = seg[kk]; if (b < 0 || b === a) continue; const ra = find(a), rb = find(b); if (ra === rb || segs[ra].ax !== segs[rb].ax) continue; if (Math.abs(segs[ra].off - segs[rb].off) < 1.5 * tolOf(k)) par[rb] = ra; } }
  { const groups = new Map(); for (const s of segs) { if (s.dead) continue; const r = find(s.id); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(s); } const ns = [];
    for (const g of groups.values()) { const cells = [].concat(...g.map((s) => s.cells)); const id = ns.length; for (const k of cells) seg[k] = id; ns.push({ id, ax: g[0].ax, cells }); } segs = ns; }
  for (const s of segs) { s.off = segOff(s); s.n = s.cells.length; let ys = s.cells.map((k) => W[k * 3 + 1]); s.y0 = pctl(ys, 0.04); s.y1 = pctl(ys, 0.96); s.md = pctl(s.cells.map(dist), 0.5); }
  stats.segments = segs.length;
  // ===== 7) 地面 / 天花板 =====
  const isFloorSeg = (s) => s.ax === 0 && Math.abs(s.off) < 0.1 + 0.012 * s.md;
  const floorCell = new Uint8Array(N); for (const s of segs) if (isFloorSeg(s)) { s.floor = true; for (const k of s.cells) floorCell[k] = 1; }
  for (let k = 0; k < N; k++) if (valid[k] && !floorCell[k] && lab[k] === OTHER && W[k * 3 + 1] < 0.035 + 0.006 * dist(k) && (!nValid[k] || NW[k * 3 + 1] > 0.6)) floorCell[k] = 1;
  let ceilH = 0; const ceilCell = new Uint8Array(N);
  if (indoor) { let best = null; for (const s of segs) if (s.ax === 1 && -s.off > 1.7 && s.n > N * 0.01 && (!best || s.n > best.n)) best = s;
    if (best) { ceilH = -best.off; for (const s of segs) if (s.ax === 1 && Math.abs(-s.off - ceilH) < 0.08 + 0.01 * s.md) { s.ceil = true; for (const k of s.cells) ceilCell[k] = 1; } } }
  stats.ceilH = ceilH;
  // ===== 8) 墙 / 建筑立面 =====
  const wallMinH = indoor ? 0.9 : 2.2, wallMinL = indoor ? 0.5 : 1.5;
  const wallCand = [];
  for (const s of segs) {
    if (s.ax < 2 || s.floor || s.ceil) continue; const n = AXD[s.ax]; const tv = [-n[2], 0, n[0]];
    const ts = s.cells.map((k) => W[k * 3] * tv[0] + W[k * 3 + 2] * tv[2]); const t0 = pctl(ts, 0.02), t1 = pctl(ts, 0.98);
    const tall = s.y1 - s.y0 >= wallMinH && (s.y0 < (indoor ? 1.3 : 3.5) || s.y1 > (ceilH ? ceilH - 0.4 : 2.2));
    if (!tall || t1 - t0 < wallMinL || s.n < N * 0.002) continue; wallCand.push({ ax: s.ax, segs: [s], off: s.off, t0, t1 });
  }
  // 同一平面上的墙片合并（允许不相邻，如被画框/树隔开）
  wallCand.sort((a, b) => b.segs[0].n - a.segs[0].n); const walls = [];
  for (const c of wallCand) { const md = c.segs[0].md; const m = walls.find((wl) => wl.ax === c.ax && Math.abs(wl.off - c.off) < (indoor ? 0.06 : 0.25) + 0.012 * md && Math.min(Math.abs(c.t0 - wl.t1), Math.abs(wl.t0 - c.t1), (c.t0 < wl.t1 && wl.t0 < c.t1) ? 0 : 1e9) < (indoor ? 2.5 : 15));
    if (m) { m.segs.push(...c.segs); m.t0 = Math.min(m.t0, c.t0); m.t1 = Math.max(m.t1, c.t1); } else walls.push({ ...c }); }
  const wallOf = new Int32Array(N).fill(-1);
  walls.forEach((wl, wi) => {
    const n = AXD[wl.ax], tv = [-n[2], 0, n[0]]; wl.n = n; wl.tv = tv; const cells = [].concat(...wl.segs.map((s) => s.cells)); wl.cells = cells;
    // 精修偏移（加权中位）
    wl.s = pctl(cells.map((k) => W[k * 3] * n[0] + W[k * 3 + 1] * n[1] + W[k * 3 + 2] * n[2]), 0.5);
    wl.md = pctl(cells.map(dist), 0.5); for (const k of cells) wallOf[k] = wi; for (const s of wl.segs) s.wall = wi;
  });
  // 远景背板：超出深度上限的非天空区域（大空间的玻璃幕墙、街道尽头的远处建筑）→ 垂直于视线主方向的一面墙，承载远处的直线
  { const far = []; for (let k = 0; k < N; k++) if (!valid[k] && !skyMask[k] && D[k] > 0.05) far.push(k);
    if (far.length > N * 0.01) {
      const fw = mulVec(Rw, 0, 0, -1); const ax = Math.abs(fw[0]) > Math.abs(fw[2]) ? (fw[0] > 0 ? 3 : 2) : (fw[2] > 0 ? 5 : 4); const n = AX[ax];
      const offs2 = []; for (let k = 0; k < N; k++) if (valid[k]) offs2.push(W[k * 3] * n[0] + W[k * 3 + 2] * n[2]);
      const s = (offs2.length ? pctl(offs2, 0.01) : -(skyCut === Infinity ? 30 : skyCut)) - (indoor ? 0.3 : 3);
      const cellsB = []; for (const k of far) { const i = k % gw, j = (k / gw) | 0; const r = ray(i + 0.5, j + 0.5); const den = r[0] * n[0] + r[2] * n[2]; if (den > -1e-3) continue; const t = (s - (camPos[0] * n[0] + camPos[2] * n[2])) / den; if (t <= 0) continue; const y = camPos[1] + r[1] * t; if (y < -0.05 || (ceilH && y > ceilH + 0.3)) continue; W[k * 3] = camPos[0] + r[0] * t; W[k * 3 + 1] = y; W[k * 3 + 2] = camPos[2] + r[2] * t; valid[k] = 1; lab[k] = ax; cellsB.push(k); }
      if (cellsB.length > N * 0.008) { const wi = walls.length; const tv = [-n[2], 0, n[0]]; for (const k of cellsB) wallOf[k] = wi; walls.push({ ax, n, tv, s, cells: cellsB, segs: [], md: pctl(cellsB.map(dist), 0.5), backdrop: true }); stats.backdrop = true; }
      else for (const k of cellsB) valid[k] = 0;
    } }
  // 吸收：与墙/地面/天花板共面的邻近格子（纹理噪声、窗框、地面标线等）并入对应结构
  { const st = []; for (let k = 0; k < N; k++) if (wallOf[k] >= 0 || floorCell[k] || ceilCell[k]) st.push(k);
    while (st.length) { const k = st.pop(); const i = k % gw, j = (k / gw) | 0;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const ni = i + di, nj = j + dj; if (ni < 0 || nj < 0 || ni >= gw || nj >= gh) continue; const kk = nj * gw + ni; if (!valid[kk] || wallOf[kk] >= 0 || floorCell[kk] || ceilCell[kk]) continue; const t = 1.3 * tolOf(kk);
        if (wallOf[k] >= 0) { const wl = walls[wallOf[k]]; if (Math.abs(W[kk * 3] * wl.n[0] + W[kk * 3 + 2] * wl.n[2] - wl.s) < t && (lab[kk] === OTHER || lab[kk] === wl.ax)) { wallOf[kk] = wallOf[k]; wl.cells.push(kk); st.push(kk); } }
        else if (floorCell[k]) { if (Math.abs(W[kk * 3 + 1]) < 0.6 * t && (lab[kk] === OTHER || lab[kk] === 0)) { floorCell[kk] = 1; st.push(kk); } }
        else if (ceilCell[k]) { if (Math.abs(W[kk * 3 + 1] - ceilH) < t && (lab[kk] === OTHER || lab[kk] === 1)) { ceilCell[kk] = 1; st.push(kk); } } } } }
  // 天际线（墙平面坐标 t-y），空缺处按遮挡插值
  for (const wl of walls) {
    const bt = Math.min(indoor ? 0.25 : 1.2, Math.max(indoor ? 0.04 : 0.15, 0.006 * wl.md)); const ts = wl.cells.map((k) => W[k * 3] * wl.tv[0] + W[k * 3 + 2] * wl.tv[2]);
    let t0 = pctl(ts, 0.005), t1 = pctl(ts, 0.995); const nb = Math.max(2, Math.ceil((t1 - t0) / bt) + 1); const buckets = Array.from({ length: nb }, () => []);
    wl.cells.forEach((k, i) => { const b = Math.min(nb - 1, Math.max(0, Math.floor((ts[i] - t0) / bt))); buckets[b].push(W[k * 3 + 1]); });
    let top = buckets.map((b) => (b.length >= 2 ? pctl(b, 0.95) : NaN));
    // 插值空桶
    for (let b = 0; b < nb; b++) if (isNaN(top[b])) { let l = b - 1; while (l >= 0 && isNaN(top[l])) l--; let r = b + 1; while (r < nb && isNaN(top[r])) r++; top[b] = l >= 0 && r < nb ? top[l] + (top[r] - top[l]) * (b - l) / (r - l) : l >= 0 ? top[l] : r < nb ? top[r] : wallMinH; }
    // 中值 + 吸附天花板
    top = top.map((v, b) => { const a = [top[Math.max(0, b - 1)], v, top[Math.min(nb - 1, b + 1)]].sort((p, q) => p - q); return a[1]; });
    if (ceilH) top = top.map((v) => (v > ceilH - 0.3 ? ceilH : Math.min(v, ceilH)));
    wl.t0 = t0; wl.t1 = t1; wl.tb0 = t0; wl.bt = bt; wl.top = top;
  }
  // 墙角吸附：与非平行墙相交时把端点延伸到交线
  for (const A of walls) for (const B of walls) {
    if (A === B) continue; const det = A.n[0] * B.n[2] - A.n[2] * B.n[0]; if (Math.abs(det) < 0.5) continue;
    const px = (A.s * B.n[2] - B.s * A.n[2]) / det, pz = (A.n[0] * B.s - B.n[0] * A.s) / det;
    const tA = px * A.tv[0] + pz * A.tv[2], tB = px * B.tv[0] + pz * B.tv[2]; const tol = indoor ? 0.9 : 5;
    if (tB < B.t0 - tol || tB > B.t1 + tol) continue;
    if (Math.abs(tA - A.t0) < tol && Math.abs(tA - A.t0) <= Math.abs(tA - A.t1)) A.t0 = tA;
    else if (Math.abs(tA - A.t1) < tol) A.t1 = tA;
  }
  stats.walls = walls.length;
  // ===== 9) 物体：分层浮雕（relief，默认）或 体块概括/贴合轮廓 =====
  let pieces = [], cylPrims = []; const pieceOf = new Int32Array(N).fill(-1);
  if (o.style === 'relief') { const rr = reliefPieces({ o, indoor, gw, gh, N, D, Ds, W, NW, nValid, valid, floorCell, ceilCell, ceilH, walls, wallOf, segs, seg, AXD, camPos, camH, ray, dist, stats, cellRGB }); pieces = rr.pieces; cylPrims = rr.cylPrims || []; }
  else {
  const rawPieces = [];
  const free = (k) => valid[k] && !floorCell[k] && !ceilCell[k] && wallOf[k] < 0 && W[k * 3 + 1] > 0.03;
  const cont = (a, b) => Math.abs(1 / D[a] - 1 / D[b]) < 0.035 / Math.min(D[a], D[b]);
  for (let k0 = 0; k0 < N; k0++) {
    if (!free(k0) || pieceOf[k0] >= 0) continue; const id = rawPieces.length; const st = [k0], cells = []; pieceOf[k0] = id;
    while (st.length) { const k = st.pop(); cells.push(k); const i = k % gw, j = (k / gw) | 0; for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const ni = i + di, nj = j + dj; if (ni < 0 || nj < 0 || ni >= gw || nj >= gh) continue; const kk = nj * gw + ni; if (pieceOf[kk] >= 0 || !free(kk) || !cont(k, kk)) continue; pieceOf[kk] = id; st.push(kk); } }
    rawPieces.push(cells);
  }
  const minPiece = Math.max(o.minPieceCells, Math.round(N * 0.0003));
  // 每个格子的最终位置：属于物体平面片的严格拍平到平面，其它用平滑深度
  const Pos = Float32Array.from(W); const planeOf = new Int32Array(N).fill(-1);
  const snapTo = (k, nrm, d0) => { const i = k % gw, j = (k / gw) | 0; const r = ray(i + 0.5, j + 0.5); const den = r[0] * nrm[0] + r[1] * nrm[1] + r[2] * nrm[2]; if (Math.abs(den) < 0.08) return false; const t = (d0 - (camPos[0] * nrm[0] + camPos[1] * nrm[1] + camPos[2] * nrm[2])) / den; if (t <= 0) return false; const px = camPos[0] + r[0] * t, py = camPos[1] + r[1] * t, pz = camPos[2] + r[2] * t; const dd = Math.hypot(px - camPos[0], py - camPos[1], pz - camPos[2]); if (Math.abs(dd - dist(k)) > 0.25 * dist(k)) return false; Pos[k * 3] = px; Pos[k * 3 + 1] = py; Pos[k * 3 + 2] = pz; return true; };
  for (const s of segs) { if (s.floor || s.ceil || s.wall != null) continue; for (const k of s.cells) if (pieceOf[k] >= 0 && snapTo(k, AXD[s.ax], s.off)) planeOf[k] = s.id; }
  // ===== 10) 生成几何 =====
  // ---- 墙 ----
  const wallThick = indoor ? 0.16 : 6;
  walls.forEach((wl, wi) => {
    const n = wl.n, tv = wl.tv; const nb = wl.top.length; const span = wl.t1 - wl.t0; if (span < wallMinL * 0.8) return;
    const topAt = (t) => wl.top[Math.min(nb - 1, Math.max(0, Math.floor((t - wl.tb0) / wl.bt)))];
    const pts = [[wl.t0, topAt(wl.t0)]]; for (let b = 0; b < nb; b++) { const t = wl.tb0 + wl.bt * (b + 0.5); if (t > wl.t0 + 1e-3 && t < wl.t1 - 1e-3) pts.push([t, wl.top[b]]); } pts.push([wl.t1, topAt(wl.t1)]);
    const keep = dpIndices(pts, guide ? Math.min(1.5, Math.max(0.05, 0.014 * wl.md)) : Math.min(0.5, Math.max(0.02, 0.005 * wl.md))); let sk = keep.map((i) => pts[i]); if (guide) sk = stepSkyline(sk);
    const P3 = (t, y, back) => [n[0] * (wl.s - (back ? wallThick : 0)) + tv[0] * t, y, n[2] * (wl.s - (back ? wallThick : 0)) + tv[2] * t];
    const V = [], I = [], L = []; const add = (p) => { V.push(p[0], p[1], p[2]); return V.length / 3 - 1; };
    const quad = (a, b, c, d) => { I.push(a, b, c, a, c, d); };
    const fb = [], ft = [], bb = [], btp = [];
    for (const [t, y] of sk) { fb.push(add(P3(t, 0, false))); ft.push(add(P3(t, y, false))); bb.push(add(P3(t, 0, true))); btp.push(add(P3(t, y, true))); }
    for (let q = 0; q < sk.length - 1; q++) { quad(fb[q], fb[q + 1], ft[q + 1], ft[q]); quad(bb[q + 1], bb[q], btp[q], btp[q + 1]); quad(ft[q], ft[q + 1], btp[q + 1], btp[q]); }
    const e = sk.length - 1; quad(bb[0], fb[0], ft[0], btp[0]); quad(fb[e], bb[e], btp[e], ft[e]);
    const seg2 = (a, b) => { L.push(V[a * 3], V[a * 3 + 1], V[a * 3 + 2], V[b * 3], V[b * 3 + 1], V[b * 3 + 2]); };
    for (let q = 0; q < sk.length - 1; q++) { seg2(ft[q], ft[q + 1]); seg2(btp[q], btp[q + 1]); seg2(fb[q], fb[q + 1]); }
    seg2(fb[0], ft[0]); seg2(fb[e], ft[e]); seg2(bb[0], btp[0]); seg2(bb[e], btp[e]);
    for (let q = 0; q <= e; q++) { const turn = q === 0 || q === e || Math.abs(sk[q][1] - sk[Math.max(0, q - 1)][1]) > 0.02 || Math.abs(sk[q][1] - sk[Math.min(e, q + 1)][1]) > 0.02; if (turn) seg2(ft[q], btp[q]); }
    pieces.push({ sub: 'wall', V, I, L, wall: wi, plane: { n, s: wl.s } });
  });
  // ---- 物体 ----
  // 每个物体块拆成“区域”：平面片（任意朝向）或沿主方向 e 的深度层级（曲面/杂乱表面按深度量化成台阶面）
  // 每个区域单独沿 e 拉伸到共同的背面 → 干净的阶梯状实体，正面轮廓与原图一致
  const pieceIndex = new Int32Array(N).fill(-1); const regOf = new Int32Array(N).fill(-1); const regPlane = new Map(); let levelId = 1000000;
  for (const s of segs) regPlane.set(s.id, { n: AXD[s.ax], off: s.off });
  const primMesh = (p) => { const V = [], I = []; if (p.type === 'cyl') { const n = 20, y0 = p.c[1] - p.h / 2, y1 = p.c[1] + p.h / 2; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; V.push(p.c[0] + Math.cos(a) * p.r, y0, p.c[2] + Math.sin(a) * p.r, p.c[0] + Math.cos(a) * p.r, y1, p.c[2] + Math.sin(a) * p.r); } for (let i = 0; i < n; i++) { const j = (i + 1) % n; I.push(i * 2, j * 2, j * 2 + 1, i * 2, j * 2 + 1, i * 2 + 1); } for (let i = 1; i < n - 1; i++) I.push(1, i * 2 + 1, (i + 1) * 2 + 1, 0, (i + 1) * 2, i * 2); }
    else { const [hx, hy, hz] = p.s.map((v) => v / 2); for (const [x, y, z] of [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]) V.push(p.c[0] + x * hx, p.c[1] + y * hy, p.c[2] + z * hz); I.push(0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6, 0, 4, 5, 0, 5, 1, 3, 2, 6, 3, 6, 7, 0, 3, 7, 0, 7, 4, 1, 5, 6, 1, 6, 2); }
    return { V, I }; };
  // 简单体是否“解释得了”原图：从原图机位光栅化候选几何，与该物体的深度比较（覆盖且深度相近的比例 − 遮挡到别处的比例）
  const RtG = [Rw[0], Rw[3], Rw[6], Rw[1], Rw[4], Rw[7], Rw[2], Rw[5], Rw[8]];
  const fitScore = (meshes, cells, inP, wOver = 0.7) => {
    const ms = meshes.filter((m) => m && m.I && m.I.length).map((m) => ({ V: m.V, I: m.I, owner: 0 })); if (!ms.length) return -1;
    const rb = rasterize(ms, { W: gw, H: gh, f, cx, cy, pos: camPos, Rt: RtG }); let good = 0, over = 0;
    for (const k of cells) { if (rb.id[k] < 0) continue; const ti = 1 / D[k]; if (Math.abs(rb.iz[k] - ti) < 0.09 * ti) good++; }
    for (let k = 0; k < N; k++) { if (rb.id[k] < 0 || inP(k)) continue; if (!valid[k] || floorCell[k] && rb.iz[k] > 1.04 / D[k] || rb.iz[k] > 1.1 / D[k]) over++; }
    const sc = (good - wOver * over) / cells.length; if (o.debugFit) (stats.fit || (stats.fit = [])).push([meshes[0] && meshes[0].mode || (meshes.length > 1 ? 'multi' : 'prim'), cells.length, +(good / cells.length).toFixed(2), +(over / cells.length).toFixed(2)]); return sc; };
  const FIT_OK = 0.5;
  // 背后表面距离（沿水平方向 e）：用于限制物体向后补全的厚度，不穿进墙/背景
  const gapBack = (cells, inP, e, P0) => { const gaps = []; for (const k of cells) { const i = k % gw; for (const kk of [i + 1 < gw ? k + 1 : -1, i > 0 ? k - 1 : -1, k + gw < N ? k + gw : -1, k - gw >= 0 ? k - gw : -1]) { if (kk < 0 || inP(kk) || !valid[kk] || D[kk] < D[k] * 1.03) continue;
      let g; const wi = wallOf[kk]; if (wi >= 0) { const wl = walls[wi]; const den = e[0] * wl.n[0] + e[2] * wl.n[2]; if (den > -0.3) continue; g = (wl.s - (P0[k * 3] * wl.n[0] + P0[k * 3 + 2] * wl.n[2])) / den; }
      else g = (W[kk * 3] - P0[k * 3]) * e[0] + (W[kk * 3 + 1] - P0[k * 3 + 1]) * e[1] + (W[kk * 3 + 2] - P0[k * 3 + 2]) * e[2];
      if (g > 0.03) gaps.push(g); } } return gaps.length >= 4 ? pctl(gaps, 0.25) : Infinity; };
  // 俯视高度场 → 分层多边形棱柱（家具、台子、栏杆、摊位等落地物体）
  const prismPiece = (cells, e, tHid) => {
    const md = pctl(cells.map(dist), 0.5); const csk = guide ? 0.016 : 0.011; let cs = indoor ? Math.min(0.3, Math.max(0.03, csk * md)) : Math.min(1.2, Math.max(0.08, csk * md));
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const k of cells) { const x = W[k * 3], z = W[k * 3 + 2]; for (const s of [0, tHid]) { x0 = Math.min(x0, x + e[0] * s); x1 = Math.max(x1, x + e[0] * s); z0 = Math.min(z0, z + e[2] * s); z1 = Math.max(z1, z + e[2] * s); } }
    while (((x1 - x0) / cs + 4) * ((z1 - z0) / cs + 4) > 250000) cs *= 1.3;
    x0 -= 2 * cs; z0 -= 2 * cs; const RW = Math.ceil((x1 - x0) / cs) + 3, RH = Math.ceil((z1 - z0) / cs) + 3; const Hm = new Float32Array(RW * RH).fill(-9);
    const steps = Math.ceil(tHid / cs);
    for (const k of cells) { const x = W[k * 3], z = W[k * 3 + 2], y = W[k * 3 + 1]; for (let s = 0; s <= steps; s++) { const ix = Math.floor((x + e[0] * s * cs - x0) / cs), iz = Math.floor((z + e[2] * s * cs - z0) / cs); if (ix < 0 || iz < 0 || ix >= RW || iz >= RH) continue; const q = iz * RW + ix; if (y > Hm[q]) Hm[q] = y; } }
    // 闭运算补洞 + 中值平滑 + 去孤立点
    for (let it = 0; it < 2; it++) { const T = Hm.slice(); for (let j = 1; j < RH - 1; j++) for (let i = 1; i < RW - 1; i++) { const q = j * RW + i; const nb = []; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { if (!di && !dj) continue; const v = T[q + dj * RW + di]; if (v > -9) nb.push(v); } if (T[q] <= -9 && nb.length >= 5) { nb.sort((a, b) => a - b); Hm[q] = nb[nb.length >> 1]; } else if (T[q] > -9 && nb.length <= 1) Hm[q] = -9; else if (T[q] > -9 && nb.length >= 4) { nb.push(T[q]); nb.sort((a, b) => a - b); Hm[q] = nb[nb.length >> 1]; } } }
    const hs = []; for (let q = 0; q < Hm.length; q++) if (Hm[q] > -9) hs.push(Hm[q]); if (hs.length < 4) return null;
    const ysP = cells.map((k) => W[k * 3 + 1]); let base = pctl(ysP, 0.02); if (base < (indoor ? 0.3 : 0.8)) base = 0;
    const sep = indoor ? Math.max(0.12, 0.02 * md) : Math.max(0.6, 0.03 * md);
    const groups = cluster1D(hs, guide ? sep * 1.6 : sep, guide ? 2 : 3, guide ? 0.15 : 0.08); const levels = groups.map((g) => pctl(g, 0.8)).sort((a, b) => a - b);
    const thr = levels.map((h, L) => (L === 0 ? -8 : (levels[L - 1] + h) / 2));
    const V = [], I = [], L = []; const add = (px, py, y) => { V.push(x0 + px * cs, y, z0 + py * cs); return V.length / 3 - 1; };
    for (let Lv = 0; Lv < levels.length; Lv++) {
      const y0 = Lv === 0 ? base : levels[Lv - 1], y1 = levels[Lv]; if (y1 - y0 < 0.02) continue;
      let mask = new Uint8Array(RW * RH); for (let q = 0; q < Hm.length; q++) if (Hm[q] > -9 && Hm[q] >= thr[Lv]) mask[q] = 1;
      mask = morph(morph(mask, RW, RH, 'dilate'), RW, RH, 'erode'); mask = morph(morph(mask, RW, RH, 'erode'), RW, RH, 'dilate'); // 闭 + 开：去毛刺、补缝
      dropSmall(mask, RW, RH, Math.max(6, Math.round((guide ? (indoor ? 0.12 : 3) : (indoor ? 0.035 : 0.8)) / (cs * cs))));
      const loops = traceLoops(mask, RW, RH).filter((l) => Math.abs(l.area) >= 4).map((l) => { const pts = orthogonalize(simplifyClosed(l.pts, guide ? 2.0 : 1.25), guide ? 20 : 14); return { pts, area: polyArea(pts) }; }).filter((l) => Math.abs(l.area) >= 3);
      for (const g of triangulateLoops(loops)) {
        const top = g.pts.map(([px, py]) => add(px, py, y1)); for (let t = 0; t < g.tris.length; t += 3) I.push(top[g.tris[t]], top[g.tris[t + 1]], top[g.tris[t + 2]]);
        if (Lv === 0 && base > 0.05) { const bot = g.pts.map(([px, py]) => add(px, py, y0)); for (let t = 0; t < g.tris.length; t += 3) I.push(bot[g.tris[t]], bot[g.tris[t + 2]], bot[g.tris[t + 1]]); }
        for (const ring of [g.outer, ...g.holes]) { const n = ring.length; const tv = ring.map(([px, py]) => add(px, py, y1)), bv = ring.map(([px, py]) => add(px, py, y0));
          for (let i = 0; i < n; i++) { const j = (i + 1) % n; I.push(bv[i], bv[j], tv[j], bv[i], tv[j], tv[i]); const P = (v) => [V[v * 3], V[v * 3 + 1], V[v * 3 + 2]]; L.push(...P(tv[i]), ...P(tv[j]), ...P(bv[i]), ...P(bv[j]));
            const a = ring[(i - 1 + n) % n], b = ring[i], c = ring[j]; const v1 = [b[0] - a[0], b[1] - a[1]], v2 = [c[0] - b[0], c[1] - b[1]]; const cosA = (v1[0] * v2[0] + v1[1] * v2[1]) / ((Math.hypot(...v1) * Math.hypot(...v2)) || 1); if (cosA < 0.8) L.push(...P(bv[i]), ...P(tv[i])); } }
      }
    }
    return I.length ? { V, I, L } : null;
  };
  rawPieces.forEach((cells0, rid) => {
    if (cells0.length < minPiece) return;
    // 开运算：去掉宽度 < 3 格的细条（栏杆、电线、细杆）
    const inRaw = (k) => pieceOf[k] === rid; const nb4 = (k) => { const i = k % gw; return [i + 1 < gw ? k + 1 : -1, i > 0 ? k - 1 : -1, k + gw < N ? k + gw : -1, k - gw >= 0 ? k - gw : -1]; };
    const er = new Set(); for (const k of cells0) if (nb4(k).every((q) => q >= 0 && inRaw(q))) er.add(k);
    const cells = cells0.filter((k) => er.has(k) || nb4(k).some((q) => q >= 0 && er.has(q)));
    const keepSet = new Set(cells); for (const k of cells0) if (!keepSet.has(k)) pieceOf[k] = -2;
    if (cells.length < minPiece) { for (const k of cells) pieceOf[k] = -2; return; }
    const inP = (k) => pieceOf[k] === rid;
    // 立柱/灯杆/树干等细高物体 → 圆柱（俯视点能拟合成圆时用拟合结果，否则按宽度估计）；正面是平面的 → 方柱
    { const ys = cells.map((k) => W[k * 3 + 1]); let yb = pctl(ys, 0.02), yt = pctl(ys, 0.98); const xs = cells.map((k) => W[k * 3]), zs = cells.map((k) => W[k * 3 + 2]);
      const xr = pctl(xs, 0.97) - pctl(xs, 0.03), zr = pctl(zs, 0.97) - pctl(zs, 0.03); const wid = Math.max(xr, zr); const circ = fitCircle(xs, zs);
      const good = circ && circ.r > 0.05 && circ.r < (indoor ? 0.8 : 2.0) && circ.rms < 0.18 * circ.r + 0.02 && circ.cover > 0.9 && yt - yb > 2.2 * wid && yt - yb > (indoor ? 1.0 : 2.0);
      const tallNarrow = yt - yb > (indoor ? 1.2 : 2.5) && yt - yb > 3 * wid && wid > 0.04;
      if (good || tallNarrow) {
        if (yb < (indoor ? 0.5 : 1.0)) yb = 0; if (ceilH && yt > ceilH - 0.5) yt = ceilH;
        const cnt0 = new Map(); for (const k of cells) { const s = planeOf[k]; if (s >= 0 && segs[s].ax >= 2) cnt0.set(s, (cnt0.get(s) || 0) + 1); } let ds = null, dn = 0; for (const [s, c] of cnt0) if (c > dn) { dn = c; ds = segs[s]; }
        let mx = 0, mz = 0; for (const k of cells) { mx += W[k * 3]; mz += W[k * 3 + 2]; } mx /= cells.length; mz /= cells.length;
        let cp;
        if (!good && ds && dn > cells.length * 0.5) { const n = AXD[ds.ax]; const tw = Math.abs(n[0]) > 0.5 ? zr : xr; const d = Math.max(0.08, Math.min(tw, indoor ? 0.8 : 3)); cp = { type: 'box', kind: 'object', c: [mx - n[0] * d / 2, (yb + yt) / 2, mz - n[2] * d / 2], s: [Math.abs(n[0]) > 0.5 ? d : tw, yt - yb, Math.abs(n[0]) > 0.5 ? tw : d], ry: 0 }; }
        else if (good) cp = { type: 'cyl', kind: 'object', c: [circ.cx, (yb + yt) / 2, circ.cz], r: circ.r, h: yt - yb };
        else { const r = Math.max(0.04, wid / 2); const hx = mx - camPos[0], hz = mz - camPos[2], hl = Math.hypot(hx, hz) || 1; cp = { type: 'cyl', kind: 'object', c: [mx + hx / hl * r, (yb + yt) / 2, mz + hz / hl * r], r, h: yt - yb }; }
        if (!guide || fitScore([primMesh(cp)], cells, inP) >= FIT_OK) { cylPrims.push(cp); for (const k of cells) pieceOf[k] = -2; return; } } }
    // 植物/树冠：绿色占比高 → 低多边形椭球（白模常用的“球形植物”），树冠离地较高时补一根树干
    if (input.rgb) { const isG = (k) => { const r = cellRGB[k * 3], gg = cellRGB[k * 3 + 1], b = cellRGB[k * 3 + 2]; const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b); const sat = mx > 0 ? (mx - mn) / mx : 0; return gg >= r * 0.98 && gg >= b * 0.9 && sat > 0.16 && mx > 0.1; };
      const gc0 = cells.filter(isG);
      if (gc0.length / cells.length > 0.45) {
        // 一排树/多盆植物常被深度连成一块：按俯视位置递归切分，每簇一个球
        const maxSz = indoor ? 1.4 : 7; const clusters = []; const splitC = (arr, depth) => { const xs = arr.map((k) => W[k * 3]), zs = arr.map((k) => W[k * 3 + 2]); const xr = pctl(xs, 0.97) - pctl(xs, 0.03), zr = pctl(zs, 0.97) - pctl(zs, 0.03);
          if ((xr <= maxSz && zr <= maxSz) || depth > 5 || arr.length < 24) { clusters.push(arr); return; } const useX = xr >= zr; const vs = useX ? xs : zs; const sorted = Float64Array.from(vs).sort(); let cut = sorted[sorted.length >> 1], gapBest = 0;
          for (let q = Math.floor(sorted.length * 0.15); q < Math.floor(sorted.length * 0.85); q++) { const g = sorted[q + 1] - sorted[q]; if (g > gapBest) { gapBest = g; cut = (sorted[q] + sorted[q + 1]) / 2; } }
          splitC(arr.filter((k, q) => vs[q] < cut), depth + 1); splitC(arr.filter((k, q) => vs[q] >= cut), depth + 1); };
        splitC(gc0, 0); const candP = [], candC = [];
        for (const gc of clusters) {
          if (gc.length < 10) continue;
          const xs = gc.map((k) => W[k * 3]), ys = gc.map((k) => W[k * 3 + 1]), zs = gc.map((k) => W[k * 3 + 2]);
          const xa = pctl(xs, 0.05), xb = pctl(xs, 0.95), ya = Math.max(0, pctl(ys, 0.04)), yb2 = pctl(ys, 0.97), za = pctl(zs, 0.05), zb = pctl(zs, 0.95);
          let mx = 0, mz = 0; for (let q = 0; q < gc.length; q++) { mx += xs[q]; mz += zs[q]; } mx /= gc.length; mz /= gc.length; const hx = mx - camPos[0], hz = mz - camPos[2], hl = Math.hypot(hx, hz) || 1;
          // 半径按“横向宽度”算（深度方向的噪声很大，不能用），球心放在可见前表面之后 0.5 个半径
          const lat = gc.map((k) => (W[k * 3] * -hz + W[k * 3 + 2] * hx) / hl); let rh = (pctl(lat, 0.95) - pctl(lat, 0.05)) / 2, ry = (yb2 - ya) / 2; ry = Math.min(Math.max(ry, 0.65 * rh), 1.8 * rh); rh = Math.max(rh, ry / 1.8);
          if (rh < (indoor ? 0.06 : 0.25)) continue;
          const cx3 = mx + hx / hl * rh * 0.5, cz3 = mz + hz / hl * rh * 0.5, cy3 = Math.max(ry * 0.9, (ya + yb2) / 2);
          const ico = icosphere(); const V = [], I = ico.I.slice(), L = [];
          for (let q = 0; q < ico.V.length; q += 3) V.push(cx3 + ico.V[q] * rh, cy3 + ico.V[q + 1] * ry, cz3 + ico.V[q + 2] * rh);
          const seen = new Set(); for (let t = 0; t < I.length; t += 3) for (let e2 = 0; e2 < 3; e2++) { const a = I[t + e2], b = I[t + (e2 + 1) % 3]; const key = a < b ? a * 1000 + b : b * 1000 + a; if (seen.has(key)) continue; seen.add(key); L.push(V[a * 3], V[a * 3 + 1], V[a * 3 + 2], V[b * 3], V[b * 3 + 1], V[b * 3 + 2]); }
          const yBot = cy3 - ry; if (yBot > (indoor ? 0.5 : 1.2)) candC.push({ type: 'cyl', kind: 'object', c: [cx3, yBot / 2 + 0.02, cz3], r: Math.max(0.03, Math.min(indoor ? 0.06 : 0.25, rh * 0.12)), h: yBot + 0.04 });
          candP.push({ sub: 'object', mode: 'blob', V, I, L, cells: gc });
        }
        if (candP.length && (!guide || fitScore([...candP, ...candC.map(primMesh)], cells, inP, 0.4) >= FIT_OK - 0.1)) { pieces.push(...candP); cylPrims.push(...candC); for (const k of cells) pieceIndex[k] = -3; return; }
      } }
    if (guide && cells.length < Math.max(minPiece * 2, N * 0.0012)) { for (const k of cells) pieceOf[k] = -2; return; } // 远处的小碎块：对引导视频是干扰，直接去掉
    // 落地、偏矮、或能看到顶面的物体 → 俯视高度场分层棱柱；其余（人、植物、招牌、立面附属物）→ 正面沿 e 拉伸
    { const ysP = cells.map((k) => W[k * 3 + 1]); const yb = pctl(ysP, 0.02), yt = pctl(ysP, 0.98); const hgt = yt - Math.max(0, yb);
      let upN = 0; for (const k of cells) if (nValid[k] && NW[k * 3 + 1] > 0.75) upN++; const upFrac = upN / cells.length;
      let sx = 0, sz = 0; for (const k of cells) { sx += W[k * 3] - camPos[0]; sz += W[k * 3 + 2] - camPos[2]; } const eH = Math.abs(sx) > Math.abs(sz) ? [Math.sign(sx), 0, 0] : [0, 0, Math.sign(sz) || -1];
      const pH = cells.map((k) => W[k * 3] * eH[0] + W[k * 3 + 2] * eH[2]); const spanH = pctl(pH, 0.98) - pctl(pH, 0.02);
      if (yb < (indoor ? 0.35 : 0.9) && (guide || (hgt < (indoor ? 2.6 : 7) && (upFrac >= 0.12 || spanH > 0.9 * hgt)))) {
        const q = [eH[2], 0, -eH[0]]; const pq = cells.map((k) => W[k * 3] * q[0] + W[k * 3 + 2] * q[2]); const wPerp = pctl(pq, 0.97) - pctl(pq, 0.03);
        const gB = gapBack(cells, inP, eH, W); const target = Math.min(indoor ? 1.6 : 12, Math.max(indoor ? 0.2 : 0.6, 0.55 * (guide ? Math.max(wPerp, Math.min(hgt, wPerp * 2)) : wPerp)));
        const tHid = Math.max(0, Math.min(target - spanH, gB < Infinity ? gB * 0.95 : Infinity));
        const pr = prismPiece(cells, eH, tHid);
        if (pr && (!guide || fitScore([pr], cells, inP) >= FIT_OK)) { pieces.push({ sub: 'object', mode: 'prism', V: pr.V, I: pr.I, L: pr.L, cells }); for (const k of cells) pieceIndex[k] = -3; return; }
      } }
    if (guide) { // 引导模式：其余不规则物体（人、招牌、立面附属物、雕塑……）统一用一个盒体概括
      const xs = cells.map((k) => W[k * 3]), ys = cells.map((k) => W[k * 3 + 1]), zs = cells.map((k) => W[k * 3 + 2]);
      let x0 = pctl(xs, 0.04), x1 = pctl(xs, 0.96), y0 = pctl(ys, 0.03), y1 = pctl(ys, 0.97), z0 = pctl(zs, 0.04), z1 = pctl(zs, 0.96); if (y0 < (indoor ? 0.3 : 0.8)) y0 = 0;
      let sx = 0, sz = 0; for (const k of cells) { sx += W[k * 3] - camPos[0]; sz += W[k * 3 + 2] - camPos[2]; } const eH = Math.abs(sx) > Math.abs(sz) ? [Math.sign(sx), 0, 0] : [0, 0, Math.sign(sz) || -1];
      const along = Math.abs(eH[0]) > 0.5 ? x1 - x0 : z1 - z0, across = Math.abs(eH[0]) > 0.5 ? z1 - z0 : x1 - x0;
      const gB = gapBack(cells, inP, eH, W); const want = Math.min(indoor ? 1.2 : 10, Math.max(indoor ? 0.15 : 0.5, 0.5 * across)); const add = Math.max(0, Math.min(want - along, gB < Infinity ? gB * 0.95 : Infinity));
      if (eH[0] > 0) x1 += add; else if (eH[0] < 0) x0 -= add; else if (eH[2] > 0) z1 += add; else z0 -= add;
      const bx = { type: 'box', kind: 'object', c: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], s: [Math.max(0.05, x1 - x0), Math.max(0.05, y1 - y0), Math.max(0.05, z1 - z0)], ry: 0 };
      if (fitScore([primMesh(bx)], cells, inP) >= FIT_OK) { cylPrims.push(bx); for (const k of cells) pieceOf[k] = -2; return; }
      // 简单体都解释不了（不规则物体、大片连在一起的场景）→ 平滑浮雕块，保证与原图一致
      const cards = cardPieces({ gw, gh, N, f, cx, cy, D, indoor, inP, camPos, seed: 977 + rid, toWorld: (p) => { const w = mulVec(Rw, p[0], p[1], p[2]); return [w[0] + camPos[0], w[1] + camPos[1], w[2] + camPos[2]]; }, rotN: (n) => mulVec(Rw, n[0], n[1], n[2]) }, cells);
      if (cards.length) { for (const cd of cards) pieces.push({ sub: 'object', mode: 'card', V: cd.V, I: cd.I, L: cd.L, cells: cd.cells }); stats.cards = (stats.cards || 0) + cards.length; } else cylPrims.push(bx);
      for (const k of cells) pieceOf[k] = -2; return;
    }
    // 主方向：最大的竖直平面片的反法线；否则 = 视线方向的水平分量吸附到曼哈顿轴
    const cnt = new Map(); for (const k of cells) { const s = planeOf[k]; if (s >= 0) cnt.set(s, (cnt.get(s) || 0) + 1); }
    let dom = null, domN = 0; for (const [s, c] of cnt) if (segs[s].ax >= 2 && c > domN) { dom = segs[s]; domN = c; }
    let e; let upward = false;
    const highFrac = ceilH ? cells.filter((k) => Pos[k * 3 + 1] > ceilH - 0.9).length / cells.length : 0;
    let downN = 0; for (const [s, c] of cnt) if (segs[s].ax === 1) downN += c;
    if (ceilH && highFrac > 0.6 && downN > cells.length * 0.25) { e = [0, 1, 0]; upward = true; }
    else if (dom && domN >= cells.length * 0.3) e = AXD[dom.ax].map((x) => -x);
    else { let sx = 0, sz = 0; for (const k of cells) { sx += Pos[k * 3] - camPos[0]; sz += Pos[k * 3 + 2] - camPos[2]; } e = Math.abs(sx) > Math.abs(sz) ? [Math.sign(sx), 0, 0] : [0, 0, Math.sign(sz) || -1]; }
    const dotE = (k) => Pos[k * 3] * e[0] + Pos[k * 3 + 1] * e[1] + Pos[k * 3 + 2] * e[2];
    // 平面片：只保留占比足够大的；其余格子做“深度层级”量化（最多 3 级，级差 ≥ sep）
    const bigPlane = new Set(); for (const [s, c] of cnt) if (c >= Math.max(12, 0.06 * cells.length)) bigPlane.add(s);
    const isPl = (k) => planeOf[k] >= 0 && bigPlane.has(planeOf[k]);
    const npc = cells.filter((k) => !isPl(k));
    const medD = pctl(cells.map(dist), 0.5); const sep = Math.max(indoor ? 0.25 : 1.5, 0.06 * medD);
    let centers = [];
    if (npc.length) {
      const ps = Float64Array.from(npc.map(dotE)).sort();
      const split = (a, b) => { // [a,b) 内最优二分（最小组内方差）
        const n = b - a; if (n < 16) return null; const pre = [0], pre2 = [0]; for (let i = a; i < b; i++) { pre.push(pre[pre.length - 1] + ps[i]); pre2.push(pre2[pre2.length - 1] + ps[i] * ps[i]); }
        const v = (i, j) => { const m = j - i; if (!m) return 0; const s = pre[j] - pre[i]; return pre2[j] - pre2[i] - s * s / m; };
        let best = null; for (let i = Math.max(1, Math.floor(n * 0.12)); i <= n - Math.max(1, Math.floor(n * 0.12)); i++) { const c = v(0, i) + v(i, n); if (!best || c < best.c) best = { c, i }; }
        if (!best) return null; const m1 = (pre[best.i] - pre[0]) / best.i, m2 = (pre[n] - pre[best.i]) / (n - best.i); if (m2 - m1 < sep) return null; return { at: a + best.i, m1, m2 };
      };
      const groups = [[0, ps.length]];
      for (let it = 0; it < 1; it++) { groups.sort((g1, g2) => (g2[1] - g2[0]) - (g1[1] - g1[0])); const g = groups[0]; const sp = split(g[0], g[1]); if (!sp || (sp.at - g[0]) < npc.length * 0.1 || (g[1] - sp.at) < npc.length * 0.1) break; groups.splice(0, 1, [g[0], sp.at], [sp.at, g[1]]); }
      centers = groups.map(([a, b]) => ps[(a + b) >> 1]).sort((x, y) => x - y);
    }
    const lvl = new Map(); for (const k of npc) { const p = dotE(k); let bi = 0; for (let c = 1; c < centers.length; c++) if (Math.abs(p - centers[c]) < Math.abs(p - centers[bi])) bi = c; lvl.set(k, bi); }
    for (let it = 0; it < 2; it++) { const upd = []; for (const k of npc) { const votes = new Array(centers.length).fill(0); const i = k % gw, j = (k / gw) | 0; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= gw || jj >= gh) continue; const q = jj * gw + ii; if (lvl.has(q)) votes[lvl.get(q)]++; } let b = lvl.get(k); for (let c = 0; c < votes.length; c++) if (votes[c] > votes[b]) b = c; if (b !== lvl.get(k) && votes[b] >= 5) upd.push([k, b]); } for (const [k, b] of upd) lvl.set(k, b); }
    // 每个层级的连通分量 → 区域；小区域并入相邻区域
    const regCells = [];
    for (const k0 of npc) { if (regOf[k0] >= 0) continue; const L0 = lvl.get(k0); const id = levelId++; const st = [k0], rc = []; regOf[k0] = id;
      while (st.length) { const k = st.pop(); rc.push(k); for (const q of nb4(k)) { if (q < 0 || !inP(q) || regOf[q] >= 0 || isPl(q) || lvl.get(q) !== L0 || !cont(k, q)) continue; regOf[q] = id; st.push(q); } }
      regPlane.set(id, { n: e, off: centers[L0], level: true }); regCells.push(rc); }
    for (const k of cells) if (isPl(k)) regOf[k] = planeOf[k];
    const minReg = Math.max(8, Math.round(cells.length * 0.03));
    for (const rc of regCells) { if (rc.length >= minReg) continue; const myId = regOf[rc[0]]; const tally = new Map(); for (const k of rc) for (const q of nb4(k)) { if (q < 0 || !inP(q) || regOf[q] === myId || !cont(k, q)) continue; tally.set(regOf[q], (tally.get(regOf[q]) || 0) + 1); } let best = -1, bn = 0; for (const [r, c] of tally) if (c > bn) { bn = c; best = r; } if (best >= 0) for (const k of rc) regOf[k] = best; }
    // 区域标签多数表决平滑（去锯齿），然后全部吸附到所属区域平面
    for (let it = 0; it < 2; it++) { const upd = []; for (const k of cells) { const tally = new Map(); const i = k % gw, j = (k / gw) | 0; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { if (!di && !dj) continue; const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= gw || jj >= gh) continue; const q = jj * gw + ii; if (!inP(q) || !cont(k, q)) continue; tally.set(regOf[q], (tally.get(regOf[q]) || 0) + 1); } let b = regOf[k], bn = tally.get(b) || 0; for (const [r, c] of tally) if (c > bn) { b = r; bn = c; } if (b !== regOf[k] && bn >= 5) upd.push([k, b]); } for (const [k, b] of upd) regOf[k] = b; }
    for (const k of cells) { const pl = regPlane.get(regOf[k]); snapTo(k, pl.n, pl.off); }
    const pe = cells.map(dotE); const p0 = pctl(pe, 0.02), p1 = pctl(pe, 0.98);
    let back;
    if (upward) back = ceilH;
    else {
      const q = [e[2], 0, -e[0]]; const pq = cells.map((k) => Pos[k * 3] * q[0] + Pos[k * 3 + 2] * q[2]); const wPerp = pctl(pq, 0.97) - pctl(pq, 0.03);
      const hgt = pctl(cells.map((k) => Pos[k * 3 + 1]), 0.97);
      const gaps = []; for (const k of cells) { for (const kk of nb4(k)) { if (kk < 0 || inP(kk) || !valid[kk] || D[kk] < D[k] * 1.03) continue;
        let g; const wi = wallOf[kk]; if (wi >= 0) { const wl = walls[wi]; const den = e[0] * wl.n[0] + e[2] * wl.n[2]; if (den > -0.3) continue; g = (wl.s - (Pos[k * 3] * wl.n[0] + Pos[k * 3 + 2] * wl.n[2])) / den; }
        else g = (W[kk * 3] - Pos[k * 3]) * e[0] + (W[kk * 3 + 1] - Pos[k * 3 + 1]) * e[1] + (W[kk * 3 + 2] - Pos[k * 3 + 2]) * e[2];
        if (g > 0.03) gaps.push(g); } }
      const gBack = gaps.length >= 4 ? pctl(gaps, 0.25) : Infinity;
      const minD = indoor ? 0.22 : 0.6, maxD = indoor ? 1.8 : 14;
      const target = Math.min(maxD, Math.max(minD, 0.55 * Math.max(wPerp, Math.min(hgt, wPerp * 1.5))));
      back = p1 + Math.max(0.03, target - (p1 - p0)); if (gBack < Infinity) back = Math.min(back, p1 + Math.max(0.02, gBack * 0.95));
    }
    // 三角形只连接同一区域的格子
    const vid = new Map(); const V = [], I = [];
    const vOf = (k) => { let v = vid.get(k); if (v === undefined) { v = V.length / 3; V.push(Pos[k * 3], Pos[k * 3 + 1], Pos[k * 3 + 2]); vid.set(k, v); } return v; };
    const link = (a, b) => regOf[a] === regOf[b] && cont(a, b);
    const tris = [];
    for (let j = 0; j < gh - 1; j++) for (let i = 0; i < gw - 1; i++) {
      const a = j * gw + i, b = a + 1, c = a + gw, d = c + 1; const A = inP(a), B = inP(b), C = inP(c), Dd = inP(d); const nIn = A + B + C + Dd; if (nIn < 3) continue;
      const ab = A && B && link(a, b), ac = A && C && link(a, c), bd = B && Dd && link(b, d), cd = C && Dd && link(c, d), bc = B && C && link(b, c), ad = A && Dd && link(a, d);
      if (nIn === 4 && ab && ac && bd && cd && bc) { tris.push([a, c, b], [b, c, d]); continue; }
      if (A && B && C && ab && ac && bc) tris.push([a, c, b]); else if (A && B && Dd && ab && bd && ad) tris.push([a, d, b]);
      if (B && C && Dd && bc && bd && cd) tris.push([b, c, d]); else if (A && C && Dd && ac && cd && ad) tris.push([a, c, d]);
    }
    if (tris.length < 4) return;
    const ec = new Map(); const ek = (u, v) => (u < v ? u * N + v : v * N + u);
    for (const t of tris) { I.push(vOf(t[0]), vOf(t[1]), vOf(t[2])); for (let q = 0; q < 3; q++) { const u = t[q], v = t[(q + 1) % 3]; const key = ek(u, v); const r = ec.get(key); if (r) r.n++; else ec.set(key, { n: 1, u, v }); } }
    const nf = V.length / 3; const bOf = (vi) => vi + nf;
    for (let vi = 0; vi < nf; vi++) { const x = V[vi * 3], y = V[vi * 3 + 1], z = V[vi * 3 + 2]; const t = Math.max(0, back - (x * e[0] + y * e[1] + z * e[2])); V.push(x + e[0] * t, y + e[1] * t, z + e[2] * t); }
    const nT = I.length; for (let q = 0; q < nT; q += 3) I.push(bOf(I[q]), bOf(I[q + 2]), bOf(I[q + 1]));
    const bnd = []; for (const r of ec.values()) if (r.n === 1) { const a = vid.get(r.u), b = vid.get(r.v); I.push(a, b, bOf(b), a, bOf(b), bOf(a)); bnd.push([r.u, r.v]); }
    for (const k of vid.keys()) pieceIndex[k] = pieces.length;
    pieces.push({ sub: upward ? 'ceiling' : 'object', V, I, L: [], cells, rid, e, back, vid, nf, bnd });
  });
  // ===== 11) 物体轮廓线 / 折边线（对偶网格上提取，再折线简化）=====
  for (const pc of pieces) {
    if (pc.sub === 'wall' || pc.mode === 'prism' || pc.mode === 'blob' || pc.mode === 'card') continue; const pIdx = pieces.indexOf(pc); const inP = (k) => pieceIndex[k] === pIdx;
    const edges = [[], []]; // 0 轮廓  1 区域分界（折边/台阶）
    for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
      const k = j * gw + i; if (!inP(k)) continue;
      { const kk = i + 1 < gw ? k + 1 : -1; if (kk < 0 || !inP(kk) || !cont(k, kk)) edges[0].push([i + 1, j, i + 1, j + 1]); else if (regOf[k] !== regOf[kk]) edges[1].push([i + 1, j, i + 1, j + 1]); }
      { const kk = i - 1 >= 0 ? k - 1 : -1; if (kk < 0 || !inP(kk)) edges[0].push([i, j, i, j + 1]); }
      { const kk = j + 1 < gh ? k + gw : -1; if (kk < 0 || !inP(kk) || !cont(k, kk)) edges[0].push([i, j + 1, i + 1, j + 1]); else if (regOf[k] !== regOf[kk]) edges[1].push([i, j + 1, i + 1, j + 1]); }
      { const kk = j - 1 >= 0 ? k - gw : -1; if (kk < 0 || !inP(kk)) edges[0].push([i, j, i + 1, j]); }
    }
    const cornerPos = (x, y) => { let sx = 0, sy = 0, sz = 0, c = 0, best = null; for (const [di, dj] of [[-1, -1], [0, -1], [-1, 0], [0, 0]]) { const i = x + di, j = y + dj; if (i < 0 || j < 0 || i >= gw || j >= gh) continue; const k = j * gw + i; if (!inP(k)) continue; if (best == null || D[k] < D[best]) best = k; } if (best == null) return null;
      for (const [di, dj] of [[-1, -1], [0, -1], [-1, 0], [0, 0]]) { const i = x + di, j = y + dj; if (i < 0 || j < 0 || i >= gw || j >= gh) continue; const k = j * gw + i; if (!inP(k) || regOf[k] !== regOf[best] || !cont(k, best)) continue; sx += Pos[k * 3]; sy += Pos[k * 3 + 1]; sz += Pos[k * 3 + 2]; c++; } return [sx / c, sy / c, sz / c]; };
    const e = pc.e, back = pc.back; const toBack = (p) => { const t = Math.max(0, back - (p[0] * e[0] + p[1] * e[1] + p[2] * e[2])); return [p[0] + e[0] * t, p[1] + e[1] * t, p[2] + e[2] * t]; };
    for (let type = 0; type < 2; type++) {
      for (const poly of chainEdges(edges[type])) {
        let plen = 0; for (let q = 1; q < poly.length; q++) plen += Math.hypot(poly[q][0] - poly[q - 1][0], poly[q][1] - poly[q - 1][1]); if (plen < (type ? 5 : 3)) continue;
        const keep = dpIndices(poly, type ? 1.3 : 1.0); const pts = keep.map((q) => poly[q]); const P3 = pts.map(([x, y]) => cornerPos(x, y));
        for (let q = 0; q < P3.length - 1; q++) { const a = P3[q], b = P3[q + 1]; if (!a || !b) continue; if (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > 0.25 * Math.max(1, Math.hypot(a[0], a[1] - camH, a[2]))) continue; pc.L.push(...a, ...b); if (type === 0) { const ab = toBack(a), bb = toBack(b); pc.L.push(...ab, ...bb); } }
        if (type === 0) for (let q = 0; q < P3.length; q++) { const a = P3[q]; if (!a) continue; const prev = pts[Math.max(0, q - 1)], cur = pts[q], next = pts[Math.min(pts.length - 1, q + 1)];
          let corner = q === 0 || q === pts.length - 1; if (!corner) { const v1 = [cur[0] - prev[0], cur[1] - prev[1]], v2 = [next[0] - cur[0], next[1] - cur[1]]; const c = (v1[0] * v2[0] + v1[1] * v2[1]) / ((Math.hypot(...v1) * Math.hypot(...v2)) || 1); corner = c < 0.8; }
          if (corner) { const b = toBack(a); if (Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) > 0.02) pc.L.push(...a, ...b); } }
      }
    }
  }
  } // 非浮雕模式结束
  // ===== 12) 图像直线：先把最终几何光栅化到拍摄机位（ID/深度/法线缓冲），再沿直线采样贴到所在的面上 =====
  const floorLines = [], ceilLines = []; let lineCount = 0; const cylLines = cylPrims.map(() => []);
  const cylMesh = (p) => { const V = [], I = []; if (p.type === 'cyl') { const n = 20, y0 = p.c[1] - p.h / 2, y1 = p.c[1] + p.h / 2; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; V.push(p.c[0] + Math.cos(a) * p.r, y0, p.c[2] + Math.sin(a) * p.r, p.c[0] + Math.cos(a) * p.r, y1, p.c[2] + Math.sin(a) * p.r); } for (let i = 0; i < n; i++) { const j = (i + 1) % n; I.push(i * 2, j * 2, j * 2 + 1, i * 2, j * 2 + 1, i * 2 + 1); } for (let i = 1; i < n - 1; i++) I.push(1, i * 2 + 1, (i + 1) * 2 + 1, 0, (i + 1) * 2, i * 2); }
    else { const [hx, hy, hz] = p.s.map((v) => v / 2); for (const [x, y, z] of [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]) V.push(p.c[0] + x * hx, p.c[1] + y * hy, p.c[2] + z * hz); I.push(0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6, 0, 4, 5, 0, 5, 1, 3, 2, 6, 3, 6, 7, 0, 3, 7, 0, 7, 4, 1, 5, 6, 1, 6, 2); }
    return { V, I }; };
  // 清爽线稿：只保留沿所在平面主轴方向（横平竖直）的线，或足够长的斜线；太短的纹理线去掉
  const lineOk = (n, a, b, len, md) => {
    const minL = Math.max(indoor ? 0.1 : 0.35, 0.012 * md), bigL = Math.max(indoor ? 0.9 : 3.5, 0.08 * md); if (len < minL) return false; if (len >= bigL) return true;
    const dx = (b[0] - a[0]) / len, dy = (b[1] - a[1]) / len, dz = (b[2] - a[2]) / len; const ca = Math.cos(10 * DEG);
    for (const ax of [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) { if (Math.abs(ax[0] * n[0] + ax[1] * n[1] + ax[2] * n[2]) > 0.5) continue; if (Math.abs(dx * ax[0] + dy * ax[1] + dz * ax[2]) > ca) return true; }
    return false;
  };
  if (o.lines && input.gray) {
    const G = input.gray; const segs2 = detectLines(G.data, G.w, G.h, { maxLines: 2600 });
    const RW = gw * 2, RH = gh * 2, f2 = f * 2; const Rt = [Rw[0], Rw[3], Rw[6], Rw[1], Rw[4], Rw[7], Rw[2], Rw[5], Rw[8]];
    const meshes = [], owners = []; const big = 400;
    meshes.push({ V: [-big, 0, -big, big, 0, -big, big, 0, big, -big, 0, big], I: [0, 1, 2, 0, 2, 3], owner: 0 }); owners.push({ t: 'floor' });
    if (ceilH) meshes.push({ V: [-big, ceilH, -big, big, ceilH, -big, big, ceilH, big, -big, ceilH, big], I: [0, 1, 2, 0, 2, 3], owner: 1 }); owners.push({ t: 'ceil' });
    pieces.forEach((pc, i) => { meshes.push({ V: pc.V, I: pc.I, owner: owners.length }); owners.push({ t: 'piece', i }); });
    cylPrims.forEach((p, i) => { const m = cylMesh(p); meshes.push({ V: m.V, I: m.I, owner: owners.length }); owners.push({ t: 'cyl', i }); });
    const rb = rasterize(meshes, { W: RW, H: RH, f: f2, cx: RW / 2, cy: RH / 2, pos: camPos, Rt });
    // 几何边缘附近不重复画线（轮廓线已经画了）
    const edge = new Uint8Array(RW * RH);
    for (let y = 0; y < RH; y++) for (let x = 0; x < RW; x++) { const k = y * RW + x; if (rb.id[k] < 0) { edge[k] = 1; continue; }
      for (const kk of [x + 1 < RW ? k + 1 : -1, y + 1 < RH ? k + RW : -1]) { if (kk < 0 || rb.id[kk] < 0) continue; const dn = rb.nrm[k * 3] * rb.nrm[kk * 3] + rb.nrm[k * 3 + 1] * rb.nrm[kk * 3 + 1] + rb.nrm[k * 3 + 2] * rb.nrm[kk * 3 + 2]; const dz = Math.abs(rb.iz[k] - rb.iz[kk]) / Math.max(rb.iz[k], rb.iz[kk]); if (rb.id[k] !== rb.id[kk] || Math.abs(dn) < 0.96 || dz > 0.03) { edge[k] = 1; edge[kk] = 1; } } }
    { const T = edge.slice(); for (let y = 1; y < RH - 1; y++) for (let x = 1; x < RW - 1; x++) { const k = y * RW + x; if (!T[k] && (T[k - 1] || T[k + 1] || T[k - RW] || T[k + RW])) edge[k] = 1; } }
    const p3 = (x, y, izv) => { const d = 1 / izv; const w = mulVec(Rw, (x - RW / 2) / f2 * d, -(y - RH / 2) / f2 * d, -d); return [w[0] + camPos[0], w[1] + camPos[1], w[2] + camPos[2]]; };
    const emit = (ow, a, b) => { const nudge = (p) => { const s = 0.004; return [p[0] + (camPos[0] - p[0]) * s, p[1] + (camPos[1] - p[1]) * s, p[2] + (camPos[2] - p[2]) * s]; }; const A = nudge(a), B = nudge(b); lineCount++;
      const o2 = owners[ow]; if (o2.t === 'floor') floorLines.push(...A, ...B); else if (o2.t === 'ceil') ceilLines.push(...A, ...B); else if (o2.t === 'piece') pieces[o2.i].L.push(...A, ...B); else cylLines[o2.i].push(...A, ...B); };
    const sxr = RW / G.w, syr = RH / G.h;
    for (const s of segs2) {
      const x0 = s.x0 * sxr, y0 = s.y0 * syr, x1 = s.x1 * sxr, y1 = s.y1 * syr; const Lr = Math.hypot(x1 - x0, y1 - y0); if (Lr < 4) continue;
      const ns = Math.max(2, Math.ceil(Lr / 0.7)); let run = null;
      const flush = () => { if (run && run.n >= 4 && Math.hypot(run.x1 - run.x0, run.y1 - run.y0) >= 3.5) { const a = p3(run.x0, run.y0, run.z0), b = p3(run.x1, run.y1, run.z1); const len = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); const md = Math.hypot(a[0] - camPos[0], a[1] - camPos[1], a[2] - camPos[2]); if (len < 0.6 * md && lineOk(run.n3, a, b, len, md)) emit(run.ow, a, b); } run = null; };
      for (let q = 0; q <= ns; q++) {
        const t = q / ns, gx = x0 + (x1 - x0) * t, gy = y0 + (y1 - y0) * t; const ix = Math.floor(gx), iy = Math.floor(gy);
        if (ix < 0 || iy < 0 || ix >= RW || iy >= RH) { flush(); continue; } const k = iy * RW + ix; const ow = rb.id[k]; if (ow < 0 || edge[k]) { flush(); continue; }
        const n3 = [rb.nrm[k * 3], rb.nrm[k * 3 + 1], rb.nrm[k * 3 + 2]]; const z = rb.iz[k];
        if (run && (run.ow !== ow || Math.abs(n3[0] * run.n3[0] + n3[1] * run.n3[1] + n3[2] * run.n3[2]) < 0.97 || Math.abs(z - run.zl) / Math.max(z, run.zl) > 0.04)) flush();
        if (!run) run = { ow, n3, x0: gx, y0: gy, z0: z, x1: gx, y1: gy, z1: z, zl: z, n: 1 }; else { run.x1 = gx; run.y1 = gy; run.z1 = z; run.zl = z; run.n++; }
      }
      flush();
    }
  }
  stats.lines = lineCount;
  // ===== 13) 输出 =====
  const extX = [Infinity, -Infinity], extZ = [Infinity, -Infinity]; for (let k = 0; k < N; k++) if (valid[k]) { extX[0] = Math.min(extX[0], W[k * 3]); extX[1] = Math.max(extX[1], W[k * 3]); extZ[0] = Math.min(extZ[0], W[k * 3 + 2]); extZ[1] = Math.max(extZ[1], W[k * 3 + 2]); }
  const fl = []; for (let k = 0; k < N; k++) if (floorCell[k]) fl.push(k);
  const fx = fl.map((k) => W[k * 3]), fz = fl.map((k) => W[k * 3 + 2]);
  let fx0 = fl.length ? pctl(fx, 0.01) : extX[0], fx1 = fl.length ? pctl(fx, 0.99) : extX[1], fz0 = fl.length ? pctl(fz, 0.01) : extZ[0], fz1 = fl.length ? pctl(fz, 0.99) : extZ[1];
  for (const pc of pieces) for (let q = 0; q < pc.V.length; q += 3) { fx0 = Math.min(fx0, pc.V[q]); fx1 = Math.max(fx1, pc.V[q]); fz0 = Math.min(fz0, pc.V[q + 2]); fz1 = Math.max(fz1, pc.V[q + 2]); }
  const m = indoor ? 0.3 : 2; const prims = [];
  const slab = (kind, y, x0, x1, z0, z1, lines) => { const c = [(x0 + x1) / 2, y, (z0 + z1) / 2], s = [x1 - x0 + 2 * m, 0.08, z1 - z0 + 2 * m]; const L = []; for (let q = 0; q < lines.length; q += 3) L.push((lines[q] - c[0]) / s[0], (lines[q + 1] - c[1]) / s[1], (lines[q + 2] - c[2]) / s[2]); return { type: 'box', kind, c, s, ry: 0, lines: L.length ? Float32Array.from(L) : null }; };
  prims.push(slab('floor', -0.04, fx0, fx1, fz0, fz1, floorLines.map((v, q) => (q % 3 === 1 ? v + 0.0 : v))));
  if (ceilH) { const cl = []; for (let k = 0; k < N; k++) if (ceilCell[k]) cl.push(k); if (cl.length > 20) { const xs = cl.map((k) => W[k * 3]), zs = cl.map((k) => W[k * 3 + 2]); let x0 = pctl(xs, 0.02), x1 = pctl(xs, 0.98), z0 = pctl(zs, 0.02), z1 = pctl(zs, 0.98); for (const wl of walls) { const a = [wl.n[0] * wl.s + wl.tv[0] * wl.t0, wl.n[2] * wl.s + wl.tv[2] * wl.t0], b = [wl.n[0] * wl.s + wl.tv[0] * wl.t1, wl.n[2] * wl.s + wl.tv[2] * wl.t1]; x0 = Math.min(x0, a[0], b[0]); x1 = Math.max(x1, a[0], b[0]); z0 = Math.min(z0, a[1], b[1]); z1 = Math.max(z1, a[1], b[1]); } prims.push(slab('ceiling', ceilH + 0.04, x0, x1, z0, z1, ceilLines)); } }
  // 物体/墙 → piece 基本体（局部坐标）
  const geos = {}; let gid = 0;
  for (const pc of pieces) {
    if (pc.I.length < 3) continue; let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let q = 0; q < pc.V.length; q += 3) { x0 = Math.min(x0, pc.V[q]); x1 = Math.max(x1, pc.V[q]); y0 = Math.min(y0, pc.V[q + 1]); y1 = Math.max(y1, pc.V[q + 1]); z0 = Math.min(z0, pc.V[q + 2]); z1 = Math.max(z1, pc.V[q + 2]); }
    const c = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2]; const pos = new Float32Array(pc.V.length); for (let q = 0; q < pc.V.length; q += 3) { pos[q] = pc.V[q] - c[0]; pos[q + 1] = pc.V[q + 1] - c[1]; pos[q + 2] = pc.V[q + 2] - c[2]; }
    const lines = new Float32Array(pc.L.length); for (let q = 0; q < pc.L.length; q += 3) { lines[q] = pc.L[q] - c[0]; lines[q + 1] = pc.L[q + 1] - c[1]; lines[q + 2] = pc.L[q + 2] - c[2]; }
    const md2 = Math.hypot(c[0] - camPos[0], c[2] - camPos[2]); const foot = footprintPolys(pos, pc.I, indoor ? Math.max(0.04, Math.min(0.15, 0.012 * md2)) : Math.max(0.15, Math.min(0.6, 0.012 * md2)));
    const id = 'g' + (gid++).toString(36); const idx = pos.length / 3 > 65535 ? Uint32Array.from(pc.I) : Uint16Array.from(pc.I);
    geos[id] = { pos, idx, lines, foot, yr: [y0 - c[1], y1 - c[1]], smooth: !!pc.smooth };
    prims.push({ type: 'piece', kind: pc.sub === 'wall' ? 'wall' : 'object', sub: pc.sub, geo: id, c, s: [1, 1, 1], ry: 0, hb: c[1] - y0 });
  }
  cylPrims.forEach((cp, i) => { const Lw = cylLines[i]; if (Lw.length) { const Ll = new Float32Array(Lw.length); for (let q = 0; q < Lw.length; q += 3) { const sc = cp.type === 'box' ? cp.s : [1, 1, 1]; Ll[q] = (Lw[q] - cp.c[0]) / sc[0]; Ll[q + 1] = (Lw[q + 1] - cp.c[1]) / sc[1]; Ll[q + 2] = (Lw[q + 2] - cp.c[2]) / sc[2]; } cp.lines = Ll; } prims.push(cp); });
  stats.pieces = pieces.filter((p) => p.sub !== 'wall').length; stats.cyl = cylPrims.length; stats.ms = Date.now() - T0;
  const camera = { pos: camPos, rot: Rw, fovH: o.fovH, fovV: 2 * Math.atan(Math.tan(o.fovH * DEG / 2) * gh / gw) / DEG, aspect: w / h };
  const dbg = o.debug ? { lab, seg: Int32Array.from(seg), wallOf, pieceOf, floorCell, ceilCell, valid, nValid, D: Float32Array.from(D) } : null;
  return { camera, prims, geos, stats: { ...stats, skyCells, prims: prims.length }, grid: { gw, gh }, dbg };
}

// 对偶网格边 → 折线（在度数≠2 的角点处断开）
function chainEdges(list) {
  const key = (x, y) => x * 100003 + y; const adj = new Map(); const used = new Uint8Array(list.length);
  list.forEach((e, i) => { for (const [x, y] of [[e[0], e[1]], [e[2], e[3]]]) { const k = key(x, y); if (!adj.has(k)) adj.set(k, []); adj.get(k).push(i); } });
  const other = (e, x, y) => (e[0] === x && e[1] === y ? [e[2], e[3]] : [e[0], e[1]]);
  const polys = [];
  const walk = (i0, sx, sy) => { const pts = [[sx, sy]]; let i = i0, x = sx, y = sy; for (;;) { used[i] = 1; const [nx, ny] = other(list[i], x, y); pts.push([nx, ny]); x = nx; y = ny; const nb = adj.get(key(x, y)); if (!nb || nb.length !== 2) break; const nxt = nb[0] === i ? nb[1] : nb[0]; if (used[nxt]) break; i = nxt; } return pts; };
  for (const [k, nb] of adj) if (nb.length !== 2) for (const i of nb) if (!used[i]) { const e = list[i]; const x = Math.floor(k / 100003), y = k % 100003; polys.push(walk(i, x, y)); }
  for (let i = 0; i < list.length; i++) if (!used[i]) polys.push(walk(i, list[i][0], list[i][1]));
  return polys;
}

function fitCircle(xs, zs) {
  const n = xs.length; if (n < 8) return null; let mx = 0, mz = 0; for (let i = 0; i < n; i++) { mx += xs[i]; mz += zs[i]; } mx /= n; mz /= n;
  let Suu = 0, Suv = 0, Svv = 0, Suuu = 0, Svvv = 0, Suvv = 0, Svuu = 0;
  for (let i = 0; i < n; i++) { const u = xs[i] - mx, v = zs[i] - mz; Suu += u * u; Suv += u * v; Svv += v * v; Suuu += u * u * u; Svvv += v * v * v; Suvv += u * v * v; Svuu += v * u * u; }
  const det = Suu * Svv - Suv * Suv; if (Math.abs(det) < 1e-12) return null;
  const uc = ((Suuu + Suvv) * Svv - (Svvv + Svuu) * Suv) / (2 * det), vc = ((Svvv + Svuu) * Suu - (Suuu + Suvv) * Suv) / (2 * det);
  const cx = uc + mx, cz = vc + mz; const rr = []; for (let i = 0; i < n; i++) rr.push(Math.hypot(xs[i] - cx, zs[i] - cz)); const r = rr.reduce((a, b) => a + b, 0) / n;
  let rs = 0; for (const q of rr) rs += (q - r) * (q - r); const rms = Math.sqrt(rs / n);
  const angs = xs.map((x, i) => Math.atan2(zs[i] - cz, x - cx)).sort((a, b) => a - b); let maxGap = 0; for (let i = 1; i < angs.length; i++) maxGap = Math.max(maxGap, angs[i] - angs[i - 1]); maxGap = Math.max(maxGap, angs[0] + 2 * Math.PI - angs[angs.length - 1]);
  return { cx, cz, r, rms, cover: 2 * Math.PI - maxGap };
}

// 一维数值聚类（最优二分递归，最多 maxK 组，组间均值差 ≥ sep，每组至少 minFrac）→ 返回各组数值数组
function cluster1D(vals, sep, maxK, minFrac) {
  const ps = Float64Array.from(vals).sort(); const n0 = ps.length; if (!n0) return [];
  const split = (a, b) => { const n = b - a; if (n < 12) return null; const pre = [0], pre2 = [0]; for (let i = a; i < b; i++) { pre.push(pre[pre.length - 1] + ps[i]); pre2.push(pre2[pre2.length - 1] + ps[i] * ps[i]); }
    const v = (i, j) => { const m = j - i; if (!m) return 0; const s = pre[j] - pre[i]; return pre2[j] - pre2[i] - s * s / m; };
    const lo = Math.max(1, Math.floor(n0 * minFrac)); let best = null; for (let i = lo; i <= n - lo; i++) { const c = v(0, i) + v(i, n); if (!best || c < best.c) best = { c, i }; }
    if (!best) return null; const m1 = (pre[best.i] - pre[0]) / best.i, m2 = (pre[n] - pre[best.i]) / (n - best.i); return m2 - m1 >= sep ? a + best.i : null; };
  const groups = [[0, n0]];
  for (let it = 0; it < maxK - 1; it++) { let done = false; groups.sort((g1, g2) => (g2[1] - g2[0]) - (g1[1] - g1[0])); for (let gi = 0; gi < groups.length && !done; gi++) { const g = groups[gi]; const at = split(g[0], g[1]); if (at != null) { groups.splice(gi, 1, [g[0], at], [at, g[1]]); done = true; } } if (!done) break; }
  return groups.sort((a, b) => a[0] - b[0]).map(([a, b]) => Array.from(ps.subarray(a, b)));
}

// 低多边形单位球（二十面体细分一次：42 顶点 / 80 面）
function icosphere() {
  const t = (1 + Math.sqrt(5)) / 2; let V = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map((v) => { const l = Math.hypot(...v); return v.map((x) => x / l); });
  let F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  const mid = new Map(); const m = (a, b) => { const k = a < b ? a * 100 + b : b * 100 + a; if (mid.has(k)) return mid.get(k); const v = V[a].map((x, i) => (x + V[b][i]) / 2); const l = Math.hypot(...v); V.push(v.map((x) => x / l)); mid.set(k, V.length - 1); return V.length - 1; };
  const F2 = []; for (const [a, b, c] of F) { const ab = m(a, b), bc = m(b, c), ca = m(c, a); F2.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]); }
  return { V: V.flat(), I: F2.flat() };
}

// 天际线规整成台阶：平缓段拉平、陡段变竖直台阶，保留明显的坡（屋顶）
function stepSkyline(sk) {
  if (sk.length < 3) return sk; const out = [[sk[0][0], sk[0][1]]];
  for (let i = 0; i < sk.length - 1; i++) { const [t0, y0] = sk[i], [t1, y1] = sk[i + 1]; const dt = Math.max(1e-6, t1 - t0), dy = y1 - y0; const last = out[out.length - 1];
    if (Math.abs(dy) <= 0.3 * dt) { const y = (y0 + y1) / 2; if (Math.abs(last[1] - y) > 1e-3) out.push([last[0], y]); out.push([t1, y]); }
    else if (Math.abs(dy) >= 2.5 * dt) { const tm = (t0 + t1) / 2; out.push([tm, last[1]]); out.push([tm, y1]); out.push([t1, y1]); }
    else out.push([t1, y1]); }
  const res = [out[0]]; for (let i = 1; i < out.length; i++) { const p = out[i], q = res[res.length - 1]; if (Math.abs(p[0] - q[0]) < 1e-4 && Math.abs(p[1] - q[1]) < 1e-4) continue; res.push(p); }
  // 竖直台阶处 t 相同的两个点会让墙体条带退化，略微错开
  for (let i = 1; i < res.length; i++) if (res[i][0] <= res[i - 1][0]) res[i][0] = res[i - 1][0] + 1e-3;
  return res;
}
