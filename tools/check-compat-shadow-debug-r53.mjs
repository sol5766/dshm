#!/usr/bin/env node
/**
 * R53-1 门禁：T4 兼容影子镜像真实启用诊断 / 修复。
 *
 * 覆盖：
 *   FLAG      特征开关保持 true（lead 决定；本轮不得改回 false），全仓仅一处定义。
 *   DIAG      有界诊断（tag DshCompatShadow，限长 / 预算）：pane desired/信号/世代/武装/释放/outcome
 *             （含 shouldMirror + firstUnsupportedKind/Reason/Parent + proto）；surface 订阅等待/执行/
 *             回执 meta(status/treeCount)/失败、compatPush(type/status/rev/seq/nodes/reason)、fallback、
 *             C 可见性切换 cover(mirror/covering)、action 结果。
 *   PRIVACY   诊断行不输出节点文案 / 值 / 整树；预算 + 限长 + 枚举净化。
 *   FIX       ArkWeb runJavaScript 回执再包一层引号时的 JSON 二次解码（订阅 meta / 动作结果 / 标记串）。
 *   FIXTURE   真实第三方设置页夹具（账号卡 / 额度进度条 / 模型标签 + section/heading/button/span/i）：
 *             hostcore 语义树 ready → 单一 proxy compatPush → ArkTS 协调器 shouldMirror=true，
 *             首节点 heading、含 section/button/text、零 unsupported；按钮动作被接受。
 *   FALLBACK  不支持节点 / unsupported 比例超限 → 整面回退（宿主 shouldMirror=false / 树 unsupported）。
 *   SCOPE     不按插件名分支；不新建第二 WebView / 第二 javaScriptProxy；无定时器轮询。
 *
 * 用法：
 *   node tools/check-compat-shadow-debug-r53.mjs
 *   node tools/check-compat-shadow-debug-r53.mjs --self-test
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  pane: 'entry/src/main/ets/view/SettingsPane.ets',
  surface: 'entry/src/main/ets/desktop/DesktopNativePluginSurface.ets',
  coordinator: 'entry/src/main/ets/desktop/DesktopCompatRuntimeCoordinator.ets',
  mirror: 'entry/src/main/ets/desktop/CompatMirrorSurface.ets',
  protocol: 'entry/src/main/ets/desktop/CompatUiProtocol.ets',
  compatUi: 'hostcore/plugins/dshm-native-plugin-surface/lib/compat-ui.js',
  client: 'hostcore/plugins/dshm-native-plugin-surface/lib/client.js'
};
const ORIGIN = 'https://settings.example';
const SURFACE_ID = 'compat:third-party-account';

function loadSources() {
  const out = {};
  for (const key of Object.keys(FILES)) {
    out[key] = readFileSync(resolve(ROOT, FILES[key]), 'utf8').replace(/\r\n/g, '\n');
  }
  return out;
}

// ───────────────────────────── 源码切片工具 ─────────────────────────────

function matchBrace(src, openIndex) {
  let depth = 0;
  let i = openIndex;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '\'' || ch === '"' || ch === '`') {
      const q = ch;
      i += 1;
      while (i < src.length && src[i] !== q) {
        if (src[i] === '\\') { i += 1; }
        i += 1;
      }
      i += 1;
      continue;
    }
    if (ch === '/' && src[i + 1] === '/') {
      const nl = src.indexOf('\n', i);
      i = nl < 0 ? src.length : nl + 1;
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      i = end < 0 ? src.length : end + 2;
      continue;
    }
    if (ch === '{') { depth += 1; } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) { return i; }
    }
    i += 1;
  }
  return -1;
}

function extractMethod(src, marker) {
  const start = src.indexOf(marker);
  if (start < 0) { return ''; }
  const open = src.indexOf('{', start);
  if (open < 0) { return ''; }
  const close = matchBrace(src, open);
  if (close < 0) { return ''; }
  return src.slice(start, close + 1);
}

function removeModuleSyntax(code) {
  const lines = code.split('\n');
  const out = [];
  let skipping = false;
  for (const line of lines) {
    if (!skipping && /^\s*import\s/.test(line)) {
      if (/from\s+['"][^'"]+['"]\s*;?\s*$/.test(line) || /^\s*import\s+['"][^'"]+['"]\s*;?\s*$/.test(line)) {
        continue;
      }
      skipping = true;
      continue;
    }
    if (skipping) {
      if (/from\s+['"][^'"]+['"]/.test(line)) { skipping = false; }
      continue;
    }
    if (/^\s*export\s*\{[^}]*\}\s*from\s+['"][^'"]+['"]\s*;?\s*$/.test(line)) {
      continue;
    }
    out.push(line.replace(/^(\s*)export\s+/, '$1'));
  }
  return out.join('\n').replace(/\*\/\s*export\s+/g, '*/ ');
}

function sanitizeTs(source) {
  return stripTypeScriptTypes(removeModuleSyntax(source), { mode: 'transform' });
}

// ───────────────────────────── ArkTS 核心装载（协调器 + 协议） ─────────────────────────────

function makeConnection() {
  const conn = {};
  conn.isRecord = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  conn.parseJson = (s) => {
    if (typeof s !== 'string' || s.length === 0) { return undefined; }
    try {
      const v = JSON.parse(s);
      // 与 ArkTS connection.parseJson 同口径：对象 / 被引号包裹的 JSON 字符串都原样返回。
      return v !== null && (typeof v === 'object' || typeof v === 'string') ? v : undefined;
    } catch (_) {
      return undefined;
    }
  };
  conn.getString = (o, k) => (o && typeof o === 'object' && typeof o[k] === 'string') ? o[k] : undefined;
  conn.getNumber = (o, k) => (o && typeof o === 'object' && typeof o[k] === 'number' && Number.isFinite(o[k])) ? o[k] : undefined;
  conn.getBoolean = (o, k) => (o && typeof o === 'object' && typeof o[k] === 'boolean') ? o[k] : undefined;
  conn.getArray = (o, k) => (o && typeof o === 'object' && Array.isArray(o[k])) ? o[k] : undefined;
  conn.getRecord = (o, k) => (o && typeof o === 'object' && conn.isRecord(o[k])) ? o[k] : undefined;
  conn.getField = (o, k) => (o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k)) ? o[k] : undefined;
  return conn;
}

const CONN_NAMES = ['getArray', 'getBoolean', 'getNumber', 'getString', 'isRecord', 'parseJson', 'getField', 'getRecord'];
const PROTO_NAMES = ['COMPAT_ACTION_TYPES', 'COMPAT_UI_MAX_ID', 'COMPAT_UI_PROTOCOL_VERSION',
  'compatApplyPatch', 'compatFallbackTree', 'compatIdleTree', 'compatParsePatch', 'compatParseTree'];
