// AI 导演：把脚本里的引用名（“白色人物”“2号相机”“沙包”）解析成场景对象
import { App } from '../state.js';
import { CHAR_COLORS } from '../character.js';
import { PROP_LABEL } from '../props.js';

// 人物颜色（与 CHAR_COLORS 顺序一致）
export const COLOR_WORDS = [
  ['white', ['白', 'white']], ['red', ['红', 'red']], ['blue', ['蓝', 'blue']], ['green', ['绿', 'green']],
  ['orange', ['橙', '黄', '橘', 'orange', 'yellow']], ['purple', ['紫', 'purple']], ['teal', ['青', 'teal', 'cyan']], ['pink', ['粉', 'pink']],
];
export const COLOR_HEX = Object.fromEntries(COLOR_WORDS.map(([k], i) => [k, CHAR_COLORS[i]]));
export const COLOR_CN = { white: '白色', red: '红色', blue: '蓝色', green: '绿色', orange: '橙色', purple: '紫色', teal: '青色', pink: '粉色' };
const hexRgb = (h) => { const n = parseInt(String(h).replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
// 任意颜色值 → 最接近的颜色名
export function colorName(hex) { const a = hexRgb(hex); let best = 'white', bd = Infinity; COLOR_WORDS.forEach(([k], i) => { const b = hexRgb(CHAR_COLORS[i]); const d = (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2; if (d < bd) { bd = d; best = k; } }); return best; }
// 文本里提到的颜色（“白色3D人物” → white）
export function colorIn(text) { const t = String(text || '').toLowerCase(); for (const [k, words] of COLOR_WORDS) if (words.some((w) => t.includes(w))) return k; return null; }
export function colorHex(v) { if (!v) return null; if (/^#[0-9a-f]{6}$/i.test(v)) return v; const k = COLOR_HEX[String(v).toLowerCase()] ? String(v).toLowerCase() : colorIn(v); return k ? COLOR_HEX[k] : null; }

const CN_NUM = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
// “2号相机”“机位2”“二号机”“camera 3” → 2 / 2 / 2 / 3
export function camNumber(text) {
  const t = String(text || ''); let m = t.match(/(\d+)\s*号/) || t.match(/(?:机位|相机|摄像机|镜头|机|cam(?:era)?)\s*#?\s*(\d+)/i) || t.match(/^(\d+)$/);
  if (m) return +m[1]; m = t.match(/([零一二两三四五六七八九十])\s*号/) || t.match(/(?:机位|相机|摄像机)\s*([零一二两三四五六七八九十])/); return m ? CN_NUM[m[1]] : null;
}
const strip = (s) => String(s || '').toLowerCase().replace(/\s+/g, '').replace(/3d/g, '').replace(/(人物|角色|人偶|小人|演员|的|那个|这个)/g, '');
export function propLabel(d) { return d.label || (d.prop ? PROP_LABEL[d.prop] : '') || ''; }

// 在场景里查找；alias：本轮 cast 已登记的 ref → {kind, obj}
export function resolveRef(ref, { alias = new Map(), want = null } = {}) {
  if (ref == null || ref === '') return null; const key = String(ref).trim();
  if (alias.has(key)) { const a = alias.get(key); if (!want || a.kind === want) return a; }
  const vp = App.vp; const chars = [...vp.characters.values()], cams = [...vp.cameras.values()];
  const prims = vp.wb ? [...vp.wb.prims.values()].filter((p) => !['floor', 'ceiling', 'wall'].includes(p.data.kind)) : [];
  const looksCam = /相机|机位|摄像|镜头|cam/i.test(key) || (want === 'camera');
  if (want !== 'character' && want !== 'prop' && looksCam) {
    const exact = cams.find((r) => r.name === key); if (exact) return { kind: 'camera', obj: exact };
    const n = camNumber(key); if (n != null) { const byName = cams.find((r) => camNumber(r.name) === n); if (byName) return { kind: 'camera', obj: byName }; }
    if (want === 'camera') return null;
  }
  if (want !== 'camera' && want !== 'prop') {
    const exact = chars.find((c) => c.name === key); if (exact) return { kind: 'character', obj: exact };
    const s = strip(key); const byName = chars.filter((c) => { const n = strip(c.name); return n && s && (n === s || n.includes(s) || s.includes(n)); }); if (byName.length === 1) return { kind: 'character', obj: byName[0] };
    const col = colorIn(key); if (col) { const byCol = chars.filter((c) => colorName(c.color) === col); if (byCol.length === 1) return { kind: 'character', obj: byCol[0] }; if (byCol.length > 1) return { kind: 'character', obj: byCol[0], ambiguous: byCol.length }; }
    if (want === 'character') return null;
  }
  if (want !== 'camera' && want !== 'character') {
    const s = strip(key); const lab = (p) => strip(propLabel(p.data));
    const exact = prims.find((p) => propLabel(p.data) === key); if (exact) return { kind: 'prop', obj: exact };
    const near = prims.filter((p) => { const l = lab(p); return l && s && (l === s || l.includes(s) || s.includes(l)); }); if (near.length) return { kind: 'prop', obj: near[near.length - 1] };
  }
  return null;
}
