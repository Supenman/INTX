// 内置程序化动作（第二批）：打斗、受击、倒地、起身、跨越、蹲下。无版权问题，开箱即用。
// 写法：若干关键姿势（局部欧拉角，度；H = 髋部位移，米）按时间做三次样条插值；支撑脚用两骨 IK 钉在地上（不滑、不穿地）。
// 坐标约定（与人偶一致）：人物朝 +Z，左手在 +X；绕 X 轴为正 = 四肢向后摆 / 躯干前倾；Hips 绕 X 为整个身体俯仰（-90 = 仰面躺下）。
// meta：kind（attack 攻击 / react 受击 / fall 倒地 / lying 躺地 / getup 起身 / jump_over 跨越 / crouch 蹲下）、
//       hit（击中时刻，秒）、effector（发力的骨骼）、knock（back 向后倒 / front 向前倒）、clear（可跨越高度，米）、
//       end（结束姿态 stand / lying_back / lying_front / crouch）、tags（中文同义词，供 AI 导演匹配）
import * as THREE from 'three';
import { FINGER_NAMES, fingerEuler } from './mannequin.js';
import { POSE_PRESETS, presetPoseData } from './poses.js';

const R2D = 180 / Math.PI;
const L1 = 0.42, L2 = 0.40, ANK = 0.10, HIPJ = 0.92;
// 髋关节 → 踝关节目标（dz 向前，dy 向上，dy<0）的两骨 IK：返回 [大腿前摆角 a, 膝屈角 b]（度）
function legIK(dz, dy) {
  let D = Math.hypot(dz, dy); D = Math.min(D, (L1 + L2) * 0.9995); D = Math.max(D, 0.2);
  const g = Math.atan2(dz, -dy); const d = Math.acos(Math.min(1, Math.max(-1, (L1 * L1 + D * D - L2 * L2) / (2 * L1 * D)))); const k = Math.acos(Math.min(1, Math.max(-1, (L1 * L1 + L2 * L2 - D * D) / (2 * L1 * L2))));
  return [(g + d) * R2D, (Math.PI - k) * R2D];
}
const sym = (o) => { const out = {}; for (const k in o) { if (k.startsWith('L:')) { const n = k.slice(2), v = o[k]; out['Left' + n] = v; out['Right' + n] = [v[0], -v[1], -v[2]]; } else out[k] = o[k]; } return out; };
const STAND = presetPoseData(POSE_PRESETS.find((p) => p.name === '站立'));
const GUARD_ARMS = { LeftArm: [0, -28, -40], LeftForeArm: [0, -118, 0], RightArm: [0, 40, 55], RightForeArm: [0, 110, 0] };
const fingers = (curl) => { const o = {}; for (const side of ['Left', 'Right']) for (const f of FINGER_NAMES) { const d = fingerEuler(side, f, curl, 0); for (const k in d) o[k] = d[k].map((v) => v * R2D); } return o; };
const FIST = fingers(0.95), RELAX = fingers(0.3), OPEN = fingers(0.05);
const LYING_BACK = { Hips: [-90, 0, 0], H: [0, -0.80, 0], ...sym({ 'L:UpLeg': [-4, 0, -6], 'L:Leg': [6, 0, 0], 'L:Foot': [-20, 0, 0], 'L:Arm': [0, 8, -42], 'L:ForeArm': [0, 4, 0] }), Spine1: [0, 0, 0], Neck: [-5, 0, 0], Head: [-5, 12, 0] };
const LYING_FRONT = { Hips: [90, 0, 0], H: [0, -0.79, 0], ...sym({ 'L:UpLeg': [-5, 0, -7], 'L:Leg': [4, 0, 0], 'L:Foot': [50, 0, 0], 'L:Arm': [0, 12, -62], 'L:ForeArm': [0, -12, 0] }), Spine1: [-3, 0, 0], Neck: [-14, 0, 0], Head: [-8, 60, 0] };

