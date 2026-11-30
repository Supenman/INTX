// 程序化生成的艺术人偶：Mixamo 兼容骨架（65 根骨骼，T-Pose，米制，朝向 +Z，角色左手在 +X）
// 因为骨骼命名与层级和 Mixamo 完全一致，Mixamo 下载的 FBX 动作可直接重定向使用。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const PREFIX = 'mixamorig';
export const canonBoneName = (n) => String(n || '').replace(/^.*[|:]/, '').replace(/^mixamorig/i, '').replace(/[^A-Za-z0-9_]/g, '');

// ---------- 骨架定义 ----------
const DEF = {}; const ORDER = [];
function def(name, parent, pos) { DEF[name] = { parent, pos }; ORDER.push(name); }
def('Hips', null, [0, 0.95, 0]);
def('Spine', 'Hips', [0, 1.02, 0]); def('Spine1', 'Spine', [0, 1.15, 0]); def('Spine2', 'Spine1', [0, 1.28, 0]);
def('Neck', 'Spine2', [0, 1.46, 0]); def('Head', 'Neck', [0, 1.56, 0.005]); def('HeadTop_End', 'Head', [0, 1.76, 0.005]);
const FINGERS = {
  Thumb: [[0.725, 1.395, 0.020], [0.748, 1.390, 0.040], [0.768, 1.390, 0.056], [0.783, 1.390, 0.066]],
  Index: [[0.775, 1.400, 0.028], [0.810, 1.400, 0.028], [0.835, 1.400, 0.028], [0.855, 1.400, 0.028]],
  Middle: [[0.780, 1.400, 0.010], [0.818, 1.400, 0.010], [0.847, 1.400, 0.010], [0.868, 1.400, 0.010]],
  Ring: [[0.775, 1.400, -0.008], [0.810, 1.400, -0.008], [0.836, 1.400, -0.008], [0.856, 1.400, -0.008]],
  Pinky: [[0.765, 1.400, -0.025], [0.792, 1.400, -0.025], [0.812, 1.400, -0.025], [0.828, 1.400, -0.025]],
};
export const FINGER_NAMES = Object.keys(FINGERS);
for (const side of ['Left', 'Right']) {
  const s = side === 'Left' ? 1 : -1; const mx = (p) => [p[0] * s, p[1], p[2]];
  def(side + 'Shoulder', 'Spine2', mx([0.05, 1.40, 0])); def(side + 'Arm', side + 'Shoulder', mx([0.17, 1.40, 0]));
  def(side + 'ForeArm', side + 'Arm', mx([0.45, 1.40, 0])); def(side + 'Hand', side + 'ForeArm', mx([0.70, 1.40, 0]));
  for (const f of FINGER_NAMES) FINGERS[f].forEach((p, i) => def(`${side}Hand${f}${i + 1}`, i === 0 ? side + 'Hand' : `${side}Hand${f}${i}`, mx(p)));
  def(side + 'UpLeg', 'Hips', mx([0.09, 0.92, 0])); def(side + 'Leg', side + 'UpLeg', mx([0.09, 0.50, 0]));
  def(side + 'Foot', side + 'Leg', mx([0.09, 0.10, -0.02])); def(side + 'ToeBase', side + 'Foot', mx([0.09, 0.045, 0.10])); def(side + 'Toe_End', side + 'ToeBase', mx([0.09, 0.03, 0.17]));
}
export const BONE_ORDER = ORDER;                                      // 规范名（无前缀）
export const BONE_PARENT = Object.fromEntries(ORDER.map(n => [n, DEF[n].parent]));
export const REST_WORLD = Object.fromEntries(ORDER.map(n => [n, DEF[n].pos]));
export const HIPS_REST_Y = DEF.Hips.pos[1];

export const BONE_LABELS = {
  Hips: '髋部', Spine: '腰', Spine1: '脊柱', Spine2: '胸', Neck: '颈', Head: '头',
  LeftShoulder: '左肩', LeftArm: '左上臂', LeftForeArm: '左前臂', LeftHand: '左手',
  RightShoulder: '右肩', RightArm: '右上臂', RightForeArm: '右前臂', RightHand: '右手',
  LeftUpLeg: '左大腿', LeftLeg: '左小腿', LeftFoot: '左脚', LeftToeBase: '左脚趾',
  RightUpLeg: '右大腿', RightLeg: '右小腿', RightFoot: '右脚', RightToeBase: '右脚趾',
};
export const POSE_BONES = Object.keys(BONE_LABELS);
export const BONE_GROUPS = [
  ['躯干', ['Hips', 'Spine', 'Spine1', 'Spine2']], ['头颈', ['Neck', 'Head']],
  ['左臂', ['LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand']], ['右臂', ['RightShoulder', 'RightArm', 'RightForeArm', 'RightHand']],
  ['左腿', ['LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase']], ['右腿', ['RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase']],
];

