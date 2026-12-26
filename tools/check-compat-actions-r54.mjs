#!/usr/bin/env node
/**
 * R54-1 门禁：CompatUI 原生镜像动作回发 / 受控输入 / 滚动 / 回退 / 有界动作诊断。
 *
 * 覆盖：
 *   MAPPING   ArkTS typed action（含 R54 focus/blur/commit/composing 标志）→ hostcore wire 字段白名单；
 *             edit→input / edit(focus-only)→focus / edit(blur-only)→blur，非法值/节点/表面一律拒绝；
 *             hostcore dispatchAction 真实 click→React 风格状态更新→DOM patch 推送；
 *   INPUT     TextInput/Textarea 本地草稿不逐键回发，提交/失焦发 commit/blur，清空/输入法组合/焦点不丢；
 *             hostcore input 原生 setter + InputEvent + 焦点/选区/IME/失焦事件；
 *   RECEIPT   ArkWeb 双层引号 JSON 回执解析 + 标记串 + 协议异常触发回退；
 *   SCROLL    镜像为原生 Scroll+稳定键 ForEach，外层命中默认且隐藏 C 命中为 None（触摸不穿透）；
 *   FALLBACK  openOriginal / 协议异常 / 传输异常 / unsupported 时 C 恢复可见可点可读；
 *   PRIVACY   有界动作诊断只输出 type/node/seq/phase/accepted/reason 枚举，不含值/文案/秘密。
 *
 * 用法：
 *   node tools/check-compat-actions-r54.mjs
 *   node tools/check-compat-actions-r54.mjs --self-test
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { checkCompatFieldStates } from './lib/qa-compat-field-states.mjs';
import { checkChoiceMenuWidth } from './lib/qa-choice-menu-width.mjs';
import { checkCompatDeferred } from './lib/qa-compat-deferred.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  options: 'entry/src/main/ets/desktop/DesktopMenuOptions.ets',
  coordinator: 'entry/src/main/ets/desktop/DesktopCompatRuntimeCoordinator.ets',
  surface: 'entry/src/main/ets/desktop/DesktopNativePluginSurface.ets',
  mirror: 'entry/src/main/ets/desktop/CompatMirrorSurface.ets',
  view: 'entry/src/main/ets/desktop/CompatNodeView.ets',
  focus: 'entry/src/main/ets/desktop/DesktopFocus.ets',
  protocol: 'entry/src/main/ets/desktop/CompatUiProtocol.ets',
  compatUi: 'hostcore/plugins/dshm-native-plugin-surface/lib/compat-ui.js',
  client: 'hostcore/plugins/dshm-native-plugin-surface/lib/client.js'
};
const ORIGIN = 'https://example.test';
const SURFACE_ID = 'compat:dev';
const BEGIN_MARKER = '/* ==== DSHM COMPAT UI BEGIN (byte-identical to ./compat-ui.js; embedded verbatim for single-file module loader) ==== */';
const END_MARKER = '/* ==== DSHM COMPAT UI END ==== */';

function loadSources() {
  const out = {};
  for (const key of Object.keys(FILES)) {
    out[key] = readFileSync(resolve(ROOT, FILES[key]), 'utf8').replace(/\r\n/g, '\n');
  }
  return out;
}

// ───────────────────────────── 源码切片 / TS 转译 ─────────────────────────────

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

/** Replay every content builder of the custom-label ArkUI button (ButtonContent and any outline builder). */
function replayButtonContent(source) {
  const marker = 'Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {';
  let out = '';
  let cursor = 0;
  let start;
  while ((start = source.indexOf(marker, cursor)) >= 0) {
    const bodyStart = start + marker.length - 1;
    const bodyEnd = matchBrace(source, bodyStart);
    assert.ok(bodyEnd > bodyStart, 'Button child builder is unclosed');
    out += source.slice(cursor, bodyStart - 2) + ', () => ' +
      source.slice(bodyStart, bodyEnd + 1) + ')';
    cursor = bodyEnd + 1;
  }
  return out + source.slice(cursor);
}

/** Replay the disclosure header Row builder inside ButtonFace. */
function replayRowFace(source) {
  const marker = 'Row({ space: 16 }) {';
  const start = source.indexOf(marker);
  if (start < 0) { return source; }
  const open = start + marker.length - 1;
  const close = matchBrace(source, open);
  if (close < 0) { return source; }
  return source.slice(0, open - 2) + ', () => ' + source.slice(open, close + 1) + ')' + source.slice(close + 1);
}

