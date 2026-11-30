// 白模几何小工具：栅格轮廓追踪、闭合折线简化、带洞多边形三角化、软件光栅化（ID/深度缓冲）
import { earcut } from './earcut.js';

// 二值栅格（Uint8Array W*H）→ 沿格子边追踪的闭合轮廓；外轮廓面积为正，洞为负
export function traceLoops(mask, W, H) {
  const out = new Map(); // 顶点 key → [下一个顶点...]
  const key = (x, y) => y * (W + 1) + x; const add = (x0, y0, x1, y1) => { const k = key(x0, y0); let a = out.get(k); if (!a) out.set(k, (a = [])); a.push(key(x1, y1)); };
  const at = (i, j) => (i >= 0 && j >= 0 && i < W && j < H ? mask[j * W + i] : 0);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    if (!mask[j * W + i]) continue;
    if (!at(i, j - 1)) add(i, j, i + 1, j); if (!at(i + 1, j)) add(i + 1, j, i + 1, j + 1);
    if (!at(i, j + 1)) add(i + 1, j + 1, i, j + 1); if (!at(i - 1, j)) add(i, j + 1, i, j);
  }
  const loops = []; const xy = (k) => [k % (W + 1), Math.floor(k / (W + 1))];
  for (const [k0, lst] of out) {
    while (lst.length) {
      const pts = []; let prev = k0, cur = lst.pop(); pts.push(xy(k0));
      let guard = 0;
      while (cur !== k0 && guard++ < 1e6) {
        pts.push(xy(cur)); const nx = out.get(cur); if (!nx || !nx.length) break;
        let pick = 0; if (nx.length > 1) { const [px, py] = xy(prev), [cx, cy] = xy(cur); const dx = cx - px, dy = cy - py; let best = -9; nx.forEach((n, i) => { const [qx, qy] = xy(n); const ex = qx - cx, ey = qy - cy; const turn = dx * ey - dy * ex; const sc = turn > 0 ? 2 : turn === 0 ? 1 : 0; if (sc > best) { best = sc; pick = i; } }); }
        prev = cur; cur = nx.splice(pick, 1)[0];
      }
      if (pts.length >= 4) { let a = 0; for (let i = 0; i < pts.length; i++) { const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length]; a += x0 * y1 - x1 * y0; } loops.push({ pts, area: a / 2 }); }
    }
  }
  return loops;
}
// 闭合折线 Douglas-Peucker
export function simplifyClosed(pts, tol) {
  const n = pts.length; if (n <= 4) return pts.slice();
  let far = 0, fd = -1; for (let i = 1; i < n; i++) { const d = (pts[i][0] - pts[0][0]) ** 2 + (pts[i][1] - pts[0][1]) ** 2; if (d > fd) { fd = d; far = i; } }
  const dp = (arr) => { const m = arr.length; if (m <= 2) return arr.map((_, i) => i); const keep = new Uint8Array(m); keep[0] = keep[m - 1] = 1; const st = [[0, m - 1]];
    while (st.length) { const [a, b] = st.pop(); const [x0, y0] = arr[a], [x1, y1] = arr[b]; const L = Math.hypot(x1 - x0, y1 - y0); let md = 0, mi = -1; for (let i = a + 1; i < b; i++) { const [x, y] = arr[i]; const d = L < 1e-9 ? Math.hypot(x - x0, y - y0) : Math.abs((x - x0) * (y1 - y0) - (y - y0) * (x1 - x0)) / L; if (d > md) { md = d; mi = i; } } if (md > tol && mi > 0) { keep[mi] = 1; st.push([a, mi], [mi, b]); } }
    const r = []; for (let i = 0; i < m; i++) if (keep[i]) r.push(i); return r; };
  const A = pts.slice(0, far + 1), B = pts.slice(far).concat([pts[0]]);
  const ka = dp(A).map((i) => A[i]), kb = dp(B).map((i) => B[i]);
  const res = ka.concat(kb.slice(1, -1)); return res.length >= 3 ? res : pts.slice();
}
export function polyArea(pts) { let a = 0; for (let i = 0; i < pts.length; i++) { const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length]; a += x0 * y1 - x1 * y0; } return a / 2; }
export function pointInPoly(x, y, pts) { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; }
// 外轮廓 + 洞 → 三角形（返回 [[外轮廓点...洞点...], 三角形下标]）
export function triangulateLoops(loops) {
  const outers = loops.filter((l) => l.area > 0), holes = loops.filter((l) => l.area < 0); const res = [];
  for (const o of outers) {
    const hs = holes.filter((h) => pointInPoly(h.pts[0][0] + 0.01, h.pts[0][1] + 0.01, o.pts));
    const flat = []; const all = []; for (const p of o.pts) { flat.push(p[0], p[1]); all.push(p); } const hi = [];
    for (const h of hs) { hi.push(all.length); for (const p of h.pts) { flat.push(p[0], p[1]); all.push(p); } }
    res.push({ outer: o.pts, holes: hs.map((h) => h.pts), pts: all, tris: earcut(flat, hi.length ? hi : null, 2) });
  }
  return res;
}