// ---------- 几何：由基本体拼出艺术人偶 ----------
const V = (a) => new THREE.Vector3(...a);
const _up = new THREE.Vector3(0, 1, 0);
function capsule(a, b, ra, rb, seg = 14) {
  const A = V(a), B = V(b); const dir = B.clone().sub(A); const len = dir.length();
  const parts = [];
  const cyl = new THREE.CylinderGeometry(rb, ra, len, seg, 1, true);
  const q = new THREE.Quaternion().setFromUnitVectors(_up, dir.clone().normalize());
  cyl.applyMatrix4(new THREE.Matrix4().compose(A.clone().add(B).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1))); parts.push(cyl);
  const s1 = new THREE.SphereGeometry(ra, seg, 10); s1.translate(A.x, A.y, A.z); parts.push(s1);
  const s2 = new THREE.SphereGeometry(rb, seg, 10); s2.translate(B.x, B.y, B.z); parts.push(s2);
  return parts;
}
function ellipsoid(c, r, rotEuler) {
  const g = new THREE.SphereGeometry(1, 24, 16); g.scale(r[0], r[1], r[2]);
  if (rotEuler) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rotEuler)));
  g.translate(c[0], c[1], c[2]); return [g];
}
function roundedBox(c, size, rad = 0.012) {
  // 近似圆角盒：用缩放球体 + 盒子的组合太重，这里直接用被拉伸的球近似手掌/脚掌
  return ellipsoid(c, [size[0] / 2, size[1] / 2, size[2] / 2]);
}


