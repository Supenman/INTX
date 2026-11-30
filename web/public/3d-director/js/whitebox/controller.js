// 白模控制器：导入场景图 → 深度估计 → 白模 → 原图机位 / 漫游 / 碰撞 / 体块编辑 / 样式
import * as THREE from 'three';
import { S, bus, App, select, markDirty, ASPECTS, aspectOf } from '../state.js';
import { h, icon, toast, modal, sliderField, checkField, colorField, selectField, deg, rad, clamp, uid } from '../util.js';
import * as fsx from '../fsapi.js';
import { estimateDepth } from '../depth.js';
import { buildWhitebox } from './builder.js';
import { buildFitted } from './builder2.js';
import { guessSceneKind } from './scenekind.js';
import { addPropToModel, PROP_LABEL } from '../props.js';
import { WhiteboxModel, STYLE, applyStyle } from './model.js';

const STYLE_PRESETS = {
  clay: { name: '经典白模', clay: '#dcdcd8', clayWall: '#e6e6e2', clayFloor: '#cfcfcb', line: '#2b2f38', lineWidth: 1.4, bg: '#d5d8dd' },
  paper: { name: '纯白线稿', clay: '#f7f7f5', clayWall: '#fbfbfa', clayFloor: '#f0f0ee', line: '#111111', lineWidth: 2.0, bg: '#f2f2f0' },
  dark: { name: '深色蓝图', clay: '#3a4252', clayWall: '#424b5c', clayFloor: '#323a48', line: '#9cc7ff', lineWidth: 1.4, bg: '#171c26' },
};
// 点到多边形：在内部或距离边 < r
function polyHit(fp, x, z, r) { let inside = false; let md = Infinity; for (let i = 0, j = fp.length - 1; i < fp.length; j = i++) { const [xi, zi] = fp[i], [xj, zj] = fp[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside; const ex = xi - xj, ez = zi - zj; const L2 = ex * ex + ez * ez || 1; let t = ((x - xj) * ex + (z - zj) * ez) / L2; t = Math.max(0, Math.min(1, t)); md = Math.min(md, Math.hypot(x - (xj + ex * t), z - (zj + ez * t))); } return inside || md < r; }
const nearestAspect = (a) => Object.entries(ASPECTS).reduce((b, [k, v]) => (Math.abs(Math.log(v / a)) < Math.abs(Math.log(ASPECTS[b] / a)) ? k : b), '16:9');
const safeName = (n) => String(n).replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40) || 'scene';

