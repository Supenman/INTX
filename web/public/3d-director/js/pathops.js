// 运动轨道的应用层操作：生成 / 删除 / 调整时长 / 自动行走片段 / 跟随对象移动 / 轨道管理
import * as THREE from 'three';
import { S, App, bus, markDirty, select } from './state.js';
import { PathTrack, PATH_SPEEDS } from './path.js';
import { instLen } from './character.js';
import { h, icon, toast, uid, modal, fmtTime } from './util.js';

export const isCam = (o) => !!(o && o.cam);
export function objOf(sel = S.sel) { const vp = App.vp; if (!vp) return null; if (sel.kind === 'character') return vp.characters.get(sel.id) || null; if (sel.kind === 'camera') return vp.cameras.get(sel.id) || null; return null; }
export function allPathObjs() { const vp = App.vp; return [...vp.characters.values(), ...vp.cameras.values()].filter((o) => o.path && o.path.pts.length >= 2); }
const fps = () => S.project.fps || 24; const snap = (t) => Math.round(t * fps()) / fps();
function extendTo(t) { if (t > S.project.duration + 1e-6) { S.project.duration = Math.min(600, Math.ceil(t * 10) / 10); App.tl?.layout(); bus.emit('project-changed'); return true; } return false; }
export const pathSpeed = (p) => p && p.duration > 1e-3 ? p.length / p.duration : 0;

// 生成轨道（替换原有轨道；保留原轨道的选项与速度）
export async function commitPath(obj, pts, mode) {
  const old = obj.path; const cam = isCam(obj);
  const p = new PathTrack({ pts, mode, ease: old?.ease || (cam ? 'smooth' : 'smooth'), face: old ? old.face : true, sync: old ? old.sync : true, aim: old?.aim || 'keep' });
  if (!p.valid) { toast('轨道太短，请重新绘制', 'err'); return null; }
  let t0 = old ? old.t0 : snap(S.time); if (t0 >= S.project.duration - 0.2) t0 = 0;
  let t1;
  if (cam) { const room = S.project.duration - t0; t1 = old ? t0 + Math.max(0.5, old.duration) : room >= 1 ? S.project.duration : t0 + Math.max(2, p.length / 1.5); }
  else { const v = old && pathSpeed(old) > 0.2 ? pathSpeed(old) : 1.35; t1 = t0 + Math.max(0.5, p.length / v); }
  p.setTiming(t0, snap(t1)); obj.path = p;
  const grew = extendTo(p.t1);
  if (!cam) await syncAutoClip(obj, true);
  else if (!obj.keys.length) { /* 无关键帧：机位朝向保持当前 */ }
  App.tl?.evaluate(S.time); markDirty(); bus.emit('paths'); App.tl?.renderBody();
  toast(`已生成${mode === 'draw' ? '画线' : '逐点'}轨道：${p.length.toFixed(1)} 米 · ${p.duration.toFixed(1)} 秒${grew ? '（已延长总时长）' : ''}`, 'ok', 2600);
  return p;
}
export function deletePath(obj, { quiet = false } = {}) {
  if (!obj?.path) return false; obj.path = null;
  if (!isCam(obj)) obj.clips = obj.clips.filter((c) => c.auto !== 'path');
  App.tl?.evaluate(S.time); markDirty(); bus.emit('paths'); bus.emit('clips-changed'); App.tl?.renderBody(); if (!quiet) toast('已删除运动轨道（对象与其它动作保留）', 'ok', 1600); return true;
}
export function retime(obj, t0, t1) {
  const p = obj?.path; if (!p) return; const m = 1 / fps(); t0 = Math.max(0, snap(t0)); t1 = Math.max(t0 + m, snap(t1)); p.setTiming(t0, t1); extendTo(t1);
  if (!isCam(obj)) syncAutoClip(obj, false); App.tl?.evaluate(S.time);
}
export function fitSpeed(obj, speed) { const p = obj?.path; if (!p || !(speed > 0)) return; retime(obj, p.t0, p.t0 + p.length / speed); markDirty(); bus.emit('paths'); App.tl?.renderBody(); }

