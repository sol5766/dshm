#!/usr/bin/env node
/**
 * R51-3 门禁：Hostcore 通用 DOM 语义适配器 / 推送桥（compat-ui.js + client.js 最小接入）。
 *
 * 只读校验，不修改任何源文件、不写 build / 设备 / git。运行：
 *   node tools/check-compat-dom-adapter-r51.mjs            # 静态 + 动态夹具
 *   node tools/check-compat-dom-adapter-r51.mjs --self-test # 再跑静态判官变异红测
 *
 * 覆盖：
 * · compat-ui.js 与 client.js 内嵌块逐字节一致（单文件 __ModuleLoader__ factory 约束）。
 * · 语义树（heading/section/list/list-item/text/switch/checkbox/select/text-input/
 *   textarea/button/link/notice/loading/error）、稳定 id、diff/rev/seq。
 * · 稳态 0 次 DOM 全扫 / 0 次几何读取；MutationObserver 回调只标脏 + rAF/80ms 合并。
 * · 节点上限 / 深度 / 选项 / 树体积 / 未知节点比例 → unsupported。
 * · 事件白名单、原生 setter + InputEvent、焦点/选区/输入法组合态、禁用/陈旧/跨文档拒绝。
 * · 凭据不读取不序列化、零日志、零存储/网络/跨源访问；单对象代理复用、不重复注册。
 * · 旧 snapshot / 贡献探针 / 目录 module 字段保留；legacy 默认未启用（零观察器/零挂载）。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CLIENT_PATH = join(ROOT, 'hostcore', 'plugins', 'dshm-native-plugin-surface', 'lib', 'client.js');
const COMPAT_PATH = join(ROOT, 'hostcore', 'plugins', 'dshm-native-plugin-surface', 'lib', 'compat-ui.js');
const CLIENT = readFileSync(CLIENT_PATH, 'utf8').replace(/\r\n/g, '\n');
const COMPAT = readFileSync(COMPAT_PATH, 'utf8').replace(/\r\n/g, '\n');
const BEGIN_MARKER = '/* ==== DSHM COMPAT UI BEGIN (byte-identical to ./compat-ui.js; embedded verbatim for single-file module loader) ==== */';
const END_MARKER = '/* ==== DSHM COMPAT UI END ==== */';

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

/* -------------------------------------------------------------------------- */
/* 静态判官                                                                   */
/* -------------------------------------------------------------------------- */

