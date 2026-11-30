// 3D 视口：场景 / 轨道相机 / 漫游 / 变换控制器 / 拾取 / 机位视角 / 小窗预览
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { ViewHelper } from 'three/addons/helpers/ViewHelper.js';
import { Character, CHAR_COLORS } from './character.js';
import { CamRig, CAM_COLORS } from './camrig.js';
import { POSE_BONES } from './mannequin.js';
import { FlyController } from './whitebox/fly.js';
import { setLineResolution } from './whitebox/model.js';
import { S, bus, select, markDirty, aspectOf } from './state.js';
import { h } from './util.js';
import { PoseEditor, jointMats, boneFromHit } from './posedit.js';

// 关节球：单位半径，每帧由姿势编辑器按距离缩放成固定像素大小
const jointGeo = new THREE.SphereGeometry(1, 14, 10);

export class Viewport {
  constructor(dom) {
    this.dom = dom; this.canvas = h('canvas', { class: 'gl', tabindex: 0 }); dom.append(this.canvas);
    const r = this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene(); this.scene.background = new THREE.Color(S.project.bg);
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.05, 2000); this.camera.position.set(3.2, 2.0, 5.2); this.camera.layers.enable(1);
    this.orbit = new OrbitControls(this.camera, this.canvas); this.orbit.enableDamping = false; this.orbit.target.set(0, 0.95, 0);
    this.orbit.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: null }; this.orbit.zoomSpeed = 1.1; this.orbit.maxDistance = 600; this.orbit.update();
    // 灯光
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x8d939e, 1.3); this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffffff, 2.4); this.sun.position.set(6, 12, 8); this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.03;
    this.scene.add(this.sun, this.sun.target); this.fitShadow(14);
    // 地面
    this.grid = new THREE.GridHelper(40, 40, 0x3a4660, 0x232c3d); this.grid.position.y = 0.002; this.grid.layers.set(1); this.scene.add(this.grid);
    this.catcher = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), new THREE.ShadowMaterial({ opacity: 0.32 })); this.catcher.rotation.x = -Math.PI / 2; this.catcher.receiveShadow = true; this.catcher.userData.noPick = true; this.scene.add(this.catcher);
    // 内容
    this.characters = new Map(); this.cameras = new Map(); this.wb = null; this.userGroup = new THREE.Group(); this.scene.add(this.userGroup);
    // 变换控制器
    this.tc = new TransformControls(this.camera, this.canvas); this.tc.setSize(0.85); this.scene.add(this.tc.getHelper());
    this.tc.addEventListener('dragging-changed', (e) => { this.orbit.enabled = !e.value; this.dragging = e.value; if (!e.value) { bus.emit('transform-end', S.sel); markDirty(); } else bus.emit('transform-start', S.sel); });
    this.tc.addEventListener('objectChange', () => bus.emit('object-change', S.sel));
    // ViewHelper
    this.vh = new ViewHelper(this.camera, this.canvas); this.vh.center = this.orbit.target; this.vh.location = { top: 10, right: 10, bottom: 0, left: null };
    this.fly = new FlyController(this); this.clock = new THREE.Clock(); this.pip = null; this.hover = null; this.size = { w: 1, h: 1 };
    this.snap = { move: 0, rot: 0 }; this.exporting = false;
    this._onPointerDown = this._onPointerDown.bind(this); this.canvas.addEventListener('pointerdown', this._onPointerDown); this.canvas.addEventListener('dblclick', (e) => this._onDbl(e));
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(dom); this.resize();
    bus.on('selection', () => this.syncSelection()); bus.on('project-changed', () => this.syncSelection());
    window.addEventListener('keydown', (e) => this._onKey(e));
    this.poseEd = new PoseEditor(this);
  }
  fitShadow(R, center = new THREE.Vector3()) { const c = this.sun.shadow.camera; c.left = -R; c.right = R; c.top = R; c.bottom = -R; c.near = 0.5; c.far = R * 6; c.updateProjectionMatrix(); this.sun.position.copy(center).add(new THREE.Vector3(0.5, 1, 0.65).normalize().multiplyScalar(R * 2.4)); this.sun.target.position.copy(center); this.sun.target.updateMatrixWorld(); const ms = R > 40 ? 4096 : 2048; if (this.sun.shadow.mapSize.x !== ms) { this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; this.sun.shadow.mapSize.set(ms, ms); } }
  setBackground(c) { this.scene.background = new THREE.Color(c); }
  setGrid(v) { this.grid.visible = v; }
  setGridSize(size) { this.scene.remove(this.grid); this.grid.geometry.dispose(); const vis = this.grid.visible; this.grid = new THREE.GridHelper(size, Math.round(size), 0x3a4660, 0x232c3d); this.grid.position.y = 0.002; this.grid.layers.set(1); this.grid.visible = vis; this.scene.add(this.grid); }
  setShadows(v) { this.renderer.shadowMap.enabled = v; this.sun.castShadow = v; this.scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; }); }
  resize() {
    const w = Math.max(1, this.dom.clientWidth), hh = Math.max(1, this.dom.clientHeight); this.size = { w, h: hh };
    this.renderer.setSize(w, hh, false); this.canvas.style.width = w + 'px'; this.canvas.style.height = hh + 'px'; this.camera.aspect = w / hh; this.camera.updateProjectionMatrix();
  }
  // ---------- 内容管理 ----------
  addCharacter(o = {}) {
    const n = this.characters.size; const ch = new Character({ name: o.name || `角色${String(n + 1).padStart(2, '0')}`, color: o.color || CHAR_COLORS[n % CHAR_COLORS.length], ...o });
    if (!o.pos && !o.id) ch.group.position.set(n === 0 ? 0 : (n % 2 ? 1 : -1) * Math.ceil(n / 2) * 1.1, 0, 0);
    if (o.pos) ch.group.position.fromArray(o.pos);
    if (o.rotY != null) ch.group.rotation.y = o.rotY;
    this.userGroup.add(ch.group); this.characters.set(ch.id, ch); ch.mesh.userData.charId = ch.id; this._buildJoints(ch); bus.emit('scene-changed'); markDirty(); return ch;
  }
  _buildJoints(ch) {
    ch.joints = new THREE.Group(); ch.joints.visible = false;
    for (const n of POSE_BONES) { const m = new THREE.Mesh(jointGeo, jointMats.joint); m.userData.boneName = n; m.userData.charId = ch.id; m.layers.set(1); m.renderOrder = 20; m.scale.setScalar(0.03); m.userData.noPick = false; m.visible = false; ch.bones[n].add(m); (ch.jointMeshes ||= {})[n] = m; }
  }
  removeCharacter(id) { const ch = this.characters.get(id); if (!ch) return; if (S.sel.id === id) select(null); this.userGroup.remove(ch.group); ch.dispose(); this.characters.delete(id); bus.emit('scene-changed'); markDirty(); }
  addCamera(o = {}) {
    const n = this.cameras.size; this._camSeq = Math.max(this._camSeq || 0, n) + 1; const used = new Set([...this.cameras.values()].map((r) => r.color)); const free = CAM_COLORS.find((c) => !used.has(c)) || CAM_COLORS[n % CAM_COLORS.length]; const rig = new CamRig({ name: o.name || `机位${this._camSeq}`, color: free, fov: o.fov ?? 40, aspect: aspectOf(), ...o });
    if (o.pos) rig.group.position.fromArray(o.pos); if (o.quat) rig.group.quaternion.fromArray(o.quat);
    this.userGroup.add(rig.group); this.cameras.set(rig.id, rig); if (!S.activeCam) S.activeCam = rig.id; bus.emit('scene-changed'); markDirty(); return rig;
  }
  removeCamera(id) { const r = this.cameras.get(id); if (!r) return; if (S.sel.id === id) select(null); this.userGroup.remove(r.group); this.cameras.delete(id); if (S.activeCam === id) S.activeCam = this.cameras.size ? [...this.cameras.keys()][0] : null; S.cuts = S.cuts.filter((c) => c.camId !== id); bus.emit('scene-changed'); markDirty(); }
  getActiveRig() { return this.cameras.get(S.activeCam) || [...this.cameras.values()][0] || null; }
  setWhitebox(model) {
    if (this.wb) this.scene.remove(this.wb.group); this.wb = model; if (model) { this.scene.add(model.group); this.catcher.visible = false; } else this.catcher.visible = true; bus.emit('scene-changed');
  }
  syncAspect() { const a = aspectOf(); for (const r of this.cameras.values()) r.setAspect(a); }
  // ---------- 选择 / 变换控制器 ----------
  syncSelection() {
    const { kind, id, bone } = S.sel;
    for (const ch of this.characters.values()) { if (ch.joints) for (const n in ch.jointMeshes) { const m = ch.jointMeshes[n]; m.visible = S.tool === 'pose' && kind === 'character' && id === ch.id && S.view !== 'camera'; m.material = n === bone && ch.id === id ? jointMats.sel : jointMats.joint; } }
    this.attachGizmo();
  }
  attachGizmo() {
    const { kind, id, bone } = S.sel; const tc = this.tc; tc.detach(); if (this.pathEd?.active) return; let obj = null, mode = S.tool === 'pose' ? 'rotate' : S.tool;
    if (kind === 'character') { const ch = this.characters.get(id); if (ch && !ch.locked && ch.group.visible) { if (S.tool === 'pose') { if (bone) { obj = bone === 'Hips' && this._hipsMove ? ch.bones.Hips : ch.bones[bone]; tc.setSpace('local'); } } else { obj = ch.group; tc.setSpace('world'); } } }
    else if (kind === 'camera') { const r = this.cameras.get(id); if (r) { obj = r.group; if (mode === 'scale') mode = 'translate'; tc.setSpace(mode === 'rotate' ? 'local' : 'world'); } }
    else if (kind === 'wb') { const p = this.wb?.prims.get(id); if (p) { obj = p.mesh; tc.setSpace(mode === 'translate' ? 'world' : 'local'); if (p.data.type === 'cyl' && mode === 'scale') mode = 'translate'; } }
    if (obj) { tc.setMode(mode === 'rotate' || mode === 'scale' ? mode : 'translate'); tc.attach(obj); tc.showX = tc.showY = tc.showZ = true; if (kind === 'wb' && mode === 'rotate') { tc.showX = false; tc.showZ = false; } }
    tc.setTranslationSnap(this.snap.move || null); tc.setRotationSnap(this.snap.rot ? THREE.MathUtils.degToRad(this.snap.rot) : null);
  }
  setTool(t) { S.tool = t; this.syncSelection(); bus.emit('tool', t); }
  // ---------- 拾取 ----------
  _ndc(e) { const r = this.canvas.getBoundingClientRect(); return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); }
  pick(e, { wb = true } = {}) {
    const rc = new THREE.Raycaster(); rc.layers.enable(1); rc.setFromCamera(this._ndc(e), this.camera); const targets = [];
    for (const ch of this.characters.values()) { if (!ch.group.visible) continue; targets.push(ch.mesh); }   // 关节球由姿势编辑器在屏幕空间拾取（关节在身体里面也能点到）
    for (const r of this.cameras.values()) if (r.visible) r.helper.children.forEach((c) => { if (c.isMesh) targets.push(c); });
    if (wb && this.wb && this.wb.primGroup.visible) for (const p of this.wb.prims.values()) targets.push(p.mesh);
    const hits = rc.intersectObjects(targets, false);
    for (const hit of hits) {
      const u = hit.object.userData;
      if (u.boneName) return { kind: 'character', id: u.charId, bone: u.boneName, point: hit.point };
      if (u.charId) { const ch = this.characters.get(u.charId); const bone = S.tool === 'pose' && S.sel.kind === 'character' && S.sel.id === u.charId && ch ? boneFromHit(ch, hit) : null; return { kind: 'character', id: u.charId, bone, point: hit.point }; }   // 姿势模式：点身体部位 = 选中该部位的骨骼
      if (u.camId) return { kind: 'camera', id: u.camId, point: hit.point };
      if (u.wbId) return { kind: 'wb', id: u.wbId, point: hit.point };
    }
    return null;
  }
  _onPointerDown(e) {
    this.canvas.focus(); if (e.button !== 0) return; if (this.tc.axis) return; if (this.vh && this._vhHit(e)) return;
    this._down = { x: e.clientX, y: e.clientY };
    const up = (ev) => { window.removeEventListener('pointerup', up); if (!this._down) return; const moved = Math.hypot(ev.clientX - this._down.x, ev.clientY - this._down.y); this._down = null; if (moved > 4 || this.dragging) return; this._click(ev); };
    window.addEventListener('pointerup', up);
  }
  _click(e) {
    if (S.view === 'camera' || this.pathEd?.active) return; const hit = this.pick(e);
    if (hit) { if (hit.kind === 'character' && hit.bone) select('character', hit.id, hit.bone); else if (hit.kind === 'character' && S.sel.kind === 'character' && S.sel.id === hit.id && S.tool === 'pose') { /* 保持骨骼 */ } else select(hit.kind, hit.id); }
    else if (this.tc.dragging) { /* 忽略 */ } else if (S.tool === 'pose' && S.sel.kind === 'character' && this.characters.has(S.sel.id)) { if (S.sel.bone) select('character', S.sel.id); }   // 姿势模式点空白：只取消骨骼选择，人物保持选中
    else select(null);
  }
  _onDbl(e) { const hit = this.pick(e); if (hit && hit.point) this.focusPoint(hit.point); }
  _vhHit(e) { return !!this.vh.handleClick(e); }
  _onKey(e) {
    const t = e.target; if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    if (e.ctrlKey || e.metaKey) return; const k = e.key;
    if (k === '1') this.setTool('translate'); else if (k === '2') this.setTool('rotate'); else if (k === '3') this.setTool('scale'); else if (k === '4') this.setTool('pose');
    else if (k === 'f' || k === 'F') this.frameSelection(); else if (k === 'c' || k === 'C') bus.emit('cmd', 'place-camera'); else if (k === 'p' || k === 'P') bus.emit('cmd', 'place-mannequin');
    else if (k === 'Delete' || k === 'Backspace') bus.emit('cmd', 'delete'); else if (k === 'k' || k === 'K') bus.emit('cmd', 'add-key'); else if (k === 'g' || k === 'G') this.setGrid(!this.grid.visible);
  }
  // ---------- 相机操作 ----------
  focusPoint(p, dist = 4) { const dir = this.camera.position.clone().sub(this.orbit.target).normalize(); this.orbit.target.copy(p); this.camera.position.copy(p).addScaledVector(dir, dist); this.orbit.update(); }
  frameSelection() {
    let box = new THREE.Box3(); const { kind, id } = S.sel;
    if (kind === 'character') { const c = this.characters.get(id); if (c) box.setFromObject(c.group); } else if (kind === 'camera') { const r = this.cameras.get(id); if (r) box.setFromCenterAndSize(r.group.position, new THREE.Vector3(1, 1, 1)); } else if (kind === 'wb') { const p = this.wb?.prims.get(id); if (p) box.setFromObject(p.mesh); }
    if (box.isEmpty()) { if (this.wb) box = this.wb.bounds(); else box.set(new THREE.Vector3(-2, 0, -2), new THREE.Vector3(2, 2, 2)); }
    const c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3()); const R = Math.max(s.x, s.y, s.z) * 0.9 + 1.2; const dir = this.camera.position.clone().sub(this.orbit.target).normalize();
    this.orbit.target.copy(c); this.camera.position.copy(c).addScaledVector(dir, R * 1.8); this.orbit.update();
  }
  getEditorPose() { return { pos: this.camera.position.clone(), quat: this.camera.quaternion.clone() }; }
  placeCameraHere() {
    const rig = this.addCamera({ fov: 40 }); rig.group.position.copy(this.camera.position); rig.group.quaternion.copy(this.camera.quaternion); select('camera', rig.id); bus.emit('scene-changed'); return rig;
  }
  // 视线前方（略低于屏幕中心）的可站立地面点
  groundAhead(ndcY = -0.15, maxD = 80) {
    const rc = new THREE.Raycaster(); rc.setFromCamera(new THREE.Vector2(0, ndcY), this.camera); const targets = []; if (this.wb) for (const p of this.wb.prims.values()) targets.push(p.mesh);
    let pt = null; const hits = rc.intersectObjects(targets, false).filter((x) => x.face && x.face.normal);
    for (const hit of hits) { const n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld); if (n.y > 0.6) { pt = hit.point; break; } }
    if (!pt) { const pl = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0); const p = new THREE.Vector3(); if (rc.ray.intersectPlane(pl, p) && p.distanceTo(this.camera.position) < maxD) pt = p; }
    if (!pt) { const d = new THREE.Vector3(); this.camera.getWorldDirection(d); d.y = 0; d.normalize(); pt = this.camera.position.clone().addScaledVector(d, 3); pt.y = 0; }
    return pt.clone();
  }
  placeMannequinAhead() {
    const pt = this.groundAhead();
    const ch = this.addCharacter({ pos: [pt.x, pt.y, pt.z] }); ch.group.rotation.y = Math.atan2(this.camera.position.x - pt.x, this.camera.position.z - pt.z); select('character', ch.id); return ch;
  }
  // ---------- 渲染 ----------
  setPip(el, getRig) { this.pip = el ? { el, getRig } : null; }
  _withoutHelpers(fn) { const th = this.tc.getHelper(); const v = th.visible; th.visible = false; const g = this.grid.visible; try { return fn(); } finally { th.visible = v; this.grid.visible = g; } }
  _renderRect(cam, x, y, w, hh, { clear = true, bg } = {}) {
    const r = this.renderer; const H = this.size.h; r.setScissorTest(true); r.setViewport(x, H - y - hh, w, hh); r.setScissor(x, H - y - hh, w, hh); setLineResolution(w, hh);
    if (cam.isPerspectiveCamera && Math.abs(cam.aspect - w / hh) > 1e-4) { cam.aspect = w / hh; cam.updateProjectionMatrix(); }
    if (this.wb) this.wb.setCeilingVisible(cam === this.camera ? (this.ceilAlways || cam.position.y < this.wb.ceilingY() - 0.05) : true);
    if (clear) r.clear(); r.render(this.scene, cam);
  }
  renderFrame() {
    const dt = this.clock.getDelta(); if (this.exporting) return; if (this.vh.animating) this.vh.update(dt); this.fly.update(dt); this.orbit.update(); bus.emit('frame', dt);
    const r = this.renderer; const { w, h: hh } = this.size; r.setScissorTest(false); r.setViewport(0, 0, w, hh); r.setClearColor(0x0b0d12, 1); r.clear();
    const rig = this.getActiveRig(); const camView = S.view === 'camera' && rig;
    if (camView) {
      const a = rig.aspect; let rw = w, rh = w / a; if (rh > hh) { rh = hh; rw = hh * a; } const rx = (w - rw) / 2, ry = (hh - rh) / 2; this.cameraRect = { x: rx, y: ry, w: rw, h: rh };
      this._withoutHelpers(() => { this.grid.visible = false; r.setClearColor(this.scene.background, 1); this._renderRect(rig.cam, rx, ry, rw, rh); });
    } else {
      this.cameraRect = null; this._renderRect(this.camera, 0, 0, w, hh);
      // 视角指示器
      if (this.vh) { r.setScissorTest(false); const ac = r.autoClear; r.autoClear = false; this.vh.render(r); r.autoClear = ac; }
      // 小窗预览
      if (this.pip && this.pip.el.offsetParent) {
        const prig = this.pip.getRig(); if (prig) { const pr = this.pip.el.getBoundingClientRect(), cr = this.canvas.getBoundingClientRect(); const inner = this.pip.el.querySelector('.pip-view') || this.pip.el; const ir = inner.getBoundingClientRect();
          this._withoutHelpers(() => { this.grid.visible = false; this._renderRect(prig.cam, ir.left - cr.left, ir.top - cr.top, ir.width, ir.height); }); }
      }
    }
    r.setScissorTest(false);
  }
  start() { const loop = () => { this._raf = requestAnimationFrame(loop); try { this.renderFrame(); } catch (e) { console.error(e); } }; loop(); }
  // 导出：临时把主画布改成导出分辨率逐帧渲染（避免多 WebGL 上下文共享问题）
  beginExport(w, hh) { const r = this.renderer; this.exporting = true; this._exp = { pr: r.getPixelRatio(), w: this.size.w, h: this.size.h }; r.setPixelRatio(1); r.setSize(w, hh, false); this.canvas.style.width = this._exp.w + 'px'; this.canvas.style.height = this._exp.h + 'px'; this.tc.getHelper().visible = false; }
  renderExportFrame(cam) {
    const r = this.renderer; const w = r.domElement.width, hh = r.domElement.height;
    this.grid.visible = false; r.setScissorTest(false); r.setViewport(0, 0, w, hh); setLineResolution(w, hh);
    if (Math.abs(cam.aspect - w / hh) > 1e-4) { cam.aspect = w / hh; cam.updateProjectionMatrix(); } if (this.wb) this.wb.setCeilingVisible(true); r.render(this.scene, cam);
  }
  endExport() { const r = this.renderer; if (!this.exporting) return; this.exporting = false; this.grid.visible = S.project.grid && !this.wbHidesGrid; this.tc.getHelper().visible = true; r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); this.resize(); }
}
