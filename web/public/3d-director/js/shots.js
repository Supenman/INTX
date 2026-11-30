// 快速机位：相对角色朝向的标准景别（移植自 JPAI 3D GUIDE 的机位预设；“正面”= 角色面朝的方向）
import * as THREE from 'three';

// position / target 以“角色站在原点、面向 +Z、身高 1.75 m”为基准
export const SHOT_PRESETS = [
  ['常用', [
    ['front-mid', '正面中景', [0, 1.35, 4.2], [0, 1.05, 0], 40], ['front-near', '正面近景', [0, 1.52, 2.85], [0, 1.28, 0], 38], ['front-close', '正面特写', [0, 1.62, 2.15], [0, 1.48, 0], 34],
    ['front-wide', '正面全景', [0, 1.45, 6.6], [0, 0.85, 0], 48], ['back-mid', '背面中景', [0, 1.4, -4.2], [0, 1.05, 0], 40], ['back-near', '背面近景', [0, 1.52, -2.85], [0, 1.28, 0], 38],
    ['back-wide', '背面远景', [0, 1.55, -7.2], [0, 0.95, 0], 50], ['left-profile', '左侧中景', [-4.2, 1.4, 0], [0, 1.05, 0], 40], ['right-profile', '右侧中景', [4.2, 1.4, 0], [0, 1.05, 0], 40],
    ['front-left-45', '左前 45°', [-3.1, 1.45, 3.1], [0, 1.08, 0], 42], ['front-right-45', '右前 45°', [3.1, 1.45, 3.1], [0, 1.08, 0], 42], ['side-track', '侧面跟拍', [4.1, 1.45, 1.8], [0, 1.05, 0], 42],
  ]],
  ['全身', [
    ['front-full', '正面全身', [0, 1.28, 5.2], [0, 0.92, 0], 42], ['back-full', '背面全身', [0, 1.28, -5.2], [0, 0.92, 0], 42], ['left-full', '左侧全身', [-5.2, 1.28, 0], [0, 0.92, 0], 42],
    ['right-full', '右侧全身', [5.2, 1.28, 0], [0, 0.92, 0], 42], ['back-left-full', '左后 45°', [-3.7, 1.3, -3.7], [0, 0.92, 0], 42], ['back-right-full', '右后 45°', [3.7, 1.3, -3.7], [0, 0.92, 0], 42],
  ]],
  ['俯仰 / 特殊', [
    ['high-45', '45° 俯拍', [0, 4.2, 4.1], [0, 0.9, 0], 44], ['top', '垂直鸟瞰', [0, 7.5, 0.02], [0, 0, 0], 55], ['low', '低角度仰拍', [0, 0.5, 3.1], [0, 1.45, 0], 50],
    ['low-wide', '低机位广角', [0.6, 0.35, 2.4], [0, 1.25, 0], 72], ['ots-left', '左侧过肩', [-1.1, 1.65, -1.9], [0, 1.2, 1.6], 40], ['ots-right', '右侧过肩', [1.1, 1.65, -1.9], [0, 1.2, 1.6], 40],
    ['dutch', '荷兰角', [1.1, 1.55, 3.7], [0, 1.15, 0], 42, 13],
  ]],
];
// 说明：左 / 右 按观众视角（从正面看过去的画面左右），与 JPAI 3D GUIDE 一致
const _Y = new THREE.Vector3(0, 1, 0);
export function applyShot(rig, ch, preset) {
  const [, , P, T, fov, roll = 0] = preset; ch.group.updateMatrixWorld(true);
  const o = ch.groundWorld(new THREE.Vector3()); const yaw = ch.group.rotation.y; const s = ch.group.scale.x || 1;
  const tf = (v) => { const x = v[0] * s, z = v[2] * s; return new THREE.Vector3(o.x + x * Math.cos(yaw) + z * Math.sin(yaw), o.y + v[1] * s, o.z - x * Math.sin(yaw) + z * Math.cos(yaw)); };
  const pos = tf(P), tgt = tf(T); rig.group.position.copy(pos);
  const m = new THREE.Matrix4().lookAt(pos, tgt, _Y); rig.group.quaternion.setFromRotationMatrix(m); if (roll) rig.group.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), THREE.MathUtils.degToRad(roll)));
  rig.setFov(fov); return { pos, tgt };
}
