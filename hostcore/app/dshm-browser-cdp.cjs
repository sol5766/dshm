'use strict';
/*
 * dshm-browser-cdp.cjs —— PC（desktop）浏览器自动化后端：直接连接海泰浏览器内置的
 * Chrome DevTools Protocol 端点（默认 127.0.0.1:9222）。
 *
 * 【为什么是 CDP 而不是扩展】海泰浏览器（htbrowser/2.0.28，Chromium 132）在本机开放了标准
 * CDP：GET /json/version 与 /json/list 返回标准结果，WebSocket 可直接执行 Page.navigate /
 * Runtime.evaluate / Input.* / Page.captureScreenshot 等。官方 HT Web Agent 扩展底层也是这条
 * 浏览器调试能力，但它自己的 peer 协议（nativeMessaging 到 com.huawei.hmos.hmmodelfoundation /
 * cn.qwenwork.desktop.hmos，带私有加密握手）不可被第三方宿主复用。因此 PC 端由宿主直接说 CDP，
 * 不需要安装任何扩展；移动端仍走应用内 ArkWeb（BrowserSurfaceHost）。
 *
 * 【零依赖】WebSocket 客户端复用随包的 `remote-host/core/ws.mjs`（纯 JS 帧编解码，
 * jitless 下同样可用；不依赖 undici/WASM）。
 *
 * 工具面与扩展/ArkWeb 保持一致（dshm-tool-browser 插件不区分后端）：
 *   navigate / get_tree / click / get_text / type / cdp_eval / screenshot /
 *   tabs / select_tab / network / close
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

async function openCdp(wsUrl, timeoutMs = 8000) {
  const wsMod = await loadWs();
  const conn = await wsMod.connect(wsUrl, { timeoutMs });
  let nextId = 0;
  const pending = new Map();
  const failAll = (err) => {
    for (const [, p] of pending) { clearTimeout(p.timer); p.reject(err); }
    pending.clear();
  };
  conn.on('message', (payload) => {
    let msg;
    try { msg = JSON.parse(String(payload)); } catch (e) { return; }
    if (msg && typeof msg.id === 'number' && pending.has(msg.id)) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      clearTimeout(p.timer);
      p.resolve(msg);
    }
  });
  conn.on('error', () => failAll(new Error('CDP 连接错误')));
  conn.on('close', () => failAll(new Error('CDP 连接已关闭')));
  const call = (method, params = {}, callTimeoutMs = DEFAULT_TIMEOUT_MS) => new Promise((resolve, reject) => {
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
    close() { try { conn.close(); } catch (e) { /* ignore */ } },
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
      return {
        available: true,
        port,
        browser: typeof ver.Browser === 'string' ? ver.Browser : '',
        protocolVersion: typeof ver['Protocol-Version'] === 'string' ? ver['Protocol-Version'] : '',
        userAgent: typeof ver['User-Agent'] === 'string' ? ver['User-Agent'] : '',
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

  async function evalOn(target, expression, timeoutMs) {
    const s = await openCdp(target.webSocketDebuggerUrl, Math.min(8000, timeoutMs));
    try {
      const r = await s.call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, timeoutMs);
      if (r.error) throw new Error('CDP 错误：' + JSON.stringify(r.error).slice(0, 200));
      const res = r.result || {};
      if (res.exceptionDetails) throw new Error('页面脚本异常：' + JSON.stringify(res.exceptionDetails).slice(0, 300));
      return res.result ? res.result.value : null;
    } finally {
      s.close();
    }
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
    if (tool === 'select_tab') {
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
      return { ok: true, tabId: wanted, active: true };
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
      const s = await openCdp(target.webSocketDebuggerUrl, 8000);
      try {
        const nav = await s.call('Page.navigate', { url }, Math.min(timeout, 20000));
        if (nav.error) throw new Error('Page.navigate 失败：' + JSON.stringify(nav.error).slice(0, 200));
        if (nav.result && typeof nav.result.errorText === 'string' && nav.result.errorText.length > 0) {
          throw new Error('Page.navigate 失败：' + nav.result.errorText);
        }
        const deadline = Date.now() + Math.min(timeout, 20000);
        let load = 'timeout';
        while (Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 300));
          try {
            const ev = await s.call('Runtime.evaluate', { expression: 'document.readyState', returnByValue: true }, 4000);
            const st = ev && ev.result && ev.result.result ? ev.result.result.value : '';
            if (st === 'complete') { load = 'complete'; break; }
          } catch (e) { /* 页面切换中，继续等 */ }
        }
        let title = '';
        try {
          const ev2 = await s.call('Runtime.evaluate', { expression: 'document.title', returnByValue: true }, 4000);
          title = ev2 && ev2.result && ev2.result.result ? String(ev2.result.result.value || '') : '';
        } catch (e) { title = ''; }
        return { ok: true, tabId: numIdOf(target.id), url, title: title.slice(0, 120), load, via: 'haitai-cdp' };
      } finally {
        s.close();
      }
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
      if (currentTargetId === target.id) currentTargetId = '';
      return { ok: true, via: 'cdp-close', tabId: numIdOf(target.id) };
    }
    /* 其余工具都作用在当前页面 */
    const pages = await listTargets();
    const target = pickPage(pages, true);
    if (!target) throw new Error('海泰浏览器没有可驱动的页面：请先调用 browser_navigate 打开目标网址');
    currentTargetId = target.id;
    if (tool === 'get_tree') {
      const tree = await evalOn(target, `(${buildTree.toString()})()`, timeout);
      return { ok: true, tree: String(tree === null || tree === undefined ? '(empty)' : tree) };
    }
    if (tool === 'click') {
      const ref = String(args.ref || '');
      if (ref.length === 0) throw new Error('click：ref 不能为空');
      const r = await evalOn(target, `(${clickRef.toString()})(${JSON.stringify(ref)})`, timeout);
      return r && typeof r === 'object' ? r : { ok: true };
    }
    if (tool === 'type') {
      const ref = String(args.ref || '');
      const text = String(args.text === undefined || args.text === null ? '' : args.text);
      const r = await evalOn(target, `(${typeText.toString()})(${JSON.stringify(ref)}, ${JSON.stringify(text)})`, timeout);
      return r && typeof r === 'object' ? r : { ok: true };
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
      const s = await openCdp(target.webSocketDebuggerUrl, 8000);
      try {
        const r = await s.call('Page.captureScreenshot', { format: 'png' }, Math.min(timeout, 10000));
        if (r.error) throw new Error('Page.captureScreenshot 失败：' + JSON.stringify(r.error).slice(0, 200));
        const data = r.result && typeof r.result.data === 'string' ? r.result.data : '';
        if (data.length === 0) throw new Error('Page.captureScreenshot 没有返回图像数据');
        return { ok: true, base64: data };
      } catch (e) {
        throw new Error('海泰浏览器截图失败：' + String(e && e.message ? e.message : e));
      } finally {
        s.close();
      }
    }
    throw new Error('海泰浏览器 CDP 不支持的工具：' + String(tool));
  }

  diag(`browser-cdp: 后端已创建（CDP 127.0.0.1:${port}）`);
  return { port, status, invoke, listTargets };
}

module.exports = { create, DEFAULT_CDP_PORT };
