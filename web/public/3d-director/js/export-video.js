// 导出：MP4 视频（WebCodecs H.264 → VP9 → 可选 ffmpeg）与 PNG 截图
import { S, bus, App, aspectOf } from './state.js';
import { h, modal, toast, selectField, checkField, sliderField, icon, uiPref } from './util.js';
import * as fsx from './fsapi.js';
import { getMats } from './whitebox/model.js';

const safe = (n) => String(n).replace(/[\\/:*?"<>|\s]+/g, '_');
const stamp = () => { const d = new Date(); const p = (x) => String(x).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; };
export function sizeForLong(long) { const a = aspectOf(); return a >= 1 ? [long, Math.round(long / a / 2) * 2] : [Math.round(long * a / 2) * 2, long]; }
const nextTask = () => new Promise((r) => setTimeout(r, 0));

export async function exportVideo() {
  const vp = App.vp; if (!vp.cameras.size) return toast('请先添加摄像机', 'err');
  if (S.playing) App.tl.pause();
  const info = await fsx.info().catch(() => ({})); const hasFfmpeg = !!info.ffmpeg;
  const o = { long: Math.max(S.project.width, 1280), fps: S.project.fps, q: 'high', backend: 'auto', hideLines: uiPref.get('export.hideLines', true), charColor: uiPref.get('export.charColor', 'keep') };
  const sizeLbl = h('div', { class: 'hint', style: { margin: '2px 0 8px' } });
  const upd = () => { const [w, hh] = sizeForLong(o.long); sizeLbl.textContent = `输出 ${w} × ${hh} · ${o.fps} fps · ${S.project.duration.toFixed(1)} 秒 · 共 ${Math.round(S.project.duration * o.fps)} 帧 · 画幅 ${S.project.aspect}`; }; upd();
  const colorRow = h('div', { class: 'hint', style: { margin: '-2px 0 8px', display: 'flex', flexWrap: 'wrap', gap: '4px 12px' } });
  const colorHint = () => colorRow.replaceChildren(...[...vp.characters.values()].filter((c) => c.visible !== false).map((c) => h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '5px' } }, h('i', { style: { width: '10px', height: '10px', borderRadius: '50%', display: 'inline-block', background: o.charColor === 'gray' ? '#b9bcc2' : c.color, border: '1px solid rgba(255,255,255,.25)' } }), c.name))); colorHint();
  const cutInfo = S.cuts.length ? `将按时间轴“镜头切换”自动切换机位（${S.cuts.length} 个切换点）。` : `未设置镜头切换，全程使用当前机位「${vp.getActiveRig()?.name}」。可在时间轴上用胶片图标添加镜头切换。`;
  modal({ title: '导出 MP4 视频', width: 480, body: [
    h('div', { class: 'hint', style: { marginBottom: '8px' } }, cutInfo),
    selectField('分辨率（长边）', String(o.long), [['1280', '1280（720p）'], ['1920', '1920（1080p）'], ['2560', '2560（2K）'], ['3840', '3840（4K）']], (v) => { o.long = +v; upd(); }),
    selectField('帧率', String(o.fps), [12, 15, 24, 25, 30, 48, 60].map((f) => [String(f), f + ' fps']), (v) => { o.fps = +v; upd(); }),
    selectField('画质', o.q, [['std', '标准（文件小）'], ['high', '高'], ['ultra', '极高']], (v) => { o.q = v; }),
    checkField('隐藏白模轮廓线（推荐）：给 Seedance / MiniMax H3 做运镜 / 走位参考时，避免线条被当成画面内容', o.hideLines, (v) => { o.hideLines = v; uiPref.set('export.hideLines', v); }),
    selectField('人偶颜色', o.charColor, [['keep', '保持各角色颜色（与机位预览一致，多人时便于区分）'], ['gray', '统一浅灰（纯黏土，避免颜色影响生成的服装）']], (v) => { o.charColor = v; uiPref.set('export.charColor', v); colorHint(); }), colorRow,
        selectField('编码方式', o.backend, [['auto', '自动（H.264 → VP9）'], ...(hasFfmpeg ? [['ffmpeg', '使用 ffmpeg（bin/ffmpeg.exe，兼容性最好）']] : [])], (v) => { o.backend = v; }), sizeLbl,
    !hasFfmpeg ? h('div', { class: 'hint' }, '提示：如需最大兼容性，可把 ffmpeg.exe 放到软件目录的 bin 文件夹，导出时自动启用。') : null,
  ], buttons: [{ label: '取消' }, { label: '开始导出', primary: true, onClick: () => { setTimeout(() => runExport(o), 30); } }] });
}