const COORD_NAMES = ['DESKTOP_COMPAT_SHADOW_ENABLED', 'DESKTOP_COMPAT_PUSH_METHODS',
  'DESKTOP_COMPAT_PROXY_GLOBAL', 'DESKTOP_COMPAT_MAX_PUSH_CHARS', 'DESKTOP_COMPAT_MAX_SURFACE_ID_CHARS',
  'DESKTOP_COMPAT_MAX_SCRIPT_RESULT_CHARS', 'desktopCompatShadowArmed', 'desktopCompatSurfaceIdFor',
  'desktopCompatEnvelopeCheck', 'desktopCompatWireAction', 'desktopCompatUnsubscribeScript',
  'desktopCompatSubscribeScript', 'desktopCompatTreeScript', 'desktopCompatStateScript',
  'desktopCompatActionScript', 'DesktopCompatRuntimeCoordinator'];

function loadCore(coordSrc, protocolSrc) {
  const conn = makeConnection();
  const protocolJs = sanitizeTs(protocolSrc);
  const protocol = new Function(...CONN_NAMES,
    `${protocolJs}\nreturn { ${PROTO_NAMES.join(', ')} };`)(...CONN_NAMES.map((n) => conn[n]));
  const coordJs = sanitizeTs(coordSrc);
  const coord = new Function(...CONN_NAMES, ...PROTO_NAMES,
    `${coordJs}\nreturn { ${COORD_NAMES.join(', ')} };`)(...CONN_NAMES.map((n) => conn[n]),
    ...PROTO_NAMES.map((n) => protocol[n]));
  return { protocol, coord };
}

// ───────────────────────────── surface 方法夹具（编译真实源码方法体） ─────────────────────────────

const SURFACE_METHODS = ['settingsCompatProxyMethods', 'compatShadowChanged',
  'compatShadowReadyToSubscribe', 'syncCompatShadowSubscription', 'releaseCompatShadow',
  'compatPushFromProxy', 'compatSurfaceFallback', 'compatShadowCovering'];

function loadSurfaceHarness(surfaceSrc, coordSrc, protocolSrc) {
  const core = loadCore(coordSrc, protocolSrc);
  let methods = '';
  for (const name of SURFACE_METHODS) {
    const raw = extractMethod(surfaceSrc, `private ${name}(`);
    if (!raw) { throw new Error(`surface method missing: ${name}`); }
    methods += raw.replace(/^private\s+/, '') + '\n';
  }
  // 夹具固定为 settings 模式：file-row 通道不可用，方法清单回退既有 settingsCompatProxyMethods()。
  const classBody = sanitizeTs(`class Harness {\n${methods}\n` +
    `  fileRowHostEnabled(): boolean { return false; }\n` +
    `  surfaceProxyMethods(): string[] { return this.settingsCompatProxyMethods?.() ?? []; }\n` +
    `  current(): boolean { return true; }\n}`);
  const factory = new Function('__conn', '__scripts', '__constants', '__initialFlag', `
    const { getArray, getBoolean, getNumber, getString, isRecord, parseJson, getField, getRecord } = __conn;
    const { desktopCompatEnvelopeCheck, desktopCompatWireAction, desktopCompatSubscribeScript,
      desktopCompatUnsubscribeScript } = __scripts;
    const { DESKTOP_COMPAT_PUSH_METHODS, DESKTOP_COMPAT_MAX_PUSH_CHARS,
      DESKTOP_COMPAT_MAX_SCRIPT_RESULT_CHARS, MODE_SETTINGS, STATE_READY } = __constants;
    const DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS = MODE_SETTINGS;
    const BuildProfile = { DEBUG: false };
    let DESKTOP_COMPAT_SHADOW_ENABLED = __initialFlag;
    ${classBody}
    return { Harness, setFlag(v) { DESKTOP_COMPAT_SHADOW_ENABLED = v; } };
  `);
  return factory(makeConnection(), core.coord, {
    DESKTOP_COMPAT_PUSH_METHODS: core.coord.DESKTOP_COMPAT_PUSH_METHODS,
    DESKTOP_COMPAT_MAX_PUSH_CHARS: core.coord.DESKTOP_COMPAT_MAX_PUSH_CHARS,
    DESKTOP_COMPAT_MAX_SCRIPT_RESULT_CHARS: core.coord.DESKTOP_COMPAT_MAX_SCRIPT_RESULT_CHARS,
    MODE_SETTINGS: 'settings',
    STATE_READY: 'ready'
  }, true);
}

function makeSurfaceHarness(harness) {
  harness.setFlag(true);
  const s = new harness.Harness();
  s.mode = 'settings';
  s.alive = true;
  s.readyDoc = true;
  s.controllerAttached = true;
  s.surfaceState = 'ready';
  s.origin = ORIGIN;
  s.compatShadowSurfaceId = SURFACE_ID;
  s.compatShadowGeneration = 1;
  s.compatShadowMirror = false;
  s.compatShadowTree = { v: 1, surfaceId: SURFACE_ID, seq: 1, generation: 1, status: 'ready', nodes: [{ id: 'n1' }] };
  s.compatSubscribed = false;
  s.compatSubscribeSurfaceId = '';
  s.compatSubscribeGeneration = 0;
  s.compatSubscribeToken = 0;
  s.compatInboundRejects = 0;
  s.compatMirrorActionCount = 0;
  s.revision = 1;
  s.documentEpoch = 1;
  s.pushes = [];
  s.fallbacks = [];
  s.jsCalls = [];
  s.jsResults = [];
  s.onCompatPush = function onCompatPush(raw) { this.pushes.push(raw); };
  s.onCompatShadowFallback = function onCompatShadowFallback(reason) { this.fallbacks.push(reason); };
  s.controller = {
    runJavaScript: (script) => {
      s.jsCalls.push(script);
      const next = s.jsResults.length > 0 ? s.jsResults.shift() : JSON.stringify({
        status: 'ready', reason: '', enabled: true, pushAvailable: true
      });
      if (next instanceof Error) { return Promise.reject(next); }
      return Promise.resolve(next);
    }
  };
  return s;
}

function tick() {
  return new Promise((resolveTick) => setTimeout(resolveTick, 0));
}

// ───────────────────────────── 轻量假 DOM（真实第三方设置页夹具） ─────────────────────────────