export class WhiteboxController {
  constructor(vp) {
    this.vp = vp; this.opts = { overlay: false, overlayOpacity: 0.5, collision: true, relief: false, prims: true };
    this.img = h('img', { class: 'wbimg', alt: '' }); document.getElementById('center').append(this.img); this.imgUrl = null;
    bus.on('frame', () => this.updateOverlay());
    this.setupCollision();
  }
  get wb() { return this.vp.wb; }
  // ================= 导入 =================
  async importImage(file) {
    if (!file) { const files = await fsx.pickFiles({ title: '选择场景图（照片 / 效果图 / 截图）', multi: false, filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp'] }], accept: 'image/*' }); if (!files.length) return; file = files[0]; }
    const blob = new Blob([file.data], { type: /\.png$/i.test(file.name) ? 'image/png' : /\.webp$/i.test(file.name) ? 'image/webp' : 'image/jpeg' });
    const url = URL.createObjectURL(blob); const bmp = await createImageBitmap(blob);
    const st = { kind: 'auto', fov: 70, camH: 0, detail: 'std', style: 'guide', relief: false, keepImage: true, tidy: true, lines: false };
    const ratio = bmp.width / bmp.height;
    const body = [
      h('div', { style: { display: 'flex', gap: '14px' } },
        h('img', { src: url, style: { width: '210px', height: '140px', objectFit: 'cover', borderRadius: '10px', border: '1px solid var(--line2)' } }),
        h('div', { style: { flex: 1, fontSize: '12.5px', lineHeight: 1.7, color: 'var(--dim)' } }, h('b', { style: { color: 'var(--text)' } }, file.name), h('br'), `${bmp.width} × ${bmp.height}`, h('br'), '将用本地 AI 深度模型估计画面的三维结构，自动生成地面、墙面、天花板和家具/建筑体块，全程离线。')),
      h('div', { style: { height: '10px' } }),
      selectField('场景类型（自动判断不准时请手动选择）', st.kind, [['auto', '自动判断'], ['indoor', '室内（房间 / 走廊）'], ['outdoor', '室外（街道 / 建筑 / 园区）']], (v) => { st.kind = v; }),
      sliderField('拍摄水平视场角 FOV (°)  手机主摄≈70 · 广角≈100', st.fov, { min: 35, max: 120, step: 1, digits: 0, onInput: (v) => { st.fov = v; } }),
      sliderField('拍摄高度 (m)  0 = 自动（按深度实测；平视≈人眼高度，明显俯拍才用高机位）', st.camH, { min: 0, max: 20, step: 0.1, digits: 1, onInput: (v) => { st.camH = v; } }),
      selectField('白模风格', st.style, [['guide', '引导视频（推荐）：规则物体→盒体/棱柱/圆柱，不规则物体→剪影景片；原图机位下轮廓与原图一致，适合 Seedance / MiniMax H3'], ['fitted', '贴合轮廓（细节）：分层更多、保留更多小物体'], ['boxes', '简洁盒体（旧算法）']], (v) => { st.style = v; }),
      selectField('精细度', st.detail, [['low', '粗略（更快更整洁）'], ['std', '标准'], ['high', '精细（更慢，细节更多）']], (v) => { st.detail = v; }),
      checkField('叠加原图细节线（画框、门窗、地砖、路面标线等；更像原图，但做 AI 参考视频时一般不需要）', st.lines, (v) => { st.lines = v; }),
      checkField('整理：移除悬空的小碎块（窗户、树冠、招牌等细节）', st.tidy, (v) => { st.tidy = v; }),
      checkField('保留原图（用于机位视角叠加对照）', st.keepImage, (v) => { st.keepImage = v; }),
    ];
    return new Promise((resolve) => {
      let started = false;
      const m = modal({ title: '导入场景图 → 生成白模', width: 560, body, onClose: () => { if (!started) { URL.revokeObjectURL(url); resolve(null); } },
        buttons: [{ label: '取消' }, { label: '生成白模', primary: true, onClick: async (api) => { started = true; api.close(); resolve(await this.generate(bmp, file, blob, st).catch((e) => { console.error(e); toast('生成失败：' + e.message, 'err', 6000); return null; }).finally(() => URL.revokeObjectURL(url))); return false; }, keep: true }] });
    });
  }
  progress(title) {
    const bar = h('div', { style: { height: '6px', background: '#232b38', borderRadius: '3px', overflow: 'hidden', marginTop: '10px' } }, h('div', { style: { height: '100%', width: '0%', background: 'var(--accent)', transition: 'width .2s' } }));
    const msg = h('div', { style: { fontSize: '13px' } }, '准备中…'); const m = modal({ title, width: 420, body: [msg, bar] });
    return { set: (t, p) => { msg.textContent = t; if (p != null) bar.firstChild.style.width = Math.round(clamp(p, 0, 1) * 100) + '%'; }, close: () => m.close() };
  }
  async generate(bmp, file, blob, st) {
    const pg = this.progress('正在生成白模'); const t0 = performance.now();
    try {
      let kind = st.kind; let res, depth;
      const status = (t, p) => pg.set(t, p == null ? undefined : p * 0.5);
      const runDepth = async (k) => { pg.set(`加载深度模型（${k === 'outdoor' ? '室外' : '室内'}）…`, 0.05); await new Promise((r) => setTimeout(r, 30)); return estimateDepth(bmp, k, { longSide: st.style !== 'boxes' ? 'auto' : 518, onStatus: (t, p) => pg.set(t, 0.05 + 0.45 * (p ?? 0)) }); };
      if (kind === 'auto') { depth = await runDepth('indoor'); kind = this.guessKind(bmp, depth); if (kind === 'outdoor') depth = await runDepth('outdoor'); toast(`自动判断为${kind === 'outdoor' ? '室外' : '室内'}场景`, 'info', 1800); }
      else depth = await runDepth(kind);
      pg.set('读取像素…', 0.6); await new Promise((r) => setTimeout(r, 20));
      const w = depth.width, hh = depth.height; const cv = document.createElement('canvas'); cv.width = w; cv.height = hh; const cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(bmp, 0, 0, w, hh);
      const px = cx.getImageData(0, 0, w, hh).data; const rgb = new Uint8Array(w * hh * 3); for (let i = 0, n = w * hh; i < n; i++) { rgb[i * 3] = px[i * 4]; rgb[i * 3 + 1] = px[i * 4 + 1]; rgb[i * 3 + 2] = px[i * 4 + 2]; }
      pg.set('重建空间结构（地面 / 墙面 / 物体）…', 0.7); await new Promise((r) => setTimeout(r, 30));
      const md = kind === 'indoor' ? 20 : 80;
      if (st.style !== 'boxes') {
        // 直线检测用的灰度图（长边 1024）
        const gs = Math.min(1, 1024 / Math.max(bmp.width, bmp.height)); const gw = Math.max(16, Math.round(bmp.width * gs)), gh = Math.max(16, Math.round(bmp.height * gs));
        const gc = document.createElement('canvas'); gc.width = gw; gc.height = gh; const gx = gc.getContext('2d', { willReadFrequently: true }); gx.drawImage(bmp, 0, 0, gw, gh); const gp = gx.getImageData(0, 0, gw, gh).data; const gray = new Uint8Array(gw * gh); for (let i = 0; i < gw * gh; i++) gray[i] = (gp[i * 4] * 299 + gp[i * 4 + 1] * 587 + gp[i * 4 + 2] * 114) / 1000;
        res = buildFitted({ depth: depth.depth, w, h: hh, metric: depth.metric, maxDepth: md, rgb, gray: { data: gray, w: gw, h: gh } }, { kind, fovH: st.fov, camHeight: st.camH, gridW: { low: 256, std: 320, high: 400 }[st.detail] || 320, lines: st.lines, style: st.style });
      } else res = buildWhitebox({ depth: depth.depth, w, h: hh, metric: depth.metric, maxDepth: md, rgb }, { kind, fovH: st.fov, camHeight: st.camH, gridW: { low: 128, std: 192, high: 256 }[st.detail] || 192, relief: true });
      pg.set('生成模型…', 0.9); await new Promise((r) => setTimeout(r, 20));
      // 保存原图
      let image = { name: file.name, w: bmp.width, h: bmp.height, path: null };
      if (st.keepImage) { const ext = /\.png$/i.test(file.name) ? 'png' : /\.webp$/i.test(file.name) ? 'webp' : 'jpg'; const rel = `scenes/${safeName(file.name)}_${Date.now().toString(36)}.${ext}`; try { await fsx.mkdir('scenes'); await fsx.writeBytes(rel, new Uint8Array(await blob.arrayBuffer())); image.path = rel; } catch (e) { console.warn('保存原图失败', e); } }
      const model = new WhiteboxModel().fromBuild(res, image, { edges: false }); if (st.tidy) this.tidy(model); model.info = { ...res.stats, kind, ep: depth.ep, fovH: st.fov, style: st.style, ms: Math.round(performance.now() - t0) };
      this.install(model, { fresh: true });
      pg.close(); toast(`白模已生成：${model.prims.size} 个体块 · 用时 ${(model.info.ms / 1000).toFixed(1)} 秒`, 'ok', 3500);
      return model;
    } catch (e) { pg.close(); throw e; }
  }
  // 整理：移除悬空的小体块（窗户/树冠/招牌等），保持线稿干净
  tidy(model = this.wb) {
    if (!model) return 0; let n = 0;
    for (const p of [...model.prims.values()]) { const d = p.data; if (d.kind !== 'object' || d.sub === 'ceiling') continue; const [bot, top] = model.yRange(d); const fp = model.footprint(d).flat(); let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const [x, z] of fp) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } const dim = Math.max(top - bot, x1 - x0, z1 - z0); if (bot > 0.9 && dim < 2.4) { model.removePrim(d.id); model.prims.delete(d.id); n++; } }
    return n;
  }
  // 室内/室外判断：天空（顶部连通、平滑、偏亮/偏蓝）+ 天花板（顶部朝下的大平面）+ 远景比例
  guessKind(bmp, depth) {
    const sw = 96, sh = Math.max(8, Math.round(96 * bmp.height / bmp.width)); const cv = document.createElement('canvas'); cv.width = sw; cv.height = sh; const cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(bmp, 0, 0, sw, sh);
    const g = guessSceneKind({ data: cx.getImageData(0, 0, sw, sh).data, w: sw, h: sh }, depth); console.log('[whitebox] scene kind', g); return g.kind;
  }
  // ================= 装入场景 =================
  install(model, { fresh = false } = {}) {
    const vp = this.vp;
    for (const r of [...vp.cameras.values()]) if (r.tag === 'photo') vp.removeCamera(r.id);
    vp.setWhitebox(model); this.applyOpts();
    if (fresh) {
      const P = S.project; const c = model.camera; const ia = model.image ? model.image.w / model.image.h : c.aspect;
      P.aspect = nearestAspect(ia); vp.syncAspect(); const asp = ASPECTS[P.aspect];
      const fovV = deg(2 * Math.atan(Math.tan(rad(c.fovH) / 2) / asp));
      const rig = vp.addCamera({ name: '原图机位', fov: fovV, pos: c.pos, quat: model.cameraQuaternion().toArray(), tag: 'photo' }); S.activeCam = rig.id;
      // 默认的占位人偶/机位：未被改动时，把人偶放到原图机位前方的地面，并移除默认机位
      const def = [...vp.cameras.values()].find((r) => r.name === '机位1' && !r.keys.length && r.group.position.distanceTo(new THREE.Vector3(0, 1.45, 5.2)) < 0.01); if (def && vp.cameras.size > 1) vp.removeCamera(def.id);
      S.activeCam = rig.id; const ch0 = [...vp.characters.values()][0];
      if (ch0 && vp.characters.size === 1 && ch0.group.position.lengthSq() < 1e-6 && !ch0.clips.length) { const b = model.bounds(); const ext = Math.max(b.getSize(new THREE.Vector3()).z, 3); const fw = new THREE.Vector3(0, 0, -1).applyQuaternion(rig.group.quaternion); fw.y = 0; fw.normalize(); const d = clamp(ext * 0.3, 1.8, 4.5); const pp = new THREE.Vector3().fromArray(c.pos).addScaledVector(fw, d); ch0.group.position.set(pp.x, 0, pp.z); ch0.group.rotation.y = Math.atan2(c.pos[0] - pp.x, c.pos[2] - pp.z); }
      const prof = STYLE_PRESETS.clay; P.bg = prof.bg; vp.setBackground(P.bg); P.grid = false; vp.setGrid(false); applyStyle(prof);
      this.onModelLoaded(model, { overview: true });
      select('camera', rig.id); bus.emit('project-changed'); markDirty();
    }
  }
  onModelLoaded(model, { overview = false } = {}) {
    const vp = this.vp; const b = model.bounds(); const size = b.getSize(new THREE.Vector3()); const ctr = b.getCenter(new THREE.Vector3()); const R = Math.max(size.x, size.z, 4);
    this.extent = R; const fly = vp.fly; fly.setBase(clamp(R / 5, 1.5, 30)); fly.eye = clamp(model.camera?.pos?.[1] || 1.5, 1.2, 1.7); // 步行眼高按真人；俯拍图的原图机位可能很高
    vp.fitShadow(clamp(R * 0.9, 8, 80), new THREE.Vector3(ctr.x, 0, ctr.z)); vp.setGridSize(Math.max(20, Math.ceil(R * 2 / 10) * 10));
    vp.camera.far = Math.max(2000, R * 40); vp.camera.updateProjectionMatrix();
    if (overview && model.camera) { // 在原图机位后上方俯瞰整个白模
      const q = model.cameraQuaternion(); const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(q); fwd.y = 0; if (fwd.lengthSq() < 1e-4) fwd.set(0, 0, -1); fwd.normalize();
      const cp = new THREE.Vector3().fromArray(model.camera.pos); const tgt = ctr.clone().setY(Math.min(ctr.y, 1.2));
      const pos = cp.clone().addScaledVector(fwd, -R * 0.35).add(new THREE.Vector3(0, R * 0.5 + 1.5, 0)).add(new THREE.Vector3(-fwd.z, 0, fwd.x).multiplyScalar(R * 0.22));
      vp.camera.position.copy(pos); vp.orbit.target.copy(tgt); vp.orbit.update();
    }
    this.applyOpts(); this.hasPhotoImage(model);
    bus.emit('scene-changed'); bus.emit('whitebox');
  }
  async hasPhotoImage(model) {
    if (this.imgUrl) { URL.revokeObjectURL(this.imgUrl); this.imgUrl = null; } this.img.removeAttribute('src');
    const p = model?.image?.path; if (!p) return;
    try { const bytes = await fsx.readBytes(p); this.imgUrl = URL.createObjectURL(new Blob([bytes], { type: /png$/i.test(p) ? 'image/png' : /webp$/i.test(p) ? 'image/webp' : 'image/jpeg' })); this.img.src = this.imgUrl; } catch (e) { console.warn('原图读取失败', e); }
  }
  clear() { const vp = this.vp; if (!vp.wb) return; for (const r of [...vp.cameras.values()]) if (r.tag === 'photo') vp.removeCamera(r.id); vp.setWhitebox(null); select(null); this.hasPhotoImage(null); vp.setGridSize(40); markDirty(); bus.emit('whitebox'); }
  applyOpts() { const m = this.wb; if (!m) return; m.setPrimsVisible(this.opts.prims); m.setReliefVisible(this.opts.relief); }
  // ================= 原图叠加 =================
  updateOverlay() {
    const vp = this.vp; const rig = vp.getActiveRig(); const rc = vp.cameraRect;
    const on = this.opts.overlay && rc && rig && rig.tag === 'photo' && this.imgUrl && S.view === 'camera';
    if (!on) { if (this.img.style.display !== 'none') this.img.style.display = 'none'; return; }
    const s = this.img.style; s.display = 'block'; s.left = rc.x + 'px'; s.top = rc.y + 'px'; s.width = rc.w + 'px'; s.height = rc.h + 'px'; s.right = 'auto'; s.bottom = 'auto'; s.inset = 'auto'; s.objectFit = 'fill'; s.opacity = this.opts.overlayOpacity;
    s.left = rc.x + 'px'; s.top = rc.y + 'px';
  }
  // ================= 漫游碰撞 =================
  setupCollision() {
    const fly = this.vp.fly; const R = 0.28;
    const blocked = (x, z, y) => {
      const m = this.wb; if (!m || !this.opts.collision) return false;
      for (const p of m.prims.values()) {
        const d = p.data; if (d.kind === 'floor' || d.kind === 'ceiling' || d.sub === 'ceiling') continue;
        const [lo, hi] = m.yRange(d); if (hi < 0.3 || lo > y) continue;
        if (d.type === 'cyl') { if (Math.hypot(x - d.c[0], z - d.c[2]) < d.r + R) return true; continue; }
        if (d.type === 'box') { const dx = x - d.c[0], dz = z - d.c[2], c = Math.cos(d.ry || 0), s = Math.sin(d.ry || 0); const lx = dx * c - dz * s, lz = dx * s + dz * c; if (Math.abs(lx) < d.s[0] / 2 + R && Math.abs(lz) < d.s[2] / 2 + R) return true; continue; }
        for (const fp of m.footprint(d)) if (fp.length >= 3 && polyHit(fp, x, z, R)) return true;
      }
      return false;
    };
    fly.collide = (pos, prev) => {
      if (fly.mode !== 'walk' || !this.opts.collision || !this.wb) return; const y = Math.max(0.5, pos.y);
      if (blocked(prev.x, prev.z, y)) return;           // 已经在体块内：允许走出来
      if (!blocked(pos.x, pos.z, y)) return;
      if (!blocked(pos.x, prev.z, y)) { pos.z = prev.z; return; }
      if (!blocked(prev.x, pos.z, y)) { pos.x = prev.x; return; }
      pos.x = prev.x; pos.z = prev.z;
    };
  }
  // ================= 体块编辑 =================
  ensureModel() { if (!this.wb) { const m = new WhiteboxModel(); m.camera = null; this.vp.setWhitebox(m); this.applyOpts(); } return this.wb; }
  addPrim(type = 'box') {
    const vp = this.vp; const m = this.ensureModel(); const d = new THREE.Vector3(); vp.camera.getWorldDirection(d); d.y = 0; if (d.lengthSq() < 1e-4) d.set(0, 0, -1); d.normalize();
    const dist = clamp((this.extent || 6) * 0.25, 2, 5); const p = vp.camera.position.clone().addScaledVector(d, dist); p.y = 0;
    const data = type === 'cyl' ? { type: 'cyl', kind: 'object', c: [p.x, 0.5, p.z], r: 0.4, h: 1, ry: 0 } : { type: 'box', kind: 'object', c: [p.x, 0.5, p.z], s: [1, 1, 1], ry: 0 };
    m.addPrim(data); select('wb', data.id); markDirty(); bus.emit('scene-changed'); return data;
  }
  // 白模资产库：在视线前方地面放置一个程序化道具/建筑（正面朝向当前视角，15° 吸附）
  addProp(kind) {
    const vp = this.vp; const m = this.ensureModel(); const pt = vp.groundAhead(-0.05, 120); const ry0 = Math.atan2(vp.camera.position.x - pt.x, vp.camera.position.z - pt.z); const ry = Math.round(ry0 / (Math.PI / 12)) * (Math.PI / 12);
    const d = addPropToModel(m, kind, pt, ry); select('wb', d.id); markDirty(); bus.emit('scene-changed'); toast(`已添加白模资产：${PROP_LABEL[kind] || kind}`, 'ok', 1400); return d;
  }
  duplicatePrim(id) { const p = this.wb?.prims.get(id); if (!p) return; const d = JSON.parse(JSON.stringify(p.data)); delete d.id; d.c[0] += 0.6; d.c[2] += 0.6; d.kind = d.kind === 'wall' ? 'wall' : 'object'; this.wb.addPrim(d); select('wb', d.id); markDirty(); }
  deletePrim(id) { if (!this.wb?.prims.has(id)) return; this.wb.removePrim(id); if (S.sel.id === id) select(null); markDirty(); bus.emit('scene-changed'); }
  snapToGround(id) { const p = this.wb?.prims.get(id); if (!p) return; const d = p.data; d.c[1] = d.type === 'cyl' ? d.h / 2 : d.type === 'piece' ? (d.hb || 0) * d.s[1] : d.s[1] / 2; this.wb.updatePrim(id); p.mesh.position.fromArray(d.c); markDirty(); this.vp.attachGizmo(); }
  jumpToPhotoCamera({ walk = true } = {}) {
    const vp = this.vp; const rig = [...vp.cameras.values()].find((r) => r.tag === 'photo'); if (!rig) return toast('没有原图机位', 'err');
    vp.camera.position.copy(rig.group.position); vp.camera.quaternion.copy(rig.group.quaternion); const e = new THREE.Euler().setFromQuaternion(rig.group.quaternion, 'YXZ'); vp.camera.quaternion.setFromEuler(new THREE.Euler(e.x, e.y, 0, 'YXZ'));
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(vp.camera.quaternion); vp.orbit.target.copy(vp.camera.position).addScaledVector(f, 3); vp.orbit.update(); if (walk) vp.fly.setMode('walk'); bus.emit('mode');
  }
  setStyle(key) { const pr = STYLE_PRESETS[key]; applyStyle(pr); S.project.bg = pr.bg; this.vp.setBackground(pr.bg); markDirty(); bus.emit('scene-changed'); }
  async exportGLB() {
    const m = this.wb; if (!m) return; const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
    const g = new THREE.Group(); for (const p of m.prims.values()) { const me = new THREE.Mesh(p.mesh.geometry, p.mesh.material); me.position.copy(p.mesh.position); me.rotation.copy(p.mesh.rotation); me.scale.copy(p.mesh.scale); me.name = `${p.data.kind}_${p.data.type}`; g.add(me); }
    const buf = await new GLTFExporter().parseAsync(g, { binary: true }); const name = (m.image?.name ? safeName(m.image.name) : 'whitebox') + '.glb';
    const path = await fsx.saveAs(name, new Uint8Array(buf), { filters: [{ name: 'glTF 二进制', extensions: ['glb'] }], dir: 'exports' }); if (path !== null) toast('已导出白模 GLB', 'ok');
  }
  // ================= 面板 =================
  buildPanel() {
    const vp = this.vp; const m = this.wb; const box = h('div');
    box.append(h('div', { class: 'grid2' },
      h('button', { class: 'btn primary block', onclick: () => App.cmd('import-scene') }, icon('image', 14), m ? '导入新场景图' : '导入场景图'),
      h('button', { class: 'btn block', onclick: () => { this.addPrim('box'); }, title: '在前方地面添加一个盒体' }, icon('box', 14), '添加盒体'),
      h('button', { class: 'btn block', onclick: () => { this.addPrim('cyl'); } }, icon('cylinder', 14), '添加圆柱'),
      h('button', { class: 'btn block', title: '房屋、街道、桥、台阶、车辆、树木、家具…', onclick: () => App.cmd('prop-library') }, icon('building', 14), '白模资产库'),
      m && m.prims.size ? h('button', { class: 'btn block', onclick: () => this.exportGLB() }, icon('download', 14), '导出 GLB') : h('span')));
    if (!m || !m.prims.size) { box.append(h('div', { class: 'hint', style: { marginTop: '8px' } }, '导入一张场景图（室内/室外照片、效果图、截图均可），自动生成带轮廓线的白模，然后用 W A S D 在其中行走，随处放置摄像机和人偶。')); return box; }
    const inf = m.info || {};
    if (m.camera) box.append(h('div', { class: 'hint', style: { margin: '8px 0', lineHeight: 1.7 } }, `${m.image?.name || '白模'} · ${m.prims.size} 个体块 · ${{ boxes: '简洁盒体', fitted: '贴合轮廓', guide: '引导视频' }[inf.style] || '引导视频'}`, h('br'), `${inf.kind === 'outdoor' ? '室外' : '室内'} · 拍摄高度 ${(inf.camHeight || 0).toFixed(2)} m · FOV ${inf.fovH || '-'}° · 俯仰 ${inf.pitchDeg != null ? inf.pitchDeg.toFixed(0) : '-'}°`));
    else box.append(h('div', { class: 'hint', style: { margin: '8px 0', lineHeight: 1.7 } }, `手动搭建的白模 · ${m.prims.size} 个体块`));
    box.append(h('div', { class: 'grid2' },
      m.camera ? h('button', { class: 'btn block', onclick: () => this.jumpToPhotoCamera() }, icon('footprints', 14), '站到原图机位') : null,
      h('button', { class: 'btn block', onclick: () => { vp.frameSelection(); } }, icon('maximize', 14), '俯瞰全景'),
      h('button', { class: 'btn danger block', onclick: () => { this.clear(); } }, icon('trash', 14), '清除白模'),
      h('button', { class: 'btn block', title: '移除悬空的小碎块', onclick: () => { const n = this.tidy(); markDirty(); bus.emit('scene-changed'); toast(`已移除 ${n} 个悬空碎块`, 'ok', 1800); this.rerender(); } }, icon('wand', 14), '整理碎块')));
    box.append(h('div', { class: 'lbl', style: { marginTop: '10px' } }, '显示'));
    const row = h('div'); row.append(
      checkField('显示体块（盒体/圆柱）', this.opts.prims, (v) => { this.opts.prims = v; this.applyOpts(); }),
      m._rel ? checkField('显示深度起伏壳（贴合照片的原始形状）', this.opts.relief, (v) => { this.opts.relief = v; this.applyOpts(); }) : h('span'),
      checkField('显示原图线条（地面/天花板/体块上的细节线）', m.showDetail !== false, (v) => { m.setDetailVisible(v); }),
      checkField('漫游碰撞（步行模式下不穿墙/物体）', this.opts.collision, (v) => { this.opts.collision = v; }),
      checkField('在“原图机位”视角叠加原照片', this.opts.overlay, (v) => { this.opts.overlay = v; }),
      sliderField('原图叠加透明度', this.opts.overlayOpacity, { min: 0, max: 1, step: 0.05, onInput: (v) => { this.opts.overlayOpacity = v; } }));
    box.append(row);
    box.append(h('div', { class: 'lbl', style: { marginTop: '8px' } }, '样式'), h('div', { class: 'grid3' }, Object.entries(STYLE_PRESETS).map(([k, p]) => h('div', { class: 'chip', onclick: () => { this.setStyle(k); this.rerender(); } }, p.name))));
    box.append(colorField('线条颜色', STYLE.line, (v) => applyStyle({ line: v }), markDirty), sliderField('线条粗细 (px)', STYLE.lineWidth, { min: 0.5, max: 5, step: 0.1, digits: 1, onInput: (v) => applyStyle({ lineWidth: v }) }),
      colorField('体块颜色', STYLE.clay, (v) => applyStyle({ clay: v }), markDirty), colorField('墙面颜色', STYLE.clayWall, (v) => applyStyle({ clayWall: v }), markDirty), colorField('地面颜色', STYLE.clayFloor, (v) => applyStyle({ clayFloor: v }), markDirty));
    return box;
  }
  rerender() { App.panels?.renderRight(); }
}
