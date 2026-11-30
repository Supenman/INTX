// 动作分析：把任意动作片段（内置或导入的 Mixamo 等）放到一个不显示的探针人偶上逐帧求值，得到：
// 击中时刻、发力肢体、出击距离（含片段自身的前冲位移）、根位移曲线、结束姿态（站 / 蹲 / 仰躺 / 趴）。
// 导演求解器据此对位：让脚 / 拳正好打到对方身上、受击方从击中那一帧开始倒、跨越时在障碍物前起跳。
import * as THREE from 'three';
import { App } from '../state.js';
import { Character } from '../character.js';

let probe = null; const cache = new Map();
const ATTACK_RE = /kick|punch|hit|strike|jab|hook|uppercut|踢|踹|拳|打|击|推|撞|劈|砍/i;
const FALL_RE = /fall|death|dying|knock|down|倒|摔|躺/i;
const EFFECTORS = ['RightFoot', 'LeftFoot', 'RightHand', 'LeftHand'];

export function analyzeClip(clip) {
  if (!clip) return null; const key = clip.meta?.builtin ? 'b:' + clip.name : clip.id; if (cache.has(key)) return cache.get(key);
  if (!probe) probe = new Character({ name: '__probe' });
  const ch = probe; ch.path = null; ch.group.position.set(0, 0, 0); ch.group.rotation.set(0, 0, 0); ch.group.scale.setScalar(1);
  ch.clips = [{ id: '__p', clipId: clip.id, start: 0, trimIn: 0, trimOut: clip.duration, speed: 1, inPlace: false, enabled: true }];
  const N = Math.max(8, Math.round(clip.duration * 30)); const v = new THREE.Vector3(); const S = [];
  for (let i = 0; i <= N; i++) {
    const t = clip.duration * i / N; ch.evaluate(t, App.lib); ch.group.updateMatrixWorld(true); const b = ch.bones; const s = { t };
    for (const n of ['Hips', 'Head', 'HeadTop_End', ...EFFECTORS, 'LeftToe_End', 'RightToe_End', 'LeftLeg', 'RightLeg']) s[n] = b[n].getWorldPosition(v).toArray();
    S.push(s);
  }
  const meta = clip.meta || {}; const name = String(clip.name || ''); const tags = [name, ...(meta.tags || [])].join(' ');
  const end = S[S.length - 1]; const headEnd = end.Head[1]; const hipsEnd = end.Hips;
  let endPose = meta.end || (headEnd < 0.55 ? (end.Head[2] < hipsEnd[2] ? 'lying_back' : 'lying_front') : headEnd < 1.2 ? 'crouch' : 'stand');
  let kind = meta.kind || (FALL_RE.test(tags) && endPose.startsWith('lying') ? 'fall' : ATTACK_RE.test(tags) ? 'attack' : 'other');
  // 发力肢体与击中时刻：离身体最远（相对髋部向前）的手 / 脚
  let effector = meta.effector || null, hit = meta.hit ?? null;
  if (kind === 'attack' && (!effector || hit == null)) {
    let best = -1;
    for (const s of S) for (const n of EFFECTORS) { const fwd = s[n][2] - s.Hips[2]; const score = fwd + (n.endsWith('Foot') ? Math.max(0, s[n][1] - 0.3) * 0.5 : 0); if ((!effector || n === effector) && score > best) { best = score; if (!meta.effector) effector = n; if (meta.hit == null) hit = s.t; } }
  }
  const at = (t) => { let a = S[0]; for (const s of S) if (s.t <= t + 1e-6) a = s; return a; };
  const hs = hit != null ? at(hit) : null;
  const res = {
    name, dur: clip.duration, kind, effector, hit, endPose, knock: meta.knock || (kind === 'fall' ? (endPose === 'lying_front' ? 'front' : 'back') : null), clear: meta.clear ?? null, takeoff: meta.takeoff ?? null,
    reach: hs ? { fwd: hs[effector][2], side: hs[effector][0], up: hs[effector][1] } : null,   // 击中时发力点相对“动作开始时脚下位置”的坐标（人物朝 +Z）
    travel: { x: hipsEnd[0], z: hipsEnd[2] },
    rootAt: (t) => { const a = at(t); return { x: a.Hips[0], z: a.Hips[2] }; },
    maxFootY: Math.max(...S.map((s) => Math.min(s.LeftToe_End[1], s.RightToe_End[1]))),
    samples: S,   // 逐帧骨骼位置（人物在原点、朝 +Z 开始）：{t, Hips:[x,y,z], LeftFoot, …}
  };
  cache.set(key, res); return res;
}
export function clearMotionCache() { cache.clear(); }
// 跨越：在“起跳时根位置 → 障碍物中心”的距离 d 上搜索，让腿脚、髋部经过障碍物上方时离障碍物顶最高；
// 返回 { d, clear }（clear < 0 表示怎么都会碰到）。前 0.15 秒与上一个动作混合，脚的位置不确定，按更大的半径算。
const LOW = ['LeftFoot', 'RightFoot', 'LeftToe_End', 'RightToe_End', 'LeftLeg', 'RightLeg', 'Hips'];
export function jumpTakeoff(M, r, h, pref) {
  let best = null; const p0 = pref ?? r + (M.takeoff ?? 0.55);
  for (let d = 0.3; d <= 1.6 + 1e-6; d += 0.025) {
    let mn = 9;
    for (const s of M.samples) { const rr = r + (s.t < 0.15 ? 0.2 : 0.06); for (const n of LOW) { const p = s[n]; if (Math.hypot(p[2] - d, p[0]) < rr) mn = Math.min(mn, p[1] - h); } }
    const score = Math.min(mn, 0.25) - Math.abs(d - p0) * 0.05;   // 净空够了（≥ 25 cm）就尽量靠近默认起跳距离
    if (!best || score > best.score) best = { d, clear: mn, score };
  }
  return best;
}
