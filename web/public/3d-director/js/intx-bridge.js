// INTX 画布插件跨帧通信桥接：场景恢复、纯净机位帧定格 PNG、上游参考图叠层、语言同步
import { serialize, loadProject } from './project.js';
import { sizeForLong } from './export-video.js';
import { getMats } from './whitebox/model.js';
import { setLanguage } from './i18n.mjs';
import { toast } from './util.js';

const CHANNEL = 'intx-3d-director';
const isEmbedded = window.parent && window.parent !== window;

let backdropEl = null;
let backdropBar = null;
let backdropUrl = '';
let backdropOpacity = 0.35;

function waitForApp(timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const tick = () => {
      if (window.__app?.App?.vp && window.__app?.S) return resolve(window.__app);
      if (Date.now() - start > timeoutMs) return reject(new Error('3DStudio runtime boot timeout'));
      setTimeout(tick, 40);
    };
    tick();
  });
}

function post(type, payload = {}) {
  if (!isEmbedded) return;
  window.parent.postMessage({ channel: CHANNEL, type, ...payload }, '*');
}

function buildSummary(appWrap) {
  const { App, S } = appWrap;
  const vp = App.vp;
  const rig = vp.getActiveRig();
  const [outW, outH] = sizeForLong(Math.max(S.project.width || 1280, 1280));
  return {
    projectName: S.project.name || '未命名项目',
    aspect: S.project.aspect || '16:9',
    width: outW,
    height: outH,
    duration: Number(S.project.duration || 6),
    currentTime: Number(S.time || 0),
    activeCamName: rig?.name || '导演视角',
    fov: rig?.cam?.fov ? Math.round(rig.cam.fov) : Math.round(vp.camera?.fov || 45),
    cameraCount: vp.cameras?.size || 0,
    characterCount: vp.characters?.size || 0,
    cutCount: Array.isArray(S.cuts) ? S.cuts.length : 0,
  };
}

function ensureBackdropUi() {
  const center = document.getElementById('center');
  if (!center) return;
  if (!backdropEl) {
    backdropEl = document.createElement('img');
    backdropEl.id = 'intx-upstream-backdrop';
    backdropEl.alt = '';
    Object.assign(backdropEl.style, {
      position: 'absolute',
      inset: '0',
      width: '100%',
      height: '100%',
      objectFit: 'contain',
      pointerEvents: 'none',
      zIndex: '2',
      display: 'none',
      opacity: String(backdropOpacity),
    });
    center.appendChild(backdropEl);
  }
  if (!backdropBar) {
    backdropBar = document.createElement('div');
    backdropBar.id = 'intx-backdrop-bar';
    Object.assign(backdropBar.style, {
      position: 'absolute',
      left: '50%',
      bottom: '12px',
      transform: 'translateX(-50%)',
      zIndex: '25',
      display: 'none',
      alignItems: 'center',
      gap: '8px',
      padding: '4px 10px',
      borderRadius: '999px',
      background: 'rgba(18, 20, 26, 0.86)',
      border: '1px solid rgba(255, 255, 255, 0.14)',
      color: '#e6e8ee',
      fontSize: '12px',
      backdropFilter: 'blur(8px)',
    });
    const label = document.createElement('span');
    label.textContent = '参考图叠层';
    const slider = document.createElement('input');
    slider.type = 'range';
    slider.min = '0';
    slider.max = '85';
    slider.value = String(Math.round(backdropOpacity * 100));
    slider.style.width = '84px';
    slider.oninput = () => {
      backdropOpacity = Number(slider.value) / 100;
      if (backdropEl) {
        backdropEl.style.opacity = String(backdropOpacity);
        backdropEl.style.display = backdropUrl && backdropOpacity > 0 ? 'block' : 'none';
      }
    };
    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'btn';
    toggleBtn.style.padding = '2px 8px';
    toggleBtn.style.fontSize = '11px';
    toggleBtn.textContent = '隐藏';
    toggleBtn.onclick = () => {
      if (!backdropEl) return;
      const hidden = backdropEl.style.display === 'none';
      backdropEl.style.display = hidden && backdropUrl ? 'block' : 'none';
      if (hidden && backdropOpacity === 0) {
        backdropOpacity = 0.35;
        slider.value = '35';
        backdropEl.style.opacity = '0.35';
      }
      toggleBtn.textContent = backdropEl.style.display === 'none' ? '显示' : '隐藏';
    };
    backdropBar.append(label, slider, toggleBtn);
    center.appendChild(backdropBar);
  }
}

function setBackdrop(url, opacity) {
  ensureBackdropUi();
  backdropUrl = typeof url === 'string' ? url.trim() : '';
  if (typeof opacity === 'number' && Number.isFinite(opacity)) {
    backdropOpacity = Math.max(0, Math.min(0.85, opacity));
  }
  if (!backdropEl || !backdropBar) return;
  if (!backdropUrl) {
    backdropEl.removeAttribute('src');
    backdropEl.style.display = 'none';
    backdropBar.style.display = 'none';
    return;
  }
  backdropEl.src = backdropUrl;
  backdropEl.style.opacity = String(backdropOpacity);
  backdropEl.style.display = backdropOpacity > 0 ? 'block' : 'none';
  backdropBar.style.display = 'flex';
}