function createFakeEnv() {
  let rootRef = null;
  const pushedRaw = [];
  const pushed = [];
  const events = [];
  const rafQueue = new Map();
  const timerQueue = new Map();
  let nextId = 1;

  class FakeEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.bubbles = init.bubbles === true;
      this.cancelable = init.cancelable === true;
      this.defaultPrevented = false;
      this.target = null;
      this.currentTarget = null;
      this.inputType = init.inputType === undefined ? '' : init.inputType;
      this.data = init.data === undefined ? null : init.data;
    }
    preventDefault() { if (this.cancelable) { this.defaultPrevented = true; } }
    stopPropagation() {}
  }
  class FakeMouseEvent extends FakeEvent {}
  class FakeInputEvent extends FakeEvent {}
  class FakeMutationObserver {
    constructor(callback) { this.callback = callback; this.active = false; }
    observe(target, options) { this.target = target; this.options = options; this.active = true; }
    disconnect() { this.active = false; }
    takeRecords() { return []; }
  }

  class FakeElement {
    constructor(tag) {
      this.nodeType = 1;
      this.tagName = String(tag).toUpperCase();
      this.attrs = new Map();
      this.childNodes = [];
      this.parentElement = null;
      this.parentNode = null;
      this.ownerDocument = document;
      this.isConnected = true;
      this.style = {};
      this._listeners = new Map();
      this._value = '';
      this._checked = false;
      this.selectionStart = 0;
      this.selectionEnd = 0;
      const self = this;
      Object.defineProperty(this, 'children', {
        configurable: true,
        get() { return self.childNodes.filter((node) => node.nodeType === 1); }
      });
      Object.defineProperty(this, 'textContent', {
        configurable: true,
        get() { return self._textContent(); },
        set(value) { self.childNodes = [{ nodeType: 3, nodeValue: String(value), parentNode: self }]; }
      });
      Object.defineProperty(this, 'hidden', {
        configurable: true,
        get() { return self.attrs.has('hidden'); },
        set(value) { if (value) { self.attrs.set('hidden', ''); } else { self.attrs.delete('hidden'); } }
      });
      Object.defineProperty(this, 'disabled', {
        configurable: true,
        get() { return self.attrs.has('disabled'); },
        set(value) { if (value) { self.attrs.set('disabled', ''); } else { self.attrs.delete('disabled'); } }
      });
      Object.defineProperty(this, 'readOnly', {
        configurable: true,
        get() { return self.attrs.has('readonly'); },
        set(value) { if (value) { self.attrs.set('readonly', ''); } else { self.attrs.delete('readonly'); } }
      });
      Object.defineProperty(this, 'required', {
        configurable: true,
        get() { return self.attrs.has('required'); },
        set(value) { if (value) { self.attrs.set('required', ''); } else { self.attrs.delete('required'); } }
      });
      if (this.tagName === 'INPUT') {
        Object.defineProperty(this, 'checked', {
          configurable: true,
          get() { return self._checked; },
          set(value) { self._checked = value === true; }
        });
        Object.defineProperty(this, 'value', {
          configurable: true,
          enumerable: true,
          get() { return self._value; },
          set(value) { self._value = String(value); }
        });
      }
    }
    _textContent() {
      const parts = [];
      for (const node of this.childNodes) {
        if (node.nodeType === 3) { parts.push(node.nodeValue); }
        else if (node.nodeType === 1) { parts.push(node._textContent()); }
      }
      return parts.join('');
    }
    getAttribute(name) { return this.attrs.has(name) ? this.attrs.get(name) : null; }
    setAttribute(name, value) { this.attrs.set(name, String(value)); }
    removeAttribute(name) { this.attrs.delete(name); }
    hasAttribute(name) { return this.attrs.has(name); }
    appendChild(child) {
      if (child === null || child === undefined) { return child; }
      this.childNodes.push(child);
      if (child.nodeType === 1) {
        child.parentElement = this;
        child.parentNode = this;
        child.ownerDocument = this.ownerDocument;
      }
      return child;
    }
    removeChild(child) {
      const index = this.childNodes.indexOf(child);
      if (index >= 0) { this.childNodes.splice(index, 1); }
      if (child && child.nodeType === 1) { child.parentElement = null; child.parentNode = null; }
      return child;
    }
    contains(node) {
      let current = node;
      while (current !== null && current !== undefined) {
        if (current === this) { return true; }
        current = current.parentElement;
      }
      return false;
    }
    getBoundingClientRect() { return { x: 0, y: 0, width: 120, height: 24 }; }
    focus() { document.activeElement = this; }
    blur() { if (document.activeElement === this) { document.activeElement = null; } }
    setSelectionRange(start, end) { this.selectionStart = start; this.selectionEnd = end; }
    addEventListener(type, listener) {
      if (!this._listeners.has(type)) { this._listeners.set(type, []); }
      this._listeners.get(type).push(listener);
    }
    removeEventListener(type, listener) {
      const list = this._listeners.get(type);
      if (!list) { return; }
      const index = list.indexOf(listener);
      if (index >= 0) { list.splice(index, 1); }
    }
    dispatchEvent(event) {
      event.target = this;
      events.push(event.type);
      let current = this;
      while (current !== null && current !== undefined) {
        const list = current._listeners ? current._listeners.get(event.type) : null;
        if (list) { for (const listener of list.slice()) { listener.call(current, event); } }
        if (event.bubbles !== true) { break; }
        current = current.parentElement;
      }
      return !event.defaultPrevented;
    }
    click() {
      events.push('click');
      if (this._clickedCount !== undefined) { this._clickedCount += 1; }
      this.dispatchEvent(new FakeMouseEvent('click', { bubbles: true, cancelable: true }));
    }
  }

  const document = {
    documentElement: null,
    body: null,
    head: null,
    activeElement: null,
    defaultView: null,
    querySelector(selector) {
      if (selector === '[data-dshm-native-surface-root]') { return rootRef; }
      return null;
    },
    querySelectorAll() { return []; },
    getElementById(id) {
      const stack = [document.documentElement];
      while (stack.length > 0) {
        const node = stack.pop();
        if (!node || node.nodeType !== 1) { continue; }
        if (node.attrs.has('id') && node.attrs.get('id') === id) { return node; }
        for (const child of node.childNodes) { if (child.nodeType === 1) { stack.push(child); } }
      }
      return null;
    },
    createElement(tag) {
      const el = new FakeElement(tag);
      el.ownerDocument = document;
      return el;
    },
    addEventListener() {},
    removeEventListener() {}
  };
  document.documentElement = document.createElement('html');
  document.body = document.createElement('body');
  document.head = document.createElement('head');
  document.documentElement.appendChild(document.head);
  document.documentElement.appendChild(document.body);

  function raf(callback) {
    const id = nextId;
    nextId += 1;
    rafQueue.set(id, callback);
    return id;
  }
  function cancelRaf(id) { rafQueue.delete(id); }
  function setTimeoutFn(callback, ms) {
    const id = nextId;
    nextId += 1;
    timerQueue.set(id, { callback, ms });
    return id;
  }
  function clearTimeoutFn(id) { timerQueue.delete(id); }
  function getComputedStyle(el) {
    return {
      display: el && el.style && el.style.display ? el.style.display : 'block',
      visibility: el && el.style && el.style.visibility ? el.style.visibility : 'visible'
    };
  }

  const win = {
    document,
    location: { origin: ORIGIN },
    top: null,
    frameElement: null,
    Event: FakeEvent,
    InputEvent: FakeInputEvent,
    MouseEvent: FakeMouseEvent,
    MutationObserver: FakeMutationObserver,
    requestAnimationFrame: raf,
    cancelAnimationFrame: cancelRaf,
    setTimeout: setTimeoutFn,
    clearTimeout: clearTimeoutFn,
    getComputedStyle,
    console: { log() {}, error() {}, warn() {}, info() {}, debug() {} },
    __DSHM_NATIVE_PLUGIN_INPUT_OVERLAY__: {
      compatPush(text) {
        pushedRaw.push(String(text));
        pushed.push(JSON.parse(String(text)));
      }
    }
  };
  win.top = win;
  document.defaultView = win;

  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (value === false || value === undefined || value === null) { continue; }
      node.attrs.set(key, value === true ? '' : String(value));
    }
    for (const child of children) {
      if (typeof child === 'string') {
        node.childNodes.push({ nodeType: 3, nodeValue: child, parentNode: node });
      } else if (child !== null && child !== undefined) {
        node.appendChild(child);
      }
    }
    if (tag === 'button') {
      node._clickedCount = 0;
      node.addEventListener('click', () => { node._clickHandler = true; });
    }
    return node;
  }

  return {
    win,
    document,
    pushed,
    pushedRaw,
    rafQueue,
    timerQueue,
    el,
    setRoot(root) {
      if (!root.attrs.has('data-dshm-native-surface-root')) {
        root.attrs.set('data-dshm-native-surface-root', '');
      }
      document.body.appendChild(root);
      rootRef = root;
      return root;
    },
    runRaf() {
      const callbacks = [...rafQueue.values()];
      rafQueue.clear();
      for (const callback of callbacks) { callback(0); }
    },
    makeUi(moduleApi) {
      return moduleApi.createCompatUi({
        window: win,
        document,
        location: win.location,
        MutationObserver: FakeMutationObserver,
        requestAnimationFrame: raf,
        cancelAnimationFrame: cancelRaf,
        setTimeout: setTimeoutFn,
        clearTimeout: clearTimeoutFn,
        getComputedStyle
      });
    }
  };
}

