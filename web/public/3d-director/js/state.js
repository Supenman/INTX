// 全局状态与事件总线
import { Emitter } from './util.js';
export const bus = new Emitter();
export const ASPECTS = { '16:9': 16 / 9, '9:16': 9 / 16, '1:1': 1, '4:3': 4 / 3, '3:4': 3 / 4, '21:9': 21 / 9, '2.39:1': 2.39 };
export const S = {
  project: { name: '未命名项目', fps: 24, duration: 6, loop: false, aspect: '16:9', width: 1280, bg: '#161a22', grid: true, shadows: true, autoKey: false },
  time: 0, playing: false,
  sel: { kind: null, id: null, bone: null },         // kind: character | camera | wb
  view: 'director',                                  // director | camera
  tool: 'translate',                                 // translate | rotate | scale | pose
  cuts: [],                                          // [{id,t,camId}]
  activeCam: null,                                   // 当前机位（机位视角/小窗使用）
  pip: true, minimap: true,
  dirty: false,
};
export const App = { vp: null, lib: null, tl: null, wbc: null, panels: null };
export function select(kind, id = null, bone = null) { S.sel = { kind, id, bone }; bus.emit('selection', S.sel); }
export function markDirty() { S.dirty = true; bus.emit('dirty'); }
export const aspectOf = () => ASPECTS[S.project.aspect] || 16 / 9;
export const outputSize = () => { const a = aspectOf(); const W = S.project.width; return a >= 1 ? [W, Math.round(W / a / 2) * 2] : [Math.round(W * a / 2) * 2, W]; };
