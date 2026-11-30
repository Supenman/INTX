// 通用工具：DOM 构建、图标、事件、弹窗、数值输入
export const $ = (sel, el = document) => el.querySelector(sel);
export const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
let _uid = 0;
export const uid = (p = 'id') => p + '_' + Date.now().toString(36) + (++_uid).toString(36) + Math.random().toString(36).slice(2, 5);
export const deg = (r) => r * 180 / Math.PI;
export const rad = (d) => d * Math.PI / 180;
export const round = (v, n = 3) => { const k = 10 ** n; return Math.round(v * k) / k; };

export function h(tag, attrs, ...children) {
  const el = tag.startsWith('svg:') ? document.createElementNS('http://www.w3.org/2000/svg', tag.slice(4)) : document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = !!v;
    else if (k === 'disabled') el.disabled = !!v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) { if (c == null || c === false) continue; el.append(c.nodeType ? c : document.createTextNode(String(c))); }
  return el;
}

const ICONS = {
  move: 'M5 9l-3 3 3 3M9 5l3-3 3 3M15 19l-3 3-3-3M19 9l3 3-3 3M2 12h20M12 2v20',
  rotate: 'M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5',
  scale: 'M21 3l-7 7M3 21l7-7M16 3h5v5M8 21H3v-5',
  userPlus: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM19 8v6M22 11h-6',
  user: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  video: 'M23 7l-7 5 7 5V7zM1 5h15v14H1z',
  box: 'M21 16V8l-9-5-9 5v8l9 5 9-5zM3.3 7L12 12l8.7-5M12 22V12',
  camera: 'M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  grid: 'M3 3h18v18H3zM3 9h18M3 15h18M9 3v18M15 3v18',
  maximize: 'M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3',
  map: 'M1 6v16l7-4 8 4 7-4V2l-7 4-8-4-7 4zM8 2v16M16 6v16',
  compass: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM16.2 7.8l-2.1 6.3-6.3 2.1 2.1-6.3z',
  footprints: 'M4 16v-2.4C4 11.5 5 10 6.5 10 8 10 9 11.5 9 13.6V16a2 2 0 0 1-4 0zM15 11V8.6C15 6.5 16 5 17.5 5S20 6.5 20 8.6V11a2 2 0 0 1-5 0zM4 20h5M15 15h5',
  play: 'M6 3l14 9-14 9V3z',
  pause: 'M6 4h4v16H6zM14 4h4v16h-4z',
  stop: 'M5 5h14v14H5z',
  download: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3',
  upload: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12',
  trash: 'M3 6h18M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2',
  scissors: 'M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM20 4L8.1 15.9M14.5 14.5L20 20M8.1 8.1L12 12',
  save: 'M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2zM17 21v-8H7v8M7 3v5h8',
  eye: 'M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  eyeOff: 'M17.9 17.9A10.1 10.1 0 0 1 12 20c-7 0-11-8-11-8a18.5 18.5 0 0 1 5.1-5.9M9.9 4.2A9.1 9.1 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.2 3.2M14.1 14.1a3 3 0 1 1-4.2-4.2M1 1l22 22',
  lock: 'M19 11H5a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2zM7 11V7a5 5 0 0 1 10 0v4',
  unlock: 'M19 11H5a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2zM7 11V7a5 5 0 0 1 9.9-1',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  x: 'M18 6L6 18M6 6l12 12',
  image: 'M21 19V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2zM8.5 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM21 15l-5-5L5 21',
  layers: 'M12 2l10 5-10 5L2 7l10-5zM2 17l10 5 10-5M2 12l10 5 10-5',
  folder: 'M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z',
  chevDown: 'M6 9l6 6 6-6',
  chevRight: 'M9 6l6 6-6 6',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3',
  hand: 'M18 11V6a2 2 0 0 0-4 0M14 10V4a2 2 0 0 0-4 0v2M10 10.5V6a2 2 0 0 0-4 0v8M18 8a2 2 0 0 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.9-5.9-2.4L3.4 16a2 2 0 0 1 3.2-2.4L8 15',
  activity: 'M22 12h-4l-3 9L9 3l-3 9H2',
  sliders: 'M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 0 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 0 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 0 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 0 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  target: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 18a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  copy: 'M20 9h-9a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-9a2 2 0 0 0-2-2zM5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1',
  undo: 'M3 7v6h6M3 13a9 9 0 1 0 3-7.7L3 8',
  redo: 'M21 7v6h-6M21 13a9 9 0 1 1-3-7.7L21 8',
  wand: 'M15 4V2M15 16v-2M8 9h2M20 9h2M17.8 11.8L19 13M17.8 6.2L19 5M12.2 6.2L11 5M3 21l9-9M12.2 11.8L11 13',
  film: 'M2 2h20v20H2zM7 2v20M17 2v20M2 12h20M2 7h5M2 17h5M17 17h5M17 7h5',
  home: 'M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM9 22V12h6v10',
  info: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 16v-4M12 8h.01',
  crosshair: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM22 12h-4M6 12H2M12 6V2M12 22v-4',
  mapPin: 'M21 10c0 7-9 13-9 13S3 17 3 10a9 9 0 0 1 18 0zM12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  cylinder: 'M12 8c4.4 0 8-1.3 8-3s-3.6-3-8-3-8 1.3-8 3 3.6 3 8 3zM4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5',
  sphere: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20',
  diamond: 'M12 2l10 10-10 10L2 12z',
  pathDraw: 'M3 19c2.5 0 3-4 6-4s3.5 3 6.5 3S19 9 21 5M3 19h.01',
  pathPoint: 'M5 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM19 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM6.4 16.6l4.2-5.2M13.8 9.3l3.4-2.6',
  route: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  crowd: 'M9 7a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM17 9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM3 21v-2a5 5 0 0 1 10 0v2M14 21v-1.5a4 4 0 0 1 7 0V21',
  building: 'M3 21h18M5 21V7l7-4 7 4v14M9 9h.01M15 9h.01M9 13h.01M15 13h.01M10 21v-4h4v4',
  check: 'M20 6L9 17l-5-5',
  refresh: 'M21 12a9 9 0 1 1-2.64-6.36M21 3v6h-6',
  shot: 'M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M12 8a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
};
export function icon(name, size = 16, cls = '') {
  const d = ICONS[name] || ICONS.info;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('width', size); svg.setAttribute('height', size);
  svg.setAttribute('fill', name === 'diamond' ? 'currentColor' : 'none'); svg.setAttribute('stroke', 'currentColor'); svg.setAttribute('stroke-width', '2'); svg.setAttribute('stroke-linecap', 'round'); svg.setAttribute('stroke-linejoin', 'round');
  if (cls) svg.setAttribute('class', cls);
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', d); svg.appendChild(p);
  return svg;
}

