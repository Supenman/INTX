// “分层浮雕”白模（引导视频默认）：不识别物体类别，任何场景图都直接按深度生成
//  - 背景层：所有可见表面（墙/立面/山体/家具背后的墙……），被前景挡住的部分用“开运算”估计的背景深度补齐，轻微运镜不露洞
//  - 前景层：明显比周围背景更近的连通块（人、家具、树、石头、栏杆……），各自成块并向后补出厚度
//  - 平面拍平：墙、天花板、大块平面严格拍平；地面由地板平面承担
//  - 线条：只画轮廓（深度断开处）和结构折线（不同平面的交界），给 AI 做参考时干净
const DEG = Math.PI / 180;

export function reliefPieces(c) {
  const { o, indoor, gw, gh, N, D, W, valid, floorCell, ceilCell, ceilH, walls, wallOf, segs, seg, AXD, camPos, ray, stats } = c;
  const P = Float32Array.from(W); const plane = new Int32Array(N).fill(-1); // 所属平面（墙 = 1000+wi，平面片 = seg id）
  const distP = (k) => Math.hypot(P[k * 3] - camPos[0], P[k * 3 + 1] - camPos[1], P[k * 3 + 2] - camPos[2]);
  const snap = (k, n, d0) => { const i = k % gw, j = (k / gw) | 0; const r = ray(i + 0.5, j + 0.5); const den = r[0] * n[0] + r[1] * n[1] + r[2] * n[2]; if (Math.abs(den) < 0.06) return false; const t = (d0 - (camPos[0] * n[0] + camPos[1] * n[1] + camPos[2] * n[2])) / den; if (t <= 0) return false; const px = camPos[0] + r[0] * t, py = camPos[1] + r[1] * t, pz = camPos[2] + r[2] * t; const d0k = distP(k); const dd = Math.hypot(px - camPos[0], py - camPos[1], pz - camPos[2]); if (Math.abs(dd - d0k) > 0.2 * d0k) return false; P[k * 3] = px; P[k * 3 + 1] = py; P[k * 3 + 2] = pz; return true; };
  walls.forEach((wl, wi) => { for (const k of wl.cells) if (valid[k] && snap(k, wl.n, wl.s)) plane[k] = 1000 + wi; });
  const minPlane = Math.max(20, Math.round(N * 0.002));
  for (const s of segs) { if (s.floor || s.ceil || s.wall != null || s.n < minPlane) continue; for (const k of s.cells) if (valid[k] && plane[k] < 0 && snap(k, AXD[s.ax], s.off)) plane[k] = s.id; }
  // 非平面部分再做一次边缘保持平滑（逆深度域），让曲面像黏土一样圆润
  const inv = new Float32Array(N); for (let k = 0; k < N; k++) inv[k] = valid[k] ? 1 / Math.max(0.05, distP(k)) : 0;
  const SM = o.smoothIters ?? 10; for (let it = 0; it < SM; it++) { const T = inv.slice(); for (let j = 1; j < gh - 1; j++) for (let i = 1; i < gw - 1; i++) { const k = j * gw + i; if (!valid[k] || plane[k] >= 0 || floorCell[k]) continue; let s = 0, n = 0; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const q = k + dj * gw + di; if (!valid[q] || floorCell[q] || Math.abs(T[q] - T[k]) > 0.04 * T[k]) continue; s += T[q]; n++; } inv[k] = s / n; } }
  const toRay = (k, d) => { const i = k % gw, j = (k / gw) | 0; const r = ray(i + 0.5, j + 0.5); const L = Math.hypot(r[0], r[1], r[2]); return [camPos[0] + r[0] / L * d, camPos[1] + r[1] / L * d, camPos[2] + r[2] / L * d]; };
  for (let k = 0; k < N; k++) if (valid[k] && plane[k] < 0 && !floorCell[k]) { const p = toRay(k, 1 / inv[k]); P[k * 3] = p[0]; P[k * 3 + 1] = p[1]; P[k * 3 + 2] = p[2]; }
  // ===== 分片平面化（任意朝向）：按法线区域生长 → 每片拟合平面 → 格子吸附到平面 → 干净的低多边形面 =====
  const facet = new Int32Array(N).fill(-1); let nFacet = 0;
  if (o.facets !== false) {
    const NN = new Float32Array(N * 3); const nOk = new Uint8Array(N); const s = 2;
    const contI = (a, b) => Math.abs(inv[a] - inv[b]) < 0.05 * Math.max(inv[a], inv[b]);
    for (let j = s; j < gh - s; j++) for (let i = s; i < gw - s; i++) { const k = j * gw + i; if (!valid[k] || floorCell[k] || ceilCell[k]) continue; const kl = k - s, kr = k + s, ku = k - s * gw, kd = k + s * gw; if (!valid[kl] || !valid[kr] || !valid[ku] || !valid[kd] || !contI(k, kl) || !contI(k, kr) || !contI(k, ku) || !contI(k, kd)) continue;
      const tx = [P[kr * 3] - P[kl * 3], P[kr * 3 + 1] - P[kl * 3 + 1], P[kr * 3 + 2] - P[kl * 3 + 2]], ty = [P[kd * 3] - P[ku * 3], P[kd * 3 + 1] - P[ku * 3 + 1], P[kd * 3 + 2] - P[ku * 3 + 2]];
      let n = [tx[1] * ty[2] - tx[2] * ty[1], tx[2] * ty[0] - tx[0] * ty[2], tx[0] * ty[1] - tx[1] * ty[0]]; const l = Math.hypot(...n); if (l < 1e-12) continue; n = n.map((v) => v / l); const pc = [P[k * 3] - camPos[0], P[k * 3 + 1] - camPos[1], P[k * 3 + 2] - camPos[2]]; if (n[0] * pc[0] + n[1] * pc[1] + n[2] * pc[2] > 0) n = n.map((v) => -v);
      NN[k * 3] = n[0]; NN[k * 3 + 1] = n[1]; NN[k * 3 + 2] = n[2]; nOk[k] = 1; }
    { const T = NN.slice(); for (let j = 2; j < gh - 2; j++) for (let i = 2; i < gw - 2; i++) { const k = j * gw + i; if (!nOk[k]) continue; let x = 0, y = 0, z = 0; for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) { const q = k + dj * gw + di; if (!nOk[q] || !contI(k, q)) continue; x += T[q * 3]; y += T[q * 3 + 1]; z += T[q * 3 + 2]; } const l = Math.hypot(x, y, z) || 1; NN[k * 3] = x / l; NN[k * 3 + 1] = y / l; NN[k * 3 + 2] = z / l; } }
    const cosA = Math.cos((o.facetDeg ?? 20) * DEG); const regs = [];
    for (let k0 = 0; k0 < N; k0++) {
      if (!nOk[k0] || facet[k0] >= 0 || plane[k0] >= 0) continue; const id = regs.length; const st = [k0], cells = []; facet[k0] = id;
      let sn = [NN[k0 * 3], NN[k0 * 3 + 1], NN[k0 * 3 + 2]], sp = [P[k0 * 3], P[k0 * 3 + 1], P[k0 * 3 + 2]];
      while (st.length) { const k = st.pop(); cells.push(k); const m = cells.length; const mn = Math.hypot(...sn) || 1; const nx = sn[0] / mn, ny = sn[1] / mn, nz = sn[2] / mn; const cxp = sp[0] / m, cyp = sp[1] / m, czp = sp[2] / m;
        const i = k % gw; for (const q of [i + 1 < gw ? k + 1 : -1, i > 0 ? k - 1 : -1, k + gw < N ? k + gw : -1, k - gw >= 0 ? k - gw : -1]) { if (q < 0 || !nOk[q] || facet[q] >= 0 || plane[q] >= 0 || !contI(k, q)) continue;
          if (NN[q * 3] * nx + NN[q * 3 + 1] * ny + NN[q * 3 + 2] * nz < cosA) continue; const dq = Math.abs((P[q * 3] - cxp) * nx + (P[q * 3 + 1] - cyp) * ny + (P[q * 3 + 2] - czp) * nz); const dd = Math.hypot(P[q * 3] - camPos[0], P[q * 3 + 1] - camPos[1], P[q * 3 + 2] - camPos[2]); if (m > 8 && dq > 0.025 * dd + 0.02) continue;
          facet[q] = id; st.push(q); sn[0] += NN[q * 3]; sn[1] += NN[q * 3 + 1]; sn[2] += NN[q * 3 + 2]; sp[0] += P[q * 3]; sp[1] += P[q * 3 + 1]; sp[2] += P[q * 3 + 2]; } }
      const l = Math.hypot(...sn) || 1; regs.push({ cells, n: sn.map((v) => v / l), c: sp.map((v) => v / cells.length) });
    }
    // 小碎片并入法线最接近的相邻面片
    const minR = Math.max(10, Math.round(N * 0.0005));
    for (let pass = 0; pass < 2; pass++) for (const r of regs) { if (r.dead || r.cells.length >= minR) continue; const myId = facet[r.cells[0]]; let best = -1, bc = -2; for (const k of r.cells) { const i = k % gw; for (const q of [i + 1 < gw ? k + 1 : -1, i > 0 ? k - 1 : -1, k + gw < N ? k + gw : -1, k - gw >= 0 ? k - gw : -1]) { if (q < 0 || facet[q] < 0 || facet[q] === myId || !contI(k, q)) continue; const o2 = regs[facet[q]]; const cc = o2.n[0] * r.n[0] + o2.n[1] * r.n[1] + o2.n[2] * r.n[2]; if (cc > bc) { bc = cc; best = facet[q]; } } }
      if (best >= 0 && bc > 0.6) { const R = regs[best]; for (const k of r.cells) { facet[k] = best; R.cells.push(k); } r.dead = true; } }
    // 吸附
    for (let id = 0; id < regs.length; id++) { const r = regs[id]; if (r.dead || r.cells.length < minR) { if (!r.dead) for (const k of r.cells) facet[k] = -1; continue; } const d0 = r.n[0] * r.c[0] + r.n[1] * r.c[1] + r.n[2] * r.c[2]; for (const k of r.cells) snap(k, r.n, d0); nFacet++; }
    stats.facets = nFacet;
  }
  for (let k = 0; k < N; k++) if (valid[k]) inv[k] = 1 / Math.max(0.05, distP(k));
  // ===== 背景深度：逆深度开运算（窄于 2r 的近处结构被视为前景）=====
  const r = Math.max(3, Math.round(gw * 0.04)); const BIG = 1e9;
  const minmax = (src, isMin) => { const tmp = new Float32Array(N), out = new Float32Array(N); // 可分离滑窗，无效格子不参与
    for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) { let v = isMin ? BIG : -BIG; for (let d = -r; d <= r; d++) { const ii = i + d; if (ii < 0 || ii >= gw) continue; const q = j * gw + ii; if (!valid[q]) continue; const x = src[q]; v = isMin ? Math.min(v, x) : Math.max(v, x); } tmp[j * gw + i] = v; }
    for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) { let v = isMin ? BIG : -BIG; for (let d = -r; d <= r; d++) { const jj = j + d; if (jj < 0 || jj >= gh) continue; const x = tmp[jj * gw + i]; if (Math.abs(x) >= BIG) continue; v = isMin ? Math.min(v, x) : Math.max(v, x); } out[j * gw + i] = v; } return out; };
  const er = minmax(inv, true); const bg = minmax(er, false); for (let k = 0; k < N; k++) if (!valid[k] || Math.abs(bg[k]) >= BIG || bg[k] <= 0) bg[k] = inv[k];
  const fg = new Uint8Array(N);
  for (let k = 0; k < N; k++) if (valid[k] && !floorCell[k] && !ceilCell[k] && plane[k] < 1000 && inv[k] > bg[k] * 1.08 && P[k * 3 + 1] > 0.04) fg[k] = 1;
  // 前景连通块（4 邻域 + 深度连续）
  const cont = (a, b) => Math.abs(inv[a] - inv[b]) < 0.06 * Math.max(inv[a], inv[b]);
  const comp = new Int32Array(N).fill(-1); const comps = [];
  for (let k0 = 0; k0 < N; k0++) { if (!fg[k0] || comp[k0] >= 0) continue; const id = comps.length, st = [k0], cells = []; comp[k0] = id;
    while (st.length) { const k = st.pop(); cells.push(k); const i = k % gw; for (const q of [i + 1 < gw ? k + 1 : -1, i > 0 ? k - 1 : -1, k + gw < N ? k + gw : -1, k - gw >= 0 ? k - gw : -1]) { if (q < 0 || !fg[q] || comp[q] >= 0 || !cont(k, q)) continue; comp[q] = id; st.push(q); } }
    comps.push(cells); }
  const minFg = Math.max(16, Math.round(N * 0.0015));
  for (const cells of comps) if (cells.length < minFg) for (const k of cells) { fg[k] = 0; comp[k] = -1; }
  // 背景顶点：前景格子用背景深度补齐（相当于把被挡住的墙/地面续上）
  const B = new Float32Array(N * 3); const bgOk = new Uint8Array(N);
  for (let k = 0; k < N; k++) { if (!valid[k] || floorCell[k] || ceilCell[k]) continue; bgOk[k] = 1; if (fg[k]) { const p = toRay(k, 1 / bg[k]); B[k * 3] = p[0]; B[k * 3 + 1] = Math.max(0, p[1]); B[k * 3 + 2] = p[2]; } else { B[k * 3] = P[k * 3]; B[k * 3 + 1] = P[k * 3 + 1]; B[k * 3 + 2] = P[k * 3 + 2]; } }
  const bInv = (k) => 1 / Math.max(0.05, Math.hypot(B[k * 3] - camPos[0], B[k * 3 + 1] - camPos[1], B[k * 3 + 2] - camPos[2]));
  const bCont = (a, b) => Math.abs(bInv(a) - bInv(b)) < 0.1 * Math.max(bInv(a), bInv(b));
  const pieces = [];
  // ---------- 通用：网格面片（格子中心为顶点）+ 边界裙边/背面 + 轮廓线 ----------
  const meshFrom = (inSet, pos, link, opts) => {
    const vid = new Map(); const V = [], I = [], L = []; const vOf = (k) => { let v = vid.get(k); if (v === undefined) { v = V.length / 3; V.push(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]); vid.set(k, v); } return v; };
    const tris = [];
    for (let j = 0; j < gh - 1; j++) for (let i = 0; i < gw - 1; i++) { const a = j * gw + i, b = a + 1, cc = a + gw, d = cc + 1; const A = inSet(a), Bb = inSet(b), C = inSet(cc), Dd = inSet(d); if (A + Bb + C + Dd < 3) continue;
      const ab = A && Bb && link(a, b), ac = A && C && link(a, cc), bd = Bb && Dd && link(b, d), cd = C && Dd && link(cc, d), bc = Bb && C && link(b, cc), ad = A && Dd && link(a, d);
      if (A && Bb && C && Dd && ab && ac && bd && cd && bc) { tris.push([a, cc, b], [b, cc, d]); continue; }
      if (A && Bb && C && ab && ac && bc) tris.push([a, cc, b]); else if (A && Bb && Dd && ab && bd && ad) tris.push([a, d, b]);
      if (Bb && C && Dd && bc && bd && cd) tris.push([b, cc, d]); else if (A && C && Dd && ac && cd && ad) tris.push([a, cc, d]); }
    if (tris.length < 2) return null;
    const ec = new Map(); const ek = (u, v) => (u < v ? u * N + v : v * N + u);
    for (const t of tris) { I.push(vOf(t[0]), vOf(t[1]), vOf(t[2])); for (let q = 0; q < 3; q++) { const u = t[q], v = t[(q + 1) % 3]; const key = ek(u, v); const rr = ec.get(key); if (rr) rr.n++; else ec.set(key, { n: 1, u, v }); } }
    const bnd = []; for (const rr of ec.values()) if (rr.n === 1) bnd.push([rr.u, rr.v]);
    // 向后挤出：每个顶点沿 dirOf(k) 推 thick(k)
    if (opts.extrude) { const { dirOf, thick, cap } = opts.extrude; const backOf = (k) => { const p = [pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]]; const dd = dirOf(k), t = thick(k); return [p[0] + dd[0] * t, Math.max(opts.floorClamp ? 0 : -1e9, p[1] + dd[1] * t), p[2] + dd[2] * t]; };
      const sv = new Map(); const sOf = (k, back) => { const key = k * 2 + (back ? 1 : 0); let v = sv.get(key); if (v === undefined) { v = V.length / 3; const p = back ? backOf(k) : [pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]]; V.push(p[0], p[1], p[2]); sv.set(key, v); } return v; };
      for (const [u, v] of bnd) { const a = sOf(u, false), b = sOf(v, false), a2 = sOf(u, true), b2 = sOf(v, true); I.push(a, b, b2, a, b2, a2); }
      if (cap) { const cv = new Map(); const cOf = (k) => { let v = cv.get(k); if (v === undefined) { v = V.length / 3; const p = backOf(k); V.push(p[0], p[1], p[2]); cv.set(k, v); } return v; }; for (const t of tris) I.push(cOf(t[0]), cOf(t[2]), cOf(t[1])); }
    }
    return { V, I, L, bnd, vid, tris };
  };
  // 对偶网格轮廓线（格子边 → 角点折线 → 简化 → 抬到三维）
  const outline = (inSet, linked, regionOf, pos, backFn, L) => {
    const edges = [[], []];
    for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) { const k = j * gw + i; if (!inSet(k)) continue;
      { const q = i + 1 < gw ? k + 1 : -1; if (q < 0 || !inSet(q) || !linked(k, q)) edges[0].push([i + 1, j, i + 1, j + 1]); else if (regionOf && regionOf(k) !== regionOf(q)) edges[1].push([i + 1, j, i + 1, j + 1]); }
      { const q = i > 0 ? k - 1 : -1; if (q < 0 || !inSet(q)) edges[0].push([i, j, i, j + 1]); }
      { const q = j + 1 < gh ? k + gw : -1; if (q < 0 || !inSet(q) || !linked(k, q)) edges[0].push([i, j + 1, i + 1, j + 1]); else if (regionOf && regionOf(k) !== regionOf(q)) edges[1].push([i, j + 1, i + 1, j + 1]); }
      { const q = j > 0 ? k - gw : -1; if (q < 0 || !inSet(q)) edges[0].push([i, j, i + 1, j]); } }
    const cornerPos = (x, y) => { let best = null; const cs = []; for (const [di, dj] of [[-1, -1], [0, -1], [-1, 0], [0, 0]]) { const i = x + di, j = y + dj; if (i < 0 || j < 0 || i >= gw || j >= gh) continue; const k = j * gw + i; if (!inSet(k)) continue; cs.push(k); if (best == null || pos[k * 3 + 0] !== undefined && distOf(pos, k) < distOf(pos, best)) best = k; } if (best == null) return null;
      let sx = 0, sy = 0, sz = 0, n = 0; for (const k of cs) { if (Math.abs(distOf(pos, k) - distOf(pos, best)) > 0.06 * distOf(pos, best)) continue; if (regionOf && regionOf(k) !== regionOf(best)) continue; sx += pos[k * 3]; sy += pos[k * 3 + 1]; sz += pos[k * 3 + 2]; n++; } return [sx / n, sy / n, sz / n]; };
    for (let type = 0; type < 2; type++) for (const poly of chainEdges(edges[type])) {
      let plen = 0; for (let q = 1; q < poly.length; q++) plen += Math.hypot(poly[q][0] - poly[q - 1][0], poly[q][1] - poly[q - 1][1]); if (plen < (type ? 10 : 7)) continue;
      const keep = dpIndices(poly, type ? 1.8 : 1.4); const pts = keep.map((q) => poly[q]); const P3 = pts.map(([x, y]) => cornerPos(x, y));
      for (let q = 0; q < P3.length - 1; q++) { const a = P3[q], b = P3[q + 1]; if (!a || !b) continue; const md = Math.hypot(a[0] - camPos[0], a[1] - camPos[1], a[2] - camPos[2]); if (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > 0.3 * md) continue; L.push(...a, ...b); if (type === 0 && backFn) { const ab = backFn(a), bb = backFn(b); if (ab && bb) L.push(...ab, ...bb); } }
      if (type === 0 && backFn) for (let q = 0; q < P3.length; q++) { const a = P3[q]; if (!a) continue; const prev = pts[Math.max(0, q - 1)], cur = pts[q], next = pts[Math.min(pts.length - 1, q + 1)]; let corner = q === 0 || q === pts.length - 1; if (!corner) { const v1 = [cur[0] - prev[0], cur[1] - prev[1]], v2 = [next[0] - cur[0], next[1] - cur[1]]; corner = (v1[0] * v2[0] + v1[1] * v2[1]) / ((Math.hypot(...v1) * Math.hypot(...v2)) || 1) < 0.75; } if (corner) { const b = backFn(a); if (b) L.push(...a, ...b); } }
    }
  };
  const distOf = (pos, k) => Math.hypot(pos[k * 3] - camPos[0], pos[k * 3 + 1] - camPos[1], pos[k * 3 + 2] - camPos[2]);
  // ---------- 背景层：按深度连续性分成若干块，带少量厚度（裙边沿视线向后）----------
  const skirt = indoor ? 0.25 : 2.5;
  const viewDir = (p) => { const d = [p[0] - camPos[0], p[1] - camPos[1], p[2] - camPos[2]]; const l = Math.hypot(...d) || 1; return [d[0] / l, d[1] / l, d[2] / l]; };
  { const bcomp = new Int32Array(N).fill(-1); let nb = 0; const groups = [];
    for (let k0 = 0; k0 < N; k0++) { if (!bgOk[k0] || bcomp[k0] >= 0) continue; const st = [k0], cells = []; bcomp[k0] = nb; while (st.length) { const k = st.pop(); cells.push(k); const i = k % gw; for (const q of [i + 1 < gw ? k + 1 : -1, i > 0 ? k - 1 : -1, k + gw < N ? k + gw : -1, k - gw >= 0 ? k - gw : -1]) { if (q < 0 || !bgOk[q] || bcomp[q] >= 0 || !bCont(k, q)) continue; bcomp[q] = nb; st.push(q); } } groups.push(cells); nb++; }
    const regionOf = (k) => (plane[k] >= 1000 ? plane[k] : facet[k] >= 0 ? 100000 + facet[k] : -1);
    groups.forEach((cells, gi) => {
      if (cells.length < Math.max(12, N * 0.001)) return; const inSet = (k) => bcomp[k] === gi;
      const md = cells.length ? distOf(B, cells[cells.length >> 1]) : 5; const t = Math.min(skirt, Math.max(indoor ? 0.08 : 0.5, 0.06 * md));
      const m = meshFrom(inSet, B, (a, b) => bCont(a, b), { extrude: { dirOf: (k) => viewDir([B[k * 3], B[k * 3 + 1], B[k * 3 + 2]]), thick: () => t, cap: false }, floorClamp: true }); if (!m) return;
      outline(inSet, (a, b) => bCont(a, b), regionOf, B, null, m.L);
      pieces.push({ sub: 'wall', V: m.V, I: m.I, L: m.L, smooth: o.facets === false });
    }); }
  // ---------- 前景层：每块向后补厚度（不超过与背景的距离）----------
  comps.forEach((cells, ci) => {
    if (cells.length < minFg) return; const inSet = (k) => comp[k] === ci;
    let gaps = [], xs = [], zs = []; for (const k of cells) { gaps.push(1 / bg[k] - 1 / inv[k]); xs.push(P[k * 3]); zs.push(P[k * 3 + 2]); }
    gaps.sort((a, b) => a - b); const gap = gaps[Math.floor(gaps.length * 0.3)] || 0.3; xs.sort((a, b) => a - b); zs.sort((a, b) => a - b);
    const width = Math.max(xs[Math.floor(xs.length * 0.95)] - xs[Math.floor(xs.length * 0.05)], zs[Math.floor(zs.length * 0.95)] - zs[Math.floor(zs.length * 0.05)]);
    const t = Math.max(indoor ? 0.05 : 0.2, Math.min(gap * 0.9, Math.max(indoor ? 0.15 : 0.6, 0.6 * width)));
    let sx = 0, sz = 0; for (const k of cells) { sx += P[k * 3] - camPos[0]; sz += P[k * 3 + 2] - camPos[2]; } const hl = Math.hypot(sx, sz) || 1; const dirH = [sx / hl, 0, sz / hl]; // 水平向后
    const m = meshFrom(inSet, P, (a, b) => cont(a, b), { extrude: { dirOf: () => dirH, thick: () => t, cap: true }, floorClamp: true }); if (!m) return;
    outline(inSet, (a, b) => cont(a, b), null, P, (p) => [p[0] + dirH[0] * t, p[1], p[2] + dirH[2] * t], m.L);
    pieces.push({ sub: 'object', V: m.V, I: m.I, L: m.L, smooth: o.facets === false });
  });
  stats.reliefFg = comps.filter((c2) => c2.length >= minFg).length; stats.bgRadius = r;
  return { pieces, cylPrims: [] };
}

