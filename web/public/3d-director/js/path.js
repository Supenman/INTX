// 运动轨道（画线轨道 / 逐点轨道）：几何与时间求值，与 UI 无关、可序列化
// 曲线：向心 Catmull-Rom（不打结、不过冲），按弧长等距取点 → 沿路径匀速运动，不会在控制点处停顿
import * as THREE from 'three';

// 速度预设（米/秒）：用于“按步速计算时长”
export const PATH_SPEEDS = [['slow', '慢走', 0.95], ['walk', '步行', 1.35], ['brisk', '快走', 1.8], ['jog', '小跑', 2.6], ['run', '跑步', 3.6], ['car', '车速', 8], ['drone', '航拍', 5]];
export const PATH_EASES = { linear: '匀速', smooth: '起步/停步缓冲', in: '渐快', out: '渐慢' };
const clamp01 = (x) => Math.min(1, Math.max(0, x));

const easeU = (name, t, D) => {   // t：段内已用时间（秒），D：段时长；返回 0..1 的行程比例
  if (D <= 1e-6) return t >= D ? 1 : 0; t = Math.min(D, Math.max(0, t)); const u = t / D;
  switch (name) {
    case 'linear': return u;
    case 'in': return u * u;
    case 'out': return 1 - (1 - u) * (1 - u);
    case 'start': { const r = Math.min(0.6, D * 0.3); const v = 1 / (D - r / 2); return t < r ? v * t * t / (2 * r) : v * (r / 2 + (t - r)); }   // 只有起步缓冲，结尾不减速（助跑接跨越 / 飞踢）
    default: { // 梯形速度：前后各 r 秒匀加速/匀减速，中间匀速（比 smoothstep 更像真人起步与停步）
      const r = Math.min(0.6, D * 0.25); if (r <= 1e-6) return u; const v = 1 / (D - r);
      if (t < r) return v * t * t / (2 * r);
      if (t > D - r) { const s = D - t; return 1 - v * s * s / (2 * r); }
      return v * (r / 2 + (t - r));
    }
  }
};
const wrapPi = (a) => { a = (a + Math.PI) % (Math.PI * 2); if (a < 0) a += Math.PI * 2; return a - Math.PI; };
const lerpAngle = (a, b, u) => a + wrapPi(b - a) * u;
const TURN = 0.35;   // 停顿时转身 / 改变朝向的过渡时间（秒）

