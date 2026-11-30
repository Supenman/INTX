// AI 导演面板：右侧对话栏 + 模型设置
import { S, App, bus } from '../state.js';
import { h, icon, toast, modal, uid, uiPref } from '../util.js';
import { ai } from './client.js';
import { SYSTEM_PROMPT, SCHEMA, userMessage } from './prompt.js';
import { applyScript } from './director.js';
import { getLanguage, translate as tr } from '../i18n.mjs';

const EXAMPLES = [
  '红色人物从白色人物身后 6 米跑过来，然后将白色人物踢倒在地，用定点跟拍',
  '白色人物走到一个沙包旁，跳跃跨过沙包并腾空飞起一脚踢向对面的红色人物，切镜到2号相机拍红色人物倒地的特写',
  '白色人物走到箱子旁挥手，再快走回原地转身，然后切到2号机拍正面近景',
];
const MAX_HISTORY = 4;
const uniqCI = (arr) => { const seen = new Set(); return arr.filter((m) => { const k = String(m || '').trim().toLowerCase(); if (!k || seen.has(k)) return false; seen.add(k); return true; }); };
// 模型选择：点开显示全部模型（浏览器自带的 datalist 会按输入框里的文字过滤，只剩一个），输入文字时按包含关系筛选，也可以直接填列表里没有的模型名
function modelPicker() {
  let opts = [], open = false, filter = '';
  const input = h('input', { class: 'input', style: { flex: 1 }, placeholder: '选择或输入模型名', autocomplete: 'off' });
  const list = h('div', { class: 'ai-mlist', style: { display: 'none' } });
  const render = () => {
    const q = filter.trim().toLowerCase(); const shown = q ? opts.filter((m) => m.toLowerCase().includes(q)) : opts; const cur = input.value.trim().toLowerCase();
    list.replaceChildren(...[h('div', { class: 'ai-mlist-hd' }, q ? `匹配 ${shown.length} / ${opts.length} 个模型` : `共 ${opts.length} 个模型`),
      ...shown.map((m) => h('div', { class: 'ai-mopt' + (m.toLowerCase() === cur ? ' on' : ''), title: m, onmousedown: (e) => { e.preventDefault(); input.value = m; api.close(); } }, m)),
      !shown.length ? h('div', { class: 'hint', style: { padding: '6px 10px' } }, '列表里没有，保存时会直接使用你输入的名称') : null].filter(Boolean));
  };
  const api = {
    input, list,
    toggle: h('button', { class: 'btn sm', title: '显示全部模型', onclick: () => { if (open) api.close(); else { api.show(true); input.focus(); } } }, icon('chevDown', 14)),
    setOptions(a) { opts = uniqCI(a); if (open) render(); },
    show(all) { filter = all ? '' : input.value; open = true; list.style.display = ''; render(); },
    close() { open = false; list.style.display = 'none'; },
  };
  input.addEventListener('focus', () => api.show(true));
  input.addEventListener('input', () => api.show(false));
  input.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== input) api.close(); }, 150));
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && open) { const q = input.value.trim().toLowerCase(); const hit = opts.filter((m) => m.toLowerCase().includes(q)); if (hit.length === 1) input.value = hit[0]; api.close(); } });
  return api;
}

