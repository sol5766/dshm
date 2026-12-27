#!/usr/bin/env node
/**
 * R57-2 门禁：CompatUI 真实第三方设置页通用兼容（checkbox→switch / label 修正 / 装饰 svg / 安全降级）。
 *
 * 覆盖：
 *   SYNC       compat-ui.js 与 client.js 内嵌块逐字节一致；
 *   PRIVACY    无网络/存储/日志/注入；密码值不读取不序列化；不按插件名分支；
 *   BRIDGE     client.js 仅一处惰性 createCompatUi，并在创建前配置 checkboxAsSwitch 投影；
 *   PROTOCOL   coordinator/protocol 显式映射 radio，wire checkbox 仍回退（裸 checkbox 禁止）；
 *   HOOKS      dsh-hooks 形状夹具：label 包裹 select 标题干净（不含 option 文案）、label 去重、
 *              单值 checkbox→switch、TextInput/Select/Switch 动作与受控 patch、e2e 协调器 ready；
 *   SIDEBAR    3×Switch + textarea + 装饰 svg（按钮内/aria-hidden）ready；无文本无交互且父节有文本；
 *   SVG-HARD   role=img / title 图表 / 无标签独立 svg 仍硬失败整页回退；
 *   POCKET     role=switch button 邻近标题可读名、密码 input 邻近标题、secret 不泄漏；toggle 动作/更新；
 *   RADIO      原生 HTML 同名同 form 组（>=2）映射 radio；wire radioGroup 不泄漏 DOM name；
 *              change true 交 nativeClick、拒绝 change(false)/旧组、保留浏览器互斥；
 *              相同 name 不同 form、hidden peers、DOM 隔离不误触；
 *   SAFETY     role=radio/孤立/无名/不完整无标签/跨容器不安全 radio、多选组(fieldset|同名) / mixed / 缺标签
 *              → unsupported 且 e2e 整面回退；
 *   LABEL      邻近文本 / placeholder / label[for] 回退；选项文本不污染标题；重复标题去除；
 *   LEGACY     独立适配器默认保持 legacy checkbox kind；configureWireProjection 后投影为 switch。
 *
 * 用法：
 *   node tools/check-compat-real-pages-r57.mjs
 *   node tools/check-compat-real-pages-r57.mjs --self-test
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  compatUi: 'hostcore/plugins/dshm-native-plugin-surface/lib/compat-ui.js',
  client: 'hostcore/plugins/dshm-native-plugin-surface/lib/client.js',
  coordinator: 'entry/src/main/ets/desktop/DesktopCompatRuntimeCoordinator.ets',
  protocol: 'entry/src/main/ets/desktop/CompatUiProtocol.ets'
};
const ORIGIN = 'https://example.test';
const SURFACE_ID = 'compat:r57';
const BEGIN_MARKER = '/* ==== DSHM COMPAT UI BEGIN (byte-identical to ./compat-ui.js; embedded verbatim for single-file module loader) ==== */';
const END_MARKER = '/* ==== DSHM COMPAT UI END ==== */';
const ALLOWED_HOST_KINDS = new Set([
  'section', 'list', 'list-item', 'heading', 'text', 'switch', 'radio', 'checkbox', 'select',
  'text-input', 'textarea', 'button', 'link', 'notice', 'loading', 'error', 'unsupported'
]);

function loadSources() {
  const out = {};
  for (const key of Object.keys(FILES)) {
    out[key] = readFileSync(resolve(ROOT, FILES[key]), 'utf8').replace(/\r\n/g, '\n');
  }
  return out;
}

// ───────────────────────────── 静态工具 / 协调器装载 ─────────────────────────────

function extractEmbedded(source) {
  const begin = source.indexOf(BEGIN_MARKER);
  const end = source.indexOf(END_MARKER);
  if (begin < 0 || end < 0 || end <= begin) return { ok: false, text: '', reason: 'missing-markers' };
  if (source.indexOf(BEGIN_MARKER, begin + 1) >= 0 || source.indexOf(END_MARKER, end + 1) >= 0) {
    return { ok: false, text: '', reason: 'duplicate-markers' };
  }
  return { ok: true, text: source.slice(begin + BEGIN_MARKER.length, end).trim(), reason: '' };
}

function stripEmbedded(source) {
  const begin = source.indexOf(BEGIN_MARKER);
  const end = source.indexOf(END_MARKER);
  if (begin < 0 || end < 0 || end <= begin) return source;
  return source.slice(0, begin) + source.slice(end + END_MARKER.length);
}

function countOf(haystack, needle) {
  let count = 0;
  let from = 0;
  while (true) {
    const idx = haystack.indexOf(needle, from);
    if (idx < 0) break;
    count += 1;
    from = idx + needle.length;
  }
  return count;
}

function removeModuleSyntax(code) {
  const lines = code.split('\n');
  const out = [];
  let skipping = false;
  for (const line of lines) {
    if (!skipping && /^\s*import\s/.test(line)) {
      if (/from\s+['"][^'"]+['"]\s*;?\s*$/.test(line) || /^\s*import\s+['"][^'"]+['"]\s*;?\s*$/.test(line)) continue;
      skipping = true;
      continue;
    }
    if (skipping) {
      if (/from\s+['"][^'"]+['"]/.test(line)) skipping = false;
      continue;
    }
    if (/^\s*export\s*\{[^}]*\}\s*from\s+['"][^'"]+['"]\s*;?\s*$/.test(line)) continue;
    out.push(line.replace(/^(\s*)export\s+/, '$1'));
  }
  return out.join('\n').replace(/\*\/\s*export\s+/g, '*/ ');
}

function sanitizeTs(source) {
  return stripTypeScriptTypes(removeModuleSyntax(source), { mode: 'transform' });
}

function makeConnection() {
  const conn = {};
  conn.isRecord = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  conn.parseJson = (s) => {
    if (typeof s !== 'string' || s.length === 0) return undefined;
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
const PROTO_NAMES = ['COMPAT_ACTION_TYPES', 'COMPAT_UI_MAX_ID', 'COMPAT_UI_PROTOCOL_VERSION', 'COMPAT_UI_MAX_STRING', 'compatRadioGroupIdValid',
  'compatApplyPatch', 'compatFallbackTree', 'compatIdleTree', 'compatMakeAction', 'compatParseAction',
  'compatParsePatch', 'compatParseTree', 'compatSanitizeVisual'];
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

function loadCompatModule(compatSrc) {
  const context = vm.createContext({});
  const api = vm.runInContext(compatSrc + '\n;__DSHM_COMPAT_UI_MODULE__', context, { timeout: 3000 });
  if (!api || api.version !== 1 || typeof api.createCompatUi !== 'function' || typeof api.configureWireProjection !== 'function') {
    throw new Error('compat-ui module api missing');
  }
  return api;
}

// ───────────────────────────── 轻量假 DOM ─────────────────────────────

function createFakeEnv() {
  const events = [];
  const pushedRaw = [];
  const pushed = [];
  const rafQueue = new Map();
  const timerQueue = new Map();
  const observers = [];
  const styleTargets = new Set();
  const counters = { styleReads: 0, geometryReads: 0, cssHeightReads: 0, consoleLogs: 0, storageReads: 0, networkCalls: 0, passwordValueReads: 0 };
  let nextId = 1;
  let rootRef = null;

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
      this.preventDefault = () => { if (this.cancelable) this.defaultPrevented = true; };
      this.stopPropagation = () => {};
    }
  }
  class FakeInputEvent extends FakeEvent {
    constructor(type, init) { super(type, init); this.isInputEvent = true; }
  }
  class FakeMouseEvent extends FakeEvent {}
  class FakePointerEvent extends FakeEvent {}
  class FakeMutationObserver {
    constructor(callback) { this.callback = callback; this.active = false; observers.push(this); }
    observe(target, options) { this.target = target; this.options = options; this.active = true; }
    disconnect() { this.active = false; }
    takeRecords() { return []; }
  }
  function FakeHTMLInputElement() {}
  Object.defineProperty(FakeHTMLInputElement.prototype, 'value', {
    configurable: true,
    get() { return this._value === undefined ? '' : this._value; },
    set(v) { this._value = String(v); this._nativeValueSets = (this._nativeValueSets || 0) + 1; }
  });
  function FakeHTMLTextAreaElement() {}
  Object.defineProperty(FakeHTMLTextAreaElement.prototype, 'value', {
    configurable: true,
    get() { return this._value === undefined ? '' : this._value; },
    set(v) { this._value = String(v); this._nativeValueSets = (this._nativeValueSets || 0) + 1; }
  });
  function FakeHTMLSelectElement() {}
  Object.defineProperty(FakeHTMLSelectElement.prototype, 'value', {
    configurable: true,
    get() { return this._value === undefined ? '' : this._value; },
    set(v) {
      this._nativeValueSets = (this._nativeValueSets || 0) + 1;
      const value = String(v);
      this._value = value;
      const options = this._optionArray ? this._optionArray() : [];
      for (const option of options) option.selected = option._stringValue() === value;
    }
  });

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
      this.indeterminate = false;
      this.selectionStart = 0;
      this.selectionEnd = 0;
      this._nativeValueSets = 0;
      this._ownValueSets = 0;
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
        set(value) { if (value) self.attrs.set('hidden', ''); else self.attrs.delete('hidden'); }
      });
      Object.defineProperty(this, 'disabled', {
        configurable: true,
        get() { return self.attrs.has('disabled'); },
        set(value) { if (value) self.attrs.set('disabled', ''); else self.attrs.delete('disabled'); }
      });
      Object.defineProperty(this, 'readOnly', {
        configurable: true,
        get() { return self.attrs.has('readonly'); },
        set(value) { if (value) self.attrs.set('readonly', ''); else self.attrs.delete('readonly'); }
      });
      Object.defineProperty(this, 'name', {
        configurable: true,
        enumerable: true,
        get() { return self.attrs.has('name') ? self.attrs.get('name') : ''; },
        set(value) { self.attrs.set('name', String(value)); }
      });
      if (this.tagName === 'INPUT' || this.tagName === 'SELECT' || this.tagName === 'TEXTAREA' ||
          this.tagName === 'BUTTON' || this.tagName === 'FIELDSET' || this.tagName === 'OUTPUT') {
        Object.defineProperty(this, 'form', {
          configurable: true,
          enumerable: true,
          get() { return self._formOwner(); }
        });
      }
      if (this.tagName === 'FORM') {
        Object.defineProperty(this, 'elements', {
          configurable: true,
          get() { return self._formControls(); }
        });
      }
      if (this.tagName === 'INPUT') {
        Object.defineProperty(this, 'type', {
          configurable: true,
          enumerable: true,
          get() { return (self.attrs.has('type') ? self.attrs.get('type') : 'text').toLowerCase(); },
          set(value) { self.attrs.set('type', String(value)); }
        });
        Object.defineProperty(this, 'checked', {
          configurable: true,
          get() { return self._checked; },
          set(value) { self._checked = value === true; }
        });
      }
      if (this.tagName === 'INPUT' || this.tagName === 'TEXTAREA') {
        Object.defineProperty(this, 'value', {
          configurable: true,
          enumerable: true,
          get() {
            if (self.tagName === 'INPUT' && (self.attrs.get('type') || '').toLowerCase() === 'password') {
              counters.passwordValueReads += 1;
              throw new Error('password value must not be read');
            }
            return self._value;
          },
          set(value) { self._ownValueSets += 1; self._value = String(value); }
        });
      }
      if (this.tagName === 'OPTION') {
        this.selected = false;
      }
      if (this.tagName === 'SELECT') {
        Object.defineProperty(this, 'value', {
          configurable: true,
          get() {
            const options = self._optionArray();
            for (const option of options) if (option.selected) return option._stringValue();
            return options.length > 0 ? options[0]._stringValue() : '';
          },
          set(value) {
            self._ownValueSets += 1;
            const next = String(value);
            const options = self._optionArray();
            for (const option of options) option.selected = option._stringValue() === next;
          }
        });
      }
      if (this.tagName === 'INPUT' || this.tagName === 'TEXTAREA' || this.tagName === 'SELECT' || this.tagName === 'BUTTON') {
        Object.defineProperty(this, 'labels', {
          configurable: true,
          get() { return self._labels(); }
        });
      }
    }
    _textContent() {
      const parts = [];
      for (const node of this.childNodes) {
        if (node.nodeType === 3) parts.push(node.nodeValue);
        else if (node.nodeType === 1) parts.push(node._textContent());
      }
      return parts.join('');
    }
    _labels() {
      const out = [];
      let current = this.parentElement;
      let depth = 0;
      while (current !== null && current !== undefined && depth < 12) {
        if (String(current.tagName || '').toLowerCase() === 'label' && out.indexOf(current) < 0) out.push(current);
        current = current.parentElement;
        depth += 1;
      }
      const id = this.attrs.has('id') ? this.attrs.get('id') : '';
      if (id.length > 0 && document.documentElement !== null) {
        const stack = [document.documentElement];
        let guard = 0;
        while (stack.length > 0 && guard < 2048) {
          const node = stack.pop();
          guard += 1;
          if (node === null || node === undefined || node.nodeType !== 1) continue;
          if (String(node.tagName || '').toLowerCase() === 'label' && node.attrs.has('for') &&
            node.attrs.get('for') === id && out.indexOf(node) < 0) {
            out.push(node);
          }
          for (const child of node.childNodes) if (child.nodeType === 1) stack.push(child);
        }
      }
      return out;
    }
    _optionArray() {
      if (this.tagName !== 'SELECT') return [];
      const out = [];
      for (const node of this.childNodes) {
        if (node.nodeType === 1 && node.tagName === 'OPTION') out.push(node);
        if (node.nodeType === 1 && node.tagName === 'OPTGROUP') {
          for (const inner of node.childNodes) if (inner.nodeType === 1 && inner.tagName === 'OPTION') out.push(inner);
        }
      }
      return out;
    }
    _stringValue() {
      if (this.tagName === 'OPTION') return this.attrs.has('value') ? this.attrs.get('value') : this._textContent();
      return this._value;
    }
    _formOwner() {
      const associated = ['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON', 'FIELDSET', 'OUTPUT'];
      if (!associated.includes(this.tagName)) return null;
      const formAttr = this.attrs.has('form') ? this.attrs.get('form') : '';
      if (formAttr.length > 0) {
        const found = this.ownerDocument && typeof this.ownerDocument.getElementById === 'function'
          ? this.ownerDocument.getElementById(formAttr) : null;
        return found !== null && found !== undefined && found.tagName === 'FORM' ? found : null;
      }
      let current = this.parentElement;
      let depth = 0;
      while (current !== null && current !== undefined && depth < 128) {
        if (current.tagName === 'FORM') return current;
        current = current.parentElement;
        depth += 1;
      }
      return null;
    }
    _formControls() {
      const associated = ['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON', 'FIELDSET', 'OUTPUT'];
      const out = [];
      const stack = [this];
      let guard = 0;
      while (stack.length > 0 && guard < 2048) {
        const node = stack.pop();
        guard += 1;
        if (node !== this && node.nodeType === 1 && associated.includes(node.tagName) &&
            typeof node._formOwner === 'function' && node._formOwner() === this) {
          out.push(node);
        }
        for (let i = node.childNodes.length - 1; i >= 0; i -= 1) {
          if (node.childNodes[i].nodeType === 1) stack.push(node.childNodes[i]);
        }
      }
      return out;
    }
    _radioPeers() {
      if (this.tagName !== 'INPUT' || (this.getAttribute('type') || '').toLowerCase() !== 'radio') return [];
      const name = this.getAttribute('name') || '';
      if (name.length === 0) return [this];
      const treeRootOf = (node) => {
        let current = node;
        let depth = 0;
        while (current !== null && current !== undefined && current.parentElement !== null &&
          current.parentElement !== undefined && depth < 256) {
          current = current.parentElement;
          depth += 1;
        }
        return current;
      };
      const myRoot = treeRootOf(this);
      const myForm = typeof this._formOwner === 'function' ? this._formOwner() : null;
      const out = [];
      const doc = this.ownerDocument;
      const start = doc && doc.documentElement ? doc.documentElement : myRoot;
      const stack = [start];
      let guard = 0;
      while (stack.length > 0 && guard < 2048) {
        const node = stack.pop();
        guard += 1;
        if (node === null || node === undefined || node.nodeType !== 1) continue;
        if (node.tagName === 'INPUT' && (node.getAttribute('type') || '').toLowerCase() === 'radio' &&
            (node.getAttribute('name') || '') === name && treeRootOf(node) === myRoot &&
            (typeof node._formOwner === 'function' ? node._formOwner() : null) === myForm) {
          out.push(node);
        }
        for (let i = node.childNodes.length - 1; i >= 0; i -= 1) {
          if (node.childNodes[i].nodeType === 1) stack.push(node.childNodes[i]);
        }
      }
      if (!out.includes(this)) out.push(this);
      return out;
    }
    _matchesSelector(selector) {
      const parts = String(selector).split(',');
      for (const rawPart of parts) {
        const part = rawPart.trim();
        if (part.length === 0) continue;
        if (part === '*') return true;
        if (part.indexOf('>') >= 0) continue;
        const attrs = [];
        const attrRe = /\[\s*([^\s=\]]+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\s*\]/g;
        let match;
        while ((match = attrRe.exec(part)) !== null) {
          const value = match[2] !== undefined ? match[2] : (match[3] !== undefined ? match[3] :
            (match[4] !== undefined ? match[4].trim() : null));
          attrs.push({ name: match[1].toLowerCase(), value });
        }
        const tagPart = part.replace(/\[[^\]]*\]/g, '').trim().toLowerCase();
        if (tagPart.length > 0 && tagPart !== '*' && tagPart !== this.tagName.toLowerCase()) continue;
        let ok = true;
        for (const attr of attrs) {
          const attrValue = this.getAttribute(attr.name);
          if (attrValue === null) { ok = false; break; }
          if (attr.value !== null && attrValue !== attr.value) { ok = false; break; }
        }
        if (ok) return true;
      }
      return false;
    }
    matches(selector) { return this._matchesSelector(selector); }
    closest(selector) {
      let current = this;
      let depth = 0;
      while (current !== null && current !== undefined && current.nodeType === 1 && depth < 128) {
        if (typeof current._matchesSelector === 'function' && current._matchesSelector(selector)) return current;
        current = current.parentElement;
        depth += 1;
      }
      return null;
    }
    querySelectorAll(selector) {
      const out = [];
      const stack = [];
      for (let i = this.childNodes.length - 1; i >= 0; i -= 1) {
        if (this.childNodes[i].nodeType === 1) stack.push(this.childNodes[i]);
      }
      let guard = 0;
      while (stack.length > 0 && guard < 100000) {
        const node = stack.pop();
        guard += 1;
        if (node._matchesSelector(selector)) out.push(node);
        for (let i = node.childNodes.length - 1; i >= 0; i -= 1) {
          if (node.childNodes[i].nodeType === 1) stack.push(node.childNodes[i]);
        }
      }
      return out;
    }
    querySelector(selector) {
      const all = this.querySelectorAll(selector);
      return all.length > 0 ? all[0] : null;
    }
    getRootNode() {
      let current = this;
      let depth = 0;
      while (current.parentElement !== null && current.parentElement !== undefined && depth < 256) {
        current = current.parentElement;
        depth += 1;
      }
      if (current === this.ownerDocument.documentElement) return this.ownerDocument;
      return current;
    }
    getAttribute(name) { return this.attrs.has(name) ? this.attrs.get(name) : null; }
    setAttribute(name, value) {
      this.attrs.set(name, String(value));
      if (name === 'checked') this._checked = true;
    }
    removeAttribute(name) { this.attrs.delete(name); }
    hasAttribute(name) { return this.attrs.has(name); }
    appendChild(child) {
      if (child === null || child === undefined) return child;
      if (child.parentElement !== null && child.parentElement !== undefined && child.parentElement !== this) {
        child.parentElement.removeChild(child);
      }
      this.childNodes.push(child);
      if (child.nodeType === 1) {
        child.parentElement = this;
        child.parentNode = this;
        child.ownerDocument = this.ownerDocument;
      } else {
        child.parentNode = this;
      }
      return child;
    }
    removeChild(child) {
      const index = this.childNodes.indexOf(child);
      if (index >= 0) this.childNodes.splice(index, 1);
      if (child && child.nodeType === 1) { child.parentElement = null; child.parentNode = null; }
      return child;
    }
    contains(node) {
      let current = node;
      while (current !== null && current !== undefined) {
        if (current === this) return true;
        current = current.parentElement;
      }
      return false;
    }
    getBoundingClientRect() { counters.geometryReads++; return { x: 0, y: 0, width: 120, height: 24 }; }
    focus() {
      if (document.activeElement === this) return;
      document.activeElement = this;
      this.dispatchEvent(new FakeEvent('focus', { bubbles: false }));
    }
    blur() {
      if (document.activeElement !== this) return;
      document.activeElement = null;
      this.dispatchEvent(new FakeEvent('blur', { bubbles: false }));
    }
    setSelectionRange(start, end) { this.selectionStart = start; this.selectionEnd = end; }
    addEventListener(type, listener) {
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push(listener);
    }
    removeEventListener(type, listener) {
      const list = this._listeners.get(type);
      if (!list) return;
      const index = list.indexOf(listener);
      if (index >= 0) list.splice(index, 1);
    }
    dispatchEvent(event) {
      event.target = this;
      events.push({
        type: event.type, target: this, bubbles: event.bubbles === true,
        isInputEvent: event.isInputEvent === true, data: event.data === undefined ? null : event.data
      });
      let current = this;
      while (current !== null && current !== undefined) {
        const list = current._listeners ? current._listeners.get(event.type) : null;
        if (list) for (const listener of list.slice()) listener.call(current, event);
        if (event.bubbles !== true) break;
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
        this.dispatchEvent(new FakeMouseEvent('click', { bubbles: true, cancelable: true }));
        return;
      }
      if (tag === 'INPUT' && type === 'radio') {
        if (!this.disabled && this._checked !== true) {
          for (const peer of this._radioPeers()) {
            if (peer !== this) {
              peer._checked = false;
              peer.attrs.delete('checked');
            }
          }
          this._checked = true;
          this.attrs.set('checked', '');
          this.dispatchEvent(new FakeInputEvent('input', { bubbles: true }));
          this.dispatchEvent(new FakeEvent('change', { bubbles: true }));
        }
        this.dispatchEvent(new FakeMouseEvent('click', { bubbles: true, cancelable: true }));
        return;
      }
      this.dispatchEvent(new FakeMouseEvent('click', { bubbles: true, cancelable: true }));
    }
  }
  Object.defineProperty(FakeElement.prototype, 'options', {
    configurable: true,
    get() { return this._optionArray(); }
  });
  Object.defineProperty(FakeElement.prototype, 'selectedIndex', {
    configurable: true,
    get() {
      const options = this._optionArray();
      for (let i = 0; i < options.length; i += 1) if (options[i].selected) return i;
      return options.length > 0 ? 0 : -1;
    }
  });

  const document = {
    documentElement: null,
    body: null,
    head: null,
    activeElement: null,
    defaultView: null,
    querySelector(selector) {
      if (selector === '[data-dshm-native-surface-root]') return rootRef;
      const all = this.querySelectorAll(selector);
      return all.length > 0 ? all[0] : null;
    },
    querySelectorAll(selector) {
      if (!document.documentElement) return [];
      return document.documentElement.querySelectorAll(selector);
    },
    get forms() {
      if (!document.documentElement) return [];
      return document.documentElement.querySelectorAll('form');
    },
    getElementById(id) {
      const stack = [document.documentElement];
      let guard = 0;
      while (stack.length > 0 && guard < 2048) {
        const node = stack.pop();
        guard += 1;
        if (!node || node.nodeType !== 1) continue;
        if (node.attrs.has('id') && node.attrs.get('id') === id) return node;
        for (const child of node.childNodes) if (child.nodeType === 1) stack.push(child);
      }
      return null;
    },
    createElement(tag) {
      const node = new FakeElement(tag);
      node.ownerDocument = document;
      return node;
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
    counters.styleReads++;
    styleTargets.add(el);
    const own = el && el.style && typeof el.style === 'object' ? el.style : {};
    const style = {
      ...own,
      display: own.display ? own.display : 'block',
      visibility: el.computedVisibility ?? own.visibility ?? 'visible'
    };
    Object.defineProperty(style, 'getPropertyValue', {
      configurable: true,
      value(name) {
        const value = style[name];
        return typeof value === 'string' ? value : '';
      }
    });
    if (Object.prototype.hasOwnProperty.call(own, 'height')) {
      Object.defineProperty(style, 'height', {
        configurable: true, enumerable: true,
        get() { counters.cssHeightReads += 1; return own.height; }
      });
    }
    return style;
  }

  const win = {
    document,
    location: { origin: ORIGIN },
    top: null,
    frameElement: null,
    Event: FakeEvent,
    InputEvent: FakeInputEvent,
    MouseEvent: FakeMouseEvent,
    PointerEvent: FakePointerEvent,
    MutationObserver: FakeMutationObserver,
    HTMLInputElement: FakeHTMLInputElement,
    HTMLTextAreaElement: FakeHTMLTextAreaElement,
    HTMLSelectElement: FakeHTMLSelectElement,
    requestAnimationFrame: raf,
    cancelAnimationFrame: cancelRaf,
    setTimeout: setTimeoutFn,
    clearTimeout: clearTimeoutFn,
    getComputedStyle,
    console: {
      log() { counters.consoleLogs += 1; },
      error() { counters.consoleLogs += 1; },
      warn() { counters.consoleLogs += 1; },
      info() { counters.consoleLogs += 1; },
      debug() { counters.consoleLogs += 1; }
    },
    __DSHM_NATIVE_PLUGIN_INPUT_OVERLAY__: {
      compatPush(text) {
        pushedRaw.push(String(text));
        pushed.push(JSON.parse(String(text)));
      }
    }
  };
  win.top = win;
  document.defaultView = win;
  Object.defineProperty(win, 'localStorage', {
    configurable: true,
    get() { counters.storageReads += 1; throw new Error('storage must not be read'); }
  });
  Object.defineProperty(win, 'sessionStorage', {
    configurable: true,
    get() { counters.storageReads += 1; throw new Error('storage must not be read'); }
  });
  win.fetch = () => { counters.networkCalls += 1; throw new Error('network must not be used'); };
  win.XMLHttpRequest = function XMLHttpRequest() { counters.networkCalls += 1; throw new Error('network must not be used'); };

  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (value === false || value === undefined || value === null) continue;
      node.attrs.set(key, value === true ? '' : String(value));
    }
    if (node.tagName === 'INPUT') {
      if (attrs.value !== undefined && attrs.value !== null) node._value = String(attrs.value);
      if (node.attrs.has('checked')) node._checked = true;
    }
    if (node.tagName === 'TEXTAREA' && attrs.value !== undefined && attrs.value !== null) node._value = String(attrs.value);
    if (node.tagName === 'OPTION' && node.attrs.has('selected')) node.selected = true;
    for (const child of children) {
      if (typeof child === 'string') {
        node.childNodes.push({ nodeType: 3, nodeValue: child, parentNode: node });
      } else if (child !== null && child !== undefined) {
        node.appendChild(child);
      }
    }
    return node;
  }

  function flush() {
    const callbacks = [...rafQueue.values()];
    rafQueue.clear();
    for (const callback of callbacks) callback(0);
    const timers = [...timerQueue.values()];
    timerQueue.clear();
    for (const timer of timers) timer.callback();
  }

  return {
    win, document, pushed, pushedRaw, events, counters, styleTargets, el,
    setRoot(root) {
      if (!root.attrs.has('data-dshm-native-surface-root')) root.attrs.set('data-dshm-native-surface-root', '');
      if (root.parentElement === null || root.parentElement === undefined) {
        document.body.appendChild(root);
      } else if (!document.body.contains(root)) {
        let top = root;
        while (top.parentElement !== null && top.parentElement !== undefined) top = top.parentElement;
        document.body.appendChild(top);
      }
      rootRef = root;
      return root;
    },
    makeUi(moduleApi, projected) {
      const options = {
        window: win, document, location: win.location, MutationObserver: FakeMutationObserver,
        requestAnimationFrame: raf, cancelAnimationFrame: cancelRaf,
        setTimeout: setTimeoutFn, clearTimeout: clearTimeoutFn, getComputedStyle
      };
      if (projected === true) options.checkboxAsSwitch = true;
      return moduleApi.createCompatUi(options);
    },
    flush,
    fireMutation() {
      for (const observer of observers) {
        if (observer.active) observer.callback([{ type: 'childList' }], observer);
      }
    },
    resetEvents() { events.length = 0; }
  };
}