function loadCompatModule(compatSrc) {
  const context = vm.createContext({});
  const api = vm.runInContext(compatSrc + '\n;__DSHM_COMPAT_UI_MODULE__', context, { timeout: 3000 });
  if (!api || api.version !== 1 || typeof api.createCompatUi !== 'function') {
    throw new Error('compat-ui module api missing');
  }
  return api;
}

/**
 * 真实第三方设置页 DOM 夹具（通用结构，不绑定任何插件名）：
 * 官方 slot 包装 div → 账号卡（徽章 span + dot、两个按钮）→ 额度卡（进度条 i + 按钮 + 两段 span）
 * → 模型卡（标签 span 列表）→ 页脚 text。对应真机可见复杂徽章 / 卡片 / 按钮页面。
 */
function buildThirdPartyAccountFixture(env) {
  const el = env.el;
  const badge = (text, extraClass) => el('span', { class: `tag ${extraClass || ''}` }, [
    el('span', { class: 'dot' }),
    text
  ]);
  const root = el('div', { 'data-dshm-native-surface-root': '' }, [
    el('div', { class: 'slot-wrapper' }, [
      el('div', { class: 'tp-root' }, [
        el('h2', { class: 'tp-title' }, ['Account']),
        el('p', { class: 'tp-sub' }, ['Third-party account settings']),
        el('section', { class: 'tp-card' }, [
          el('div', { class: 'tp-cardhead' }, [
            el('h3', {}, ['Account']),
            badge('Signed in', 'ok'),
            badge('Verified', 'ok')
          ]),
          el('div', { class: 'tp-actions' }, [
            el('button', { type: 'button' }, ['Switch credential']),
            el('button', { type: 'button' }, ['Sign out'])
          ]),
          el('div', { class: 'tp-muted' }, ['Last login 12/17 23:50'])
        ]),
        el('section', { class: 'tp-card' }, [
          el('div', { class: 'tp-cardhead' }, [
            el('h3', {}, ['Usage']),
            el('button', { type: 'button', id: 'btn-query' }, ['Query'])
          ]),
          el('div', { class: 'tp-windows' }, [
            el('div', { class: 'tp-window' }, [
              el('div', { class: 'tp-windowhead' }, [
                el('span', {}, ['Hourly']),
                el('span', {}, ['0 / 500,000,000'])
              ]),
              el('div', { class: 'tp-prog' }, [el('i', {})]),
              el('div', { class: 'tp-muted' }, ['Reset at 00:00'])
            ])
          ])
        ]),
        el('section', { class: 'tp-card' }, [
          el('div', { class: 'tp-cardhead' }, [
            el('h3', {}, ['Models']),
            el('span', {}, ['1 item'])
          ]),
          el('div', { class: 'tp-models' }, [
            el('div', { class: 'tp-model' }, [
              el('div', { class: 'tp-modelmain' }, [
                el('span', {}, ['model-id']),
                el('span', {}, ['family'])
              ]),
              el('div', { class: 'tp-modeltags' }, [
                el('span', {}, ['context 1M']),
                el('span', {}, ['output 128K']),
                el('span', {}, ['tools'])
              ])
            ])
          ])
        ]),
        el('div', { class: 'tp-foot' }, ['Local third-party settings'])
      ])
    ])
  ]);
  return env.setRoot(root);
}

// ───────────────────────────── 静态判官 ─────────────────────────────

function collectDiagLines(source) {
  const lines = source.split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].includes('compatShadowDiag')) {
      let chunk = lines[i];
      for (let j = 1; j <= 2 && i + j < lines.length; j++) { chunk += '\n' + lines[i + j]; }
      out.push(chunk);
    }
  }
  return out.join('\n');
}

