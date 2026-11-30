// 视口中的轨道绘制与编辑：画线轨道（按住拖动）/ 逐点轨道（逐次点击，H 水平 · V 纵向 · / 斜向），
// 轨道可视化（仅导演视角可见，不进入机位画面与导出），选中对象后可直接拖动轨道控制点修改
import * as THREE from 'three';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { S, App, bus, markDirty, select } from './state.js';
import { h, icon, toast, clamp } from './util.js';
import { simplifyStroke } from './path.js';
import { commitPath, isCam, objOf } from './pathops.js';

const LAYER = 1; const UP = new THREE.Vector3(0, 1, 0);
const sphereGeo = new THREE.SphereGeometry(1, 14, 10); const coneGeo = new THREE.ConeGeometry(1, 2.2, 14); coneGeo.translate(0, 1.1, 0);
const PLACE_LABEL = { h: 'H 水平落点', v: 'V 纵向升降', d: '/ 斜向飞行' };

export class PathEditor {
  constructor(vp) {
    this.vp = vp; this.mode = 'off'; this.target = null; this.place = 'h'; this.height = 0; this.draft = []; this.hoverPt = null; this.drawing = null; this.edit = null; this.mats = [];
    this.group = new THREE.Group(); this.group.name = 'paths'; this.draftGroup = new THREE.Group(); this.draftGroup.name = 'path-draft'; vp.scene.add(this.group, this.draftGroup);
    this.rc = new THREE.Raycaster(); this.rc.layers.enable(LAYER);
    const c = vp.canvas; const opt = true;
    c.addEventListener('pointerdown', (e) => this.onDown(e), opt); c.addEventListener('pointermove', (e) => this.onMove(e), opt);
    c.addEventListener('pointerup', (e) => this.onUp(e), opt); c.addEventListener('pointercancel', (e) => this.onUp(e), opt); c.addEventListener('dblclick', (e) => this.onDbl(e), opt);
    window.addEventListener('keydown', (e) => this.onKey(e), true);
    this.banner = h('div', { class: 'path-banner', style: { display: 'none' } }); vp.dom.append(this.banner);
    const rb = () => this.rebuild(); bus.on('scene-changed', rb); bus.on('paths', rb); bus.on('selection', () => { if (this.mode !== 'off' && objOf() !== this.target) this.stop(); this.rebuild(); }); bus.on('project-changed', rb); bus.on('history', rb);
    bus.on('frame', () => { const { w, h: hh } = vp.size; for (const m of this.mats) m.resolution.set(w, hh); });
  }
  get active() { return this.mode !== 'off'; }
  // ---------------- 模式 ----------------
  start(mode) {
    const obj = objOf(); if (!obj) { toast('先在场景里选中一个角色或摄像机，再绘制它的运动轨道', 'info', 2600); return false; }
    if (S.view !== 'director') { S.view = 'director'; bus.emit('project-changed'); }
    if (S.tool === 'pose') this.vp.setTool('translate');
    if (this.mode === mode && this.target === obj) { this.stop(); return false; }
    this.mode = mode; this.target = obj; this.draft = []; this.drawing = null; this.hoverPt = null; this.place = 'h';
    this.height = isCam(obj) ? +obj.group.position.y.toFixed(2) : obj.group.position.y;
    this.vp.tc.detach(); this.vp.canvas.style.cursor = 'crosshair'; this.renderBanner(); this.rebuildDraft(); bus.emit('path-mode', mode); return true;
  }
  stop() { if (this.mode === 'off') return; this.mode = 'off'; this.target = null; this.draft = []; this.drawing = null; this.hoverPt = null; this.vp.canvas.style.cursor = ''; this.vp.orbit.enabled = true; this.banner.style.display = 'none'; this.rebuildDraft(); this.vp.attachGizmo(); bus.emit('path-mode', 'off'); }
  async finish() {
    if (this.mode !== 'point' || !this.target) return false; const pts = this.draft.map((p) => p.toArray());
    if (pts.length < 2) { toast('至少点击两个不同位置后才能生成轨道', 'info'); return false; }
    const obj = this.target; this.stop(); await commitPath(obj, pts, 'point'); return true;
  }
  undoPoint() { if (this.draft.length) { this.draft.pop(); if (this.draft.length) this.height = this.draft[this.draft.length - 1].y; this.renderBanner(); this.rebuildDraft(); } }
  setPlace(p) { if (!isCam(this.target)) return; this.place = p; this.renderBanner(); }
  renderBanner() {
    const b = this.banner; if (this.mode === 'off') { b.style.display = 'none'; return; } b.style.display = ''; const cam = isCam(this.target); const draw = this.mode === 'draw';
    const hIn = h('input', { class: 'num small', value: String(+this.height.toFixed(2)), title: '绘制高度（米）', onkeydown: (e) => { e.stopPropagation(); if (e.key === 'Enter') e.target.blur(); }, onchange: (e) => { const v = parseFloat(e.target.value); if (Number.isFinite(v)) { this.height = clamp(v, -50, 300); this.place = this.draft.length && this.place === 'v' ? 'v' : this.place; } e.target.value = String(+this.height.toFixed(2)); } });
    b.replaceChildren(
      h('i', { class: 'pb-dot' }),
      h('div', { class: 'pb-t' }, h('b', null, `${draw ? '画线轨道' : '逐点轨道'} · ${this.target?.name || ''}`),
        h('small', null, draw ? (cam ? '在视口或小地图中按住左键拖动绘制（在当前高度平面上），松开即生成' : '在视口或小地图中按住左键沿地面拖动绘制（自动贴合白模地形），松开即生成')
          : cam ? '单击添加控制点（左键拖动仍可旋转视角）；双击或 Enter 完成 · Backspace 撤销上一点 · Esc 取消' : '单击地面添加控制点（自动贴合地形）；双击或 Enter 完成 · Backspace 撤销上一点 · Esc 取消')),
      cam ? h('div', { class: 'pb-place' }, ['h', 'v', 'd'].map((k) => h('button', { class: 'btn sm' + (this.place === k ? ' on' : ''), title: { h: '在“绘制高度”的水平面上落点', v: '在上一点的正上/正下方取点（升降）', d: '水平位置跟随鼠标，高度随鼠标上下移动（爬升/俯冲）' }[k], onclick: () => this.setPlace(k) }, PLACE_LABEL[k])), h('label', { class: 'pb-h' }, '高度', hIn, 'm')) : null,
      draw ? null : h('button', { class: 'btn sm primary', onclick: () => this.finish() }, `完成 (${this.draft.length} 点)`),
      draw ? null : h('button', { class: 'btn sm', onclick: () => this.undoPoint() }, '撤销点'),
      h('button', { class: 'btn sm', onclick: () => this.stop() }, '取消 Esc'));
  }
  // ---------------- 取点 ----------------
  _ray(e) { this.vp.camera.updateMatrixWorld(); const r = this.vp.canvas.getBoundingClientRect(); const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); this.rc.setFromCamera(ndc, this.vp.camera); return this.rc.ray; }
  _wbMeshes() { const wb = this.vp.wb; if (!wb || !wb.primGroup.visible) return []; const out = []; for (const p of wb.prims.values()) if (p.mesh.visible && p.data.sub !== 'ceiling' && p.data.kind !== 'ceiling') out.push(p.mesh); return out; }
  // 地形高度：从高处向下打射线，取第一张朝上的面（地面、台阶、平台）；没有白模时为 0
  groundY(x, z, fromY = 200) {
    const ms = this._wbMeshes(); if (!ms.length) return 0; const rc = new THREE.Raycaster(new THREE.Vector3(x, fromY, z), new THREE.Vector3(0, -1, 0), 0, fromY + 60);
    for (const hit of rc.intersectObjects(ms, false)) { if (!hit.face) continue; const n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld); if (n.y > 0.5) return hit.point.y; }
    return 0;
  }
  // 人物：沿视线命中的第一个“可站立”表面；命中墙面时取墙脚下的地面
  surfacePoint(e) {
    const ray = this._ray(e); const ms = this._wbMeshes(); const cam = this.vp.camera.position;
    if (ms.length) { const hits = this.rc.intersectObjects(ms, false); for (const hit of hits) { if (!hit.face || hit.distance > 600) continue; const n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
      if (n.y > 0.5) return hit.point.clone(); const p = hit.point.clone().addScaledVector(ray.direction, -0.05); return new THREE.Vector3(p.x, this.groundY(p.x, p.z, p.y + 0.02), p.z); } }
    const y0 = this.target && !isCam(this.target) ? Math.min(this.target.group.position.y, 0.0) : 0; const pl = new THREE.Plane(UP, -y0); const p = new THREE.Vector3();
    if (ray.intersectPlane(pl, p) && p.distanceTo(cam) < 600) return p; return null;
  }
  planePoint(e, y, ref) {
    const ray = this._ray(e); const p = new THREE.Vector3(); if (ray.intersectPlane(new THREE.Plane(UP, -y), p) && p.distanceTo(this.vp.camera.position) < 600) return p;
    // 高于相机的平面：按参考点的距离取屏幕射线上的点，再锁定高度（与 JPAI 3D GUIDE 相同的回退）
    const d = clamp(this.vp.camera.position.distanceTo(ref || this.vp.orbit.target), 0.5, 160); return ray.at(d, new THREE.Vector3()).setY(y);
  }
  verticalPoint(e, anchor) { const ray = this._ray(e); const out = new THREE.Vector3(); ray.distanceSqToSegment(anchor.clone().setY(-50), anchor.clone().setY(300), undefined, out); out.y = clamp(out.y, -50, 300); return out; }
  diagonalPoint(e, anchor) {
    const p = this.planePoint(e, anchor.y, anchor); const r = this.vp.canvas.getBoundingClientRect(); const pa = anchor.clone().project(this.vp.camera); const ay = r.top + (1 - pa.y) * r.height / 2;
    const dist = clamp(this.vp.camera.position.distanceTo(anchor), 0.5, 160); const visH = 2 * dist * Math.tan(THREE.MathUtils.degToRad(this.vp.camera.fov / 2));
    p.y = clamp(anchor.y + (ay - e.clientY) / Math.max(1, r.height) * visH, -50, 300); return p;
  }
  pointFor(e) {
    const obj = this.target; if (!obj) return null; if (!isCam(obj)) return this.surfacePoint(e);
    const last = this.draft[this.draft.length - 1];
    if (this.mode === 'point' && last && this.place === 'v') return this.verticalPoint(e, last);
    if (this.mode === 'point' && last && this.place === 'd') return this.diagonalPoint(e, last);
    return this.planePoint(e, this.height, last || obj.group.position);
  }
  // 小地图（俯视）取点：水平位置来自小地图，高度 = 地形（人物）/ 绘制高度（摄像机）
  mapPoint(x, z) { const obj = this.target; if (!obj) return null; return new THREE.Vector3(x, isCam(obj) ? this.height : this.groundY(x, z), z); }
  // ---------------- 事件 ----------------
  _eat(e) { e.preventDefault(); e.stopImmediatePropagation(); }
  onDown(e) {
    if (S.view !== 'director') return;
    if (this.mode === 'off') { if (e.button === 0) this.tryEditDown(e); return; }
    if (e.button !== 0) return;
    if (this.mode === 'draw') { const p = this.pointFor(e); if (!p) return; this.drawing = { id: e.pointerId, pts: [p] }; this.vp.orbit.enabled = false; try { this.vp.canvas.setPointerCapture(e.pointerId); } catch {} this.rebuildDraft(); this._eat(e); }
    else this._clickStart = { x: e.clientX, y: e.clientY };
  }
  onMove(e) {
    if (this.edit) { this.editMove(e); this._eat(e); return; }
    if (this.mode === 'off') { this.hoverEdit(e); return; }
    if (this.mode === 'draw' && this.drawing && this.drawing.id === e.pointerId) { const p = this.pointFor(e); const last = this.drawing.pts[this.drawing.pts.length - 1]; if (p && p.distanceTo(last) >= 0.1) { this.drawing.pts.push(p); this.rebuildDraft(); } this._eat(e); return; }
    if (this.mode === 'point' && !(e.buttons & 1)) { const now = performance.now(); if (now - (this._hv || 0) < 30) return; this._hv = now; this.hoverPt = this.pointFor(e); this.rebuildDraft(); }
  }
  async onUp(e) {
    if (this.edit) { this.editUp(e); this._eat(e); return; }
    if (this.mode === 'draw' && this.drawing && this.drawing.id === e.pointerId) {
      const p = this.pointFor(e); if (p && p.distanceTo(this.drawing.pts[this.drawing.pts.length - 1]) > 0.04) this.drawing.pts.push(p);
      try { this.vp.canvas.releasePointerCapture(e.pointerId); } catch {} this.vp.orbit.enabled = true; this._eat(e); await this.finishDraw(); return;
    }
    if (this.mode === 'point' && e.button === 0 && this._clickStart) {
      const moved = Math.hypot(e.clientX - this._clickStart.x, e.clientY - this._clickStart.y); this._clickStart = null; if (moved > 5) return;
      this.addPoint(this.pointFor(e));
    }
  }
  async finishDraw() {
    const pts = simplifyStroke(this.drawing.pts.map((v) => v.toArray()), { step: 0.2, tol: isCam(this.target) ? 0.08 : 0.06 }); this.drawing = null; const obj = this.target;
    let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]);
    if (L < 0.3) { toast('轨道太短，请按住左键拖出一条路线', 'info'); this.rebuildDraft(); return false; }
    this.stop(); await commitPath(obj, pts, 'draw'); return true;
  }
  addPoint(p) {
    if (!p) return; const last = this.draft[this.draft.length - 1]; if (last && p.distanceTo(last) < 0.05) return;
    this.draft.push(p); if (isCam(this.target)) this.height = +p.y.toFixed(2); this.renderBanner(); this.rebuildDraft();
  }
  onDbl(e) { if (this.mode === 'off') { if (this._editHit(e)) this._eat(e); return; } this._eat(e); if (this.mode === 'point' && this.draft.length >= 2) this.finish(); }
  onKey(e) {
    if (this.mode === 'off') return; const t = e.target; if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
    const k = e.key; let used = true;
    if (k === 'Escape') this.stop(); else if (k === 'Enter') this.finish(); else if (k === 'Backspace' || k === 'Delete') this.undoPoint();
    else if ((k === 'h' || k === 'H') && isCam(this.target)) this.setPlace('h'); else if ((k === 'v' || k === 'V') && isCam(this.target)) this.setPlace('v'); else if (k === '/' && isCam(this.target)) this.setPlace('d');
    else used = false;
    if (used) { e.preventDefault(); e.stopImmediatePropagation(); }
  }
  // 小地图转发
  mapDown(x, z) { if (this.mode === 'draw') { const p = this.mapPoint(x, z); if (!p) return; this.drawing = { id: 'map', pts: [p] }; this.rebuildDraft(); } else if (this.mode === 'point') this.addPoint(this.mapPoint(x, z)); }
  mapMove(x, z) { if (this.mode === 'draw' && this.drawing?.id === 'map') { const p = this.mapPoint(x, z); const last = this.drawing.pts[this.drawing.pts.length - 1]; if (p.distanceTo(last) >= 0.1) { this.drawing.pts.push(p); this.rebuildDraft(); } } }
  async mapUp() { if (this.mode === 'draw' && this.drawing?.id === 'map') await this.finishDraw(); }
  // ---------------- 编辑已有轨道的控制点 ----------------
  _editHit(e) {
    const obj = objOf(); if (!obj?.path || !obj.path.valid) return null; const g = this.group.children.find((c) => c.userData.objId === obj.id); if (!g) return null;
    this._ray(e); const ms = g.children.filter((c) => c.userData.pathIdx != null); const hit = this.rc.intersectObjects(ms, false)[0]; return hit ? { obj, idx: hit.object.userData.pathIdx, point: hit.object.position.clone() } : null;
  }
  hoverEdit(e) { if (e.buttons) return; const now = performance.now(); if (now - (this._he || 0) < 50) return; this._he = now; const hit = this._editHit(e); const want = hit ? 'grab' : ''; if (this.vp.canvas.style.cursor !== want && (hit || this._cursorSet)) { this.vp.canvas.style.cursor = want; this._cursorSet = !!hit; } }
  tryEditDown(e) {
    const hit = this._editHit(e); if (!hit) return;
    if (e.altKey) { const P = hit.obj.path; if (P.pts.length > 2) { P.pts.splice(hit.idx, 1); P.invalidate(); App.tl.evaluate(S.time); markDirty(); bus.emit('paths'); } else toast('轨道至少需要 2 个点', 'info'); this._eat(e); return; }
    this.edit = { ...hit, id: e.pointerId, vertical: e.shiftKey && isCam(hit.obj) }; this.vp.orbit.enabled = false; try { this.vp.canvas.setPointerCapture(e.pointerId); } catch {} this.vp.canvas.style.cursor = 'grabbing'; this._eat(e);
  }
  editMove(e) {
    const ed = this.edit; const P = ed.obj.path; const cur = new THREE.Vector3().fromArray(P.pts[ed.idx]); let p;
    if (isCam(ed.obj)) p = ed.vertical ? this.verticalPoint(e, cur) : this.planePoint(e, cur.y, cur); else { this.target = ed.obj; p = this.surfacePoint(e); this.target = null; }
    if (!p) return; P.pts[ed.idx] = p.toArray(); P.invalidate(); App.tl.evaluate(S.time); this.rebuild(); ed.moved = true;
  }
  editUp(e) { const ed = this.edit; this.edit = null; try { this.vp.canvas.releasePointerCapture(e.pointerId); } catch {} this.vp.orbit.enabled = true; this.vp.canvas.style.cursor = ''; if (ed.moved) { markDirty(); bus.emit('paths'); App.tl.renderBody(); } }
  // ---------------- 可视化 ----------------
  _mat(color, width, opacity = 1) { const m = new LineMaterial({ color, linewidth: width, transparent: true, opacity, depthTest: false, depthWrite: false }); m.resolution.set(this.vp.size.w, this.vp.size.h); this.mats.push(m); return m; }
  _line(pts, color, width, opacity, closed = false) { const a = []; for (let i = 1; i < pts.length; i++) a.push(pts[i - 1].x, pts[i - 1].y, pts[i - 1].z, pts[i].x, pts[i].y, pts[i].z); if (!a.length) return null; const g = new LineSegmentsGeometry(); g.setPositions(a); const l = new LineSegments2(g, this._mat(color, width, opacity)); l.renderOrder = 30; return l; }
  _dot(p, color, r, opacity = 1) { const m = new THREE.Mesh(sphereGeo, new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, opacity })); m.position.copy(p); m.scale.setScalar(r); m.renderOrder = 31; return m; }
  _clear(g) { for (const c of [...g.children]) { g.remove(c); c.traverse((o) => { if (o.geometry && o.geometry !== sphereGeo && o.geometry !== coneGeo) o.geometry.dispose(); if (o.material) { const i = this.mats.indexOf(o.material); if (i >= 0) this.mats.splice(i, 1); o.material.dispose(); } }); } }
  _layer(o) { o.traverse((c) => c.layers.set(LAYER)); return o; }
  rebuild() {
    this._clear(this.group); const vp = this.vp; if (!vp) return; const selObj = objOf();
    for (const obj of [...vp.characters.values(), ...vp.cameras.values()]) {
      const P = obj.path; if (!P || !P.valid || (obj.visible === false)) continue; const cam = isCam(obj); const sel = obj === selObj; const col = new THREE.Color(obj.color); const lift = cam ? 0 : 0.035;
      const g = new THREE.Group(); g.userData.objId = obj.id; const pts = P.sample(0.2).map((p) => p.setY(p.y + lift));
      const ln = this._line(pts, col, sel ? 3.2 : 2, sel ? 1 : 0.6); if (ln) g.add(ln);
      // 起点圆点 + 终点箭头
      g.add(this._dot(pts[0], 0x52c41a, sel ? 0.09 : 0.065)); const end = pts[pts.length - 1]; const tg = P.tangentAtU(1, new THREE.Vector3());
      const cone = new THREE.Mesh(coneGeo, new THREE.MeshBasicMaterial({ color: col, depthTest: false, transparent: true, opacity: sel ? 1 : 0.7 })); cone.scale.setScalar(sel ? 0.08 : 0.06); cone.position.copy(end); cone.quaternion.setFromUnitVectors(UP, tg.lengthSq() > 1e-8 ? tg : UP); cone.renderOrder = 31; g.add(cone);
      if (sel) { // 控制点（可拖动；Alt+单击删除；摄像机 Shift+拖动 = 上下）
        P.pts.forEach((a, i) => { const m = this._dot(new THREE.Vector3(a[0], a[1] + lift, a[2]), 0xffffff, 0.07, 0.95); m.userData.pathIdx = i; g.add(m); });
        if (cam) { const drops = []; for (const a of P.pts) drops.push(new THREE.Vector3(a[0], a[1], a[2]), new THREE.Vector3(a[0], 0, a[2])); for (let i = 0; i < drops.length; i += 2) { const l = this._line([drops[i], drops[i + 1]], col, 1, 0.35); if (l) g.add(l); } }
      }
      this.group.add(this._layer(g));
    }
  }
  rebuildDraft() {
    this._clear(this.draftGroup); if (this.mode === 'off') return; const col = new THREE.Color(this.target?.color || '#36cfc9').offsetHSL(0, 0, 0.12); const lift = isCam(this.target) ? 0 : 0.04;
    const pts = (this.drawing ? this.drawing.pts : this.draft).map((p) => p.clone().setY(p.y + lift)); const g = new THREE.Group();
    if (pts.length >= 2) { const l = this._line(pts, col, 3.5, 1); if (l) g.add(l); }
    if (this.mode === 'point') { pts.forEach((p) => g.add(this._dot(p, 0xffffff, 0.08))); if (this.hoverPt && pts.length) { const l = this._line([pts[pts.length - 1], this.hoverPt.clone().setY(this.hoverPt.y + lift)], col, 1.6, 0.6); if (l) g.add(l); } if (this.hoverPt) g.add(this._dot(this.hoverPt.clone().setY(this.hoverPt.y + lift), col, 0.06, 0.8));
      if (isCam(this.target) && this.hoverPt) { const l = this._line([this.hoverPt, this.hoverPt.clone().setY(0)], col, 1, 0.4); if (l) g.add(l); } }
    this.draftGroup.add(this._layer(g));
  }
  // 小地图绘制用：返回所有轨道的俯视折线
  mapLines() { const out = []; const selObj = objOf(); for (const obj of [...this.vp.characters.values(), ...this.vp.cameras.values()]) { const P = obj.path; if (!P || !P.valid || obj.visible === false) continue; out.push({ color: obj.color, sel: obj === selObj, pts: P.sample(0.4).map((p) => [p.x, p.z]), ctrl: obj === selObj ? P.pts.map((p) => [p[0], p[2]]) : null }); }
    const d = this.drawing ? this.drawing.pts : this.draft; if (this.mode !== 'off' && d.length) out.push({ color: this.target?.color || '#36cfc9', draft: true, pts: d.map((p) => [p.x, p.z]) }); return out; }
}
