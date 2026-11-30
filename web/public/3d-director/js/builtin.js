// 内置程序化动作（无版权问题，开箱即用）：以局部欧拉角关键帧生成，再转换为世界增量格式
import * as THREE from 'three';
import { Clip } from './clip.js';
import { BONE_ORDER, BONE_PARENT } from './mannequin.js';
import { fightClips } from './actions.js';

const FPS = 30;
const D2R = Math.PI / 180;
function make(name, dur, fn, { hips = null, loop = true, meta = {} } = {}) {
  const frames = Math.round(dur * FPS) + 1; const bones = {}; for (const n of BONE_ORDER) bones[n] = new Float32Array(frames * 4);
  const hipsArr = new Float32Array(frames * 3); const e = new THREE.Euler(), ql = new THREE.Quaternion(); const world = {};
  for (let f = 0; f < frames; f++) {
    const t = f / FPS, u = loop ? (f / (frames - 1)) : Math.min(1, t / dur); const L = {}; const ph = u * Math.PI * 2;
    const H = { x: 0, y: 0, z: 0 }; fn(L, u, ph, t, H);
    for (const n of BONE_ORDER) {
      const v = L[n]; if (v) { e.set(v[0] * D2R, v[1] * D2R, v[2] * D2R, 'XYZ'); ql.setFromEuler(e); } else ql.identity();
      const p = BONE_PARENT[n]; const w = (world[n] ||= new THREE.Quaternion()); if (p) w.copy(world[p]).multiply(ql); else w.copy(ql);
      w.toArray(bones[n], f * 4);
    }
    hipsArr[f * 3] = H.x / 0.92; hipsArr[f * 3 + 1] = H.y / 0.92; hipsArr[f * 3 + 2] = H.z / 0.92;
  }
  return new Clip({ id: 'builtin_' + name, name, fps: FPS, frames, bones, hips: hipsArr, category: '内置动作', meta: { builtin: true, ...meta } });
}
const s = Math.sin, c = Math.cos;
// 手臂下垂的基础姿势（左 -75° 绕 Z；右 +75°）
const ARMS = (L, ph = 0, amp = 0) => { L.LeftArm = [0, 0, -72 + 0]; L.RightArm = [0, 0, 72]; };