// 软件光栅化：三角形（世界坐标）→ 拍摄机位下的 ID/深度/法线缓冲
// cam: { pos, Rt(世界→相机 3x3 行优先), f, cx, cy, W, H }
export function rasterize(meshes, cam) {
  const { W, H, f, cx, cy, pos, Rt } = cam; const N = W * H;
  const id = new Int32Array(N).fill(-1), iz = new Float32Array(N), nrm = new Float32Array(N * 3);
  const near = 0.05;
  const toCam = (x, y, z) => { const dx = x - pos[0], dy = y - pos[1], dz = z - pos[2]; return [Rt[0] * dx + Rt[1] * dy + Rt[2] * dz, Rt[3] * dx + Rt[4] * dy + Rt[5] * dz, Rt[6] * dx + Rt[7] * dy + Rt[8] * dz]; };
  const drawTri = (a, b, c, owner, n) => { // a,b,c: 相机系点（z<0 在前）
    const P = [a, b, c].map((p) => { const d = -p[2]; return [cx + f * p[0] / d, cy - f * p[1] / d, 1 / d]; });
    const x0 = Math.max(0, Math.floor(Math.min(P[0][0], P[1][0], P[2][0]))), x1 = Math.min(W - 1, Math.ceil(Math.max(P[0][0], P[1][0], P[2][0])));
    const y0 = Math.max(0, Math.floor(Math.min(P[0][1], P[1][1], P[2][1]))), y1 = Math.min(H - 1, Math.ceil(Math.max(P[0][1], P[1][1], P[2][1])));
    if (x0 > x1 || y0 > y1) return; const area = (P[1][0] - P[0][0]) * (P[2][1] - P[0][1]) - (P[2][0] - P[0][0]) * (P[1][1] - P[0][1]); if (Math.abs(area) < 1e-9) return;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = x + 0.5, py = y + 0.5;
      const w0 = ((P[1][0] - px) * (P[2][1] - py) - (P[2][0] - px) * (P[1][1] - py)) / area, w1 = ((P[2][0] - px) * (P[0][1] - py) - (P[0][0] - px) * (P[2][1] - py)) / area, w2 = 1 - w0 - w1;
      if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue; const z = w0 * P[0][2] + w1 * P[1][2] + w2 * P[2][2]; const k = y * W + x;
      if (z > iz[k]) { iz[k] = z; id[k] = owner; nrm[k * 3] = n[0]; nrm[k * 3 + 1] = n[1]; nrm[k * 3 + 2] = n[2]; }
    }
  };
  meshes.forEach((m) => {
    const V = m.V, I = m.I;
    for (let t = 0; t < I.length; t += 3) {
      const A = [V[I[t] * 3], V[I[t] * 3 + 1], V[I[t] * 3 + 2]], B = [V[I[t + 1] * 3], V[I[t + 1] * 3 + 1], V[I[t + 1] * 3 + 2]], C = [V[I[t + 2] * 3], V[I[t + 2] * 3 + 1], V[I[t + 2] * 3 + 2]];
      let n = [(B[1] - A[1]) * (C[2] - A[2]) - (B[2] - A[2]) * (C[1] - A[1]), (B[2] - A[2]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[2] - A[2]), (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0])]; const l = Math.hypot(...n); if (l < 1e-12) continue; n = n.map((v) => v / l);
      const vc = [toCam(...A), toCam(...B), toCam(...C)];
      // 近裁剪面（相机系 z <= -near 为可见）
      const inside = vc.map((p) => p[2] <= -near); const cnt = inside.filter(Boolean).length; if (!cnt) continue;
      if (cnt === 3) { drawTri(vc[0], vc[1], vc[2], m.owner, n); continue; }
      const poly = []; for (let i = 0; i < 3; i++) { const p = vc[i], q = vc[(i + 1) % 3]; const pin = p[2] <= -near, qin = q[2] <= -near; if (pin) poly.push(p); if (pin !== qin) { const t = (-near - p[2]) / (q[2] - p[2]); poly.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, -near]); } }
      for (let i = 1; i < poly.length - 1; i++) drawTri(poly[0], poly[i], poly[i + 1], m.owner, n);
    }
  });
  return { id, iz, nrm, W, H };
}

