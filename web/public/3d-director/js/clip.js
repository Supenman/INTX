// 动作片段：与骨架无关的“世界空间旋转增量”格式（相对 T-Pose 的增量），可重定向到任意 Mixamo 命名的骨架
import * as THREE from 'three';
import { canonBoneName, BONE_ORDER, BONE_PARENT, REST_WORLD } from './mannequin.js';
import { uid } from './util.js';

const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion();
const r4 = (n) => Math.round(n * 10000) / 10000;

export class Clip {
  constructor(o) {
    this.id = o.id || uid('clip'); this.name = o.name || 'Clip'; this.fps = o.fps || 30;
    this.frames = o.frames; this.bones = o.bones;          // {Name: Float32Array(frames*4 | 4)}
    this.hips = o.hips || null;                             // Float32Array(frames*3) 归一化位移（÷髋高）
    this.duration = Math.max(0.001, (this.frames - 1) / this.fps);
    this.category = o.category || '';
    this.meta = o.meta || {};
    this._rootEnd = null;
  }
  // 采样：把世界增量四元数写入 out[name]（THREE.Quaternion），返回 hips 位移到 outPos（归一化）
  sample(t, out, outPos) {
    const f = THREE.MathUtils.clamp(t, 0, this.duration) * this.fps;
    const i0 = Math.min(this.frames - 1, Math.floor(f)), i1 = Math.min(this.frames - 1, i0 + 1), a = f - i0;
    for (const n in this.bones) {
      const arr = this.bones[n]; const o = out[n]; if (!o) continue;
      if (arr.length === 4) { o.set(arr[0], arr[1], arr[2], arr[3]); continue; }
      q1.fromArray(arr, i0 * 4); q2.fromArray(arr, i1 * 4); o.copy(q1).slerp(q2, a);
    }
    if (outPos) {
      if (this.hips) {
        const h = this.hips; const b0 = i0 * 3, b1 = i1 * 3;
        outPos.set(h[b0] + (h[b1] - h[b0]) * a, h[b0 + 1] + (h[b1 + 1] - h[b0 + 1]) * a, h[b0 + 2] + (h[b1 + 2] - h[b0 + 2]) * a);
      } else outPos.set(0, 0, 0);
    }
  }
  hipsAt(t, outPos) { this.sample(t, {}, outPos); return outPos; }
  toJSON() {
    const bones = {};
    for (const n in this.bones) bones[n] = Array.from(this.bones[n], r4);
    return { v: 1, id: this.id, name: this.name, fps: this.fps, frames: this.frames, category: this.category, meta: this.meta, bones, hips: this.hips ? Array.from(this.hips, (x) => Math.round(x * 100000) / 100000) : null };
  }
  static fromJSON(j) {
    const bones = {}; for (const n in j.bones) bones[n] = Float32Array.from(j.bones[n]);
    return new Clip({ id: j.id, name: j.name, fps: j.fps, frames: j.frames, category: j.category, meta: j.meta, bones, hips: j.hips ? Float32Array.from(j.hips) : null });
  }
  clone(newName) { return Clip.fromJSON({ ...this.toJSON(), id: uid('clip'), name: newName || this.name }); }
  // 截取 [t0,t1] 生成新片段
  slice(t0, t1, name) {
    const f0 = Math.round(t0 * this.fps), f1 = Math.min(this.frames - 1, Math.round(t1 * this.fps)); const n = Math.max(2, f1 - f0 + 1);
    const bones = {}; for (const k in this.bones) { const a = this.bones[k]; bones[k] = a.length === 4 ? a.slice() : a.slice(f0 * 4, (f0 + n) * 4); }
    const hips = this.hips ? this.hips.slice(f0 * 3, (f0 + n) * 3) : null;
    return new Clip({ name: name || this.name, fps: this.fps, frames: n, bones, hips, category: this.category, meta: this.meta });
  }
}

// ---------- 从 FBX/GLB 加载的源骨架烘焙 ----------
function collectBones(root) {
  const src = {}; root.traverse((o) => { if (o.isBone) { const c = canonBoneName(o.name); if (c in BONE_PARENT) src[c] = o; } });
  return src;
}
function basisQuat(xs, ys) {
  const x = xs.clone().normalize(), y = ys.clone().normalize();
  const z = new THREE.Vector3().crossVectors(x, y).normalize(); const y2 = new THREE.Vector3().crossVectors(z, x).normalize();
  const m = new THREE.Matrix4().makeBasis(x, y2, z); return new THREE.Quaternion().setFromRotationMatrix(m);
}

