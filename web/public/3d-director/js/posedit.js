// 姿势编辑（移植并改进自 JPAI 3D GUIDE 的关节节点编辑）：
// · 单击关节球 / 身体部位 → 选中骨骼，显示彩色旋转环（红 X · 绿 Y · 蓝 Z · 外圈 = 屏幕平面）做三轴精调
// · 按住关节球拖动 → IK 联动（手脚拖到哪里，手臂 / 腿自然弯曲；肘膝不会反折）；拖髋部 / 腰 → 移动骨盆，双脚可保持贴地
// · 拖空白处仍是旋转视角；关节球大小随距离自动调整（始终约 13 像素），骨架连线辅助看清结构
// 关节球、骨架线都在导演视角专用的图层上，不会出现在机位画面和导出视频里
import * as THREE from 'three';
import { S, App, bus, markDirty, select } from './state.js';
import { h, toast, uiPref, icon } from './util.js';
import { POSE_BONES, BONE_LABELS, BONE_PARENT, canonBoneName } from './mannequin.js';
import { solveJointIK, twoBoneIK, movesPelvis, ikChain, IK_DEPTH_LABEL } from './ik.js';
import { instLen } from './character.js';

const POSE_SET = new Set(POSE_BONES);
const SEGS = POSE_BONES.filter((n) => POSE_SET.has(BONE_PARENT[n])).map((n) => [BONE_PARENT[n], n]);
const PX = { joint: 6.5, sel: 9, hover: 8.5 };            // 关节球屏幕半径（像素）
export const jointMats = {
  joint: new THREE.MeshBasicMaterial({ color: 0x32d7ff, depthTest: false, transparent: true, opacity: 0.92 }),
  sel: new THREE.MeshBasicMaterial({ color: 0xffb84d, depthTest: false, transparent: true, opacity: 1 }),
  hover: new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true, opacity: 1 }),
  pelvis: new THREE.MeshBasicMaterial({ color: 0xb48cff, depthTest: false, transparent: true, opacity: 0.95 }),
};
const fmt = (t) => (Math.round(t * 100) / 100).toFixed(2);

// 当前时间是否有动作片段覆盖静态姿势（与 Character.evaluate 的判定一致）
export function poseOverride(ch, T) {
  let cur = null; for (const c of ch.sorted()) if (c.start <= T + 1e-6) cur = c; if (!cur) return null;
  const end = cur.start + instLen(cur); if (cur.loop && T >= end + (ch.blend || 0) - 1e-6) return null; return cur;
}
// 找一个静态姿势生效的时间点（第一个片段之前，或循环片段结束之后的空档）
export function freePoseTime(ch) {
  const list = ch.sorted(); if (!list.length) return S.time; if (list[0].start > 0.05) return 0;
  for (let i = 0; i < list.length; i++) { const c = list[i]; if (!c.loop) continue; const t = c.start + instLen(c) + (ch.blend || 0) + 0.05; const nxt = list[i + 1]; if ((!nxt || nxt.start > t + 0.02) && t <= S.project.duration) return t; }
  return null;
}
// 点在身体上 → 取蒙皮权重最大的骨骼，归到可编辑的姿势骨骼（手指 → 手，头顶 → 头）
export function boneFromHit(ch, hit) {
  const g = hit.object.geometry; const si = g?.attributes?.skinIndex, sw = g?.attributes?.skinWeight; if (!si || !sw || !hit.face) return null;
  const acc = new Map(); for (const vi of [hit.face.a, hit.face.b, hit.face.c]) for (let k = 0; k < 4; k++) { const w = sw.getComponent(vi, k); if (w > 0) { const bi = si.getComponent(vi, k); acc.set(bi, (acc.get(bi) || 0) + w); } }
  let best = -1, bw = 0; for (const [bi, w] of acc) if (w > bw) { bw = w; best = bi; }
  const bone = ch.skeleton.bones[best]; if (!bone) return null; let n = canonBoneName(bone.name);
  while (n && !POSE_SET.has(n)) n = BONE_PARENT[n]; return n || null;
}