export class PathTrack {
  constructor(o = {}) {
    this.pts = (o.pts || []).map((p) => [+p[0] || 0, +p[1] || 0, +p[2] || 0]);
    this.t0 = Number.isFinite(o.t0) ? o.t0 : 0; this.t1 = Number.isFinite(o.t1) ? o.t1 : 4;
    this.ease = o.ease || 'smooth';            // 速度曲线
    this.mode = o.mode || 'point';             // draw | point（仅用于显示）
    this.face = o.face !== false;              // 角色：面向前进方向
    this.sync = o.sync !== false;              // 角色：步伐与位移同步（防滑步）
    this.aim = o.aim || 'keep';                // 摄像机：keep 保持机位朝向 | path 沿轨道方向
    // 多段时间（AI 导演 / 分段走位）：[{t, i, kind, ease, face}]，i = 到达的控制点序号；相邻两个 key 之间 i 不变 = 停顿。
    // kind：walk / run（自动配步态）| move（由动作片段驱动的位移，如飞踢、击退、跨越）| hold；face：travel（面向前进方向）| 数值（固定朝向，弧度）
    this.keys = null; this._nPts = 0; if (Array.isArray(o.keys) && o.keys.length >= 2) this.setKeys(o.keys);
    this._curve = null;
  }
  get valid() { return this.pts.length >= 2 && this.curve && (this.length > 1e-3 || !!this.keys); }
  invalidate() { this._curve = null; this._len = null; this._dist = null; this._yaws = null; if (this.keys && this.pts.length !== this._nPts) this.keys = null; }   // 控制点数量变了（手动删点）→ 分段时间失效，退回整段匀速
  setKeys(keys) {
    const k = keys.map((x) => ({ ...x, t: +x.t, i: Math.max(0, Math.min(this.pts.length - 1, x.i | 0)) })).sort((a, b) => a.t - b.t);
    for (let j = 1; j < k.length; j++) if (k[j].i < k[j - 1].i) k[j].i = k[j - 1].i;
    this.keys = k.length >= 2 ? k : null; this._nPts = this.pts.length; this._dist = null; this._yaws = null;
    if (this.keys) { this.t0 = this.keys[0].t; this.t1 = this.keys[this.keys.length - 1].t; }
  }
  get curve() {
    if (this._curve) return this._curve; if (this.pts.length < 2) return null;
    const v = this.pts.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
    if (v.length === 2) this._curve = new THREE.LineCurve3(v[0], v[1]);
    else { this._curve = new THREE.CatmullRomCurve3(v, false, 'centripetal', 0.5); this._curve.arcLengthDivisions = Math.max(200, v.length * 12); }
    this._len = this._curve.getLength(); return this._curve;
  }
  get length() { if (this._len == null) { const c = this.curve; this._len = c ? c.getLength() : 0; } return this._len; }
  get duration() { return Math.max(0, this.t1 - this.t0); }
  // 每个控制点处的弧长（米）
  ptDist(i) {
    if (!this._dist) { const c = this.curve; const n = this.pts.length; if (!c) return 0; const K = 24; const L = c.getLengths((n - 1) * K); this._dist = []; for (let j = 0; j < n; j++) this._dist.push(L[Math.min(L.length - 1, j * K)] || 0); this._dist[n - 1] = this.length; }
    return this._dist[Math.max(0, Math.min(this._dist.length - 1, i))];
  }
  _seg(T) { const K = this.keys; let k = 0; while (k < K.length - 2 && T >= K[k + 1].t) k++; return k; }
  // 运动中的分段（用于自动配行走/跑步）
  moveSegments() {
    if (!this.keys) return [{ idx: 0, t0: this.t0, t1: this.t1, len: this.length, kind: 'walk' }];
    const out = []; const K = this.keys; for (let k = 0; k < K.length - 1; k++) { const len = this.ptDist(K[k + 1].i) - this.ptDist(K[k].i); if (len > 1e-3 && K[k + 1].t - K[k].t > 1e-3) out.push({ idx: k, t0: K[k].t, t1: K[k + 1].t, len, kind: K[k].kind || 'walk' }); }
    return out;
  }
  // 归一化行程 0..1（含速度曲线）
  progress(T) { const L = this.length; if (this.keys) return L > 1e-9 ? this.distAt(T) / L : 0; return easeU(this.ease, T - this.t0, this.t1 - this.t0); }
  distAt(T) {
    if (!this.keys) return this.length * this.progress(T);
    const K = this.keys; if (T <= K[0].t) return this.ptDist(K[0].i); if (T >= K[K.length - 1].t) return this.ptDist(K[K.length - 1].i);
    const k = this._seg(T); const a = K[k], b = K[k + 1]; const d0 = this.ptDist(a.i), d1 = this.ptDist(b.i); if (d1 - d0 < 1e-6) return d0;
    return d0 + (d1 - d0) * easeU(a.ease || (a.kind === 'move' ? 'linear' : this.ease), T - a.t, b.t - a.t);
  }
  pointAtU(u, out = new THREE.Vector3()) { const c = this.curve; if (!c) return out.set(0, 0, 0); return c.getPointAt(clamp01(u), out); }
  tangentAtU(u, out = new THREE.Vector3()) { const c = this.curve; if (!c) return out.set(0, 0, 1); return c.getTangentAt(Math.min(0.9995, Math.max(0.0005, u)), out).normalize(); }
  pointAt(T, out) { return this.pointAtU(this.progress(T), out); }
  tangentAt(T, out) { return this.tangentAtU(this.progress(T), out); }
  _tanYaw(u) { const t = this.tangentAtU(u, new THREE.Vector3()); return Math.hypot(t.x, t.z) < 1e-6 ? null : Math.atan2(t.x, t.z); }
  // 分段朝向表：每段的起止朝向
  _segYaws() {
    if (this._yaws) return this._yaws; const K = this.keys, L = this.length || 1; const out = []; let prev = null;
    for (let k = 0; k < K.length - 1; k++) {
      const a = K[k], b = K[k + 1]; const d0 = this.ptDist(a.i), d1 = this.ptDist(b.i); const moving = d1 - d0 > 1e-3; let s, e, mode;
      if (typeof a.face === 'number') { s = e = a.face; mode = 'fixed'; }
      else if (moving && a.face !== 'keep') { s = this._tanYaw(Math.min(1, (d0 + 1e-3) / L)); e = this._tanYaw(Math.max(0, (d1 - 1e-3) / L)); mode = 'travel'; }
      else { s = e = prev ?? this._tanYaw(Math.min(1, (d0 + 1e-3) / L)); mode = 'hold'; }
      if (s == null) s = prev ?? 0; if (e == null) e = s; out.push({ s, e, mode, from: prev ?? s }); prev = e;
    }
    return (this._yaws = out);
  }
  // 水平朝向（人物 +Z 朝前）
  yawAt(T) {
    if (!this.keys) { const t = this.tangentAt(T, new THREE.Vector3()); if (Math.hypot(t.x, t.z) < 1e-6) return null; return Math.atan2(t.x, t.z); }
    const K = this.keys, Y = this._segYaws(); if (T <= K[0].t) return Y[0].mode === 'travel' ? Y[0].s : Y[0].s;
    if (T >= K[K.length - 1].t) return Y[Y.length - 1].e;
    const k = this._seg(T); const y = Y[k]; const dt = T - K[k].t; const turn = Math.min(TURN, Math.max(0.05, (K[k + 1].t - K[k].t)));
    const blend = (target) => { const u = Math.min(1, dt / turn); const e = u * u * (3 - 2 * u); return k === 0 ? target : lerpAngle(y.from, target, e); };
    if (y.mode === 'travel') { const cur = this._tanYaw(this.progress(T)) ?? y.s; return Math.abs(wrapPi(cur - y.from)) > 0.1 && dt < turn ? blend(cur) : cur; }
    return blend(y.s);
  }
  // 采样用于显示
  sample(step = 0.25, maxN = 600) { const c = this.curve; if (!c) return []; const n = Math.min(maxN, Math.max(8, Math.ceil(this.length / step))); const out = []; for (let i = 0; i <= n; i++) out.push(c.getPointAt(i / n)); return out; }
  translate(dx, dy, dz) { for (const p of this.pts) { p[0] += dx; p[1] += dy; p[2] += dz; } this._curve = null; this._len = null; this._dist = null; this._yaws = null; }
  setTiming(t0, t1) {
    t0 = Math.max(0, t0); t1 = Math.max(t0 + 0.05, t1);
    if (this.keys) { const a = this.t0, b = this.t1, k = (t1 - t0) / Math.max(1e-6, b - a); for (const x of this.keys) x.t = t0 + (x.t - a) * k; this._yaws = null; }
    this.t0 = t0; this.t1 = t1;
  }
  toJSON() { const r = (x) => Math.round(x * 1000) / 1000; return { pts: this.pts.map((p) => p.map(r)), t0: this.t0, t1: this.t1, ease: this.ease, mode: this.mode, face: this.face, sync: this.sync, aim: this.aim, ...(this.keys ? { keys: this.keys.map((k) => ({ ...k, t: Math.round(k.t * 10000) / 10000 })) } : {}) }; }
  static from(j) { return j ? new PathTrack(j) : null; }
}