// 多边形规整：接近水平/竖直（±tolDeg）的边吸附到轴向，相邻同向边合并，顶点取相邻边所在直线的交点
export function orthogonalize(pts, tolDeg = 12) {
  const n = pts.length; if (n < 4) return pts;
  const tg = Math.tan((90 - tolDeg) * Math.PI / 180);
  let E = []; for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; const dx = b[0] - a[0], dy = b[1] - a[1]; const len = Math.hypot(dx, dy); if (len < 1e-9) continue;
    const cls = Math.abs(dx) >= Math.abs(dy) * tg ? 'H' : Math.abs(dy) >= Math.abs(dx) * tg ? 'V' : 'F'; E.push({ cls, a, b, len, v: cls === 'H' ? (a[1] + b[1]) / 2 : cls === 'V' ? (a[0] + b[0]) / 2 : 0 }); }
  // 合并相邻同向的轴向边
  for (let pass = 0; pass < 3; pass++) { const out = []; for (const e of E) { const last = out[out.length - 1]; if (last && last.cls !== 'F' && last.cls === e.cls) { const L = last.len + e.len; last.v = (last.v * last.len + e.v * e.len) / L; last.len = L; last.b = e.b; } else out.push({ ...e }); }
    if (out.length > 1 && out[0].cls !== 'F' && out[0].cls === out[out.length - 1].cls) { const f = out[0], l = out.pop(); const L = f.len + l.len; f.v = (f.v * f.len + l.v * l.len) / L; f.len = L; f.a = l.a; } E = out; }
  if (E.length < 3) return pts;
  const line = (e) => (e.cls === 'H' ? { p: [0, e.v], d: [1, 0] } : e.cls === 'V' ? { p: [e.v, 0], d: [0, 1] } : { p: e.a, d: [e.b[0] - e.a[0], e.b[1] - e.a[1]] });
  const res = [];
  for (let i = 0; i < E.length; i++) { const e1 = E[(i - 1 + E.length) % E.length], e2 = E[i]; const l1 = line(e1), l2 = line(e2);
    const den = l1.d[0] * l2.d[1] - l1.d[1] * l2.d[0];
    if (Math.abs(den) < 1e-9) { res.push([(e1.b[0] + e2.a[0]) / 2, (e1.b[1] + e2.a[1]) / 2]); continue; }
    const t = ((l2.p[0] - l1.p[0]) * l2.d[1] - (l2.p[1] - l1.p[1]) * l2.d[0]) / den; const p = [l1.p[0] + l1.d[0] * t, l1.p[1] + l1.d[1] * t];
    // 交点离原顶点太远（几乎平行的斜边）→ 用原顶点
    if (Math.hypot(p[0] - e2.a[0], p[1] - e2.a[1]) > 3 + 0.5 * Math.min(e1.len, e2.len)) res.push([e2.a[0], e2.a[1]]); else res.push(p); }
  const a0 = polyArea(pts), a1 = polyArea(res); if (Math.sign(a0) !== Math.sign(a1) || Math.abs(a1) < Math.abs(a0) * 0.5 || Math.abs(a1) > Math.abs(a0) * 1.6) return pts;
  return res;
}
// 二值栅格形态学：r=1 的腐蚀/膨胀
export function morph(mask, W, H, op) { const out = new Uint8Array(W * H); for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const k = j * W + i; let any = 0, all = 1; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const ii = i + di, jj = j + dj; const v = ii >= 0 && jj >= 0 && ii < W && jj < H ? mask[jj * W + ii] : 0; any |= v; all &= v; } out[k] = op === 'dilate' ? any : all; } return out; }
// 去掉小于 minCells 的连通块
export function dropSmall(mask, W, H, minCells) { const seen = new Uint8Array(W * H); for (let k0 = 0; k0 < W * H; k0++) { if (!mask[k0] || seen[k0]) continue; const st = [k0], comp = []; seen[k0] = 1; while (st.length) { const k = st.pop(); comp.push(k); const i = k % W, j = (k / W) | 0; for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= W || jj >= H) continue; const q = jj * W + ii; if (mask[q] && !seen[q]) { seen[q] = 1; st.push(q); } } } if (comp.length < minCells) for (const k of comp) mask[k] = 0; } return mask; }

