'use strict';
/*
 * dshm-browser-cdp.cjs —— PC（desktop）浏览器自动化后端：直接连接海泰浏览器内置的
 * Chrome DevTools Protocol 端点（默认 127.0.0.1:9222）。
 *
 * 【为什么是 CDP 而不是扩展】海泰浏览器（htbrowser/2.0.29，Chromium 132）在本机开放了标准
 * CDP：GET /json/version 与 /json/list 返回标准结果，WebSocket 可直接执行 Page.navigate /
 * Runtime.evaluate / Input.* / Page.captureScreenshot 等。官方 HT Web Agent 扩展底层也是这条
 * 浏览器调试能力，但它自己的 peer 协议（nativeMessaging 到 com.huawei.hmos.hmmodelfoundation /
 * cn.qwenwork.desktop.hmos，带私有加密握手）不可被第三方宿主复用。因此 PC 端由宿主直接说 CDP，
 * 不需要安装任何扩展；移动端仍走应用内 ArkWeb（BrowserSurfaceHost）。
 *
 * 【零依赖】WebSocket 客户端复用随包的 `remote-host/core/ws.mjs`（纯 JS 帧编解码，
 * jitless 下同样可用；不依赖 undici/WASM）。
 *
 * 工具面与扩展/ArkWeb 保持一致，并补齐 HT Web Agent 1.x 的动作集（见 dshm-tool-browser 插件）：
 *   navigate / back / forward / reload / get_tree / find / click / hover / type / press /
 *   scroll / select / select_text / get_text / get_html / wait / upload / dialog / cdp_eval /
 *   screenshot / tabs / tab_new / tab_close / select_tab / network / close
 * 页面会话保持一条带 Page.enable 的持久连接：既避免每次动作重连，也能可靠接收并处理
 * 页面弹出的 JavaScript alert/confirm/prompt 对话框（browser_dialog）。
 */
const http = require('node:http');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const DEFAULT_CDP_PORT = 9222;
const CDP_HOST = '127.0.0.1';
const DEFAULT_TIMEOUT_MS = 15000;
const MAX_TIMEOUT_MS = 120000;

function httpJson(port, urlPath, timeoutMs = 1800) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: CDP_HOST, port, path: urlPath, timeout: timeoutMs }, (res) => {
      let data = '';
      res.on('data', (c) => { if (data.length < 4 * 1024 * 1024) data += c; });
      res.on('end', () => {
        if (res.statusCode < 200 || res.statusCode >= 300) { reject(new Error('HTTP ' + res.statusCode)); return; }
        try { resolve(JSON.parse(data)); } catch (e) { reject(new Error('CDP 返回的不是 JSON')); }
      });
    });
    req.on('timeout', () => { req.destroy(new Error('CDP 请求超时')); });
    req.on('error', reject);
  });
}

let wsModulePromise = null;
function loadWs() {
  if (wsModulePromise === null) {
    const p = path.join(__dirname, 'remote-host', 'core', 'ws.mjs');
    wsModulePromise = import(pathToFileURL(p).href);
  }
  return wsModulePromise;
}

