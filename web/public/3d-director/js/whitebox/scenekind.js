// 场景类型判断（室内/室外）：天空（顶部连通、平滑、偏亮/偏蓝）+ 天花板（顶部大片朝下的平面）+ 远景比例
// rgb: {data: RGBA Uint8ClampedArray, w, h}（建议宽 96 左右）；dep: {depth, width, height}（室内米制模型的结果）
export function guessSceneKind(rgb, dep) {
  const W = rgb.w, H = rgb.h, N = W * H, px = rgb.data;
  // 深度重采样到同尺寸
  const D = new Float32Array(N); for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const x = Math.min(dep.width - 1, Math.floor((i + 0.5) * dep.width / W)), y = Math.min(dep.height - 1, Math.floor((j + 0.5) * dep.height / H)); D[j * W + i] = dep.depth[y * dep.width + x]; }
  const lum = new Float32Array(N); for (let k = 0; k < N; k++) lum[k] = (px[k * 4] * 0.299 + px[k * 4 + 1] * 0.587 + px[k * 4 + 2] * 0.114) / 255;
  // 天空候选：亮或偏蓝 + 局部平滑；从顶边连通
  const cand = new Uint8Array(N);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const k = j * W + i; const r = px[k * 4] / 255, g = px[k * 4 + 1] / 255, b = px[k * 4 + 2] / 255; const v = Math.max(r, g, b), sat = v ? (v - Math.min(r, g, b)) / v : 0;
    let grad = 0; if (i > 0 && j > 0 && i < W - 1 && j < H - 1) grad = Math.abs(lum[k + 1] - lum[k - 1]) + Math.abs(lum[k + W] - lum[k - W]);
    const skyish = (b > r + 0.04 && b >= g - 0.05 && v > 0.4) || (v > 0.72 && sat < 0.25); cand[k] = skyish && (grad < 0.12 || (v > 0.85 && grad < 0.25)) ? 1 : 0; }
  const mark = new Uint8Array(N); const st = []; for (let i = 0; i < W; i++) if (cand[i]) { mark[i] = 1; st.push(i); }
  while (st.length) { const k = st.pop(); const i = k % W, j = (k / W) | 0; for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= W || jj >= H) continue; const q = jj * W + ii; if (cand[q] && !mark[q]) { mark[q] = 1; st.push(q); } } }
  let sky = 0, topN = 0; for (let j = 0; j < Math.floor(H * 0.4); j++) for (let i = 0; i < W; i++) { topN++; if (mark[j * W + i]) sky++; }
  const skyFrac = sky / Math.max(1, topN);
  // 天花板：顶部 40% 里朝下的平面（相机系法线 y < -0.75）
  const f = (W / 2) / Math.tan(35 * Math.PI / 180); const P = (i, j) => { const d = D[j * W + i]; return [(i + 0.5 - W / 2) / f * d, -(j + 0.5 - H / 2) / f * d, -d]; };
  let down = 0, cnt = 0; const s = 2;
  for (let j = s; j < Math.floor(H * 0.4); j++) for (let i = s; i < W - s; i++) {
    const a = P(i - s, j), b = P(i + s, j), c = P(i, j - s), d = P(i, Math.min(H - 1, j + s)); const tx = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], ty = [d[0] - c[0], d[1] - c[1], d[2] - c[2]];
    let n = [tx[1] * ty[2] - tx[2] * ty[1], tx[2] * ty[0] - tx[0] * ty[2], tx[0] * ty[1] - tx[1] * ty[0]]; const l = Math.hypot(...n); if (l < 1e-9) continue; n = n.map((v) => v / l); const p = P(i, j); if (n[0] * p[0] + n[1] * p[1] + n[2] * p[2] > 0) n = n.map((v) => -v);
    cnt++; if (n[1] < -0.75 && !mark[j * W + i]) down++; }
  const ceilFrac = down / Math.max(1, cnt);
  const sorted = Float32Array.from(D).sort(); const p90 = sorted[Math.floor(N * 0.9)]; let far = 0; for (let k = 0; k < N; k++) if (D[k] > 12) far++; const farFrac = far / N;
  let kind;
  if (skyFrac > 0.12 && ceilFrac < 0.35) kind = 'outdoor';
  else if (ceilFrac > 0.25) kind = 'indoor';
  else if (farFrac > 0.35 && p90 > 16.5) kind = 'outdoor';
  else if (skyFrac > 0.04 && farFrac > 0.2) kind = 'outdoor';
  else kind = 'indoor';
  return { kind, skyFrac: +skyFrac.toFixed(3), ceilFrac: +ceilFrac.toFixed(3), farFrac: +farFrac.toFixed(3), p90: +p90.toFixed(1) };
}
