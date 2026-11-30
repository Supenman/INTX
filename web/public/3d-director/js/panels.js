// 左侧(对象/动作片段) + 右侧(属性/姿势/手指/动作/运镜/场景) 面板
import * as THREE from 'three';
import { S, bus, App, select, markDirty, ASPECTS } from './state.js';
import { h, icon, $, clamp, numField, vec3Field, sliderField, checkField, colorField, selectField, toast, promptBox, confirmBox, modal, deg, rad, fmtTime, uid } from './util.js';
import { BONE_LABELS, BONE_GROUPS, FINGER_NAMES, FINGER_LABELS } from './mannequin.js';
import { poseOverride, freePoseTime } from './posedit.js';
import { IK_DEPTH_LABEL } from './ik.js';
import { CHAR_COLORS } from './character.js';
import { POSE_PRESETS, presetPoseData, HAND_PRESETS } from './poses.js';
import { EASE_LABELS, MOVE_PRESETS, MOVE_GROUPS, makeMotionKeys, CAM_COLORS } from './camrig.js';
import { PATH_SPEEDS, PATH_EASES } from './path.js';
import { retime, deletePath, fitSpeed, syncAutoClip, pathSpeed, isCam, openPathManager } from './pathops.js';
import { SHOT_PRESETS, applyShot } from './shots.js';
import { PROP_LABEL } from './props.js';
import { PathTrack } from './path.js';
import { Clip } from './clip.js';
import * as fsx from './fsapi.js';

const setVec = (field, a) => field.querySelector('.vec3')?.set(a);
const eulerDeg = (q) => { const e = new THREE.Euler().setFromQuaternion(q, 'XYZ'); return [deg(e.x), deg(e.y), deg(e.z)]; };