/** Replay the R271 ButtonOutlineStroke wrapper Row() builder (options omitted). */
function replayOutlineStroke(source) {
  const marker = 'Row() {';
  let out = '';
  let cursor = 0;
  let start;
  while ((start = source.indexOf(marker, cursor)) >= 0) {
    const open = start + marker.length - 1;
    const close = matchBrace(source, open);
    if (close < 0) { return source; }
    out += source.slice(cursor, start) + 'Row({}, () => ' + source.slice(open, close + 1) + ')';
    cursor = close + 1;
  }
  return out + source.slice(cursor);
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

function sliceBetween(src, startMarker, endMarker) {
  const a = src.indexOf(startMarker);
  if (a < 0) { return ''; }
  const b = src.indexOf(endMarker, a + startMarker.length);
  if (b < 0) { return ''; }
  return src.slice(a, b + endMarker.length);
}

function mutateMethodBody(src, name, mutate) {
  const header = new RegExp('^[ \\t]*(?:private[ \\t]+)?' + name + '\\([^)]*\\)[^\\n{]*\\{', 'm');
  const match = header.exec(src);
  if (!match) { return src; }
  const open = src.indexOf('{', match.index + match[0].length - 1);
  const close = matchBrace(src, open);
  if (open < 0 || close < 0) { return src; }
  return src.slice(0, open + 1) + mutate(src.slice(open + 1, close)) + src.slice(close);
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

function tick() {
  return new Promise((resolveTick) => setTimeout(resolveTick, 0));
}

// ───────────────────────────── 协调器 / 协议运行时装载 ─────────────────────────────

function makeConnection() {
  const conn = {};
  conn.isRecord = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  conn.parseJson = (s) => {
    if (typeof s !== 'string' || s.length === 0) { return undefined; }
    try {
      const v = JSON.parse(s);
      return v === null || v === undefined ? undefined : v;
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
  'compatApplyPatch', 'compatFallbackTree', 'compatIdleTree', 'compatMakeAction', 'compatParseAction',
  'compatParsePatch', 'compatParseTree', 'compatControlOf', 'compatControlIsField', 'CompatControl',
  'compatRowKey', 'compatSanitizeVisual', 'compatSameVisual', 'compatDefaultAction', 'compatNodeHasState'];
const COORD_NAMES = ['DESKTOP_COMPAT_SHADOW_ENABLED', 'DESKTOP_COMPAT_PUSH_METHODS',
  'DESKTOP_COMPAT_PROXY_GLOBAL', 'DESKTOP_COMPAT_MAX_PUSH_CHARS', 'DESKTOP_COMPAT_MAX_SURFACE_ID_CHARS',
  'DESKTOP_COMPAT_MAX_SCRIPT_RESULT_CHARS', 'desktopCompatShadowArmed', 'desktopCompatSurfaceIdFor',
  'desktopCompatEnvelopeCheck', 'desktopCompatWireAction', 'desktopCompatUnsubscribeScript',
  'desktopCompatSubscribeScript', 'desktopCompatTreeScript', 'desktopCompatStateScript',
  'desktopCompatActionScript', 'DesktopCompatRuntimeCoordinator'];

function exportedRuntimeNames(src, base) {
  const names = base.slice();
  for (const m of src.matchAll(/^export\s+(?:function|const|class)\s+([A-Za-z_$][\w$]*)/gm)) {
    if (names.indexOf(m[1]) < 0) { names.push(m[1]); }
  }
  return names;
}

function loadCore(coordSrc, protocolSrc) {
  const conn = makeConnection();
  const protocolJs = sanitizeTs(protocolSrc);
  const protoNames = exportedRuntimeNames(protocolSrc, PROTO_NAMES);
  const protocol = new Function(...CONN_NAMES,
    `${protocolJs}\nreturn { ${protoNames.join(', ')} };`)(...CONN_NAMES.map((n) => conn[n]));
  const coordJs = sanitizeTs(coordSrc);
  const coordNames = exportedRuntimeNames(coordSrc, COORD_NAMES);
  const coord = new Function(...CONN_NAMES, ...protoNames,
    `${coordJs}\nreturn { ${coordNames.join(', ')} };`)(...CONN_NAMES.map((n) => conn[n]),
    ...protoNames.map((n) => protocol[n]));
  return { protocol, coord };
}

function loadCompatModule(compatSrc) {
  const context = vm.createContext({});
  const api = vm.runInContext(compatSrc + '\n;__DSHM_COMPAT_UI_MODULE__', context, { timeout: 3000 });
  if (!api || api.version !== 1 || typeof api.createCompatUi !== 'function') {
    throw new Error('compat-ui module api missing');
  }
  return api;
}

// ───────────────────────────── 轻量假 DOM（支持按钮 click→状态更新 + 受控 input） ─────────────────────────────

function createFakeEnv() {
  let rootRef = null;
  const pushedRaw = [];
  const pushed = [];
  const events = [];
  const rafQueue = new Map();
  const timerQueue = new Map();
  const observers = [];
  const counters = { focus: 0, blur: 0 };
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
      this.isInputEvent = false;
    }
    preventDefault() { if (this.cancelable) { this.defaultPrevented = true; } }
    stopPropagation() {}
  }
  class FakeMouseEvent extends FakeEvent {}
  class FakeInputEvent extends FakeEvent {
    constructor(type, init = {}) {
      super(type, init);
      this.isInputEvent = true;
    }
  }
  class FakeMutationObserver {
    constructor(callback) { this.callback = callback; this.active = false; observers.push(this); }
    observe(target, options) { this.target = target; this.options = options; this.active = true; }
    disconnect() { this.active = false; }
    takeRecords() { return []; }
  }
  function FakeHTMLInputElement() {}
  function FakeHTMLTextAreaElement() {}
  for (const Ctor of [FakeHTMLInputElement, FakeHTMLTextAreaElement]) {
    Object.defineProperty(Ctor.prototype, 'value', {
      configurable: true,
      get() { return this._value === undefined ? '' : this._value; },
      set(v) {
        this._value = String(v);
        this._nativeValueSets = (this._nativeValueSets || 0) + 1;
      }
    });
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
        set(value) {
          self.childNodes = [{ nodeType: 3, nodeValue: String(value), parentNode: self }];
        }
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
      if (this.tagName === 'INPUT' || this.tagName === 'TEXTAREA') {
        Object.defineProperty(this, 'value', {
          configurable: true,
          enumerable: true,
          get() { return self._value; },
          set(value) { self._value = String(value); }
        });
      }
      if (this.tagName === 'INPUT') {
        Object.defineProperty(this, 'checked', {
          configurable: true,
          get() { return self._checked; },
          set(value) { self._checked = value === true; }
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
    focus() {
      if (document.activeElement === this) { return; }
      document.activeElement = this;
      counters.focus += 1;
      this.dispatchEvent(new FakeEvent('focus', { bubbles: false }));
    }
    blur() {
      if (document.activeElement !== this) { return; }
      document.activeElement = null;
      counters.blur += 1;
      this.dispatchEvent(new FakeEvent('blur', { bubbles: false }));
    }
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
      events.push(event);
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
      const tag = this.tagName;
      const type = (this.getAttribute('type') || '').toLowerCase();
      if (tag === 'INPUT' && type === 'checkbox' && !this.disabled) {
        this._checked = !this._checked;
        this.dispatchEvent(new FakeInputEvent('input', { bubbles: true }));
        this.dispatchEvent(new FakeEvent('change', { bubbles: true }));
      }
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
    HTMLInputElement: FakeHTMLInputElement,
    HTMLTextAreaElement: FakeHTMLTextAreaElement,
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
    return node;
  }

  return {
    win,
    document,
    pushed,
    pushedRaw,
    events,
    counters,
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
    fireMutation() {
      for (const observer of observers) {
        if (observer.active) { observer.callback([{ type: 'characterData' }], observer); }
      }
    },
    makeUi(moduleApi, extra) {
      const deps = {
        window: win,
        document,
        location: win.location,
        MutationObserver: FakeMutationObserver,
        requestAnimationFrame: raf,
        cancelAnimationFrame: cancelRaf,
        setTimeout: setTimeoutFn,
        clearTimeout: clearTimeoutFn,
        getComputedStyle
      };
      return moduleApi.createCompatUi(Object.assign(deps, extra || {}));
    }
  };
}

function latestTreeNodes(pushed) {
  const map = new Map();
  for (const msg of pushed) {
    if (!msg || typeof msg !== 'object') { continue; }
    if (msg.type === 'tree' && Array.isArray(msg.nodes)) {
      map.clear();
      for (const node of msg.nodes) { map.set(node.id, node); }
    } else if (msg.type === 'patch') {
      if (Array.isArray(msg.upserts)) { for (const node of msg.upserts) { map.set(node.id, node); } }
      if (Array.isArray(msg.removedIds)) { for (const id of msg.removedIds) { map.delete(id); } }
    }
  }
  return map;
}

async function flushEnv(env) {
  await tick();
  env.runRaf();
  await tick();
}

// ───────────────────────────── 静态判官 ─────────────────────────────

function collectDiagLines(source) {
  const lines = source.split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].includes('compatShadowDiag') || lines[i].includes('compatActionDiag')) {
      let chunk = lines[i];
      for (let j = 1; j <= 2 && i + j < lines.length; j++) { chunk += '\n' + lines[i + j]; }
      out.push(chunk);
    }
  }
  return out.join('\n');
}

function extractEmbedded(client) {
  const begin = client.indexOf(BEGIN_MARKER);
  const end = client.indexOf(END_MARKER);
  if (begin < 0 || end < 0 || end <= begin) { return null; }
  return client.slice(begin + BEGIN_MARKER.length, end).trim();
}

function validateStatic(src, problems) {
  const check = (cond, tag, msg) => { if (!cond) { problems.push(`${tag} ${msg}`); } };
  const { surface, mirror, view, coordinator, compatUi, client } = src;

  // ── SCROLL：原生 Scroll + 稳定键 ForEach + 默认命中（不穿透到隐藏 C） ──
  const mirrorBuild = sliceBetween(mirror, 'build() {', '\n  @Builder\n  private LoadingState()');
  check(mirror.includes('Scroll() {') && mirror.includes('Column() {'),
    '[SCROLL]', '镜像 ready 分支必须使用原生 Scroll + Column');
  check(mirror.includes('ForEach(this.slots, (slot: CompatNodeSlot): void => {') &&
    mirror.includes('(slot: CompatNodeSlot): string => slot.key)'),
  '[SCROLL]', '镜像必须用稳定 slot.key 的 ForEach（刷新保持滚动与焦点）');
  for (const anchor of ['.width(\'100%\')', '.height(\'100%\')', '.scrollBar(BarState.Auto)',
    '.edgeEffect(EdgeEffect.None)', '.hitTestBehavior(HitTestMode.Default)']) {
    check(mirrorBuild.includes(anchor), '[SCROLL]', `镜像 Scroll 缺滚动/命中锚点 ${anchor}`);
  }
  check(!/ScrollDirection\.None/.test(mirror), '[SCROLL]', '镜像 Scroll 不得禁用滚动方向');
  check(surface.includes('if (this.compatShadowCovering?.() === true) { return HitTestMode.None; }'),
    '[SCROLL]', 'C 覆盖期必须 hitTest None，触摸不能穿透隐藏 WebView');
  check(surface.includes('if (this.compatShadowCovering()) {\n          Stack() {\n            CompatMirrorSurface({'),
    '[SCROLL]', '镜像必须挂在 surface 同一 Stack 内由 covering 守卫显示');

  // ── INPUT：本地草稿 + 提交/失焦发送 + 不逐键风暴 + 焦点/清空不丢 ──
  const textInputCtl = sliceBetween(view, 'private TextInputControl() {', '\n  @Builder\n  private TextareaControl()');
  const textareaCtl = sliceBetween(view, 'private TextareaControl() {', '\n  @Builder\n  private SliderControl()');
  const stacked = sliceBetween(view, 'private StackedField()', 'private FieldContent()');
  const selectCtl = sliceBetween(view, 'private SelectControl() {', 'private TextInputControl() {');
  for (const field of [textInputCtl, textareaCtl, selectCtl]) {
    const fill = field === selectCtl ?
      field.includes(".backgroundColor(this.controlFill('select'))") :
      field.replace(/\s+/g, ' ').includes(
        ".backgroundColor(this.slot.visual?.neutralTint === true ? $r('app.color.desktop_plugin_neutral_fill') : $r('app.color.desktop_surface_layer3'))");
    check(fill &&
      field.includes(".fontColor(this.slot.disabled ? $r('sys.color.font_tertiary') : $r('sys.color.font_primary'))"),
    '[FIELDS]', '插件字段底色或禁用文字色偏离 WebUI');
  }
  for (const [control, method] of [['select', 'SelectControl'], ['button', 'ButtonContent'],
    ['link', 'LinkContent'], ['retry', 'ErrorContent'], ['openOriginal', 'ErrorContent']]) {
    const body = sliceBetween(view, 'private ' + method + '() {', '\n  }');
    check(body.includes(".backgroundColor(this.controlFill('" + control + "'))") &&
      body.includes(control === 'select' ?
        "this.hoverControl('select', inside && this.slot.options.length > 0)" :
        "this.hoverControl('" + control + "', inside)") &&
      body.includes('.stateEffect(false).hoverEffect(HoverEffect.None)') &&
      (control !== 'link' || body.includes('this.onLinkTouch(event.type)')),
    '[POINTER]', control + ' 缺交互状态绑定');
  }
  check(selectCtl.includes(".width(this.slot.visual?.stack === true ? '100%' : '50%')") &&
    selectCtl.lastIndexOf('.borderRadius(this.visualRadius(Radius.M))') > selectCtl.indexOf('.systemMaterial('),
    '[FIELDS]', '选择框须约束内容宽度并保留圆角');
  check(selectCtl.includes('Row({ space: Sp.M })') && selectCtl.includes('.width(14).height(14)') &&
    selectCtl.includes(".colorFilter($r('sys.color.font_tertiary'))") && !selectCtl.includes('textValue.length'),
  '[FIELDS]', '选择器间距、箭头或空值选项色阶偏离 WebUI');
  check(view.includes('TextInput({ text: this.displayText()') && view.includes('TextArea({ text: this.displayText()'),
    '[INPUT]', 'TextInput/Textarea 必须绑定 displayText()（等待树回执期间保持草稿）');
  check(textInputCtl.includes('.type(this.slot.secret ? InputType.Password : (this.slot.integerInput ? InputType.Number : InputType.Normal))'),
    '[INPUT]', 'TextInput 类型绑定必须保留 secret→Password、integerInput→Number、否则 Normal');
  check(textInputCtl.includes('.onFocus((): void => {') && textInputCtl.includes('this.beginEdit();'),
    '[INPUT]', 'TextInput onFocus 必须进入编辑并同步页面焦点');
  check(textInputCtl.includes('.onChange((value: string, preview?: PreviewText): void => {\n        this.onDraftChange(value, preview);'),
    '[INPUT]', 'TextInput onChange 必须只更新本地草稿');
  check(textInputCtl.includes('.onSubmit((): void => {\n        this.commitEdit(false);') &&
    textInputCtl.includes('.onBlur((): void => {\n        this.commitEdit(true);'),
  '[INPUT]', 'TextInput onSubmit/onBlur 必须发送 commit/blur');
  check(textareaCtl.includes('.onChange((value: string, preview?: PreviewText): void => {\n        this.onDraftChange(value, preview);') &&
    textareaCtl.includes('.onBlur((): void => {\n        this.commitEdit(true);'),
  '[INPUT]', 'Textarea onChange/onBlur 必须走本地草稿与 blur 提交');
  check(textInputCtl.includes('.focusOnTouch(true)') && textareaCtl.includes('.focusOnTouch(true)'),
    '[INPUT]', '原生镜像输入框点击必须可聚焦以激活输入法');
  const onDraftChange = extractMethod(view, 'private onDraftChange(');
  check(onDraftChange.includes('this.draft = value;') && onDraftChange.includes('this.editing = true;') &&
    !onDraftChange.includes('this.emit('),
  '[INPUT]', 'onChange 不得逐键 emit action（禁止动作风暴）');
  const beginEdit = extractMethod(view, 'private beginEdit(');
  check(beginEdit.includes("this.focused = true;") &&
    beginEdit.includes("this.emit('edit', undefined, 'focus');") &&
    countOf(beginEdit, "this.emit('edit', undefined, 'focus');") === 1,
  '[INPUT]', 'beginEdit 必须每次聚焦只发一条 focus 动作');
  const commitEdit = extractMethod(view, 'private commitEdit(');
  check(commitEdit.includes("this.emit('edit', this.draft, blur ? 'blur' : 'commit');") &&
    commitEdit.includes("this.emit('edit', undefined, 'blur');") &&
    commitEdit.includes('this.pending = true;') && commitEdit.includes('this.pendingBase = this.slot.textValue;'),
  '[INPUT]', 'commitEdit 必须区分 commit/blur，空改动 blur 也回送失焦');
  check(extractMethod(view, 'private displayText(').includes('this.pending && this.slot.textValue === this.pendingBase'),
    '[INPUT]', 'displayText 缺少 pending 树回执等待（提交后回跳/丢字）');
  check(view.includes('this.textValue = nextText; this.editRevision++;') &&
    mirror.includes('slot.key = `${this.boundSurfaceId.length}:${this.boundSurfaceId}:${this.boundGeneration}:${key}`;') &&
    mirror.includes('slot.key = `${slot.key}#${this.slotSerial}`;'),
  '[INPUT]', '权威值变化或 surface 世代/槽位实例替换必须使旧草稿失效');
  check(view.includes('.width(this.slot.inlineItem() ? LayoutPolicy.wrapContent') &&
    view.includes('this.StackedField()') && !stacked.includes('maxWidth: this.fieldLimit(') &&
    textInputCtl.includes(".width('100%')") && textInputCtl.includes('minWidth: this.textFieldMinWidth()') &&
    textInputCtl.includes('maxWidth: this.textFieldMaxWidth()') && selectCtl.includes('maxWidth: this.fieldLimit(240)') &&
    view.includes("this.slot.visual?.tone === 'badge'") && view.includes('.padding(this.rowPadding())'),
    '[VISUAL]', '自适应行、纵排表单、徽章或外边距绑定丢失');
  check(stacked.includes('this.slot.visual?.placeholderOnly !== true') &&
    stacked.includes('this.slot.visual?.titleOnly !== true') &&
    [textInputCtl, textareaCtl].every(field => field.includes('.placeholderFont({ size: this.visualSize(Fs.COMPACT) })')) &&
    textInputCtl.includes('top: 0, bottom: 0') && selectCtl.includes('desktopFieldMenuOptions(this.slot.visual?.stack === true'),
  '[FIELDS]', '堆叠表单的标签、占位文字或菜单锚点回退');
  const switchCtl = sliceBetween(view, 'private SwitchControl() {', '\n  @Builder\n  private SelectControl()');
  check(switchCtl.includes("this.emit('toggle', on);"), '[INPUT]', 'Switch 必须回发 toggle');
  check(view.includes("this.emit('select', option.value);"), '[INPUT]', 'Select 必须回发 select 选项值');
  check(view.includes('onNodeAction: (nodeId: string, type: string, value?: boolean | string | number, phase?: string)'),
    '[INPUT]', 'CompatNodeView onNodeAction 必须承载 phase（focus/commit/blur/input）');
  for (const fn of ['ButtonContent', 'LinkContent']) {
    const body = sliceBetween(view, `private ${fn}() {`, '\n  }\n');
    check(fn === 'ButtonContent' ? body.includes('.padding(this.visualPadding(14))') :
      body.includes('.padding(this.visualPadding(10))') && body.includes('.fontSize(this.visualSize(Fs.CAPTION))'),
    '[FIELDS]', '按钮间距或小号文字偏离 Button.module.css');
    check(body.includes('this.emit(this.slot.action, undefined);'), '[DISPATCH]', `${fn} 必须发出节点 action`);
  }

  // ── MIRROR：动作标志构造 + 诊断（只含枚举/id/seq） ──
  const emitNodeAction = extractMethod(mirror, 'private emitNodeAction(');
  check(emitNodeAction.includes("this.onCompatActionDiag('drop', type, nodeId, 0, 'disabled');") &&
    emitNodeAction.includes("this.onCompatActionDiag('drop', type, nodeId, 0, 'tree-not-ready');") &&
    emitNodeAction.includes("this.onCompatActionDiag('drop', type, nodeId, 0, 'stale-node');") &&
    emitNodeAction.includes("this.onCompatActionDiag('emit', type, nodeId, this.outSeq, phase ?? '-');"),
  '[DIAG]', '镜像动作发出/丢弃必须有诊断（含 type/node/seq/阶段）');
  check(emitNodeAction.includes('flags = { focus: true };') &&
    emitNodeAction.includes('flags = value === undefined ? { blur: true } : { blur: true, commit: true };') &&
    emitNodeAction.includes('flags = { commit: false };') &&
    emitNodeAction.includes('flags = { commit: true };') &&
    emitNodeAction.includes('compatMakeAction(this.tree.surfaceId, this.outSeq, nodeId, type, value,\n      undefined, flags)'),
  '[MIRROR]', '镜像 emitNodeAction 必须把 edit phase 映射为 focus/blur/commit/composing 标志');
  const applyRows = extractMethod(mirror, 'private applyRows(');
  const createSlot = extractMethod(mirror, 'private createSlot(');
  const needsFreshSlot = extractMethod(mirror, 'private needsFreshSlot(');
  check(emitNodeAction.includes('const isCurrentSlot = (slot: CompatNodeSlot, id: string): boolean => {') &&
    emitNodeAction.includes('if (slot.id !== id) { return false; }') &&
    emitNodeAction.includes('return this.slotByKey.get(`${slot.id}|${slot.kind}`) === slot;') &&
    emitNodeAction.includes('if (source !== undefined && !isCurrentSlot(source, nodeId)) { return; }') &&
    emitNodeAction.includes('edit.editRevision === revision && isCurrentSlot(edit, nodeId)') &&
    !mirror.includes('slots.indexOf'),
  '[MIRROR]', 'emitNodeAction 必须用 slotByKey 恒定查表鉴别当前回调槽位（取代 slots.indexOf 且校验 nodeId）');
  check(mirror.includes('private slotSerial: number = 0;') &&
    createSlot.includes('slot.key = `${slot.key}#${this.slotSerial}`;') &&
    applyRows.includes('slot = this.createSlot(key, row.node.id);') &&
    applyRows.includes('} else if (this.needsFreshSlot(slot, row)) {') &&
    needsFreshSlot.includes('compatControlIsField(row.control)') &&
    needsFreshSlot.includes('if (slot.parentId !== row.node.parentId) { return true; }') &&
    needsFreshSlot.includes('if (slot.secret !== nextSecret) { return true; }') &&
    needsFreshSlot.includes("compatNodeHasState(row.node, 'disabled')") &&
    needsFreshSlot.includes("compatNodeHasState(row.node, 'readOnly')") &&
    needsFreshSlot.includes("compatNodeHasState(row.node, 'loading')"),
  '[MIRROR]', 'applyRows 必须为字段槽撤权/父级/secret 变化重建槽位并分配唯一 key 后缀');
  check(mirror.includes('onCompatActionDiag: (stage: string, type: string, nodeId: string, seq: number, reason: string) => void'),
    '[MIRROR]', 'CompatMirrorSurface 缺少有界动作诊断回调');
  const control = sliceBetween(mirror, 'private Control(slot: CompatNodeSlot, offset: number = 0) {', '\n  }');
  check(control.replace(/\s+/g, ' ').includes('onNodeAction: (nodeId: string, type: string, value?: boolean | string | number, phase?: string): void => {') &&
    control.includes('this.emitNodeAction(nodeId, type, value, phase, slot);') &&
    mirrorBuild.includes('this.Control(slot)') && mirror.includes('this.Control(line.items[0])') &&
    mirror.includes('this.Control(item)') && mirror.includes('this.Control(item, line.inlineOffset(item))'),
  '[MIRROR]', 'CompatMirrorSurface 未把 phase 传给 emitNodeAction');

  // ── SURFACE：发送/丢弃/结果日志与回退 ──
  const actionMethod = extractMethod(surface, 'private compatMirrorAction(');
  check(actionMethod.startsWith('private compatMirrorAction(action: CompatAction, reject?: () => void): void {\n    if (!DESKTOP_COMPAT_SHADOW_ENABLED) { return; }'),
    '[SCOPE]', 'compatMirrorAction 首行必须保留 flag 守卫');
  check(actionMethod.includes('surface.action.recv type=${typeTag} node=${nodeTag} seq=${seqTag}') &&
    actionMethod.includes('surface.action.drop type=${typeTag} node=${nodeTag} seq=${seqTag}') &&
    actionMethod.includes('surface.action.send type=${typeTag} node=${nodeTag} seq=${seqTag}') &&
    actionMethod.includes('phase=${phaseTag} wireLen=${wire.length}') &&
    actionMethod.includes('surface.action.result type=${typeTag} node=${nodeTag} seq=${seq}') &&
    actionMethod.includes('accepted=${accepted ? 1 : 0} reason='),
  '[DIAG]', 'surface 动作接收/发送/丢弃/结果诊断缺 type/node/seq/结果/原因');
  check(actionMethod.includes('reason=${why}') &&
    actionMethod.includes('reason=origin-mode') && actionMethod.includes('reason=surface-mismatch') &&
    actionMethod.includes('reason=wire-empty'),
  '[DIAG]', 'surface 动作前置守卫丢弃缺少枚举原因');
  check(actionMethod.includes('this.compatSurfaceFallback(\'open-original\');') &&
    actionMethod.includes('this.compatSurfaceFallback(\'action-invalid\');') &&
    actionMethod.includes('this.compatSurfaceFallback(`action-${this.compatDiagTag(marker)}`);') &&
    actionMethod.includes('this.compatSurfaceFallback(\'action-bad-meta\');') &&
    actionMethod.includes('this.compatSurfaceFallback(`action-${reasonTag}`);') &&
    actionMethod.includes('this.compatSurfaceFallback(\'action-rejected\');') &&
    actionMethod.includes('this.compatSurfaceFallback(\'action-throw\');'),
  '[FALLBACK]', '动作协议/传输异常必须触发 C 回退');
  check(actionMethod.includes('const parsed: Object | undefined = typeof first === \'string\' ? parseJson(first as string) : first;'),
    '[RECEIPT]', '动作回执缺少 ArkWeb 双层引号 JSON 解析');
  check(actionMethod.includes("marker === 'origin' || marker === 'no-api' || marker === 'bad-return' || marker === 'error'"),
    '[RECEIPT]', '动作回执缺少标记串（origin/no-api/bad-return/error）分类回退');
  check(actionMethod.includes("reason === 'origin-changed'") &&
    actionMethod.includes("reason=wire-empty"),
  '[FALLBACK]', 'hostcore 协议异常原因（origin-changed/wire 非法）未触发整面回退');

  // 回退时 C 恢复可见可点可读（R51/R52 原锚点）
  check(surface.includes('if (this.compatShadowCovering?.() === true) { return 0; }') &&
    surface.includes('if (this.compatShadowCovering?.() === true) { return HitTestMode.None; }') &&
    countOf(surface, 'if (this.compatShadowCovering?.() === true) { return false; }') === 2,
  '[FALLBACK]', 'C 恢复可见/命中/读屏/焦点锚点缺失');
  check(surface.includes('private compatShadowCovering(): boolean {') &&
    surface.includes('if (!this.compatSubscribed || !this.compatShadowMirror) { return false; }'),
  '[FALLBACK]', 'compatShadowCovering 必须随订阅/镜像回退立即为假');

  // ── WIRE / SCRIPT：静态字段白名单与同源守卫 ──
  check(coordinator.includes('wire.commit = action.commit !== false;') &&
    coordinator.includes('if (action.composing === true) { wire.composing = true; }') &&
    coordinator.includes('if (action.focus === true) { wire.focus = true; }') &&
    coordinator.includes('if (action.blur === true) { wire.blur = true; }'),
  '[MAPPING]', 'wireAction 缺少 commit/composing/focus/blur 字段映射');
  check(coordinator.includes("return \"origin\";") && coordinator.includes("return \"no-api\";") &&
    coordinator.includes("return \"bad-return\";") && coordinator.includes("return \"error\";"),
  '[RECEIPT]', 'compatAction 脚本缺少失败标记串');
  check(!/deveco/i.test(coordinator.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')),
    '[SCOPE]', '协调器不得按插件名分支');
  check(!/setInterval|setTimeout|requestAnimationFrame|setImmediate/.test(coordinator),
    '[SCOPE]', '协调器不得引入定时器/轮询');
  check(!/setInterval|setTimeout|requestAnimationFrame|setImmediate/.test(mirror),
    '[SCOPE]', '镜像组件不得引入定时器/轮询');

  // ── HOSTCORE：焦点/失焦 + 内嵌副本逐字节一致 ──
  check(compatUi.includes('if (action.focus === true || action.blur === true) focusElement(el, win);'),
    '[INPUT-HOST]', 'hostcore input 缺原生焦点同步（选区/React onFocus/onBlur）');
  check(compatUi.includes("if (doc !== null && doc !== undefined && doc.activeElement !== el) focusElement(el, win);"),
    '[INPUT-HOST]', 'hostcore blur 在 DOM 未激活时缺先聚焦再失焦（focusout 丢失）');
  const embedded = extractEmbedded(client);
  check(embedded !== null && embedded === compatUi.trim(),
    '[SYNC]', 'client.js 内嵌 compat-ui.js 与独立文件不是逐字节一致（需重打 core 前同步）');
  const compatActionMatch = /compatAction\([^)]*\) \{[\s\S]*?\n\t\t\t\},/.exec(client);
  const compatActionApi = compatActionMatch ? compatActionMatch[0] : '';
  check(compatActionApi.length > 0 && !/compatAction\([^)]*\)\s*\{\s*if \(compatUi === null\) compatController\(\);/.test(compatActionApi),
    '[SCOPE]', 'compatAction 未启用时不得创建适配器');

  // ── PRIVACY：动作诊断不含值/文案/秘密/整树 ──
  const diagArea = collectDiagLines(actionMethod + '\n' + extractMethod(surface, 'private compatMirrorActionDiag(') +
    '\n' + extractMethod(surface, 'private compatActionDiag('));
  for (const pattern of [/\.value\b/, /\.label\b/, /\.text\b/, /\.description\b/, /JSON\.stringify/,
    /getString\([^)]*'value'/, /getString\([^)]*'text'/, /getString\([^)]*'label'/]) {
    check(!pattern.test(diagArea), '[PRIVACY]', `动作诊断区域命中禁用模式: ${pattern}`);
  }
  check(!/value=\$\{|label=\$\{|text=\$\{/.test(diagArea), '[PRIVACY]', '动作诊断不得拼接值/文案');
  check(surface.includes('compatDiagBudget') && surface.includes('if (this.compatDiagBudget <= 0) { return; }') &&
    surface.includes('compatActionDiagBudget') && surface.includes('if (this.compatActionDiagBudget <= 0) { return; }') &&
    surface.includes('clipped.length < 220'), '[PRIVACY]', '动作/影子诊断预算或限长守卫缺失');
  check(!/secret/i.test(diagArea), '[PRIVACY]', '动作诊断不得触碰 secret');
}

function countOf(src, needle) {
  let count = 0;
  let at = 0;
  while (true) {
    const found = src.indexOf(needle, at);
    if (found < 0) { return count; }
    count += 1;
    at = found + needle.length;
  }
}

// ───────────────────────────── 动态夹具 ─────────────────────────────

function makeMirrorRow(protocol, node) {
  const full = Object.assign({ parentId: '', label: '', description: '' }, node);
  return {
    node: full,
    control: protocol.compatControlOf(full.kind),
    depth: 0,
    label: full.label,
    description: full.description,
    inCard: false,
    cardFirst: false,
    cardLast: false,
    cardId: ''
  };
}

function loadSlotClass(viewSrc, protocol) {
  const slots = viewSrc.slice(viewSrc.indexOf('export class CompatNodeSlot'), viewSrc.indexOf('@Component'));
  const factory = new Function(
    'compatDefaultAction', 'compatSameVisual', 'compatNodeHasState', 'CompatControl',
    `${sanitizeTs(slots)}\nreturn CompatNodeSlot;`);
  return factory(protocol.compatDefaultAction, protocol.compatSameVisual,
    protocol.compatNodeHasState, protocol.CompatControl);
}

const MIRROR_HARNESS_JS = (mirrorSrc) => {
  const names = ['createSlot', 'needsFreshSlot', 'applyRows', 'emitNodeAction'];
  const parts = [];
  for (const name of names) {
    const raw = extractMethod(mirrorSrc, 'private ' + name + '(').replace(/^private\s+/, '');
    if (raw.length > 0) { parts.push(raw); }
    for (const m of raw.matchAll(/this\.([A-Za-z_$][\w$]*)\s*\(/g)) {
      if (names.indexOf(m[1]) >= 0) { continue; }
      names.push(m[1]);
    }
  }
  const preset = new Set(['mirrorEnabled', 'tree', 'liveIds', 'outSeq', 'actions', 'diags', 'slots', 'lines',
    'slotByKey', 'slotSerial', 'boundSurfaceId', 'boundGeneration', 'onCompatAction', 'onCompatActionDiag', 'rejects']);
  const defaults = [];
  for (const m of mirrorSrc.matchAll(/^\s*(?:@State\s+)?private\s+([A-Za-z_$][\w$]*)\s*:\s*([^=;\n]+?)\s*=\s*([^;\n]*);/gm)) {
    const name = m[1];
    const type = m[2].trim();
    if (preset.has(name)) { continue; }
    let init = null;
    if (type === 'number') { init = '0'; } else if (type === 'string') { init = "''"; } else if (type === 'boolean') {
      init = 'false';
    } else if (/^Map\s*</.test(type)) { init = 'new Map()'; } else if (/^Set\s*</.test(type)) {
      init = 'new Set()';
    } else if (/\[\]$/.test(type)) { init = '[]'; }
    if (init !== null) { preset.add(name); defaults.push(`    this.${name} = ${init};`); }
  }
  return sanitizeTs(`
class MirrorHarness {
  constructor() {
    this.mirrorEnabled = true;
    this.tree = { status: 'ready', surfaceId: 'compat:dev' };
    this.liveIds = new Set(['btn1', 'inp1']);
    this.outSeq = 0;
    this.actions = [];
    this.rejects = [];
    this.diags = [];
    this.slots = [];
    this.lines = [];
    this.slotByKey = new Map();
    this.slotSerial = 0;
    this.boundSurfaceId = 'compat:dev';
    this.boundGeneration = 1;
${defaults.join('\n')}
    this.onCompatActionDiag = (stage, type, nodeId, seq, reason) => {
      this.diags.push([stage, type, nodeId, seq, reason]);
    };
    this.onCompatAction = (action, reject) => {
      this.actions.push(action);
      if (typeof reject === 'function') { this.rejects.push(reject); }
    };
  }
  ${parts.join('\n  ')}
}`);
};

const SURFACE_HARNESS_JS = (surfaceSrc) => {
  const names = ['compatMirrorAction', 'compatEditReject', 'compatPushFromProxy'];
  const presetMethods = new Set(['current', 'compatDiagTag', 'compatActionDiag', 'compatSurfaceFallback']);
  const parts = [];
  for (let i = 0; i < names.length; i += 1) {
    const name = names[i];
    if (presetMethods.has(name)) { continue; }
    const raw = extractMethod(surfaceSrc, 'private ' + name + '(').replace(/^private\s+/, '');
    if (raw.length === 0) { continue; }
    parts.push(raw);
    for (const m of raw.matchAll(/this\.([A-Za-z_$][\w$]*)\s*\(/g)) {
      if (!presetMethods.has(m[1]) && names.indexOf(m[1]) < 0) { names.push(m[1]); }
    }
  }
  const presetFields = new Set([
    'compatSubscribed', 'alive', 'readyDoc', 'controllerAttached', 'origin', 'mode',
    'compatSubscribeToken', 'compatSubscribeGeneration', 'compatShadowGeneration',
    'compatSubscribeSurfaceId', 'compatShadowSurfaceId', 'revision', 'documentEpoch',
    'compatMirrorActionCount', 'jsCalls', 'diags', 'shadowDiags', 'fallbacks', 'jsResults',
    'failMode', 'manualJs', 'pendingRuns', 'controller', 'compatShadowDiag', 'onCompatPush',
    'forwardedPushes'
  ]);
  const decls = new Map();
  for (const m of surfaceSrc.matchAll(/^[ \t]*(?:@State\s+)?private\s+([A-Za-z_$][\w$]*)\s*:\s*([^=\n;]+?)\s*(?:=\s*([^;\n]+?))?\s*;/gm)) {
    decls.set(m[1], { type: m[2].trim(), init: (m[3] || '').trim() });
  }
  const referenced = new Set();
  for (const part of parts) {
    for (const m of part.matchAll(/this\.([A-Za-z_$][\w$]*)\b/g)) { referenced.add(m[1]); }
  }
  const defaults = [];
  for (const name of referenced) {
    if (presetFields.has(name) || presetMethods.has(name) || names.indexOf(name) >= 0) { continue; }
    const decl = decls.get(name);
    if (!decl) { continue; }
    let init = null;
    if (/^new\s+Map\b/.test(decl.init) || /\bMap\s*</.test(decl.type)) { init = 'new Map()'; }
    else if (/^new\s+Set\b/.test(decl.init) || /\bSet\s*</.test(decl.type)) { init = 'new Set()'; }
    else if (/^\[\s*\]$/.test(decl.init) || /\[\]$/.test(decl.type)) { init = '[]'; }
    else if (/^-?\d+(?:\.\d+)?$/.test(decl.init) || decl.type === 'number') {
      init = /^-?\d+(?:\.\d+)?$/.test(decl.init) ? decl.init : '0';
    } else if (/^(?:true|false)$/.test(decl.init) || decl.type === 'boolean') {
      init = /^(?:true|false)$/.test(decl.init) ? decl.init : 'false';
    } else if (/^'(?:[^'\\]|\\.)*'$/.test(decl.init) || /^"(?:[^"\\]|\\.)*"$/.test(decl.init) || decl.type === 'string') {
      init = (/^'(?:[^'\\]|\\.)*'$/.test(decl.init) || /^"(?:[^"\\]|\\.)*"$/.test(decl.init)) ? decl.init : "''";
    } else if (/^\{\s*\}$/.test(decl.init)) { init = '{}'; }
    if (init !== null) { presetFields.add(name); defaults.push(`    this.${name} = ${init};`); }
  }
  return sanitizeTs(`
class SurfaceHarness {
  constructor() {
    this.compatSubscribed = true;
    this.alive = true;
    this.readyDoc = true;
    this.controllerAttached = true;
    this.origin = 'https://example.test';
    this.mode = 'settings';
    this.compatSubscribeToken = 4;
    this.compatSubscribeGeneration = 2;
    this.compatShadowGeneration = 2;
    this.compatSubscribeSurfaceId = 'compat:dev';
    this.compatShadowSurfaceId = 'compat:dev';
    this.revision = 3;
    this.documentEpoch = 2;
    this.compatMirrorActionCount = 0;
    this.jsCalls = [];
    this.diags = [];
    this.shadowDiags = [];
    this.forwardedPushes = [];
    this.fallbacks = [];
    this.jsResults = [];
    this.failMode = '';
    this.manualJs = false;
    this.pendingRuns = [];
    this.onCompatPush = (raw) => { this.forwardedPushes.push(String(raw)); };
    this.compatShadowDiag = (line) => { this.shadowDiags.push(String(line)); };
${defaults.join('\n')}
    const self = this;
    this.controller = {
      runJavaScript: (script) => {
        self.jsCalls.push(script);
        if (self.failMode === 'reject') { return Promise.reject(new Error('x')); }
        if (self.failMode === 'throw') { throw new Error('sync'); }
        if (self.manualJs) {
          return new Promise((resolve, reject) => {
            self.pendingRuns.push({ script, resolve, reject });
          });
        }
        const next = self.jsResults.length > 0 ? self.jsResults.shift() : '';
        return Promise.resolve(next);
      }
    };
  }
  current(run, epoch) { return this.revision === run && this.documentEpoch === epoch; }
  compatDiagTag(raw) {
    let out = '';
    for (let i = 0; i < raw.length && out.length < 96; i += 1) {
      const c = raw.charCodeAt(i);
      out += ((c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) ||
        raw[i] === '-' || raw[i] === '_' || raw[i] === ':') ? raw[i] : '_';
    }
    return out;
  }
  compatActionDiag(line) { this.diags.push(String(line)); }
  compatSurfaceFallback(reason) { this.fallbacks.push(String(reason)); }
  ${parts.join('\n  ')}
}`);
};

function loadMirrorHarness(mirrorSrc, viewSrc, protocol) {
  const js = MIRROR_HARNESS_JS(mirrorSrc);
  const CompatNodeSlot = loadSlotClass(viewSrc, protocol);
  const compatLines = () => [];
  const factory = new Function(
    'compatMakeAction', 'compatRowKey', 'compatControlOf', 'compatControlIsField', 'compatDefaultAction',
    'compatSameVisual', 'compatNodeHasState', 'CompatNodeSlot', 'compatLines',
    `${js}\nreturn MirrorHarness;`)(
    protocol.compatMakeAction, protocol.compatRowKey, protocol.compatControlOf, protocol.compatControlIsField,
    protocol.compatDefaultAction, protocol.compatSameVisual, protocol.compatNodeHasState, CompatNodeSlot, compatLines);
  return factory;
}

function loadSurfaceHarness(surfaceSrc, core) {
  const js = SURFACE_HARNESS_JS(surfaceSrc);
  const conn = makeConnection();
  const names = [];
  const values = [];
  const add = (name, value) => {
    if (typeof name !== 'string' || !/^[A-Za-z_$][\w$]*$/.test(name)) { return; }
    if (names.indexOf(name) >= 0) { return; }
    names.push(name);
    values.push(value);
  };
  add('DESKTOP_COMPAT_SHADOW_ENABLED', core.coord.DESKTOP_COMPAT_SHADOW_ENABLED);
  add('DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS', 'settings');
  add('DESKTOP_COMPAT_MAX_SCRIPT_RESULT_CHARS', core.coord.DESKTOP_COMPAT_MAX_SCRIPT_RESULT_CHARS);
  add('DESKTOP_COMPAT_MAX_PUSH_CHARS', core.coord.DESKTOP_COMPAT_MAX_PUSH_CHARS);
  for (const key of Object.keys(core.coord)) { add(key, core.coord[key]); }
  for (const key of Object.keys(core.protocol)) { add(key, core.protocol[key]); }
  for (const key of Object.keys(conn)) { add(key, conn[key]); }
  const factory = new Function(...names, `${js}\nreturn SurfaceHarness;`)(...values);
  return factory;
}

// Exercise the view → mirror → surface path, including a rejection without a new DOM patch.
async function testEditRejection(src, core) {
  const methods = ['emit', 'displayText', 'beginEdit', 'onDraftChange', 'commitEdit']
    .map(name => extractMethod(src.view, 'private ' + name + '(')).join('\n');
  const View = vm.runInNewContext(sanitizeTs('(class View { ' + methods + ' })'));
  const choices = ['emit', 'choiceItems', 'selectedLabel']
    .map(name => extractMethod(src.view, 'private ' + name + '(')).join('\n');
  const Choice = vm.runInNewContext(sanitizeTs('(class Choice { ' + choices + ' })'));
  const select = new Choice();
  const selections = [];
  select.onNodeAction = (id, type, value) => selections.push([id, type, value]);
  select.slot = { id: 'mode', isEditable: () => true, textValue: '',
    options: [{ label: '自动', value: '' }, { label: '本地', value: 'local' }] };
  assert.equal(select.selectedLabel(), '自动');
  const old = select.choiceItems();
  assert.equal(old[0].selected, true);
  select.slot.options = [{ label: '自动', value: '' }, { label: '本地', value: 'local', disabled: true }];
  old[1].action();
  select.choiceItems()[1].action();
  assert.equal(selections.length, 0, 'stale menu cannot select a newly disabled option');
  select.slot.options = [{ label: '自动', value: '' }, { label: '远程', value: 'remote' }];
  old[1].action();
  select.slot.textValue = 'remote';
  select.choiceItems()[0].action();
  assert.deepEqual(selections, [['mode', 'select', '']]);
  // 展开后 Host 改变当前选中值：旧菜单回调拒绝；点击已选项不重复触发；非空仍可选向空值。
  selections.length = 0;
  select.slot.options = [{ label: '自动', value: '' }, { label: '本地', value: 'local' },
    { label: '远程', value: 'remote' }];
  select.slot.textValue = 'local';
  const stale = select.choiceItems();
  select.slot.textValue = 'remote';
  stale[0].action();
  stale[1].action();
  assert.equal(selections.length, 0, 'host selection change must reject stale menu callbacks');
  const fresh = select.choiceItems();
  fresh[2].action();
  assert.equal(selections.length, 0, 'clicking the selected option must not emit twice');
  fresh[0].action();
  assert.deepEqual(selections, [['mode', 'select', '']], 'non-empty to empty selection must still emit');
  selections.length = 0;
  select.slot.textValue = '';
  select.choiceItems()[0].action();
  assert.equal(selections.length, 0, 'empty option already selected must not emit');
  select.slot.isEditable = () => false;
  select.slot.textValue = 'local';
  select.choiceItems()[1].action();
  assert.equal(selections.length, 0, 'non-editable field must reject old menu callbacks');
  select.slot.isEditable = () => true;
  // Exercise actual edit methods before forwarding the action through the mirror.
  const input = new View();
  const events = [];
  input.slot = { id: 'field', textValue: '旧值', editRevision: 0, isEditable: () => true };
  input.onNodeAction = (_id, _type, value, phase) => events.push([phase, value]);
  input.beginEdit();
  input.onDraftChange('拼', { offset: 0, value: 'pin' });
  input.commitEdit(false);
  assert.deepEqual(events, [['focus', undefined]], 'candidate confirmation must not submit preedit');
  assert.equal(input.displayText(), '旧值');
  input.onDraftChange('拼音', { offset: 2, value: '' });
  input.commitEdit(false);
  input.commitEdit(true);
  assert.deepEqual(events.slice(1), [['commit', '拼音'], ['blur', undefined]]);
  events.length = 0;
  input.beginEdit();
  input.slot.textValue = '插件回执';
  input.slot.editRevision++;
  input.commitEdit(true);
  assert.deepEqual(events, [['focus', undefined], ['blur', undefined]], 'focus alone must not overwrite an authoritative update');
  assert.equal(input.displayText(), '插件回执');
  events.length = 0;
  input.beginEdit();
  input.onDraftChange('粘贴\n多行🙂');
  input.onDraftChange('粘贴\n多行🙂he', { offset: 7, value: 'he' });
  input.commitEdit(true);
  assert.deepEqual(events, [['focus', undefined], ['blur', '粘贴\n多行🙂']], 'blur must preserve only confirmed edits');
  events.length = 0;
  input.beginEdit();
  input.onDraftChange('');
  input.commitEdit(true);
  assert.deepEqual(events, [['focus', undefined], ['blur', '']], 'clear after composition');
  // A→B→A 还原后 Host 刷新权威值：只发 focus 与无值 blur，不把旧草稿写回。
  const reverted = new View();
  const revertedEvents = [];
  reverted.slot = { id: 'field', textValue: 'A', editRevision: 0, isEditable: () => true };
  reverted.onNodeAction = (_id, _type, value, phase) => revertedEvents.push([phase, value]);
  reverted.beginEdit();
  reverted.onDraftChange('B');
  reverted.onDraftChange('A');
  reverted.slot.textValue = 'C';
  reverted.slot.editRevision += 1;
  reverted.commitEdit(true);
  assert.deepEqual(revertedEvents, [['focus', undefined], ['blur', undefined]],
    'reverted draft must only emit focus and value-less blur');
  assert.equal(reverted.displayText(), 'C', 'reverted draft must not overwrite authoritative value');
  // 不可编辑时迟到的草稿忽略，恢复可编辑后失焦也不回写。
  const lateInput = new View();
  const lateEvents = [];
  lateInput.slot = { id: 'field', textValue: 'A', editRevision: 0, isEditable: () => true };
  lateInput.onNodeAction = (_id, _type, value, phase) => lateEvents.push([phase, value]);
  lateInput.beginEdit();
  lateInput.slot.isEditable = () => false;
  lateInput.onDraftChange('B');
  lateInput.slot.isEditable = () => true;
  lateInput.commitEdit(true);
  assert.deepEqual(lateEvents, [['focus', undefined], ['blur', undefined]],
    'late draft while non-editable must be ignored');
  assert.equal(lateInput.displayText(), 'A', 'restored blur must not write back ignored draft');
  // 真实未撤销草稿仍按原行为在失焦时提交。
  const kept = new View();
  const keptEvents = [];
  kept.slot = { id: 'field', textValue: 'A', editRevision: 0, isEditable: () => true };
  kept.onNodeAction = (_id, _type, value, phase) => keptEvents.push([phase, value]);
  kept.beginEdit();
  kept.onDraftChange('B');
  kept.commitEdit(true);
  assert.deepEqual(keptEvents, [['focus', undefined], ['blur', 'B']],
    'un-reverted draft must still submit on blur');
  assert.equal(kept.displayText(), 'B');
  const Mirror = loadMirrorHarness(src.mirror, src.view, core.protocol);
  const Surface = loadSurfaceHarness(src.surface, core);
  const view = new View(), mirror = new Mirror(), surface = new Surface();
  const sliderNode = (extra = {}) => Object.assign({
    id: 'sld1', kind: 'slider', parentId: '', label: 'Level', value: 0.25, min: 0, max: 1, step: 0.125
  }, extra);
  mirror.applyRows([
    makeMirrorRow(core.protocol, { id: 'inp1', kind: 'text-input', parentId: '', label: 'Field', value: 'base' }),
    makeMirrorRow(core.protocol, sliderNode())
  ]);
  const slot = mirror.slotByKey.get('inp1|text-input');
  const sliderSlot = mirror.slotByKey.get('sld1|slider');
  view.slot = slot;
  view.onNodeAction = (...args) => mirror.emitNodeAction(...args, slot);
  const sliderEmitted = [];
  mirror.onCompatAction = (action, reject) => {
    if (action.nodeId === 'sld1' && action.type === 'edit') { sliderEmitted.push(action.value); }
    surface.compatMirrorAction(action, reject);
  };
  const applySlider = (extra = {}) => {
    sliderSlot.applyRow(makeMirrorRow(core.protocol, sliderNode(extra)));
  };
  // Replay the actual Slider builder with a real CompatNodeSlot and its own bound emit.
  let change, displayed;
  const builder = {
    width() { return this; }, enabled() { return this; }, accessibilityText() { return this; },
    accessibilityDescription() { return this; }, focusBox() { return this; }, focusOnTouch() { return this; },
    onChange(fn) { change = fn; }
  };
  const sliderValueHelper = extractMethod(src.view, 'private sliderValue(');
  const sliderMethods = [
    extractMethod(src.view, 'private displayedSliderValue('),
    ...(sliderValueHelper.length > 0 ? [sliderValueHelper] : []),
    extractMethod(src.view, 'private SliderControl(')
  ].join('\n');
  const SliderView = vm.runInNewContext(sanitizeTs('(class SliderView { ' + sliderMethods + ' })'), {
    SliderChangeMode: { End: 1, Click: 2 },
    Slider: props => { displayed = props.value; return builder; },
    compatSliderValue: core.protocol.compatSliderValue,
    desktopFocusBox: () => 'focus:box'
  });
  const slider = new SliderView();
  slider.slot = sliderSlot;
  slider.onNodeAction = (nodeId, type, value, phase) => mirror.emitNodeAction(nodeId, type, value, phase, sliderSlot);
  slider.emit = view.emit.bind(slider);
  slider.SliderControl();
  assert.equal(sliderSlot.control, core.protocol.CompatControl.Slider, 'slider replay must use a real slider slot');
  const beforeMoves = surface.jsCalls.length;
  change(0.5, 0);
  assert.equal(surface.jsCalls.length, beforeMoves, 'must not send intermediate slider positions');
  surface.jsResults.push(JSON.stringify({ ok: false, accepted: false, seq: mirror.outSeq + 1, reason: 'value-replaced' }));
  change(0.75, 2);
  change(0.75, 1);
  assert.equal(surface.jsCalls.length, beforeMoves + 1, 'one tap must not commit both click and end');
  slider.SliderControl();
  assert.equal(displayed, 0.75);
  await tick();
  slider.SliderControl();
  assert.equal(displayed, 0.25, 'rejected slider value must revert to the last snapshot');
  surface.jsResults.push(JSON.stringify({ ok: true, accepted: true, seq: mirror.outSeq + 1 }));
  change(0.5, 2);
  change(0.5, 1);
  await tick();
  slider.SliderControl();
  assert.equal(displayed, 0.5);
  assert.equal(surface.jsCalls.length, beforeMoves + 2);
  applySlider({ value: 0.625 });
  slider.SliderControl();
  assert.equal(displayed, 0.625, 'normalized value must retire local slider state');
  change(0.625, 1);
  assert.equal(surface.jsCalls.length, beforeMoves + 2, 'unchanged slider must not send events');
  const resetSlider = () => {
    applySlider({ value: 0.125 });
    applySlider({});
    slider.SliderControl();
    assert.equal(displayed, 0.25, 'reset slider must expose the applyRow authoritative value');
  };
  const beginSliderPending = (value) => {
    surface.jsResults.push(JSON.stringify({ ok: true, accepted: true, seq: mirror.outSeq + 1 }));
    change(value, 2);
    slider.SliderControl();
    assert.equal(displayed, value, 'pending slider draft must be shown before receipt');
  };
  // Equivalent applyRow refresh keeps a pending value; range/step edits and editability loss retire it.
  resetSlider();
  beginSliderPending(0.75);
  await tick();
  applySlider({});
  slider.SliderControl();
  assert.equal(displayed, 0.75, 'equivalent refresh must keep pending slider draft');
  for (const [label, update] of [
    ['min', { min: 0.125 }], ['max', { max: 2 }], ['step', { step: 0.25 }]
  ]) {
    resetSlider();
    beginSliderPending(0.75);
    await tick();
    applySlider(update);
    slider.SliderControl();
    assert.equal(displayed, 0.25, label + ' change must retire pending slider draft');
    applySlider({});
    slider.SliderControl();
    assert.equal(displayed, 0.25, label + ' restore must not revive retired slider draft');
  }
  for (const flag of ['disabled', 'readOnly', 'loading']) {
    resetSlider();
    beginSliderPending(0.75);
    await tick();
    applySlider({ state: [flag] });
    slider.SliderControl();
    assert.equal(displayed, 0.25, flag + ' must retire pending slider draft');
    applySlider({});
    slider.SliderControl();
    assert.equal(displayed, 0.25, flag + ' restore must not revive retired slider draft');
  }
  // Click/End must ignore non-finite, out-of-range and off-grid slider values.
  resetSlider();
  const invalidCalls = surface.jsCalls.length;
  const invalidValues = [NaN, Infinity, -Infinity, -0.125, 1.125, 0.3];
  for (const mode of [2, 1]) {
    for (const bad of invalidValues) { change(bad, mode); }
  }
  slider.SliderControl();
  assert.equal(surface.jsCalls.length, invalidCalls, 'invalid slider values must not dispatch');
  assert.equal(displayed, 0.25, 'invalid slider values must not change displayed value');
  // Float32 near-grid values must dedupe against canonical 0.3 and snap to it on change.
  applySlider({ value: 0.3, min: 0, max: 1, step: 0.1 });
  slider.SliderControl();
  assert.equal(displayed, 0.3, 'canonical slider value must stay 0.3');
  const nearGrid = Math.fround(0.3);
  const dedupeCalls = surface.jsCalls.length;
  change(nearGrid, 2);
  change(nearGrid, 1);
  slider.SliderControl();
  assert.equal(surface.jsCalls.length, dedupeCalls, 'float32 near-grid value equal to canonical must dedupe');
  assert.equal(displayed, 0.3, 'near-grid dedupe must keep canonical displayed value');
  applySlider({ value: 0.2, min: 0, max: 1, step: 0.1 });
  slider.SliderControl();
  assert.equal(displayed, 0.2, 'slider authoritative value must update to 0.2');
  surface.jsResults.push(JSON.stringify({ ok: true, accepted: true, seq: mirror.outSeq + 1 }));
  const snapCalls = surface.jsCalls.length;
  const snapEmitted = sliderEmitted.length;
  change(nearGrid, 2);
  change(nearGrid, 1);
  assert.equal(surface.jsCalls.length, snapCalls + 1, 'near-grid value must snap and dispatch once');
  assert.equal(sliderEmitted.length, snapEmitted + 1, 'snapped slider must emit one edit');
  assert.equal(sliderEmitted[snapEmitted], 0.3, 'snapped slider must emit canonical 0.3');
  slider.SliderControl();
  assert.equal(displayed, 0.3, 'snapped slider draft must display canonical 0.3');
  await tick();
  const submit = (value, accepted) => {
    view.editing = true;
    view.onDraftChange(value);
    surface.jsResults.push(JSON.stringify({ ok: accepted, accepted, seq: mirror.outSeq + 1,
      reason: accepted ? '' : 'read-only' }));
    view.commitEdit(false);
    assert.equal(view.displayText(), value);
  };
  submit('拒绝', false);
  await tick();
  assert.equal(view.displayText(), 'base');
  submit('first', false);
  submit('second', true);
  await tick();
  assert.equal(view.displayText(), 'second', 'late rejection must not clear a newer draft');
  slot.textValue = 'normalized';
  slot.editRevision++;
  assert.equal(view.displayText(), 'normalized');
  slot.textValue = 'base';
  slot.editRevision++;
  assert.equal(view.displayText(), 'base');
  submit('retired', false);
  const oldRevision = slot.editRevision;
  mirror.applyRows([makeMirrorRow(core.protocol, { id: 'inp1', kind: 'text-input', parentId: 'p2', label: 'Field', value: 'base' })]);
  const nextSlot = mirror.slotByKey.get('inp1|text-input');
  assert.notEqual(nextSlot, slot, 'parent change must replace field slot');
  assert.notEqual(nextSlot.key, slot.key, 'replacement slot must use unique key suffix');
  const revision = nextSlot.editRevision;
  await tick();
  assert.equal(slot.editRevision, oldRevision, 'detached slot must not receive a result');
  assert.equal(nextSlot.editRevision, revision, 'old receipt must not invalidate new value');
  assert.equal(nextSlot.textValue, 'base');
  const calls = surface.jsCalls.length;
  mirror.emitNodeAction(slot.id, 'edit', 'stale', 'commit', slot);
  assert.equal(surface.jsCalls.length, calls, 'retired slot callback must not dispatch');
}

/** Slice the real shared focus-box constructors and caches from DesktopFocus.ets. */
function focusBoxSource(source) {
  const start = source.indexOf('export const DESKTOP_FOCUS_RING_INSET');
  return start < 0 ? source : source.slice(start);
}

// Replay the observed slot and native button builders without mounting ArkUI.
function testVisualHints(source, protocol, focusSource) {
  const slots = source.slice(source.indexOf('export class CompatNodeSlot'), source.indexOf('@Component'));
  const rawMethods = ['inlineItem', 'visualSize', 'visualHeight', 'visualRadius', 'visualPadding', 'visualInk',
    'buttonFontColor', 'buttonBorderColor', 'outlineBorderColor', 'measureOutlineButton', 'controlFill', 'rowPadding', 'fieldLimit',
    'textFieldMaxWidth', 'textFieldMinWidth', 'hoverControl',
    'emit', 'selectedLabel', 'choiceItems', 'buttonIconMedia', 'ButtonFace',
    'disclosureChevron', 'disclosureLabel', 'disclosureChevronColor',
    'ButtonOutlineStroke', 'ButtonContent', 'LinkContent', 'onLinkTouch', 'textSize', 'cardCorner']
    .map(name => extractMethod(source, 'private ' + name + '(')).join('\n');
  const methods = replayOutlineStroke(replayRowFace(replayButtonContent(rawMethods)));
  // Replay the real build() Button dispatch so outline/normal buttons use the source branch.
  const dispatchStart = source.indexOf("} else if (this.slot.control === CompatControl.Button) {");
  const dispatchEnd = source.indexOf("} else if (this.slot.control === CompatControl.Link) {", dispatchStart);
  assert.ok(dispatchStart >= 0 && dispatchEnd > dispatchStart, 'button render dispatch missing');
  const dispatchOpen = source.indexOf('{', dispatchStart);
  const buttonDispatch = source.slice(dispatchOpen + 1, dispatchEnd);
  const strokeMethodSource = extractMethod(source, 'private ButtonOutlineStroke(');
  const sizeFieldMatch = /this\.([A-Za-z_$][\w$]*) > 0 && this\.([A-Za-z_$][\w$]*) > 0/.exec(strokeMethodSource);
  assert.ok(sizeFieldMatch, 'ButtonOutlineStroke must gate on measured width/height state fields');
  const outlineWidthField = sizeFieldMatch[1];
  const outlineHeightField = sizeFieldMatch[2];
  const stateInit = (name) => {
    const m = new RegExp('@State\\s+private\\s+' + name + '\\s*:\\s*number\\s*=\\s*([^;\\n]+);').exec(source);
    assert.ok(m, name + ' state field missing from CompatNodeView');
    return m[1].trim();
  };
  const attrs = {};
  const makeRecorder = (store) => {
    const proxy = new Proxy({}, { get: (_, key) => value => { store[key] = value; return proxy; } });
    return proxy;
  };
  const button = makeRecorder(attrs);
  const rows = [];
  const images = [];
  const texts = [];
  const device = { density: 3 };
  const HitTestMode = { None: 'HitTestMode.None', Default: 'HitTestMode.Default' };
  // ArkUI mocks for the real DesktopFocus.ets functions/caches evaluated in the VM.
  const DESKTOP_FOCUS_RING_WIDTH = 2;
  const ColorMetrics = { resourceColor: value => value };
  const LengthMetrics = { vp: value => ({ unit: 'vp', value }) };
  const uiContext = { px2vp: px => px / device.density };
  let buttonCall = { content: undefined, hasChildren: false };
  const Button = (content, children) => {
    buttonCall = { content, hasChildren: typeof children === 'function' };
    attrs.content = content;
    if (typeof children === 'function') { children(); }
    return button;
  };
  const Row = (options, children) => {
    const store = {};
    const proxy = makeRecorder(store);
    rows.push({ options, attrs: store, proxy });
    if (typeof children === 'function') { children(); }
    return proxy;
  };
  const Image = (src) => {
    const store = {};
    images.push({ src, attrs: store });
    return makeRecorder(store);
  };
  const Text = (value) => {
    texts.push(value);
    return makeRecorder({});
  };
  const { Slot, View, desktopFocusBox, outlineFocusBox } = vm.runInNewContext(
    sanitizeTs(focusBoxSource(focusSource) + '\n' + slots +
    '\nclass View { ' + outlineWidthField + ' = ' + stateInit(outlineWidthField) + '; ' +
    outlineHeightField + ' = ' + stateInit(outlineHeightField) + '; ' +
    methods +
    '\n  renderButton() {' + buttonDispatch + '}\n' +
    '  getUIContext() { return uiContext; }\n' +
    ' }\n;({ Slot: CompatNodeSlot, View, desktopFocusBox, outlineFocusBox })'), {
    ...protocol, $r: name => name, Color: { Transparent: 'clear' }, Sp: { M: 12, L: 16, S: 8 },
    Fs: { SECONDARY: 14, CAPTION: 12, TITLE_S: 16 }, Radius: { M: 12, S: 8, XL: 20 },
    FontWeight: { Normal: 400 }, Button, Row, Image, Text, ButtonType: {}, ButtonStyleMode: {},
    TextOverflow: { Ellipsis: 'ellipsis' }, TextAlign: { Center: 'center', Start: 'start' },
    VerticalAlign: { Center: 'center' }, LayoutPolicy: { wrapContent: 'wrap' },
    DESKTOP_HAIRLINE_BORDER: 0.5, HoverEffect: {}, TouchType: { Down: 1, Move: 2, Up: 3 },
    HitTestMode, DESKTOP_FOCUS_RING_WIDTH, ColorMetrics, LengthMetrics, uiContext
  });
  const sharedFocusBox = desktopFocusBox();
  assert.deepEqual(sharedFocusBox.strokeWidth, LengthMetrics.vp(DESKTOP_FOCUS_RING_WIDTH),
    'shared focus box must be built by DesktopFocus with 2vp stroke width');
  assert.equal(sharedFocusBox.strokeColor, 'app.color.desktop_state_business_primary',
    'shared focus box must resolve business-primary through ColorMetrics');
  assert.deepEqual(sharedFocusBox.margin, LengthMetrics.vp(-DESKTOP_FOCUS_RING_WIDTH),
    'shared focus box must keep the inset -2vp margin');
  assert.equal(desktopFocusBox(), sharedFocusBox, 'shared focus box must be cached');
  const view = new View();
  const slot = view.slot = new Slot();
  let measureCalls = 0;
  const rawMeasureOutlineButton = view.measureOutlineButton.bind(view);
  view.measureOutlineButton = (size) => { measureCalls += 1; return rawMeasureOutlineButton(size); };
  const buttonMethodSource = extractMethod(source, 'private ButtonContent(');
  const measureHookMatch = /\.(onAreaChange|onSizeChange)\(/.exec(buttonMethodSource);
  assert.ok(measureHookMatch, 'ButtonContent must register a size measurement callback');
  const measureHook = measureHookMatch[1];
  const update = (kind, visual, state = []) => {
    const node = { id: 'a', kind, parentId: '', value: 'unchanged', state, visual };
    slot.applyRow({ node, control: protocol.compatControlOf(kind), depth: 1, inCard: true, cardFirst: true,
      label: 'item', description: '', cardId: 'card', cardLast: false });
  };
  update('button');
  view.ButtonContent();
  assert.deepEqual([attrs.height, attrs.fontSize, attrs.padding.left, attrs.borderRadius], [36, 14, 14, 12]);
  assert.equal(view.rowPadding().left, 16);
  for (const lightInk of [true, false]) {
    update('button', { tone: 'primary', lightInk });
    view.ButtonContent();
    assert.equal(attrs.fontColor, 'app.color.desktop_plugin_ink_' + (lightInk ? 'light' : 'dark'));
  }
  const primary = { tone: 'primary', row: 1, size: 12, weight: 560, pad: 13, radius: 8, height: 33 };
  update('button', primary);
  const saved = slot.visual;
  update('button', { ...primary });
  assert.equal(slot.visual, saved, 'equivalent hints must preserve the same object');
  assert.equal(slot.inlineItem(), true);
  assert.deepEqual(Object.values(view.rowPadding()), [0, 0, 0, 0]);
  assert.equal(view.cardCorner(true), 0);
  view.ButtonContent();
  assert.deepEqual([attrs.height, attrs.fontSize, attrs.fontWeight, attrs.padding.right, attrs.borderRadius],
    [33, 12, 560, 13, 8]);
  assert.equal(attrs.backgroundColor, 'app.color.desktop_state_business_primary');
  attrs.onHover(true);
  view.ButtonContent();
  assert.equal(attrs.backgroundColor, 'app.color.desktop_composer_submit_hover');
  update('button', primary, ['disabled']);
  view.ButtonContent();
  assert.equal(attrs.backgroundColor, 'app.color.desktop_state_business_primary');
  assert.equal(attrs.opacity, 0.4);
  assert.equal(attrs.enabled, false);
  update('button', { tone: 'ghost' });
  attrs.onHover(true);
  attrs.onTouch({ type: 1 });
  view.ButtonContent();
  assert.equal(attrs.backgroundColor, 'app.color.desktop_surface_active');
  attrs.onHover(false);
  assert.equal(view.controlFill('button'), 'clear');
  update('text', { tone: 'badge', row: 1, size: 11 });
  assert.equal(slot.inlineItem(), true);
  assert.equal(view.textSize(), 11);
  assert.equal(view.visualInk(), 'app.color.desktop_surface_label_tertiary');
  update('text-input', { stack: true, row: 1, maxWidth: 280 });
  const revision = slot.editRevision;
  assert.equal(slot.inlineItem(), false, 'stacked controls use the width allocated by the parent');
  assert.equal(view.fieldLimit(200), 280);
  update('text-input', { stack: true, maxWidth: 150 });
  assert.equal(view.fieldLimit(200), 150);
  update('text-input', { fieldWidth: 52 });
  assert.equal(view.textFieldMaxWidth(), 52, 'fieldWidth caps the text-input width');
  assert.equal(view.textFieldMinWidth(), 0, 'fieldWidth allows the text-input to shrink in narrow containers');
  update('text-input', { fieldWidth: 150, maxWidth: 96 });
  assert.equal(view.textFieldMaxWidth(), 96, 'smaller valid maxWidth still caps fieldWidth');
  update('text-input', { fieldWidth: 52, maxWidth: 200 });
  assert.equal(view.textFieldMaxWidth(), 52, 'fieldWidth caps a larger valid maxWidth');
  update('text-input', { fieldWidth: 720 });
  assert.equal(view.textFieldMaxWidth(), 720, 'fieldWidth 720 without maxWidth uses fieldWidth');
  assert.equal(view.textFieldMinWidth(), 0);
  update('text-input', { maxWidth: 200 });
  assert.equal(view.textFieldMaxWidth(), 200, 'old wire maxWidth path unchanged');
  assert.equal(view.textFieldMinWidth(), 120, 'old wire minWidth default unchanged');
  update('text-input');
  assert.equal(view.textFieldMaxWidth(), 200, 'old wire fallback maxWidth unchanged');
  assert.equal(view.textFieldMinWidth(), 120, 'old wire fallback minWidth unchanged');
  assert.equal(slot.editRevision, revision, 'visual updates must not invalidate the active draft');
  update('link');
  view.LinkContent();
  assert.equal(slot.visual, undefined);
  assert.deepEqual([attrs.height, attrs.fontSize, attrs.padding.left, attrs.borderRadius], [28, 12, 10, 8]);
  // Replay real slot updates: ghost hover and press must survive equivalent refreshes but clear on state loss.
  const hoverInk = 'app.color.desktop_surface_label_primary';
  const idleInk = 'app.color.desktop_surface_label_secondary';
  const activeFill = 'app.color.desktop_surface_active';
  const render = kind => { if (kind === 'link') { view.LinkContent(); } else { view.ButtonContent(); } };
  const press = kind => { render(kind); attrs.onHover(true); attrs.onTouch({ type: 1 }); render(kind); };
  for (const kind of ['button', 'link']) {
    update(kind, { tone: 'ghost' });
    render(kind);
    attrs.onHover(true);
    render(kind);
    assert.equal(attrs.fontColor, hoverInk, 'ghost ' + kind + ' hover ink');
    attrs.onTouch({ type: 1 });
    render(kind);
    assert.equal(attrs.backgroundColor, activeFill, 'ghost ' + kind + ' press fill');
    update(kind, { tone: 'ghost' });
    render(kind);
    assert.equal(attrs.backgroundColor, activeFill, 'ghost ' + kind + ' keeps press on equivalent update');
    assert.equal(attrs.fontColor, hoverInk);
    assert.equal(slot.hoveredControl, kind);
    assert.equal(slot.linkPressed, true);
    for (const flag of ['disabled', 'readOnly', 'loading']) {
      press(kind);
      assert.equal(attrs.backgroundColor, activeFill);
      update(kind, { tone: 'ghost' }, [flag]);
      assert.equal(slot.hoveredControl, '');
      assert.equal(slot.linkPressed, false);
      if (flag === 'disabled') {
        render(kind);
        assert.equal(attrs.enabled, false, 'ghost ' + kind + ' disabled must disable');
        assert.equal(attrs.opacity, 0.4, 'ghost ' + kind + ' disabled opacity');
      }
      update(kind, { tone: 'ghost' });
      render(kind);
      assert.equal(attrs.backgroundColor, 'clear', flag + ' restore must not revive hover or press');
      assert.equal(attrs.fontColor, idleInk, flag + ' restore must restore ghost ink');
    }
    const other = kind === 'button' ? 'link' : 'button';
    press(kind);
    update(other, { tone: 'ghost' });
    assert.equal(slot.hoveredControl, '', kind + ' to ' + other + ' must clear hover');
    assert.equal(slot.linkPressed, false, kind + ' to ' + other + ' must clear press');
    render(other);
    assert.equal(attrs.backgroundColor, 'clear');
    assert.equal(attrs.fontColor, idleInk);
  }
  update('button', { tone: 'ghost' });
  press('button');
  update('button', { tone: 'filled' });
  assert.equal(slot.hoveredControl, '', 'tone change must clear hover');
  assert.equal(slot.linkPressed, false, 'tone change must clear press');
  render('button');
  assert.equal(attrs.backgroundColor, 'app.color.desktop_surface_layer3');
  update('button', { tone: 'ghost' });
  render('button');
  assert.equal(attrs.backgroundColor, 'clear', 'tone change must not revive ghost hover or press');
  assert.equal(attrs.fontColor, idleInk);

  // R190 stock toolbar button: idle/hover fill, label-primary ink, transparent border, disabled 0.4.
  update('button', { tone: 'toolbar' });
  view.hoverControl('button', false);
  view.ButtonContent();
  assert.equal(attrs.backgroundColor, 'app.color.desktop_plugin_toolbar_fill', 'toolbar idle fill');
  assert.equal(attrs.fontColor, 'app.color.desktop_surface_label_primary', 'toolbar label-primary ink');
  assert.equal(attrs.border.color, 'clear', 'toolbar border must be transparent');
  assert.equal(attrs.opacity, 1, 'editable toolbar opacity');
  attrs.onHover(true);
  view.ButtonContent();
  assert.equal(attrs.backgroundColor, 'app.color.desktop_plugin_toolbar_hover', 'toolbar hover fill');
  assert.equal(attrs.fontColor, 'app.color.desktop_surface_label_primary', 'toolbar hover ink');
  assert.equal(attrs.border.color, 'clear', 'toolbar hover border must be transparent');
  update('button', { tone: 'toolbar' }, ['disabled']);
  attrs.onHover(true);
  view.ButtonContent();
  assert.equal(slot.hoveredControl, '', 'disabled toolbar must ignore hover');
  assert.equal(attrs.backgroundColor, 'app.color.desktop_plugin_toolbar_fill', 'disabled toolbar keeps idle fill');
  assert.equal(attrs.fontColor, 'app.color.desktop_surface_label_primary', 'disabled toolbar keeps label-primary ink');
  assert.equal(attrs.border.color, 'clear', 'disabled toolbar border must be transparent');
  assert.equal(attrs.opacity, 0.4, 'toolbar disabled opacity');
  assert.equal(attrs.enabled, false, 'toolbar disabled must disable');

  // R271 measured outline overlay: no draw before Button reports a finite positive vp size,
  // measured width/height (never 100%) to avoid tablet horizontal spill, follow re-measure,
  // keep 1 physical px stroke inside the 0.5vp placeholder + radius/color/hit/a11y/focus.
  assert.equal(typeof view.renderButton, 'function', 'outline test must drive the real build() button dispatch');
  assert.equal(view[outlineWidthField], 0, 'outline width state must start unmeasured');
  assert.equal(view[outlineHeightField], 0, 'outline height state must start unmeasured');
  const outlineStroke = (expectedWidth, expectedHeight, expectedColor, label) => {
    assert.equal(rows.length, 2, label + ' must execute ButtonOutlineStroke overlay');
    const outer = rows[0];
    const inner = rows[1];
    assert.equal(outer.attrs.width, expectedWidth,
      label + ' stroke wrapper width must equal measured Button width (never 100%)');
    assert.equal(outer.attrs.height, expectedHeight,
      label + ' stroke wrapper height must equal measured Button height (never 100%)');
    assert.equal(typeof outer.attrs.width, 'number', label + ' stroke wrapper width must be numeric vp');
    assert.equal(typeof outer.attrs.height, 'number', label + ' stroke wrapper height must be numeric vp');
    assert.equal(outer.attrs.padding, 0.5, label + ' stroke wrapper keeps 0.5vp inset');
    assert.equal(outer.attrs.hitTestBehavior, HitTestMode.None,
      label + ' stroke must not intercept hit testing');
    assert.equal(outer.attrs.accessibilityLevel, 'no',
      label + ' stroke must stay out of accessibility tree');
    assert.deepEqual([inner.attrs.width, inner.attrs.height, inner.attrs.borderRadius],
      ['100%', '100%', attrs.borderRadius], label + ' stroke inner radius must match button radius');
    assert.equal(inner.attrs.border.width, 1 / device.density,
      label + ' stroke must be exactly 1 physical pixel');
    assert.equal(inner.attrs.border.width * device.density, 1,
      label + ' stroke physical pixel width');
    assert.equal(inner.attrs.border.color, expectedColor, label + ' stroke color');
  };
  const renderButtonFresh = () => {
    for (const key of Object.keys(attrs)) { delete attrs[key]; }
    rows.length = 0;
    view.renderButton();
  };
  const measureOutlineArea = (width, height) => {
    assert.equal(typeof attrs[measureHook], 'function',
      'outline button must register ' + measureHook + ' for measured size');
    attrs[measureHook]({ width: 0, height: 0 }, { width, height });
  };

  // R198/R271 stock outline button: transparent idle fill, label-primary ink, transparent 0.5vp outer
  // placeholder, visible 1px inset stroke from ButtonOutlineStroke overlay (mock px2vp);
  // hover only lifts the fill; disabled keeps the idle fill and ignores hover (0.4 / disabled).
  update('button', { tone: 'outline' });
  view.hoverControl('button', false);
  renderButtonFresh();
  assert.equal(attrs.backgroundColor, 'clear', 'outline idle fill must be transparent');
  assert.equal(attrs.fontColor, 'app.color.desktop_surface_label_primary', 'outline label-primary ink');
  assert.equal(attrs.border.color, 'clear', 'outline outer border must be transparent');
  assert.equal(attrs.border.width, 0.5, 'outline outer border keeps 0.5vp placeholder');
  assert.equal(attrs.opacity, 1, 'editable outline opacity');
  assert.equal(attrs.enabled, true, 'editable outline enabled');
  assert.deepEqual([attrs.height, attrs.fontSize, attrs.padding.left, attrs.borderRadius],
    [36, 14, 14, 12], 'outline layout metrics must keep stock button layout');
  assert.equal(rows.length, 0, 'unmeasured outline must not draw ButtonOutlineStroke overlay');
  assert.equal(typeof attrs[measureHook], 'function',
    'outline button must register ' + measureHook + ' size measurement');
  assert.equal(typeof attrs.onDisAppear, 'function', 'outline button must clear measurement on disappear');
  // Pre-measure invalid/partial areas must stay unmeasured and never draw.
  for (const [w, h] of [[0, 36], [160, 0], [-160, 36], [160, -1], [NaN, 36], [160, NaN],
    [Infinity, 36], [160, -Infinity], [undefined, 36], [160, undefined]]) {
    measureOutlineArea(w, h);
    renderButtonFresh();
    assert.equal(rows.length, 0,
      'invalid pre-measure area ' + String(w) + 'x' + String(h) + ' must not draw');
  }
  assert.equal(view[outlineWidthField], 0, 'invalid pre-measure width must not be stored');
  assert.equal(view[outlineHeightField], 0, 'invalid pre-measure height must not be stored');
  const outlineBox = attrs.focusBox;
  assert.ok(outlineBox && outlineBox !== sharedFocusBox, 'outline must select its own zero-margin focus box');
  assert.deepEqual(outlineBox.margin, { unit: 'vp', value: 0 },
    'outline focus ring must use zero margin (outline-offset: 0)');
  assert.equal(outlineBox.strokeWidth, sharedFocusBox.strokeWidth,
    'outline focus ring must keep shared 2vp stroke width');
  assert.equal(outlineBox.strokeColor, sharedFocusBox.strokeColor,
    'outline focus ring must keep shared business-primary stroke color');
  // First real Button measurement (160x36): overlay draws at the exact measured size.
  const measureBefore = measureCalls;
  measureOutlineArea(160, 36);
  assert.equal(measureCalls, measureBefore + 1, 'outline size callback must reach measureOutlineButton');
  assert.equal(view[outlineWidthField], 160, measureHook + ' must cache measured Button width');
  assert.equal(view[outlineHeightField], 36, measureHook + ' must cache measured Button height');
  renderButtonFresh();
  outlineStroke(160, 36, 'app.color.desktop_hairline_l3', 'outline measured 160x36');
  assert.equal(attrs.focusBox, outlineBox, 'outline focus box must stay cached across renders');
  attrs.onHover(true);
  renderButtonFresh();
  assert.equal(attrs.backgroundColor, 'app.color.desktop_surface_hover', 'outline hover fill');
  assert.equal(attrs.fontColor, 'app.color.desktop_surface_label_primary', 'outline hover keeps label-primary ink');
  assert.equal(attrs.border.color, 'clear', 'outline hover outer border stays transparent');
  outlineStroke(160, 36, 'app.color.desktop_hairline_l3', 'outline hover');
  assert.equal(attrs.focusBox, outlineBox, 'outline focus box must stay cached across renders');
  update('button', { tone: 'outline' }, ['disabled']);
  attrs.onHover(true);
  renderButtonFresh();
  assert.equal(slot.hoveredControl, '', 'disabled outline must ignore hover');
  assert.equal(attrs.backgroundColor, 'clear', 'disabled outline keeps idle fill');
  assert.equal(attrs.fontColor, 'app.color.desktop_surface_label_primary', 'disabled outline keeps label-primary ink');
  assert.equal(attrs.border.color, 'clear', 'disabled outline outer border stays transparent');
  assert.equal(attrs.opacity, 0.4, 'outline disabled opacity');
  assert.equal(attrs.enabled, false, 'outline disabled must disable');
  outlineStroke(160, 36, 'app.color.desktop_hairline_l3', 'disabled outline');
  assert.equal(attrs.focusBox, outlineBox, 'disabled outline keeps the zero-margin focus box');
  // Another real Button measurement (211.5x40, fractional tablet width): overlay follows Button.
  update('button', { tone: 'outline', radius: 8 });
  view.hoverControl('button', false);
  renderButtonFresh();
  outlineStroke(160, 36, 'app.color.desktop_hairline_l3', 'outline before remeasure');
  measureOutlineArea(211.5, 40);
  assert.equal(view[outlineWidthField], 211.5, measureHook + ' must update measured Button width');
  assert.equal(view[outlineHeightField], 40, measureHook + ' must update measured Button height');
  renderButtonFresh();
  outlineStroke(211.5, 40, 'app.color.desktop_hairline_l3', 'outline remeasured 211.5x40');
  // Invalid areas after a valid measurement must keep the last measured size.
  for (const [w, h] of [[0, 40], [-211.5, 40], [NaN, 40], [Infinity, 40],
    [211.5, 0], [211.5, -40], [211.5, NaN], [211.5, undefined]]) {
    measureOutlineArea(w, h);
  }
  renderButtonFresh();
  outlineStroke(211.5, 40, 'app.color.desktop_hairline_l3', 'outline keeps last valid measurement');

  // R271 outline stroke color protocol: omitted/L3, L2, danger, danger-soft, none; radius hint propagates.
  for (const [borderHint, expectedColor] of [
    [undefined, 'app.color.desktop_hairline_l3'],
    ['l3', 'app.color.desktop_hairline_l3'],
    ['l2', 'app.color.desktop_hairline_l2'],
    ['danger', 'app.color.desktop_state_error_primary'],
    ['danger-soft', 'app.color.desktop_plugin_remove_border'],
    ['none', 'clear']
  ]) {
    device.density = 3;
    const visual = { tone: 'outline', radius: 8 };
    if (borderHint !== undefined) { visual.outlineBorder = borderHint; }
    update('button', visual);
    view.hoverControl('button', false);
    renderButtonFresh();
    assert.equal(attrs.border.color, 'clear',
      'outline ' + String(borderHint) + ' outer border must be transparent');
    assert.equal(attrs.borderRadius, 8, 'outline radius hint kept');
    outlineStroke(211.5, 40, expectedColor, 'outline border ' + String(borderHint));
    assert.equal(rows[1].attrs.borderRadius, 8,
      'outline border ' + String(borderHint) + ' inner radius follows hint');
  }
  // Mocked px2vp: inner stroke stays 1 physical px at every display density.
  for (const density of [1, 2, 2.75, 3]) {
    device.density = density;
    update('button', { tone: 'outline', radius: 12 });
    view.hoverControl('button', false);
    renderButtonFresh();
    outlineStroke(211.5, 40, 'app.color.desktop_hairline_l3', 'outline @' + density + 'x');
    assert.equal(rows[1].attrs.border.width * density, 1,
      'outline @' + density + 'x must stay 1 physical px');
    assert.equal(rows[0].attrs.padding, 0.5, 'outline @' + density + 'x wrapper inset stays 0.5vp');
    assert.deepEqual([rows[0].attrs.width, rows[0].attrs.height], [211.5, 40],
      'outline @' + density + 'x wrapper keeps measured Button size');
  }
  device.density = 3;
  // Leaving the tree drops the cached measurement until the next real size callback.
  assert.equal(typeof attrs.onDisAppear, 'function', 'outline button must clear measurement on disappear');
  attrs.onDisAppear();
  assert.equal(view[outlineWidthField], 0, 'disappear must clear cached outline width');
  assert.equal(view[outlineHeightField], 0, 'disappear must clear cached outline height');
  renderButtonFresh();
  assert.equal(rows.length, 0, 'outline must not draw after measurement cleared on disappear');
  // Re-measure 160x36 restores the stroke at the new Button size.
  measureOutlineArea(160, 36);
  renderButtonFresh();
  outlineStroke(160, 36, 'app.color.desktop_hairline_l3', 'outline re-measured after disappear');
  // Other button tones keep old chrome, never draw outline, and size callbacks must not measure.
  const renderButtonSource = extractMethod(source, 'private ButtonContent(');
  assert.ok(renderButtonSource.includes('onSizeChange(') || renderButtonSource.includes('onAreaChange('),
    'ButtonContent must keep its size measurement hook');
  assert.equal(typeof attrs[measureHook], 'function', 'outline size callback must have been captured');
  const staleOutlineMeasure = attrs[measureHook];
  for (const tone of ['primary', 'ghost', 'toolbar', 'filled', 'danger', 'badge']) {
    const before = measureCalls;
    update('button', { tone });
    renderButtonFresh();
    assert.equal(rows.length, 0, tone + ' button must not execute outline stroke');
    assert.equal(typeof attrs[measureHook], 'function',
      tone + ' button must keep the shared ' + measureHook + ' callback');
    attrs[measureHook]({ width: 160, height: 36 }, { width: 999, height: 999 });
    assert.equal(measureCalls, before, tone + ' size callback must not measure outline state');
    const directBefore = measureCalls;
    view.measureOutlineButton({ width: 999, height: 999 });
    assert.equal(measureCalls, directBefore + 1, 'direct measureOutlineButton call reaches wrapper');
    assert.equal(view[outlineWidthField], 160, tone + ' measureOutlineButton must not write outline width');
    assert.equal(view[outlineHeightField], 36, tone + ' measureOutlineButton must not write outline height');
    staleOutlineMeasure({ width: 160, height: 36 }, { width: 999, height: 999 });
    assert.equal(view[outlineWidthField], 160, tone + ' stale outline callback must not write outline width');
    assert.equal(view[outlineHeightField], 36, tone + ' stale outline callback must not write outline height');
    assert.equal(attrs.focusBox, sharedFocusBox, tone + ' button must keep the shared inset focus box');
    assert.deepEqual(attrs.focusBox.margin, sharedFocusBox.margin,
      tone + ' button must keep the inset (-2vp) focus margin');
  }
  assert.equal(view[outlineWidthField], 160, 'normal tones must not corrupt cached outline width');
  assert.equal(view[outlineHeightField], 36, 'normal tones must not corrupt cached outline height');
  update('button', { tone: 'outline' });
  view.hoverControl('button', false);
  renderButtonFresh();
  outlineStroke(160, 36, 'app.color.desktop_hairline_l3', 'outline after normal tone keeps measured size');
  update('link', { tone: 'outline' });
  rows.length = 0;
  view.ButtonOutlineStroke();
  assert.equal(rows.length, 0, 'non-button control must not execute outline stroke');
  update('button', { tone: 'ghost' });
  view.hoverControl('button', false);
  view.ButtonContent();
  assert.equal(attrs.backgroundColor, 'clear', 'ghost button idle fill unchanged');
  assert.equal(attrs.fontColor, idleInk, 'ghost button idle ink unchanged');
  attrs.onHover(true);
  view.ButtonContent();
  assert.equal(attrs.backgroundColor, 'app.color.desktop_surface_hover', 'ghost hover keeps surface hover');
  assert.equal(attrs.fontColor, hoverInk, 'ghost hover ink unchanged');
  attrs.onTouch({ type: 1 });
  view.ButtonContent();
  assert.equal(attrs.backgroundColor, activeFill, 'ghost press fill unchanged');

  // neutralTint filled button: neutral fill/hover, border stays hairline l3 on hover.
  update('button', { tone: 'filled', neutralTint: true });
  view.hoverControl('button', false);
  view.ButtonContent();
  assert.equal(attrs.backgroundColor, 'app.color.desktop_plugin_neutral_fill',
    'neutralTint filled button idle fill');
  attrs.onHover(true);
  view.ButtonContent();
  assert.equal(attrs.backgroundColor, 'app.color.desktop_plugin_neutral_hover',
    'neutralTint filled button hover fill');
  assert.equal(attrs.border.color, 'app.color.desktop_hairline_l3',
    'neutralTint filled button hover border must stay hairline l3');

  // Disabled opacity: visual.disabledOpacity=50 → 0.5, missing → 0.4, editable unaffected.
  for (const kind of ['button', 'link']) {
    update(kind, { tone: 'filled', disabledOpacity: 50 }, ['disabled']);
    render(kind);
    assert.equal(attrs.opacity, 0.5, kind + ' disabledOpacity=50 must render 0.5');
    update(kind, { tone: 'filled' }, ['disabled']);
    render(kind);
    assert.equal(attrs.opacity, 0.4, kind + ' disabled without disabledOpacity falls back 0.4');
    update(kind, { tone: 'filled', disabledOpacity: 50 });
    render(kind);
    assert.equal(attrs.opacity, 1, kind + ' editable must ignore disabledOpacity');
  }

  // select neutralTint: neutral fill stays on idle and hover; plain select keeps layer3/surface hover.
  update('select', { neutralTint: true });
  view.hoverControl('select', false);
  assert.equal(view.controlFill('select'), 'app.color.desktop_plugin_neutral_fill',
    'neutralTint select idle fill');
  view.hoverControl('select', true);
  assert.equal(view.controlFill('select'), 'app.color.desktop_plugin_neutral_fill',
    'neutralTint select hover keeps neutral fill');
  update('select');
  view.hoverControl('select', false);
  assert.equal(view.controlFill('select'), 'app.color.desktop_surface_layer3',
    'plain select idle keeps layer3');
  view.hoverControl('select', true);
  assert.equal(view.controlFill('select'), 'app.color.desktop_surface_hover',
    'plain select hover keeps surface hover');
  view.hoverControl('select', false);

  // Replay real select slot updates: stale menus opened before A→B→A or editability toggles must die,
  // equivalent refreshes keep fresh menus usable, and non-select editRevision stays untouched.
  const selectView = new View();
  const selectSlot = selectView.slot = new Slot();
  const selectedEvents = [];
  selectView.onNodeAction = (nodeId, type, value) => selectedEvents.push([nodeId, type, value]);
  const choiceOptions = [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }];
  const applySelect = (value, options, state = []) => {
    const node = { id: 'sel', kind: 'select', parentId: '', value, options, state };
    selectSlot.applyRow({ node, control: protocol.compatControlOf('select'), depth: 1, inCard: true,
      cardFirst: true, label: 'Mode', description: '', cardId: 'card', cardLast: false });
  };
  applySelect('a', choiceOptions);
  assert.equal(selectView.selectedLabel(), 'A');
  const oldChoiceMenu = selectView.choiceItems();
  applySelect('b', choiceOptions);
  applySelect('a', choiceOptions);
  oldChoiceMenu[1].action();
  assert.equal(selectedEvents.length, 0, 'select A→B→A must reject stale menu callbacks');
  assert.deepEqual(Array.from(selectView.choiceItems(), item => [item.label, item.selected]),
    [['A', true], ['B', false]]);
  selectView.choiceItems()[1].action();
  assert.deepEqual(selectedEvents, [['sel', 'select', 'b']],
    'fresh menu after A→B→A must still emit');
  selectedEvents.length = 0;
  const equivalentMenu = selectView.choiceItems();
  applySelect('a', choiceOptions.map(item => ({ value: item.value, label: item.label })));
  selectView.choiceItems()[1].action();
  assert.deepEqual(selectedEvents, [['sel', 'select', 'b']],
    'equivalent refresh must allow fresh menu selection');
  selectedEvents.length = 0;
  equivalentMenu[1].action();
  assert.deepEqual(selectedEvents, [['sel', 'select', 'b']],
    'menu opened before equivalent refresh must still emit');
  for (const flag of ['disabled', 'readOnly', 'loading']) {
    applySelect('a', choiceOptions);
    selectedEvents.length = 0;
    const staleMenu = selectView.choiceItems();
    applySelect('a', choiceOptions, [flag]);
    staleMenu[1].action();
    assert.equal(selectedEvents.length, 0, flag + ' must reject stale menu callbacks');
    applySelect('a', choiceOptions);
    staleMenu[1].action();
    assert.equal(selectedEvents.length, 0, flag + ' restore must keep old menu stale');
    selectView.choiceItems()[1].action();
    assert.deepEqual(selectedEvents, [['sel', 'select', 'b']],
      flag + ' restore must allow fresh menu selection');
  }
  selectedEvents.length = 0;
  applySelect('a', choiceOptions, ['disabled']);
  const disabledMenu = selectView.choiceItems();
  applySelect('a', choiceOptions);
  disabledMenu[1].action();
  assert.equal(selectedEvents.length, 0, 'restore must not revive a menu opened while disabled');
  selectView.hoverControl('select', true);
  assert.equal(selectSlot.hoveredControl, 'select');
  assert.equal(selectView.controlFill('select'), 'app.color.desktop_surface_hover');
  applySelect('a', undefined);
  assert.equal(selectSlot.hoveredControl, '', 'clearing select options must clear stale hover');
  assert.equal(selectView.controlFill('select'), 'app.color.desktop_surface_layer3');
  const editSlot = new Slot();
  const applyText = (value, state = []) => {
    const node = { id: 'txt', kind: 'text-input', parentId: '', value, state };
    editSlot.applyRow({ node, control: protocol.compatControlOf('text-input'), depth: 1, inCard: true,
      cardFirst: true, label: 'Field', description: '', cardId: 'card', cardLast: false });
  };
  applyText('draft');
  const textRevision = editSlot.editRevision;
  applyText('draft');
  for (const flag of ['disabled', 'readOnly', 'loading']) {
    applyText('draft', [flag]);
    applyText('draft');
  }
  assert.equal(editSlot.editRevision, textRevision,
    'select invalidation must not bump non-select editRevision');

  // Icon-only ordinary button: 16×16 resources by whitelist key, a11y label kept, text fallback.
  const applyButtonNode = (label, a11yLabel, visual) => {
    const node = { id: 'a', kind: 'button', parentId: '', state: [], visual };
    if (a11yLabel !== undefined) { node.a11yLabel = a11yLabel; }
    slot.applyRow({ node, control: protocol.compatControlOf('button'), depth: 1, inCard: true,
      cardFirst: true, label, description: '', cardId: 'card', cardLast: false });
  };
  for (const [icon, resource] of [
    ['close-outline', 'app.media.dsh_dock_close'],
    ['plus-outline', 'app.media.dsh_reference_menu_plus'],
    ['search-outline', 'app.media.dsh_workspace_search_outline']
  ]) {
    applyButtonNode('', 'Close panel', { icon });
    images.length = 0;
    texts.length = 0;
    view.ButtonContent();
    assert.equal(images.length, 1, icon + ' must render exactly one icon');
    assert.equal(images[0].src, resource, icon + ' resource mapping');
    assert.deepEqual([images[0].attrs.width, images[0].attrs.height, images[0].attrs.supportSvg2,
      images[0].attrs.accessibilityLevel, images[0].attrs.draggable],
      [16, 16, true, 'no', false], icon + ' icon metrics');
    assert.equal(images[0].attrs.colorFilter, view.buttonFontColor(), icon + ' icon ink');
    assert.equal(texts.length, 0, icon + ' icon-only button must not render text');
    assert.equal(attrs.accessibilityText, 'Close panel', icon + ' button keeps a11yLabel');
    assert.equal(attrs.accessibilityDescription, '');
  }
  applyButtonNode('Save', 'Save changes', { icon: 'theme-close' });
  images.length = 0;
  texts.length = 0;
  view.ButtonContent();
  assert.equal(images.length, 0, 'unknown/theme icon must fall back to text');
  assert.deepEqual(texts, ['Save'], 'unknown icon keeps text label');
  assert.equal(attrs.accessibilityText, 'Save changes');
  applyButtonNode('', 'Restore item', { icon: 'close-outline' });
  images.length = 0;
  view.ButtonContent();
  assert.equal(images.length, 1, 'known icon renders before removal');
  applyButtonNode('Restore', 'Restore item', undefined);
  images.length = 0;
  texts.length = 0;
  view.ButtonContent();
  assert.equal(images.length, 0, 'removed icon must fall back to text');
  assert.deepEqual(texts, ['Restore'], 'removed icon restores label');
  assert.equal(attrs.accessibilityText, 'Restore item');
  update('link', { icon: 'close-outline' });
  images.length = 0;
  texts.length = 0;
  view.LinkContent();
  assert.equal(images.length, 0, 'link must not render button icon');
  assert.equal(buttonCall.content, 'item', 'link keeps text label');

  // R187 disclosure summary button: controlled chevron resource, state announcement separate from visible label.
  const chrome = () => ({ height: attrs.height, fontSize: attrs.fontSize, fontWeight: attrs.fontWeight,
    padding: attrs.padding, borderRadius: attrs.borderRadius, backgroundColor: attrs.backgroundColor,
    fontColor: attrs.fontColor, border: attrs.border, opacity: attrs.opacity, enabled: attrs.enabled });
  const styled = { tone: 'primary', weight: 560, pad: 13, radius: 8, height: 33, row: 1 };
  applyButtonNode('Advanced', undefined, styled);
  view.hoverControl('button', false);
  view.ButtonContent();
  const plainChrome = chrome();
  applyButtonNode('▸ Advanced', undefined, { ...styled, disclosureOpen: false, disclosureChevron: true });
  images.length = 0;
  texts.length = 0;
  view.ButtonContent();
  assert.deepEqual(texts, ['Advanced'], 'closed summary strips legacy marker from visible label');
  assert.equal(images.length, 1, 'closed summary renders controlled chevron');
  assert.equal(images[0].src, 'app.media.dsh_plugin_disclosure_chevron', 'summary chevron resource');
  assert.deepEqual([images[0].attrs.width, images[0].attrs.height, images[0].attrs.supportSvg2,
    images[0].attrs.draggable, images[0].attrs.accessibilityLevel], [20, 20, true, false, 'no'], 'chevron metrics');
  assert.equal(images[0].attrs.rotate.angle, 0, 'closed chevron points down');
  assert.equal(images[0].attrs.colorFilter, 'app.color.desktop_surface_label_tertiary', 'closed chevron ink');
  assert.equal(attrs.accessibilityText, 'Advanced', 'summary accessible name');
  assert.equal(attrs.accessibilityStateDescription, 'app.string.desktop_a11y_section_collapsed',
    'collapsed state announced separately');
  assert.deepEqual(chrome(), plainChrome, 'disclosure hints preserve button chrome');
  attrs.onHover(true);
  images.length = 0;
  view.ButtonContent();
  assert.equal(images[0].attrs.colorFilter, 'app.color.desktop_surface_label_primary', 'hovered chevron ink');
  applyButtonNode('▾ Advanced', undefined, { ...styled, disclosureOpen: true, disclosureChevron: true });
  images.length = 0;
  texts.length = 0;
  view.hoverControl('button', false);
  view.ButtonContent();
  assert.deepEqual(texts, ['Advanced'], 'open summary strips legacy marker from visible label');
  assert.equal(images.length, 1, 'open summary keeps controlled chevron');
  assert.equal(images[0].attrs.rotate.angle, 180, 'open chevron is rotated 180');
  assert.equal(attrs.accessibilityText, 'Advanced', 'open summary accessible name');
  assert.equal(attrs.accessibilityStateDescription, 'app.string.desktop_a11y_section_expanded',
    'expanded state announced separately');
  assert.deepEqual(chrome(), plainChrome, 'open disclosure hints preserve button chrome');
  applyButtonNode('▸ Advanced', 'Remote section', { ...styled, disclosureOpen: false, disclosureChevron: true });
  images.length = 0;
  texts.length = 0;
  view.ButtonContent();
  assert.deepEqual(texts, ['Advanced'], 'visible label stays independent from a11y label');
  assert.equal(attrs.accessibilityText, 'Remote section', 'summary keeps explicit a11y label');
  assert.equal(attrs.accessibilityStateDescription, 'app.string.desktop_a11y_section_collapsed',
    'explicit a11y label must not swallow state announcement');
  update('button', { ...styled, disclosureOpen: false, disclosureChevron: true }, ['disabled']);
  view.hoverControl('button', true);
  images.length = 0;
  view.ButtonContent();
  assert.equal(images[0].attrs.colorFilter, 'app.color.desktop_surface_label_tertiary',
    'disabled chevron keeps tertiary ink');
  applyButtonNode('▸ Advanced', undefined, undefined);
  images.length = 0;
  texts.length = 0;
  view.ButtonContent();
  assert.equal(images.length, 0, 'legacy button must not render chevron');
  assert.deepEqual(texts, ['▸ Advanced'], 'legacy button keeps prefixed label');
  assert.equal(attrs.accessibilityText, '▸ Advanced', 'legacy accessible name');
  assert.equal(attrs.accessibilityStateDescription, undefined, 'legacy button has no state announcement');
  applyButtonNode('▾ Advanced', undefined, { disclosureOpen: true, disclosureChevron: false });
  images.length = 0;
  texts.length = 0;
  view.ButtonContent();
  assert.equal(images.length, 0, 'summary without chevron hint keeps text marker');
  assert.deepEqual(texts, ['▾ Advanced'], 'non-chevron summary keeps legacy label');
  assert.equal(attrs.accessibilityText, 'Advanced', 'generic summary announces the title without the marker');
  assert.equal(attrs.accessibilityStateDescription, 'app.string.desktop_a11y_section_expanded',
    'generic summary also announces its state');
  applyButtonNode('Advanced', undefined, { disclosureChevron: true });
  images.length = 0;
  texts.length = 0;
  view.ButtonContent();
  assert.equal(images.length, 0, 'chevron without disclosureOpen must not render');
  update('link', { disclosureOpen: true, disclosureChevron: true });
  images.length = 0;
  texts.length = 0;
  view.LinkContent();
  assert.equal(images.length, 0, 'link must not render disclosure chevron');
  assert.equal(buttonCall.content, 'item', 'link keeps text label');
}

function testControlStates(source) {
  const methods = ['controlFill', 'hoverControl', 'onLinkTouch']
    .map(name => extractMethod(source, 'private ' + name + '(')).join('\n');
  const TouchType = { Down: 0, Move: 1, Up: 2, Cancel: 3 };
  const View = vm.runInNewContext(sanitizeTs('(class View { ' + methods + ' })'),
    { $r: name => name.slice('app.color.'.length), Color: { Transparent: 'clear' }, TouchType });
  const view = new View();
  const slot = view.slot = { semantic: 'secondary', isEditable() { return !this.disabled && !this.readOnly && !this.loading; } };
  for (const name of ['button', 'link', 'select', 'retry', 'openOriginal']) {
    const idle = name === 'select' ? 'desktop_surface_layer3' : 'clear';
    assert.equal(view.controlFill(name), idle);
    view.hoverControl(name, true);
    assert.equal(view.controlFill(name), 'desktop_surface_hover');
    for (const flag of ['disabled', 'readOnly', 'loading']) {
      slot[flag] = true;
      assert.equal(view.controlFill(name), idle);
      slot[flag] = false;
    }
    view.hoverControl(name, false);
    assert.equal(view.controlFill(name), idle);
  }
  slot.semantic = 'primary';
  view.hoverControl('button', true);
  assert.equal(view.controlFill('button'), 'desktop_approval_primary_hover');
  slot.disabled = true;
  assert.equal(view.controlFill('button'), 'desktop_action_fill');
  view.hoverControl('link', true);
  slot.disabled = false;
  assert.equal(view.controlFill('link'), 'clear');
  view.hoverControl('retry', true);
  view.hoverControl('openOriginal', true);
  view.hoverControl('retry', false);
  assert.equal(view.controlFill('openOriginal'), 'desktop_surface_hover');
  assert.equal(view.controlFill('retry'), 'clear');
  view.hoverControl('link', true);
  for (const end of [TouchType.Up, TouchType.Cancel]) {
    view.onLinkTouch(TouchType.Down);
    view.onLinkTouch(TouchType.Move);
    assert.equal(view.controlFill('link'), 'desktop_surface_active');
    view.onLinkTouch(end);
    assert.equal(view.controlFill('link'), 'desktop_surface_hover');
  }
}

async function validateDynamic(src, problems) {
  const push = (tag, msg) => { problems.push(`${tag} ${msg}`); };
  const core = loadCore(src.coordinator, src.protocol);
  const { coord, protocol } = core;

  try {
    testVisualHints(src.view, protocol, src.focus);
  } catch (error) {
    push('[VISUAL]', error.message);
  }
  try {
    const menuSource = extractMethod(src.options, 'export function desktopFieldMenuOptions(');
    const deviceInfo = { sdkApiVersion: 26 };
    const menu = vm.runInNewContext(sanitizeTs(menuSource + '\n;desktopFieldMenuOptions'), {
      deviceInfo, LengthMetrics: { vp: n => n }, Placement: { BottomLeft: 'start' },
      desktopMenuOptions: placement => ({ placement, systemMaterial: 'fixture' })
    });
    const wide = menu(true, 27);
    assert.equal(wide.anchorPosition.x, -4);
    assert.equal(wide.anchorPosition.y, 31);
    assert.equal(wide.maxHeight, 232);
    assert.equal(wide.systemMaterial, 'fixture');
    assert.equal(menu(false, 27).anchorPosition, undefined);
    deviceInfo.sdkApiVersion = 19;
    assert.equal(menu(true, 27).anchorPosition, undefined);
    deviceInfo.sdkApiVersion = 23;
    assert.equal(menu(true, 27).maxHeight, undefined);
    assert.equal(menu(true, 34).anchorPosition.y, 38);
    checkChoiceMenuWidth(src.view, src.options);
    testControlStates(src.view);
  } catch (error) {
    push('[POINTER]', error.message);
  }
  try {
    await testEditRejection(src, core);
  } catch (error) {
    push('[INPUT]', 'edit rejection: ' + error.message);
  }

  // ── 1) 协议 flags 往返 ──
  try {
    const made = protocol.compatMakeAction(SURFACE_ID, 7, 'inp1', 'edit', '你好', undefined,
      { commit: false, composing: true, focus: false, blur: false });
    if (made.commit !== false || made.composing !== true || made.focus !== false || made.blur !== false) {
      push('[MAPPING]', 'compatMakeAction 未写入 R54 标志');
    }
    const text = JSON.stringify(made);
    const rawAction = JSON.stringify(Object.assign({ generation: 0 }, made));
    const parsed = protocol.compatParseAction(rawAction);
    if (!parsed.ok || parsed.action.commit !== false || parsed.action.composing !== true ||
      parsed.action.focus !== false || parsed.action.blur !== false) {
      push('[MAPPING]', `compatParseAction 未往返 R54 标志（got ${parsed.code}）`);
    }
    const bad = JSON.parse(rawAction);
    bad.commit = 'yes';
    const badParsed = protocol.compatParseAction(JSON.stringify(bad));
    if (badParsed.ok || badParsed.code !== 'invalid-value') {
      push('[MAPPING]', `compatParseAction 应拒绝非布尔 commit（got ${badParsed.code}）`);
    }
  } catch (err) {
    push('[MAPPING]', `协议 flags 夹具异常: ${err && err.message ? err.message : String(err)}`);
  }

  // ── 2) wire 映射 ──
  const baseAction = (type, extra) => Object.assign(
    { v: 1, surfaceId: SURFACE_ID, seq: 1, nodeId: 'inp1', type }, extra || {});
  const wireCases = [
    [baseAction('click', { nodeId: 'btn1' }), '{"nodeId":"btn1","type":"click","seq":1}', 'click'],
    [baseAction('toggle', { nodeId: 'sw1', seq: 2 }), '{"nodeId":"sw1","type":"toggle","seq":2}', 'toggle'],
    [baseAction('select', { nodeId: 'sel1', value: 'b', seq: 0 }), '{"nodeId":"sel1","type":"select","value":"b","seq":0}', 'select'],
    [baseAction('select', { nodeId: 'sel1', value: 'a', seq: -1 }), '{"nodeId":"sel1","type":"select","value":"a"}', 'select-seq-negative'],
    [baseAction('edit', { value: '你好' }), '{"nodeId":"inp1","type":"input","value":"你好","commit":true,"seq":1}', 'edit-default-commit'],
    [baseAction('edit', { value: '' }), '{"nodeId":"inp1","type":"input","value":"","commit":true,"seq":1}', 'edit-clear'],
    [baseAction('edit', { value: 'abc', commit: false }), '{"nodeId":"inp1","type":"input","value":"abc","commit":false,"seq":1}', 'edit-no-commit'],
    [baseAction('edit', { value: 'a', commit: true, composing: true }), '{"nodeId":"inp1","type":"input","value":"a","commit":true,"composing":true,"seq":1}', 'edit-composing'],
    [baseAction('edit', { value: 'bye', commit: true, blur: true }), '{"nodeId":"inp1","type":"input","value":"bye","commit":true,"blur":true,"seq":1}', 'edit-blur-value'],
    [baseAction('edit', { focus: true }), '{"nodeId":"inp1","type":"focus","seq":1}', 'edit-focus-only'],
    [baseAction('edit', { blur: true }), '{"nodeId":"inp1","type":"blur","seq":1}', 'edit-blur-only'],
    [baseAction('link', { nodeId: 'lnk1' }), '{"nodeId":"lnk1","type":"click","seq":1}', 'link'],
    [baseAction('retry', { nodeId: 'err1' }), '{"nodeId":"err1","type":"click","seq":1}', 'retry'],
    [baseAction('edit', { value: 5 }), '', 'edit-number-invalid'],
    [baseAction('edit', {}), '', 'edit-empty-invalid'],
    [baseAction('openOriginal'), '', 'open-original'],
    [baseAction('click', { surfaceId: 'compat:other' }), '', 'surface-mismatch'],
    [baseAction('click', { nodeId: 'bad id' }), '', 'bad-node-space'],
    [baseAction('click', { nodeId: 'A1' }), '', 'bad-node-upper'],
    [baseAction('click', { v: 2 }), '', 'bad-version']
  ];
  for (const [action, expected, name] of wireCases) {
    const got = coord.desktopCompatWireAction(action, SURFACE_ID);
    if (got !== expected) {
      push('[MAPPING]', `wireAction(${name}) 期望 ${expected} 实得 ${got}`);
    }
  }

  // ── 3) 镜像 emitNodeAction → typed action 标志 / seq / 丢弃诊断 ──
  try {
    const MirrorHarness = loadMirrorHarness(src.mirror, src.view, protocol);
    const mh = new MirrorHarness();
    mh.emitNodeAction('btn1', 'click');
    mh.emitNodeAction('inp1', 'edit', undefined, 'focus');
    mh.emitNodeAction('inp1', 'edit', '你好', 'commit');
    mh.emitNodeAction('inp1', 'edit', '', 'blur');
    mh.emitNodeAction('inp1', 'edit', undefined, 'blur');
    mh.emitNodeAction('inp1', 'edit', 'a', 'input');
    if (mh.actions.length !== 6) {
      push('[MIRROR]', `emitNodeAction 应发 6 条动作，实得 ${mh.actions.length}`);
    } else {
      const seqs = mh.actions.map((a) => a.seq);
      if (JSON.stringify(seqs) !== JSON.stringify([1, 2, 3, 4, 5, 6])) {
        push('[MIRROR]', `动作 seq 应单调 1..6，实得 ${JSON.stringify(seqs)}`);
      }
      const a0 = mh.actions[0];
      const a1 = mh.actions[1];
      const a2 = mh.actions[2];
      const a3 = mh.actions[3];
      const a4 = mh.actions[4];
      const a5 = mh.actions[5];
      if (a0.type !== 'click' || a0.nodeId !== 'btn1' || a0.commit !== undefined) {
        push('[MIRROR]', 'click 动作字段污染');
      }
      if (a1.type !== 'edit' || a1.value !== undefined || a1.focus !== true || a1.commit !== undefined) {
        push('[MIRROR]', 'focus-only edit 动作应为 focus 标志且无值');
      }
      if (a2.value !== '你好' || a2.commit !== true || a2.blur !== undefined) {
        push('[MIRROR]', 'commit edit 动作应为 commit:true');
      }
      if (a3.value !== '' || a3.blur !== true || a3.commit !== true) {
        push('[MIRROR]', 'blur 带值 edit 动作应为 blur+commit（含清空空串）');
      }
      if (a4.value !== undefined || a4.blur !== true || a4.commit !== undefined) {
        push('[MIRROR]', 'blur 无改动应只发 blur 标志');
      }
      if (a5.value !== 'a' || a5.commit !== false) {
        push('[MIRROR]', 'input 中间态动作应为 commit:false');
      }
      const wires = mh.actions.map((a) => coord.desktopCompatWireAction(a, SURFACE_ID));
      const expectWires = [
        '{"nodeId":"btn1","type":"click","seq":1}',
        '{"nodeId":"inp1","type":"focus","seq":2}',
        '{"nodeId":"inp1","type":"input","value":"你好","commit":true,"seq":3}',
        '{"nodeId":"inp1","type":"input","value":"","commit":true,"blur":true,"seq":4}',
        '{"nodeId":"inp1","type":"blur","seq":5}',
        '{"nodeId":"inp1","type":"input","value":"a","commit":false,"seq":6}'
      ];
      if (JSON.stringify(wires) !== JSON.stringify(expectWires)) {
        push('[MAPPING]', `mirror→wire 组合不符：${JSON.stringify(wires)}`);
      }
      if (mh.diags.length !== 6 || !mh.diags.every((d) => d[0] === 'emit')) {
        push('[DIAG]', '镜像动作 emit 诊断条数/阶段不符');
      }
      for (const d of mh.diags) {
        if (String(d[2]).includes('你好') || String(d[4]).includes('你好')) {
          push('[PRIVACY]', '镜像动作诊断泄漏输入值');
        }
      }
    }
    const before = mh.actions.length;
    mh.emitNodeAction('gone1', 'click');
    mh.mirrorEnabled = false;
    mh.emitNodeAction('btn1', 'click');
    mh.mirrorEnabled = true;
    mh.tree = { status: 'loading', surfaceId: SURFACE_ID };
    mh.emitNodeAction('btn1', 'click');
    if (mh.actions.length !== before) { push('[MIRROR]', '丢弃态不得发出动作'); }
    const reasons = mh.diags.slice(-3).map((d) => d[4]);
    if (JSON.stringify(reasons) !== JSON.stringify(['stale-node', 'disabled', 'tree-not-ready'])) {
      push('[DIAG]', `镜像丢弃原因不符：${JSON.stringify(reasons)}`);
    }
  } catch (err) {
    push('[MIRROR]', `镜像动作夹具异常: ${err && err.message ? err.message : String(err)}`);
  }

  // ── 3b) applyRows 交互槽替换 + slotByKey 恒定鉴别（旧回执/跨槽动作不得命中新槽） ──
  try {
    const MirrorHarness = loadMirrorHarness(src.mirror, src.view, protocol);
    const mh2 = new MirrorHarness();
    mh2.tree = { status: 'ready', surfaceId: SURFACE_ID };
    mh2.boundSurfaceId = SURFACE_ID;
    mh2.boundGeneration = 1;
    const apply = (extra) => mh2.applyRows([makeMirrorRow(protocol, Object.assign(
      { id: 'inp1', kind: 'text-input', parentId: 'p1', label: 'Name', value: 'v0' }, extra))]);
    apply({});
    const s0 = mh2.slotByKey.get('inp1|text-input');
    if (!s0 || mh2.slots.length !== 1 || mh2.slots[0] !== s0) {
      push('[MIRROR]', 'applyRows 未建立 id|kind 槽位索引');
    }
    apply({});
    if (mh2.slotByKey.get('inp1|text-input') !== s0) {
      push('[MIRROR]', '无交互语义变化的行必须复用原槽位与焦点');
    }
    for (const state of ['disabled', 'readOnly', 'loading']) {
      apply({ state: [] });
      const editable = mh2.slotByKey.get('inp1|text-input');
      apply({ state: [state] });
      const replaced = mh2.slotByKey.get('inp1|text-input');
      if (replaced === editable || mh2.slots[0] !== replaced) {
        push('[MIRROR]', `撤权(${state}) 必须替换字段交互槽`);
      }
      if (replaced.key === editable.key) {
        push('[MIRROR]', `撤权(${state}) 替换槽位必须使用唯一 key 后缀`);
      }
    }
    apply({ state: [] });
    const baseSlot = mh2.slotByKey.get('inp1|text-input');
    apply({ state: [], parentId: 'p2' });
    const parentSlot = mh2.slotByKey.get('inp1|text-input');
    if (parentSlot === baseSlot || mh2.slots[0] !== parentSlot) {
      push('[MIRROR]', '父级变化必须替换字段交互槽');
    }
    if (parentSlot.key === baseSlot.key) {
      push('[MIRROR]', '父级变化替换槽位必须使用唯一 key 后缀');
    }
    apply({ state: [], parentId: 'p2', secret: true });
    const secretSlot = mh2.slotByKey.get('inp1|text-input');
    if (secretSlot === parentSlot || mh2.slots[0] !== secretSlot) {
      push('[MIRROR]', 'secret 变化必须替换字段交互槽');
    }
    if (secretSlot.key === parentSlot.key) {
      push('[MIRROR]', 'secret 变化替换槽位必须使用唯一 key 后缀');
    }
    const beforeDispatch = mh2.actions.length;
    mh2.emitNodeAction('inp1', 'click', undefined, undefined, s0);
    mh2.emitNodeAction('inp1', 'click', undefined, undefined, baseSlot);
    if (mh2.actions.length !== beforeDispatch) {
      push('[MIRROR]', '退役槽位回调不得派发动作');
    }
    mh2.emitNodeAction('inp1', 'click', undefined, undefined, secretSlot);
    if (mh2.actions.length !== beforeDispatch + 1) {
      push('[MIRROR]', '当前槽位回调应可派发动作');
    }
    mh2.emitNodeAction('btn1', 'click', undefined, undefined, secretSlot);
    if (mh2.actions.length !== beforeDispatch + 1) {
      push('[MIRROR]', '跨槽（nodeId 与槽位不符）动作不得派发');
    }
    // 旧回执不得作废新槽新值 / 同槽权威更新后的新值
    const mh3 = new MirrorHarness();
    mh3.tree = { status: 'ready', surfaceId: SURFACE_ID };
    mh3.boundSurfaceId = SURFACE_ID;
    mh3.boundGeneration = 1;
    const mkInp = (extra) => makeMirrorRow(protocol, Object.assign(
      { id: 'inp1', kind: 'text-input', parentId: 'p1', label: 'Name', value: 'v0' }, extra));
    mh3.applyRows([mkInp({})]);
    const oldSlot = mh3.slotByKey.get('inp1|text-input');
    const oldRev = oldSlot.editRevision;
    mh3.emitNodeAction('inp1', 'edit', 'oldDraft', 'commit', oldSlot);
    const oldReject = mh3.rejects[mh3.rejects.length - 1];
    if (typeof oldReject !== 'function' || mh3.actions.length !== 1) {
      push('[MIRROR]', 'edit 动作未附加可拒绝回执');
    }
    mh3.applyRows([mkInp({ parentId: 'p2', value: 'newValue' })]);
    const newSlot = mh3.slotByKey.get('inp1|text-input');
    if (newSlot === oldSlot) { push('[MIRROR]', '父级+值变化未替换槽位'); }
    const newRev = newSlot.editRevision;
    if (typeof oldReject === 'function') { oldReject(); }
    if (newSlot.editRevision !== newRev || newSlot.textValue !== 'newValue') {
      push('[INPUT]', '旧回执不得作废替换后的新 value');
    }
    if (oldSlot.editRevision !== oldRev) {
      push('[INPUT]', '退役槽位不得被旧回执修改');
    }
    mh3.emitNodeAction('inp1', 'edit', 'later', 'commit', newSlot);
    const laterReject = mh3.rejects[mh3.rejects.length - 1];
    mh3.applyRows([mkInp({ parentId: 'p2', value: 'v3' })]);
    const revAfterValue = newSlot.editRevision;
    if (revAfterValue === newRev) { push('[INPUT]', '权威值变化必须推进 editRevision'); }
    if (typeof laterReject === 'function') { laterReject(); }
    if (newSlot.editRevision !== revAfterValue || newSlot.textValue !== 'v3') {
      push('[INPUT]', '旧回执不得作废同槽权威新 value');
    }
  } catch (err) {
    push('[MIRROR]', `槽位替换/鉴别夹具异常: ${err && err.message ? err.message : String(err)}`);
  }

  // ── 4) action 脚本 + 双层引号回执 + 标记串 ──
  try {
    const script = coord.desktopCompatActionScript(ORIGIN, '{"nodeId":"btn1","type":"click","seq":1}');
    const api = {
      mode: 'settings',
      compatAction(action) {
        return { ok: true, accepted: true, seq: action.seq, reason: '' };
      }
    };
    const run = (s, apiObj, origin = ORIGIN) => {
      const sandbox = { window: { location: { origin } } };
      sandbox.__DSHM_NATIVE_PLUGIN_SURFACE__ = apiObj;
      return vm.runInNewContext(s, sandbox);
    };
    const out = run(script, api);
    const parsed = JSON.parse(out);
    if (parsed.accepted !== true || parsed.seq !== 1) {
      push('[RECEIPT]', 'action 脚本成功回执异常');
    }
    if (run(script, api, 'https://evil.test') !== 'origin') {
      push('[RECEIPT]', 'action 脚本缺少同源守卫');
    }
    if (run(script, undefined) !== 'no-api') {
      push('[RECEIPT]', 'action 脚本缺少 no-api 标记');
    }
    if (run(script, { mode: 'settings', compatAction() { return null; } }) !== 'bad-return') {
      push('[RECEIPT]', 'action 脚本缺少 bad-return 标记');
    }
    if (run(script, { mode: 'settings', compatAction() { throw new Error('boom'); } }) !== 'error') {
      push('[RECEIPT]', 'action 脚本缺少 error 标记');
    }
  } catch (err) {
    push('[RECEIPT]', `action 脚本夹具异常: ${err && err.message ? err.message : String(err)}`);
  }

  // ── 5) surface.compatMirrorAction 运行时（双层回执 / 隐私 / 丢弃 / 回退） ──
  try {
    const SurfaceHarness = loadSurfaceHarness(src.surface, core);
    const sh = new SurfaceHarness();
    const acceptedPayload = JSON.stringify({ ok: true, accepted: true, seq: 9, reason: '' });
    sh.jsResults.push(JSON.stringify(acceptedPayload)); // ArkWeb 再包一层引号
    let acceptedRejects = 0;
    sh.compatMirrorAction({ v: 1, surfaceId: SURFACE_ID, seq: 9, nodeId: 'inp1', type: 'edit', value: 'TOP_SECRET_中文', commit: true },
      () => { acceptedRejects += 1; });
    await tick();
    const all = sh.diags.join('\n');
    if (!all.includes('surface.action.send type=edit node=inp1 seq=9 phase=commit')) {
      push('[DIAG]', `send 诊断缺字段: ${all}`);
    }
    if (!all.includes('surface.action.result type=edit node=inp1 seq=9 ok=1 accepted=1 reason=-')) {
      push('[DIAG]', `result 诊断缺字段或双层引号回执未解析: ${all}`);
    }
    if (sh.fallbacks.length !== 0) { push('[RECEIPT]', `成功动作不应回退（got ${sh.fallbacks.join(',')}）`); }
    if (acceptedRejects !== 0) { push('[RECEIPT]', `成功动作不应 reject（got ${acceptedRejects}）`); }
    if (all.includes('TOP_SECRET') || all.includes('中文') || all.includes('value=')) {
      push('[PRIVACY]', `动作诊断泄漏值: ${all}`);
    }

    // 丢弃：未订阅 / 表面不符 → 不调用 JS，只记枚举原因
    const shDrop = new SurfaceHarness();
    shDrop.compatSubscribed = false;
    shDrop.compatMirrorAction({ v: 1, surfaceId: SURFACE_ID, seq: 1, nodeId: 'btn1', type: 'click' });
    shDrop.compatSubscribed = true;
    shDrop.compatShadowSurfaceId = 'compat:old';
    shDrop.compatMirrorAction({ v: 1, surfaceId: SURFACE_ID, seq: 2, nodeId: 'btn1', type: 'click' });
    if (shDrop.jsCalls.length !== 0) { push('[DIAG]', '未就绪/表面不符不应执行 JS'); }
    if (!shDrop.diags.join('\n').includes('reason=not-subscribed') ||
      !shDrop.diags.join('\n').includes('reason=surface-mismatch')) {
      push('[DIAG]', '丢弃诊断缺少 not-subscribed / surface-mismatch 枚举');
    }

    // openOriginal → 立即回退
    const shOpen = new SurfaceHarness();
    shOpen.compatMirrorAction({ v: 1, surfaceId: SURFACE_ID, seq: 1, nodeId: 'err1', type: 'openOriginal' });
    if (shOpen.fallbacks[0] !== 'open-original') { push('[FALLBACK]', 'openOriginal 未触发 open-original 回退'); }

    // wire-empty → 回退
    const shBad = new SurfaceHarness();
    shBad.compatMirrorAction({ v: 1, surfaceId: SURFACE_ID, seq: 1, nodeId: 'inp1', type: 'edit', value: 5 });
    if (shBad.fallbacks[0] !== 'action-invalid') { push('[FALLBACK]', '非法 wire 未触发 action-invalid 回退'); }

    // 标记串/协议异常 → 回退
    const markerCases = [
      [JSON.stringify('no-api'), 'action-no-api', '[RECEIPT]'],
      ['error', 'action-error', '[RECEIPT]'],
      ['"not json"', 'action-bad-meta', '[RECEIPT]'],
      [JSON.stringify(JSON.stringify({ ok: false, accepted: false, seq: 3, reason: 'origin-changed' })), 'action-origin-changed', '[FALLBACK]'],
      [JSON.stringify(JSON.stringify({ ok: false, accepted: false, seq: 3, reason: 'stale-node' })), null, '[SCOPE]']
    ];
    for (const [result, expectedFallback, tag] of markerCases) {
      const shm = new SurfaceHarness();
      shm.jsResults.push(result);
      shm.compatMirrorAction({ v: 1, surfaceId: SURFACE_ID, seq: 3, nodeId: 'btn1', type: 'click' });
      await tick();
      if (expectedFallback === null) {
        if (shm.fallbacks.length !== 0) { push(tag, `stale-node 不应回退（got ${shm.fallbacks.join(',')}）`); }
      } else if (shm.fallbacks[0] !== expectedFallback) {
        push(tag, `回执 ${String(result).slice(0, 24)} 期望回退 ${expectedFallback} 实得 ${shm.fallbacks.join(',')}`);
      }
    }

    // 空结果 / rejected / throw → 回退
    const shEmpty = new SurfaceHarness();
    shEmpty.jsResults.push('');
    shEmpty.compatMirrorAction({ v: 1, surfaceId: SURFACE_ID, seq: 5, nodeId: 'btn1', type: 'click' });
    await tick();
    if (shEmpty.fallbacks[0] !== 'action-empty') { push('[FALLBACK]', '空回执未触发 action-empty 回退'); }

    const shReject = new SurfaceHarness();
    shReject.failMode = 'reject';
    shReject.compatMirrorAction({ v: 1, surfaceId: SURFACE_ID, seq: 6, nodeId: 'btn1', type: 'click' });
    await tick();
    if (shReject.fallbacks[0] !== 'action-rejected') { push('[FALLBACK]', 'runJavaScript reject 未触发 action-rejected 回退'); }

    // A reused WebView keeps its document epoch across plugin changes, including A → B → A.
    for (const cause of ['token', 'surface', 'shadow', 'generation', 'resubscribe', 'unsubscribed', 'document']) {
      for (const mode of ['reject', 'receipt']) {
        const stale = new SurfaceHarness();
        stale.failMode = mode;
        stale.jsResults.push(JSON.stringify({ seq: 8, ok: false, accepted: false, reason: 'invalid-node' }));
        let rejected = false;
        stale.compatMirrorAction({ v: 1, surfaceId: SURFACE_ID, seq: 8, nodeId: 'btn1', type: 'click' },
          () => { rejected = true; });
        if (cause === 'token') stale.compatSubscribeToken += 2;
        if (cause === 'surface') stale.compatSubscribeSurfaceId = 'compat:other';
        if (cause === 'shadow') stale.compatShadowSurfaceId = 'compat:other';
        if (cause === 'generation') stale.compatShadowGeneration++;
        if (cause === 'resubscribe') stale.compatSubscribeGeneration++;
        if (cause === 'unsubscribed') stale.compatSubscribed = false;
        if (cause === 'document') stale.documentEpoch++;
        await tick();
        if (stale.jsCalls.length !== 1 || stale.fallbacks.length || rejected) {
          push('[STALE]', 'retired action reached current mirror: ' + cause + '/' + mode);
        }
      }
    }
    const shThrow = new SurfaceHarness();
    shThrow.failMode = 'throw';
    shThrow.compatMirrorAction({ v: 1, surfaceId: SURFACE_ID, seq: 7, nodeId: 'btn1', type: 'click' });
    await tick();
    if (shThrow.fallbacks[0] !== 'action-throw') { push('[FALLBACK]', 'runJavaScript throw 未触发 action-throw 回退'); }

    // 发送 edit 后的协议/传输异常：原有 fallback 与 reject 原始 edit 必须同时发生且各一次。
    const editAction = (seq) => ({ v: 1, surfaceId: SURFACE_ID, seq, nodeId: 'inp1', type: 'edit', value: '新值', commit: true });
    const expectEditFailure = async (action, setup, expectedFallback, tag) => {
      const shCase = new SurfaceHarness();
      setup(shCase);
      let rejects = 0;
      shCase.compatMirrorAction(action, () => { rejects += 1; });
      await tick();
      if (shCase.fallbacks.length !== 1 || shCase.fallbacks[0] !== expectedFallback) {
        push(tag, `期望 fallback ${expectedFallback}，实得 ${shCase.fallbacks.join(',') || '(none)'}`);
      }
      if (rejects !== 1) { push('[RECEIPT]', `edit 失败路径应 reject 原始 edit 一次，实得 ${rejects}`); }
    };
    await expectEditFailure(editAction(41), (h) => { h.jsResults.push(''); }, 'action-empty', '[FALLBACK]');
    await expectEditFailure(editAction(42), (h) => {
      h.jsResults.push('x'.repeat(core.coord.DESKTOP_COMPAT_MAX_SCRIPT_RESULT_CHARS + 1));
    }, 'action-empty', '[FALLBACK]');
    await expectEditFailure(editAction(43), (h) => { h.jsResults.push(JSON.stringify('no-api')); }, 'action-no-api', '[FALLBACK]');
    for (const bad of ['{"ok":true', '[]', '42', 'null']) {
      await expectEditFailure(editAction(44), (h) => { h.jsResults.push(bad); }, 'action-bad-meta', '[RECEIPT]');
    }
    await expectEditFailure(editAction(45), (h) => { h.failMode = 'reject'; }, 'action-rejected', '[FALLBACK]');
    await expectEditFailure(editAction(46), (h) => { h.failMode = 'throw'; }, 'action-throw', '[FALLBACK]');

    // 双层 JSON 有效回执与 value-replaced 业务拒绝不触发环境回退。
    const expectEditReceipt = async (action, receipt, expectedRejects, expectedFallbacks, tag) => {
      const shCase = new SurfaceHarness();
      shCase.jsResults.push(JSON.stringify(JSON.stringify(receipt)));
      let rejects = 0;
      shCase.compatMirrorAction(action, () => { rejects += 1; });
      await tick();
      if (rejects !== expectedRejects) {
        push('[RECEIPT]', `回执 ${JSON.stringify(receipt)} reject 期望 ${expectedRejects} 实得 ${rejects}`);
      }
      if (JSON.stringify(shCase.fallbacks) !== JSON.stringify(expectedFallbacks)) {
        push(tag, `回执 ${JSON.stringify(receipt)} fallback 期望 ${JSON.stringify(expectedFallbacks)} 实得 ${JSON.stringify(shCase.fallbacks)}`);
      }
      return shCase;
    };
    await expectEditReceipt(editAction(51), { ok: true, accepted: true, seq: 51, reason: '' }, 0, [], '[RECEIPT]');
    await expectEditReceipt(editAction(52), { ok: false, accepted: false, seq: 52, reason: 'value-replaced' }, 1, [], '[FALLBACK]');

    // 错误 seq / 字段类型必须走普通坏回执，且不得采用错 seq 的 reason。
    const malformedCases = [
      ['wrong-seq-success', { ok: true, accepted: true, seq: 61, reason: '' }],
      ['wrong-seq-reason', { ok: false, accepted: false, seq: 99, reason: 'origin-changed' }],
      ['seq-string', { ok: true, accepted: true, seq: '60', reason: '' }],
      ['ok-string', { ok: 'true', accepted: true, seq: 60, reason: '' }],
      ['accepted-number', { ok: true, accepted: 1, seq: 60, reason: '' }]
    ];
    for (const entry of malformedCases) {
      const malformed = await expectEditReceipt(editAction(60), entry[1], 1, ['action-bad-ack'], '[RECEIPT]');
      if (malformed.diags.join('\n').includes('origin-changed')) {
        push('[RECEIPT]', `${entry[0]} 不得采用错 seq 的 reason`);
      }
    }

    // 过期文档 / 错误订阅的旧回执不得影响新表单的新 edit。
    {
      const shStale = new SurfaceHarness();
      shStale.jsResults.push(JSON.stringify('error'));
      let staleRejects = 0;
      shStale.compatMirrorAction(editAction(70), () => { staleRejects += 1; });
      shStale.documentEpoch += 1;
      shStale.jsResults.push(JSON.stringify(JSON.stringify({ ok: true, accepted: true, seq: 71, reason: '' })));
      shStale.compatMirrorAction(editAction(71), () => { staleRejects += 1; });
      await tick();
      if (staleRejects !== 0 || shStale.fallbacks.length !== 0) {
        push('[STALE]', `过期文档旧回执影响了新表单（rejects=${staleRejects} fallbacks=${shStale.fallbacks.join(',')}）`);
      }
    }
    {
      const shResub = new SurfaceHarness();
      shResub.jsResults.push(JSON.stringify(JSON.stringify({ ok: false, accepted: false, seq: 72, reason: 'read-only' })));
      let resubRejects = 0;
      shResub.compatMirrorAction(editAction(72), () => { resubRejects += 1; });
      shResub.compatSubscribeToken += 1;
      shResub.jsResults.push(JSON.stringify(JSON.stringify({ ok: true, accepted: true, seq: 73, reason: '' })));
      shResub.compatMirrorAction(editAction(73), () => { resubRejects += 1; });
      await tick();
      if (resubRejects !== 0 || shResub.fallbacks.length !== 0) {
        push('[STALE]', `错误订阅旧回执影响了新表单（rejects=${resubRejects} fallbacks=${shResub.fallbacks.join(',')}）`);
      }
    }
  } catch (err) {
    push('[DIAG]', `surface 动作夹具异常: ${err && err.message ? err.stack || err.message : String(err)}`);
  }

  // ── 6) hostcore dispatchAction 真实 click→页面状态更新→patch 推送 + 受控输入 ──
  try {
    const api = loadCompatModule(src.compatUi);
    const env = createFakeEnv();
    const el = env.el;
    const quotaBtn = el('button', { type: 'button' }, ['查询额度']);
    const quotaText = el('span', {}, ['0 / 500,000,000']);
    const input = el('input', { type: 'text', 'aria-label': 'Name', placeholder: 'Name' }, []);
    input.value = 'initial';
    const area = el('textarea', { 'aria-label': 'Note' }, []);
    area.value = 'bio';
    const select = el('select', { 'aria-label': 'Mode' }, [
      el('option', { value: 'a' }, ['A']),
      el('option', { value: 'b' }, ['B'])
    ]);
    select.value = 'a';
    const checkbox = el('input', { type: 'checkbox', 'aria-label': 'Notify' }, []);
    checkbox.checked = true;
    const root = el('div', {}, [
      el('h2', {}, ['Account']),
      quotaBtn,
      quotaText,
      el('label', {}, ['Name']),
      input,
      el('label', {}, ['Note']),
      area,
      el('label', {}, ['Mode']),
      select,
      el('label', {}, ['Notify']),
      checkbox
    ]);
    env.setRoot(root);
    const ui = env.makeUi(api);
    const meta = ui.subscribe({ surfaceId: SURFACE_ID, generation: 1 });
    if (!meta || meta.status !== 'ready') {
      push('[DISPATCH]', `hostcore 夹具 subscribe 未 ready（${meta && meta.status}）`);
    }
    await flushEnv(env);
    let nodes = latestTreeNodes(env.pushed);
    const findNode = (pred) => {
      for (const node of nodes.values()) { if (pred(node)) { return node; } }
      return null;
    };
    const btnNode = findNode((n) => n.kind === 'button' && n.label === '查询额度');
    if (!btnNode) { push('[DISPATCH]', '夹具树未包含查询额度按钮'); }

    // click → 页面监听器切换 loading/disabled → patch 推送
    let clicks = 0;
    quotaBtn.addEventListener('click', () => {
      clicks += 1;
      quotaBtn.disabled = true;
      quotaBtn.textContent = '加载中...';
    });
    let clickAccepted = false;
    if (btnNode) {
      const r = ui.dispatch({ nodeId: btnNode.id, type: 'click', seq: 1 });
      clickAccepted = r && r.accepted === true;
    }
    if (clicks !== 1 || !clickAccepted) { push('[DISPATCH]', 'click 未触发页面事件或未 accepted'); }
    await flushEnv(env);
    nodes = latestTreeNodes(env.pushed);
    const loadingNode = [...nodes.values()].find((n) => n.kind === 'button' && n.label === '加载中...');
    if (!loadingNode || loadingNode.disabled !== true) {
      push('[DISPATCH]', `click 后页面 loading/disabled 状态未进入 patch（${loadingNode ? JSON.stringify(loadingNode) : 'missing'}）`);
    }
    const ack = env.pushed.find((m) => m && m.type === 'ack' && m.seq === 1);
    if (!ack || ack.accepted !== true) { push('[DISPATCH]', 'click 未回传 accepted ack'); }

    // 模拟接口返回：额度数字变化 → MutationObserver 触发 → patch 推送
    quotaBtn.disabled = false;
    quotaBtn.textContent = '查询额度';
    quotaText.textContent = '12,345 / 500,000,000';
    env.fireMutation();
    await flushEnv(env);
    nodes = latestTreeNodes(env.pushed);
    const hasQuota = [...nodes.values()].some((n) =>
      (typeof n.text === 'string' && n.text.includes('12,345')) ||
      (typeof n.label === 'string' && n.label.includes('12,345')));
    if (!hasQuota) { push('[DISPATCH]', 'React 风格额度数字更新未进入 patch 推送'); }

    // 受控输入
    const inputNode = findNode((n) => n.kind === 'text-input' && n.label === 'Name');
    const areaNode = findNode((n) => n.kind === 'textarea');
    const selectNode = findNode((n) => n.kind === 'select');
    const switchNode = findNode((n) => n.kind === 'switch' || n.kind === 'checkbox');
    if (!inputNode || !areaNode || !selectNode || !switchNode) {
      push('[INPUT-HOST]', `夹具树缺输入节点（input=${!!inputNode} area=${!!areaNode} select=${!!selectNode} switch=${!!switchNode}）`);
    } else {
      // focus 动作
      env.events.length = 0;
      let r = ui.dispatch({ nodeId: inputNode.id, type: 'focus', seq: 10 });
      if (!r || r.accepted !== true || env.document.activeElement !== input) {
        push('[INPUT-HOST]', 'focus 动作未激活 DOM 输入框');
      }
      // input 无 commit：只原生 setter + input，不抢焦点、不发 change
      env.events.length = 0;
      input._nativeValueSets = 0;
      input.selectionStart = 1;
      input.selectionEnd = 1;
      const focusBefore = env.counters.focus;
      r = ui.dispatch({ nodeId: inputNode.id, type: 'input', value: 'a' });
      let types = env.events.map((e) => e.type);
      if (!r || !r.accepted || JSON.stringify(types) !== JSON.stringify(['input']) ||
        input._nativeValueSets !== 1 || input.value !== 'a' || env.counters.focus !== focusBefore ||
        input.selectionStart !== 1) {
        push('[INPUT-HOST]', `input 中间态异常 events=${JSON.stringify(types)} nativeSets=${input._nativeValueSets} sel=${input.selectionStart}`);
      }
      // 中文 IME composing：即使 commit:true 也不发 change
      env.events.length = 0;
      r = ui.dispatch({ nodeId: inputNode.id, type: 'input', value: '你好', commit: true, composing: true });
      types = env.events.map((e) => e.type);
      if (!r || JSON.stringify(types) !== JSON.stringify(['input']) || input.value !== '你好') {
        push('[INPUT-HOST]', `composing 输入异常 events=${JSON.stringify(types)}`);
      }
      // 提交：input + change
      env.events.length = 0;
      input.selectionStart = 2;
      input.selectionEnd = 2;
      r = ui.dispatch({ nodeId: inputNode.id, type: 'input', value: '你好!', commit: true });
      types = env.events.map((e) => e.type);
      if (!r || JSON.stringify(types) !== JSON.stringify(['input', 'change']) ||
        input.selectionStart !== 2) {
        push('[INPUT-HOST]', `commit 输入异常 events=${JSON.stringify(types)} sel=${input.selectionStart}`);
      }
      // 清空 + blur：从前台态失焦，必须发 input/change/blur
      env.events.length = 0;
      r = ui.dispatch({ nodeId: inputNode.id, type: 'input', value: '', commit: true, blur: true });
      types = env.events.map((e) => e.type);
      if (!r || JSON.stringify(types) !== JSON.stringify(['input', 'change', 'blur']) ||
        input.value !== '' || env.document.activeElement !== null) {
        push('[INPUT-HOST]', `清空+blur 异常 events=${JSON.stringify(types)} value=${JSON.stringify(input.value)}`);
      }
      // 非激活状态直接 blur：先激活再失焦，确保页面收到 blur
      env.events.length = 0;
      r = ui.dispatch({ nodeId: inputNode.id, type: 'blur', seq: 11 });
      types = env.events.map((e) => e.type);
      if (!r || JSON.stringify(types) !== JSON.stringify(['focus', 'blur']) || env.document.activeElement !== null) {
        push('[INPUT-HOST]', `独立 blur 未产生 focusout 语义 events=${JSON.stringify(types)}`);
      }
      // 非激活 + blur:true 的 input 提交：先聚焦再 input/change/blur
      env.events.length = 0;
      r = ui.dispatch({ nodeId: inputNode.id, type: 'input', value: 'z', commit: true, blur: true });
      types = env.events.map((e) => e.type);
      if (!r || JSON.stringify(types) !== JSON.stringify(['focus', 'input', 'change', 'blur'])) {
        push('[INPUT-HOST]', `inactive blur-input 异常 events=${JSON.stringify(types)}`);
      }
      // 不抢焦点：无 focus/blur 标志的 input 不改 activeElement
      env.events.length = 0;
      const activeBefore = env.document.activeElement;
      r = ui.dispatch({ nodeId: areaNode.id, type: 'input', value: 'bio1', commit: true });
      types = env.events.map((e) => e.type);
      if (!r || JSON.stringify(types) !== JSON.stringify(['input', 'change']) ||
        env.document.activeElement !== activeBefore) {
        push('[INPUT-HOST]', `textarea 提交异常 events=${JSON.stringify(types)}`);
      }
      // select 动作
      env.events.length = 0;
      r = ui.dispatch({ nodeId: selectNode.id, type: 'select', value: 'b' });
      types = env.events.map((e) => e.type);
      if (!r || !r.accepted || JSON.stringify(types) !== JSON.stringify(['input', 'change'])) {
        push('[DISPATCH]', `select 动作异常 events=${JSON.stringify(types)}`);
      }
      // switch/checkbox 动作（真实 click 翻转 checked）
      env.events.length = 0;
      const checkedBefore = checkbox.checked;
      r = ui.dispatch({ nodeId: switchNode.id, type: 'toggle' });
      types = env.events.map((e) => e.type);
      if (!r || !r.accepted || checkbox.checked === checkedBefore || !types.includes('change')) {
        push('[DISPATCH]', `toggle 动作异常 events=${JSON.stringify(types)}`);
      }

      // 真实兼容表单回执：hostcore dispatch → action 脚本 VM → 双层 JSON → surface 校验。
      const receiptApi = {
        mode: 'settings',
        compatAction(action) { return ui.dispatch(action); }
      };
      const runReceipt = (wire) => {
        const sandbox = { window: { location: { origin: ORIGIN } } };
        sandbox.__DSHM_NATIVE_PLUGIN_SURFACE__ = receiptApi;
        return vm.runInNewContext(coord.desktopCompatActionScript(ORIGIN, wire), sandbox);
      };
      const SurfaceHarness = loadSurfaceHarness(src.surface, core);
      const makeEdit = (seq, value) => ({ v: 1, surfaceId: SURFACE_ID, seq, nodeId: inputNode.id, type: 'edit', value, commit: true });
      const shReal = new SurfaceHarness();
      const realAction = makeEdit(31, 'vm-real');
      shReal.jsResults.push(JSON.stringify(runReceipt(coord.desktopCompatWireAction(realAction, SURFACE_ID))));
      let realRejects = 0;
      shReal.compatMirrorAction(realAction, () => { realRejects += 1; });
      await tick();
      if (realRejects !== 0 || shReal.fallbacks.length !== 0 || input.value !== 'vm-real') {
        push('[RECEIPT]', `真实表单有效回执异常 rejects=${realRejects} fallbacks=${shReal.fallbacks.join(',')} value=${input.value}`);
      }
      const pageRestore = () => { input.value = 'fixed-by-page'; };
      input.addEventListener('change', pageRestore);
      const realBizAction = makeEdit(32, 'blocked');
      const realBizReceipt = runReceipt(coord.desktopCompatWireAction(realBizAction, SURFACE_ID));
      input.removeEventListener('change', pageRestore);
      const shRealBiz = new SurfaceHarness();
      shRealBiz.jsResults.push(JSON.stringify(realBizReceipt));
      let realBizRejects = 0;
      shRealBiz.compatMirrorAction(realBizAction, () => { realBizRejects += 1; });
      await tick();
      const realBizParsed = JSON.parse(realBizReceipt);
      if (realBizParsed.reason !== 'value-replaced') {
        push('[RECEIPT]', `真实表单业务拒绝 reason 异常: ${realBizReceipt}`);
      }
      if (realBizRejects !== 1 || shRealBiz.fallbacks.length !== 0) {
        push('[RECEIPT]', `真实表单业务拒绝应 reject 一次且不回退（rejects=${realBizRejects} fallbacks=${shRealBiz.fallbacks.join(',')}）`);
      }
    }
  } catch (err) {
    push('[DISPATCH]', `hostcore 动作夹具异常: ${err && err.stack ? err.stack : String(err)}`);
  }

  await checkCompatDeferred({
    src, core, ORIGIN, SURFACE_ID, push, createFakeEnv, loadCompatModule, loadSurfaceHarness,
    flushEnv, tick, latestTreeNodes
  });
}

async function validate(src) {
  const problems = [];
  validateStatic(src, problems);
  for (const problem of checkCompatFieldStates(src.view, {
    matchBrace,
    sanitizeTs,
    vm
  })) {
    problems.push(problem);
  }
  await validateDynamic(src, problems);
  return problems;
}

// ───────────────────────────── 自检变异 ─────────────────────────────

function mutateFieldMenu(source, mutate) {
  const at = source.indexOf('export function desktopFieldMenuOptions(');
  if (at < 0) { return source; }
  const end = matchBrace(source, source.indexOf('{', at));
  if (end < 0) { return source; }
  return source.slice(0, at) + mutate(source.slice(at, end)) + source.slice(end);
}

const SELF_TEST_ARMS = [
  ['menu-top-anchor', '[POINTER]', s => { s.options = s.options.replace('y: height + 4', 'y: 0'); }],
  ['menu-width-range', '[POINTER]', s => { s.options = s.options.replace('width >= 96 && width <= 720', 'width >= 0'); }],
  ['menu-width-stacked-gate', '[POINTER]', s => { s.view = s.view.replace('this.slot.visual?.stack === true ? this.selectWidth : undefined', 'this.selectWidth'); }],
  ['menu-width-dropped', '[POINTER]', s => { s.options = s.options.replace(".width(width !== undefined && width >= 96 && width <= 720 ? width : 'auto')", ''); }],
  ['menu-width-sdk-gate', '[POINTER]', s => { s.options = mutateFieldMenu(s.options, b => b.replace(/deviceInfo\.sdkApiVersion/g, '999')); }],
  ['field-caption-width', '[VISUAL]', s => { s.view = s.view.replace(/(private StackedField\(\)[\s\S]*?\}\.alignItems\(HorizontalAlign.Start\)\.width\('100%'\))/, '$1.constraintSize({ maxWidth: this.fieldLimit(720) })'); }],
  ['placeholder-double-label', '[FIELDS]', s => { s.view = s.view.replace('this.slot.visual?.placeholderOnly !== true', 'true'); }],
  ['primary-ink', '[VISUAL]', s => { s.view = s.view.replace('desktop_plugin_ink_light', 'desktop_plugin_ink_dark'); }],
  ['same-document-resubscribe', '[STALE]', s => {
    s.surface = s.surface.replace('this.compatSubscribeToken === actionToken', 'true');
  }],
  ['stale-transport', '[STALE]', s => {
    s.surface = s.surface.replace('if (!actionCurrent()) { return; }', 'if (!this.current(run, epoch)) { return; }');
  }],
  ['visual-copy-on-every-patch', '[VISUAL]', s => {
    s.view = s.view.replace('!compatSameVisual(this.visual, node.visual)', 'true');
  }],
  ['visual-layout-draft-reset', '[VISUAL]', s => {
    s.view = s.view.replace('this.visual = node.visual;', 'this.visual = node.visual; this.editRevision++;');
  }],
  ['visual-width-limit-lost', '[VISUAL]', s => {
    s.view = s.view.replace('if (hinted !== undefined) { return hinted; }', 'if (false) { return hinted; }')
      .replace('this.slot.visual?.maxWidth ?? 720', '720');
  }],
  ['field-width-max-lost', '[VISUAL]', s => {
    s.view = s.view.replace('if (fixedWidth === undefined) { return this.fieldLimit(200); }', 'if (true) { return this.fieldLimit(200); }');
  }],
  ['field-width-min-lost', '[VISUAL]', s => {
    s.view = s.view.replace('if (this.slot.visual?.fieldWidth !== undefined) { return 0; }', '');
  }],
  ['visual-inline-label-lost', '[VISUAL]', s => {
    s.view = s.view.replace('kind === CompatControl.Text || kind === CompatControl.Heading', 'kind === CompatControl.Heading');
  }],
  ['visual-radius-lost', '[VISUAL]', s => {
    s.view = s.view.replace('this.slot.visual?.radius ?? fallback', 'fallback');
  }],
  ['visual-stack-lost', '[VISUAL]', s => {
    s.view = s.view.replace('this.StackedField()', 'this.FieldContent()');
  }],
  ['disabled-hover', '[POINTER]', s => {
    s.view = s.view.replace('enabled && this.slot.hoveredControl === control', 'this.slot.hoveredControl === control');
  }],
  ['select-neutral-hover-regression', '[VISUAL]', s => {
    s.view = s.view.replace("if (control === 'select' && this.slot.visual?.neutralTint === true) {",
      'if (false) {');
  }],
  ['disclosure-chevron-lost', '[VISUAL]', s => {
    s.view = s.view.replace('return visual.disclosureChevron === true && visual.disclosureOpen !== undefined;',
      'return false;');
  }],
  ['disclosure-resource-changed', '[VISUAL]', s => {
    s.view = s.view.replace('app.media.dsh_plugin_disclosure_chevron',
      'app.media.dsh_queue_chevron_down_outline');
  }],
  ['toolbar-hover-fill-lost', '[VISUAL]', s => {
    s.view = s.view.replace("return hover ? $r('app.color.desktop_plugin_toolbar_hover') : $r('app.color.desktop_plugin_toolbar_fill');",
      "return $r('app.color.desktop_plugin_toolbar_fill');");
  }],
  ['toolbar-border-opaque', '[VISUAL]', s => {
    s.view = s.view.replace("tone === 'badge' || tone === 'toolbar'", "tone === 'badge'");
  }],
  ['outline-hover-fill-lost', '[VISUAL]', s => {
    s.view = s.view.replace("return hover ? $r('app.color.desktop_surface_hover') : Color.Transparent;",
      'return Color.Transparent;');
  }],
  ['outline-ink-lost', '[VISUAL]', s => {
    s.view = s.view.replace("this.slot.visual?.tone === 'toolbar' || this.slot.visual?.tone === 'outline'",
      "this.slot.visual?.tone === 'toolbar'");
  }],
  ['outline-border-clear', '[VISUAL]', s => {
    s.view = mutateMethodBody(s.view, 'buttonBorderColor', body =>
      body.replace(/(if \(tone === 'outline'\) \{[\s\S]*?return )Color\.Transparent;/,
        (m, head) => head + "$r('app.color.desktop_hairline_l3');"));
  }],
  ['outline-overlay-unlinked', '[VISUAL]', s => {
    s.view = s.view.replaceAll('.overlay(this.ButtonOutlineStroke())', '');
  }],
  ['outline-overlay-tone-unguarded', '[VISUAL]', s => {
    s.view = mutateMethodBody(s.view, 'ButtonOutlineStroke', body =>
      body.replace("this.slot.control === CompatControl.Button && this.slot.visual?.tone === 'outline'", 'true'));
  }],
  ['outline-stroke-color-wrong', '[VISUAL]', s => {
    s.view = mutateMethodBody(s.view, 'outlineBorderColor', body =>
      body.replace("return $r('app.color.desktop_hairline_l2');",
        "return $r('app.color.desktop_hairline_l3');"));
  }],
  ['outline-stroke-vp-not-px', '[VISUAL]', s => {
    s.view = mutateMethodBody(s.view, 'ButtonOutlineStroke', body =>
      body.replace('border({ width: this.getUIContext().px2vp(1),', 'border({ width: DESKTOP_HAIRLINE_BORDER,'));
  }],
  ['outline-focus-generic', '[VISUAL]', s => {
    s.view = mutateMethodBody(s.view, 'ButtonContent', body =>
      body.replace("this.slot.visual?.tone === 'outline' ? outlineFocusBox() : desktopFocusBox()",
        'desktopFocusBox()'));
  }],
  ['outline-focus-leaks-to-tones', '[VISUAL]', s => {
    s.view = mutateMethodBody(s.view, 'ButtonContent', body =>
      body.replace("this.slot.visual?.tone === 'outline' ? outlineFocusBox() : desktopFocusBox()",
        'outlineFocusBox()'));
  }],
  ['outline-stroke-hit-default', '[VISUAL]', s => {
    s.view = mutateMethodBody(s.view, 'ButtonOutlineStroke', body =>
      body.replace('.hitTestBehavior(HitTestMode.None)', '.hitTestBehavior(HitTestMode.Default)'));
  }],
  ['outline-stroke-a11y-readable', '[VISUAL]', s => {
    s.view = mutateMethodBody(s.view, 'ButtonOutlineStroke', body =>
      body.replace(".accessibilityLevel('no')", ".accessibilityLevel('yes')"));
  }],
  ['outline-stroke-inset-lost', '[VISUAL]', s => {
    s.view = mutateMethodBody(s.view, 'ButtonOutlineStroke', body =>
      body.replace('.padding(DESKTOP_HAIRLINE_BORDER)', ''));
  }],
  ['outline-stroke-radius-lost', '[VISUAL]', s => {
    s.view = mutateMethodBody(s.view, 'ButtonOutlineStroke', body =>
      body.replace('.borderRadius(this.visualRadius(Radius.M))', '.borderRadius(Radius.M)'));
  }],
  ['outline-stroke-width-100-spill', '[VISUAL]', s => {
    s.view = mutateMethodBody(s.view, 'ButtonOutlineStroke', body =>
      body.replace(/\.width\(this\.[A-Za-z_$][\w$]*\)/, ".width('100%')"));
  }],
  ['outline-stroke-height-100-spill', '[VISUAL]', s => {
    s.view = mutateMethodBody(s.view, 'ButtonOutlineStroke', body =>
      body.replace(/\.height\(this\.[A-Za-z_$][\w$]*\)/, ".height('100%')"));
  }],
  ['outline-stroke-pre-measure-draw', '[VISUAL]', s => {
    s.view = mutateMethodBody(s.view, 'ButtonOutlineStroke', body =>
      body.replace(/\s*&&\s*this\.[A-Za-z_$][\w$]* > 0 && this\.[A-Za-z_$][\w$]* > 0/, ''));
  }],
  ['outline-measure-callback-dropped', '[VISUAL]', s => {
    s.view = mutateMethodBody(s.view, 'ButtonContent', body =>
      body.replace(/\.on(?:AreaChange|SizeChange)\(\(_previous: (?:Area|SizeOptions), (?:area|size): (?:Area|SizeOptions)\): void => \{[\s\S]*?\}\)\n/, ''));
  }],
  ['outline-measure-ignored', '[VISUAL]', s => {
    s.view = mutateMethodBody(s.view, 'measureOutlineButton', () => '\n    return;');
  }],
  ['outline-measure-guard-dropped', '[VISUAL]', s => {
    s.view = mutateMethodBody(s.view, 'measureOutlineButton', body =>
      body.replace("if (this.slot.control !== CompatControl.Button || this.slot.visual?.tone !== 'outline') { return; }", ''));
  }],
  ['outline-callback-guard-dropped', '[VISUAL]', s => {
    s.view = mutateMethodBody(s.view, 'ButtonContent', body =>
      body.replace("if (this.slot.control !== CompatControl.Button || this.slot.visual?.tone !== 'outline') { return; }", ''));
  }],
  ['outline-disappear-reset-dropped', '[VISUAL]', s => {
    s.view = mutateMethodBody(s.view, 'ButtonContent', body =>
      body.replace(/\.onDisAppear\(\(\): void => \{[\s\S]*?\}\)/, ''));
  }],
  ['disclosure-rotate-lost', '[VISUAL]', s => {
    s.view = s.view.replace('? 180 : 0', '? 0 : 0');
  }],
  ['disclosure-state-lost', '[VISUAL]', s => {
    s.view = s.view.replace("$r('app.string.desktop_a11y_section_expanded')",
      "$r('app.string.desktop_a11y_section_collapsed')");
  }],
  ['disclosure-label-marker-kept', '[VISUAL]', s => {
    s.view = s.view.replace("raw.startsWith('▸ ') || raw.startsWith('▾ ') ? raw.slice(2) : raw", 'raw');
  }],
  ['link-pressed', '[POINTER]', s => {
    s.view = s.view.replaceAll('desktop_surface_active', 'desktop_surface_hover');
  }],
  ['system-hover', '[POINTER]', s => {
    s.view = s.view.replace('.stateEffect(false).hoverEffect(HoverEffect.None)', '.hoverEffect(HoverEffect.Auto)');
  }],
  ['choice-stale-menu', '[INPUT]', s => {
    s.view = s.view.replace('this.slot.options !== options || ', '');
  }],
  ['choice-host-change-stale', '[INPUT]', s => {
    s.view = s.view.replace('this.slot.textValue !== selectedValue ||', '');
  }],
  ['choice-repeat-selected', '[INPUT]', s => {
    s.view = s.view.replace('if (option.value === selectedValue) {', 'if (false) {');
  }],
  ['choice-empty-reset-blocked', '[INPUT]', s => {
    s.view = s.view.replace('if (option.value === selectedValue) {',
      "if (option.value === '' || option.value === selectedValue) {");
  }],
  ['field-background', '[FIELDS]', s => {
    s.view = s.view.replaceAll('desktop_surface_layer3', 'desktop_surface_layer1');
  }],
  ['field-border-invalid-priority', '[FIELD-STATES]', s => {
    s.view = mutateMethodBody(s.view, 'fieldBorderColor', () => `
    if (this.slot.isEditable() && this.focused) { return $r('app.color.desktop_state_business_primary'); }
    if (this.slot.invalid) { return $r('app.color.desktop_state_error_primary'); }
    return $r('app.color.desktop_hairline_l4');`);
  }],
  ['field-border-focused-readonly', '[FIELD-STATES]', s => {
    s.view = mutateMethodBody(s.view, 'fieldBorderColor', () => `
    if (this.slot.invalid) { return $r('app.color.desktop_state_error_primary'); }
    if (this.focused) { return $r('app.color.desktop_state_business_primary'); }
    return $r('app.color.desktop_hairline_l4');`);
  }],
  ['field-border-not-shared', '[FIELD-STATES]', s => {
    s.view = mutateMethodBody(s.view, 'TextInputControl', body =>
      body.replace('this.fieldBorderColor()',
        "this.slot.invalid ? $r('app.color.desktop_state_error_primary') : $r('app.color.desktop_hairline_l4')"));
  }],
  ['switch-size-regression', '[SWITCH]', s => {
    s.view = mutateMethodBody(s.view, 'SwitchControl', body => body.replace(/\.width\(\s*36\s*\)/, '.width(40)'));
  }],
  ['switch-style-argument', '[SWITCH]', s => {
    s.view = mutateMethodBody(s.view, 'SwitchControl', body =>
      body.replace(/desktopGeneralSwitchStyle\(\s*this\.slot\.boolValue\s*\)/,
        'desktopGeneralSwitchStyle(!this.slot.boolValue)'));
  }],
  ['switch-action-fill-regression', '[SWITCH]', s => {
    s.view = mutateMethodBody(s.view, 'SwitchControl', body =>
      body.replace(/desktop_action_fill/g, 'desktop_surface_hover'));
  }],
  ['switch-material-dropped', '[SWITCH]', s => {
    s.view = mutateMethodBody(s.view, 'SwitchControl', body =>
      body.replace(/\.systemMaterial\(controlMaterial\(\)\)/, ''));
  }],
  ['switch-readonly-guard', '[SWITCH]', s => {
    s.view = mutateMethodBody(s.view, 'SwitchControl', body =>
      body.replace(/!\s*this\.slot\.isEditable\(\)/g, 'false'));
  }],
  ['wire-focus-branch-broken', '[MAPPING]', (s) => {
    s.coordinator = s.coordinator.replace("if (action.focus === true) {\n        wireType = 'focus';", 'if (false) {\n        wireType = \'focus\';');
  }],
  ['wire-commit-default-broken', '[MAPPING]', (s) => {
    s.coordinator = s.coordinator.replace('wire.commit = action.commit !== false;', 'wire.commit = action.commit === true;');
  }],
  ['wire-blur-branch-broken', '[MAPPING]', (s) => {
    s.coordinator = s.coordinator.replace("wireType = 'blur';", "wireType = 'input';");
  }],
  ['node-id-4min-breaks-sw1', '[MAPPING]', (s) => {
    s.coordinator = s.coordinator.replace('if (id.length === 0 || id.length > 48) { return false; }',
      'if (id.length < 4 || id.length > 48) { return false; }');
  }],
  ['edit-rejection-ignored', '[INPUT]', (s) => {
    s.surface = s.surface.replace(
      /(if \(!accepted \|\| !ok \|\| seq !== seqTag\) \{\s*)(?:this\.compatEditReject\(editTicket, reject\)|reject\?\.\(\));/,
      '$1');
  }],
  ['edit-revision-ignored', '[INPUT]', (s) => {
    s.mirror = s.mirror.replace('edit.editRevision === revision && ', '');
  }],
  ['mirror-phase-dropped', '[MIRROR]', (s) => {
    s.mirror = s.mirror.replace('this.emitNodeAction(nodeId, type, value, phase, slot);',
      'this.emitNodeAction(nodeId, type, value);');
  }],
  ['mirror-slot-indexof-restored', '[MIRROR]', (s) => {
    s.mirror = s.mirror.replace('return this.slotByKey.get(`${slot.id}|${slot.kind}`) === slot;',
      'return this.slots.indexOf(slot) >= 0;');
  }],
  ['mirror-slot-key-suffix-dropped', '[MIRROR]', (s) => {
    s.mirror = s.mirror.replace('slot.key = `${slot.key}#${this.slotSerial}`;', '');
  }],
  ['mirror-slot-parent-reuse', '[MIRROR]', (s) => {
    s.mirror = s.mirror.replace('if (slot.parentId !== row.node.parentId) { return true; }',
      'if (false) { return true; }');
  }],
  ['mirror-slot-secret-reuse', '[MIRROR]', (s) => {
    s.mirror = s.mirror.replace('if (slot.secret !== nextSecret) { return true; }',
      'if (false) { return true; }');
  }],
  ['mirror-slot-revoke-reuse', '[MIRROR]', (s) => {
    s.mirror = s.mirror.replace("return compatNodeHasState(row.node, 'disabled') ||", 'return false ||');
  }],
  ['mirror-slot-guard-dropped', '[MIRROR]', (s) => {
    s.mirror = s.mirror.replace('if (source !== undefined && !isCurrentSlot(source, nodeId)) { return; }', '');
  }],
  ['mirror-reject-identity-dropped', '[INPUT]', (s) => {
    s.mirror = s.mirror.replace('edit.editRevision === revision && isCurrentSlot(edit, nodeId)',
      'edit.editRevision === revision');
  }],
  ['mirror-stale-diag-dropped', '[DIAG]', (s) => {
    s.mirror = s.mirror.replace("this.onCompatActionDiag('drop', type, nodeId, 0, 'stale-node');", '');
  }],
  ['slider-duplicate-submit', '[INPUT]', (s) => {
    s.view = s.view.replace('if (next === this.displayedSliderValue()) { return; }', '');
  }],
  ['slider-rejected-no-reset', '[INPUT]', (s) => {
    s.mirror = s.mirror.replace(" || typeof value === 'number') ? source", ") ? source");
  }],
  ['input-preedit-leaks', '[INPUT]', (s) => {
    s.view = s.view.replace('if (this.composing) { return; }', '');
  }],
  ['input-focus-replays-stale-value', '[INPUT]', (s) => {
    s.view = s.view.replace('this.editing && this.draftChanged &&', 'this.editing &&');
  }],
  ['input-onchange-emits-directly', '[INPUT]', (s) => {
    s.view = s.view.replace('.onChange((value: string, preview?: PreviewText): void => {\n        this.onDraftChange(value, preview);\n      })\n      .onSubmit',
      '.onChange((value: string): void => {\n        this.emit(\'edit\', value, \'input\');\n      })\n      .onSubmit');
  }],
  ['input-touch-focus-lost', '[INPUT]', (s) => {
    s.view = s.view.replace('.focusOnTouch(true)', '.focusOnTouch(false)');
  }],
  ['input-pending-display-dropped', '[INPUT]', (s) => {
    s.view = s.view.replace('if (this.pending && this.slot.textValue === this.pendingBase && this.pendingRevision === this.slot.editRevision) {', 'if (false) {');
  }],
  ['input-focus-not-emitted', '[INPUT]', (s) => {
    s.view = s.view.replace("this.emit('edit', undefined, 'focus');", '');
  }],
  ['hostcore-focus-line-dropped', '[INPUT-HOST]', (s) => {
    s.compatUi = s.compatUi.replace('if (action.focus === true || action.blur === true) focusElement(el, win);', '');
  }],
  ['hostcore-composing-guard-dropped', '[INPUT-HOST]', (s) => {
    s.compatUi = s.compatUi.replace(
      'if (!composing && (action.commit === true || action.blur === true)) {',
      'if (action.commit === true || action.blur === true) {');
  }],
  ['hostcore-blur-focus-dropped', '[INPUT-HOST]', (s) => {
    s.compatUi = s.compatUi.replace(
      'if (doc !== null && doc !== undefined && doc.activeElement !== el) focusElement(el, win);\n\t\t\t\t\ttry { el.blur(); }',
      'try { el.blur(); }');
  }],
  ['surface-double-parse-dropped', '[RECEIPT]', (s) => {
    s.surface = s.surface.replaceAll(
      "const parsed: Object | undefined = typeof first === 'string' ? parseJson(first as string) : first;",
      'const parsed: Object | undefined = first;');
  }],
  ['surface-marker-fallback-dropped', '[FALLBACK]', (s) => {
    s.surface = s.surface.replace('this.compatSurfaceFallback(`action-${this.compatDiagTag(marker)}`);', '');
  }],
  ['surface-reject-fallback-dropped', '[FALLBACK]', (s) => {
    s.surface = s.surface.replace("this.compatSurfaceFallback('action-rejected');", '');
  }],
  ['surface-send-fields-dropped', '[DIAG]', (s) => {
    s.surface = s.surface.replace(
      '`surface.action.send type=${typeTag} node=${nodeTag} seq=${seqTag}`',
      "'surface.action.send'");
  }],
  ['surface-privacy-value-leak', '[PRIVACY]', (s) => {
    s.surface = s.surface.replace('this.compatActionDiag(`surface.action.recv type=${typeTag} node=${nodeTag} seq=${seqTag}`);',
      'this.compatActionDiag(`surface.action.recv type=${typeTag} node=${nodeTag} seq=${seqTag}` + ` value=${action.value}`);');
  }],
  ['surface-failure-reject-dropped', '[RECEIPT]', (s) => {
    s.surface = s.surface.replace(
      /if \(!accepted \|\| !ok \|\| seq !== seqTag\) \{\s*(?:this\.compatEditReject\(editTicket, reject\)|reject\?\.\(\));\s*\}|(?:this\.compatEditReject\(editTicket, reject\)|reject\?\.\(\));/g,
      (m) => (m.includes('!accepted') ? m : ''));
  }],
  ['surface-defer-settle-seq-off', '[DEFER-SURFACE]', (s) => {
    s.surface = s.surface.replace(
      'this.compatEditSettlePush(editTicket, env.seq, env.surfaceId, env.generation,',
      'this.compatEditSettlePush(editTicket, env.seq + 1, env.surfaceId, env.generation,');
  }],
  ['hostcore-defer-flag-dropped', '[DEFER-HOST]', (s) => {
    s.compatUi = s.compatUi.replace(
      'return { ok: true, accepted: true, seq, deferred: true };',
      'return { ok: true, accepted: true, seq, deferred: false };');
  }],
  ['surface-bad-meta-fallback-dropped', '[RECEIPT]', (s) => {
    s.surface = s.surface.replace("this.compatSurfaceFallback('action-bad-meta');", '');
  }],
  ['surface-bad-ack-fallback-dropped', '[RECEIPT]', (s) => {
    s.surface = s.surface.replace("this.compatSurfaceFallback('action-bad-ack');", '');
  }],
  ['surface-wrong-seq-accepted', '[RECEIPT]', (s) => {
    s.surface = s.surface.replace(
      '!Number.isSafeInteger(seq) || !Number.isSafeInteger(seqTag) || seq !== seqTag)',
      'false)');
  }],
  ['surface-business-rejection-fallback', '[FALLBACK]', (s) => {
    s.surface = s.surface.replace("reason === 'origin-changed' ||",
      "reason === 'origin-changed' || reason === 'value-replaced' ||");
  }],
  ['scroll-hit-none-regression', '[SCROLL]', (s) => {
    s.mirror = s.mirror.replace('.hitTestBehavior(HitTestMode.Default)', '.hitTestBehavior(HitTestMode.None)');
  }],
  ['scroll-unsupported-regression', '[SCROLL]', (s) => {
    s.mirror = s.mirror.replace('Scroll() {', 'Scroll() {\n        ScrollDirection.None');
  }],
  ['embedded-core-desync', '[SYNC]', (s) => {
    s.compatUi = s.compatUi.replace('focusElement(el, win);', 'focusElement(el, win); ');
  }],
  ['integer-input-type-lost', '[INPUT]', (s) => {
    s.view = s.view.replace('(this.slot.integerInput ? InputType.Number : InputType.Normal)', 'InputType.Normal');
  }]
];

async function main() {
  const selfTest = process.argv.includes('--self-test');
  const sources = loadSources();
  const problems = await validate(sources);

  if (!selfTest) {
    if (problems.length > 0) {
      console.error(`✗ check-compat-actions-r54 FAIL（${problems.length} 项）`);
      for (const p of problems) { console.error(`  ${p}`); }
      process.exit(1);
    }
    console.log('PASS check-compat-actions-r54（动作映射/派发/双层回执/受控输入/滚动/回退/诊断隐私；' +
      '含真实按钮 click→loading→额度更新夹具与 IME/清空/失焦夹具；字段边框与开关专项）');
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
      console.error(`✗ 自检变异未命中 ${expectedTag}: ${name}（actual=${out.slice(0, 4).join(' | ') || 'clean'}）`);
    }
  }
  if (failed > 0) {
    console.error(`✗ self-test 失败 ${failed}/${SELF_TEST_ARMS.length}`);
    process.exit(1);
  }
  console.log(`PASS check-compat-actions-r54 --self-test（${SELF_TEST_ARMS.length} 个变异全部命中预期失败标签）`);
}

main().catch((err) => {
  console.error(`✗ check-compat-actions-r54 异常: ${err && err.stack ? err.stack : String(err)}`);
  process.exit(1);
});
