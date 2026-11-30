// AI 接口：桌面版走 preload（主进程发请求，密钥不进页面）；浏览器开发/测试走开发服务器的 /api/ai/*
const E = window.studio && window.studio.ai;
const devUrl = (op) => new URL('../api/ai/' + op, document.baseURI).href;
async function dev(op, ...args) {
  const r = await fetch(devUrl(op), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
  const j = await r.json(); if (!j.ok) throw new Error(j.error); return j.v;
}
export const ai = {
  available: !!E || !window.studio,
  presets: () => (E ? E.presets() : dev('presets')),
  config: () => (E ? E.config() : dev('config')),
  saveProvider: (id, patch) => (E ? E.saveProvider(id, patch) : dev('saveProvider', id, patch)),
  saveGlobal: (patch) => (E ? E.saveGlobal(patch) : dev('saveGlobal', patch)),
  listModels: (id) => (E ? E.listModels(id) : dev('listModels', id)),
  test: (id) => (E ? E.test(id) : dev('test', id)),
  localInventory: (dir) => (E ? E.localInventory(dir) : dev('localInventory', dir)),
  pickLocalDir: () => (E ? E.pickLocalDir() : Promise.resolve(prompt('本地模型目录（包含 runtime 和 models）'))),
  abort: (jobId) => (E ? E.abort(jobId) : dev('abort', jobId)),
  // 生成导演脚本；onProgress({phase, chars, reasoning, tail})
  async direct(req, onProgress) {
    if (E) { const off = E.onProgress((p) => { if (p.jobId === req.jobId && onProgress) onProgress(p); }); try { return await E.direct(req); } finally { off(); } }
    const r = await fetch(devUrl('direct'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(req) });
    const reader = r.body.getReader(); const dec = new TextDecoder(); let buf = '', result = null;
    for (;;) { const { done, value } = await reader.read(); if (done) break; buf += dec.decode(value, { stream: true }); let i;
      while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); if (!line.trim()) continue; const m = JSON.parse(line); if (m.type === 'progress') onProgress && onProgress(m.p); else if (m.type === 'result') result = m; } }
    if (!result) throw new Error('开发服务器没有返回结果'); if (!result.ok) throw new Error(result.error); return result.v;
  },
};