// 三次 Hermite（Catmull-Rom 切线，非均匀时间）插值
function spline(ts, vs, t) {
  const n = ts.length; if (t <= ts[0]) return vs[0]; if (t >= ts[n - 1]) return vs[n - 1];
  let i = 0; while (i < n - 2 && t > ts[i + 1]) i++;
  const t0 = ts[i], t1 = ts[i + 1], h = t1 - t0, u = (t - t0) / h;
  const m = (k) => (k <= 0 || k >= n - 1 ? 0 : (vs[k + 1] - vs[k - 1]) / (ts[k + 1] - ts[k - 1]) * h);
  const m0 = m(i), m1 = m(i + 1); const u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * vs[i] + (u3 - 2 * u2 + u) * m0 + (-2 * u3 + 3 * u2) * vs[i + 1] + (u3 - u2) * m1;
}
// keys：[[t, pose], ...]，pose = 在 base 上覆盖的骨骼角度 + H（髋部位移）；plant：[{side, from, to, fwd}] 支撑脚钉地（fwd = 脚在动作起点坐标系里的前后位置）
export function keyClip(make, name, dur, keys, { base = STAND, hands = RELAX, plant = [], meta = {}, loop = false } = {}) {
  const full = keys.map(([t, p]) => [t, { ...base, ...hands, ...p, H: p.H || [0, 0, 0] }]);
  const names = new Set(); for (const [, p] of full) for (const k in p) names.add(k);
  const ts = full.map(([t]) => t); const tracks = {};
  for (const n of names) tracks[n] = [0, 1, 2].map((c) => full.map(([, p]) => (p[n] || [0, 0, 0])[c]));
  return make(name, dur, (L, u, ph, t, H) => {
    for (const n of names) { const v = [0, 1, 2].map((c) => spline(ts, tracks[n][c], t)); if (n === 'H') { H.x = v[0]; H.y = v[1]; H.z = v[2]; } else L[n] = v; }
    for (const pl of plant) {
      if (t < pl.from - 1e-6 || t > pl.to + 1e-6) continue; const side = pl.side; const pitch = (L.Hips || [0])[0];
      const [a, b] = legIK((pl.fwd ?? 0) + (pl.follow || 0) * H.z - H.z, ANK + (pl.lift || 0) - (HIPJ + H.y)); const up = -a - pitch;
      const w = Math.min(1, (t - pl.from) / (pl.blend ?? 0.0001), (pl.to - t) / (pl.blend ?? 0.0001)); const mix = (x, y) => x + (y - x) * Math.max(0, Math.min(1, pl.blend ? w : 1));
      const cur = L[side + 'UpLeg'] || [0, 0, 0]; L[side + 'UpLeg'] = [mix(cur[0], up), cur[1], cur[2]];
      const cl = L[side + 'Leg'] || [0, 0, 0]; L[side + 'Leg'] = [mix(cl[0], b), cl[1], cl[2]];
      const cf = L[side + 'Foot'] || [0, 0, 0]; L[side + 'Foot'] = [mix(cf[0], -(pitch + up + b)), cf[1], cf[2]];
    }
  }, { loop, meta });
}

