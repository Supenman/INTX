// 3D导演台 - 入口：组装各模块、顶栏/工具栏、命令分发
import * as THREE from 'three';
import { S, bus, App, select, markDirty, ASPECTS } from './state.js';
import { h, icon, $, toast, modal, confirmBox, promptBox, clamp, uid } from './util.js';
import { Viewport } from './viewport.js';
import { Library } from './library.js';
import { Timeline } from './timeline.js';
import { Panels } from './panels.js';
import { History, saveProject, listProjects, openProject, deleteProject, clearScene } from './project.js';
import { WhiteboxController } from './whitebox/controller.js';
import { Minimap } from './whitebox/minimap.js';
import { Pip } from './pip.js';
import { exportVideo, snapshotPNG } from './export-video.js';
import { POSE_PRESETS, presetPoseData } from './poses.js';
import * as fsx from './fsapi.js';
import { PathEditor } from './pathedit.js';
import { openPathManager, followMove } from './pathops.js';
import { PROP_CATALOG } from './props.js';
import { AIPanel } from './ai/panel.js';
import { initI18n, getLanguage, setLanguage, translate as tr } from './i18n.mjs';

const DEFAULT_PROJECT = () => ({ name: '未命名项目', fps: 24, duration: 6, loop: false, aspect: '16:9', width: 1280, bg: '#161a22', grid: true, shadows: true, autoKey: false });

async function boot() {
  initI18n();
  const vp = App.vp = new Viewport($('#viewport'));
  App.lib = new Library(); App.tl = new Timeline($('#timeline')); App.history = new History(); App.wbc = new WhiteboxController(vp);
  App.pathEd = vp.pathEd = new PathEditor(vp);
  App.minimap = new Minimap($('#center')); App.pip = new Pip($('#center')); App.panels = new Panels();
  App.ai = new AIPanel();
  defineCommands(); buildTopbar(); buildToolbar(); buildHud();
  bus.on('cmd', (name, arg) => App.cmd(name, arg));
  // 变换结果回写
  bus.on('object-change', () => {
    // 白模体块：拖动手柄时把网格变换同步回数据（碰撞、小地图、撤销、保存都读数据）；圆柱的缩放要重建网格，留到松手时处理
    if (S.sel.kind === 'wb') { const p = vp.wb?.prims.get(S.sel.id); if (p && p.data.type !== 'cyl') vp.wb.syncFromMesh(S.sel.id); return; }
    if (S.sel.kind === 'character' && S.tool === 'pose' && S.sel.bone) { const ch = vp.characters.get(S.sel.id); if (!ch) return; const b = S.sel.bone; ch.pose[b].copy(ch.bones[b].quaternion); if (b === 'Hips') ch.hipsPos.copy(ch.bones.Hips.position); App.tl.evaluate(S.time); }
  });
  bus.on('transform-end', () => {
    if (S.sel.kind === 'wb' && vp.wb?.prims.has(S.sel.id)) { vp.wb.syncFromMesh(S.sel.id); vp.attachGizmo(); return; }
    // 带运动轨道的对象被挪动 → 整条轨道跟着平移；静止的跟随机位 → 更新跟随基准
    const o = S.sel.kind === 'character' ? vp.characters.get(S.sel.id) : S.sel.kind === 'camera' ? vp.cameras.get(S.sel.id) : null;
    if (o && o.cam && o.trackMode === 'lock') { const ch = vp.characters.get(o.track.charId); if (ch) { o.relock(ch, S.time); App.tl.evaluate(S.time); } }   // 定点跟拍：挪动机位 = 重新设定相对位置
    else if (o && S.tool !== 'pose' && o.path && followMove(o)) App.tl.evaluate(S.time); else if (o && o.cam && o.track?.follow && !o.keys.length) o.rebase();
    if (S.project.autoKey && S.sel.kind === 'camera') { const rig = vp.cameras.get(S.sel.id); if (rig && !rig.path) { rig.addKey(S.time); bus.emit('keys-changed'); App.tl.renderBody(); } }
  });
  // 记录最后一次点击发生在时间轴还是别处：Delete 键据此决定删除“时间轴里选中的片段/关键帧”还是“场景里选中的对象”
  window.addEventListener('pointerdown', (e) => { App.lastPointer = e.target?.closest?.('#timeline') ? 'timeline' : 'other'; }, true);
  window.addEventListener('keydown', (e) => {
    const t = e.target; if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); App.cmd(e.shiftKey ? 'redo' : 'undo'); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); App.cmd('redo'); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); App.cmd('save'); }
    else if (e.key === 'Tab') { e.preventDefault(); App.cmd('toggle-view'); }
  });
  // 拖放：图片 → 场景图；fbx/glb/json → 动作库
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', async (e) => {
    e.preventDefault(); const files = [...(e.dataTransfer?.files || [])]; if (!files.length) return;
    const imgs = files.filter((f) => /\.(png|jpe?g|webp|bmp)$/i.test(f.name)), acts = files.filter((f) => /\.(fbx|glb|gltf|json)$/i.test(f.name));
    if (imgs.length) { const f = imgs[0]; App.wbc.importImage({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) }); }
    if (acts.length) { const list = []; for (const f of acts) list.push({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) }); const res = await App.lib.importFiles(list, '导入'); toast(`已导入 ${res.filter((r) => typeof r === 'string').length} 个动作`, 'ok'); App.panels.openCats.add('导入'); App.panels.renderRight(); }
  });
  vp.fly.on('mode', () => syncToolbar()); vp.fly.on('speed', () => {});
  bus.on('dirty', syncTop); bus.on('project-changed', () => { syncTop(); syncToolbar(); vp.syncAspect(); }); bus.on('history', syncTop); bus.on('active-cam', syncTop); bus.on('ai-panel', syncTop);
  await App.lib.scan(); App.lib.scanPoses();
  newScene(true); App.history.reset(); S.dirty = false;
  vp.start(); syncTop(); syncToolbar();
  window.__app = { App, S, bus, THREE, select };
  if (new URLSearchParams(location.search).has('selftest')) import('./selftest.js').then((m) => m.runSelfTest()).catch((e) => console.error('selftest', e));
  fsx.info().then((i) => { if (i && i.version) document.title = `3D导演台 ${i.version}`; }).catch(() => {});
}

