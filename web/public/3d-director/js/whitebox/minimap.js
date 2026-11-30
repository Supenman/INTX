// 小地图：俯视图，实时显示每台摄像机的视场角（被墙体/物体遮挡裁剪）、人偶、当前视角；可拖动摄像机/人偶
import * as THREE from 'three';
import { S, bus, App, select, markDirty } from '../state.js';
import { h, icon, clamp, deg, rad, toast, uiPref, FloatPanel } from '../util.js';

const MM_DEF = [210, 180], MM_MIN = [150, 120], MM_MAX = [600, 540];   // 默认偏小，避免挡住编辑画面；可拖右上角或用 −/+ 调整，尺寸会记住
const e1 = new THREE.Euler(), q1 = new THREE.Quaternion();
const yawOf = (q) => e1.setFromQuaternion(q, 'YXZ').y;

export class Minimap {
  constructor(parent) {
    const sz = uiPref.get('minimap.size', MM_DEF); this.w = clamp(+sz[0] || MM_DEF[0], MM_MIN[0], MM_MAX[0]); this.h = clamp(+sz[1] || MM_DEF[1], MM_MIN[1], MM_MAX[1]);
    this.view = { cx: 0, cz: 0, k: 20 }; this.auto = true; this.drag = null; this.hover = null; this.hitList = [];
    this.canvas = h('canvas', {}); this.title = h('b', null, '小地图');
    const step = (f) => { this.setSize(this.w * f, this.h * f); this.save(); this.fp.keepIn(); };
    const hd = h('div', { class: 'hd' }, icon('map', 14), this.title,
        h('button', { class: 'icon-btn', title: '适应场景', onclick: () => { this.auto = true; this.fit(); } }, icon('maximize', 14)),
        h('button', { class: 'icon-btn', title: '缩小', onclick: () => step(0.8) }, icon('minus', 14)),
        h('button', { class: 'icon-btn', title: '放大', onclick: () => step(1.25) }, icon('plus', 14)),
        h('button', { class: 'icon-btn', title: '隐藏小地图', onclick: () => App.cmd('toggle-minimap') }, icon('x', 14)));
    this.el = h('div', { class: 'vp-corner minimap' }, hd, this.canvas);
    let g0 = null; this.fp = new FloatPanel(this.el, hd, { key: 'minimap', def: { h: 'left', v: 'bottom', x: 12, y: 12 }, onGrip: (dx, dy, start) => { if (start) g0 = [this.w, this.h]; else this.setSize(g0[0] + dx, g0[1] + dy); }, onGripEnd: () => this.save() });
    parent.append(this.el); this.ctx = this.canvas.getContext('2d'); this.resize(); this.fp.mount();
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => this.down(e)); c.addEventListener('pointermove', (e) => this.move(e)); c.addEventListener('pointerup', (e) => this.up(e));
    c.addEventListener('wheel', (e) => { e.preventDefault(); const p = this.pt(e); const w0 = this.toWorld(p.x, p.y); const f = e.deltaY < 0 ? 1.18 : 1 / 1.18; this.view.k = clamp(this.view.k * f, 1.5, 400); const w1 = this.toWorld(p.x, p.y); this.view.cx += w0.x - w1.x; this.view.cz += w0.z - w1.z; this.auto = false; }, { passive: false });
    c.addEventListener('dblclick', (e) => { const p = this.pt(e); if (this.hitAt(p)) return; const w = this.toWorld(p.x, p.y); this.teleport(w.x, w.z); });
    c.addEventListener('contextmenu', (e) => { e.preventDefault(); const p = this.pt(e); const w = this.toWorld(p.x, p.y); App.tl.menuAt(e, [
      ['在此放置摄像机', () => this.placeCamera(w.x, w.z)], ['在此放置人偶', () => this.placeChar(w.x, w.z)], ['跳到这里（视角移动）', () => this.teleport(w.x, w.z)]]); });
    bus.on('scene-changed', () => { if (this.auto) this.fit(); }); bus.on('whitebox', () => { this.auto = true; this.fit(); }); bus.on('frame', () => this.draw());
    setTimeout(() => this.fit(), 50);
  }
  get vp() { return App.vp; }
  setVisible(v) { this.el.style.display = v ? '' : 'none'; if (v) requestAnimationFrame(() => this.fp?.keepIn()); }
  setSize(w, hh) { this.w = Math.round(clamp(w, MM_MIN[0], MM_MAX[0])); this.h = Math.round(clamp(hh, MM_MIN[1], MM_MAX[1])); this.resize(); }
  save() { uiPref.set('minimap.size', [this.w, this.h]); }
  resize() { const w = this.w, hh = this.h; const dpr = Math.min(2, window.devicePixelRatio || 1); this.W = w; this.H = hh; this.canvas.width = w * dpr; this.canvas.height = hh * dpr; this.canvas.style.width = w + 'px'; this.canvas.style.height = hh + 'px'; this.dpr = dpr; this.el.style.width = w + 'px'; if (this.auto) this.fit(); }
  // ---------- 坐标 ----------
  toScreen(x, z) { return { x: this.W / 2 + (x - this.view.cx) * this.view.k, y: this.H / 2 + (z - this.view.cz) * this.view.k }; }
  toWorld(sx, sy) { return { x: (sx - this.W / 2) / this.view.k + this.view.cx, z: (sy - this.H / 2) / this.view.k + this.view.cz }; }
  pt(e) { const r = this.canvas.getBoundingClientRect(); return { x: (e.clientX - r.left) * (this.W / r.width), y: (e.clientY - r.top) * (this.H / r.height) }; }
  fit() {
    const vp = this.vp; if (!vp) return; const b = new THREE.Box3(); let any = false; const add = (x, z) => { b.expandByPoint(new THREE.Vector3(x, 0, z)); any = true; };
    if (vp.wb) for (const p of vp.wb.prims.values()) { const d = p.data; if (d.kind === 'floor' || d.kind === 'ceiling') continue; const bb = new THREE.Box3().setFromObject(p.mesh); add(bb.min.x, bb.min.z); add(bb.max.x, bb.max.z); }
    for (const r of vp.cameras.values()) add(r.group.position.x, r.group.position.z); for (const c of vp.characters.values()) add(c.group.position.x, c.group.position.z); add(vp.camera.position.x, vp.camera.position.z);
    if (!any) b.set(new THREE.Vector3(-6, 0, -6), new THREE.Vector3(6, 0, 6));
    const s = b.getSize(new THREE.Vector3()); const c = b.getCenter(new THREE.Vector3()); const span = Math.max(s.x / (this.W - 40), s.z / (this.H - 40), 0.05);
    this.view = { cx: c.x, cz: c.z, k: clamp(1 / span, 2, 120) };
  }
  // ---------- 遮挡 ----------
  occluders(y) {
    const out = { segs: [], circles: [] }; const wb = this.vp.wb; if (!wb) return out;
    for (const p of wb.prims.values()) { const d = p.data; if (d.kind === 'floor' || d.kind === 'ceiling' || d.sub === 'ceiling') continue;
      if (d.type === 'cyl') { if (y < d.c[1] - d.h / 2 || y > d.c[1] + d.h / 2) continue; out.circles.push([d.c[0], d.c[2], d.r]); continue; }
      if (d.type === 'piece') { const [lo, hi] = wb.yRange(d); if (y < lo || y > hi) continue; for (const P of wb.footprint(d)) for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; out.segs.push([a[0], a[1], b[0], b[1]]); } continue; }
      if (y < d.c[1] - d.s[1] / 2 || y > d.c[1] + d.s[1] / 2) continue; const c = Math.cos(d.ry || 0), s = Math.sin(d.ry || 0), hx = d.s[0] / 2, hz = d.s[2] / 2;
      const P = [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]].map(([lx, lz]) => [d.c[0] + lx * c + lz * s, d.c[2] - lx * s + lz * c]);
      for (let i = 0; i < 4; i++) out.segs.push([P[i][0], P[i][1], P[(i + 1) % 4][0], P[(i + 1) % 4][1]]); }
    return out;
  }
  castRay(ox, oz, dx, dz, maxT, occ) {
    let best = maxT;
    for (const s of occ.segs) { const sx = s[2] - s[0], sz = s[3] - s[1]; const den = dx * sz - dz * sx; if (Math.abs(den) < 1e-9) continue; const t = ((s[0] - ox) * sz - (s[1] - oz) * sx) / den, u = ((s[0] - ox) * dz - (s[1] - oz) * dx) / den; if (t > 1e-4 && t < best && u >= 0 && u <= 1) best = t; }
    for (const c of occ.circles) { const fx = ox - c[0], fz = oz - c[1]; const b = fx * dx + fz * dz, cc = fx * fx + fz * fz - c[2] * c[2]; const disc = b * b - cc; if (disc < 0) continue; const t = -b - Math.sqrt(disc); if (t > 1e-4 && t < best) best = t; }
    return best;
  }
  // ---------- 绘制 ----------
  draw() {
    if (this.el.style.display === 'none') return; const vp = this.vp, ctx = this.ctx; if (!vp) return; const k = this.view.k, W = this.W, H = this.H;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); ctx.fillStyle = '#10141b'; ctx.fillRect(0, 0, W, H);
    // 网格
    const step = k > 40 ? 1 : k > 8 ? 5 : 20; ctx.lineWidth = 1; const a = this.toWorld(0, 0), b = this.toWorld(W, H);
    for (let x = Math.ceil(a.x / step) * step; x <= b.x; x += step) { const sx = Math.round(this.toScreen(x, 0).x) + 0.5; ctx.strokeStyle = Math.abs(x) < 1e-6 ? '#3b4a63' : '#1b2330'; ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(sx, H); ctx.stroke(); }
    for (let z = Math.ceil(a.z / step) * step; z <= b.z; z += step) { const sy = Math.round(this.toScreen(0, z).y) + 0.5; ctx.strokeStyle = Math.abs(z) < 1e-6 ? '#3b4a63' : '#1b2330'; ctx.beginPath(); ctx.moveTo(0, sy); ctx.lineTo(W, sy); ctx.stroke(); }
    // 白模体块（俯视轮廓）
    if (vp.wb) { for (const kind of ['floor', 'object', 'wall']) for (const p of vp.wb.prims.values()) { const d = p.data; if (d.sub === 'ceiling') continue; if (d.kind !== kind && !(kind === 'object' && d.kind !== 'floor' && d.kind !== 'wall' && d.kind !== 'ceiling')) continue; this.drawPrim(ctx, d, S.sel.kind === 'wb' && S.sel.id === d.id); } }
    // 运动轨道（人物 / 摄像机）
    if (App.pathEd) for (const L of App.pathEd.mapLines()) { if (L.pts.length < 2 && !L.draft) continue; ctx.save(); ctx.strokeStyle = L.color; ctx.globalAlpha = L.draft ? 1 : L.sel ? 0.95 : 0.55; ctx.lineWidth = L.sel || L.draft ? 2.4 : 1.6; if (L.draft) ctx.setLineDash([5, 3]);
      ctx.beginPath(); L.pts.forEach(([x, z], i) => { const q = this.toScreen(x, z); i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y); }); ctx.stroke(); ctx.setLineDash([]);
      if (L.pts.length) { const a = this.toScreen(...L.pts[0]); ctx.fillStyle = '#52c41a'; ctx.beginPath(); ctx.arc(a.x, a.y, 3.2, 0, 6.283); ctx.fill(); }
      if (L.ctrl) { ctx.fillStyle = '#fff'; for (const [x, z] of L.ctrl) { const q = this.toScreen(x, z); ctx.beginPath(); ctx.arc(q.x, q.y, 2.4, 0, 6.283); ctx.fill(); } } ctx.restore(); }
    // 摄像机视场角
    const rigs = [...vp.cameras.values()].filter((r) => r.visible); const eye = new THREE.Vector3();
    for (const r of rigs) this.drawWedge(ctx, r.group.position, r.group.quaternion, r.fov, r.aspect, r.color, r.id === S.activeCam, r.id === S.sel.id);
    this.drawWedge(ctx, vp.camera.position, vp.camera.quaternion, vp.camera.fov, vp.camera.aspect, '#ffffff', false, false, true);
    // 人偶
    for (const c of vp.characters.values()) { if (!c.group.visible) continue; const p = this.toScreen(c.group.position.x, c.group.position.z); const sel = S.sel.kind === 'character' && S.sel.id === c.id; const fy = c.group.rotation.y;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(-fy + Math.PI); ctx.fillStyle = c.color; ctx.strokeStyle = sel ? '#fff' : 'rgba(0,0,0,.6)'; ctx.lineWidth = sel ? 2 : 1.2; ctx.beginPath(); ctx.arc(0, 0, 6, 0, 6.283); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, -11); ctx.lineTo(4.5, -4); ctx.lineTo(-4.5, -4); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore(); }
    // 摄像机图标
    this.hitList = [];
    for (const c of vp.characters.values()) if (c.group.visible) { const p = this.toScreen(c.group.position.x, c.group.position.z); this.hitList.push({ kind: 'character', id: c.id, x: p.x, y: p.y, r: 10 }); }
    for (const r of rigs) { const p = this.toScreen(r.group.position.x, r.group.position.z); const yaw = yawOf(r.group.quaternion); const sel = r.id === S.sel.id, act = r.id === S.activeCam;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(-yaw); ctx.fillStyle = r.color; ctx.strokeStyle = sel ? '#fff' : '#0b0e13'; ctx.lineWidth = sel ? 2.2 : 1.4; ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(7, 5); ctx.lineTo(-7, 5); ctx.closePath(); ctx.fill(); ctx.stroke(); if (act) { ctx.beginPath(); ctx.arc(0, 0, 11.5, 0, 6.283); ctx.strokeStyle = r.color; ctx.lineWidth = 1.4; ctx.stroke(); } ctx.restore();
      this.hitList.push({ kind: 'camera', id: r.id, x: p.x, y: p.y, r: 11 });
      if (sel) { const hp = { x: p.x - Math.sin(yaw) * 30, y: p.y - Math.cos(yaw) * 30 }; ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(hp.x, hp.y); ctx.stroke(); ctx.setLineDash([]); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(hp.x, hp.y, 4.5, 0, 6.283); ctx.fill(); this.hitList.unshift({ kind: 'cam-rot', id: r.id, x: hp.x, y: hp.y, r: 9, cx: p.x, cy: p.y }); }
      ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.font = '11px sans-serif'; ctx.textAlign = 'left'; ctx.fillText(r.name, p.x + 11, p.y - 8); }
    // 当前视角（飞行相机）
    { const pc = vp.camera.position; const p = this.toScreen(pc.x, pc.z); const yaw = yawOf(vp.camera.quaternion);
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(-yaw); ctx.fillStyle = "#fff"; ctx.strokeStyle = '#0b0e13'; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(6, 6); ctx.lineTo(0, 3); ctx.lineTo(-6, 6); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
      this.hitList.push({ kind: 'viewer', x: p.x, y: p.y, r: 10 }); const hp = { x: p.x - Math.sin(yaw) * 26, y: p.y - Math.cos(yaw) * 26 };
      if (this.drag?.kind === 'viewer-rot' || this.hover === 'viewer') { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(hp.x, hp.y, 4, 0, 6.283); ctx.fill(); } this.hitList.unshift({ kind: 'viewer-rot', x: hp.x, y: hp.y, r: 8, cx: p.x, cy: p.y }); }
    // 比例尺 + 提示
    const bar = [1, 2, 5, 10, 20, 50, 100].find((m) => m * k > 40) || 100; ctx.strokeStyle = '#8b95a7'; ctx.fillStyle = '#8b95a7'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(10, H - 12); ctx.lineTo(10 + bar * k, H - 12); ctx.stroke(); ctx.font = '11px sans-serif'; ctx.textAlign = 'left'; ctx.fillText(bar + ' m', 14 + bar * k, H - 8);
    ctx.textAlign = 'right'; ctx.fillStyle = 'rgba(139,149,167,.8)'; ctx.fillText('↑ −Z', W - 8, 14);
  }
  drawPrim(ctx, d, sel) {
    const c = this.toScreen(d.c[0], d.c[2]); const k = this.view.k; const fill = d.kind === 'floor' ? 'rgba(70,82,104,.28)' : d.kind === 'wall' ? '#6a7690' : '#a4adbf';
    ctx.fillStyle = fill; ctx.strokeStyle = sel ? '#4da3ff' : d.kind === 'floor' ? 'rgba(120,135,160,.5)' : '#0f131a'; ctx.lineWidth = sel ? 2 : 1;
    if (d.type === 'cyl') { ctx.beginPath(); ctx.arc(c.x, c.y, Math.max(1.5, d.r * k), 0, 6.283); ctx.fill(); ctx.stroke(); return; }
    if (d.type === 'piece') { for (const P of this.vp.wb.footprint(d)) { if (P.length < 3) continue; ctx.beginPath(); P.forEach(([x, z], i) => { const p = this.toScreen(x, z); i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y); }); ctx.closePath(); ctx.fill(); ctx.stroke(); } return; }
    const co = Math.cos(d.ry || 0), si = Math.sin(d.ry || 0), hx = d.s[0] / 2, hz = d.s[2] / 2; ctx.beginPath();
    [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]].forEach(([lx, lz], i) => { const wx = d.c[0] + lx * co + lz * si, wz = d.c[2] - lx * si + lz * co; const p = this.toScreen(wx, wz); i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y); }); ctx.closePath(); ctx.fill(); ctx.stroke();
  }
  drawWedge(ctx, pos, quat, fovV, aspect, color, active, selected, viewer = false) {
    const hf = 2 * Math.atan(Math.tan(rad(fovV) / 2) * aspect); const yaw = yawOf(quat); const R = clamp((this.vp.wb ? (App.wbc?.extent || 8) * 1.4 : 12), 6, 80); const occ = this.occluders(pos.y);
    const N = 56; const pts = []; for (let i = 0; i <= N; i++) { const a = yaw + hf / 2 - hf * i / N; const dx = -Math.sin(a), dz = -Math.cos(a); const t = this.castRay(pos.x, pos.z, dx, dz, R, occ); pts.push(this.toScreen(pos.x + dx * t, pos.z + dz * t)); }
    const o = this.toScreen(pos.x, pos.z); ctx.beginPath(); ctx.moveTo(o.x, o.y); for (const p of pts) ctx.lineTo(p.x, p.y); ctx.closePath();
    ctx.save(); ctx.globalAlpha = viewer ? 0.10 : active ? 0.34 : selected ? 0.3 : 0.2; ctx.fillStyle = color; ctx.fill(); ctx.restore();
    ctx.strokeStyle = color; ctx.globalAlpha = viewer ? 0.45 : 0.95; ctx.lineWidth = active || selected ? 1.6 : 1; ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y); ctx.lineTo(o.x, o.y); ctx.lineTo(pts[N].x, pts[N].y); ctx.stroke(); ctx.globalAlpha = 1;
  }
  // ---------- 交互 ----------
  hitAt(p) { let best = null, bd = 1e9; for (const it of this.hitList) { const d = Math.hypot(it.x - p.x, it.y - p.y); if (d <= it.r && d < bd) { best = it; bd = d; } } return best; }
  down(e) {
    if (e.button !== 0) return; const p = this.pt(e); const hit = this.hitAt(p); this.canvas.setPointerCapture(e.pointerId); const w = this.toWorld(p.x, p.y);
    if (App.pathEd?.active) { this.drag = { kind: 'path' }; App.pathEd.mapDown(w.x, w.z); return; }   // 轨道绘制：俯视图上直接画
    if (hit?.kind === 'camera') { select('camera', hit.id); const r = this.vp.cameras.get(hit.id); this.drag = { kind: 'camera', id: hit.id, ox: r.group.position.x - w.x, oz: r.group.position.z - w.z, moved: false }; }
    else if (hit?.kind === 'cam-rot') this.drag = { kind: 'cam-rot', id: hit.id, cx: hit.cx, cy: hit.cy };
    else if (hit?.kind === 'character') { select('character', hit.id); const c = this.vp.characters.get(hit.id); this.drag = { kind: 'character', id: hit.id, ox: c.group.position.x - w.x, oz: c.group.position.z - w.z, moved: false }; }
    else if (hit?.kind === 'viewer') this.drag = { kind: 'viewer', ox: this.vp.camera.position.x - w.x, oz: this.vp.camera.position.z - w.z };
    else if (hit?.kind === 'viewer-rot') this.drag = { kind: 'viewer-rot', cx: hit.cx, cy: hit.cy, last: Math.atan2(p.x - hit.cx, p.y - hit.cy) };
    else this.drag = { kind: 'pan', sx: p.x, sy: p.y, cx: this.view.cx, cz: this.view.cz };
  }
  move(e) {
    const p = this.pt(e); const d = this.drag; const w = this.toWorld(p.x, p.y);
    if (!d) { const hit = this.hitAt(p); this.hover = hit?.kind || null; this.canvas.style.cursor = hit ? (hit.kind.endsWith('rot') ? 'grab' : 'move') : 'crosshair'; return; }
    const vp = this.vp;
    if (d.kind === 'path') { App.pathEd?.mapMove(w.x, w.z); return; }
    if (d.kind === 'pan') { this.view.cx = d.cx - (p.x - d.sx) / this.view.k; this.view.cz = d.cz - (p.y - d.sy) / this.view.k; this.auto = false; }
    else if (d.kind === 'camera') { const r = vp.cameras.get(d.id); if (!r) return; r.group.position.x = w.x + d.ox; r.group.position.z = w.z + d.oz; d.moved = true; bus.emit('object-change', S.sel); }
    else if (d.kind === 'character') { const c = vp.characters.get(d.id); if (!c) return; c.group.position.x = w.x + d.ox; c.group.position.z = w.z + d.oz; d.moved = true; bus.emit('object-change', S.sel); }
    else if (d.kind === 'cam-rot') { const r = vp.cameras.get(d.id); if (!r) return; const vx = p.x - d.cx, vz = p.y - d.cy; if (Math.hypot(vx, vz) < 4) return; const yaw = Math.atan2(-vx, -vz); const eu = new THREE.Euler().setFromQuaternion(r.group.quaternion, 'YXZ'); eu.y = yaw; r.group.quaternion.setFromEuler(eu); d.moved = true; bus.emit('object-change', S.sel); }
    else if (d.kind === 'viewer') { const dx = w.x + d.ox - vp.camera.position.x, dz = w.z + d.oz - vp.camera.position.z; vp.camera.position.x += dx; vp.camera.position.z += dz; vp.orbit.target.x += dx; vp.orbit.target.z += dz; vp.orbit.update(); }
    else if (d.kind === 'viewer-rot') { const a = Math.atan2(p.x - d.cx, p.y - d.cy); let da = a - d.last; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI; d.last = a; vp.fly.rotate(da, 0); }
  }
  up(e) {
    const d = this.drag; this.drag = null; try { this.canvas.releasePointerCapture(e.pointerId); } catch {}
    if (d?.kind === 'path') { App.pathEd?.mapUp(); return; }
    if (d && d.moved) { bus.emit('transform-end', S.sel); markDirty(); }
  }
  // ---------- 动作 ----------
  teleport(x, z) { const vp = this.vp; const dx = x - vp.camera.position.x, dz = z - vp.camera.position.z; vp.camera.position.x += dx; vp.camera.position.z += dz; if (vp.fly.mode === 'walk') vp.camera.position.y = vp.fly.eye; vp.orbit.target.x += dx; vp.orbit.target.z += dz; vp.orbit.update(); }
  placeCamera(x, z) { const vp = this.vp; const rig = vp.addCamera({ fov: 40 }); rig.group.position.set(x, Math.max(1.2, vp.fly.eye), z); const eu = new THREE.Euler().setFromQuaternion(vp.camera.quaternion, 'YXZ'); eu.x = rad(-4); eu.z = 0; rig.group.quaternion.setFromEuler(eu); select('camera', rig.id); toast(`已在小地图位置放置 ${rig.name}`, 'ok', 1400); }
  placeChar(x, z) { const vp = this.vp; const ch = vp.addCharacter({ pos: [x, 0, z] }); ch.group.rotation.y = Math.atan2(vp.camera.position.x - x, vp.camera.position.z - z); App.cmd('init-character', ch); select('character', ch.id); }
}