// 画线得到的密集采样点 → 等距重采样 + 折线简化（保留转弯处），得到少量平滑控制点
export function simplifyStroke(points, { step = 0.2, tol = 0.06 } = {}) {
  if (points.length < 2) return points.map((p) => p.slice());
  // 1) 等距重采样
  const out = [points[0].slice()]; let acc = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i]; const L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]); if (L < 1e-9) continue; let d = step - acc;
    while (d <= L) { const t = d / L; out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]); d += step; }
    acc = L - (d - step);
  }
  const last = points[points.length - 1]; if (Math.hypot(...last.map((x, k) => x - out[out.length - 1][k])) > step * 0.3) out.push(last.slice()); else out[out.length - 1] = last.slice();
  if (out.length <= 3) return out;
  // 2) Douglas-Peucker（三维）
  const keep = new Uint8Array(out.length); keep[0] = keep[out.length - 1] = 1; const st = [[0, out.length - 1]];
  const segDist = (p, a, b) => { const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], ap = [p[0] - a[0], p[1] - a[1], p[2] - a[2]]; const L2 = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2; const t = L2 > 1e-12 ? Math.max(0, Math.min(1, (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / L2)) : 0; return Math.hypot(ap[0] - ab[0] * t, ap[1] - ab[1] * t, ap[2] - ab[2] * t); };
  while (st.length) { const [i0, i1] = st.pop(); let md = 0, mi = -1; for (let i = i0 + 1; i < i1; i++) { const d = segDist(out[i], out[i0], out[i1]); if (d > md) { md = d; mi = i; } } if (md > tol && mi > 0) { keep[mi] = 1; st.push([i0, mi], [mi, i1]); } }
  // 长直线段中间补点，避免 Catmull-Rom 在稀疏控制点间鼓起
  const res = []; for (let i = 0; i < out.length; i++) if (keep[i]) res.push(out[i]);
  const dense = [res[0]]; for (let i = 1; i < res.length; i++) { const a = res[i - 1], b = res[i]; const L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]); const n = Math.floor(L / 3); for (let k = 1; k <= n; k++) { const t = k / (n + 1); dense.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]); } dense.push(b); }
  return dense;
}