// 导出外观：可选隐藏白模线条、可选人偶统一灰色（默认保持各角色颜色，与机位预览一致）；返回恢复函数
function applyExportLook(o) {
  const vp = App.vp; const m = getMats(); const lv = m.line.visible, dv = m.detail.visible; if (o.hideLines) { m.line.visible = false; m.detail.visible = false; }
  const cols = []; if (o.charColor === 'gray') for (const ch of vp.characters.values()) { cols.push([ch, ch.color]); ch.mesh.material.color.set('#b9bcc2'); }
  return () => { m.line.visible = lv; m.detail.visible = dv; for (const [ch, c] of cols) ch.mesh.material.color.set(c); };
}
async function runExport(o) {
  const vp = App.vp; const P = S.project; const fps = o.fps; const total = Math.max(1, Math.round(P.duration * fps)); const [W, H] = sizeForLong(o.long);
  const bar = h('div', { class: 'progress' }, h('i')); const msg = h('div', { style: { margin: '0 0 10px' } }, '准备编码器…'); let cancel = false;
  const m = modal({ title: '正在导出视频', width: 460, body: [msg, bar, h('div', { class: 'hint', style: { marginTop: '10px' } }, '导出期间请勿切换窗口或操作场景。')], buttons: [{ label: '取消导出', danger: true, onClick: () => { cancel = true; return false; }, keep: true }], onClose: () => { cancel = true; } });
  const t0 = S.time, view0 = S.view, cam0 = S.activeCam; const name = `${safe(P.name)}_${stamp()}`; let outRel = `exports/${name}.mp4`; let sink = null;
  let restoreLook = () => {};
  const setP = (i, text) => { bar.firstChild.style.width = Math.round(i / total * 100) + '%'; msg.textContent = text || `渲染并编码：${i} / ${total} 帧`; };
  try {
    sink = await openSink(o, W, H, fps, outRel, setP);
    restoreLook = applyExportLook(o); vp.beginExport(W, H);
    for (let i = 0; i < total; i++) {
      if (cancel) throw new Error('已取消');
      App.tl.evaluate(Math.min(i / fps, P.duration)); const rig = vp.getActiveRig(); vp.renderExportFrame(rig.cam);
      await sink.frame(i, vp.canvas);
      if (i % 3 === 0) { setP(i + 1); await nextTask(); }
    }
    setP(total, '正在写入文件…'); const res = await sink.finish(outRel);
    vp.endExport(); restoreLook(); S.view = view0; App.tl.evaluate(t0); if (cam0 && vp.cameras.has(cam0)) S.activeCam = cam0; bus.emit('active-cam'); m.close();
    const done = modal({ title: '导出完成', width: 460, body: [h('div', { style: { lineHeight: 1.8 } }, `${res.codecLabel} · ${W}×${H} · ${total} 帧`, h('br'), `已保存到：${res.path}`)], buttons: [{ label: '关闭' }, { label: '打开所在文件夹', primary: true, onClick: () => { fsx.showItem(res.rel); } }] });
  } catch (e) {
    vp.endExport(); restoreLook(); S.view = view0; App.tl.evaluate(t0); try { await sink?.abort?.(); } catch {} m.close();
    if (e.message === '已取消') toast('已取消导出', 'info'); else { console.error(e); toast('导出失败：' + e.message, 'err', 8000); }
  }
}