export class Emitter {
  constructor() { this._l = {}; }
  on(ev, fn) { (this._l[ev] ||= new Set()).add(fn); return () => this.off(ev, fn); }
  off(ev, fn) { this._l[ev] && this._l[ev].delete(fn); }
  emit(ev, ...a) { if (this._l[ev]) for (const f of [...this._l[ev]]) { try { f(...a); } catch (e) { console.error('[bus]', ev, e); } } }
}

export function debounce(fn, ms = 200) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

let toastBox;
export function toast(msg, type = 'info', ms = 2600) {
  if (!toastBox) { toastBox = h('div', { class: 'toasts' }); document.body.append(toastBox); }
  const t = h('div', { class: 'toast ' + type }, msg); toastBox.append(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, ms);
  return t;
}

// 通用弹窗：返回 {close, el, body}
export function modal({ title, width = 520, body, buttons = [], onClose, cls = '' }) {
  const bd = h('div', { class: 'modal-body' }); if (body) bd.append(...[].concat(body));
  const foot = h('div', { class: 'modal-foot' });
  const box = h('div', { class: 'modal ' + cls, style: { width: width + 'px' } },
    h('div', { class: 'modal-head' }, h('span', null, title || ''), h('button', { class: 'icon-btn', onclick: () => api.close() }, icon('x', 16))), bd, buttons.length ? foot : null);
  const mask = h('div', { class: 'modal-mask' }, box);
  const api = { el: box, body: bd, close() { mask.remove(); document.removeEventListener('keydown', esc, true); onClose && onClose(); } };
  const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); api.close(); } };
  document.addEventListener('keydown', esc, true);
  for (const b of buttons) foot.append(h('button', { class: 'btn ' + (b.primary ? 'primary' : b.danger ? 'danger' : ''), onclick: async () => { const r = b.onClick ? await b.onClick(api) : undefined; if (r !== false && !b.keep) api.close(); } }, b.label));
  document.body.append(mask); return api;
}
export function confirmBox(msg, { title = '确认', ok = '确定', danger = false } = {}) {
  return new Promise(res => { let done = false; const fin = (v) => { if (!done) { done = true; res(v); } };
    modal({ title, width: 420, body: h('div', { style: { lineHeight: 1.7 } }, msg), onClose: () => fin(false), buttons: [{ label: '取消', onClick: () => fin(false) }, { label: ok, primary: !danger, danger, onClick: () => fin(true) }] }); });
}
export function promptBox(label, value = '', { title = '输入', placeholder = '' } = {}) {
  return new Promise(res => { let done = false; const fin = (v) => { if (!done) { done = true; res(v); } };
    const inp = h('input', { class: 'input', value, placeholder, style: { width: '100%' } });
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { fin(inp.value.trim()); m.close(); } });
    const m = modal({ title, width: 420, body: [h('div', { class: 'lbl' }, label), inp], onClose: () => fin(null), buttons: [{ label: '取消', onClick: () => fin(null) }, { label: '确定', primary: true, onClick: () => fin(inp.value.trim()) }] });
    setTimeout(() => { inp.focus(); inp.select(); }, 30); });
}