export class Panels {
  constructor() {
    this.left = $('#left'); this.right = $('#right'); this.rtab = 'props'; this.rtabCam = 'props'; this.live = []; this.q = ''; this.actionQ = ''; this.openCats = new Set(['内置动作']); this.sceneMode = false; this.selBone = null;
    const rl = () => this.renderLeft(), rr = () => this.renderRight();
    bus.on('selection', () => { this.sceneMode = S.sel.kind == null ? this.sceneMode : false; rl(); rr(); }); bus.on('scene-changed', () => { rl(); rr(); }); bus.on('clips-changed', rl); bus.on('library', () => { if (this.rtab === 'actions') rr(); });
    bus.on('project-changed', () => { rl(); rr(); }); bus.on('keys-changed', () => { if (S.sel.kind === 'camera') rr(); }); bus.on('active-cam', rl); bus.on('tool', (t) => { if (S.sel.kind !== 'character') return; if (t === 'pose' && this.rtab !== 'pose') { this.rtab = 'pose'; rr(); } else if (t !== 'pose' && this.rtab === 'pose') { this.rtab = 'props'; rr(); } });
    bus.on('paths', () => { if (S.sel.kind === 'character' || S.sel.kind === 'camera') this.renderRight(); }); bus.on('object-change', () => this.live.forEach((f) => f())); bus.on('transform-end', () => this.live.forEach((f) => f())); bus.on('time', () => { if (this._timeUpd) this._timeUpd(); }); bus.on('pose-override', () => { if (S.sel.kind === 'character' && this.rtab === 'pose') this.renderRight(); }); bus.on('pose-opts', () => { if (S.sel.kind === 'character' && this.rtab === 'pose' && !this._poseOptLock) this.renderRight(); });
    this.renderLeft(); this.renderRight();
  }
  get vp() { return App.vp; }
  get ch() { return S.sel.kind === 'character' ? this.vp.characters.get(S.sel.id) : null; }
  // ================= 左侧 =================
  renderLeft() {
    const vp = this.vp; const q = this.q.trim().toLowerCase(); const out = [];
    out.push(h('div', { class: 'search' }, icon('search', 15), h('input', { class: 'input', placeholder: '请输入搜索内容', value: this.q, onkeydown: (e) => e.stopPropagation(), oninput: (e) => { this.q = e.target.value; this.renderLeft(); const i = this.left.querySelector('.search input'); i.focus(); i.setSelectionRange(this.q.length, this.q.length); } })));
    out.push(h('div', { class: 'sect' }, h('span', null, '角色'), h('button', { class: 'icon-btn', title: '添加角色', onclick: () => App.cmd('add-character') }, icon('plus', 15))));
    for (const ch of vp.characters.values()) {
      if (q && !ch.name.toLowerCase().includes(q)) continue; const sel = S.sel.kind === 'character' && S.sel.id === ch.id;
      out.push(h('div', { class: 'item' + (sel ? ' sel' : '') + (ch.visible ? '' : ' hidden'), onclick: () => select('character', ch.id), ondblclick: () => this.renameChar(ch) },
        icon('user', 15), h('span', { class: 'nm', title: '双击重命名' }, ch.name),
        h('button', { class: 'icon-btn', title: ch.visible ? '隐藏' : '显示', onclick: (e) => { e.stopPropagation(); ch.setVisible(!ch.visible); markDirty(); this.renderLeft(); if (S.sel.id === ch.id) vp.attachGizmo(); } }, icon(ch.visible ? 'eye' : 'eyeOff', 15)),
        h('button', { class: 'icon-btn', title: ch.locked ? '解锁' : '锁定', onclick: (e) => { e.stopPropagation(); ch.locked = !ch.locked; markDirty(); this.renderLeft(); vp.attachGizmo(); } }, icon(ch.locked ? 'lock' : 'unlock', 15))));
      if (sel) out.push(this.charExtras(ch));
    }
    if (!vp.characters.size) out.push(h('div', { class: 'hint', style: { padding: '2px 4px 8px' } }, '还没有角色。点击 + 或按 ', h('kbd', null, 'P'), ' 在视线前方放置人偶。'));
    out.push(h('div', { class: 'sect' }, h('span', null, '摄像机'), h('button', { class: 'icon-btn', title: '在当前视角放置摄像机 (C)', onclick: () => App.cmd('place-camera') }, icon('plus', 15))));
    for (const rig of vp.cameras.values()) {
      if (q && !rig.name.toLowerCase().includes(q)) continue; const sel = S.sel.kind === 'camera' && S.sel.id === rig.id; const act = S.activeCam === rig.id;
      out.push(h('div', { class: 'item' + (sel ? ' sel' : '') + (rig.visible ? '' : ' hidden'), onclick: () => select('camera', rig.id), ondblclick: () => this.renameCam(rig) },
        h('span', { class: 'dot', style: { background: rig.color } }), h('span', { class: 'nm', title: '双击重命名' }, rig.name),
        h('button', { class: 'icon-btn' + (act ? ' on' : ''), title: act ? '当前机位' : '设为当前机位', onclick: (e) => { e.stopPropagation(); S.activeCam = rig.id; markDirty(); bus.emit('active-cam'); this.renderLeft(); } }, icon('target', 15)),
        h('button', { class: 'icon-btn', title: '显示/隐藏', onclick: (e) => { e.stopPropagation(); rig.setVisible(!rig.visible); this.renderLeft(); } }, icon(rig.visible ? 'eye' : 'eyeOff', 15)),
        h('button', { class: 'icon-btn', title: '删除', onclick: (e) => { e.stopPropagation(); vp.removeCamera(rig.id); } }, icon('trash', 15))));
    }
    if (!vp.cameras.size) out.push(h('div', { class: 'hint', style: { padding: '2px 4px 8px' } }, '按 ', h('kbd', null, 'C'), ' 在当前视角放置摄像机；在白模场景里用 ', h('kbd', null, 'W A S D'), ' 走到想要的位置再放置。'));
    if (vp.wb) {
      out.push(h('div', { class: 'sect' }, h('span', null, '白模场景')));
      out.push(h('div', { class: 'item' + (S.sel.kind === 'wb' ? ' sel' : ''), onclick: () => { this.sceneMode = true; select(null); this.renderRight(); } }, icon('box', 15), h('span', { class: 'nm' }, vp.wb.image?.name || '白模'), h('span', { class: 'hint' }, `${vp.wb.prims.size} 个体块`)));
    }
    this.left.replaceChildren(...out);
  }
  charExtras(ch) {
    const wrap = h('div', { style: { margin: '-2px 0 8px' } });
    wrap.append(sliderField('混合系数', ch.blend, { min: 0, max: 1.5, step: 0.05, onInput: (v) => { ch.blend = v; App.tl.evaluate(S.time); }, onChange: markDirty }));
    for (const ci of ch.clips) {
      const clip = App.lib.get(ci.clipId); const sel = App.tl.selClip === ci.id; const len = (ci.trimOut - ci.trimIn) / ci.speed;
      wrap.append(h('div', { class: 'clipcard' + (sel ? ' sel' : ''), onclick: () => { App.tl.selClip = ci.id; App.tl.renderBody(); this.renderLeft(); } },
        h('div', { class: 't' }, (ci.loop ? '⟳ ' : '') + (clip?.name || '缺失动作')), h('div', { class: 's' }, ci.loop ? `循环 ${ci.len.toFixed(2)}s · 起点 ${ci.start.toFixed(2)}s${ci.auto === 'path' ? ' · 沿轨道' : ''}` : `${ci.trimIn.toFixed(2)}–${ci.trimOut.toFixed(2)}s · 起点 ${ci.start.toFixed(2)}s${ci.speed !== 1 ? ' · ×' + ci.speed : ''}`),
        h('div', { class: 'acts' },
          h('label', { class: 'check', style: { margin: 0 }, title: '原地：去除水平位移，保持在原位置播放' }, h('input', { type: 'checkbox', checked: !!ci.inPlace, onchange: (e) => { ci.inPlace = e.target.checked; markDirty(); App.tl.renderBody(); App.tl.evaluate(S.time); } }), h('span', { class: 'hint' }, '原地')),
          h('span', { class: 'spacer' }),
          h('button', { class: 'icon-btn', title: '裁剪 / 变速', onclick: (e) => { e.stopPropagation(); this.trimDialog(ch, ci); } }, icon('scissors', 15)),
          h('button', { class: 'icon-btn', title: '保存到动作库', onclick: (e) => { e.stopPropagation(); this.saveClipDialog(ch, ci); } }, icon('save', 15)),
          h('button', { class: 'icon-btn', title: '删除片段', onclick: (e) => { e.stopPropagation(); ch.clips = ch.clips.filter((x) => x !== ci); markDirty(); App.tl.renderBody(); App.tl.evaluate(S.time); this.renderLeft(); } }, icon('trash', 15)))));
    }
    return wrap;
  }
  async renameChar(ch) { const n = await promptBox('角色名称', ch.name, { title: '重命名角色' }); if (n) { ch.setName(n); markDirty(); this.renderLeft(); this.renderRight(); App.tl.renderBody(); } }
  async renameCam(r) { const n = await promptBox('机位名称', r.name, { title: '重命名机位' }); if (n) { r.setName(n); markDirty(); this.renderLeft(); this.renderRight(); App.tl.renderBody(); } }
  trimDialog(ch, ci) {
    const clip = App.lib.get(ci.clipId); if (!clip) return; const st = { in: ci.trimIn, out: ci.trimOut, speed: ci.speed };
    const m = modal({ title: `裁剪 / 变速 · ${clip.name}`, width: 420, body: [
      h('div', { class: 'hint', style: { marginBottom: '10px' } }, `原始时长 ${clip.duration.toFixed(2)} 秒`),
      sliderField('入点(秒)', st.in, { min: 0, max: clip.duration, step: 0.01, onInput: (v) => { st.in = Math.min(v, st.out - 0.05); } }),
      sliderField('出点(秒)', st.out, { min: 0, max: clip.duration, step: 0.01, onInput: (v) => { st.out = Math.max(v, st.in + 0.05); } }),
      sliderField('播放速度', st.speed, { min: 0.25, max: 3, step: 0.05, onInput: (v) => { st.speed = v; } })],
      buttons: [{ label: '取消' }, { label: '应用', primary: true, onClick: () => { ci.trimIn = st.in; ci.trimOut = st.out; ci.speed = st.speed; App.tl.extendDuration(); markDirty(); App.tl.renderBody(); App.tl.evaluate(S.time); this.renderLeft(); } }] });
  }
  async saveClipDialog(ch, ci) {
    const clip = App.lib.get(ci.clipId); if (!clip) return; const name = await promptBox('保存到动作库的名称（建议英文）', clip.name.replace(/\s+/g, '_'), { title: '保存动作' }); if (!name) return;
    const cats = [...App.lib.categories().keys()].filter((c) => c !== '内置动作'); let cat = '自定义';
    const sel = selectField('分类', cat, [...new Set(['自定义', ...cats])], (v) => { cat = v; });
    const nc = h('input', { class: 'input', placeholder: '或输入新分类名', style: { width: '100%' }, onkeydown: (e) => e.stopPropagation() });
    modal({ title: '选择分类', width: 380, body: [sel, nc], buttons: [{ label: '取消' }, { label: '保存', primary: true, onClick: async () => { const c = nc.value.trim() || cat; const sliced = (ci.trimIn > 0.001 || ci.trimOut < clip.duration - 0.001) ? clip.slice(ci.trimIn, ci.trimOut, name) : clip.clone(name); if (ci.inPlace && sliced.hips) for (let i = 0; i < sliced.frames; i++) { sliced.hips[i * 3] = 0; sliced.hips[i * 3 + 2] = 0; } await App.lib.saveClip(sliced, c, name); toast(`已保存到动作库：${c}/${name}`, 'ok'); this.rtab = 'actions'; this.renderRight(); } }] });
  }
  // ================= 右侧 =================
  renderRight() {
    this.live = []; this._timeUpd = null; const vp = this.vp; const { kind, id } = S.sel; const root = this.right; root.replaceChildren();
    if (kind === 'character' && this.ch) return this.renderChar(this.ch);
    if (kind === 'camera' && vp.cameras.get(id)) return this.renderCam(vp.cameras.get(id));
    if (kind === 'wb' && vp.wb?.prims.get(id)) return this.renderPrim(vp.wb.prims.get(id));
    return this.renderScene();
  }
  tabs(items, cur, set) { return h('div', { class: 'tabs' }, items.map(([k, label, ic]) => h('button', { class: cur === k ? 'on' : '', onclick: () => { set(k); this.renderRight(); } }, icon(ic, 14), label))); }
  renderChar(ch) {
    if (S.tool === 'pose' && this.rtab !== 'pose') this.rtab = 'pose'; else if (S.tool !== 'pose' && this.rtab === 'pose') this.rtab = 'props';
    this.right.append(h('div', { class: 'title', 'data-i18n-skip': true }, ch.name), this.tabs([['props', '属性', 'sliders'], ['pose', '姿势', 'user'], ['fingers', '手指', 'hand'], ['actions', '动作', 'activity']], this.rtab, (k) => { this.rtab = k; if (k === 'pose') this.vp.setTool('pose'); else if (S.tool === 'pose') this.vp.setTool('translate'); }));
    const pane = h('div', { class: 'pane' }); this.right.append(pane);
    ({ props: () => this.charProps(ch, pane), pose: () => this.charPose(ch, pane), fingers: () => this.charFingers(ch, pane), actions: () => this.charActions(ch, pane) }[this.rtab] || (() => {}))();
  }
  charProps(ch, pane) {
    const g = ch.group; const pos = vec3Field('位置 (m)', g.position.toArray(), { step: 0.05, onInput: (v) => { g.position.fromArray(v); }, onChange: markDirty });
    const rot = vec3Field('旋转 (°)', [deg(g.rotation.x), deg(g.rotation.y), deg(g.rotation.z)], { step: 1, digits: 1, onInput: (v) => { g.rotation.set(rad(v[0]), rad(v[1]), rad(v[2])); }, onChange: markDirty });
    const sc = sliderField('缩放', g.scale.x, { min: 0.3, max: 2.5, step: 0.01, onInput: (v) => g.scale.setScalar(v), onChange: markDirty });
    this.live.push(() => { setVec(pos, g.position.toArray()); setVec(rot, [deg(g.rotation.x), deg(g.rotation.y), deg(g.rotation.z)]); sc.set(g.scale.x); });
    pane.append(h('div', { class: 'field' }, h('div', { class: 'lbl' }, '名称'), h('input', { class: 'input', value: ch.name, style: { width: '100%' }, onkeydown: (e) => e.stopPropagation(), onchange: (e) => { ch.setName(e.target.value); markDirty(); this.renderLeft(); App.tl.renderBody(); } })),
      h('div', { class: 'field' }, h('div', { class: 'lbl' }, '颜色'), h('div', { class: 'row', style: { flexWrap: 'wrap' } }, CHAR_COLORS.map((c) => h('button', { style: { width: '24px', height: '24px', borderRadius: '50%', background: c, border: c === ch.color ? '2px solid #fff' : '2px solid transparent' }, onclick: () => { ch.setColor(c); markDirty(); this.renderRight(); } })), h('input', { type: 'color', class: 'color', value: ch.color, oninput: (e) => ch.setColor(e.target.value), onchange: markDirty }))),
      pos, rot, sc,
      h('div', { class: 'grid2', style: { marginTop: '6px' } },
        h('button', { class: 'btn block', onclick: () => App.cmd('duplicate-character') }, icon('copy', 14), '复制角色'),
        h('button', { class: 'btn block', title: '按行列批量复制当前角色（群演 / 队列），可连同动作与运动轨道一起复制', onclick: () => this.crowdDialog(ch) }, icon('crowd', 14), '阵列复制（群演）'),
        h('button', { class: 'btn block', onclick: () => { const c = this.vp.camera; ch.group.position.set(this.vp.orbit.target.x, 0, this.vp.orbit.target.z); markDirty(); } }, icon('crosshair', 14), '移到视野中心'),
        h('button', { class: 'btn block', onclick: () => { ch.group.rotation.y = Math.atan2(this.vp.camera.position.x - ch.group.position.x, this.vp.camera.position.z - ch.group.position.z); markDirty(); setVec(rot, [0, deg(ch.group.rotation.y), 0]); } }, icon('target', 14), '面向视角'),
        h('button', { class: 'btn danger block', onclick: () => this.vp.removeCharacter(ch.id) }, icon('trash', 14), '删除角色')),
      this.pathCard(ch), this.trackCamCard(ch),
      h('div', { class: 'hint', style: { marginTop: '14px' } }, h('kbd', null, '1'), ' 移动 ', h('kbd', null, '2'), ' 旋转 ', h('kbd', null, '3'), ' 缩放 ', h('kbd', null, '4'), ' 姿势 · ', h('kbd', null, 'F'), ' 聚焦 · ', h('kbd', null, 'Del'), ' 删除'));
  }
  charPose(ch, pane) {
    const vp = this.vp; const pe = vp.poseEd; const o = pe.opt;
    // 操作说明 + IK 设置（参考 JPAI 3D GUIDE 的关节节点编辑）
    const ov = poseOverride(ch, S.time);
    if (ov) { const clip = App.lib.get(ov.clipId); const ft = freePoseTime(ch);
      pane.append(h('div', { class: 'card warn-card' }, h('div', { class: 'lbl' }, `⚠ 当前时间有动作「${clip?.name || '动作'}」在播放`), h('div', { class: 'hint' }, '这段时间人物由动作片段驱动，静态姿势不会显示。请移到没有动作的时间，或先停用该片段再摆姿势。'),
        h('div', { class: 'grid2', style: { marginTop: '6px' } }, ft != null ? h('button', { class: 'btn sm primary', onclick: () => App.tl.setTime(ft) }, `跳到 ${ft.toFixed(2)} 秒`) : h('span'), h('button', { class: 'btn sm', onclick: () => { ov.enabled = false; markDirty(); App.tl.renderBody(); App.tl.evaluate(S.time); bus.emit('clips-changed'); this.renderRight(); } }, '停用该片段')))); }
    pane.append(h('div', { class: 'card pose-help' },
      h('div', { class: 'lbl' }, '怎么摆姿势'),
      h('div', { class: 'ph-row' }, h('b', null, '单击'), h('span', null, '关节球或身体部位 → 选中骨骼，出现彩色旋转环：拖', h('i', { class: 'ax x' }, '红圈'), '绕 X、', h('i', { class: 'ax y' }, '绿圈'), '绕 Y、', h('i', { class: 'ax z' }, '蓝圈'), '绕 Z、黄色外圈绕视线方向')),
      h('div', { class: 'ph-row' }, h('b', null, '拖动'), h('span', null, '关节球 → IK 联动：把手 / 脚拖到哪里，手臂、腿自动弯曲；拖', h('i', { class: 'ax p' }, '紫色髋部'), '移动骨盆（可蹲下）')),
      h('div', { class: 'ph-row' }, h('b', null, '视角'), h('span', null, '拖空白处旋转视角，中键平移，滚轮缩放；下方滑杆可精确输入角度 · Ctrl+Z 撤销')),
      h('div', { class: 'lbl', style: { marginTop: '8px' } }, 'IK 链长（拖手脚时一起联动的骨骼数）'),
      h('div', { class: 'grid4' }, [2, 3, 4, 5].map((n) => h('div', { class: 'chip' + (o.depth === n ? ' on' : ''), title: { 2: '只动前臂 / 小腿', 3: '上臂 + 前臂（推荐）', 4: '连肩膀一起', 5: '连胸腔一起' }[n], onclick: () => pe.setOpt('depth', n) }, `${n} · ${IK_DEPTH_LABEL[n]}`))),
      h('label', { class: 'check', style: { marginTop: '6px' } }, h('input', { type: 'checkbox', checked: o.limits, onchange: (e) => pe.setOpt('limits', e.target.checked) }), h('span', null, '肘、膝防反折（只朝自然方向弯曲）')),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: o.footLock, onchange: (e) => pe.setOpt('footLock', e.target.checked) }), h('span', null, '拖髋部时双脚保持贴地')),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: o.banner, onchange: (e) => pe.setOpt('banner', e.target.checked) }), h('span', null, '在视口顶部显示操作提示'))));
    pane.append(h('div', { class: 'lbl' }, '姿势预设'));
    pane.append(h('div', { class: 'grid3' }, POSE_PRESETS.map((p) => h('div', { class: 'chip', onclick: () => { ch.setPoseEuler(presetPoseData(p)); for (const side of ['Left', 'Right']) ch.setHandCurl(side, p.curl ?? 0.2); App.tl.evaluate(S.time); markDirty(); this.renderRight(); } }, p.name))));
    pane.append(h('div', { class: 'grid3', style: { margin: '8px 0' } }, h('button', { class: 'btn sm', onclick: () => { ch.mirrorPose(); App.tl.evaluate(S.time); markDirty(); this.renderRight(); } }, '镜像'), h('button', { class: 'btn sm', onclick: () => { ch.resetPose(); App.tl.evaluate(S.time); markDirty(); this.renderRight(); } }, '重置 (T)'), h('button', { class: 'btn sm', onclick: () => { this.savePoseDialog(ch); } }, icon('save', 13), '存为姿势')));
    pane.append(h('div', { class: 'lbl', style: { marginTop: '8px' } }, '选择骨骼（也可在视口中点关节球 / 身体部位）'));
    for (const [g, bones] of BONE_GROUPS) pane.append(h('div', { class: 'bonelist' }, h('span', { class: 'hint', style: { width: '34px' } }, g), bones.map((b) => h('span', { class: 'chip' + (S.sel.bone === b ? ' on' : ''), onclick: () => { select('character', ch.id, b); } }, BONE_LABELS[b].replace(/^[左右]/, (m) => m)))));
    const b = S.sel.bone; if (b && ch.pose[b]) {
      const e = eulerDeg(ch.pose[b]); const box = h('div', { class: 'card', style: { marginTop: '6px' } }, h('div', { class: 'lbl' }, `${BONE_LABELS[b]} · 局部旋转 (°)`));
      const sl = ['X', 'Y', 'Z'].map((ax, i) => sliderField(ax, e[i], { min: -180, max: 180, step: 0.5, digits: 1, onInput: (v) => { const cur = eulerDeg(ch.pose[b]); cur[i] = v; ch.pose[b].setFromEuler(new THREE.Euler(rad(cur[0]), rad(cur[1]), rad(cur[2]), 'XYZ')); ch.applyPoseStatic(); App.tl.evaluate(S.time); }, onChange: markDirty }));
      sl.forEach((s) => box.append(s)); this.live.push(() => { const e2 = eulerDeg(ch.pose[b]); sl.forEach((s, i) => s.set(e2[i])); }); pane.append(box);
    } else pane.append(h('div', { class: 'hint', style: { marginTop: '8px' } }, '提示：选中骨骼后，视口里会出现旋转环，这里也会出现 X / Y / Z 角度滑杆。静态姿势在没有动作片段覆盖的时间生效。'));
    const hp = ch.hipsPos; const hf = vec3Field('髋部位置 (m)', hp.toArray(), { step: 0.01, onInput: (v) => { hp.fromArray(v); ch.applyPoseStatic(); App.tl.evaluate(S.time); }, onChange: markDirty }); pane.append(hf); this.live.push(() => setVec(hf, hp.toArray()));
    pane.append(h('div', { class: 'lbl', style: { marginTop: '12px' } }, '姿势库'));
    const list = h('div'); pane.append(list); const draw = () => { list.replaceChildren(...(App.lib.poses.length ? App.lib.poses.map((it) => h('div', { class: 'item', onclick: async () => { ch.setPoseData(await App.lib.loadPose(it)); App.tl.evaluate(S.time); markDirty(); this.renderRight(); } }, icon('user', 14), h('span', { class: 'nm' }, it.name), h('button', { class: 'icon-btn', onclick: async (e) => { e.stopPropagation(); await App.lib.deletePose(it); draw(); } }, icon('trash', 14)))) : [h('div', { class: 'hint' }, '还没有保存的姿势')])); }; App.lib.scanPoses().then(draw); draw();
  }
  async savePoseDialog(ch) { const n = await promptBox('姿势名称', '我的姿势', { title: '保存姿势' }); if (n) { await App.lib.savePose(n, ch.getPoseData()); toast('姿势已保存', 'ok'); this.renderRight(); } }
  charFingers(ch, pane) {
    const mk = (side, title) => { const box = h('div', { class: 'card', style: { marginBottom: '10px' } }, h('div', { class: 'lbl' }, title)); const sls = [];
      for (const f of FINGER_NAMES) { const st = ch.fingers[side + f] || { curl: 0 }; const s = sliderField(FINGER_LABELS[f], st.curl, { min: 0, max: 1, step: 0.01, onInput: (v) => { ch.setFinger(side, f, v, ch.fingers[side + f]?.spread || 0); App.tl.evaluate(S.time); }, onChange: markDirty }); sls.push(s); box.append(s); }
      box.append(h('div', { class: 'lbl', style: { marginTop: '4px' } }, '手势'), h('div', { class: 'grid3' }, HAND_PRESETS.map(([n, cur, sp]) => h('div', { class: 'chip', onclick: () => { FINGER_NAMES.forEach((f, i) => ch.setFinger(side, f, cur[f], sp)); sls.forEach((s, i) => s.set(cur[FINGER_NAMES[i]])); App.tl.evaluate(S.time); markDirty(); } }, n))));
      return box; };
    pane.append(mk('Left', '左手'), mk('Right', '右手'), h('button', { class: 'btn block', onclick: () => { for (const s of ['Left', 'Right']) { ch.setHandCurl(s, 0); } App.tl.evaluate(S.time); markDirty(); this.renderRight(); } }, '双手伸直'));
  }
  // ---- 动作库面板 ----
  charActions(ch, pane) {
    const lib = App.lib; const clipSel = ch.clips.find((c) => c.id === App.tl.selClip);
    const nameIn = h('input', { class: 'input', placeholder: '输入动作名称(英文)', style: { width: '100%', marginBottom: '8px' }, value: clipSel ? (App.lib.get(clipSel.clipId)?.name || '').replace(/\s+/g, '_') : '', onkeydown: (e) => e.stopPropagation() });
    pane.append(h('div', { class: 'lbl' }, '动作片段'), nameIn, h('button', { class: 'btn green block', style: { padding: '10px' }, onclick: async () => { const ci = ch.clips.find((c) => c.id === App.tl.selClip); if (!ci) return toast('先在左侧或时间轴选中一个动作片段', 'err'); const clip = lib.get(ci.clipId); const nm = nameIn.value.trim() || clip.name; const sliced = (ci.trimIn > 0.001 || ci.trimOut < clip.duration - 0.001) ? clip.slice(ci.trimIn, ci.trimOut, nm) : clip.clone(nm); if (ci.inPlace && sliced.hips) for (let i = 0; i < sliced.frames; i++) { sliced.hips[i * 3] = 0; sliced.hips[i * 3 + 2] = 0; } const r = await lib.saveClip(sliced, '自定义', nm); toast(`已保存：${r.category}/${r.name}`, 'ok'); this.renderRight(); } }, '保存动作'));
    pane.append(h('div', { class: 'grid2', style: { margin: '10px 0' } },
      h('button', { class: 'btn', onclick: () => this.importActions() }, icon('upload', 14), '导入动作'),
      h('button', { class: 'btn', onclick: () => this.exportBundle() }, icon('download', 14), '导出动作库'),
      h('button', { class: 'btn', onclick: () => lib.scan() }, icon('activity', 14), '刷新'),
      h('button', { class: 'btn', onclick: () => fsx.showItem('library/actions') }, icon('folder', 14), '打开文件夹')));
    pane.append(h('div', { class: 'search', style: { marginBottom: '6px' } }, icon('search', 15), h('input', { class: 'input', style: { width: '100%' }, placeholder: '搜索动作', value: this.actionQ, onkeydown: (e) => e.stopPropagation(), oninput: (e) => { this.actionQ = e.target.value; drawList(); } })));
    const listBox = h('div'); pane.append(listBox);
    const drawList = () => {
      const q = this.actionQ.trim().toLowerCase(); const out = [];
      for (const [cat, items] of lib.categories()) {
        const list = items.filter((it) => !q || it.name.toLowerCase().includes(q)); if (q && !list.length) continue; const open = this.openCats.has(cat) || !!q;
        const box = h('div', { class: 'cat' }, h('div', { class: 'hd', onclick: () => { open && !q ? this.openCats.delete(cat) : this.openCats.add(cat); drawList(); } }, icon(open ? 'chevDown' : 'chevRight', 14), cat, h('span', { class: 'n' }, list.length)));
        if (open) for (const it of list) box.append(h('div', { class: 'li', title: '点击添加到时间轴；右键更多', onclick: () => this.addActionToChar(ch, it), oncontextmenu: (e) => { e.preventDefault(); if (it.builtinId) return; App.tl.menuAt(e, [['重命名', async () => { const n = await promptBox('新名称', it.name); if (n) await lib.renameItem(it, n); }], ['移动到分类…', async () => { const n = await promptBox('目标分类', it.category); if (n) await lib.moveItem(it, n); }], ['删除', async () => { if (await confirmBox(`删除动作 “${it.name}” ？`, { danger: true })) await lib.deleteItem(it); }]]); } }, h('span', { class: 'plus' }, '+'), it.name));
        out.push(box);
      }
      if (!out.length) out.push(h('div', { class: 'empty' }, '动作库为空', h('br'), '点击“导入动作”导入 Mixamo FBX / GLB'));
      listBox.replaceChildren(...out);
    }; drawList(); this._timeUpd = null;
  }
  async addActionToChar(ch, it) {
    try { const clip = await App.lib.instantiate(it); App.tl.addClip(ch, clip); toast(`已添加：${it.name}`, 'ok', 1400); this.renderLeft(); } catch (e) { console.error(e); toast('添加失败：' + e.message, 'err'); }
  }
  async importActions() {
    const files = await fsx.pickFiles({ title: '导入动作 (Mixamo FBX / GLB / JSON 动作库)', multi: true, filters: [{ name: '动作文件', extensions: ['fbx', 'glb', 'gltf', 'json'] }], accept: '.fbx,.glb,.gltf,.json' }); if (!files.length) return;
    let cat = '导入'; const catIn = h('input', { class: 'input', value: cat, style: { width: '100%' }, onkeydown: (e) => e.stopPropagation(), oninput: () => { cat = catIn.value.trim() || '导入'; } });
    const prog = h('div', { class: 'hint' }, `已选择 ${files.length} 个文件`);
    const m = modal({ title: '导入动作', width: 420, body: [h('div', { class: 'lbl' }, '保存到分类'), catIn, h('div', { style: { height: '8px' } }), prog], buttons: [{ label: '取消' }, { label: '开始导入', primary: true, onClick: async () => { prog.textContent = '正在处理…'; const res = await App.lib.importFiles(files, cat); const ok = res.filter((r) => typeof r === 'string'), bad = res.filter((r) => r.error); toast(`导入完成：${ok.length} 个动作${bad.length ? '，失败 ' + bad.length : ''}`, bad.length ? 'err' : 'ok', 4000); if (bad.length) console.warn(bad); this.openCats.add(cat); this.renderRight(); } }] });
  }
  async exportBundle() { const bytes = await App.lib.exportBundle(); await fsx.saveAs('动作库.dlib.json', bytes, { filters: [{ name: '动作库', extensions: ['json'] }] }); toast('动作库已导出', 'ok'); }
  // ================= 摄像机 =================
  renderCam(rig) {
    this.right.append(h('div', { class: 'title', 'data-i18n-skip': true }, rig.name), this.tabs([['props', '属性', 'camera'], ['shot', '跟拍/构图', 'shot'], ['move', '运镜/轨道', 'video']], this.rtabCam, (k) => { this.rtabCam = k; }));
    const pane = h('div', { class: 'pane' }); this.right.append(pane); const g = rig.group;
    if (this.rtabCam === 'props') {
      const relock = () => { if (rig.trackMode === 'lock') { const ch = this.vp.characters.get(rig.track.charId); if (ch) rig.relock(ch, S.time); } markDirty(); };
      const pos = vec3Field('位置 (m)', g.position.toArray(), { step: 0.05, onInput: (v) => g.position.fromArray(v), onChange: relock });
      const eul = () => { const e = new THREE.Euler().setFromQuaternion(g.quaternion, 'YXZ'); return [deg(e.x), deg(e.y), deg(e.z)]; };
      const rot = vec3Field('旋转 (°) 俯仰/偏航/翻滚', eul(), { step: 1, digits: 1, onInput: (v) => g.quaternion.setFromEuler(new THREE.Euler(rad(v[0]), rad(v[1]), rad(v[2]), 'YXZ')), onChange: relock });
      const fov = sliderField('视场角 FOV (°)', rig.fov, { min: 8, max: 120, step: 0.5, digits: 1, onInput: (v) => { rig.setFov(v); fl.set(rig.focalLength); }, onChange: markDirty });
      const fl = sliderField('等效焦距 (mm)', rig.focalLength, { min: 10, max: 200, step: 1, digits: 0, onInput: (v) => { rig.setFocalLength(v); fov.set(rig.fov); }, onChange: markDirty });
      this.live.push(() => { setVec(pos, g.position.toArray()); setVec(rot, eul()); fov.set(rig.fov); fl.set(rig.focalLength); });
      pane.append(h('div', { class: 'field' }, h('div', { class: 'lbl' }, '名称'), h('input', { class: 'input', value: rig.name, style: { width: '100%' }, onkeydown: (e) => e.stopPropagation(), onchange: (e) => { rig.setName(e.target.value); markDirty(); this.renderLeft(); App.tl.renderBody(); } })),
        h('div', { class: 'field' }, h('div', { class: 'lbl' }, '颜色'), h('div', { class: 'row', style: { flexWrap: 'wrap' } }, CAM_COLORS.map((c) => h('button', { style: { width: '24px', height: '24px', borderRadius: '50%', background: c, border: c === rig.color ? '2px solid #fff' : '2px solid transparent' }, onclick: () => { rig.setColor(c); markDirty(); this.renderRight(); this.renderLeft(); } })))),
        pos, rot, fov, fl,
        h('div', { class: 'grid2' },
          h('button', { class: 'btn block', onclick: () => { S.activeCam = rig.id; bus.emit('active-cam'); this.renderLeft(); toast(`当前机位：${rig.name}`, 'ok', 1200); } }, icon('target', 14), '设为当前机位'),
          h('button', { class: 'btn block', onclick: () => { const c = this.vp.camera; g.position.copy(c.position); g.quaternion.copy(c.quaternion); relock(); this.live.forEach((f) => f()); } }, icon('crosshair', 14), '对齐到当前视角'),
          h('button', { class: 'btn block', onclick: () => { const ch = this.vp.characters.get(rig.track?.charId) || [...this.vp.characters.values()].find((x) => x.visible); if (!ch) return toast('没有可对准的角色', 'err'); const b = new THREE.Box3().setFromObject(ch.group); rig.lookAt(b.getCenter(new THREE.Vector3())); relock(); this.live.forEach((f) => f()); } }, icon('user', 14), '对准角色'),
          h('button', { class: 'btn danger block', onclick: () => this.vp.removeCamera(rig.id) }, icon('trash', 14), '删除机位')),
        rig.track ? h('div', { class: 'hint', style: { marginTop: '10px', color: '#8fe3dc' } }, `正在${{ lock: '定点跟拍', follow: '平移跟随', look: '转镜头对准' }[rig.trackMode]}：${this.vp.characters.get(rig.track.charId)?.name || '角色'}（在“跟拍/构图”页修改）`) : '',
        h('div', { class: 'hint', style: { marginTop: '12px' } }, '在“机位视角”中查看实际取景；在白模场景中可用小地图实时查看视场角范围。想让机位一直跟在人物背后/侧面拍，到“跟拍/构图”页选“定点跟拍”。'));
    } else if (this.rtabCam === 'shot') { this.camShot(rig, pane);
    } else {
      const dur = { v: 2 }; const tgt = () => { const ch = this.vp.characters.get(rig.track?.charId) || [...this.vp.characters.values()].find((c) => c.visible); if (ch) return ch.anchorWorld('chest'); const f = new THREE.Vector3(0, 0, -1).applyQuaternion(rig.group.quaternion); return rig.group.position.clone().addScaledVector(f, 4); };
      pane.append(h('div', { class: 'row', style: { marginBottom: '8px' } }, h('button', { class: 'btn green', style: { flex: 1 }, onclick: () => App.cmd('add-key') }, icon('diamond', 14), `在 ${fmtTime(S.time)} 打关键帧 (K)`)), checkField('自动关键帧（移动机位时自动记录）', S.project.autoKey, (v) => { S.project.autoKey = v; }));
      pane.append(h('div', { class: 'lbl', style: { marginTop: '8px' } }, '关键帧'));
      const list = h('div'); const draw = () => { list.replaceChildren(...(rig.keys.length ? rig.keys.map((k) => h('div', { class: 'item', onclick: () => App.tl.setTime(k.t) }, icon('diamond', 12), h('span', { class: 'nm' }, `${k.t.toFixed(2)}s`), h('select', { class: 'select', onclick: (e) => e.stopPropagation(), onchange: (e) => { k.ease = e.target.value; markDirty(); } }, Object.entries(EASE_LABELS).map(([v, l]) => h('option', { value: v, selected: v === k.ease }, l))), h('button', { class: 'icon-btn', title: '用当前机位更新此关键帧', onclick: (e) => { e.stopPropagation(); rig.addKey(k.t, k.ease); markDirty(); } }, icon('save', 14)), h('button', { class: 'icon-btn', onclick: (e) => { e.stopPropagation(); rig.keys = rig.keys.filter((x) => x !== k); markDirty(); draw(); App.tl.renderBody(); } }, icon('trash', 14)))) : [h('div', { class: 'hint' }, '还没有关键帧。移动机位到起始构图 → 按 K 打帧 → 拖动时间轴 → 调整机位 → 再按 K。')])); }; draw(); pane.append(list);
      pane.append(h('div', { class: 'lbl', style: { marginTop: '12px' } }, '运镜预设（从当前机位出发，生成关键帧）'), sliderField('时长 (秒)', dur.v, { min: 0.5, max: 12, step: 0.1, onInput: (v) => { dur.v = v; } }));
      const apply = (k, n) => { if (rig.path) toast('该机位有运动轨道：位置由轨道决定，运镜预设只影响朝向/焦距', 'info', 2600); const keys = makeMotionKeys(rig, k, S.time, dur.v, tgt()); const t0 = S.time, t1 = S.time + dur.v; rig.keys = rig.keys.filter((x) => x.t < t0 - 1e-3 || x.t > t1 + 1e-3); rig.keys.push(...keys); rig.keys.sort((a, b) => a.t - b.t); if (t1 > S.project.duration) { S.project.duration = Math.ceil(t1 * 10) / 10; App.tl.layout(); } markDirty(); App.tl.renderBody(); App.tl.evaluate(S.time); draw(); toast(`已生成「${n}」运镜`, 'ok', 1400); };
      for (const [g, list] of MOVE_GROUPS) pane.append(h('div', { class: 'hint', style: { margin: '6px 0 3px' } }, g), h('div', { class: 'grid3' }, list.map(([k, n]) => h('div', { class: 'chip', onclick: () => apply(k, n) }, n))));
      pane.append(h('button', { class: 'btn danger block', style: { marginTop: '12px' }, onclick: () => { rig.keys = []; markDirty(); draw(); App.tl.renderBody(); App.tl.evaluate(S.time); } }, '清除全部关键帧'));
      pane.append(this.pathCard(rig));
    }
  }
  // ================= 运动轨道卡片（角色 / 摄像机通用） =================
  pathCard(o) {
    const cam = isCam(o); const P = o.path; const card = h('div', { class: 'card path-card', style: { marginTop: '12px' } }, h('div', { class: 'lbl' }, cam ? '机位运动轨道（画线 / 逐点）' : '运动轨道（画线 / 逐点）'));
    const drawBtns = h('div', { class: 'grid2', style: { margin: '6px 0' } }, h('button', { class: 'btn block', onclick: () => App.cmd('path-draw') }, icon('pathDraw', 14), P ? '重画（画线）' : '画线轨道'), h('button', { class: 'btn block', onclick: () => App.cmd('path-point') }, icon('pathPoint', 14), P ? '重画（逐点）' : '逐点轨道'));
    if (!P) { card.append(h('div', { class: 'hint', style: { lineHeight: 1.7 } }, cam ? '让机位沿一条路线运动（推轨、跟拍、航拍）。在视口或小地图中画出路线即可，高度可用 H/V/斜向 或直接输入。' : '让角色沿路线走动：画好后自动生成匀速的行走动作，脚步与位移同步不打滑，起步、停步自然过渡；路线自动贴合白模地面。'), drawBtns); return card; }
    const stat = h('div', { class: 'stat' }); const upd = () => { stat.textContent = `长度 ${P.length.toFixed(1)} m · 时长 ${P.duration.toFixed(1)} s · 平均 ${pathSpeed(P).toFixed(2)} m/s · ${P.pts.length} 个控制点`; };
    const t0 = numField('开始(秒)', P.t0, { step: 0.1, min: 0, max: 600, digits: 2, onChange: (v) => { retime(o, v, Math.max(v + 0.1, P.t1 + (v - P.t0) * 0)); markDirty(); bus.emit('paths'); App.tl.renderBody(); upd(); t1.set(P.t1); } });
    const t1 = numField('结束(秒)', P.t1, { step: 0.1, min: 0, max: 600, digits: 2, onChange: (v) => { retime(o, P.t0, v); markDirty(); bus.emit('paths'); App.tl.renderBody(); upd(); t1.set(P.t1); } });
    upd(); card.append(stat, h('div', { class: 'grid2' }, t0, t1));
    const speeds = cam ? PATH_SPEEDS.filter(([k]) => ['slow', 'walk', 'run', 'drone', 'car'].includes(k)) : PATH_SPEEDS.filter(([k]) => !['car', 'drone'].includes(k));
    card.append(h('div', { class: 'hint', style: { margin: '6px 0 3px' } }, '按速度计算时长（保持开始时间）'), h('div', { class: 'grid3' }, speeds.map(([k, n, v]) => h('div', { class: 'chip', title: `${v} m/s`, onclick: () => { fitSpeed(o, v); upd(); t0.set(P.t0); t1.set(P.t1); toast(`${n}：${P.duration.toFixed(1)} 秒`, 'ok', 1200); } }, n))));
    card.append(selectField('速度曲线', P.ease, Object.entries(PATH_EASES), (v) => { P.ease = v; markDirty(); App.tl.evaluate(S.time); }));
    if (cam) card.append(selectField('机位朝向', P.aim, [['keep', '保持机位朝向（可配合关键帧 / 跟拍）'], ['path', '沿轨道前进方向（第一人称推进）']], (v) => { P.aim = v; markDirty(); App.tl.evaluate(S.time); }));
    else {
      card.append(h('div', { class: 'grid2' }, checkField('面向前进方向', P.face, (v) => { P.face = v; markDirty(); App.tl.evaluate(S.time); }), checkField('步伐同步（防滑步）', P.sync, (v) => { P.sync = v; markDirty(); App.tl.evaluate(S.time); })));
      const auto = o.clips.find((c) => c.auto === 'path');
      card.append(auto ? h('div', { class: 'hint', style: { margin: '4px 0' } }, `已自动添加循环${App.lib.get(auto.clipId)?.name || '行走'}动作（时间轴 ⟳ 片段，可替换为动作库中的其它行走/跑步）`)
        : h('button', { class: 'btn block', style: { margin: '6px 0' }, onclick: async () => { await syncAutoClip(o, true); markDirty(); this.renderRight(); this.renderLeft(); } }, icon('activity', 14), '添加沿轨道行走动作'));
    }
    card.append(drawBtns, h('div', { class: 'grid2' }, h('button', { class: 'btn danger block', onclick: () => { deletePath(o); this.renderRight(); this.renderLeft(); } }, icon('trash', 14), '删除轨道'), h('button', { class: 'btn block', onclick: () => openPathManager() }, icon('route', 14), '轨道管理')),
      h('div', { class: 'hint', style: { marginTop: '8px', lineHeight: 1.7 } }, '直接在视口拖动白色控制点即可修改轨道', cam ? '（Shift+拖动 = 升降）' : '', '；Alt+单击 删除控制点；移动对象时整条轨道一起平移；时间轴上拖动轨道条可调整起止时间。'));
    return card;
  }
  // ================= 群演阵列（移植自 JPAI 3D GUIDE 军阵编组） =================
  crowdDialog(src) {
    const st = { rows: 3, cols: 4, sx: 1.2, sz: 1.4, withAnim: true, jitter: 0.3 };
    const n = h('div', { class: 'hint', style: { margin: '6px 0' } }); const upd = () => { n.textContent = `将新增 ${st.rows * st.cols - 1} 个角色（最多 20×20）。当前角色在第 1 行第 1 列，列向其右手方向、行向其身后展开。`; }; upd();
    modal({ title: `阵列复制 · ${src.name}`, width: 440, body: [
      h('div', { class: 'grid2' }, numField('行数', st.rows, { step: 1, min: 1, max: 20, digits: 0, onInput: (v) => { st.rows = Math.round(v); upd(); } }), numField('列数', st.cols, { step: 1, min: 1, max: 20, digits: 0, onInput: (v) => { st.cols = Math.round(v); upd(); } })),
      h('div', { class: 'grid2', style: { marginTop: '6px' } }, numField('列间距(m)', st.sx, { step: 0.1, min: 0.4, max: 20, digits: 2, onInput: (v) => { st.sx = v; } }), numField('行间距(m)', st.sz, { step: 0.1, min: 0.4, max: 20, digits: 2, onInput: (v) => { st.sz = v; } })),
      checkField('连同动作片段与运动轨道一起复制（队列行进）', st.withAnim, (v) => { st.withAnim = v; }),
      sliderField('动作起点随机错开 (秒)', st.jitter, { min: 0, max: 1, step: 0.05, onInput: (v) => { st.jitter = v; } }), n],
      buttons: [{ label: '取消' }, { label: '生成阵列', primary: true, onClick: () => {
        const vp = this.vp; const j = src.toJSON(); const yaw = src.group.rotation.y; let made = 0; let seed = 7;
        const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
        for (let r = 0; r < st.rows; r++) for (let c = 0; c < st.cols; c++) {
          if (r === 0 && c === 0) continue;   // 原角色 = 第 1 行第 1 列；列向角色右手方向展开，行向身后展开
          const lx = -c * st.sx, lz = -r * st.sz; const dx = lx * Math.cos(yaw) + lz * Math.sin(yaw), dz = -lx * Math.sin(yaw) + lz * Math.cos(yaw);
          const ch = vp.addCharacter({ name: `${src.name}-${r + 1}-${c + 1}`, color: src.color }); const off = st.withAnim ? Math.round(rnd() * st.jitter * 24) / 24 : 0;
          const nj = { ...j, id: ch.id, name: ch.name, pos: [j.pos[0] + dx, j.pos[1], j.pos[2] + dz], clips: st.withAnim ? j.clips.map((ci) => ({ ...ci, id: uid('ci'), start: ci.start + (ci.auto ? 0 : off) })) : [], path: null };
          ch.fromJSON(nj); if (st.withAnim && src.path) { ch.path = new PathTrack(src.path.toJSON()); ch.path.translate(dx, 0, dz); } made++;
        }
        App.tl.extendDuration(); App.tl.evaluate(S.time); markDirty(); bus.emit('scene-changed'); bus.emit('paths'); toast(`已生成 ${made} 个群演角色`, 'ok'); } }] });
  }
  // ================= 构图 / 跟拍 =================
  // 设置 / 切换跟拍方式（lock 定点跟拍 · follow 平移跟随 · look 只转镜头）
  setTrackMode(rig, ch, mode) {
    const old = rig.track; if (old && rig.trackMode === 'follow' && old.base && !rig.keys.length && !rig.path) rig.group.position.fromArray(old.base);
    if (!ch || !mode) { rig.track = null; markDirty(); App.tl.evaluate(S.time); return; }
    App.tl.evaluate(S.time);
    rig.track = { charId: ch.id, mode, anchor: old?.anchor || 'chest', look: mode === 'lock' ? !!(old?.mode === 'lock' && old.look) : true, follow: mode === 'follow', smooth: old?.smooth ?? 0.5, base: null };
    if (mode === 'lock') rig.relock(ch, S.time);
    markDirty(); App.tl.evaluate(S.time);
  }
  camShot(rig, pane) {
    const vp = this.vp; const chars = [...vp.characters.values()]; const tr = rig.track; const mode = rig.trackMode;
    const subj = () => vp.characters.get(rig.track?.charId) || (S.sel.kind === 'character' ? vp.characters.get(S.sel.id) : null) || chars.find((c) => c.visible) || null;
    const redraw = () => { this.renderRight(); };
    // ---- 跟拍
    const box = h('div', { class: 'card path-card', style: { marginBottom: '12px' } }, h('div', { class: 'lbl' }, '跟拍（定点跟拍 / 平移跟随 / 只转镜头）'));
    box.append(selectField('跟拍目标', tr?.charId || '', [['', '不跟拍'], ...chars.map((c) => [c.id, c.name])], (v) => { this.setTrackMode(rig, vp.characters.get(v), v ? (mode || 'lock') : null); redraw(); }));
    if (tr) {
      const ch = vp.characters.get(tr.charId);
      box.append(selectField('跟拍方式', mode, [['lock', '定点跟拍（锁定相对位置，随人物转身）'], ['follow', '平移跟随（方向不变）'], ['look', '只转镜头（机位不动）']], (v) => { this.setTrackMode(rig, ch, v); redraw(); }));
      if (mode === 'lock') {
        box.append(sliderField('转向平滑 (秒)  人物转身时机位绕行的柔和程度', tr.smooth ?? 0.5, { min: 0, max: 1.5, step: 0.05, onInput: (v) => { tr.smooth = v; App.tl.evaluate(S.time); }, onChange: () => { rig.relock(ch, S.time); markDirty(); } }),
          checkField('镜头额外对准某个部位（一般不需要）', !!tr.look, (v) => { tr.look = v; if (!v) rig.relock(ch, S.time); markDirty(); App.tl.evaluate(S.time); redraw(); }));
        if (tr.look) box.append(selectField('对准部位', tr.anchor || 'chest', [['head', '头部'], ['chest', '胸口'], ['hips', '腰部'], ['feet', '脚下'], ['center', '全身中心']], (v) => { tr.anchor = v; markDirty(); App.tl.evaluate(S.time); }));
        box.append(h('button', { class: 'btn block', style: { margin: '6px 0' }, onclick: () => { App.tl.evaluate(S.time); rig.relock(ch, S.time); markDirty(); toast('已按当前机位重新锁定相对位置', 'ok', 1400); } }, icon('target', 14), '按当前机位重新锁定'),
          h('div', { class: 'hint', style: { lineHeight: 1.7 } }, '机位会像绑在人物身上一样：人物走到哪、转向哪，机位都保持在同一个相对位置（例如一直在背后中景）。用下面的快速机位一键摆好，或手动挪动机位——挪动后会自动按新位置重新锁定。定点跟拍会接管机位的位置和朝向，关键帧 / 轨道只保留焦距变化。'));
      } else {
        box.append(selectField('对准部位', tr.anchor || 'chest', [['head', '头部（近景 / 特写）'], ['chest', '胸口（中景）'], ['hips', '腰部（全身）'], ['feet', '脚下（跟脚步）'], ['center', '全身中心']], (v) => { tr.anchor = v; markDirty(); App.tl.evaluate(S.time); }));
        if (mode === 'follow') box.append(checkField('镜头始终对准目标', tr.look !== false, (v) => { tr.look = v; markDirty(); App.tl.evaluate(S.time); }));
        box.append(h('div', { class: 'hint', style: { lineHeight: 1.7 } }, mode === 'follow' ? '机位与人物一起平移，保持第 0 秒时的相对位置，但人物转身时机位方向不变（适合横移跟拍）。想让机位始终在人物背后，请选“定点跟拍”。' : '机位位置不动（可配合关键帧或运动轨道），镜头自动转向人物。'));
      }
    }
    pane.append(box);
    // ---- 快速机位
    const s0 = subj(); pane.append(h('div', { class: 'lbl' }, `快速机位（相对${s0 ? '“' + s0.name + '”' : '角色'}的朝向）`));
    if (!s0) { pane.append(h('div', { class: 'hint' }, '场景中还没有角色。')); return; }
    if (this.shotLock == null) this.shotLock = true;
    pane.append(checkField('套用后设为“定点跟拍”（人物走动、转身时机位保持这个景别）', this.shotLock, (v) => { this.shotLock = v; }));
    for (const [g, list] of SHOT_PRESETS) pane.append(h('div', { class: 'hint', style: { margin: '6px 0 3px' } }, g), h('div', { class: 'grid3' }, list.map((pr) => h('div', { class: 'chip', onclick: () => {
      const ch = subj(); if (!ch) return; App.tl.evaluate(S.time);
      if (this.shotLock) { if (rig.trackMode !== 'lock' || rig.track.charId !== ch.id) this.setTrackMode(rig, ch, 'lock'); applyShot(rig, ch, pr); rig.relock(ch, S.time); App.tl.evaluate(S.time); }
      else { applyShot(rig, ch, pr); if (rig.track?.follow) rig.rebase(); if (rig.trackMode === 'lock') rig.relock(ch, S.time); if (rig.keys.length) { rig.addKey(S.time); App.tl.renderBody(); bus.emit('keys-changed'); } }
      markDirty(); this.live.forEach((f) => f()); toast(`${rig.name}：${pr[1]}${this.shotLock ? ' · 定点跟拍' : rig.keys.length ? `（已在 ${fmtTime(S.time)} 打关键帧）` : ''}`, 'ok', 1500); if (this.shotLock && mode !== 'lock') redraw(); } }, pr[1]))));
    pane.append(h('div', { class: 'hint', style: { marginTop: '8px', lineHeight: 1.7 } }, '左 / 右按观众视角。切到“机位视角”(Tab) 或看右下角预览小窗确认取景。'));
  }
  // 人物面板：一键新建定点跟拍机位
  trackCamCard(ch) {
    const all = SHOT_PRESETS.flatMap(([, l]) => l); if (!this.trackPreset) this.trackPreset = 'back-mid';
    const mine = [...this.vp.cameras.values()].filter((r) => r.track?.charId === ch.id);
    const card = h('div', { class: 'card path-card', style: { marginTop: '12px' } }, h('div', { class: 'lbl' }, '定点跟拍机位'),
      selectField('景别', this.trackPreset, all.map((p) => [p[0], p[1]]), (v) => { this.trackPreset = v; }),
      h('button', { class: 'btn primary block', style: { margin: '6px 0' }, onclick: () => {
        const pr = all.find((p) => p[0] === this.trackPreset) || all[0]; App.tl.evaluate(S.time); const rig = this.vp.addCamera({ name: `${ch.name}·${pr[1]}` });
        applyShot(rig, ch, pr); rig.track = { charId: ch.id, mode: 'lock', anchor: 'chest', look: false, follow: false, smooth: 0.5, base: null }; rig.relock(ch, S.time);
        S.activeCam = rig.id; bus.emit('active-cam'); App.tl.evaluate(S.time); markDirty(); this.renderLeft(); this.renderRight();
        toast(`已新建“${rig.name}”并设为当前机位：人物走到哪、转向哪，它都保持${pr[1]}。按 Tab 查看机位视角`, 'ok', 3200); } }, icon('camera', 14), '新建定点跟拍机位'),
      mine.length ? h('div', { class: 'hint', style: { lineHeight: 1.7 } }, '正在跟拍该人物：', ...mine.map((r) => h('a', { href: '#', style: { color: r.color, marginRight: '8px' }, onclick: (e) => { e.preventDefault(); select('camera', r.id); this.rtabCam = 'shot'; } }, `${r.name}（${{ lock: '定点', follow: '平移', look: '转镜头' }[r.trackMode]}）`)))
        : h('div', { class: 'hint', style: { lineHeight: 1.7 } }, '新建一个机位，锁定在该人物的选定景别上（例如背面中景），人物沿轨道行走、转身时机位始终保持在同一相对位置。'));
    return card;
  }
  // ================= 白模体块 =================
  renderPrim(p) {
    const d = p.data; const m = p.mesh; const wb = this.vp.wb; this.right.append(h('div', { class: 'title' }, d.sub === 'prop' ? `白模资产 · ${PROP_LABEL[d.prop] || d.prop}` : `白模体块 · ${d.type === 'cyl' ? '圆柱' : d.type === 'piece' ? '贴合体块' : '盒体'} (${{ wall: '墙', floor: '地面', ceiling: '天花板', object: '物体' }[d.sub === 'ceiling' ? 'ceiling' : d.kind] || d.kind})`)); const pane = h('div', { class: 'pane' }); this.right.append(pane);
    const pos = vec3Field('位置 (m)', m.position.toArray(), { step: 0.05, onInput: (v) => { m.position.fromArray(v); wb.syncFromMesh(d.id); }, onChange: markDirty }); pane.append(pos);
    const ry = sliderField('绕 Y 旋转 (°)', deg(m.rotation.y), { min: -180, max: 180, step: 1, digits: 0, onInput: (v) => { m.rotation.y = rad(v); wb.syncFromMesh(d.id); }, onChange: markDirty }); pane.append(ry);
    let sz;
    if (d.type === 'piece') { sz = vec3Field('缩放', m.scale.toArray(), { step: 0.05, min: 0.05, onInput: (v) => { m.scale.fromArray(v); wb.syncFromMesh(d.id); }, onChange: markDirty }); pane.append(sz); }
    else if (d.type === 'box') { sz = vec3Field('尺寸 (m)', m.scale.toArray(), { step: 0.05, min: 0.02, onInput: (v) => { m.scale.fromArray(v); wb.syncFromMesh(d.id); }, onChange: markDirty }); pane.append(sz); }
    else { pane.append(sliderField('半径', d.r, { min: 0.05, max: 10, step: 0.01, onInput: (v) => { d.r = v; wb.rebuildPrim(d.id); this.vp.attachGizmo(); }, onChange: markDirty }), sliderField('高度', d.h, { min: 0.05, max: 20, step: 0.01, onInput: (v) => { d.h = v; wb.rebuildPrim(d.id); this.vp.attachGizmo(); }, onChange: markDirty })); }
    this.live.push(() => { setVec(pos, m.position.toArray()); ry.set(deg(m.rotation.y)); if (sz) setVec(sz, m.scale.toArray()); });
    pane.append(h('div', { class: 'grid2', style: { marginTop: '6px' } },
      h('button', { class: 'btn block', onclick: () => App.wbc.duplicatePrim(d.id) }, icon('copy', 14), '复制'),
      h('button', { class: 'btn block', onclick: () => App.wbc.snapToGround(d.id) }, icon('download', 14), '落到地面'),
      h('button', { class: 'btn danger block', onclick: () => App.wbc.deletePrim(d.id) }, icon('trash', 14), '删除'),
      h('button', { class: 'btn block', onclick: () => { select(null); } }, icon('x', 14), '取消选择')));
    pane.append(h('div', { class: 'hint', style: { marginTop: '12px' } }, h('kbd', null, '1'), ' 移动 ', h('kbd', null, '2'), ' 旋转 ', h('kbd', null, '3'), ' 缩放 · ', h('kbd', null, 'Del'), ' 删除'));
  }
  // ================= 场景设置 =================
  renderScene() {
    const P = S.project; const vp = this.vp; this.right.append(h('div', { class: 'title' }, '场景 / 项目')); const pane = h('div', { class: 'pane' }); this.right.append(pane);
    pane.append(h('div', { class: 'card', style: { marginBottom: '12px' } }, h('div', { class: 'lbl' }, '白模场景（场景图 → 白模）'), App.wbc ? App.wbc.buildPanel() : null));
    pane.append(h('div', { class: 'lbl' }, '画面'));
    pane.append(selectField('画幅比例', P.aspect, Object.keys(ASPECTS), (v) => { P.aspect = v; vp.syncAspect(); markDirty(); this.renderRight(); }),
      selectField('导出宽度 (长边)', String(P.width), [['960', '960'], ['1280', '1280'], ['1920', '1920'], ['2560', '2560'], ['3840', '3840']], (v) => { P.width = +v; markDirty(); }),
      colorField('背景色', P.bg, (v) => { P.bg = v; vp.setBackground(v); }, markDirty),
      h('div', { class: 'grid2' }, checkField('显示网格 (G)', P.grid, (v) => { P.grid = v; vp.setGrid(v); markDirty(); }), checkField('阴影', P.shadows, (v) => { P.shadows = v; vp.setShadows(v); markDirty(); })));
    pane.append(h('div', { class: 'lbl', style: { marginTop: '10px' } }, '漫游 / 视角'));
    const fly = vp.fly;
    pane.append(selectField('移动模式', fly.mode, [['fly', '自由飞行'], ['walk', '步行（锁定眼高）']], (v) => fly.setMode(v)),
      sliderField('基础速度 (m/s)', fly.base, { min: 0.5, max: 60, step: 0.1, digits: 1, onInput: (v) => fly.setBase(v) }),
      sliderField('冲刺倍率 (Shift)', fly.sprint, { min: 1.5, max: 8, step: 0.1, digits: 1, onInput: (v) => { fly.sprint = v; } }),
      sliderField('加速度（按住越久越快）', fly.rampRate, { min: 0, max: 2, step: 0.05, onInput: (v) => { fly.rampRate = v; } }),
      sliderField('步行眼高 (m)', fly.eye, { min: 0.8, max: 2.4, step: 0.05, onInput: (v) => { fly.eye = v; } }));
    pane.append(h('div', { class: 'hint', style: { marginTop: '10px', lineHeight: 1.9 } },
      h('kbd', null, 'W'), h('kbd', null, 'A'), h('kbd', null, 'S'), h('kbd', null, 'D'), ' / 方向键 移动 · ', h('kbd', null, 'Q'), h('kbd', null, 'E'), ' 下降/上升 · ', h('kbd', null, 'Shift'), ' 冲刺', h('br'),
      '右键拖动环顾 · 右键+滚轮 调速 · 按住移动键越久越快', h('br'), h('kbd', null, 'C'), ' 在此放置摄像机 · ', h('kbd', null, 'P'), ' 在前方地面放置人偶', h('br'), h('kbd', null, 'K'), ' 摄像机打关键帧 · ', h('kbd', null, 'Space'), ' 播放 · ', h('kbd', null, ', .'), ' 逐帧'));
  }
}