export function bakeClips(root, animations, { fps = 30, namePrefix = '', categoryName = '' } = {}) {
  // 先复位到绑定姿态
  root.updateMatrixWorld(true);
  root.traverse((o) => { if (o.isSkinnedMesh && o.skeleton) { o.skeleton.pose(); } });
  root.updateMatrixWorld(true);
  const src = collectBones(root);
  if (!src.Hips) throw new Error('未找到 Hips 骨骼：动作需要使用 Mixamo 命名的骨架');
  const names = BONE_ORDER.filter((n) => src[n]);
  const wq = new THREE.Quaternion(), wp = new THREE.Vector3();
  const restQ = {}, restP = {};
  for (const n of names) { src[n].getWorldQuaternion(wq); restQ[n] = wq.clone(); src[n].getWorldPosition(wp); restP[n] = wp.clone(); }
  let minY = Infinity; for (const n of names) minY = Math.min(minY, restP[n].y);
  const H = Math.max(0.01, restP.Hips.y - minY);
  // 朝向对齐
  let Qal = new THREE.Quaternion();
  if (restP.LeftUpLeg && restP.RightUpLeg && restP.Head) {
    const xs = restP.LeftUpLeg.clone().sub(restP.RightUpLeg); const ys = restP.Head.clone().sub(restP.Hips);
    Qal = basisQuat(xs, ys).invert();
  }
  const out = [];
  for (const ac of animations) {
    const mixer = new THREE.AnimationMixer(root); const action = mixer.clipAction(ac); action.play();
    const frames = Math.max(2, Math.round(ac.duration * fps) + 1);
    const arr = {}; for (const n of names) arr[n] = new Float32Array(frames * 4);
    const hips = new Float32Array(frames * 3);
    const dq = new THREE.Quaternion(), tmp = new THREE.Quaternion(), prev = {};
    for (let f = 0; f < frames; f++) {
      mixer.setTime(Math.min(ac.duration, f / fps)); root.updateMatrixWorld(true);
      for (const n of names) {
        src[n].getWorldQuaternion(wq);
        dq.copy(wq).multiply(tmp.copy(restQ[n]).invert());          // D = Qanim * Qrest^-1
        dq.premultiply(Qal).multiply(tmp.copy(Qal).invert());        // 对齐到人偶坐标系
        if (prev[n] && prev[n].dot(dq) < 0) { dq.x = -dq.x; dq.y = -dq.y; dq.z = -dq.z; dq.w = -dq.w; }
        prev[n] = (prev[n] || new THREE.Quaternion()).copy(dq); dq.normalize().toArray(arr[n], f * 4);
      }
      src.Hips.getWorldPosition(wp); wp.sub(restP.Hips).applyQuaternion(Qal).divideScalar(H); wp.toArray(hips, f * 3);
    }
    mixer.stopAllAction(); mixer.uncacheRoot(root);
    // 静止骨骼压缩为单关键帧
    for (const n of names) {
      const a = arr[n]; let moving = false;
      for (let f = 1; f < frames && !moving; f++) { for (let k = 0; k < 4; k++) if (Math.abs(a[f * 4 + k] - a[k]) > 2e-4) { moving = true; break; } }
      if (!moving) arr[n] = a.slice(0, 4);
    }
    let nm = (ac.name || 'Take').replace(/^.*[|:]/, '').replace(/mixamo\.com/i, '').trim();
    out.push(new Clip({ name: namePrefix || nm || 'Clip', fps, frames, bones: arr, hips, category: categoryName }));
  }
  return out;
}

// 合并（用于保存/导出时的清理）：把 clip 的 hips 水平位移清零（原地）
export function inPlaceHips(h, base) { return h; }

// ---------- 与人偶骨架共享的“应用”逻辑 ----------
// 世界增量 -> 局部四元数，沿骨骼层级自上而下计算
export function applyDeltas(bonesByName, rest, deltas, hasDelta, poseLocal) {
  const worldQ = {};
  for (const n of BONE_ORDER) {
    const b = bonesByName[n]; if (!b) continue;
    const p = BONE_PARENT[n]; const pq = p ? worldQ[p] : null;
    if (hasDelta[n]) {
      const wqn = (worldQ[n] = (worldQ[n] || new THREE.Quaternion()).copy(deltas[n]));
      if (rest && rest[n]) wqn.multiply(rest[n]);
      if (pq) b.quaternion.copy(pq).invert().multiply(wqn); else b.quaternion.copy(wqn);
    } else {
      const wqn = (worldQ[n] = (worldQ[n] || new THREE.Quaternion()));
      b.quaternion.copy(poseLocal[n]);
      if (pq) wqn.copy(pq).multiply(b.quaternion); else wqn.copy(b.quaternion);
    }
  }
}
