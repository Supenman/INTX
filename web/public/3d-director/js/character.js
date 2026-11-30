// 角色：人偶 + 静态姿势 + 时间轴上的动作片段
import * as THREE from 'three';
import { buildMannequin, BONE_ORDER, BONE_PARENT, HIPS_REST_Y, REST_WORLD, POSE_BONES, FINGER_NAMES, fingerEuler } from './mannequin.js';
import { applyDeltas } from './clip.js';
import { uid } from './util.js';
import { PathTrack } from './path.js';

const FOOT_Y = 0.03;                    // 骨骼最低点（Toe_End）
export const TGT_H = HIPS_REST_Y - FOOT_Y;
const _v = new THREE.Vector3();
const ease = (x) => x * x * (3 - 2 * x);
// 片段实例在时间轴上的长度：循环片段（如沿轨道自动生成的行走）用 len；普通片段 = 裁剪长度 / 速度
export const instLen = (ci) => ci.loop ? Math.max(0.05, ci.len || 1) : Math.max(0.01, (ci.trimOut - ci.trimIn) / (ci.speed || 1));
export const CHAR_COLORS = ['#E8E8EC', '#E5484D', '#3E8EF7', '#30A46C', '#F5A524', '#8E4EC6', '#12A594', '#E93D82'];