// ---------------- 默认场景 ----------------
function initCharacter(ch) { ch.setPoseEuler(presetPoseData(POSE_PRESETS[0])); for (const s of ['Left', 'Right']) ch.setHandCurl(s, 0.25); }
function newScene(first = false) {
  const vp = App.vp; clearScene(); S.project = DEFAULT_PROJECT(); S.time = 0; S.playing = false; S.view = 'director';
  vp.setBackground(S.project.bg); vp.setGrid(true); vp.setShadows(true); vp.setGridSize(40); vp.fitShadow(14); vp.fly.setBase(3.5); vp.fly.eye = 1.6; vp.fly.setMode('fly');
  const ch = vp.addCharacter(); initCharacter(ch);
  const rig = vp.addCamera({ name: '机位1', fov: 40 }); rig.group.position.set(0, 1.45, 5.2); rig.lookAt(new THREE.Vector3(0, 1.0, 0)); S.activeCam = rig.id;
  vp.camera.position.set(3.4, 2.2, 5.6); vp.orbit.target.set(0, 0.95, 0); vp.orbit.update(); select(null);
  App.tl.zoomFit = true; App.tl.layout(); App.tl.evaluate(0); bus.emit('project-changed'); bus.emit('scene-changed'); if (!first) { App.history.reset(); S.dirty = false; syncTop(); }
}

