// 关节 IK：拖动关节球时让上游骨骼自然联动
// · 手 / 脚：解析两骨 IK（肘、膝只在铰链方向弯曲，不会反折，伸直时也不会卡死），链长 ≥4 时肩、胸再参与
// · 其它关节：CCD 迭代（移植自 JPAI 3D GUIDE 的 ccdIk：damping 0.72 / 每步 ≤24° / 18 次迭代），叠加膝肘铰链限制
import * as THREE from 'three';
import { BONE_PARENT, POSE_BONES } from './mannequin.js';

const POSE_SET = new Set(POSE_BONES);
const D2R = Math.PI / 180;
// 铰链关节（局部轴 + 角度范围°）：与内置动作 / 姿势预设的约定一致（膝 +X 屈，左肘 −Y、右肘 +Y 屈）
export const HINGES = {
  LeftLeg: { axis: new THREE.Vector3(1, 0, 0), min: -2, max: 155 }, RightLeg: { axis: new THREE.Vector3(1, 0, 0), min: -2, max: 155 },
  LeftForeArm: { axis: new THREE.Vector3(0, 1, 0), min: -155, max: 2 }, RightForeArm: { axis: new THREE.Vector3(0, 1, 0), min: -2, max: 155 },
};
// 躯干类关节的最大偏转（°，相对标准站姿）：链长较长时肩、胸、颈不会被拧过头
export const CONES = { LeftShoulder: 30, RightShoulder: 30, Spine: 25, Spine1: 25, Spine2: 25, Neck: 40, Head: 60 };
export const IK_DEPTH_LABEL = { 2: '局部', 3: '自然', 4: '扩展', 5: '全链' };
const LIMB = { LeftHand: ['LeftArm', 'LeftForeArm'], RightHand: ['RightArm', 'RightForeArm'], LeftFoot: ['LeftUpLeg', 'LeftLeg'], RightFoot: ['RightUpLeg', 'RightLeg'] };

// IK 链（根 → 末端，不含髋部：拖手脚时骨盆不动，腿不会被带着转）
export function ikChain(end, depth = 3) {
  const d = Math.max(2, Math.min(5, Math.round(depth) || 3)); const names = [end]; let cur = end;
  while (names.length < d) { const p = BONE_PARENT[cur]; if (!p || p === 'Hips' || !POSE_SET.has(p)) break; names.unshift(p); cur = p; }
  return names;
}
// 不能靠 IK 移动的关节（髋部本身、腰、大腿根：它们刚性连在骨盆上）→ 拖动时整体移动骨盆
export const movesPelvis = (name, depth) => name === 'Hips' || ikChain(name, depth).length < 2;

// 四元数绕轴的扭转角（swing-twist 分解）
function twistAngle(q, axis) { const d = q.x * axis.x + q.y * axis.y + q.z * axis.z; let a = 2 * Math.atan2(d, q.w); if (a > Math.PI) a -= 2 * Math.PI; if (a < -Math.PI) a += 2 * Math.PI; return a; }
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3(), _w = new THREE.Vector3();
export function constrainHinge(name, bone) {
  const H = HINGES[name]; if (!H) return; const a = twistAngle(bone.quaternion, H.axis);
  bone.quaternion.setFromAxisAngle(H.axis, THREE.MathUtils.clamp(a, H.min * D2R, H.max * D2R));
}
export function constrainCone(name, bone) {
  const m = CONES[name]; if (!m) return; const q = bone.quaternion; if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w); const a = 2 * Math.acos(Math.min(1, q.w)); const lim = m * D2R;
  if (a > lim) q.slerpQuaternions(_q.identity(), q.clone(), lim / a);
}
// 设置骨骼的世界朝向（保持父级不变）
function setWorldQuat(bone, wq) { bone.parent ? bone.parent.getWorldQuaternion(_q3).invert().multiply(wq) : _q3.copy(wq); bone.quaternion.copy(_q3).normalize(); }
// 把骨骼旋转一个世界空间增量
function rotateWorld(bone, dq) { bone.getWorldQuaternion(_q2); _q2.premultiply(dq); setWorldQuat(bone, _q2); }

