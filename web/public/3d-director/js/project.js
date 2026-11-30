// 项目：序列化 / 读写 / 撤销重做
import * as THREE from 'three';
import { S, bus, App, select, markDirty } from './state.js';
import { Clip } from './clip.js';
import { WhiteboxModel } from './whitebox/model.js';
import * as fsx from './fsapi.js';
import { debounce, uid, toast } from './util.js';

const safe = (n) => String(n).replace(/[\\/:*?"<>|]/g, '_').trim() || '未命名项目';

export function serializeCore() {
  const vp = App.vp;
  return {
    project: { ...S.project }, cuts: S.cuts.map((c) => ({ ...c })), activeCam: S.activeCam,
    characters: [...vp.characters.values()].map((c) => c.toJSON()), cameras: [...vp.cameras.values()].map((c) => c.toJSON()),
    wbPrims: vp.wb ? vp.wb.snapshotPrims() : null,
  };
}
export function serialize({ withClips = true } = {}) {
  const vp = App.vp; const core = serializeCore(); const out = { v: 1, app: '3d-director-studio', ...core }; delete out.wbPrims;
  if (withClips) { out.clips = {}; for (const ch of core.characters) for (const ci of ch.clips) { if (!out.clips[ci.clipId]) { const c = App.lib.get(ci.clipId); if (c) out.clips[ci.clipId] = c.toJSON(); } } }
  if (vp.wb && vp.wb.prims.size) out.whitebox = vp.wb.toJSON();
  const e = vp.getEditorPose(); out.editor = { pos: e.pos.toArray(), quat: e.quat.toArray(), target: vp.orbit.target.toArray() };
  return out;
}
export function applyCore(core, { keepSelection = true } = {}) {
  const vp = App.vp; const seen = new Set();
  Object.assign(S.project, core.project || {}); S.cuts = (core.cuts || []).map((c) => ({ ...c })); S.activeCam = core.activeCam || null;
  for (const j of core.characters || []) { let ch = vp.characters.get(j.id); if (!ch) ch = vp.addCharacter({ id: j.id, name: j.name, color: j.color }); ch.fromJSON(j); seen.add(j.id); }
  for (const id of [...vp.characters.keys()]) if (!seen.has(id)) vp.removeCharacter(id);
  const seenC = new Set();
  for (const j of core.cameras || []) { let r = vp.cameras.get(j.id); if (!r) r = vp.addCamera({ id: j.id, name: j.name, color: j.color, fov: j.fov }); r.fromJSON(j); r.setAspect(vp.cameras.size ? r.aspect : r.aspect); seenC.add(j.id); }
  for (const id of [...vp.cameras.keys()]) if (!seenC.has(id)) vp.removeCamera(id);
  if (core.wbPrims && vp.wb) vp.wb.restorePrims(core.wbPrims); else if (!core.wbPrims && vp.wb && !vp.wb.camera) vp.wb.restorePrims([]);   // 撤销到还没有体块的时候：清掉之后手动 / AI 添加的体块（不动照片生成的白模）
  vp.syncAspect(); vp.setBackground(S.project.bg); vp.setGrid(S.project.grid); vp.setShadows(S.project.shadows);
  if (!keepSelection) select(null); else if (S.sel.id && !vp.characters.has(S.sel.id) && !vp.cameras.has(S.sel.id) && S.sel.kind !== 'wb') select(null);
  if (S.sel.kind === 'wb' && !vp.wb?.prims.has(S.sel.id)) select(null);
  vp.attachGizmo();   // 撤销/重做会重建体块网格，旧的操作手柄必须重新挂接，否则会指向已移除的物体
  App.tl?.evaluate(S.time); bus.emit('scene-changed'); bus.emit('project-changed');
}
export function clearScene() {
  const vp = App.vp; for (const id of [...vp.characters.keys()]) vp.removeCharacter(id); for (const id of [...vp.cameras.keys()]) vp.removeCamera(id); vp.setWhitebox(null); vp._camSeq = 0; S.cuts = []; S.activeCam = null; select(null);
}
export async function loadProject(json) {
  const vp = App.vp; clearScene();
  for (const id in (json.clips || {})) { const c = Clip.fromJSON(json.clips[id]); c.id = id; App.lib.register(c); }
  S.project = { ...S.project, ...(json.project || {}) };
  for (const j of json.characters || []) vp.addCharacter({ id: j.id, name: j.name, color: j.color }).fromJSON(j);
  for (const j of json.cameras || []) { const r = vp.addCamera({ id: j.id, name: j.name, color: j.color, fov: j.fov }); r.fromJSON(j); }
  S.cuts = (json.cuts || []).map((c) => ({ ...c })); S.activeCam = json.activeCam && vp.cameras.has(json.activeCam) ? json.activeCam : ([...vp.cameras.keys()][0] || null);
  if (json.whitebox) { const m = new WhiteboxModel().fromJSON(json.whitebox, { edges: false }); vp.setWhitebox(m); App.wbc?.onModelLoaded(m); }
  vp.syncAspect(); vp.setBackground(S.project.bg); vp.setGrid(S.project.grid); vp.setShadows(S.project.shadows);
  if (json.editor) { vp.camera.position.fromArray(json.editor.pos); vp.camera.quaternion.fromArray(json.editor.quat); vp.orbit.target.fromArray(json.editor.target); vp.orbit.update(); }
  S.time = 0; S.dirty = false; App.tl?.evaluate(0); bus.emit('scene-changed'); bus.emit('project-changed'); App.history?.reset();
}
export async function saveProject(name) {
  name = safe(name || S.project.name); S.project.name = name; await fsx.mkdir('projects');
  const data = serialize(); await fsx.writeJSON(`projects/${name}.json`, data); S.dirty = false; bus.emit('dirty'); return name;
}
export async function listProjects() { try { return (await fsx.list('projects')).filter((f) => !f.dir && /\.json$/i.test(f.name)).map((f) => ({ name: f.name.replace(/\.json$/i, ''), mtime: f.mtime, size: f.size })).sort((a, b) => b.mtime - a.mtime); } catch { return []; } }
export async function openProject(name) { const j = await fsx.readJSON(`projects/${name}.json`); await loadProject(j); S.project.name = name; bus.emit('project-changed'); }
export async function deleteProject(name) { await fsx.remove(`projects/${name}.json`); }

// ---------- 撤销 / 重做（快照）----------
export class History {
  constructor() { this.stack = []; this.keys = []; this.i = -1; this.busy = false; this.commit = debounce(() => this._commit(), 220); bus.on('dirty', () => { if (!this.busy) this.commit(); }); }
  reset() { this.stack = []; this.keys = []; this.i = -1; this._commit(true); }
  // 比较用的键：去掉随播放时间变化的派生量（有轨道的人物位置 / 朝向，有关键帧 / 轨道 / 跟拍的机位位置 / 朝向），拖动时间轴或播放后不会被当成一次修改
  static key(core) {
    const c = { ...core, characters: core.characters.map((ch) => (ch.path ? { ...ch, pos: null, rotY: null } : ch)), cameras: core.cameras.map((r) => (r.keys?.length || r.path || r.track ? { ...r, pos: null, quat: null, fov: r.keys?.length ? null : r.fov } : r)) };
    return JSON.stringify(c);
  }
  _commit(force) {
    if (this.busy || !App.vp) return; const core = serializeCore(); const key = History.key(core); if (!force && this.keys[this.i] === key) return;
    this.stack = this.stack.slice(0, this.i + 1); this.keys = this.keys.slice(0, this.i + 1); this.stack.push(JSON.stringify(core)); this.keys.push(key);
    if (this.stack.length > 80) { this.stack.shift(); this.keys.shift(); } this.i = this.stack.length - 1; bus.emit('history');
  }
  // 事务：期间的修改合并成一个撤销步骤（AI 导演一轮改动）
  begin() { this._commit(); this.busy = true; this._txn = (this._txn || 0) + 1; }
  end() { this._txn = Math.max(0, (this._txn || 1) - 1); if (!this._txn) { this.busy = false; this._commit(); } }
  get canUndo() { return this.i > 0; } get canRedo() { return this.i < this.stack.length - 1; }
  _apply(i) { this.busy = true; try { this.i = i; applyCore(JSON.parse(this.stack[i])); } finally { this.busy = false; } bus.emit('history'); markDirtyQuiet(); }
  undo() { this._flush(); if (this.canUndo) this._apply(this.i - 1); } redo() { if (this.canRedo) this._apply(this.i + 1); }
  _flush() { this._commit(); }
}
function markDirtyQuiet() { S.dirty = true; }