async function captureFrame(appWrap, opts = {}) {
  const { App, S } = appWrap;
  const vp = App.vp;
  if (S.playing && App.tl?.pause) App.tl.pause();
  App.tl?.evaluate?.(S.time || 0);

  const rig = vp.getActiveRig();
  const cam = rig?.cam || vp.camera;
  const longSide = Math.max(768, Math.min(2048, Number(opts.longSide) || 1280));
  const [W, H] = sizeForLong(longSide);

  const mats = getMats();
  const prevLine = mats.line.visible;
  const prevDetail = mats.detail.visible;
  const prevColors = [];

  if (opts.hideLines) {
    mats.line.visible = false;
    mats.detail.visible = false;
  }
  if (opts.charColor === 'gray') {
    for (const ch of vp.characters.values()) {
      if (ch.mesh?.material?.color) {
        prevColors.push([ch, ch.color]);
        ch.mesh.material.color.set('#b9bcc2');
      }
    }
  }

  let dataUrl = '';
  vp.beginExport(W, H);
  try {
    vp.renderExportFrame(cam);
    const webpUrl = vp.canvas.toDataURL('image/webp', 0.9);
    dataUrl = webpUrl.startsWith('data:image/webp') ? webpUrl : vp.canvas.toDataURL('image/png');
  } finally {
    vp.endExport();
    mats.line.visible = prevLine;
    mats.detail.visible = prevDetail;
    for (const [ch, c] of prevColors) {
      ch.mesh?.material?.color?.set(c);
    }
  }

  const sceneJson = serialize({ withClips: true });
  const summary = buildSummary(appWrap);
  return { dataUrl, sceneJson, summary };
}

function enhanceEmbeddedChrome(appWrap) {
  const devSite = document.getElementById('developer-site');
  if (devSite) devSite.style.display = 'none';

  const controls = document.querySelector('#topbar .topbar-controls');
  if (controls && !document.getElementById('intx-capture-btn')) {
    const btn = document.createElement('button');
    btn.id = 'intx-capture-btn';
    btn.type = 'button';
    btn.className = 'btn primary';
    btn.style.fontWeight = '600';
    btn.textContent = '定格输出到画布';
    btn.title = '渲染当前机位帧 PNG 并同步回 INTX 画布节点';
    btn.onclick = async () => {
      btn.disabled = true;
      try {
        const result = await captureFrame(appWrap, { longSide: 1280, hideLines: true });
        post('intx:captured', { requestId: 'toolbar', ...result });
        toast('已定格输出到 INTX 画布节点', 'ok', 1800);
      } catch (err) {
        toast('定格失败：' + (err?.message || err), 'err', 3000);
      } finally {
        btn.disabled = false;
      }
    };
    controls.appendChild(btn);
  }
}

async function initBridge() {
  if (!isEmbedded) return;
  try {
    const appWrap = await waitForApp();
    enhanceEmbeddedChrome(appWrap);

    window.addEventListener('message', async (event) => {
      const msg = event.data;
      if (!msg || msg.channel !== CHANNEL || typeof msg.type !== 'string') return;

      try {
        if (msg.type === 'intx:init') {
          if (msg.locale) {
            setLanguage(msg.locale.startsWith('en') ? 'en' : 'zh-CN');
          }
          if (msg.sceneJson && typeof msg.sceneJson === 'object') {
            await loadProject(msg.sceneJson);
          } else if (msg.title) {
            appWrap.S.project.name = String(msg.title);
            appWrap.bus.emit('project-changed');
          }
          if (msg.upstreamImageUrl) {
            setBackdrop(msg.upstreamImageUrl, 0.32);
          }
          post('intx:inited', { summary: buildSummary(appWrap) });
          return;
        }

        if (msg.type === 'intx:set-backdrop') {
          setBackdrop(msg.url || '', msg.opacity);
          return;
        }

        if (msg.type === 'intx:capture') {
          const result = await captureFrame(appWrap, msg.options || {});
          post('intx:captured', { requestId: msg.requestId || '', ...result });
          return;
        }

        if (msg.type === 'intx:save-scene') {
          const sceneJson = serialize({ withClips: true });
          const summary = buildSummary(appWrap);
          post('intx:scene-saved', { requestId: msg.requestId || '', sceneJson, summary });
        }
      } catch (err) {
        post('intx:error', {
          requestId: msg.requestId || '',
          message: err?.message || String(err),
        });
      }
    });

    post('intx:ready', { summary: buildSummary(appWrap) });
  } catch (err) {
    post('intx:error', { message: err?.message || String(err) });
  }
}

initBridge();