// ---------------- 命令 ----------------
function defineCommands() {
  const vp = App.vp;
  App.cmd = async (name, arg) => {
    switch (name) {
      case 'add-character': { const ch = vp.addCharacter(); initCharacter(ch); const t = vp.orbit.target; if (!vp.wb) ch.group.position.set(ch.group.position.x, 0, ch.group.position.z); select('character', ch.id); App.tl.evaluate(S.time); break; }
      case 'init-character': initCharacter(arg); App.tl.evaluate(S.time); break;
      case 'duplicate-character': { const src = vp.characters.get(S.sel.id); if (!src) break; const j = src.toJSON(); const ch = vp.addCharacter({ name: src.name + ' 副本', color: src.color }); const nj = { ...j, id: ch.id, name: ch.name, pos: [j.pos[0] + 0.9, j.pos[1], j.pos[2]], clips: j.clips.map((c) => ({ ...c, id: uid('ci') })) }; ch.fromJSON(nj); select('character', ch.id); App.tl.evaluate(S.time); markDirty(); break; }
      case 'place-camera': if (S.view === 'camera') { toast('请先切换到“导演视角”再放置摄像机', 'info'); break; } vp.placeCameraHere(); toast('已在当前视角放置摄像机（拖动小地图 / 视口中的摄像机可调整）', 'ok', 1800); break;
      case 'place-mannequin': { if (S.view === 'camera') break; const ch = vp.placeMannequinAhead(); initCharacter(ch); App.tl.evaluate(S.time); break; }
      case 'add-key': { const rig = (S.sel.kind === 'camera' ? vp.cameras.get(S.sel.id) : null) || vp.getActiveRig(); if (!rig) { toast('没有摄像机', 'err'); break; } rig.addKey(S.time); const e = Math.max(S.project.duration, 0); markDirty(); App.tl.renderBody(); bus.emit('keys-changed'); toast(`${rig.name}：已在 ${S.time.toFixed(2)}s 打关键帧`, 'ok', 1200); break; }
      case 'add-cut': { const rig = (S.sel.kind === 'camera' ? vp.cameras.get(S.sel.id) : null) || vp.getActiveRig(); if (!rig) { toast('没有摄像机', 'err'); break; } const ex = S.cuts.find((c) => Math.abs(c.t - S.time) < 1e-3); if (ex) ex.camId = rig.id; else S.cuts.push({ id: uid('cut'), t: S.time, camId: rig.id }); if (!S.cuts.some((c) => c.t <= 1e-3)) S.cuts.push({ id: uid('cut'), t: 0, camId: S.activeCam || rig.id }); S.cuts.sort((a, b) => a.t - b.t); markDirty(); App.tl.renderBody(); App.tl.evaluate(S.time); toast(`镜头切换：${S.time.toFixed(2)}s → ${rig.name}`, 'ok', 1400); break; }
      case 'delete': { const { kind, id } = S.sel; if ((App.lastPointer === 'timeline' || !kind) && App.tl.deleteSelected()) break; if (kind === 'character') vp.removeCharacter(id); else if (kind === 'camera') vp.removeCamera(id); else if (kind === 'wb') App.wbc.deletePrim(id); break; }
      case 'delete-timeline': if (!App.tl.deleteSelected()) toast('先在时间轴上选中动作片段 / 关键帧 / 镜头切换', 'info'); break;
      case 'import-scene': await App.wbc.importImage(); break;
      case 'export-video': await exportVideo(); break;
      case 'snapshot': await snapshotPNG(); break;
      case 'undo': App.history.undo(); break;
      case 'redo': App.history.redo(); break;
      case 'new': { if (S.dirty && !(await confirmBox('当前项目有未保存的修改，确定新建项目吗？', { title: '新建项目', danger: true, ok: '不保存，新建' }))) break; newScene(); break; }
      case 'save': await doSave(); break;
      case 'projects': await showProjects(); break;
      case 'toggle-view': { if (S.view === 'director') { if (!vp.cameras.size) { toast('请先添加摄像机', 'err'); break; } S.view = 'camera'; } else S.view = 'director'; syncToolbar(); syncTop(); break; }
      case 'toggle-minimap': S.minimap = !S.minimap; App.minimap.setVisible(S.minimap); syncToolbar(); break;
      case 'toggle-pip': S.pip = !S.pip; syncToolbar(); break;
      case 'path-draw': App.pathEd.start('draw'); syncToolbar(); break;
      case 'path-point': App.pathEd.start('point'); syncToolbar(); break;
      case 'path-manager': App.pathEd.stop(); openPathManager(); break;
      case 'prop-library': { if (S.view === 'camera') { S.view = 'director'; syncToolbar(); syncTop(); } let m; const body = PROP_CATALOG.map(([g, list]) => [h('div', { class: 'lbl', style: { marginTop: '6px' } }, g), h('div', { class: 'grid3' }, list.map(([k, n]) => h('div', { class: 'chip', onclick: () => { App.wbc.addProp(k); m.close(); } }, n)))]).flat();
        m = modal({ title: '白模资产库', width: 520, body: [h('div', { class: 'hint', style: { marginBottom: '6px', lineHeight: 1.7 } }, '程序化白模，真实米制尺寸；放在视线前方的地面上、正面朝向当前视角。放置后可像其它体块一样移动 / 旋转 / 缩放、复制，并参与步行碰撞与小地图。'), ...body], buttons: [{ label: '关闭' }] }); break; }
    }
  };
}
async function doSave(as = false) {
  let name = S.project.name; if (as || !name || name === '未命名项目') { name = await promptBox('项目名称', name === '未命名项目' ? '我的分镜' : name, { title: '保存项目' }); if (!name) return; }
  try { const n = await saveProject(name); toast(`已保存：projects/${n}.json`, 'ok'); syncTop(); } catch (e) { console.error(e); toast('保存失败：' + e.message, 'err'); }
}
async function showProjects() {
  const list = await listProjects(); const box = h('div');
  const draw = () => { box.replaceChildren(...(list.length ? list.map((p) => h('div', { class: 'item', onclick: async () => { m.close(); if (S.dirty && !(await confirmBox('当前项目有未保存的修改，仍要打开吗？', { danger: true, ok: '不保存，打开' }))) return; try { await openProject(p.name); toast(`已打开：${p.name}`, 'ok'); } catch (e) { toast('打开失败：' + e.message, 'err'); } } }, icon('film', 15), h('span', { class: 'nm' }, p.name), h('span', { class: 'hint' }, new Date(p.mtime).toLocaleString()), h('button', { class: 'icon-btn', title: '删除', onclick: async (e) => { e.stopPropagation(); if (await confirmBox(`删除项目 “${p.name}” ？`, { danger: true })) { await deleteProject(p.name); list.splice(list.indexOf(p), 1); draw(); } } }, icon('trash', 15)))) : [h('div', { class: 'empty' }, '还没有保存的项目')])); };
  const m = modal({ title: '项目列表', width: 520, body: box, buttons: [{ label: '打开项目文件夹', onClick: () => { fsx.showItem('projects'); return false; }, keep: true }, { label: '关闭' }] }); draw();
}