// 角色沿轨道自动行走：循环播放内置行走/跑步，步伐与位移同步；用户自己放了动作片段时不覆盖。
// 分段轨道（AI 导演）每个行走/跑步分段各配一段，停顿和动作驱动的位移段（kind=move）不配步态。
export async function syncAutoClip(ch, create) {
  const p = ch.path; if (!p) return; const segs = p.moveSegments().filter((g) => g.kind !== 'move' && g.kind !== 'hold');
  const autos = ch.clips.filter((c) => c.auto === 'path'); const keep = new Set();
  for (const g of segs) {
    const v = g.len / Math.max(1e-3, g.t1 - g.t0); const run = g.kind === 'run' || (g.kind !== 'walk' && v > 2.3) || v > 2.3; const want = run ? '跑步' : '行走';
    let auto = autos.find((c) => (c.seg ?? 0) === g.idx);
    if (auto) {
      auto.start = g.t0; auto.len = Math.max(0.05, g.t1 - g.t0);
      const cur = App.lib.get(auto.clipId); if (cur && cur.name !== want && cur.category === '内置动作') { const c = await App.lib.instantiate({ builtinId: 'builtin_' + want, name: want }); auto.clipId = c.id; auto.trimIn = 0; auto.trimOut = c.duration; }
    } else if (create || p.keys) {
      const busy = ch.clips.some((c) => c.enabled !== false && c.auto !== 'path' && c.start < g.t1 - 1e-3 && c.start + instLen(c) > g.t0 + 1e-3); if (busy) continue;
      const clip = await App.lib.instantiate({ builtinId: 'builtin_' + want, name: want }); if (!clip) continue;
      auto = { id: uid('ci'), clipId: clip.id, start: g.t0, trimIn: 0, trimOut: clip.duration, speed: 1, inPlace: false, enabled: true, loop: true, len: Math.max(0.05, g.t1 - g.t0), auto: 'path', seg: g.idx }; ch.clips.push(auto);
    }
    if (auto) keep.add(auto);
  }
  if (p.keys) ch.clips = ch.clips.filter((c) => c.auto !== 'path' || keep.has(c));   // 分段变化后多余的自动步态
  bus.emit('clips-changed'); App.tl?.renderBody(); App.tl?.evaluate(S.time);
}
// 用户用操作手柄 / 小地图挪动了带轨道的对象 → 整条轨道跟着平移
export function followMove(obj) {
  const p = obj?.path; if (!p || !p.valid) return false; const cur = p.pointAt(S.time, new THREE.Vector3()); const pos = obj.group.position;
  const off = isCam(obj) ? obj._off : null; const d = pos.clone().sub(cur); if (off) d.sub(off);
  if (d.lengthSq() < 1e-10) return false; p.translate(d.x, d.y, d.z); bus.emit('paths'); return true;
}

// 轨道管理：批量删除（只删轨道关键帧，保留对象、姿势与其它动作）
export function openPathManager() {
  const sel = new Set(); const body = h('div'); let m;
  const draw = () => {
    const list = allPathObjs();
    if (!list.length) { body.replaceChildren(h('div', { class: 'hint', style: { padding: '8px 2px' } }, '当前场景没有运动轨道。选中角色或摄像机后，用工具栏的“画线轨道 / 逐点轨道”绘制。')); return; }
    body.replaceChildren(
      h('div', { class: 'row', style: { marginBottom: '8px', gap: '6px' } }, h('button', { class: 'btn sm', onclick: () => { list.forEach((o) => sel.add(o.id)); draw(); } }, '全选'), h('button', { class: 'btn sm', onclick: () => { sel.clear(); draw(); } }, '取消选择'), h('span', { class: 'spacer' }), h('span', { class: 'hint' }, `${[...sel].filter((id) => list.some((o) => o.id === id)).length} / ${list.length}`)),
      ...list.map((o) => { const p = o.path; const on = sel.has(o.id);
        return h('div', { class: 'item' + (on ? ' sel' : ''), onclick: () => { on ? sel.delete(o.id) : sel.add(o.id); draw(); } },
          h('input', { type: 'checkbox', checked: on, onclick: (e) => e.stopPropagation(), onchange: (e) => { e.target.checked ? sel.add(o.id) : sel.delete(o.id); draw(); } }),
          h('span', { class: 'dot', style: { background: o.color } }), h('span', { class: 'nm' }, o.name), h('span', { class: 'hint' }, `${isCam(o) ? '机位轨道' : '人物轨道'} · ${p.length.toFixed(1)} m · ${fmtTime(p.t0)}–${fmtTime(p.t1)}`),
          h('button', { class: 'icon-btn', title: '选中该对象', onclick: (e) => { e.stopPropagation(); select(isCam(o) ? 'camera' : 'character', o.id); m.close(); } }, icon('target', 14))); }));
  };
  m = modal({ title: '轨道管理 · 画线与逐点轨道', width: 520, body, buttons: [{ label: '关闭' }, { label: '删除已选轨道', primary: true, onClick: () => { const list = allPathObjs().filter((o) => sel.has(o.id)); if (!list.length) { toast('先勾选要删除的轨道', 'info'); return false; } list.forEach((o) => deletePath(o, { quiet: true })); toast(`已删除 ${list.length} 条运动轨道；对象和人物动作均已保留`, 'ok'); } }] });
  draw();
}
export { PATH_SPEEDS };
