// 动作库 / 姿势库：磁盘文件夹(library/actions/<分类>/<名称>.json) + 内存缓存
import * as THREE from 'three';
import { Clip, bakeClips } from './clip.js';
import { builtinClips } from './builtin.js';
import * as fsx from './fsapi.js';
import { bus } from './state.js';

const ACTION_DIR = 'library/actions', POSE_DIR = 'library/poses';
const safe = (n) => String(n).replace(/[\\/:*?"<>|]/g, '_').trim() || 'untitled';

export class Library {
  constructor() { this.cache = new Map(); this.index = []; this.builtin = []; this.poses = []; }
  get(id) { return this.cache.get(id); }
  register(clip) { this.cache.set(clip.id, clip); return clip; }
  // 扫描磁盘
  async scan() {
    this.index = [];
    try { await fsx.mkdir(ACTION_DIR); } catch {}
    let cats = []; try { cats = await fsx.list(ACTION_DIR); } catch {}
    for (const c of cats) {
      if (c.dir) {
        let files = []; try { files = await fsx.list(`${ACTION_DIR}/${c.name}`); } catch {}
        for (const f of files) if (!f.dir && /\.json$/i.test(f.name)) this.index.push({ category: c.name, name: f.name.replace(/\.json$/i, ''), path: `${ACTION_DIR}/${c.name}/${f.name}` });
      } else if (/\.json$/i.test(c.name)) this.index.push({ category: '未分类', name: c.name.replace(/\.json$/i, ''), path: `${ACTION_DIR}/${c.name}` });
    }
    if (!this.builtin.length) { this.builtin = builtinClips(); for (const c of this.builtin) this.register(c); }
    bus.emit('library'); return this.index;
  }
  categories() {
    const m = new Map(); m.set('内置动作', this.builtin.map((c) => ({ category: '内置动作', name: c.name, builtinId: c.id })));
    for (const it of this.index) { if (!m.has(it.category)) m.set(it.category, []); m.get(it.category).push(it); }
    return m;
  }
  // 取出一个可放上时间轴的 Clip（库中的文件按需加载；每次放置拿到独立 id 的副本）
  async instantiate(item) {
    if (item.builtinId) { const src = this.cache.get(item.builtinId); const c = src.clone(item.name); c.category = '内置动作'; return this.register(c); }
    const j = await fsx.readJSON(item.path); const c = Clip.fromJSON(j); c.id = 'lib_' + Math.random().toString(36).slice(2, 9); c.name = item.name; c.category = item.category; return this.register(c);
  }
  async saveClip(clip, category, name, { rescan = true } = {}) {
    category = safe(category || '自定义'); name = safe(name || clip.name);
    await fsx.mkdir(`${ACTION_DIR}/${category}`); const j = clip.toJSON(); j.name = name; j.category = category;
    await fsx.writeJSON(`${ACTION_DIR}/${category}/${name}.json`, j); if (rescan) await this.scan(); return { category, name };
  }
  async deleteItem(item) { if (item.path) { await fsx.remove(item.path); await this.scan(); } }
  async renameItem(item, newName) { const j = await fsx.readJSON(item.path); j.name = safe(newName); await fsx.writeJSON(`${ACTION_DIR}/${item.category}/${safe(newName)}.json`, j); await fsx.remove(item.path); await this.scan(); }
  async moveItem(item, cat) { const j = await fsx.readJSON(item.path); cat = safe(cat); await fsx.mkdir(`${ACTION_DIR}/${cat}`); j.category = cat; await fsx.writeJSON(`${ACTION_DIR}/${cat}/${item.name}.json`, j); await fsx.remove(item.path); await this.scan(); }
  async createCategory(name) { await fsx.mkdir(`${ACTION_DIR}/${safe(name)}`); await this.scan(); }
  // ---- 导入：FBX / GLB / GLTF / JSON(.dlib) ----
  async importFiles(files, category = '导入') {
    const results = [];
    for (const f of files) {
      const ext = (f.name.match(/\.([^.]+)$/) || [])[1]?.toLowerCase(); const base = f.name.replace(/\.[^.]+$/, '');
      try {
        if (ext === 'json') {
          const j = JSON.parse(new TextDecoder().decode(f.data));
          if (j.clips) { for (const cj of j.clips) { const c = Clip.fromJSON(cj); await this.saveClip(c, cj.category || category, c.name, { rescan: false }); results.push(c.name); } }
          else { const c = Clip.fromJSON(j); await this.saveClip(c, j.category || category, j.name || base, { rescan: false }); results.push(c.name); }
        } else if (ext === 'fbx') {
          const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js');
          const buf = f.data.buffer.slice(f.data.byteOffset, f.data.byteOffset + f.data.byteLength);
          const root = new FBXLoader().parse(buf, ''); const clips = bakeClips(root, root.animations.filter((a) => a.duration > 0.05 && a.tracks.length), { fps: 30, categoryName: category });
          if (!clips.length) throw new Error('文件内没有动画');
          let i = 0; for (const c of clips) { const nm = clips.length > 1 ? `${base}_${++i}` : base; await this.saveClip(c, category, nm, { rescan: false }); results.push(nm); }
        } else if (ext === 'glb' || ext === 'gltf') {
          const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
          const buf = f.data.buffer.slice(f.data.byteOffset, f.data.byteOffset + f.data.byteLength);
          const gltf = await new Promise((res, rej) => new GLTFLoader().parse(buf, '', res, rej));
          const clips = bakeClips(gltf.scene, gltf.animations.filter((a) => a.duration > 0.05), { fps: 30, categoryName: category });
          if (!clips.length) throw new Error('文件内没有动画');
          let i = 0; for (const c of clips) { const nm = clips.length > 1 ? `${base}_${++i}` : base; await this.saveClip(c, category, nm, { rescan: false }); results.push(nm); }
        } else throw new Error('不支持的格式: ' + ext);
      } catch (e) { console.error(e); results.push({ error: `${f.name}: ${e.message}` }); }
    }
    await this.scan(); return results;
  }
  async exportBundle() {
    const clips = []; for (const it of this.index) { try { clips.push(await fsx.readJSON(it.path)); } catch {} }
    return new TextEncoder().encode(JSON.stringify({ v: 1, type: 'dlib', clips }));
  }
  // ---- 姿势库 ----
  async scanPoses() { this.poses = []; try { await fsx.mkdir(POSE_DIR); } catch {} try { for (const f of await fsx.list(POSE_DIR)) if (!f.dir && /\.json$/i.test(f.name)) this.poses.push({ name: f.name.replace(/\.json$/i, ''), path: `${POSE_DIR}/${f.name}` }); } catch {} bus.emit('poses'); return this.poses; }
  async savePose(name, data) { await fsx.mkdir(POSE_DIR); await fsx.writeJSON(`${POSE_DIR}/${safe(name)}.json`, data); await this.scanPoses(); }
  async loadPose(item) { return fsx.readJSON(item.path); }
  async deletePose(item) { await fsx.remove(item.path); await this.scanPoses(); }
}