// ───────────────────────────── 通用树辅助 ─────────────────────────────

function byPredicate(nodes, predicate) {
  for (const node of nodes) if (predicate(node)) return node;
  return null;
}

function byLabel(nodes, label, kind) {
  return byPredicate(nodes, (node) => node.label === label && (kind === undefined || node.kind === kind));
}

function latestNodes(pushed) {
  const map = new Map();
  for (const msg of pushed) {
    if (!msg || typeof msg !== 'object') continue;
    if (msg.type === 'tree' && Array.isArray(msg.nodes)) {
      map.clear();
      for (const node of msg.nodes) map.set(node.id, node);
    } else if (msg.type === 'patch') {
      if (Array.isArray(msg.upserts)) for (const node of msg.upserts) map.set(node.id, node);
      if (Array.isArray(msg.removedIds)) for (const id of msg.removedIds) map.delete(id);
    }
  }
  return [...map.values()];
}

function subscribeProjected(moduleApi, env, root) {
  env.setRoot(root);
  const ui = env.makeUi(moduleApi, true);
  const meta = ui.subscribe({ surfaceId: SURFACE_ID, generation: 1 });
  const treeMessage = env.pushed.find((msg) => msg && msg.type === 'tree') || null;
  return { ui, meta, treeMessage };
}

function makeCoordinator(core) {
  return new core.coord.DesktopCompatRuntimeCoordinator();
}

function acceptProjectedTree(core, message) {
  const co = makeCoordinator(core);
  const gen = co.armNextGeneration(message.surfaceId);
  const cloned = Object.assign({}, message, { generation: gen });
  const out = co.acceptPush(JSON.stringify(cloned));
  return { co, gen, out };
}

function acceptProjectedPatch(core, co, gen, patch) {
  const cloned = Object.assign({}, patch, { generation: gen });
  return co.acceptPush(JSON.stringify(cloned));
}

// ───────────────────────────── 静态判官 ─────────────────────────────