// ---------------- 顶栏 ----------------
let nameEl, segDir, segCam, btnUndo, btnRedo, btnAI;
function buildTopbar() {
  const top = $('#topbar'); const B = (ic, label, fn, cls = 'btn', title) => h('button', { class: cls, title, onclick: fn }, icon(ic, 15), label);
  nameEl = h('button', { class: 'proj-name', title: '点击重命名', onclick: async () => { const n = await promptBox('项目名称', S.project.name, { title: '重命名项目' }); if (n) { S.project.name = n; markDirty(); syncTop(); } } });
  segDir = h('button', { class: 'on', onclick: () => { S.view = 'director'; syncToolbar(); syncTop(); } }, '导演视角'); segCam = h('button', { onclick: () => { if (S.view !== 'camera') App.cmd('toggle-view'); } }, '机位视角');
  btnUndo = h('button', { class: 'icon-btn', title: '撤销 (Ctrl+Z)', onclick: () => App.cmd('undo') }, icon('undo', 17)); btnRedo = h('button', { class: 'icon-btn', title: '重做 (Ctrl+Shift+Z)', onclick: () => App.cmd('redo') }, icon('redo', 17));
  const controls = h('div', { class: 'topbar-controls' }, B('plus', '新建', () => App.cmd('new'), 'btn', '新建项目'), nameEl, h('div', { class: 'seg', title: 'Tab 切换' }, segDir, segCam), btnUndo, btnRedo, h('span', { class: 'spacer' }),
    btnAI = B('wand', 'AI 导演', () => App.ai.toggle(), 'btn', '用一句话描述镜头：AI 摆人物、走位、动作、机位和切镜'), B('image', '导入场景图', () => App.cmd('import-scene'), 'btn primary', '导入一张场景图，自动生成白模'), B('save', '保存项目', () => doSave(), 'btn', 'Ctrl+S'), B('folder', '项目列表', () => App.cmd('projects')), B('camera', '截图', () => App.cmd('snapshot'), 'btn', '当前机位 PNG'), B('film', '导出视频', () => App.cmd('export-video'), 'btn green', '导出 MP4'));
  const developerSite = h('button', { id: 'developer-site', type: 'button', class: 'btn developer-site-btn', title: '在默认浏览器中打开 https://www.goodhub.ai/', onclick: async () => {
    try {
      if (window.studio) await window.studio.openExternal('https://www.goodhub.ai/');
      else window.open('https://www.goodhub.ai/', '_blank', 'noopener,noreferrer');
    } catch (e) { toast('无法打开开发者网站：' + e.message, 'err'); }
  } }, '访问开发者网站', h('span', { 'aria-hidden': 'true' }, '↗'));
  const language = h('select', { id: 'interface-language', class: 'select interface-language', 'aria-label': '界面语言', title: '界面语言', onchange: () => setLanguage(language.value) },
    h('option', { value: 'zh-CN' }, '中文'), h('option', { value: 'en' }, 'English'));
  language.value = getLanguage();
  window.addEventListener('studio:languagechange', syncTop);
  top.append(h('div', { class: 'logo' }, h('i'), '3D导演台'), controls, language, developerSite);
}
function syncTop() {
  if (!nameEl) return; nameEl.replaceChildren(h('small', null, '项目'), h('span', { style: { fontWeight: 600 } }, (S.project.name === '未命名项目' ? tr(S.project.name) : S.project.name) + (S.dirty ? ' •' : '')));
  btnAI?.classList.toggle('on', !!App.ai?.open);
  segDir.className = S.view === 'director' ? 'on' : ''; segCam.className = S.view === 'camera' ? 'on' : ''; btnUndo.style.opacity = App.history?.canUndo ? 1 : 0.35; btnRedo.style.opacity = App.history?.canRedo ? 1 : 0.35;
}