// ---------- 编码后端 ----------
async function openSink(o, W, H, fps, outRel, setP) {
  const bpp = { std: 0.07, high: 0.13, ultra: 0.24 }[o.q]; const bitrate = Math.round(clampBitrate(W * H * fps * bpp));
  const info = await fsx.info().catch(() => ({}));
  if (o.backend === 'ffmpeg' && fsx.ffmpeg && info.ffmpeg) return ffmpegSink(o, W, H, fps, outRel);
  if (typeof VideoEncoder === 'undefined') { if (fsx.ffmpeg && info.ffmpeg) return ffmpegSink(o, W, H, fps, outRel); throw new Error('当前环境不支持 WebCodecs 视频编码'); }
  const { Muxer, ArrayBufferTarget } = await import('../vendor/mp4-muxer/mp4-muxer.mjs');
  const big = W * H > 1920 * 1088; const cands = [
    { codec: big ? 'avc1.640033' : 'avc1.640028', mux: 'avc', label: 'H.264 (MP4)', extra: { avc: { format: 'avc' } } },
    { codec: 'avc1.4d0028', mux: 'avc', label: 'H.264 (MP4)', extra: { avc: { format: 'avc' } } },
    { codec: 'vp09.00.51.08', mux: 'vp9', label: 'VP9 (MP4)', extra: {} },
    { codec: 'vp09.00.41.08', mux: 'vp9', label: 'VP9 (MP4)', extra: {} },
  ];
  let pick = null; for (const c of cands) { try { const r = await VideoEncoder.isConfigSupported({ codec: c.codec, width: W, height: H, bitrate, framerate: fps, ...c.extra }); if (r.supported) { pick = { ...c, cfg: r.config }; break; } } catch {} }
  if (!pick) { if (fsx.ffmpeg && info.ffmpeg) return ffmpegSink(o, W, H, fps, outRel); throw new Error('本机不支持 H.264/VP9 硬件或软件编码。请把 ffmpeg.exe 放入软件目录的 bin 文件夹后重试。'); }
  const target = new ArrayBufferTarget(); const muxer = new Muxer({ target, video: { codec: pick.mux, width: W, height: H, frameRate: fps }, fastStart: 'in-memory', firstTimestampBehavior: 'offset' });
  let err = null; const enc = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => { err = e; } });
  enc.configure({ codec: pick.codec, width: W, height: H, bitrate, framerate: fps, latencyMode: 'quality', ...pick.extra });
  const gop = Math.max(1, Math.round(fps * 2));
  return {
    async frame(i, canvas) {
      if (err) throw new Error('编码器错误：' + err.message);
      const f = new VideoFrame(canvas, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) }); enc.encode(f, { keyFrame: i % gop === 0 }); f.close();
      while (enc.encodeQueueSize > 8) { await new Promise((r) => setTimeout(r, 4)); if (err) throw new Error('编码器错误：' + err.message); }
    },
    async finish(rel) { await enc.flush(); if (err) throw new Error('编码器错误：' + err.message); enc.close(); muxer.finalize(); const bytes = new Uint8Array(target.buffer); await fsx.mkdir('exports'); await fsx.writeBytes(rel, bytes); const inf = await fsx.info().catch(() => ({})); return { rel, path: inf.root && inf.root.length > 2 ? inf.root.replace(/[\\/]+$/, '') + '/' + rel : rel, codecLabel: pick.label, bytes: bytes.length }; },
    abort() { try { enc.close(); } catch {} },
  };
}
const clampBitrate = (b) => Math.min(80e6, Math.max(2e6, b));
async function ffmpegSink(o, W, H, fps, outRel) {
  const crf = { std: 23, high: 18, ultra: 14 }[o.q]; const job = await fsx.ffmpeg.start({ outRel, fps, crf }); const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const cx = cv.getContext('2d');
  return {
    async frame(i, canvas) { cx.drawImage(canvas, 0, 0, W, H); const blob = await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.96)); await fsx.ffmpeg.frame({ id: job.id, data: new Uint8Array(await blob.arrayBuffer()) }); },
    async finish() { const r = await fsx.ffmpeg.finish({ id: job.id }); return { rel: outRel, path: r.out || outRel, codecLabel: 'H.264 (ffmpeg)' }; },
    async abort() { try { await fsx.ffmpeg.finish({ id: job.id }); } catch {} },
  };
}

// ---------- PNG 截图 ----------
export async function snapshotPNG() {
  const vp = App.vp; const rig = vp.getActiveRig(); if (!rig) return toast('请先添加摄像机', 'err'); const [W, H] = sizeForLong(Math.max(S.project.width, 1920));
  vp.beginExport(W, H); let blob; try { vp.renderExportFrame(rig.cam); blob = await new Promise((r) => vp.canvas.toBlob(r, 'image/png')); } finally { vp.endExport(); }
  const bytes = new Uint8Array(await blob.arrayBuffer()); const rel = `exports/${safe(S.project.name)}_${rig.name}_${stamp()}.png`; await fsx.mkdir('exports'); await fsx.writeBytes(rel, bytes);
  toast(`截图已保存：${rel}`, 'ok', 4000); fsx.showItem(rel);
}
