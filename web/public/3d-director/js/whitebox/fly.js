// 游戏式漫游：WASD / 方向键 移动，Q/E 升降，Shift 冲刺，按住越久越快（加速度），右键拖动环顾，右键+滚轮调速
import * as THREE from 'three';

const typing = (t) => t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
export class FlyController {
  constructor(vp) {
    this.vp = vp; this.keys = new Set(); this.vel = new THREE.Vector3(); this.enabled = true;
    this.mode = 'fly';         // fly 自由飞行 | walk 步行(锁定眼高)
    this.base = 3.5;           // 基础速度 m/s
    this.sprint = 3.2;         // Shift 倍率
    this.respond = 7;          // 速度趋近的响应(越大越灵敏)
    this.rampRate = 0.55; this.rampMax = 2.6; // 按住越久越快
    this.eye = 1.6; this.hold = 0; this.looking = false; this.lastSpeed = 0; this.hudUntil = 0;
    this.collide = null;       // (pos: Vector3, prev: Vector3) => void  可选碰撞
    this.listeners = {};
    const c = vp.canvas;
    this._kd = (e) => { if (!this.enabled || typing(e.target) || e.ctrlKey || e.metaKey || e.altKey) return; const k = this._code(e); if (k) { this.keys.add(k); if (e.code.startsWith('Arrow')) e.preventDefault(); } };
    this._ku = (e) => { const k = this._code(e); if (k) this.keys.delete(k); if (e.key === 'Shift') this.keys.delete('Shift'); };
    this._blur = () => this.keys.clear();
    window.addEventListener('keydown', this._kd); window.addEventListener('keyup', this._ku); window.addEventListener('blur', this._blur);
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('pointerdown', (e) => { if (e.button === 2 && this.enabled) { this.looking = true; c.setPointerCapture(e.pointerId); this._lx = e.clientX; this._ly = e.clientY; c.focus?.(); e.preventDefault(); } });
    c.addEventListener('pointermove', (e) => { if (!this.looking) return; const dx = e.clientX - this._lx, dy = e.clientY - this._ly; this._lx = e.clientX; this._ly = e.clientY; this.rotate(-dx * 0.0032, -dy * 0.0032); });
    const end = (e) => { if (this.looking && e.button === 2) { this.looking = false; try { c.releasePointerCapture(e.pointerId); } catch {} } };
    c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end);
    c.addEventListener('wheel', (e) => { if (!this.looking) return; e.preventDefault(); e.stopImmediatePropagation(); this.setBase(this.base * (e.deltaY < 0 ? 1.18 : 1 / 1.18)); }, { capture: true, passive: false });
  }
  _code(e) {
    const m = { KeyW: 'W', KeyS: 'S', KeyA: 'A', KeyD: 'D', KeyQ: 'Q', KeyE: 'E', ArrowUp: 'W', ArrowDown: 'S', ArrowLeft: 'A', ArrowRight: 'D', ShiftLeft: 'Shift', ShiftRight: 'Shift' };
    return m[e.code] || null;
  }
  on(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  emit(ev, ...a) { (this.listeners[ev] || []).forEach((f) => f(...a)); }
  setBase(v) { this.base = THREE.MathUtils.clamp(v, 0.3, 120); this.hudUntil = performance.now() + 1800; this.emit('speed', this.base); }
  setMode(m) { this.mode = m; if (m === 'walk') { const p = this.vp.camera.position; const d = p.y - this.eye; p.y = this.eye; this.vp.orbit.target.y -= d; } this.emit('mode', m); }
  rotate(yaw, pitch) {
    const cam = this.vp.camera, orb = this.vp.orbit; const tgt = orb.target; const off = tgt.clone().sub(cam.position); const L = Math.max(off.length(), 0.5);
    const e = new THREE.Euler().setFromQuaternion(cam.quaternion, 'YXZ'); e.y += yaw; e.x = THREE.MathUtils.clamp(e.x + pitch, -1.5, 1.5); e.z = 0;
    const q = new THREE.Quaternion().setFromEuler(e); const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
    tgt.copy(cam.position).addScaledVector(dir, L); cam.quaternion.copy(q); orb.update();
  }
  get active() { return this.keys.size > 0 && (this.keys.has('W') || this.keys.has('S') || this.keys.has('A') || this.keys.has('D') || this.keys.has('Q') || this.keys.has('E')); }
  update(dt) {
    if (!this.enabled) return; const cam = this.vp.camera, orb = this.vp.orbit; dt = Math.min(dt, 0.1);
    const k = this.keys; const iz = (k.has('W') ? 1 : 0) - (k.has('S') ? 1 : 0), ix = (k.has('D') ? 1 : 0) - (k.has('A') ? 1 : 0), iy = (k.has('E') ? 1 : 0) - (k.has('Q') ? 1 : 0);
    const moving = iz || ix || iy; this.hold = moving ? this.hold + dt : Math.max(0, this.hold - dt * 3);
    const ramp = Math.min(this.rampMax, 1 + this.hold * this.rampRate); const maxSpeed = this.base * (k.has('Shift') ? this.sprint : 1) * ramp;
    const f = new THREE.Vector3(); cam.getWorldDirection(f); const flat = this.mode === 'walk';
    if (flat) { f.y = 0; if (f.lengthSq() < 1e-6) f.set(0, 0, -1); f.normalize(); }
    const r = new THREE.Vector3().crossVectors(f, new THREE.Vector3(0, 1, 0)).normalize(); if (flat) { /* r 已水平 */ }
    const wish = new THREE.Vector3().addScaledVector(f, iz).addScaledVector(r, ix); if (!flat) wish.y += iy; if (wish.lengthSq() > 0) wish.normalize().multiplyScalar(maxSpeed);
    if (flat && iy) wish.y = iy * this.base * 0.6;
    this.vel.lerp(wish, 1 - Math.exp(-this.respond * dt));
    if (this.vel.lengthSq() < 1e-5 && !moving) { this.vel.set(0, 0, 0); this.lastSpeed = 0; return; }
    const prev = cam.position.clone(); const delta = this.vel.clone().multiplyScalar(dt);
    cam.position.add(delta);
    if (this.mode === 'walk') { cam.position.y = Math.max(0.3, cam.position.y); if (!iy) cam.position.y = prev.y; }
    if (this.collide) this.collide(cam.position, prev);
    const real = cam.position.clone().sub(prev); orb.target.add(real); this.lastSpeed = this.vel.length(); this.emit('moved');
  }
  hudText() { return `${this.mode === 'walk' ? '步行' : '飞行'} · 速度 ${this.base.toFixed(1)} m/s${this.keys.has('Shift') ? ' ×冲刺' : ''}${this.lastSpeed > 0.01 ? ' · 当前 ' + this.lastSpeed.toFixed(1) : ''}`; }
  showHud() { return this.looking || this.active || performance.now() < this.hudUntil || this.lastSpeed > 0.05; }
}