// ---------------- 视口工具栏 ----------------
let tbBtns = {};
function buildToolbar() {
  const tb = $('#vp-toolbar'); const vp = App.vp;
  const mk = (key, ic, title, fn) => { const b = h('button', { title, onclick: fn }, icon(ic, 17)); tbBtns[key] = b; return b; };
  tb.append(mk('translate', 'move', '移动 (1)', () => vp.setTool('translate')), mk('rotate', 'rotate', '旋转 (2)', () => vp.setTool('rotate')), mk('scale', 'scale', '缩放 (3)', () => vp.setTool('scale')), mk('pose', 'user', '姿势 (4)：单击关节 = 旋转环 · 拖动关节 = IK 联动', () => { if (S.sel.kind !== 'character') { const c = [...vp.characters.values()][0]; if (c) select('character', c.id); } vp.setTool('pose'); }),
    h('span', { class: 'sep' }),
    mk('addchar', 'userPlus', '添加人偶 (P：放在视线前方的地面)', () => App.cmd('place-mannequin')), mk('addcam', 'camera', '在当前视角放置摄像机 (C)', () => App.cmd('place-camera')), mk('addbox', 'box', '添加盒体', () => App.wbc.addPrim('box')), mk('addcyl', 'cylinder', '添加圆柱', () => App.wbc.addPrim('cyl')), mk('props', 'building', '白模资产库：房屋、街道、桥、台阶、车辆、树木、家具…（放在视线前方地面）', () => App.cmd('prop-library')),
    h('span', { class: 'sep' }),
    mk('pathDraw', 'pathDraw', '画线轨道：选中角色/摄像机后，在地面上按住拖动画出运动路线', () => App.cmd('path-draw')), mk('pathPoint', 'pathPoint', '逐点轨道：选中角色/摄像机后逐点单击，双击或 Enter 完成（摄像机可用 H/V/斜向 控制高度）', () => App.cmd('path-point')), mk('pathMgr', 'route', '轨道管理：查看 / 批量删除运动轨道', () => App.cmd('path-manager')),
    h('span', { class: 'sep' }),
    mk('fly', 'footprints', '步行 / 飞行模式切换（步行锁定眼高并带碰撞）', () => { vp.fly.setMode(vp.fly.mode === 'walk' ? 'fly' : 'walk'); }), mk('frame', 'maximize', '聚焦所选 / 全景 (F)', () => vp.frameSelection()), mk('grid', 'grid', '网格 (G)', () => { S.project.grid = !S.project.grid; vp.setGrid(S.project.grid); markDirty(); syncToolbar(); }),
    mk('minimap', 'map', '小地图', () => App.cmd('toggle-minimap')), mk('pip', 'video', '机位预览小窗', () => App.cmd('toggle-pip')));
  bus.on('tool', syncToolbar); bus.on('selection', syncToolbar); bus.on('path-mode', syncToolbar);
}
function syncToolbar() {
  const vp = App.vp; if (!vp) return; const on = (k, v) => tbBtns[k] && tbBtns[k].classList.toggle('on', !!v);
  for (const t of ['translate', 'rotate', 'scale', 'pose']) on(t, S.tool === t); on('pathDraw', App.pathEd?.mode === 'draw'); on('pathPoint', App.pathEd?.mode === 'point'); on('fly', vp.fly.mode === 'walk'); on('grid', S.project.grid); on('minimap', S.minimap); on('pip', S.pip);
  $('#vp-toolbar').style.display = S.view === 'camera' ? 'none' : ''; App.minimap?.setVisible(S.minimap && S.view !== 'camera');
}

// ---------------- HUD ----------------
function buildHud() {
  const hud = $('#hud'); const vp = App.vp; const chip = h('div', { class: 'hud-chip', style: { display: 'none' } }); const camChip = h('div', { class: 'hud-chip', style: { display: 'none' } }); hud.append(camChip, chip);
  bus.on('frame', () => {
    const show = S.view !== 'camera' && vp.fly.showHud(); chip.style.display = show ? '' : 'none'; if (show) { const label = tr(vp.fly.hudText()); if (chip.textContent !== label) chip.textContent = label; }
    if (S.view === 'camera') { const r = vp.getActiveRig(); camChip.style.display = ''; camChip.innerHTML = ''; camChip.append(h('b', null, '机位视角'), ` · ${r ? r.name : '—'} · ${Math.round(r?.focalLength || 0)}mm · ${S.project.aspect}`); } else camChip.style.display = 'none';
  });
}

boot().catch((e) => { console.error(e); document.body.append(h('pre', { style: { position: 'fixed', inset: '20px', background: '#300', color: '#fcc', padding: '16px', zIndex: 999, overflow: 'auto', userSelect: 'text' } }, '启动失败：\n' + (e.stack || e))); });
