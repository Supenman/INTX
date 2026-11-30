// 机位小窗：实时预览所选（或当前）摄像机的取景
import { S, bus, App } from './state.js';
import { h, icon, clamp, uiPref, FloatPanel } from './util.js';
import { translate as tr } from './i18n.mjs';

const PIP_DEF = 230, PIP_MIN = 160, PIP_MAX = 720;   // 宽度（高度随机位画幅比例）；默认偏小，可拖左上角或用 −/+ 调整，尺寸会记住
export class Pip {
  constructor(parent) {
    this.mode = 'auto'; this.lastAspect = 0; this.w = clamp(+uiPref.get('pip.width', PIP_DEF) || PIP_DEF, PIP_MIN, PIP_MAX);
    this.title = h('b', null, '机位预览'); this.sel = h('select', { class: 'select', title: '选择预览的摄像机', onchange: () => { this.mode = this.sel.value; } });
    this.view = h('div', { class: 'pip-view' });
    const step = (f) => { this.setWidth(this.w * f); this.save(); this.fp.keepIn(); };
    const hd = h('div', { class: 'hd' }, icon('video', 14), this.title, this.sel,
      h('button', { class: 'icon-btn', title: '缩小', onclick: () => step(0.8) }, icon('minus', 14)),
      h('button', { class: 'icon-btn', title: '放大', onclick: () => step(1.25) }, icon('plus', 14)),
      h('button', { class: 'icon-btn', title: '隐藏预览', onclick: () => App.cmd('toggle-pip') }, icon('x', 14)));
    this.el = h('div', { class: 'vp-corner pip' }, hd, this.view);
    let w0 = 0; this.fp = new FloatPanel(this.el, hd, { key: 'pip', def: { h: 'right', v: 'bottom', x: 12, y: 12 }, onGrip: (dx, dy, start) => { if (start) { w0 = this.w; return; } const a = this.lastAspect || 16 / 9; this.setWidth(w0 + Math.max(dx, dy * a)); }, onGripEnd: () => this.save() });
    this.setWidth(this.w); parent.append(this.el); this.fp.mount();
    App.vp.setPip(this.el, () => this.rig());
    bus.on('scene-changed', () => this.fillSelect()); bus.on('frame', () => this.update()); this.fillSelect();
  }
  setWidth(w) { this.w = Math.round(clamp(w, PIP_MIN, PIP_MAX)); this.el.style.width = this.w + 'px'; this.el.classList.toggle('compact', this.w < 250); }
  save() { uiPref.set('pip.width', this.w); }
  rig() { const vp = App.vp; if (this.mode !== 'auto') return vp.cameras.get(this.mode) || vp.getActiveRig(); if (S.sel.kind === 'camera' && vp.cameras.get(S.sel.id)) return vp.cameras.get(S.sel.id); return vp.getActiveRig(); }
  fillSelect() { const vp = App.vp; const cur = this.mode; this.sel.replaceChildren(h('option', { value: 'auto' }, '自动'), ...[...vp.cameras.values()].map((r) => h('option', { value: r.id }, r.name))); if (cur !== 'auto' && !vp.cameras.has(cur)) this.mode = 'auto'; this.sel.value = this.mode; }
  update() {
    const show = S.pip && S.view !== 'camera' && App.vp.cameras.size > 0; const d = show ? '' : 'none'; if (this.el.style.display !== d) { this.el.style.display = d; if (show) requestAnimationFrame(() => this.fp.keepIn()); } if (!show) return;
    const r = this.rig(); if (!r) return; if (r.aspect !== this.lastAspect) { this.lastAspect = r.aspect; this.view.style.aspectRatio = String(r.aspect); requestAnimationFrame(() => this.fp.keepIn()); }
    const t = (r.id === S.activeCam ? '● ' : '') + tr(r.name); if (this.title.textContent !== t) this.title.textContent = t;
  }
}