function judgeStatic(src, problems) {
  const fail = (tag, msg) => problems.push(`${tag} ${msg}`);
  const compat = src.compatUi;
  const client = src.client;
  const coordinator = src.coordinator;
  const protocol = src.protocol;

  const embedded = extractEmbedded(client);
  if (!embedded.ok) fail('[SYNC]', 'client.js 内嵌标记异常: ' + embedded.reason);
  else if (embedded.text !== compat.trim()) fail('[SYNC]', 'client.js 内嵌块与 compat-ui.js 不是逐字节一致（需同步）');

  const clientCode = stripEmbedded(client);
  const forbiddenCompat = [
    /\bfetch\s*\(/, /XMLHttpRequest/, /\blocalStorage\b/, /\bsessionStorage\b/,
    /\.cookie\b/, /\.contentWindow\b/, /\beval\s*\(/, /new\s+Function\s*\(/,
    /\bjavaScriptProxy\s*\(/, /registerJavaScriptProxy/, /allowUniversalAccessFromFileURLs/,
    /\.innerHTML\s*=/, /\bconsole\.(log|error|warn|info|debug)\s*\(/, /\bsetInterval\s*\(/,
    /child_process/, /\brequire\s*\(/
  ];
  for (const pattern of forbiddenCompat) {
    if (pattern.test(compat)) fail('[PRIVACY]', 'compat-ui.js 命中禁用模式: ' + pattern);
  }
  const forbiddenClient = [
    /\bjavaScriptProxy\s*\(/, /registerJavaScriptProxy/, /allowUniversalAccessFromFileURLs/,
    /\.contentWindow\b/, /\.cookie\b/, /\blocalStorage\b/, /\bsessionStorage\b/
  ];
  for (const pattern of forbiddenClient) {
    if (pattern.test(clientCode)) fail('[PRIVACY]', 'client.js 命中禁用模式: ' + pattern);
  }
  const pluginBranch = /dsh-hooks|dsh-pocket|better-sidebar|dshmarket|save-token|our-free-model|billion-context/;
  if (pluginBranch.test(compat)) fail('[PRIVACY]', 'compat-ui.js 不得按插件名分支');
  if (pluginBranch.test(client)) fail('[PRIVACY]', 'client.js 不得按插件名分支');

  if (!compat.includes('if (secret) node.secret = true;') ||
    !compat.includes("else if (typeof el.value === 'string')")) {
    fail('[PRIVACY]', '凭据字段 secret 分支/取值顺序缺失');
  }
  if (!compat.includes('function configureWireProjection(') ||
    !compat.includes('wireCheckboxAsSwitch = next.checkboxAsSwitch === true;')) {
    fail('[BRIDGE]', 'compat-ui.js 缺少 configureWireProjection 投影配置');
  }
  if (!clientCode.includes('__DSHM_COMPAT_UI_MODULE__.configureWireProjection({ checkboxAsSwitch: true })')) {
    fail('[BRIDGE]', 'client.js 创建适配器前未开启 checkboxAsSwitch 投影');
  }
  if (!clientCode.includes('__DSHM_COMPAT_UI_MODULE__.createCompatUi()')) {
    fail('[BRIDGE]', 'client.js 缺少单处惰性 createCompatUi 调用');
  }
  const createCalls = (clientCode.match(/createCompatUi\s*\(/g) || []).length;
  if (createCalls !== 1) fail('[BRIDGE]', `client.js 只允许一处 createCompatUi 调用，实际 ${createCalls}`);
  if (!compat.includes("if (tag === 'svg') return { kind: 'unsupported', hard: true, reason: 'svg' };")) {
    fail('[SVG-HARD]', 'compat-ui.js 不得放宽 svg 硬失败基线');
  }
  for (const token of ['checkbox-group', 'checkbox-mixed', 'missing-label', 'radio']) {
    if (!compat.includes(`reason: '${token}'`)) fail('[STATIC]', '缺少安全降级原因: ' + token);
  }
  const observeBlocks = Array.from(compat.matchAll(/\.observe\([^,]+,\s*\{([\s\S]*?)\}\);/g), (match) => match[1]);
  const observedBlock = observeBlocks.find((block) => /attributeFilter\s*:/.test(block));
  if (observedBlock === undefined) {
    fail('[R55]', '页面观察器必须保留显式 attributeFilter');
  } else {
    const filter = /attributeFilter\s*:\s*(?:OBSERVED_ATTRIBUTES\.slice\(\)|state\.nativeLayout\s*\?\s*OBSERVED_ATTRIBUTES\.concat\(NATIVE_ICON_OBSERVED_ATTRIBUTES\)\s*:\s*OBSERVED_ATTRIBUTES\.slice\(\))/;
    const base = /const OBSERVED_ATTRIBUTES = Object\.freeze\(\[([\s\S]*?)\]\)/.exec(compat)?.[1] ?? '';
    if (!filter.test(observedBlock) || !/['"]hidden['"]/.test(base) || !/['"]aria-hidden['"]/.test(base)) {
      fail('[R55]', '页面观察器需保留 hidden/aria-hidden 显隐观察');
    }
    if (/['"](?:style|class)['"]/.test(base)) fail('[R55]', '页面观察器不得全量监听 style/class');
  }

  const pairsMatch = /const COMPAT_KIND_PAIRS: string\[\] = \[([\s\S]*?)\];/.exec(coordinator);
  if (pairsMatch === null) {
    fail('[PROTOCOL]', 'coordinator 缺少 COMPAT_KIND_PAIRS');
  } else {
    if (pairsMatch[1].includes("'checkbox'")) {
      fail('[PROTOCOL]', 'COMPAT_KIND_PAIRS 不得新增 checkbox 白名单');
    }
    if (!/'radio'\s*,\s*'radio'/.test(pairsMatch[1])) {
      fail('[PROTOCOL]', "COMPAT_KIND_PAIRS 必须显式映射 'radio' → 'radio'");
    }
  }
  if (!/function compatWireKind\(rawKind: string\): string \{[\s\S]*?return 'unsupported';\s*\}/.test(coordinator)) {
    fail('[PROTOCOL]', 'compatWireKind 必须保留未知 kind → unsupported 兜底');
  }
  if (!/else if \(kind === 'radio'\)[\s\S]*?getString\(raw, 'radioGroup'\)[\s\S]*?getBoolean\(raw, 'checked'\)/.test(coordinator)) {
    fail('[PROTOCOL]', 'coordinator radio 分支必须读取 radioGroup 与 boolean checked');
  }
  if (!/export const COMPAT_UI_PROTOCOL_VERSION: number = 1;/.test(protocol)) {
    fail('[PROTOCOL]', 'CompatUI 协议版本必须保持 1');
  }
  if (!protocol.includes("{ kind: 'switch', control: CompatControl.Switch, arkui: 'Toggle(ToggleType.Switch)' }")) {
    fail('[PROTOCOL]', 'ArkTS switch 控件映射缺失');
  }
  const mappingBlock = /export const COMPAT_KIND_MAPPING: CompatKindMapping\[\] = \[([\s\S]*?)\];/.exec(protocol);
  if (mappingBlock === null) {
    fail('[PROTOCOL]', '缺少 COMPAT_KIND_MAPPING');
  } else {
    if (mappingBlock[1].includes("kind: 'checkbox'")) {
      fail('[PROTOCOL]', 'COMPAT_KIND_MAPPING 不得新增 checkbox');
    }
    if (!/kind:\s*'radio'\s*,\s*control:\s*CompatControl\.Radio\s*,\s*arkui:\s*'Radio'/.test(mappingBlock[1])) {
      fail('[PROTOCOL]', "COMPAT_KIND_MAPPING 必须映射 radio → CompatControl.Radio/Radio");
    }
  }
}

// ───────────────────────────── dsh-hooks 夹具 ─────────────────────────────

const HOOK_EVENTS = [
  'turn/start', 'turn/end', 'step/start', 'step/end', 'tool/before', 'tool/after',
  'tool/error', 'message/user', 'message/assistant', 'session/start', 'session/end',
  'subagent/start', 'subagent/end', 'notification/send', 'notification/click',
  'approval/request', 'approval/response', 'error'
];

function buildHooksFixture(env) {
  const el = env.el;
  const cardHead = el('div', { class: 'dh-card-head' }, [
    el('strong', {}, ['dsh-hooks']), el('span', { class: 'dh-badge' }, ['v0.14.5']),
    el('span', { class: 'dh-badge' }, ['hookCount=2'])
  ]);
  const eventSelect = el('select', { class: 'dh-select', name: 'event' },
    HOOK_EVENTS.map((value) => el('option', { value, selected: value === 'turn/end' }, [value])));
  const reasonInput = el('input', { type: 'text', name: 'reason', value: 'completed', placeholder: 'completed' }, []);
  const toolInput = el('input', { type: 'text', name: 'tool', value: '', placeholder: 'pwsh' }, []);
  const mockInputs = [
    ['runningSubagents（可选）', '1200'],
    ['durationMs（可选）', '120000'],
    ['usage 输入（可选）', '45000'],
    ['usage 输出（可选）', '9000']
  ].map(([labelText, placeholder]) => el('label', { class: 'dh-field' }, [
    el('span', {}, [labelText]), el('input', { type: 'text', inputmode: 'numeric', placeholder }, [])
  ]));
  const eventField = el('label', { class: 'dh-field' }, [el('span', {}, ['事件']), eventSelect]);
  const reasonField = el('label', { class: 'dh-field' }, [el('span', {}, ['reason']), reasonInput]);
  const toolField = el('label', { class: 'dh-field' }, [el('span', {}, ['tool（可选）']), toolInput]);
  const mockButton = el('button', { type: 'button' }, ['模拟（看匹配）']);
  const execButton = el('button', { type: 'button' }, ['执行（真实触发）']);
  const sectionManual = el('section', { class: 'dh-card' }, [
    el('h3', {}, ['手动测试']), eventField, reasonField, toolField,
    ...mockInputs, mockButton, execButton
  ]);

  const channelSelect = el('select', { class: 'dh-select', name: 'notifyChannel' }, [
    el('option', { value: 'webhook', selected: true }, ['webhook']),
    el('option', { value: 'desktop' }, ['desktop'])
  ]);
  const channelField = el('label', { class: 'dh-field' }, [el('span', {}, ['渠道']), channelSelect]);
  const urlInput = el('input', { type: 'text', name: 'notifyUrl', value: '', placeholder: 'https://hooks.slack.com/…' }, []);
  const urlField = el('label', { class: 'dh-field' }, [el('span', {}, ['URL（留空用 DSH_HOOKS_WEBHOOK_URL）']), urlInput]);
  const slackInput = el('input', { type: 'checkbox', name: 'notifySlack' }, []);
  const slackField = el('label', { class: 'dh-check' }, [slackInput, 'Slack 风格单行摘要']);
  const sendButton = el('button', { type: 'button' }, ['发送测试通知']);
  const sectionNotify = el('section', { class: 'dh-card' }, [
    el('h3', {}, ['通知测试']), channelField, urlField, slackField, sendButton
  ]);

  const feishuButton = el('button', { type: 'button' }, ['扫码连接飞书']);
  const sectionFeishu = el('section', { class: 'dh-card' }, [
    el('h3', {}, ['飞书通知']), el('p', {}, ['未连接']), feishuButton
  ]);
  const editButton = el('button', { type: 'button' }, ['编辑']);
  const sectionHooks = el('section', { class: 'dh-card' }, [
    el('h3', {}, ['当前 hooks']), el('span', {}, ['turn/end → notify']), editButton
  ]);
  const sectionHistory = el('section', { class: 'dh-card' }, [
    el('h3', {}, ['执行历史']), el('p', {}, ['暂无记录'])
  ]);

  const root = el('div', { class: 'dh-root' }, [
    cardHead, sectionManual, sectionNotify, sectionFeishu, sectionHooks, sectionHistory
  ]);

  // React 风格受控事件：select 切换条件渲染 reason 字段；复选框状态由真实 click 翻转并回写属性。
  eventSelect.addEventListener('change', () => {
    if (eventSelect.value === 'turn/start') {
      if (reasonField.parentElement === sectionManual) sectionManual.removeChild(reasonField);
    } else if (eventSelect.value === 'turn/end') {
      if (reasonField.parentElement === null) sectionManual.appendChild(reasonField);
    }
  });
  slackInput.addEventListener('change', () => {
    if (slackInput.checked) slackInput.attrs.set('checked', '');
    else slackInput.attrs.delete('checked');
  });

  return { root, eventSelect, reasonInput, reasonField, toolInput, channelSelect, urlInput, slackInput, slackField };
}

function testHooksFixture(compatSrc, core, problems) {
  const fail = (tag, msg) => problems.push(`${tag} ${msg}`);
  const moduleApi = loadCompatModule(compatSrc);
  const env = createFakeEnv();
  const fx = buildHooksFixture(env);
  const { ui, meta, treeMessage } = subscribeProjected(moduleApi, env, fx.root);
  if (meta.status !== 'ready') {
    fail('[HOOKS]', `投影响应 ready，实际 ${meta.status}（${meta.reason}）`);
    return;
  }
  if (treeMessage === null || treeMessage.type !== 'tree') {
    fail('[HOOKS]', '未推送首棵树');
    return;
  }
  const nodes = treeMessage.nodes;
  if (nodes.length > 256) fail('[HOOKS]', `节点超限 ${nodes.length}`);
  for (const node of nodes) {
    if (!ALLOWED_HOST_KINDS.has(node.kind)) fail('[HOOKS]', `未知 kind ${node.kind}`);
    if (node.kind === 'checkbox') fail('[HOOKS]', `checkbox 未投影为 switch: ${node.label}`);
    if (node.kind === 'unsupported') fail('[HOOKS]', `页面出现 unsupported: ${node.reason}`);
  }
  const eventNode = byLabel(nodes, '事件', 'select');
  if (!eventNode) fail('[LABEL]', '事件 select 未找到干净标题（label 可能被 option 文案污染）');
  else {
    if (eventNode.options.length !== 18) fail('[HOOKS]', `事件 select 选项数 ${eventNode.options.length} != 18`);
    if (eventNode.value !== 'turn/end') fail('[HOOKS]', `事件 select 初值 ${eventNode.value} != turn/end`);
    if (eventNode.label !== '事件') fail('[LABEL]', `事件 select label=${eventNode.label}`);
  }
  const channelNode = byLabel(nodes, '渠道', 'select');
  if (!channelNode || channelNode.value !== 'webhook' || channelNode.options.length !== 2) {
    fail('[LABEL]', '渠道 select 标题/选项/初值异常');
  }
  const reasonNode = byLabel(nodes, 'reason', 'text-input');
  if (!reasonNode || reasonNode.value !== 'completed') fail('[HOOKS]', 'reason 受控输入缺失/值异常');
  const toolNode = byLabel(nodes, 'tool（可选）', 'text-input');
  if (!toolNode || toolNode.placeholder !== 'pwsh') fail('[HOOKS]', 'tool 输入缺失/placeholder 异常');
  if (!byLabel(nodes, 'runningSubagents（可选）', 'text-input')) fail('[HOOKS]', 'numeric mock 字段 label 缺失');
  const urlNode = byLabel(nodes, 'URL（留空用 DSH_HOOKS_WEBHOOK_URL）', 'text-input');
  if (!urlNode || urlNode.placeholder !== 'https://hooks.slack.com/…') fail('[HOOKS]', 'URL 输入缺失/placeholder 异常');
  const slackNode = byLabel(nodes, 'Slack 风格单行摘要', 'switch');
  if (!slackNode) fail('[CHECKBOX]', 'Slack checkbox 未映射为 switch 且 label 正确');
  else if (slackNode.checked !== false || slackNode.disabled !== false) fail('[CHECKBOX]', 'Slack switch checked/disabled 异常');

  // 重复标题去重：字段 label 文本不得再作为独立 text 节点出现。
  const duplicateTokens = ['事件', 'reason', 'tool（可选）', '渠道', 'URL（留空用 DSH_HOOKS_WEBHOOK_URL）', 'Slack 风格单行摘要'];
  for (const token of duplicateTokens) {
    const dup = nodes.some((node) => node.kind === 'text' && node.text === token);
    if (dup) fail('[DEDUP]', `字段标题重复出现为独立 text: ${token}`);
    const withLabel = nodes.filter((node) => node.label === token);
    if (withLabel.length > 1) fail('[DEDUP]', `字段标题重复 ${token} × ${withLabel.length}`);
  }
  if (!byPredicate(nodes, (node) => node.kind === 'heading' && node.text === '手动测试')) {
    fail('[HOOKS]', 'section 标题缺失');
  }
  if (env.counters.consoleLogs !== 0) fail('[PRIVACY]', 'hostcore 产生日志输出');
  if (env.counters.storageReads !== 0 || env.counters.networkCalls !== 0) fail('[PRIVACY]', 'hostcore 访问存储/网络');

  // e2e：hostcore ready 树 → coordinator → ArkTS protocol 解析。
  const accepted = acceptProjectedTree(core, treeMessage);
  if (!accepted.out.mirrored || accepted.out.tree.status !== 'ready') {
    fail('[HOOKS]', `coordinator 未接管 ready 树（code=${accepted.out.code} status=${accepted.out.tree.status}）`);
  } else {
    const treeNodes = accepted.out.tree.nodes;
    const wireSwitch = treeNodes.find((node) => node.kind === 'switch' && node.label === 'Slack 风格单行摘要');
    if (!wireSwitch || wireSwitch.value !== false) fail('[CHECKBOX]', 'coordinator switch value 初值异常');
    const wireSelect = treeNodes.find((node) => node.kind === 'select' && node.label === '事件');
    if (!wireSelect || wireSelect.value !== 'turn/end') fail('[HOOKS]', 'coordinator select 映射异常');
  }

  // 动作：toggle / change / click 映射真实 input checkbox 并受控 patch 更新。
  if (!slackNode) return;
  const slackId = slackNode.id;
  let co = accepted.co;
  let gen = accepted.gen;
  if (!accepted.out.mirrored) return;
  const steps = [
    ['toggle', true, 11],
    ['change', false, 12],
    ['click', true, 13]
  ];
  for (const [type, expectedChecked, seq] of steps) {
    env.resetEvents();
    const result = ui.dispatch({ nodeId: slackId, type, seq });
    if (!result || result.accepted !== true) fail('[ACTION]', `${type} 动作未被接受: ${result && result.reason}`);
    if (fx.slackInput.checked !== expectedChecked) fail('[ACTION]', `${type} 后真实 input.checked=${fx.slackInput.checked} 期望 ${expectedChecked}`);
    const types = env.events.map((e) => e.type);
    if (!types.includes('change') || !types.includes('click')) fail('[ACTION]', `${type} 未在真实 input 派发 change/click: ${types.join(',')}`);
    env.flush();
    const patch = env.pushed[env.pushed.length - 1];
    if (!patch || patch.type !== 'patch') {
      fail('[ACTION]', `${type} 后未推送 patch`);
      continue;
    }
    const up = patch.upserts.find((node) => node.id === slackId && node.kind === 'switch');
    if (!up || up.checked !== expectedChecked) fail('[ACTION]', `${type} patch 未更新 checked=${expectedChecked}`);
    const fed = acceptProjectedPatch(core, co, gen, patch);
    if (!fed.ok || !fed.mirrored) {
      fail('[ACTION]', `${type} patch coordinator 拒绝（code=${fed.code} status=${fed.tree && fed.tree.status}）`);
    } else {
      const n = fed.tree.nodes.find((node) => node.id === slackId);
      if (!n || n.value !== expectedChecked) fail('[ACTION]', `${type} coordinator switch value 未更新`);
    }
  }

  // 受控 TextInput：输入 → patch 值；清空 + blur → 回 placeholder；不泄漏页面值到隐私字段。
  if (urlNode) {
    env.resetEvents();
    const r1 = ui.dispatch({ nodeId: urlNode.id, type: 'input', value: 'https://example.invalid/hook', commit: true, seq: 21 });
    if (!r1 || r1.accepted !== true || fx.urlInput.value !== 'https://example.invalid/hook') fail('[HOOKS]', 'URL 受控输入未写入真实 input');
    const t1 = env.events.map((e) => e.type);
    if (!t1.includes('input') || !t1.includes('change')) fail('[HOOKS]', `输入事件异常: ${t1.join(',')}`);
    env.flush();
    let patch = env.pushed[env.pushed.length - 1];
    let up = patch && patch.type === 'patch' && patch.upserts.find((node) => node.id === urlNode.id);
    if (!up || up.value !== 'https://example.invalid/hook' || up.kind !== 'text-input') fail('[HOOKS]', 'URL 输入 patch 值异常');
    env.resetEvents();
    const r2 = ui.dispatch({ nodeId: urlNode.id, type: 'input', value: '', commit: true, blur: true, seq: 22 });
    if (!r2 || r2.accepted !== true || fx.urlInput.value !== '') fail('[HOOKS]', 'URL 清空+blur 失败');
    const t2 = env.events.map((e) => e.type);
    if (!t2.includes('change') || !t2.includes('blur')) fail('[HOOKS]', `清空+blur 事件异常: ${t2.join(',')}`);
    env.flush();
    patch = env.pushed[env.pushed.length - 1];
    up = patch && patch.type === 'patch' && patch.upserts.find((node) => node.id === urlNode.id);
    if (!up || up.value !== '' || up.placeholder !== 'https://hooks.slack.com/…') fail('[HOOKS]', '清空后 patch 未保留 placeholder');
  }

  // 受控 Select：条件行改变中间节点顺序，v1 无插入索引，要求返回有序树。
  if (eventNode && reasonNode) {
    const r1 = ui.dispatch({ nodeId: eventNode.id, type: 'select', value: 'turn/start', seq: 31 });
    if (!r1 || r1.accepted !== true || fx.eventSelect.value !== 'turn/start') fail('[HOOKS]', 'Select 切 turn/start 失败');
    env.flush();
    const patch1 = env.pushed[env.pushed.length - 1];
    if (!patch1 || patch1.type !== 'tree' || patch1.nodes.some(node => node.id === reasonNode.id)) {
      fail('[HOOKS]', 'Select 条件渲染移除 reason 行后未给出有序树');
    }
    const after1 = latestNodes(env.pushed);
    if (byPredicate(after1, (node) => node.id === reasonNode.id)) fail('[HOOKS]', 'reason 行移除后仍存在');
    const r2 = ui.dispatch({ nodeId: eventNode.id, type: 'select', value: 'turn/end', seq: 32 });
    if (!r2 || r2.accepted !== true || fx.eventSelect.value !== 'turn/end') fail('[HOOKS]', 'Select 切回 turn/end 失败');
    env.flush();
    const patch2 = env.pushed[env.pushed.length - 1];
    // The fixture appends the re-created field after the last manual-test button.
    const next = patch2?.type === 'tree' ? patch2.nodes : [];
    const at = next.findIndex(node => node.kind === 'text-input' && node.label === 'reason');
    if (at < 1 || next[at - 1].label !== '执行（真实触发）' || next[at].value !== 'completed') {
      fail('[HOOKS]', 'Select 切回后 reason 行未按 DOM 顺序恢复');
    }
  }
}

// ───────────────────────────── dsh-better-sidebar 夹具 / svg ─────────────────────────────

function buildSidebarFixture(env) {
  const el = env.el;
  const svgIcon = (attrs = {}, children = []) => el('svg', attrs, children);
  const switches = ['打开工具', '自定义 CSS', '移动端选项'].map((labelText, index) => el('label', { class: 'switch' }, [
    el('input', { type: 'checkbox', 'aria-label': labelText, checked: index === 0 }, []),
    el('span', { 'aria-hidden': 'true' }, [])
  ]));
  const textarea = el('textarea', { 'aria-label': '自定义 CSS', placeholder: 'body { }', rows: '6' }, []);
  textarea._value = '.x{color:red}';
  const cardMain = el('button', { type: 'button', 'aria-pressed': 'false' }, [
    svgIcon({}, [el('path', { d: 'M0 0' }, [])]),
    el('span', {}, ['卡片 A'])
  ]);
  const cardSettings = el('button', { type: 'button', 'aria-label': '卡片 A 设置' }, [
    svgIcon({}, [el('path', { d: 'M1 1' }, [])])
  ]);
  const addCard = el('button', { type: 'button' }, [
    svgIcon({}, [el('path', { d: 'M2 2' }, [])]),
    el('span', {}, ['添加'])
  ]);
  const header = el('div', { class: 'card-head' }, [
    svgIcon({ 'aria-hidden': 'true' }, [el('path', { d: 'M3 3' }, [])]),
    el('span', {}, ['侧栏设置'])
  ]);
  // 无文本/无交互/无语义的独立装饰图标，父节自带标签文本 → 安全忽略。
  const logoRow = el('div', { class: 'logo-row' }, [
    svgIcon({}, [el('path', { d: 'M4 4' }, [])]),
    el('span', {}, ['设置卡片'])
  ]);
  const root = el('div', { class: 'sidebar-settings' }, [
    header, logoRow, el('p', {}, ['DSH-better-sidebar v0.31.1']),
    ...switches, textarea, cardMain, cardSettings, addCard
  ]);
  return { root, switches, textarea, cardMain, cardSettings, addCard };
}

function testSidebarFixture(compatSrc, core, problems) {
  const fail = (tag, msg) => problems.push(`${tag} ${msg}`);
  const moduleApi = loadCompatModule(compatSrc);
  const env = createFakeEnv();
  const fx = buildSidebarFixture(env);
  const { meta, treeMessage } = subscribeProjected(moduleApi, env, fx.root);
  if (meta.status !== 'ready') {
    if (meta.reason === 'svg') fail('[SVG]', `装饰性 svg 未被安全忽略，整页回退 reason=svg`);
    else fail('[SIDEBAR]', `侧栏页投影响应 ready，实际 ${meta.status}（${meta.reason}）`);
    return;
  }
  const nodes = treeMessage.nodes;
  for (const labelText of ['打开工具', '自定义 CSS', '移动端选项']) {
    const sw = byLabel(nodes, labelText, 'switch');
    if (!sw) fail('[SIDEBAR]', `开关 ${labelText} 未投影为 switch`);
  }
  const area = byLabel(nodes, '自定义 CSS', 'textarea');
  if (!area || area.value !== '.x{color:red}') fail('[SIDEBAR]', 'textarea label/value 异常');
  if (nodes.some((node) => node.kind === 'unsupported')) fail('[SVG]', '装饰性 svg 仍产生 unsupported');
  if (!byLabel(nodes, '卡片 A', 'button') || !byLabel(nodes, '卡片 A 设置', 'button') || !byLabel(nodes, '添加', 'button')) {
    fail('[SVG]', '带装饰图标的按钮可读名丢失');
  }
  // 三个 checkbox 互不分组（无 name / 不在 fieldset/group）且各自 aria-label 保留。
  const accepted = acceptProjectedTree(core, treeMessage);
  if (!accepted.out.mirrored || accepted.out.tree.status !== 'ready') fail('[SIDEBAR]', 'coordinator 未接管侧栏页');

  // 有害 svg：role=img / 含 title 文本 / 无标签独立 svg 仍硬失败。
  const harmfulCases = [
    ['role-img', (e) => e.el('div', {}, [
      e.el('p', {}, ['统计']),
      e.el('svg', { role: 'img', 'aria-label': '趋势图' }, [e.el('path', {}, [])])
    ])],
    ['title-text', (e) => e.el('div', {}, [
      e.el('p', {}, ['统计']),
      e.el('svg', {}, [e.el('title', {}, ['销售图表']), e.el('path', {}, [])])
    ])],
    ['standalone-unlabeled', (e) => e.el('div', {}, [
      e.el('svg', {}, [e.el('path', {}, [])])
    ])]
  ];
  for (const [name, build] of harmfulCases) {
    const env2 = createFakeEnv();
    const root = build(env2);
    const sub = subscribeProjected(moduleApi, env2, root);
    if (sub.meta.status !== 'unsupported' || sub.meta.reason !== 'svg') {
      fail('[SVG-HARD]', `${name} svg 应硬失败 reason=svg，实际 ${sub.meta.status}/${sub.meta.reason}`);
    }
  }
}

// ───────────────────────────── dsh-pocket role=switch / 邻近标题 ─────────────────────────────

function testPocketFixture(compatSrc, core, problems) {
  const fail = (tag, msg) => problems.push(`${tag} ${msg}`);
  const moduleApi = loadCompatModule(compatSrc);
  const env = createFakeEnv();
  const el = env.el;
  const switchBtn = el('button', { type: 'button', role: 'switch', 'aria-checked': 'false', class: 'pocket-switch' }, [
    el('span', { class: 'thumb', 'aria-hidden': 'true' }, [])
  ]);
  switchBtn.addEventListener('click', () => {
    const next = switchBtn.getAttribute('aria-checked') !== 'true';
    switchBtn.setAttribute('aria-checked', next ? 'true' : 'false');
  });
  const rowSwitch = el('div', { class: 'row' }, [el('span', { class: 'row-label' }, ['桌面通知']), switchBtn]);
  const passwordInput = el('input', { type: 'password', placeholder: '输入同步密码' }, []);
  passwordInput._value = 'pocket-super-secret-987';
  const rowPassword = el('div', { class: 'row' }, [el('span', { class: 'row-label' }, ['同步密码']), passwordInput]);
  const disclaimer = el('label', {}, [el('input', { type: 'checkbox' }, []), '我已阅读免责声明']);
  const root = el('div', { class: 'pocket-settings' }, [
    el('div', {}, [el('strong', {}, ['dsh-pocket']), el('p', {}, ['设备配对'])]),
    rowSwitch, rowPassword, disclaimer
  ]);
  const { ui, meta, treeMessage } = subscribeProjected(moduleApi, env, root);
  if (meta.status !== 'ready') {
    fail('[POCKET]', `角色切换页投影响应 ready，实际 ${meta.status}（${meta.reason}）`);
    return;
  }
  const nodes = treeMessage.nodes;
  const sw = byLabel(nodes, '桌面通知', 'switch');
  if (!sw) fail('[LABEL]', 'role=switch button 未从邻近标题得到可读名');
  else if (sw.checked !== false) fail('[POCKET]', 'role=switch 初值异常');
  const pwd = byLabel(nodes, '同步密码', 'text-input');
  if (!pwd) fail('[LABEL]', '缺 label for 的 password input 未从邻近文本得到可读名');
  else if (pwd.secret !== true || 'value' in pwd) fail('[PRIVACY]', 'password 字段 secret 标记/value 泄漏');
  const disclaimerSwitch = byLabel(nodes, '我已阅读免责声明', 'switch');
  if (!disclaimerSwitch) fail('[CHECKBOX]', '弹层内 checkbox 未映射/名称缺失');
  if (env.pushedRaw.join('\n').includes('pocket-super-secret-987')) fail('[PRIVACY]', '密码明文进入推送');
  if (env.counters.passwordValueReads !== 0) fail('[PRIVACY]', 'hostcore 读取了 password.value');
  if (nodes.some((node) => node.kind === 'checkbox')) fail('[CHECKBOX]', 'pocket 页面仍有 checkbox kind');

  const accepted = acceptProjectedTree(core, treeMessage);
  if (!accepted.out.mirrored || accepted.out.tree.status !== 'ready') {
    fail('[POCKET]', 'coordinator 未接管 pocket 形状树');
  } else if (sw) {
    const wire = accepted.out.tree.nodes.find((node) => node.id === sw.id);
    if (!wire || wire.kind !== 'switch' || wire.value !== false) fail('[POCKET]', 'coordinator role=switch 映射异常');
    const r = ui.dispatch({ nodeId: sw.id, type: 'toggle', seq: 41 });
    if (!r || r.accepted !== true) fail('[ACTION]', 'role=switch toggle 未被接受');
    if (switchBtn.getAttribute('aria-checked') !== 'true') fail('[ACTION]', 'role=switch click 未回写真实按钮 aria-checked');
    env.flush();
    const patch = env.pushed[env.pushed.length - 1];
    if (!patch || patch.type !== 'patch' || !patch.upserts.some((node) => node.id === sw.id && node.checked === true)) {
      fail('[ACTION]', 'role=switch toggle 后 patch 未反映 checked=true');
    } else {
      const fed = acceptProjectedPatch(core, accepted.co, accepted.gen, patch);
      if (!fed.ok || !fed.mirrored) fail('[ACTION]', 'role=switch patch coordinator 拒绝');
      else {
        const n = fed.tree.nodes.find((node) => node.id === sw.id);
        if (!n || n.value !== true) fail('[ACTION]', 'role=switch coordinator value 未更新');
      }
    }
  }

  // 真实 dsh-pocket 默认页含 a[target=_blank]：仍应整面硬回退（不误放宽外链）。
  const env2 = createFakeEnv();
  const link = env2.el('a', { href: 'https://github.com/example/dsh-pocket', target: '_blank' }, ['GitHub']);
  const root2 = env2.el('div', {}, [link, env2.el('p', {}, ['设备配对'])]);
  const sub2 = subscribeProjected(moduleApi, env2, root2);
  if (sub2.meta.status !== 'unsupported' || sub2.meta.reason !== 'new-window-link') {
    fail('[FALLBACK]', `外链页应硬回退 new-window-link，实际 ${sub2.meta.status}/${sub2.meta.reason}`);
  }
}

// ───────────────────────────── 安全降级：radio / 多选组 / mixed / 缺标签 ─────────────────────────────

function makeFillers(env, count) {
  const list = [];
  for (let i = 0; i < count; i += 1) list.push(env.el('button', { type: 'button' }, ['操作 ' + i]));
  return list;
}

function testSafetyFixture(compatSrc, core, problems) {
  const fail = (tag, msg) => problems.push(`${tag} ${msg}`);
  const moduleApi = loadCompatModule(compatSrc);

  function runCase(name, build, expectedReason, tag) {
    const env = createFakeEnv();
    const root = build(env);
    const { meta, treeMessage } = subscribeProjected(moduleApi, env, root);
    if (meta.status !== 'ready') {
      fail(tag, `${name} 含填充节点时应为 ready（单节点 unsupported）实际 ${meta.status}/${meta.reason}`);
      return null;
    }
    const unsupported = treeMessage.nodes.filter((node) => node.kind === 'unsupported');
    if (!unsupported.some((node) => node.reason === expectedReason)) {
      fail(tag, `${name} 缺少 unsupported reason=${expectedReason}（got ${unsupported.map((n) => n.reason).join(',') || 'none'}）`);
    }
    if (treeMessage.nodes.some((node) => node.kind === 'switch' && node.label !== undefined && name.indexOf(node.label) >= 0)) {
      fail(tag, `${name} 不应误映射为 switch`);
    }
    const accepted = acceptProjectedTree(core, treeMessage);
    if (accepted.out.mirrored !== false || accepted.out.tree.status !== 'unsupported') {
      fail('[FALLBACK]', `${name} 端到端应整面回退（mirrored=${accepted.out.mirrored} status=${accepted.out.tree.status}）`);
    }
    return { treeMessage, meta };
  }

  // 少数不支持的控件让原生端放弃基线。恢复时第一条消息必须能独立重建整树。
  {
    const env = createFakeEnv();
    const unsupported = env.el('my-widget', {}, ['Custom']);
    const root = env.el('div', {}, [...makeFillers(env, 20), unsupported]);
    const { treeMessage } = subscribeProjected(moduleApi, env, root);
    const { co, gen, out } = acceptProjectedTree(core, treeMessage);
    if (out.mirrored || treeMessage.status !== 'ready') fail('[FALLBACK]', '应先触发节点级不兼容导致的整面回退');
    root.removeChild(unsupported);
    env.fireMutation();
    env.flush();
    const recovered = env.pushed.at(-1);
    if (recovered.type !== 'tree' || !acceptProjectedPatch(core, co, gen, recovered).mirrored) {
      fail('[FALLBACK]', '移除不支持节点后没有自动重建原生镜像');
    }
    root.appendChild(env.el('button', {}, ['Added']));
    env.fireMutation();
    env.flush();
    const delta = env.pushed.at(-1);
    if (delta.type !== 'patch' || !acceptProjectedPatch(core, co, gen, delta).mirrored) {
      fail('[FALLBACK]', '恢复后普通更新应回到增量推送');
    }
  }

  function runRadioFallback(name, build, tag, options = {}) {
    const env = createFakeEnv();
    const root = build(env);
    const { meta, treeMessage } = subscribeProjected(moduleApi, env, root);
    const pattern = options.reason || /radio/;
    if (meta.status === 'unsupported') {
      if (!pattern.test(meta.reason || '') && meta.reason !== 'unsupported-ratio') {
        fail(tag, `${name} 整页回退原因应含 radio，实际 ${meta.status}/${meta.reason}`);
      }
      return;
    }
    if (meta.status !== 'ready') {
      fail(tag, `${name} 应为 ready（单节点 unsupported）或整页 unsupported，实际 ${meta.status}/${meta.reason}`);
      return;
    }
    const nodes = treeMessage.nodes || [];
    const bad = nodes.filter((node) => node.kind === 'unsupported' && pattern.test(node.reason || ''));
    if (bad.length === 0) {
      fail(tag, `${name} 缺少 radio 类 unsupported（got ${nodes.filter((node) => node.kind === 'unsupported').map((node) => node.reason).join(',') || 'none'}）`);
    }
    if (options.exactReason && !nodes.some((node) => node.kind === 'unsupported' && node.reason === options.exactReason)) {
      fail(tag, `${name} 缺少 unsupported reason=${options.exactReason}`);
    }
    const accepted = acceptProjectedTree(core, treeMessage);
    if (accepted.out.mirrored !== false || accepted.out.tree.status !== 'unsupported') {
      fail('[FALLBACK]', `${name} 端到端应整面回退（mirrored=${accepted.out.mirrored} status=${accepted.out.tree.status}）`);
    }
  }

  const radioInput = (env, attrs) => env.el('input', { type: 'radio', ...attrs }, []);
  const radioRow = (env, attrs, text) => env.el('label', {}, [radioInput(env, attrs), text]);

  runRadioFallback('radio-role-custom', (env) => env.el('div', {}, [
    env.el('div', { role: 'radio', 'aria-checked': 'false', 'aria-label': '自定义选择' }, [env.el('span', {}, ['A'])]),
    ...makeFillers(env, 20)
  ]), '[RADIO]', { exactReason: 'radio' });

  runRadioFallback('radio-isolated-form', (env) => env.el('div', {}, [
    env.el('form', {}, [radioRow(env, { name: 'plan', value: 'a' }, '孤立选项')]),
    ...makeFillers(env, 20)
  ]), '[RADIO]');

  runRadioFallback('radio-unnamed', (env) => env.el('div', {}, [
    env.el('form', {}, [
      radioRow(env, { value: 'a' }, '匿名 A'),
      radioRow(env, { value: 'b' }, '匿名 B')
    ]),
    ...makeFillers(env, 20)
  ]), '[RADIO]');

  runRadioFallback('radio-incomplete-unlabeled-member', (env) => env.el('div', {}, [
    env.el('form', {}, [
      radioRow(env, { name: 'plan', value: 'a' }, '有标签'),
      env.el('div', {}, [radioInput(env, { name: 'plan', value: 'b' })])
    ]),
    ...makeFillers(env, 20)
  ]), '[RADIO]', { reason: /radio|missing-label/ });

  runRadioFallback('radio-cross-form-attr', (env) => env.el('div', {}, [
    env.el('form', { id: 'first-form' }, [
      radioRow(env, { name: 'plan', value: 'a' }, '表单一'),
      radioRow(env, { name: 'plan', value: 'b', form: 'second-form' }, '表单二')
    ]),
    env.el('form', { id: 'second-form' }, []),
    ...makeFillers(env, 20)
  ]), '[RADIO]');

  runRadioFallback('radio-mixed-custom-peer', (env) => env.el('div', {}, [
    env.el('form', {}, [
      radioRow(env, { name: 'plan', value: 'a', checked: true }, '原生 A'),
      radioRow(env, { name: 'plan', value: 'b' }, '原生 B'),
      env.el('div', { role: 'radio', 'aria-checked': 'false', 'aria-label': '自定义 C' }, [])
    ]),
    ...makeFillers(env, 20)
  ]), '[RADIO]');

  runCase('checkbox-group-name', (env) => env.el('div', {}, [
    env.el('label', {}, [env.el('input', { type: 'checkbox', name: 'color', value: 'r' }, []), '红']),
    env.el('label', {}, [env.el('input', { type: 'checkbox', name: 'color', value: 'g' }, []), '绿']),
    ...makeFillers(env, 20)
  ]), 'checkbox-group', '[GROUP]');

  runCase('checkbox-group-fieldset', (env) => env.el('div', {}, [
    env.el('fieldset', {}, [
      env.el('legend', {}, ['通知']),
      env.el('label', {}, [env.el('input', { type: 'checkbox' }, []), '邮件']),
      env.el('label', {}, [env.el('input', { type: 'checkbox' }, []), '短信'])
    ]), ...makeFillers(env, 20)
  ]), 'checkbox-group', '[GROUP]');

  runCase('checkbox-mixed-prop', (env) => {
    const mixed = env.el('input', { type: 'checkbox', 'aria-label': '全选' }, []);
    mixed.indeterminate = true;
    return env.el('div', {}, [mixed, ...makeFillers(env, 20)]);
  }, 'checkbox-mixed', '[MIXED]');

  runCase('checkbox-mixed-aria', (env) => env.el('div', {}, [
    env.el('input', { type: 'checkbox', 'aria-checked': 'mixed', 'aria-label': '部分选中' }, []),
    ...makeFillers(env, 20)
  ]), 'checkbox-mixed', '[MIXED]');

  runCase('missing-label-input', (env) => env.el('div', {}, [
    env.el('div', {}, [env.el('input', { type: 'text' }, [])]),
    ...makeFillers(env, 20)
  ]), 'missing-label', '[MISSING]');

  runCase('missing-label-switch', (env) => env.el('div', {}, [
    env.el('div', {}, [env.el('button', { type: 'button', role: 'switch', 'aria-checked': 'false' }, [env.el('span', {}, [])])]),
    ...makeFillers(env, 20)
  ]), 'missing-label', '[MISSING]');

  runCase('missing-label-checkbox', (env) => env.el('div', {}, [
    env.el('div', {}, [env.el('input', { type: 'checkbox' }, [])]),
    ...makeFillers(env, 20)
  ]), 'missing-label', '[MISSING]');

  // 仅一个不可映射控件：hostcore 比例门限 → status unsupported（unsupported-ratio），端到端也回退。
  {
    const env = createFakeEnv();
    const root = env.el('div', {}, [
      env.el('label', {}, [env.el('input', { type: 'radio', name: 'plan' }, []), '唯一选项'])
    ]);
    const { meta } = subscribeProjected(moduleApi, env, root);
    if (meta.status !== 'unsupported') fail('[FALLBACK]', `单 radio 页应整面 unsupported，实际 ${meta.status}/${meta.reason}`);
  }

  // 合法单值 checkbox（label for）仍应成功映射 switch；placeholder 可回退为可读名。
  {
    const env = createFakeEnv();
    const root = env.el('div', {}, [
      env.el('label', { for: 'agree-id' }, ['同意条款']),
      env.el('input', { id: 'agree-id', type: 'checkbox' }, []),
      env.el('div', {}, [env.el('input', { type: 'search', placeholder: '搜索插件' }, [])])
    ]);
    const { meta, treeMessage } = subscribeProjected(moduleApi, env, root);
    if (meta.status !== 'ready') fail('[LABEL]', `label[for]/placeholder 夹具应 ready，实际 ${meta.status}/${meta.reason}`);
    else {
      if (!byLabel(treeMessage.nodes, '同意条款', 'switch')) fail('[LABEL]', 'label[for] 未得到 switch 名称');
      if (!byLabel(treeMessage.nodes, '搜索插件', 'text-input')) fail('[LABEL]', 'placeholder 未作为可读名回退');
    }
  }
}

// ───────────────────────────── 原生 HTML 命名 radio 组 ─────────────────────────────

function testRadioGroups(compatSrc, core, problems) {
  const fail = (tag, msg) => problems.push(`${tag} ${msg}`);
  const moduleApi = loadCompatModule(compatSrc);
  const DOM_NAME = 'plan-secret-7f3a';

  function expectRadioFallback(meta, treeMessage, tag, name, pattern) {
    const re = pattern || /radio/;
    if (meta.status === 'unsupported') {
      if (!re.test(meta.reason || '') && meta.reason !== 'unsupported-ratio') {
        fail(tag, `${name} 整页回退原因应含 radio，实际 ${meta.reason}`);
      }
      return;
    }
    if (meta.status !== 'ready' || !treeMessage) {
      fail(tag, `${name} 应 ready（单节点 unsupported）或整页 unsupported，实际 ${meta.status}/${meta.reason}`);
      return;
    }
    const nodes = treeMessage.nodes || [];
    if (nodes.some((node) => node.kind === 'radio')) fail(tag, `${name} 不安全 radio 不得映射为 kind=radio`);
    if (!nodes.some((node) => node.kind === 'unsupported' && re.test(node.reason || ''))) {
      fail(tag, `${name} 缺少 radio 类 unsupported（got ${nodes.filter((node) => node.kind === 'unsupported').map((node) => node.reason).join(',') || 'none'}）`);
    }
    const accepted = acceptProjectedTree(core, treeMessage);
    if (accepted.out.mirrored !== false || accepted.out.tree.status !== 'unsupported') {
      fail('[FALLBACK]', `${name} 端到端应整面回退（mirrored=${accepted.out.mirrored} status=${accepted.out.tree.status}）`);
    }
  }

  // 好路：原版 HTML form/name/checked 语义，仅由假 harness 承载，不依赖任何第三方插件。
  {
    const env = createFakeEnv();
    const { el } = env;
    const basicInput = el('input', { type: 'radio', name: DOM_NAME, value: 'basic', checked: true }, []);
    const proInput = el('input', { type: 'radio', name: DOM_NAME, value: 'pro' }, []);
    const form = el('form', {}, [
      el('h3', {}, ['套餐偏好']),
      el('label', {}, [basicInput, '基础']),
      el('label', {}, [proInput, '专业'])
    ]);
    const root = el('div', {}, [el('button', { type: 'button' }, ['保存']), form]);
    const { ui, meta, treeMessage } = subscribeProjected(moduleApi, env, root);
    if (meta.status !== 'ready' || !treeMessage) {
      fail('[RADIO-WIRE]', `原生命名组应 ready，实际 ${meta.status}/${meta.reason}`);
      ui.dispose();
      return;
    }
    const nodes = treeMessage.nodes;
    const basic = byLabel(nodes, '基础', 'radio');
    const pro = byLabel(nodes, '专业', 'radio');
    if (!basic || !pro) fail('[RADIO-WIRE]', '原生 radio 组未映射为 kind=radio 或 label 丢失');
    else {
      if (basic.checked !== true || pro.checked !== false) fail('[RADIO-WIRE]', 'wire checked 必须为 boolean 且反映 DOM');
      if (typeof basic.radioGroup !== 'string' || !/^rg-[a-z0-9]{1,12}$/.test(basic.radioGroup)) {
        fail('[RADIO-WIRE]', `wire radioGroup 非法: ${basic.radioGroup}`);
      }
      if (basic.radioGroup !== pro.radioGroup) fail('[RADIO-WIRE]', '同组 radio 必须共享 radioGroup');
      if (Object.prototype.hasOwnProperty.call(basic, 'name') || Object.prototype.hasOwnProperty.call(pro, 'name')) {
        fail('[RADIO-PRIVACY]', 'wire radio 不得携带 name 字段');
      }
      if (String(basic.radioGroup).includes(DOM_NAME)) fail('[RADIO-PRIVACY]', 'radioGroup 不得包含 DOM name');
    }
    if (nodes.some((node) => node.kind === 'unsupported')) fail('[RADIO-WIRE]', '合法原生 radio 组不应出现 unsupported');
    if (env.pushedRaw.join('\n').includes(DOM_NAME)) fail('[RADIO-PRIVACY]', 'DOM name 进入 wire 推送');

    const accepted = acceptProjectedTree(core, treeMessage);
    if (!accepted.out.mirrored || accepted.out.tree.status !== 'ready') {
      fail('[RADIO-WIRE]', `coordinator 拒绝合法 radio 树（code=${accepted.out.code} status=${accepted.out.tree.status}）`);
    } else {
      const wb = accepted.out.tree.nodes.find((node) => node.label === '基础');
      const wp = accepted.out.tree.nodes.find((node) => node.label === '专业');
      if (!wb || !wp || wb.kind !== 'radio' || wp.kind !== 'radio') fail('[RADIO-WIRE]', 'ArkTS 未映射 radio');
      else {
        const gb = wb.group !== undefined ? wb.group : wb.radioGroup;
        const gp = wp.group !== undefined ? wp.group : wp.radioGroup;
        if (gb === undefined || gb !== gp || gb !== basic.radioGroup) fail('[RADIO-WIRE]', 'ArkTS radio group 未传递');
        if (wb.value !== true || wp.value !== false) fail('[RADIO-WIRE]', 'ArkTS radio value 初值异常');
      }
    }

    if (basic && pro) {
      env.resetEvents();
      let result = ui.dispatch({ nodeId: basic.id, type: 'change', value: false, seq: 1 });
      if (result.accepted) fail('[RADIO-ACTION]', 'radio change(false) 不应接受');
      if (env.events.length > 0 || basicInput.checked !== true || proInput.checked !== false) {
        fail('[RADIO-ACTION]', 'change(false) 产生误触或改动 checked');
      }
      env.resetEvents();
      result = ui.dispatch({ nodeId: pro.id, type: 'change', value: true, seq: 2 });
      if (!result.accepted) fail('[RADIO-ACTION]', `radio change(true) 未被接受: ${result.reason}`);
      if (proInput.checked !== true || basicInput.checked !== false) {
        fail('[RADIO-ACTION]', 'change(true) 未走 nativeClick/浏览器组互斥');
      }
      const types = env.events.map((event) => event.type);
      if (!types.includes('click') || !types.includes('change') || !types.includes('input')) {
        fail('[RADIO-ACTION]', `change(true) 未交给 nativeClick: ${types.join(',')}`);
      }
      env.flush();
      const patch = env.pushed.at(-1);
      if (!patch || (patch.type !== 'patch' && patch.type !== 'tree')) {
        fail('[RADIO-ACTION]', 'radio 动作后未推送更新');
      } else {
        const latest = latestNodes(env.pushed);
        const lb = latest.find((node) => node.id === basic.id);
        const lp = latest.find((node) => node.id === pro.id);
        if (!lb || lb.checked !== false || !lp || lp.checked !== true) {
          fail('[RADIO-ACTION]', 'radio 更新后组内 checked 互斥状态异常');
        }
        const fed = patch.type === 'patch'
          ? acceptProjectedPatch(core, accepted.co, accepted.gen, patch)
          : acceptProjectedTree(core, patch);
        if (!fed.ok || !fed.mirrored) {
          fail('[RADIO-ACTION]', 'coordinator 拒绝 radio 更新');
        } else {
          const fb = fed.tree.nodes.find((node) => node.id === basic.id);
          const fp = fed.tree.nodes.find((node) => node.id === pro.id);
          if (!fb || !fp || fb.value !== false || fp.value !== true) {
            fail('[RADIO-ACTION]', 'coordinator radio value 未更新');
          }
        }
      }
      env.resetEvents();
      result = ui.dispatch({ nodeId: pro.id, type: 'change', value: false, seq: 3 });
      if (result.accepted) fail('[RADIO-ACTION]', '已选 radio change(false) 不应接受');
      if (env.events.length > 0 || proInput.checked !== true || basicInput.checked !== false) {
        fail('[RADIO-ACTION]', '已选 radio change(false) 产生误触');
      }
    }
    ui.dispose();
  }

  // 相同 name 不同 form、hidden peers 与互斥隔离。
  {
    const env = createFakeEnv();
    const { el } = env;
    const sharedName = 'shared-plan-8b2c';
    const a1 = el('input', { type: 'radio', name: sharedName, value: 'a1', checked: true }, []);
    const a2 = el('input', { type: 'radio', name: sharedName, value: 'a2' }, []);
    const b1 = el('input', { type: 'radio', name: sharedName, value: 'b1', checked: true }, []);
    const b2 = el('input', { type: 'radio', name: sharedName, value: 'b2' }, []);
    const formA = el('form', {}, [
      el('label', {}, [a1, '甲一']), el('label', {}, [a2, '甲二'])
    ]);
    const formB = el('form', {}, [
      el('label', {}, [b1, '乙一']), el('label', {}, [b2, '乙二'])
    ]);
    const root = el('div', {}, [formA, formB]);
    const { ui, meta, treeMessage } = subscribeProjected(moduleApi, env, root);
    if (meta.status !== 'ready' || !treeMessage) {
      fail('[RADIO-GROUP]', `同 name 不同 form 两组应 ready，实际 ${meta.status}/${meta.reason}`);
    } else {
      const ra1 = byLabel(treeMessage.nodes, '甲一', 'radio');
      const ra2 = byLabel(treeMessage.nodes, '甲二', 'radio');
      const rb1 = byLabel(treeMessage.nodes, '乙一', 'radio');
      const rb2 = byLabel(treeMessage.nodes, '乙二', 'radio');
      if (!ra1 || !ra2 || !rb1 || !rb2) fail('[RADIO-GROUP]', '不同 form 四个 radio 未全部映射');
      else {
        if (!/^rg-[a-z0-9]{1,12}$/.test(String(ra1.radioGroup)) || !/^rg-[a-z0-9]{1,12}$/.test(String(rb1.radioGroup))) {
          fail('[RADIO-GROUP]', 'radioGroup 格式非法');
        }
        if (ra1.radioGroup === rb1.radioGroup) fail('[RADIO-GROUP]', '相同 name 不同 form 不得共享 radioGroup');
        if (ra1.radioGroup !== ra2.radioGroup || rb1.radioGroup !== rb2.radioGroup) fail('[RADIO-GROUP]', '同 form 组内 radioGroup 不一致');
        if (env.pushedRaw.join('\n').includes(sharedName)) fail('[RADIO-PRIVACY]', '共享 name 泄漏到推送');
        const accepted = acceptProjectedTree(core, treeMessage);
        if (!accepted.out.mirrored || accepted.out.tree.status !== 'ready') {
          fail('[RADIO-GROUP]', 'coordinator 拒绝双 form radio 树');
        }
        env.resetEvents();
        const moved = ui.dispatch({ nodeId: ra2.id, type: 'change', value: true, seq: 21 });
        if (!moved.accepted) fail('[RADIO-GROUP]', `form A radio change(true) 未接受: ${moved.reason}`);
        if (a2.checked !== true || a1.checked !== false) fail('[RADIO-GROUP]', 'form A 浏览器互斥未生效');
        if (b1.checked !== true || b2.checked !== false) fail('[RADIO-GROUP]', 'form A 互斥误伤 form B');
        const eventTargets = env.events.filter((event) => event.type === 'change').map((event) => event.target);
        if (eventTargets.length !== 1 || eventTargets[0] !== a2) fail('[RADIO-GROUP]', 'form B 收到误触 change 事件');
      }
    }
    ui.dispose();
  }

  // hidden peers：同组隐藏成员使组不完整，不得只映射可见子集，必须整页回退且不泄漏 DOM name。
  {
    const env = createFakeEnv();
    const { el } = env;
    const visible = el('input', { type: 'radio', name: DOM_NAME, value: 'visible', checked: true }, []);
    const hiddenPeer = el('input', { type: 'radio', name: DOM_NAME, value: 'backup', hidden: true, 'aria-label': '隐藏选项' }, []);
    const root = el('div', {}, [
      el('form', {}, [el('label', {}, [visible, '可见选项']), hiddenPeer])
    ]);
    const { ui, meta, treeMessage } = subscribeProjected(moduleApi, env, root);
    expectRadioFallback(meta, treeMessage, '[RADIO-GROUP]', 'hidden peer', /radio/);
    if (env.pushedRaw.join('\n').includes(DOM_NAME)) fail('[RADIO-PRIVACY]', 'hidden peer DOM name 泄漏');
    ui.dispose();
  }

  // DOM 隔离：组外（未纳入当前 root）的同 form 同 name radio 不得参与组证明，页面回退而非错误接管。
  {
    const env = createFakeEnv();
    const { el } = env;
    const outerName = 'outer-secret-4d1e';
    const innerInput = el('input', { type: 'radio', name: outerName, value: 'inner', checked: true }, []);
    const innerRoot = el('div', {}, [
      el('h3', {}, ['根内设置']),
      el('label', {}, [innerInput, '根内选项'])
    ]);
    const decoyInput = el('input', { type: 'radio', name: outerName, value: 'outer' }, []);
    const outerForm = el('form', {}, [
      innerRoot,
      el('div', {}, [el('label', {}, [decoyInput, '根外选项'])])
    ]);
    env.document.body.appendChild(outerForm);
    const root = innerRoot;
    const { ui, meta, treeMessage } = subscribeProjected(moduleApi, env, root);
    expectRadioFallback(meta, treeMessage, '[RADIO-GROUP]', 'root 外同 form 同 name peer', /radio/);
    if (env.pushedRaw.join('\n').includes('根外选项')) fail('[RADIO-GROUP]', 'root 外节点进入推送');
    ui.dispose();
  }

  // 命名控件 DOM 清单：root 外 2100 个纯装饰兄弟不得挤占清单；旧的全树 2048 步扫描会截断误回退。
  {
    const env = createFakeEnv();
    const { el } = env;
    const scanName = 'scan-plan-7a4c';
    const first = el('input', { type: 'radio', name: scanName, value: 'first', checked: true }, []);
    const second = el('input', { type: 'radio', name: scanName, value: 'second' }, []);
    const root = el('div', {}, [
      el('form', {}, [
        el('label', {}, [first, '扫描甲']),
        el('label', {}, [second, '扫描乙'])
      ])
    ]);
    const decorations = [];
    for (let i = 0; i < 2100; i += 1) decorations.push(el('span', { class: 'decor' }, []));
    const container = el('div', {}, [...decorations, root]);
    env.document.body.appendChild(container);
    const { ui, meta, treeMessage } = subscribeProjected(moduleApi, env, root);
    if (meta.status !== 'ready' || !treeMessage) {
      fail('[RADIO-SCAN]', `2100 个装饰兄弟外的命名 radio 组应 ready，实际 ${meta.status}/${meta.reason}`);
    } else {
      const n1 = byLabel(treeMessage.nodes, '扫描甲', 'radio');
      const n2 = byLabel(treeMessage.nodes, '扫描乙', 'radio');
      if (!n1 || !n2) fail('[RADIO-SCAN]', '装饰兄弟存在时两个命名 radio 未匹配');
      else if (n1.radioGroup !== n2.radioGroup) fail('[RADIO-SCAN]', '装饰兄弟存在时同组 radioGroup 不一致');
      if (treeMessage.nodes.some((node) => node.kind === 'unsupported')) fail('[RADIO-SCAN]', '装饰兄弟存在时出现 unsupported');
      if (env.pushedRaw.join('\n').includes(scanName)) fail('[RADIO-PRIVACY]', '扫描夹具 DOM name 泄漏');
      const accepted = acceptProjectedTree(core, treeMessage);
      if (!accepted.out.mirrored || accepted.out.tree.status !== 'ready') fail('[RADIO-SCAN]', 'coordinator 未接管装饰兄弟页');
    }
    ui.dispose();
  }

  // 同一扫描清单下，root 外同 form 同 name 的真实命名成员仍须参与组证明并触发回退。
  {
    const env = createFakeEnv();
    const { el } = env;
    const outerName = 'outer-secret-4d1e';
    const innerInput = el('input', { type: 'radio', name: outerName, value: 'inner', checked: true }, []);
    const innerRoot = el('div', {}, [
      el('h3', {}, ['根内设置']),
      el('label', {}, [innerInput, '根内选项'])
    ]);
    const decoyInput = el('input', { type: 'radio', name: outerName, value: 'outer' }, []);
    const outerForm = el('form', {}, [
      innerRoot,
      el('div', {}, [el('label', {}, [decoyInput, '根外选项'])])
    ]);
    const decorations = [];
    for (let i = 0; i < 2100; i += 1) decorations.push(el('span', { class: 'decor' }, []));
    const container = el('div', {}, [...decorations, outerForm]);
    env.document.body.appendChild(container);
    const root = innerRoot;
    const { ui, meta, treeMessage } = subscribeProjected(moduleApi, env, root);
    expectRadioFallback(meta, treeMessage, '[RADIO-GROUP]', 'root 外同 form 同 name 真实成员（含装饰兄弟）', /radio/);
    if (env.pushedRaw.join('\n').includes('根外选项')) fail('[RADIO-GROUP]', 'root 外真实成员节点进入推送');
    ui.dispose();
  }

  // 旧组拒绝与失败不误触：DOM 改变所属 form 后、刷新前，旧 nodeId 动作必须拒绝且不原生 click。
  {
    const env = createFakeEnv();
    const { el } = env;
    const r1 = el('input', { type: 'radio', name: 'bound-plan-9c0d', value: 'one', checked: true }, []);
    const r2 = el('input', { type: 'radio', name: 'bound-plan-9c0d', value: 'two' }, []);
    const l1 = el('label', {}, [r1, '旧一']);
    const l2 = el('label', {}, [r2, '旧二']);
    const formA = el('form', {}, [l1, l2]);
    const formB = el('form', {}, []);
    const root = el('div', {}, [formA, formB]);
    const { ui, meta, treeMessage } = subscribeProjected(moduleApi, env, root);
    if (meta.status !== 'ready' || !treeMessage) {
      fail('[RADIO-GROUP]', `旧组夹具应 ready，实际 ${meta.status}/${meta.reason}`);
    } else {
      const n1 = byLabel(treeMessage.nodes, '旧一', 'radio');
      const n2 = byLabel(treeMessage.nodes, '旧二', 'radio');
      if (!n1 || !n2) fail('[RADIO-GROUP]', '旧组夹具 radio 未映射');
      else {
        formA.removeChild(l2);
        formB.appendChild(l2);
        env.resetEvents();
        const stale2 = ui.dispatch({ nodeId: n2.id, type: 'change', value: true, seq: 31 });
        if (stale2.accepted) fail('[RADIO-GROUP]', '移动表单后的旧组 action 不应接受');
        if (env.events.length > 0 || r2.checked || !r1.checked) fail('[RADIO-GROUP]', '旧组 action 产生误触');
        env.resetEvents();
        const stale1 = ui.dispatch({ nodeId: n1.id, type: 'change', value: true, seq: 32 });
        if (stale1.accepted) fail('[RADIO-GROUP]', '组不完整后的旧组 action 不应接受');
        if (env.events.length > 0 || r2.checked || !r1.checked) fail('[RADIO-GROUP]', '不完整旧组 action 产生误触');
        env.fireMutation();
        env.flush();
        env.resetEvents();
        const late = ui.dispatch({ nodeId: n2.id, type: 'change', value: true, seq: 33 });
        if (late.accepted) fail('[RADIO-GROUP]', '刷新后的旧 nodeId action 不应接受');
        if (env.events.length > 0 || r2.checked || !r1.checked) fail('[RADIO-GROUP]', '刷新后旧 action 产生误触');
      }
    }
    ui.dispose();
  }

  // disabled radio 即使 change(true) 也不得原生 click。
  {
    const env = createFakeEnv();
    const { el } = env;
    const enabled = el('input', { type: 'radio', name: 'locked-plan-2e4f', value: 'on', checked: true }, []);
    const disabled = el('input', { type: 'radio', name: 'locked-plan-2e4f', value: 'off', disabled: true }, []);
    const root = el('div', {}, [
      el('form', {}, [el('label', {}, [enabled, '可用选项']), el('label', {}, [disabled, '禁用选项'])])
    ]);
    const { ui, meta, treeMessage } = subscribeProjected(moduleApi, env, root);
    if (meta.status !== 'ready' || !treeMessage) {
      fail('[RADIO-ACTION]', `禁用 radio 夹具应 ready，实际 ${meta.status}/${meta.reason}`);
    } else {
      const disabledNode = byLabel(treeMessage.nodes, '禁用选项', 'radio');
      if (!disabledNode) fail('[RADIO-ACTION]', '禁用 radio 未映射');
      else {
        env.resetEvents();
        const result = ui.dispatch({ nodeId: disabledNode.id, type: 'change', value: true, seq: 41 });
        if (result.accepted || result.reason !== 'disabled') fail('[RADIO-ACTION]', `禁用 radio change(true) 应拒绝 disabled，实际 ${result.accepted}/${result.reason}`);
        if (env.events.length > 0 || disabled.checked || !enabled.checked) fail('[RADIO-ACTION]', '禁用 radio 产生误触');
      }
    }
    ui.dispose();
  }
}

// ───────────────────────────── privacy / 配置路径 / 协议回退 ─────────────────────────────

function testPrivacyAndProjection(compatSrc, core, problems) {
  const fail = (tag, msg) => problems.push(`${tag} ${msg}`);
  const moduleApi = loadCompatModule(compatSrc);

  // 密码值不读取 / 不进树 / 不推送。
  {
    const env = createFakeEnv();
    const secret = 'sk-live-r57-secret-0001';
    const pwd = env.el('input', { type: 'password', 'aria-label': '访问令牌', value: secret }, []);
    const root = env.el('div', {}, [env.el('p', {}, ['账户']), pwd]);
    const { meta, treeMessage } = subscribeProjected(moduleApi, env, root);
    if (meta.status !== 'ready') fail('[PRIVACY]', `密码夹具应 ready，实际 ${meta.status}/${meta.reason}`);
    else {
      const node = byLabel(treeMessage.nodes, '访问令牌', 'text-input');
      if (!node || node.secret !== true || 'value' in node) fail('[PRIVACY]', '密码节点 secret 标记异常或携带 value');
    }
    if (env.pushedRaw.join('\n').includes(secret)) fail('[PRIVACY]', '密码明文进入推送');
    if (env.counters.passwordValueReads !== 0) fail('[PRIVACY]', 'hostcore 读取了 password.value');
    if (env.counters.consoleLogs !== 0 || env.counters.storageReads !== 0 || env.counters.networkCalls !== 0) {
      fail('[PRIVACY]', '存在日志/存储/网络访问');
    }
  }

  // legacy 默认保持 checkbox；configureWireProjection 后投影为 switch（真实桥路径）。
  {
    const envLegacy = createFakeEnv();
    const mkRoot = (env) => env.el('label', {}, [env.el('span', {}, ['启用']), env.el('input', { type: 'checkbox' }, [])]);
    const legacy = subscribeProjectedRaw(moduleApi, envLegacy, mkRoot(envLegacy));
    if (legacy.meta.status !== 'ready' || !byLabel(legacy.treeMessage.nodes, '启用', 'checkbox')) {
      fail('[LEGACY]', '独立适配器默认应保留 legacy checkbox kind');
    }
    moduleApi.configureWireProjection({ checkboxAsSwitch: true });
    const envProd = createFakeEnv();
    const prod = subscribeProjectedRaw(moduleApi, envProd, mkRoot(envProd));
    if (prod.meta.status !== 'ready' || !byLabel(prod.treeMessage.nodes, '启用', 'switch')) {
      fail('[BRIDGE]', 'configureWireProjection 后应投影为 switch');
    }
    moduleApi.configureWireProjection({ checkboxAsSwitch: false });
  }

  // coordinator 仍拒绝 wire `checkbox` kind（白名单不变兜底）。
  {
    const co = makeCoordinator(core);
    const gen = co.armNextGeneration(SURFACE_ID);
    const raw = JSON.stringify({
      v: 1, type: 'tree', surfaceId: SURFACE_ID, generation: gen, rev: 1, seq: 1, status: 'ready',
      nodes: [{ id: 'cb1', parentId: '', kind: 'checkbox', label: '同意' }]
    });
    const out = co.acceptPush(raw);
    if (out.mirrored !== false || out.tree.status !== 'unsupported') {
      fail('[PROTOCOL]', 'coordinator 仍必须把 wire checkbox 视为 unsupported 整面回退');
    }
  }
}

function subscribeProjectedRaw(moduleApi, env, root) {
  env.setRoot(root);
  const ui = env.makeUi(moduleApi, false);
  const meta = ui.subscribe({ surfaceId: SURFACE_ID, generation: 1 });
  return { ui, meta, treeMessage: env.pushed.find((msg) => msg && msg.type === 'tree') || null };
}

// ───────────────────────────── 主校验 ─────────────────────────────

function testRange(compatSrc, core, problems) {
  const api = loadCompatModule(compatSrc);
  const env = createFakeEnv();
  const input = env.el('input', { type: 'range', min: '-1', max: '1', step: '0.25', value: '0.5', 'aria-label': 'Gain' });
  const { ui, treeMessage } = subscribeProjected(api, env, env.el('div', {}, [input]));
  const { co, gen, out } = acceptProjectedTree(core, treeMessage);
  const node = out.tree.nodes[0];
  if (!out.mirrored || node?.kind !== 'slider' || node.label !== 'Gain' || node.min !== -1 ||
      node.max !== 1 || node.step !== 0.25 || node.value !== 0.5) {
    problems.push('[RANGE] range metadata did not reach the native slider');
    return;
  }
  const wire = core.coord.desktopCompatWireAction({
    v: 1, surfaceId: SURFACE_ID, nodeId: node.id, type: 'edit', commit: true, seq: 1, value: -0.25
  }, SURFACE_ID);
  if (!wire) { problems.push('[RANGE] committed numeric edit dropped'); return; }
  const action = JSON.parse(wire);
  for (const value of [0.01, 2, -2, '-0.5', null, true, NaN, Infinity]) {
    if (ui.dispatch({ ...action, value }).accepted) problems.push('[RANGE] invalid value accepted');
  }
  if (env.events.length || input._nativeValueSets) problems.push('[RANGE] invalid edit produced side effects');
  if (!ui.dispatch(action).accepted || input.value !== '-0.25' || input._nativeValueSets !== 1 ||
      env.events.map(event => event.type).join(',') !== 'input,change') {
    problems.push('[RANGE] expected one native setter, input and change');
  }
  env.flush();
  const patch = env.pushed.at(-1);
  if (patch.type !== 'patch' || acceptProjectedPatch(core, co, gen, patch).tree.nodes[0]?.value !== -0.25)
    problems.push('[RANGE] range update did not round-trip');
  input.setAttribute('step', '0.5');
  if (ui.dispatch(action).accepted) problems.push('[RANGE] stale step accepted');
  input.setAttribute('step', '0.25');
  input.addEventListener('input', () => { input._value = '0.75'; });
  const restored = ui.dispatch({ ...action, value: 0.25 });
  if (restored.accepted || restored.reason !== 'value-replaced') problems.push('[RANGE] controlled rejection missed');
  env.flush();
  if (env.pushed.at(-1).upserts?.[0]?.value !== 0.75) problems.push('[RANGE] controlled patch lost');
  input.setAttribute('disabled', '');
  if (ui.dispatch(action).reason !== 'disabled' || input._nativeValueSets !== 2) problems.push('[RANGE] disabled slider accepted');
  input.removeAttribute('disabled');
  input.setAttribute('type', 'password');
  if (ui.dispatch(action).accepted || env.counters.passwordValueReads) problems.push('[RANGE] stale password target accessed');
  const defaults = createFakeEnv();
  const range = defaults.el('input', { type: 'range', value: '15', 'aria-label': 'Volume' });
  const basic = subscribeProjected(api, defaults, defaults.el('div', {}, [range]));
  const volume = basic.treeMessage.nodes[0];
  if (volume?.min !== 0 || volume?.max !== 100 || volume?.step !== 1) problems.push('[RANGE] missing HTML defaults');
  const decimals = createFakeEnv();
  const gain = decimals.el('input', { type: 'range', value: '0.1', max: '1', step: '0.1', 'aria-label': 'Gain' });
  const sub = subscribeProjected(api, decimals, decimals.el('div', {}, [gain]));
  const gainAction = { ...action, nodeId: sub.treeMessage.nodes[0]?.id, value: Math.fround(0.3) };
  if (!sub.ui.dispatch(gainAction).accepted || gain.value !== '0.3') problems.push('[RANGE] float32 step drift');
  for (const attrs of [{ step: 'any' }, { step: '0' }, { max: '0' }, { 'data-secret': 'true' },
    { list: 'ticks' }, { 'aria-label': '' }]) {
    const e = createFakeEnv();
    const field = e.el('input', { type: 'range', 'aria-label': 'Test', value: '0', ...attrs });
    const sub = subscribeProjected(api, e, e.el('div', {}, [field]));
    if (sub.meta.status === 'ready') problems.push('[RANGE] unrepresentable range must fall back');
  }
}

// R93. Reproduce computed styles measured in Edge, without loading plugin code or a browser.
function layoutFixture(api, core, native, measured = false) {
  const env = createFakeEnv();
  const { el } = env;
  const styled = (node, style) => { node.style = style; return node; };
  const column = { display: 'flex', flexDirection: 'column', rowGap: '3px', maxWidth: '280px' };
  const row = { display: 'flex', flexDirection: 'row', columnGap: '8px' };
  const title = styled(el('h3', {}, ['Service']), { fontSize: '13px', fontWeight: '600' });
  const badge = styled(el('span', {}, ['Ready']), { fontSize: '11px', paddingLeft: '9px', borderTopLeftRadius: '999px' });
  const header = styled(el('div', {}, [title, badge]), { ...row, columnGap: '10px', justifyContent: 'space-between' });
  const button = styled(el('button', { id: 'apply' }, ['Apply']), {
    fontSize: '12px', fontWeight: '560', lineHeight: '19px', paddingLeft: '13px', paddingTop: '6px',
    paddingBottom: '6px', borderTopWidth: '1px', borderBottomWidth: '1px', borderTopLeftRadius: '8px',
    backgroundColor: 'rgb(65, 118, 230)', backgroundImage: 'url(private-layout-marker)', cssText: 'private-layout-marker'
  });
  const actions = styled(el('div', {}, [button, el('button', {}, ['Cancel'])]), row);
  const panel = styled(el('section', {}, [header, actions]), {
    ...column, rowGap: '12px', paddingTop: '16px', borderLeftWidth: '1px', borderRightWidth: '1px', borderTopLeftRadius: '12px', paddingLeft: '16px'
  });
  const select = el('select', {}, [el('option', { value: '1', selected: true }, ['One']), el('option', { value: '' }, ['Any'])]);
  const fields = styled(el('div', {}, [
    styled(el('label', {}, [el('span', {}, ['Reason']), select]), column),
    styled(el('label', {}, [el('span', {}, ['Event']), el('select', {}, [
      el('option', { value: 'end', selected: true }, ['End'])
    ])]), column)
  ]), row);
  const narrow = styled(el('label', {}, [el('span', {}, ['Length']), el('input', { type: 'number' })]),
    { ...column, maxWidth: 'none', flexBasis: '150px' });
  const section = styled(el('section', {}, [styled(el('div', {}, [narrow]), row)]),
    { paddingTop: '12px', borderTopWidth: '1px' });
  // The computed flex basis can be 0% even when an earlier rule declared a pixel width.
  const fieldRow = (alignItems, name, type = 'number', paired = false) => {
    const item = text => styled(el('label', {}, [
      el('span', {}, [text]), styled(el('input', { type }), { fontSize: '12px' })
    ]), { ...column, maxWidth: 'none', flexBasis: '0%' });
    const siblings = paired ? [item(name), item('Other number')] : [item(name)];
    return styled(el('div', {}, [styled(el('div', {}, siblings), row)]), { ...column, alignItems });
  };
  const chip = text => styled(el('span', {}, [text]), { fontSize: '11px', paddingLeft: '7px', borderTopLeftRadius: '9px' });
  const chips = styled(el('span', {}, [chip('Alpha'), chip('Beta'), chip('Gamma')]), { ...row, columnGap: '6px' });
  const heading = styled(el('header', {}, [el('strong', {}, ['Group']), chips]), { ...row, columnGap: '10px' });
  const colored = (label, color) => styled(el('button', {}, [label]), {
    fontSize: '12px', backgroundColor: 'rgb(122, 170, 255)', color
  });
  const choice = (label, attrs) => styled(el('label', {}, [el('span', {}, [label]),
    el('select', attrs, [el('option', { selected: true, value: 'yes' }, ['Yes'])])]), column);
  const extras = [
    styled(el('input', { placeholder: 'Command' }), { fontSize: '12px' }),
    styled(el('label', {}, [el('span', {}, ['Alias']), el('input', { placeholder: 'Alias' })]), column),
    choice('Title', { title: 'Pointer hint' }),
    choice('Description', { title: 'Pointer hint', 'aria-describedby': 'help' }),
    el('p', { id: 'help' }, ['Visible help']),
    heading, colored('Light', 'rgb(255, 255, 255)'), colored('Dark', 'rgb(16, 19, 26)'),
    fieldRow('start', 'Start'), fieldRow('flex-start', 'Flex'), fieldRow('flow-start', 'Flow'),
    fieldRow('stretch', 'Stretch'), fieldRow('start', 'Plain', 'text'), fieldRow('start', 'Pair', 'number', true)
  ];
  const root = env.setRoot(styled(el('div', {}, measured ? extras : [panel, fields, section]), { ...column, rowGap: '14px' }));
  api.configureWireProjection({ checkboxAsSwitch: true });
  const ui = env.makeUi(api, false);
  if (native) {
    const script = core.coord.desktopCompatSubscribeScript(ORIGIN, SURFACE_ID, 1);
    vm.runInNewContext(script, { window: env.win, __DSHM_NATIVE_PLUGIN_SURFACE__: { mode: 'settings', compatSubscribe: ui.subscribe } });
  } else {
    ui.subscribe({ surfaceId: SURFACE_ID, generation: 1 });
  }
  const message = env.pushed.find(m => m.type === 'tree');
  assert.equal(message?.status, 'ready');
  return { env, ui, root, panel, actions, button, select, message };
}

function testMeasuredLayout(api, core) {
  const legacy = layoutFixture(api, core, false, true);
  assert.ok(legacy.message.nodes.every(n => !n.visual));
  legacy.ui.dispose();
  const { env, ui, message } = layoutFixture(api, core, true, true);
  // The nested flex span expands into three separate badges only in visual mode.
  const additionalReads = [...env.styleTargets].filter(el => ['Alpha', 'Beta', 'Gamma'].includes(el.textContent));
  assert.equal(additionalReads.length, 3);
  assert.equal(env.counters.styleReads, legacy.env.counters.styleReads + additionalReads.length);
  assert.equal(env.counters.styleReads, env.styleTargets.size);
  assert.equal(env.counters.geometryReads, 0);
  const { out } = acceptProjectedTree(core, message);
  assert.ok(out.mirrored);
  const get = label => out.tree.nodes.find(n => n.label === label);
  assert.equal(get('Light').visual.lightInk, true);
  assert.equal(get('Dark').visual.lightInk, false);
  const bare = get('Command'), named = get('Alias');
  assert.equal(bare.label, bare.placeholder);
  assert.equal(bare.visual.placeholderOnly, true);
  assert.equal(bare.visual.stack, true);
  assert.equal(named.label, named.placeholder);
  assert.equal(named.visual.placeholderOnly, undefined, 'explicit label must remain visible even when it equals the placeholder');
  assert.equal(get('Title').visual.titleOnly, true);
  assert.equal(get('Title').description, 'Pointer hint');
  assert.equal(get('Description').visual.titleOnly, undefined);
  assert.equal(get('Description').description, 'Visible help');
  const group = ['Group', 'Alpha', 'Beta', 'Gamma'].map(name => get(name).visual);
  assert.ok(group[0].row > 0 && group.every(item => item.row === group[0].row));
  assert.deepEqual(group.map(item => item.gap), [10, 10, 10, 10]);
  assert.deepEqual(group.map(item => item.packGap), [undefined, 6, 6, 6], 'title gap must not replace the inner badge gap');
  for (const label of ['Start', 'Flex', 'Flow']) assert.equal(get(label).visual.maxWidth, 144, label);
  for (const label of ['Stretch', 'Plain', 'Pair', 'Other number']) {
    assert.equal(get(label).visual.maxWidth, undefined, label + ' should retain the available width');
  }
  ui.dispose();
}

// A title beside a wrapping counter group, with a conditional "failures" button.
// Computed styles mirror the unmodified page. No plugin-specific class names or scripts.
function testInlinePacks(api, core) {
  const env = createFakeEnv();
  const { el } = env;
  const styled = (node, style) => { node.style = style; return node; };
  const row = (items, style = {}, tag = 'div') => styled(el(tag, {}, items),
    { display: 'flex', flexDirection: 'row', flexWrap: 'wrap', columnGap: '10px', ...style });
  const label = text => styled(el('span', {}, [text]), { fontSize: '14px' });
  const badge = (text, tag = 'span') => styled(el(tag, {}, [text]), {
    fontSize: '11px', paddingLeft: '7px', borderTopLeftRadius: '9px',
    color: tag === 'button' ? 'rgb(220, 40, 40)' : 'rgb(160, 160, 160)'
  });
  const action = badge('Failures', 'button');
  const badges = row([badge('Version'), badge('Count'), action], { columnGap: '6px' }, 'span');
  const head = row([label('Group'), badges], {}, 'header');
  const inner = (text, style = {}) => row([badge(text + '1'), badge(text + '2')], { columnGap: '4px', ...style });
  const narrow = styled(el('label', {}, [label('Limit'), el('input', { type: 'number' })]),
    { display: 'flex', flexDirection: 'column' });
  env.setRoot(el('div', {}, [
    head,
    row([label('Container'), inner('Inside', { flexGrow: '1', justifyContent: 'space-between' })]),
    row([inner('Before'), label('Suffix')], { justifyContent: 'space-between' }),
    row([inner('Only', { flexGrow: '1' })]),
    row([label('Grandparent'), row([label('Child'), inner('Nested')])]),
    row([label('Panel'), inner('Box', { borderLeftWidth: '1px', borderRightWidth: '1px',
      borderTopLeftRadius: '8px', paddingLeft: '10px' })]),
    row([narrow, inner('Fields')]),
    row([inner('Large'), ...Array.from({ length: 7 }, (_, i) => label('Item' + i))])
  ]));
  const ui = env.makeUi(api, true);
  ui.subscribe({ surfaceId: SURFACE_ID, generation: 1, nativeLayout: true });
  const first = env.pushed.find(m => m.type === 'tree');
  const { co, gen, out } = acceptProjectedTree(core, first);
  assert.ok(out.mirrored);
  let nodes = out.tree.nodes;
  const get = text => nodes.find(n => n.label === text);
  const style = text => get(text).visual ?? {};
  const none = text => assert.ok(!Object.keys(style(text)).some(k => k.startsWith('pack')), text);
  const id = get('Failures').id;
  for (const name of ['Version', 'Count', 'Failures']) {
    const item = style(name);
    assert.equal(item.row, style('Group').row);
    assert.equal(item.gap, 10);
    assert.ok(item.pack > 0 && item.pack === style('Version').pack);
    assert.equal(item.packGap, 6);
    assert.equal(item.packGrow, undefined);
    assert.equal(item.packSpread, undefined);
  }
  assert.equal(get('Failures').kind, 'button');
  assert.equal(style('Failures').tone, 'danger');
  assert.equal(style('Inside2').packSpread, true);
  assert.equal(style('Inside2').packGrow, true);
  assert.equal(style('Inside2').spread, undefined);
  assert.equal(style('Before1').spread, true);
  assert.equal(style('Before1').packSpread, undefined);
  assert.equal(style('Before1').packGap, 4);
  assert.equal(style('Before2').row, style('Suffix').row);
  for (const name of ['Group','Only1','Only2','Grandparent','Child','Box1','Fields1','Large1']) none(name);
  assert.ok(style('Nested1').pack > 0);
  assert.notEqual(style('Grandparent').row, style('Child').row);
  assert.equal(env.counters.geometryReads, 0);
  assert.equal(env.styleTargets.size, env.counters.styleReads);
  const click = seq => ui.dispatch({ nodeId: id, type: 'click', seq }).accepted;
  assert.ok(click(1));
  const refresh = () => {
    const before = env.pushed.length;
    env.fireMutation();
    env.flush();
    const update = env.pushed.slice(before).find(m => m.type === 'tree' || m.type === 'patch');
    assert.ok(update);
    const received = acceptProjectedPatch(core, co, gen, update);
    assert.ok(received.mirrored);
    nodes = received.tree.nodes;
  };
  const firstBadge = badges.children[0];
  badges.removeChild(firstBadge);
  badges.appendChild(firstBadge);
  refresh();
  assert.equal(get('Failures').id, id);
  assert.ok(nodes.indexOf(get('Failures')) < nodes.indexOf(get('Version')));
  assert.ok(click(2));
  badges.removeChild(action);
  assert.equal(click(3), false);
  refresh();
  assert.equal(get('Failures'), undefined);
  assert.equal(style('Count').pack, style('Version').pack);
  assert.equal(click(4), false);
  assert.equal(env.events.filter(e => e.type === 'click' && e.target === action).length, 2);
  ui.dispose();
}

// R198/R271: stock Button outline variant 必须识别为独立 outline 语义（内嵌描边）；
// 透明无描边/主钮/普通钮语义不得回归；真实 stock hover 0.06/0.08 与局部附加类仅在可证明
// stock 几何/描边/填充下接受；禁用、冲突 stock variant、自定义填充与未知描边回落反证。
function testOutlineButtons(api, core) {
  const env = createFakeEnv();
  const { el } = env;
  const styled = (node, style) => { node.style = style; return node; };
  const row = items => styled(el('div', {}, items), { display: 'flex', flexDirection: 'row', columnGap: '8px' });
  const transparent = 'rgba(0, 0, 0, 0)';
  const hoverLight = 'rgba(38, 49, 72, 0.06)';
  const hoverDark = 'rgba(255, 255, 255, 0.08)';
  const base = {
    boxSizing: 'border-box', display: 'inline-flex', alignItems: 'center', gap: '4px',
    fontSize: '14px', fontWeight: '400', lineHeight: '22px',
    paddingLeft: '14px', paddingRight: '14px', paddingTop: '0px', paddingBottom: '0px',
    borderTopLeftRadius: '12px', borderTopRightRadius: '12px', borderBottomLeftRadius: '12px', borderBottomRightRadius: '12px',
    borderTopWidth: '0.5px', borderRightWidth: '0.5px', borderBottomWidth: '0.5px', borderLeftWidth: '0.5px',
    borderTopColor: transparent, borderRightColor: transparent, borderBottomColor: transparent, borderLeftColor: transparent,
    borderTopStyle: 'solid', borderRightStyle: 'solid', borderBottomStyle: 'solid', borderLeftStyle: 'solid',
    backgroundColor: transparent,
    boxShadow: 'rgba(0, 0, 0, 0.12) 0px 0px 0px 0.5px inset',
    color: 'rgb(15, 17, 21)', opacity: '1'
  };
  const outlineStyle = (extra = {}) => ({ ...base, ...extra });
  const outlineClass = 'D8qCfW_button D8qCfW_outline D8qCfW_md';
  const domByLabel = new Map();
  const addButton = (label, tag, className, style, attrs = {}) => {
    const node = styled(el(tag, { type: tag === 'button' ? 'button' : undefined, class: className, ...attrs }, [label]), style);
    node.namespaceURI = 'http://www.w3.org/1999/xhtml';
    domByLabel.set(label, node);
    return node;
  };
  const button = (label, className, style, attrs = {}) => addButton(label, 'button', className, style, attrs);
  const positive = [
    // 默认 L3：真实 Chromium 序列化顺序 + 旧 fixture 的 inset-first 顺序都要识别，字段省略。
    button('Outline', outlineClass, outlineStyle({ boxShadow: 'inset 0 0 0 0.5px rgba(0, 0, 0, 0.12)' })),
    button('OutlineSm', 'D8qCfW_button D8qCfW_outline D8qCfW_sm',
      outlineStyle({ boxShadow: 'rgba(255, 255, 255, 0.16) 0px 0px 0px 0.5px inset' })),
    // 真实 :hover 的 --dsw-alias-interactive-bg-hover（浅 0.06 / 深 0.08）必须保持 outline，不得变 filled。
    button('HoverLight', outlineClass, outlineStyle({ backgroundColor: hoverLight })),
    button('HoverDark', outlineClass, outlineStyle({ backgroundColor: hoverDark })),
    // R231 旧探针局部附加类（r198ProbeBtn / is-hover）在 stock 几何/描边/填充均可证明时接受。
    button('LocalProbeIdle', outlineClass + ' r198ProbeBtn',
      outlineStyle({ height: '32px', gap: '6px', boxShadow: 'inset 0 0 0 0.5px rgba(0, 0, 0, 0.12)' })),
    button('LocalProbeHover', outlineClass + ' r198ProbeBtn is-hover',
      outlineStyle({ height: '32px', gap: '6px', backgroundColor: hoverLight }),
      { 'data-r198-state': 'idle' }),
    // --dsh-button-outline-color 4 种已查见 stock 覆盖：transparent / border-l2 / error-primary / error-primary 30%。
    button('BorderNone', outlineClass, outlineStyle({ boxShadow: 'rgba(0, 0, 0, 0) 0px 0px 0px 0.5px inset' })),
    button('BorderNoneHover', outlineClass, outlineStyle({
      backgroundColor: hoverLight, boxShadow: 'rgba(0, 0, 0, 0) 0px 0px 0px 0.5px inset'
    })),
    button('BorderL2', outlineClass, outlineStyle({ boxShadow: 'rgba(0, 0, 0, 0.1) 0px 0px 0px 0.5px inset' })),
    button('BorderL2Dark', outlineClass, outlineStyle({ boxShadow: 'rgba(255, 255, 255, 0.12) 0px 0px 0px 0.5px inset' })),
    button('BorderDanger', outlineClass, outlineStyle({ boxShadow: 'rgb(236, 19, 19) 0px 0px 0px 0.5px inset' })),
    button('BorderDangerDark', outlineClass, outlineStyle({ boxShadow: 'rgb(242, 90, 90) 0px 0px 0px 0.5px inset' })),
    button('BorderDangerSoft', outlineClass, outlineStyle({ boxShadow: 'rgba(236, 19, 19, 0.3) 0px 0px 0px 0.5px inset' })),
    button('BorderDangerSoftDark', outlineClass, outlineStyle({
      boxShadow: 'color(srgb 0.94902 0.35294 0.35294 / 0.3) 0px 0px 0px 0.5px inset'
    })),
    // R271：真实打包 WebUI DPR1 的 stock hairline：0.5px 透明边框 computed 量化为 1px，
    // inset 描边 spread 取页面 --dsh-hairline-width（1px），必须仍识别为 stock outline。
    button('Dpr1Hairline', outlineClass, outlineStyle({
      borderTopWidth: '1px', borderRightWidth: '1px', borderBottomWidth: '1px', borderLeftWidth: '1px',
      boxShadow: 'rgba(0, 0, 0, 0.12) 0px 0px 0px 1px inset',
      '--dsh-hairline-width': '1px'
    })),
    // 禁用态保持透明 idle 填充（:hover:not(:disabled) 不生效），禁用属性不得触发 hover/active 填充。
    button('DisabledOutline', outlineClass, outlineStyle({
      opacity: '0.4', boxShadow: 'rgba(0, 0, 0, 0.1) 0px 0px 0px 0.5px inset'
    }), { disabled: true })
  ];
  const negatives = [
    // 既有反证：透明无描边仍 ghost，主钮 primary，缺 inset 描边/非 stock 类名回落 ghost。
    button('Ghost', '', outlineStyle({ backgroundColor: transparent, borderTopWidth: '0px', borderTopColor: transparent,
      boxShadow: 'none', color: 'rgb(97, 102, 107)' })),
    button('Primary', '', outlineStyle({ backgroundColor: 'rgb(65, 118, 230)', color: 'rgb(255, 255, 255)',
      borderTopWidth: '0px', borderTopColor: transparent, boxShadow: 'none' })),
    button('NoShadow', outlineClass, outlineStyle({ boxShadow: 'none' })),
    button('WrongClass', 'custom-outline-btn', outlineStyle({})),
    button('LocalClassOnly', 'r198ProbeBtn is-hover custom-outline-btn', outlineStyle({ backgroundColor: hoverLight })),
    // 局部附加类不能只凭类名：边框/描边形态或颜色不受支持时一律拒绝。
    button('WideBorder', outlineClass + ' r198ProbeBtn', outlineStyle({
      borderTopWidth: '2px', borderRightWidth: '2px', borderBottomWidth: '2px', borderLeftWidth: '2px'
    })),
    button('ColoredBorder', outlineClass, outlineStyle({ borderTopColor: 'rgb(15, 17, 21)' })),
    button('BadShadowSpread', outlineClass + ' r198ProbeBtn', outlineStyle({ boxShadow: 'inset 0 0 0 1px rgba(0, 0, 0, 0.12)' })),
    button('BadShadowOffset', outlineClass + ' r198ProbeBtn', outlineStyle({ boxShadow: 'inset 1px 0 0 0.5px rgba(0, 0, 0, 0.12)' })),
    button('BadShadowColor', outlineClass + ' r198ProbeBtn', outlineStyle({ boxShadow: 'inset 0 0 0 0.5px rgb(1, 2, 3)' })),
    // 冲突 stock variant / 双 size / 非 button 标签必须拒绝。
    button('ConflictVariant', 'D8qCfW_button D8qCfW_outline D8qCfW_primary D8qCfW_md', outlineStyle({})),
    button('ConflictToolbar', 'D8qCfW_button D8qCfW_outline D8qCfW_toolbar D8qCfW_md', outlineStyle({})),
    button('ConflictSize', 'D8qCfW_button D8qCfW_outline D8qCfW_md D8qCfW_sm', outlineStyle({})),
    addButton('AnchorOutline', 'a', outlineClass, outlineStyle({}), { href: '#outline' }),
    // 任意填充（active 0.10、自定义 tint、自定义不透明色）不得冒充 stock hover。
    button('ActiveFill', outlineClass, outlineStyle({ backgroundColor: 'rgba(38, 49, 72, 0.1)' })),
    button('CustomFill', outlineClass + ' r198ProbeBtn', outlineStyle({ backgroundColor: 'rgba(10, 120, 240, 0.08)' })),
    button('CustomFillOpaque', outlineClass + ' r198ProbeBtn', outlineStyle({ backgroundColor: 'rgb(65, 118, 230)' })),
    // 禁用属性 + 非透明填充（含 stock hover 色）不是 stock 形态，拒绝 outline。
    button('DisabledHover', outlineClass + ' r198ProbeBtn', outlineStyle({ backgroundColor: hoverLight, opacity: '0.4' }),
      { disabled: true })
  ];
  env.setRoot(row(positive.concat(negatives)));
  const ui = env.makeUi(api, true);
  ui.subscribe({ surfaceId: SURFACE_ID, generation: 1, nativeLayout: true });
  const first = env.pushed.find(m => m.type === 'tree');
  assert.ok(first, 'outline fixture must push an initial tree');
  const rawGet = label => first.nodes.find(n => n.label === label);
  const rawVisual = label => rawGet(label).visual ?? {};
  const rawJson = JSON.stringify(first);
  assert.doesNotMatch(rawJson, /rgba?\(|color\(srgb|box-shadow|boxShadow|\bpx\b/i,
    'outline visual hints must not leak raw CSS/colors');

  const accepted = acceptProjectedTree(core, first);
  assert.ok(accepted.out.mirrored, 'outline fixture tree must be accepted by coordinator');
  const wireGet = label => accepted.out.tree.nodes.find(n => n.label === label);
  const wireVisual = label => wireGet(label).visual ?? {};
  const expectedBorders = new Map([
    ['Outline', undefined], ['OutlineSm', undefined], ['HoverLight', undefined], ['HoverDark', undefined],
    ['LocalProbeIdle', undefined], ['LocalProbeHover', undefined],
    ['BorderNone', 'none'], ['BorderNoneHover', 'none'], ['BorderL2', 'l2'], ['BorderL2Dark', 'l2'],
    ['BorderDanger', 'danger'], ['BorderDangerDark', 'danger'],
    ['BorderDangerSoft', 'danger-soft'], ['BorderDangerSoftDark', 'danger-soft'], ['DisabledOutline', 'l2'],
    ['Dpr1Hairline', undefined]
  ]);
  for (const [label, border] of expectedBorders) {
    assert.equal(rawVisual(label).tone, 'outline', label + ' raw tone must be outline');
    assert.equal(rawVisual(label).outlineBorder, border, label + ' raw outlineBorder mismatch');
    assert.equal(wireVisual(label).tone, 'outline', label + ' wire tone must be outline');
    assert.equal(wireVisual(label).outlineBorder, border, label + ' wire outlineBorder mismatch');
  }
  assert.equal(rawGet('DisabledOutline').disabled, true, 'disabled outline must keep disabled=true');
  assert.ok((wireGet('DisabledOutline').state || []).includes('disabled'),
    'wire disabled outline must carry state=disabled (disabled attr must not activate hover)');
  const expectedFallback = new Map([
    ['Ghost', 'ghost'], ['Primary', 'primary'], ['NoShadow', 'ghost'], ['WrongClass', 'ghost'],
    ['LocalClassOnly', 'filled'], ['WideBorder', 'ghost'], ['BadShadowSpread', 'ghost'],
    ['BadShadowOffset', 'ghost'], ['BadShadowColor', 'ghost'], ['ConflictVariant', 'ghost'],
    ['ConflictToolbar', 'ghost'], ['ConflictSize', 'ghost'], ['AnchorOutline', 'ghost'],
    ['ActiveFill', 'filled'], ['CustomFill', 'filled'], ['CustomFillOpaque', 'primary'], ['DisabledHover', 'filled']
  ]);
  for (const [label, tone] of expectedFallback) {
    assert.equal(rawVisual(label).tone, tone, label + ' raw fallback tone mismatch');
    assert.equal(rawVisual(label).outlineBorder, undefined, label + ' must not carry raw outlineBorder');
    assert.equal(wireVisual(label).tone, tone, label + ' wire fallback tone mismatch');
    assert.equal(wireVisual(label).outlineBorder, undefined, label + ' must not carry wire outlineBorder');
  }
  assert.notEqual(rawVisual('ColoredBorder').tone, 'outline', 'custom visible border must not be outline');
  assert.equal(rawVisual('ColoredBorder').outlineBorder, undefined, 'custom border must not carry outlineBorder');

  // R271：按真实窗口 DPR 复核 stock hairline 边界：DPR2 0.5px 与 DPR1 1px 通过，2px 自定义粗边拒绝。
  const probeDprTone = (dpr, extra) => {
    const probe = createFakeEnv();
    probe.win.devicePixelRatio = dpr;
    const node = probe.el('button', { type: 'button', class: outlineClass }, ['DprProbe']);
    node.namespaceURI = 'http://www.w3.org/1999/xhtml';
    node.style = outlineStyle(extra);
    probe.setRoot(probe.el('div', {}, [node]));
    const probeUi = probe.makeUi(api, true);
    probeUi.subscribe({ surfaceId: SURFACE_ID, generation: 1, nativeLayout: true });
    const tree = probe.pushed.find(m => m.type === 'tree');
    assert.ok(tree, 'DPR probe must push an initial tree');
    const visual = tree.nodes.find(n => n.label === 'DprProbe').visual ?? {};
    probeUi.dispose();
    return visual;
  };
  const border1px = {
    borderTopWidth: '1px', borderRightWidth: '1px', borderBottomWidth: '1px', borderLeftWidth: '1px'
  };
  const hairline1pxShadow = 'rgba(0, 0, 0, 0.12) 0px 0px 0px 1px inset';
  const dpr2Outline = probeDprTone(2, {});
  assert.equal(dpr2Outline.tone, 'outline',
    'DPR2 0.5px transparent border + 0.5px hairline spread must be stock outline');
  const dpr1Hairline = probeDprTone(1, {
    ...border1px, boxShadow: hairline1pxShadow, '--dsh-hairline-width': '1px'
  });
  assert.equal(dpr1Hairline.tone, 'outline',
    'DPR1 1px transparent border + --dsh-hairline-width 1px spread must be stock outline');
  const dpr1Fallback = probeDprTone(1, { ...border1px, boxShadow: hairline1pxShadow });
  assert.equal(dpr1Fallback.tone, 'outline',
    'DPR1 1px transparent border + 1px hairline spread (no page token) must be stock outline');
  // R271：平板真机 DPR1.9 将 0.5px stock 边框量化为 1 device px = 0.526316 CSS px，
  // 默认 L3（md）、合法 hairline spread、l2 与 danger-soft 枚举必须识别为 outline；
  // 粗边 2px、偏离设备量化宽度的边框、未知描边色与无依据 spread 仍必须拒绝。
  const borderDpr19 = {
    borderTopWidth: '0.526316px', borderRightWidth: '0.526316px', borderBottomWidth: '0.526316px', borderLeftWidth: '0.526316px'
  };
  const spreadDpr19 = '0px 0px 0px 0.526316px inset';
  const dpr19Md = probeDprTone(1.9, {
    ...borderDpr19, boxShadow: 'rgba(255, 255, 255, 0.16) ' + spreadDpr19
  });
  assert.equal(dpr19Md.tone, 'outline', 'DPR1.9 0.526316px transparent border must be stock outline (md default L3)');
  assert.equal(dpr19Md.outlineBorder, undefined, 'DPR1.9 md default L3 must omit outlineBorder');
  const dpr19L2 = probeDprTone(1.9, {
    ...borderDpr19, boxShadow: 'rgba(255, 255, 255, 0.12) ' + spreadDpr19,
    '--dsh-hairline-width': '0.526316px'
  });
  assert.equal(dpr19L2.tone, 'outline', 'DPR1.9 0.526316px border + --dsh-hairline-width hairline must be stock outline');
  assert.equal(dpr19L2.outlineBorder, 'l2', 'DPR1.9 l2 outline border enum must be preserved');
  const dpr19DangerSoft = probeDprTone(1.9, {
    ...borderDpr19, boxShadow: 'color(srgb 0.94902 0.35294 0.35294 / 0.3) ' + spreadDpr19
  });
  assert.equal(dpr19DangerSoft.tone, 'outline', 'DPR1.9 0.526316px danger-soft border must be stock outline');
  assert.equal(dpr19DangerSoft.outlineBorder, 'danger-soft', 'DPR1.9 danger-soft must not fall back to solid danger');
  const dpr19Thick = probeDprTone(1.9, {
    borderTopWidth: '2px', borderRightWidth: '2px', borderBottomWidth: '2px', borderLeftWidth: '2px',
    boxShadow: 'rgba(0, 0, 0, 0.12) ' + spreadDpr19
  });
  assert.notEqual(dpr19Thick.tone, 'outline', 'DPR1.9 2px custom border must not be stock outline');
  assert.equal(dpr19Thick.outlineBorder, undefined, 'DPR1.9 2px custom border must not carry outlineBorder');
  const dpr19OffWidth = probeDprTone(1.9, {
    borderTopWidth: '0.6px', borderRightWidth: '0.6px', borderBottomWidth: '0.6px', borderLeftWidth: '0.6px',
    boxShadow: 'rgba(0, 0, 0, 0.12) ' + spreadDpr19
  });
  assert.notEqual(dpr19OffWidth.tone, 'outline', 'DPR1.9 off-tolerance border width must not be stock outline');
  assert.equal(dpr19OffWidth.outlineBorder, undefined, 'DPR1.9 off-tolerance border width must not carry outlineBorder');
  const dpr19BadColor = probeDprTone(1.9, {
    ...borderDpr19, boxShadow: 'rgb(1, 2, 3) ' + spreadDpr19
  });
  assert.notEqual(dpr19BadColor.tone, 'outline', 'DPR1.9 unknown outline color must not be stock outline');
  assert.equal(dpr19BadColor.outlineBorder, undefined, 'DPR1.9 unknown outline color must not carry outlineBorder');
  const dpr19BadSpread = probeDprTone(1.9, {
    ...borderDpr19, boxShadow: hairline1pxShadow
  });
  assert.notEqual(dpr19BadSpread.tone, 'outline', 'DPR1.9 unjustified 1px hairline spread must not be stock outline');
  const thickOutline = probeDprTone(1, {
    borderTopWidth: '2px', borderRightWidth: '2px', borderBottomWidth: '2px', borderLeftWidth: '2px',
    boxShadow: hairline1pxShadow, '--dsh-hairline-width': '1px'
  });
  assert.notEqual(thickOutline.tone, 'outline', '2px custom border must not be stock outline');
  assert.equal(thickOutline.outlineBorder, undefined, '2px custom border must not carry outlineBorder');

  // 防护契约：协议仅接受 outline 按钮上的有限枚举；任意原始色值/非 outline 注入一律丢弃并按默认 L3。
  const dirty = structuredClone(first);
  dirty.nodes.find(n => n.label === 'Outline').visual.outlineBorder = 'rgb(1, 2, 3)';
  dirty.nodes.find(n => n.label === 'BorderNone').visual.outlineBorder = '#ff0000';
  dirty.nodes.find(n => n.label === 'CustomFill').visual.outlineBorder = 'danger';
  const cleaned = acceptProjectedTree(core, dirty).out.tree.nodes;
  assert.equal(cleaned.find(n => n.label === 'Outline').visual.outlineBorder, undefined,
    'protocol must reject raw RGB outlineBorder');
  assert.equal(cleaned.find(n => n.label === 'BorderNone').visual.outlineBorder, undefined,
    'protocol must reject arbitrary CSS outlineBorder');
  assert.equal(cleaned.find(n => n.label === 'CustomFill').visual.outlineBorder, undefined,
    'protocol must reject outlineBorder on non-outline button');

  // 树增量：outlineBorder 变化必须进入 patch 并被协议/协调器增量接受；stock hover 填充变化不得制造树抖动。
  const outlineDom = domByLabel.get('Outline');
  const beforePatch = env.pushed.length;
  outlineDom.style.boxShadow = 'inset 0 0 0 0.5px rgba(0, 0, 0, 0.1)';
  env.fireMutation();
  env.flush();
  const delta = env.pushed.slice(beforePatch);
  assert.equal(delta.length, 1, 'outlineBorder change must emit one incremental message');
  assert.equal(delta[0].type, 'patch', 'outlineBorder change must be a patch, not a full tree');
  const upsert = delta[0].upserts.find(n => n.label === 'Outline');
  assert.ok(upsert, 'outlineBorder patch must upsert the changed button');
  assert.equal(upsert.visual.tone, 'outline');
  assert.equal(upsert.visual.outlineBorder, 'l2');
  const fed = acceptProjectedPatch(core, accepted.co, accepted.gen, delta[0]);
  assert.ok(fed.ok && fed.mirrored, 'outlineBorder patch must be accepted incrementally');
  assert.equal(fed.tree.nodes.find(n => n.id === upsert.id).visual.outlineBorder, 'l2');

  const beforeRevert = env.pushed.length;
  outlineDom.style.boxShadow = 'inset 0 0 0 0.5px rgba(0, 0, 0, 0.12)';
  env.fireMutation();
  env.flush();
  const revert = env.pushed.slice(beforeRevert);
  assert.equal(revert.length, 1, 'default L3 restore must emit one incremental message');
  assert.equal(revert[0].type, 'patch', 'default L3 restore must be a patch');
  const revertUpsert = revert[0].upserts.find(n => n.label === 'Outline');
  assert.equal(revertUpsert.visual.tone, 'outline');
  assert.equal(revertUpsert.visual.outlineBorder, undefined, 'default L3 must omit outlineBorder in patch');
  const reverted = acceptProjectedPatch(core, accepted.co, accepted.gen, revert[0]);
  assert.ok(reverted.ok && reverted.mirrored);
  assert.equal(reverted.tree.nodes.find(n => n.id === revertUpsert.id).visual.outlineBorder, undefined);

  const beforeHover = env.pushed.length;
  domByLabel.get('HoverLight').style.backgroundColor = transparent;
  env.fireMutation();
  env.flush();
  assert.equal(env.pushed.length, beforeHover, 'stock hover fill change must not churn tree/patch');
  ui.dispose();
}

function testNativeLayout(compatSrc, core) {
  const api = loadCompatModule(compatSrc);
  testMeasuredLayout(api, core);
  testInlinePacks(api, core);
  testOutlineButtons(api, core);
  const legacy = layoutFixture(api, core, false);
  assert.ok(legacy.message.nodes.every(n => !n.visual), 'layout must be opt-in');
  legacy.ui.dispose();
  const { env, ui, root, panel, actions, button, select, message } = layoutFixture(api, core, true);
  assert.equal(env.counters.geometryReads, 0);
  const reads = env.counters.styleReads;
  assert.ok(reads > 0 && reads <= legacy.env.counters.styleReads, 'reuse visibility reads');
  assert.equal(reads, env.styleTargets.size, 'one computed style read per element');
  env.flush();
  assert.equal(env.counters.styleReads, reads, 'idle layout must not rescan');
  const { co, gen, out } = acceptProjectedTree(core, message);
  assert.ok(out.mirrored);
  const get = label => out.tree.nodes.find(n => n.label === label);
  const primary = get('Apply'), badge = get('Ready').visual, field = get('Reason');
  assert.ok(badge.panel > 0 && badge.row > 0);
  assert.equal(badge.tone, 'badge');
  assert.equal(badge.row, get('Service').visual.row);
  assert.equal(badge.spread, true);
  assert.equal(badge.gap, 10);
  assert.equal(badge.panel, primary.visual.panel);
  assert.equal(primary.visual.inset, 16);
  assert.equal(get('Service').visual.space ?? 0, 0, 'panel padding counted twice');
  assert.equal(primary.visual.lightInk, undefined, 'no foreground hint preserves the theme default');
  const narrow = get('Length').visual;
  assert.equal(narrow.maxWidth, 150, 'column field in horizontal container');
  assert.equal(narrow.rule, 12, 'top divider inset');
  assert.equal(narrow.space, 26, 'section spacing');
  assert.equal(primary.visual.space, 12);
  assert.ok(primary.visual.row > 0 && primary.visual.row !== badge.row);
  assert.equal(primary.visual.row, get('Cancel').visual.row);
  const { size, weight, height, radius, pad, tone } = primary.visual;
  assert.deepEqual([size, weight, height, radius, pad, tone], [12, 560, 33, 8, 13, 'primary']);
  assert.ok(field.visual.row > 0 && field.visual.stack && get('Event').visual.stack);
  assert.equal(field.visual.row, get('Event').visual.row);
  assert.equal(field.visual.gap, 8);
  assert.equal(field.visual.maxWidth, 280);
  const allowed = new Set(['row', 'panel', 'gap', 'inset', 'spread', 'space', 'rule', 'size', 'weight', 'radius', 'pad', 'stack', 'maxWidth', 'tone', 'height', 'lightInk', 'neutralTint', 'disabledOpacity', 'placeholderOnly', 'titleOnly']);
  for (const n of message.nodes) {
    for (const [key, value] of Object.entries(n.visual ?? {})) {
      assert.ok(allowed.has(key) && (key === 'tone' ? ['badge', 'primary'].includes(value) :
        typeof value === 'boolean' || Number.isInteger(value)), 'unexpected visual payload');
    }
  }
  assert.doesNotMatch(JSON.stringify(message), /private-layout-marker|rgb\(|px\b/);
  const dirty = structuredClone(message);
  dirty.nodes.find(n => n.id === primary.id).visual = { size: 12, tone: 'private-layout-marker', row: 257, cssText: 'raw' };
  const clean = acceptProjectedTree(core, dirty).out.tree.nodes.find(n => n.id === primary.id);
  assert.deepEqual(clean.visual, { size: 12 });
  const change = { nodeId: field.id, type: 'select', value: '', seq: 1 };
  assert.equal(ui.dispatch(change).accepted, true);
  env.flush();
  assert.equal(select.value, '');
  const patch = env.pushed.find(m => m.type === 'patch');
  const updated = acceptProjectedPatch(core, co, gen, patch).tree.nodes.find(n => n.id === field.id);
  assert.equal(updated.value, '');
  assert.equal(updated.visual.row, field.visual.row);
  let seq = 1;
  const click = nodeId => ui.dispatch({ type: 'click', nodeId, seq: ++seq }).accepted;
  const replaced = env.el('button', { id: 'apply' }, ['Other']);
  // Same ordinal and explicit id, different DOM instance.
  const cancel = actions.children[1];
  actions.removeChild(button);
  actions.removeChild(cancel);
  actions.appendChild(replaced);
  actions.appendChild(cancel);
  assert.equal(click(primary.id), false);
  const other = ui.getTree().nodes.find(n => n.label === 'Other');
  assert.notEqual(other.id, primary.id, 'replacement must get its own identity');
  assert.equal(click(primary.id), false);
  assert.equal(click(other.id), true);
  env.document.body.removeChild(root);
  env.setRoot(env.el('div', {}, [panel]));
  ui.rootChanged();
  env.flush();
  const remounted = ui.getTree().nodes.find(n => n.label === 'Other');
  assert.notEqual(remounted.id, other.id, 'moving a button to another root invalidates old actions');
  assert.equal(click(other.id), false);
  assert.equal(click(remounted.id), true);
  assert.equal(env.events.filter(e => e.type === 'click' && e.target === replaced).length, 2);
  assert.equal(env.counters.geometryReads, 0);
  ui.dispose();
}

// Deliver actions for a visible frame after the DOM changed but before the queued rAF scan.
function testActionVisibility(compatSrc, core) {
  const api = loadCompatModule(compatSrc);
  for (const [transition, computedVisibility, expected] of [
    ['reorder', true, true], ['self', true, false], ['ancestor', false, false],
    ['root', true, false], ['aria', true, false], ['inline', true, false], ['computed', true, false],
    ['computed', false, true], ['details', true, false]
  ]) {
    const env = createFakeEnv();
    const { el } = env;
    const button = el('button', {}, ['Apply']);
    const field = el('input', { type: 'text', 'aria-label': 'Name', value: 'initial' });
    const group = el('div', {}, [button, field]);
    const details = el('details', { open: true }, [el('summary', {}, ['Expand']), group]);
    const root = env.setRoot(el('div', {}, [details, el('button', {}, ['Next'])]));
    const ui = env.makeUi(api, true);
    ui.subscribe({ surfaceId: SURFACE_ID, generation: 1, nativeLayout: true, computedVisibility });
    const { out } = acceptProjectedTree(core, env.pushed.find(m => m.type === 'tree'));
    assert.ok(out.mirrored);
    const id = label => out.tree.nodes.find(n => n.label === label).id;
    root.removeChild(details);
    root.appendChild(details);
    if (transition === 'self') { button.hidden = true; field.hidden = true; }
    if (transition === 'ancestor') group.hidden = true;
    if (transition === 'root') root.hidden = true;
    if (transition === 'aria') group.setAttribute('aria-hidden', 'true');
    if (transition === 'inline') group.style.display = 'none';
    if (transition === 'computed') group.computedVisibility = 'hidden';
    if (transition === 'details') details.removeAttribute('open');
    env.fireMutation();
    const click = ui.dispatch({ nodeId: id('Apply'), type: 'click', seq: 1 });
    const edit = ui.dispatch({ nodeId: id('Name'), type: 'input', value: 'changed', commit: true, seq: 2 });
    const context = transition + ' computed=' + computedVisibility;
    assert.equal(click.accepted, expected, 'late click ' + context);
    assert.equal(edit.accepted, expected, 'late edit ' + context);
    if (!expected) assert.deepEqual([click.reason, edit.reason], ['stale-node', 'stale-node']);
    assert.equal(field.value, expected ? 'changed' : 'initial');
    for (const [target, type] of [[button, 'click'], [field, 'input'], [field, 'change']]) {
      assert.equal(env.events.filter(e => e.target === target && e.type === type).length, expected ? 1 : 0, context);
    }
    env.flush();
    const fresh = ui.getTree().nodes;
    assert.equal(fresh.some(n => n.id === id('Apply')), expected, 'next frame ' + context);
    if (transition === 'details') {
      const summary = fresh.find(n => n.kind === 'button' && n.label.endsWith('Expand'));
      assert.ok(summary && ui.dispatch({ nodeId: summary.id, type: 'click', seq: 3 }).accepted,
        'the first summary must still reopen a closed details element');
    }
    assert.equal(env.counters.geometryReads, 0);
    ui.dispose();
  }
}

function testControlHeights(compatSrc, core, problems) {
  const fail = (msg) => problems.push('[HEIGHT] ' + msg);
  const api = loadCompatModule(compatSrc);
  const env = createFakeEnv();
  const { el } = env;
  const base = {
    fontSize: '12px', fontWeight: '600', lineHeight: '19px', paddingTop: '6px', paddingBottom: '6px',
    borderTopWidth: '1px', borderBottomWidth: '1px', paddingLeft: '13px', borderTopLeftRadius: '8px',
    height: '999px'
  };
  const mapOf = (height) => () => ({ get(name) { return name === 'height' ? height : undefined; } });
  const cases = [
    ['Md', 'button', 'button', {}, { boxSizing: 'border-box' }, mapOf({ unit: 'px', value: 36 }), 36],
    ['Sm', 'a', 'link', { href: '#sm' }, { boxSizing: 'border-box' }, mapOf({ unit: 'px', value: 28 }), 28],
    ['ContentBox', 'button', 'button', {}, { boxSizing: 'content-box' }, mapOf({ unit: 'px', value: 36 }), 50],
    ['MinClamp', 'button', 'button', {}, { boxSizing: 'border-box' }, mapOf({ unit: 'px', value: 4 }), 20],
    ['MaxClamp', 'a', 'link', { href: '#max' }, { boxSizing: 'border-box' }, mapOf({ unit: 'px', value: 120 }), 64],
    ['Auto', 'button', 'button', {}, { boxSizing: 'border-box' }, mapOf({ value: 'auto' }), 33],
    ['ThrowMap', 'button', 'button', {}, { boxSizing: 'border-box' }, () => { throw new Error('no typed om'); }, 33],
    ['ThrowGet', 'button', 'button', {}, { boxSizing: 'border-box' }, () => ({ get() { throw new Error('no height'); } }), 33],
    ['NonPx', 'a', 'link', { href: '#em' }, { boxSizing: 'border-box' }, mapOf({ unit: 'em', value: 36 }), 33],
    ['Missing', 'button', 'button', {}, { boxSizing: 'border-box' }, null, 33],
    ['InputBorder', 'input', 'text-input', { type: 'text', 'aria-label': 'InputBorder' }, { boxSizing: 'border-box' }, mapOf({ unit: 'px', value: 34 }), 34],
    ['SelectBorder', 'select', 'select', { 'aria-label': 'SelectBorder' }, { boxSizing: 'border-box' }, mapOf({ unit: 'px', value: 34 }), 34],
    ['InputContent', 'input', 'text-input', { type: 'text', 'aria-label': 'InputContent' }, { boxSizing: 'content-box' }, mapOf({ unit: 'px', value: 34 }), 48],
    ['SelectContent', 'select', 'select', { 'aria-label': 'SelectContent' }, { boxSizing: 'content-box' }, mapOf({ unit: 'px', value: 34 }), 48],
    ['InputAuto', 'input', 'text-input', { type: 'text', 'aria-label': 'InputAuto' }, { boxSizing: 'border-box' }, mapOf({ value: 'auto' }), 33],
    ['SelectAuto', 'select', 'select', { 'aria-label': 'SelectAuto' }, { boxSizing: 'border-box' }, mapOf({ value: 'auto' }), 33],
    ['Notes', 'textarea', 'textarea', { 'aria-label': 'Notes' }, { boxSizing: 'border-box' }, mapOf({ unit: 'px', value: 34 }), undefined]
  ];
  const children = cases.map(([label, tag, , attrs, style, map]) => {
    const isField = tag === 'input' || tag === 'select' || tag === 'textarea';
    const node = tag === 'select'
      ? el(tag, attrs, [el('option', { value: 'one', selected: true }, ['One']), el('option', { value: 'two' }, ['Two'])])
      : el(tag, tag === 'button' ? { type: 'button', ...attrs } : attrs, isField ? [] : [label]);
    node.style = { ...base, ...style };
    if (map !== null) node.computedStyleMap = map;
    return node;
  });
  env.setRoot(el('div', {}, children));
  const ui = env.makeUi(api, true);
  const meta = ui.subscribe({ surfaceId: SURFACE_ID, generation: 1, nativeLayout: true });
  const message = env.pushed.find((msg) => msg && msg.type === 'tree') || null;
  if (meta.status !== 'ready' || message === null) {
    fail(`页面应 ready 并推送树，实际 ${meta.status}/${meta.reason}`);
    return;
  }
  for (const [label, , kind, , , , expected] of cases) {
    const node = byLabel(message.nodes, label, kind);
    const got = node && node.visual && node.visual.height;
    if (got !== expected) fail(`${label} height=${got} 期望 ${expected}`);
  }
  if (env.counters.cssHeightReads !== 0) fail(`读取 css.height ${env.counters.cssHeightReads} 次`);
  if (env.counters.geometryReads !== 0) fail(`新增 geometryReads=${env.counters.geometryReads}`);
  if (env.counters.styleReads !== env.styleTargets.size) {
    fail(`styleReads=${env.counters.styleReads} 与 targets=${env.styleTargets.size} 不等`);
  }
  ui.dispose();

  // 中性底色与按钮禁用透明度：只投影受限标记，不泄漏原始颜色/透明度原文。
  {
    const visualEnv = createFakeEnv();
    const vEl = visualEnv.el;
    const base = { fontSize: '12px', lineHeight: '19px', paddingTop: '6px', paddingBottom: '6px', paddingLeft: '13px' };
    const button = (label, attrs, style) => {
      const node = vEl('button', { type: 'button', ...attrs }, [label]);
      node.style = { ...base, ...style };
      return node;
    };
    const input = (label, style) => {
      const node = vEl('input', { type: 'text', 'aria-label': label }, []);
      node.style = { ...base, ...style };
      return node;
    };
    const neutral = button('NeutralButton', {}, { backgroundColor: 'rgba(128, 132, 144, 0.12)' });
    const neutralInput = input('NeutralInput', { backgroundColor: 'rgba(128, 132, 144, 0.12)' });
    const red = button('RedButton', {}, { backgroundColor: 'rgba(220, 40, 40, 0.12)' });
    const redInput = input('RedInput', { backgroundColor: 'rgba(220, 40, 40, 0.12)' });
    const clear = button('ClearButton', {}, { backgroundColor: 'rgba(128, 132, 144, 0)' });
    const clearInput = input('ClearInput', { backgroundColor: 'rgba(128, 132, 144, 0)' });
    const disabledHalf = button('DisabledHalf', { disabled: true }, { opacity: '0.5' });
    const enabledHalf = button('EnabledHalf', {}, { opacity: '0.5' });
    const disabledDefault = button('DisabledDefault', { disabled: true }, { opacity: '0.4' });
    const disabledGhost = button('DisabledGhost', { disabled: true }, { opacity: '1', backgroundColor: 'rgba(0, 0, 0, 0)' });
    visualEnv.setRoot(vEl('div', {}, [
      neutral, neutralInput, red, redInput, clear, clearInput, disabledHalf, enabledHalf, disabledDefault, disabledGhost
    ]));
    const vUi = visualEnv.makeUi(api, true);
    const vMeta = vUi.subscribe({ surfaceId: SURFACE_ID, generation: 1, nativeLayout: true });
    const vMsg = visualEnv.pushed.find((msg) => msg && msg.type === 'tree') || null;
    if (vMeta.status !== 'ready' || vMsg === null) {
      fail(`中性底色/禁用透明度夹具应 ready，实际 ${vMeta.status}/${vMeta.reason}`);
    } else {
      const get = (message, label, kind) => message.nodes.find((node) => node.label === label && node.kind === kind);
      const checkVisual = (message, tag) => {
        const neutralBtn = get(message, 'NeutralButton', 'button');
        const neutralField = get(message, 'NeutralInput', 'text-input');
        if (!neutralBtn || neutralBtn.visual?.neutralTint !== true) fail(`${tag} 中性按钮未投影 neutralTint=true`);
        if (!neutralField || neutralField.visual?.neutralTint !== true) fail(`${tag} 中性 text-input 未投影 neutralTint=true`);
        for (const [label, kind] of [['RedButton', 'button'], ['RedInput', 'text-input'], ['ClearButton', 'button'], ['ClearInput', 'text-input']]) {
          const node = get(message, label, kind);
          if (!node) fail(`${tag} 缺少 ${label}`);
          else if (node.visual?.neutralTint !== undefined) fail(`${tag} ${label} 不应投影 neutralTint`);
        }
        const half = get(message, 'DisabledHalf', 'button');
        if (!half || half.visual?.disabledOpacity !== 50) fail(`${tag} 禁用 0.5 按钮未投影 disabledOpacity=50`);
        const enabled = get(message, 'EnabledHalf', 'button');
        if (!enabled || enabled.visual?.disabledOpacity !== undefined) fail(`${tag} 可用按钮不应投影 disabledOpacity`);
        const fallback = get(message, 'DisabledDefault', 'button');
        if (!fallback || fallback.visual?.disabledOpacity !== undefined) fail(`${tag} 默认 0.4 禁用按钮不应投影 disabledOpacity`);
        const ghost = get(message, 'DisabledGhost', 'button');
        if (!ghost || ghost.visual?.disabledOpacity !== 100) fail(`${tag} 禁用 ghost opacity=1 按钮未投影 disabledOpacity=100`);
      };
      checkVisual(vMsg, '[TINT]');
      const accepted = acceptProjectedTree(core, vMsg);
      if (!accepted.out.mirrored) fail('[TINT] coordinator 未接管中性底色/禁用透明度树');
      else checkVisual(accepted.out.tree, '[TINT-WIRE]');
    }
    vUi.dispose();
  }
}

function testVisibleA11yLabels(compatSrc, core, problems) {
  const fail = (msg) => problems.push('[A11Y-LABEL] ' + msg);
  const api = loadCompatModule(compatSrc);
  const env = createFakeEnv();
  const { el } = env;
  const hiddenRef = el('span', { id: 'save-name', hidden: true }, ['保存更改']);
  const noneRef = el('span', { id: 'close-name' }, ['关闭面板']);
  noneRef.style = { display: 'none' };
  const save = el('button', { type: 'button', 'aria-label': '回退名称', 'aria-labelledby': 'save-name' }, ['保存']);
  const close = el('button', { type: 'button', 'aria-labelledby': 'close-name' }, ['关闭']);
  const exportBtn = el('button', { type: 'button', 'aria-label': '导出全部' }, ['导出']);
  const hiddenChild = el('span', { hidden: true }, ['隐藏子']);
  const noneChild = el('span', {}, ['不显示子']);
  noneChild.style = { display: 'none' };
  const ariaHiddenChild = el('span', { 'aria-hidden': 'true' }, ['可见辅助']);
  const mixed = el('button', { type: 'button' }, [hiddenChild, noneChild, ariaHiddenChild, '主操作']);
  const longHidden = 'HIDDEN_WIDTH_MARKER'.repeat(8);
  const shortBtn = el('button', { type: 'button' }, ['短按钮', el('span', { hidden: true }, [longHidden])]);
  const iconBtn = el('button', { type: 'button', 'aria-label': '图标按钮' }, [
    el('svg', { 'aria-hidden': 'true' }, [el('path', { d: 'M0 0' }, [])])
  ]);
  const dynExtra = el('span', { hidden: true }, ['展开项']);
  const dynBtn = el('button', { type: 'button' }, ['动态主', dynExtra]);
  const root = el('div', {}, [save, close, exportBtn, mixed, shortBtn, iconBtn, dynBtn, hiddenRef, noneRef]);
  const { ui, meta, treeMessage } = subscribeProjected(api, env, root);
  if (meta.status !== 'ready' || treeMessage === null) {
    fail(`标签页应 ready，实际 ${meta.status}/${meta.reason}`);
    ui.dispose();
    return;
  }
  const buttons = treeMessage.nodes.filter((node) => node.kind === 'button');
  const pick = (tag, tokens) => {
    const node = buttons.find((item) => tokens.some((token) =>
      String(item.label || '').includes(token) || String(item.a11yLabel || '').includes(token)));
    if (!node) fail(`缺少 ${tag} 按钮节点`);
    return node || null;
  };
  const saveNode = pick('保存', ['保存', '回退名称']);
  if (saveNode) {
    if (saveNode.label !== '保存') fail(`可见按钮 label=${saveNode.label} 期望 保存`);
    if (saveNode.a11yLabel !== '保存更改') fail(`aria-labelledby 应优先 aria-label 且隐藏引用用于读屏，实际 ${saveNode.a11yLabel}`);
  }
  const closeNode = pick('关闭', ['关闭', '关闭面板']);
  if (closeNode) {
    if (closeNode.label !== '关闭') fail(`display:none 引用不应进入可见 label，实际 ${closeNode.label}`);
    if (closeNode.a11yLabel !== '关闭面板') fail(`display:none 引用应可用于读屏，实际 ${closeNode.a11yLabel}`);
  }
  const exportNode = pick('导出', ['导出', '导出全部']);
  if (exportNode) {
    if (exportNode.label !== '导出') fail(`可见按钮 label=${exportNode.label} 期望 导出`);
    if (exportNode.a11yLabel !== '导出全部') fail(`aria-label 应仅作读屏，实际 ${exportNode.a11yLabel}`);
  }
  const mixedNode = pick('显隐混合', ['主操作', '可见辅助', '隐藏子', '不显示子']);
  if (mixedNode) {
    if (!String(mixedNode.label || '').includes('主操作') || !String(mixedNode.label || '').includes('可见辅助')) {
      fail(`aria-hidden 可见文字应显示且主文字可见，实际 label=${mixedNode.label}`);
    }
    if (String(mixedNode.label || '').includes('隐藏子') || String(mixedNode.label || '').includes('不显示子')) {
      fail(`hidden/display:none 文字不应进入可见 label，实际 ${mixedNode.label}`);
    }
  }
  const shortNode = pick('隐藏宽度', ['短按钮', 'HIDDEN_WIDTH_MARKER']);
  if (shortNode && shortNode.label !== '短按钮') fail(`隐藏子树不得扩展可见文字，实际 ${shortNode.label}`);
  const iconNode = pick('图标', ['图标按钮']);
  if (iconNode) {
    if (iconNode.label !== '图标按钮') fail(`icon-only 老兜底 label=${iconNode.label} 期望 图标按钮`);
    if (iconNode.a11yLabel !== undefined && iconNode.a11yLabel !== '图标按钮') {
      fail(`icon-only a11yLabel 不应偏离兜底，实际 ${iconNode.a11yLabel}`);
    }
  }
  const dynNode = pick('动态', ['动态主', '展开项']);
  if (dynNode) {
    if (dynNode.label !== '动态主') fail(`动态按钮初始可见 label=${dynNode.label} 期望 动态主`);
  }
  const initialJson = JSON.stringify(treeMessage);
  if (initialJson.includes('HIDDEN_WIDTH_MARKER')) fail('隐藏子树文字泄漏到可见树');
  if (treeMessage.nodes.some((node) => node.kind === 'text' && (node.text === '保存更改' || node.text === '关闭面板'))) {
    fail('aria-labelledby 隐藏引用不应显示为独立文本');
  }

  const accepted = acceptProjectedTree(core, treeMessage);
  if (!accepted.out.mirrored || accepted.out.tree.status !== 'ready') {
    fail(`coordinator/mirror 未接管标签树（code=${accepted.out.code} status=${accepted.out.tree.status}）`);
  } else {
    const wire = accepted.out.tree.nodes;
    const wireSave = wire.find((node) => node.kind === 'button' && node.label === '保存');
    if (!wireSave || wireSave.a11yLabel !== '保存更改') fail('e2e mirror 未保留可见 label/隐藏 aria-labelledby a11yLabel');
    const wireClose = wire.find((node) => node.kind === 'button' && node.label === '关闭');
    if (!wireClose || wireClose.a11yLabel !== '关闭面板') fail('e2e mirror 丢失 display:none aria-labelledby');
    const wireExport = wire.find((node) => node.kind === 'button' && node.label === '导出');
    if (!wireExport || wireExport.a11yLabel !== '导出全部') fail('e2e mirror 丢失可见字与 aria-label 分离');
    const wireShort = wire.find((node) => node.kind === 'button' && node.label === '短按钮');
    if (!wireShort) fail('e2e mirror 隐藏子树扩展了可见 label');
    const wireIcon = wire.find((node) => node.kind === 'button' && node.label === '图标按钮');
    if (!wireIcon) fail('e2e mirror 破坏 icon-only 老兜底');
  }

  const initialPushed = env.pushed.length;
  dynExtra.removeAttribute('hidden');
  env.fireMutation();
  env.flush();
  const shown = ui.getTree().nodes.find((node) => node.kind === 'button' &&
    (String(node.label || '').includes('动态主') || String(node.label || '').includes('展开项')));
  if (!shown || !String(shown.label || '').includes('动态主') || !String(shown.label || '').includes('展开项')) {
    fail(`已观测 hidden 属性变化后可见 label 未更新，实际 ${shown && shown.label}`);
  }
  if (accepted.out.mirrored) {
    const wireDynId = accepted.out.tree.nodes.find((node) => node.kind === 'button' &&
      String(node.label || '').includes('动态主'))?.id;
    const last = env.pushed.slice(initialPushed).filter((msg) => msg && (msg.type === 'patch' || msg.type === 'tree')).at(-1);
    let wireDyn = null;
    if (last && last.type === 'patch') {
      const fed = acceptProjectedPatch(core, accepted.co, accepted.gen, last);
      if (!fed.ok || !fed.mirrored) fail(`动态 patch coordinator 拒绝（code=${fed.code}）`);
      else wireDyn = fed.tree.nodes.find((node) => node.id === wireDynId) || null;
    } else if (last && last.type === 'tree') {
      const fed = acceptProjectedTree(core, last);
      wireDyn = fed.out.tree.nodes.find((node) => node.kind === 'button' && String(node.label || '').includes('动态主')) || null;
    }
    if (!wireDyn || !String(wireDyn.label || '').includes('展开项')) {
      fail('e2e coordinator/mirror 未随动态显隐更新可见 label');
    }
  }
  dynExtra.setAttribute('hidden', '');
  env.fireMutation();
  env.flush();
  const hiddenAgain = ui.getTree().nodes.find((node) => node.kind === 'button' &&
    (String(node.label || '').includes('动态主') || String(node.label || '').includes('展开项')));
  if (!hiddenAgain || String(hiddenAgain.label || '').includes('展开项')) {
    fail(`重新隐藏后可见 label 仍含隐藏文字，实际 ${hiddenAgain && hiddenAgain.label}`);
  }
  ui.dispose();
}

function testPlainStatusText(compatSrc, clientSrc, core, problems) {
  const fail = (msg) => problems.push('[NOTICE-PLAIN] ' + msg);
  const embedded = extractEmbedded(clientSrc);
  if (!embedded.ok) {
    fail('client.js 内嵌生产桥缺失: ' + embedded.reason);
    return;
  }
  const scenarios = [['compat-ui', compatSrc], ['client-embedded', embedded.text]];
  for (const [label, source] of scenarios) {
    const api = loadCompatModule(source);
    api.configureWireProjection({ checkboxAsSwitch: true });
    const env = createFakeEnv();
    const { el } = env;
    const styled = (node, style) => { node.style = style; return node; };
    const plain = {
      fontSize: '12px', lineHeight: '17px', color: 'rgb(128, 132, 144)',
      backgroundColor: 'rgba(0, 0, 0, 0)', backgroundImage: 'none', boxShadow: 'none',
      borderTopWidth: '0px', borderRightWidth: '0px', borderBottomWidth: '0px', borderLeftWidth: '0px',
      borderRadius: '0px', paddingTop: '0px', paddingRight: '0px', paddingBottom: '0px', paddingLeft: '0px'
    };
    const status = styled(el('p', { role: 'status' }, ['已连接']), plain);
    const note = styled(el('p', { role: 'note' }, ['提示文本']), plain);
    const alert = styled(el('p', { role: 'alert' }, ['失败原因']), { ...plain, color: 'rgb(236, 19, 19)' });
    const alertDescribed = styled(el('p', { role: 'alert', title: '错误码 E42' }, ['加载失败']), { ...plain, color: 'rgb(236, 19, 19)' });
    const live = styled(el('p', { 'aria-live': 'polite' }, ['后台更新']), plain);
    const statusDescribed = styled(el('p', { role: 'status', title: '更新于 10:00' }, ['已同步']), plain);
    const nested = styled(el('div', { role: 'status' }, [el('span', {}, ['嵌套状态'])]), plain);
    const card = styled(el('div', { role: 'status' }, ['保存成功']), {
      ...plain, backgroundColor: 'rgb(255, 244, 229)',
      paddingLeft: '12px', paddingRight: '12px', paddingTop: '10px', paddingBottom: '10px',
      borderTopLeftRadius: '12px', borderTopRightRadius: '12px',
      borderBottomLeftRadius: '12px', borderBottomRightRadius: '12px',
      borderTopWidth: '1px', borderRightWidth: '1px', borderBottomWidth: '1px', borderLeftWidth: '1px'
    });
    const root = env.setRoot(el('div', {}, [status, note, alert, alertDescribed, live, statusDescribed, nested, card]));
    const ui = env.makeUi(api, true);
    ui.subscribe({ surfaceId: SURFACE_ID, generation: 1, nativeLayout: true });
    const message = env.pushed.find((item) => item && item.type === 'tree');
    if (!message || message.status !== 'ready') {
      fail(label + ' plain-status fixture 应 ready，实际 ' + (message ? message.status + '/' + message.reason : 'missing'));
      ui.dispose();
      continue;
    }
    const findNode = (text) => message.nodes.find((node) => node.text === text || node.label === text);
    const statusNode = findNode('已连接');
    if (!statusNode || statusNode.kind !== 'notice') fail(label + ' 无卡片样式 role=status 必须保留 notice 语义，实际 ' + (statusNode && statusNode.kind));
    else if (statusNode.visual?.tone !== 'muted' || statusNode.visual?.size !== 12) fail(label + ' role=status 应为内联 muted/12px，实际 ' + JSON.stringify(statusNode.visual));
    const noteNode = findNode('提示文本');
    if (!noteNode || noteNode.kind !== 'notice') fail(label + ' 无卡片样式 role=note 必须保留 notice 语义，实际 ' + (noteNode && noteNode.kind));
    else if (noteNode.visual?.size !== 12 || noteNode.visual?.tone === undefined) fail(label + ' role=note 应带内联 visual，实际 ' + JSON.stringify(noteNode.visual));
    const alertNode = findNode('失败原因');
    if (!alertNode || alertNode.kind !== 'error') fail(label + ' role=alert 必须保留 error 语义，实际 ' + (alertNode && alertNode.kind));
    else if (alertNode.visual?.tone !== undefined || alertNode.visual?.size !== undefined) fail(label + ' role=alert 不得带内联 visual，必须保留 error 恢复模板，实际 ' + JSON.stringify(alertNode.visual));
    const alertDescribedNode = findNode('加载失败');
    if (!alertDescribedNode || alertDescribedNode.kind !== 'error' || alertDescribedNode.description !== '错误码 E42') fail(label + ' role=alert 的 description 必须保留，实际 ' + JSON.stringify(alertDescribedNode));
    else if (alertDescribedNode.visual !== undefined) fail(label + ' 带 description 的 role=alert 不得带 visual，实际 ' + JSON.stringify(alertDescribedNode.visual));
    const liveNode = findNode('后台更新');
    if (!liveNode || liveNode.kind !== 'notice') fail(label + ' aria-live=polite 必须保留 notice 语义，实际 ' + (liveNode && liveNode.kind));
    else if (liveNode.visual?.size !== 12 || liveNode.visual?.tone === undefined) fail(label + ' aria-live=polite 应带内联 visual，实际 ' + JSON.stringify(liveNode.visual));
    const describedNode = findNode('已同步');
    if (!describedNode || describedNode.kind !== 'notice' || describedNode.description !== '更新于 10:00') fail(label + ' notice 的 description 必须保留，实际 ' + JSON.stringify(describedNode));
    else if (describedNode.visual?.tone !== 'muted') fail(label + ' 带 description 的 notice 仍应内联 muted，实际 ' + JSON.stringify(describedNode.visual));
    const nestedNode = findNode('嵌套状态');
    if (!nestedNode || nestedNode.kind !== 'notice') fail(label + ' 嵌套 role=status 必须保留 notice 语义，实际 ' + (nestedNode && nestedNode.kind));
    else if (nestedNode.visual !== undefined) fail(label + ' 带子元素的 role=status 不得内联，实际 ' + JSON.stringify(nestedNode.visual));
    const cardNode = findNode('保存成功');
    if (!cardNode || cardNode.kind !== 'notice') fail(label + ' 有底色/内边距/圆角的 status 必须是 notice，实际 ' + (cardNode && cardNode.kind));
    else if (cardNode.visual?.tone !== undefined) fail(label + ' 卡片型 status 不应带内联 tone，实际 ' + JSON.stringify(cardNode.visual));
    const { out } = acceptProjectedTree(core, message);
    if (!out.mirrored) fail(label + ' coordinator 应接受 plain status 树');
    else {
      const projected = out.tree.nodes.find((node) => node.label === '已连接');
      if (!projected || projected.kind !== 'notice' || projected.visual?.tone !== 'muted' || projected.visual?.size !== 12) {
        fail(label + ' ArkUI 协议应保留 notice + 内联 muted/12px，实际 ' + JSON.stringify(projected));
      }
      const projectedAlert = out.tree.nodes.find((node) => node.label === '失败原因');
      if (!projectedAlert || projectedAlert.kind !== 'error' || projectedAlert.visual !== undefined) {
        fail(label + ' ArkUI 协议 error 不得携带内联 visual，实际 ' + JSON.stringify(projectedAlert));
      }
      const projectedDescribed = out.tree.nodes.find((node) => node.label === '已同步');
      if (!projectedDescribed || projectedDescribed.kind !== 'notice' || projectedDescribed.description !== '更新于 10:00') {
        fail(label + ' ArkUI 协议 notice 必须保留 description，实际 ' + JSON.stringify(projectedDescribed));
      }
    }
    ui.dispose();
  }
}

function validate(src) {
  const problems = [];
  try {
    judgeStatic(src, problems);
    const core = loadCore(src.coordinator, src.protocol);
    testHooksFixture(src.compatUi, core, problems);
    try { testVisibleA11yLabels(src.compatUi, core, problems); } catch (error) { problems.push('[A11Y-LABEL] ' + error.stack); }
    try { testPlainStatusText(src.compatUi, src.client, core, problems); } catch (error) { problems.push('[NOTICE-PLAIN] ' + error.stack); }
    try { testNativeLayout(src.compatUi, core); } catch (error) { problems.push('[LAYOUT] ' + error.stack); }
    testControlHeights(src.compatUi, core, problems);
    try { testActionVisibility(src.compatUi, core); } catch (error) { problems.push('[VISIBILITY] ' + error.stack); }
    testRange(src.compatUi, core, problems);
    testSidebarFixture(src.compatUi, core, problems);
    testPocketFixture(src.compatUi, core, problems);
    testSafetyFixture(src.compatUi, core, problems);
    testRadioGroups(src.compatUi, core, problems);
    testPrivacyAndProjection(src.compatUi, core, problems);
  } catch (err) {
    problems.push('[RUNTIME] harness throw: ' + (err && err.stack ? err.stack : String(err)));
  }
  return problems;
}

// ───────────────────────────── 自检变异 ─────────────────────────────

const SELF_TEST_ARMS = [
  ...[
    ['visibility-old-details-only', 'if (isHiddenElement(current, computedStyle)) return true;', ''],
    ['visibility-ignore-inherited', 'isHiddenElement(current, computedStyle)', 'isHiddenElement(el, computedStyle)'],
    ['visibility-computed-off', 'hiddenForAction(el, state.root, actionComputedStyle)',
      'hiddenForAction(el, state.root, null)'],
    ['visibility-computed-forced', 'hiddenForAction(el, state.root, actionComputedStyle)',
      'hiddenForAction(el, state.root, computedStyleFn)'],
    ['visibility-closed-details', "parent && tagOf(parent) === 'details' && !detailsOpen(parent) &&", 'false &&'],
    ['visibility-drop-summary', "tagOf(current) !== 'summary'", 'true']
  ].map(([name, original, regression]) => [name, '[VISIBILITY]', s => {
    s.compatUi = s.compatUi.replace(original, regression);
  }]),
  ...[
    ['layout-light-ink-always', 'compatUi', 'if (rgb) visual.lightInk =', 'if (rgb) visual.lightInk = true ||'],
    ['layout-light-ink-never', 'compatUi', 'if (rgb) visual.lightInk =', 'if (rgb) visual.lightInk = false &&'],
    ['layout-missing-placeholder', 'compatUi', 'source.placeholderOnly = true;', 'source.placeholderOnly = false;'],
    ['layout-duplicate-label', 'compatUi', 'state.nativeLayout && kindInfo.placeholderOnly', 'state.nativeLayout && node.placeholder'],
    ['layout-missing-title', 'compatUi', 'node.visual = { titleOnly: true };', 'node.visual = {};'],
    ['layout-hides-description', 'compatUi', "kind === 'select' && !attrOf(el, 'aria-describedby')", "kind === 'select'"],
    ['layout-flatten-badge-gaps', 'compatUi', 'hint.packGap = hint.gap;', 'hint.packGap = visualPx(css.columnGap);'],
    ['layout-omit-pack', 'compatUi', 'hint.pack = hint.row;', ''],
    ['layout-drop-pack-spread', 'compatUi', 'if (hint.spread) hint.packSpread = true;', ''],
    ['layout-leak-pack-spread', 'compatUi', 'delete hint.spread;', ''],
    ['layout-drop-grow', 'compatUi', 'if (growingRows.has(hint.row)) hint.packGrow = true;', ''],
    ['layout-leak-grow', 'compatUi', 'growingRows.has(hint.row)', 'true'],
    ['layout-only-child', 'compatUi', 'if (row && sameRow) return;', ''],
    ['layout-over-nested', 'compatUi', 'hint.stack || hint.pack', 'hint.stack'],
    ['layout-oversized-pack', 'compatUi', 'end - start <= 8', 'end - start <= 9'],
    ['layout-nested-panel', 'compatUi', 'if (hint && hint.panel) return;', ''],
    ['layout-omit-flow-start', 'compatUi', "['start', 'flex-start', 'flow-start']", "['start', 'flex-start']"],
    ['layout-stretch-as-start', 'compatUi', "['start', 'flex-start', 'flow-start']", "['start', 'flex-start', 'flow-start', 'stretch']"],
    ['layout-narrow-text', 'compatUi', "control && inputTypeOf(control) === 'number' && hint.size", 'control && hint.size'],
    ['layout-narrow-pair', 'compatUi', 'childElements(el.parentElement).length === 1', 'true'],
    ['layout-double-padding', 'compatUi', 'const box = !inPanel &&', 'const box ='],
    ['layout-field-basis', 'compatUi', 'visualPx(css.flexBasis, 720)', '0'],
    ['layout-missing-divider', 'compatUi', '.rule = padding;', '.rule = 0;'],
    ['layout-not-requested', 'coordinator', 'nativeLayout:true', 'nativeLayout:false'],
    ['layout-on-by-default', 'compatUi', 'state.nativeLayout = opts.nativeLayout === true;', 'state.nativeLayout = true;'],
    ['layout-no-panel', 'compatUi', 'hint.panel = start + 1;', 'hint.panel = 0;'],
    ['layout-badge-tone', 'compatUi', "visual.tone = 'badge';", "visual.tone = 'filled';"],
    ['layout-outline-drop-recognition', 'compatUi', "else if (outlineBorder !== null) {",
      "else if (false) {"],
    ['layout-outline-as-ghost', 'compatUi', "visual.tone = 'outline';\n\t\t\t\t\tif (outlineBorder !== '')",
      "visual.tone = 'ghost';\n\t\t\t\t\tif (outlineBorder !== '')"],
    ['layout-outline-hover-filled', 'compatUi',
      "if (color.a <= 0.001) return true;\n\t\tif (isDisabled(el)) return false;",
      "if (color.a <= 0.001) return true;\n\t\treturn false;"],
    ['layout-outline-accept-any-fill', 'compatUi',
      "if (visualColorNear(color, item[0], item[1], item[2], item[3])) return true;\n\t\t}\n\t\treturn false;\n\t}",
      "if (visualColorNear(color, item[0], item[1], item[2], item[3])) return true;\n\t\t}\n\t\treturn true;\n\t}"],
    ['layout-outline-disabled-hover', 'compatUi', 'if (isDisabled(el)) return false;', 'if (false) return false;'],
    ['layout-outline-class-check-dropped', 'compatUi', 'if (!hasStockOutlineClasses(el)) return null;', 'if (false) return null;'],
    ['layout-outline-skip-border-proof', 'compatUi', 'if (!outlineBorderMatchesStock(el, css)) return null;', 'if (false) return null;'],
    ['layout-outline-conflict-allowed', 'compatUi', 'return button && outline && sizes <= 1;', 'return button && outline;'],
    ['layout-outline-unknown-border-accepted', 'compatUi',
      "if (visualColorNear(color, 236, 19, 19, 1) || visualColorNear(color, 242, 90, 90, 1)) return 'danger';\n\t\treturn null;",
      "if (visualColorNear(color, 236, 19, 19, 1) || visualColorNear(color, 242, 90, 90, 1)) return 'danger';\n\t\treturn 'danger';"],
    ['layout-outline-drop-border-hint', 'compatUi', "if (outlineBorder !== '') visual.outlineBorder = outlineBorder;", ''],
    ['layout-outline-raw-border-leak', 'compatUi', "if (outlineBorder !== '') visual.outlineBorder = outlineBorder;",
      "if (outlineBorder !== '') visual.outlineBorder = css.boxShadow;"],
    ['layout-outline-patch-undetected', 'compatUi',
      "try { return JSON.stringify(node); } catch (error) { return ''; }",
      "try { return JSON.stringify(node).replace(/,?\"outlineBorder\":\"[^\"]*\"/g, ''); } catch (error) { return ''; }"],
    ['layout-outline-guard-raw', 'protocol',
      'COMPAT_VISUAL_OUTLINE_BORDERS.indexOf(outlineBorder) >= 0', 'true'],
    ['layout-field-width', 'compatUi', 'hint.maxWidth = width;', 'hint.maxWidth = 48;'],
    ['layout-unpaired-select', 'compatUi', "['select', 'text-input'].includes(item.kind)", "['text-input'].includes(item.kind)"],
    ['layout-leaks-css', 'compatUi', 'node.visual = visual;', 'visual.css = css.cssText; node.visual = visual;'],
    ['layout-ink-injection', 'protocol', 'COMPAT_VISUAL_TONES.indexOf(tone) >= 0', 'true'],
    ['layout-extra-geometry', 'compatUi', 'visualLeaf(node, styles.get(el), el);',
      '{ el.getBoundingClientRect(); visualLeaf(node, styles.get(el), el); }'],
    ['layout-extra-style-read', 'compatUi', 'visualLeaf(node, styles.get(el), el);',
      'visualLeaf(node, computedStyleFn(el), el);'],
    ['layout-missing-control-identity', 'compatUi', "+ kind + ':' + instanceOf(el)", "+ kind + ':' + key"],
    ['layout-missing-root-identity', 'compatUi', "instanceOf(root) + ':' + kind", "0 + ':' + kind"],
    ['layout-unstable-value-update', 'compatUi', 'if (!instances.has(el)) instances.set(el, ++nextInstance);',
      'instances.set(el, ++nextInstance);']
  ].map(([name, file, original, regression]) => [name, '[LAYOUT]', s => {
    s[file] = s[file].replace(original, regression);
  }]),
  ['slider-not-projected', '[RANGE]', (s) => {
    s.compatUi = s.compatUi.replace('projectRange ? rangeFields(el) : null', 'null');
  }],
  ['slider-number-dropped', '[RANGE]', (s) => {
    s.coordinator = s.coordinator.replace("!slider && typeof action.value !== 'string'", "typeof action.value !== 'string'");
  }],
  ['slider-disabled-ignored', '[RANGE]', (s) => {
    s.compatUi = s.compatUi.replace("INTERACTIVE.has(kind) && isDisabled(el)", "kind !== 'slider' && INTERACTIVE.has(kind) && isDisabled(el)");
  }],
  ['recovery-without-base', '[FALLBACK]', (s) => {
    s.compatUi = s.compatUi.replace('firstTree || reorder || recovered', 'firstTree || reorder');
  }],
  ['embedded-desync', '[SYNC]', (s) => {
    s.compatUi = s.compatUi.replace('focusElement(el, win);', 'focusElement(el, win); ');
  }],
  ['label-option-pollution', '[LABEL]', (s) => {
    s.compatUi = s.compatUi.replace("const visibleLabel = associatedLabelText(el, kind, 'visual', computedStyle);",
      'const visibleLabel = clipText(el.parentElement?.textContent);');
  }],
  ['accessible-name-collapsed', '[A11Y-LABEL]', (s) => {
    s.compatUi = s.compatUi.replace(/a11yLabel = compoundHeader !== null[\s\S]*?: resolveAccessibleLabel\(docRef, el, kind, kindInfo, computedStyle\);/,
      'a11yLabel = label;');
  }],
  ['label-dedup-dropped', '[DEDUP]', (s) => {
    s.compatUi = s.compatUi.replace('if (single !== null) {\n\t\t\t\t\t\twalkElement(single, parentId, parentPath, counters, depth);\n\t\t\t\t\t\treturn;\n\t\t\t\t\t}', 'if (false) { }');
  }],
  ['checkbox-not-projected', '[CHECKBOX]', (s) => {
    s.compatUi = s.compatUi.replace("return { kind: 'switch' };\n\t\t\t}", "return { kind: 'unsupported', reason: 'checkbox' };\n\t\t\t}");
  }],
  ['radio-mismapped', '[RADIO-WIRE]', (s) => {
    s.compatUi = s.compatUi.replace('isRadio ? projectRadio(el) : projectCheckbox(el, info)',
      'projectCheckbox(el, info)');
  }],
  ['group-mismapped', '[GROUP]', (s) => {
    s.compatUi = s.compatUi.replace(
      "if (isCheckboxGrouped(el)) {\n\t\t\t\t\treturn { kind: 'unsupported', reason: 'checkbox-group' };\n\t\t\t\t}",
      '');
  }],
  ['mixed-mismapped', '[MIXED]', (s) => {
    s.compatUi = s.compatUi.replace(
      "if (el !== null && el !== undefined && el.indeterminate === true) {\n\t\t\t\t\treturn { kind: 'unsupported', reason: 'checkbox-mixed' };\n\t\t\t\t}",
      '');
    s.compatUi = s.compatUi.replace(
      "if (attrOf(el, 'aria-checked') === 'mixed') {\n\t\t\t\t\treturn { kind: 'unsupported', reason: 'checkbox-mixed' };\n\t\t\t\t}",
      '');
  }],
  ['missing-label-ignored', '[MISSING]', (s) => {
    s.compatUi = s.compatUi.replace(
      'if (effective.resolvedLabel.length === 0) {',
      'if (false) {');
  }],
  ['decorative-svg-not-skipped', '[SVG]', (s) => {
    s.compatUi = s.compatUi.replace(
      "if (projectionOn && (info.reason || '') === 'svg' && isDecorativeSvg(el, root)) return;",
      '');
  }],
  ['harmful-svg-skipped', '[SVG-HARD]', (s) => {
    s.compatUi = s.compatUi.replace(
      "if (svgHasOwnSemantics(el)) return false;",
      'if (true) return true;');
  }],
  ['nearby-label-dropped', '[POCKET]', (s) => {
    s.compatUi = s.compatUi.replaceAll('const near = nearbyLabelOf(el);\n\t\t\tif (near.length > 0) return near;', "const near = '';\n\t\t\tif (near.length > 0) return near;");
  }],
  ['change-action-dropped', '[ACTION]', (s) => {
    s.compatUi = s.compatUi.replace(
      "} else if (type === 'change' && (kind === 'switch' || kind === 'checkbox')) {",
      "} else if (false) {");
    s.compatUi = s.compatUi.replace(
      "!(type === 'change' && (kind === 'switch' || kind === 'checkbox'))",
      'true');
  }],
  ['bridge-projection-off', '[BRIDGE]', (s) => {
    s.client = s.client.replace(
      '__DSHM_COMPAT_UI_MODULE__.configureWireProjection({ checkboxAsSwitch: true });',
      '__DSHM_COMPAT_UI_MODULE__.configureWireProjection({ checkboxAsSwitch: false });');
  }],
  ['plain-status-card-regression', '[NOTICE-PLAIN]', (s) => {
    s.compatUi = s.compatUi.replace(
      "if (plainNoticeText(el, css)) {",
      'if (false) {');
    s.client = s.client.replace(
      "if (plainNoticeText(el, css)) {",
      'if (false) {');
  }],
  ['observer-drop-hidden', '[R55]', (s) => {
    for (const file of ['compatUi', 'client']) s[file] = s[file].replace("'hidden', 'open',", "'open',");
  }],
  ['observer-drop-aria-hidden', '[R55]', (s) => {
    for (const file of ['compatUi', 'client']) s[file] = s[file].replace("'aria-hidden', 'aria-invalid',", "'aria-invalid',");
  }],
  ['privacy-network-added', '[PRIVACY]', (s) => {
    s.compatUi = s.compatUi.replace('const PROTOCOL_VERSION = 1;', "const PROTOCOL_VERSION = 1;\nfetch('https://x');");
  }],
  ['protocol-checkbox-added', '[PROTOCOL]', (s) => {
    s.coordinator = s.coordinator.replace("'error', 'error'\n];", "'error', 'error',\n  'checkbox', 'switch'\n];");
  }]
];

function syncCompatEmbedInMemory(sources) {
  const begin = sources.client.indexOf(BEGIN_MARKER);
  const end = sources.client.indexOf(END_MARKER);
  if (begin < 0 || end < 0 || end <= begin) return;
  sources.client = sources.client.slice(0, begin + BEGIN_MARKER.length) + '\n' +
    sources.compatUi.trim() + '\n' + sources.client.slice(end);
}

function main() {
  const selfTest = process.argv.includes('--self-test');
  const jsOnly = process.argv.includes('--js-only');
  const sources = loadSources();
  // 并行所有权隔离：client.js 由集成方同步时，只跑 JS 边 scanner 门禁可显式在内存中嵌入 compat-ui；正常门禁仍逐字节校验。
  if (jsOnly) syncCompatEmbedInMemory(sources);
  const problems = validate(sources);
  if (!selfTest) {
    if (problems.length > 0) {
      console.error(`✗ check-compat-real-pages-r57 FAIL（${problems.length} 项）`);
      for (const p of problems) console.error('  ' + p);
      process.exit(1);
    }
    console.log('PASS check-compat-real-pages-r57' + (jsOnly ? ' --js-only' : '') +
      '（真实页形状 fixture / label-option 去污染 / 重复标题 / checkbox→switch / radio·group·mixed·缺标签安全降级 / 装饰 svg / 动作与受控更新 / e2e 协调器 / 布局与重挂 / 隐私 / outline stock hover·枚举·增量）');
    return;
  }
  if (problems.length > 0) {
    console.error('✗ 自检基线未通过：');
    for (const p of problems) console.error('  ' + p);
    process.exit(1);
  }
  let failed = 0;
  for (const [name, expectedTag, mutate] of SELF_TEST_ARMS) {
    const mutated = {};
    for (const key of Object.keys(sources)) mutated[key] = sources[key];
    mutate(mutated);
    let out;
    try { out = validate(mutated); } catch (err) {
      out = ['[RUNTIME] harness throw: ' + (err && err.message ? err.message : String(err))];
    }
    const hit = out.some((p) => p.startsWith(expectedTag));
    if (!hit) {
      failed += 1;
      console.error(`✗ 自检变异未命中 ${expectedTag}: ${name}（actual=${out.slice(0, 5).join(' | ') || 'clean'}）`);
    }
  }
  if (failed > 0) {
    console.error(`✗ self-test 失败 ${failed}/${SELF_TEST_ARMS.length}`);
    process.exit(1);
  }
  console.log(`PASS check-compat-real-pages-r57 --self-test${jsOnly ? ' --js-only' : ''}（${SELF_TEST_ARMS.length} 个变异全部命中预期失败标签）`);
}

main();