function judgeStatic(compat, client) {
	const problems = [];
	const fail = (message) => problems.push(message);
	if (typeof compat !== 'string' || compat.trim().length < 500) fail('compat-ui.js 为空或过短');
	if (typeof client !== 'string' || client.trim().length < 500) fail('client.js 为空或过短');
	if (problems.length > 0) return problems;

	const embedded = extractEmbedded(client);
	if (!embedded.ok) fail('client.js 内嵌标记异常: ' + embedded.reason);
	else if (embedded.text !== compat.trim()) fail('client.js 内嵌块与 compat-ui.js 不是逐字节一致');

	const compatCode = compat;
	const clientCode = stripEmbedded(client);

	// 1) 凭据/网络/跨源/注入禁令（代码里不得出现）。
	const forbiddenCompat = [
		/\bfetch\s*\(/, /XMLHttpRequest/, /\blocalStorage\b/, /\bsessionStorage\b/,
		/\.cookie\b/, /\.contentWindow\b/, /\beval\s*\(/, /new\s+Function\s*\(/,
		/\bjavaScriptProxy\s*\(/, /registerJavaScriptProxy/, /allowUniversalAccessFromFileURLs/,
		/\.innerHTML\s*=/, /\bconsole\.(log|error|warn|info|debug)\s*\(/, /\bsetInterval\s*\(/,
		/child_process/, /\brequire\s*\(/
	];
	for (const pattern of forbiddenCompat) {
		if (pattern.test(compatCode)) fail('compat-ui.js 命中禁用模式: ' + pattern);
	}
	const forbiddenClient = [
		/\bjavaScriptProxy\s*\(/, /registerJavaScriptProxy/, /allowUniversalAccessFromFileURLs/,
		/\bjavaScriptProxy\s*:\s*\{/, /\.contentWindow\b/, /\.cookie\b/, /\blocalStorage\b/, /\bsessionStorage\b/
	];
	for (const pattern of forbiddenClient) {
		if (pattern.test(clientCode)) fail('client.js 命中禁用模式: ' + pattern);
	}

	// 2) 极限常量。
	for (const token of ['maxNodes: 256', 'maxDepth: 24', 'maxOptions: 64', 'maxText: 2048', 'maxTreeBytes: 65536', 'coalesceMs: 80']) {
		if (!compatCode.includes(token)) fail('compat-ui.js 缺少限制常量: ' + token);
	}

	// 3) MutationObserver 回调只标脏 + 调度，不做 DOM 读取/扫描/序列化；仅过滤无关属性变更。
	const cbMatch = /function onMutation\(([^)]*)\) \{([\s\S]*?)\n\t\t\}/.exec(compatCode);
	if (cbMatch === null) fail('找不到 onMutation 回调');
	else {
		const params = cbMatch[1].trim();
		const body = cbMatch[2];
		if (params !== 'records') fail('onMutation 必须接收 records 参数');
		if (!body.includes('state.dirty = true;') || !body.includes('scheduleFlush();')) fail('onMutation 必须只标脏并 scheduleFlush');
		for (const token of ["record.type === 'attributes'", 'record.attributeName', 'NATIVE_ICON_OBSERVED_ATTRIBUTES.includes(record.attributeName)']) {
			if (!body.includes(token)) fail('onMutation 必须按 mutation record 过滤无关属性: ' + token);
		}
		for (const bad of ['querySelector', 'getAttribute', 'extractTree', 'applyScan', 'JSON.stringify', 'getBoundingClientRect', 'childNodes']) {
			if (body.includes(bad)) fail('onMutation 回调内出现 DOM/扫描调用: ' + bad);
		}
	}

	// 4) 观察器只挂受控根；root 属性过滤显式且排除 style，nativeLayout 才追加原生图标属性。
	if (!/state\.observer\.observe\(root,\s*\{/.test(compatCode)) fail('观察器未绑定受控根 root');
	if (/\.observe\([^)]*\bbody\b/.test(compatCode)) fail('禁止观察 document.body');
	const rootObserveMatch = /state\.observer\.observe\(root,\s*\{([\s\S]*?)\}\);/.exec(compatCode);
	if (rootObserveMatch === null) fail('找不到 root 观察器配置');
	else {
		const options = rootObserveMatch[1];
		if (!/attributeFilter:/.test(options)) fail('观察器必须使用显式 attributeFilter');
		if (!options.includes('OBSERVED_ATTRIBUTES.slice()')) fail('root 观察器原分支必须使用 OBSERVED_ATTRIBUTES.slice()');
		if (!options.includes('OBSERVED_ATTRIBUTES.concat(NATIVE_ICON_OBSERVED_ATTRIBUTES)')) fail('root 观察器 nativeLayout 分支必须在原属性上 concat NATIVE_ICON_OBSERVED_ATTRIBUTES');
	}
	if (!compatCode.includes('const NATIVE_ICON_OBSERVED_ATTRIBUTES = Object.freeze([')) fail('缺少 NATIVE_ICON_OBSERVED_ATTRIBUTES 显式过滤');
	const filterMatch = /const OBSERVED_ATTRIBUTES = Object\.freeze\(\[([\s\S]*?)\]\);/.exec(compatCode);
	if (filterMatch === null) fail('缺少 OBSERVED_ATTRIBUTES');
	else if (/['"]style['"]/.test(filterMatch[1]) || /['"]class['"]/.test(filterMatch[1])) fail('OBSERVED_ATTRIBUTES 不应包含 style/class（动画噪声）');

	// 5) rAF / 80ms 合并。
	if (!compatCode.includes('LIMITS.coalesceMs')) fail('缺少 80ms 兜底合并');
	if (!compatCode.includes('raf(')) fail('缺少 rAF 合并');
	if (!/function scheduleFlush\(\)[\s\S]*?state\.rafId/.test(compatCode)) fail('scheduleFlush 未使用 rAF 去重');

	// 6) 受控输入：原生 setter + InputEvent + 焦点/选区/IME 保护。
	if (!compatCode.includes("Object.getOwnPropertyDescriptor(proto, 'value')")) fail('缺少原生 prototype value setter');
	if (!compatCode.includes("eventCtor('InputEvent', null)")) fail('缺少 InputEvent 构造');
	if (!compatCode.includes("preventScroll: true")) fail('focus 必须 preventScroll');
	if (!compatCode.includes('composing')) fail('缺少输入法组合态处理');
	if (!compatCode.includes('selectionStart')) fail('缺少选区保护');
	if (!compatCode.includes('if (secret) node.secret = true;')) fail('缺少凭据字段 secret 处理');
	if (!compatCode.includes('else if (typeof el.value === \'string\')')) fail('secret 分支后必须才读取 value');
	const secretIdx = compatCode.indexOf('if (secret) node.secret = true;');
	const valueIdx = compatCode.indexOf("else if (typeof el.value === 'string')");
	if (secretIdx < 0 || valueIdx < 0 || valueIdx < secretIdx) fail('secret 判断必须先于 value 读取');

	// 7) 事件白名单 / 同源 top-frame。
	for (const action of ["'click'", "'toggle'", "'select'", "'input'", "'change'", "'focus'", "'blur'"]) {
		if (!compatCode.includes(action)) fail('ACTION_TYPES 缺少: ' + action);
	}
	if (!compatCode.includes('win.top !== win')) fail('缺少 top-frame 校验');
	if (!compatCode.includes('origin-mismatch')) fail('缺少 expectedOrigin 同源校验');
	if (!compatCode.includes('el.ownerDocument') || !compatCode.includes('state.root.contains(el)')) fail('缺少元素同文档/受控根容器校验');
	if (!compatCode.includes('function topFrameError()')) fail('缺少 topFrameError');

	// 8) 推送复用单一代理对象（不注册、不新增窗口全局）。
	if (!compatCode.includes('PROXY_GLOBAL = \'__DSHM_NATIVE_PLUGIN_INPUT_OVERLAY__\'')) fail('推送代理默认对象名不符');
	if (!compatCode.includes('typeof value.compatPush === \'function\'')) fail('推送必须调用既有对象上的 compatPush');
	if (/\.__DSHM_NATIVE_PLUGIN_COMPAT__\s*=/.test(compatCode)) fail('禁止新建窗口代理对象');

	// 9) client.js 最小接入面。
	for (const token of [
		'compatSubscribe(options) {', 'compatUnsubscribe() {', 'compatTree(sinceRev) {', 'compatAction(action, editTicket) {', 'compatState() {',
		'const compat = compatSnapshotMeta();', 'if (compat !== null) result.compat = compat;',
		'__DSHM_COMPAT_UI_MODULE__.createCompatUi()', 'disposeCompatUi();'
	]) {
		if (!clientCode.includes(token)) fail('client.js 缺少接入点: ' + token);
	}
	if (!clientCode.includes('module: moduleId')) fail('readCatalog 必须保留 module 字段');
	if (!clientCode.includes('sections: state.catalog.map((row) => ({ id: row.id, label: row.label, module: row.module, before: row.before }))')) {
		fail('snapshot sections 映射必须保留 module 字段');
	}
	if (!clientCode.includes('left[index].module !== right[index].module')) fail('sameCatalog 必须比较 module');
	for (const token of [
		'readSidebarSlotHits(ctx)', 'readSidebarPanelSlots(ctx)', 'readForgeReviewHit(ctx)', 'domainRegistrySnapshot(ctx)'
	]) {
		if (!clientCode.includes(token)) fail('旧 snapshot / 贡献探针缺失: ' + token);
	}
	// snapshot 字段不得无条件携带 compat（legacy 默认不启用）。
	if (/sections: state\.catalog\.map\([^\n]*compat/.test(clientCode)) fail('sections 映射不得混入 compat');
	if (!/const compat = compatSnapshotMeta\(\);\s*\n\s*if \(compat !== null\) result\.compat = compat;/.test(clientCode)) {
		fail('compat 必须仅在已显式启用后追加到 snapshot');
	}
	// createCompatUi 在 client 区域只能出现一次（惰性创建），且 compatTree/compatAction/compatState 不得创建实例。
	const createCalls = (clientCode.match(/createCompatUi\s*\(/g) || []).length;
	if (createCalls !== 1) fail('client.js 只允许 compatController 内一次惰性 createCompatUi 调用，实际 ' + createCalls);
	if (!/compatTree\(sinceRev\) \{\s*\n\s*if \(compatUi === null\) return/.test(clientCode)) fail('compatTree 不得在未启用时创建适配器');
	if (!/compatAction\(action, editTicket\) \{\s*\n\s*if \(compatUi === null\) return/.test(clientCode)) fail('compatAction 不得在未启用时创建适配器');
	// compatAction 第二参（editTicket）：仅安全正整数票据才双参转发；无票据/非法票据保持单参 dispatch(action) 不变。
	const compatActionMatch = /compatAction\(action, editTicket\) \{\s*\n\s*if \(compatUi === null\) return[^\n]*\n\s*if \(Number\.isSafeInteger\(editTicket\) && editTicket > 0\) return compatUi\.dispatch\(action, editTicket\);\s*\n\s*return compatUi\.dispatch\(action\);\s*\n\s*\},/.exec(clientCode);
	if (compatActionMatch === null) {
		fail('compatAction 必须仅在 Number.isSafeInteger(editTicket) && editTicket > 0 时双参转发 compatUi.dispatch(action, editTicket)，否则保持单参 compatUi.dispatch(action)');
	}
	if (!/return compatUi\.dispatch\(action, editTicket\);/.test(clientCode)) fail('compatAction 缺少第二参（editTicket）转发');
	if (!/return compatUi\.dispatch\(action\);/.test(clientCode)) fail('compatAction 缺少无票据时的单参 compatUi.dispatch(action)');
	if (!/if \(Number\.isSafeInteger\(editTicket\) && editTicket > 0\)/.test(clientCode)) fail('compatAction 票据校验必须精确为 Number.isSafeInteger(editTicket) && editTicket > 0');
	if (!/compatState\(\) \{\s*\n\s*if \(compatUi === null\) return/.test(clientCode)) fail('compatState 不得在未启用时创建适配器');

	return problems;
}

/* -------------------------------------------------------------------------- */
/* 轻量假 DOM（可计数、可调度 rAF/80ms、可记录事件）                           */
/* -------------------------------------------------------------------------- */

function createFakeEnv() {
	const counters = {
		attributes: 0, children: 0, text: 0, rect: 0, computed: 0, queries: 0,
		passwordValueReads: 0, valueReads: 0, focus: 0, blur: 0, clicks: 0,
		selectionRestores: 0, consoleLogs: 0, storageReads: 0, cookieReads: 0, observerCallbacks: 0
	};
	const events = [];
	const observers = [];
	const rafQueue = new Map();
	const timerQueue = new Map();
	const timeoutDelays = [];
	const pushedRaw = [];
	const pushed = [];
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
			this.data = init.data === undefined ? null : init.data;
			this.inputType = init.inputType === undefined ? '' : init.inputType;
		}
		preventDefault() { if (this.cancelable) this.defaultPrevented = true; }
		stopPropagation() {}
	}
	class FakeInputEvent extends FakeEvent {}
	class FakeMouseEvent extends FakeEvent {}
	class FakePointerEvent extends FakeEvent {}

	function FakeHTMLInputElement() {}
	Object.defineProperty(FakeHTMLInputElement.prototype, 'value', {
		configurable: true,
		get() { return this._value; },
		set(value) { this._nativeValueSets = (this._nativeValueSets || 0) + 1; this._value = String(value); }
	});
	function FakeHTMLTextAreaElement() {}
	Object.defineProperty(FakeHTMLTextAreaElement.prototype, 'value', {
		configurable: true,
		get() { return this._value; },
		set(value) { this._nativeValueSets = (this._nativeValueSets || 0) + 1; this._value = String(value); }
	});
	function FakeHTMLSelectElement() {}
	Object.defineProperty(FakeHTMLSelectElement.prototype, 'value', {
		configurable: true,
		get() { return this._value === undefined ? '' : this._value; },
		set(value) {
			this._nativeValueSets = (this._nativeValueSets || 0) + 1;
			this._value = String(value);
			const options = this._optionArray();
			for (const option of options) {
				option.selected = option._stringValue() === this._value;
			}
		}
	});
	class FakeMutationObserver {
		constructor(callback) {
			this.callback = callback;
			this.target = null;
			this.options = null;
			this.active = false;
			observers.push(this);
		}
		observe(target, options) {
			this.target = target;
			this.options = options;
			this.active = true;
		}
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
			this.dataset = {};
			this._value = '';
			this._checked = false;
			this._ownValueSets = 0;
			this._nativeValueSets = 0;
			this.selectionStart = 0;
			this.selectionEnd = 0;
			this._listeners = new Map();
			const self = this;
			Object.defineProperty(this, 'children', {
				configurable: true,
				get() {
					counters.children += 1;
					return self.childNodes.filter((node) => node.nodeType === 1);
				}
			});
			Object.defineProperty(this, 'textContent', {
				configurable: true,
				get() {
					counters.text += 1;
					return self._textContent();
				},
				set(value) {
					self.childNodes = [{ nodeType: 3, nodeValue: String(value), parentNode: self }];
				}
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
			Object.defineProperty(this, 'required', {
				configurable: true,
				get() { return self.attrs.has('required'); },
				set(value) { if (value) self.attrs.set('required', ''); else self.attrs.delete('required'); }
			});
			const tagUpper = this.tagName;
			if (tagUpper === 'INPUT') {
				Object.defineProperty(this, 'checked', {
					configurable: true,
					get() { return self._checked; },
					set(value) { self._checked = value === true; }
				});
				Object.defineProperty(this, 'value', {
					configurable: true,
					enumerable: true,
					get() {
						if ((self.attrs.get('type') || '').toLowerCase() === 'password' || self._secretGetter) {
							counters.passwordValueReads += 1;
							throw new Error('password value must not be read');
						}
						counters.valueReads += 1;
						return self._value;
					},
					set(value) { self._ownValueSets += 1; self._value = String(value); }
				});
			}
			if (tagUpper === 'TEXTAREA') {
				Object.defineProperty(this, 'value', {
					configurable: true,
					enumerable: true,
					get() { return self._value; },
					set(value) { self._ownValueSets += 1; self._value = String(value); }
				});
			}
			if (tagUpper === 'OPTION') {
				this.selected = false;
			}
			if (tagUpper === 'SELECT') {
				this._value = '';
				Object.defineProperty(this, 'value', {
					configurable: true,
					enumerable: true,
					get() { return self._value; },
					set(value) { self._ownValueSets += 1; self._value = String(value); }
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
		getAttribute(name) {
			counters.attributes += 1;
			return this.attrs.has(name) ? this.attrs.get(name) : null;
		}
		setAttribute(name, value) {
			this.attrs.set(name, String(value));
			if (name === 'checked') this._checked = true;
		}
		removeAttribute(name) { this.attrs.delete(name); }
		hasAttribute(name) { return this.attrs.has(name); }
		appendChild(child) {
			if (child === null || child === undefined) return child;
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
			if (index >= 0) this.childNodes.splice(index, 1);
			if (child && child.nodeType === 1) {
				child.parentElement = null;
				child.parentNode = null;
				child.isConnected = false;
			}
			return child;
		}
		remove() { if (this.parentNode) this.parentNode.removeChild(this); }
		contains(node) {
			let current = node;
			while (current !== null && current !== undefined) {
				if (current === this) return true;
				current = current.parentElement;
			}
			return false;
		}
		getBoundingClientRect() {
			counters.rect += 1;
			return this._rect || { x: 0, y: 0, width: 120, height: 24 };
		}
		focus() { counters.focus += 1; document.activeElement = this; }
		blur() { counters.blur += 1; if (document.activeElement === this) document.activeElement = null; }
		setSelectionRange(start, end) {
			counters.selectionRestores += 1;
			this.selectionStart = start;
			this.selectionEnd = end;
		}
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
			let current = this;
			events.push({
				type: event.type,
				target: this,
				targetTag: this.tagName,
				bubbles: event.bubbles === true,
				isInputEvent: event instanceof FakeInputEvent,
				inputType: event.inputType || '',
				data: event.data === undefined ? null : event.data,
				cancelable: event.cancelable === true
			});
			while (current !== null && current !== undefined) {
				const list = current._listeners ? current._listeners.get(event.type) : null;
				if (list) for (const listener of list.slice()) listener.call(current, event);
				if (event.bubbles !== true) break;
				current = current.parentElement;
			}
			return !event.defaultPrevented;
		}
		click() {
			counters.clicks += 1;
			const tag = this.tagName;
			if (tag === 'INPUT' && (this.getAttribute('type') || '').toLowerCase() === 'checkbox') {
				this._checked = !this._checked;
				this.dispatchEvent(new FakeInputEvent('input', { bubbles: true }));
				this.dispatchEvent(new FakeEvent('change', { bubbles: true }));
				this.dispatchEvent(new FakeMouseEvent('click', { bubbles: true, cancelable: true }));
				return;
			}
			this.dispatchEvent(new FakeMouseEvent('click', { bubbles: true, cancelable: true }));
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
			if (this.tagName === 'OPTION') {
				return this.attrs.has('value') ? this.attrs.get('value') : this._value;
			}
			return this._value;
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
			return options.length > 0 && this._value === '' ? 0 : -1;
		}
	});

	const document = {
		documentElement: null,
		body: null,
		head: null,
		activeElement: null,
		defaultView: null,
		querySelector(selector) {
			counters.queries += 1;
			if (selector === '[data-dshm-native-surface-root]') return rootRef;
			return null;
		},
		querySelectorAll() {
			counters.queries += 1;
			return [];
		},
		getElementById(id) {
			const stack = [document.documentElement];
			while (stack.length > 0) {
				const node = stack.pop();
				if (!node || node.nodeType !== 1) continue;
				if (node.attrs.has('id') && node.attrs.get('id') === id) return node;
				for (const child of node.childNodes) if (child.nodeType === 1) stack.push(child);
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
		timeoutDelays.push(ms);
		timerQueue.set(id, { callback, ms });
		return id;
	}
	function clearTimeoutFn(id) { timerQueue.delete(id); }
	function getComputedStyle(el) {
		counters.computed += 1;
		return {
			display: el && el.style && el.style.display ? el.style.display : 'block',
			visibility: el && el.style && el.style.visibility ? el.style.visibility : 'visible'
		};
	}

	const win = {
		document,
		location: { origin: 'https://settings.example' },
		top: null,
		frameElement: null,
		Event: FakeEvent,
		InputEvent: FakeInputEvent,
		MouseEvent: FakeMouseEvent,
		PointerEvent: FakePointerEvent,
		HTMLInputElement: FakeHTMLInputElement,
		HTMLTextAreaElement: FakeHTMLTextAreaElement,
		HTMLSelectElement: FakeHTMLSelectElement,
		MutationObserver: FakeMutationObserver,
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

	const env = {
		win,
		document,
		counters,
		events,
		observers,
		timeoutDelays,
		pushed,
		pushedRaw,
		rafQueue,
		timerQueue,
		getPending() { return rafQueue.size + timerQueue.size; },
		getActiveObservers() { return observers.filter((observer) => observer.active); },
		getObserverCount() { return observers.length; },
		runRaf() {
			const callbacks = [...rafQueue.values()];
			rafQueue.clear();
			for (const callback of callbacks) callback(0);
		},
		runTimers() {
			const pending = [...timerQueue.values()];
			timerQueue.clear();
			for (const item of pending) item.callback();
		},
		triggerMutations(target) {
			counters.observerCallbacks += 1;
			for (const observer of observers.slice()) {
				if (!observer.active) continue;
				if (target === undefined || observer.target === target
					|| (observer.target && typeof observer.target.contains === 'function' && observer.target.contains(target))) {
					try { observer.callback([], observer); } catch (error) { throw error; }
				}
			}
		},
		el(tag, attrs = {}, children = [], options = {}) {
			const el = document.createElement(tag);
			for (const [key, value] of Object.entries(attrs)) {
				if (value === false || value === undefined || value === null) continue;
				el.attrs.set(key, value === true ? '' : String(value));
			}
			if (options.value !== undefined) el._value = String(options.value);
			else if (el.tagName === 'INPUT' && el.attrs.has('value')) el._value = String(el.attrs.get('value'));
			if (el.tagName === 'INPUT' && (el.attrs.get('type') || '').toLowerCase() === 'password') el._secretGetter = true;
			if (options.checked === true || el.attrs.has('checked')) el._checked = true;
			if (el.tagName === 'OPTION' && el.attrs.has('selected')) el.selected = true;
			if (options.rect) el._rect = options.rect;
			if (options.style) Object.assign(el.style, options.style);
			if (options.connected === false) el.isConnected = false;
			for (const child of children) {
				if (typeof child === 'string') {
					el.childNodes.push({ nodeType: 3, nodeValue: child, parentNode: el });
				} else if (child !== null && child !== undefined) {
					el.appendChild(child);
					child.isConnected = options.connected !== false;
				}
			}
			if (tag === 'select') {
				const opts = el._optionArray();
				const selected = opts.find((option) => option.selected) || opts[0];
				el._value = selected ? selected._stringValue() : '';
			}
			return el;
		},
		setRoot(root) {
			if (root.attrs.has('data-dshm-native-surface-root') === false) root.attrs.set('data-dshm-native-surface-root', '');
			document.body.appendChild(root);
			rootRef = root;
			return root;
		},
		detach(el) {
			if (el === rootRef) rootRef = null;
			if (el.parentNode) el.parentNode.removeChild(el);
			el.isConnected = false;
			return el;
		},
		resetCounters() {
			for (const key of Object.keys(counters)) counters[key] = 0;
		},
		installAccessTraps() {
			Object.defineProperty(win, 'localStorage', { configurable: true, get() { counters.storageReads += 1; throw new Error('storage forbidden'); } });
			Object.defineProperty(win, 'sessionStorage', { configurable: true, get() { counters.storageReads += 1; throw new Error('storage forbidden'); } });
			Object.defineProperty(document, 'cookie', { configurable: true, get() { counters.cookieReads += 1; throw new Error('cookie forbidden'); }, set() { counters.cookieReads += 1; throw new Error('cookie forbidden'); } });
		},
		makeUi(moduleApi, overrides = {}) {
			return moduleApi.createCompatUi({
				window: win,
				checkboxAsSwitch: overrides.checkboxAsSwitch,
				document,
				location: win.location,
				MutationObserver: overrides.MutationObserver !== undefined ? overrides.MutationObserver : FakeMutationObserver,
				requestAnimationFrame: overrides.requestAnimationFrame !== undefined ? overrides.requestAnimationFrame : raf,
				cancelAnimationFrame: overrides.cancelAnimationFrame !== undefined ? overrides.cancelAnimationFrame : cancelRaf,
				setTimeout: overrides.setTimeout !== undefined ? overrides.setTimeout : setTimeoutFn,
				clearTimeout: overrides.clearTimeout !== undefined ? overrides.clearTimeout : clearTimeoutFn,
				getComputedStyle: overrides.getComputedStyle !== undefined ? overrides.getComputedStyle : getComputedStyle
			});
		}
	};
	env.FakeMutationObserver = FakeMutationObserver;
	env.FakeEvent = FakeEvent;
	return env;
}

function loadCompatModule() {
	const context = vm.createContext({});
	const api = vm.runInContext(COMPAT + '\n;__DSHM_COMPAT_UI_MODULE__', context, { timeout: 3000 });
	assert.equal(api.version, 1);
	assert.equal(typeof api.createCompatUi, 'function');
	return api;
}

function nodeBy(nodes, predicate) {
	return nodes.find(predicate);
}

function findByLabel(nodes, label) {
	return nodes.find((node) => node.label === label);
}

/* -------------------------------------------------------------------------- */
/* 动态夹具                                                                   */
/* -------------------------------------------------------------------------- */

function buildRichFixture(env) {
	const heading = env.el('h2', {}, ['Account']);
	const intro = env.el('p', {}, ['Manage account']);
	const labelWrap = env.el('label', {}, [env.el('span', {}, ['Accept terms']), env.el('input', { type: 'checkbox', name: 'accept' }, [], { checked: true })]);
	const toggle = env.el('input', { type: 'checkbox', role: 'switch', name: 'notify', 'aria-label': 'Notifications' }, [], { checked: true });
	const section = env.el('section', { 'aria-label': 'Preferences' }, [labelWrap, toggle]);
	const select = env.el('select', { name: 'theme', 'aria-label': 'Theme' }, [
		env.el('option', { value: 'light' }, ['Light']),
		env.el('option', { value: 'dark', selected: true }, ['Dark']),
		env.el('option', { value: 'auto', disabled: true }, ['Auto'])
	]);
	const username = env.el('input', { type: 'text', name: 'username', 'aria-label': 'Username', placeholder: 'Name' }, [], { value: 'alice' });
	const password = env.el('input', { type: 'password', name: 'pw', autocomplete: 'current-password', 'aria-label': 'Password' }, [], { value: 's3cret-pw' });
	const bio = env.el('textarea', { name: 'bio', 'aria-label': 'Bio' }, [], { value: 'hello' });
	const save = env.el('button', { type: 'button' }, ['Save']);
	const link = env.el('a', { href: 'https://example.com/docs?token=abc' }, ['Docs']);
	const notice = env.el('div', { role: 'status' }, ['Saved']);
	const loading = env.el('div', { 'aria-busy': 'true' }, ['Loading']);
	const error = env.el('div', { role: 'alert' }, ['Failed']);
	const list = env.el('ul', {}, [
		env.el('li', {}, ['One']),
		env.el('li', {}, [env.el('button', {}, ['Two'])])
	]);
	const hiddenAria = env.el('p', { 'aria-hidden': 'true' }, ['Hidden']);
	const hiddenStyle = env.el('p', {}, ['Gone'], { style: { display: 'none' } });
	const hiddenAttr = env.el('p', { hidden: true }, ['HiddenAttr']);
	const root = env.el('div', {}, [
		heading, intro, section, select, username, password, bio, save, link,
		notice, loading, error, list, hiddenAria, hiddenStyle, hiddenAttr
	]);
	env.setRoot(root);
	return { root, heading, intro, section, toggle, select, username, password, bio, save, link, notice, loading, error, list, hiddenAria, hiddenStyle, hiddenAttr };
}

function buildDiffFixture(env) {
	const intro = env.el('span', {}, ['Hello']);
	const save = env.el('button', { id: 'save' }, ['Save']);
	const flag = env.el('input', { type: 'checkbox', name: 'flag', 'aria-label': 'Flag' }, []);
	const root = env.el('div', {}, [intro, save, flag]);
	env.setRoot(root);
	return { root, intro, save, flag };
}

function testSemanticTree(api) {
	const env = createFakeEnv();
	const els = buildRichFixture(env);
	const ui = env.makeUi(api);
	const meta = ui.subscribe({ surfaceId: 'settings:qa', generation: 3 });
	assert.equal(meta.status, 'ready');
	assert.equal(meta.enabled, true);
	assert.equal(meta.generation, 3);
	assert.equal(env.pushed.length, 1);
	const message = env.pushed[0];
	assert.equal(message.v, 1);
	assert.equal(message.type, 'tree');
	assert.equal(message.surfaceId, 'settings:qa');
	assert.equal(message.generation, 3);
	assert.equal(message.rev, 1);
	assert.equal(message.seq, 1);
	assert.equal(message.status, 'ready');
	const nodes = message.nodes;
	assert.ok(Array.isArray(nodes) && nodes.length >= 19);
	const ids = new Set(nodes.map((node) => node.id));
	assert.equal(ids.size, nodes.length, '节点 id 必须唯一');
	for (const node of nodes) {
		assert.match(node.id, /^n-[a-z0-9]+(-[a-z0-9]+)?$/);
		assert.equal(typeof node.kind, 'string');
		assert.equal(typeof node.parentId, 'string');
		for (const value of Object.values(node)) assert.notEqual(value, undefined);
		assert.equal('bounds' in node, false, '默认不得输出 bounds');
		assert.equal('layout' in node, false, '默认不得输出 layout');
	}
	const heading = nodeBy(nodes, (node) => node.kind === 'heading');
	assert.equal(heading.text, 'Account');
	assert.equal(heading.level, 2);
	const section = nodeBy(nodes, (node) => node.kind === 'section');
	assert.equal(section.label, 'Preferences');
	const sw = findByLabel(nodes, 'Notifications');
	assert.equal(sw.kind, 'switch');
	assert.equal(sw.checked, true);
	assert.equal(sw.disabled, false);
	const accept = findByLabel(nodes, 'Accept terms');
	assert.equal(accept.kind, 'checkbox');
	assert.equal(accept.checked, true);
	assert.equal(accept.parentId, section.id);
	assert.equal(sw.parentId, section.id);
	const select = findByLabel(nodes, 'Theme');
	assert.equal(select.kind, 'select');
	assert.deepEqual(select.options.map((option) => option.value), ['light', 'dark', 'auto']);
	assert.equal(select.options[1].selected, true);
	assert.equal(select.options[2].disabled, true);
	assert.equal(select.value, 'dark');
	assert.equal(select.selected, 'dark');
	const username = findByLabel(nodes, 'Username');
	assert.equal(username.kind, 'text-input');
	assert.equal(username.value, 'alice');
	assert.equal(username.placeholder, 'Name');
	const password = findByLabel(nodes, 'Password');
	assert.equal(password.kind, 'text-input');
	assert.equal(password.secret, true);
	assert.equal('value' in password, false, '凭据节点不得携带 value 字段');
	const bio = findByLabel(nodes, 'Bio');
	assert.equal(bio.kind, 'textarea');
	assert.equal(bio.value, 'hello');
	const save = findByLabel(nodes, 'Save');
	assert.equal(save.kind, 'button');
	assert.equal(save.disabled, false);
	const link = findByLabel(nodes, 'Docs');
	assert.equal(link.kind, 'link');
	assert.equal(link.hrefKind, 'external');
	assert.equal('href' in link, false);
	const notice = nodeBy(nodes, (node) => node.kind === 'notice');
	assert.equal(notice.text, 'Saved');
	const loading = nodeBy(nodes, (node) => node.kind === 'loading');
	assert.equal(loading.text, 'Loading');
	const error = nodeBy(nodes, (node) => node.kind === 'error');
	assert.equal(error.text, 'Failed');
	const list = nodeBy(nodes, (node) => node.kind === 'list');
	const items = nodes.filter((node) => node.kind === 'list-item');
	assert.equal(items.length, 2);
	assert.equal(items[0].parentId, list.id);
	assert.equal(items[0].text, 'One');
	const two = findByLabel(nodes, 'Two');
	assert.equal(two.kind, 'button');
	assert.equal(two.parentId, items[1].id);
	for (const hidden of ['Hidden', 'Gone', 'HiddenAttr']) {
		assert.equal(nodes.some((node) => node.text === hidden || node.label === hidden), false, '隐藏节点必须跳过: ' + hidden);
	}
	const raw = env.pushedRaw.join('\n');
	assert.equal(raw.includes('s3cret-pw'), false, '凭据值不得进入推送');
	assert.equal(raw.includes('token=abc'), false, '链接查询串不得进入推送');
	assert.equal(raw.includes('https://example.com'), false, '链接原始 href 不得进入推送');
	assert.equal(env.counters.passwordValueReads, 0, '密码输入框 value 不得被读取');
	assert.equal(env.counters.rect, 0, '默认扫描不得读几何');
	assert.equal(env.counters.consoleLogs, 0);

	// 稳定 id：相同 DOM 结构在另一环境复现必须逐节点一致。
	const env2 = createFakeEnv();
	buildRichFixture(env2);
	const ui2 = env2.makeUi(api);
	ui2.subscribe({ surfaceId: 'settings:qa', generation: 3 });
	const nodes2 = env2.pushed[0].nodes;
	assert.deepEqual(nodes2.map((node) => node.id), nodes.map((node) => node.id), '稳定 id 必须可复现');
	assert.deepEqual(nodes2.map((node) => node.kind), nodes.map((node) => node.kind));
	return env;
}

function testDiffRevAndCoalesce(api) {
	const env = createFakeEnv();
	const els = buildDiffFixture(env);
	const ui = env.makeUi(api);
	const meta = ui.subscribe({ surfaceId: 'settings:diff', generation: 1 });
	assert.equal(meta.status, 'ready');
	const first = env.pushed[0].nodes;
	const firstIds = new Map(first.map((node) => [node.kind + ':' + (node.label || node.text || ''), node.id]));
	const saveId = findByLabel(first, 'Save').id;
	const introId = first.find((node) => node.text === 'Hello').id;

	// 局部标脏：修改 DOM 后触发 observer 回调，回调自身不得读 DOM。
	els.save.textContent = 'Save now';
	env.detach(els.intro);
	const more = env.el('button', { id: 'more' }, ['More']);
	els.root.appendChild(more);
	els.flag._checked = true;
	env.resetCounters();
	env.triggerMutations(els.root);
	assert.equal(env.counters.attributes, 0, 'observer 回调不得读属性');
	assert.equal(env.counters.children, 0, 'observer 回调不得遍历子节点');
	assert.equal(env.counters.queries, 0, 'observer 回调不得查询 DOM');
	assert.equal(env.rafQueue.size, 1, 'rAF 合并一次');
	assert.equal(env.timerQueue.size, 1, '80ms 兜底只挂一个');
	assert.ok(env.timeoutDelays.includes(80));
	env.runRaf();
	assert.equal(env.getPending(), 0, 'rAF 触发后应撤销 80ms 兜底');
	assert.equal(env.pushed.length, 2);
	const patch = env.pushed[1];
	assert.equal(patch.type, 'patch');
	assert.equal(patch.rev, 2);
	assert.equal(patch.seq, 2);
	assert.equal(patch.status, 'ready');
	assert.ok(patch.removedIds.includes(introId), '移除节点应进入 removedIds');
	assert.ok(patch.upserts.some((node) => node.id === saveId && node.label === 'Save now'), '既有显式 id 在兄弟增删后保持稳定');
	const moreNode = patch.upserts.find((node) => node.label === 'More');
	assert.ok(moreNode && moreNode.id !== saveId);
	const flagNode = patch.upserts.find((node) => node.label === 'Flag');
	assert.equal(flagNode.checked, true);
	assert.equal(patch.upserts.some((node) => node.kind === 'checkbox' && node.id === firstIds.get('checkbox:Flag')), true);
	assert.equal(patch.upserts.some((node) => node.text === 'Two'), false);

	// 无变更：即使 observer 触发，也不推送、不递增 seq/rev。
	const seqBefore = env.pushed[1].seq;
	env.triggerMutations(els.root);
	env.runRaf();
	assert.equal(env.pushed.length, 2);
	assert.equal(env.pushed[1].seq, seqBefore);
	assert.equal(ui.meta().rev, 2);

	// 连续 5 次变更合并为一次推送。
	for (let i = 0; i < 5; i += 1) env.triggerMutations(els.root);
	assert.equal(env.rafQueue.size, 1);
	assert.equal(env.timerQueue.size, 1);
	more.textContent = 'More!';
	env.runRaf();
	assert.equal(env.pushed.length, 3);
	assert.equal(env.pushed[2].rev, 3);
	assert.equal(env.pushed[2].seq, 3);
	assert.equal(env.pushed[2].upserts.some((node) => node.label === 'More!'), true);

	// 同 surface/generation 重复订阅：不重复注册观察器、树未变不重推。
	const seqBeforeResub = ui.meta().seq;
	ui.subscribe({ surfaceId: 'settings:diff', generation: 1 });
	assert.equal(env.getActiveObservers().length, 1, '只保留一个活动观察器');
	assert.equal(ui.meta().seq, seqBeforeResub, '树未变时重复订阅不得重复推送');
	ui.unsubscribe();
	assert.equal(env.getActiveObservers().length, 0);
	assert.equal(env.getPending(), 0);
	assert.equal(ui.meta().enabled, false);

	// 无 rAF 时回退 80ms 定时器。
	const envNoRaf = createFakeEnv();
	const elsNoRaf = buildDiffFixture(envNoRaf);
	const uiNoRaf = envNoRaf.makeUi(api, { requestAnimationFrame: null, cancelAnimationFrame: null });
	assert.equal(uiNoRaf.subscribe({ surfaceId: 'settings:no-raf', generation: 1 }).status, 'ready');
	elsNoRaf.save.textContent = 'Timed';
	envNoRaf.triggerMutations(elsNoRaf.root);
	assert.equal(envNoRaf.timerQueue.size, 1);
	assert.equal(envNoRaf.timeoutDelays.filter((ms) => ms === 80).length, 1);
	envNoRaf.runTimers();
	assert.equal(envNoRaf.pushed.length, 2);
	assert.equal(envNoRaf.pushed[1].type, 'patch');
}

function testSteadyStateZeroScan(api) {
	const env = createFakeEnv();
	buildRichFixture(env);
	const ui = env.makeUi(api);
	const meta = ui.subscribe({ surfaceId: 'settings:ss', generation: 1 });
	assert.equal(meta.status, 'ready');
	assert.equal(env.counters.rect, 0);
	const rev = ui.meta().rev;
	env.resetCounters();
	const same = ui.getTree(rev);
	assert.equal(same.same, true);
	assert.equal(same.rev, rev);
	for (const key of ['attributes', 'children', 'text', 'rect', 'computed', 'queries']) {
		assert.equal(env.counters[key], 0, '稳态 getTree(sinceRev) 不得访问 DOM: ' + key);
	}
	assert.equal(env.getPending(), 0, '稳态不得挂定时器');
	env.runRaf();
	env.runTimers();
	for (const key of ['attributes', 'children', 'text', 'rect', 'computed', 'queries']) {
		assert.equal(env.counters[key], 0, '无变更空转不得扫描: ' + key);
	}

	// 几何仅按需：includeBounds/includeLayout 显式开启才读取。
	const env2 = createFakeEnv();
	buildDiffFixture(env2);
	const ui2 = env2.makeUi(api);
	const meta2 = ui2.subscribe({ surfaceId: 'settings:bounds', generation: 1, includeBounds: true, includeLayout: true });
	assert.equal(meta2.status, 'ready');
	assert.ok(env2.counters.rect > 0, '开启 includeBounds 才读取几何');
	const nodes = env2.pushed[0].nodes;
	for (const node of nodes) {
		assert.ok(node.bounds && typeof node.bounds.w === 'number');
		assert.ok(node.layout && typeof node.layout.dir === 'string');
	}
}

function subscribeStatus(env, api, build, options) {
	const ui = env.makeUi(api);
	const rich = build(env);
	const meta = ui.subscribe(options || { surfaceId: 'settings:limit', generation: 1 });
	return { ui, ...rich, meta };
}

function testLimitsAndUnsupported(api) {
	// 节点上限
	{
		const env = createFakeEnv();
		const buttons = [];
		for (let i = 0; i < 300; i += 1) buttons.push(env.el('button', {}, ['B' + i]));
		const root = env.el('div', {}, buttons);
		env.setRoot(root);
		const ui = env.makeUi(api);
		const meta = ui.subscribe({ surfaceId: 'settings:node-limit', generation: 1 });
		assert.equal(meta.status, 'unsupported');
		assert.equal(meta.reason, 'node-limit');
		assert.equal(env.pushed[0].status, 'unsupported');
		assert.equal(env.pushed[0].fallbackReason, 'node-limit');
		assert.deepEqual(env.pushed[0].nodes, []);
	}
	// 深度上限
	{
		const env = createFakeEnv();
		let leaf = env.el('p', {}, ['deep']);
		for (let i = 0; i < 26; i += 1) leaf = env.el('section', {}, [leaf]);
		env.setRoot(env.el('div', {}, [leaf]));
		const ui = env.makeUi(api);
		const meta = ui.subscribe({ surfaceId: 'settings:depth-limit', generation: 1 });
		assert.equal(meta.status, 'unsupported');
		assert.equal(meta.reason, 'depth-limit');
	}
	// 选项上限
	{
		const env = createFakeEnv();
		const options = [];
		for (let i = 0; i < 65; i += 1) options.push(env.el('option', { value: 'v' + i }, ['O' + i]));
		env.setRoot(env.el('div', {}, [env.el('select', { 'aria-label': 'Big' }, options)]));
		const ui = env.makeUi(api);
		const meta = ui.subscribe({ surfaceId: 'settings:option-limit', generation: 1 });
		assert.equal(meta.status, 'unsupported');
		assert.equal(meta.reason, 'option-limit');
	}
	// 文本截断 + 树体积上限
	{
		const env = createFakeEnv();
		env.setRoot(env.el('div', {}, [env.el('p', {}, ['x'.repeat(5000)])]));
		const ui = env.makeUi(api);
		assert.equal(ui.subscribe({ surfaceId: 'settings:text', generation: 1 }).status, 'ready');
		const textNode = nodeBy(env.pushed[0].nodes, (node) => node.kind === 'text');
		assert.equal(textNode.text.length, 2048);
	}
	{
		const env = createFakeEnv();
		const paragraphs = [];
		for (let i = 0; i < 40; i += 1) paragraphs.push(env.el('p', {}, [String.fromCharCode(65 + (i % 26)) + 'x'.repeat(2100)]));
		env.setRoot(env.el('div', {}, paragraphs));
		const ui = env.makeUi(api);
		const meta = ui.subscribe({ surfaceId: 'settings:size', generation: 1 });
		assert.equal(meta.status, 'unsupported');
		assert.equal(meta.reason, 'tree-size-limit');
	}
	// 未知节点比例 ≤ 10% 保留 unsupported 节点；> 10% 整页回退
	{
		const env = createFakeEnv();
		const children = [];
		for (let i = 0; i < 11; i += 1) children.push(env.el('button', {}, ['B' + i]));
		children.push(env.el('my-widget', {}, ['x']));
		env.setRoot(env.el('div', {}, children));
		const ui = env.makeUi(api);
		const meta = ui.subscribe({ surfaceId: 'settings:ratio-ok', generation: 1 });
		assert.equal(meta.status, 'ready');
		const unknown = env.pushed[0].nodes.find((node) => node.kind === 'unsupported');
		assert.ok(unknown && unknown.unsupported === true && unknown.reason === 'custom-element');
	}
	{
		const env = createFakeEnv();
		env.setRoot(env.el('div', {}, [
			env.el('button', {}, ['A']), env.el('button', {}, ['B']), env.el('my-widget', {}, ['x'])
		]));
		const ui = env.makeUi(api);
		const meta = ui.subscribe({ surfaceId: 'settings:ratio-bad', generation: 1 });
		assert.equal(meta.status, 'unsupported');
		assert.equal(meta.reason, 'unsupported-ratio');
	}
	{
		const env = createFakeEnv();
		const children = [env.el('div', { role: 'bogus-role' }, ['x'])];
		for (let i = 0; i < 20; i += 1) children.push(env.el('button', {}, ['B' + i]));
		env.setRoot(env.el('div', {}, children));
		const ui = env.makeUi(api);
		const meta = ui.subscribe({ surfaceId: 'settings:unknown-role', generation: 1 });
		assert.equal(meta.status, 'ready');
		assert.ok(env.pushed[0].nodes.some((node) => node.kind === 'unsupported' && node.reason === 'unknown-role'));
	}
	for (const [name, build, reason] of [
		['complex-summary', (env) => env.setRoot(env.el('div', {}, [
			env.el('details', {}, [env.el('summary', {}, [env.el('button', {}, ['Nested'])])])
		])), 'complex-disclosure'],
		['long-option', (env) => env.setRoot(env.el('div', {}, [
			env.el('select', {}, [env.el('option', { value: 'x'.repeat(513) }, ['Long'])])
		])), 'option-limit'],
		['multiple', (env) => env.setRoot(env.el('div', {}, [
			env.el('select', { multiple: true }, [env.el('option', { value: 'a' }, ['A'])])
		])), 'multiple-select'],
		['canvas', (env) => env.setRoot(env.el('div', {}, [env.el('canvas', {}, [])])), 'tag'],
		['contenteditable', (env) => env.setRoot(env.el('div', {}, [env.el('div', { contenteditable: 'true' }, ['x'])])), 'contenteditable'],
		['file', (env) => env.setRoot(env.el('div', {}, [env.el('input', { type: 'file' }, [])])), 'file-input'],
		['dialog', (env) => env.setRoot(env.el('div', {}, [env.el('div', { role: 'dialog' }, ['x'])])), 'role'],
		['new-window', (env) => env.setRoot(env.el('div', {}, [env.el('a', { href: 'https://example.com', target: '_blank' }, ['x'])])), 'new-window-link'],
		['unsafe-link', (env) => env.setRoot(env.el('div', {}, [env.el('a', { href: 'javascript:void(0)' }, ['x'])])), 'unsafe-link']
	]) {
		const env = createFakeEnv();
		build(env);
		const ui = env.makeUi(api);
		const meta = ui.subscribe({ surfaceId: 'settings:hard-' + name, generation: 1 });
		assert.equal(meta.status, 'unsupported', name + ' 必须整页回退');
		assert.equal(meta.reason, reason, name + ' 原因');
	}
}

function testDisclosure(api) {
	const env = createFakeEnv();
	const summary = env.el('summary', {}, ['Advanced']);
	const field = env.el('input', { 'aria-label': 'Rate' }, [], { value: '15' });
	const group = env.el('details', {}, [summary, field]);
	summary.addEventListener('click', () => {
		if (group.hasAttribute('open')) group.removeAttribute('open');
		else group.setAttribute('open', '');
	});
	env.setRoot(env.el('div', {}, [group, env.el('button', {}, ['Next'])]));
	const ui = env.makeUi(api, { checkboxAsSwitch: true });
	assert.equal(ui.subscribe({ surfaceId: 'settings:disclosure', generation: 1 }).status, 'ready');
	const initial = env.pushed[0].nodes;
	assert.deepEqual(Array.from(initial, node => node.label), ['▸ Advanced', 'Next']);
	const toggle = () => ui.dispatch({ nodeId: initial[0].id, type: 'click' });
	assert.equal(toggle().accepted, true);
	env.runRaf();
	const expanded = env.pushed.at(-1);
	assert.equal(expanded.type, 'tree');
	assert.deepEqual(Array.from(expanded.nodes, node => node.label), ['▾ Advanced', 'Rate', 'Next']);
	assert.equal(expanded.nodes[0].id, initial[0].id);
	assert.equal(expanded.nodes[2].id, initial[1].id);
	assert.equal(toggle().accepted, true);
	const fieldId = expanded.nodes[1].id;
	assert.equal(ui.dispatch({ nodeId: fieldId, type: 'input', value: 'wrong' }).reason, 'stale-node');
	assert.equal(field.value, '15');
	env.runRaf();
	const collapsed = env.pushed.at(-1);
	assert.equal(collapsed.type, 'patch');
	assert.ok(collapsed.removedIds.includes(fieldId));
	assert.equal(collapsed.upserts[0].label, '▸ Advanced');
}

function buildDisclosureControls(env) {
	const button = env.el('button', { type: 'button' }, ['Run']);
	const link = env.el('a', { href: '/settings/more' }, ['More']);
	const number = env.el('input', { type: 'number', min: '0', max: '10', step: '1', 'aria-label': 'Level' }, [], { value: '5' });
	const sw = env.el('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Notify' }, [], { checked: true });
	const box = env.el('input', { type: 'checkbox', 'aria-label': 'Accept' }, [], { checked: true });
	const apply = env.el('button', { type: 'button' }, ['Apply']);
	const reset = env.el('button', { type: 'button' }, ['Reset']);
	const summary = env.el('summary', {}, ['Advanced', button, link, number, sw, box]);
	const details = env.el('details', {}, [summary, env.el('div', {}, [apply, reset])]);
	return { details, summary, button, link, number, sw, box, apply, reset };
}

function testDisclosureNativeLayoutControls(api) {
	// legacy 未启用 native wires：compound summary 保持拒绝，整面回退 complex-disclosure。
	{
		const env = createFakeEnv();
		const built = buildDisclosureControls(env);
		env.setRoot(env.el('div', {}, [built.details, env.el('button', {}, ['Next'])]));
		const ui = env.makeUi(api, { checkboxAsSwitch: true });
		const meta = ui.subscribe({ surfaceId: 'settings:details-controls-legacy', generation: 1, nativeLayout: false });
		assert.equal(meta.status, 'unsupported', 'legacy compound summary 必须整页回退');
		assert.equal(meta.reason, 'complex-disclosure', 'legacy compound summary 原因');
		assert.equal(env.pushed[0].status, 'unsupported');
		assert.equal(env.pushed[0].fallbackReason, 'complex-disclosure');
	}
	// native wires：独立控件在 summary 内，closed 可见标题与独立控件、不可见 body；open 反转。
	{
		const env = createFakeEnv();
		const built = buildDisclosureControls(env);
		const hits = [];
		built.summary.addEventListener('click', (event) => { if (event.target === built.summary) hits.push('summary'); });
		built.button.addEventListener('click', (event) => { if (event.target === built.button) hits.push('button'); });
		built.link.addEventListener('click', (event) => { if (event.target === built.link) hits.push('link'); });
		env.setRoot(env.el('div', {}, [built.details, env.el('button', {}, ['Next'])]));
		const ui = env.makeUi(api, { checkboxAsSwitch: true });
		const meta = ui.subscribe({ surfaceId: 'settings:details-controls-native', generation: 1, nativeLayout: true });
		assert.equal(meta.status, 'ready', 'native compound summary: ' + meta.reason);
		const closed = env.pushed[0].nodes;
		assert.deepEqual(closed.map((node) => node.label), ['▸ Advanced', 'Run', 'More', 'Level', 'Notify', 'Accept', 'Next']);
		assert.deepEqual(closed.map((node) => node.kind), ['button', 'button', 'link', 'text-input', 'switch', 'switch', 'button']);
		assert.equal(closed.some((node) => node.kind === 'slider'), false, '不得使用 range/slider');
		assert.equal(closed.some((node) => node.label === 'Apply' || node.label === 'Reset'), false, 'closed 不得看到 details body');
		assert.equal(closed.find((node) => node.kind === 'text-input').value, '5');
		assert.equal(closed.find((node) => node.kind === 'link').hrefKind, 'internal');
		const summaryId = closed[0].id;
		for (let i = 1; i <= 5; i += 1) assert.equal(closed[i].parentId, closed[0].parentId, 'summary 与独立控件必须同父兄弟');
		assert.equal(ui.dispatch({ nodeId: summaryId, type: 'click' }).accepted, true);
		assert.deepEqual(hits, ['summary'], 'fake click 只被动验证 summary target');
		built.details.setAttribute('open', '');
		env.triggerMutations(built.details);
		env.runRaf();
		const opened = env.pushed.at(-1);
		assert.equal(opened.type, 'tree');
		const nodes = opened.nodes;
		assert.equal(nodes[0].id, summaryId);
		assert.deepEqual(nodes.map((node) => node.label), ['▾ Advanced', 'Run', 'More', 'Level', 'Notify', 'Accept', 'Apply', 'Reset', 'Next']);
		assert.deepEqual(nodes.map((node) => node.kind), ['button', 'button', 'link', 'text-input', 'switch', 'switch', 'button', 'button', 'button']);
		for (let i = 1; i <= 5; i += 1) assert.equal(nodes[i].parentId, nodes[0].parentId, 'summary 与独立控件必须同父兄弟');
		assert.notEqual(nodes[6].parentId, summaryId, 'body 按钮不得挂进 summary');
		assert.equal(ui.dispatch({ nodeId: nodes[1].id, type: 'click' }).accepted, true);
		assert.equal(ui.dispatch({ nodeId: nodes[2].id, type: 'click' }).accepted, true);
		assert.deepEqual(hits, ['summary', 'button', 'link'], 'fake click 仅被动验证独立 target，真实 default 事件由浏览器回放');
		assert.equal(built.details.hasAttribute('open'), true);
		built.details.removeAttribute('open');
		env.triggerMutations(built.details);
		env.runRaf();
		const reclosed = env.pushed.at(-1);
		assert.equal(reclosed.type, 'patch');
		assert.equal(reclosed.removedIds.includes(nodes[6].id), true, 'closed 后 body 按钮移除');
		assert.equal(reclosed.removedIds.includes(nodes[7].id), true, 'closed 后 body 按钮移除');
		assert.equal(reclosed.upserts.some((node) => node.id === summaryId && node.label === '▸ Advanced'), true);
	}
	// 危险：实际 widget / _blank link 均位于 summary 内，严禁 ready；_blank 整面回退原因允许 complex-disclosure 或 new-window-link。
	for (const [name, build, allowed] of [
		['complex-widget', (env) => env.setRoot(env.el('div', {}, [
			env.el('details', {}, [env.el('summary', {}, ['Advanced', env.el('my-widget', { role: 'button', 'aria-label': 'Widget' }, ['Widget'])])])
		])), ['complex-disclosure']],
		['target-blank', (env) => env.setRoot(env.el('div', {}, [
			env.el('details', {}, [env.el('summary', {}, ['Advanced', env.el('a', { href: 'https://example.com', target: '_blank' }, ['Ext'])])])
		])), ['complex-disclosure', 'new-window-link']]
	]) {
		const env = createFakeEnv();
		build(env);
		const ui = env.makeUi(api, { checkboxAsSwitch: true });
		const meta = ui.subscribe({ surfaceId: 'settings:details-fallback-' + name, generation: 1, nativeLayout: true });
		assert.notEqual(meta.status, 'ready', name + ' 严禁 ready');
		assert.equal(meta.status, 'unsupported', name + ' 必须整页回退');
		assert.ok(allowed.includes(meta.reason), name + ' 原因: ' + meta.reason);
		assert.equal(env.pushed[0].status, 'unsupported');
		assert.equal(env.pushed[0].fallbackReason, meta.reason);
		assert.deepEqual(env.pushed[0].nodes, []);
	}
}

function testSelectSemantics(api) {
	for (const collection of [true, false]) {
		const env = createFakeEnv();
		const group = env.el('optgroup', { disabled: true }, [env.el('option', { value: 'a' }, ['A'])]);
		const select = env.el('select', { 'aria-label': 'Mode' }, [
			env.el('option', { value: '' }, ['Default']), group,
			env.el('option', { value: 'b' }, ['B'])
		]);
		if (!collection) Object.defineProperty(select, 'options', { value: undefined });
		env.setRoot(env.el('div', {}, [select]));
		const ui = env.makeUi(api);
		assert.equal(ui.subscribe({ surfaceId: 'settings:groups', generation: 1 }).status, 'ready');
		const node = nodeBy(env.pushed[0].nodes, (row) => row.kind === 'select');
		assert.equal(node.options[1].disabled, true);
		const choose = (value) => ui.dispatch({ nodeId: node.id, type: 'select', value });
		assert.equal(choose('a').reason, 'option-disabled');
		assert.equal(env.events.length, 0);
		group.disabled = false;
		assert.equal(choose('a').accepted, true);
		assert.equal(choose('').accepted, true);
		assert.equal(select.value, '');
		const before = env.events.length;
		group.disabled = true;
		assert.equal(choose('a').reason, 'option-disabled');
		select.appendChild(env.el('option', { value: 'b' }, ['Another B']));
		assert.equal(choose('b').reason, 'ambiguous-option');
		select.multiple = true;
		assert.equal(choose('b').reason, 'multiple-select');
		assert.equal(select.value, '');
		assert.equal(env.events.length, before);
	}
}

function testEventsAndSecurity(api) {
	testDisclosure(api);
	testDisclosureNativeLayoutControls(api);
	testSelectSemantics(api);
	const env = createFakeEnv();
	env.installAccessTraps();
	const keysBefore = Object.keys(env.win).sort();
	const button = env.el('button', { type: 'button' }, ['Save']);
	const disabledButton = env.el('button', { type: 'button', disabled: true }, ['Disabled']);
	const checkbox = env.el('input', { type: 'checkbox', name: 'opt', 'aria-label': 'Opt' }, []);
	const silentSwitch = env.el('div', { role: 'switch', 'aria-checked': 'false', 'aria-label': 'Silent', tabindex: '0' }, []);
	const select = env.el('select', { name: 'theme', 'aria-label': 'Theme' }, [
		env.el('option', { value: 'light' }, ['Light']),
		env.el('option', { value: 'dark' }, ['Dark']),
		env.el('option', { value: 'auto', disabled: true }, ['Auto'])
	]);
	const textInput = env.el('input', { type: 'text', name: 'name', 'aria-label': 'Name' }, [], { value: 'initial' });
	const textarea = env.el('textarea', { name: 'bio', 'aria-label': 'Bio' }, [], { value: 'bio0' });
	const password = env.el('input', { type: 'password', name: 'pw', 'aria-label': 'Password' }, [], { value: 'topsecret' });
	const link = env.el('a', { href: '/local/settings' }, ['Local']);
	const root = env.el('div', {}, [button, disabledButton, checkbox, silentSwitch, select, textInput, textarea, password, link]);
	env.setRoot(root);
	const ui = env.makeUi(api);
	const meta = ui.subscribe({ surfaceId: 'settings:actions', generation: 1 });
	assert.equal(meta.status, 'ready');
	const nodes = env.pushed[0].nodes;
	const idOf = (predicate) => nodeBy(nodes, predicate).id;
	const btnId = idOf((node) => node.kind === 'button' && node.label === 'Save');
	const disId = idOf((node) => node.kind === 'button' && node.label === 'Disabled');
	const chkId = idOf((node) => node.kind === 'checkbox' && node.label === 'Opt');
	const swId = idOf((node) => node.kind === 'switch' && node.label === 'Silent');
	const selId = idOf((node) => node.kind === 'select' && node.label === 'Theme');
	const txtId = idOf((node) => node.kind === 'text-input' && node.label === 'Name');
	const areaId = idOf((node) => node.kind === 'textarea' && node.label === 'Bio');
	const pwdId = idOf((node) => node.kind === 'text-input' && node.label === 'Password');
	const linkId = idOf((node) => node.kind === 'link' && node.label === 'Local');
	assert.equal(env.counters.passwordValueReads, 0, '存根扫描不得读取密码值');
	assert.equal(env.pushedRaw.join('').includes('topsecret'), false);

	// 未知/非法动作拒绝，且 ack 回传。
	let ackBefore = env.pushed.length;
	let result = ui.dispatch({ nodeId: btnId, type: 'exec' });
	assert.equal(result.accepted, false);
	assert.equal(result.reason, 'unsupported-action');
	assert.equal(env.pushed[env.pushed.length - 1].type, 'ack');
	assert.equal(env.pushed[env.pushed.length - 1].accepted, false);
	assert.equal(env.pushed[env.pushed.length - 1].seq, 0);
	result = ui.dispatch({ nodeId: btnId, type: 'click', extra: 1 });
	assert.equal(result.accepted, false);
	assert.equal(result.reason, 'invalid-action');
	result = ui.dispatch({ nodeId: 'BAD_ID!', type: 'click' });
	assert.equal(result.accepted, false);
	assert.equal(result.reason, 'invalid-node');
	result = ui.dispatch({ nodeId: 'n-zzzzzzzzzz', type: 'click' });
	assert.equal(result.accepted, false);
	assert.equal(result.reason, 'stale-node');
	result = ui.dispatch({ nodeId: disId, type: 'click' });
	assert.equal(result.accepted, false);
	assert.equal(result.reason, 'disabled');
	result = ui.dispatch({ nodeId: txtId, type: 'select', value: 'x' });
	assert.equal(result.accepted, false);
	assert.equal(result.reason, 'action-kind-mismatch');
	result = ui.dispatch({ nodeId: pwdId, type: 'click' });
	assert.equal(result.accepted, false);

	// click：真实 click + focus（preventScroll）+ ack seq 回传。
	let eventsBefore = env.events.length;
	let focusBefore = env.counters.focus;
	let clicksBefore = env.counters.clicks;
	result = ui.dispatch({ nodeId: btnId, type: 'click', seq: 7 });
	assert.equal(result.accepted, true);
	assert.equal(result.seq, 7);
	assert.equal(env.counters.focus, focusBefore + 1, '按钮 click 应聚焦一次');
	assert.equal(env.counters.clicks, clicksBefore + 1);
	const clickEvents = env.events.slice(eventsBefore).map((event) => event.type);
	assert.deepEqual(clickEvents, ['click']);
	assert.equal(env.pushed[env.pushed.length - 1].type, 'ack');
	assert.equal(env.pushed[env.pushed.length - 1].seq, 7);
	assert.equal(env.pushed[env.pushed.length - 1].accepted, true);

	// toggle checkbox：走真实 click()，由 DOM 自己翻转 checked 并产生 input/change/click。
	eventsBefore = env.events.length;
	result = ui.dispatch({ nodeId: chkId, type: 'toggle' });
	assert.equal(result.accepted, true);
	assert.equal(checkbox.checked, true);
	assert.deepEqual(env.events.slice(eventsBefore).map((event) => event.type), ['input', 'change', 'click']);
	env.runRaf();
	assert.equal(env.pushed[env.pushed.length - 1].type, 'patch');
	assert.ok(env.pushed[env.pushed.length - 1].upserts.some((node) => node.id === chkId && node.checked === true));

	// toggle role=switch：派发指针/鼠标/click 真实序列。
	eventsBefore = env.events.length;
	result = ui.dispatch({ nodeId: swId, type: 'toggle' });
	assert.equal(result.accepted, true);
	const switchEvents = env.events.slice(eventsBefore).map((event) => event.type);
	assert.deepEqual(switchEvents, ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click']);

	// link click 允许（同源相对链接）。
	eventsBefore = env.events.length;
	result = ui.dispatch({ nodeId: linkId, type: 'click' });
	assert.equal(result.accepted, true);
	assert.ok(env.events.slice(eventsBefore).some((event) => event.type === 'click'));

	// select：原生 setter + input/change；不存在/禁用选项拒绝。
	eventsBefore = env.events.length;
	result = ui.dispatch({ nodeId: selId, type: 'select', value: 'dark' });
	assert.equal(result.accepted, true);
	assert.equal(select._nativeValueSets, 1);
	assert.deepEqual(env.events.slice(eventsBefore).map((event) => event.type), ['input', 'change']);
	assert.equal(select.value, 'dark');
	assert.equal(ui.dispatch({ nodeId: selId, type: 'select', value: 'nope' }).reason, 'option-not-found');
	assert.equal(ui.dispatch({ nodeId: selId, type: 'select', value: 'auto' }).reason, 'option-disabled');

	// input：非受焦状态不抢焦点、不发 change（无 commit）；原生 setter + InputEvent。
	focusBefore = env.counters.focus;
	eventsBefore = env.events.length;
	result = ui.dispatch({ nodeId: txtId, type: 'input', value: 'bob' });
	assert.equal(result.accepted, true);
	assert.equal(env.counters.focus, focusBefore, 'input 不得抢焦点');
	assert.equal(textInput._nativeValueSets, 1, '必须走原型原生 setter');
	assert.equal(textInput._ownValueSets, 0, '不得走实例 value setter');
	assert.equal(textInput.value, 'bob');
	const inputEvents = env.events.slice(eventsBefore);
	assert.deepEqual(inputEvents.map((event) => event.type), ['input']);
	assert.equal(inputEvents[0].isInputEvent, true);
	assert.equal(inputEvents[0].bubbles, true);
	assert.equal(inputEvents[0].data, 'bob');

	// 受焦 + 选区保护 + composing 保护 + commit/blur 显式触发。
	env.document.activeElement = textInput;
	textInput.selectionStart = 3;
	textInput.selectionEnd = 3;
	eventsBefore = env.events.length;
	result = ui.dispatch({ nodeId: txtId, type: 'input', value: 'hi', commit: true, composing: true });
	assert.equal(result.accepted, true);
	assert.deepEqual(env.events.slice(eventsBefore).map((event) => event.type), ['input'], 'composing 时不发 change');
	assert.ok(env.counters.selectionRestores >= 1);
	assert.equal(textInput.selectionStart, 2);
	assert.equal(textInput.selectionEnd, 2);
	eventsBefore = env.events.length;
	result = ui.dispatch({ nodeId: txtId, type: 'input', value: 'hello', commit: true });
	assert.deepEqual(env.events.slice(eventsBefore).map((event) => event.type), ['input', 'change']);
	eventsBefore = env.events.length;
	result = ui.dispatch({ nodeId: txtId, type: 'input', value: 'bye', blur: true });
	assert.deepEqual(env.events.slice(eventsBefore).map((event) => event.type), ['input', 'change']);
	eventsBefore = env.events.length;
	result = ui.dispatch({ nodeId: areaId, type: 'input', value: 'bio1' });
	assert.equal(result.accepted, true);
	assert.equal(textarea._nativeValueSets, 1);
	assert.deepEqual(env.events.slice(eventsBefore).map((event) => event.type), ['input']);

	// React 受控字段同步拒绝提交时必须返回拒绝，避免原生等待一条不会出现的补丁。
	textInput.addEventListener('input', () => { textInput.value = 'bye'; });
	result = ui.dispatch({ nodeId: txtId, type: 'input', value: 'discard', commit: true });
	assert.equal(result.accepted, false);
	assert.equal(result.reason, 'value-replaced');
	assert.equal(textInput.value, 'bye');
	assert.equal(ui.dispatch({ nodeId: txtId, type: 'input', value: '中', composing: true, commit: true }).accepted, true);

	// 密码提交不可通过读取 DOM 值判断受控字段是否回滚。
	result = ui.dispatch({ nodeId: pwdId, type: 'input', value: 'synthetic-placeholder', commit: true });
	assert.equal(result.accepted, true);
	assert.equal(env.counters.passwordValueReads, 0);

	// 焦点动作。
	result = ui.dispatch({ nodeId: btnId, type: 'focus' });
	assert.equal(result.accepted, true);
	assert.equal(env.document.activeElement, button);
	result = ui.dispatch({ nodeId: btnId, type: 'blur' });
	assert.equal(result.accepted, true);
	assert.equal(env.document.activeElement, null);

	// 陈旧/脱离/跨文档/跨源拒绝。
	env.detach(checkbox);
	assert.equal(ui.dispatch({ nodeId: chkId, type: 'toggle' }).reason, 'stale-node');
	Object.defineProperty(button, 'ownerDocument', { configurable: true, value: { defaultView: env.win } });
	assert.equal(ui.dispatch({ nodeId: btnId, type: 'click' }).reason, 'stale-node');

	// 凭据/存储/日志零访问。
	assert.equal(env.counters.passwordValueReads, 0);
	assert.equal(env.counters.storageReads, 0);
	assert.equal(env.counters.cookieReads, 0);
	assert.equal(env.counters.consoleLogs, 0);

	// 单对象代理复用：没有新建全局代理对象；只调用既有对象的 compatPush。
	assert.deepEqual(Object.keys(env.win).sort(), keysBefore, '不得新增窗口级代理/全局');
	assert.equal('__DSHM_NATIVE_PLUGIN_COMPAT__' in env.win, false);

	// 非 top-frame / 源不匹配直接 unsupported，且不创建观察器、不推送。
	const envFrame = createFakeEnv();
	envFrame.win.top = {};
	envFrame.setRoot(envFrame.el('div', {}, [envFrame.el('button', {}, ['A'])]));
	const uiFrame = envFrame.makeUi(api);
	const metaFrame = uiFrame.subscribe({ surfaceId: 'settings:frame', generation: 1 });
	assert.equal(metaFrame.status, 'unsupported');
	assert.equal(metaFrame.reason, 'not-top-frame');
	assert.equal(envFrame.getObserverCount(), 0);
	assert.equal(envFrame.pushed.length, 0);
	const envOrigin = createFakeEnv();
	envOrigin.setRoot(envOrigin.el('div', {}, [envOrigin.el('button', {}, ['A'])]));
	const uiOrigin = envOrigin.makeUi(api);
	const metaOrigin = uiOrigin.subscribe({ surfaceId: 'settings:origin', generation: 1, expectedOrigin: 'https://evil.example' });
	assert.equal(metaOrigin.status, 'unsupported');
	assert.equal(metaOrigin.reason, 'origin-mismatch');
	assert.equal(envOrigin.getObserverCount(), 0);
	assert.equal(envOrigin.pushed.length, 0);

	// 缺失 compatPush：静默降级为拉取。
	const envNoSink = createFakeEnv();
	buildDiffFixture(envNoSink);
	delete envNoSink.win.__DSHM_NATIVE_PLUGIN_INPUT_OVERLAY__;
	const uiNoSink = envNoSink.makeUi(api);
	const metaNoSink = uiNoSink.subscribe({ surfaceId: 'settings:pull', generation: 1 });
	assert.equal(metaNoSink.status, 'ready');
	assert.equal(metaNoSink.pushAvailable, false);
	assert.equal(envNoSink.pushed.length, 0);
	const pulled = uiNoSink.getTree(0);
	assert.equal(pulled.status, 'ready');
	assert.ok(pulled.nodes.length > 0);

	// legacy 默认不启用：直接创建适配器不读 DOM、不挂观察器、快照投影为 null。
	const envIdle = createFakeEnv();
	buildDiffFixture(envIdle);
	const uiIdle = envIdle.makeUi(api);
	envIdle.resetCounters();
	assert.equal(uiIdle.snapshotMeta(), null);
	assert.equal(uiIdle.getTree().status, 'disabled');
	assert.equal(envIdle.getObserverCount(), 0);
	assert.equal(envIdle.getPending(), 0);
	assert.equal(envIdle.counters.queries, 0);
	assert.equal(envIdle.counters.attributes, 0);
	assert.equal(envIdle.counters.children, 0);
}

function bootClient(env) {
	let apply;
	let panel = null;
	let active = null;
	const cleanups = [];
	const react = {
		createElement: (type, props, ...children) => ({ type, props, children }),
		useReducer: () => [0, () => {}],
		useEffect: (effect) => effect(),
		useCallback: (callback) => callback
	};
	const rows = [{ module: 'third-party-qa', options: { id: 'qa-addon', label: () => 'QA controls', order: 9 } }];
	const ctx = {
		effect: (start) => {
			const stop = start();
			if (typeof stop === 'function') cleanups.push(stop);
		},
		slots: {
			entries: (name) => (name === 'settings.section' ? rows : []),
			entriesOfSlot: (name) => (name === 'settings.section' ? rows : []),
			subscribe: () => () => {},
			inject: (_name, register) => register(),
			register: (entry, render) => { if (entry.name === 'main') panel = { key: entry.key, render }; return () => {}; }
		},
		layout: { selectPanel: (id) => { active = id; } }
	};
	const sandbox = {
		__DSHM_NATIVE_PLUGIN_SURFACE_MODE__: 'settings',
		document: env.document,
		location: env.win.location,
		Event: env.win.Event,
		InputEvent: env.win.InputEvent,
		MouseEvent: env.win.MouseEvent,
		PointerEvent: env.win.PointerEvent,
		HTMLInputElement: env.win.HTMLInputElement,
		HTMLTextAreaElement: env.win.HTMLTextAreaElement,
		HTMLSelectElement: env.win.HTMLSelectElement,
		MutationObserver: env.FakeMutationObserver,
		requestAnimationFrame: env.win.requestAnimationFrame,
		cancelAnimationFrame: env.win.cancelAnimationFrame,
		setTimeout: env.win.setTimeout,
		clearTimeout: env.win.clearTimeout,
		getComputedStyle: env.win.getComputedStyle,
		console: env.win.console,
		__DSHM_NATIVE_PLUGIN_INPUT_OVERLAY__: env.win.__DSHM_NATIVE_PLUGIN_INPUT_OVERLAY__,
		__ModuleLoader__: { load: (item) => { apply = item.factory(() => react).apply; } }
	};
	sandbox.window = sandbox;
	sandbox.top = sandbox;
	sandbox.frameElement = null;
	vm.runInNewContext(CLIENT, sandbox, { timeout: 5000 });
	apply(ctx);
	return { api: sandbox.__DSHM_NATIVE_PLUGIN_SURFACE__, sandbox, ctx, cleanups, panel, getActive: () => active };
}

function testRootLifecycle() {
	const env = createFakeEnv();
	const { panel, api } = bootClient(env);
	const ref = panel.render({}).props.ref;
	assert.equal(typeof ref, 'function');
	assert.equal(panel.render({}).props.ref, ref, '普通重渲染不应重置根');
	assert.equal(api.compatSubscribe({ surfaceId: 'settings:late', generation: 3 }).status, 'loading');
	const mount = label => {
		const root = env.setRoot(env.el('div', {}, [env.el('button', {}, [label])]));
		ref(root);
		return root;
	};
	const first = mount('First');
	env.runRaf();
	assert.equal(env.pushed.at(-1).nodes[0].label, 'First');
	const firstId = env.pushed.at(-1).nodes[0].id;
	env.resetCounters();
	env.detach(first);
	ref(null);
	const next = mount('Second');
	assert.equal(env.counters.queries, 0, 'ref 回调只标脏，不同步查询 DOM');
	assert.equal(api.compatAction({ type: 'click', nodeId: firstId, seq: 9 }).reason, 'stale-node');
	env.runRaf();
	assert.equal(env.getActiveObservers().length, 1);
	assert.equal(env.getActiveObservers()[0].target, next);
	env.triggerMutations(first);
	assert.equal(env.getPending(), 0);
	next.childNodes[0].textContent = 'Updated';
	env.triggerMutations(next);
	env.runTimers();
	assert.equal(env.pushed.at(-1).type, 'patch');
	assert.equal(env.pushed.at(-1).upserts[0].label, 'Updated');
	env.detach(next);
	ref(null);
	env.runRaf();
	assert.equal(env.pushed.at(-1).status, 'loading');
	mount('Third');
	env.runRaf();
	assert.equal(env.pushed.at(-1).type, 'tree');
	assert.equal(env.pushed.at(-1).nodes[0].label, 'Third');
	api.compatUnsubscribe();
	ref(null);
	assert.equal(env.getPending(), 0);
	assert.equal(env.getActiveObservers().length, 0);
}

function testClientIntegration() {
	const env = createFakeEnv();
	const els = buildRichFixture(env);
	const boot = bootClient(env);
	const api = boot.api;
	assert.ok(api !== undefined && typeof api.snapshot === 'function');
	for (const method of ['compatSubscribe', 'compatUnsubscribe', 'compatTree', 'compatAction', 'compatState']) {
		assert.equal(typeof api[method], 'function', '桥必须暴露 ' + method);
	}
	const legacy = api.snapshot();
	assert.equal(legacy.mode, 'settings');
	assert.equal(legacy.ready, false);
	assert.equal('compat' in legacy, false, 'legacy 默认快照不得出现 compat 字段');
	assert.equal(legacy.sections[0].id, 'qa-addon');
	assert.equal(legacy.sections[0].label, 'QA controls');
	assert.equal(legacy.sections[0].module, 'third-party-qa');
	assert.ok(Array.isArray(legacy.sidebarSlots));
	assert.ok(Array.isArray(legacy.sidebarPanelSlots));
	assert.ok('forgeReview' in legacy);
	assert.ok('domainRegistry' in legacy);
	assert.equal(env.getObserverCount(), 0, 'legacy 默认不得创建 MutationObserver');
	assert.equal(env.pushed.length, 0, 'legacy 默认不得推送');
	assert.equal(api.select('qa-addon'), true);
	assert.equal(api.snapshot().selected, 'qa-addon');
	assert.equal(env.getObserverCount(), 0);

	const meta = api.compatSubscribe({ surfaceId: 'settings:qa', generation: 2 });
	assert.equal(meta.status, 'ready');
	assert.equal(meta.enabled, true);
	assert.equal(meta.surfaceId, 'settings:qa');
	assert.equal(env.getObserverCount(), 1);
	assert.equal(env.getActiveObservers().length, 1);
	assert.equal(env.pushed.length, 1);
	assert.equal(env.pushed[0].type, 'tree');
	assert.equal(env.pushed[0].surfaceId, 'settings:qa');
	assert.equal(env.pushed[0].generation, 2);
	const snapOn = api.snapshot();
	assert.equal(snapOn.compat.enabled, true);
	assert.equal(snapOn.compat.rev, 1);
	assert.equal(snapOn.compat.seq, 1);
	assert.ok(snapOn.compat.nodeCount > 0);
	assert.equal(JSON.stringify(snapOn.compat).includes('Account'), false, 'snapshot 只带状态不带树正文');
	// 不重复注册代理，既有 snapshot 字段不丢。
	assert.equal('__DSHM_NATIVE_PLUGIN_COMPAT__' in boot.sandbox, false);
	assert.equal(snapOn.sections[0].id, 'qa-addon');
	assert.ok(Array.isArray(snapOn.sidebarSlots));

	// 同参数重复订阅：旧观察器断开，仍只保留一个活动观察器，不重复推树。
	const seqBefore = api.compatState().seq;
	api.compatSubscribe({ surfaceId: 'settings:qa', generation: 2 });
	assert.equal(env.getActiveObservers().length, 1);
	assert.equal(api.compatState().seq, seqBefore);
	assert.equal(env.pushed.length, 1);

	// 拉取：sinceRev 未变零 DOM。
	const rev = api.compatState().rev;
	env.resetCounters();
	const same = api.compatTree(rev);
	assert.equal(same.same, true);
	assert.equal(env.counters.queries, 0);
	assert.equal(env.counters.attributes, 0);
	const stale = api.compatTree(0);
	assert.equal(stale.status, 'ready');
	assert.ok(stale.nodes.length > 0);

	// 动作经桥上送：陈旧节点拒绝并 ack。
	const actionResult = api.compatAction({ nodeId: 'n-zzzzzzzzzz', type: 'click', seq: 4 });
	assert.equal(actionResult.accepted, false);
	assert.equal(actionResult.reason, 'stale-node');
	const lastAck = env.pushed[env.pushed.length - 1];
	assert.equal(lastAck.type, 'ack');
	assert.equal(lastAck.accepted, false);
	assert.equal(lastAck.seq, 4);

	// 局部变更：Observer → rAF 合并 → patch 推送。
	els.save.textContent = 'Save R51';
	env.triggerMutations(els.root);
	assert.equal(env.getPending(), 2);
	env.runRaf();
	env.runTimers();
	assert.equal(env.pushed[env.pushed.length - 1].type, 'patch');
	assert.equal(env.pushed[env.pushed.length - 1].rev, 2);

	// 退订：断开观察器、清空定时器，snapshot 保留小型 disabled 投影。
	const unsub = api.compatUnsubscribe();
	assert.equal(unsub.enabled, false);
	assert.equal(env.getActiveObservers().length, 0);
	assert.equal(env.getPending(), 0);
	const snapOff = api.snapshot();
	assert.equal(snapOff.compat.enabled, false);
	assert.equal(snapOff.compat.status, 'idle');
	assert.equal(snapOff.sections[0].module, 'third-party-qa');

	// 插件卸载清理后回到 legacy 形状（无 compat 字段、无活动观察器）。
	for (const stop of boot.cleanups) stop();
	assert.equal(env.getActiveObservers().length, 0);
	const snapUnloaded = api.snapshot();
	assert.equal('compat' in snapUnloaded, false);
	assert.ok(Array.isArray(snapUnloaded.sidebarSlots));
}

/* -------------------------------------------------------------------------- */
/* 变异红测（--self-test）                                                     */
/* -------------------------------------------------------------------------- */

function testSelfTestMutations(baseProblems) {
	assert.deepEqual(baseProblems, [], '基线静态判官必须为绿');
	const mutations = [
		['observer 回调丢失 dirty', (compat, client) => [compat.replace('state.dirty = true;\n\t\t\tscheduleFlush();', 'return;'), client]],
		['observer 回调偷扫 DOM', (compat, client) => [compat.replace('function onMutation(records) {', 'function onMutation(records) {\n\t\t\textractTree(document.querySelector(ROOT_SELECTOR), {});'), client]],
		['root 观察器失去原属性过滤', (compat, client) => [compat.replace('attributeFilter: state.nativeLayout\n\t\t\t\t\t\t\t? OBSERVED_ATTRIBUTES.concat(NATIVE_ICON_OBSERVED_ATTRIBUTES)\n\t\t\t\t\t\t\t: OBSERVED_ATTRIBUTES.slice()', 'attributeFilter: NATIVE_ICON_OBSERVED_ATTRIBUTES.slice()'), client]],
		['onMutation 丢弃 records 过滤', (compat, client) => [compat.replace("record.type === 'attributes'", 'true'), client]],
		['内嵌块漂移', (compat, client) => [compat, client.replace(BEGIN_MARKER + '\n' + compat.trim(), BEGIN_MARKER + '\n' + compat.trim().replace('maxNodes: 256', 'maxNodes: 512'))]],
		['引入网络读取', (compat, client) => [compat.replace("const PROTOCOL_VERSION = 1;", "const PROTOCOL_VERSION = 1;\nfetch('https://x');"), client]],
		['放宽节点上限', (compat, client) => [compat.replace('maxNodes: 256', 'maxNodes: 9999'), client]],
		['密码值被读取', (compat, client) => [compat.replace("if (secret) node.secret = true;\n\t\t\t\telse if (typeof el.value === 'string')", "if (typeof el.value === 'string')"), client]],
		['缺少 compatSubscribe', (compat, client) => [compat, client.replace('compatSubscribe(options) {', 'compatSubscribeV2(options) {')]],
		['新增 javaScriptProxy', (compat, client) => [compat, client.replace('compatUnsubscribe() {', 'javaScriptProxy({});\n\t\tcompatUnsubscribe() {')]],
		['snapshot 无条件带 compat', (compat, client) => [compat, client.replace('if (compat !== null) result.compat = compat;', 'result.compat = compat;')]],
		['观察 class 动画属性', (compat, client) => [compat.replace("'hidden', 'open', 'role'", "'hidden', 'class', 'style', 'open', 'role'"), client]],
		['去掉原生 setter', (compat, client) => [compat.replace("Object.getOwnPropertyDescriptor(proto, 'value')", 'null'), client]],
		['sections 丢 module', (compat, client) => [compat, client.replace('sections: state.catalog.map((row) => ({ id: row.id, label: row.label, module: row.module, before: row.before }))', 'sections: state.catalog.map((row) => ({ id: row.id, label: row.label }))')]],
		['compatTree 自动创建', (compat, client) => [compat, client.replace('compatTree(sinceRev) {\n\t\t\tif (compatUi === null) return', 'compatTree(sinceRev) {\n\t\t\tif (compatUi === null) compatController();\n\t\t\tif (compatUi === null) return')]],
		['compatAction 退回旧签名', (compat, client) => [compat, client.replace('compatAction(action, editTicket) {', 'compatAction(action) {')]],
		['compatAction 放宽票据校验', (compat, client) => [compat, client.replace('Number.isSafeInteger(editTicket) && editTicket > 0', 'editTicket !== undefined && editTicket !== null')]],
		['compatAction 丢失票据转发', (compat, client) => [compat, client.replace('return compatUi.dispatch(action, editTicket);', 'return compatUi.dispatch(action);')]]
	];
	let red = 0;
	for (const [name, mutate] of mutations) {
		const [compat, client] = mutate(COMPAT, CLIENT);
		const problems = judgeStatic(compat, client);
		assert.ok(problems.length > 0, '变异未被判红: ' + name);
		red += 1;
	}
	assert.equal(red, mutations.length);
	console.log(`🟥 self-test ${red}/${mutations.length} 静态变异全部判红`);
}

function main() {
	const problems = judgeStatic(COMPAT, CLIENT);
	if (problems.length > 0) {
		for (const problem of problems) console.error('❌ ' + problem);
		process.exit(1);
	}
	const api = loadCompatModule();
	testSemanticTree(api);
	testDiffRevAndCoalesce(api);
	testSteadyStateZeroScan(api);
	testLimitsAndUnsupported(api);
	testEventsAndSecurity(api);
	testRootLifecycle();
	testClientIntegration();
	if (process.argv.includes('--self-test')) {
		try {
			testClientIntegration();
			testSelfTestMutations([]);
		} catch (error) {
			console.error('❌ self-test 失败:', error);
			process.exit(1);
		}
	}
	console.log('✅ PASS check-compat-dom-adapter-r51（语义树 / 稳定 id / diff–rev / 稳态 0 扫描 / 上限回退 / 事件白名单 / 凭据零读取 / 单代理复用 / legacy 默认关闭）');
}

if (process.argv[1] !== undefined && process.argv[1].endsWith('check-compat-dom-adapter-r51.mjs')) {
	main();
}