// 躯干放样：椭圆截面逐层插值，顶点权重在相邻脊柱骨骼间线性混合，弯腰时更柔顺
function torsoLoft() {
  const prof = [ // y, 半宽x, 半深z
    [0.875, 0.060, 0.050], [0.905, 0.125, 0.082], [0.950, 0.163, 0.100], [1.010, 0.158, 0.095], [1.080, 0.140, 0.086], [1.150, 0.135, 0.084],
    [1.220, 0.152, 0.092], [1.290, 0.180, 0.104], [1.360, 0.196, 0.110], [1.420, 0.178, 0.098], [1.455, 0.120, 0.072], [1.478, 0.055, 0.045], [1.486, 0.01, 0.01]];
  const anchors = [['Hips', 0.95], ['Spine', 1.02], ['Spine1', 1.15], ['Spine2', 1.28], ['Neck', 1.46]];
  const SEG = 28, pos = [], idxs = [], si = [], sw = [];
  for (let r = 0; r < prof.length; r++) {
    const [y, hw, hd] = prof[r];
    let a = 0; while (a < anchors.length - 2 && y > anchors[a + 1][1]) a++;
    const y0 = anchors[a][1], y1 = anchors[a + 1][1]; const t = THREE.MathUtils.clamp((y - y0) / (y1 - y0), 0, 1);
    for (let k = 0; k < SEG; k++) {
      const th = (k / SEG) * Math.PI * 2; pos.push(Math.sin(th) * hw, y, Math.cos(th) * hd + 0.0);
      si.push(ORDER.indexOf(anchors[a][0]), ORDER.indexOf(anchors[a + 1][0]), 0, 0); sw.push(1 - t, t, 0, 0);
    }
  }
  for (let r = 0; r < prof.length - 1; r++) for (let k = 0; k < SEG; k++) {
    const a = r * SEG + k, b = r * SEG + (k + 1) % SEG, c = a + SEG, d = b + SEG; idxs.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setIndex(idxs); g.computeVertexNormals(); return g;
}

function buildParts() {
  const W = REST_WORLD; const parts = []; // {bone, geos}
  const add = (bone, geos) => parts.push({ bone, geos });
  // 躯干
  add('Hips', [torsoLoft()]);
  add('Neck', capsule([0, 1.44, 0.0], [0, 1.545, 0.005], 0.045, 0.040));
  add('Head', [...ellipsoid([0, 1.655, 0.005], [0.083, 0.105, 0.095]), ...ellipsoid([0, 1.64, 0.092], [0.012, 0.016, 0.014])]);
  for (const side of ['Left', 'Right']) {
    const s = side === 'Left' ? 1 : -1; const m = (n) => W[side + n];
    add(side + 'Shoulder', capsule([s * 0.02, 1.405, 0], m('Arm'), 0.045, 0.052));
    add(side + 'Arm', capsule(m('Arm'), m('ForeArm'), 0.050, 0.040));
    add(side + 'ForeArm', capsule(m('ForeArm'), m('Hand'), 0.040, 0.030));
    add(side + 'Hand', roundedBox([s * 0.745, 1.40, 0.004], [0.095, 0.022, 0.082]));
    for (const f of FINGER_NAMES) for (let i = 1; i <= 3; i++) {
      const a = m(`Hand${f}${i}`), b = m(`Hand${f}${i + 1}`); const r = f === 'Thumb' ? 0.0105 : 0.009;
      add(`${side}Hand${f}${i}`, capsule(a, b, r, r * 0.88, 8));
    }
    add(side + 'UpLeg', capsule([s * 0.09, 0.93, 0], m('Leg'), 0.078, 0.056));
    add(side + 'Leg', capsule(m('Leg'), m('Foot'), 0.056, 0.040));
    add(side + 'Foot', ellipsoid([s * 0.09, 0.052, 0.045], [0.043, 0.048, 0.105]));
    add(side + 'ToeBase', ellipsoid([s * 0.09, 0.030, 0.145], [0.040, 0.026, 0.045]));
  }
  return parts;
}

export function buildMannequin(color = '#4F8EF7') {
  const bones = []; const byName = {};
  for (const n of ORDER) {
    const b = new THREE.Bone(); b.name = PREFIX + n; byName[n] = b; bones.push(b);
    const d = DEF[n]; const pw = d.parent ? DEF[d.parent].pos : [0, 0, 0];
    b.position.set(d.pos[0] - pw[0], d.pos[1] - pw[1], d.pos[2] - pw[2]);
    if (d.parent) byName[d.parent].add(b);
  }
  const idx = Object.fromEntries(ORDER.map((n, i) => [n, i]));
  const geos = [];
  for (const p of buildParts()) {
    const bi = idx[p.bone]; if (bi == null) continue;
    for (const g of p.geos) {
      if (g.attributes.skinIndex) { geos.push(g); continue; }
      const n = g.attributes.position.count; const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) { si[i * 4] = bi; sw[i * 4] = 1; }
      g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
      geos.push(g);
    }
  }
  for (const g of geos) { g.deleteAttribute('uv'); }
  const geo = mergeGeometries(geos, false);
  geo.computeBoundingSphere();
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.0 });
  const mesh = new THREE.SkinnedMesh(geo, mat); mesh.name = 'Mannequin'; mesh.frustumCulled = false;
  const skel = new THREE.Skeleton(bones);
  mesh.add(byName.Hips); mesh.bind(skel);
  return { mesh, skeleton: skel, bones: byName, boneIndex: idx };
}

// ---------- 手指卷曲 ----------
const CURL = { Thumb: [30, 40, 35], Index: [80, 95, 70], Middle: [85, 100, 75], Ring: [85, 100, 75], Pinky: [85, 95, 70] };
// 返回 {boneName: [x,y,z] 弧度} 的欧拉角，curl:0 伸直 ~ 1 握拳；spread:左右张开(-1..1)
export function fingerEuler(side, finger, curl, spread = 0) {
  const s = side === 'Left' ? 1 : -1; const out = {}; const A = CURL[finger];
  for (let i = 1; i <= 3; i++) {
    const a = THREE.MathUtils.degToRad(A[i - 1] * curl);
    if (finger === 'Thumb') out[`${side}Hand${finger}${i}`] = [0, -s * a * 0.55, -s * a * 0.7];
    else out[`${side}Hand${finger}${i}`] = [0, i === 1 ? s * THREE.MathUtils.degToRad(spread * 12) : 0, -s * a];
  }
  return out;
}
export const FINGER_LABELS = { Thumb: '拇指', Index: '食指', Middle: '中指', Ring: '无名指', Pinky: '小指' };
