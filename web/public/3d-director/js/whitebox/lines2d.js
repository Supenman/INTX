// 图像直线检测（纯 JS，无依赖）：高斯平滑 → Sobel → 非极大值抑制 → 双阈值滞后 → 边缘链跟踪 → 递归折线拆分 → 共线合并
// 输入灰度图（Uint8Array / Float32Array，w*h），输出线段数组 {x0,y0,x1,y1,len,str}（像素坐标）
export function detectLines(gray, w, h, opt = {}) {
  const minLen = opt.minLen ?? Math.max(10, Math.round(Math.max(w, h) * 0.018));
  const maxLines = opt.maxLines ?? 2500; const tol = opt.tol ?? 1.1; const N = w * h;
  // 1) 高斯 5 抽头（σ≈1）可分离
  const k = [1 / 16, 4 / 16, 6 / 16, 4 / 16, 1 / 16]; const A = new Float32Array(N), B = new Float32Array(N);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let t = -2; t <= 2; t++) { const xx = Math.min(w - 1, Math.max(0, x + t)); s += k[t + 2] * gray[y * w + xx]; } A[y * w + x] = s; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let t = -2; t <= 2; t++) { const yy = Math.min(h - 1, Math.max(0, y + t)); s += k[t + 2] * A[yy * w + x]; } B[y * w + x] = s; }
  // 2) Sobel
  const gx = new Float32Array(N), gy = new Float32Array(N), mag = new Float32Array(N);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const a = B[i - w - 1], b = B[i - w], c = B[i - w + 1], d = B[i - 1], f = B[i + 1], g = B[i + w - 1], hh = B[i + w], ii = B[i + w + 1];
    const sx = (c + 2 * f + ii) - (a + 2 * d + g), sy = (g + 2 * hh + ii) - (a + 2 * b + c);
    gx[i] = sx; gy[i] = sy; mag[i] = Math.hypot(sx, sy);
  }
  // 3) 非极大值抑制
  const nms = new Float32Array(N);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x; const m = mag[i]; if (m < 1) continue;
    const ang = Math.atan2(gy[i], gx[i]); let a = ang < 0 ? ang + Math.PI : ang; // 0..π
    let o1, o2; if (a < Math.PI / 8 || a >= 7 * Math.PI / 8) { o1 = i - 1; o2 = i + 1; } else if (a < 3 * Math.PI / 8) { o1 = i - w - 1; o2 = i + w + 1; } else if (a < 5 * Math.PI / 8) { o1 = i - w; o2 = i + w; } else { o1 = i - w + 1; o2 = i + w - 1; }
    if (m >= mag[o1] && m > mag[o2]) nms[i] = m;
  }
  // 4) 自适应双阈值 + 滞后
  const hist = []; for (let i = 0; i < N; i += 3) if (nms[i] > 0) hist.push(nms[i]); hist.sort((p, q) => p - q);
  const pct = (p) => hist.length ? hist[Math.min(hist.length - 1, Math.floor(p * (hist.length - 1)))] : 0;
  const hi = Math.max(opt.hi ?? 0, pct(opt.hiPct ?? 0.78), 18), lo = Math.max(8, hi * (opt.loRatio ?? 0.42));
  const edge = new Uint8Array(N); const st = [];
  for (let i = 0; i < N; i++) if (nms[i] >= hi) { edge[i] = 1; st.push(i); }
  while (st.length) { const i = st.pop(); const x = i % w, y = (i / w) | 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx < 1 || yy < 1 || xx >= w - 1 || yy >= h - 1) continue; const j = yy * w + xx; if (!edge[j] && nms[j] >= lo) { edge[j] = 1; st.push(j); } } }
  // 5) 边缘链跟踪（8 邻域），先从端点出发，再处理闭环
  const vis = new Uint8Array(N); const chains = [];
  const nbCount = (i) => { const x = i % w, y = (i / w) | 0; let c = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { if (!dx && !dy) continue; const j = (y + dy) * w + x + dx; if (edge[j]) c++; } return c; };
  const ORDER = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]];
  const trace = (s) => {
    const pts = [s]; vis[s] = 1; let cur = s; let pdx = 0, pdy = 0;
    for (;;) {
      const x = cur % w, y = (cur / w) | 0; let best = -1, bs = -9;
      for (const [dx, dy] of ORDER) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; const j = yy * w + xx; if (!edge[j] || vis[j]) continue; const sc = (dx * pdx + dy * pdy) - (dx && dy ? 0.3 : 0); if (sc > bs) { bs = sc; best = j; } }
      if (best < 0) break; pdx = (best % w) - x; pdy = ((best / w) | 0) - y; vis[best] = 1; pts.push(best); cur = best;
    }
    return pts;
  };
  for (let i = 0; i < N; i++) if (edge[i] && !vis[i] && nbCount(i) <= 1) { const c = trace(i); if (c.length >= minLen * 0.6) chains.push(c); }
  for (let i = 0; i < N; i++) if (edge[i] && !vis[i]) { const c = trace(i); if (c.length >= minLen * 0.6) chains.push(c); }
  // 6) 递归拆分为直线段（最大偏差 > tol 处切开）
  const segs = [];
  const split = (c, a, b) => {
    if (b - a + 1 < minLen * 0.6) return;
    const x0 = c[a] % w, y0 = (c[a] / w) | 0, x1 = c[b] % w, y1 = (c[b] / w) | 0; const L = Math.hypot(x1 - x0, y1 - y0) || 1;
    let md = 0, mi = -1; for (let t = a + 1; t < b; t++) { const x = c[t] % w, y = (c[t] / w) | 0; const d = Math.abs((x - x0) * (y1 - y0) - (y - y0) * (x1 - x0)) / L; if (d > md) { md = d; mi = t; } }
    if (md > tol && mi > 0) { split(c, a, mi); split(c, mi, b); return; }
    if (L < minLen) return;
    // 最小二乘精修
    let sx = 0, sy = 0, n = 0; for (let t = a; t <= b; t++) { sx += c[t] % w; sy += (c[t] / w) | 0; n++; } const mx = sx / n, my = sy / n;
    let cxx = 0, cxy = 0, cyy = 0, str = 0; for (let t = a; t <= b; t++) { const x = (c[t] % w) - mx, y = ((c[t] / w) | 0) - my; cxx += x * x; cxy += x * y; cyy += y * y; str += mag[c[t]]; }
    const th = 0.5 * Math.atan2(2 * cxy, cxx - cyy); const dx = Math.cos(th), dy = Math.sin(th);
    const p0 = (x0 - mx) * dx + (y0 - my) * dy, p1 = (x1 - mx) * dx + (y1 - my) * dy;
    segs.push({ x0: mx + dx * p0 + 0.5, y0: my + dy * p0 + 0.5, x1: mx + dx * p1 + 0.5, y1: my + dy * p1 + 0.5, len: Math.abs(p1 - p0), str: str / n });
  };
  for (const c of chains) split(c, 0, c.length - 1);
  // 7) 共线合并（角度 < 2°，法向距离 < 1.6px，端点间隙 < 8px）
  const merged = mergeCollinear(segs, { angTol: 2 * Math.PI / 180, distTol: 1.6, gapTol: Math.max(6, minLen * 0.5) });
  merged.sort((p, q) => q.len * Math.sqrt(q.str) - p.len * Math.sqrt(p.str));
  return merged.slice(0, maxLines);
}

