// 分层“景片”：把简单体解释不了的不规则物体切成若干平面卡片（任意朝向），
// 每张卡片的外形 = 原图里的剪影（从拍摄机位看轮廓与原图一致），再沿法线加一点厚度。
// 思路同影视里的多层景片（multiplane）：外轮廓干净、平涂明暗、前后层次正确，适合给视频模型做构图/运镜引导。
import { traceLoops, simplifyClosed, triangulateLoops } from './geom2d.js';

// 求解 3x3 线性方程（克拉默法则）
function solve3(A, b) {
  const det = (m) => m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]);
  const d = det(A); if (Math.abs(d) < 1e-12) return null; const r = [];
  for (let c = 0; c < 3; c++) { const M = A.slice(); M[c] = b[0]; M[3 + c] = b[1]; M[6 + c] = b[2]; r.push(det(M) / d); }
  return r;
}
// 加权最小二乘：q = a*u + b*v + c
function lsq(us, vs, qs, idx, wts) {
  const A = new Array(9).fill(0), B = [0, 0, 0];
  for (let t = 0; t < idx.length; t++) { const k = idx[t], w = wts ? wts[t] : 1; const r = [us[k], vs[k], 1];
    for (let a = 0; a < 3; a++) { B[a] += w * r[a] * qs[k]; for (let b = 0; b < 3; b++) A[a * 3 + b] += w * r[a] * r[b]; } }
  // 轻微正则，避免细长条退化
  const tr = (A[0] + A[4]) * 1e-4 + 1e-9; A[0] += tr; A[4] += tr;
  return solve3(A, B);
}

