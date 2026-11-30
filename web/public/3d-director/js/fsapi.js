// 浏览器 / INTX 嵌入式离线文件系统（IndexedDB 持久化 + 内存回退，零外部接口依赖）
import { translate as tr } from './i18n.mjs';

const DB_NAME = 'intx-3d-director-vfs';
const STORE_NAME = 'files';
const mem = new Map();
let dbPromise = null;

function norm(rel) {
  return String(rel || '')
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '')
    .replace(/\/+/g, '/');
}

function openDb() {
  if (dbPromise) return dbPromise;
  if (typeof indexedDB === 'undefined') {
    dbPromise = Promise.resolve(null);
    return dbPromise;
  }
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'path' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

async function idbGet(path) {
  const key = norm(path);
  const db = await openDb();
  if (!db) return mem.get(key) || null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result || mem.get(key) || null);
      req.onerror = () => resolve(mem.get(key) || null);
    } catch {
      resolve(mem.get(key) || null);
    }
  });
}

async function idbPut(rec) {
  const key = norm(rec.path);
  const next = { ...rec, path: key };
  mem.set(key, next);
  const db = await openDb();
  if (!db) return;
  await new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(next);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function idbDeletePrefix(path) {
  const key = norm(path);
  const prefix = key ? `${key}/` : '';
  for (const k of [...mem.keys()]) {
    if (k === key || (prefix && k.startsWith(prefix))) mem.delete(k);
  }
  const db = await openDb();
  if (!db) return;
  await new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.openCursor();
      req.onsuccess = () => {
        const cur = req.result;
        if (!cur) return;
        const k = String(cur.key || '');
        if (k === key || (prefix && k.startsWith(prefix))) cur.delete();
        cur.continue();
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function idbListAll() {
  const db = await openDb();
  if (!db) return [...mem.values()];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const rows = Array.isArray(req.result) ? req.result : [];
        for (const r of rows) mem.set(r.path, r);
        resolve(rows);
      };
      req.onerror = () => resolve([...mem.values()]);
    } catch {
      resolve([...mem.values()]);
    }
  });
}

export const isElectron = false;
export const dataBase = () => new URL('./data/', document.baseURI).href;
export const dataUrl = (rel) => dataBase() + norm(rel).split('/').map(encodeURIComponent).join('/');

export async function info() {
  return { root: 'INTX 3D Director', platform: 'intx-embedded', ffmpeg: null };
}

export async function list(rel) {
  const dir = norm(rel);
  const prefix = dir ? `${dir}/` : '';
  const all = await idbListAll();
  const entries = new Map();
  for (const row of all) {
    if (!row || !row.path) continue;
    if (prefix && !row.path.startsWith(prefix)) continue;
    const rest = prefix ? row.path.slice(prefix.length) : row.path;
    if (!rest) continue;
    const slash = rest.indexOf('/');
    if (slash >= 0) {
      const name = rest.slice(0, slash);
      if (!entries.has(name)) {
        entries.set(name, { name, dir: true, mtime: row.mtime || Date.now(), size: 0 });
      }
    } else if (!row.dir) {
      entries.set(rest, {
        name: rest,
        dir: false,
        mtime: row.mtime || Date.now(),
        size: row.data ? row.data.byteLength || row.data.length || 0 : 0,
      });
    } else if (!entries.has(rest)) {
      entries.set(rest, { name: rest, dir: true, mtime: row.mtime || Date.now(), size: 0 });
    }
  }
  return [...entries.values()];
}

export async function exists(rel) {
  const key = norm(rel);
  if (!key) return true;
  const hit = await idbGet(key);
  if (hit) return true;
  const children = await list(key);
  return children.length > 0;
}

export async function mkdir(rel) {
  const key = norm(rel);
  if (!key) return;
  const existing = await idbGet(key);
  if (!existing) {
    await idbPut({ path: key, dir: true, mtime: Date.now() });
  }
}

export async function readBytes(rel) {
  const key = norm(rel);
  const rec = await idbGet(key);
  if (rec && rec.data) {
    return rec.data instanceof Uint8Array ? rec.data : new Uint8Array(rec.data);
  }
  const r = await fetch(dataUrl(key), { cache: 'no-store' });
  if (!r.ok) throw new Error('读取失败: ' + rel);
  return new Uint8Array(await r.arrayBuffer());
}

export async function readText(rel) {
  return new TextDecoder().decode(await readBytes(rel));
}

export async function readJSON(rel) {
  return JSON.parse(await readText(rel));
}

export async function writeBytes(rel, bytes) {
  const key = norm(rel);
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  await idbPut({ path: key, dir: false, data, mtime: Date.now() });
  // 导出 PNG / MP4 时同时触发浏览器下载，方便桌面端用户留存
  if (/^exports\//i.test(key)) {
    const fileName = key.split('/').pop() || 'export.bin';
    const mime = /\.mp4$/i.test(fileName) ? 'video/mp4' : /\.png$/i.test(fileName) ? 'image/png' : 'application/octet-stream';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([data], { type: mime }));
    a.download = fileName;
    document.body.append(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 1200);
  }
}

export async function writeText(rel, text) {
  return writeBytes(rel, new TextEncoder().encode(text));
}

export async function writeJSON(rel, obj) {
  return writeText(rel, JSON.stringify(obj));
}

export async function remove(rel) {
  await idbDeletePrefix(rel);
}

export async function showItem(_rel) {
  return null;
}

export async function pickFiles({ title, multi = false, accept = '' } = {}) {
  return new Promise((res) => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = accept;
    inp.multiple = multi;
    if (title) inp.title = tr(title);
    inp.onchange = async () =>
      res(
        await Promise.all(
          [...(inp.files || [])].map(async (f) => ({
            name: f.name,
            path: f.name,
            data: new Uint8Array(await f.arrayBuffer()),
          })),
        ),
      );
    inp.click();
  });
}

export async function saveAs(defaultName, bytes) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes]));
  a.download = defaultName;
  document.body.append(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
  return defaultName;
}

export const ffmpeg = null;