export function mergeCollinear(segs, { angTol, distTol, gapTol }) {
  const S = segs.map((s) => { const a = Math.atan2(s.y1 - s.y0, s.x1 - s.x0); return { ...s, a: a < 0 ? a + Math.PI : (a >= Math.PI ? a - Math.PI : a), dead: false }; });
  S.sort((p, q) => p.a - q.a);
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < S.length; i++) {
      const s = S[i]; if (s.dead) continue;
      for (let j = i + 1; j < S.length; j++) {
        const t = S[j]; if (t.dead) continue; let da = t.a - s.a; if (da > angTol && Math.PI - da > angTol) { if (da > angTol) break; continue; }
        const dx = Math.cos(s.a), dy = Math.sin(s.a);
        const nd0 = Math.abs(-(t.x0 - s.x0) * dy + (t.y0 - s.y0) * dx), nd1 = Math.abs(-(t.x1 - s.x0) * dy + (t.y1 - s.y0) * dx); if (Math.max(nd0, nd1) > distTol) continue;
        const ps = [(s.x0 - s.x0) * dx + (s.y0 - s.y0) * dy, (s.x1 - s.x0) * dx + (s.y1 - s.y0) * dy]; const pt = [(t.x0 - s.x0) * dx + (t.y0 - s.y0) * dy, (t.x1 - s.x0) * dx + (t.y1 - s.y0) * dy];
        const s0 = Math.min(...ps), s1 = Math.max(...ps), t0 = Math.min(...pt), t1 = Math.max(...pt);
        const gap = Math.max(t0 - s1, s0 - t1); if (gap > gapTol) continue;
        const a0 = Math.min(s0, t0), a1 = Math.max(s1, t1); const wS = s.len, wT = t.len;
        s.x0 = s.x0 + dx * a0; s.y0 = s.y0 + dy * a0; const nx = s.x0 + dx * (a1 - a0), ny = s.y0 + dy * (a1 - a0); s.x1 = nx; s.y1 = ny;
        s.str = (s.str * wS + t.str * wT) / (wS + wT); s.len = a1 - a0; t.dead = true;
      }
    }
  }
  return S.filter((s) => !s.dead).map(({ x0, y0, x1, y1, len, str }) => ({ x0, y0, x1, y1, len, str }));
}