export class Character {
  constructor(o = {}) {
    this.id = o.id || uid('ch'); this.name = o.name || '角色'; this.color = o.color || CHAR_COLORS[0];
    this.visible = o.visible !== false; this.locked = !!o.locked; this.blend = o.blend ?? 0.2;
    const m = buildMannequin(this.color);
    this.mesh = m.mesh; this.skeleton = m.skeleton; this.bones = m.bones;
    this.mesh.castShadow = true; this.mesh.receiveShadow = true;
    this.group = new THREE.Group(); this.group.name = this.name; this.group.add(this.mesh); this.group.userData.character = this;
    this.pose = {}; for (const n of BONE_ORDER) this.pose[n] = new THREE.Quaternion();
    this.hipsPos = new THREE.Vector3(0, HIPS_REST_Y, 0);
    this.clips = []; // 时间轴片段实例 {id, clipId, start, trimIn, trimOut, speed, inPlace, enabled, color}
    this._D = {}; this._D2 = {}; this._has = {}; for (const n of BONE_ORDER) { this._D[n] = new THREE.Quaternion(); this._D2[n] = new THREE.Quaternion(); }
    this._p1 = new THREE.Vector3(); this._p2 = new THREE.Vector3();
    this.manualBones = new Set(); this.fingers = {};
    this.path = null; // PathTrack：画线 / 逐点运动轨道
    this._p3 = new THREE.Vector3(); this._p4 = new THREE.Vector3(); this._SW = {};
    this.setColor(this.color);
    this.applyPoseStatic();
  }
  setColor(c) { this.color = c; this.mesh.material.color.set(c); }
  setName(n) { this.name = n; this.group.name = n; }
  setVisible(v) { this.visible = v; this.group.visible = v; }
  // ---------- 静态姿势 ----------
  applyPoseStatic() {
    for (const n of BONE_ORDER) this.bones[n].quaternion.copy(this.pose[n]);
    this.bones.Hips.position.copy(this.hipsPos);
  }
  resetPose() { for (const n of BONE_ORDER) this.pose[n].identity(); this.hipsPos.set(0, HIPS_REST_Y, 0); this.applyPoseStatic(); }
  // pose 数据: {bone:[x,y,z]欧拉度, Hips:{y}}  局部欧拉
  setPoseEuler(data, { merge = false, mirror = false } = {}) {
    if (!merge) this.resetPose();
    const e = new THREE.Euler();
    for (const k in data) {
      if (k === '_hips') { this.hipsPos.set(data._hips[0] ?? 0, data._hips[1] ?? HIPS_REST_Y, data._hips[2] ?? 0); continue; }
      const v = data[k]; if (!this.pose[k]) continue;
      e.set(THREE.MathUtils.degToRad(v[0]), THREE.MathUtils.degToRad(v[1]), THREE.MathUtils.degToRad(v[2]), 'XYZ'); this.pose[k].setFromEuler(e);
    }
    this.applyPoseStatic();
  }
  setFinger(side, finger, curl, spread = 0) {
    this.fingers[side + finger] = { curl, spread }; const d = fingerEuler(side, finger, curl, spread); const e = new THREE.Euler();
    for (const k in d) { e.set(d[k][0], d[k][1], d[k][2], 'XYZ'); this.pose[k].setFromEuler(e); }
    this.applyPoseStatic();
  }
  setHandCurl(side, curl, spread = 0) { for (const f of FINGER_NAMES) this.setFinger(side, f, curl, spread); }
  mirrorPose() {
    const snap = {}; for (const n of BONE_ORDER) snap[n] = this.pose[n].clone();
    for (const n of BONE_ORDER) {
      let m = n; if (n.startsWith('Left')) m = 'Right' + n.slice(4); else if (n.startsWith('Right')) m = 'Left' + n.slice(5);
      const q = snap[m]; // 沿 X=0 平面镜像：绕 X 轴旋转分量取反 y、z 反号 -> (x, -y, -z, w)
      this.pose[n].set(q.x, -q.y, -q.z, q.w);
    }
    this.hipsPos.x = -this.hipsPos.x; this.applyPoseStatic();
  }
  getPoseData() {
    const o = { bones: {}, hips: this.hipsPos.toArray() };
    for (const n of BONE_ORDER) { const a = this.pose[n].toArray().map((x) => Math.round(x * 10000) / 10000); if (a[0] || a[1] || a[2]) o.bones[n] = a; }   // 先取整再判断是否为单位旋转，保证 保存→读取→保存 结果一致
    return o;
  }
  setPoseData(o) {
    for (const n of BONE_ORDER) this.pose[n].identity();
    for (const n in (o.bones || {})) if (this.pose[n]) this.pose[n].fromArray(o.bones[n]).normalize();
    if (o.hips) this.hipsPos.fromArray(o.hips); this.applyPoseStatic();
  }
  // ---------- 时间轴 ----------
  clipLen(ci) { return instLen(ci); }
  get endTime() { let e = 0; for (const c of this.clips) e = Math.max(e, c.start + instLen(c)); if (this.path) e = Math.max(e, this.path.t1); return e; }
  sorted() { return this.clips.filter((c) => c.enabled !== false).sort((a, b) => a.start - b.start); }
  // 片段一个周期（trimIn→trimOut）的水平根位移（米，未乘角色缩放）
  _cycleDisp(ci, clip) { clip.hipsAt(ci.trimIn, this._p3); clip.hipsAt(ci.trimOut, this._p4); return [(this._p4.x - this._p3.x) * TGT_H, (this._p4.z - this._p3.z) * TGT_H]; }
  // 从 trimIn 起播放 e 秒（片段时间）累计的水平根位移；循环片段按整周期叠加
  _instDisp(ci, clip, e) {
    const L = Math.max(1e-4, ci.trimOut - ci.trimIn); let cyc = 0, rem = Math.max(0, e);
    if (ci.loop) { cyc = Math.floor(rem / L); rem -= cyc * L; } rem = Math.min(rem, L);
    clip.hipsAt(ci.trimIn, this._p3); const x0 = this._p3.x, z0 = this._p3.z; let dx = 0, dz = 0;
    if (cyc) { const [cx, cz] = this._cycleDisp(ci, clip); dx += cx * cyc; dz += cz * cyc; }
    clip.hipsAt(ci.trimIn + rem, this._p3); dx += (this._p3.x - x0) * TGT_H; dz += (this._p3.z - z0) * TGT_H; return [dx, dz];
  }
  // 是否为位移型动作（行走/跑步等）：一个周期的水平位移明显
  _stride(ci, clip) { if (!clip.hips) return 0; const [dx, dz] = this._cycleDisp(ci, clip); return Math.hypot(dx, dz) * (this.group.scale.x || 1); }
  // 片段累计的根位移（水平）
  _rootAcc(list, idx, lib) {
    let ax = 0, az = 0;
    for (let i = 0; i < idx; i++) {
      const c = list[i]; if (c.inPlace) continue; const clip = lib.get(c.clipId); if (!clip || !clip.hips) continue;
      const [dx, dz] = this._instDisp(c, clip, instLen(c) * (c.speed || 1)); ax += dx; az += dz;
    }
    return [ax, az];
  }
  _sampleInst(ci, T, lib, D, pos, acc, P) {
    const clip = lib.get(ci.clipId); if (!clip) return false;
    const L = Math.max(1e-4, ci.trimOut - ci.trimIn), sp = ci.speed || 1, len = instLen(ci); const Tc = Math.min(T, ci.start + len);
    let tl = null;
    // 沿轨道行走：步伐相位由“走过的距离”驱动（脚步不打滑），整条轨道取整数个步伐周期，停下时正好回到周期起点
    if (P && P.sync && clip.hips && !(P.keys && !ci.auto && !ci.loop)) { const stride = this._stride(ci, clip);   // 分段轨道上的一次性动作（踢、倒地、跨越）按自身时间播放，位移由 move 分段负责
      if (stride > 0.2) { const s0 = P.distAt(ci.start), s1 = P.distAt(ci.start + len), span = s1 - s0;
        if (span > 0.05) { const cycles = Math.max(1, Math.round(span / stride)); let ph = (P.distAt(Tc) - s0) / span * cycles; ph -= Math.floor(ph); tl = ci.trimIn + ph * L; } } }
    if (tl == null) { const e = Math.max(0, Tc - ci.start) * sp; tl = ci.loop ? ci.trimIn + (e % L) : Math.min(ci.trimIn + e, ci.trimOut); }
    for (const n in D) this._has[n] = false;
    clip.sample(tl, D, pos); for (const n in clip.bones) this._has[n] = true;
    if (clip.hips) {
      let dx = acc[0], dz = acc[1];
      if (!P && !ci.inPlace) { const [ix, iz] = this._instDisp(ci, clip, Math.max(0, Tc - ci.start) * sp); dx += ix; dz += iz; }
      if (P) { dx = 0; dz = 0; }   // 有轨道时根位置由轨道决定，动作只保留原地部分
      pos.set(dx, HIPS_REST_Y + pos.y * TGT_H, dz);
    } else pos.set(0, HIPS_REST_Y, 0);
    return true;
  }
  // 静态姿势对应的“世界旋转增量”（用于与动作片段平滑混合）
  _staticWorld() { const W = this._SW; for (const n of BONE_ORDER) { const p = BONE_PARENT[n]; const w = (W[n] ||= new THREE.Quaternion()); if (p && W[p]) w.copy(W[p]).multiply(this.pose[n]); else w.copy(this.pose[n]); } return W; }
  // 轨道：设置根位置与朝向
  applyPath(T) {
    const P = this.path && this.path.valid ? this.path : null; if (!P) return null;
    P.pointAt(T, this.group.position); if (P.face) { const y = P.yawAt(T); if (y != null) this.group.rotation.set(0, y, 0); }
    return P;
  }
  evaluate(T, lib) {
    const P = this.applyPath(T);
    const list = this.sorted(); let idx = -1;
    for (let i = 0; i < list.length; i++) if (list[i].start <= T + 1e-6) idx = i;
    if (idx < 0) { this.applyPoseStatic(); return false; }
    const cur = list[idx]; const curEnd = cur.start + instLen(cur); const bl = this.blend; let wStatic = 0;
    // 循环片段（如自动行走）结束后平滑回到静态姿势（普通片段保持最后一帧，与以前一致）
    if (cur.loop && T > curEnd) wStatic = bl > 0 ? ease(Math.min(1, (T - curEnd) / bl)) : 1;
    const acc = this._rootAcc(list, idx, lib);
    const has1 = {}; const ok = this._sampleInst(cur, T, lib, this._D, this._p1, acc, P); if (!ok) { this.applyPoseStatic(); return false; }
    for (const n in this._has) has1[n] = this._has[n];
    let outPos = this._p1; let hasAll = has1;
    const prev = idx > 0 ? list[idx - 1] : null; const prevGone = prev && prev.loop && prev.start + instLen(prev) + 1e-3 < cur.start;
    if (prev && !prevGone && bl > 0 && T - cur.start < bl) {
      const accp = this._rootAcc(list, idx - 1, lib);
      if (this._sampleInst(prev, T, lib, this._D2, this._p2, accp, P)) {
        const w = ease((T - cur.start) / bl); const has2 = this._has; hasAll = {};
        for (const n of BONE_ORDER) {
          const a = has2[n], b = has1[n];
          if (a && b) this._D2[n].slerp(this._D[n], w), this._D[n].copy(this._D2[n]);
          else if (a && !b) { this._D[n].copy(this._D2[n]); }
          hasAll[n] = a || b;
        }
        this._p1.lerp(this._p2, 1 - w); // _p1 currently cur; lerp toward prev by (1-w)
      }
    } else if ((cur.loop || prevGone) && !wStatic && bl > 0 && T - cur.start < bl) wStatic = 1 - ease((T - cur.start) / bl);   // 从静态姿势平滑进入
    if (wStatic > 0) {
      const SW = this._staticWorld(); const all = {};
      for (const n of BONE_ORDER) { if (hasAll[n]) this._D[n].slerp(SW[n], wStatic); else this._D[n].copy(SW[n]); all[n] = true; }
      hasAll = all; outPos.y += (this.hipsPos.y - outPos.y) * wStatic;
    }
    applyDeltas(this.bones, null, this._D, hasAll, this.pose);
    this.bones.Hips.position.copy(outPos);
    return true;
  }
  // 跟拍锚点（世界坐标）：head 头 / chest 胸 / hips 腰 / feet 脚 / center 全身中心
  anchorWorld(name = 'center', out = new THREE.Vector3()) {
    this.group.updateMatrixWorld(true); const b = this.bones; const t = this._p4;
    switch (name) {
      case 'head': b.Head.getWorldPosition(out); out.y += 0.07 * this.group.scale.y; break;
      case 'chest': b.Spine2.getWorldPosition(out); break;
      case 'hips': b.Hips.getWorldPosition(out); break;
      case 'feet': b.LeftFoot.getWorldPosition(out); b.RightFoot.getWorldPosition(t); out.add(t).multiplyScalar(0.5); break;
      default: b.Hips.getWorldPosition(out); b.Head.getWorldPosition(t); out.add(t).multiplyScalar(0.5);
    }
    return out;
  }
  // 人物的水平朝向（弧度，+Z 为 0）：沿轨道行走时取轨道切线；win>0 时对过去 win 秒的朝向做加权平均（转身时跟拍机位平滑绕行，结果只取决于时间，导出/拖动时间轴一致）
  headingYaw(T, win = 0) {
    const P = this.path && this.path.valid && this.path.face ? this.path : null; if (!P) return this.group.rotation.y;
    if (!(win > 0)) { const y = P.yawAt(T); return y == null ? this.group.rotation.y : y; }
    const t = this._p4; let sx = 0, sz = 0; const n = 10;
    if (P.keys) { for (let i = 0; i <= n; i++) { const y = P.yawAt(T - win * i / n); if (y == null) continue; const w = 1 - i / (n + 1); sx += Math.sin(y) * w; sz += Math.cos(y) * w; } }   // 分段轨道：按分段朝向（含停顿时转身）平均
    else for (let i = 0; i <= n; i++) { P.tangentAt(T - win * i / n, t); const w = 1 - i / (n + 1); sx += t.x * w; sz += t.z * w; }
    return Math.hypot(sx, sz) < 1e-6 ? this.group.rotation.y : Math.atan2(sx, sz);
  }
  // 脚下位置（水平取髋部，竖直取根节点高度）
  groundWorld(out = new THREE.Vector3()) { this.group.updateMatrixWorld(true); this.bones.Hips.getWorldPosition(out); out.y = this.group.position.y; return out; }
  // ---------- 序列化 ----------
  toJSON() {
    return {
      id: this.id, name: this.name, color: this.color, visible: this.visible, locked: this.locked, blend: this.blend,
      pos: this.group.position.toArray(), rotY: this.group.rotation.y, scale: this.group.scale.x,
      pose: this.getPoseData(), fingers: this.fingers, clips: this.clips.map((c) => ({ ...c })), path: this.path ? this.path.toJSON() : null,
    };
  }
  fromJSON(j) {
    this.setName(j.name); this.setColor(j.color || this.color); this.setVisible(j.visible !== false); this.locked = !!j.locked; this.blend = j.blend ?? 0.2;
    this.group.position.fromArray(j.pos || [0, 0, 0]); this.group.rotation.set(0, j.rotY || 0, 0); this.group.scale.setScalar(j.scale || 1);
    this.setPoseData(j.pose || {}); this.fingers = j.fingers || {}; this.clips = (j.clips || []).map((c) => ({ ...c })); this.path = j.path ? new PathTrack(j.path) : null;
    return this;
  }
  dispose() { this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