// 带标签的数值输入（拖动标签可调值）
export function numField(label, value, { step = 0.1, min = -1e9, max = 1e9, digits = 3, onInput, onChange, width } = {}) {
  const inp = h('input', { class: 'num', type: 'text', value: String(round(value, digits)) });
  const lab = h('span', { class: 'num-l' }, label);
  const box = h('label', { class: 'numbox', style: width ? { width } : null }, lab, inp);
  let cur = value;
  const commit = (v, fire = true) => { v = clamp(v, min, max); cur = v; inp.value = String(round(v, digits)); if (fire) { onInput && onInput(v); } };
  inp.addEventListener('change', () => { const v = parseFloat(inp.value); if (isFinite(v)) { commit(v); onChange && onChange(cur); } else inp.value = String(round(cur, digits)); });
  inp.addEventListener('keydown', e => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); commit(cur + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1)); onChange && onChange(cur); } e.stopPropagation(); });
  let drag = null;
  lab.addEventListener('pointerdown', e => { drag = { x: e.clientX, v: cur }; lab.setPointerCapture(e.pointerId); });
  lab.addEventListener('pointermove', e => { if (!drag) return; commit(drag.v + (e.clientX - drag.x) * step * (e.shiftKey ? 0.1 : 1)); });
  lab.addEventListener('pointerup', e => { if (drag) { drag = null; onChange && onChange(cur); } });
  box.set = (v) => { cur = v; if (document.activeElement !== inp) inp.value = String(round(v, digits)); };
  return box;
}
export function vec3Field(label, v, opts = {}) {
  const f = ['X', 'Y', 'Z'].map((n, i) => numField(n, v[i], { ...opts, onInput: (x) => { v[i] = x; opts.onInput && opts.onInput(v, i); }, onChange: () => opts.onChange && opts.onChange(v) }));
  const row = h('div', { class: 'vec3' }, f);
  row.set = (a) => f.forEach((n, i) => n.set(a[i]));
  return h('div', { class: 'field' }, label ? h('div', { class: 'lbl' }, label) : null, row);
}
export function sliderField(label, value, { min = 0, max = 1, step = 0.01, digits = 2, onInput, onChange, suffix = '' } = {}) {
  const r = h('input', { type: 'range', min, max, step, value, class: 'range' });
  const out = h('input', { class: 'num small', type: 'text', value: String(round(value, digits)) });
  const sync = () => { const pct = (r.value - min) / (max - min) * 100; r.style.setProperty('--p', pct + '%'); };
  sync();
  r.addEventListener('input', () => { out.value = String(round(+r.value, digits)); sync(); onInput && onInput(+r.value); });
  r.addEventListener('change', () => onChange && onChange(+r.value));
  out.addEventListener('change', () => { const v = parseFloat(out.value); if (isFinite(v)) { r.value = clamp(v, min, max); sync(); onInput && onInput(+r.value); onChange && onChange(+r.value); } });
  out.addEventListener('keydown', e => e.stopPropagation());
  const el = h('div', { class: 'field' }, h('div', { class: 'lbl-row' }, h('span', { class: 'lbl' }, label), out), r);
  el.set = (v) => { r.value = v; out.value = String(round(v, digits)); sync(); };
  return el;
}
export function checkField(label, checked, onChange) {
  const c = h('input', { type: 'checkbox', checked, onchange: () => onChange && onChange(c.checked) });
  return h('label', { class: 'check' }, c, h('span', null, label));
}
export function colorField(label, value, onInput, onChange) {
  const c = h('input', { type: 'color', value, class: 'color' });
  const t = h('input', { class: 'input', value, style: { flex: 1 } });
  c.addEventListener('input', () => { t.value = c.value; onInput && onInput(c.value); });
  c.addEventListener('change', () => onChange && onChange(c.value));
  t.addEventListener('change', () => { if (/^#[0-9a-fA-F]{6}$/.test(t.value)) { c.value = t.value; onInput && onInput(t.value); onChange && onChange(t.value); } });
  t.addEventListener('keydown', e => e.stopPropagation());
  return h('div', { class: 'field' }, h('div', { class: 'lbl' }, label), h('div', { class: 'row' }, c, t));
}
export function selectField(label, value, options, onChange) {
  const s = h('select', { class: 'select', onchange: () => onChange && onChange(s.value) }, options.map(o => { const [v, l] = Array.isArray(o) ? o : [o, o]; return h('option', { value: v, selected: v === value }, l); }));
  return h('div', { class: 'field' }, label ? h('div', { class: 'lbl' }, label) : null, s);
}
export function fmtTime(t) { const m = Math.floor(t / 60); const s = t - m * 60; return String(m).padStart(2, '0') + ':' + s.toFixed(1).padStart(4, '0'); }
export function downloadBlob(blob, name) { const a = h('a', { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); }
export function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
export const nextFrame = () => new Promise(r => requestAnimationFrame(() => r()));

// 界面偏好（面板尺寸等）：存本机，读写失败时用默认值
export const uiPref = { get(k, d) { try { const v = localStorage.getItem('3ds.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem('3ds.' + k, JSON.stringify(v)); } catch { /* 忽略 */ } } };
// 角落面板的拖动缩放手柄：dirX/dirY = 拖动方向与尺寸增长方向的关系（左下角面板手柄在右上：dirX=1, dirY=-1）
export function cornerGrip(onDrag, onEnd, { dirX = 1, dirY = -1, cls = '' } = {}) {
  const g = h('div', { class: 'rs-grip ' + cls, title: '拖动调整大小' });
  g.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; e.preventDefault(); e.stopPropagation(); g.setPointerCapture(e.pointerId); const x0 = e.clientX, y0 = e.clientY; onDrag(0, 0, true);
    const kx = typeof dirX === 'function' ? dirX() : dirX, ky = typeof dirY === 'function' ? dirY() : dirY;
    const mv = (ev) => onDrag((ev.clientX - x0) * kx, (ev.clientY - y0) * ky, false);
    const up = () => { g.removeEventListener('pointermove', mv); g.removeEventListener('pointerup', up); g.removeEventListener('pointercancel', up); onEnd && onEnd(); };
    g.addEventListener('pointermove', mv); g.addEventListener('pointerup', up); g.addEventListener('pointercancel', up); });
  return g;
}

// 可自由摆放的浮动面板（小地图、机位预览）：拖动标题栏移动；松手后贴靠到最近的左/右、上/下两条边并记住距离，
// 窗口缩放时始终保持在视口内；缩放手柄自动位于贴靠角的对角；双击标题栏恢复默认位置
const bringFront = (el) => { for (const o of document.querySelectorAll('.float-panel')) o.style.zIndex = o === el ? '8' : '7'; };
export class FloatPanel {
  constructor(el, head, { key, def, onGrip, onGripEnd }) {
    this.el = el; this.head = head; this.key = key; this.def = { ...def };
    const sv = uiPref.get(key + '.pos', null); this.a = { ...def };
    if (sv && (sv.h === 'left' || sv.h === 'right') && (sv.v === 'top' || sv.v === 'bottom') && Number.isFinite(sv.x) && Number.isFinite(sv.y)) this.a = { h: sv.h, v: sv.v, x: Math.max(0, sv.x), y: Math.max(0, sv.y) };
    this.grip = cornerGrip(onGrip, () => { onGripEnd && onGripEnd(); this.keepIn(); }, { dirX: () => (this.a.h === 'left' ? 1 : -1), dirY: () => (this.a.v === 'top' ? 1 : -1) });
    el.classList.add('float-panel'); el.append(this.grip);
    head.classList.add('drag-head'); head.title = '拖动标题栏移动面板 · 双击恢复默认位置';
    head.addEventListener('pointerdown', (e) => this.down(e));
    head.addEventListener('dblclick', (e) => { if (e.target.closest('button,select,input')) return; this.a = { ...this.def }; this.apply(); this.keepIn(); this.save(); });
    el.addEventListener('pointerdown', () => bringFront(el), true);
    this.apply();
  }
  mount() { const p = this.el.parentElement; if (p && !this._ro) { this._ro = new ResizeObserver(() => this.keepIn()); this._ro.observe(p); } this.keepIn(); }
  apply() {
    const s = this.el.style; s.left = s.right = s.top = s.bottom = 'auto'; s[this.a.h] = Math.round(this.a.x) + 'px'; s[this.a.v] = Math.round(this.a.y) + 'px';
    const corner = (this.a.v === 'bottom' ? 't' : 'b') + (this.a.h === 'left' ? 'r' : 'l'); this.grip.className = 'rs-grip ' + corner; this.el.dataset.grip = corner;
  }
  keepIn() {
    const p = this.el.parentElement; if (!p) return; const P = p.getBoundingClientRect(), R = this.el.getBoundingClientRect(); if (!R.width || !P.width) return;
    const mx = Math.max(0, P.width - R.width), my = Math.max(0, P.height - R.height); const x = Math.min(this.a.x, mx), y = Math.min(this.a.y, my);
    if (x !== this.a.x || y !== this.a.y) { this.a.x = x; this.a.y = y; this.apply(); }
  }
  down(e) {
    if (e.button !== 0 || e.target.closest('button,select,input,.rs-grip')) return; e.preventDefault();
    const p = this.el.parentElement; const P = p.getBoundingClientRect(), R = this.el.getBoundingClientRect(); const ox = e.clientX - P.left - (R.left - P.left), oy = e.clientY - P.top - (R.top - P.top);
    const w = R.width, hh = R.height; let L = R.left - P.left, T = R.top - P.top; bringFront(this.el); this.el.classList.add('dragging');
    try { this.head.setPointerCapture(e.pointerId); } catch { /* 忽略 */ }
    const mv = (ev) => { L = clamp(ev.clientX - P.left - ox, 0, Math.max(0, P.width - w)); T = clamp(ev.clientY - P.top - oy, 0, Math.max(0, P.height - hh)); const s = this.el.style; s.right = s.bottom = 'auto'; s.left = Math.round(L) + 'px'; s.top = Math.round(T) + 'px'; };
    const up = () => { this.head.removeEventListener('pointermove', mv); this.head.removeEventListener('pointerup', up); this.head.removeEventListener('pointercancel', up); this.el.classList.remove('dragging');
      const hSide = L + w / 2 < P.width / 2 ? 'left' : 'right', vSide = T + hh / 2 < P.height / 2 ? 'top' : 'bottom';
      this.a = { h: hSide, v: vSide, x: hSide === 'left' ? L : P.width - L - w, y: vSide === 'top' ? T : P.height - T - hh }; this.apply(); this.save(); };
    this.head.addEventListener('pointermove', mv); this.head.addEventListener('pointerup', up); this.head.addEventListener('pointercancel', up);
  }
  save() { uiPref.set(this.key + '.pos', { ...this.a, x: Math.round(this.a.x), y: Math.round(this.a.y) }); }
}
