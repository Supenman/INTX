// 时间轴：播放控制、角色动作片段、摄像机关键帧、镜头切换
import { S, bus, App, select, markDirty } from './state.js';
import { h, icon, clamp, uid, fmtTime, toast, promptBox } from './util.js';
import * as THREE from 'three';
import { instLen } from './character.js';
import { retime, deletePath, fitSpeed, isCam, pathSpeed } from './pathops.js';
import { PATH_EASES } from './path.js';

export class Timeline {
  constructor(el) {
    this.el = el; this.pps = 80; this.selClip = null; this.selKey = null; this.selCut = null; this.zoomFit = true; this.menu = null;
    this.build(); bus.on('scene-changed', () => this.renderBody()); bus.on('selection', () => this.renderBody()); bus.on('project-changed', () => { this.syncHead(); this.renderBody(); });
    bus.on('frame', (dt) => this.tick(dt)); bus.on('timeline', () => this.renderBody()); bus.on('history', () => this.renderBody());
    window.addEventListener('resize', () => this.layout()); new ResizeObserver(() => this.layout()).observe(el);
    window.addEventListener('keydown', (e) => this.onKey(e));
    window.addEventListener('pointerdown', (e) => { if (this.menu && !this.menu.contains(e.target)) { this.menu.remove(); this.menu = null; } });
  }
  get lib() { return App.lib; }
  // ---------- 构建 ----------
  build() {
    const P = S.project;
    this.btnPlay = h('button', { class: 'icon-btn', title: '播放/暂停 (空格)', onclick: () => this.toggle() }, icon('play', 18));
    this.btnStop = h('button', { class: 'icon-btn', title: '停止并回到起点', onclick: () => this.stop() }, icon('stop', 16));
    this.timeLbl = h('span', { class: 'tl-time' });
    this.durIn = h('input', { class: 'num small', value: String(P.duration), title: '总时长(秒)', onkeydown: (e) => e.stopPropagation(), onchange: () => { const v = parseFloat(this.durIn.value); if (v > 0.2) { S.project.duration = Math.min(600, v); this.layout(); markDirty(); } this.syncHead(); } });
    this.fpsSel = h('select', { class: 'select', style: { width: '62px' }, onchange: () => { S.project.fps = +this.fpsSel.value; markDirty(); } }, [12, 15, 24, 25, 30, 48, 60].map((f) => h('option', { value: f, selected: f === P.fps }, f)));
    this.loopCk = h('input', { type: 'checkbox', checked: P.loop, onchange: () => { S.project.loop = this.loopCk.checked; } });
    const bar = h('div', { class: 'tl-head' },
      this.btnPlay, this.btnStop,
      h('button', { class: 'icon-btn', title: '添加角色', onclick: () => App.cmd('add-character') }, icon('userPlus', 17)),
      h('button', { class: 'icon-btn', title: '添加摄像机 (C 在当前视角放置)', onclick: () => App.cmd('place-camera') }, icon('camera', 17)),
      h('button', { class: 'icon-btn', title: '为所选摄像机在当前时间打关键帧 (K)', onclick: () => App.cmd('add-key') }, icon('diamond', 15)),
      h('button', { class: 'icon-btn', title: '在播放头处添加镜头切换', onclick: () => App.cmd('add-cut') }, icon('film', 16)),
      h('button', { class: 'icon-btn', title: '在播放头处拆分所选动作片段', onclick: () => this.splitSelected() }, icon('scissors', 16)),
      h('button', { class: 'icon-btn', title: '删除所选 (Del)', onclick: () => App.cmd('delete-timeline') }, icon('trash', 16)),
      this.timeLbl, h('span', { class: 'spacer' }),
      h('label', { class: 'check', style: { margin: 0 } }, this.loopCk, h('span', null, '循环')),
      h('span', { class: 'hint' }, '时长'), this.durIn, h('span', { class: 'hint' }, 'FPS'), this.fpsSel,
      h('button', { class: 'icon-btn', title: '缩小', onclick: () => this.zoom(0.8) }, icon('chevDown', 16)), h('button', { class: 'icon-btn', title: '适应窗口', onclick: () => { this.zoomFit = true; this.layout(); } }, icon('maximize', 15)), h('button', { class: 'icon-btn', title: '放大', onclick: () => this.zoom(1.25) }, icon('plus', 16)));
    this.labels = h('div', { class: 'tl-labels' }); this.scroll = h('div', { class: 'tl-scroll' });
    this.inner = h('div', { class: 'tl-inner' }); this.ruler = h('div', { class: 'tl-ruler' }); this.lanes = h('div', { class: 'tl-lanes' }); this.playhead = h('div', { class: 'tl-play' });
    this.inner.append(this.ruler, this.lanes, this.playhead); this.scroll.append(this.inner);
    this.el.append(bar, h('div', { class: 'tl-body' }, this.labels, this.scroll));
    this.scroll.addEventListener('scroll', () => { this.labels.scrollTop = this.scroll.scrollTop; });
    this.ruler.addEventListener('pointerdown', (e) => this.scrub(e));
    this.lanes.addEventListener('pointerdown', (e) => { if (e.target === this.lanes || e.target.classList.contains('tl-lane')) { if (e.button === 0) this.scrub(e); } });
    this.scroll.addEventListener('wheel', (e) => { if (e.ctrlKey) { e.preventDefault(); this.zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15); } }, { passive: false });
    this.syncHead();
  }
  syncHead() { const P = S.project; this.durIn.value = String(+P.duration.toFixed(2)); this.fpsSel.value = String(P.fps); this.loopCk.checked = !!P.loop; this.timeLbl.replaceChildren(h('b', null, fmtTime(S.time)), ' / ' + fmtTime(P.duration)); this.btnPlay.replaceChildren(icon(S.playing ? 'pause' : 'play', 18)); }
  layout() { const w = this.scroll.clientWidth - 24; if (this.zoomFit && w > 100) this.pps = Math.max(20, w / S.project.duration); this.renderBody(); }
  zoom(f) { this.zoomFit = false; const cx = S.time * this.pps - this.scroll.scrollLeft; this.pps = clamp(this.pps * f, 14, 600); this.renderBody(); this.scroll.scrollLeft = S.time * this.pps - cx; }
  x(t) { return t * this.pps; }
  // ---------- 行 ----------
  rows() {
    const vp = App.vp; const rows = [{ type: 'cuts', label: '镜头切换' }];
    const selCam = S.sel.kind === 'camera' ? vp.cameras.get(S.sel.id) : vp.getActiveRig(); if (selCam) { rows.push({ type: 'keys', rig: selCam, label: `运镜 · ${selCam.name}`, color: selCam.color }); if (selCam.path) rows.push({ type: 'path', obj: selCam, rig: selCam, label: '　↳ 机位轨道', color: selCam.color }); }
    for (const ch of vp.characters.values()) { rows.push({ type: 'char', ch, label: ch.name, color: ch.color }); if (ch.path) rows.push({ type: 'path', obj: ch, ch, label: '　↳ 运动轨道', color: ch.color }); }
    return rows;
  }
  renderBody() {
    if (!App.vp) return; const rows = this.rows(); const W = Math.max(this.scroll.clientWidth, this.x(S.project.duration) + 60);
    this.inner.style.width = W + 'px'; this.labels.replaceChildren(h('div', { class: 'tl-lab-head' }), ...rows.map((r) => h('div', { class: 'tl-lab' + ((r.ch && S.sel.id === r.ch.id) || (r.rig && S.sel.id === r.rig.id) ? ' sel' : ''), onclick: () => { if (r.ch) select('character', r.ch.id); else if (r.rig) select('camera', r.rig.id); } }, r.color ? h('span', { class: 'dot', style: { background: r.color } }) : null, r.label)));
    // 刻度
    this.ruler.replaceChildren(); const step = this.pps > 200 ? 0.1 : this.pps > 90 ? 0.5 : this.pps > 40 ? 1 : 2; const dur = S.project.duration;
    for (let t = 0; t <= dur + 1e-6; t += step) { const major = Math.abs(t - Math.round(t)) < 1e-6; this.ruler.append(h('div', { class: 'tl-tick' + (major ? '' : ' minor'), style: { left: this.x(t) + 'px' } }, major ? Math.round(t) + 's' : '')); }
    this.ruler.append(h('div', { style: { position: 'absolute', left: this.x(dur) + 'px', top: 0, bottom: 0, width: '2px', background: '#3b4558' } }));
    this.lanes.replaceChildren(...rows.map((r) => this.lane(r))); this.updatePlayhead(); this.syncHead();
  }
  lane(r) {
    const el = h('div', { class: 'tl-lane' + (r.ch && S.sel.id === r.ch.id ? ' sel' : ''), style: { width: this.x(S.project.duration) + 'px' } });
    if (r.type === 'cuts') {
      const cuts = [...S.cuts].sort((a, b) => a.t - b.t);
      cuts.forEach((c, i) => { const rig = App.vp.cameras.get(c.camId); if (!rig) return; const end = i + 1 < cuts.length ? cuts[i + 1].t : S.project.duration;
        const b = h('div', { class: 'tl-cut', style: { left: this.x(c.t) + 'px', width: Math.max(8, this.x(end - c.t)) + 'px', background: rig.color, outline: this.selCut === c.id ? '2px solid #fff' : '' }, title: `${rig.name}（右键删除，拖动调整切换时间）` }, rig.name);
        b.addEventListener('pointerdown', (e) => { if (e.button === 0) { this.selCut = c.id; this.drag(e, (dx) => { c.t = clamp(this.snapT(c.t0 + dx / this.pps, c), 0, S.project.duration - 0.05); this.renderBody(); this.evaluate(S.time); }, () => { c.t0 = c.t; }, () => { S.cuts.sort((a, b) => a.t - b.t); markDirty(); this.renderBody(); }); c.t0 = c.t; e.stopPropagation(); } });
        b.addEventListener('contextmenu', (e) => { e.preventDefault(); this.menuAt(e, [['删除此镜头切换', () => { S.cuts = S.cuts.filter((x) => x.id !== c.id); markDirty(); this.renderBody(); this.evaluate(S.time); }]]); });
        el.append(b); });
      if (!cuts.length) el.append(h('div', { class: 'hint', style: { position: 'absolute', left: '8px', top: '5px' } }, '未设置切换时，全程使用“当前机位”；选中机位后点击胶片图标添加镜头切换'));
    } else if (r.type === 'keys') {
      el.style.background = 'rgba(255,197,61,.03)';
      for (const k of r.rig.keys) { const d = h('div', { class: 'tl-key' + (this.selKey && this.selKey.rig === r.rig && this.selKey.k === k ? ' sel' : ''), style: { left: this.x(k.t) + 'px', background: this.selKey?.k === k ? '#fff' : r.color }, title: `关键帧 ${k.t.toFixed(2)}s (${k.ease})` });
        d.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; e.stopPropagation(); this.selKey = { rig: r.rig, k }; select('camera', r.rig.id); this.setTime(k.t); const t0 = k.t; this.drag(e, (dx) => { k.t = clamp(Math.round((t0 + dx / this.pps) * S.project.fps) / S.project.fps, 0, S.project.duration); d.style.left = this.x(k.t) + 'px'; }, null, () => { r.rig.keys.sort((a, b) => a.t - b.t); markDirty(); this.renderBody(); bus.emit('keys-changed'); }); });
        d.addEventListener('contextmenu', (e) => { e.preventDefault(); this.menuAt(e, [['删除关键帧', () => { r.rig.keys = r.rig.keys.filter((x) => x !== k); markDirty(); this.renderBody(); bus.emit('keys-changed'); }], ...['smooth', 'linear', 'curve', 'in', 'out', 'hold'].map((n) => ['插值: ' + { smooth: '平滑', linear: '线性', curve: '曲线匀速', in: '渐入', out: '渐出', hold: '保持' }[n], () => { k.ease = n; markDirty(); this.renderBody(); }])]); });
        el.append(d); }
    } else if (r.type === 'path') {
      const o = r.obj, P = o.path; el.style.background = 'rgba(54,207,201,.03)';
      const lbl = () => `轨道 ${P.length.toFixed(1)} m · ${(P.t1 - P.t0).toFixed(1)} s · ${pathSpeed(P).toFixed(2)} m/s`;
      const b = h('div', { class: 'tl-path', style: { left: this.x(P.t0) + 'px', width: Math.max(10, this.x(P.t1 - P.t0)) + 'px', borderColor: o.color }, title: '运动轨道：拖动整体平移时间，拖两端调整起止（速度随之改变），右键更多' }, h('span', null, lbl()), h('i', { class: 'h l' }), h('i', { class: 'h r' }));
      b.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; e.stopPropagation(); select(isCam(o) ? 'camera' : 'character', o.id); const mode = e.target.classList.contains('l') ? 'l' : e.target.classList.contains('r') ? 'r' : 'm'; const a0 = P.t0, a1 = P.t1;
        this.drag(e, (dx) => { const dt = dx / this.pps; let t0 = a0, t1 = a1; if (mode === 'm') { const d = Math.max(-a0, dt); t0 = a0 + d; t1 = a1 + d; } else if (mode === 'l') t0 = Math.min(a1 - 0.1, Math.max(0, a0 + dt)); else t1 = Math.max(a0 + 0.1, a1 + dt);
          retime(o, t0, t1); b.style.left = this.x(P.t0) + 'px'; b.style.width = Math.max(10, this.x(P.t1 - P.t0)) + 'px'; b.firstChild.textContent = lbl(); }, null, () => { markDirty(); bus.emit('paths'); this.renderBody(); }); });
      b.addEventListener('contextmenu', (e) => { e.preventDefault(); this.menuAt(e, [['删除轨道', () => deletePath(o)], ...[['步行 1.35 m/s', 1.35], ['快走 1.8 m/s', 1.8], ['跑步 3.6 m/s', 3.6]].map(([n, v]) => ['按' + n + '计算时长', () => fitSpeed(o, v)]), ...Object.entries(PATH_EASES).map(([k, n]) => [(P.ease === k ? '✓ ' : '　') + '速度：' + n, () => { P.ease = k; markDirty(); this.evaluate(S.time); }])]); });
      el.append(b);
    } else if (r.type === 'char') {
      for (const ci of r.ch.clips) { const clip = this.lib.get(ci.clipId); const len = instLen(ci);
        const b = h('div', { class: 'tl-clip' + (this.selClip === ci.id ? ' sel' : '') + (ci.enabled === false ? ' disabled' : ''), style: { left: this.x(ci.start) + 'px', width: Math.max(10, this.x(len)) + 'px', background: ci.inPlace ? '#1f5f8b' : '', borderColor: ci.inPlace ? '#3b8bd0' : '' }, title: `${clip?.name || '?'}  ${ci.start.toFixed(2)}s · ${len.toFixed(2)}s${ci.inPlace ? ' · 原地' : ''}${ci.loop ? ' · 循环' : ''}${ci.auto === 'path' ? ' · 沿轨道自动行走（步伐随位移同步）' : ''}\n拖动移动，拖边缘裁剪，右键更多` }, (ci.loop ? '⟳ ' : '') + (clip?.name || '缺失动作'), h('i', { class: 'h l' }), h('i', { class: 'h r' }));
        b.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; e.stopPropagation(); this.selClip = ci.id; select('character', r.ch.id); const mode = e.target.classList.contains('l') ? 'l' : e.target.classList.contains('r') ? 'r' : 'm'; const o = { ...ci }; const fps = S.project.fps;
          this.drag(e, (dx) => { const dt = dx / this.pps; const q = (v) => Math.round(v * fps) / fps;
            if (mode === 'm') ci.start = Math.max(0, q(this.snapStart(o.start + dt, ci, r.ch)));
            else if (mode === 'l' && ci.loop) { const nd = clamp(q(dt), -o.start, o.len - 0.1); ci.start = o.start + nd; ci.len = o.len - nd; }
            else if (ci.loop) ci.len = Math.max(0.1, q(o.len + dt));
            else if (mode === 'l') { const nd = clamp(q(dt), -o.trimIn / o.speed, (o.trimOut - o.trimIn) / o.speed - 0.1); ci.start = Math.max(0, o.start + nd); ci.trimIn = o.trimIn + nd * o.speed; }
            else { const nl = Math.max(0.1, q((o.trimOut - o.trimIn) / o.speed + dt)); const clipD = clip ? clip.duration : 1e9; ci.trimOut = Math.min(clipD, o.trimIn + nl * o.speed); }
            b.style.left = this.x(ci.start) + 'px'; b.style.width = Math.max(10, this.x(instLen(ci))) + 'px'; this.evaluate(S.time); }, null, () => { this.extendDuration(); markDirty(); this.renderBody(); bus.emit('clips-changed'); });
          this.renderBody(); });
        b.addEventListener('contextmenu', (e) => { e.preventDefault(); this.selClip = ci.id; select('character', r.ch.id); this.menuAt(e, [['在播放头处拆分', () => this.splitClip(r.ch, ci)], ['复制片段', () => this.duplicateClip(r.ch, ci)], [ci.inPlace ? '取消原地' : '设为原地(去除位移)', () => { ci.inPlace = !ci.inPlace; markDirty(); this.renderBody(); this.evaluate(S.time); bus.emit('clips-changed'); }], [ci.loop ? '取消循环' : '循环播放（拖右边缘延长）', () => { if (ci.loop) { ci.loop = false; delete ci.len; delete ci.auto; } else { ci.len = instLen(ci); ci.loop = true; } this.extendDuration(); markDirty(); this.renderBody(); this.evaluate(S.time); bus.emit('clips-changed'); }], [ci.enabled === false ? '启用' : '禁用', () => { ci.enabled = ci.enabled === false; markDirty(); this.renderBody(); this.evaluate(S.time); }], ['删除', () => { r.ch.clips = r.ch.clips.filter((x) => x !== ci); markDirty(); this.renderBody(); this.evaluate(S.time); bus.emit('clips-changed'); }]]); });
        el.append(b); }
    }
    return el;
  }
  snapStart(t, ci, ch) { const fps = S.project.fps; let best = t, bd = 8 / this.pps; const cands = [0, S.time]; for (const o of ch.clips) if (o !== ci) { cands.push(o.start, o.start + instLen(o)); } if (ch.path) cands.push(ch.path.t0, ch.path.t1); for (const c of cands) { if (Math.abs(c - t) < bd) { bd = Math.abs(c - t); best = c; } } return best; }
  snapT(t, self) { return Math.round(t * S.project.fps) / S.project.fps; }
  extendDuration() { let e = S.project.duration; for (const ch of App.vp.characters.values()) e = Math.max(e, ch.endTime); if (e > S.project.duration + 1e-6) { S.project.duration = Math.ceil(e * 10) / 10; this.layout(); } }
  drag(e, move, begin, end) { const x0 = e.clientX; begin && begin(); const mv = (ev) => move(ev.clientX - x0); const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); end && end(); }; window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); }
  menuAt(e, items) { this.menu?.remove(); const m = h('div', { style: { position: 'fixed', left: e.clientX + 'px', top: e.clientY + 'px', zIndex: 300, background: '#1b212b', border: '1px solid #323c4d', borderRadius: '10px', padding: '4px', minWidth: '170px', boxShadow: '0 10px 30px rgba(0,0,0,.5)' } }); for (const [label, fn] of items) m.append(h('div', { class: 'li', style: { padding: '7px 12px', cursor: 'pointer', borderRadius: '6px', fontSize: '12.5px' }, onmouseenter: (ev) => ev.target.style.background = '#262f3d', onmouseleave: (ev) => ev.target.style.background = '', onclick: () => { m.remove(); this.menu = null; fn(); } }, label)); document.body.append(m); this.menu = m; }
  // ---------- 播放头 ----------
  scrub(e) { const rect = this.inner.getBoundingClientRect(); const mv = (ev) => this.setTime(clamp((ev.clientX - rect.left) / this.pps, 0, S.project.duration)); mv(e); const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); }; window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); }
  setTime(t) { this.evaluate(clamp(t, 0, S.project.duration)); }
  updatePlayhead() { this.playhead.style.left = this.x(S.time) + 'px'; }
  evaluate(t) {
    S.time = t; const vp = App.vp; if (!vp) return;
    // 跟拍：先求目标在第 0 秒的位置（跟随模式的基准），再求当前时间
    const trk = [...vp.cameras.values()].filter((r) => r.track && vp.characters.has(r.track.charId)); const base0 = new Map();
    for (const r of trk) if (r.trackMode === 'follow' && !base0.has(r.track.charId)) { const ch = vp.characters.get(r.track.charId); ch.evaluate(0, App.lib); base0.set(ch.id, ch.groundWorld(new THREE.Vector3())); }
    for (const ch of vp.characters.values()) ch.evaluate(t, App.lib);
    for (const r of vp.cameras.values()) r.evaluate(t);
    for (const r of trk) { const ch = vp.characters.get(r.track.charId); if (r.trackMode === 'lock') { r.applyLock(ch, t, r.track.look ? ch.anchorWorld(r.track.anchor || 'chest') : null); continue; } const off = r.trackMode === 'follow' ? ch.groundWorld(new THREE.Vector3()).sub(base0.get(ch.id)) : null; r.applyTracking(off, r.track.look !== false ? ch.anchorWorld(r.track.anchor || 'chest') : null); }
    const cuts = [...S.cuts].sort((a, b) => a.t - b.t).filter((c) => vp.cameras.has(c.camId)); if (cuts.length) { let cur = cuts[0]; for (const c of cuts) if (c.t <= t + 1e-6) cur = c; if (S.activeCam !== cur.camId) { S.activeCam = cur.camId; bus.emit('active-cam'); } }
    this.updatePlayhead(); this.timeLbl.replaceChildren(h('b', null, fmtTime(t)), ' / ' + fmtTime(S.project.duration)); bus.emit('time', t);
    // 保持播放头可见
    if (S.playing) { const x = this.x(t), sl = this.scroll.scrollLeft, w = this.scroll.clientWidth; if (x > sl + w - 30 || x < sl) this.scroll.scrollLeft = Math.max(0, x - 40); }
  }
  toggle() { if (S.playing) this.pause(); else this.play(); }
  play() { if (S.time >= S.project.duration - 1e-3) this.evaluate(0); S.playing = true; this.syncHead(); bus.emit('play-state'); }
  pause() { S.playing = false; this.syncHead(); bus.emit('play-state'); }
  stop() { S.playing = false; this.evaluate(0); this.syncHead(); bus.emit('play-state'); }
  tick(dt) { if (!S.playing) return; let t = S.time + Math.min(dt, 0.1); if (t >= S.project.duration) { if (S.project.loop) t = 0; else { t = S.project.duration; this.evaluate(t); this.pause(); return; } } this.evaluate(t); }
  // ---------- 片段操作 ----------
  addClip(ch, clip, { start } = {}) {
    const s = start ?? (ch.clips.length ? ch.endTime : S.time); const ci = { id: uid('ci'), clipId: clip.id, start: s, trimIn: 0, trimOut: clip.duration, speed: 1, inPlace: false, enabled: true };
    ch.clips.push(ci); this.selClip = ci.id; this.extendDuration(); this.evaluate(S.time); markDirty(); this.renderBody(); bus.emit('clips-changed'); return ci;
  }
  splitClip(ch, ci) {
    const t = S.time; const len = instLen(ci); if (t <= ci.start + 0.05 || t >= ci.start + len - 0.05) { toast('播放头需要位于片段内部', 'err'); return; }
    if (ci.loop) { const b = { ...ci, id: uid('ci'), start: t, len: ci.start + len - t }; delete b.auto; ci.len = t - ci.start; ch.clips.push(b); markDirty(); this.renderBody(); bus.emit('clips-changed'); return; }
    const cut = ci.trimIn + (t - ci.start) * ci.speed; const b = { ...ci, id: uid('ci'), start: t, trimIn: cut }; ci.trimOut = cut; ch.clips.push(b); markDirty(); this.renderBody(); bus.emit('clips-changed');
  }
  splitSelected() { const ch = App.vp.characters.get(S.sel.id); if (!ch) return; const ci = ch.clips.find((c) => c.id === this.selClip); if (ci) this.splitClip(ch, ci); else toast('先选中一个动作片段', 'err'); }
  duplicateClip(ch, ci) { const len = instLen(ci); const n = { ...ci, id: uid('ci'), start: ci.start + len }; delete n.auto; ch.clips.push(n); this.extendDuration(); markDirty(); this.renderBody(); bus.emit('clips-changed'); }
  deleteSelected() {
    if (this.selKey) { const { rig, k } = this.selKey; rig.keys = rig.keys.filter((x) => x !== k); this.selKey = null; markDirty(); this.renderBody(); bus.emit('keys-changed'); return true; }
    if (this.selClip) { for (const ch of App.vp.characters.values()) { const i = ch.clips.findIndex((c) => c.id === this.selClip); if (i >= 0) { ch.clips.splice(i, 1); this.selClip = null; markDirty(); this.renderBody(); this.evaluate(S.time); bus.emit('clips-changed'); return true; } } }
    if (this.selCut) { S.cuts = S.cuts.filter((c) => c.id !== this.selCut); this.selCut = null; markDirty(); this.renderBody(); return true; }
    return false;
  }
  onKey(e) {
    const t = e.target; if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    if (e.code === 'Space') { e.preventDefault(); this.toggle(); }
    else if (e.key === ',' || e.key === '<') this.setTime(S.time - 1 / S.project.fps); else if (e.key === '.' || e.key === '>') this.setTime(S.time + 1 / S.project.fps);
    else if (e.key === 'Home') this.setTime(0); else if (e.key === 'End') this.setTime(S.project.duration);
  }
}