function dpIndices(pts, tol) {
  const n = pts.length; if (n <= 2) return pts.map((_, i) => i); const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1; const st = [[0, n - 1]];
  while (st.length) { const [a, b] = st.pop(); const [x0, y0] = pts[a], [x1, y1] = pts[b]; const L = Math.hypot(x1 - x0, y1 - y0); let md = 0, mi = -1;
    for (let i = a + 1; i < b; i++) { const [x, y] = pts[i]; const d = L < 1e-9 ? Math.hypot(x - x0, y - y0) : Math.abs((x - x0) * (y1 - y0) - (y - y0) * (x1 - x0)) / L; if (d > md) { md = d; mi = i; } }
    if (md > tol && mi > 0) { keep[mi] = 1; st.push([a, mi], [mi, b]); } }
  const out = []; for (let i = 0; i < n; i++) if (keep[i]) out.push(i); return out;
}
function chainEdges(list) {
  const key = (x, y) => x * 100003 + y; const adj = new Map(); const used = new Uint8Array(list.length);
  list.forEach((e, i) => { for (const [x, y] of [[e[0], e[1]], [e[2], e[3]]]) { const k = key(x, y); if (!adj.has(k)) adj.set(k, []); adj.get(k).push(i); } });
  const other = (e, x, y) => (e[0] === x && e[1] === y ? [e[2], e[3]] : [e[0], e[1]]); const polys = [];
  const walk = (i0, sx, sy) => { const pts = [[sx, sy]]; let i = i0, x = sx, y = sy; for (;;) { used[i] = 1; const [nx, ny] = other(list[i], x, y); pts.push([nx, ny]); x = nx; y = ny; const nb = adj.get(key(x, y)); if (!nb || nb.length !== 2) break; const nxt = nb[0] === i ? nb[1] : nb[0]; if (used[nxt]) break; i = nxt; } return pts; };
  for (const [k, nb] of adj) if (nb.length !== 2) for (const i of nb) if (!used[i]) polys.push(walk(i, Math.floor(k / 100003), k % 100003));
  for (let i = 0; i < list.length; i++) if (!used[i]) polys.push(walk(i, list[i][0], list[i][1]));
  return polys;
}

