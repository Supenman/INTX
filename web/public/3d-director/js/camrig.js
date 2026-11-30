// 摄像机机位：可摆放的相机对象 + 关键帧运镜
import * as THREE from 'three';
import { uid } from './util.js';
import { PathTrack } from './path.js';

export const CAM_COLORS = ['#ff7a45', '#36cfc9', '#b37feb', '#ffc53d', '#73d13d', '#ff85c0', '#69b1ff', '#ffa940'];
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(); const _Yaxis = new THREE.Vector3(0, 1, 0);
const ease = { smooth: (x) => x * x * (3 - 2 * x), linear: (x) => x, curve: (x) => x, in: (x) => x * x, out: (x) => 1 - (1 - x) * (1 - x), hold: () => 0 };
export const EASE_LABELS = { smooth: '平滑', linear: '线性', curve: '曲线匀速', in: '渐入', out: '渐出', hold: '保持' };

export class CamRig {
  constructor(o = {}) {
    this.id = o.id || uid('cam'); this.name = o.name || '摄像机'; this.color = o.color || CAM_COLORS[0];
    this.tag = o.tag || ''; this.fov = o.fov ?? 40; this.aspect = o.aspect ?? 16 / 9; this.visible = o.visible !== false;
    this.cam = new THREE.PerspectiveCamera(this.fov, this.aspect, 0.05, 1000);
    this.group = new THREE.Group(); this.group.name = this.name; this.group.userData.camRig = this; this.group.add(this.cam);
    this.keys = []; this.path = null; this.track = null; this._off = new THREE.Vector3(); this.helper = new THREE.Group(); this.group.add(this.helper); this.helper.userData.camId = this.id;
    this.buildHelper();
  }
  buildHelper() {
    while (this.helper.children.length) { const c = this.helper.children.pop(); c.geometry?.dispose(); }
    const col = new THREE.Color(this.color);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.2), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.95 }));
    body.position.z = 0.08; body.userData.camId = this.id;
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 0.1, 16), new THREE.MeshBasicMaterial({ color: 0x20242c })); lens.rotation.x = Math.PI / 2; lens.position.z = -0.04; lens.userData.camId = this.id;
    const reel1 = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.03, 16), new THREE.MeshBasicMaterial({ color: col })); reel1.rotation.z = Math.PI / 2; reel1.position.set(0, 0.11, 0.12); reel1.userData.camId = this.id;
    // 视锥线（深度 d）
    const d = 0.9, th = Math.tan(THREE.MathUtils.degToRad(this.fov) / 2), hh = th * d, hw = hh * this.aspect;
    const P = [[-hw, hh, -d], [hw, hh, -d], [hw, -hh, -d], [-hw, -hh, -d]]; const pts = [];
    for (const p of P) pts.push(0, 0, 0, ...p); for (let i = 0; i < 4; i++) pts.push(...P[i], ...P[(i + 1) % 4]);
    pts.push(-hw * 0.4, hh + 0.05, -d, 0, hh + 0.18, -d, 0, hh + 0.18, -d, hw * 0.4, hh + 0.05, -d); // 上方三角标记
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.85 })); lines.userData.noPick = true;
    this.helper.add(body, lens, reel1, lines); this.helper.traverse((o) => o.layers.set(1));
  }
  setFov(f) { this.fov = f; this.cam.fov = f; this.cam.updateProjectionMatrix(); this.buildHelper(); }
  setAspect(a) { this.aspect = a; this.cam.aspect = a; this.cam.updateProjectionMatrix(); this.buildHelper(); }
  setColor(c) { this.color = c; this.buildHelper(); }
  setName(n) { this.name = n; this.group.name = n; }
  setVisible(v) { this.visible = v; this.helper.visible = v; }
  get focalLength() { return 12 / Math.tan(THREE.MathUtils.degToRad(this.fov) / 2); } // 24mm 画幅高度 → 等效焦距
  setFocalLength(mm) { this.setFov(THREE.MathUtils.radToDeg(2 * Math.atan(12 / mm))); }
  // ---- 关键帧 ----
  snapshotKey(t, easeName = 'smooth') { this.group.updateMatrixWorld(true); return { t, pos: this.group.position.clone().sub(this._off).toArray(), quat: this.group.quaternion.toArray(), fov: this.fov, ease: easeName }; }
  addKey(t, easeName) { const k = this.snapshotKey(t, easeName); const i = this.keys.findIndex((x) => Math.abs(x.t - t) < 1e-3); if (i >= 0) { k.ease = this.keys[i].ease; this.keys[i] = k; } else this.keys.push(k); this.keys.sort((a, b) => a.t - b.t); return k; }
  removeKey(t) { const i = this.keys.findIndex((x) => Math.abs(x.t - t) < 1e-3); if (i >= 0) this.keys.splice(i, 1); }
  // 关键帧 → 轨道 → （跟拍在 applyTracking 中叠加）
  evaluate(t) {
    const r = this._evalKeys(t); const P = this.path && this.path.valid ? this.path : null;
    if (P) { P.pointAt(t, this.group.position); if (P.aim === 'path') { const tg = P.tangentAt(t, new THREE.Vector3()); if (tg.lengthSq() > 1e-8) { const m = new THREE.Matrix4().lookAt(new THREE.Vector3(), tg, new THREE.Vector3(0, 1, 0)); this.group.quaternion.setFromRotationMatrix(m); } } }
    this._off.set(0, 0, 0); return r || !!P;
  }
  // 跟拍：look 镜头始终对准目标锚点；follow 机位随目标平移（保持与第 0 秒时相同的相对位置）
  // off：目标当前位置 − 第 0 秒位置（由时间轴计算后传入）；aim：锚点世界坐标
  applyTracking(off, aim) {
    const tr = this.track; if (!tr) return;
    if (tr.follow && off) { if (!this.keys.length && !(this.path && this.path.valid)) { if (!tr.base) tr.base = this.group.position.clone().sub(off).toArray(); this.group.position.fromArray(tr.base); } this.group.position.add(off); this._off.copy(off); }
    if (tr.look !== false && aim) this.lookAt(aim);
  }
  // 跟拍方式：lock 定点跟拍 | follow 平移跟随 | look 只转镜头（兼容旧数据：follow=true → follow，否则 look）
  get trackMode() { const tr = this.track; if (!tr) return null; return tr.mode || (tr.follow ? 'follow' : 'look'); }
  // 定点跟拍：把机位“刚性挂”在人物的朝向坐标系上（原点 = 人物脚下，只随水平朝向旋转，不随走路颠簸）
  // relock：按当前机位与人物的相对关系重新记录（套用快速机位、手动挪动机位后调用）
  relock(ch, t) {
    const tr = this.track; if (!tr || !ch) return; const g = ch.groundWorld(new THREE.Vector3()); const yaw = ch.headingYaw(t, tr.smooth ?? 0.5);
    const qi = new THREE.Quaternion().setFromAxisAngle(_Yaxis, -yaw); tr.local = this.group.position.clone().sub(g).applyQuaternion(qi).toArray().map((v) => Math.round(v * 1e4) / 1e4);
    tr.qLocal = qi.multiply(this.group.quaternion).toArray().map((v) => Math.round(v * 1e6) / 1e6);
  }
  applyLock(ch, t, aim) {
    const tr = this.track; if (!tr.local || !tr.qLocal) this.relock(ch, t); const g = ch.groundWorld(new THREE.Vector3()); const q = new THREE.Quaternion().setFromAxisAngle(_Yaxis, ch.headingYaw(t, tr.smooth ?? 0.5));
    this.group.position.copy(new THREE.Vector3().fromArray(tr.local).applyQuaternion(q).add(g)); this.group.quaternion.copy(q.multiply(new THREE.Quaternion().fromArray(tr.qLocal)));
    this._off.set(0, 0, 0); if (tr.look && aim) this.lookAt(aim);
  }
  // 静止机位开启跟随后，用户再挪动机位时更新基准
  rebase() { const tr = this.track; if (tr && tr.follow) tr.base = this.group.position.clone().sub(this._off).toArray(); }
  _evalKeys(t) {
    const K = this.keys; if (!K.length) return false;
    let a = K[0], b = K[0], u = 0;
    if (t <= K[0].t) { a = b = K[0]; }
    else if (t >= K[K.length - 1].t) { a = b = K[K.length - 1]; }
    else { let i = 0; while (i < K.length - 2 && t > K[i + 1].t) i++; a = K[i]; b = K[i + 1]; u = (t - a.t) / Math.max(1e-6, b.t - a.t); u = (ease[a.ease] || ease.smooth)(u); }
    // 位置用 Catmull-Rom（相邻关键帧），旋转用 slerp
    this.group.position.set(...a.pos);
    if (a !== b) {
      const i = K.indexOf(a); const p0 = K[Math.max(0, i - 1)].pos, p1 = a.pos, p2 = b.pos, p3 = K[Math.min(K.length - 1, i + 2)].pos;
      const cr = (k) => { const u2 = u * u, u3 = u2 * u; return 0.5 * ((2 * p1[k]) + (-p0[k] + p2[k]) * u + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * u2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * u3); };
      const lin = (k) => p1[k] + (p2[k] - p1[k]) * u;
      const useCR = (a.ease === 'smooth' || a.ease === 'curve') && K.length > 2 && (a.t !== b.t);
      this.group.position.set(useCR ? cr(0) : lin(0), useCR ? cr(1) : lin(1), useCR ? cr(2) : lin(2));
      _q1.fromArray(a.quat); _q2.fromArray(b.quat); this.group.quaternion.copy(_q1).slerp(_q2, u); this.setFovQuiet(a.fov + (b.fov - a.fov) * u);
    } else { this.group.quaternion.fromArray(a.quat); this.setFovQuiet(a.fov); }
    return true;
  }
  setFovQuiet(f) { if (Math.abs(f - this.cam.fov) > 1e-4) { this.fov = f; this.cam.fov = f; this.cam.updateProjectionMatrix(); this.fovDirty = true; } }
  lookAt(target) { this.group.updateMatrixWorld(true); const m = new THREE.Matrix4().lookAt(this.group.position, target, new THREE.Vector3(0, 1, 0)); this.group.quaternion.setFromRotationMatrix(m); }
  toJSON() { return { id: this.id, tag: this.tag, name: this.name, color: this.color, fov: this.fov, visible: this.visible, pos: this.group.position.clone().sub(this._off).toArray(), quat: this.group.quaternion.toArray(), keys: this.keys.map((k) => ({ ...k })), path: this.path ? this.path.toJSON() : null, track: this.track ? { ...this.track } : null }; }
  fromJSON(j) { this.tag = j.tag || ''; this.setName(j.name); this.color = j.color || this.color; this.fov = j.fov ?? 40; this.cam.fov = this.fov; this.cam.updateProjectionMatrix(); this.group.position.fromArray(j.pos || [0, 1.6, 4]); this.group.quaternion.fromArray(j.quat || [0, 0, 0, 1]); this.keys = (j.keys || []).map((k) => ({ ...k })); this.path = j.path ? new PathTrack(j.path) : null; this.track = j.track ? { ...j.track } : null; this._off.set(0, 0, 0); this.setVisible(j.visible !== false); this.buildHelper(); return this; }
}
// 运镜预设：围绕 target 生成关键帧（相对于机位当前位置）
export function makeMoveKeys(rig, kind, t0, dur, target = new THREE.Vector3(0, 1.2, 0)) {
  const p0 = rig.group.position.clone(); const q0 = rig.group.quaternion.clone(); const f0 = rig.fov; const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(q0); const right = new THREE.Vector3(1, 0, 0).applyQuaternion(q0);
  const mk = (p, q, f, t, e = 'smooth') => ({ t, pos: p.toArray(), quat: q.toArray(), fov: f, ease: e });
  const out = [mk(p0, q0, f0, t0)];
  const dist = p0.distanceTo(target); const amt = Math.max(1.2, Math.min(dist * 0.5, 6));
  switch (kind) {
    case 'dolly-in': out.push(mk(p0.clone().addScaledVector(fwd, amt), q0, f0, t0 + dur)); break;
    case 'dolly-out': out.push(mk(p0.clone().addScaledVector(fwd, -amt), q0, f0, t0 + dur)); break;
    case 'truck-left': out.push(mk(p0.clone().addScaledVector(right, -amt), q0, f0, t0 + dur)); break;
    case 'truck-right': out.push(mk(p0.clone().addScaledVector(right, amt), q0, f0, t0 + dur)); break;
    case 'crane-up': out.push(mk(p0.clone().add(new THREE.Vector3(0, amt * 0.8, 0)), q0, f0, t0 + dur)); break;
    case 'crane-down': out.push(mk(p0.clone().add(new THREE.Vector3(0, -Math.min(amt * 0.5, p0.y * 0.7), 0)), q0, f0, t0 + dur)); break;
    case 'zoom-in': out.push(mk(p0, q0, Math.max(8, f0 * 0.5), t0 + dur)); break;
    case 'zoom-out': out.push(mk(p0, q0, Math.min(100, f0 * 1.8), t0 + dur)); break;
    case 'pan-left': case 'pan-right': { const e = new THREE.Euler().setFromQuaternion(q0, 'YXZ'); e.y += (kind === 'pan-left' ? 1 : -1) * THREE.MathUtils.degToRad(40); out.push(mk(p0, new THREE.Quaternion().setFromEuler(e), f0, t0 + dur)); break; }
    case 'orbit': { const r = new THREE.Vector3(p0.x - target.x, 0, p0.z - target.z); const rl = r.length(); const a0 = Math.atan2(r.x, r.z); const N = 8; out.length = 0;
      for (let i = 0; i <= N; i++) { const a = a0 + (i / N) * Math.PI * 0.6; const p = new THREE.Vector3(target.x + Math.sin(a) * rl, p0.y, target.z + Math.cos(a) * rl); const m = new THREE.Matrix4().lookAt(p, target, new THREE.Vector3(0, 1, 0)); out.push(mk(p, new THREE.Quaternion().setFromRotationMatrix(m), f0, t0 + (i / N) * dur, 'linear')); } break; }
  }
  return out;
}
export const MOVE_PRESETS = [['dolly-in', '推近'], ['dolly-out', '拉远'], ['truck-left', '左移'], ['truck-right', '右移'], ['crane-up', '升起'], ['crane-down', '降下'], ['pan-left', '左摇'], ['pan-right', '右摇'], ['zoom-in', '变焦推'], ['zoom-out', '变焦拉'], ['orbit', '环绕']];
// 扩展运镜（移植自 JPAI 3D GUIDE 的程序化运镜，按采样生成关键帧）
export const MOVE_GROUPS = [
  ['基础', [['dolly-in', '推近'], ['dolly-out', '拉远'], ['truck-left', '左移'], ['truck-right', '右移'], ['crane-up', '升起'], ['crane-down', '降下'], ['pan-left', '左摇'], ['pan-right', '右摇'], ['tilt-up', '上摇'], ['tilt-down', '下摇'], ['zoom-in', '变焦推'], ['zoom-out', '变焦拉'], ['roll-left', '左滚转'], ['roll-right', '右滚转']]],
  ['环绕 / 视差', [['orbit-left', '左环绕'], ['orbit-right', '右环绕'], ['orbit-360', '360° 环绕'], ['parallax-left', '左视差'], ['parallax-right', '右视差'], ['gimbal-reveal', '低机位推进揭示']]],
  ['机械臂', [['robot-arc-left', '左弧线'], ['robot-arc-right', '右弧线'], ['robot-swoop-in', '俯冲推进'], ['robot-swoop-out', '掠升拉远']]],
  ['无人机', [['drone-dronie', '渐远升空'], ['drone-rocket', '火箭升空'], ['drone-helix-left', '左螺旋'], ['drone-helix-right', '右螺旋'], ['drone-boomerang', '回旋'], ['drone-reveal', '越顶揭示']]],
  ['质感', [['handheld', '手持微动']]],
];
const _Y = new THREE.Vector3(0, 1, 0);
// 在 phase∈[0,1] 处求运镜后的位置/朝向（初始机位 p0/q0，目标点 target，尺度 k≈到目标距离/4）
function motionAt(kind, phase, time, p0, q0, f0, target, k) {
  const pos = p0.clone(); const q = q0.clone(); let fov = f0;
  const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(q0); const right = new THREE.Vector3(1, 0, 0).applyQuaternion(q0); right.y = 0; if (right.lengthSq() < 1e-8) right.set(1, 0, 0); right.normalize();
  const aim = (t) => { const m = new THREE.Matrix4().lookAt(pos, t, _Y); q.setFromRotationMatrix(m); };
  const orbit = (deg, dy = 0, rs = 1) => { const off = pos.clone().sub(target).multiplyScalar(rs); off.applyAxisAngle(_Y, THREE.MathUtils.degToRad(deg)); pos.copy(target).add(off); pos.y += dy; aim(target); };
  const local = (axis, deg) => q.multiply(new THREE.Quaternion().setFromAxisAngle(axis, THREE.MathUtils.degToRad(deg)));
  const ph = phase;
  switch (kind) {
    case 'tilt-up': local(new THREE.Vector3(1, 0, 0), 16 * ph); break;
    case 'tilt-down': local(new THREE.Vector3(1, 0, 0), -16 * ph); break;
    case 'roll-left': local(new THREE.Vector3(0, 0, 1), 10 * ph); break;
    case 'roll-right': local(new THREE.Vector3(0, 0, 1), -10 * ph); break;
    case 'orbit-left': orbit(-50 * ph); break;
    case 'orbit-right': orbit(50 * ph); break;
    case 'orbit-360': orbit(360 * ph); break;
    case 'parallax-left': case 'parallax-right': pos.addScaledVector(right, 1.1 * k * ph * (kind === 'parallax-left' ? -1 : 1)); aim(target); break;
    case 'gimbal-reveal': pos.addScaledVector(fwd, 1.1 * k * ph); pos.y += 0.6 * k * ph; aim(target); break;
    case 'robot-arc-left': case 'robot-arc-right': orbit(70 * ph * (kind === 'robot-arc-left' ? -1 : 1), Math.sin(Math.PI * ph) * 0.5 * k); break;
    case 'robot-swoop-in': case 'robot-swoop-out': { const d = kind === 'robot-swoop-in' ? 1 : -1; pos.addScaledVector(fwd, 1.8 * k * ph * d); pos.y += Math.sin(Math.PI * ph) * -0.7 * k + 0.3 * k * ph; aim(target); break; }
    case 'drone-dronie': { const away = pos.clone().sub(target); away.y = 0; if (away.lengthSq() < 1e-8) away.copy(fwd).multiplyScalar(-1); away.normalize(); pos.addScaledVector(away, 2.6 * k * ph); pos.y += 1.8 * k * ph; aim(target); break; }
    case 'drone-rocket': pos.y += 3.2 * k * ph; aim(target); break;
    case 'drone-helix-left': case 'drone-helix-right': orbit(270 * ph * (kind === 'drone-helix-left' ? -1 : 1), 1.8 * k * ph); break;
    case 'drone-boomerang': { const a = Math.sin(Math.PI * ph); orbit(155 * a, 1.0 * k * a, 1 + 0.4 * a); break; }
    case 'drone-reveal': pos.addScaledVector(fwd, 1.2 * k * ph); pos.y += 2.6 * k * ph; aim(target.clone().addScaledVector(fwd, 3 * k * ph)); break;
    case 'handheld': pos.x += Math.sin(time * 7.1) * 0.022 + Math.sin(time * 2.3) * 0.012; pos.y += Math.sin(time * 11.7) * 0.014; pos.z += Math.sin(time * 5.3) * 0.01; local(new THREE.Vector3(0, 0, 1), Math.sin(time * 8.9) * 0.45); local(new THREE.Vector3(1, 0, 0), Math.sin(time * 6.1) * 0.35); break;
  }
  return { pos, q, fov };
}
export function makeMotionKeys(rig, kind, t0, dur, target = new THREE.Vector3(0, 1.2, 0)) {
  const old = MOVE_PRESETS.some(([k]) => k === kind); if (old) return makeMoveKeys(rig, kind, t0, dur, target);
  const p0 = rig.group.position.clone().sub(rig._off), q0 = rig.group.quaternion.clone(), f0 = rig.fov; const k = Math.max(0.5, Math.min(3, p0.distanceTo(target) / 4));
  const linear = kind === 'handheld' || kind === 'orbit-360' || kind.startsWith('drone-helix'); const N = kind === 'handheld' ? Math.max(8, Math.round(dur * 8)) : kind === 'orbit-360' ? 24 : kind.startsWith('drone-helix') ? 20 : 12;
  const out = [];
  for (let i = 0; i <= N; i++) { const u = i / N; const ph = linear ? u : u * u * (3 - 2 * u); const r = motionAt(kind, ph, t0 + u * dur, p0, q0, f0, target, k); out.push({ t: t0 + u * dur, pos: r.pos.toArray(), quat: r.q.toArray(), fov: r.fov, ease: kind === 'handheld' ? 'linear' : 'curve' }); }
  out[out.length - 1].ease = 'smooth'; return out;
}