export function fightClips(make) {
  const out = []; const G = { ...GUARD_ARMS };
  const guardLegs = sym({ 'L:UpLeg': [0, 0, -6] });
  // ---------------- 直拳（右手）----------------
  out.push(keyClip(make, '直拳', 0.8, [
    [0, { ...G, H: [0, -0.02, 0] }],
    [0.12, { ...G, Hips: [0, -8, 0], Spine1: [2, -6, 0], RightArm: [10, 40, 55], H: [0, -0.04, 0] }],
    [0.3, { ...G, Hips: [0, 10, 0], Spine1: [2, 10, 0], Spine2: [0, 6, 0], RightArm: [0, 80, -10], RightForeArm: [0, 4, 0], RightHand: [0, 0, 0], LeftArm: [10, -40, -45], Head: [0, -20, 0], H: [0, -0.04, 0.06] }],
    [0.42, { ...G, Hips: [0, 9, 0], Spine1: [2, 9, 0], Spine2: [0, 5, 0], RightArm: [0, 78, -6], RightForeArm: [0, 12, 0], Head: [0, -18, 0], H: [0, -0.04, 0.05] }],
    [0.62, { ...G, H: [0, -0.03, 0] }],
    [0.8, { ...G, H: [0, -0.02, 0] }],
  ], { hands: FIST, plant: [{ side: 'Left', from: 0, to: 0.8, fwd: 0.12 }, { side: 'Right', from: 0, to: 0.8, fwd: -0.12 }], meta: { kind: 'attack', hit: 0.3, effector: 'RightHand', tags: ['出拳', '打', '拳', '揍', '击打', 'punch'], end: 'stand' } }));
  // ---------------- 前踢（右脚）----------------
  out.push(keyClip(make, '前踢', 1.1, [
    [0, {}],
    [0.16, { ...G, RightUpLeg: [-80, 0, 0], RightLeg: [100, 0, 0], RightFoot: [10, 0, 0], Spine1: [-4, 0, 0], H: [0, -0.03, 0] }],
    [0.42, { ...G, RightUpLeg: [-96, 0, 0], RightLeg: [4, 0, 0], RightFoot: [-30, 0, 0], Spine: [-10, 0, 0], Spine1: [-8, 0, 0], RightArm: [28, 30, 62], LeftArm: [-10, -28, -40], H: [0, -0.02, 0] }],
    [0.52, { ...G, RightUpLeg: [-94, 0, 0], RightLeg: [10, 0, 0], RightFoot: [-25, 0, 0], Spine: [-9, 0, 0], Spine1: [-7, 0, 0], RightArm: [25, 30, 62], H: [0, -0.02, 0] }],
    [0.72, { ...G, RightUpLeg: [-70, 0, 0], RightLeg: [100, 0, 0], Spine1: [-2, 0, 0], H: [0, -0.03, 0] }],
    [0.92, { ...G, RightUpLeg: [-8, 0, 0], RightLeg: [12, 0, 0], H: [0, -0.01, 0] }],
    [1.1, {}],
  ], { hands: FIST, plant: [{ side: 'Left', from: 0, to: 1.1, fwd: 0 }], meta: { kind: 'attack', hit: 0.42, effector: 'RightFoot', tags: ['踢', '踹', '一脚', '踢腿', '正蹬', 'kick'], end: 'stand' } }));
  // ---------------- 侧踢（右脚，身体侧转）----------------
  out.push(keyClip(make, '侧踢', 1.2, [
    [0, {}],
    [0.18, { ...G, Hips: [0, 50, 0], RightUpLeg: [-75, 0, -20], RightLeg: [110, 0, 0], Spine1: [0, 0, 6], H: [0, -0.04, 0] }],
    [0.48, { ...G, Hips: [0, 84, 0], Spine: [0, 0, 18], Spine1: [0, 0, 10], RightUpLeg: [-10, 0, -86], RightLeg: [4, 0, 0], RightFoot: [0, 0, 20], Head: [0, -70, -10], H: [0, -0.04, -0.05] }],
    [0.58, { ...G, Hips: [0, 84, 0], Spine: [0, 0, 16], Spine1: [0, 0, 9], RightUpLeg: [-10, 0, -82], RightLeg: [10, 0, 0], Head: [0, -70, -10], H: [0, -0.04, -0.05] }],
    [0.8, { ...G, Hips: [0, 50, 0], RightUpLeg: [-70, 0, -20], RightLeg: [105, 0, 0], H: [0, -0.04, 0] }],
    [1.0, { ...G, Hips: [0, 10, 0], RightUpLeg: [-6, 0, -4], RightLeg: [10, 0, 0], H: [0, -0.01, 0] }],
    [1.2, {}],
  ], { hands: FIST, plant: [{ side: 'Left', from: 0, to: 1.2, fwd: 0 }], meta: { kind: 'attack', hit: 0.48, effector: 'RightFoot', tags: ['侧踢', '侧踹', 'side kick'], end: 'stand' } }));
  // ---------------- 飞踢（腾空，向前约 1.6 米）----------------
  out.push(keyClip(make, '飞踢', 1.5, [
    [0, { Spine1: [8, 0, 0], ...sym({ 'L:Arm': [-20, 0, -60] }), H: [0, 0, 0] }],
    [0.16, { Spine1: [16, 0, 0], ...sym({ 'L:Arm': [30, 0, -55] }), H: [0, -0.12, 0.18] }],
    [0.36, { LeftUpLeg: [-85, 0, 0], LeftLeg: [100, 0, 0], RightUpLeg: [-55, 0, 0], RightLeg: [110, 0, 0], Spine1: [0, 0, 0], ...sym({ 'L:Arm': [-60, 0, -30] }), H: [0, 0.3, 0.62] }],
    [0.62, { LeftUpLeg: [-45, 0, -10], LeftLeg: [120, 0, 0], RightUpLeg: [-100, 0, 0], RightLeg: [0, 0, 0], RightFoot: [-30, 0, 0], Spine: [-14, 0, 0], Spine1: [-10, 0, 0], LeftArm: [-30, -10, -40], RightArm: [40, 10, 40], H: [0, 0.42, 1.1] }],
    [0.86, { LeftUpLeg: [-40, 0, 0], LeftLeg: [50, 0, 0], RightUpLeg: [-45, 0, 0], RightLeg: [40, 0, 0], Spine1: [4, 0, 0], ...sym({ 'L:Arm': [-30, 0, -45] }), H: [0, 0.12, 1.45] }],
    [1.04, { Spine1: [18, 0, 0], ...sym({ 'L:Arm': [-35, 0, -55] }), H: [0, -0.16, 1.6] }],
    [1.5, { H: [0, 0, 1.6] }],
  ], { hands: FIST, plant: [{ side: 'Left', from: 0, to: 0.24, fwd: 0.05 }, { side: 'Right', from: 0, to: 0.2, fwd: -0.15 }, { side: 'Left', from: 1.0, to: 1.5, fwd: 1.66 }, { side: 'Right', from: 0.98, to: 1.5, fwd: 1.5 }], meta: { kind: 'attack', hit: 0.62, effector: 'RightFoot', tags: ['飞踢', '腾空', '飞起一脚', '飞身', 'flying kick'], end: 'stand' } }));
  // ---------------- 受击（被打中，后退一步）----------------
  out.push(keyClip(make, '受击', 1.0, [
    [0, {}],
    [0.08, { Spine1: [-14, 0, 0], Spine2: [-12, 0, 0], Neck: [-10, 0, 0], Head: [-20, 0, 0], ...sym({ 'L:Arm': [-35, 0, -45], 'L:ForeArm': [0, -40, 0] }), H: [0, -0.03, -0.08] }],
    [0.28, { Spine1: [6, 0, 0], Spine2: [6, 0, 0], Head: [8, 0, 0], RightUpLeg: [-5, 0, 0], RightLeg: [65, 0, 0], ...sym({ 'L:Arm': [-15, 0, -55], 'L:ForeArm': [0, -60, 0] }), H: [0, -0.05, -0.22] }],
    [0.6, { Spine1: [12, 0, 0], Head: [6, 0, 0], LeftUpLeg: [-14, 0, 0], LeftLeg: [70, 0, 0], ...sym({ 'L:Arm': [-10, 0, -62], 'L:ForeArm': [0, -40, 0] }), H: [0, -0.04, -0.36] }],
    [1.0, { H: [0, 0, -0.4] }],
  ], { plant: [{ side: 'Left', from: 0, to: 0.5, fwd: 0, blend: 0.1 }, { side: 'Left', from: 0.75, to: 1.0, fwd: -0.4, blend: 0.08 }, { side: 'Right', from: 0, to: 0.12, fwd: 0 }, { side: 'Right', from: 0.4, to: 1.0, fwd: -0.44, blend: 0.06 }], meta: { kind: 'react', knock: 'back', tags: ['受击', '被打', '挨打', '被击中', '踉跄', '后退', 'hit'], end: 'stand' } }));
  // ---------------- 后仰倒地（被击倒，向后倒，最后仰面躺地）----------------
  out.push(keyClip(make, '后仰倒地', 1.9, [
    [0, {}],
    [0.1, { Spine1: [-14, 0, 0], Spine2: [-14, 0, 0], Head: [-22, 0, 0], ...sym({ 'L:Arm': [-55, 0, -35], 'L:ForeArm': [0, -30, 0] }), H: [0, -0.03, -0.12] }],
    [0.32, { Hips: [-12, 0, 0], ...sym({ 'L:UpLeg': [-38, 0, -8], 'L:Leg': [70, 0, 0], 'L:Foot': [-20, 0, 0], 'L:Arm': [-70, 0, -25], 'L:ForeArm': [0, -35, 0] }), Spine1: [-8, 0, 0], Head: [-10, 0, 0], H: [0, -0.28, -0.45] }],
    [0.55, { Hips: [-52, 0, 0], ...sym({ 'L:UpLeg': [-55, 0, -10], 'L:Leg': [55, 0, 0], 'L:Foot': [-25, 0, 0], 'L:Arm': [20, 0, -35], 'L:ForeArm': [0, -20, 0] }), Head: [12, 0, 0], H: [0, -0.58, -0.8] }],
    [0.74, { Hips: [-86, 0, 0], ...sym({ 'L:UpLeg': [-22, 0, -8], 'L:Leg': [25, 0, 0], 'L:Foot': [-20, 0, 0], 'L:Arm': [10, -10, -30], 'L:ForeArm': [0, -15, 0] }), Head: [20, 0, 0], H: [0, -0.79, -1.0] }],
    [0.9, { ...LYING_BACK, Hips: [-84, 0, 0], ...sym({ 'L:UpLeg': [-12, 0, -6], 'L:Leg': [16, 0, 0], 'L:Foot': [-20, 0, 0] }), Head: [10, 6, 0], H: [0, -0.76, -1.04] }],
    [1.25, { ...LYING_BACK, H: [0, -0.80, -1.05] }],
    [1.9, { ...LYING_BACK, H: [0, -0.80, -1.05] }],
  ], { plant: [{ side: 'Left', from: 0, to: 0.42, fwd: 0, follow: 0.75 }, { side: 'Right', from: 0, to: 0.42, fwd: 0, follow: 0.75 }], meta: { kind: 'fall', knock: 'back', tags: ['倒地', '后仰倒地', '被踢倒', '被打倒', '击倒', '摔倒', '倒下', '仰面倒地', 'knockdown'], end: 'lying_back' } }));
  // ---------------- 前扑倒地（从背后被击中，向前扑倒，最后趴地）----------------
  out.push(keyClip(make, '前扑倒地', 1.9, [
    [0, {}],
    [0.1, { Spine1: [-10, 0, 0], Spine2: [-10, 0, 0], Head: [-25, 0, 0], ...sym({ 'L:Arm': [30, 0, -60], 'L:ForeArm': [0, -10, 0] }), H: [0, -0.02, 0.12] }],
    [0.32, { Hips: [22, 0, 0], ...sym({ 'L:UpLeg': [-20, 0, -6], 'L:Leg': [55, 0, 0], 'L:Arm': [-60, 0, -40], 'L:ForeArm': [0, -20, 0] }), Head: [-20, 0, 0], H: [0, -0.2, 0.45] }],
    [0.55, { Hips: [58, 0, 0], ...sym({ 'L:UpLeg': [-10, 0, -8], 'L:Leg': [40, 0, 0], 'L:Arm': [-95, 0, -25], 'L:ForeArm': [0, -25, 0] }), Head: [-30, 0, 0], H: [0, -0.5, 0.8] }],
    [0.74, { Hips: [84, 0, 0], ...sym({ 'L:UpLeg': [-4, 0, -8], 'L:Leg': [10, 0, 0], 'L:Foot': [40, 0, 0], 'L:Arm': [-30, 10, -50], 'L:ForeArm': [0, -30, 0] }), Neck: [-20, 0, 0], Head: [-12, 25, 0], H: [0, -0.76, 1.0] }],
    [1.1, { ...LYING_FRONT, H: [0, -0.78, 1.05] }],
    [1.9, { ...LYING_FRONT, H: [0, -0.78, 1.05] }],
  ], { plant: [{ side: 'Left', from: 0, to: 0.5, fwd: 0, follow: 0.6, blend: 0.1 }, { side: 'Right', from: 0, to: 0.46, fwd: 0, follow: 0.6, blend: 0.1 }], meta: { kind: 'fall', knock: 'front', tags: ['前扑倒地', '扑倒', '趴下', '向前倒', '被从背后', '趴地', 'fall forward'], end: 'lying_front' } }));
  // ---------------- 躺地（仰面躺着，轻微呼吸，可循环）----------------
  out.push(keyClip(make, '躺地', 3, [[0, { ...LYING_BACK }], [1.5, { ...LYING_BACK, Spine1: [-2, 0, 0], Spine2: [-2, 0, 0] }], [3, { ...LYING_BACK }]], { loop: true, meta: { kind: 'lying', tags: ['躺地', '躺着', '躺下', '昏迷', '倒在地上'], end: 'lying_back' } }));
  // ---------------- 起身（从仰躺站起来）----------------
  out.push(keyClip(make, '起身', 2.4, [
    [0, { ...LYING_BACK }],
    [0.55, { Hips: [-30, 0, 0], ...sym({ 'L:UpLeg': [-60, 0, -8], 'L:Leg': [8, 0, 0], 'L:Foot': [-20, 0, 0], 'L:Arm': [40, 0, -70], 'L:ForeArm': [0, -10, 0] }), Spine1: [10, 0, 0], Head: [10, 0, 0], H: [0, -0.79, 0] }],
    [1.05, { Hips: [15, 0, 0], ...sym({ 'L:UpLeg': [-140, 0, -14], 'L:Leg': [145, 0, 0], 'L:Foot': [-10, 0, 0], 'L:Arm': [-30, 0, -55], 'L:ForeArm': [0, -40, 0] }), Spine1: [22, 0, 0], Spine2: [10, 0, 0], Head: [-10, 0, 0], H: [0, -0.68, 0.05] }],
    [1.5, { Hips: [20, 0, 0], ...sym({ 'L:Arm': [-35, 0, -55], 'L:ForeArm': [0, -40, 0] }), Spine1: [20, 0, 0], Head: [-12, 0, 0], H: [0, -0.46, 0.12] }],
    [2.0, { Hips: [8, 0, 0], Spine1: [8, 0, 0], H: [0, -0.12, 0.2] }],
    [2.4, { H: [0, 0, 0.22] }],
  ], { plant: [{ side: 'Left', from: 1.05, to: 2.4, fwd: 0.16, blend: 0.12 }, { side: 'Right', from: 1.05, to: 2.4, fwd: 0.16, blend: 0.12 }], meta: { kind: 'getup', tags: ['起身', '站起来', '爬起来', '起来', 'get up'], end: 'stand', start: 'lying_back' } }));
  // ---------------- 跨越跳（助跑跨栏式跳过障碍物，向前约 2 米）----------------
  // 前导腿（右）先屈膝上提、脚跟收在膝下，再在障碍物上方前伸；摆动腿（左）离地后外展、屈膝，从侧面高位带过；髋部在约 1.05 米处到最高点。
  const ARMS_JUMP = { LeftArm: [-80, 0, -38], LeftForeArm: [0, -25, 0], RightArm: [25, 0, -62], RightForeArm: [0, 30, 0] };
  out.push(keyClip(make, '跨越跳', 1.1, [
    [0, { Spine1: [8, 0, 0], RightUpLeg: [6, 0, 0], RightLeg: [12, 0, 0], ...sym({ 'L:Arm': [-20, 0, -62] }), H: [0, -0.02, 0] }],
    [0.12, { Spine1: [14, 0, 0], RightUpLeg: [-68, 0, 0], RightLeg: [118, 0, 0], RightFoot: [-15, 0, 0], ...ARMS_JUMP, H: [0, -0.08, 0.22] }],
    [0.22, { Spine1: [18, 0, 0], RightUpLeg: [-104, 0, 0], RightLeg: [108, 0, 0], RightFoot: [-15, 0, 0], LeftUpLeg: [22, 0, -12], LeftLeg: [35, 0, 0], ...ARMS_JUMP, H: [0, 0.12, 0.48] }],
    [0.36, { Spine1: [24, 0, 0], Spine2: [6, 0, 0], RightUpLeg: [-102, 0, 0], RightLeg: [42, 0, 0], RightFoot: [-10, 0, 0], LeftUpLeg: [-15, 0, -62], LeftLeg: [118, 0, 0], ...ARMS_JUMP, H: [0, 0.3, 0.79] }],
    [0.5, { Spine1: [22, 0, 0], Spine2: [6, 0, 0], RightUpLeg: [-82, 0, 0], RightLeg: [10, 0, 0], RightFoot: [-10, 0, 0], LeftUpLeg: [-55, 0, -52], LeftLeg: [112, 0, 0], ...ARMS_JUMP, H: [0, 0.38, 1.09] }],
    [0.64, { Spine1: [16, 0, 0], RightUpLeg: [-45, 0, 0], RightLeg: [8, 0, 0], RightFoot: [0, 0, 0], LeftUpLeg: [-72, 0, -25], LeftLeg: [100, 0, 0], ...sym({ 'L:Arm': [-45, 0, -55] }), H: [0, 0.3, 1.4] }],
    [0.78, { Spine1: [12, 0, 0], LeftUpLeg: [-55, 0, -8], LeftLeg: [70, 0, 0], ...sym({ 'L:Arm': [-30, 0, -60] }), H: [0, 0.02, 1.7] }],
    [0.88, { Spine1: [10, 0, 0], LeftUpLeg: [-30, 0, -5], LeftLeg: [40, 0, 0], ...sym({ 'L:Arm': [-15, 0, -64] }), H: [0, -0.09, 1.83] }],
    [1.1, { Spine1: [5, 0, 0], H: [0, -0.02, 2.0] }],
  ], { plant: [{ side: 'Left', from: 0, to: 0.2, fwd: 0.15, blend: 0.04 }, { side: 'Right', from: 0.77, to: 1.1, fwd: 1.8, blend: 0.03 }, { side: 'Left', from: 0.93, to: 1.1, fwd: 2.05, blend: 0.08 }], meta: { kind: 'jump_over', clear: 0.65, takeoff: 0.95, tags: ['跨越', '跨过', '跳过', '越过', '跨栏', '翻越', 'hurdle', 'jump over'], end: 'stand' } }));
  // ---------------- 蹲下 / 站起 ----------------
  const CROUCH = { ...sym({ 'L:Arm': [-35, 0, -62], 'L:ForeArm': [0, -40, 0] }), Hips: [10, 0, 0], Spine1: [22, 0, 0], Spine2: [8, 0, 0], Head: [-18, 0, 0], H: [0, -0.48, -0.06] };
  out.push(keyClip(make, '蹲下', 1.0, [[0, {}], [0.7, CROUCH], [1.0, CROUCH]], { plant: [{ side: 'Left', from: 0, to: 1, fwd: 0.04 }, { side: 'Right', from: 0, to: 1, fwd: 0.04 }], meta: { kind: 'crouch', tags: ['蹲下', '蹲', '下蹲', 'crouch'], end: 'crouch' } }));
  out.push(keyClip(make, '站起', 1.0, [[0, CROUCH], [0.8, {}], [1.0, {}]], { plant: [{ side: 'Left', from: 0, to: 1, fwd: 0.04 }, { side: 'Right', from: 0, to: 1, fwd: 0.04 }], meta: { kind: 'stand_up', tags: ['站起', '站起来', '起立'], end: 'stand', start: 'crouch' } }));
  // ---------------- 推（双手）----------------
  out.push(keyClip(make, '推', 0.9, [
    [0, {}],
    [0.18, { ...sym({ 'L:Arm': [-40, -50, -40], 'L:ForeArm': [0, -100, 0] }), Spine1: [-4, 0, 0], H: [0, -0.03, -0.03] }],
    [0.4, { ...sym({ 'L:Arm': [0, -78, -12], 'L:ForeArm': [0, -8, 0], 'L:Hand': [0, 0, 30] }), Spine1: [12, 0, 0], H: [0, -0.05, 0.12] }],
    [0.6, { ...sym({ 'L:Arm': [0, -72, -14], 'L:ForeArm': [0, -15, 0] }), Spine1: [10, 0, 0], H: [0, -0.04, 0.1] }],
    [0.9, { H: [0, 0, 0.06] }],
  ], { hands: OPEN, plant: [{ side: 'Left', from: 0, to: 0.9, fwd: 0.18 }, { side: 'Right', from: 0, to: 0.9, fwd: -0.14 }], meta: { kind: 'attack', hit: 0.4, effector: 'RightHand', tags: ['推', '推开', '推倒', 'push'], end: 'stand' } }));
  return out;
}