// 脚步锁定的程序化步态：支撑脚在世界中静止（髋部匀速前进），摆动脚抬起前跨；两段腿用解析 IK 求角度
// stride：一个周期（左右各一步）前进的距离（米）；stance：支撑相占比；lift：摆动抬脚高度
const L1 = 0.42, L2 = 0.40, ANK = 0.10, HIPJ = 0.92;
function legIK(dz, dy) { // 髋关节 → 踝关节目标（z 向前，y 向上，dy<0），返回 [大腿前摆角 α, 膝屈角 β]（弧度）
  let D = Math.hypot(dz, dy); D = Math.min(D, (L1 + L2) * 0.9995); D = Math.max(D, 0.2);
  const g = Math.atan2(dz, -dy); const d = Math.acos(Math.min(1, Math.max(-1, (L1 * L1 + D * D - L2 * L2) / (2 * L1 * D)))); const k = Math.acos(Math.min(1, Math.max(-1, (L1 * L1 + L2 * L2 - D * D) / (2 * L1 * L2))));
  return [g + d, Math.PI - k];
}
function gaitFn({ stride, stance, lift, arm, lean, twist, run = false }) {
  const half = stride * stance / 2; // 支撑相内脚相对髋部的前后范围 ±half
  const footAt = (u) => { // u：该脚自己的相位 0..1；0 = 脚跟着地
    u = ((u % 1) + 1) % 1;
    if (u < stance) { const r = half - stride * u; const roll = Math.pow(Math.min(1, Math.abs(r) / Math.max(1e-6, half)), 4); return { z: r, y: ANK + (run ? 0.03 : 0.045) * roll * (r < 0 ? 1.2 : 0.6), pitch: r < 0 ? -18 * roll : 10 * roll, down: true }; }
    const sw = (u - stance) / (1 - stance); const e = (1 - Math.cos(Math.PI * sw)) / 2; // 摆动相：从 -half 移到 +half（相对髋部）
    const z = -half + (2 * half) * e; return { z, y: ANK + lift * Math.sin(Math.PI * sw) * (sw < 0.5 ? 1 : 0.85), pitch: 12 * Math.sin(Math.PI * sw) - (sw > 0.75 ? 10 * (sw - 0.75) * 4 : 0), down: false };
  };
  const reachY = (f) => f.y + Math.sqrt(Math.max(0.01, ((L1 + L2) * (run ? 0.94 : 0.985)) ** 2 - f.z * f.z));
  return (L, u, ph, t, H) => {
    const fl = footAt(u), fr = footAt(u + 0.5);
    // 髋关节高度：受支撑腿长度约束（双支撑时取两者较低），并有轻微上下起伏
    let hy = HIPJ - (run ? 0.1 : 0.02); for (const f of [fl, fr]) if (f.down) hy = Math.min(hy, reachY(f));
    if (run && !fl.down && !fr.down) hy += 0.03 * Math.sin(Math.PI * (((u % 0.5) / 0.5) - stance * 2) / Math.max(0.2, 1 - stance * 2));
    H.y = hy - HIPJ; H.z = u * stride;
    const leg = (f, side) => { const [a, b] = legIK(f.z + 0.02, f.y - hy); L[side + 'UpLeg'] = [-a * 180 / Math.PI, 0, 0]; L[side + 'Leg'] = [b * 180 / Math.PI, 0, 0]; L[side + 'Foot'] = [(a - b) * 180 / Math.PI + f.pitch, 0, 0]; L[side + 'ToeBase'] = [f.down && f.pitch < -5 ? -f.pitch * 0.8 : 0, 0, 0]; };
    leg(fl, 'Left'); leg(fr, 'Right');
    const sl = Math.sin(2 * Math.PI * u); // 左脚前 → 右臂前
    L.LeftArm = [-sl * arm, 0, -72 + (run ? 8 : 0)]; L.RightArm = [sl * arm, 0, 72 - (run ? 8 : 0)];
    L.LeftForeArm = [0, -(run ? 85 : 16 + Math.max(0, -sl) * arm * 0.6), 0]; L.RightForeArm = [0, (run ? 85 : 16 + Math.max(0, sl) * arm * 0.6), 0];
    L.Hips = [lean * 0.3, sl * twist, 0]; L.Spine = [lean * 0.4, -sl * twist * 0.5, 0]; L.Spine1 = [lean * 0.3, -sl * twist * 0.4, 0]; L.Spine2 = [lean * 0.2, -sl * twist * 0.3, 0]; L.Head = [-lean * 0.6, sl * twist * 0.5, 0];
  };
}
export function builtinClips() {
  const out = [];
  out.push(make('待机呼吸', 3, (L, u, ph, t, H) => {
    ARMS(L); L.LeftArm = [0, 0, -74 + s(ph) * 1.5]; L.RightArm = [0, 0, 74 - s(ph) * 1.5];
    L.Spine1 = [s(ph) * 1.2, 0, 0]; L.Spine2 = [s(ph) * 1.5, 0, 0]; L.Head = [-s(ph) * 1.2, s(ph * 0.5) * 3, 0]; L.LeftForeArm = [0, -8, 0]; L.RightForeArm = [0, 8, 0];
    H.y = s(ph) * 0.004; }));
  const walkFn = (spd, amp, legAmp, bob) => (L, u, ph, t, H) => {
    const a = s(ph), b = s(ph + Math.PI);
    L.LeftUpLeg = [-a * legAmp - 4, 0, 0]; L.RightUpLeg = [-b * legAmp - 4, 0, 0];
    L.LeftLeg = [Math.max(0, a) * legAmp * 1.3 + 6, 0, 0]; L.RightLeg = [Math.max(0, b) * legAmp * 1.3 + 6, 0, 0];
    L.LeftFoot = [-Math.max(0, -a) * 12, 0, 0]; L.RightFoot = [-Math.max(0, -b) * 12, 0, 0];
    L.LeftArm = [b * amp * 0.9, 0, -72]; L.RightArm = [a * amp * 0.9, 0, 72];
    L.LeftForeArm = [0, -(18 + Math.max(0, b) * amp * 0.9), 0]; L.RightForeArm = [0, (18 + Math.max(0, a) * amp * 0.9), 0];
    L.Spine1 = [bob > 0.04 ? 8 : 3, a * 3, 0]; L.Spine2 = [2, -a * 4, 0]; L.Head = [-3, a * 2, 0];
    H.y = -Math.abs(c(ph)) * bob + 0.0; H.z = u * spd; };
  out.push(make('行走', 1.1, gaitFn({ stride: 1.25, stance: 0.58, lift: 0.11, arm: 26, lean: 3, twist: 5 }), {}));
  out.push(make('跑步', 0.72, gaitFn({ stride: 2.6, stance: 0.36, lift: 0.26, arm: 48, lean: 12, twist: 8, run: true })));
  out.push(make('挥手', 2, (L, u, ph, t) => {
    ARMS(L); const k = Math.min(1, t / 0.3) * Math.min(1, (2 - t) / 0.3);
    L.RightArm = [0, -20 * k, 72 - 150 * k]; L.RightForeArm = [0, 25 * k + s(ph * 3) * 22 * k, 0]; L.RightHand = [0, 0, s(ph * 3) * 14 * k]; L.LeftArm = [0, 0, -74]; L.Head = [0, 4 * k, 0]; }, { loop: false }));
  out.push(make('点头', 1.2, (L, u, ph) => { ARMS(L); L.Neck = [Math.max(0, s(ph * 2)) * 14, 0, 0]; L.Head = [Math.max(0, s(ph * 2)) * 12, 0, 0]; L.Spine2 = [Math.max(0, s(ph * 2)) * 3, 0, 0]; }, { loop: false }));
  out.push(make('摇头', 1.4, (L, u, ph) => { ARMS(L); L.Head = [0, s(ph * 2) * 28, 0]; L.Neck = [0, s(ph * 2) * 10, 0]; }));
  out.push(make('左右摇摆', 2, (L, u, ph, t, H) => { L.LeftArm = [0, 0, -45 + s(ph) * 10]; L.RightArm = [0, 0, 45 + s(ph) * 10]; L.LeftForeArm = [0, -30, 0]; L.RightForeArm = [0, 30, 0]; L.Spine = [0, 0, s(ph) * 6]; L.Spine1 = [0, 0, s(ph) * 5]; L.Spine2 = [0, 0, -s(ph) * 4]; L.Hips = [0, s(ph) * 10, -s(ph) * 7]; L.LeftUpLeg = [0, 0, s(ph) * 7 - 4]; L.RightUpLeg = [0, 0, s(ph) * 7 + 4]; L.Head = [0, 0, -s(ph) * 6]; H.x = s(ph) * 0.05; H.y = -Math.abs(s(ph)) * 0.02; }));
  out.push(make('跳跃', 1.2, (L, u, ph, t, H) => {
    const sq = t < 0.3 ? s((t / 0.3) * Math.PI / 2) : 0; const air = t >= 0.3 && t < 0.85 ? s(((t - 0.3) / 0.55) * Math.PI) : 0; const land = t >= 0.85 ? s(((t - 0.85) / 0.35) * Math.PI) : 0; const crouch = sq * (t < 0.3 ? 1 : 0) + land * 0.7;
    L.LeftUpLeg = [-crouch * 55 - air * 25, 0, 0]; L.RightUpLeg = [-crouch * 55 - air * 25, 0, 0]; L.LeftLeg = [crouch * 95 + air * 40, 0, 0]; L.RightLeg = [crouch * 95 + air * 40, 0, 0]; L.LeftFoot = [crouch * -35 + air * 25, 0, 0]; L.RightFoot = [crouch * -35 + air * 25, 0, 0];
    L.Spine1 = [crouch * 20, 0, 0]; L.LeftArm = [-crouch * 30 - air * 150, 0, -70 + air * 40]; L.RightArm = [-crouch * 30 - air * 150, 0, 70 - air * 40]; L.LeftForeArm = [0, -15, 0]; L.RightForeArm = [0, 15, 0];
    H.y = -crouch * 0.28 + air * 0.5; }, { loop: false }));
  out.push(make('坐下', 1.6, (L, u, ph, t, H) => {
    const k = Math.min(1, t / 1.2); const e = k * k * (3 - 2 * k);
    L.LeftUpLeg = [-88 * e, 0, 4 * e]; L.RightUpLeg = [-88 * e, 0, -4 * e]; L.LeftLeg = [90 * e, 0, 0]; L.RightLeg = [90 * e, 0, 0]; L.LeftFoot = [-5 * e, 0, 0]; L.RightFoot = [-5 * e, 0, 0];
    L.LeftArm = [0, 0, -70 + 20 * e]; L.RightArm = [0, 0, 70 - 20 * e]; L.LeftForeArm = [0, -50 * e, 0]; L.RightForeArm = [0, 50 * e, 0]; L.Spine1 = [-4 * e, 0, 0];
    H.y = -0.46 * e; H.z = -0.18 * e; }, { loop: false }));
  out.push(make('思考', 3, (L, u, ph, t) => { const k = Math.min(1, t / 0.6); L.RightArm = [-30 * k, 0, 72 - 70 * k]; L.RightForeArm = [0, 135 * k, 0]; L.LeftArm = [0, 0, -74 + 2 * k]; L.Head = [10 * k, s(ph) * 4, 5 * k]; L.Spine1 = [4 * k, 0, 0]; }, { loop: false }));
  out.push(...fightClips(make));   // 第二批：打斗、受击、倒地、起身、跨越、蹲下（actions.js）
  return out;
}
