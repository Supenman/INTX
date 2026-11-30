// 内置姿势预设：局部欧拉角(度, XYZ)。L(...) 为左侧定义，自动镜像到右侧（y、z 取反）。
import { FINGER_NAMES } from './mannequin.js';
const mir = (v) => [v[0], -v[1], -v[2]];
function sym(def) { const o = {}; for (const k in def) { if (k.startsWith('L:')) { const n = k.slice(2); o['Left' + n] = def[k]; o['Right' + n] = mir(def[k]); } else o[k] = def[k]; } return o; }
const base = { 'L:Arm': [0, 0, -74], 'L:ForeArm': [0, -9, 0], 'L:Hand': [0, 0, 0], 'L:UpLeg': [0, 0, -2.5], 'L:Leg': [3, 0, 0], 'Head': [-2, 0, 0], 'Spine1': [1, 0, 0] };
export const POSE_PRESETS = [
  { name: '站立', data: sym({ ...base }), curl: 0.2 },
  { name: 'T 字', data: sym({}), curl: 0 },
  { name: 'A 字', data: sym({ 'L:Arm': [0, 0, -38], 'L:ForeArm': [0, 0, 0] }), curl: 0.1 },
  { name: '叉腰', data: sym({ 'L:Arm': [10, -25, -52], 'L:ForeArm': [0, -118, 0], 'L:Hand': [0, 0, 8], 'L:UpLeg': [0, 0, -6], 'Spine1': [1, 0, 0], 'Head': [-2, 0, 0] }), curl: 0.5 },
  { name: '抱胸', data: sym({ 'L:Arm': [14, -42, -58], 'L:ForeArm': [0, -128, 0], 'Head': [3, 0, 0] }), curl: 0.6 },
  { name: '双手举起', data: sym({ 'L:Arm': [0, -14, 62], 'L:ForeArm': [0, -10, 0], 'Head': [-8, 0, 0] }), curl: 0.2 },
  { name: '行走', data: sym({ 'L:Arm': [26, 0, -72], 'L:ForeArm': [0, -26, 0], 'L:UpLeg': [-26, 0, -2], 'L:Leg': [8, 0, 0], 'Spine1': [4, 3, 0], 'Spine2': [2, -4, 0] }), curl: 0.2, fix: (d) => { d.RightArm = [-26, 0, 72]; d.RightForeArm = [0, 9, 0]; d.RightUpLeg = [18, 0, 2]; d.RightLeg = [28, 0, 0]; d.LeftLeg = [4, 0, 0]; d.RightFoot = [-14, 0, 0]; d.LeftFoot = [-4, 0, 0]; } },
  { name: '奔跑', data: sym({ 'L:Arm': [-40, 0, -64], 'L:ForeArm': [0, -92, 0], 'L:UpLeg': [-62, 0, -2], 'L:Leg': [18, 0, 0], 'Spine1': [14, 0, 0], 'Head': [-12, 0, 0] }), curl: 0.6, fix: (d) => { d.RightArm = [40, 0, 64]; d.RightForeArm = [0, 92, 0]; d.RightUpLeg = [22, 0, 2]; d.RightLeg = [78, 0, 0]; d.RightFoot = [-10, 0, 0]; d._hips = [0, 0.93, 0]; } },
  { name: '坐姿', data: sym({ 'L:UpLeg': [-90, 0, -3], 'L:Leg': [90, 0, 0], 'L:Foot': [0, 0, 0], 'L:Arm': [0, 0, -66], 'L:ForeArm': [0, -62, 0], 'Spine1': [-2, 0, 0], 'Head': [0, 0, 0], _hips: [0, 0.54, -0.02] }), curl: 0.3 },
  { name: '蹲姿', data: sym({ 'L:UpLeg': [-112, 0, -12], 'L:Leg': [130, 0, 0], 'L:Foot': [-14, 0, 0], 'L:Arm': [-10, 0, -50], 'L:ForeArm': [0, -40, 0], 'Spine1': [20, 0, 0], 'Spine2': [10, 0, 0], 'Head': [-24, 0, 0], _hips: [0, 0.36, -0.12] }), curl: 0.4 },
  { name: '格斗架势', data: sym({ 'L:Arm': [0, -28, -40], 'L:ForeArm': [0, -118, 0], 'L:UpLeg': [-18, -12, -8], 'L:Leg': [22, 0, 0], 'Spine1': [6, 14, 0], 'Head': [-4, -10, 0], _hips: [0, 0.88, 0] }), curl: 0.9, fix: (d) => { d.RightUpLeg = [18, 12, 10]; d.RightLeg = [28, 0, 0]; d.RightFoot = [-8, 0, 0]; d.RightArm = [0, 40, 55]; d.RightForeArm = [0, 110, 0]; d.Hips = [0, -18, 0]; } },
  { name: '挥手', data: sym({ 'L:Arm': [0, 0, -74], 'L:ForeArm': [0, -9, 0] }), curl: 0.1, fix: (d) => { d.RightArm = [-90, 0, -12]; d.RightForeArm = [0, 82, 0]; d.RightHand = [0, 0, -12]; d.Head = [0, 5, 4]; } },
  { name: '思考', data: sym({ 'L:Arm': [0, 0, -74], 'L:ForeArm': [0, -9, 0] }), curl: 0.2, fix: (d) => { d.RightArm = [-34, 0, 10]; d.RightForeArm = [0, 140, 0]; d.RightHand = [0, 0, -10]; d.Head = [12, 6, 6]; d.Spine1 = [5, 0, 0]; } },
  { name: '敬礼', data: sym({ 'L:Arm': [0, 0, -74], 'L:ForeArm': [0, -9, 0] }), curl: 0.05, fix: (d) => { d.RightArm = [-10, -50, 58]; d.RightForeArm = [0, 125, 0]; d.RightHand = [0, 0, 0]; d.Head = [-2, 0, 0]; } },
  { name: '双手合十', data: sym({ 'L:Arm': [20, -50, -52], 'L:ForeArm': [0, -118, 0], 'L:Hand': [0, 0, 0], 'Head': [8, 0, 0] }), curl: 0.0 },
  { name: '伸手指向', data: sym({ 'L:Arm': [0, 0, -74], 'L:ForeArm': [0, -9, 0] }), curl: 0.2, fix: (d) => { d.RightArm = [0, -88, 0]; d.RightForeArm = [0, 0, 0]; d.Head = [0, 8, 0]; } },
];
export function presetPoseData(p) { const d = { ...p.data }; if (p.fix) p.fix(d); return d; }
// 手势预设（curl: 五指 0..1；spread）
export const HAND_PRESETS = [
  ['张开', { Thumb: 0, Index: 0, Middle: 0, Ring: 0, Pinky: 0 }, 1], ['自然', { Thumb: 0.25, Index: 0.25, Middle: 0.3, Ring: 0.35, Pinky: 0.4 }, 0], ['握拳', { Thumb: 0.9, Index: 1, Middle: 1, Ring: 1, Pinky: 1 }, 0],
  ['指点', { Thumb: 0.9, Index: 0, Middle: 1, Ring: 1, Pinky: 1 }, 0], ['比耶', { Thumb: 0.8, Index: 0, Middle: 0, Ring: 1, Pinky: 1 }, 0.6], ['竖拇指', { Thumb: 0, Index: 1, Middle: 1, Ring: 1, Pinky: 1 }, 0],
  ['OK', { Thumb: 0.55, Index: 0.6, Middle: 0, Ring: 0, Pinky: 0 }, 0.3], ['抓握', { Thumb: 0.55, Index: 0.6, Middle: 0.6, Ring: 0.6, Pinky: 0.6 }, 0.2],
];
export { FINGER_NAMES };