async function openCdp(wsUrl, timeoutMs = 8000, hooks = {}) {
  const wsMod = await loadWs();
  const conn = await wsMod.connect(wsUrl, { timeoutMs });
  let nextId = 0;
  let closed = false;
  const pending = new Map();
  const failAll = (err) => {
    for (const [, p] of pending) { clearTimeout(p.timer); p.reject(err); }
    pending.clear();
  };
  const markClosed = () => {
    if (closed) return;
    closed = true;
    if (typeof hooks.onClose === 'function') {
      try { hooks.onClose(); } catch (e) { /* ignore */ }
    }
  };
  conn.on('message', (payload) => {
    let msg;
    try { msg = JSON.parse(String(payload)); } catch (e) { return; }
    if (msg && typeof msg.id === 'number' && pending.has(msg.id)) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      clearTimeout(p.timer);
      p.resolve(msg);
      return;
    }
    if (msg && typeof msg.method === 'string' && typeof hooks.onEvent === 'function') {
      try { hooks.onEvent(msg); } catch (e) { /* ignore */ }
    }
  });
  conn.on('error', () => { markClosed(); failAll(new Error('CDP 连接错误')); });
  conn.on('close', () => { markClosed(); failAll(new Error('CDP 连接已关闭')); });
  const call = (method, params = {}, callTimeoutMs = DEFAULT_TIMEOUT_MS) => new Promise((resolve, reject) => {
    if (closed) { reject(new Error('CDP 连接已关闭')); return; }
    const id = ++nextId;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP 超时：${method}`)); }, Math.max(500, callTimeoutMs));
    if (typeof timer.unref === 'function') timer.unref();
    pending.set(id, { resolve, reject, timer });
    if (!conn.send(JSON.stringify({ id, method, params }), { binary: false })) {
      pending.delete(id);
      clearTimeout(timer);
      reject(new Error('CDP 发送失败'));
    }
  });
  return {
    call,
    close() { closed = true; try { conn.close(); } catch (e) { /* ignore */ } },
    isClosed() { return closed; },
  };
}

/* ── 注入页面的函数：与浏览器扩展保持同语义（自包含，经 toString 序列化） ───────── */
function buildTree() {
  const REFS = (globalThis.__dshmRefs = globalThis.__dshmRefs || new Map());
  let n = 0;
  function role(el) {
    const r = el.getAttribute('role'); if (r) return r;
    const t = el.tagName.toLowerCase();
    if (t === 'a') return 'link';
    if (t === 'button') return 'button';
    if (t === 'input') { const ty = (el.type || 'text').toLowerCase(); return ty === 'checkbox' ? 'checkbox' : ty === 'radio' ? 'radio' : ty === 'search' ? 'searchbox' : ty === 'submit' ? 'button' : 'textbox'; }
    if (t === 'textarea') return 'textbox';
    if (t === 'select') return 'combobox';
    if (/^h[1-6]$/.test(t)) return 'heading';
    return '';
  }
  function name(el) {
    return (el.getAttribute('aria-label') || el.getAttribute('title') || el.placeholder || el.alt || (el.textContent || '').trim().slice(0, 80) || '').trim();
  }
  function visible(el) { const s = getComputedStyle(el); return s.display !== 'none' && s.visibility !== 'hidden' && el.offsetWidth > 0 && el.offsetHeight > 0; }
  const INTERACTIVE = ['link', 'button', 'textbox', 'searchbox', 'combobox', 'checkbox', 'radio', 'heading'];
  const out = [];
  let count = 0;
  function walk(el, depth) {
    if (count > 500 || !visible(el)) return;
    const r = role(el);
    if (INTERACTIVE.includes(r)) {
      const id = 'ref_' + (n++);
      REFS.set(id, new WeakRef(el));
      out.push('  '.repeat(Math.min(depth, 8)) + '[' + id + '] ' + r + ' "' + name(el) + '"');
      count++;
    }
    for (const c of el.children) walk(c, depth + 1);
  }
  if (document.body) walk(document.body, 0);
  return out.join('\n') || '(empty)';
}
function clickRef(ref) {
  const REFS = globalThis.__dshmRefs;
  if (!REFS) return { ok: false, error: 'no tree yet — call get_tree first' };
  const w = REFS.get(ref);
  const el = w && w.deref();
  if (!el) return { ok: false, error: 'ref not found: ' + ref };
  el.scrollIntoView({ block: 'center' });
  el.click();
  return { ok: true, clicked: ref, tag: el.tagName.toLowerCase(), text: (el.textContent || '').trim().slice(0, 60) };
}
function typeText(ref, text) {
  const REFS = globalThis.__dshmRefs;
  if (!REFS) return { ok: false, error: 'no tree yet — call get_tree first' };
  const w = REFS.get(ref);
  const el = w && w.deref();
  if (!el) return { ok: false, error: 'ref not found: ' + ref };
  el.scrollIntoView({ block: 'center' });
  try { el.focus(); } catch (e) { /* ignore */ }
  const value = String(text == null ? '' : text);
  try {
    if ('value' in el) {
      el.value = value;
    } else {
      el.textContent = value;
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
  return { ok: true, ref: ref, text: value, tag: el.tagName.toLowerCase() };
}
function networkEntries() {
  const out = [];
  try {
    const entries = performance.getEntriesByType('resource');
    for (let i = Math.max(0, entries.length - 100); i < entries.length; i++) {
      const e = entries[i];
      out.push({
        name: String(e.name || '').slice(0, 300),
        initiatorType: String(e.initiatorType || ''),
        duration: Math.round(Number(e.duration) || 0),
        transferSize: Math.round(Number(e.transferSize) || 0),
      });
    }
  } catch (e) { /* 页面不支持 Performance 时给空表 */ }
  return out;
}
function pageText() {
  return (document.body ? document.body.innerText : '').replace(/\s+/g, ' ').trim().slice(0, 20000);
}


function findElements(query, roleWanted, selector, limit) {
  const REFS = (globalThis.__dshmRefs = globalThis.__dshmRefs || new Map());
  let seq = Number(globalThis.__dshmRefSeq) || 0;
  function roleOf(el) {
    const r = el.getAttribute('role'); if (r) return r;
    const t = el.tagName.toLowerCase();
    if (t === 'a') return 'link';
    if (t === 'button') return 'button';
    if (t === 'input') { const ty = (el.type || 'text').toLowerCase(); return ty === 'checkbox' ? 'checkbox' : ty === 'radio' ? 'radio' : ty === 'search' ? 'searchbox' : ty === 'submit' ? 'button' : 'textbox'; }
    if (t === 'textarea') return 'textbox';
    if (t === 'select') return 'combobox';
    if (/^h[1-6]$/.test(t)) return 'heading';
    return '';
  }
  function nameOf(el) {
    return (el.getAttribute('aria-label') || el.getAttribute('title') || el.placeholder || el.alt || (el.textContent || '').trim().slice(0, 120) || '').trim();
  }
  function visible(el) {
    const r = el.getBoundingClientRect();
    const st = getComputedStyle(el);
    return st.display !== 'none' && st.visibility !== 'hidden' && r.width > 0 && r.height > 0;
  }
  let list = [];
  if (selector) {
    try { list = Array.from(document.querySelectorAll(selector)); }
    catch (e) { return { ok: false, error: 'invalid selector: ' + String((e && e.message) || e) }; }
  } else {
    const candidates = document.querySelectorAll('a,button,input,textarea,select,[role],[contenteditable="true"],[onclick],label,summary,h1,h2,h3,h4,h5,h6');
    const needle = String(query || '').toLowerCase();
    list = Array.from(candidates).filter((el) => {
      if (!visible(el)) return false;
      if (roleWanted && roleOf(el) !== String(roleWanted).toLowerCase()) return false;
      if (needle && !(nameOf(el) + ' ' + String(el.textContent || '')).toLowerCase().includes(needle)) return false;
      return true;
    });
  }
  const max = Math.max(1, Math.min(200, Number(limit) || 50));
  const items = [];
  for (const el of list) {
    if (items.length >= max) break;
    if (!visible(el)) continue;
    const id = 'ref_' + (seq++);
    REFS.set(id, new WeakRef(el));
    const rect = el.getBoundingClientRect();
    items.push({
      ref: id,
      role: roleOf(el) || el.tagName.toLowerCase(),
      tag: el.tagName.toLowerCase(),
      name: nameOf(el).slice(0, 160),
      text: String(el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 240),
      value: ('value' in el && typeof el.value === 'string') ? el.value.slice(0, 160) : '',
      placeholder: el.getAttribute('placeholder') || '',
      href: el.getAttribute('href') || '',
      x: Math.round(rect.left + rect.width / 2),
      y: Math.round(rect.top + rect.height / 2),
    });
  }
  globalThis.__dshmRefSeq = seq;
  return { ok: true, count: items.length, items };
}
function resolveAnyEl(ref, selector, text) {
  const REFS = globalThis.__dshmRefs || new Map();
  let el = null;
  if (ref) { const w = REFS.get(String(ref)); el = w && w.deref ? w.deref() : null; }
  if (!el && selector) {
    try { el = document.querySelector(String(selector)); }
    catch (e) { return { error: 'invalid selector: ' + String((e && e.message) || e) }; }
  }
  if (!el && text) {
    const needle = String(text).toLowerCase();
    const candidates = Array.from(document.querySelectorAll('a,button,input,textarea,select,[role],[contenteditable="true"],[onclick],label,summary'));
    el = candidates.find((x) => ((x.getAttribute('aria-label') || x.getAttribute('title') || x.innerText || x.textContent || '')).toLowerCase().includes(needle)) || null;
  }
  if (!el) return { error: 'element not found' };
  return { el };
}
function elementPoint(ref, selector, text) {
  const found = resolveAnyEl(ref, selector, text);
  if (found.error) return { ok: false, error: found.error };
  const el = found.el;
  try { el.scrollIntoView({ block: 'center', inline: 'center' }); } catch (e) { /* ignore */ }
  const r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return { ok: false, error: 'element not visible' };
  const x = Math.round(r.left + r.width / 2);
  const y = Math.round(r.top + r.height / 2);
  if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) return { ok: false, error: 'element outside viewport', x, y };
  return { ok: true, x, y, tag: el.tagName.toLowerCase(), text: String(el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 80) };
}
function clickByJs(ref, selector, text) {
  const found = resolveAnyEl(ref, selector, text);
  if (found.error) return { ok: false, error: found.error };
  const el = found.el;
  try { el.scrollIntoView({ block: 'center' }); } catch (e) { /* ignore */ }
  try {
    setTimeout(function () { try { el.click(); } catch (e) { /* ignore */ } }, 0);
  } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  return { ok: true, clicked: ref || selector || text, tag: el.tagName.toLowerCase(), text: String(el.textContent || '').trim().slice(0, 60), scheduled: true };
}
function typeAny(ref, selector, text) {
  const found = resolveAnyEl(ref, selector, '');
  if (found.error) return { ok: false, error: found.error };
  const el = found.el;
  try { el.scrollIntoView({ block: 'center' }); } catch (e) { /* ignore */ }
  try { el.focus(); } catch (e) { /* ignore */ }
  const value = String(text == null ? '' : text);
  try {
    const tag = el.tagName.toLowerCase();
    if ((tag === 'input' || tag === 'textarea') && 'value' in el) {
      const proto = tag === 'input' ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
      const desc = Object.getOwnPropertyDescriptor(proto, 'value');
      if (desc && desc.set) desc.set.call(el, value); else el.value = value;
    } else if (el.isContentEditable) {
      el.textContent = value;
    } else if ('value' in el) {
      el.value = value;
    } else {
      el.textContent = value;
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
  return { ok: true, ref: ref || '', selector: selector || '', text: value, tag: el.tagName.toLowerCase() };
}
function scrollPage(direction, amount, ratio, selector, ref) {
  const found = (selector || ref) ? resolveAnyEl(ref, selector, '') : { el: null };
  if (found.error) return { ok: false, error: found.error };
  const target = found.el;
  const dir = String(direction || 'down').toLowerCase();
  const amt = (amount !== null && amount !== undefined && amount !== '' && Number.isFinite(Number(amount))) ? Math.max(0, Number(amount)) : null;
  const rat = Number.isFinite(Number(ratio)) && Number(ratio) > 0 ? Number(ratio) : 1;
  const width = target ? target.clientWidth : window.innerWidth;
  const height = target ? target.clientHeight : window.innerHeight;
  let dx = 0;
  let dy = 0;
  if (dir === 'top') dy = -1e9;
  else if (dir === 'bottom') dy = 1e9;
  else if (dir === 'left') dx = -(amt == null ? width * rat : amt);
  else if (dir === 'right') dx = (amt == null ? width * rat : amt);
  else if (dir === 'up') dy = -(amt == null ? height * rat : amt);
  else if (dir === 'down') dy = (amt == null ? height * rat : amt);
  else return { ok: false, error: 'direction must be up/down/left/right/top/bottom' };
  try {
    if (target) target.scrollBy({ left: dx, top: dy, behavior: 'instant' });
    else window.scrollBy({ left: dx, top: dy, behavior: 'instant' });
  } catch (e) {
    if (target) { target.scrollLeft += dx; target.scrollTop += dy; }
    else window.scrollBy(dx, dy);
  }
  const box = target || document.documentElement;
  return {
    ok: true,
    direction: dir,
    scrollX: Math.round(target ? target.scrollLeft : window.scrollX),
    scrollY: Math.round(target ? target.scrollTop : window.scrollY),
    maxX: Math.max(0, box.scrollWidth - (target ? target.clientWidth : window.innerWidth)),
    maxY: Math.max(0, box.scrollHeight - (target ? target.clientHeight : window.innerHeight)),
  };
}
function selectOption(ref, selector, value) {
  const found = resolveAnyEl(ref, selector, '');
  if (found.error) return { ok: false, error: found.error };
  const el = found.el;
  if (el.tagName.toLowerCase() !== 'select') return { ok: false, error: 'target is not a <select> element' };
  const wanted = (Array.isArray(value) ? value : [value]).map((x) => String(x));
  const options = Array.from(el.options || []);
  let matched = 0;
  for (const opt of options) {
    const hit = wanted.some((v) => opt.value === v || opt.label === v || String(opt.textContent || '').trim() === v);
    opt.selected = hit;
    if (hit) matched++;
  }
  if (matched === 0) return { ok: false, error: 'option not found: ' + wanted.join(', ') };
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return {
    ok: true,
    selected: Array.from(el.selectedOptions || []).map((o) => ({ value: o.value, label: o.label || String(o.textContent || '').trim() })),
  };
}
function getHtml(selector) {
  let html = '';
  if (selector) {
    let el = null;
    try { el = document.querySelector(String(selector)); } catch (e) { return { ok: false, error: 'invalid selector: ' + String((e && e.message) || e) }; }
    if (!el) return { ok: false, error: 'selector not found: ' + selector };
    html = el.outerHTML;
  } else {
    html = document.documentElement ? document.documentElement.outerHTML : '';
  }
  const text = String(html || '');
  const max = 200000;
  return { ok: true, html: text.slice(0, max), length: text.length, truncated: text.length > max };
}
function selectText(ref, selector, text) {
  const found = (selector || ref) ? resolveAnyEl(ref, selector, '') : { el: document.body };
  if (found.error) return { ok: false, error: found.error };
  const root = found.el || document.body;
  try {
    if (!root) return { ok: false, error: 'no document body' };
    if (text) {
      const needle = String(text);
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let node = null;
      while ((node = walker.nextNode())) {
        const idx = (node.textContent || '').indexOf(needle);
        if (idx >= 0) {
          const range = document.createRange();
          range.setStart(node, idx);
          range.setEnd(node, idx + needle.length);
          const sel = window.getSelection();
          sel.removeAllRanges();
          sel.addRange(range);
          return { ok: true, selectedText: needle };
        }
      }
      return { ok: false, error: 'text not found in target element' };
    }
    const range = document.createRange();
    range.selectNodeContents(root);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    return { ok: true, selectedText: String(sel.toString() || '').slice(0, 5000) };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
}
function findFileInput(ref, selector) {
  if (!ref && !selector) {
    return document.querySelector('input[type="file"]');
  }
  const found = resolveAnyEl(ref, selector, '');
  if (found.error) return null;
  const el = found.el;
  if (el.tagName && el.tagName.toLowerCase() === 'input' && String(el.type || '').toLowerCase() === 'file') return el;
  const inner = el.querySelector ? el.querySelector('input[type="file"]') : null;
  return inner || null;
}
function selectionText() {
  try { return String(window.getSelection ? window.getSelection().toString() : '').slice(0, 5000); } catch (e) { return ''; }
}

function create(options = {}) {
  const port = Number(options.port || DEFAULT_CDP_PORT);
  const diag = typeof options.diag === 'function' ? options.diag : () => {};
  let currentTargetId = '';
  let numericById = new Map();
  let idByNumeric = new Map();

  async function listTargets() {
    const list = await httpJson(port, '/json/list', 2000);
    const pages = (Array.isArray(list) ? list : [])
      .filter((t) => t && t.type === 'page' && typeof t.id === 'string' && typeof t.webSocketDebuggerUrl === 'string');
    numericById = new Map();
    idByNumeric = new Map();
    for (const p of pages) {
      const n = parseInt(p.id.slice(0, 8), 16);
      if (!Number.isFinite(n)) continue;
      numericById.set(n, p.id);
      idByNumeric.set(p.id, n);
    }
    return pages;
  }
  const numIdOf = (id) => (idByNumeric.has(id) ? idByNumeric.get(id) : parseInt(String(id).slice(0, 8), 16));

  async function status() {
    try {
      const ver = await httpJson(port, '/json/version', 1500);
      const pages = await listTargets().catch(() => []);
      const ua = typeof ver['User-Agent'] === 'string' ? ver['User-Agent'] : '';
      const haitaiMatch = ua.match(/htbrowser\/([0-9.]+)/i);
      return {
        available: true,
        port,
        browser: typeof ver.Browser === 'string' ? ver.Browser : '',
        haitaiVersion: haitaiMatch ? haitaiMatch[1] : '',
        protocolVersion: typeof ver['Protocol-Version'] === 'string' ? ver['Protocol-Version'] : '',
        userAgent: ua,
        pageCount: pages.length,
        tabs: pages.map((p) => ({
          id: numIdOf(p.id),
          title: String(p.title || '').slice(0, 120),
          url: String(p.url || '').slice(0, 240),
          active: p.id === currentTargetId,
        })),
      };
    } catch (e) {
      return { available: false, port, error: String(e && e.message ? e.message : e) };
    }
  }

  async function browserWs() {
    const ver = await httpJson(port, '/json/version', 1500);
    if (!ver || typeof ver.webSocketDebuggerUrl !== 'string') throw new Error('海泰浏览器 CDP 未返回浏览器级 WebSocket 地址');
    return openCdp(ver.webSocketDebuggerUrl, 8000);
  }

  function pickPage(pages, preferHttp) {
    if (currentTargetId.length > 0) {
      const cur = pages.find((p) => p.id === currentTargetId);
      if (cur && (!preferHttp || /^https?:/i.test(String(cur.url || '')))) return cur;
    }
    if (preferHttp) {
      const web = pages.find((p) => /^https?:/i.test(String(p.url || '')));
      if (web) return web;
    }
    return pages[0] || null;
  }

  let pageSession = null;

  function disposePageSession() {
    const cur = pageSession;
    pageSession = null;
    if (cur && cur.s) {
      try { cur.s.close(); } catch (e) { /* ignore */ }
    }
  }

  async function getPageSession(target, timeoutMs) {
    if (pageSession && pageSession.targetId === target.id
      && pageSession.wsUrl === target.webSocketDebuggerUrl && !pageSession.s.isClosed()) {
      return pageSession;
    }
    disposePageSession();
    const state = { pendingDialog: null };
    const s = await openCdp(target.webSocketDebuggerUrl, Math.min(8000, Math.max(3000, Number(timeoutMs) || 8000)), {
      onEvent(msg) {
        if (msg.method === 'Page.javascriptDialogOpening') {
          state.pendingDialog = msg.params || {};
        } else if (msg.method === 'Page.javascriptDialogClosed') {
          state.pendingDialog = null;
        }
      },
      onClose() {
        if (pageSession && pageSession.s === s) pageSession = null;
      },
    });
    const session = { targetId: target.id, wsUrl: target.webSocketDebuggerUrl, s, state };
    pageSession = session;
    try {
      const enabled = await s.call('Page.enable', {}, Math.min(8000, Math.max(3000, Number(timeoutMs) || 8000)));
      if (enabled && enabled.error) throw new Error('Page.enable 失败：' + JSON.stringify(enabled.error).slice(0, 160));
    } catch (e) {
      disposePageSession();
      throw e;
    }
    return session;
  }

  function assertNoPendingDialog(session) {
    const d = session && session.state ? session.state.pendingDialog : null;
    if (d) {
      throw new Error(`页面存在未处理的 JavaScript ${String(d.type || 'dialog')} 对话框（${String(d.message || '').slice(0, 120)}）。请先调用 browser_dialog 选择 accept 或 dismiss。`);
    }
  }

  async function evalOn(target, expression, timeoutMs) {
    const session = await getPageSession(target, timeoutMs);
    assertNoPendingDialog(session);
    const r = await session.s.call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, timeoutMs);
    if (r.error) throw new Error('CDP 错误：' + JSON.stringify(r.error).slice(0, 200));
    const res = r.result || {};
    if (res.exceptionDetails) throw new Error('页面脚本异常：' + JSON.stringify(res.exceptionDetails).slice(0, 300));
    return res.result ? res.result.value : null;
  }


  function injectedExpression(fn, deps, args) {
    const defs = (deps || []).map(([depName, depFn]) => `const ${depName} = ${depFn.toString()};`).join('\n');
    const list = (args || []).map((value) => JSON.stringify(value === undefined ? null : value)).join(', ');
    return `(function(){${defs}\nreturn (${fn.toString()})(${list});})()`;
  }

  async function currentTargetOrThrow() {
    const pages = await listTargets();
    const target = pickPage(pages, true);
    if (!target) throw new Error('海泰浏览器没有可驱动的页面：请先调用 browser_navigate 打开目标网址');
    currentTargetId = target.id;
    return target;
  }

  async function waitReadyOn(session, timeoutMs) {
    const deadline = Date.now() + Math.max(500, Math.min(Number(timeoutMs) || 15000, 30000));
    let load = 'timeout';
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      try {
        const ev = await session.call('Runtime.evaluate', { expression: 'document.readyState', returnByValue: true }, 3000);
        const st = ev && ev.result && ev.result.result ? ev.result.result.value : '';
        if (st === 'complete') { load = 'complete'; break; }
      } catch (e) { /* 页面切换中，继续等 */ }
    }
    return load;
  }

  async function titleOn(session) {
    try {
      const ev = await session.call('Runtime.evaluate', { expression: 'document.title', returnByValue: true }, 3000);
      return String(ev && ev.result && ev.result.result ? ev.result.result.value || '' : '').slice(0, 160);
    } catch (e) { return ''; }
  }

  async function mouseClickOn(session, x, y) {
    const move = await session.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', buttons: 0 }, 4000);
    if (move && move.error) throw new Error('鼠标移动失败：' + JSON.stringify(move.error).slice(0, 160));
    const down = await session.call('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 }, 4000);
    if (down && down.error) throw new Error('鼠标按下失败：' + JSON.stringify(down.error).slice(0, 160));
    const up = await session.call('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 }, 4000);
    if (up && up.error) throw new Error('鼠标抬起失败：' + JSON.stringify(up.error).slice(0, 160));
    return { ok: true, x, y };
  }

  function keyDefinition(name) {
    const raw = String(name || '');
    const low = raw.toLowerCase();
    const named = {
      enter: { key: 'Enter', code: 'Enter', keyCode: 13 },
      escape: { key: 'Escape', code: 'Escape', keyCode: 27 }, esc: { key: 'Escape', code: 'Escape', keyCode: 27 },
      tab: { key: 'Tab', code: 'Tab', keyCode: 9 },
      backspace: { key: 'Backspace', code: 'Backspace', keyCode: 8 },
      delete: { key: 'Delete', code: 'Delete', keyCode: 46 }, del: { key: 'Delete', code: 'Delete', keyCode: 46 },
      arrowup: { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 }, up: { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 },
      arrowdown: { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 }, down: { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 },
      arrowleft: { key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 }, left: { key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 },
      arrowright: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 }, right: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
      home: { key: 'Home', code: 'Home', keyCode: 36 }, end: { key: 'End', code: 'End', keyCode: 35 },
      pageup: { key: 'PageUp', code: 'PageUp', keyCode: 33 }, pagedown: { key: 'PageDown', code: 'PageDown', keyCode: 34 },
      space: { key: ' ', code: 'Space', keyCode: 32, text: ' ' },
      insert: { key: 'Insert', code: 'Insert', keyCode: 45 },
    };
    for (let i = 1; i <= 12; i += 1) named['f' + i] = { key: 'F' + i, code: 'F' + i, keyCode: 111 + i };
    if (named[low]) return named[low];
    if (raw.length === 1) {
      const upper = raw.toUpperCase();
      if (/[a-z]/i.test(raw)) return { key: upper, code: 'Key' + upper, keyCode: upper.charCodeAt(0), text: raw };
      if (/[0-9]/.test(raw)) return { key: raw, code: 'Digit' + raw, keyCode: raw.charCodeAt(0), text: raw };
      const punct = {
        '-': { key: '-', code: 'Minus', keyCode: 189, text: '-' },
        '=': { key: '=', code: 'Equal', keyCode: 187, text: '=' },
        '.': { key: '.', code: 'Period', keyCode: 190, text: '.' },
        ',': { key: ',', code: 'Comma', keyCode: 188, text: ',' },
        '/': { key: '/', code: 'Slash', keyCode: 191, text: '/' },
        '\\': { key: '\\', code: 'Backslash', keyCode: 220, text: '\\' },
        ';': { key: ';', code: 'Semicolon', keyCode: 186, text: ';' },
        "'": { key: "'", code: 'Quote', keyCode: 222, text: "'" },
        '[': { key: '[', code: 'BracketLeft', keyCode: 219, text: '[' },
        ']': { key: ']', code: 'BracketRight', keyCode: 221, text: ']' },
        '`': { key: '`', code: 'Backquote', keyCode: 192, text: '`' },
      };
      return punct[raw] || { key: raw, code: '', keyCode: 0, text: raw };
    }
    return null;
  }

  async function pressOn(target, spec, timeoutMs) {
    const parts = String(spec || '').split('+').map((x) => x.trim()).filter(Boolean);
    if (parts.length === 0) throw new Error('press：key 不能为空');
    let modifiers = 0;
    for (let i = 0; i < parts.length - 1; i += 1) {
      const m = parts[i].toLowerCase();
      if (m === 'control' || m === 'ctrl') modifiers |= 2;
      else if (m === 'alt' || m === 'option') modifiers |= 1;
      else if (m === 'shift') modifiers |= 8;
      else if (m === 'meta' || m === 'cmd' || m === 'command' || m === 'super' || m === 'win') modifiers |= 4;
      else throw new Error('press：不支持的修饰键 ' + parts[i]);
    }
    const main = parts[parts.length - 1];
    const def = keyDefinition(main);
    if (!def) throw new Error('press：不支持的按键 ' + main);
    const session = await getPageSession(target, timeoutMs);
    assertNoPendingDialog(session);
    const s = session.s;
    if (modifiers === 0 && def.text && (main.length === 1 || main.toLowerCase() === 'space')) {
      const r = await s.call('Input.insertText', { text: def.text }, Math.min(timeoutMs, 10000));
      if (r && r.error) throw new Error('输入失败：' + JSON.stringify(r.error).slice(0, 200));
      return { ok: true, key: main, text: def.text };
    }
    const base = {
      key: def.key, code: def.code,
      windowsVirtualKeyCode: def.keyCode, nativeVirtualKeyCode: def.keyCode,
      modifiers,
    };
    const down = Object.assign({ type: 'keyDown' }, base);
    if (def.text && main.length === 1 && modifiers === 0) down.text = def.text;
    const r1 = await s.call('Input.dispatchKeyEvent', down, Math.min(timeoutMs, 10000));
    if (r1 && r1.error) throw new Error('按键按下失败：' + JSON.stringify(r1.error).slice(0, 200));
    await s.call('Input.dispatchKeyEvent', Object.assign({ type: 'keyUp' }, base), Math.min(timeoutMs, 10000));
    return { ok: true, key: main, modifiers };
  }

  async function invoke(tool, args = {}, timeoutMs = DEFAULT_TIMEOUT_MS) {
    const timeout = Math.max(3000, Math.min(Number(timeoutMs) || DEFAULT_TIMEOUT_MS, MAX_TIMEOUT_MS));
    if (tool === 'tabs') {
      const pages = await listTargets();
      return {
        ok: true,
        tabs: pages.map((p) => ({
          id: numIdOf(p.id),
          title: String(p.title || '').slice(0, 120),
          url: String(p.url || '').slice(0, 240),
          active: p.id === currentTargetId,
        })),
      };
    }
    if (tool === 'select_tab' || tool === 'tab_focus') {
      const pages = await listTargets();
      const wanted = Number(args.tabId);
      const target = pages.find((p) => numIdOf(p.id) === wanted);
      if (!target) throw new Error('select_tab：找不到标签页 ' + String(args.tabId));
      currentTargetId = target.id;
      const b = await browserWs();
      try {
        await b.call('Target.activateTarget', { targetId: target.id }, 5000).catch(() => null);
      } finally {
        b.close();
      }
      await getPageSession(target, 8000).catch(() => null);
      return { ok: true, tabId: wanted, active: true };
    }
    if (tool === 'tab_new') {
      const url = String(args.url || 'about:blank');
      if (url !== 'about:blank' && !/^https?:\/\//i.test(url)) {
        throw new Error('tab_new：url 必须是 http(s) 绝对地址或 about:blank');
      }
      const b = await browserWs();
      let newId = '';
      try {
        const made = await b.call('Target.createTarget', { url }, Math.max(timeout, 8000));
        if (made && made.error) throw new Error('tab_new 失败：' + JSON.stringify(made.error).slice(0, 200));
        newId = made && made.result && made.result.targetId ? String(made.result.targetId) : '';
      } finally {
        b.close();
      }
      if (!newId) throw new Error('tab_new：海泰浏览器没有创建新标签页');
      currentTargetId = newId;
      let load = '';
      let title = '';
      if (/^https?:\/\//i.test(url)) {
        const deadline = Date.now() + Math.min(timeout, 20000);
        let target = null;
        while (Date.now() < deadline && !target) {
          await new Promise((r) => setTimeout(r, 250));
          const pages = await listTargets().catch(() => []);
          target = pages.find((p) => p.id === newId) || null;
        }
        if (target && target.webSocketDebuggerUrl) {
          const ps = await getPageSession(target, timeout);
          load = await waitReadyOn(ps.s, Math.min(timeout, 20000));
          title = await titleOn(ps.s);
        }
      }
      return { ok: true, tabId: numIdOf(newId), url, title, load: load || undefined, via: 'haitai-cdp' };
    }
    if (tool === 'tab_close') {
      const pages = await listTargets();
      const hasWanted = args.tabId !== undefined && args.tabId !== null && String(args.tabId).length > 0;
      const wanted = Number(args.tabId);
      let target = hasWanted ? pages.find((p) => numIdOf(p.id) === wanted) : pickPage(pages, true);
      if (!target) return { ok: true, via: 'already-gone' };
      if (pages.length <= 1) {
        return { ok: true, via: 'single-tab-kept', tabId: numIdOf(target.id) };
      }
      const b = await browserWs();
      try {
        await b.call('Target.closeTarget', { targetId: target.id }, 6000);
      } finally {
        b.close();
      }
      if (pageSession && pageSession.targetId === target.id) disposePageSession();
      if (currentTargetId === target.id) currentTargetId = '';
      return { ok: true, tabId: numIdOf(target.id), via: 'cdp-close' };
    }
    if (tool === 'navigate') {
      const url = String(args.url || '');
      if (!/^https?:\/\//i.test(url)) throw new Error('navigate：url 必须是 http(s) 绝对地址');
      let pages = await listTargets();
      let target = pickPage(pages, true);
      if (!target) {
        const b = await browserWs();
        try {
          const made = await b.call('Target.createTarget', { url: 'about:blank' }, 8000);
          const newId = made && made.result && made.result.targetId;
          if (!newId) throw new Error('海泰浏览器没有创建新标签页');
          currentTargetId = newId;
        } finally {
          b.close();
        }
        pages = await listTargets();
        target = pages.find((p) => p.id === currentTargetId) || pages[0];
      } else {
        currentTargetId = target.id;
      }
      if (!target) throw new Error('海泰浏览器没有可用页面');
      const session = await getPageSession(target, timeout);
      assertNoPendingDialog(session);
      const s = session.s;
      const nav = await s.call('Page.navigate', { url }, Math.min(timeout, 20000));
      if (nav.error) throw new Error('Page.navigate 失败：' + JSON.stringify(nav.error).slice(0, 200));
      if (nav.result && typeof nav.result.errorText === 'string' && nav.result.errorText.length > 0) {
        throw new Error('Page.navigate 失败：' + nav.result.errorText);
      }
      const load = await waitReadyOn(s, Math.min(timeout, 20000));
      const title = await titleOn(s);
      return { ok: true, tabId: numIdOf(target.id), url, title: title.slice(0, 120), load, via: 'haitai-cdp' };
    }
    if (tool === 'close') {
      const pages = await listTargets();
      const target = pickPage(pages, false);
      if (!target) return { ok: true, via: 'already-gone' };
      if (pages.length <= 1) {
        /* 与扩展同纪律：不关闭最后一个标签页（海泰会进入 terminate timeout，此后浏览器无法再打开）。 */
        return { ok: true, via: 'single-tab-kept', tabId: numIdOf(target.id) };
      }
      const b = await browserWs();
      try {
        await b.call('Target.closeTarget', { targetId: target.id }, 6000);
      } finally {
        b.close();
      }
      if (pageSession && pageSession.targetId === target.id) disposePageSession();
      if (currentTargetId === target.id) currentTargetId = '';
      return { ok: true, via: 'cdp-close', tabId: numIdOf(target.id) };
    }
    /* 其余工具都作用在当前页面 */
    const target = await currentTargetOrThrow();
    if (tool === 'back' || tool === 'forward') {
      const session = await getPageSession(target, timeout);
      assertNoPendingDialog(session);
      const s = session.s;
      const expr = tool === 'back'
        ? '(function(){if(history.length<=1)return false;history.back();return true;})()'
        : '(function(){history.forward();return true;})()';
      const r = await s.call('Runtime.evaluate', { expression: expr, returnByValue: true }, Math.min(timeout, 6000));
      if (tool === 'back' && !(r && r.result && r.result.result && r.result.result.value)) {
        throw new Error('back：没有可返回的历史页面');
      }
      await new Promise((resolve) => setTimeout(resolve, 400));
      const load = await waitReadyOn(s, timeout);
      const title = await titleOn(s);
      let url = '';
      try {
        const ev = await s.call('Runtime.evaluate', { expression: 'location.href', returnByValue: true }, 3000);
        url = String(ev && ev.result && ev.result.result ? ev.result.result.value || '' : '');
      } catch (e) { url = ''; }
      return { ok: true, url, title, load, via: 'haitai-cdp' };
    }
    if (tool === 'reload') {
      const session = await getPageSession(target, timeout);
      assertNoPendingDialog(session);
      const s = session.s;
      const r = await s.call('Page.reload', { ignoreCache: args.ignoreCache === true }, Math.min(timeout, 10000));
      if (r && r.error) throw new Error('Page.reload 失败：' + JSON.stringify(r.error).slice(0, 200));
      await new Promise((resolve) => setTimeout(resolve, 400));
      const load = await waitReadyOn(s, timeout);
      const title = await titleOn(s);
      let url = '';
      try {
        const ev = await s.call('Runtime.evaluate', { expression: 'location.href', returnByValue: true }, 3000);
        url = String(ev && ev.result && ev.result.result ? ev.result.result.value || '' : '');
      } catch (e) { url = ''; }
      return { ok: true, url, title, load, via: 'haitai-cdp' };
    }
    if (tool === 'get_tree') {
      const tree = await evalOn(target, `(${buildTree.toString()})()`, timeout);
      return { ok: true, tree: String(tree === null || tree === undefined ? '(empty)' : tree) };
    }
    if (tool === 'find') {
      const query = String(args.query || args.text || '');
      const role = String(args.role || '');
      const selector = String(args.selector || '');
      const limit = Math.max(1, Math.min(Number(args.limit) || 20, 100));
      if (!query && !role && !selector) throw new Error('find：query 不能为空');
      const raw = await evalOn(target, injectedExpression(findElements, [], [query, role, selector, limit]), timeout);
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        if (raw.ok === false) throw new Error('find：' + String(raw.error || '查找失败'));
        const items = Array.isArray(raw.items) ? raw.items : [];
        return { ok: true, count: Number(raw.count) || items.length, results: items };
      }
      const list = Array.isArray(raw) ? raw : [];
      return { ok: true, count: list.length, results: list };
    }
    if (tool === 'click') {
      const ref = String(args.ref || '');
      const selector = String(args.selector || '');
      const text = String(args.text || '');
      const xRaw = args.x;
      const yRaw = args.y;
      const hasX = xRaw !== undefined && xRaw !== null && String(xRaw).trim() !== '' && Number.isFinite(Number(xRaw));
      const hasY = yRaw !== undefined && yRaw !== null && String(yRaw).trim() !== '' && Number.isFinite(Number(yRaw));
      if (hasX && hasY) {
        const x = Number(xRaw);
        const y = Number(yRaw);
        const session = await getPageSession(target, timeout);
        assertNoPendingDialog(session);
        try {
          await mouseClickOn(session.s, x, y);
          return { ok: true, x, y, via: 'mouse' };
        } catch (e) {
          if (session.state.pendingDialog) {
            const d = session.state.pendingDialog;
            return { ok: true, x, y, via: 'mouse', dialogOpened: { type: d.type, message: String(d.message || '').slice(0, 200) } };
          }
          const jsPoint = await evalOn(target, `(function(){var el=document.elementFromPoint(${x},${y});if(!el)return false;setTimeout(function(){try{el.click();}catch(e){}},0);return true;})()`, Math.min(timeout, 5000)).catch(() => false);
          if (jsPoint === true) return { ok: true, x, y, via: 'js-point' };
          throw new Error('click：' + String(e && e.message ? e.message : e));
        }
      }
      if (!ref && !selector && !text) throw new Error('click：ref、selector、text 或坐标至少提供一个');
      const point = await evalOn(target, injectedExpression(elementPoint, [['resolveAnyEl', resolveAnyEl]], [ref, selector, text]), timeout);
      if (point && point.ok) {
        const session = await getPageSession(target, timeout);
        assertNoPendingDialog(session);
        try {
          await mouseClickOn(session.s, Number(point.x), Number(point.y));
          return { ok: true, x: point.x, y: point.y, tag: point.tag || '', text: String(point.text || '').slice(0, 80), via: 'mouse' };
        } catch (e) {
          if (session.state.pendingDialog) {
            const d = session.state.pendingDialog;
            return { ok: true, x: point.x, y: point.y, tag: point.tag || '', via: 'mouse', dialogOpened: { type: d.type, message: String(d.message || '').slice(0, 200) } };
          }
          /* 鼠标事件失败时回退到页面内点击（异步触发，避免对话框阻塞 evaluate）。 */
        }
      }
      const fallback = await evalOn(target, injectedExpression(clickByJs, [['resolveAnyEl', resolveAnyEl]], [ref, selector, text]), timeout);
      if (fallback && fallback.ok === false) throw new Error('click：' + String(fallback.error || '点击失败'));
      return fallback && typeof fallback === 'object' ? fallback : { ok: true };
    }
    if (tool === 'hover') {
      const ref = String(args.ref || '');
      const selector = String(args.selector || '');
      const text = String(args.text || '');
      if (!ref && !selector && !text) throw new Error('hover：ref、selector 或 text 至少提供一个');
      const point = await evalOn(target, injectedExpression(elementPoint, [['resolveAnyEl', resolveAnyEl]], [ref, selector, text]), timeout);
      if (!point || !point.ok) throw new Error('hover：' + String(point && point.error ? point.error : '未找到元素'));
      const session = await getPageSession(target, timeout);
      assertNoPendingDialog(session);
      const r = await session.s.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Number(point.x), y: Number(point.y), button: 'none', buttons: 0 }, Math.min(timeout, 6000));
      if (r && r.error) throw new Error('hover 失败：' + JSON.stringify(r.error).slice(0, 160));
      return { ok: true, x: point.x, y: point.y, tag: point.tag || '', text: String(point.text || '').slice(0, 80) };
    }
    if (tool === 'type') {
      const ref = String(args.ref || '');
      const selector = String(args.selector || '');
      const text = String(args.text === undefined || args.text === null ? '' : args.text);
      if (!ref && !selector) throw new Error('type：ref 或 selector 至少提供一个');
      const r = await evalOn(target, injectedExpression(typeAny, [['resolveAnyEl', resolveAnyEl]], [ref, selector, text]), timeout);
      if (r && r.ok === false) throw new Error('type：' + String(r.error || '输入失败'));
      if (args.submit === true || args.enter === true) await pressOn(target, 'Enter', timeout);
      return r && typeof r === 'object' ? r : { ok: true };
    }
    if (tool === 'press') {
      if (Array.isArray(args.keys)) {
        for (const key of args.keys) await pressOn(target, String(key || ''), timeout);
        return { ok: true, keys: args.keys };
      }
      const key = String(args.key || '');
      if (!key) throw new Error('press：key 不能为空');
      return await pressOn(target, key, timeout);
    }
    if (tool === 'scroll') {
      const direction = String(args.direction || 'down');
      const amount = args.amount === undefined ? null : args.amount;
      const ratio = args.ratio === undefined ? null : args.ratio;
      const selector = String(args.selector || '');
      const ref = String(args.ref || '');
      const r = await evalOn(target, injectedExpression(scrollPage, [['resolveAnyEl', resolveAnyEl]], [direction, amount, ratio, selector, ref]), timeout);
      if (r && r.ok === false) throw new Error('scroll：' + String(r.error || '滚动失败'));
      return r && typeof r === 'object' ? r : { ok: true };
    }
    if (tool === 'select') {
      const ref = String(args.ref || '');
      const selector = String(args.selector || '');
      const value = args.values !== undefined ? args.values : (args.value !== undefined ? args.value : '');
      const r = await evalOn(target, injectedExpression(selectOption, [['resolveAnyEl', resolveAnyEl]], [ref, selector, value]), timeout);
      if (r && r.ok === false) throw new Error('select：' + String(r.error || '选择失败'));
      return r && typeof r === 'object' ? r : { ok: true };
    }
    if (tool === 'select_text') {
      const ref = String(args.ref || '');
      const selector = String(args.selector || '');
      const text = String(args.text || args.query || '');
      if (!text) throw new Error('select_text：text 不能为空');
      const r = await evalOn(target, injectedExpression(selectText, [['resolveAnyEl', resolveAnyEl]], [ref, selector, text]), timeout);
      if (r && r.ok === false) throw new Error('select_text：' + String(r.error || '未找到文本'));
      return r && typeof r === 'object' ? r : { ok: true };
    }
    if (tool === 'get_html') {
      const selector = String(args.selector || '');
      const html = await evalOn(target, injectedExpression(getHtml, [], [selector]), timeout);
      if (html && typeof html === 'object') {
        if (html.ok === false) throw new Error('get_html：' + String(html.error || '读取失败'));
        return {
          ok: true, selector,
          html: String(html.html || ''), length: Number(html.length) || String(html.html || '').length,
          truncated: html.truncated === true,
        };
      }
      const text = String(html === null || html === undefined ? '' : html);
      return { ok: true, selector, html: text, length: text.length };
    }
    if (tool === 'wait') {
      const msRaw = args.ms !== undefined ? args.ms : args.timeoutMs;
      const sleepMs = msRaw !== undefined && Number.isFinite(Number(msRaw)) ? Math.max(0, Number(msRaw)) : null;
      const selector = String(args.selector || '');
      const text = String(args.text || '');
      const urlIncludes = String(args.urlIncludes || args.url || '');
      if (!selector && !text && !urlIncludes) {
        const waited = Math.min(timeout, sleepMs === null ? 1000 : sleepMs);
        await new Promise((resolve) => setTimeout(resolve, waited));
        return { ok: true, matched: true, waitedMs: waited };
      }
      const budget = Math.min(timeout, sleepMs === null ? 10000 : Math.max(sleepMs, 1000));
      const started = Date.now();
      const deadline = started + budget;
      let matched = false;
      let lastError = '';
      while (Date.now() < deadline) {
        try {
          if (selector) {
            matched = Boolean(await evalOn(target, `!!document.querySelector(${JSON.stringify(selector)})`, 4000));
          } else if (text) {
            matched = Boolean(await evalOn(target, `String(document.body ? document.body.innerText || '' : '').includes(${JSON.stringify(text)})`, 4000));
          } else if (urlIncludes) {
            const u = String(await evalOn(target, 'location.href', 3000) || '');
            matched = u.includes(urlIncludes);
          }
          if (matched) break;
        } catch (e) {
          lastError = String(e && e.message ? e.message : e);
        }
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      return {
        ok: true, matched, waitedMs: Date.now() - started,
        ...(selector ? { selector } : {}), ...(text ? { text } : {}), ...(urlIncludes ? { urlIncludes } : {}),
        ...(lastError && !matched ? { lastError } : {}),
      };
    }
    if (tool === 'upload') {
      const rawFiles = Array.isArray(args.files) ? args.files : [args.files];
      const files = rawFiles.filter((f) => typeof f === 'string' && f.trim().length > 0);
      if (files.length === 0) throw new Error('upload：files 不能为空');
      const ref = String(args.ref || '');
      const selector = String(args.selector || '');
      const session = await getPageSession(target, timeout);
      assertNoPendingDialog(session);
      const s = session.s;
      const exp = injectedExpression(findFileInput, [['resolveAnyEl', resolveAnyEl]], [ref, selector]);
      const r = await s.call('Runtime.evaluate', { expression: exp, objectGroup: 'dshm-upload' }, Math.min(timeout, 8000));
      if (r && r.error) throw new Error('upload 查找输入框失败：' + JSON.stringify(r.error).slice(0, 200));
      const objectId = r && r.result && r.result.result ? r.result.result.objectId : '';
      if (!objectId) throw new Error('upload：未找到文件输入框 input[type=file]');
      try {
        const set = await s.call('DOM.setFileInputFiles', { files, objectId }, timeout);
        if (set && set.error) throw new Error('upload 设置文件失败：' + JSON.stringify(set.error).slice(0, 200));
      } finally {
        await s.call('Runtime.releaseObject', { objectId }, 3000).catch(() => null);
      }
      return { ok: true, files: files.length, names: files.map((f) => String(f).split(/[\\/]/).pop()) };
    }
    if (tool === 'dialog') {
      const accept = args.accept !== false;
      const promptText = typeof args.promptText === 'string' ? args.promptText : undefined;
      const session = await getPageSession(target, timeout);
      let waited = 0;
      while (!session.state.pendingDialog && waited < 1500) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        waited += 100;
      }
      const opened = session.state.pendingDialog;
      const params = { accept };
      if (promptText !== undefined) params.promptText = promptText;
      const r = await session.s.call('Page.handleJavaScriptDialog', params, Math.min(timeout, 6000));
      if (r && r.error) throw new Error('dialog：当前没有待处理的对话框，或处理失败：' + JSON.stringify(r.error).slice(0, 160));
      session.state.pendingDialog = null;
      return {
        ok: true, accepted: accept,
        ...(opened ? { type: String(opened.type || ''), message: String(opened.message || '').slice(0, 200) } : {}),
      };
    }
    if (tool === 'get_text') {
      const text = await evalOn(target, `(${pageText.toString()})()`, timeout);
      return { ok: true, text: String(text || '').slice(0, 20000), via: 'haitai-cdp' };
    }
    if (tool === 'network') {
      const entries = await evalOn(target, `(${networkEntries.toString()})()`, timeout);
      return { ok: true, entries: Array.isArray(entries) ? entries : [] };
    }
    if (tool === 'cdp_eval') {
      const expression = String(args.expression === undefined || args.expression === null ? '' : args.expression);
      if (expression.length === 0) throw new Error('cdp_eval：expression 不能为空');
      const value = await evalOn(target, expression, timeout);
      return { ok: true, value };
    }
    if (tool === 'screenshot') {
      const session = await getPageSession(target, timeout);
      assertNoPendingDialog(session);
      const s = session.s;
      try {
        const params = { format: 'png' };
        if (args.fullPage === true) {
          const m = await s.call('Page.getLayoutMetrics', {}, Math.min(timeout, 6000));
          const cs = m && m.result ? (m.result.cssContentSize || m.result.contentSize) : null;
          if (cs && Number(cs.width) > 0 && Number(cs.height) > 0) {
            params.clip = {
              x: 0, y: 0,
              width: Math.min(Math.ceil(Number(cs.width)), 20000),
              height: Math.min(Math.ceil(Number(cs.height)), 20000),
              scale: 1,
            };
          }
        }
        const r = await s.call('Page.captureScreenshot', params, Math.min(timeout, Math.max(10000, Number(timeout) / 2)));
        if (r.error) throw new Error('Page.captureScreenshot 失败：' + JSON.stringify(r.error).slice(0, 200));
        const data = r.result && typeof r.result.data === 'string' ? r.result.data : '';
        if (data.length === 0) throw new Error('Page.captureScreenshot 没有返回图像数据');
        return { ok: true, base64: data };
      } catch (e) {
        throw new Error('海泰浏览器截图失败：' + String(e && e.message ? e.message : e));
      }
    }
    throw new Error('海泰浏览器 CDP 不支持的工具：' + String(tool));
  }

  diag(`browser-cdp: 后端已创建（CDP 127.0.0.1:${port}）`);
  return { port, status, invoke, listTargets };
}

module.exports = { create, DEFAULT_CDP_PORT };