export class PoseEditor {
  constructor(vp) {
    this.vp = vp; this.hover = null; this.drag = null; this.status = null;
    this.opt = { depth: uiPref.get('pose.ikDepth', 3), limits: uiPref.get('pose.limits', true), footLock: uiPref.get('pose.footLock', true), banner: uiPref.get('pose.banner', true) };
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SEGS.length * 6), 3));
    this.lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.55, depthTest: false }));
    this.lines.layers.set(1); this.lines.renderOrder = 19; this.lines.frustumCulled = false; this.lines.visible = false; vp.scene.add(this.lines);
    this.tip = h('div', { class: 'joint-tip', style: { display: 'none' } }); this.banner = h('div', { class: 'pose-banner', style: { display: 'none' } }); vp.dom.append(this.tip, this.banner);
    const c = vp.canvas;
    c.addEventListener('pointerdown', (e) => this.onDown(e), true); c.addEventListener('pointermove', (e) => this.onMove(e), true);
    c.addEventListener('pointerup', (e) => this.onUp(e), true); c.addEventListener('pointercancel', (e) => this.onUp(e, true), true);
    c.addEventListener('pointerleave', () => this.setHover(null));
    window.addEventListener('keydown', (e) => { if (this.drag && e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); this.cancel(); } }, true);
    bus.on('frame', () => this.update());
    const rb = () => this.renderBanner(); for (const ev of ['tool', 'selection', 'clips-changed', 'project-changed', 'path-mode', 'history']) bus.on(ev, rb);
    let lastOv = null; bus.on('time', () => { const ch = this.char(); const ov = ch ? poseOverride(ch, S.time) : null; if ((ov?.id || null) !== lastOv) { lastOv = ov?.id || null; rb(); bus.emit('pose-override'); } });
  }
  setOpt(k, v) { this.opt[k] = v; uiPref.set({ depth: 'pose.ikDepth', limits: 'pose.limits', footLock: 'pose.footLock', banner: 'pose.banner' }[k], v); this.renderBanner(); bus.emit('pose-opts'); }
  char() { const { kind, id } = S.sel; if (kind !== 'character') return null; const ch = this.vp.characters.get(id); return ch && ch.group.visible ? ch : null; }
  get enabled() { return S.tool === 'pose' && S.view === 'director' && !this.vp.pathEd?.active && !this.vp.exporting && !!this.char(); }
  // ---------- 拾取（屏幕空间：关节在身体里面也能点到） ----------
  _rect() { return this.vp.canvas.getBoundingClientRect(); }
  jointAt(e, ch) {
    const r = this._rect(); const mx = e.clientX - r.left, my = e.clientY - r.top; const cam = this.vp.camera; ch.group.updateMatrixWorld(true);
    const v = new THREE.Vector3(); let best = null, bd = Infinity, bz = Infinity;
    for (const n of POSE_BONES) {
      ch.bones[n].getWorldPosition(v).project(cam); if (v.z > 1 || v.z < -1) continue;
      const d = Math.hypot((v.x + 1) / 2 * r.width - mx, (1 - v.y) / 2 * r.height - my); const rad = (n === S.sel.bone ? PX.sel : PX.joint) + 6;
      if (d > rad) continue; if (d < bd - 2 || (Math.abs(d - bd) <= 2 && v.z < bz)) { best = n; bd = d; bz = v.z; }
    }
    return best;
  }
  _ray(e) { const r = this._rect(); const rc = new THREE.Raycaster(); this.vp.camera.updateMatrixWorld(); rc.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1), this.vp.camera); return rc.ray; }
  // ---------- 指针 ----------
  onDown(e) {
    if (e.button !== 0 || !this.enabled) return; const ch = this.char(); const n = this.jointAt(e, ch); if (!n) return;
    e.preventDefault(); e.stopImmediatePropagation(); this.vp.canvas.focus(); this.status = null;
    if (S.sel.bone !== n) select('character', ch.id, n); else this.renderBanner();
    if (ch.locked) { toast('该角色已锁定，先在左侧列表中解锁再摆姿势', 'info'); return; }
    if (poseOverride(ch, S.time)) { this.flashBanner(); return; }
    const bones = ch.bones; const depth = this.opt.depth; const pelvis = movesPelvis(n, depth);
    const wp = bones[n].getWorldPosition(new THREE.Vector3()); const nrm = this.vp.camera.getWorldDirection(new THREE.Vector3());
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(nrm, wp); const hit = this._ray(e).intersectPlane(plane, new THREE.Vector3()); if (!hit) return;
    const snap = { pose: Object.fromEntries(POSE_BONES.map((b) => [b, ch.pose[b].clone()])), hips: ch.hipsPos.clone() };
    const feet = {}; for (const s of ['Left', 'Right']) feet[s] = { p: bones[s + 'Foot'].getWorldPosition(new THREE.Vector3()), q: bones[s + 'Foot'].getWorldQuaternion(new THREE.Quaternion()) };
    this.drag = { id: e.pointerId, ch, bone: n, x: e.clientX, y: e.clientY, moved: false, plane, off: wp.clone().sub(hit), start: wp, pelvis, snap, feet, hips0: bones.Hips.getWorldPosition(new THREE.Vector3()), chainN: pelvis ? 0 : ikChain(n, depth).length - 1 };
    try { this.vp.canvas.setPointerCapture(e.pointerId); } catch { /* 忽略 */ }
    this.vp.orbit.enabled = false; this.setHover(n); this.vp.canvas.style.cursor = 'grabbing';
  }
  onMove(e) {
    const d = this.drag;
    if (!d) { if (!this.enabled || e.buttons) { this.setHover(null); return; } this.setHover(this.jointAt(e, this.char()), e); return; }
    if (e.pointerId !== d.id) return; e.preventDefault(); e.stopImmediatePropagation();
    if (!d.moved) { if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4) return; d.moved = true; this.vp.tc.detach(); this.tip.style.display = 'none'; }
    const hit = this._ray(e).intersectPlane(d.plane, new THREE.Vector3()); if (!hit) return; const target = hit.add(d.off);
    this.apply(d, target); bus.emit('object-change', S.sel);
  }
  apply(d, target) {
    const { ch } = d; const bones = ch.bones; ch.group.updateMatrixWorld(true); const changed = new Set();
    if (d.pelvis) {
      // 骨盆整体移动：新的髋部世界位置 → 骨架父空间
      const hw = d.hips0.clone().add(target.clone().sub(d.start)); const par = bones.Hips.parent; par.updateMatrixWorld(true); par.worldToLocal(hw);
      ch.hipsPos.copy(hw); bones.Hips.position.copy(hw); ch.group.updateMatrixWorld(true);
      if (this.opt.footLock) for (const s of ['Left', 'Right']) { twoBoneIK(bones, s + 'UpLeg', s + 'Leg', s + 'Foot', d.feet[s].p, { limits: this.opt.limits }); this._keepWorldQuat(bones[s + 'Foot'], d.feet[s].q); [s + 'UpLeg', s + 'Leg', s + 'Foot'].forEach((b) => changed.add(b)); }
    } else {
      for (const b of solveJointIK(bones, d.bone, target, { depth: this.opt.depth, limits: this.opt.limits })) changed.add(b);
      if (/Foot$/.test(d.bone)) { this._keepWorldQuat(bones[d.bone], d.feet[d.bone.replace('Foot', '')].q); changed.add(d.bone); }   // 拖脚时脚掌保持原来的朝向（不会跟着小腿翻）
    }
    for (const b of changed) ch.pose[b].copy(bones[b].quaternion);
    d.changed = changed;
  }
  _keepWorldQuat(bone, wq) { bone.parent.updateMatrixWorld(true); const pq = bone.parent.getWorldQuaternion(new THREE.Quaternion()); bone.quaternion.copy(pq.invert().multiply(wq)).normalize(); bone.updateMatrixWorld(true); }
  onUp(e, cancel = false) {
    const d = this.drag; if (!d || e.pointerId !== d.id) return; e.preventDefault(); e.stopImmediatePropagation();
    try { this.vp.canvas.releasePointerCapture(e.pointerId); } catch { /* 忽略 */ }
    if (cancel && d.moved) { this.cancel(); return; }
    this.drag = null; this.vp.orbit.enabled = true; this.vp.canvas.style.cursor = this.hover ? 'grab' : '';
    if (d.moved) {
      App.tl?.evaluate(S.time); markDirty(); bus.emit('object-change', S.sel); bus.emit('pose-edited', d.bone);
      const nm = BONE_LABELS[d.bone]; this.setStatus(d.pelvis ? `已移动骨盆（${nm}）${this.opt.footLock ? ' · 双脚保持贴地' : ''}` : `已更新${nm} · IK 联动 ${d.changed?.size || d.chainN} 个关节`);
    }
    this.vp.attachGizmo();
  }
  cancel() {
    const d = this.drag; if (!d) return; this.drag = null; const { ch } = d;
    for (const b of POSE_BONES) ch.pose[b].copy(d.snap.pose[b]); ch.hipsPos.copy(d.snap.hips); ch.applyPoseStatic(); App.tl?.evaluate(S.time); bus.emit('object-change', S.sel);
    this.vp.orbit.enabled = true; this.vp.canvas.style.cursor = ''; this.setStatus('已取消本次拖动'); this.vp.attachGizmo();
  }
  setStatus(t) { this.status = t; clearTimeout(this._st); this._st = setTimeout(() => { this.status = null; this.renderBanner(); }, 3200); this.renderBanner(); }
  setHover(n, e) {
    if (n !== this.hover) { this.hover = n; if (!this.drag) this.vp.canvas.style.cursor = n ? 'grab' : ''; }
    if (!n || this.drag) { this.tip.style.display = 'none'; return; }
    if (e) {
      const r = this.vp.dom.getBoundingClientRect(); const pel = movesPelvis(n, this.opt.depth);
      this.tip.replaceChildren(h('b', null, BONE_LABELS[n]), h('span', null, pel ? '拖动：移动骨盆' : `拖动：IK（${ikChain(n, this.opt.depth).length - 1} 节联动）`), h('span', null, '单击：旋转环'));
      this.tip.style.display = ''; this.tip.style.left = (e.clientX - r.left + 14) + 'px'; this.tip.style.top = (e.clientY - r.top + 12) + 'px';
    }
  }
  // ---------- 每帧：关节球大小 / 颜色、骨架线 ----------
  update() {
    const ch = this.char(); const on = !!ch && S.tool === 'pose' && S.view === 'director' && !this.vp.exporting;
    this.lines.visible = on; if (!on) { if (this.tip.style.display !== 'none') this.tip.style.display = 'none'; return; }
    ch.group.updateMatrixWorld(true); const cam = this.vp.camera; const k = 2 * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2) / Math.max(1, this.vp.size.h);
    const v = new THREE.Vector3(), s = new THREE.Vector3(), fwd = cam.getWorldDirection(new THREE.Vector3()); const sel = S.sel.bone;
    for (const n of POSE_BONES) {
      const m = ch.jointMeshes?.[n]; if (!m) continue; const b = ch.bones[n]; b.getWorldPosition(v); const depth = Math.max(0.05, v.sub(cam.position).dot(fwd));
      const st = n === sel ? 'sel' : n === this.hover ? 'hover' : 'joint'; m.material = st === 'joint' && n === 'Hips' ? jointMats.pelvis : jointMats[st];
      m.scale.setScalar(PX[st] * k * depth / (b.getWorldScale(s).x || 1));
    }
    const arr = this.lines.geometry.attributes.position.array; let i = 0;
    for (const [a, b] of SEGS) { ch.bones[a].getWorldPosition(v); arr[i++] = v.x; arr[i++] = v.y; arr[i++] = v.z; ch.bones[b].getWorldPosition(v); arr[i++] = v.x; arr[i++] = v.y; arr[i++] = v.z; }
    this.lines.geometry.attributes.position.needsUpdate = true;
  }
  // ---------- 顶部提示条 ----------
  flashBanner() { this.renderBanner(); this.banner.classList.remove('flash'); void this.banner.offsetWidth; this.banner.classList.add('flash'); }
  renderBanner() {
    const b = this.banner; const ch = this.char(); const show = ch && S.tool === 'pose' && S.view === 'director' && !this.vp.pathEd?.active;
    if (!show) { b.style.display = 'none'; return; }
    const ov = poseOverride(ch, S.time);
    if (!ov && !this.opt.banner && !this.status) { b.style.display = 'none'; return; }
    b.style.display = ''; b.classList.toggle('warn', !!ov);
    if (ov) {
      const clip = App.lib?.get(ov.clipId); const ft = freePoseTime(ch);
      b.replaceChildren(...[h('i', { class: 'pb-dot' }), h('div', { class: 'pb-t' }, h('b', null, `当前 ${fmt(S.time)} 秒正在播放动作「${clip?.name || '动作'}」`), h('small', null, '这段时间里人物姿势由动作片段驱动，摆的静态姿势不会显示。移到没有动作的时间，或先停用这个片段再摆姿势。')),
        ft != null ? h('button', { class: 'btn sm primary', onclick: () => App.tl?.setTime(ft) }, `跳到 ${fmt(ft)} 秒`) : null,
        h('button', { class: 'btn sm', onclick: () => { ov.enabled = false; markDirty(); App.tl?.renderBody(); App.tl?.evaluate(S.time); bus.emit('clips-changed'); toast('已停用该动作片段（时间轴上右键可重新启用）', 'ok'); } }, '停用该片段')].filter(Boolean));
      return;
    }
    const sel = S.sel.bone; const d = this.opt.depth;
    const depthSel = h('div', { class: 'pb-place', title: 'IK 链长：拖动手脚时，向躯干方向一起联动的骨骼数' }, h('span', { class: 'pb-h' }, 'IK 链长'), [2, 3, 4, 5].map((n) => h('button', { class: 'btn sm' + (d === n ? ' on' : ''), title: `${n} 节 · ${IK_DEPTH_LABEL[n]}`, onclick: () => this.setOpt('depth', n) }, `${n}`)));
    b.replaceChildren(h('i', { class: 'pb-dot' }),
      h('div', { class: 'pb-t' }, h('b', null, this.status || (sel ? `姿势编辑 · ${ch.name} · ${BONE_LABELS[sel]}` : `姿势编辑 · ${ch.name}`)),
        h('small', null, '单击关节 / 身体：出旋转环（红X 绿Y 蓝Z 黄=视线）· 按住关节拖：IK 联动 · 拖空白：转视角')),
      depthSel,
      h('button', { class: 'icon-btn', title: '隐藏提示（右侧“姿势”面板可重新打开）', onclick: () => { this.status = null; this.setOpt('banner', false); } }, icon('x', 14)));
  }
}
