import { en, templates } from './locales/en.mjs';

export const LANGUAGE_KEY = 'studio.interface-language';
export const SUPPORTED_LANGUAGES = Object.freeze(['zh-CN', 'en']);
const normalize = value => value === 'en' || /^en[-_]/i.test(value || '') ? 'en' : 'zh-CN';
const preferred = () => {
  if (typeof window !== 'undefined' && SUPPORTED_LANGUAGES.includes(window.studio?.preferredLanguage)) return window.studio.preferredLanguage;
  try { const saved = localStorage.getItem(LANGUAGE_KEY); if (SUPPORTED_LANGUAGES.includes(saved)) return saved; } catch { /* private browsing or storage unavailable */ }
  return typeof navigator !== 'undefined' && !/^zh\b/i.test(navigator.language || 'zh') ? 'en' : 'zh-CN';
};
let language = preferred();
const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const formats = Object.entries(templates).sort((a, b) => b[0].replace(/\{\d+\}/g, '').length - a[0].replace(/\{\d+\}/g, '').length).map(([source, target]) => ({
  regex: new RegExp('^' + source.split(/\{\d+\}/).map(escape).join('([\\s\\S]*?)') + '$'), target,
}));

export function getLanguage() { return language; }
export function translate(source, locale = language) {
  if (typeof source !== 'string' || normalize(locale) !== 'en' || !/[\u3400-\u9fff]/.test(source)) return source;
  const core = source.trim(); if (!core) return source;
  let value = en[core];
  if (value === undefined) {
    for (const { regex, target } of formats) {
      const match = regex.exec(core);
      if (match) { value = target.replace(/\{(\d+)\}/g, (_, index) => {
        const part = match[+index + 1];
        return /^机位\d+$/.test(part) ? part.replace('机位', 'Camera ') : /^角色\d+$/.test(part) ? part.replace('角色', 'Character ') : part;
      }); break; }
    }
  }
  if (value === undefined && /^(●\s*)?机位\d+$/.test(core)) value = core.replace('机位', 'Camera ');
  if (value === undefined && /^角色\d+$/.test(core)) value = core.replace('角色', 'Character ');
  if (value === undefined && core.includes('\n')) value = core.split('\n').map(line => translate(line, locale)).join('\n');
  if (value === undefined) {
    const separator = core.includes(' · ') ? ' · ' : null;
    if (separator) value = core.split(separator).map(part => en[part] || part).join(separator);
  }
  if (value === undefined) {
    for (const [key, text] of Object.entries(en)) {
      if (key.length > 3 && /[：:]$/.test(key) && core.startsWith(key)) { value = text + ' ' + core.slice(key.length).trimStart(); break; }
    }
  }
  return value === undefined ? source : source.slice(0, source.indexOf(core)) + value + source.slice(source.indexOf(core) + core.length);
}

const texts = new WeakMap(), attributes = new WeakMap();
const attributeNames = ['title', 'placeholder', 'aria-label', 'alt', 'label'];
const skip = '[data-i18n-skip],script,style,textarea,pre,code,.ai-user,.ai-reply,.ai-pre,.ai-mopt,.proj-name>span,.item .nm';
let observer = null;
function textNode(node) {
  if (!node.parentElement || node.parentElement.closest(skip)) return;
  const current = node.nodeValue;
  let entry = texts.get(node);
  if (!entry || current !== entry.rendered) { entry = { source: current, rendered: current }; texts.set(node, entry); }
  const next = translate(entry.source);
  entry.rendered = next;
  if (current !== next) node.nodeValue = next;
}
function element(node) {
  if (node.closest('[data-i18n-skip],script,style,pre,code,.ai-user,.ai-reply,.ai-pre,.ai-mopt')) return;
  const saved = attributes.get(node) || {}; attributes.set(node, saved);
  for (const name of attributeNames) {
    if (!node.hasAttribute(name)) { delete saved[name]; continue; }
    const current = node.getAttribute(name);
    let entry = saved[name];
    if (!entry || current !== entry.rendered) entry = saved[name] = { source: current, rendered: current };
    const next = translate(entry.source); entry.rendered = next;
    if (current !== next) node.setAttribute(name, next);
  }
}
function visit(root) {
  if (root.nodeType === 3) { textNode(root); return; }
  if (root.nodeType !== 1) return;
  element(root);
  if (root.matches(skip)) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType === 3) textNode(node); else element(node);
  }
}
function nativeLanguage() { try { window.studio?.setLanguage?.(language)?.catch(() => {}); } catch { /* optional desktop bridge */ } }
export function setLanguage(value) {
  language = normalize(value);
  try { localStorage.setItem(LANGUAGE_KEY, language); } catch { /* use in-memory preference */ }
  if (typeof document !== 'undefined') {
    document.documentElement.lang = language;
    document.title = translate('3D导演台');
    visit(document.body);
    const select = document.getElementById('interface-language'); if (select) select.value = language;
    nativeLanguage();
    window.dispatchEvent(new CustomEvent('studio:languagechange', { detail: { language } }));
  }
  return language;
}
export function initI18n() {
  if (observer) return;
  document.documentElement.lang = language; document.title = translate('3D导演台');
  visit(document.body); nativeLanguage();
  observer = new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'characterData') textNode(record.target);
      else if (record.type === 'attributes') element(record.target);
      else for (const node of record.addedNodes) visit(node);
    }
  });
  observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: attributeNames });
}