// ===== 供“引导视频”混合模式使用：平滑位置场 + 单个物体的浮雕块 =====
export function smoothPositions(c, iters = 8) {
  const { gw, gh, N, W, valid, floorCell, camPos, ray } = c;
  const inv = new Float32Array(N); for (let k = 0; k < N; k++) inv[k] = valid[k] ? 1 / Math.max(0.05, Math.hypot(W[k * 3] - camPos[0], W[k * 3 + 1] - camPos[1], W[k * 3 + 2] - camPos[2])) : 0;
  for (let it = 0; it < iters; it++) { const T = inv.slice(); for (let j = 1; j < gh - 1; j++) for (let i = 1; i < gw - 1; i++) { const k = j * gw + i; if (!valid[k] || floorCell[k]) continue; let s = 0, n = 0; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const q = k + dj * gw + di; if (!valid[q] || floorCell[q] || Math.abs(T[q] - T[k]) > 0.04 * T[k]) continue; s += T[q]; n++; } inv[k] = s / n; } }
  const P = new Float32Array(N * 3); for (let k = 0; k < N; k++) { if (!valid[k]) continue; const i = k % gw, j = (k / gw) | 0; const r = ray(i + 0.5, j + 0.5); const L = Math.hypot(r[0], r[1], r[2]); const d = 1 / inv[k]; P[k * 3] = camPos[0] + r[0] / L * d; P[k * 3 + 1] = Math.max(0, camPos[1] + r[1] / L * d); P[k * 3 + 2] = camPos[2] + r[2] / L * d; }
  return { P, inv };
}
// 一个物体的浮雕块：正面 = 平滑后的可见表面，沿水平离开相机方向补厚度 t（不穿进背后的表面），带侧面和背面；线条只画外轮廓
export function reliefChunk(c, SP, cells, inP, t) {
  const { gw, gh, N, camPos, indoor } = c; const { P, inv } = SP;
  const cont = (a, b) => Math.abs(inv[a] - inv[b]) < 0.06 * Math.max(inv[a], inv[b]);
  let sx = 0, sz = 0; for (const k of cells) { sx += P[k * 3] - camPos[0]; sz += P[k * 3 + 2] - camPos[2]; } const hl = Math.hypot(sx, sz) || 1; const dirH = [sx / hl, 0, sz / hl];
  const vid = new Map(); const V = [], I = [], L = []; const vOf = (k) => { let v = vid.get(k); if (v === undefined) { v = V.length / 3; V.push(P[k * 3], P[k * 3 + 1], P[k * 3 + 2]); vid.set(k, v); } return v; };
  const tris = [];
  for (let j = 0; j < gh - 1; j++) for (let i = 0; i < gw - 1; i++) { const a = j * gw + i, b = a + 1, cc = a + gw, d = cc + 1; const A = inP(a), B = inP(b), C = inP(cc), D = inP(d); if (A + B + C + D < 3) continue;
    const ab = A && B && cont(a, b), ac = A && C && cont(a, cc), bd = B && D && cont(b, d), cd = C && D && cont(cc, d), bc = B && C && cont(b, cc), ad = A && D && cont(a, d);
    if (A && B && C && D && ab && ac && bd && cd && bc) { tris.push([a, cc, b], [b, cc, d]); continue; }
    if (A && B && C && ab && ac && bc) tris.push([a, cc, b]); else if (A && B && D && ab && bd && ad) tris.push([a, d, b]);
    if (B && C && D && bc && bd && cd) tris.push([b, cc, d]); else if (A && C && D && ac && cd && ad) tris.push([a, cc, d]); }
  if (tris.length < 4) return null;
  const ec = new Map(); const ek = (u, v) => (u < v ? u * N + v : v * N + u);
  for (const tr of tris) { I.push(vOf(tr[0]), vOf(tr[1]), vOf(tr[2])); for (let q = 0; q < 3; q++) { const u = tr[q], v = tr[(q + 1) % 3]; const key = ek(u, v); const rr = ec.get(key); if (rr) rr.n++; else ec.set(key, { n: 1, u, v }); } }
  const back = (k) => [P[k * 3] + dirH[0] * t, P[k * 3 + 1], P[k * 3 + 2] + dirH[2] * t];
  const sv = new Map(); const sOf = (k, bk) => { const key = k * 2 + (bk ? 1 : 0); let v = sv.get(key); if (v === undefined) { v = V.length / 3; const p = bk ? back(k) : [P[k * 3], P[k * 3 + 1], P[k * 3 + 2]]; V.push(p[0], p[1], p[2]); sv.set(key, v); } return v; };
  const edges = [];
  for (const rr of ec.values()) if (rr.n === 1) { I.push(sOf(rr.u, false), sOf(rr.v, false), sOf(rr.v, true), sOf(rr.u, false), sOf(rr.v, true), sOf(rr.u, true)); edges.push([rr.u, rr.v]); }
  const cv = new Map(); const cOf = (k) => { let v = cv.get(k); if (v === undefined) { v = V.length / 3; const p = back(k); V.push(p[0], p[1], p[2]); cv.set(k, v); } return v; }; for (const tr of tris) I.push(cOf(tr[0]), cOf(tr[2]), cOf(tr[1]));
  // 外轮廓：边界边链接成折线并简化（按格子坐标）
  const pt = (k) => [k % gw, (k / gw) | 0]; const adj = new Map(); edges.forEach(([u, v], i) => { for (const x of [u, v]) { if (!adj.has(x)) adj.set(x, []); adj.get(x).push(i); } }); const used = new Uint8Array(edges.length);
  const chains = []; const walk = (i0, start) => { const ch = [start]; let i = i0, cur = start; for (;;) { used[i] = 1; const [u, v] = edges[i]; const nx = u === cur ? v : u; ch.push(nx); cur = nx; const nb = adj.get(cur); if (!nb || nb.length !== 2) break; const nxt = nb[0] === i ? nb[1] : nb[0]; if (used[nxt]) break; i = nxt; } return ch; };
  for (const [x, nb] of adj) if (nb.length !== 2) for (const i of nb) if (!used[i]) chains.push(walk(i, x)); for (let i = 0; i < edges.length; i++) if (!used[i]) chains.push(walk(i, edges[i][0]));
  for (const ch of chains) { if (ch.length < 5) continue; const pts = ch.map(pt); const keep = dpIdx(pts, 1.3); for (let q = 0; q < keep.length - 1; q++) { const a = ch[keep[q]], b = ch[keep[q + 1]]; const A = [P[a * 3], P[a * 3 + 1], P[a * 3 + 2]], B = [P[b * 3], P[b * 3 + 1], P[b * 3 + 2]]; L.push(...A, ...B, ...back(a), ...back(b)); }
    for (let q = 0; q < keep.length; q++) { const a = ch[keep[q]]; L.push(P[a * 3], P[a * 3 + 1], P[a * 3 + 2], ...back(a)); } }
  return { V, I, L, smooth: true };
}
function dpIdx(pts, tol) { const n = pts.length; if (n <= 2) return pts.map((_, i) => i); const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1; const st = [[0, n - 1]]; while (st.length) { const [a, b] = st.pop(); const [x0, y0] = pts[a], [x1, y1] = pts[b]; const L = Math.hypot(x1 - x0, y1 - y0); let md = 0, mi = -1; for (let i = a + 1; i < b; i++) { const [x, y] = pts[i]; const d = L < 1e-9 ? Math.hypot(x - x0, y - y0) : Math.abs((x - x0) * (y1 - y0) - (y - y0) * (x1 - x0)) / L; if (d > md) { md = d; mi = i; } } if (md > tol && mi > 0) { keep[mi] = 1; st.push([a, mi], [mi, b]); } } const out = []; for (let i = 0; i < n; i++) if (keep[i]) out.push(i); return out; }