// c: { gw, gh, N, f, cx, cy, D, toWorld(camPt)->worldPt, rotN(camN)->worldN, camPos, indoor, inP(k), seed }
// cells: 该物体的格子；返回 [{ V, I, L, cells }]
export function cardPieces(c, cells) {
  const { gw, gh, f, cx, cy, D, indoor } = c; const n0 = cells.length; if (n0 < 6) return [];
  const loc = new Map(); cells.forEach((k, t) => loc.set(k, t));
  const us = new Float64Array(n0), vs = new Float64Array(n0), qs = new Float64Array(n0);
  cells.forEach((k, t) => { const i = k % gw, j = (k / gw) | 0; us[t] = (i + 0.5 - cx) / f; vs[t] = -(j + 0.5 - cy) / f; qs[t] = 1 / Math.max(0.05, D[k]); });
  let seed = c.seed || 12345; const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
  const TOL = indoor ? 0.045 : 0.06; const minCard = Math.max(14, Math.round(n0 * 0.04));
  const owner = new Int32Array(n0).fill(-1); const planes = [];
  const nb4 = (t) => { const k = cells[t], i = k % gw; const out = []; for (const kk of [i + 1 < gw ? k + 1 : -1, i > 0 ? k - 1 : -1, k + gw < c.N ? k + gw : -1, k - gw >= 0 ? k - gw : -1]) { if (kk < 0) continue; const q = loc.get(kk); if (q !== undefined) out.push(q); } return out; };
  const comps = (sel) => { const seen = new Uint8Array(n0), res = []; for (let t0 = 0; t0 < n0; t0++) { if (!sel(t0) || seen[t0]) continue; const st = [t0], comp = []; seen[t0] = 1; while (st.length) { const t = st.pop(); comp.push(t); for (const q of nb4(t)) if (!seen[q] && sel(q)) { seen[q] = 1; st.push(q); } } res.push(comp); } return res; };
  const resid = (p, t) => Math.abs(p[0] * us[t] + p[1] * vs[t] + p[2] - qs[t]) / qs[t];
  // 1) 顺序 RANSAC：逐个找能解释最多格子的平面，按连通块收下
  for (let it = 0; it < 8; it++) {
    const rest = []; for (let t = 0; t < n0; t++) if (owner[t] < 0) rest.push(t); if (rest.length < minCard) break;
    let best = null, bestN = 0;
    for (let s = 0; s < 160; s++) {
      // 局部采样：第一个点随机，另两个点在其附近，平面更容易落在同一个面上
      const a = rest[Math.floor(rnd() * rest.length)]; const ka = cells[a], ia = ka % gw, ja = (ka / gw) | 0; const R = 6 + Math.floor(rnd() * 18);
      const pick = () => { for (let g = 0; g < 12; g++) { const b = rest[Math.floor(rnd() * rest.length)]; const kb = cells[b]; if (Math.abs(kb % gw - ia) <= R && Math.abs(((kb / gw) | 0) - ja) <= R && b !== a) return b; } return -1; };
      const b = pick(), d = pick(); if (b < 0 || d < 0 || b === d) continue;
      const p = solve3([us[a], vs[a], 1, us[b], vs[b], 1, us[d], vs[d], 1], [qs[a], qs[b], qs[d]]); if (!p) continue;
      let cnt = 0; for (const t of rest) if (resid(p, t) < TOL) cnt++; if (cnt > bestN) { bestN = cnt; best = p; }
    }
    if (!best || bestN < minCard) break;
    let inl = rest.filter((t) => resid(best, t) < TOL); const p2 = lsq(us, vs, qs, inl); if (p2) { best = p2; inl = rest.filter((t) => resid(best, t) < TOL); }
    const inSet = new Uint8Array(n0); for (const t of inl) inSet[t] = 1;
    const cs = comps((t) => inSet[t] && owner[t] < 0).filter((cc) => cc.length >= minCard); if (!cs.length) break;
    for (const cc of cs) { const pid = planes.length; const p3 = lsq(us, vs, qs, cc) || best; planes.push(p3); for (const t of cc) owner[t] = pid; }
  }
  // 2) 剩下的：先就近并入相邻卡片（残差可放宽），其余按连通块各自拟合（鲁棒最小二乘）
  for (let pass = 0; pass < 3; pass++) { let ch = 0; for (let t = 0; t < n0; t++) { if (owner[t] >= 0) continue; let bp = -1, br = 0.16; for (const q of nb4(t)) { const o = owner[q]; if (o < 0) continue; const r = resid(planes[o], t); if (r < br) { br = r; bp = o; } } if (bp >= 0) { owner[t] = bp; ch++; } } if (!ch) break; }
  for (const cc of comps((t) => owner[t] < 0)) {
    if (cc.length < 6) continue; let p = null;
    if (cc.length >= 12) { let w = cc.map(() => 1); for (let r = 0; r < 4; r++) { p = lsq(us, vs, qs, cc, w); if (!p) break; w = cc.map((t) => 1 / (1 + (resid(p, t) / 0.05) ** 2)); } }
    if (!p) { const qq = cc.map((t) => qs[t]).sort((x, y) => x - y); p = [0, 0, qq[qq.length >> 1]]; }
    const pid = planes.length; planes.push(p); for (const t of cc) owner[t] = pid;
  }
  // 3) 每张卡片：剪影 → 轮廓追踪 → 简化 → 三角化 → 投到平面 → 沿法线加厚
  const out = []; const mask = new Uint8Array(gw * gh);
  const ext = (p, sel) => { let qa = Infinity, qb = 0; for (const t of sel) { qa = Math.min(qa, qs[t]); qb = Math.max(qb, qs[t]); } return [qa, qb]; };
  for (let pid = 0; pid < planes.length; pid++) {
    const sel = []; for (let t = 0; t < n0; t++) if (owner[t] === pid) sel.push(t); if (sel.length < 6) continue;
    const p = planes[pid]; const [qa, qb] = ext(p, sel);
    mask.fill(0); let i0 = gw, i1 = 0, j0 = gh, j1 = 0; for (const t of sel) { const k = cells[t]; mask[k] = 1; const i = k % gw, j = (k / gw) | 0; i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j); }
    // 闭运算补小洞、圆滑锯齿（只在包围盒内做）
    { const W2 = i1 - i0 + 3, H2 = j1 - j0 + 3; const m2 = new Uint8Array(W2 * H2); for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) m2[(j - j0 + 1) * W2 + (i - i0 + 1)] = mask[j * gw + i];
      const dil = new Uint8Array(W2 * H2), ero = new Uint8Array(W2 * H2);
      for (let j = 0; j < H2; j++) for (let i = 0; i < W2; i++) { let any = 0; for (let dj = -1; dj <= 1 && !any; dj++) for (let di = -1; di <= 1; di++) { const ii = i + di, jj = j + dj; if (ii >= 0 && jj >= 0 && ii < W2 && jj < H2 && m2[jj * W2 + ii]) { any = 1; break; } } dil[j * W2 + i] = any; }
      for (let j = 0; j < H2; j++) for (let i = 0; i < W2; i++) { let all = 1; for (let dj = -1; dj <= 1 && all; dj++) for (let di = -1; di <= 1; di++) { const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= W2 || jj >= H2 || !dil[jj * W2 + ii]) { all = 0; break; } } ero[j * W2 + i] = all | m2[j * W2 + i]; }
      var M2 = { m: ero, W: W2, H: H2, ox: i0 - 1, oy: j0 - 1 }; }
    const loops = traceLoops(M2.m, M2.W, M2.H).filter((l) => Math.abs(l.area) >= (l.area > 0 ? 6 : 10));
    if (!loops.some((l) => l.area > 0)) continue;
    const sl = loops.map((l) => { const pts = simplifyClosed(l.pts, 1.1).map(([x, y]) => [x + M2.ox, y + M2.oy]); let a = 0; for (let q = 0; q < pts.length; q++) { const [x0, y0] = pts[q], [x1, y1] = pts[(q + 1) % pts.length]; a += x0 * y1 - x1 * y0; } return { pts, area: a / 2 }; }).filter((l) => l.pts.length >= 3 && Math.abs(l.area) >= 3);
    const tri = triangulateLoops(sl); if (!tri.length) continue;
    // 平面：q = a u + b v + c  ⇔  相机系 n·X = d，n ∝ (a, b, -c)，n 指向远离相机
    let nC = [p[0], p[1], -p[2]]; const nl = Math.hypot(...nC) || 1; nC = nC.map((x) => x / nl);
    const nW = c.rotN(nC);
    const qLo = qa * 0.7, qHi = qb * 1.4;
    const front = (x, y) => { const u = (x - cx) / f, v = -(y - cy) / f; let q = p[0] * u + p[1] * v + p[2]; if (!(q > 0)) q = qLo; q = Math.min(qHi, Math.max(qLo, q)); const z = 1 / q; return c.toWorld([u * z, v * z, -z]); };
    // 尺寸与厚度
    let s2 = 0; for (const t of sel) { const z = 1 / qs[t]; s2 += (z / f) ** 2; } const size = Math.sqrt(s2);
    const gaps = []; for (const t of sel) { const k = cells[t]; const i = k % gw; for (const kk of [i + 1 < gw ? k + 1 : -1, i > 0 ? k - 1 : -1, k + gw < c.N ? k + gw : -1, k - gw >= 0 ? k - gw : -1]) { if (kk < 0 || c.inP(kk)) continue; if (D[kk] > D[k] * 1.03) gaps.push(D[kk] - D[k]); } }
    gaps.sort((a, b) => a - b); const gap = gaps.length >= 4 ? gaps[Math.floor(gaps.length * 0.3)] : Infinity;
    const tMin = indoor ? 0.05 : 0.2, tMax = indoor ? 0.9 : 6;
    let mode = 'side', t = Math.max(tMin, Math.min(tMax, 0.35 * size, gap * 0.85));
    const V = [], I = [], L = [];
    const groups = [];
    for (const tr of tri) {
      const base = V.length / 3; const F = tr.pts.map(([x, y]) => front(x, y)); const nF = F.length;
      let meanY = 0; for (const P of F) meanY += P[1]; meanY /= nF;
      // 朝上的面（桌面、台面、屋顶）→ 直接落到地面成台体；朝下的面 → 向上加厚；其余沿法线加厚
      let Bk;
      if (nW[1] < -0.75) { mode = 'down'; if (meanY < (indoor ? 0.08 : 0.25)) continue; Bk = F.map((P) => [P[0], 0, P[2]]); }
      else if (nW[1] > 0.75) { mode = 'up'; Bk = F.map((P) => [P[0], P[1] + t, P[2]]); }
      else Bk = F.map((P) => [P[0] + nW[0] * t, Math.max(0, P[1] + nW[1] * t), P[2] + nW[2] * t]);
      for (const P of F) V.push(...P); for (const P of Bk) V.push(...P);
      for (let q = 0; q < tr.tris.length; q += 3) { I.push(base + tr.tris[q], base + tr.tris[q + 1], base + tr.tris[q + 2]); I.push(base + nF + tr.tris[q], base + nF + tr.tris[q + 2], base + nF + tr.tris[q + 1]); }
      // 侧面 + 轮廓线：外轮廓与洞分别成环
      const ringsIdx = []; let off = 0; ringsIdx.push([off, tr.outer.length]); off += tr.outer.length; for (const h of tr.holes) { ringsIdx.push([off, h.length]); off += h.length; }
      for (const [o0, len] of ringsIdx) {
        for (let q = 0; q < len; q++) { const a = base + o0 + q, b = base + o0 + (q + 1) % len; I.push(a, b, b + nF, a, b + nF, a + nF);
          L.push(...F[o0 + q], ...F[o0 + (q + 1) % len]); L.push(...Bk[o0 + q], ...Bk[o0 + (q + 1) % len]); }
        for (let q = 0; q < len; q++) { const pr = tr.pts[o0 + (q - 1 + len) % len], cu = tr.pts[o0 + q], nx = tr.pts[o0 + (q + 1) % len];
          const v1 = [cu[0] - pr[0], cu[1] - pr[1]], v2 = [nx[0] - cu[0], nx[1] - cu[1]]; const cs2 = (v1[0] * v2[0] + v1[1] * v2[1]) / ((Math.hypot(...v1) * Math.hypot(...v2)) || 1);
          if (cs2 < 0.82) L.push(...F[o0 + q], ...Bk[o0 + q]); }
      }
      groups.push(tr);
    }
    if (!I.length) continue;
    out.push({ V, I, L, cells: sel.map((t) => cells[t]), mode, n: nW });
  }
  return out;
}