// 解析两骨 IK：a(根) - b(中间铰链) - c(末端)；末端位置到达 target（够不到时尽量伸直指向目标）
export function twoBoneIK(bones, a, b, c, target, { limits = true } = {}) {
  const A = bones[a], B = bones[b], C = bones[c]; A.updateMatrixWorld(true);
  const H = HINGES[b]; const pA = A.getWorldPosition(new THREE.Vector3());
  if (H) {
    const s = A.getWorldScale(_v).x || 1; const u = B.position.clone().multiplyScalar(s);           // a 局部空间中 a→b
    const phi0 = twistAngle(B.quaternion, H.axis); const T = _q.setFromAxisAngle(H.axis, phi0).invert().multiply(B.quaternion); // b 的非铰链部分
    const w0 = C.position.clone().multiplyScalar(s).applyQuaternion(T);                            // φ=0 时 b→c
    const k = H.axis; const wPar = _v2.copy(k).multiplyScalar(k.dot(w0)); const wPerp = _v3.copy(w0).sub(wPar); const kxw = _v4.copy(k).cross(wPerp);
    const alpha = u.dot(wPerp), beta = u.dot(kxw), rho = Math.hypot(alpha, beta);
    const dMax = Math.sqrt(u.lengthSq() + w0.lengthSq() + 2 * (u.dot(wPar) + rho)) * 0.9995, dMin = Math.sqrt(Math.max(0, u.lengthSq() + w0.lengthSq() + 2 * (u.dot(wPar) - rho))) * 1.0005 + 1e-4;
    const d = THREE.MathUtils.clamp(pA.distanceTo(target), dMin, dMax);
    if (rho > 1e-9) {
      const K = (d * d - u.lengthSq() - w0.lengthSq()) / 2 - u.dot(wPar); const del = Math.atan2(beta, alpha); const ac = Math.acos(THREE.MathUtils.clamp(K / rho, -1, 1));
      const wrap = (x) => Math.atan2(Math.sin(x), Math.cos(x)); const lo = (limits ? H.min : -180) * D2R, hi = (limits ? H.max : 180) * D2R;
      const cand = [wrap(del + ac), wrap(del - ac)]; const inR = cand.filter((x) => x >= lo - 1e-6 && x <= hi + 1e-6);
      let phi; if (inR.length) phi = inR.reduce((p, x) => (Math.abs(x - phi0) < Math.abs(p - phi0) ? x : p));
      else { const D = (x) => Math.abs(Math.sqrt(Math.max(0, u.lengthSq() + w0.lengthSq() + 2 * (u.dot(wPar) + alpha * Math.cos(x) + beta * Math.sin(x)))) - d); phi = cand.map((x) => THREE.MathUtils.clamp(x, lo, hi)).reduce((p, x) => (D(x) < D(p) ? x : p)); }
      B.quaternion.copy(_q2.setFromAxisAngle(H.axis, phi).multiply(T)).normalize();
    }
  }
  A.updateMatrixWorld(true);
  // 根骨骼：把 a→c 转到 a→target（最小旋转，保留原来的膝 / 肘朝向）
  const pC = C.getWorldPosition(_w); const from = pC.sub(pA).normalize(); const to = _v.copy(target).sub(pA);
  if (to.lengthSq() > 1e-10 && from.lengthSq() > 1e-10) { to.normalize(); rotateWorld(A, _q.setFromUnitVectors(from, to)); A.updateMatrixWorld(true); }
  return C.getWorldPosition(_w).distanceTo(target);
}

// CCD：chainNames 根→末端（末端 = 被拖动的关节）
export function solveCcd(bones, chainNames, target, { iterations = 18, tolerance = 0.006, damping = 0.72, maxStep = 24 * D2R, limits = true, skip = 0 } = {}) {
  const chain = chainNames.map((n) => bones[n]); if (chain.length < 2) return Infinity; const eff = chain[chain.length - 1]; const root = chain[0];
  const E = new THREE.Vector3(), J = new THREE.Vector3(), toE = new THREE.Vector3(), toT = new THREE.Vector3(), axis = new THREE.Vector3(), dq = new THREE.Quaternion();
  // 伸直的膝 / 肘先预弯一点，避免奇异点卡死
  if (limits) for (let i = 0; i < chain.length - 1; i++) { const H = HINGES[chainNames[i]]; if (H && Math.abs(twistAngle(chain[i].quaternion, H.axis)) < 3 * D2R) chain[i].quaternion.setFromAxisAngle(H.axis, (H.max > 10 ? 6 : -6) * D2R); }
  root.updateMatrixWorld(true);
  for (let it = 0; it < iterations; it++) {
    if (eff.getWorldPosition(E).distanceTo(target) <= tolerance) break;
    for (let i = chain.length - 2 - skip; i >= 0; i--) {
      const bone = chain[i]; bone.getWorldPosition(J); eff.getWorldPosition(E);
      toE.subVectors(E, J); toT.subVectors(target, J); if (toE.lengthSq() < 1e-8 || toT.lengthSq() < 1e-8) continue; toE.normalize(); toT.normalize();
      const ang = Math.min(maxStep, Math.acos(THREE.MathUtils.clamp(toE.dot(toT), -1, 1)) * damping); if (ang < 1e-5) continue;
      axis.crossVectors(toE, toT); if (axis.lengthSq() < 1e-8) { axis.set(0, 1, 0).cross(toE); if (axis.lengthSq() < 1e-8) axis.set(1, 0, 0).cross(toE); } axis.normalize();
      rotateWorld(bone, dq.setFromAxisAngle(axis, ang)); if (limits) { constrainHinge(chainNames[i], bone); constrainCone(chainNames[i], bone); } bone.updateMatrixWorld(true);
    }
  }
  return eff.getWorldPosition(E).distanceTo(target);
}

// 拖动关节的统一入口：返回实际被改动的骨骼名
export function solveJointIK(bones, end, target, { depth = 3, limits = true } = {}) {
  const chain = ikChain(end, depth); if (chain.length < 2) return [];
  const limb = LIMB[end];
  if (limb && chain.length >= 3) {
    // 手 / 脚：两骨解析；链更长时（肩、胸）在够不到目标时才参与
    const extra = chain.slice(0, chain.length - 3); let err = twoBoneIK(bones, limb[0], limb[1], end, target, { limits });
    for (let it = 0; it < 8 && extra.length && err > 0.004; it++) { solveCcd(bones, [...extra, limb[0], end], target, { iterations: 1, damping: 0.5, maxStep: 8 * D2R, limits, skip: 1 }); err = twoBoneIK(bones, limb[0], limb[1], end, target, { limits }); }
    return chain.slice(0, -1);
  }
  solveCcd(bones, chain, target, { limits }); return chain.slice(0, -1);
}