function validateStatic(src) {
  const problems = [];
  const check = (cond, tag, msg) => { if (!cond) { problems.push(`${tag} ${msg}`); } };
  const { pane, surface, coordinator, mirror, protocol } = src;

  // FLAG：lead 决定 true；全仓仅一处定义。
  check(/export const DESKTOP_COMPAT_SHADOW_ENABLED: boolean = true;/.test(coordinator),
    '[FLAG]', 'DESKTOP_COMPAT_SHADOW_ENABLED 必须保持 true（R53-1 lead 决定）');
  const defCount = (coordinator.match(/export const DESKTOP_COMPAT_SHADOW_ENABLED\b/g) || []).length +
    (surface.match(/const DESKTOP_COMPAT_SHADOW_ENABLED\b/g) || []).length +
    (pane.match(/const DESKTOP_COMPAT_SHADOW_ENABLED\b/g) || []).length +
    (mirror.match(/const DESKTOP_COMPAT_SHADOW_ENABLED\b/g) || []).length;
  check(defCount === 1, '[FLAG]', `特征开关只能有一处定义，实际 ${defCount}`);

  // DIAG：tag + 关键阶段标记。
  const diagHilog = "hilog.info(0x0D5A, 'DshCompatShadow', '%{public}s', clipped);";
  check(surface.includes(diagHilog) && surface.includes('private compatShadowDiag('),
    '[DIAG]', 'surface 缺少 DshCompatShadow 诊断通道');
  check(pane.includes(diagHilog) && pane.includes('private compatShadowDiag('),
    '[DIAG]', 'pane 缺少 DshCompatShadow 诊断通道');
  const surfaceMarks = [
    'surface.subscribe.wait', 'surface.subscribe.run', 'surface.subscribe.meta',
    'surface.subscribe.bad-meta', 'surface.push type=', 'surface.push.reject', 'surface.push.drop',
    'surface.cover', 'surface.fallback', 'surface.action.result'
  ];
  for (const mark of surfaceMarks) {
    check(surface.includes(mark), '[DIAG]', `surface 诊断缺少阶段: ${mark}`);
  }
  const paneMarks = ['pane.sync', 'pane.arm', 'pane.disarm', 'pane.release', 'pane.outcome',
    'pane.fallback.request', 'pane.push.drop'];
  for (const mark of paneMarks) {
    check(pane.includes(mark), '[DIAG]', `pane 诊断缺少阶段: ${mark}`);
  }
  const syncMethod = extractMethod(pane, 'private syncCompatShadowRuntime(');
  check(syncMethod.includes('compatShadowDiagSync'), '[DIAG]', 'pane.sync 未接入 syncCompatShadowRuntime');
  for (const key of ['compat=', 'shortcuts=', 'hostUrl=', 'mounted=', 'prewarmSus=', 'active=',
    'pool=', 'dormant=', 'visible=', 'desired=', 'gen=']) {
    check(pane.includes(key), '[DIAG]', `pane.sync 诊断缺少信号: ${key}`);
  }
  const metaLine = surface.slice(surface.indexOf('surface.subscribe.meta'),
    surface.indexOf('surface.subscribe.meta') + 600);
  for (const key of ['status=', 'reason=', 'rev=', 'seq=', 'treeCount=', 'pushCount=']) {
    check(metaLine.includes(key), '[DIAG]', `subscribe.meta 诊断缺少字段: ${key}`);
  }
  const pushLine = surface.slice(surface.indexOf('surface.push type='),
    surface.indexOf('surface.push type=') + 500);
  for (const key of ['type=', 'status=', 'rev=', 'seq=', 'nodes=', 'reason=']) {
    check(pushLine.includes(key), '[DIAG]', `push 诊断缺少字段: ${key}`);
  }
  const coverMethod = extractMethod(surface, 'private compatShadowMirrorChanged(');
  check(coverMethod.includes('surface.cover') && coverMethod.includes('mirror=') &&
    coverMethod.includes('covering='), '[DIAG]', 'C 可见性切换诊断缺失');
  check(surface.includes("@Prop @Watch('compatShadowMirrorChanged') compatShadowMirror"),
    '[DIAG]', 'compatShadowMirror 未接入可见性切换 @Watch');
  const outcomeMethod = extractMethod(pane, 'private applyCompatShadowOutcome(');
  check(outcomeMethod.includes('pane.outcome') && outcomeMethod.includes('shouldMirror=') &&
    outcomeMethod.includes('diagnosticsLine()'), '[DIAG]',
  'pane.outcome 未输出 shouldMirror / 协调器首 unsupported 诊断');
  check(coordinator.includes('diagnosticsLine(): string') &&
    coordinator.includes('firstUnsupportedKind=') && coordinator.includes('firstUnsupportedReason=') &&
    coordinator.includes('firstUnsupportedParent=') && coordinator.includes('proto='),
  '[DIAG]', '协调器缺少有界诊断摘要（首 unsupported kind / 路径 / 协议码）');
  check(coordinator.includes('this.diagFirstKind = compatDiagClip') &&
    coordinator.includes('this.diagProtocol = compatDiagClip'),
  '[DIAG]', '协调器未记录首 unsupported 节点 / 协议失败原因');

  // PRIVACY：有界预算 + 限长 + 净化 + 诊断行不含文案 / 值 / 整树。
  for (const [name, text, maxLen] of [['surface', surface, 220], ['pane', pane, 240]]) {
    check(text.includes('compatDiagBudget') && text.includes('if (this.compatDiagBudget <= 0) { return; }'),
      '[PRIVACY]', `${name} 诊断缺少行预算守卫`);
    check(text.includes(`clipped.length < ${maxLen}`), '[PRIVACY]', `${name} 诊断缺少长度上限 ${maxLen}`);
    const diagArea = collectDiagLines(text);
    const forbidden = [/\.label\b/, /\.text\b/, /\.description\b/, /\bJSON\.stringify\b/,
      /getString\([^)]*'text'/, /getString\([^)]*'label'/, /getString\([^)]*'value'/];
    for (const pattern of forbidden) {
      check(!pattern.test(diagArea), '[PRIVACY]', `${name} 诊断区域引用了用户文案/整树: ${pattern}`);
    }
    check(!/label=\$\{|text=\$\{|value=\$\{/.test(diagArea), '[PRIVACY]',
      `${name} 诊断行拼接了文案字段`);
  }

  // FIX：ArkWeb 引号回执二次解码（订阅 meta / 动作结果 / 标记串）。
  const syncSurface = extractMethod(surface, 'private syncCompatShadowSubscription(');
  check(syncSurface.includes('const first: Object | undefined = parseJson(result);') &&
    syncSurface.includes('const marker: string = typeof first === \'string\' ? (first as string) : result;') &&
    syncSurface.includes('typeof first === \'string\' ? parseJson(first as string) : first'),
  '[FIX]', '订阅回执缺少双层解析 / 标记串归一（ArkWeb 引号包裹 JSON）');
  const actionMethod = extractMethod(surface, 'private compatMirrorAction(');
  check(actionMethod.includes('typeof first === \'string\' ? parseJson(first as string) : first'),
    '[FIX]', '动作回执缺少双层解析');
  check(coordinator.includes("nodeCount:typeof r.nodeCount===\"number\"?r.nodeCount:0") &&
    coordinator.includes("pushCount:typeof r.pushCount===\"number\"?r.pushCount:0"),
  '[FIX]', 'compatSubscribe 脚本未回传有界 nodeCount / pushCount');

  // SCOPE：通用（不按插件名分支）/ 单一 proxy / 不新增 WebView / 无定时器。
  const codeNoComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  for (const [name, text] of [['coordinator', coordinator], ['surface', surface], ['pane', pane]]) {
    check(!/deveco/i.test(codeNoComments(text)), '[SCOPE]', `${name} 不得按插件名 / 特定插件分支`);
  }
  const proxyTotal = surface.split('.javaScriptProxy(').length - 1 +
    pane.split('.javaScriptProxy(').length - 1 + mirror.split('.javaScriptProxy(').length - 1 +
    coordinator.split('.javaScriptProxy(').length - 1;
  check(proxyTotal === 1, '[SCOPE]', `javaScriptProxy 只允许一处，实际 ${proxyTotal}`);
  check(surface.split(' Web({').length - 1 === 1, '[SCOPE]', '常驻 C 只允许一份 WebView');
  check(!/setInterval|requestAnimationFrame|setImmediate/.test(coordinator), '[SCOPE]', '协调器不得引入定时器');
  check(!extractMethod(surface, 'private syncCompatShadowSubscription(').includes('setTimeout') &&
    !extractMethod(pane, 'private syncCompatShadowRuntime(').includes('setTimeout'),
  '[SCOPE]', '兼容影子订阅 / 同步不得引入定时器');

  return problems;
}

// ───────────────────────────── 动态夹具 ─────────────────────────────

async function runFixtures(src, problems) {
  const push = (tag, msg) => problems.push(`${tag} ${msg}`);
  const { coord, protocol } = loadCore(src.coordinator, src.protocol);
  if (coord.DESKTOP_COMPAT_SHADOW_ENABLED !== true) {
    push('[FLAG]', '加载后的 DESKTOP_COMPAT_SHADOW_ENABLED 必须为 true');
  }

  // 1) 真实第三方设置页夹具：hostcore 语义树 → 单一代理 push → ArkTS 协调器接管。
  let hostcoreMeta = null;
  let firstPushRaw = '';
  let hostcoreModule = null;
  {
    const api = loadCompatModule(src.compatUi);
    hostcoreModule = api;
    const env = createFakeEnv();
    buildThirdPartyAccountFixture(env);
    const ui = env.makeUi(api);
    const meta = ui.subscribe({ surfaceId: SURFACE_ID, generation: 1 });
    hostcoreMeta = meta;
    if (meta.status !== 'ready') {
      push('[FIXTURE]', `真实设置页夹具 hostcore 状态应为 ready，实际 ${meta.status}（reason=${meta.reason}）`);
    }
    if (!(meta.nodeCount >= 20 && meta.nodeCount <= 40)) {
      push('[FIXTURE]', `夹具节点数应在 20..40，实际 ${meta.nodeCount}`);
    }
    if (env.pushedRaw.length < 1) {
      push('[FIXTURE]', '夹具订阅后未通过单一代理 compatPush 推送树');
    } else {
      firstPushRaw = env.pushedRaw[0];
      const msg = env.pushed[0];
      if (msg.type !== 'tree' || msg.status !== 'ready' || msg.surfaceId !== SURFACE_ID ||
        msg.generation !== 1 || !(msg.rev >= 1) || !(msg.seq >= 1) ||
        !Array.isArray(msg.nodes) || msg.nodes.length !== meta.nodeCount) {
        push('[FIXTURE]', `推送信封不符（type=${msg.type} status=${msg.status} rev=${msg.rev} seq=${msg.seq} nodes=${msg.nodes && msg.nodes.length}）`);
      }
      const kinds = new Set(msg.nodes.map((n) => n.kind));
      for (const need of ['heading', 'section', 'text', 'button']) {
        if (!kinds.has(need)) { push('[FIXTURE]', `夹具语义树缺少 kind=${need}`); }
      }
      if (kinds.has('unsupported')) { push('[FIXTURE]', '夹具语义树含 unsupported 节点'); }
      if (msg.nodes[0].kind !== 'heading') {
        push('[FIXTURE]', `首节点应为 heading，实际 ${msg.nodes[0].kind}`);
      }
      const sections = msg.nodes.filter((n) => n.kind === 'section').length;
      const buttons = msg.nodes.filter((n) => n.kind === 'button').length;
      if (sections !== 3 || buttons !== 3) {
        push('[FIXTURE]', `夹具应映射 3 张卡片 / 3 个按钮（实际 section=${sections} button=${buttons}）`);
      }

      // ArkTS 协调器：arm → acceptPush → shouldMirror=true。
      const C = coord.DesktopCompatRuntimeCoordinator;
      const co = new C();
      const gen = co.armNextGeneration(SURFACE_ID);
      if (gen !== 1) { push('[FIXTURE]', `首世代应为 1，实际 ${gen}`); }
      const out = co.acceptPush(firstPushRaw);
      if (!out.ok || !out.mirrored || out.tree.status !== 'ready' || out.tree.nodes.length !== meta.nodeCount) {
        push('[FIXTURE]', `协调器未接管真实夹具（ok=${out.ok} mirrored=${out.mirrored} status=${out.tree.status} code=${out.code} nodes=${out.tree.nodes.length}）`);
      }
      if (out.tree.nodes[0].kind !== 'heading') {
        push('[FIXTURE]', '映射后首节点 kind 应为 heading');
      }
      const unsupportedNodes = out.tree.nodes.filter((n) => n.kind === 'unsupported').length;
      if (unsupportedNodes !== 0) { push('[FIXTURE]', `映射后出现 unsupported 节点 ${unsupportedNodes}`); }
      const diag = co.diagnosticsLine();
      if (!diag.includes('firstUnsupportedKind=-') || !diag.includes('proto=ok')) {
        push('[FIXTURE]', `协调器诊断摘要异常: ${diag}`);
      }

      // 按钮动作：hostcore dispatchAction（click）被接受并触达真实按钮元素。
      const queryNode = msg.nodes.find((n) => n.kind === 'button' && (n.label === 'Query' || n.text === 'Query'));
      if (!queryNode) {
        push('[FIXTURE]', '夹具未映射出 Query 按钮');
      } else {
        const act = ui.dispatch({ nodeId: queryNode.id, type: 'click', seq: 1 });
        if (!act || act.accepted !== true) {
          push('[FIXTURE]', `按钮 click 动作未被接受（accepted=${act && act.accepted} reason=${act && act.reason}）`);
        }
        const queryEl = env.document.getElementById('btn-query');
        if (!queryEl || !(queryEl._clickedCount >= 1 || queryEl._clickHandler === true)) {
          push('[FIXTURE]', '按钮 click 未触达页面元素');
        }
      }
    }
  }

  // 2) FALLBACK：不支持节点（checkbox → ArkTS 不支持）与超限 unknown 比例 → 整面回退。
  {
    if (hostcoreMeta && hostcoreMeta.status === 'ready') {
      const C = coord.DesktopCompatRuntimeCoordinator;
      const co = new C();
      const gen = co.armNextGeneration(SURFACE_ID);
      const out = co.acceptPush(JSON.stringify({
        v: 1, type: 'tree', surfaceId: SURFACE_ID, generation: gen, rev: 1, seq: 1, status: 'ready',
        nodes: [
          { id: 'head1', parentId: '', kind: 'heading', text: 'Account' },
          { id: 'box1', parentId: '', kind: 'checkbox', label: 'Accept' }
        ]
      }));
      if (out.mirrored !== false || out.tree.status !== 'unsupported') {
        push('[FALLBACK]', `checkbox 节点应整面回退（mirrored=${out.mirrored} status=${out.tree.status}）`);
      }
      const diag = co.diagnosticsLine();
      if (!diag.includes('firstUnsupportedKind=checkbox')) {
        push('[FALLBACK]', `首 unsupported kind 诊断应捕获 checkbox（got ${diag}）`);
      }
    }
    // 大量 custom element → hostcore 自身判定 unsupported。
    const api = hostcoreModule || loadCompatModule(src.compatUi);
    const env = createFakeEnv();
    const root = env.el('div', { 'data-dshm-native-surface-root': '' }, [
      env.el('x-widget-one', {}, ['a']),
      env.el('x-widget-two', {}, ['b']),
      env.el('x-widget-three', {}, ['c']),
      env.el('p', {}, ['text'])
    ]);
    env.setRoot(root);
    const ui = env.makeUi(api);
    const meta = ui.subscribe({ surfaceId: SURFACE_ID, generation: 1 });
    if (meta.status !== 'unsupported') {
      push('[FALLBACK]', `未知节点比例超限应 unsupported（got ${meta.status}）`);
    } else {
      const C = coord.DesktopCompatRuntimeCoordinator;
      const co = new C();
      co.armNextGeneration(SURFACE_ID);
      const out = co.acceptSurfaceFallback(`subscribe:${meta.status}:${meta.reason || ''}`);
      if (out.mirrored !== false || out.tree.status !== 'unsupported') {
        push('[FALLBACK]', '协调器 acceptSurfaceFallback 未整面回退');
      }
      try { ui.unsubscribe(); } catch (_) { /* ignore */ }
    }
  }

  // 3) FIX：ArkWeb runJavaScript 回执再包一层引号时的解析（真实源码 surface 方法体）。
  const harness = loadSurfaceHarness(src.surface, src.coordinator, src.protocol);
  {
    if (!hostcoreMeta) {
      push('[FIX]', '缺少 hostcore meta，无法验证引号回执');
    } else {
      const metaJson = JSON.stringify({
        status: hostcoreMeta.status, reason: hostcoreMeta.reason || '', enabled: true,
        pushAvailable: true, rev: hostcoreMeta.rev, seq: hostcoreMeta.seq,
        nodeCount: hostcoreMeta.nodeCount, pushCount: hostcoreMeta.pushCount
      });
      const cases = [
        ['quoted-ready', JSON.stringify(metaJson), null],
        ['raw-ready', metaJson, null],
        ['quoted-no-api', JSON.stringify('no-api'), 'subscribe-no-api'],
        ['quoted-error', JSON.stringify('error'), 'subscribe-error'],
        ['bad-meta', 'not-json', 'subscribe-bad-meta'],
        ['unsupported-meta', JSON.stringify(JSON.stringify({ status: 'unsupported', reason: 'ratio' })),
          'subscribe:unsupported:ratio']
      ];
      for (const [name, result, expectedFallback] of cases) {
        const s = makeSurfaceHarness(harness);
        s.jsResults.push(result);
        s.syncCompatShadowSubscription();
        await tick();
        await tick();
        if (expectedFallback === null) {
          if (s.fallbacks.length !== 0 || s.compatSubscribed !== true) {
            push('[FIX]', `${name} 不应回退（fallbacks=${s.fallbacks.join(',')} sub=${s.compatSubscribed}）`);
          }
        } else if (!s.fallbacks.includes(expectedFallback)) {
          push('[FIX]', `${name} 应回退 ${expectedFallback}（got ${JSON.stringify(s.fallbacks)}）`);
        }
      }
    }
  }
  // 4) 真实订阅脚本回执（vm 执行 coordinator 注入脚本）→ 引号包裹 → surface 仍 applied。
  {
    const env = createFakeEnv();
    buildThirdPartyAccountFixture(env);
    const api = hostcoreModule || loadCompatModule(src.compatUi);
    const ui = env.makeUi(api);
    const pageApi = {
      mode: 'settings',
      compatSubscribe: (req) => {
        const m = ui.subscribe(req);
        return Object.assign({}, m, { pushAvailable: true });
      },
      compatUnsubscribe: () => ui.unsubscribe()
    };
    const script = coord.desktopCompatSubscribeScript(ORIGIN, SURFACE_ID, 1);
    const sandbox = { window: { location: { origin: ORIGIN } } };
    sandbox.__DSHM_NATIVE_PLUGIN_SURFACE__ = pageApi;
    const rawResult = vm.runInNewContext(script, sandbox);
    const parsed = JSON.parse(rawResult);
    if (parsed.status !== 'ready' || !(parsed.nodeCount >= 20)) {
      push('[FIXTURE]', `注入订阅脚本回执异常（status=${parsed.status} nodeCount=${parsed.nodeCount}）`);
    }
    const s = makeSurfaceHarness(harness);
    s.jsResults.push(JSON.stringify(rawResult));
    s.syncCompatShadowSubscription();
    await tick();
    await tick();
    if (s.fallbacks.length !== 0 || s.compatSubscribed !== true) {
      push('[FIX]', `注入订阅脚本引号回执未通过 surface 解析（fallbacks=${s.fallbacks.join(',')}）`);
    }
    // 推送进入 surface → 转发宿主协调器 raw 不变。
    if (env.pushedRaw.length > 0) {
      const before = s.pushes.length;
      s.compatPushFromProxy(env.pushedRaw[0]);
      if (s.pushes.length !== before + 1) {
        push('[FIX]', 'surface compatPushFromProxy 未转发合法推送');
      }
    } else {
      push('[FIXTURE]', '注入订阅流程未触发 compatPush');
    }
  }
}

async function validate(src) {
  const problems = validateStatic(src);
  try {
    await runFixtures(src, problems);
  } catch (err) {
    problems.push(`[RUNTIME] 夹具异常: ${err && err.stack ? err.stack : String(err)}`);
  }
  return problems;
}

// ───────────────────────────── 自检：变异必红 ─────────────────────────────

const SELF_TEST_ARMS = [
  ['flag-reverted-false', '[FLAG]', (s) => {
    s.coordinator = s.coordinator.replace('export const DESKTOP_COMPAT_SHADOW_ENABLED: boolean = true;',
      'export const DESKTOP_COMPAT_SHADOW_ENABLED: boolean = false;');
  }],
  ['diag-tag-dropped', '[DIAG]', (s) => {
    s.surface = s.surface.split("hilog.info(0x0D5A, 'DshCompatShadow', '%{public}s', clipped);")
      .join("hilog.info(0x0D5A, 'OtherTag', '%{public}s', clipped);");
    s.pane = s.pane.split("hilog.info(0x0D5A, 'DshCompatShadow', '%{public}s', clipped);")
      .join("hilog.info(0x0D5A, 'OtherTag', '%{public}s', clipped);");
  }],
  ['pane-outcome-diag-dropped', '[DIAG]', (s) => {
    s.pane = s.pane.replace('pane.outcome shouldMirror=', 'pane.result mirrored=');
  }],
  ['cover-diag-dropped', '[DIAG]', (s) => {
    s.surface = s.surface.replace('surface.cover mirror=', 'surface.vis mirror=');
  }],
  ['unsupported-diag-dropped', '[DIAG]', (s) => {
    s.coordinator = s.coordinator.replace('firstUnsupportedKind=', 'firstBad=');
  }],
  ['diag-budget-dropped', '[PRIVACY]', (s) => {
    s.surface = s.surface.replace('if (this.compatDiagBudget <= 0) { return; }', 'if (false) { return; }');
  }],
  ['diag-leaks-label', '[PRIVACY]', (s) => {
    s.surface = s.surface.replace('nodes=${nodeCount} reason=${why}', 'nodes=${nodeCount} label=${body.label} reason=${why}');
  }],
  ['quote-unwrap-dropped', '[FIX]', (s) => {
    s.surface = s.surface.replace(
      'const parsed: Object | undefined = typeof first === \'string\' ? parseJson(first as string) : first;',
      'const parsed: Object | undefined = first;');
  }],
  ['marker-normalize-dropped', '[FIX]', (s) => {
    s.surface = s.surface.replace(
      'const marker: string = typeof first === \'string\' ? (first as string) : result;',
      'const marker: string = result;');
  }],
  ['fixture-mapping-broken', '[FIXTURE]', (s) => {
    s.coordinator = s.coordinator.replace("  'section', 'section',\n", "  'section', 'bogus',\n");
  }],
  ['fallback-disabled', '[FALLBACK]', (s) => {
    s.coordinator = s.coordinator.replace('return this.fallback(`surface:${reason}`);',
      'return this.outcome(false, \'inactive\', false);');
  }],
  ['plugin-name-branch', '[SCOPE]', (s) => {
    s.coordinator = s.coordinator.replace('export function desktopCompatShadowArmed(',
      "function __devecoBranch() { return 'deveco'; }\nexport function desktopCompatShadowArmed(");
  }]
];

async function main() {
  const selfTest = process.argv.includes('--self-test');
  const sources = loadSources();
  const problems = await validate(sources);

  if (!selfTest) {
    if (problems.length > 0) {
      console.error(`✗ check-compat-shadow-debug-r53 FAIL（${problems.length} 项）`);
      for (const p of problems) { console.error(`  ${p}`); }
      process.exit(1);
    }
    console.log('PASS check-compat-shadow-debug-r53（T4 真实启用诊断 + ArkWeb 引号回执二次解码修复 +' +
      ' 真实第三方设置页夹具 hostcore→proxy→协调器接管 + 整面回退 + 有界隐私诊断；flag=true）');
    return;
  }

  if (problems.length > 0) {
    console.error('✗ 自检基线未通过：');
    for (const p of problems) { console.error(`  ${p}`); }
    process.exit(1);
  }
  let failed = 0;
  for (const [name, expectedTag, mutate] of SELF_TEST_ARMS) {
    const mutated = {};
    for (const key of Object.keys(sources)) { mutated[key] = sources[key]; }
    mutate(mutated);
    let out;
    try {
      out = await validate(mutated);
    } catch (err) {
      out = [`[RUNTIME] harness throw: ${err && err.message ? err.message : String(err)}`];
    }
    const hit = out.some((p) => p.startsWith(expectedTag));
    if (!hit) {
      failed += 1;
      console.error(`✗ 自检变异未命中 ${expectedTag}: ${name}（actual=${out.slice(0, 3).join(' | ') || 'clean'}）`);
    }
  }
  if (failed > 0) {
    console.error(`✗ self-test 失败 ${failed}/${SELF_TEST_ARMS.length}`);
    process.exit(1);
  }
  console.log(`PASS check-compat-shadow-debug-r53 --self-test（${SELF_TEST_ARMS.length} 个变异全部命中预期失败标签）`);
}

main().catch((err) => {
  console.error(`✗ check-compat-shadow-debug-r53 异常: ${err && err.stack ? err.stack : String(err)}`);
  process.exit(1);
});