// 三角网格的俯视占地轮廓（XZ 平面栅格化 → 闭运算 → 外轮廓简化），返回多边形数组 [[x,z]...]
export function footprintPolys(V, I, cs, maxCells = 160000) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (let i = 0; i < V.length; i += 3) { x0 = Math.min(x0, V[i]); x1 = Math.max(x1, V[i]); z0 = Math.min(z0, V[i + 2]); z1 = Math.max(z1, V[i + 2]); }
  if (!isFinite(x0)) return [];
  while (((x1 - x0) / cs + 4) * ((z1 - z0) / cs + 4) > maxCells) cs *= 1.25;
  x0 -= 2 * cs; z0 -= 2 * cs; const W = Math.ceil((x1 - x0) / cs) + 3, H = Math.ceil((z1 - z0) / cs) + 3; let m = new Uint8Array(W * H);
  const put = (x, z) => { const i = Math.floor((x - x0) / cs), j = Math.floor((z - z0) / cs); if (i >= 0 && j >= 0 && i < W && j < H) m[j * W + i] = 1; };
  const line = (ax, az, bx, bz) => { const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / (cs * 0.5))); for (let t = 0; t <= n; t++) put(ax + (bx - ax) * t / n, az + (bz - az) * t / n); };
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3; const ax = V[a], az = V[a + 2], bx = V[b], bz = V[b + 2], cx = V[c], cz = V[c + 2];
    line(ax, az, bx, bz); line(bx, bz, cx, cz); line(cx, cz, ax, az);
    const area = (bx - ax) * (cz - az) - (cx - ax) * (bz - az); if (Math.abs(area) < cs * cs * 0.5) continue;
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx, cx) - x0) / cs)), i1 = Math.min(W - 1, Math.floor((Math.max(ax, bx, cx) - x0) / cs)), j0 = Math.max(0, Math.floor((Math.min(az, bz, cz) - z0) / cs)), j1 = Math.min(H - 1, Math.floor((Math.max(az, bz, cz) - z0) / cs));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const px = x0 + (i + 0.5) * cs, pz = z0 + (j + 0.5) * cs; const w0 = ((bx - px) * (cz - pz) - (cx - px) * (bz - pz)) / area, w1 = ((cx - px) * (az - pz) - (ax - px) * (cz - pz)) / area; if (w0 >= 0 && w1 >= 0 && w0 + w1 <= 1) m[j * W + i] = 1; }
  }
  m = morph(morph(m, W, H, 'dilate'), W, H, 'erode');
  return traceLoops(m, W, H).filter((l) => l.area > 1.5).map((l) => simplifyClosed(l.pts, 0.9).map(([i, j]) => [+(x0 + i * cs).toFixed(3), +(z0 + j * cs).toFixed(3)]));
}
