/**
 * R51-3 · CompatUI v1 DOM 语义适配器（宿主页面侧，纯 DOM 读取 + 真实事件回灌）。
 *
 * 设计边界（见 R50-1 T3 / §3.2 / §4.2–4.3、R50-4）：
 * · 只服务同源 top-frame 的受控设置根 `[data-dshm-native-surface-root]`；
 *   不读跨源窗口、不注入脚本/代理、不注册 `javaScriptProxy`。
 * · 只读标准语义（标签 / ARIA / 原生表单属性 / label / textContent）产出扁平节点树，
 *   未知或不可安全映射的节点标 `unsupported`；整页不可安全映射 / 超限时返回
 *   `status:'unsupported'` 供原生整页回退 WebView。
 * · MutationObserver 回调只标脏 + rAF/80ms 合并；稳态（无变更）零扫描、零几何读取。
 * · 原生动作只按白名单派发真实 DOM 事件：click / toggle / select / input / change /
 *   focus / blur；受控文本输入走原生原型 value setter + 冒泡 InputEvent，不破坏焦点与
 *   输入法组合态（composing 时不发 change、不改选区）。
 * · 密码/一次性验证码等凭据字段只输出 `secret:true`，不读取、不序列化其值；模块内
 *   没有任何日志输出、没有存储/网络/跨源读取。
 * · 推送复用宿主既有单一 `javaScriptProxy` 对象上的 `compatPush(json)` 方法（默认对象
 *   名 `__DSHM_NATIVE_PLUGIN_INPUT_OVERLAY__`，可由 `compatSubscribe({sinkName})` 覆盖）；
 *   本模块从不注册代理，缺方法时静默降级为拉取模式（`compatTree`）。
 *
 * 发布形态说明：本文件是唯一真源；`lib/client.js` 是 `__ModuleLoader__` 单文件 factory，
 * 不支持相对 ESM 导入，因此把本文件逐字节嵌入 client.js 的同名标记区（由 R51-3 门禁
 * 校验字节一致，漂移即判红），客户端只做最小桥接。
 */