export class AIPanel {
  constructor() {
    this.el = h('aside', { id: 'ai' }); document.getElementById('app').append(this.el);
    this.turns = []; this.busy = null; this.cfg = null; this.presets = null; this.open = false;
    this.build(); if (uiPref.get('ai.open', false)) this.toggle(true);
    bus.on('history', () => this.syncUndo());
  }
  async load() { try { [this.presets, this.cfg] = await Promise.all([ai.presets(), ai.config()]); } catch (e) { this.loadErr = e.message; } this.syncHead(); }
  toggle(v = !this.open) {
    this.open = v; document.getElementById('app').classList.toggle('ai-open', v); uiPref.set('ai.open', v); bus.emit('ai-panel', v);
    if (v) { if (!this.presets) this.load(); setTimeout(() => this.input.focus(), 30); }
    window.dispatchEvent(new Event('resize'));
  }
  get preset() { return this.presets?.find((p) => p.id === this.cfg?.active); }
  get ready() { const p = this.preset; if (!p) return false; const c = this.cfg.providers[p.id]; return p.noKey || c?.hasKey; }
  build() {
    this.chip = h('button', { class: 'ai-chip', title: '模型设置', onclick: () => this.settings() });
    this.modeSeg = h('div', { class: 'seg ai-mode', title: '快速：尽量关闭模型思考，几秒出结果；精细：允许思考，更准但更慢' },
      h('button', { onclick: () => this.setMode('fast') }, '快速'), h('button', { onclick: () => this.setMode('fine') }, '精细'));
    const head = h('div', { class: 'ai-head' }, h('b', null, icon('wand', 15), ' AI 导演'), h('span', { class: 'spacer' }),
      h('button', { class: 'icon-btn', title: '新对话（清空对话记录，不影响场景）', onclick: () => { if (this.busy) return; this.turns = []; this.renderMsgs(); } }, icon('refresh', 16)),
      h('button', { class: 'icon-btn', title: '模型设置', onclick: () => this.settings() }, icon('settings', 16)),
      h('button', { class: 'icon-btn', title: '关闭', onclick: () => this.toggle(false) }, icon('x', 16)));
    this.msgs = h('div', { class: 'ai-msgs' });
    this.input = h('textarea', { class: 'input ai-input', rows: 3, placeholder: '描述镜头，例如：白色人物走到箱子旁挥手，切到2号机拍正面近景', onkeydown: (e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); this.send(); } } });
    this.sendBtn = h('button', { class: 'btn primary', onclick: () => (this.busy ? this.stop() : this.send()) }, icon('play', 14), '生成');
    const foot = h('div', { class: 'ai-foot' }, this.input, h('div', { class: 'row', style: { marginTop: '6px' } }, h('span', { class: 'hint' }, 'Enter 发送 · Shift+Enter 换行'), h('span', { class: 'spacer' }), this.sendBtn));
    this.el.append(head, h('div', { class: 'ai-sub' }, this.chip, this.modeSeg), this.msgs, foot); this.renderMsgs(); this.syncHead();
  }
  syncHead() {
    const p = this.preset, c = p && this.cfg.providers[p.id];
    this.chip.replaceChildren(...[icon('activity', 13), h('span', null, p ? `${p.name} · ${c.model || '未选模型'}` : (this.loadErr ? '读取设置失败' : '正在读取设置…')), p && !this.ready ? h('i', { class: 'warn' }, '未配置') : null].filter(Boolean));
    const m = this.cfg?.mode || 'fast'; [...this.modeSeg.children].forEach((b, i) => b.classList.toggle('on', (i === 0) === (m === 'fast')));
  }
  async setMode(m) { try { this.cfg = await ai.saveGlobal({ mode: m }); this.syncHead(); } catch (e) { toast(e.message, 'err'); } }
  // ---------------- 消息 ----------------
  renderMsgs() {
    const out = [];
    if (!this.turns.length) out.push(h('div', { class: 'ai-empty' }, h('div', { class: 'ai-empty-t' }, '用一句话描述镜头'), h('div', { class: 'hint', style: { lineHeight: 1.7, marginBottom: '10px' } }, 'AI 会摆好人物、道具和机位，安排走位、动作、景别和切镜。每次生成都可以一键撤销，也可以继续说“慢一点”“换个机位”来修改。'),
      ...EXAMPLES.map((t) => h('div', { class: 'chip ai-ex', onclick: () => { this.input.value = tr(t); this.input.focus(); } }, t))));
    for (const t of this.turns) out.push(this.renderTurn(t));
    this.msgs.replaceChildren(...out); this.msgs.scrollTop = this.msgs.scrollHeight;
  }
  renderTurn(t) {
    const user = h('div', { class: 'ai-user' }, t.text);
    let card;
    if (t.state === 'running') { t.progEl = h('div', { class: 'hint' }, t.progress || '正在连接模型…'); card = h('div', { class: 'ai-card running' }, h('div', { class: 'ai-spin' }), t.progEl); }
    else if (t.state === 'error') card = h('div', { class: 'ai-card err' }, h('div', null, icon('info', 14), ' ', t.error), t.raw ? h('details', null, h('summary', null, '模型原始输出'), h('pre', { class: 'ai-pre' }, t.raw)) : null, h('div', { class: 'row', style: { marginTop: '8px' } }, h('button', { class: 'btn sm', onclick: () => this.send(t.text, t) }, icon('refresh', 13), '重试'), h('button', { class: 'btn sm', onclick: () => this.settings() }, icon('settings', 13), '模型设置')));
    else if (t.state === 'cancelled') card = h('div', { class: 'ai-card' }, h('span', { class: 'hint' }, '已停止'));
    else {
      const s = t.script || {}, r = t.report || { changes: [], warnings: [], assumptions: [] };
      t.undoBtn = h('button', { class: 'btn sm', onclick: () => this.undoTurn(t) }, icon('undo', 13), t.undone ? '已撤销' : '撤销本次');
      card = h('div', { class: 'ai-card' },
        h('div', { class: 'ai-reply' }, s.reply || '（没有说明）'),
        r.mapping?.length ? h('div', { class: 'ai-sec' }, h('div', { class: 'ai-li dim' }, '对应：', r.mapping.join('，'))) : null,
        r.assumptions.length ? h('div', { class: 'ai-sec' }, h('div', { class: 'lbl' }, '假设'), ...r.assumptions.map((x) => h('div', { class: 'ai-li dim' }, '· ', x))) : null,
        r.changes.length ? h('div', { class: 'ai-sec' }, h('div', { class: 'lbl' }, '已执行'), ...r.changes.map((x) => h('div', { class: 'ai-li' }, icon('check', 12), ' ', x))) : null,
        r.warnings.length ? h('div', { class: 'ai-sec' }, ...r.warnings.map((x) => h('div', { class: 'ai-li warn' }, '⚠ ', x))) : null,
        h('div', { class: 'row', style: { marginTop: '8px', flexWrap: 'wrap' } },
          r.changes.length ? h('button', { class: 'btn sm primary', onclick: () => { App.tl.setTime(r.start || 0); App.tl.play(); } }, icon('play', 13), '播放') : null,
          r.changes.length ? t.undoBtn : null,
          h('button', { class: 'btn sm', onclick: () => this.showScript(t) }, icon('copy', 13), '脚本')),
        h('div', { class: 'hint ai-meta' }, `${t.meta?.model || ''} · ${((t.meta?.ms || 0) / 1000).toFixed(1)} 秒${t.meta?.repaired ? ' · 已自动修复格式' : ''}`));
      this.syncUndo();
    }
    return h('div', { class: 'ai-turn' }, user, card);
  }
  syncUndo() { for (const t of this.turns) if (t.undoBtn) { if (t.undone && App.history && App.history.i === t.histIndex) { t.undone = false; t.undoBtn.replaceChildren(icon('undo', 13), '撤销本次'); }   /* 重做（Ctrl+Shift+Z）后恢复为有效 */ const can = !t.undone && App.history && App.history.i === t.histIndex; t.undoBtn.disabled = !can; t.undoBtn.title = t.undone ? '' : can ? '撤销这次 AI 生成的全部改动' : '之后场景又有修改，请用 Ctrl+Z 逐步撤销'; } }
  undoTurn(t) { if (App.history.i !== t.histIndex) { toast('之后场景又有修改，请用 Ctrl+Z 逐步撤销', 'info'); return; } App.history.undo(); t.undone = true; this.renderMsgs(); toast('已撤销这次 AI 生成的改动', 'ok'); }
  showScript(t) { const pre = h('pre', { class: 'ai-pre', style: { maxHeight: '60vh' } }, JSON.stringify(t.script, null, 2)); modal({ title: '导演脚本（模型输出）', width: 640, body: pre, buttons: [{ label: '复制', keep: true, onClick: () => { navigator.clipboard?.writeText(pre.textContent); toast('已复制', 'ok', 1000); } }, { label: '关闭' }] }); }
  // ---------------- 发送 ----------------
  async send(text = this.input.value.trim(), retryTurn = null) {
    if (this.busy || !text) return; if (!this.presets) await this.load();
    if (!this.ready) { toast('请先配置模型（厂商、API Key、模型）', 'info'); this.settings(); return; }
    const t = retryTurn || { id: uid('turn'), text }; Object.assign(t, { state: 'running', progress: '', error: null, raw: null }); if (!retryTurn) { this.turns.push(t); this.input.value = ''; }
    const prev = this.turns.filter((x) => x !== t && x.state === 'done' && x.script && !x.undone).slice(-MAX_HISTORY);
    const messages = []; for (const x of prev) messages.push({ role: 'user', content: x.text }, { role: 'assistant', content: JSON.stringify(x.script) });
    const pv = this.preset, pc = this.cfg.providers[pv.id];
    messages.push({ role: 'user', content: userMessage(text, null) });
    const jobId = uid('job'); this.busy = { jobId, t }; this.sendBtn.replaceChildren(icon('stop', 14), '停止'); this.renderMsgs();
    const t0 = performance.now();
    try {
      const system = SYSTEM_PROMPT + (getLanguage() === 'en' ? '\nRespond to the user in English in reply, assumptions and other explanatory text. Keep JSON field names, action identifiers and existing scene object names unchanged.' : '');
      const res = await ai.direct({ jobId, system, messages, schema: SCHEMA, maxTokens: 8192 }, (p) => {
        const sec = ((performance.now() - t0) / 1000).toFixed(0); t.progress = p.chars ? `正在生成… 已收到 ${p.chars} 字（${sec} 秒）` : p.reasoning ? `模型思考中… ${p.reasoning} 字（${sec} 秒）` : `${p.phase || '正在请求'}…（${sec} 秒）`; if (t.progEl) t.progEl.textContent = `${pv.name} · ${pc.model}\n${t.progress}`;
      });
      if (this.busy?.jobId !== jobId) return;
      const script = res.data || {}; t.script = script; t.meta = { model: res.model, ms: res.ms, repaired: res.repaired };
      if (t.progEl) t.progEl.textContent = '正在布置场景…';
      const hasWork = (script.actions || []).length || (script.shots || []).length || (script.cast || []).length;
      t.report = hasWork ? await applyScript(script) : { changes: [], warnings: [], assumptions: script.assumptions || [] };
      t.histIndex = App.history?.i; t.state = 'done';
      if (hasWork && S.view !== 'camera' && App.vp.cameras.size) { /* 保持当前视角，用户可按“播放”预览 */ }
    } catch (e) {
      if (this.busy?.jobId !== jobId) return; t.state = /已取消/.test(e.message) ? 'cancelled' : 'error'; t.error = e.message; t.raw = e.raw || null; console.error('[AI 导演]', e);
    } finally { if (this.busy?.jobId === jobId) { this.busy = null; this.sendBtn.replaceChildren(icon('play', 14), '生成'); } this.renderMsgs(); }
  }
  stop() { const b = this.busy; if (!b) return; ai.abort(b.jobId).catch(() => {}); b.t.state = 'cancelled'; this.busy = null; this.sendBtn.replaceChildren(icon('play', 14), '生成'); this.renderMsgs(); }
  // ---------------- 设置 ----------------
  async settings() {
    if (!this.presets) await this.load(); if (!this.presets) { toast('读取 AI 设置失败：' + (this.loadErr || ''), 'err'); return; }
    let cur = this.cfg.active; let models = [];
    const sel = h('select', { class: 'select', style: { width: '100%' }, onchange: () => { cur = sel.value; fill(); } });
    const groups = [...new Set(this.presets.map((p) => p.group))];
    for (const g of groups) sel.append(h('optgroup', { label: g }, this.presets.filter((p) => p.group === g).map((p) => h('option', { value: p.id, selected: p.id === cur }, p.name))));
    const hint = h('div', { class: 'hint', style: { lineHeight: 1.7, margin: '4px 0 10px' } });
    const base = h('input', { class: 'input', style: { width: '100%' } }); const key = h('input', { class: 'input', type: 'password', style: { width: '100%' }, autocomplete: 'off' });
    const keyRow = h('div', { class: 'field' }); const picker = modelPicker(); const model = picker.input;
    const ua = h('input', { class: 'input', style: { width: '100%' } }); const st = h('select', { class: 'select', style: { width: '100%' } }, [['', '自动（按厂商）'], ['json_schema', 'json_schema（严格格式）'], ['json_object', 'json_object'], ['inline', '只写在提示词里']].map(([v, l]) => h('option', { value: v }, l)));
    const localDir = h('input', { class: 'input', style: { flex: 1 } }); const localRow = h('div', { class: 'field' }); const result = h('div', { class: 'ai-test' }); const links = h('div', { class: 'row', style: { gap: '10px', marginBottom: '8px' } });
    const ext = (u) => { if (window.studio?.openExternal) window.studio.openExternal(u); else window.open(u, '_blank'); };
    const fill = async () => {
      const p = this.presets.find((x) => x.id === cur); const c = this.cfg.providers[cur] || {}; result.replaceChildren();
      hint.textContent = p.hint || ''; base.value = c.base_url || p.base_url; base.disabled = p.protocol === 'local'; key.value = ''; key.placeholder = c.hasKey ? `已保存（末四位 ${c.keyTail}），留空则不修改` : (p.noKey ? '本地接口一般不需要 Key' : '粘贴 API Key'); if (c.keyUnreadable) key.placeholder = '已保存的 Key 无法在这台电脑上解密，请重新填写';
      const fetched = c.models || []; model.value = c.model || p.models[0] || '';
      const exact = fetched.find((m) => m.toLowerCase() === model.value.toLowerCase()); if (exact) model.value = exact;   // 统一成接口返回的写法（如 GLM-5.1 → glm-5.1）
      models = uniqCI([...(fetched.length ? fetched : p.models || []), model.value]); picker.setOptions(models); picker.close();
      ua.value = c.userAgent || ''; ua.placeholder = p.userAgent ? `默认 ${p.userAgent}` : '一般不需要填写'; st.value = c.structured || '';
      links.replaceChildren(...[p.registerUrl && h('a', { href: '#', onclick: (e) => { e.preventDefault(); ext(p.registerUrl); } }, '注册 / 开通'), p.keyUrl && h('a', { href: '#', onclick: (e) => { e.preventDefault(); ext(p.keyUrl); } }, '获取 API Key')].filter(Boolean));
      keyRow.style.display = p.protocol === 'local' ? 'none' : ''; localRow.style.display = p.protocol === 'local' ? '' : 'none';
      if (p.protocol === 'local') { localDir.value = this.cfg.localDir || ''; await refreshLocal(); }
    };
    const refreshLocal = async () => { try { const inv = await ai.localInventory(localDir.value.trim()); models = inv.models.map((m) => m.id); picker.setOptions(models); if (!model.value && models[0]) model.value = models[0]; result.replaceChildren(h('span', { class: inv.exe && inv.models.length ? 'ok' : 'bad' }, inv.exe ? (inv.models.length ? `找到 ${inv.models.length} 个模型：${inv.models.map((m) => `${m.id}（${m.gb} GB）`).join('、')}` : '找到了 llama-server，但 models 里没有 GGUF 模型') : '这个目录里没有 runtime/llama-server')); } catch (e) { result.replaceChildren(h('span', { class: 'bad' }, e.message)); } };
    const save = async () => {
      const patch = { base_url: base.value.trim(), model: model.value.trim(), userAgent: ua.value.trim(), structured: st.value }; if (key.value.trim()) patch.apiKey = key.value.trim();
      this.cfg = await ai.saveProvider(cur, patch); const g = { active: cur }; if (this.presets.find((x) => x.id === cur).protocol === 'local') g.localDir = localDir.value.trim(); this.cfg = await ai.saveGlobal(g); this.syncHead(); fill();
    };
    keyRow.append(h('div', { class: 'lbl' }, 'API Key'), key, h('div', { class: 'hint', style: { marginTop: '4px' } }, this.cfg.encryption ? '密钥只保存在本机 userdata/ai（用系统账户加密），不会进入安装包；请求由软件后台直接发给模型厂商。' : '密钥只保存在本机 userdata/ai（当前环境没有系统加密，以明文保存），不会进入安装包。'));
    localRow.append(h('div', { class: 'lbl' }, '本地模型目录（含 runtime/llama-server.exe 和 models）'), h('div', { class: 'row' }, localDir, h('button', { class: 'btn sm', onclick: async () => { const d = await ai.pickLocalDir(); if (d) { localDir.value = d; refreshLocal(); } } }, '选择…'), h('button', { class: 'btn sm', onclick: refreshLocal }, '刷新')));
    const body = [h('div', { class: 'lbl' }, '模型厂商'), sel, hint, links,
      h('div', { class: 'field' }, h('div', { class: 'lbl' }, 'Base URL'), base), keyRow, localRow,
      h('div', { class: 'field' }, h('div', { class: 'lbl' }, '模型'), h('div', { class: 'row' }, model, picker.toggle, h('button', { class: 'btn sm', onclick: async () => { try { result.replaceChildren(h('span', { class: 'hint' }, '正在拉取…')); await save(); const ids = await ai.listModels(cur); const ex = ids.find((m) => m.toLowerCase() === model.value.trim().toLowerCase()); if (ex) model.value = ex; models = uniqCI([...ids, model.value.trim()]); picker.setOptions(models); picker.show(true); result.replaceChildren(h('span', { class: 'ok' }, `拉取到 ${ids.length} 个模型，已在上方列出，点一下即可选择`)); } catch (e) { result.replaceChildren(h('span', { class: 'bad' }, '拉取失败：' + e.message)); } } }, '拉取模型列表')), picker.list),
      h('details', { class: 'ai-adv' }, h('summary', null, '高级'), h('div', { class: 'field' }, h('div', { class: 'lbl' }, 'User-Agent'), ua), h('div', { class: 'field' }, h('div', { class: 'lbl' }, '结构化输出方式'), st)),
      result];
    const m = modal({ title: 'AI 导演 · 模型设置', width: 520, body, buttons: [
      { label: '测试连接', keep: true, onClick: async () => { result.replaceChildren(h('span', { class: 'hint' }, '正在测试…')); try { await save(); const r = await ai.test(cur); result.replaceChildren(h('span', { class: 'ok' }, `连接正常：${r.model} · ${(r.ms / 1000).toFixed(1)} 秒 · ${r.reply}`)); } catch (e) { result.replaceChildren(h('span', { class: 'bad' }, '测试失败：' + e.message)); } return false; } },
      { label: '取消' },
      { label: '保存并使用', primary: true, onClick: async () => { try { await save(); toast(`AI 导演将使用：${this.preset.name}`, 'ok'); } catch (e) { toast('保存失败：' + e.message, 'err'); return false; } } }] });
    m.el.querySelectorAll('input,textarea').forEach((x) => x.addEventListener('keydown', (e) => e.stopPropagation()));
    fill();
  }
}