const __DSHM_COMPAT_UI_MODULE__ = (function createCompatUiModule() {
	'use strict';

	const PROTOCOL_VERSION = 1;
	const MESSAGE_TYPES = Object.freeze({ tree: 'tree', patch: 'patch', ack: 'ack' });
	const PROXY_GLOBAL = '__DSHM_NATIVE_PLUGIN_INPUT_OVERLAY__';
	const ROOT_SELECTOR = '[data-dshm-native-surface-root]';

	/**
	 * R57-2：CompatUI v1 线上投影开关。
	 * ArkTS 侧 v1 白名单没有 checkbox / radio 控件（CompatUiProtocol 只有 switch 等 18 kind），
	 * 因此真实插件桥 (`client.js` 的 compatController) 在创建适配器前显式开启本投影：
	 * 单值布尔 checkbox → switch；radio / mixed / 多选组 / 无标签 → 非硬 unsupported；
	 * label flatten 去重；装饰性 svg 安全忽略；缺失标签的控件不输出空 label。
	 * 默认 false 以保持独立夹具/既有门禁对原始语义树（legacy checkbox kind）的逐字节断言。
	 */
	let wireCheckboxAsSwitch = false;
	function configureWireProjection(options) {
		const previous = wireCheckboxAsSwitch;
		const next = options !== null && typeof options === 'object' ? options : {};
		wireCheckboxAsSwitch = next.checkboxAsSwitch === true;
		return { checkboxAsSwitch: wireCheckboxAsSwitch, previous: previous };
	}

	const LIMITS = Object.freeze({
		maxNodes: 256,
		maxDepth: 24,
		maxOptions: 64,
		maxText: 2048,
		maxTreeBytes: 65536,
		maxUnsupportedRatio: 0.1,
		coalesceMs: 80,
		maxActionValue: 8192,
		maxSurfaceId: 120
	});

	const ACTION_TYPES = Object.freeze(['click', 'toggle', 'select', 'input', 'change', 'focus', 'blur']);
	const ACTION_FIELDS = new Set(['nodeId', 'type', 'value', 'seq', 'composing', 'commit', 'focus', 'blur', 'editingSeq']);
	const OBSERVED_ATTRIBUTES = Object.freeze([
		'min', 'max', 'step', 'list', 'orient', 'aria-orientation', 'aria-readonly', 'data-secret', 'autocomplete',
		'disabled', 'checked', 'selected', 'multiple', 'label', 'readonly', 'required', 'placeholder', 'value',
		'hidden', 'open', 'role', 'name', 'id', 'for', 'type', 'href', 'target', 'download',
		'aria-busy', 'aria-checked', 'aria-current', 'aria-describedby', 'aria-disabled',
		'aria-expanded', 'aria-hidden', 'aria-invalid', 'aria-label', 'aria-labelledby',
		'aria-level', 'aria-live', 'aria-modal', 'aria-pressed', 'aria-required',
		'aria-selected', 'aria-valuenow', 'tabindex'
	]);

	const INTERACTIVE = new Set(['button', 'link', 'switch', 'checkbox', 'select', 'text-input', 'textarea', 'slider']);
	const LEAF_KINDS = new Set([
		'heading', 'text', 'switch', 'checkbox', 'select', 'text-input', 'textarea',
		'button', 'link', 'notice', 'loading', 'error', 'unsupported', 'slider'
	]);
	const CONTAINER_KINDS = new Set(['section', 'list', 'list-item']);
	const HARD_TAGS = new Set([
		'canvas', 'iframe', 'frame', 'frameset', 'object', 'embed', 'video', 'audio',
		'table', 'map', 'portal', 'dialog', 'datalist', 'output'
	]);
	const HARD_ROLES = new Set([
		'dialog', 'alertdialog', 'menu', 'menubar', 'listbox', 'combobox', 'tree',
		'treegrid', 'grid', 'tooltip', 'slider'
	]);
	const NEUTRAL_TAGS = new Set(['div', 'main', 'header', 'footer', 'nav', 'article', 'aside', 'form', 'address', 'center']);
	const TEXT_TAGS = new Set([
		'p', 'span', 'strong', 'em', 'b', 'i', 'u', 's', 'small', 'mark', 'code', 'pre',
		'blockquote', 'figcaption', 'legend', 'dt', 'dd', 'summary', 'caption', 'time', 'kbd', 'sub', 'sup'
	]);
	const KNOWN_ROLES = new Set([
		'heading', 'region', 'group', 'list', 'listitem', 'switch', 'checkbox', 'radio',
		'button', 'link', 'status', 'note', 'alert', 'progressbar', 'textbox', 'searchbox',
		'separator', 'presentation', 'none'
	]);
	const FOCUSABLE_KINDS = INTERACTIVE;

	function clipText(value) {
		if (typeof value !== 'string') return '';
		const collapsed = value.replace(/\s+/g, ' ').trim();
		if (collapsed.length <= LIMITS.maxText) return collapsed;
		return collapsed.slice(0, LIMITS.maxText);
	}

	function clipRaw(value, max) {
		if (typeof value !== 'string') return '';
		const limit = typeof max === 'number' && max > 0 ? max : LIMITS.maxText;
		return value.length <= limit ? value : value.slice(0, limit);
	}

	function hash32(text) {
		let h = 0x811c9dc5;
		for (let i = 0; i < text.length; i += 1) {
			h ^= text.charCodeAt(i);
			h = Math.imul(h, 0x01000193);
		}
		return h >>> 0;
	}

	function stableIdOfKey(key) {
		const first = hash32(key);
		const second = hash32(key + '\u0000dshm-compat');
		return 'n-' + first.toString(36) + second.toString(36);
	}

	function tagOf(el) {
		if (el === null || el === undefined) return '';
		const name = el.tagName !== undefined ? el.tagName : el.nodeName;
		return typeof name === 'string' ? name.toLowerCase() : '';
	}

	function attrOf(el, name) {
		if (el === null || el === undefined || typeof el.getAttribute !== 'function') return null;
		try {
			const value = el.getAttribute(name);
			return value === null || value === undefined ? null : String(value);
		} catch (error) {
			return null;
		}
	}

	function childElements(el) {
		if (el === null || el === undefined) return [];
		const children = el.children;
		if (children === null || children === undefined) return [];
		const out = [];
		const length = typeof children.length === 'number' ? children.length : 0;
		for (let i = 0; i < length; i += 1) {
			const child = children[i];
			if (child !== null && child !== undefined) out.push(child);
		}
		return out;
	}

	function childNodesList(el) {
		if (el === null || el === undefined) return [];
		const nodes = el.childNodes;
		if (nodes === null || nodes === undefined) {
			const elements = childElements(el);
			return elements.map((element) => ({ nodeType: 1, element }));
		}
		const out = [];
		const length = typeof nodes.length === 'number' ? nodes.length : 0;
		for (let i = 0; i < length; i += 1) {
			const node = nodes[i];
			if (node === null || node === undefined) continue;
			out.push({ nodeType: typeof node.nodeType === 'number' ? node.nodeType : (node.tagName ? 1 : 3), element: node });
		}
		return out;
	}

	function inputTypeOf(el) {
		const attr = attrOf(el, 'type');
		const raw = attr !== null ? attr : (typeof el.type === 'string' ? el.type : '');
		const lower = raw.trim().toLowerCase();
		return lower.length > 0 ? lower : 'text';
	}

	function isDisabled(el) {
		if (el.disabled === true) return true;
		if (attrOf(el, 'disabled') !== null) return true;
		return attrOf(el, 'aria-disabled') === 'true';
	}

	function isRadioDisabled(el) {
		return isDisabled(el) || (typeof el.matches === 'function' && el.matches(':disabled'));
	}

	function detailsOpen(el) {
		return el.open === true || attrOf(el, 'open') !== null;
	}

	// A mutation can hide a control before the next frame replaces its native mirror.
	// Flattened wrappers do not consume projection depth. Bound the walk by the node budget.
	function hiddenForAction(el, root, computedStyle) {
		let current = el;
		let inside = true;
		for (let i = 0; current && i < LIMITS.maxNodes; i += 1) {
			if (inside) {
				if (isHiddenElement(current, computedStyle)) return true;
				if (current === root) inside = false;
			}
			const parent = current.parentElement;
			if (parent && tagOf(parent) === 'details' && !detailsOpen(parent) &&
				(tagOf(current) !== 'summary' || childElements(parent)[0] !== current)) return true;
			current = parent;
		}
		return inside || !!current;
	}

	function isReadOnly(el) {
		if (el.readOnly === true) return true;
		if (attrOf(el, 'readonly') !== null) return true;
		return attrOf(el, 'aria-readonly') === 'true';
	}

	function isRequired(el) {
		if (el.required === true) return true;
		if (attrOf(el, 'required') !== null) return true;
		return attrOf(el, 'aria-required') === 'true';
	}

	function isInvalid(el) {
		return attrOf(el, 'aria-invalid') === 'true';
	}

	function checkedOf(el) {
		if (typeof el.checked === 'boolean') return el.checked;
		const aria = attrOf(el, 'aria-checked');
		if (aria === 'true') return true;
		if (aria === 'false') return false;
		return attrOf(el, 'checked') !== null;
	}

	function isSecretInput(el, type) {
		if (tagOf(el) !== 'input') return false;
		if (type === 'password') return true;
		const autocomplete = (attrOf(el, 'autocomplete') || '').toLowerCase();
		if (autocomplete.indexOf('password') >= 0 || autocomplete.indexOf('one-time-code') >= 0) return true;
		return attrOf(el, 'data-secret') === 'true';
	}

	function isUnsafeHref(href) {
		if (href === null) return false;
		const trimmed = href.trim().toLowerCase();
		return trimmed.startsWith('javascript:') || trimmed.startsWith('data:') || trimmed.startsWith('vbscript:') || trimmed.startsWith('file:');
	}

	function hasInteractiveDescendant(el, depth) {
		if (depth > 6) return false;
		const list = childElements(el);
		for (let i = 0; i < list.length; i += 1) {
			const child = list[i];
			const tag = tagOf(child);
			if (tag === 'input' || tag === 'select' || tag === 'textarea' || tag === 'button' || tag === 'a') return true;
			const role = (attrOf(child, 'role') || '').trim().toLowerCase().split(/\s+/)[0];
			if (role === 'button' || role === 'switch' || role === 'checkbox' || role === 'textbox' || role === 'link' || role === 'combobox') return true;
			if (hasInteractiveDescendant(child, depth + 1)) return true;
		}
		return false;
	}

	function isHiddenElement(el, computedStyleFn) {
		if (el.hidden === true) return true;
		if (attrOf(el, 'hidden') !== null) return true;
		if (attrOf(el, 'aria-hidden') === 'true') return true;
		const style = el.style;
		if (style !== null && typeof style === 'object') {
			if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') return true;
			if (typeof style.getPropertyValue === 'function') {
				try {
					const display = style.getPropertyValue('display');
					const visibility = style.getPropertyValue('visibility');
					if (display === 'none' || visibility === 'hidden' || visibility === 'collapse') return true;
				} catch (error) { /* 忽略异常样式对象 */ }
			}
		}
		if (computedStyleFn !== null) {
			let computed = null;
			try { computed = computedStyleFn(el); } catch (error) { computed = null; }
			if (computed !== null && computed !== undefined) {
				if (computed.display === 'none' || computed.visibility === 'hidden' || computed.visibility === 'collapse') return true;
			}
		}
		return false;
	}

	const LABEL_SKIP_TAGS = new Set([
		'input', 'select', 'textarea', 'button', 'option', 'optgroup', 'a', 'svg',
		'script', 'style', 'noscript', 'template'
	]);
	const LABEL_SKIP_ROLES = new Set([
		'button', 'switch', 'checkbox', 'radio', 'textbox', 'searchbox', 'combobox',
		'listbox', 'link', 'slider', 'spinbutton'
	]);

	function roleOf(el) {
		return (attrOf(el, 'role') || '').trim().toLowerCase().split(/\s+/)[0] || '';
	}

	function previousElementSibling(el) {
		const parent = el !== null && el !== undefined ? el.parentElement : null;
		if (parent === null || parent === undefined) return null;
		const children = childElements(parent);
		for (let i = 0; i < children.length; i += 1) {
			if (children[i] === el) {
				return i > 0 ? children[i - 1] : null;
			}
		}
		return null;
	}

	/**
	 * R57-2：取元素自身文本，但跳过交互控件 / option / svg / 隐藏子树。
	 * 用于 label 关联文本（修正 label 包裹 select 时把 option 文案拼进标题），
	 * 也用于邻近标题与装饰性 svg 的"父节有文本"判定。
	 */
	function ownTextOf(el, depth) {
		const guard = typeof depth === 'number' ? depth : 0;
		if (el === null || el === undefined || guard > 8) return '';
		const parts = [];
		const nodes = childNodesList(el);
		for (let i = 0; i < nodes.length; i += 1) {
			const item = nodes[i];
			if (item.nodeType === 3) {
				const textNode = item.element;
				if (textNode !== null && textNode !== undefined && typeof textNode.nodeValue === 'string' && textNode.nodeValue.length > 0) {
					parts.push(textNode.nodeValue);
				}
				continue;
			}
			if (item.nodeType !== 1) continue;
			const child = item.element;
			if (child === null || child === undefined) continue;
			const tag = tagOf(child);
			if (LABEL_SKIP_TAGS.has(tag)) continue;
			if (attrOf(child, 'hidden') !== null || attrOf(child, 'aria-hidden') === 'true') continue;
			const role = roleOf(child);
			if (role.length > 0 && LABEL_SKIP_ROLES.has(role)) continue;
			const nested = ownTextOf(child, guard + 1);
			if (nested.length > 0) parts.push(nested);
		}
		if (parts.length === 0) return '';
		return clipText(parts.join(' '));
	}

	const VISIBLE_TEXT_SKIP_TAGS = new Set([
		'input', 'select', 'textarea', 'option', 'optgroup', 'button', 'a', 'svg',
		'script', 'style', 'noscript', 'template', 'canvas', 'iframe', 'frame',
		'frameset', 'object', 'embed', 'video', 'audio', 'map', 'datalist', 'output'
	]);
	const INLINE_TEXT_TAGS = new Set([
		'span', 'strong', 'em', 'b', 'i', 'u', 's', 'small', 'mark', 'code', 'kbd',
		'sub', 'sup', 'abbr', 'time', 'br', 'wbr'
	]);
	// 展示用可见判定：hidden/display:none/visibility:hidden 不参与展示文本；aria-hidden 本身不隐藏视觉。
	function isVisuallyHiddenElement(el, computedStyleFn) {
		if (el === null || el === undefined) return true;
		if (el.hidden === true || attrOf(el, 'hidden') !== null) return true;
		const tag = tagOf(el);
		if (tag === 'script' || tag === 'style' || tag === 'noscript' || tag === 'template') return true;
		const style = el.style;
		if (style !== null && typeof style === 'object') {
			if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') return true;
			if (typeof style.getPropertyValue === 'function') {
				try {
					const display = style.getPropertyValue('display');
					const visibility = style.getPropertyValue('visibility');
					if (display === 'none' || visibility === 'hidden' || visibility === 'collapse') return true;
				} catch (error) { /* 忽略异常样式对象 */ }
			}
		}
		if (computedStyleFn !== null && computedStyleFn !== undefined) {
			let computed = null;
			try { computed = computedStyleFn(el); } catch (error) { computed = null; }
			if (computed !== null && computed !== undefined) {
				if (computed.display === 'none' || computed.visibility === 'hidden' || computed.visibility === 'collapse') return true;
			}
		}
		return false;
	}

	// 统一的有界文本遍历：只读文本节点（不 innerText、不读控件 value）。
	// mode: 'visual' 展示（含 aria-hidden）、'screen' 读屏（排除 aria-hidden）、
	// 'reference' aria-labelledby 显式引用（隐藏根允许其隐藏文字，可见根按读屏递归）。
	function textOf(el, mode, computedStyleFn, skipChild) {
		if (el === null || el === undefined) return '';
		const includeHiddenRoot = mode === 'reference' && isHiddenElement(el, computedStyleFn);
		const screenMode = mode === 'screen' || (mode === 'reference' && !includeHiddenRoot);
		const parts = [];
		let visited = 0;
		let total = 0;
		const visit = (parent, depth) => {
			if (depth > 8 || visited > 512 || total > LIMITS.maxText * 4) return;
			const nodes = childNodesList(parent);
			for (let i = 0; i < nodes.length; i += 1) {
				if (visited++ > 512 || total > LIMITS.maxText * 4) return;
				const item = nodes[i];
				if (item.nodeType === 3) {
					const value = item.element !== null && item.element !== undefined && typeof item.element.nodeValue === 'string' ? item.element.nodeValue : '';
					if (value.length > 0) { parts.push(value); total += value.length; }
					continue;
				}
				if (item.nodeType !== 1) continue;
				const child = item.element;
				if (child === null || child === undefined) continue;
				if (skipChild && skipChild(child)) continue;
				const tag = tagOf(child);
				if (tag === 'script' || tag === 'style' || tag === 'noscript' || tag === 'template') continue;
				if (!includeHiddenRoot) {
					if (VISIBLE_TEXT_SKIP_TAGS.has(tag)) continue;
					if (isVisuallyHiddenElement(child, computedStyleFn)) continue;
					if (screenMode && attrOf(child, 'aria-hidden') === 'true') continue;
					const role = roleOf(child);
					if (role.length > 0 && LABEL_SKIP_ROLES.has(role)) continue;
				}
				const boundary = !INLINE_TEXT_TAGS.has(tag);
				if (boundary) parts.push(' ');
				visit(child, depth + 1);
				if (boundary) parts.push(' ');
			}
		};
		visit(el, 0);
		if (parts.length === 0) return '';
		return clipText(parts.join(includeHiddenRoot ? ' ' : ''));
	}

	// aria-labelledby 显式引用：按 ID 顺序累积；隐藏根允许隐藏文字（W3C AccName），
	// 可见根只读普通读屏文本，不把普通隐藏子项读出来。
	function resolveLabelledByExplicit(doc, ids, computedStyleFn) {
		if (typeof ids !== 'string' || ids.trim().length === 0) return '';
		const parts = ids.trim().split(/\s+/).slice(0, 4);
		const texts = [];
		for (let i = 0; i < parts.length; i += 1) {
			const id = parts[i];
			if (id.length === 0 || doc === null || doc === undefined || typeof doc.getElementById !== 'function') continue;
			let target = null;
			try { target = doc.getElementById(id); } catch (error) { target = null; }
			if (target !== null && target !== undefined) {
				const value = textOf(target, 'reference', computedStyleFn);
				if (value.length > 0) texts.push(value);
			}
		}
		return clipText(texts.join(' '));
	}

	// 保留原有邻近标签兜底，用于没有显式标签的字段。
	function nearbyLabelOf(el) {
		let current = el;
		for (let level = 0; level < 3 && current !== null && current !== undefined; level += 1) {
			let sibling = previousElementSibling(current);
			let steps = 0;
			while (sibling !== null && sibling !== undefined && steps < 3) {
				const tag = tagOf(sibling);
				const role = roleOf(sibling);
				const controllable = tag === 'input' || tag === 'select' || tag === 'textarea' || tag === 'button' || tag === 'a' ||
					LABEL_SKIP_ROLES.has(role);
				const hidden = attrOf(sibling, 'aria-hidden') === 'true' || attrOf(sibling, 'hidden') !== null;
				if (!controllable && !hidden && !hasInteractiveDescendant(sibling, 0)) {
					let allowed = true;
					if (tag === 'label') {
						const forAttr = attrOf(sibling, 'for');
						const targetId = attrOf(el, 'id');
						if (forAttr !== null && forAttr.trim().length > 0 && (targetId === null || forAttr.trim() !== targetId.trim())) {
							allowed = false;
						}
					}
					if (allowed) {
						const candidate = ownTextOf(sibling, 0);
						if (candidate.length > 0 && candidate.length <= 200) return clipText(candidate);
					}
				}
				sibling = previousElementSibling(sibling);
				steps += 1;
			}
			const parent = current.parentElement;
			if (parent === null || parent === undefined || tagOf(parent) === 'label') break;
			current = parent;
		}
		return '';
	}

	function associatedLabelText(el, kind, mode, computedStyleFn) {
		const parts = [];
		if (el.labels !== null && el.labels !== undefined && typeof el.labels.length === 'number') {
			for (let i = 0; i < el.labels.length && i < 2; i += 1) {
				const labelEl = el.labels[i];
				const value = labelEl !== null && labelEl !== undefined ? textOf(labelEl, mode, computedStyleFn) : '';
				if (value.length > 0) parts.push(value);
			}
		}
		if (parts.length > 0) return clipText(parts.join(' '));
		if (kind !== 'button' && kind !== 'link') {
			let parent = el.parentElement;
			let depth = 0;
			while (parent !== null && parent !== undefined && depth < 3) {
				if (tagOf(parent) === 'label') {
					const value = textOf(parent, mode, computedStyleFn);
					if (value.length > 0) return value;
					break;
				}
				parent = parent.parentElement;
				depth += 1;
			}
		}
		return '';
	}

	function resolveAccessibleLabel(doc, el, kind, source, computedStyleFn) {
		const labelledBy = resolveLabelledByExplicit(doc, attrOf(el, 'aria-labelledby'), computedStyleFn);
		if (labelledBy.length > 0) return labelledBy;
		const aria = clipText(attrOf(el, 'aria-label'));
		if (aria.length > 0) return aria;
		const associated = associatedLabelText(el, kind, 'screen', computedStyleFn);
		if (associated.length > 0) return associated;
		if (kind === 'button' || kind === 'link') {
			return textOf(el, 'screen', computedStyleFn) || clipText(attrOf(el, 'title'));
		}
		return resolveLabel(doc, el, kind, source);
	}

	function collectLabelControls(el, out, depth) {
		if (depth > 8 || out.length > 4) return;
		const children = childElements(el);
		for (let i = 0; i < children.length; i += 1) {
			const child = children[i];
			const tag = tagOf(child);
			const role = roleOf(child);
			const direct = (tag === 'input' && inputTypeOf(child) !== 'hidden') || tag === 'select' || tag === 'textarea' ||
				tag === 'button' || tag === 'a' || LABEL_SKIP_ROLES.has(role);
			if (direct) {
				out.push(child);
				continue;
			}
			collectLabelControls(child, out, depth + 1);
		}
	}

	function svgHasInteractiveDescendant(el, depth) {
		if (depth > 6) return false;
		const children = childElements(el);
		for (let i = 0; i < children.length; i += 1) {
			const child = children[i];
			const tag = tagOf(child);
			const role = roleOf(child);
			if (tag === 'a' || tag === 'button' || tag === 'foreignobject') return true;
			if (attrOf(child, 'tabindex') !== null) return true;
			if (role === 'button' || role === 'link' || role === 'checkbox' || role === 'switch') return true;
			if (svgHasInteractiveDescendant(child, depth + 1)) return true;
		}
		return false;
	}

	function svgHasOwnSemantics(el) {
		if (roleOf(el) === 'img') return true;
		if (clipText(attrOf(el, 'aria-label')).length > 0) return true;
		if (clipText(attrOf(el, 'title')).length > 0) return true;
		const stack = childElements(el);
		let guard = 0;
		while (stack.length > 0 && guard < 128) {
			const node = stack.pop();
			guard += 1;
			const tag = tagOf(node);
			if ((tag === 'title' || tag === 'desc') && clipText(node.textContent).length > 0) return true;
			const children = childElements(node);
			for (let i = 0; i < children.length; i += 1) stack.push(children[i]);
		}
		return false;
	}

	/**
	 * R57-2：装饰性 svg/icon 的安全忽略判据（仅在无文本 / 无交互 / 无语义时）：
	 * 显式 aria-hidden，或处于已有可读名的 button/link 内，或紧邻 2 层内已有标签文本/aria-label 的容器。
	 * 图表类（role=img / aria-label / title/desc / 文本）或含交互子节点的 svg 仍硬失败，不丢语义。
	 */
	function isDecorativeSvg(el, root) {
		if (svgHasInteractiveDescendant(el, 0)) return false;
		if (attrOf(el, 'aria-hidden') === 'true') return true;
		if (svgHasOwnSemantics(el)) return false;
		if (ownTextOf(el, 0).length > 0) return false;
		let current = el.parentElement;
		let depth = 0;
		while (current !== null && current !== undefined && depth < 4) {
			const tag = tagOf(current);
			const role = roleOf(current);
			if (tag === 'button' || tag === 'a' || role === 'button' || role === 'link' || role === 'switch' || role === 'checkbox') {
				if (clipText(attrOf(current, 'aria-label')).length > 0) return true;
				if (clipText(attrOf(current, 'title')).length > 0) return true;
				if (ownTextOf(current, 0).length > 0) return true;
				return false;
			}
			if (current === root) break;
			current = current.parentElement;
			depth += 1;
		}
		current = el.parentElement;
		depth = 0;
		while (current !== null && current !== undefined && current !== root && depth < 2) {
			if (clipText(attrOf(current, 'aria-label')).length > 0) return true;
			const text = ownTextOf(current, 0);
			if (text.length > 0 && text.length <= 200) return true;
			current = current.parentElement;
			depth += 1;
		}
		return false;
	}

	const SVG_NS = 'http://www.w3.org/2000/svg';
	const NATIVE_ICON_SYMBOL_PATTERN = /^#dsw-icon-(close-outline|plus-outline|search-outline)-regular$/;
	// regular 1px stock artwork（artwork.ts，顺序即绘制顺序）；主题替换或几何改动必须回退。
	const NATIVE_ICON_ARTWORK = Object.freeze({
		'close-outline': Object.freeze(['M2.5 2.5L13.5 13.5', 'M13.5 2.5L2.5 13.5']),
		'plus-outline': Object.freeze(['M8 2V14', 'M2 8H14']),
		'search-outline': Object.freeze([
			'M6.58727 11.8586C9.55061 11.8586 11.9529 9.45637 11.9529 6.49304C11.9529 3.5297 9.55061 1.12744 6.58727 1.12744C3.62394 1.12744 1.22168 3.5297 1.22168 6.49304C1.22168 9.45637 3.62394 11.8586 6.58727 11.8586Z',
			'M10.2991 10.3933L14.7783 14.8725'
		])
	});
	const NATIVE_ICON_OBSERVED_ATTRIBUTES = Object.freeze(['class', 'data-icon', 'height', 'style', 'width']);

	function exactAttributes(el, expected) {
		const attrs = el.attributes;
		if (attrs.length !== expected.length) return false;
		for (let i = 0; i < expected.length; i += 1) {
			if (attrOf(el, expected[i][0]) !== expected[i][1]) return false;
		}
		return true;
	}

	function symbolInIconSprite(symbol, doc) {
		if (symbol === null || symbol === undefined || tagOf(symbol) !== 'symbol' || symbol.namespaceURI !== SVG_NS) return false;
		if (symbol.ownerDocument !== doc || symbol.isConnected !== true) return false;
		const wrapper = symbol.parentElement;
		return wrapper !== null && wrapper !== undefined && tagOf(wrapper) === 'svg' && wrapper.namespaceURI === SVG_NS &&
			attrOf(wrapper, 'data-dsh-icon-sprite') !== null && wrapper.ownerDocument === doc && wrapper.isConnected === true;
	}

	function verifyIconSymbol(symbol, symbolId, paths) {
		if (symbol.namespaceURI !== SVG_NS || clipText(symbol.textContent).length > 0) return false;
		if (!exactAttributes(symbol, [['id', symbolId], ['viewBox', '0 0 16 16'], ['fill', 'none'], ['stroke-width', '1']])) return false;
		const children = symbol.children;
		if (children.length !== paths.length) return false;
		for (let i = 0; i < children.length; i += 1) {
			const path = children[i];
			if (tagOf(path) !== 'path' || path.namespaceURI !== SVG_NS || path.children.length !== 0) return false;
			if (!exactAttributes(path, [['vector-effect', 'non-scaling-stroke'], ['d', paths[i]], ['stroke', 'currentColor']])) return false;
		}
		return true;
	}

	// 官方图标仅带 width/height/class/data-icon/aria-hidden；style、transform 等会改绘制的属性一律拒绝。
	function svgRootMatchesIcon(svg, symbolId) {
		if (svg.namespaceURI !== SVG_NS) return false;
		const attrs = svg.attributes;
		for (let i = 0; i < attrs.length; i += 1) {
			const name = attrs[i].name;
			const value = attrs[i].value;
			if (name === 'class') continue;
			if (name === 'width' || name === 'height') { if (value !== '16') return false; continue; }
			if (name === 'aria-hidden') { if (value !== 'true') return false; continue; }
			if (name === 'data-icon') { if (value !== symbolId) return false; continue; }
			return false;
		}
		return attrOf(svg, 'width') === '16' && attrOf(svg, 'height') === '16' &&
			attrOf(svg, 'aria-hidden') === 'true' && attrOf(svg, 'data-icon') === symbolId;
	}

	function nativeButtonIcon(el, doc, computedStyle) {
		if (el.namespaceURI !== 'http://www.w3.org/1999/xhtml' || el.children.length !== 1 ||
			clipText(el.textContent).length > 0) return '';
		const svg = el.children[0];
		if (tagOf(svg) !== 'svg' || svg.namespaceURI !== SVG_NS || svg.children.length !== 1) return '';
		const useEl = svg.children[0];
		if (tagOf(useEl) !== 'use' || useEl.namespaceURI !== SVG_NS || useEl.children.length !== 0 ||
			clipText(svg.textContent).length > 0) return '';
		const match = NATIVE_ICON_SYMBOL_PATTERN.exec(attrOf(useEl, 'href') || '');
		if (!match) return '';
		const glyph = match[1];
		const symbolId = 'dsw-icon-' + glyph + '-regular';
		if (!exactAttributes(useEl, [['href', '#' + symbolId]]) || !svgRootMatchesIcon(svg, symbolId)) return '';
		if (computedStyle === null || computedStyle === undefined || isVisuallyHiddenElement(svg, computedStyle)) return '';
		const css = computedStyle(svg);
		if (css === null || css === undefined || Number(css.opacity) === 0 || css.width !== '16px' || css.height !== '16px') return '';
		if (doc === null || doc === undefined || typeof doc.getElementById !== 'function') return '';
		let symbol = null;
		try { symbol = doc.getElementById(symbolId); } catch (error) { symbol = null; }
		if (!symbolInIconSprite(symbol, doc)) return '';
		const paths = NATIVE_ICON_ARTWORK[glyph];
		return paths !== undefined && verifyIconSymbol(symbol, symbolId, paths) ? glyph : '';
	}

	// R187：原包 ds-harness-remote 折叠箭头是末位纯装饰内联 SVG；只认逐属性一致的原包形状。
	function trailingDecorativeOnly(parent, last) {
		const children = childNodesList(parent);
		let seen = false;
		for (let i = 0; i < children.length; i += 1) {
			const item = children[i];
			if (item.element === last) { seen = true; continue; }
			if (!seen) continue;
			if (item.nodeType === 1) return false;
			if (item.nodeType === 3 && clipText(item.element !== null && item.element !== undefined ? item.element.nodeValue : '').length > 0) return false;
		}
		return seen;
	}

	function summaryChevronMatched(summary, computedStyle) {
		if (computedStyle === null || computedStyle === undefined) return false;
		let svg = summary;
		for (let depth = 0; depth < 4; depth += 1) {
			const list = childElements(svg);
			if (list.length === 0 || !trailingDecorativeOnly(svg, list[list.length - 1])) return false;
			svg = list[list.length - 1];
			if (tagOf(svg) === 'svg') break;
			if (tagOf(svg) !== 'span') return false;
		}
		if (tagOf(svg) !== 'svg' || svg.namespaceURI !== SVG_NS || svg.children.length !== 1 || clipText(svg.textContent).length > 0) return false;
		const parent = svg.parentElement;
		if (tagOf(parent) !== 'span' || parent.namespaceURI !== 'http://www.w3.org/1999/xhtml' || childElements(parent).length !== 1 || clipText(parent.textContent).length > 0) return false;
		if (!exactAttributes(parent, [['class', 'dshRemoteAcpChevron'], ['aria-hidden', 'true']]) &&
			!exactAttributes(parent, [['class', 'dshRemoteAcpSummaryMeta']])) return false;
		if (!exactAttributes(svg, [['class', 'dshRemoteAcpChevron'], ['width', '12'], ['height', '12'], ['viewBox', '0 0 16 16'], ['aria-hidden', 'true']])) return false;
		const path = svg.children[0];
		if (tagOf(path) !== 'path' || path.namespaceURI !== SVG_NS || path.children.length !== 0 ||
			!exactAttributes(path, [['d', 'M4 6l4 4 4-4'], ['fill', 'none'], ['stroke', 'currentColor'], ['stroke-width', '1.75'], ['stroke-linecap', 'round'], ['stroke-linejoin', 'round']])) return false;
		if (isVisuallyHiddenElement(svg, computedStyle) || isVisuallyHiddenElement(parent, computedStyle)) return false;
		const css = computedStyle(svg);
		return css !== null && css !== undefined && Number(css.opacity) !== 0 && css.width === '20px' && css.height === '20px';
	}

	// Plain notice text (no card chrome) becomes inline native text; errors keep the recovery template.
	function plainNoticeText(el, css) {
		if (css === null || css === undefined || childElements(el).length !== 0 || clipText(el.textContent).length === 0) return false;
		const rawFill = typeof css.backgroundColor === 'string' ? css.backgroundColor.trim().toLowerCase() : '';
		if (rawFill.length > 0 && rawFill !== 'transparent') {
			const fill = parseVisualColor(rawFill);
			if (fill === null || fill.a > 0.001) return false;
		}
		if (typeof css.backgroundImage === 'string' && css.backgroundImage.length > 0 && css.backgroundImage !== 'none') return false;
		const sides = ['borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth'];
		for (let i = 0; i < sides.length; i += 1) {
			if (computedCssPx(css[sides[i]]) > 0) return false;
		}
		if (visualPx(css.borderTopLeftRadius) > 0 ||
			visualPx(css.paddingLeft) > 0 || visualPx(css.paddingRight) > 0 ||
			visualPx(css.paddingTop) > 0 || visualPx(css.paddingBottom) > 0) return false;
		const shadow = typeof css.boxShadow === 'string' ? css.boxShadow.trim().toLowerCase() : '';
		return shadow === '' || shadow === 'none';
	}


	// ArkUI sliders need a finite interval and a discrete, representable step grid.
	function rangeFields(el) {
		if (tagOf(el) !== 'input' || inputTypeOf(el) !== 'range' || isSecretInput(el, 'range') ||
			attrOf(el, 'list') !== null || (roleOf(el) && roleOf(el) !== 'slider') || attrOf(el, 'orient') === 'vertical' ||
			attrOf(el, 'aria-orientation') === 'vertical' || isReadOnly(el)) return null;
		function field(name, fallback) {
			const raw = attrOf(el, name);
			if (raw === null) return fallback;
			return /^-?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/i.test(raw) ? Number(raw) : NaN;
		}
		const min = field('min', 0), max = field('max', 100), step = field('step', 1);
		const steps = (max - min) / step;
		if (![min, max, step, steps].every(Number.isFinite) || !(min < max && step > 0) ||
			!Number.isFinite(Math.fround(min)) || !Number.isFinite(Math.fround(max)) || !Number.isFinite(Math.fround(step)) ||
			steps < 1 || steps > 100000 || Math.abs(steps - Math.round(steps)) > 1e-7 ||
			Math.fround(min + step) === Math.fround(min) || Math.fround(max - step) === Math.fround(max)) return null;
		const raw = el.value;
		const value = typeof raw === 'string' && raw.trim() ? Number(raw) : NaN;
		const fields = { kind: 'slider', min, max, step, value };
		return rangeValue(fields, value) === null ? null : fields;
	}

	function rangeValue(fields, value) {
		if (!Number.isFinite(value)) return null;
		const index = Math.round((value - fields.min) / fields.step);
		const end = Math.round((fields.max - fields.min) / fields.step);
		if (index < 0 || index > end) return null;
		const snapped = index === 0 ? fields.min : index === end ? fields.max :
			Number((fields.min + index * fields.step).toPrecision(15));
		// Slider callbacks can round decimal steps to float32.
		const tolerance = Math.min(fields.step / 100, Math.max(1, Math.abs(value)) * 2e-7);
		return Math.abs(value - snapped) <= tolerance ? snapped : null;
	}

	// 只投影受限的视觉角色和逻辑尺寸。颜色原文、选择器和插件样式表不进入消息。
	function visualPx(raw, max = 32) {
		if (typeof raw !== 'string' || !/^\d+(?:\.\d+)?px$/.test(raw)) return 0;
		return Math.min(max, Math.round(parseFloat(raw)));
	}

	const VISUAL_RGBA_PATTERN = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/;

	function visualColor(raw, visual) {
		if (typeof raw !== 'string') return '';
		const rgb = VISUAL_RGBA_PATTERN.exec(raw);
		if (!rgb || Number(rgb[4]) === 0) return '';
		const r = Number(rgb[1]), g = Number(rgb[2]), b = Number(rgb[3]);
		if (Number(rgb[4]) < 0.5) {
			if (visual && visualNeutralTint(r, g, b, Number(rgb[4]))) visual.neutralTint = true;
			return 'tint';
		}
		if (b - r >= 48 && b > g) return 'brand';
		if (r - Math.max(g, b) >= 70) return 'danger';
		if (r >= 127 && r < 193) return 'muted';
		return r >= 74 && r < 230 ? 'secondary' : 'neutral';
	}

	function visualNeutralTint(r, g, b, alpha) {
		if (!Number.isFinite(alpha) || alpha < 0.09 || alpha > 0.15) return false;
		const min = Math.min(r, g, b), max = Math.max(r, g, b);
		return min >= 95 && max <= 165 && max - min <= 24;
	}

	function visualFlex(css) {
		return css && (css.display === 'flex' || css.display === 'inline-flex');
	}

	function visualBadge(css) {
		return visualPx(css.fontSize) > 0 && visualPx(css.fontSize) <= 12 &&
			visualPx(css.borderTopLeftRadius) >= 4 && visualPx(css.paddingLeft) >= 3;
	}

	function explicitControlHeight(el, css) {
		if (el === null || el === undefined || typeof el.computedStyleMap !== 'function') return 0;
		let raw = null;
		try { raw = el.computedStyleMap().get('height'); } catch (error) { return 0; }
		if (raw === null || raw === undefined || typeof raw.value !== 'number') return 0;
		if (raw.unit !== 'px') return 0;
		const value = raw.value;
		if (!Number.isFinite(value) || value <= 0) return 0;
		let height = value;
		if (css.boxSizing === 'content-box') {
			height += visualPx(css.paddingTop) + visualPx(css.paddingBottom)
				+ visualPx(css.borderTopWidth) + visualPx(css.borderBottomWidth);
		} else if (css.boxSizing !== 'border-box') {
			return 0;
		}
		return Math.max(20, Math.min(64, Math.round(height)));
	}

	const FIELD_WIDTH_MIN = 32;
	const FIELD_WIDTH_MAX = 720;

	function computedCssPx(raw) {
		if (typeof raw !== 'string') return 0;
		const match = /^(\d+(?:\.\d+)?|\.\d+)px$/.exec(raw.trim().toLowerCase());
		return match ? parseFloat(match[1]) : 0;
	}

	function explicitFieldWidth(el, css) {
		if (el === null || el === undefined || el.namespaceURI !== 'http://www.w3.org/1999/xhtml' ||
			typeof el.computedStyleMap !== 'function') return 0;
		if (Number(css.flexGrow) > 0) return 0;
		let styleMap = null;
		try { styleMap = el.computedStyleMap(); } catch (error) { return 0; }
		if (styleMap === null || styleMap === undefined || typeof styleMap.get !== 'function') return 0;
		const read = prop => {
			try { return styleMap.get(prop); } catch (error) { return null; }
		};
		const width = read('width');
		if (width === null || width === undefined || width.unit !== 'px' ||
			typeof width.value !== 'number' || !Number.isFinite(width.value)) return 0;
		let min = 0;
		const minRaw = read('min-width');
		if (minRaw !== null && minRaw !== undefined) {
			if (typeof minRaw.value === 'string' && minRaw.value.trim().toLowerCase() === 'auto') min = 0;
			else if (minRaw.unit === 'px' && typeof minRaw.value === 'number' && Number.isFinite(minRaw.value)) min = minRaw.value;
			else return 0;
		}
		let max = Infinity;
		const maxRaw = read('max-width');
		if (maxRaw !== null && maxRaw !== undefined) {
			if (typeof maxRaw.value === 'string' && maxRaw.value.trim().toLowerCase() === 'none') max = Infinity;
			else if (maxRaw.unit === 'px' && typeof maxRaw.value === 'number' && Number.isFinite(maxRaw.value)) max = maxRaw.value;
			else return 0;
		}
		let extra = 0;
		if (css.boxSizing === 'content-box') {
			extra = computedCssPx(css.paddingLeft) + computedCssPx(css.paddingRight)
				+ computedCssPx(css.borderLeftWidth) + computedCssPx(css.borderRightWidth);
		} else if (css.boxSizing !== 'border-box') return 0;
		const boxWidth = Math.max(min, Math.min(max, width.value)) + extra;
		if (!Number.isFinite(boxWidth)) return 0;
		const rounded = Math.round(boxWidth);
		return rounded >= FIELD_WIDTH_MIN && rounded <= FIELD_WIDTH_MAX ? rounded : 0;
	}

	const TOOLBAR_BUTTON_TOKENS = ['D8qCfW_button', 'D8qCfW_toolbar', 'D8qCfW_md', 'D8qCfW_sm'];
	const TOOLBAR_BUTTON_FILL = ['rgba(84,85,87,0.5)', 'rgba(84,85,87,0.502)', '#54555780'];
	const TOOLBAR_BUTTON_HOVER = ['rgba(84,85,87,0.6)', '#54555799'];
	// R271：stock Button outline hover 只接受 --dsw-alias-interactive-bg-hover 的浅/深两值。
	const STOCK_OUTLINE_HOVER_COLORS = [[38, 49, 72, 0.06], [255, 255, 255, 0.08]];
	function isHtmlButton(el) {
		return el !== null && el !== undefined && tagOf(el) === 'button' &&
			el.namespaceURI === 'http://www.w3.org/1999/xhtml';
	}
	function compactCssValue(raw) {
		return typeof raw === 'string' ? raw.replace(/\s+/g, '').toLowerCase() : '';
	}
	// 仅匹配 stock Button 的 toolbar variant：精确类名对 + 未覆写的主题变量 + stock 背景。
	function isStockToolbarButton(el, css) {
		if (!isHtmlButton(el) || css === null || css === undefined || typeof css.getPropertyValue !== 'function') return false;
		let className = '';
		try { className = typeof el.className === 'string' ? el.className : (attrOf(el, 'class') || ''); } catch (error) { return false; }
		const tokens = className.trim().split(/\s+/);
		if (!tokens.includes('D8qCfW_button') || !tokens.includes('D8qCfW_toolbar')) return false;
		for (let i = 0; i < tokens.length; i += 1) {
			if (!TOOLBAR_BUTTON_TOKENS.includes(tokens[i])) return false;
		}
		let fill = '', hover = '';
		try {
			fill = compactCssValue(css.getPropertyValue('--dsw-alias-button-tool-bar-fill'));
			hover = compactCssValue(css.getPropertyValue('--dsw-alias-button-tool-bar-hover'));
		} catch (error) { return false; }
		if (!TOOLBAR_BUTTON_FILL.includes(fill) || !TOOLBAR_BUTTON_HOVER.includes(hover)) return false;
		const background = compactCssValue(css.backgroundColor);
		return TOOLBAR_BUTTON_FILL.includes(background) || TOOLBAR_BUTTON_HOVER.includes(background);
	}
	const VISUAL_RGB_COLOR_PATTERN = /^rgba?\(\s*(\d+(?:\.\d+)?)\s*[,\s]\s*(\d+(?:\.\d+)?)\s*[,\s]\s*(\d+(?:\.\d+)?)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/;
	const VISUAL_SRGB_COLOR_PATTERN = /^color\(\s*srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+%?))?\s*\)$/;
	const VISUAL_HEX_COLOR_PATTERN = /^#([0-9a-f]{6})([0-9a-f]{2})?$/;
	function visualAlphaValue(raw) {
		if (raw === undefined || raw === null || raw === '') return 1;
		const text = String(raw).trim();
		const value = text.endsWith('%') ? Number(text.slice(0, -1)) / 100 : Number(text);
		return Number.isFinite(value) ? value : NaN;
	}
	// 只解析已计算的 CSS 颜色用于枚举比对；原始颜色文本永不进入消息。
	function parseVisualColor(raw) {
		if (typeof raw !== 'string') return null;
		const text = raw.trim().toLowerCase();
		if (text === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
		const rgb = VISUAL_RGB_COLOR_PATTERN.exec(text);
		if (rgb) {
			const a = visualAlphaValue(rgb[4]);
			if (!Number.isFinite(a)) return null;
			return { r: Number(rgb[1]), g: Number(rgb[2]), b: Number(rgb[3]), a };
		}
		const srgb = VISUAL_SRGB_COLOR_PATTERN.exec(text);
		if (srgb) {
			const a = visualAlphaValue(srgb[4]);
			if (!Number.isFinite(a)) return null;
			return { r: Number(srgb[1]) * 255, g: Number(srgb[2]) * 255, b: Number(srgb[3]) * 255, a };
		}
		const hex = VISUAL_HEX_COLOR_PATTERN.exec(text);
		if (hex) {
			return {
				r: parseInt(hex[1].slice(0, 2), 16),
				g: parseInt(hex[1].slice(2, 4), 16),
				b: parseInt(hex[1].slice(4, 6), 16),
				a: hex[2] ? parseInt(hex[2], 16) / 255 : 1
			};
		}
		return null;
	}
	function visualColorNear(color, r, g, b, a) {
		return color !== null && typeof color === 'object' &&
			Math.abs(color.r - r) <= 1 && Math.abs(color.g - g) <= 1 &&
			Math.abs(color.b - b) <= 1 && Math.abs(color.a - a) <= 0.006;
	}
	function outlineShadowLayers(raw) {
		const layers = [];
		let depth = 0, start = 0;
		for (let i = 0; i < raw.length; i += 1) {
			const ch = raw[i];
			if (ch === '(') depth += 1;
			else if (ch === ')') { if (depth > 0) depth -= 1; }
			else if (ch === ',' && depth === 0) {
				layers.push(raw.slice(start, i));
				start = i + 1;
			}
		}
		layers.push(raw.slice(start));
		return layers;
	}
	function outlineShadowPx(raw) {
		if (raw === '0' || raw === '-0' || raw === '+0') return 0;
		if (!/^[-+]?(?:\d+(?:\.\d+)?|\.\d+)px$/.test(raw)) return null;
		const value = parseFloat(raw);
		return Number.isFinite(value) ? value : null;
	}
	// R271：仅接受 stock outline 的 0 偏移/模糊 + hairline inset 内嵌描边，并把真实 inset 颜色映射为有限枚举；
	// 0.5px 声明边框经浏览器按设备像素量化后，DPR1/2 的 computed/typed 值均为 1px/0.5px，
	// 非整数 DPR（如平板 1.9）为 1 device px = max(1, floor(0.5*dpr))/dpr CSS px（0.526316px）；
	// 边框宽只接受明确 0.5、现有 1 与该设备量化宽度（容差 0.0001px）；
	// spread 取页面 --dsh-hairline-width（上限 1 CSS px），缺失时按可见文档 DPR 的上游公式回退 0.5px。
	function outlineDevicePixelRatio(el) {
		let dpr = 0;
		try {
			const doc = el !== null && el !== undefined ? el.ownerDocument : null;
			const view = doc !== null && doc !== undefined ? doc.defaultView : null;
			if (view !== null && view !== undefined && typeof view.devicePixelRatio === 'number') dpr = view.devicePixelRatio;
		} catch (error) { dpr = 0; }
		return Number.isFinite(dpr) && dpr > 0 ? dpr : 0;
	}
	function outlineDeviceHairlinePx(dpr) {
		if (!(dpr > 0)) return 0;
		const width = Math.max(1, Math.floor(0.5 * dpr)) / dpr;
		return Number.isFinite(width) && width > 0 && width <= 1 ? width : 0;
	}
	function outlineBorderWidthPx(el, raw) {
		const value = computedCssPx(raw);
		if (value <= 0) return 0;
		if (Math.abs(value - 0.5) <= 0.0001 || Math.abs(value - 1) <= 0.0001) return value;
		const quantized = outlineDeviceHairlinePx(outlineDevicePixelRatio(el));
		return quantized > 0 && Math.abs(value - quantized) <= 0.0001 ? value : 0;
	}
	function outlineHairlineMatches(el, css, spread) {
		if (css !== null && css !== undefined && typeof css.getPropertyValue === 'function') {
			let raw = '';
			try { raw = css.getPropertyValue('--dsh-hairline-width'); } catch (error) { raw = ''; }
			if (typeof raw === 'string' && raw.trim().length > 0) {
				const value = computedCssPx(raw);
				if (value > 0 && value <= 1) return Math.abs(spread - value) <= 0.001;
			}
		}
		const allowed = [0.5];
		const quantized = outlineDeviceHairlinePx(outlineDevicePixelRatio(el));
		if (quantized > 0) allowed.push(quantized);
		for (let i = 0; i < allowed.length; i += 1) {
			if (Math.abs(spread - allowed[i]) <= 0.001) return true;
		}
		return false;
	}
	function outlineBorderKind(el, css) {
		if (css === null || css === undefined) return null;
		const raw = typeof css.boxShadow === 'string' ? css.boxShadow.trim() : '';
		if (raw.length === 0 || raw.toLowerCase() === 'none') return null;
		const layers = outlineShadowLayers(raw);
		if (layers.length !== 1) return null;
		const layer = layers[0].trim();
		const match = /(rgba?\([^)]*\)|color\([^)]*\)|#[0-9a-fA-F]{3,8}|transparent)/i.exec(layer);
		if (match === null) return null;
		const color = parseVisualColor(match[1]);
		if (color === null) return null;
		const rest = (layer.slice(0, match.index) + ' ' + layer.slice(match.index + match[0].length)).trim();
		if (/rgba?\(|color\(|#|transparent/i.test(rest)) return null;
		const tokens = rest.length > 0 ? rest.toLowerCase().split(/\s+/) : [];
		let inset = 0;
		const lengths = [];
		for (let i = 0; i < tokens.length; i += 1) {
			if (tokens[i] === 'inset') { inset += 1; continue; }
			const px = outlineShadowPx(tokens[i]);
			if (px === null) return null;
			lengths.push(px);
		}
		if (inset !== 1 || lengths.length !== 4) return null;
		if (Math.abs(lengths[0]) > 0.0001 || Math.abs(lengths[1]) > 0.0001 || Math.abs(lengths[2]) > 0.0001) return null;
		if (!outlineHairlineMatches(el, css, lengths[3])) return null;
		if (color.a <= 0.001) return 'none';
		if (visualColorNear(color, 0, 0, 0, 0.12) || visualColorNear(color, 255, 255, 255, 0.16)) return '';
		if (visualColorNear(color, 0, 0, 0, 0.1) || visualColorNear(color, 255, 255, 255, 0.12)) return 'l2';
		if (visualColorNear(color, 236, 19, 19, 0.3) || visualColorNear(color, 242, 90, 90, 0.3)) return 'danger-soft';
		if (visualColorNear(color, 236, 19, 19, 1) || visualColorNear(color, 242, 90, 90, 1)) return 'danger';
		return null;
	}
	// 明确的 Button+outline 模块类；其它 D8qCfW_* variant/size 冲突一律拒绝；局部附加类留待几何/描边证明。
	function hasStockOutlineClasses(el) {
		let className = '';
		try { className = typeof el.className === 'string' ? el.className : (attrOf(el, 'class') || ''); } catch (error) { return false; }
		const tokens = className.trim().split(/\s+/);
		let button = false, outline = false, sizes = 0;
		for (let i = 0; i < tokens.length; i += 1) {
			const token = tokens[i];
			if (token.length === 0 || token.indexOf('D8qCfW_') !== 0) continue;
			if (token === 'D8qCfW_button') { button = true; continue; }
			if (token === 'D8qCfW_outline') { outline = true; continue; }
			if (token === 'D8qCfW_md' || token === 'D8qCfW_sm') { sizes += 1; continue; }
			return false;
		}
		return button && outline && sizes <= 1;
	}
	function outlineBorderMatchesStock(el, css) {
		if (css === null || css === undefined) return false;
		const sides = [
			['borderTopWidth', 'borderTopColor', 'borderTopStyle'],
			['borderRightWidth', 'borderRightColor', 'borderRightStyle'],
			['borderBottomWidth', 'borderBottomColor', 'borderBottomStyle'],
			['borderLeftWidth', 'borderLeftColor', 'borderLeftStyle']
		];
		for (let i = 0; i < sides.length; i += 1) {
			const widthRaw = css[sides[i][0]];
			const colorRaw = css[sides[i][1]];
			const styleRaw = css[sides[i][2]];
			const hasWidth = typeof widthRaw === 'string' && widthRaw.trim().length > 0;
			const hasColor = typeof colorRaw === 'string' && colorRaw.trim().length > 0;
			if (i === 0 && (!hasWidth || !hasColor)) return false;
			if (hasWidth && outlineBorderWidthPx(el, widthRaw) === 0) return false;
			if (hasColor) {
				const color = parseVisualColor(colorRaw);
				if (color === null || color.a > 0.001) return false;
			}
			if (typeof styleRaw === 'string' && styleRaw.trim().length > 0 && styleRaw.trim().toLowerCase() !== 'solid') return false;
		}
		return true;
	}
	function outlineFillMatchesStock(el, css) {
		const color = parseVisualColor(css.backgroundColor);
		if (color === null) return false;
		if (color.a <= 0.001) return true;
		if (isDisabled(el)) return false;
		for (let i = 0; i < STOCK_OUTLINE_HOVER_COLORS.length; i += 1) {
			const item = STOCK_OUTLINE_HOVER_COLORS[i];
			if (visualColorNear(color, item[0], item[1], item[2], item[3])) return true;
		}
		return false;
	}
	// R271：仅匹配 stock Button 的 outline variant：明确 Button+outline 模块类且无冲突 stock variant、
	// 0.5px 透明边框、0.5px inset 描边与受控颜色、透明或 stock hover 填充；局部附加类只在全部可证明时接受。
	function stockOutlineBorderOf(el, css) {
		if (!isHtmlButton(el) || css === null || css === undefined) return null;
		if (!hasStockOutlineClasses(el)) return null;
		if (!outlineBorderMatchesStock(el, css)) return null;
		const border = outlineBorderKind(el, css);
		if (border === null) return null;
		if (!outlineFillMatchesStock(el, css)) return null;
		return border;
	}
	function isStockOutlineButton(el, css) {
		return stockOutlineBorderOf(el, css) !== null;
	}

	function visualLeaf(node, css, el) {
		const size = visualPx(css.fontSize, 22);
		if (size < 10) return;
		const visual = node.visual || {};
		visual.size = size;
		const weight = Number(css.fontWeight);
		if (weight > 400) visual.weight = Math.min(700, Math.round(weight));
		const kind = node.kind;
		const ink = visualColor(css.color);
		const control = kind === 'button' || kind === 'link' || kind === 'textarea' || kind === 'text-input' || kind === 'select';
		if (control) {
			const fill = visualColor(css.backgroundColor, visual);
			const line = visualPx(css.lineHeight, 64) || Math.round(size * 1.25);
			// A multiline editor uses the native three-line height when no safe intrinsic height is available.
			if (kind !== 'textarea') {
				const explicit = explicitControlHeight(el, css);
				visual.height = explicit > 0 ? explicit : Math.max(20, Math.min(64, line + visualPx(css.paddingTop) + visualPx(css.paddingBottom)
					+ visualPx(css.borderTopWidth) + visualPx(css.borderBottomWidth)));
			}
			if (kind === 'text-input' && tagOf(el) === 'input') {
				const fieldWidth = explicitFieldWidth(el, css);
				if (fieldWidth > 0) visual.fieldWidth = fieldWidth;
			}
			visual.radius = visualPx(css.borderTopLeftRadius, 24);
			visual.pad = visualPx(css.paddingLeft, 24);
			if ((kind === 'button' || kind === 'link') && node.disabled === true) {
				const opacity = Number(css.opacity);
				if (Number.isFinite(opacity) && opacity >= 0.2 && opacity <= 1) {
					const disabledOpacity = Math.round(opacity * 100);
					if (disabledOpacity !== 40) visual.disabledOpacity = disabledOpacity;
				}
			}
			if (kind === 'link' || kind === 'button') {
				const outlineBorder = kind === 'button' ? stockOutlineBorderOf(el, css) : null;
				if (kind === 'button' && isStockToolbarButton(el, css)) visual.tone = 'toolbar';
				else if (outlineBorder !== null) {
					visual.tone = 'outline';
					if (outlineBorder !== '') visual.outlineBorder = outlineBorder;
				}
				else if (fill === 'brand') {
					visual.tone = 'primary';
					// Preserve contrasting light/dark ink without forwarding raw CSS or an arbitrary color.
					const rgb = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(css.color);
					if (rgb) visual.lightInk = Number(rgb[1]) * 299 + Number(rgb[2]) * 587 + Number(rgb[3]) * 114 >= 128000;
				}
				else if (ink === 'danger') visual.tone = 'danger';
				else if (ink === 'brand') visual.tone = 'brand';
				else if (fill) visual.tone = 'filled';
				else if (!visualPx(css.borderTopWidth) || !visualColor(css.borderTopColor)) visual.tone = 'ghost';
			}
		} else if (kind === 'notice') {
			if (plainNoticeText(el, css)) {
				visual.tone = ink === 'secondary' || ink === 'muted' || ink === 'brand' || ink === 'danger' ? ink : 'primary';
			} else {
				return;
			}
		} else if (kind === 'text' || kind === 'heading') {
			if (visualBadge(css)) {
				visual.tone = 'badge';
				visual.pad = visualPx(css.paddingLeft, 24);
				visual.radius = visualPx(css.borderTopLeftRadius, 24);
			} else if (ink === 'secondary' || ink === 'muted' || ink === 'brand' || ink === 'danger') {
				visual.tone = ink;
			}
		} else return;
		node.visual = visual;
	}

	// 用首次出现的序号标记相邻布局组，不产生新节点或改变动作 id。
	function arrangeVisualGroup(nodes, start, css, tag, parentCss, el, styles, growingRows) {
		const end = nodes.length;
		if (end === start || !css) return;
		const flex = visualFlex(css);
		const horizontal = flex && css.flexDirection === 'row';
		const first = nodes[start];
		if (tag === 'label' && end === start + 1 && flex && css.flexDirection === 'column' &&
			(first.kind === 'select' || first.kind === 'text-input' || first.kind === 'textarea')) {
			const hint = first.visual || (first.visual = {});
			hint.stack = true;
			hint.gap = visualPx(css.rowGap);
			const inRow = visualFlex(parentCss) && parentCss.flexDirection === 'row';
			const width = visualPx(css.maxWidth, 720) || (inRow ? visualPx(css.flexBasis, 720) : 0);
			if (width >= 96) hint.maxWidth = width;
			else if (inRow && first.kind === 'text-input' && css.maxWidth === 'none' && css.flexBasis === '0%' &&
				childElements(el.parentElement).length === 1) {
				// A single number editor in a non-stretch column has an intrinsic width. Only estimate this
				// narrow pattern, leaving explicit widths, ordinary rows and paired fields unchanged.
				const owner = styles.get(el.parentElement.parentElement);
				const control = childElements(el).find(child => tagOf(child) === 'input');
				if (visualFlex(owner) && owner.flexDirection === 'column' &&
					['start', 'flex-start', 'flow-start'].includes(owner.alignItems) &&
					control && inputTypeOf(control) === 'number' && hint.size) {
					hint.maxWidth = Math.max(96, hint.size * 12);
				}
			}
		}
		const panel = visualPx(css.borderTopLeftRadius) >= 4 && visualPx(css.borderLeftWidth) > 0 &&
			visualPx(css.borderRightWidth) > 0 && visualPx(css.paddingLeft) >= 4;
		const row = horizontal && end - start >= 2 && end - start <= 8;
		const pair = row && end - start === 2 && first.visual && first.visual.stack;
		if (!panel && !row) return;
		// 单层横排允许把上一层的同父叶子作为整体折行。先校验全行，避免半组被改写。
		const priorRow = first.visual && first.visual.row;
		let sameRow = !!priorRow;
		for (let i = start; i < end; i++) {
			const item = nodes[i];
			const hint = item.visual;
			if (hint && hint.panel) return;
			if (!row) continue;
			if (item.parentId !== first.parentId) return;
			if (pair ? !hint || !hint.stack || !['select', 'text-input'].includes(item.kind)
				: !['heading', 'text', 'button', 'link'].includes(item.kind)) return;
			if (hint && hint.row && (pair || panel || hint.stack || hint.pack)) return;
			if (!hint || hint.row !== priorRow) sameRow = false;
		}
		// 仅有一个已有子行的包裹层不能凭空产生嵌套。
		if (row && sameRow) return;
		for (let i = start; i < end; i++) {
			const hint = nodes[i].visual || (nodes[i].visual = {});
			if (row) {
				if (hint.row) {
					hint.pack = hint.row;
					hint.packGap = hint.gap;
					if (hint.spread) hint.packSpread = true;
					if (growingRows.has(hint.row)) hint.packGrow = true;
					delete hint.spread;
				}
				hint.gap = visualPx(css.columnGap);
				hint.row = start + 1;
				if (css.justifyContent === 'space-between') hint.spread = true;
			}
			if (panel) {
				hint.panel = start + 1;
				hint.inset = visualPx(css.paddingLeft, 24);
			}
		}
		// 只在本次扫描里保留伸展意图。普通行不发送任何子组字段。
		if (row && Number(css.flexGrow) > 0) growingRows.add(start + 1);
	}

	const COMPOUND_WRAPPER_TAGS = new Set(['div', 'span', 'p', 'strong', 'em', 'label', 'b', 'i', 'u', 'small', 'mark', 'code', 'kbd', 's', 'time', 'abbr', 'sub', 'sup', 'br']);
	const COMPOUND_BLOCKED_ATTRS = Object.freeze(['formaction', 'formmethod', 'formtarget', 'formnovalidate', 'onclick', 'onchange', 'oninput', 'onsubmit', 'onkeydown', 'onkeyup', 'onfocus', 'onblur', 'onmousedown', 'onmouseup', 'onpointerdown', 'onpointerup']);
	function hasCompoundBlockedAttr(el) { for (let i = 0; i < COMPOUND_BLOCKED_ATTRS.length; i += 1) if (attrOf(el, COMPOUND_BLOCKED_ATTRS[i]) !== null) return true; return false; }
	function hasCompoundInteractiveDescendant(el, depth) { if (depth > 24) return false; const list = childElements(el); for (let i = 0; i < list.length; i += 1) { const child = list[i], tag = tagOf(child); if (tag === 'input' || tag === 'select' || tag === 'textarea' || tag === 'button' || tag === 'a' || roleOf(child) !== '' || attrOf(child, 'tabindex') !== null || attrOf(child, 'contenteditable') !== null || hasCompoundInteractiveDescendant(child, depth + 1)) return true; } return false; }

	function linkPolicyReason(el) {
		if (attrOf(el, 'download') !== null) return 'download-link';
		if ((attrOf(el, 'target') || '').trim().toLowerCase() === '_blank') return 'new-window-link';
		return isUnsafeHref(attrOf(el, 'href')) ? 'unsafe-link' : '';
	}

	function classifyElement(el, projectRange, projectCompound) {
		const tag = tagOf(el);
		const roleRaw = (attrOf(el, 'role') || '').trim().toLowerCase().split(/\s+/)[0] || '';

		if (tag === 'input') {
			const type = inputTypeOf(el);
			if (type === 'hidden') return { skip: true };
			if (type === 'file') return { kind: 'unsupported', hard: true, reason: 'file-input' };
			if (projectRange && (type === 'radio' || roleRaw === 'radio')) return { kind: 'checkbox', flags: ['radio'] };
			if (roleRaw === 'switch') return { kind: 'switch' };
			if (type === 'checkbox') return { kind: 'checkbox' };
			if (type === 'radio') return { kind: 'checkbox', flags: ['radio'] };
			if (type === 'range') {
				const fields = projectRange ? rangeFields(el) : null;
				return fields || { kind: 'unsupported', reason: 'slider' };
			}
			if (type === 'image') return { kind: 'unsupported', reason: 'image' };
			if (type === 'button' || type === 'submit' || type === 'reset') return { kind: 'button' };
			if (type === 'text' || type === 'search' || type === 'email' || type === 'url' || type === 'tel' || type === 'number' || type === 'password') {
				return { kind: 'text-input' };
			}
			return { kind: 'unsupported', reason: 'input-type' };
		}
		if (projectRange && roleRaw === 'radio') return { kind: 'checkbox', flags: ['radio'] };
		if (tag === 'textarea') return { kind: 'textarea' };
		if (tag === 'details' && !roleRaw && attrOf(el, 'contenteditable') === null) {
			const summary = childElements(el)[0];
			if (tagOf(summary) !== 'summary' || attrOf(summary, 'contenteditable') !== null || isHiddenElement(summary, null)) {
				return { kind: 'unsupported', hard: true, reason: 'complex-disclosure' };
			}
			if (projectCompound ? hasCompoundInteractiveDescendant(summary, 0) : hasInteractiveDescendant(summary, 0)) {
				if (!projectCompound) return { kind: 'unsupported', hard: true, reason: 'complex-disclosure' };
				return { kind: 'disclosure', summary, compound: true };
			}
			return { kind: 'disclosure', summary };
		}
		if (tag === 'select') {
			if (isMultipleSelect(el)) return { kind: 'unsupported', hard: true, reason: 'multiple-select' };
			return { kind: 'select' };
		}
		if (tag === 'button') {
			if (roleRaw === 'switch') return { kind: 'switch' };
			if (roleRaw === 'checkbox') return { kind: 'checkbox' };
			return { kind: 'button' };
		}
		if (tag === 'a') {
			const href = attrOf(el, 'href');
			if (href === null && roleRaw !== 'link' && roleRaw !== 'button') return { kind: 'text' };
			const reason = linkPolicyReason(el);
			if (reason) return { kind: 'unsupported', hard: true, reason };
			return { kind: roleRaw === 'button' ? 'button' : 'link' };
		}
		if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4' || tag === 'h5' || tag === 'h6') {
			return { kind: 'heading', level: Number(tag.charAt(1)) };
		}
		if (tag === 'ul' || tag === 'ol') return { kind: 'list' };
		if (tag === 'li') return { kind: 'list-item' };
		if (tag === 'section' || tag === 'fieldset') return { kind: 'section' };
		if (tag === 'svg') return { kind: 'unsupported', hard: true, reason: 'svg' };
		if (tag === 'img') return { kind: 'unsupported', reason: 'image' };
		if (tag === 'hr') return { kind: 'skip' };
		if (tag === 'progress' || tag === 'meter') return { kind: 'loading' };
		if (HARD_TAGS.has(tag)) return { kind: 'unsupported', hard: true, reason: 'tag' };
		if (tag === 'label') {
			return hasInteractiveDescendant(el, 0) ? { flatten: true } : { kind: 'text' };
		}

		const contentEditable = attrOf(el, 'contenteditable');
		if (contentEditable !== null && contentEditable.trim().toLowerCase() !== 'false') {
			return { kind: 'unsupported', hard: true, reason: 'contenteditable' };
		}
		if (attrOf(el, 'aria-modal') === 'true') return { kind: 'unsupported', hard: true, reason: 'modal' };

		if (roleRaw.length > 0) {
			if (roleRaw === 'presentation' || roleRaw === 'none') return { skip: true };
			if (HARD_ROLES.has(roleRaw)) return { kind: 'unsupported', hard: true, reason: 'role' };
			if (roleRaw === 'heading') {
				const rawLevel = Number(attrOf(el, 'aria-level'));
				const level = Number.isFinite(rawLevel) && rawLevel >= 1 && rawLevel <= 6 ? Math.floor(rawLevel) : 2;
				return { kind: 'heading', level };
			}
			if (roleRaw === 'region' || roleRaw === 'group') return { kind: 'section' };
			if (roleRaw === 'list') return { kind: 'list' };
			if (roleRaw === 'listitem') return { kind: 'list-item' };
			if (roleRaw === 'switch') return { kind: 'switch' };
			if (roleRaw === 'checkbox') return { kind: 'checkbox' };
			if (roleRaw === 'radio') return { kind: 'checkbox', flags: ['radio'] };
			if (roleRaw === 'button') return { kind: 'button' };
			if (roleRaw === 'link') return { kind: 'link' };
			if (roleRaw === 'status' || roleRaw === 'note') return { kind: 'notice' };
			if (roleRaw === 'alert') return { kind: 'error' };
			if (roleRaw === 'progressbar') return { kind: 'loading' };
			if (roleRaw === 'separator') return { kind: 'skip' };
			if (roleRaw === 'textbox' || roleRaw === 'searchbox') return { kind: 'unsupported', hard: true, reason: 'custom-textbox' };
			if (KNOWN_ROLES.has(roleRaw)) return { kind: 'unsupported', reason: 'role' };
			return { kind: 'unsupported', reason: 'unknown-role' };
		}

		const live = (attrOf(el, 'aria-live') || '').trim().toLowerCase();
		if (live === 'polite' || live === 'assertive') return { kind: 'notice' };
		if (attrOf(el, 'aria-busy') === 'true') return { kind: 'loading' };
		if (tag.includes('-')) return { kind: 'unsupported', reason: 'custom-element' };
		if (TEXT_TAGS.has(tag)) {
			if (hasInteractiveDescendant(el, 0)) return { flatten: true };
			return { kind: 'text' };
		}
		if (NEUTRAL_TAGS.has(tag)) return { kind: 'neutral' };
		return { kind: 'unsupported', reason: 'tag' };
	}

	function resolveLabelledBy(doc, ids) {
		if (typeof ids !== 'string' || ids.trim().length === 0) return '';
		const parts = ids.trim().split(/\s+/).slice(0, 4);
		const texts = [];
		for (let i = 0; i < parts.length; i += 1) {
			const id = parts[i];
			if (id.length === 0 || typeof doc.getElementById !== 'function') continue;
			let target = null;
			try { target = doc.getElementById(id); } catch (error) { target = null; }
			if (target !== null && target !== undefined) {
				const value = ownTextOf(target, 0);
				if (value.length > 0) texts.push(value);
			}
		}
		return clipText(texts.join(' '));
	}

	function resolveLabel(doc, el, kind, source) {
		const ariaLabel = clipText(attrOf(el, 'aria-label'));
		if (ariaLabel.length > 0) return ariaLabel;
		const labelledBy = resolveLabelledBy(doc, attrOf(el, 'aria-labelledby'));
		if (labelledBy.length > 0) return labelledBy;
		if (el.labels !== null && el.labels !== undefined && typeof el.labels.length === 'number') {
			const parts = [];
			for (let i = 0; i < el.labels.length && i < 2; i += 1) {
				const labelEl = el.labels[i];
				const value = labelEl !== null && labelEl !== undefined ? ownTextOf(labelEl, 0) : '';
				if (value.length > 0) parts.push(value);
			}
			if (parts.length > 0) return clipText(parts.join(' '));
		}
		let parent = el.parentElement;
		let depth = 0;
		while (parent !== null && parent !== undefined && depth < 3) {
			if (tagOf(parent) === 'label') {
				const value = ownTextOf(parent, 0);
				if (value.length > 0) return kind === 'button' || kind === 'link' ? '' : value;
			}
			parent = parent.parentElement;
			depth += 1;
		}
		if (kind === 'button' || kind === 'link' || kind === 'heading' || kind === 'text') {
			return clipText(el.textContent);
		}
		if (kind === 'switch' || kind === 'checkbox' || kind === 'radio') {
			const near = nearbyLabelOf(el);
			if (near.length > 0) return near;
			const tag = tagOf(el);
			const role = roleOf(el);
			if (tag === 'button' || (tag !== 'input' && (role === 'switch' || role === 'checkbox'))) {
				const own = ownTextOf(el, 0);
				if (own.length > 0 && own.length <= 120) return clipText(own);
			}
		} else if (kind === 'slider' || kind === 'select' || kind === 'text-input' || kind === 'textarea') {
			const near = nearbyLabelOf(el);
			if (near.length > 0) return near;
			if (kind === 'text-input' || kind === 'textarea') {
				const placeholder = clipText(attrOf(el, 'placeholder'));
				if (placeholder.length > 0) {
					if (source) source.placeholderOnly = true;
					return placeholder;
				}
			}
		}
		const title = clipText(attrOf(el, 'title'));
		if (title.length > 0) return title;
		return '';
	}

	function resolveDescription(doc, el) {
		const describedBy = resolveLabelledBy(doc, attrOf(el, 'aria-describedby'));
		if (describedBy.length > 0) return describedBy;
		return clipText(attrOf(el, 'title'));
	}

	function isMultipleSelect(el) {
		return el.multiple === true || attrOf(el, 'multiple') !== null;
	}

	function optionDisabled(option) {
		const group = option.parentElement;
		return isDisabled(option) || (tagOf(group) === 'optgroup' && isDisabled(group));
	}

	function optionsOfSelect(el) {
		const raw = [];
		if (el.options !== undefined && el.options !== null && typeof el.options.length === 'number') {
			for (let i = 0; i < el.options.length; i += 1) raw.push(el.options[i]);
		} else {
			const walk = (parent) => {
				const children = childElements(parent);
				for (let i = 0; i < children.length; i += 1) {
					const child = children[i];
					const tag = tagOf(child);
					if (tag === 'option') raw.push(child);
					else if (tag === 'optgroup') walk(child);
				}
			};
			walk(el);
		}
		return raw;
	}

	function readOptions(el) {
		const raw = optionsOfSelect(el);
		if (raw.length === 0) return null;
		if (raw.length > LIMITS.maxOptions) return { overLimit: true };
		const options = [];
		const selectedIndex = typeof el.selectedIndex === 'number' ? el.selectedIndex : -1;
		for (let i = 0; i < raw.length; i += 1) {
			const option = raw[i];
			if (option === null || option === undefined) continue;
			const rawValue = typeof option.value === 'string' ? option.value : (attrOf(option, 'value') !== null ? attrOf(option, 'value') : '');
			// Values are action identifiers. Truncation can point to another option.
			if (rawValue.length > 512) return { overLimit: true };
			const label = clipText(attrOf(option, 'label') !== null ? attrOf(option, 'label') : option.textContent);
			const selected = typeof option.selected === 'boolean' ? option.selected : (attrOf(option, 'selected') !== null || i === selectedIndex);
			const disabled = optionDisabled(option);
			const row = {
				value: rawValue,
				label: label.length > 0 ? label : rawValue,
				disabled: disabled === true,
				selected: selected === true
			};
			options.push(row);
		}
		return { options };
	}

	function parseActionSeq(value) {
		return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;
	}

	function createCompatUi(env) {
		const source = env !== null && typeof env === 'object' ? env : {};
		const win = source.window !== undefined ? source.window
			: (typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : null));
		const doc = source.document !== undefined ? source.document : (win !== null ? win.document : null);
		const loc = source.location !== undefined ? source.location : (win !== null ? win.location : null);
		const MutationObserverCtor = source.MutationObserver !== undefined ? source.MutationObserver
			: (win !== null ? win.MutationObserver : undefined);
		const rawRaf = source.requestAnimationFrame !== undefined ? source.requestAnimationFrame
			: (win !== null && typeof win.requestAnimationFrame === 'function' ? win.requestAnimationFrame : null);
		const rawCancelRaf = source.cancelAnimationFrame !== undefined ? source.cancelAnimationFrame
			: (win !== null && typeof win.cancelAnimationFrame === 'function' ? win.cancelAnimationFrame : null);
		const rawTimeout = source.setTimeout !== undefined ? source.setTimeout
			: (typeof setTimeout === 'function' ? setTimeout : null);
		const rawClearTimeout = source.clearTimeout !== undefined ? source.clearTimeout
			: (typeof clearTimeout === 'function' ? clearTimeout : null);
		const rawComputedStyle = source.getComputedStyle !== undefined ? source.getComputedStyle
			: (win !== null && typeof win.getComputedStyle === 'function' ? win.getComputedStyle : null);

		const raf = typeof rawRaf === 'function' ? (callback) => rawRaf.call(win, callback) : null;
		const cancelRaf = typeof rawCancelRaf === 'function' ? (id) => rawCancelRaf.call(win, id) : null;
		const timeoutFn = typeof rawTimeout === 'function' ? (callback, ms) => rawTimeout.call(win, callback, ms) : null;
		const clearTimeoutFn = typeof rawClearTimeout === 'function' ? (id) => rawClearTimeout.call(win, id) : null;
		const computedStyleFn = typeof rawComputedStyle === 'function' ? (el) => rawComputedStyle.call(win, el) : null;
		const MutationObserverFn = typeof MutationObserverCtor === 'function' ? MutationObserverCtor : null;
		// A replacement at the same DOM path must not accept callbacks owned by the retired element.
		// Weak keys keep identity stable during value/label updates without retaining detached controls.
		const instances = new WeakMap();
		const pendingEdits = new WeakMap();
		const editTokens = new WeakMap();
		let nextInstance = 0;
		let nextEditToken = 0;
		function instanceOf(el) {
			if (!instances.has(el)) instances.set(el, ++nextInstance);
			return instances.get(el);
		}
		const wireProjection = source.checkboxAsSwitch !== undefined
			? source.checkboxAsSwitch === true
			: wireCheckboxAsSwitch === true;

		const state = {
			seen: false,
			enabled: false,
			status: 'idle',
			reason: '',
			surfaceId: '',
			generation: 0,
			seq: 0,
			rev: 0,
			origin: '',
			expectedOrigin: '',
			sinkName: PROXY_GLOBAL,
			includeBounds: false,
			includeLayout: false,
			nativeLayout: false,
			computedVisibility: true,
			root: null,
			observer: null,
			observedTarget: null,
			observedSprite: null,
			waitingRoot: false,
			rafId: null,
			timerId: null,
			dirty: false,
			nodes: [],
			nodeElements: new Map(),
			nodeKinds: new Map(),
			canonicalById: new Map(),
			lastStatus: '',
			lastReason: '',
			pushAvailable: false,
			pushCount: 0,
			scanCount: 0,
			actionCount: 0
		};

		function topFrameError() {
			if (win === null || win === undefined || doc === null || doc === undefined) return 'no-window';
			try {
				if (win.top !== win) return 'not-top-frame';
			} catch (error) {
				return 'not-top-frame';
			}
			try {
				if (win.frameElement !== null && win.frameElement !== undefined) return 'not-top-frame';
			} catch (error) {
				return 'not-top-frame';
			}
			const origin = loc !== null && loc !== undefined && typeof loc.origin === 'string' ? loc.origin : '';
			if (origin.length === 0 || origin === 'null') return 'invalid-origin';
			return '';
		}

		function findRoot() {
			if (doc === null || doc === undefined) return null;
			let root = null;
			try {
				if (typeof doc.querySelector === 'function') root = doc.querySelector(ROOT_SELECTOR);
			} catch (error) {
				root = null;
			}
			if (root === null || root === undefined) return null;
			if (root.ownerDocument !== undefined && root.ownerDocument !== null && root.ownerDocument !== doc) return null;
			return root;
		}

		function findSink() {
			const name = state.sinkName;
			if (typeof name !== 'string' || name.length === 0) return null;
			const holders = [win];
			if (typeof globalThis !== 'undefined' && globalThis !== win) holders.push(globalThis);
			for (let i = 0; i < holders.length; i += 1) {
				const holder = holders[i];
				if (holder === null || holder === undefined) continue;
				let value = null;
				try { value = holder[name]; } catch (error) { value = null; }
				if (value !== null && value !== undefined && typeof value === 'object' && typeof value.compatPush === 'function') return value;
			}
			return null;
		}

		function pushMessage(message) {
			const sink = findSink();
			if (sink === null) {
				state.pushAvailable = false;
				return false;
			}
			state.pushAvailable = true;
			let text = '';
			try { text = JSON.stringify(message); } catch (error) { return false; }
			try {
				sink.compatPush(text);
				state.pushCount += 1;
				return true;
			} catch (error) {
				return false;
			}
		}

		function baseEnvelope(type) {
			const envelope = {
				v: PROTOCOL_VERSION,
				type,
				surfaceId: state.surfaceId,
				generation: state.generation,
				rev: state.rev,
				status: state.status
			};
			if (type !== 'ack') envelope.seq = ++state.seq;
			if (state.reason.length > 0 && state.status !== 'ready') envelope.fallbackReason = state.reason;
			return envelope;
		}

		function emitTree(nodes) {
			const message = baseEnvelope(MESSAGE_TYPES.tree);
			message.nodes = nodes;
			if (state.status === 'unsupported' && state.reason.length > 0) message.fallbackReason = state.reason;
			pushMessage(message);
			return message;
		}

		function emitPatch(upserts, removedIds) {
			const message = baseEnvelope(MESSAGE_TYPES.patch);
			message.upserts = upserts;
			message.removedIds = removedIds;
			pushMessage(message);
			return message;
		}

		function emitAck(seq, accepted, error, editTicket) {
			const message = {
				v: PROTOCOL_VERSION,
				type: MESSAGE_TYPES.ack,
				surfaceId: state.surfaceId,
				generation: state.generation,
				// R54-1：ack 与 tree/patch 同信封，必须带 rev；缺 rev 会被 ArkTS 信封校验判 invalid-rev 并整面回退。
				rev: state.rev,
				seq,
				accepted: accepted === true
			};
			if (accepted !== true && typeof error === 'string' && error.length > 0) message.error = error;
			if (typeof editTicket === 'number' && Number.isSafeInteger(editTicket) && editTicket > 0) message.editTicket = editTicket;
			pushMessage(message);
		}

		function buildNodeFields(el, kindInfo, docRef, computedStyle, iconEnabled) {
			const kind = kindInfo.kind;
			const tag = tagOf(el);
			const node = { kind };
			let label = '';
			let text = '';
			let a11yLabel = '';
			if (kind === 'heading' || kind === 'text' || kind === 'notice' || kind === 'error' || kind === 'loading') {
				text = clipText(el.textContent);
				label = clipText(attrOf(el, 'aria-label'));
				if (text.length === 0) text = label;
				if (text.length > 0) node.text = text;
				if (kind === 'heading') {
					const level = kindInfo.level >= 1 && kindInfo.level <= 6 ? kindInfo.level : 2;
					node.level = level;
				}
			} else if (kind === 'section' || kind === 'list') {
				label = clipText(attrOf(el, 'aria-label'));
				const labelledBy = resolveLabelledBy(docRef, attrOf(el, 'aria-labelledby'));
				if (label.length === 0 && labelledBy.length > 0) label = labelledBy;
			} else if (kind === 'list-item') {
				label = clipText(attrOf(el, 'aria-label'));
				if (label.length === 0 && childElements(el).length === 0) text = clipText(el.textContent);
			} else if (kind === 'button' || kind === 'link') {
				const compoundHeader = typeof kindInfo.headerLabel === 'string' ? kindInfo.headerLabel : null;
				a11yLabel = compoundHeader !== null && compoundHeader.length > 0
					? (clipText(attrOf(el, 'aria-label')) || resolveLabelledByExplicit(docRef, attrOf(el, 'aria-labelledby'), computedStyle) || compoundHeader)
					: resolveAccessibleLabel(docRef, el, kind, kindInfo, computedStyle);
				const visibleLabel = compoundHeader !== null ? compoundHeader : textOf(el, 'visual', computedStyle);
				label = visibleLabel || a11yLabel || (kindInfo.resolvedLabel ?? '');
				if (iconEnabled === true && kind === 'button' && tag === 'button' &&
					visibleLabel.length === 0 && a11yLabel.length > 0) {
					const icon = nativeButtonIcon(el, docRef, computedStyle);
					if (icon.length > 0) {
						node.visual = { icon };
						label = '';
					}
				}
				if (tag === 'summary') {
					const details = el.parentElement;
					const disclosureOpen = detailsOpen(details);
					label = clipText((disclosureOpen ? '▾ ' : '▸ ') + label);
					if (kind === 'button' && iconEnabled === true && tagOf(details) === 'details' && childElements(details)[0] === el) {
						const visual = node.visual || (node.visual = {});
						visual.disclosureOpen = disclosureOpen;
						if (summaryChevronMatched(el, computedStyle)) visual.disclosureChevron = true;
					}
				}
				if (kind === 'link') {
					const href = (attrOf(el, 'href') || '').trim().toLowerCase();
					node.hrefKind = href.startsWith('http://') || href.startsWith('https://') ? 'external' : 'internal';
				}
			} else if (kind === 'select') {
				const legacyLabel = kindInfo.resolvedLabel ?? resolveLabel(docRef, el, kind);
				const visibleLabel = associatedLabelText(el, kind, 'visual', computedStyle);
				label = visibleLabel.length > 0 ? visibleLabel : legacyLabel;
				a11yLabel = resolveAccessibleLabel(docRef, el, kind, kindInfo, computedStyle);
				const parsed = kindInfo.selectOptions;
				if (parsed) {
					node.options = parsed.options;
					let selectedValue = '';
					let selectedIndex = typeof el.selectedIndex === 'number' ? el.selectedIndex : -1;
					for (let i = 0; i < parsed.options.length; i += 1) {
						if (parsed.options[i].selected) { selectedValue = parsed.options[i].value; if (selectedIndex < 0) selectedIndex = i; }
					}
					if (selectedValue.length === 0 && selectedIndex >= 0 && selectedIndex < parsed.options.length) {
						selectedValue = parsed.options[selectedIndex].value;
					}
					node.value = selectedValue;
					node.selected = selectedValue;
					if (selectedIndex >= 0) node.selectedIndex = selectedIndex;
				}
			} else if (kind === 'slider') {
				const legacyLabel = kindInfo.resolvedLabel ?? resolveLabel(docRef, el, kind);
				const visibleLabel = associatedLabelText(el, kind, 'visual', computedStyle);
				label = visibleLabel.length > 0 ? visibleLabel : legacyLabel;
				a11yLabel = resolveAccessibleLabel(docRef, el, kind, kindInfo, computedStyle);
				node.min = kindInfo.min;
				node.max = kindInfo.max;
				node.step = kindInfo.step;
				node.value = kindInfo.value;
			} else if (kind === 'text-input' || kind === 'textarea') {
				const legacyLabel = kindInfo.resolvedLabel ?? resolveLabel(docRef, el, kind);
				const visibleLabel = associatedLabelText(el, kind, 'visual', computedStyle);
				label = visibleLabel.length > 0 ? visibleLabel : legacyLabel;
				a11yLabel = resolveAccessibleLabel(docRef, el, kind, kindInfo, computedStyle);
				const type = tag === 'input' ? inputTypeOf(el) : '';
				const secret = tag === 'input' && isSecretInput(el, type);
				if (secret) node.secret = true;
				else if (typeof el.value === 'string') node.value = clipRaw(el.value, LIMITS.maxText);
				else if (attrOf(el, 'value') !== null) node.value = clipRaw(attrOf(el, 'value'), LIMITS.maxText);
				if (iconEnabled === true && kind === 'text-input' && type === 'number' && !secret &&
					el.namespaceURI === 'http://www.w3.org/1999/xhtml' &&
					typeof node.value === 'string' && /^\d*$/.test(node.value)) {
					const minRaw = attrOf(el, 'min');
					const stepRaw = attrOf(el, 'step');
					const maxRaw = attrOf(el, 'max');
					const minNum = minRaw !== null ? Number(minRaw) : NaN;
					const minOk = Number.isSafeInteger(minNum) && minNum >= 0 && String(minNum) === minRaw;
					const stepOk = stepRaw === null || stepRaw === '1';
					let maxOk = maxRaw === null;
					if (!maxOk) {
						const maxNum = Number(maxRaw);
						maxOk = Number.isSafeInteger(maxNum) && String(maxNum) === maxRaw && maxNum >= minNum;
					}
					if (minOk && stepOk && maxOk) node.integerInput = true;
				}
				const placeholder = clipText(attrOf(el, 'placeholder'));
				if (placeholder.length > 0) node.placeholder = placeholder;
				if (isReadOnly(el)) node.readOnly = true;
				if (isRequired(el)) node.required = true;
				if (isInvalid(el)) node.invalid = true;
			} else if (kind === 'radio') {
				const legacyLabel = kindInfo.resolvedLabel ?? resolveLabel(docRef, el, 'radio');
				const visibleLabel = associatedLabelText(el, kind, 'visual', computedStyle);
				label = visibleLabel.length > 0 ? visibleLabel : legacyLabel;
				a11yLabel = resolveAccessibleLabel(docRef, el, kind, kindInfo, computedStyle);
				node.checked = typeof el.checked === 'boolean' ? el.checked : false;
				node.radioGroup = kindInfo.radioGroup;
				if (kindInfo.radioRequired === true) node.required = true;
			} else if (kind === 'switch' || kind === 'checkbox') {
				const legacyLabel = kindInfo.resolvedLabel ?? resolveLabel(docRef, el, kind);
				const visibleLabel = associatedLabelText(el, kind, 'visual', computedStyle);
				label = visibleLabel.length > 0 ? visibleLabel : legacyLabel;
				a11yLabel = resolveAccessibleLabel(docRef, el, kind, kindInfo, computedStyle);
				node.checked = checkedOf(el) === true;
				if (kindInfo.flags !== undefined && kindInfo.flags.includes('radio')) node.radio = true;
			} else if (kind === 'unsupported') {
				node.unsupported = true;
				node.reason = kindInfo.reason || 'unknown';
			}

			if (label.length > 0) node.label = label;
			if (a11yLabel.length > 0 && a11yLabel !== label) node.a11yLabel = a11yLabel;
			if (text.length > 0 && node.text === undefined) node.text = text;
			if (kind === 'radio') node.disabled = isRadioDisabled(el);
			else if (INTERACTIVE.has(kind)) node.disabled = isDisabled(el);
			if (state.nativeLayout && kindInfo.placeholderOnly) node.visual = { placeholderOnly: true, stack: true };

			const description = resolveDescription(docRef, el);
			if (description.length > 0) {
				node.description = description;
				if (state.nativeLayout && kind === 'select' && !attrOf(el, 'aria-describedby')) {
					node.visual = { titleOnly: true };
				}
			}

			if (state.includeLayout === true) {
				node.layout = { dir: kind === 'list-item' ? 'row' : 'col' };
			}
			if (state.includeBounds === true && typeof el.getBoundingClientRect === 'function') {
				try {
					const rect = el.getBoundingClientRect();
					if (rect !== null && rect !== undefined) {
						node.bounds = {
							x: Math.round(Number(rect.x) || 0),
							y: Math.round(Number(rect.y) || 0),
							w: Math.round(Number(rect.width) || 0),
							h: Math.round(Number(rect.height) || 0)
						};
					}
				} catch (error) { /* 调试模式下的几何读取失败不影响语义树 */ }
			}
			return node;
		}

		const RADIO_ARIA_BLOCKED = Object.freeze([
			'aria-checked', 'aria-pressed', 'aria-selected', 'aria-expanded',
			'aria-activedescendant', 'aria-controls', 'aria-owns',
			'aria-multiselectable', 'aria-orientation', 'aria-valuenow',
			'aria-valuemin', 'aria-valuemax', 'aria-valuetext'
		]);
		const RADIO_CONTROL_SELECTOR = 'input[name],select[name],textarea[name],button[name],[role][name]';
		const RADIO_CONTROL_LIMIT = 2048;

		function hasRadioAriaOverride(el) {
			for (let i = 0; i < RADIO_ARIA_BLOCKED.length; i += 1) {
				if (attrOf(el, RADIO_ARIA_BLOCKED[i]) !== null) return true;
			}
			return false;
		}

		function radioFormPath(form) {
			const parts = [];
			let current = form;
			let guard = 0;
			while (current !== null && current !== undefined && guard <= 64) {
				const parent = current.parentElement;
				if (parent === null || parent === undefined) return null;
				const siblings = childElements(parent);
				let index = -1;
				for (let i = 0; i < siblings.length; i += 1) {
					if (siblings[i] === current) { index = i; break; }
				}
				if (index < 0) return null;
				parts.push(index.toString(36));
				if (doc !== null && doc !== undefined && parent === doc.documentElement) return parts.reverse().join('.');
				current = parent;
				guard += 1;
			}
			return null;
		}

		const radioFormKeys = new WeakMap();
		let nextRadioFormKey = 0;
		function radioFormIdentity(form) {
			const existing = radioFormKeys.get(form);
			if (existing !== undefined) return existing;
			let basis = 'anon';
			const formId = attrOf(form, 'id');
			if (formId !== null && formId.length > 0) basis = 'id:' + formId;
			else {
				const formName = attrOf(form, 'name');
				if (formName !== null && formName.length > 0) basis = 'name:' + formName;
			}
			nextRadioFormKey += 1;
			const identity = basis + '#' + nextRadioFormKey.toString(36);
			radioFormKeys.set(form, identity);
			return identity;
		}

		function radioFormScope(el) {
			let hasProperty = false;
			let form = null;
			try {
				hasProperty = el.form !== undefined;
				if (hasProperty) form = el.form;
			} catch (error) {
				return null;
			}
			if (!hasProperty) {
				const formAttr = attrOf(el, 'form');
				if (formAttr !== null && formAttr.length > 0) {
					if (doc !== null && doc !== undefined && typeof doc.getElementById === 'function') {
						try {
							const found = doc.getElementById(formAttr);
							if (found !== null && found !== undefined && tagOf(found) === 'form') form = found;
						} catch (error) { form = null; }
					}
				} else {
					let current = el.parentElement;
					let depth = 0;
					while (current !== null && current !== undefined && depth < 64) {
						if (tagOf(current) === 'form') { form = current; break; }
						current = current.parentElement;
						depth += 1;
					}
				}
			}
			if (form === null || form === undefined) return { form: null, scopeKey: 'doc' };
			if (typeof form !== 'object' || tagOf(form) !== 'form') return null;
			const formDoc = form.ownerDocument;
			if (formDoc !== undefined && formDoc !== null && formDoc !== doc) return null;
			if (typeof form.isConnected === 'boolean' && form.isConnected !== true) return null;
			const path = radioFormPath(form);
			if (path === null) return null;
			return { form, scopeKey: 'form:' + radioFormIdentity(form) };
		}

		function radioGroupIdOf(scopeKey, name) {
			const key = 'dshm-radio|' + scopeKey + '|' + name;
			const first = hash32(key).toString(36);
			const second = hash32(key + '|dshm-radio-group').toString(36);
			return ('rg-' + first + second).slice(0, 15);
		}

		function radioElementInRoot(el, root) {
			if (el === null || el === undefined || root === null || root === undefined) return false;
			if (el === root) return true;
			if (typeof root.contains === 'function') {
				try { return root.contains(el) === true; } catch (error) { return false; }
			}
			let current = el.parentElement;
			let depth = 0;
			while (current !== null && current !== undefined && depth <= 64) {
				if (current === root) return true;
				current = current.parentElement;
				depth += 1;
			}
			return false;
		}

		function isStandardRadioElement(el) {
			if (tagOf(el) !== 'input') return false;
			if (inputTypeOf(el) !== 'radio') return false;
			const rawType = attrOf(el, 'type');
			if (rawType === null || rawType.trim().toLowerCase() !== 'radio') return false;
			if (el.type !== undefined) {
				if (typeof el.type !== 'string' || el.type.toLowerCase() !== 'radio') return false;
			}
			if (attrOf(el, 'role') !== null) return false;
			if (hasRadioAriaOverride(el)) return false;
			if (typeof el.checked !== 'boolean') return false;
			const ownerDoc = el.ownerDocument;
			if (ownerDoc !== undefined && ownerDoc !== null && ownerDoc !== doc) return false;
			if (ownerDoc !== undefined && ownerDoc !== null) {
				const view = ownerDoc.defaultView;
				if (view !== undefined && view !== null && view !== win) return false;
			}
			if (typeof el.isConnected === 'boolean' && el.isConnected !== true) return false;
			const rawName = attrOf(el, 'name');
			if (rawName === null || rawName.length === 0) return false;
			if (typeof el.name === 'string' && el.name !== rawName) return false;
			return true;
		}

		function buildRadioGroupInfo(root, computedStyle) {
			const result = { complete: true, byElement: new Map(), groups: new Map() };
			if (root === null || root === undefined || doc === null || doc === undefined) {
				result.complete = false;
				return result;
			}
			let scanRoot = null;
			let matches = null;
			try {
				scanRoot = doc.documentElement;
				if (scanRoot === null || scanRoot === undefined || typeof doc.querySelectorAll !== 'function') {
					result.complete = false;
					return result;
				}
				const scanRootDoc = scanRoot.ownerDocument;
				if (scanRootDoc !== undefined && scanRootDoc !== null && scanRootDoc !== doc) {
					result.complete = false;
					return result;
				}
				matches = doc.querySelectorAll(RADIO_CONTROL_SELECTOR);
			} catch (error) {
				result.complete = false;
				return result;
			}
			if (matches === null || matches === undefined || typeof matches.length !== 'number') {
				result.complete = false;
				return result;
			}
			const matchedCount = matches.length;
			if (matchedCount > RADIO_CONTROL_LIMIT) {
				result.complete = false;
				return result;
			}
			const entries = [];
			const customRadioNames = new Set();
			const uncertainRadioNames = new Set();
			for (let i = 0; i < matchedCount; i += 1) {
				const node = matches[i];
				if (node === null || node === undefined) {
					result.complete = false;
					return result;
				}
				const nodeDoc = node.ownerDocument;
				if (nodeDoc !== undefined && nodeDoc !== null && nodeDoc !== doc) {
					result.complete = false;
					return result;
				}
				const tag = tagOf(node);
				const roleAttr = attrOf(node, 'role');
				const roleRaw = roleAttr === null ? '' : roleAttr.trim().toLowerCase();
				const roleHasRadio = roleRaw.length > 0 && roleRaw.split(/\s+/).indexOf('radio') >= 0;
				if (tag !== 'input' && tag !== 'select' && tag !== 'textarea' && tag !== 'button' && !roleHasRadio) continue;
				const rawNameAttr = attrOf(node, 'name');
				const rawName = rawNameAttr === null ? '' : rawNameAttr;
				const type = tag === 'input' ? inputTypeOf(node) : '';
				const isNativeRadio = tag === 'input' && type === 'radio';
				const isRadioLike = isNativeRadio || roleHasRadio;
				entries.push({ el: node, name: rawName, scope: null, standard: false, isNativeRadio, isRadioLike });
				if (!isNativeRadio && roleHasRadio && rawName.length > 0) customRadioNames.add(rawName);
			}
			const buckets = new Map();
			for (let i = 0; i < entries.length; i += 1) {
				const entry = entries[i];
				entry.standard = isStandardRadioElement(entry.el);
				entry.scope = radioFormScope(entry.el);
				if (entry.name.length === 0) continue;
				if (entry.scope === null) {
					if (entry.isRadioLike) uncertainRadioNames.add(entry.name);
					continue;
				}
				const key = entry.scope.scopeKey + '\u0000' + entry.name;
				let bucket = buckets.get(key);
				if (bucket === undefined) {
					bucket = { name: entry.name, scopeKey: entry.scope.scopeKey, entries: [] };
					buckets.set(key, bucket);
				}
				bucket.entries.push(entry);
			}
			const candidates = [];
			for (const bucket of buckets.values()) {
				let hasNativeRadio = false;
				for (let i = 0; i < bucket.entries.length; i += 1) {
					if (bucket.entries[i].isNativeRadio) { hasNativeRadio = true; break; }
				}
				if (!hasNativeRadio) {
					for (let i = 0; i < bucket.entries.length; i += 1) {
						const entry = bucket.entries[i];
						if (entry.isRadioLike) result.byElement.set(entry.el, { valid: false });
					}
					continue;
				}
				let valid = true;
				let checkedCount = 0;
				let required = false;
				const members = [];
				const labels = new Map();
				if (customRadioNames.has(bucket.name) || uncertainRadioNames.has(bucket.name)) valid = false;
				for (let i = 0; i < bucket.entries.length; i += 1) {
					const entry = bucket.entries[i];
					const el = entry.el;
					if (!entry.standard || entry.scope === null) { valid = false; continue; }
					if (!radioElementInRoot(el, root)) { valid = false; continue; }
					if (hiddenForAction(el, root, computedStyle)) { valid = false; continue; }
					if (typeof el.checked !== 'boolean') { valid = false; continue; }
					if (el.checked === true) checkedCount += 1;
					if (isRequired(el) === true) required = true;
					const label = resolveLabel(doc, el, 'radio');
					if (label.length === 0) { valid = false; continue; }
					labels.set(el, label);
					members.push(el);
				}
				if (checkedCount > 1) valid = false;
				if (members.length < 2) valid = false;
				if (bucket.entries.length !== members.length) valid = false;
				candidates.push({
					id: radioGroupIdOf(bucket.scopeKey, bucket.name),
					valid,
					members,
					labels,
					required,
					entries: bucket.entries
				});
			}
			for (let i = 0; i < candidates.length; i += 1) {
				const candidate = candidates[i];
				const group = {
					id: candidate.id,
					valid: candidate.valid === true,
					members: candidate.members,
					required: candidate.required === true
				};
				if (group.valid) {
					if (result.groups.has(group.id)) {
						const previous = result.groups.get(group.id);
						previous.valid = false;
						group.valid = false;
					} else {
						result.groups.set(group.id, group);
					}
				}
				for (let j = 0; j < candidate.entries.length; j += 1) {
					const entry = candidate.entries[j];
					if (!entry.isRadioLike) continue;
					if (group.valid) {
						result.byElement.set(entry.el, {
							valid: true,
							group,
							label: candidate.labels.get(entry.el) || ''
						});
					} else {
						result.byElement.set(entry.el, { valid: false });
					}
				}
			}
			return result;
		}

		function extractTree(root, options) {
			const includeBounds = options.includeBounds === true;
			const includeLayout = options.includeLayout === true;
			const useComputed = options.computedVisibility !== false && computedStyleFn !== null;
			// 有界单次扫描缓存。复用可见性检查的样式，不请求布局坐标或监听样式变化。
			const styles = options.nativeLayout === true && options.wireProjection && useComputed ? new WeakMap() : null;
			const iconEnabled = styles !== null;
			const growingRows = styles ? new Set() : null;
			const scanStyleCache = useComputed ? new WeakMap() : null;
			const computedStyle = !useComputed ? null : el => {
				if (scanStyleCache.has(el)) return scanStyleCache.get(el);
				const value = computedStyleFn(el);
				scanStyleCache.set(el, value);
				if (styles) styles.set(el, value);
				return value;
			};
			const projectionOn = options.wireProjection === true;
			const compoundDisclosure = projectionOn && options.nativeLayout === true;
			let checkboxGroupCache = null;
			let radioGroupCache = null;

			function isCheckboxCandidate(node) {
				const tag = tagOf(node);
				if (tag === 'input') return inputTypeOf(node) === 'checkbox';
				return roleOf(node) === 'checkbox';
			}

			function checkboxGroupInfo() {
				if (checkboxGroupCache !== null) return checkboxGroupCache;
				const byName = new Map();
				const stack = [{ node: root, depth: 0 }];
				let guard = 0;
				while (stack.length > 0 && guard < 2048) {
					const item = stack.pop();
					guard += 1;
					if (item.depth > 12) continue;
					const node = item.node;
					if (node !== root && isCheckboxCandidate(node)) {
						const name = (attrOf(node, 'name') || '').trim();
						if (name.length > 0) byName.set(name, (byName.get(name) || 0) + 1);
					}
					const children = childElements(node);
					for (let i = children.length - 1; i >= 0; i -= 1) stack.push({ node: children[i], depth: item.depth + 1 });
				}
				checkboxGroupCache = byName;
				return checkboxGroupCache;
			}

			function isCheckboxGrouped(el) {
				const name = (attrOf(el, 'name') || '').trim();
				if (name.length > 0) {
					let formScope = null;
					let scan = el.parentElement !== undefined ? el.parentElement : null;
					let scanDepth = 0;
					while (scan !== null && scan !== undefined && scanDepth < 12) {
						if (tagOf(scan) === 'form') {
							formScope = scan;
							break;
						}
						if (scan === root) break;
						scan = scan.parentElement !== undefined ? scan.parentElement : null;
						scanDepth += 1;
					}
					if (formScope !== null) {
						let sameName = 0;
						const stack = [{ node: formScope, depth: 0 }];
						let guard = 0;
						while (stack.length > 0 && guard < 1024) {
							const item = stack.pop();
							guard += 1;
							if (item.depth > 12) continue;
							const node = item.node;
							if (node !== formScope && tagOf(node) === 'input' && inputTypeOf(node) === 'checkbox' &&
								(attrOf(node, 'name') || '').trim() === name) {
								sameName += 1;
								if (sameName > 1) return true;
							}
							const children = childElements(node);
							for (let i = children.length - 1; i >= 0; i -= 1) stack.push({ node: children[i], depth: item.depth + 1 });
						}
					} else if ((checkboxGroupInfo().get(name) || 0) > 1) {
						return true;
					}
				}
				let current = el.parentElement !== undefined ? el.parentElement : null;
				let depth = 0;
				while (current !== null && current !== undefined && depth < 12) {
					const tag = tagOf(current);
					const role = roleOf(current);
					if (tag === 'fieldset' || role === 'group' || role === 'radiogroup') {
						let count = 0;
						const stack = [{ node: current, depth: 0 }];
						let guard = 0;
						while (stack.length > 0 && guard < 1024) {
							const item = stack.pop();
							guard += 1;
							if (item.depth > 10) continue;
							const node = item.node;
							if (node !== current) {
								const nTag = tagOf(node);
								const peer = (nTag === 'input' && (inputTypeOf(node) === 'checkbox' || inputTypeOf(node) === 'radio')) ||
									(nTag !== 'input' && (roleOf(node) === 'checkbox' || roleOf(node) === 'radio'));
								if (peer) {
									count += 1;
									if (count > 1) return true;
								}
							}
							const children = childElements(node);
							for (let i = children.length - 1; i >= 0; i -= 1) stack.push({ node: children[i], depth: item.depth + 1 });
						}
					}
					if (current === root) break;
					current = current.parentElement !== undefined ? current.parentElement : null;
					depth += 1;
				}
				return false;
			}

			function projectCheckbox(el, info) {
				const tag = tagOf(el);
				const role = roleOf(el);
				const type = tag === 'input' ? inputTypeOf(el) : '';
				if (type === 'radio' || role === 'radio' || (Array.isArray(info.flags) && info.flags.indexOf('radio') >= 0)) {
					return { kind: 'unsupported', reason: 'radio' };
				}
				if (el !== null && el !== undefined && el.indeterminate === true) {
					return { kind: 'unsupported', reason: 'checkbox-mixed' };
				}
				if (attrOf(el, 'aria-checked') === 'mixed') {
					return { kind: 'unsupported', reason: 'checkbox-mixed' };
				}
				if (isCheckboxGrouped(el)) {
					return { kind: 'unsupported', reason: 'checkbox-group' };
				}
				return { kind: 'switch' };
			}

			function projectRadio(el) {
				if (radioGroupCache === null) radioGroupCache = buildRadioGroupInfo(root, computedStyle);
				const info = radioGroupCache;
				if (info === null || info.complete !== true) return { kind: 'unsupported', reason: 'radio' };
				const entry = info.byElement.get(el);
				if (entry === undefined || entry.valid !== true || entry.group === undefined || entry.group.valid !== true) {
					return { kind: 'unsupported', reason: 'radio' };
				}
				return {
					kind: 'radio',
					radioGroup: entry.group.id,
					resolvedLabel: entry.label,
					radioRequired: entry.group.required === true
				};
			}

			function compoundControl(el) {
				if (attrOf(el, 'contenteditable') !== null || hasCompoundBlockedAttr(el)) return null;
				const tag = tagOf(el), role = roleOf(el), info = classifyElement(el, projectionOn, false);
				if (tag === 'input') {
					const type = inputTypeOf(el);
					if (isSecretInput(el, type)) return null;
					if (type === 'text' || type === 'number') return role === '' && attrOf(el, 'list') === null ? { kind: 'text-input' } : null;
					if (type === 'checkbox') {
						if ((role !== '' && role !== 'switch' && role !== 'checkbox') || el.indeterminate === true || attrOf(el, 'aria-checked') === 'mixed') return null;
						return projectCheckbox(el, info).kind === 'unsupported' ? null : { kind: 'switch' };
					}
					if (type === 'button') return role === '' || role === 'button' || role === 'switch'
						? (info.kind === 'button' || info.kind === 'switch' ? { kind: info.kind } : null) : null;
					return null;
				}
				if (tag === 'button') {
					const type = (attrOf(el, 'type') || '').trim().toLowerCase();
					if (type !== 'button' || (role !== '' && role !== 'button' && role !== 'switch')) return null;
					return info.kind === 'button' || info.kind === 'switch' ? { kind: info.kind } : null;
				}
				if (tag === 'a') return (role === '' || role === 'button' || role === 'link') && (info.kind === 'button' || info.kind === 'link') ? { kind: info.kind } : null;

				return null;
			}

			function compoundSummaryPlan(summary) {
				if (roleOf(summary) !== '' || attrOf(summary, 'tabindex') !== null || attrOf(summary, 'contenteditable') !== null || attrOf(summary, 'aria-disabled') !== null || attrOf(summary, 'disabled') !== null || hasCompoundBlockedAttr(summary) || isHiddenElement(summary, computedStyle)) return null;
				const controls = [], associated = [], stack = [];
				const push = (parent, owner, depth) => {
					for (const child of childElements(parent).reverse()) stack.push({ el: child, owner, depth });
				};
				push(summary, false, 1);
				for (let visited = 0; stack.length > 0;) {
					const entry = stack.pop(), el = entry.el;
					if (++visited > 128 || entry.depth > 8) return null;
					const tag = tagOf(el), role = roleOf(el);
					if (tag === 'label') associated.push(el);
					if (tag === 'svg') { if (!isDecorativeSvg(el, root)) return null; continue; }
					const controlLike = tag === 'input' || tag === 'button' || tag === 'a' || tag === 'select' || tag === 'textarea' || role !== '' || attrOf(el, 'contenteditable') !== null || attrOf(el, 'tabindex') !== null;
					if (controlLike) {
						if (entry.owner) return null;
						const control = compoundControl(el);
						if (control === null || isHiddenElement(el, computedStyle) || (root !== null && typeof root.contains === 'function' && !root.contains(el)) ||
							resolveLabel(doc, el, control.kind).length === 0) return null;
						controls.push({ el, kind: control.kind });
						push(el, true, entry.depth + 1);
						continue;
					}
					if (!COMPOUND_WRAPPER_TAGS.has(tag) || role !== '' || attrOf(el, 'tabindex') !== null || attrOf(el, 'contenteditable') !== null || attrOf(el, 'aria-disabled') !== null || attrOf(el, 'disabled') !== null || hasCompoundBlockedAttr(el) || isHiddenElement(el, computedStyle)) return null;
					push(el, entry.owner, entry.depth + 1);
				}
				if (controls.length === 0 || controls.length > 16) return null;
				const controlIds = new Set(), namedIds = new Set();
				for (const control of controls) {
					const id = (attrOf(control.el, 'id') || '').trim();
					if (id.length > 0) controlIds.add(id);
					const ids = (attrOf(control.el, 'aria-labelledby') || '').trim().split(/\s+/);
					for (let j = 0; j < ids.length && j < 4; j += 1) if (ids[j].length > 0) namedIds.add(ids[j]);
				}
				const skipHeader = (el) => {
					if (controls.some(control => control.el === el)) return true;
					const id = (attrOf(el, 'id') || '').trim(), forId = tagOf(el) === 'label' ? (attrOf(el, 'for') || '').trim() : '';
					if ((id.length > 0 && namedIds.has(id)) || (forId.length > 0 && controlIds.has(forId))) return true;
					return tagOf(el) === 'label' && controls.some((control) => {
						try { return typeof el.contains === 'function' && el.contains(control.el); } catch (error) { return true; }
					});
				};
				for (const label of associated) {
					const forId = attrOf(label, 'for');
					if (forId !== null && !controlIds.has(forId)) return null;
				}
				const headerLabel = textOf(summary, 'visual', computedStyle, skipHeader);
				if (headerLabel.length === 0 && clipText(attrOf(summary, 'aria-label')).length === 0 && resolveLabelledByExplicit(doc, attrOf(summary, 'aria-labelledby'), computedStyle).length === 0) return null;
				return { controls, headerLabel };
			}

			function labelFlattenPlan(el) {
				if (!projectionOn || tagOf(el) !== 'label') return null;
				const controls = [];
				collectLabelControls(el, controls, 0);
				if (controls.length !== 1) return null;
				const control = controls[0];
				const info = classifyElement(control, projectionOn, false);
				const kind = info !== null && info !== undefined && typeof info.kind === 'string' ? info.kind : 'button';
				const label = resolveLabel(doc, control, kind);
				const own = ownTextOf(el, 0);
				if (label.length === 0 || own.length === 0) return null;
				if (label !== own && own.indexOf(label) < 0) return null;
				return control;
			}

			const nodes = [];
			const nodeElements = new Map();
			const nodeKinds = new Map();
			const usedIds = new Map();
			let hardFailure = '';
			let failure = '';
			let unsupportedCount = 0;
			let aborted = false;

			function makeId(key) {
				const base = stableIdOfKey(key);
				const count = usedIds.get(base) || 0;
				usedIds.set(base, count + 1);
				return count === 0 ? base : base + '-' + count.toString(36);
			}

			function pathSegment(kind, counters) {
				const index = counters.get(kind) || 0;
				counters.set(kind, index + 1);
				return { segment: '/' + kind + ':' + index, index };
			}

			function explicitKeyOf(el, kind, parentPath, fallbackSegment) {
				const idAttr = attrOf(el, 'id');
				if (idAttr !== null && idAttr.trim().length > 0) return 'id=' + idAttr.trim() + '|' + kind;
				const nameAttr = attrOf(el, 'name');
				if (nameAttr !== null && nameAttr.trim().length > 0) return parentPath + '|name=' + nameAttr.trim() + '|' + kind;
				const dataParts = [];
				const dataNames = ['data-slot', 'data-slot-item', 'data-plugin', 'data-plugin-item', 'data-plugin-slot'];
				for (let i = 0; i < dataNames.length; i += 1) {
					const value = attrOf(el, dataNames[i]);
					if (value !== null && value.length > 0) dataParts.push(dataNames[i] + '=' + value);
				}
				if (dataParts.length > 0) return parentPath + '|' + dataParts.join('&') + '|' + kind;
				return parentPath + fallbackSegment;
			}

			function emit(kind, el, kindInfo, parentId, parentPath, counters, depth, textOverride) {
				if (aborted) return;
				if (nodes.length >= LIMITS.maxNodes) {
					aborted = true;
					failure = 'node-limit';
					return;
				}
				if (depth > LIMITS.maxDepth) {
					aborted = true;
					failure = 'depth-limit';
					return;
				}
				const seg = pathSegment(kind, counters);
				const nodePath = parentPath + seg.segment;
				const key = explicitKeyOf(el, kind, parentPath, seg.segment);
				const id = state.nativeLayout && projectionOn && INTERACTIVE.has(kind)
					? makeId(state.surfaceId + ':' + state.generation + ':' + instanceOf(root) + ':' + kind + ':' + instanceOf(el))
					: makeId(key);
				const fields = kind === 'unsupported'
					? { kind: 'unsupported', unsupported: true, reason: kindInfo.reason || 'unknown' }
					: buildNodeFields(el, kindInfo, doc, computedStyle, iconEnabled);
				const node = { id, parentId, kind: fields.kind };
				const keys = Object.keys(fields);
				for (let i = 0; i < keys.length; i += 1) {
					const field = keys[i];
					if (field === 'kind') continue;
					const value = fields[field];
					if (value !== undefined) node[field] = value;
				}
				if (typeof textOverride === 'string' && textOverride.length > 0 && node.text === undefined && node.label === undefined) {
					node.text = textOverride;
				}
				if (styles && styles.get(el)) visualLeaf(node, styles.get(el), el);
				nodes.push(node);
				if (kind === 'unsupported' || node.kind === 'unsupported') unsupportedCount += 1;
				if (el !== null && el !== undefined && typeof el === 'object') {
					nodeElements.set(id, el);
					nodeKinds.set(id, node.kind);
				}
				if (LEAF_KINDS.has(node.kind)) return;
				if (node.kind === 'list-item' && childElements(el).length === 0) return;
				if (!CONTAINER_KINDS.has(node.kind)) return;
				walkChildren(el, id, nodePath, new Map(), depth + 1);
			}

			function emitText(rawText, parentId, parentPath, counters, depth) {
				if (aborted) return;
				const text = clipText(rawText);
				if (text.length === 0) return;
				if (nodes.length >= LIMITS.maxNodes) {
					aborted = true;
					failure = 'node-limit';
					return;
				}
				if (depth > LIMITS.maxDepth) {
					aborted = true;
					failure = 'depth-limit';
					return;
				}
				const seg = pathSegment('text', counters);
				const nodePath = parentPath + seg.segment;
				const id = makeId(nodePath);
				nodes.push({ id, parentId, kind: 'text', text });
				nodeElements.set(id, null);
				nodeKinds.set(id, 'text');
			}

			function walkChildren(el, parentId, parentPath, counters, depth, skip) {
				if (aborted) return;
				const css = styles && styles.get(el);
				const gap = visualFlex(css) && css.flexDirection === 'column' ? visualPx(css.rowGap) : 0;
				let previousBottom = 0;
				let seen = false;
				const children = childNodesList(el);
				for (let i = 0; i < children.length; i += 1) {
					if (aborted) return;
					const item = children[i];
					if (item.element === skip) continue;
					if (item.nodeType === 3) {
						if (item.element !== null && item.element !== undefined && typeof item.element.nodeValue === 'string') {
							emitText(item.element.nodeValue, parentId, parentPath, counters, depth);
						}
						continue;
					}
					if (item.nodeType !== 1) continue;
					const start = nodes.length;
					walkElement(item.element, parentId, parentPath, counters, depth);
					if (!styles || nodes.length === start) continue;
					const child = styles.get(item.element);
					if (!child) continue;
					// 无标题 section 只作容器，间距归到第一条真正可见的内容。
					let index = start;
					while (index < nodes.length && CONTAINER_KINDS.has(nodes[index].kind) && !nodes[index].label) index++;
					if (index === nodes.length) continue;
					const target = nodes[index];
					const inPanel = target.visual && target.visual.panel;
					// 卡片内距由原生卡片统一画一次。无边框纵向容器的内距属于其内容。
					const box = !inPanel && (CONTAINER_KINDS.has(nodes[start].kind) ||
						(visualFlex(child) && child.flexDirection === 'column' && tagOf(item.element) !== 'label'));
					const padding = box ? visualPx(child.paddingTop, 24) : 0;
					if (box && visualPx(child.borderTopWidth) > 0 && !visualPx(child.borderLeftWidth)) {
						(target.visual || (target.visual = {})).rule = padding;
					}
					if (box && visualPx(child.paddingLeft, 24) > 0 && visualPx(child.paddingLeft, 24) === visualPx(child.paddingRight, 24)) {
						for (let j = index; j < nodes.length; j++) {
							const leaf = nodes[j];
							if (!leaf.visual || leaf.visual.panel === undefined) {
								(leaf.visual || (leaf.visual = {})).inset = visualPx(child.paddingLeft, 24);
							}
						}
					}
					const spacing = visualPx(child.marginTop) + padding + (seen ? previousBottom + gap : 0);
					if (spacing > 0) {
						const hint = nodes[index].visual || (nodes[index].visual = {});
						hint.space = Math.min(32, (hint.space || 0) + spacing);
					}
					previousBottom = visualPx(child.marginBottom);
					seen = true;
				}
			}

			function walkElement(el, parentId, parentPath, counters, depth) {
				const start = nodes.length;
				visit(el, parentId, parentPath, counters, depth);
				if (!aborted && styles && nodes.length > start && (nodes.length > start + 1 || nodes[start].kind !== 'text')) {
					const tag = tagOf(el);
					if (NEUTRAL_TAGS.has(tag) || tag === 'section' || tag === 'label' || tag === 'span') {
						arrangeVisualGroup(nodes, start, styles.get(el), tag, styles.get(el.parentElement), el, styles, growingRows);
					}
				}
			}

			function visit(el, parentId, parentPath, counters, depth) {
				if (aborted || el === null || el === undefined) return;
				if (isHiddenElement(el, computedStyle)) return;
				const info = classifyElement(el, projectionOn, compoundDisclosure);
				if (info.skip === true) return;
				if (info.hard === true) {
					if (projectionOn && (info.reason || '') === 'svg' && isDecorativeSvg(el, root)) return;
					hardFailure = info.reason || 'unsupported';
					// 仍走统一 unsupported 统计，但整页硬失败。
					if (nodes.length >= LIMITS.maxNodes) { aborted = true; failure = 'node-limit'; return; }
					emit('unsupported', el, info, parentId, parentPath, counters, depth, '');
					return;
				}
				if (info.kind === 'disclosure') {
					const summary = info.summary;
					const plan = info.compound === true ? compoundSummaryPlan(summary) : null;
					if (isHiddenElement(summary, computedStyle) || (info.compound === true && plan === null) ||
						(info.compound !== true && !resolveLabel(doc, summary, 'button'))) { hardFailure = 'complex-disclosure'; return; }
					const path = parentPath + pathSegment('details', counters).segment, start = nodes.length;
					emit('button', summary, info.compound === true ? { kind: 'button', headerLabel: plan.headerLabel } : { kind: 'button' }, parentId, path, new Map(), depth, '');
					if (info.compound === true) {
						for (let i = 0; i < plan.controls.length; i += 1) walkElement(plan.controls[i].el, parentId, path + '/control' + i, new Map(), depth);
						if (styles) arrangeVisualGroup(nodes, start, styles.get(summary), 'summary', styles.get(el.parentElement), summary, styles, growingRows); }
					if (detailsOpen(el)) walkChildren(el, parentId, path + '/body', new Map(), depth + 1, summary);
					return;
				}
				if (info.flatten === true) {
					const single = labelFlattenPlan(el);
					if (single !== null) {
						walkElement(single, parentId, parentPath, counters, depth);
						return;
					}
					walkChildren(el, parentId, parentPath, counters, depth);
					return;
				}
				if (info.kind === 'skip') return;
				if (info.kind === 'neutral') {
					const children = childElements(el);
					const plain = clipText(el.textContent);
					const hasText = children.length === 0 && plain.length > 0;
					if (hasText) {
						emit('text', el, { kind: 'text' }, parentId, parentPath, counters, depth, '');
					} else if (children.length > 0) {
						// 中性容器拍平：只把直接文本节点 + 子元素按原父级继续归类。
						walkChildren(el, parentId, parentPath, counters, depth);
					} else if (plain.length > 0) {
						emit('text', el, { kind: 'text' }, parentId, parentPath, counters, depth, '');
					}
					return;
				}
				if (info.kind === 'text') {
					const css = styles && styles.get(el);
					if (visualFlex(css) && !visualBadge(css) && childElements(el).length > 1) {
						walkChildren(el, parentId, parentPath, counters, depth);
						return;
					}
					const text = clipText(el.textContent);
					if (text.length === 0) return;
					emit('text', el, info, parentId, parentPath, counters, depth, text);
					return;
				}
				if (info.kind === 'select') {
					const parsed = readOptions(el);
					if (parsed === null) {
						emit('unsupported', el, { kind: 'unsupported', reason: 'empty-select' }, parentId, parentPath, counters, depth, '');
						return;
					}
					if (parsed.overLimit === true) {
						aborted = true;
						failure = 'option-limit';
						return;
					}
					info.selectOptions = parsed;
				}
				if (info.kind === 'unsupported') {
					emit('unsupported', el, info, parentId, parentPath, counters, depth, '');
					return;
				}
				let effective = info;
				if (projectionOn && info.kind === 'checkbox') {
					const isRadio = (Array.isArray(info.flags) && info.flags.indexOf('radio') >= 0) ||
						(tagOf(el) === 'input' && inputTypeOf(el) === 'radio') || roleOf(el) === 'radio';
					const mapped = isRadio ? projectRadio(el) : projectCheckbox(el, info);
					if (mapped.kind === 'unsupported') {
						emit('unsupported', el, { kind: 'unsupported', reason: mapped.reason }, parentId, parentPath, counters, depth, '');
						return;
					}
					effective = mapped;
				} else if (projectionOn && info.kind === 'switch') {
					if ((el !== null && el !== undefined && el.indeterminate === true) || attrOf(el, 'aria-checked') === 'mixed') {
						emit('unsupported', el, { kind: 'unsupported', reason: 'checkbox-mixed' }, parentId, parentPath, counters, depth, '');
						return;
					}
				}
				if (projectionOn && (effective.kind === 'slider' || effective.kind === 'select' || effective.kind === 'text-input' ||
					effective.kind === 'textarea' || effective.kind === 'switch' || effective.kind === 'checkbox')) {
					effective.resolvedLabel = resolveLabel(doc, el, effective.kind, effective);
					if (effective.resolvedLabel.length === 0) {
						emit('unsupported', el, { kind: 'unsupported', reason: 'missing-label' }, parentId, parentPath, counters, depth, '');
						return;
					}
				}
				emit(effective.kind, el, effective, parentId, parentPath, counters, depth, '');
			}

			walkElement(root, '', '', new Map(), 0);
			if (aborted) {
				return { ok: false, status: 'unsupported', reason: failure || 'limit', nodes: [], nodeElements, nodeKinds };
			}
			if (hardFailure.length > 0) {
				return { ok: false, status: 'unsupported', reason: hardFailure, nodes: [], nodeElements, nodeKinds };
			}
			if (nodes.length === 0) {
				return { ok: true, status: 'loading', reason: '', nodes, nodeElements, nodeKinds };
			}
			if (unsupportedCount > 0 && unsupportedCount / nodes.length > LIMITS.maxUnsupportedRatio) {
				return { ok: false, status: 'unsupported', reason: 'unsupported-ratio', nodes: [], nodeElements, nodeKinds };
			}
			let bytes = 0;
			try { bytes = JSON.stringify(nodes).length; } catch (error) { bytes = LIMITS.maxTreeBytes + 1; }
			if (styles && bytes > LIMITS.maxTreeBytes) {
				for (const node of nodes) {
					// Dropping layout hints must restore the icon button's visible fallback.
					if (node.visual !== undefined && node.visual.icon !== undefined && !node.label &&
						typeof node.a11yLabel === 'string' && node.a11yLabel.length > 0) {
						node.label = node.a11yLabel;
						delete node.a11yLabel;
					}
					delete node.visual;
				}
				try { bytes = JSON.stringify(nodes).length; } catch (error) { bytes = LIMITS.maxTreeBytes + 1; }
			}
			if (bytes > LIMITS.maxTreeBytes) {
				return { ok: false, status: 'unsupported', reason: 'tree-size-limit', nodes: [], nodeElements, nodeKinds };
			}
			return { ok: true, status: 'ready', reason: '', nodes, nodeElements, nodeKinds };
		}

		function canonicalOf(node) {
			try { return JSON.stringify(node); } catch (error) { return ''; }
		}

		function applyScan(emitMode) {
			state.scanCount += 1;
			const root = findRoot();
			if (root !== state.root || (root === null && !state.waitingRoot)) observeCurrentRoot(root);
			else if (root !== null && state.nativeLayout === true && state.observer !== null && state.observedSprite === null) observeIconSprite(root);
			if (root === null) {
				const nextStatus = state.lastStatus === 'ready' ? 'loading' : (state.lastStatus === '' ? 'loading' : state.status);
				state.status = nextStatus;
				state.reason = 'root-missing';
				state.nodes = [];
				state.nodeElements = new Map();
				state.nodeKinds = new Map();
				for (const key of state.canonicalById.keys()) state.canonicalById.delete(key);
				const changed = state.lastStatus !== state.status || state.lastReason !== state.reason;
				state.lastStatus = state.status;
				state.lastReason = state.reason;
				if (changed) state.rev += 1;
				let message = null;
				if (emitMode === 'push' && changed) message = emitTree([]);
				return { changed, status: state.status, reason: state.reason, nodes: [], message };
			}
			const result = extractTree(root, {
				includeBounds: state.includeBounds,
				includeLayout: state.includeLayout,
				nativeLayout: state.nativeLayout,
				computedVisibility: state.computedVisibility,
				wireProjection: wireProjection === true
			});
			if (result.status !== 'ready') {
				state.nodes = [];
				state.nodeElements = new Map();
				state.nodeKinds = new Map();
				state.canonicalById = new Map();
				const statusChanged = state.lastStatus !== result.status || state.lastReason !== result.reason;
				state.status = result.status;
				state.reason = result.reason || '';
				if (statusChanged) state.rev += 1;
				state.lastStatus = state.status;
				state.lastReason = state.reason;
				let message = null;
				if (emitMode === 'push' && (statusChanged || state.seq === 0)) message = emitTree([]);
				return { changed: statusChanged, status: state.status, reason: state.reason, nodes: [], message };
			}

			const nextCanonical = new Map();
			for (let i = 0; i < result.nodes.length; i += 1) {
				const node = result.nodes[i];
				nextCanonical.set(node.id, canonicalOf(node));
			}
			const firstTree = state.lastStatus !== 'ready' || state.lastReason !== '';
			const upserts = [];
			const removedIds = [];
			if (!firstTree) {
				const changedIds = new Set();
				for (let i = 0; i < result.nodes.length; i += 1) {
					const node = result.nodes[i];
					if (state.canonicalById.get(node.id) !== nextCanonical.get(node.id)) changedIds.add(node.id);
				}
				const previousRadioGroups = new Map();
				for (let i = 0; i < state.nodes.length; i += 1) {
					const previous = state.nodes[i];
					if (previous.kind === 'radio' && typeof previous.radioGroup === 'string' && previous.radioGroup.length > 0) {
						previousRadioGroups.set(previous.id, previous.radioGroup);
					}
				}
				const dirtyRadioGroups = new Set();
				for (let i = 0; i < result.nodes.length; i += 1) {
					const node = result.nodes[i];
					if (node.kind !== 'radio' || typeof node.radioGroup !== 'string' || node.radioGroup.length === 0) continue;
					if (changedIds.has(node.id) || !state.canonicalById.has(node.id)) dirtyRadioGroups.add(node.radioGroup);
				}
				for (const id of state.canonicalById.keys()) {
					if (!nextCanonical.has(id)) {
						removedIds.push(id);
						const previousGroup = previousRadioGroups.get(id);
						if (previousGroup !== undefined) dirtyRadioGroups.add(previousGroup);
					}
				}
				for (let i = 0; i < result.nodes.length; i += 1) {
					const node = result.nodes[i];
					if (changedIds.has(node.id) || (node.kind === 'radio' && dirtyRadioGroups.has(node.radioGroup))) {
						upserts.push(node);
					}
				}
			}
			// A v1 patch replaces in place and appends new rows. Send an ordered tree
			// only if that operation cannot reproduce DOM order (e.g. opening details).
			let reorder = false;
			if (!firstTree && wireProjection) {
				let index = 0;
				for (const id of state.canonicalById.keys()) {
					if (nextCanonical.has(id) && result.nodes[index++].id !== id) { reorder = true; break; }
				}
			}
			const changed = firstTree || reorder || upserts.length > 0 || removedIds.length > 0;
			// ArkUI discards the entire baseline when even one projected node is unsupported.
			const recovered = wireProjection && changed && state.nodes.some(node => node.kind === 'unsupported')
				&& !result.nodes.some(node => node.kind === 'unsupported');
			state.status = 'ready';
			state.reason = '';
			state.nodes = result.nodes;
			state.nodeElements = result.nodeElements;
			state.nodeKinds = result.nodeKinds;
			state.canonicalById = nextCanonical;
			state.lastStatus = 'ready';
			state.lastReason = '';
			let message = null;
			if (changed) {
				state.rev += 1;
				if (emitMode === 'push') {
					if (firstTree || reorder || recovered) message = emitTree(result.nodes);
					else message = emitPatch(upserts, removedIds);
				}
			}
			return { changed, status: state.status, reason: '', nodes: result.nodes, message };
		}

		function cancelScheduled() {
			if (state.rafId !== null && cancelRaf !== null) {
				try { cancelRaf(state.rafId); } catch (error) { /* 已执行 */ }
			}
			if (state.timerId !== null && clearTimeoutFn !== null) {
				try { clearTimeoutFn(state.timerId); } catch (error) { /* 已执行 */ }
			}
			state.rafId = null;
			state.timerId = null;
		}

		function flushNow() {
			cancelScheduled();
			if (!state.enabled || !state.dirty) return;
			state.dirty = false;
			applyScan('push');
		}

		// Ignore unrelated changes from the extra SVG attributes watched in native layout.
		function onMutation(records) {
			if (state.nativeLayout && Array.isArray(records) && records.length > 0 &&
				records.every(record => record.type === 'attributes' &&
					NATIVE_ICON_OBSERVED_ATTRIBUTES.includes(record.attributeName) &&
					!state.observedSprite?.contains(record.target) &&
					!(record.attributeName === 'class' && isHtmlButton(record.target)) &&
					tagOf(record.target) !== 'input' &&
					(tagOf(record.target) !== 'svg' || tagOf(record.target.parentElement) !== 'button'))) return;
			state.dirty = true;
			scheduleFlush();
		}

		function scheduleFlush() {
			if (!state.enabled) return;
			if (state.rafId !== null || state.timerId !== null) return;
			if (raf !== null) {
				state.rafId = raf(() => {
					state.rafId = null;
					if (state.timerId !== null && clearTimeoutFn !== null) {
						try { clearTimeoutFn(state.timerId); } catch (error) { /* 已执行 */ }
						state.timerId = null;
					}
					flushNow();
				});
			}
			if (timeoutFn !== null) {
				state.timerId = timeoutFn(() => {
					state.timerId = null;
					if (state.rafId !== null && cancelRaf !== null) {
						try { cancelRaf(state.rafId); } catch (error) { /* 已执行 */ }
						state.rafId = null;
					}
					flushNow();
				}, LIMITS.coalesceMs);
			}
		}

		function disconnectObserver() {
			if (state.observer !== null) {
				try { state.observer.disconnect(); } catch (error) { /* 已断开 */ }
			}
			state.observer = null;
			state.observedTarget = null;
			state.observedSprite = null;
		}

		function observeIconSprite(root) {
			if (state.observer === null || state.nativeLayout !== true || doc === null || doc === undefined ||
				typeof doc.querySelector !== 'function') return;
			let sprite = null;
			try { sprite = doc.querySelector('svg[data-dsh-icon-sprite]'); } catch (error) { sprite = null; }
			if (sprite === null || sprite === undefined || sprite === root) return;
			if (tagOf(sprite) !== 'svg' || sprite.namespaceURI !== SVG_NS ||
				attrOf(sprite, 'data-dsh-icon-sprite') === null || sprite.ownerDocument !== doc ||
				sprite.isConnected !== true) return;
			try {
				if (typeof root.contains === 'function' && root.contains(sprite) === true) {
					// root 子树已覆盖 childList；只补 sprite 内无过滤的属性观察，避免改写 root 选项。
					state.observer.observe(sprite, { subtree: true, attributes: true });
				} else {
					state.observer.observe(sprite, { childList: true, subtree: true, attributes: true });
				}
				state.observedSprite = sprite;
			} catch (error) {
				state.observedSprite = null;
			}
		}

		function observeCurrentRoot(root) {
			disconnectObserver();
			if (!state.enabled) return;
			state.root = root;
			if (root === null) {
				state.waitingRoot = true;
				if (MutationObserverFn !== null && doc !== null && doc !== undefined && doc.documentElement !== null && doc.documentElement !== undefined) {
					try {
						state.observer = new MutationObserverFn(onMutation);
						state.observer.observe(doc.documentElement, { childList: true });
						state.observedTarget = doc.documentElement;
					} catch (error) {
						state.observer = null;
					}
				}
				return;
			}
			state.waitingRoot = false;
			if (MutationObserverFn !== null) {
				try {
					state.observer = new MutationObserverFn(onMutation);
					state.observer.observe(root, {
						childList: true,
						subtree: true,
						characterData: true,
						attributes: true,
						attributeFilter: state.nativeLayout
							? OBSERVED_ATTRIBUTES.concat(NATIVE_ICON_OBSERVED_ATTRIBUTES)
							: OBSERVED_ATTRIBUTES.slice()
					});
					state.observedTarget = root;
				} catch (error) {
					state.observer = null;
				}
			}
			observeIconSprite(root);
		}

		function stopRuntime() {
			disconnectObserver();
			state.root = null;
			cancelScheduled();
			state.dirty = false;
			state.waitingRoot = false;
		}

		function meta() {
			return {
				v: PROTOCOL_VERSION,
				seen: state.seen,
				enabled: state.enabled,
				status: state.status,
				reason: state.reason || '',
				rev: state.rev,
				seq: state.seq,
				generation: state.generation,
				nodeCount: state.nodes.length,
				surfaceId: state.surfaceId,
				pushAvailable: state.pushAvailable,
				pushCount: state.pushCount,
				scanCount: state.scanCount,
				actionCount: state.actionCount
			};
		}

		function snapshotMeta() {
			if (state.seen !== true) return null;
			return {
				v: PROTOCOL_VERSION,
				enabled: state.enabled,
				status: state.status,
				reason: state.reason || '',
				rev: state.rev,
				seq: state.seq,
				generation: state.generation,
				nodeCount: state.nodes.length,
				surfaceId: state.surfaceId
			};
		}

		function subscribe(options) {
			state.seen = true;
			if (options !== null && options !== undefined && (typeof options !== 'object' || Array.isArray(options))) {
				state.enabled = false;
				state.status = 'unsupported';
				state.reason = 'invalid-options';
				return meta();
			}
			const opts = options !== null && options !== undefined ? options : {};
			const frameError = topFrameError();
			if (frameError.length > 0) {
				stopRuntime();
				state.enabled = false;
				state.status = 'unsupported';
				state.reason = frameError;
				state.lastStatus = state.status;
				state.lastReason = state.reason;
				return meta();
			}
			const origin = typeof loc.origin === 'string' ? loc.origin : '';
			const expected = typeof opts.expectedOrigin === 'string' ? opts.expectedOrigin.trim() : '';
			if (expected.length > 0 && expected !== origin) {
				stopRuntime();
				state.enabled = false;
				state.status = 'unsupported';
				state.reason = 'origin-mismatch';
				state.lastStatus = state.status;
				state.lastReason = state.reason;
				return meta();
			}
			stopRuntime();
			const nextSurface = typeof opts.surfaceId === 'string' && opts.surfaceId.trim().length > 0
				? opts.surfaceId.trim().slice(0, LIMITS.maxSurfaceId)
				: state.surfaceId;
			const nextGeneration = typeof opts.generation === 'number' && Number.isSafeInteger(opts.generation) && opts.generation > 0
				? opts.generation : (state.generation > 0 ? state.generation : 1);
			const nextSink = typeof opts.sinkName === 'string' && opts.sinkName.trim().length > 0
				? opts.sinkName.trim().slice(0, 96) : PROXY_GLOBAL;
			const reset = nextSurface !== state.surfaceId || nextGeneration !== state.generation || state.enabled !== true;
			state.origin = origin;
			state.expectedOrigin = expected;
			state.surfaceId = nextSurface;
			state.generation = nextGeneration;
			state.sinkName = nextSink;
			state.includeBounds = opts.includeBounds === true;
			state.includeLayout = opts.includeLayout === true;
			state.nativeLayout = opts.nativeLayout === true;
			state.computedVisibility = opts.computedVisibility !== false;
			if (reset) {
				state.rev = 0;
				state.seq = 0;
				state.nodes = [];
				state.nodeElements = new Map();
				state.nodeKinds = new Map();
				state.canonicalById = new Map();
				state.lastStatus = '';
				state.lastReason = '';
			}
			state.enabled = true;
			state.dirty = true;
			flushNow();
			return meta();
		}

		function unsubscribe() {
			if (state.seen !== true) {
				state.enabled = false;
				state.status = 'idle';
				state.reason = '';
				return meta();
			}
			stopRuntime();
			state.enabled = false;
			state.status = 'idle';
			state.reason = '';
			state.nodes = [];
			state.nodeElements = new Map();
			state.nodeKinds = new Map();
			state.canonicalById = new Map();
			state.lastStatus = '';
			state.lastReason = '';
			state.root = null;
			return meta();
		}

		function dispose() {
			unsubscribe();
		}

		function getTree(sinceRev) {
			const since = typeof sinceRev === 'number' && Number.isSafeInteger(sinceRev) ? sinceRev : -1;
			if (state.seen !== true) {
				return { v: PROTOCOL_VERSION, status: 'disabled', enabled: false };
			}
			if (!state.enabled) {
				return { v: PROTOCOL_VERSION, same: true, rev: state.rev, status: state.status, enabled: false, nodes: [] };
			}
			if (since === state.rev && state.dirty !== true && state.lastStatus !== '') {
				return { v: PROTOCOL_VERSION, same: true, rev: state.rev, status: state.status, enabled: true };
			}
			state.dirty = false;
			const result = applyScan('pull');
			const message = {
				v: PROTOCOL_VERSION,
				type: MESSAGE_TYPES.tree,
				seq: state.seq,
				surfaceId: state.surfaceId,
				generation: state.generation,
				rev: state.rev,
				status: state.status,
				same: false,
				nodes: result.status === 'ready' ? state.nodes : []
			};
			if (state.reason.length > 0 && state.status !== 'ready') message.fallbackReason = state.reason;
			return message;
		}

		function rejectAction(seq, reason) {
			emitAck(seq, false, reason);
			return { ok: false, accepted: false, seq, reason };
		}

		function elementSameOrigin(el) {
			if (el === null || el === undefined) return false;
			const ownerDoc = el.ownerDocument;
			if (ownerDoc !== undefined && ownerDoc !== null && ownerDoc !== doc) return false;
			const view = ownerDoc !== undefined && ownerDoc !== null ? ownerDoc.defaultView : undefined;
			if (view !== undefined && view !== null && view !== win) return false;
			if (state.root !== null && typeof state.root.contains === 'function') {
				try {
					if (!state.root.contains(el)) return false;
				} catch (error) {
					return false;
				}
			}
			if (typeof el.isConnected === 'boolean' && el.isConnected !== true) return false;
			return true;
		}

		function focusElement(el, winRef) {
			if (el === null || el === undefined || typeof el.focus !== 'function') return;
			if (doc !== null && doc !== undefined && doc.activeElement === el) return;
			try { el.focus({ preventScroll: true }); } catch (error) {
				try { el.focus(); } catch (ignored) { /* 不可聚焦 */ }
			}
		}

		function eventCtor(name, fallback) {
			if (win !== null && win !== undefined && typeof win[name] === 'function') return win[name];
			if (typeof globalThis !== 'undefined' && typeof globalThis[name] === 'function') return globalThis[name];
			return fallback;
		}

		function makeEvent(type, init) {
			const EventCtor = eventCtor('Event', null);
			if (EventCtor === null) return null;
			try { return new EventCtor(type, init); } catch (error) {
				try { return new EventCtor(type); } catch (ignored) { return null; }
			}
		}

		function makeInputEvent(type, data) {
			const InputCtor = eventCtor('InputEvent', null);
			if (InputCtor !== null) {
				try {
					return new InputCtor(type, { bubbles: true, cancelable: false, inputType: data.inputType || 'insertText', data: data.data === undefined ? null : data.data });
				} catch (error) { /* 回退到普通 Event */ }
			}
			return makeEvent(type, { bubbles: true, cancelable: false });
		}

		function dispatchElementEvent(el, event) {
			if (event === null || event === undefined || typeof el.dispatchEvent !== 'function') return false;
			try {
				el.dispatchEvent(event);
				return true;
			} catch (error) {
				return false;
			}
		}

		function clickSequence(el) {
			focusElement(el, win);
			const PointerCtor = eventCtor('PointerEvent', null);
			const MouseCtor = eventCtor('MouseEvent', null);
			const baseInit = { bubbles: true, cancelable: true, view: win !== null && win !== undefined ? win : undefined };
			if (PointerCtor !== null) {
				for (const type of ['pointerdown', 'pointerup']) {
					try { dispatchElementEvent(el, new PointerCtor(type, baseInit)); } catch (error) { /* 降级 */ }
				}
			}
			if (MouseCtor !== null) {
				for (const type of ['mousedown', 'mouseup']) {
					try { dispatchElementEvent(el, new MouseCtor(type, baseInit)); } catch (error) { /* 降级 */ }
				}
			} else {
				dispatchElementEvent(el, makeEvent('mousedown', baseInit));
				dispatchElementEvent(el, makeEvent('mouseup', baseInit));
			}
			dispatchElementEvent(el, makeEvent('click', baseInit));
		}

		function nativeClick(el) {
			const tag = tagOf(el);
			if ((tag === 'button' || tag === 'input' || tag === 'a' || tag === 'summary') && typeof el.click === 'function') {
				focusElement(el, win);
				try {
					el.click();
					return true;
				} catch (error) { /* 回退到事件序列 */ }
			}
			clickSequence(el);
			return true;
		}

		function nativeValueSetter(el, value) {
			const tag = tagOf(el);
			const view = el.ownerDocument !== undefined && el.ownerDocument !== null ? el.ownerDocument.defaultView : win;
			const proto = tag === 'textarea'
				? (view !== null && view !== undefined ? view.HTMLTextAreaElement && view.HTMLTextAreaElement.prototype : null)
				: (view !== null && view !== undefined ? view.HTMLInputElement && view.HTMLInputElement.prototype : null);
			let descriptor = null;
			if (proto !== null && proto !== undefined) {
				try { descriptor = Object.getOwnPropertyDescriptor(proto, 'value'); } catch (error) { descriptor = null; }
			}
			if (descriptor !== null && descriptor !== undefined && typeof descriptor.set === 'function') {
				descriptor.set.call(el, value);
				return true;
			}
			return false;
		}

		function nativeSelectSetter(el, value) {
			const view = el.ownerDocument !== undefined && el.ownerDocument !== null ? el.ownerDocument.defaultView : win;
			const proto = view !== null && view !== undefined ? view.HTMLSelectElement && view.HTMLSelectElement.prototype : null;
			let descriptor = null;
			if (proto !== null && proto !== undefined) {
				try { descriptor = Object.getOwnPropertyDescriptor(proto, 'value'); } catch (error) { descriptor = null; }
			}
			if (descriptor !== null && descriptor !== undefined && typeof descriptor.set === 'function') {
				descriptor.set.call(el, value);
				return true;
			}
			return false;
		}

		function clearPendingEdit(job) {
			job.cancelled = true;
			job.el = null;
			job.root = null;
			job.expected = null;
			job.nodeId = '';
			job.kind = '';
			job.seq = 0;
			job.ticket = 0;
			job.generation = 0;
			job.surfaceId = '';
			job.token = 0;
		}

		function invalidatePendingEdit(el, token) {
			const previous = pendingEdits.get(el);
			if (previous === undefined || previous.token > token) return;
			pendingEdits.delete(el);
			clearPendingEdit(previous);
		}

		function scheduleDeferredAck(el, nodeId, seq, ticket, kind, expected, token) {
			const job = {
				cancelled: false,
				el,
				root: state.root,
				expected,
				nodeId,
				kind,
				seq,
				ticket,
				generation: state.generation,
				surfaceId: state.surfaceId,
				token
			};
			pendingEdits.set(el, job);
			Promise.resolve().then(() => {
				const current = !job.cancelled && pendingEdits.get(el) === job;
				if (current) pendingEdits.delete(el);
				const currentEl = job.el;
				let valid = current && state.enabled === true &&
					job.root !== null && state.root === job.root &&
					state.generation === job.generation &&
					state.surfaceId === job.surfaceId &&
					currentEl !== null &&
					state.nodeElements.get(job.nodeId) === currentEl &&
					state.nodeKinds.get(job.nodeId) === job.kind;
				if (valid && (!elementSameOrigin(currentEl) ||
					hiddenForAction(currentEl, state.root, state.computedVisibility ? computedStyleFn : null))) {
					valid = false;
				}
				let replaced = false;
				if (valid) {
					if (job.kind === 'slider') {
						if (isSecretInput(currentEl, inputTypeOf(currentEl))) valid = false;
						else {
							const fields = rangeFields(currentEl);
							replaced = fields === null || fields.value !== job.expected;
						}
					} else if (isSecretInput(currentEl, inputTypeOf(currentEl))) {
						valid = false;
					} else if (currentEl.value !== job.expected) {
						replaced = true;
					}
				}
				const ackSeq = job.seq;
				const ackTicket = job.ticket;
				clearPendingEdit(job);
				if (!valid) return;
				if (replaced) emitAck(ackSeq, false, 'value-replaced', ackTicket);
				else emitAck(ackSeq, true, '', ackTicket);
			});
		}

		function revalidateRadioAction(el, nodeId, computedStyle) {
			let snapshotNode = null;
			for (let i = 0; i < state.nodes.length; i += 1) {
				if (state.nodes[i].id === nodeId) { snapshotNode = state.nodes[i]; break; }
			}
			if (snapshotNode === null || snapshotNode.kind !== 'radio' || typeof snapshotNode.radioGroup !== 'string') return null;
			const fresh = buildRadioGroupInfo(state.root, computedStyle);
			if (fresh.complete !== true) return null;
			const entry = fresh.byElement.get(el);
			if (entry === undefined || entry.valid !== true || entry.group === undefined || entry.group.valid !== true) return null;
			if (entry.group.id !== snapshotNode.radioGroup) return null;
			const snapshotMembers = [];
			for (let i = 0; i < state.nodes.length; i += 1) {
				const node = state.nodes[i];
				if (node.kind === 'radio' && node.radioGroup === snapshotNode.radioGroup) {
					const member = state.nodeElements.get(node.id);
					if (member === null || member === undefined) return null;
					snapshotMembers.push(member);
				}
			}
			if (snapshotMembers.length !== entry.group.members.length) return null;
			for (let i = 0; i < entry.group.members.length; i += 1) {
				if (snapshotMembers.indexOf(entry.group.members[i]) < 0) return null;
			}
			return entry;
		}

		function dispatchAction(action, editTicket) {
			const seq = parseActionSeq(action !== null && typeof action === 'object' ? action.seq : 0);
			const editTicketValue = typeof editTicket === 'number' && Number.isSafeInteger(editTicket) && editTicket > 0 ? editTicket : 0;
			const editToken = ++nextEditToken;
			if (state.seen !== true || !state.enabled) return { ok: false, accepted: false, seq, reason: 'disabled' };
			if (action === null || typeof action !== 'object' || Array.isArray(action)) return rejectAction(seq, 'invalid-action');
			const keys = Object.keys(action);
			for (let i = 0; i < keys.length; i += 1) {
				if (!ACTION_FIELDS.has(keys[i])) return rejectAction(seq, 'invalid-action');
			}
			const type = typeof action.type === 'string' ? action.type : '';
			if (!ACTION_TYPES.includes(type)) return rejectAction(seq, 'unsupported-action');
			const nodeId = typeof action.nodeId === 'string' ? action.nodeId : '';
			if (!/^[a-z0-9-]{4,48}$/.test(nodeId)) return rejectAction(seq, 'invalid-node');
			const frameError = topFrameError();
			if (frameError.length > 0) return rejectAction(seq, frameError);
			if (typeof loc.origin !== 'string' || loc.origin !== state.origin) return rejectAction(seq, 'origin-changed');
			const actionStyleCache = new WeakMap();
			const actionComputedStyle = state.computedVisibility && computedStyleFn !== null
				? target => {
					if (actionStyleCache.has(target)) return actionStyleCache.get(target);
					const value = computedStyleFn(target);
					actionStyleCache.set(target, value);
					return value;
				}
				: null;
			const el = state.nodeElements.get(nodeId);
			if (el === null || el === undefined) return rejectAction(seq, 'stale-node');
			if (!elementSameOrigin(el) || hiddenForAction(el, state.root, actionComputedStyle)) return rejectAction(seq, 'stale-node');
			const kind = state.nodeKinds.get(nodeId) || '';
			if (kind === 'unsupported' || kind === '') return rejectAction(seq, 'unsupported-node');
			// DOM 属性可能在上次快照与本次动作之间改变。
			if (kind === 'select' && isMultipleSelect(el)) return rejectAction(seq, 'multiple-select');
			if (kind === 'radio' ? isRadioDisabled(el) : (INTERACTIVE.has(kind) && isDisabled(el))) {
				return rejectAction(seq, 'disabled');
			}
			if ((type === 'click' || type === 'toggle') && kind !== 'button' && kind !== 'link' && kind !== 'switch' && kind !== 'checkbox') {
				return rejectAction(seq, 'action-kind-mismatch');
			}
			if (type === 'toggle' && kind !== 'switch' && kind !== 'checkbox') return rejectAction(seq, 'action-kind-mismatch');
			if (type === 'select' && kind !== 'select') return rejectAction(seq, 'action-kind-mismatch');
			if ((type === 'input' || type === 'change') && kind !== 'slider' && kind !== 'text-input' && kind !== 'textarea' && kind !== 'select' &&
				!(type === 'change' && (kind === 'switch' || kind === 'checkbox' || kind === 'radio'))) {
				return rejectAction(seq, 'action-kind-mismatch');
			}
			if ((type === 'focus' || type === 'blur') && !FOCUSABLE_KINDS.has(kind)) return rejectAction(seq, 'action-kind-mismatch');

			// 写入前捕获本次 type input 的原始 secret 状态：事件可能把 password 改成 text，
			// 事后检查会失效，原始 secret 不得进入 job.expected 或被回读。
			const originalSecret = type === 'input' && isSecretInput(el, inputTypeOf(el));
			let accepted = false;
			let sliderTarget = null;
			let reason = '';
			if (type === 'click' || type === 'toggle') {
				if (tagOf(el) === 'a') reason = linkPolicyReason(el);
				if (reason.length === 0) accepted = nativeClick(el);
			} else if (type === 'change' && kind === 'radio') {
				if (action.value !== true) {
					reason = 'invalid-value';
				} else {
					const radioEntry = revalidateRadioAction(el, nodeId, actionComputedStyle);
					if (radioEntry === null) return rejectAction(seq, 'radio-group-changed');
					const current = el.checked;
					if (typeof current !== 'boolean') return rejectAction(seq, 'radio-group-changed');
					accepted = current || (nativeClick(el) && el.checked === true);
					if (!accepted) reason = 'radio-not-selected';
				}
			} else if (type === 'change' && (kind === 'switch' || kind === 'checkbox')) {
				if (typeof action.value === 'boolean') {
					const current = checkedOf(el) === true;
					accepted = current === action.value ? true : nativeClick(el);
				} else {
					accepted = nativeClick(el);
				}
			} else if (type === 'select') {
				if (tagOf(el) !== 'select') reason = 'action-kind-mismatch';
				else if (typeof action.value !== 'string' && typeof action.value !== 'number') reason = 'invalid-value';
				else {
					const rawValue = String(action.value);
					if (rawValue.length > LIMITS.maxActionValue) reason = 'value-too-long';
					else {
						const options = optionsOfSelect(el);
						if (options.length > LIMITS.maxOptions) return rejectAction(seq, 'option-limit');
						let target = null;
						for (let i = 0; i < options.length; i += 1) {
							const option = options[i];
							const value = typeof option.value === 'string' ? option.value : (attrOf(option, 'value') !== null ? attrOf(option, 'value') : '');
							if (value !== rawValue) continue;
							if (target !== null) return rejectAction(seq, 'ambiguous-option');
							target = option;
						}
						if (target === null) reason = 'option-not-found';
						else if (optionDisabled(target)) reason = 'option-disabled';
						else {
							const applied = nativeSelectSetter(el, rawValue);
							if (!applied) { try { el.value = rawValue; } catch (error) { /* 无法写入 */ } }
							dispatchElementEvent(el, makeEvent('input', { bubbles: true }));
							dispatchElementEvent(el, makeEvent('change', { bubbles: true }));
							accepted = true;
						}
					}
				}
			} else if (type === 'input' || type === 'change') {
				if (kind === 'slider') {
					const fields = rangeFields(el);
					const value = fields && rangeValue(fields, action.value);
					if (type !== 'input' || action.commit !== true || action.composing || action.focus || action.blur ||
						value === null) return rejectAction(seq, 'invalid-value');
					sliderTarget = value;
					if (!nativeValueSetter(el, String(value))) return rejectAction(seq, 'dispatch-failed');
					dispatchElementEvent(el, makeEvent('input', { bubbles: true }));
					dispatchElementEvent(el, makeEvent('change', { bubbles: true }));
					accepted = true;
				} else if (kind === 'select') {
					if (type === 'change' && action.value === undefined) {
						dispatchElementEvent(el, makeEvent('change', { bubbles: true }));
						accepted = true;
					} else {
						return rejectAction(seq, 'action-kind-mismatch');
					}
				} else if (isReadOnly(el)) {
					reason = 'read-only';
				} else if (typeof action.value !== 'string') {
					reason = 'invalid-value';
				} else if (action.value.length > LIMITS.maxActionValue) {
					reason = 'value-too-long';
				} else {
					// R54-1：原生焦点/失焦随 input 提交时，先让 DOM 激活该控件，
					// 这样选区恢复、React onFocus/onBlur 与 el.blur() 的 focusout 才会真实触发。
					if (action.focus === true || action.blur === true) focusElement(el, win);
					const composing = action.composing === true;
					const active = doc !== null && doc !== undefined && doc.activeElement === el;
					let selectionStart = null;
					let selectionEnd = null;
					if (active && typeof el.selectionStart === 'number') {
						selectionStart = el.selectionStart;
						selectionEnd = typeof el.selectionEnd === 'number' ? el.selectionEnd : selectionStart;
					}
					if (type === 'input') {
						const applied = nativeValueSetter(el, action.value);
						if (!applied) { try { el.value = action.value; } catch (error) { /* 无法写入 */ } }
						if (active && selectionStart !== null && typeof el.setSelectionRange === 'function') {
							try {
								const nextValue = action.value.length;
								const start = Math.min(selectionStart, nextValue);
								const end = Math.min(selectionEnd, nextValue);
								el.setSelectionRange(start, end);
							} catch (error) { /* 选区恢复失败不影响 input 事件 */ }
						}
						const inputEvent = makeInputEvent('input', { inputType: 'insertText', data: action.value });
						dispatchElementEvent(el, inputEvent);
						if (!composing && (action.commit === true || action.blur === true)) {
							dispatchElementEvent(el, makeEvent('change', { bubbles: true }));
						}
						if (action.blur === true && typeof el.blur === 'function') {
							try { el.blur(); } catch (error) { /* 忽略 */ }
						}
						accepted = true;
					} else {
						if (action.value !== undefined) {
							const applied = nativeValueSetter(el, action.value);
							if (!applied) { try { el.value = action.value; } catch (error) { /* 无法写入 */ } }
							dispatchElementEvent(el, makeInputEvent('input', { inputType: 'insertText', data: action.value }));
						}
						if (!composing) dispatchElementEvent(el, makeEvent('change', { bubbles: true }));
						accepted = true;
					}
				}
			} else if (type === 'focus') {
				if (typeof el.focus !== 'function') reason = 'not-focusable';
				else {
					focusElement(el, win);
					accepted = true;
				}
			} else if (type === 'blur') {
				if (typeof el.blur !== 'function') reason = 'not-focusable';
				else {
					// 原生已经失焦而隐藏 DOM 未激活时，先短暂激活再 blur，确保 focusout 被页面收到。
					if (doc !== null && doc !== undefined && doc.activeElement !== el) focusElement(el, win);
					try { el.blur(); } catch (error) { /* 忽略 */ }
					accepted = true;
				}
			}

			if (!accepted && reason.length === 0) reason = 'dispatch-failed';
			state.actionCount += 1;
			if (accepted) {
				state.dirty = true;
				scheduleFlush();
				const valueWrite = type === 'input' || (type === 'change' && (kind === 'text-input' || kind === 'textarea'));
				const latestToken = editTokens.get(el) || 0;
				if (valueWrite && editToken > latestToken) {
					editTokens.set(el, editToken);
					invalidatePendingEdit(el, editToken);
				}
				const textSubmit = type === 'input' && (kind === 'text-input' || kind === 'textarea') &&
					typeof action.value === 'string' && action.composing !== true && action.focus !== true &&
					(action.commit === true || action.blur === true) && !originalSecret && !isSecretInput(el, inputTypeOf(el));
				const sliderSubmit = sliderTarget !== null;
				// A controlled field may synchronously restore its previous value. In that
				// case the next diff is empty, so the acknowledgement must end the draft.
				const replaced = sliderTarget !== null ? rangeFields(el)?.value !== sliderTarget :
					type === 'input' && action.composing !== true && (action.commit === true || action.blur === true) &&
					!originalSecret && !isSecretInput(el, inputTypeOf(el)) && el.value !== action.value;
				if (replaced) {
					accepted = false;
					reason = 'value-replaced';
				} else if (editTicketValue > 0 && (textSubmit || sliderSubmit)) {
					if (editTokens.get(el) === editToken) {
						scheduleDeferredAck(el, nodeId, seq, editTicketValue, sliderSubmit ? 'slider' : kind,
							sliderSubmit ? sliderTarget : action.value, editToken);
					}
					return { ok: true, accepted: true, seq, deferred: true };
				}
			}
			emitAck(seq, accepted, reason);
			return accepted ? { ok: true, accepted: true, seq } : rejectActionNoEmit(seq, reason);
		}

		function rejectActionNoEmit(seq, reason) {
			return { ok: false, accepted: false, seq, reason };
		}

		return {
			version: PROTOCOL_VERSION,
			limits: LIMITS,
			subscribe,
			unsubscribe,
			dispose,
			getTree,
			dispatch: dispatchAction,
			meta,
			snapshotMeta,
			rootChanged() {
				if (state.enabled) onMutation();
			},
			flush: flushNow
		};
	}

	return {
		version: PROTOCOL_VERSION,
		protocol: 'compat-ui',
		PROXY_GLOBAL,
		ROOT_SELECTOR,
		MESSAGE_TYPES,
		LIMITS,
		ACTION_TYPES,
		OBSERVED_ATTRIBUTES,
		configureWireProjection,
		createCompatUi
	};
})();
