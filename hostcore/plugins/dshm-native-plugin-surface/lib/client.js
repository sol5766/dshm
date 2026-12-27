window.__ModuleLoader__.load({
	id: "@deepseek-ai/dshm-native-plugin-surface",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let React = require("react");

/**
 * DSHM 端侧的 **原生插件面** —— 浏览器半边（嵌在原生表面的 WebView 里）。
 *
 * ── 各载体，同一套桥 ───────────────────────────────────────────────
 * · `settings`（第一轮，原生设置页）：把官方 `settings.section` 分区搬进原生设置外壳。
 *   注册一个专用 `main` 面板并 `ctx.layout.selectPanel()`，WebView 整块只剩分区正文。
 * · `right-dock`（第二轮，原生右侧坞页签）：**不碰布局、不换页**，只让上游 `rightbar`
 *   在 WebView 里显示，并用 CSS 把 dsh 其余列收起 ⇒ 原生坞里看到的就是插件自己的
 *   真实右侧页签（Better Sidebar 的 `files` 等），一个像素都不重画。
 * · `main-panel`（第三轮，原生内容区）：**不注册任何槽位**，只从真实台账里发现
 *   "插件自己的原版 main 面板"（`ctx.slots.entries('main')` 的 keyed key 与
 *   `sidebar.panellist` 的 list id 同源对齐），再用真实 `ctx.layout.selectPanel()`
 *   选中它，CSS 只放行这一块（原生标题栏 / 返回 / 导航仍是原生的）。
 * · `session-header`（第四轮，原生会话头弹窗）：**不注册槽位、不换页**，只让上游
 *   `ConversationSession` 渲染出来的**真实会话头工具条**（`renderSlot(
 *   'conversation.session.header.utilities')` 的落点 `.headerUtilities`）在 WebView 里
 *   钉到顶部；其余会话 chrome 收起。该落点由 pack 补丁写入稳定属性
 *   `data-dshm-session-header-utilities=<sessionId>`（见 `tools/lib/settings-handoff.mjs`
 *   `patchSessionHeaderUtilities`），本插件只按这个属性判定"这条会话的头真的上屏了"。
 * · `session-panel`（原生会话面板面）：**不重画面板**。pack 的 `patchNativePluginSessionPanel`
 *   已经把该会话的 `conversation.view` chat 项换成只渲染 stock `ChatAside` 的轻量组件，
 *   所以 WebView 里已有原版 SessionPanel 结构。本插件按精确注入会话 `openSessionOnce`
 *   把它打开，等真实 toggle（`dsh-session-panel-toggle-<id>`）出现后**只点一次**
 *   （`aria-expanded` 已为 true 或真实 panel 已在屏时不点），再用
 *   `dsh-session-panel-<id>` 上的 `data-session-panel` + 本页轻量 tag 判定 ready；
 *   Esc / 外点收起仍走 stock，`aria-expanded=false` 且真实部件已隐藏/退场时报
 *   `closeRequested`。CSS 只放行这块真实 panel 与相关 modal/menu/toast portal，
 *   整个 stock chat/composer 不可见。
 * · `shell-overlay`（第五轮，原生 ROOT WebUI 浮层）：**不注册槽位、不改布局**，只调用
 *   stock 上下文菜单 provider 的 `ctx.contextMenus.open(<captured target>, point)` 让真实菜单
 *   上屏；Web 正文按 CSS 收起、底色透明，stock `[data-shell-overlay]` 层与 body 上的菜单
 *   portal 原样保留。菜单本体、Esc / 外点关闭全由 stock provider 负责，本插件只读"是否
 *   真的上屏"。捕获目标来自 `__DSHM_NATIVE_PLUGIN_MENU_TARGET__`（`sessionHeader` /
 *   `session` / `workspace`），缺省时才用旧 `__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__`
 *   构造 `sessionHeader`。
 * · `native-menu`（第六轮，ArkUI 原生菜单投影）：**不开 Web 菜单**，只用 stock
 *   `ctx.contextMenus.resolve(<captured target>)` 拿同一份 `MenuActionView` 现算表，
 *   压平成 `menuItems` 交给原生绘制；选中一个启用叶子时
 *   调**一次** `resolution.select(id)`（`void`，stock 内部自己 `dispose()`），随后本页
 *   留给原版异步效果（modal `role=dialog[aria-modal]` 可交互 / toast `role=alert` 只读），
 *   效果消退再走与 `shell-overlay` 相同的有界宽限，最后 `closeRequested`。
 *   不抓 DOM 文本、不跨边界传回调；原版 Web 菜单仍可由原生另起 `shell-overlay` 得到。
 * · `conversation-views`（第十轮，原生会话视图页）：**不注册槽位、不重画视图**，由 pack
 *   编译钩子 `__DSHM_NATIVE_CONVERSATION_VIEWS__(sessionId, tabs, activeId, selectView)`
 *   实时送入同一会话里真实注册的插件视图；本插件只投影目录、只用 stock 回调选中，
 *   再用 pack 写在正文上的 `data-dshm-conversation-view=<id>` 独立确认可见后才放行 CSS。
 *   内置聊天按 id 排除（原生会话页仍承载聊天）；空态不动布局，原生返回/重新挂载照常。
 *
 * · `hero-frame`（conversation.hero.frame HOC）：不注册槽位、不复制正文。只在第三方
 *   `conversation.hero.frame` 层真实注册时，按精确会话（或唯一 hero 锚点）把正文根钉到
 *   原生正文几何，隐藏官方滚动正文、露出包裹层自己的装饰；官方正文与输入区保持原生。
 *
 * 所有模式都只在原生于 document start 写入 `globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__`
 * 时才生效；其它环境（桌面网页、普通壳）`apply()` 立即 return，零注册、零副作用。
 *
 * ── 核实的官方契约（本机 alpha.3，dist/core/work/dsh-core-0.2.3-alpha.3+dshm.28）────
 * · 右坞服务由 `@deepseek-ai/dsh-client-ui-sidebar-right` 自证：
 *   `ctx.reflect.provide('sidebarRightTabs', tabs)` /
 *   `ctx.reflect.provide('sidebarRight', controller)`（lib/client.js `:128719`）。
 *   ⇒ 注入名就是 `sidebarRightTabs` / `sidebarRight`（cordis `reflect.provide` 按名入 ctx）。
 * · 注册表：`entries()` → 当前 in-force 的定义数组（`active().map(e => e.definition)`，
 *   definition 形如 `{id, kind, title(address), multiple?, priority?}`）；
 *   `get(kind)` → 该 kind 的 in-force 定义；`subscribe(fn)` 变更通知。
 *   kind 的接管语义是 `RANKS = {extension:3, builtin:2, fallback:1}` 的 `enter/leave`
 *   （`inForce`/`shadowed`，`:109181`）——Better Sidebar 用 `extension` 接管 `files`。
 * · 控制器：`openTabIn(sessionId, kind, options)`（显式会话；`actionsFor(sessionId)` 不存在
 *   时静默 no-op）、`openTab(kind, options)`（只认**已上屏**会话，内部 `require()` 会抛
 *   `sidebarRight: no session surface is mounted`，`:70393`）。
 *   `placeTab` 的可选项只认 `paneId / replaceTab / revealIfOpened / preferNewPane / params`
 *   （`:61161` / `:59443`），没有"只留一个页签"的开关。
 * · 上屏会话：`actions.setExpanded(sessionId, true)`（ExpandButton 同一条 store 动作）；
 *   `openDockTab` 之前必须先让会话在 WebUI 里被 adopt（`adopted` 由会话视图订阅填充，
 *   `:57555`），否则 `actionsFor` 永远 undefined。
 * · 会话绑定沿用既有交接口：`__DSHM_OPEN_WORKSPACE_SESSION__`（
 *   `tools/pack-core.mjs:4929` 给 `dsh-client-ui-workspace` 打的 `openById`），
 *   它对 `sessions.list` / `archivedSessionIds` / 子智能体地址做前置校验。
 * · 上游 DOM 锚点（CSS 只认这些，不认哈希类名）：
 *   面板 `[data-sidebar-right-panel][data-sidebar-right-session="<id>"]`
 *   （`data-sidebar-right-panel` 值是 `push|fullscreen`，展开时另有 `data-sidebar-right-open`）；
 *   页签体 `[data-sidebar-right-tab="<occurrence>"]`；帧 `div:has(> [data-shell-bottom])`。
 *   `RightbarRoot` 只为 `views` 里的会话渲染（`visible = panelInfo.activePanelId === null`）。
 * · `main` 是 **keyed** 槽位（ui-layout `src/client/index.ts:75` / `:202`），保留 key
 *   `conversation` 托管会话正文；`ctx.slots.entries('main')` 是原始注册（含被遮蔽项），
 *   `entriesOfSlot('main')` 是每格赢家。`ctx.layout.selectPanel(id)` 的前置校验是
 *   `ctx.slots.entries('main').some(e => e.options.key === id)`，未注册即抛
 *   `layout.selectPanel: main panel "<id>" is not registered`（`service.ts:72-80`）。
 * · `sidebar.panellist` 是 **list** 槽位（ui-sidebar `contract/slots.ts:53`）；它的
 *   `options.id` 与 main 的 `options.key` 是同一个 `MainPanelId`
 *   （`service.ts:15-16`：Identity shared by a sidebar panel entry and its main-slot
 *   occupant）。原生侧栏清单与原生面板注册表就是按这个身份对齐的。
 * · 布局锚点（CSS 只认这些，不认哈希类名）：main 面板包装 `[data-global-panel]`
 *   （`AppFrame.tsx:57`，`activePanelId !== null` 时才出现），帧
 *   `div:has(> [data-shell-bottom])`。
 * · 上下文菜单（`@deepseek-ai/dsh-client-ui-context-menu` `src/client/index.ts:106-137`）：
 *   `ctx.contextMenus.open(target, point)` 直接 `show()`；`active` 是菜单目标的 snapshot
 *   （`null` ⇒ 已关）；`register` 由各插件按 `target` kind 提供动作，`sessionHeader` 族由
 *   ui-workspace 注册（`session.id`，order 200，value 只有 `{sessionId}`）。
 *   菜单体注册在 `shell.overlay`（`MenuOverlay`，index.ts:174-185），`Menu` 本体 `portal`
 *   到 `document.body`（`Menu.tsx:650`）；上屏锚点是 `[data-context-menu][role="menu"]`
 *   （`Menu.tsx:589-591`，退出动画期间 role 已撤）。Esc / 外点关闭由 provider 自己的
 *   document 监听完成（index.ts:152-173），调用方不需要也不应该再接管。
 * · `resolve` 契约（`registry.ts:68-171` / `types.ts:110-123`，**实测**）：返回每次独立的
 *   occurrence `{source, ready, select(id): void, dispose()}`；`source` 是
 *   `ObservableSnapshot<readonly MenuActionView[]>`（`getSnapshot/subscribe`），`ready`
 *   在所有 provider settle 后 resolve，`select` 选中即内部 `dispose()`，且拒绝
 *   disabled / 有 children 的项。`MenuActionView` 字段：`{id,label,commandId?,disabled?,
 *   icon?{key,src?},danger?,separatorBefore?,afterContent?,children?}` —— **没有**
 *   `checked`（native-menu 投影对它做宽松读取，缺省 false）。
 *
 * ── 纪律 ──────────────────────────────────────────────────────────
 * · 不注册 `settings.section`、不改上游插件、不重画页签正文；`main-panel` 模式连
 *   `main` 槽位都不注册（正文就是插件自己的原版面板）。
 * · 非显式模式零副作用；`settings` / `right-dock` 模式行为与本轮之前逐字节等价。
 * · 所有订阅与定时器都在 `ctx.effect` 的清理里撤掉，不留全局残留。
 *
 * @module dshm-native-plugin-surface/client
 */

/* ==== DSHM COMPAT UI BEGIN (byte-identical to ./compat-ui.js; embedded verbatim for single-file module loader) ==== */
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
/* ==== DSHM COMPAT UI END ==== */

/** 本插件的模块 id / 包名（样式登记与摘除按它精确匹配）。 */
const PKG = '@deepseek-ai/dshm-native-plugin-surface';

/**
 * 样式标签的登记 id。
 * 摘除按 `style[data-plugin=<模块 id>]` 精确匹配
 * （`@deepseek-ai/dsh-client-modules/lib/client.js:194-197` 的 removeOwnedStyles），
 * 所以 `data-plugin` 必须写成包名，不能写模块 id。
 */
const CSS_TAG = PKG + '/NativePluginSurface.module.css';

/** React.createElement 的短名（本文件不 require react/jsx-runtime，与仓内既有插件一致）。 */
const jsx = React.createElement;

/** 原生在 document start 写入模式的全局名（原生侧同一个字面量）。 */
const MODE_GLOBAL = '__DSHM_NATIVE_PLUGIN_SURFACE_MODE__';

/** 原生在 document start 写入目标会话 id 的全局名（右坞 / 会话头 / 旧版菜单回退读）。 */
const SESSION_GLOBAL = '__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__';

/**
 * 原生在 document start 写入「要直达的原版设置分区 id」的全局名（仅 settings 模式）。
 * 用于把第三方 `settings.section` 镜像成原生导航后的直达；空串 = 不指定。
 */
const SETTINGS_SECTION_GLOBAL = '__DSHM_NATIVE_PLUGIN_SETTINGS_SECTION__';

/**
 * 原生在 document start 写入的“被点对象”全局名（native-menu 与 shell-overlay 共用）。
 * 形状必须是 `{kind,value}`；缺省时才回退到 `SESSION_GLOBAL` 的旧会话头语义。
 */
const MENU_TARGET_GLOBAL = '__DSHM_NATIVE_PLUGIN_MENU_TARGET__';

/**
 * 被点对象的严格白名单。字段名与 stock 契约完全一致：
 * · `sessionHeader` —— ui-workspace 注册的会话头目标，值只有 `{sessionId}`；
 * · `session`       —— 侧栏会话行，`{sessionId,displayTitle}`；
 * · `workspace`     —— 侧栏工作区行，`{workspaceId,path,displayTitle}`。
 * 任何其它 kind、缺字段、多字段或类型不符都按显式非法目标处理，不回退。
 */
const MENU_TARGET_FIELDS = {
	sessionHeader: ['sessionId'],
	session: ['sessionId', 'displayTitle'],
	workspace: ['workspaceId', 'path', 'displayTitle']
};

/** 既有会话交接口（`dsh-client-ui-workspace` 的 ArkUI 补丁）。 */
const OPEN_SESSION_GLOBAL = '__DSHM_OPEN_WORKSPACE_SESSION__';

/**
 * ui-conversation `/file` 贡献的窄钩子（pack 侧补丁只在这一条贡献的
 * `input.click()` 之前调用）。本插件只在 command-menu 作用域内注册它：
 * 授权窗口是**同步**的 `controller.pick` 调用，命中原版 `name === 'file'`
 * 且该行启用时才放行一次；返回 `true` ⇒ 原版跳过自己的 `input.click()`，
 * 返回 `false` ⇒ 原版照常走自己的绑定/派发。不接收也不返回任何文件数据。
 */
const FILE_PICK_GLOBAL = '__DSHM_NATIVE_PLUGIN_FILE_PICK__';

/** 原生读取快照、调用选择的桥对象名。 */
const SURFACE_GLOBAL = '__DSHM_NATIVE_PLUGIN_SURFACE__';

/**
 * 原生侧用自己的外壳（ArkUI 标题栏/返回/分区导航，或坞页签）包住这个 WebView，
 * 所以本插件在文档根上打一个属性，CSS 据此只放行正文、收起 dsh 自己的列。
 */
const MODE_ATTR = 'data-dshm-native-plugin-surface';

/** 本插件独占的 main 面板 key（ctx.layout.selectPanel 的入参，也是 slots 的 keyed key）。 */
const MAIN_KEY = 'dshm-native-plugin-surface';

/** `settings.section` 槽位名（官方契约名）。 */
const SECTION_SLOT = 'settings.section';

/** 官方分区页 Factory 名（由 ui-settings-general 注册，本插件只渲染）。 */
const SECTION_VIEW_FACTORY = 'settings.section.view';

/** 载体一：原生设置页。 */
const MODE_SETTINGS = 'settings';
const MODE_GENERAL_EXTENSIONS = 'general-extensions';
/**
 * 设置域槽位的真实宿主（settings-domain）。
 *
 * 与 `settings` 的差别：`settings` 把**整个分区正文**搬进原生；本模式只搬**一个槽位**
 * ——设置窗口 chrome（header/close/action/notice/launcher/…）、Models 的逐提供方卡片与
 * 尾部、远程连接的正文与扩展、插件管理器的 Connectors 页签，以及首启弹窗里的登录槽。
 *
 * 三种路由（`slot` 决定，客户端只认白名单，未知值直接报错）：
 *   · 分区正文：注册专用 main 面板，用原版 `settings.section.view` 渲染 models /
 *     remote-connection，再在 DOM 里精确选中该槽；
 *   · 设置壳：不换页，用原版 `settings.trigger` 自己打开设置窗口，选中 chrome 槽
 *     （`settings.section.icon` 还会按 `section` 切到对应导航行）；
 *   · 插件页签：`layout.selectPanel('plugins')` 后点原版 Connectors 页签，选中
 *     `connectors.actions` / `connectors.custom` / `connector.account`。
 *
 * 页面只把**被选中槽的 DOM 子树**置为可见（其余 `visibility:hidden`），并把实测高度
 * 经 `__DSHM_NATIVE_PLUGIN_SETTINGS_DOMAIN__.snapshot()` 交给原生，由原生按高度裁剪
 * ArkWeb；槽里没有可露出内容时高度为 0，原生整块不出现。
 */
const MODE_SETTINGS_DOMAIN = 'settings-domain';
/** 原生在 document start 写入的目标槽 id / 键 / 分区 / 标签（本模式专用）。 */
const DOMAIN_SLOT_GLOBAL = '__DSHM_NATIVE_PLUGIN_SETTINGS_SLOT__';
const DOMAIN_KEY_GLOBAL = '__DSHM_NATIVE_PLUGIN_SETTINGS_SLOT_KEY__';
const DOMAIN_LABEL_GLOBAL = '__DSHM_NATIVE_PLUGIN_SETTINGS_SLOT_LABEL__';
const DOMAIN_SECTION_GLOBAL = '__DSHM_NATIVE_PLUGIN_SETTINGS_SLOT_SECTION__';
const DOMAIN_ACTIVE_SECTION_GLOBAL = '__DSHM_NATIVE_PLUGIN_SETTINGS_SLOT_ACTIVE_SECTION__';
/** 本页当前槽位的根标记属性，供槽位专属布局（如 16vp 图标位）使用。 */
const DOMAIN_SLOT_ATTR = 'data-dshm-domain-slot';
/** 原生轮询的快照桥名。 */
const DOMAIN_BRIDGE_GLOBAL = '__DSHM_NATIVE_PLUGIN_SETTINGS_DOMAIN__';
/** 分区正文路由：槽 → 原版 settings 分区 id。 */
const DOMAIN_SECTION_ROUTES = {
	'settings.models.provider-card': 'models',
	'settings.models.footer': 'models',
	'settings.remoteConnection.content': 'remote-connection',
	'settings.remoteConnection.extensions': 'remote-connection'
};
/** 插件管理器页签路由。 */
const DOMAIN_CONNECTOR_SLOTS = new Set(['connectors.actions', 'connectors.custom', 'connector.account']);
/** 需要真实设置 modal（SettingsRoot dialog）的槽位；其余路由不打开设置壳。 */
const DOMAIN_MODAL_SLOTS = new Set([
	'settings.header', 'settings.close', 'settings.action', 'settings.notice',
	'settings.launcher', 'settings.launcher.notifications', 'settings.onboarding',
	'settings.section.icon', 'settings.models.sign-in'
]);
/** 本域 17 槽：页面只接受这些值，其它字符串按显式非法处理。 */
const DOMAIN_SLOTS = new Set([
	'settings.header', 'settings.close', 'settings.action', 'settings.notice',
	'settings.launcher', 'settings.launcher.notifications', 'settings.trigger',
	'settings.onboarding', 'settings.section.icon',
	'settings.models.sign-in', 'settings.models.provider-card', 'settings.models.footer',
	'settings.remoteConnection.content', 'settings.remoteConnection.extensions',
	'connectors.actions', 'connectors.custom', 'connector.account'
]);

/**
 * 每个槽位需要排除的**原生已复刻**注册模块；其余注册项（包括 stock 功能包注册的
 * launcher / onboarding / connectors 等原版内容）都应当按原槽露出。
 */
/**
 * 每个槽位需要排除的**原生已复刻**注册模块。
 *
 * 这里不是“排除所有 stock”：settings-account / settings-models / connectors 这些
 * 功能包注册的正是原版真实内容，应当按原槽露出；只有设置壳自己已经画过的
 * header / close / trigger（避免在原生 chrome 上再画第二份）和原生已重写的
 * remote-connection 正文（避免地址 / 邀请 / 配对卡重复）需要排除。
 */
const DOMAIN_SLOT_EXCLUDED_MODULE = {
	'settings.header': 'dsh-client-ui-settings-general',
	'settings.close': 'dsh-client-ui-settings-general',
	'settings.trigger': 'dsh-client-ui-settings-general',
	// 通知行的 stock 内容其实只是 launcher.notifications 子槽；通知由下方
	// 独立挂载点承接，父行再放一份就会重复。
	'settings.notice': 'dsh-client-ui-settings-account',
	'settings.remoteConnection.content': 'dsh-client-remote-connection'
};

/**
 * settings-domain 的**注册表预检**模式。
 *
 * 原生在设置面板打开时只挂一块 1vp 的透明 ArkWeb（不是每槽一块），页面在
 * document start 后现读 `ctx.slots.entriesOfSlot(...)`，按上表的 stock 模块过滤，
 * 只上报"确实有可露出注册项"的槽与 key。原生据此才为对应槽挂真正的内容 WebView；
 * 一个槽都没注册时，连一块内容 WebView 都不起。
 */
const MODE_SETTINGS_DOMAIN_REGISTRY = 'settings-domain-registry';
const DOMAIN_REGISTRY_GLOBAL = '__DSHM_NATIVE_PLUGIN_SETTINGS_DOMAIN_REGISTRY__';
const DOMAIN_REGISTRY_MAX_KEYS = 64;
const DOMAIN_REGISTRY_MAX_KEY_CHARS = 256;

/** 探针上限：设置壳与插件页都要等原版自己挂载，不能立刻判空。 */
const DOMAIN_PROBE_TIMEOUT_MS = 12000;
const DOMAIN_PROBE_INTERVAL_MS = 250;
const DOMAIN_MAX_HEIGHT = 2400;
/** 分区正文面板的 main key（与固定 MAIN_KEY 分开，避免和 settings 模式互抢）。 */
const DOMAIN_MAIN_KEY = 'dshm-settings-domain';
const DOMAIN_CSS_ID = PKG + '/SettingsDomainSlot.css';
/** 当前分区面板要渲染的分区 id（同一页面只有一个实例，模块变量足够）。 */
let domainSectionId = '';

/** 载体二：原生右侧坞页签（只显示上游 `rightbar`）。 */
const MODE_RIGHT_DOCK = 'right-dock';

/** 载体三：原生内容区里的**原版插件 main 面板**（不注册槽位，只选中别人的）。 */
const MODE_MAIN_PANEL = 'main-panel';

/** 载体四：原生会话头弹窗（只显示上游真实 `conversation.session.header.utilities`）。 */
const MODE_SESSION_HEADER = 'session-header';

/**
 * 载体四·二：原生会话面板面。pack 已把该会话的 chat 视图换成 stock `ChatAside`，
 * 本插件只点开真实 toggle、等真实 panel 上屏，收起仍交给 stock。
 */
const MODE_SESSION_PANEL = 'session-panel';

/** 载体五：原生 ROOT WebUI 浮层（只让 stock `shell.overlay` + 门禁菜单上屏）。 */
const MODE_SHELL_OVERLAY = 'shell-overlay';

/**
 * 载体六：原生 ArkUI 菜单投影（**不开 Web 菜单**，只用 stock
 * `ctx.contextMenus.resolve(target)` 把同一份动作解析结果交给原生绘制）。
 */
const MODE_NATIVE_MENU = 'native-menu';

/**
 * 载体七：浏览器伴随命令菜单。Workbench 保留原生会话与草稿，只在用户
 * 主动打开时把**原版命令候选**与 **popupSelect 选项**投影给 ArkUI；
 * 选中仍走 `inputTriggers.sessionOf(actx)` / `commandUi.popupFor(actx)`
 * 的原版控制器，不抓 DOM、不合成 submit/text。
 */
const MODE_COMMAND_MENU = 'command-menu';
const MODE_INPUT_TRIGGER_MENU = 'input-trigger-menu';

/**
 * 载体八：浏览器伴随侧栏「更多」菜单。原生侧只垫一块透明 ArkWeb，页面点开
 * **原版 stock 侧栏 PanelMoreMenu**（pack 给按钮加 `data-dshm-sidebar-more-trigger`，
 * 给真实 portal 菜单列表加 `.dshm-sidebar-more-menu`），不重画任何菜单；
 * 用户选中原版「浏览插件 / 创建插件」时，pack 的同步回调把精确动作交给本页。
 */
const MODE_SIDEBAR_MORE = 'sidebar-more';

/**
 * 载体九：浏览器伴随右侧「更多」菜单。与 `sidebar-more` **共用同一套**生命周期 /
 * 快照 / 一次性动作校验，并在点开菜单之前先绑定注入会话、用既有 `openDockTab`
 * 打开真实 `guide` 页签。触发点在**精确会话的可见已展开真实面板**里找：先认 pack
 * 给 stock GuideMoreMenu 写的 `[data-dshm-right-guide-more-trigger]`；Better Sidebar
 * 0.33.0 用真实插件替换 GuideBody 后没有这个标记时，回落插件自绘的
 * `[data-guide-more="true"][aria-haspopup="menu"]`，并用 body 直挂 `[data-menu-material]`
 * 基线 + 唯一新鲜 `role=menu` 识别它自己的菜单（不重画、不误标既有菜单）。
 */
const MODE_RIGHT_GUIDE_MORE = 'right-guide-more';

/**
 * 载体十：原生会话视图页。只显示**同一条注入会话**里上游真实注册、真实渲染的
 * 插件会话视图（原版 trajectory、stats 等），不重画任何视图正文；内置聊天由原生
 * 自己的会话页承载，所以从投影里排除。
 *
 * 事实由 pack 编译进上游 React 的钩子
 * `__DSHM_NATIVE_CONVERSATION_VIEWS__(sessionId, tabs, activeId, selectView)` 实时送入：
 * tabs 是真实注册的 `{id,label}`，activeId 是上游当前的视图 id，selectView 是上游
 * 自己的切换回调。本页只登记这些事实、按快照投影，选中时也只调这个 stock 回调。
 */
const MODE_CONVERSATION_VIEWS = 'conversation-views';

/** pack 编译进上游会话视图切换组件的同步登记钩子（只在本模式作用域内存在）。 */
const CONVERSATION_VIEWS_GLOBAL = '__DSHM_NATIVE_CONVERSATION_VIEWS__';

/**
 * pack 补丁写在**真实视图正文**上的稳定属性，值就是视图 id。
 * 本插件按它独立确认“选中的那一个视图正文真的上屏了”，不依赖 React 上报的 activeId。
 */
const CONVERSATION_VIEW_ATTR = 'data-dshm-conversation-view';

/** 本插件独占的类：只给已确认可见的那一个视图正文打上，CSS 只放行它。 */
const CONVERSATION_VIEW_ACTIVE_CLASS = 'dshm-conversation-view-active';

/**
 * 内置聊天的保留视图 id（**只按 id 过滤**，没有包名白名单）。
 * 原生会话页本身承载聊天，Web 的聊天视图不需要也不能被投到原生视图条里；
 * 其它任何真实注册的视图（trajectory / stats / 第三方）都原样放行。
 * 旧构建用 `conversation` 作聊天视图 key，一并排除。
 */
const BUILTIN_CHAT_VIEW_IDS = new Set(['chat', 'conversation']);

/** pack 给原版侧栏「更多」按钮写的稳定属性（本插件只按它找真实 toggle）。 */
const SIDEBAR_MORE_TRIGGER_SELECTOR = '[data-dshm-sidebar-more-trigger]';

/** pack 给真实右侧 GuideMoreMenu 按钮写的稳定属性（right-guide-more 只按它找 toggle）。 */
const RIGHT_GUIDE_MORE_TRIGGER_SELECTOR = '[data-dshm-right-guide-more-trigger]';

/**
 * Better Sidebar 0.33.0 用**真实插件**替换了 stock GuideBody：没有 pack 标记的右侧
 * 触发按钮，只剩插件自己渲染的 Guide「更多」按钮（`data-guide-more="true"` +
 * `aria-haspopup="menu"`）。只在精确会话的真实右侧面板内回落找它。
 */
const RIGHT_GUIDE_REPLACEMENT_TRIGGER_SELECTOR = '[data-guide-more="true"][aria-haspopup="menu"]';

/** 右坞面板的展开标记（文档：展开时面板另有 `data-sidebar-right-open`）。 */
const PANEL_OPEN_ATTR = 'data-sidebar-right-open';

/**
 * stock Menu 的 body 直挂 portal 标记（`Menu.tsx` 的 createPortal 目标是 document.body）。
 * 替换触发点打开的菜单不在 pack 标记里，只按这个 stock 属性识别。
 */
const MENU_MATERIAL_ATTR = 'data-menu-material';
const MENU_MATERIAL_SELECTOR = '[' + MENU_MATERIAL_ATTR + ']';

/** right-guide-more 在点开菜单之前要绑定的真实右坞页签 kind。 */
const RIGHT_GUIDE_DOCK_KIND = 'guide';

/** pack 与原版替换触发共用的「更多」菜单标记类（CSS 放行 / 观察器都按它识别）。 */
const SIDEBAR_MORE_MENU_CLASS = 'dshm-sidebar-more-menu';

/** 原版「更多」菜单 portal 列表元素上的稳定类名（同一元素还有 `role=menu`）。 */
const SIDEBAR_MORE_MENU_SELECTOR = '.' + SIDEBAR_MORE_MENU_CLASS;

/**
 * pack 在原版侧栏「浏览插件 / 创建插件」的**真实入口回调**里同步调用的全局钩子。
 * 只接受两个精确动作；返回 `true` 表示本页接下了这次一次性交接。
 */
const SIDEBAR_ACTION_GLOBAL = '__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__';

/** 原版侧栏「更多」允许的两个精确动作（与原生 `DesktopNativePluginSurface` 同字面量）。 */
const SIDEBAR_ACTION_BROWSE = 'browse-plugins';
const SIDEBAR_ACTION_CREATE = 'create-plugin';

/** `create-plugin` 附带原版草稿的字符上限（按原始字符串长度，不截断）。 */
const SIDEBAR_PROMPT_MAX = 4096;

/** 命令候选的 source 名（ui-commands 注册的 '/' 源）。 */
const COMMAND_SOURCE = 'command';

/** 原版 popup 搜索查询长度上限（字符数）；超限拒绝，不截断。 */
const COMMAND_SEARCH_MAX = 256;

/**
 * 打开命令候选用的合成 hit：只带位置与 pick-time span（draftRev=0
 * 表示不认任何 Web 草稿的 CAS）。本插件不输入文本，也不改动原生草稿。
 */
const COMMAND_HIT = {
	trigger: '/',
	query: '',
	quoted: false,
	position: 'leading',
	span: { start: 0, end: 0, draftRev: 0 }
};

/**
 * document-start 可选的命令位置开关（原生写入，本页只读）。原生没有把真实草稿
 * 交进页面，命令必须由原生自己承接：显式 `false` 表示命令按 inline 触发，
 * 其余（含缺省）沿用 leading。这里只读一个开关，不读也不传任何草稿正文。
 */
const COMMAND_LEADING_GLOBAL = '__DSHM_NATIVE_PLUGIN_COMMAND_LEADING__';

/** 合成 hit：只按 document-start 开关切换位置，span 始终保持 `COMMAND_HIT.span`。 */
function commandMenuHit() {
	const leading = globalThis[COMMAND_LEADING_GLOBAL];
	if (leading === false || leading === 'false') return { ...COMMAND_HIT, position: 'inline' };
	return COMMAND_HIT;
}

/** 只认合成 hit 的精确 span：三个字段必须与原版 pick 传回的完全一致。 */
function sameCommandHitSpan(span) {
	return isRecord(span)
		&& span.start === COMMAND_HIT.span.start
		&& span.end === COMMAND_HIT.span.end
		&& span.draftRev === COMMAND_HIT.span.draftRev;
}

/** claim.name 必须就是被选行名，且不含空白、斜杠或控制字符。 */
function commandClaimNameValid(name, expected) {
	return typeof name === 'string'
		&& name.length > 0
		&& name === expected
		&& !/[\s/\u0000-\u001f\u007f-\u009f]/.test(name);
}

/** 消费 token 的命令名：本次选中的真实规范名，小写 ASCII 开头，后跟小写数字/下划线/连字符，长度 ≤128。 */
function commandConsumeNameValid(name) {
	return typeof name === 'string'
		&& name.length > 0
		&& name.length <= 128
		&& /^[a-z][a-z0-9_-]*$/.test(name);
}

/** 草稿文本原样接受 Unicode / 多行；超过既有上限拒绝，绝不截断。 */
function commandDraftTextValid(text) {
	return typeof text === 'string' && text.length <= SIDEBAR_PROMPT_MAX;
}

/** 选中叶子后等原版异步可见效果（modal / toast）出现的宽限。 */
const MENU_SELECT_GRACE_MS = 3500;

/** 原版弹窗锚点：`Modal` 是 `role=dialog` + `aria-modal`（Modal.tsx:68）。 */
const OVERLAY_MODAL_SELECTOR = '[role="dialog"][aria-modal="true"]';

/** 原版 toast 锚点：`Toast` 是 `role=alert`（Toast.tsx:78），`--dsh-toast-hold` 由组件给。 */
const OVERLAY_TOAST_SELECTOR = '[role="alert"][style*="--dsh-toast-hold"]';

/** stock 上下文菜单里"会话头"目标族的 kind（value 只有 `{sessionId}`）。 */
const OVERLAY_MENU_KIND = 'sessionHeader';

/** stock 菜单真正上屏的 DOM 锚点（退出动画期间 `role` 已被撤掉）。 */
const OVERLAY_MENU_SELECTOR = '[data-context-menu][role="menu"]';

/** shell-overlay：打开重试节拍与次数（等 provider 注册 `sessionHeader` 目标族）。 */
const OVERLAY_TICK_MS = 150;
const OVERLAY_ATTEMPTS = 20;

/** shell-overlay：从"上屏过"到判定"真的结束了"的宽限（退出动画 / toast 换面）。 */
const CLOSE_GRACE_MS = 320;

/**
 * 上游会话头工具条落点的稳定属性（编译产物里的 `.headerUtilities` owner）。
 * 由 `tools/lib/settings-handoff.mjs` 的 `patchSessionHeaderUtilities` 窄锚点补丁写入，
 * **属性值就是会话 id** ⇒ 上屏判定天然带会话范围，旧会话的头不可能冒充新会话的 ready。
 */
const HEADER_UTILITIES_ATTR = 'data-dshm-session-header-utilities';

/** 原生在 document start 写入目标面板 id 的全局名（仅 main-panel 模式读）。 */
const PANEL_GLOBAL = '__DSHM_NATIVE_PLUGIN_SURFACE_PANEL_ID__';

/**
 * 原生写入的 cordis 插件 id（仅 main-panel 模式读）。非空 ⇒ 本面只承载**这个 cordis 插件的
 * 自定义客户端页**：它由 `dsh-cordis-client-runner` 以模块 id `dyn/<pluginId>` 载入
 * （`moduleIdOf(id) => \`dyn/${id}\``，runner bundle 原文），所以按 `entry.module` 精确匹配，
 * 绝不退到"目录第一条"——那会把别的插件的面板当成它自己的客户端页。
 */
const CORDIS_PLUGIN_GLOBAL = '__DSHM_NATIVE_PLUGIN_SURFACE_CORDIS_PLUGIN__';

/** cordis 客户端半包的模块 id 前缀（与 runner 的 `moduleIdOf` 同一口径）。 */
const CORDIS_MODULE_PREFIX = 'dyn/';

/** keyed main 槽位名（ui-layout 声明，原生面板的落点）。 */
const MAIN_SLOT = 'main';

/** 侧栏面板清单槽位名（list，id 与 main 的 key 同源）。 */
const PANEL_LIST_SLOT = 'sidebar.panellist';

/**
 * 根属性：本面已经在承载一个**已选中**的原版 main 面板。
 * CSS 只在它和 `[data-global-panel]` 同时在场时才收列/pin，选中前不动布局。
 */
const SURFACE_PANEL_ATTR = 'data-dshm-native-surface-panel';

/**
 * 不是"插件自己的原版 main 面板"的保留 key（**只按 key 过滤**，不按包名白名单）：
 * · `conversation`  —— stock 会话正文（`main` 的保留 key，AppFrame 的默认页）；
 * · `plugins` / `schedules` / `forge-review` —— 随包内置面板（原生另有自己的宿主页，
 *   不在这块内容区里重画一遍）；
 * · `MAIN_KEY`     —— 本插件 `settings` 模式专用的伴生面板（不是第三方原版面板）。
 * 这些 id 只用于"别把伴生面/内置面当插件面板"；任何第三方插件注册的 key 都放行。
 */
const RESERVED_MAIN_KEYS = new Set(['conversation', 'plugins', 'schedules', 'forge-review', MAIN_KEY]);

/** 右坞：上游面板的 DOM 锚点（属性名，值见 module 文档）。 */
const PANEL_ATTR = 'data-sidebar-right-panel';
const PANEL_SESSION_ATTR = 'data-sidebar-right-session';

/** 右坞：绑定会话的有界等待（首帧时 WebUI 可能还没 adopt 这条会话）。 */
const BIND_INTERVAL_MS = 250;
const BIND_TIMEOUT_MS = 15000;

/** 右坞：页签打开后等面板真正上屏的有界复查。 */
const SETTLE_INTERVAL_MS = 200;
const SETTLE_BUDGET = 12;

/** 当前生效模式（apply 时定；仅用于标签/诊断，不参与判定）。 */
let activeMode = '';

/**
 * 本次 apply 拿到的槽注册台账（`ctx.slots`）。
 *
 * 只用于**只读**判定「第三方是否真的注册了某个根作用域槽」：
 *   · `conversation.hero.frame` 是 HOC 层，没有自己的 DOM 标记，只能从注册台账确认贡献；
 *   · 不注册、不注入、不改上游台账，读不到就按"无贡献"回退原生。
 */
let slotLedger = null;

/**
 * 设置面的可见状态。原生拿到的 `snapshot()` 就是它的结构化投影。
 * `catalog` 只存 `{id,label}`（原生只认这两个字段）。
 */
const state = {
	ready: false,
	selected: '',
	sectionChosen: false,
	closeRequested: false,
	catalog: []
};

/**
 * R51-3 通用 DOM 语义适配器实例。默认保持 `null`：不创建、不挂观察器、不读 DOM、
 * 不解析/推送任何树；仅当调用方显式调用桥上的 `compatSubscribe()` 才惰性创建。
 */
let compatUi = null;

/** 惰性取得已显式启用的适配器；未订阅前调用只返回未启用投影。 */
function compatController() {
	if (compatUi !== null) return compatUi;
	if (typeof __DSHM_COMPAT_UI_MODULE__ === 'undefined' || __DSHM_COMPAT_UI_MODULE__ === null) return null;
	if (typeof __DSHM_COMPAT_UI_MODULE__.createCompatUi !== 'function') return null;
	if (typeof __DSHM_COMPAT_UI_MODULE__.configureWireProjection === 'function') {
		try {
			__DSHM_COMPAT_UI_MODULE__.configureWireProjection({ checkboxAsSwitch: true });
		} catch (error) { /* 投影配置失败保持默认语义 */ }
	}
	try {
		compatUi = __DSHM_COMPAT_UI_MODULE__.createCompatUi();
	} catch (error) {
		compatUi = null;
	}
	return compatUi;
}

/** snapshot() 的兼容状态投影：从未启用时返回 null（旧快照字段与形状保持不变）。 */
function compatSnapshotMeta() {
	if (compatUi === null) return null;
	try {
		return compatUi.snapshotMeta();
	} catch (error) {
		return null;
	}
}

/** 卸载清理：断开观察器、撤销 rAF/80ms 定时器并释放节点引用。 */
function disposeCompatUi() {
	if (compatUi === null) return;
	try {
		compatUi.unsubscribe();
	} catch (error) { /* 清理失败不阻塞插件卸载 */ }
	compatUi = null;
}

/**
 * 右坞面的状态。`tabs` 是注册表的 in-force 页签（`{id:kind,label}`），
 * `selected` 是**kind**（原生按 kind 选页签，不按 definition id）。
 */
const dock = {
	sessionId: '',
	opened: false,
	bound: false,
	ready: false,
	selected: '',
	tabs: [],
	error: ''
};

/**
 * 原版 main 面板面的状态。
 * `target` 是原生写死的目标 id（可为空 ⇒ 取目录第一条）；
 * `selected` 是**当前选中**的 id（已交给 `ctx.layout.selectPanel`）；
 * `catalog` 是"既有 main 注册、又有侧栏词条"的插件面板（`{id,label,module}`，栏序）；
 * `cordis` 是原生写死的 cordis 插件 id（非空 ⇒ 目录只留它的客户端页）。
 */
const panel = {
	target: '',
	cordis: '',
	selected: '',
	catalog: [],
	ready: false,
	error: ''
};

/** main-panel 的有界复查调度器（effect 作用域内装配；桥上的 `select()` 也用它）。 */
let schedulePanelSettle = null;

/**
 * 会话头弹窗的状态：`ready` 只在**已 adopt 的目标会话的真实会话头**上屏后才置真
 * （判定锚点是 pack 补丁写入的 `data-dshm-session-header-utilities=<sessionId>`）。
 * 本模式没有可选列表，`snapshot()` 的 `sections` 恒为空、`selected` 恒为空串。
 */
const header = {
	sessionId: '',
	opened: false,
	ready: false,
	error: ''
};

/**
 * shell-overlay 的状态。`shown` 记录"这次确实上屏过一次"，只有它之后转终态才置
 * `closeRequested`（避免还没打开就被判结束）；`closeRequested` 一旦为真就不再轮询。
 */
const overlay = {
	target: null,
	sessionId: '',
	opened: false,
	shown: false,
	ready: false,
	closeRequested: false,
	error: ''
};

/**
 * 原生菜单投影的状态。`items` 是 `MenuActionView` 树压平后的稳定顺序表
 * （`parentId` 空串 = 根），原生按 `parentId` 重建层级、按 `separatorBefore` 画分隔线。
 * `ready` 只表示"动作已经全部解析完并投影出至少一条项"，与是否打开 Web 菜单无关。
 * `overlayVisible` / `overlayInteractive` 是选中之后原版效果（modal / toast）在屏与否。
 */
const menu = {
	target: null,
	sessionId: '',
	opened: false,
	ready: false,
	selecting: false,
	selected: '',
	closeRequested: false,
	overlayVisible: false,
	overlayInteractive: false,
	overlayShown: false,
	menuOpen: false,
	items: [],
	error: ''
};

/** 当前持有的一次 `MenuResolution`（只在 native-menu 的 effect 作用域内非空）。 */
let activeMenuResolution = null;

/** command-menu 当前持有的原版控制器与 popupSelect 控制器（effect 结束后清空）。 */
let activeCommandController = null;
let activeCommandPopup = null;
/** 当前 command-menu effect 的身份令牌，以及它实际打开并负责的 popup 归属（含本次 open 的 binding 身份）。 */
let activeCommandMenuOwner = null;
const commandPopupOwners = new WeakMap();

/**
 * 读原版 `PopupSelectController` 的本次打开身份 `binding`。
 * 公开 `state` store 在选项加载/搜索/确认等正常更新时也会换快照，不能当打开身份；
 * `binding` 不在公开契约内，但每次 open 同步换新对象、dismiss/dispose/结算置 null，
 * 可以区分同一控制器上的重开。字段不可读（打包改名或替身）时返回哨兵，保守不认领。
 */
const COMMAND_POPUP_BINDING_UNKNOWN = {};
function commandPopupBindingOf(popup) {
	if (popup === null || popup === undefined) return COMMAND_POPUP_BINDING_UNKNOWN;
	try {
		const binding = popup.binding;
		if (binding === null || (typeof binding === 'object' && binding !== null)) return binding;
	} catch (error) { /* 私有字段不可读 */ }
	return COMMAND_POPUP_BINDING_UNKNOWN;
}

/**
 * 当前可搜索的原版 popup：只认本浮层 pick 打开并归属当前 owner 的 popup，
 * 且 binding 仍是打开时那一份；顶层 menu / 确认门 / 未就绪 / 提交中都不支持。
 * @returns `{popup, state, placeholder}` 或 null。
 */
function commandSearchTarget() {
	if (activeMode !== MODE_COMMAND_MENU || commandMenu.closeRequested === true) return null;
	if (commandMenu.sessionId.length === 0 || readSessionId() !== commandMenu.sessionId) return null;
	const popup = activeCommandPopup;
	if (popup === null || activeCommandMenuOwner === null) return null;
	const owned = commandPopupOwners.get(popup);
	if (owned === undefined || owned.owner !== activeCommandMenuOwner) return null;
	const binding = commandPopupBindingOf(popup);
	if (binding === COMMAND_POPUP_BINDING_UNKNOWN || binding === null || binding !== owned.binding) return null;
	const state = storeSnapshot(popup.state);
	if (!isRecord(state) || state.open !== true) return null;
	if (isRecord(state.confirming)) return null;
	if (state.status !== 'ready' || state.submitting === true) return null;
	if (typeof popup.setSearch !== 'function') return null;
	if (typeof popup.dshmFilterOptions !== 'function') return null;
	const labels = isRecord(state.searchLabels) ? state.searchLabels : null;
	if (labels === null || typeof labels.placeholder !== 'string') return null;
	return { popup, state, placeholder: labels.placeholder };
}

/** 快照 commandSearch：不支持时 null；支持时带当前 query 与原版 placeholder。 */
function commandSearchSnapshot() {
	const target = commandSearchTarget();
	if (target === null) return null;
	const query = typeof target.state.search === 'string' ? target.state.search : '';
	const snapshot = { query, placeholder: target.placeholder };
	if (typeof target.popup.move === 'function') {
		const active = target.state.active;
		const row = commandMenu.items.find((item) => item.index === active
			&& !item.disabled && typeof item.id === 'string' && item.id.startsWith('opt:'));
		snapshot.activeRowId = row === undefined ? '' : row.id;
	}
	if (typeof target.popup.highlight === 'function') snapshot.highlightSupported = true;
	return snapshot;
}

/** 桥写入口：只改归属本次浮层 popup 的搜索词，不触碰执行或确认。 */
function setCommandSearch(bridge, query) {
	if (globalThis[SURFACE_GLOBAL] !== bridge) return false;
	if (typeof query !== 'string' || query.length > COMMAND_SEARCH_MAX) return false;
	const target = commandSearchTarget();
	if (target === null) return false;
	try {
		target.popup.setSearch(query);
	} catch (error) {
		return false;
	}
	refreshCommandMenu(activeCommandController, target.popup);
	return true;
}

/**
 * 命令搜索桥的公共授权校验：当前 bridge 身份、本次打开的 exact session/owner/binding、
 * popup open/ready/非确认/非提交，且 query 与当前原版搜索词一致。
 * @returns 当前可用的原版 popup 目标或 null。
 */
function commandSearchAuthorizedTarget(bridge, query) {
	if (globalThis[SURFACE_GLOBAL] !== bridge) return null;
	if (typeof query !== 'string') return null;
	const target = commandSearchTarget();
	if (target === null) return null;
	if (query !== commandPopupSearch(target.state)) return null;
	return target;
}

/** 校验 rowId 是当前筛选批（含 token）里的确切可用 opt 行，返回筛后 index。 */
function commandSearchOptionIndex(target, rowId) {
	if (typeof rowId !== 'string' || rowId.length === 0) return -1;
	const view = commandOptionView(target.state);
	return commandOptionIndex(view, rowId);
}

/** 桥移入口：仅在同一归属、搜索词与可选 anchor 行仍有效时移动原版 popup，不触发选择。 */
function moveCommandSearch(bridge, direction, query, anchorRowId) {
	if (direction !== 1 && direction !== -1) return false;
	const target = commandSearchAuthorizedTarget(bridge, query);
	if (target === null) return false;
	if (typeof target.popup.move !== 'function') return false;
	if (commandSearchOptionIndex(target, anchorRowId) < 0) return false;
	try {
		target.popup.move(direction);
	} catch (error) {
		return false;
	}
	refreshCommandMenu(activeCommandController, target.popup);
	return true;
}

/** 桥悬停高亮入口：只把当前筛选批里可用 opt 行的筛后 index 交给原版 highlight，不触发选择。 */
function highlightCommandSearch(bridge, query, rowId) {
	const target = commandSearchAuthorizedTarget(bridge, query);
	if (target === null) return false;
	if (typeof target.popup.highlight !== 'function') return false;
	const index = commandSearchOptionIndex(target, rowId);
	if (index < 0) return false;
	if (index === target.state.active) return true;
	try {
		target.popup.highlight(index);
	} catch (error) {
		return false;
	}
	refreshCommandMenu(activeCommandController, target.popup);
	return true;
}

/**
 * `/file` 钩子的同步授权窗：只在一次真实的 `controller.pick` 调用期间为真，
 * 且只对原版候选名恰好是 `file` 的启用行开启；钩子命中后立刻自清（一次授权
 * 只放行一次）。`pick` 返回/抛错都在 `finally` 里清掉，绝不跨调用残留。
 */
let filePickArmed = false;

/**
 * 命令草稿事件的一次性授权窗：只在 `selectCommandCandidate` 的同步原版
 * `pick` 期间为真，且只对同一次被选中的行名生效。命中即自清，绝不跨调用。
 * 这里只做交接，不读页面草稿，也不把草稿写回页面。
 */
let commandDraftArmed = false;
let commandDraftRowName = '';
let activeCommandDraftScope = null;
let activeInputTriggerController = null;
let activeInputTriggerScope = null;
const inputTriggerMenu = {
	sessionId: '', draft: '', caret: -1, revision: -1, rows: [],
	insertText: '', insertRevision: -1, insertStart: -1, insertEnd: -1,
	error: ''
};

/**
 * 浏览器伴随命令菜单的状态。`items` 是候选 / 选项 / 确认门的扁平投影，
 * `stage` 说明当前是哪一层；`opened` 只表示原版命令菜单真的开过一次，
 * `picked` 表示原生已选中一个授权行（用于区分"选完关闭"与"空列表自关"）。
 */
const commandMenu = {
	sessionId: '',
	opened: false,
	picked: false,
	ready: false,
	menuOpen: false,
	stage: '',
	selecting: false,
	selected: '',
	closeRequested: false,
	items: [],
	error: '',
	confirmTitle: '',
	confirmDescription: '',
	// 选中之后原版可能异步上屏的可见效果（modal / toast）：宽限截止、是否见过一次、
	// 是否曾有真实 popupSelect 承接过，以及当前在屏 / 可交互（由 snapshot 现读 DOM 对齐）。
	effectUntil: 0,
	effectSeen: false,
	hadPopup: false,
	// `/file` 钩子确实在授权 pick 里被调用过一次（原生据此自行打开当前合格的选择器）。
	// 只是布尔信号：不携带文件、路径或权限，也不从 WebUI 返回任何文件。
	attachmentRequested: false,
	// 原版命令草稿被同步截获后的交接结果：`claim` 用原版 token，`text` 原样保留；
	// 空 kind 表示本轮没有截获。field 只作只读投影，原生消费后才允许关闭。
	commandDraftKind: '',
	commandDraftText: '',
	commandDraftContinue: false,
	// `consume` 与 claim/text 隔离暂存：只有同一同步授权 pick 的非 file 规范命令名有效，
	// 菜单自然 closeRequested 后才由 snapshot 投影，绝不提前关闭后续弹窗/toast。
	pendingConsumeName: '',
	overlayVisible: false,
	overlayInteractive: false
};

/** 选中之后启动"等原版可见效果"的调度器（effect 作用域内装配）。 */
let scheduleMenuAfterSelect = null;

/**
 * 侧栏「更多」的状态。`seenOpen` 是**一次性动作的授权门**：只有真实菜单 portal
 * 真的上屏过，pack 的同步回调才可能被接受；`accepted` 保证每个挂载周期只交接一次。
 * `ready` 一旦见过真实菜单就锁真（原生据此退出 loading 卡），`menuOpen` 只报当前态。
 */
const sidebarMore = {
	mode: MODE_SIDEBAR_MORE,
	sessionId: '',
	seenOpen: false,
	ready: false,
	menuOpen: false,
	action: '',
	prompt: '',
	accepted: false,
	closeRequested: false,
	overlayVisible: false,
	overlayInteractive: false,
	error: ''
};

/** 侧栏「更多」effect 内的 DOM 对齐函数（快照现读 DOM，避免只靠异步定时器）。 */
let refreshSidebarMore = null;

/**
 * 会话视图页的状态。`tabs` 是 hook 送来的真实注册视图（已去掉内置聊天、已校验
 * id/label）；`selected` 是投影里的当前视图 id（只可能是 tabs 里的 id）；
 * `facts` 保存最近一次 React 事实与 stock `selectView` 回调，**对象本身同时是
 * 登记身份**（只在仍是当前事实对象时使用，卸载/换代后一律不再调用）。
 */
const conversationViews = {
	sessionId: '',
	registered: false,
	selectable: false,
	tabs: [],
	selected: '',
	ready: false,
	error: '',
	facts: null,
	tagged: null,
	// 本次会话里 assistant-render 承载的正文槽第三方注册清单（原生入口信号）。
	chatBodySlots: [],
	// effect 作用域内的现读函数；快照轮询时再读一次，覆盖 factory 没有订阅通道的晚注册。
	readChatBodySlots: null
};

/** 会话视图 effect 内的有界复查调度器（hook 登记与 `select()` 都借它收敛）。 */
let scheduleConversationViewsSettle = null;

/** 订阅者（React 正文 + 不需要其它消费者；原生走轮询/native 回调）。 */
const listeners = new Set();

/** 广播一次变更（同步；订阅者自己吞错，不让一个坏订阅拖垮台账同步）。 */
function notify() {
	for (const listener of Array.from(listeners)) {
		try {
			listener();
		} catch (error) {
			/* 单个订阅者炸了不影响其余订阅者与状态本身 */
		}
	}
}

/** 订阅状态变更。@returns 退订函数。 */
function subscribe(listener) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

/** 读原生写入的模式；没有就返回空串（⇒ 不进入本插件）。 */
function readMode() {
	try {
		const value = globalThis[MODE_GLOBAL];
		return typeof value === 'string' ? value : '';
	} catch (error) {
		return '';
	}
}

/** 读原生写入的目标会话 id（右坞模式）。 */
function readSessionId() {
	try {
		const value = globalThis[SESSION_GLOBAL];
		return typeof value === 'string' ? value : '';
	} catch (error) {
		return '';
	}
}

/** 读原生写入的目标面板 id（main-panel 模式；空串 ⇒ 目录第一条）。 */
function readPanelId() {
	try {
		const value = globalThis[PANEL_GLOBAL];
		return typeof value === 'string' ? value : '';
	} catch (error) {
		return '';
	}
}

/** 读原生写入的 cordis 插件 id（main-panel 模式；空串 ⇒ 不是 cordis 定向）。 */
function readCordisPlugin() {
	try {
		const value = globalThis[CORDIS_PLUGIN_GLOBAL];
		return typeof value === 'string' ? value : '';
	} catch (error) {
		return '';
	}
}

/** 值是不是普通记录（数组/null 都不算）。 */
function isRecord(value) {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** 记录是否有且仅有这些自有键（多一个、少一个都算形状不符）。 */
function hasExactKeys(value, keys) {
	if (!isRecord(value)) return false;
	const actual = Object.keys(value);
	if (actual.length !== keys.length) return false;
	for (const key of keys) {
		if (Object.prototype.hasOwnProperty.call(value, key) !== true) return false;
	}
	return true;
}

/**
 * 严格解析原生写入的被点对象。只认三种 stock 目标族，并只复制白名单字段，
 * 不把原生对象（可能带任意 icon/URL）原样带进菜单服务。
 * @param raw - `globalThis.__DSHM_NATIVE_PLUGIN_MENU_TARGET__`。
 * @returns `{target}` 或 `{error:'invalid-menu-target'}`。
 */
function parseMenuTarget(raw) {
	if (!isRecord(raw) || !hasExactKeys(raw, ['kind', 'value'])) {
		return { error: 'invalid-menu-target' };
	}
	const kind = raw.kind;
	if (typeof kind !== 'string' || !Object.prototype.hasOwnProperty.call(MENU_TARGET_FIELDS, kind)) {
		return { error: 'invalid-menu-target' };
	}
	const fields = MENU_TARGET_FIELDS[kind];
	const value = raw.value;
	if (!hasExactKeys(value, fields)) return { error: 'invalid-menu-target' };

	if (kind === 'workspace') {
		if (typeof value.workspaceId !== 'string' || value.workspaceId.length === 0
			|| typeof value.path !== 'string'
			|| typeof value.displayTitle !== 'string') {
			return { error: 'invalid-menu-target' };
		}
		return {
			target: {
				kind,
				value: {
					workspaceId: value.workspaceId,
					path: value.path,
					displayTitle: value.displayTitle
				}
			}
		};
	}

	if (typeof value.sessionId !== 'string' || value.sessionId.length === 0) {
		return { error: 'invalid-menu-target' };
	}
	if (kind === 'session') {
		if (typeof value.displayTitle !== 'string') return { error: 'invalid-menu-target' };
		return { target: { kind, value: { sessionId: value.sessionId, displayTitle: value.displayTitle } } };
	}
	// sessionHeader 的 stock 值只有 sessionId（ui-workspace `session.id` 注册）。
	return { target: { kind, value: { sessionId: value.sessionId } } };
}

/**
 * 读取本次菜单要投影/打开的目标。
 *
 * · 新全局存在 ⇒ 必须严格合法；非法时返回 `invalid-menu-target`，**不会**回退到
 *   `SESSION_GLOBAL`，也不会改点第一条/当前会话。
 * · 新全局缺省 ⇒ 保持旧语义：用 `SESSION_GLOBAL` 当 `sessionHeader` 目标。
 * @returns `{target, legacy, error}`；`target` 为 null 表示本次没有可操作目标。
 */
function readMenuTarget() {
	let raw;
	try {
		raw = globalThis[MENU_TARGET_GLOBAL];
	} catch (error) {
		raw = undefined;
	}
	if (raw === undefined) {
		const sessionId = readSessionId();
		if (sessionId.length === 0) return { target: null, legacy: true, error: 'missing-session' };
		return {
			target: { kind: 'sessionHeader', value: { sessionId } },
			legacy: true,
			error: ''
		};
	}
	const parsed = parseMenuTarget(raw);
	if (parsed.target === undefined) return { target: null, legacy: false, error: parsed.error };
	return { target: parsed.target, legacy: false, error: '' };
}

/** 目标的会话 id（仅 sessionHeader / session 族有；工作区行为空串）。 */
function menuTargetSessionId(target) {
	return target !== null && target !== undefined
		&& (target.kind === 'sessionHeader' || target.kind === 'session')
		? target.value.sessionId : '';
}

/** 目标的工作区 id（仅 workspace 族有）。 */
function menuTargetWorkspaceId(target) {
	return target !== null && target !== undefined && target.kind === 'workspace'
		? target.value.workspaceId : '';
}

/** 目标的精确身份串（用于快照诊断；不参与菜单服务匹配）。 */
function menuTargetId(target) {
	if (target === null || target === undefined) return '';
	return target.kind === 'workspace' ? target.value.workspaceId : target.value.sessionId;
}

/** 解析一个 list 槽位的 label（可能是 thunk：官方按 locale 重新求值）。 */
function resolveLabel(entry) {
	const label = entry !== null && entry !== undefined && entry.options !== undefined
		? entry.options.label
		: undefined;
	if (typeof label === 'function') {
		try {
			const value = label();
			return typeof value === 'string' ? value : '';
		} catch (error) {
			return '';
		}
	}
	return typeof label === 'string' ? label : '';
}

const NATIVE_SECTION_ANCHORS = new Set([
	'account', 'general', 'models', 'agent-presets', 'remote-connection', 'dshm-cloud-sync', 'dshm-user-extensions'
]);

/**
 * 从槽位台账现读 ArkUI 插件设置页的分区目录。
 *
 * 采用 `entriesOfSlot` 的生效项，保留第三方分区的注册顺序、order 和当前标签。
 * 随包分区由 ArkUI 设置页承接。无法读取生效项时返回空目录。
 *
 * @param ctx - 客户端根上下文。
 * @returns 第三方目录行及紧随其后的已注册官方分区。原生只把 before 用作排序锚点。
 */
function readCatalog(ctx) {
	let entries;
	try {
		entries = ctx.slots.entriesOfSlot(SECTION_SLOT);
	} catch (error) {
		return [];
	}
	if (!Array.isArray(entries)) return [];
	const rows = [];
	const seen = new Set();
	for (const entry of entries) {
		const options = entry && entry.options;
		const id = options && typeof options.id === 'string' ? options.id : '';
		if (!id || seen.has(id)) continue;
		seen.add(id);
		const external = isExternalWebModule(entry.module);
		if (!external && !(BUNDLED_WEB_MODULES.has(entry.module) && NATIVE_SECTION_ANCHORS.has(id))) continue;
		const order = Number.isFinite(options.order) ? options.order : 0;
		rows.push({ id, order, external, entry });
	}
	// WebUI 按 order 稳定排序；同序时保留注册顺序，不按标签或插件名推测位置。
	rows.sort((left, right) => left.order - right.order);
	const catalog = [];
	let before;
	for (let i = rows.length - 1; i >= 0; i--) {
		const { id, external, entry } = rows[i];
		if (!external) {
			before = id;
			continue;
		}
		const moduleId = entry.module.slice(0, 200);
		catalog.push({ id, label: resolveLabel(entry), module: moduleId, before });
	}
	return catalog.reverse();
}

function sameCatalog(left, right) {
	if (left.length !== right.length) return false;
	for (let index = 0; index < left.length; index += 1) {
		if (left[index].id !== right[index].id || left[index].label !== right[index].label
			|| left[index].module !== right[index].module || left[index].before !== right[index].before) return false;
	}
	return true;
}

/**
 * 重扫目录并维护选择：**初始选择＝第一条可选项**；选中的 id 消失时回到第一条。
 * @param ctx - 客户端根上下文。
 */
function syncCatalog(ctx) {
	if (activeMode === MODE_GENERAL_EXTENSIONS) return;
	const next = readCatalog(ctx);
	const catalogChanged = !sameCatalog(state.catalog, next);
	if (catalogChanged) state.catalog = next;
	const first = next.length > 0 ? next[0].id : '';
	let selectionChanged = false;
	if (state.selected.length === 0 || !next.some((row) => row.id === state.selected)) {
		if (state.selected !== first) {
			state.selected = first;
			selectionChanged = true;
		}
	}
	if (applyRequestedSection()) selectionChanged = true;
	if (catalogChanged || selectionChanged) notify();
}

/**
 * 宿主指定的原版设置分区（document start 写成
 * `globalThis.__DSHM_NATIVE_PLUGIN_SETTINGS_SECTION__`；空 / 非字符串一律忽略）。
 *
 * 原生设置壳把第三方 `settings.section` 镜像成外层导航条目，点进去时用这个值直达；
 * 页面目录里还没有它（插件刚卸载 / 还没注册）时什么都不做，保持"第一条"的既有行为。
 * @returns 请求的分区 id（已裁剪，空串 = 没指定）。
 */
function requestedSettingsSection() {
	if (activeMode !== MODE_SETTINGS) return '';
	const value = globalThis[SETTINGS_SECTION_GLOBAL];
	return typeof value === 'string' ? value.trim().slice(0, 120) : '';
}

/**
 * 把宿主要求的分区落到 `state.selected`。
 * @returns 是否真的改了选择。
 */
function applyRequestedSection() {
	// 文档起始值只负责初选。切换后，目录和语言刷新不能把用户带回旧分区。
	if (state.sectionChosen) return false;
	const target = requestedSettingsSection();
	if (target.length === 0 || state.selected === target) return false;
	if (!state.catalog.some((row) => row.id === target)) return false;
	state.selected = target;
	return true;
}

/**
 * 把本插件的 main 面板切到前台。
 *
 * `ctx.layout.selectPanel` 对未注册 key 抛错（service.ts:72-80）。注册失败/布局未就位时
 * 返回 false，由设置页决定是否补试。只有正文真正挂载才会上报 ready。
 * @param ctx - 客户端根上下文。
 */
function ensurePanel(ctx) {
	try {
		const layout = ctx.layout;
		if (layout !== null && layout !== undefined && typeof layout.selectPanel === 'function') {
			layout.selectPanel(MAIN_KEY);
			return true;
		}
	} catch (error) {
		/* 服务或面板尚未注册 */
	}
	return false;
}

// 面板刚注册时 layout 服务或它的 main 目录可能尚未就绪。仅在选择失败时有界补试，
// 成功后等待 React 自行挂载，绝不因首帧慢而再次调用 selectPanel（会中断导航）。
function activateSettingsPanel(ctx, bridge) {
	const delays = [80, 240, 640, 1500];
	let timer = null;
	let step = 0;
	let initialPanel = null;
	const attempt = () => {
		timer = null;
		if (globalThis[SURFACE_GLOBAL] !== bridge || state.ready || state.closeRequested || state.sectionChosen) return;
		try {
			const active = ctx.layout?.panelInfo?.getSnapshot()?.activePanelId ?? null;
			if (step === 0) initialPanel = active;
			if (active === MAIN_KEY || active !== initialPanel) return;
		} catch (error) { /* 服务还未就绪 */ }
		if (!ensurePanel(ctx) && step < delays.length && typeof setTimeout === 'function') {
			timer = setTimeout(attempt, delays[step++]);
		}
	};
	attempt();
	return () => { if (timer !== null) clearTimeout(timer); };
}

/**
 * 原生读取的状态快照（每次现造普通对象，JSON 友好；不要让原生持有内部引用）。
 * 设置模式：`{ready, sections:[{id,label}], selected, closeRequested}`。
 * @returns 快照对象。
 */
function snapshot(ctx) {
	const result = {
		mode: activeMode,
		ready: state.ready === true,
		error: state.ready && activeMode === MODE_GENERAL_EXTENSIONS
			&& globalThis[GENERAL_EXTENSIONS_GLOBAL]?.groupIds().length === 0 ? 'general-extensions-empty' : '',
		sections: state.catalog.map((row) => ({ id: row.id, label: row.label, module: row.module, before: row.before })),
		selected: state.selected,
		closeRequested: state.closeRequested === true,
		/*
		 * 侧栏槽位预检：常驻的设置自举面顺带把"哪些 sidebar.* 真有第三方注册"一次带回。
		 * 原生据此只给命中的槽位挂投影 WebView；没有命中的槽位不创建任何 ArkWeb。
		 */
		sidebarSlots: readSidebarSlotHits(ctx),
		/*
		 * 原生面板逐行投影：`sidebar.panel.icon` / `sidebar.panel.trailing` 的第三方子内容
		 * 按**真实面板 id** 逐行带回（`{panelId, icon, trailing, label}`），原生据此只为真有
		 * 子内容的行挂投影，并按 label 精确锚定那一行；无第三方时为空，不动官方面板行。
		 */
		sidebarPanelSlots: readSidebarPanelSlots(ctx),
		/* Forge 评审入口预检：真实注册 + main key 双闸门；原生据此决定菜单入口是否露出。 */
		forgeReview: readForgeReviewHit(ctx),
		/*
		 * R27-1：设置原版面同时带回域注册表快照（只读槽 id / 项数 / key，与独立预检页同一口径）。
		 * 原生用它直接喂设置面板的注册表，不再为首开另起一份整页预检；其它形态不返回该字段。
		 */
		domainRegistry: activeMode === MODE_SETTINGS ? domainRegistrySnapshot(ctx) : undefined
	};
	// R51-3：兼容模式默认不启用、不创建适配器；只有显式 compatSubscribe 之后才附带小型状态投影。
	const compat = compatSnapshotMeta();
	if (compat !== null) result.compat = compat;
	return result;
}

/**
 * 建桥对象（设置模式）。`select(id)`：
 *   · 非字符串 / 空串 / 不在目录里 ⇒ `false`，状态不动（原生据此提示"没有这一页"）；
 *   · 命中 ⇒ 写选中、清 `closeRequested`（重新打开设置页时不会立刻被关掉）、
 *   确保面板在前台，返回 `true`。
 * @param ctx - 客户端根上下文。
 */
function makeBridge(ctx) {
	return {
		mode: activeMode,
		snapshot() { return snapshot(ctx); },
		select(id) {
			const target = typeof id === 'string' ? id : '';
			if (target.length === 0) return false;
			// 插件可能在目录显示后卸载或让出同名分区。
			syncCatalog(ctx);
			if (!state.catalog.some((row) => row.id === target)) return false;
			state.sectionChosen = true;
			if (state.selected !== target) state.selected = target;
			if (state.closeRequested === true) state.closeRequested = false;
			ensurePanel(ctx);
			notify();
			return true;
		},
		/*
		 * R51-3 通用 DOM 语义适配器控制面（仅设置模式桥提供；默认不启用）。
		 * · compatSubscribe(options)：显式开启；只接受同源 top-frame，挂受控根观察器并推首棵树。
		 *   返回小型状态投影（不含树正文、不含用户文本）。
		 * · compatUnsubscribe()：断开观察器、撤销合并定时器、释放节点引用。
		 * · compatTree(sinceRev)：拉取模式/回退读取；sinceRev 未变时零 DOM 读取。
		 * · compatAction(action)：白名单真实 DOM 事件回灌；返回 {ok, accepted, seq, reason?}。
		 * · compatState()：诊断用小型状态（节点数 / 序号 / 扫描与推送计数）。
		 * 兼容推送复用宿主既有单一 javaScriptProxy 对象上的 compatPush(json)，不新增/不注册代理。
		 */
		compatSubscribe(options) {
			const controller = compatController();
			if (controller === null) return { ok: false, accepted: false, status: 'unsupported', reason: 'unavailable' };
			const opts = options !== null && typeof options === 'object' && !Array.isArray(options)
				? { ...options } : options;
			if (opts !== null && typeof opts === 'object' && !Array.isArray(opts)) {
				if (typeof opts.surfaceId !== 'string' || opts.surfaceId.trim().length === 0) {
					opts.surfaceId = 'settings:' + state.selected;
				}
				if (!Number.isSafeInteger(opts.generation) || opts.generation <= 0) opts.generation = 1;
			}
			return controller.subscribe(opts);
		},
		compatUnsubscribe() {
			if (compatUi === null) return { v: 1, seen: false, enabled: false, status: 'idle' };
			return compatUi.unsubscribe();
		},
		compatTree(sinceRev) {
			if (compatUi === null) return { v: 1, status: 'disabled', enabled: false };
			return compatUi.getTree(sinceRev);
		},
		compatAction(action, editTicket) {
			if (compatUi === null) return { ok: false, accepted: false, seq: 0, reason: 'disabled' };
			if (Number.isSafeInteger(editTicket) && editTicket > 0) return compatUi.dispatch(action, editTicket);
			return compatUi.dispatch(action);
		},
		compatState() {
			if (compatUi === null) return { v: 1, seen: false, enabled: false, status: 'idle' };
			return compatUi.meta();
		}
	};
}

/** 空态/缺页正文（分区被卸载、Factory 未注册、或一个分区都没有时仍要有可见交代）。 */
function emptyNode(id) {
	return jsx('div', {
		className: 'dshmNativeSurface_empty',
		'data-dshm-native-surface-empty': id.length > 0 ? id : 'none',
		children: jsx('p', {
			className: 'dshmNativeSurface_emptyText',
			children: id.length > 0
				? '这个设置分区暂时无法显示，请返回后重试。'
				: '还没有可用的设置分区。'
		})
	});
}

// Stable React ref: root insertion/removal is invisible to an observer on the old root.
// Resolve the controlled root after commit rather than accepting a DOM node from a caller.
function compatRootChanged() {
	if (compatUi !== null) compatUi.rootChanged();
}

/**
 * 正文：官方 `settings.section.view` 的一次真实渲染。
 *
 * props 由框架给（`GlobalStandardProps` + `PropsRenderFactories`，slots client `:483-489`
 * 的 `FactoryComponentPropsOf` 对应的是 Factory 侧；main 组件拿到的是
 * `PropsRuntime<'main'>` + 全部 standard kit）。这里只用 `renderFactorySlot`。
 *
 * `close` 是 owner 交给分区的"离开设置页"动作（contract `:172-175`）。原生外壳的返回键
 * 不归本插件管；分区主动 close 时把它投影成 `closeRequested=true`，由原生决定怎么退。
 *
 * @param props - `{renderFactorySlot}`。
 * @returns 满视口的分区正文。
 */
function NativePluginSurfaceBody(props) {
	const [, bump] = React.useReducer((count) => count + 1, 0);

	React.useEffect(() => {
		const off = subscribe(() => { bump(); });
		// 第一次真正挂载才把 ready 置真：原生据此判断"WebView 里确实出画面了"。
		if (state.ready !== true) {
			state.ready = true;
			notify();
		}
		return off;
	}, []);

	const close = React.useCallback(() => {
		if (state.closeRequested === true) return;
		state.closeRequested = true;
		notify();
	}, []);

	const id = state.selected;
	let content = null;
	if (id.length > 0) {
		try {
			content = typeof props.renderFactorySlot === 'function'
				? props.renderFactorySlot(SECTION_VIEW_FACTORY, { id, close }, { fallback: emptyNode(id) })
				: emptyNode(id);
		} catch (error) {
			// 单个分区渲染抛错时退化成空态：不能让一处异常把整面打成空白且无解释。
			content = emptyNode(id);
		}
	} else {
		content = emptyNode('');
	}

	return jsx('div', {
		className: 'dshmNativeSurface_root',
		ref: compatRootChanged,
		'data-dshm-native-surface-root': '',
		'data-dshm-native-surface-mode': activeMode,
		children: content
	});
}

/**
 * 右坞：把注册表的一条 definition 投影成 `{id:kind,label}`。
 *
 * `title` 是 `(address) => string`（地址由 `pageAddress(kind)`＝`sidebar://<kind>` 生成），
 * 也可能是普通字符串；解析失败退回 kind（原生至少要看到一个可点的名字）。
 *
 * @param definition - 注册表定义。
 * @param kind - 该定义的 kind。
 * @returns 标题串。
 */
function resolveTabLabel(definition, kind) {
	const title = definition !== null && definition !== undefined ? definition.title : undefined;
	if (typeof title === 'function') {
		try {
			const value = title(pageAddressOf(kind));
			return typeof value === 'string' && value.length > 0 ? value : kind;
		} catch (error) {
			return kind;
		}
	}
	return typeof title === 'string' && title.length > 0 ? title : kind;
}

/** 合成页地址，与上游 `pageAddress(kind)` 同形：类型标题回调拿到的入参。 */
function pageAddressOf(kind) {
	return 'sidebar://' + kind;
}

/**
 * 该类型能否只凭 kind 打开（＝上游 `canOpen` 不否决合成页地址）。
 *
 * 有些类型（如 `changes-review`）的标题与 `canOpen` 都**按地址解析**：地址不是
 * 自己的 `dsh-resource://…` 形态时，标题原样回吐地址、`canOpen` 也否掉。原版 WebUI
 * 只在用户点了改动卡片（带真实地址）时才开这张页签，页签条里从来没有“按 kind 打开”
 * 的入口；照抄该判据，坏入口（点开是空面板、标签是 `sidebar://…`）就不会进原生页签条。
 *
 * @param definition - 注册表定义。
 * @param kind - 该定义的 kind。
 * @returns 缺省视为可按 kind 打开；`canOpen` 明确否决时为 false。
 */
function opensByKind(definition, kind) {
	const canOpen = definition !== null && definition !== undefined ? definition.canOpen : undefined;
	if (typeof canOpen !== 'function') return true;
	try {
		return canOpen(pageAddressOf(kind)) !== false;
	} catch (error) {
		return true;
	}
}

/**
 * 本会话**已开**页签的真实标题（按 kind 索引）。
 *
 * `tabsIn(sessionId)` 给的是布局里的 `TabRecord`，其中的 `title` 是**开页时用真实地址**
 * 捕获的（改动审查那张就叫“第 N 轮改动”），比分发 `title('sidebar://<kind>')` 可靠；
 * 与合成地址逐字相同的标题视为无效（那是上游“解析不了就回吐地址”的分支）。
 *
 * @param ctx - 客户端根上下文。
 * @param sessionId - 目标会话；空串时返回空表。
 * @returns `Map<kind, title>`。
 */
function dockOpenTitles(ctx, sessionId) {
	const titles = new Map();
	const controller = ctx.sidebarRight;
	if (controller === null || controller === undefined || typeof controller.tabsIn !== 'function') return titles;
	if (typeof sessionId !== 'string' || sessionId.length === 0) return titles;
	let tabs = [];
	try {
		tabs = controller.tabsIn(sessionId) || [];
	} catch (error) {
		return titles;
	}
	for (const tab of tabs) {
		const kind = tab !== null && tab !== undefined && typeof tab.kind === 'string' ? tab.kind : '';
		const title = tab !== null && tab !== undefined && typeof tab.title === 'string' ? tab.title : '';
		if (kind.length === 0 || title.length === 0 || titles.has(kind)) continue;
		if (title === pageAddressOf(kind)) continue;
		titles.set(kind, title);
	}
	return titles;
}

/**
 * 从 `ctx.sidebarRightTabs` 现读 in-force 页签目录。
 *
 * 只认注册表已经裁定过的 in-force 项（`entries()` 的产物），因此 Better Sidebar 用
 * `extension` 接管 `files` 之后，这里给出的就是**接管者**的 `kind`，不需要包名白名单。
 *
 * 每行的标签按优先级取：① 本会话已开页签的真实标题（`TabRecord.title`）；
 * ② 分发 `title('sidebar://<kind>')`；③ 若标题回吐的正是合成地址且 `canOpen` 否决它，
 * 该行**不出**（上游同样不会给这种类型一个“按 kind 打开”的入口）；④ 兜底用 kind。
 *
 * @param ctx - 客户端根上下文。
 * @param sessionId - 目标会话（用于取已开页签标题）。
 * @returns `[{id:kind,label}]`。
 */
function readDockTabs(ctx, sessionId) {
	const registry = ctx.sidebarRightTabs;
	if (registry === null || registry === undefined || typeof registry.entries !== 'function') return [];
	let entries = [];
	try {
		entries = registry.entries() || [];
	} catch (error) {
		return [];
	}
	const openTitles = dockOpenTitles(ctx, sessionId);
	const rows = [];
	const seen = new Set();
	for (const entry of entries) {
		// 注册表给的是 definition；兼容 `{definition}` 形态，避免上游包装层变化即失效。
		const definition = entry !== null && entry !== undefined && entry.definition !== undefined
			? entry.definition
			: entry;
		const kind = definition !== null && definition !== undefined && typeof definition.kind === 'string'
			? definition.kind
			: '';
		if (kind.length === 0 || seen.has(kind)) continue;
		seen.add(kind);
		const openTitle = openTitles.get(kind);
		if (typeof openTitle === 'string' && openTitle.length > 0) {
			rows.push({ id: kind, label: openTitle });
			continue;
		}
		const label = resolveTabLabel(definition, kind);
		if (label === pageAddressOf(kind)) {
			if (!opensByKind(definition, kind)) continue;
			rows.push({ id: kind, label: kind });
			continue;
		}
		rows.push({ id: kind, label: label });
	}
	/*
	 * 不在这里追加“已开但注册表里没有的类型”：那种页签的正文已经不可用
	 * （stock 只显示“这里内容还没有可用的查看方式”），多给一颗点了没反应的药丸
	 * 反而是坏入口；注册表回来（bundle 重新启用）时它自然跟着定义一起回来。
	 */
	return rows;
}

/**
 * 重扫右坞页签目录；选中的 kind 消失时回落到第一条（与设置模式同语义）。
 *
 * `quiet` 供 `snapshot()` 调用：原生按轮询取快照，这里只把目录与选择对齐，
 * **不**再 `notify()` —— 否则一次快照会连锁触发下一次通知。
 * @param ctx - 客户端根上下文。
 * @param quiet - true 时只更新状态，不发通知。
 */
function syncDock(ctx, quiet) {
	const next = readDockTabs(ctx, dock.sessionId);
	let changed = !sameCatalog(dock.tabs, next);
	if (changed) dock.tabs = next;
	const first = next.length > 0 ? next[0].id : '';
	if (dock.selected.length === 0 || !next.some((row) => row.id === dock.selected)) {
		if (dock.selected !== first) {
			dock.selected = first;
			changed = true;
		}
	}
	if (changed && quiet !== true) notify();
}

/** 目标会话是否已被本页 adopt（`actionsFor` 只在 adopted 里有值时返回）。 */
function dockActions(ctx, sessionId) {
	const controller = ctx.sidebarRight;
	if (controller === null || controller === undefined || typeof controller.actionsFor !== 'function') return undefined;
	try {
		return controller.actionsFor(sessionId);
	} catch (error) {
		return undefined;
	}
}

/**
 * 让目标会话在 WebUI 里上屏（既有交接口）。
 *
 * 成功后停止重试：`__DSHM_OPEN_WORKSPACE_SESSION__` 会对会话 id / 归档 / 子智能体地址做校验，
 * 失败返回 false；之后由有界等待观察 `actionsFor` 是否就位。
 * @param sessionId - 目标会话 id。
 * @returns 是否报告成功。
 */
function openSessionOnce(sessionId) {
	try {
		const open = globalThis[OPEN_SESSION_GLOBAL];
		if (typeof open !== 'function') return false;
		return open(sessionId) === true;
	} catch (error) {
		return false;
	}
}

/**
 * 打开（并聚焦）注册表里的一个页签。
 *
 * 用 `openTabIn(sessionId, kind, options)`：它先看 `actionsFor(sessionId)`，不存在就 no-op，
 * **不会**像 `openTab()` 那样在没上屏会话时抛错。可选字段只传上游认的那几个
 * （`paneId / replaceTab / revealIfOpened / preferNewPane / params`），这里不传任何
 * "清空其它页签"的私有选项 —— 保留上游自己的坞布局语义。
 *
 * @param ctx - 客户端根上下文。
 * @param kind - 页签 kind。
 * @param sessionId - 可选：要绑定的会话（缺省沿用 `dock.sessionId`）。
 * @returns 是否成功发起。
 */
function openDockTab(ctx, kind, sessionId) {
	const controller = ctx.sidebarRight;
	const registry = ctx.sidebarRightTabs;
	if (controller === null || controller === undefined) return false;
	const boundSession = typeof sessionId === 'string' && sessionId.length > 0 ? sessionId : dock.sessionId;
	if (boundSession.length === 0 || kind.length === 0) return false;
	if (registry === null || registry === undefined || typeof registry.get !== 'function') return false;
	let definition;
	try {
		definition = registry.get(kind);
	} catch (error) {
		return false;
	}
	if (definition === undefined) return false;
	const actions = dockActions(ctx, boundSession);
	if (actions === undefined) return false;
	// 面板在收起态时不渲染正文（translateX + aria-hidden），先展开再开页签。
	try {
		if (typeof actions.setExpanded === 'function') actions.setExpanded(boundSession, true);
	} catch (error) { /* 展开失败也要继续：若本就展开则无影响 */ }
	try {
		if (typeof controller.openTabIn === 'function') {
			controller.openTabIn(boundSession, kind, {});
			return true;
		}
		// 兜底：`openTab` 只认已上屏会话，`dockActions` 已经证明这条会话被 adopt。
		if (typeof controller.openTab === 'function') {
			controller.openTab(kind, {});
			return true;
		}
	} catch (error) {
		return false;
	}
	return false;
}

/**
 * 右坞面板是否已上屏（上游 DOM 锚点，不认哈希类名）。
 * @param sessionId - 目标会话 id。
 * @returns 面板存在且属于该会话时为 true。
 */
function panelPresent(sessionId) {
	if (typeof document === 'undefined' || document === null || sessionId.length === 0) return false;
	let escaped = sessionId;
	try {
		if (typeof CSS !== 'undefined' && CSS !== null && typeof CSS.escape === 'function') {
			escaped = CSS.escape(sessionId);
		}
	} catch (error) { /* 没有 CSS.escape 就用原串：会话 id 是安全字符集 */ }
	try {
		const panel = document.querySelector(
			'[' + PANEL_ATTR + '][' + PANEL_SESSION_ATTR + '="' + escaped + '"]');
		return panel !== null;
	} catch (error) {
		return false;
	}
}

function currentDockMenuTarget(ctx) {
	if (
		activeMode !== MODE_RIGHT_DOCK ||
		dock.ready !== true ||
		dock.bound !== true ||
		!dock.sessionId
	) {
		return null;
	}

	try {
		const right = ctx.sidebarRight;
		if (!right) {
			return null;
		}

		if (right.mounted.getSnapshot() !== dock.sessionId) {
			return null;
		}

		if (right.isExpanded() !== true) {
			return null;
		}

		const position = right.commandTarget(null);
		const tab = right.active();

		if (!position || position.host !== "dock") {
			return null;
		}

		if (position.sessionId !== dock.sessionId) {
			return null;
		}

		if (typeof position.paneId !== "string" || !position.paneId) {
			return null;
		}

		if (!tab || typeof tab.id !== "string" || !tab.id) {
			return null;
		}

		if (position.tabId !== tab.id) {
			return null;
		}

		return { sessionId: dock.sessionId, tab, paneId: position.paneId };
	} catch (_error) {
		return null;
	}
}

function openOriginalDockTabMenu(ctx, expectedSessionId, expectedTabId) {
	const target = currentDockMenuTarget(ctx);
	if (!target) {
		return false;
	}

	if (target.sessionId !== expectedSessionId) {
		return false;
	}

	if (target.tab.id !== expectedTabId) {
		return false;
	}

	try {
		const menus = contextMenusOf(ctx);
		if (!menus || typeof menus.open !== "function") {
			return false;
		}

		menus.open(
			{ kind: "tab", value: target },
			{ x: Math.max(0, (window.innerWidth || 0) - 16), y: 16 },
			{ opener: "dshm-native-right-dock-menu" }
		);

		return true;
	} catch (_error) {
		return false;
	}
}

/** 右坞快照：与设置模式同字段（`sections` = 页签目录），另加会话/绑定诊断字段。 */
/**
 * 右侧坞里三块**原版右坞工厂**的真实事实（`sidebar.files.navigator`、
 * `sidebar.files.navigator.toggle`、`sidebar.files.tree`）。
 *
 * 它们由原版 `FilesBody` / `PreviewFrame` / `FileNavigator` 在右侧坞页签里用
 * `renderFactorySlot` 渲染，DOM 包装是 `[data-slot-factory="<槽名>"]`；
 * `entriesOfSlot` 对它们永远为空，所以只能读 DOM 事实 + factory 定义来源。
 * 这里只测量、不重画、不改可见性。
 * @param ctx - 客户端根上下文。
 * @returns 每个工厂的 `{id, defined, present, width, height}`。
 */
function rightDockFactoryFacts(ctx) {
	const rows = [];
	for (const id of SIDEBAR_RIGHT_DOCK_FACTORY_IDS) {
		const definition = readSidebarFactoryDefinition(ctx, id);
		let present = 0;
		let width = 0;
		let height = 0;
		if (typeof document !== 'undefined' && document !== null) {
			let nodes = [];
			try { nodes = document.querySelectorAll('[' + SIDEBAR_FACTORY_ATTR + '="' + id + '"]'); } catch (error) { nodes = []; }
			present = nodes.length;
			for (const node of nodes) {
				try {
					const rect = node.getBoundingClientRect();
					const w = Number.isFinite(rect.width) ? Math.ceil(rect.width) : 0;
					const h = Number.isFinite(rect.height) ? Math.ceil(rect.height) : 0;
					if (w > width) width = w;
					if (h > height) height = h;
				} catch (error) { /* 节点已换：下一拍再量 */ }
			}
		}
		rows.push({
			id,
			defined: definition !== null,
			thirdParty: definition !== null && sidebarFactoryThirdParty(definition),
			module: sidebarFactoryModule(definition),
			present,
			width,
			height
		});
	}
	return rows;
}

/**
 * 侧栏根槽接管事实：`sidebar`（整列被第三方替换）或 `root`（整树被替换）台账里
 * 有第三方真实注册时，原生**不再**自带官方侧栏，交给第三方原版侧栏自己渲染；
 * 没有第三方注册时原生保留官方原生侧栏（绝不因为"读过一次"就永久让位）。
 * @param ctx - 客户端根上下文。
 * @returns 是否被真实接管。
 */
function sidebarTakeover(ctx) {
	// 只认 `sidebar` 槽：整树 `root` 被接管是**根接管**，不是侧栏接管（否则会把 root 第三方
	// 误判成 sidebar）。两条事实分开回报，原生按名字各自的语义消费。
	try {
		return hasThirdPartySlotRegistration(ctx, 'sidebar');
	} catch (error) {
		return false;
	}
}

/** 根槽 `root` 被第三方整树接管的事实（与 sidebar 接管严格分开）。 */
function rootTakeover(ctx) {
	try {
		return hasThirdPartySlotRegistration(ctx, 'root');
	} catch (error) {
		return false;
	}
}

function dockSnapshot(ctx) {
	// 先静默对齐一次：原生只按快照重画页签条，所以「刚被 Chat 打开的改动审查页」
	// 这类目录外变化必须在这里被看到（不发通知，避免与轮询互相触发）。
	syncDock(ctx, true);
	return {
		mode: MODE_RIGHT_DOCK,
		ready: dock.ready === true,
		sections: dock.tabs.map((row) => ({ id: row.id, label: row.label })),
		selected: dock.selected,
		closeRequested: false,
		sessionId: dock.sessionId,
		bound: dock.bound === true,
		dockTabMenuId: currentDockMenuTarget(ctx)?.tab.id ?? '',
		// 三块原版右坞工厂的真实事实（工厂槽不能按 entriesOfSlot 查，只能报定义 + DOM 几何）。
		factories: rightDockFactoryFacts(ctx),
		// 侧栏根槽：第三方真正替换侧栏时原生让位，无贡献保留官方原生。
		sidebarTakeover: sidebarTakeover(ctx),
		// 整树 `root` 接管是另一条事实：不能算进 sidebar。
		rootTakeover: rootTakeover(ctx),
		error: dock.error
	};
}

/**
 * 右坞桥。`select(kind)`：
 *   · 空串 / 不在 in-force 目录 ⇒ `false`；
 *   · 命中 ⇒ 记选中、发起 `openTabIn`，返回 `true`（面板是否真上屏由 `ready` 表达）。
 * @param ctx - 客户端根上下文。
 */
function makeDockBridge(ctx, onSelectInitiated) {
	return {
		snapshot: () => dockSnapshot(ctx),
		openTabMenu: (sessionId, tabId) => openOriginalDockTabMenu(ctx, sessionId, tabId),
		select(id) {
			const target = typeof id === 'string' ? id : '';
			if (target.length === 0) return false;
			if (!dock.tabs.some((row) => row.id === target)) return false;
			if (dock.selected !== target) dock.selected = target;
			const started = openDockTab(ctx, target);
			if (started && typeof onSelectInitiated === 'function') onSelectInitiated();
			notify();
			return true;
		}
	};
}

/**
 * 台账读数：优先用 `entriesOfSlot()`（每格赢家，与侧栏清单同语义），
 * 槽位未声明或旧实现没有该方法时退回 `entries()`（原始注册）。
 * @param ctx - 客户端根上下文。
 * @param name - 槽位名。
 * @returns 条目数组（永不为 null）。
 */
function liveEntries(ctx, name) {
	const slots = ctx.slots;
	if (slots === null || slots === undefined) return [];
	try {
		if (typeof slots.entriesOfSlot === 'function') {
			const winners = slots.entriesOfSlot(name);
			if (winners !== null && winners !== undefined) return winners;
		}
	} catch (error) { /* 退回 entries() */ }
	try {
		if (typeof slots.entries === 'function') return slots.entries(name) || [];
	} catch (error) { /* 槽位尚未声明 */ }
	return [];
}

/**
 * 会话正文站注册信号：统计 assistant-render 承载的正文槽里当前有**第三方**注册的条目。
 * 只认台账真实读数（`entriesOfSlot` / `entries`）；官方随包模块（`BUNDLED_WEB_MODULES`）
 * 自己的注册不算，读数缺失一律返回空清单，不造假信号，也不把「回复含 Markdown 围栏」
 * 这类内容启发式当成有注册者。
 * @param ctx - 客户端根上下文。
 * @returns 白名单内当前有第三方注册条目的槽位名清单（按白名单顺序，永不为 null）。
 */
function readRegisteredChatBodySlots(ctx) {
	const registered = [];
	for (const name of ASSISTANT_RENDER_CHAT_BODY_SLOTS) {
		if (hasThirdPartySlotRegistration(ctx, name)) registered.push(name);
	}
	for (const name of ASSISTANT_RENDER_CHAT_FACTORY_SLOTS) {
		if (hasThirdPartyFactoryRegistration(ctx, name)) registered.push(name);
	}
	return registered;
}

/**
 * 槽位真实注册判定：只认台账里当前 in-force 的条目，且其 `module` 不是随包官方模块。
 * 槽位条目由注册者的模块载入器写入 `module`（与 settings 扩展同一口径），因此这里不按
 * 包名白名单猜，只看台账来源。
 * @param ctx - 客户端根上下文。
 * @param name - 槽位名。
 * @returns 是否有第三方注册（读数缺失 / 无 module 视为没有）。
 */
function hasThirdPartySlotRegistration(ctx, name) {
	const entries = liveEntries(ctx, name);
	if (!Array.isArray(entries) || entries.length === 0) return false;
	for (const entry of entries) {
		const moduleId = entry !== null && entry !== undefined && typeof entry.module === 'string'
			? entry.module
			: '';
		if (isExternalWebModule(moduleId)) return true;
	}
	return false;
}

/**
 * Factory 真实注册判定：Factory 每个名字只有一个 definition，来源看 `registrant` / `module`。
 * 官方 ui-attachment 注册的 `conversation.images.content` 会被剔除；缺少来源字段时按
 * “未注册”处理（fail closed），避免核心默认实现把空插件会话点亮。
 * @param ctx - 客户端根上下文。
 * @param name - Factory 名。
 * @returns 是否有第三方定义。
 */
function hasThirdPartyFactoryRegistration(ctx, name) {
	const slots = ctx.slots;
	if (slots === null || slots === undefined || typeof slots.factory !== 'function') return false;
	let definition;
	try {
		definition = slots.factory(name);
	} catch (error) {
		return false;
	}
	if (definition === null || definition === undefined) return false;
	const owner = typeof definition.registrant === 'string'
		? definition.registrant
		: (typeof definition.module === 'string' ? definition.module : '');
	return isExternalWebModule(owner);
}

/** 当前 main 槽位里真实存在的 keyed key 集合（`selectPanel` 的准入集合，取自 `entries()`）。 */
function readMainKeys(ctx) {
	const keys = new Set();
	let entries = [];
	try {
		// 与 `LayoutController.selectPanel` 的前置校验同一台账（ui-layout index.ts:193-194）
		entries = ctx.slots.entries(MAIN_SLOT) || [];
	} catch (error) {
		entries = liveEntries(ctx, MAIN_SLOT);
	}
	for (const entry of entries) {
		const options = entry !== null && entry !== undefined ? entry.options : undefined;
		const key = options !== undefined && typeof options.key === 'string' ? options.key : '';
		if (key.length > 0) keys.add(key);
	}
	return keys;
}

/**
 * 从真实台账现读"插件自己的原版 main 面板"目录。
 *
 * 普通面板沿用以下两条判据；DSHM 预留 id 还须双槽同时归属随包模块。
 *   1. `sidebar.panellist` 有这一条（id 非空）——它是原生侧栏里的那个面板；
 *   2. `main` 槽位有同名 key——`MainPanelId` 是两侧共享的身份
 *      （ui-layout service.ts:15-16），所以 id === key。
 * 另按 `RESERVED_MAIN_KEYS` 丢掉伴生面与内置面（只按 key，不按 module）。
 *
 * **cordis 定向**（`panel.cordis` 非空）时只留该插件客户端半包注册的那一条：client half
 * 由 runner 以 `dyn/<pluginId>` 载入，槽位条目的 `entry.module` 就是这个模块 id，所以按
 * module 精确匹配。没有匹配 ⇒ 空目录（由 `refreshPanel` 报 `cordis-panel-pending`），
 * 绝不退成"目录第一条"，否则会把别的插件的面板当成它的客户端页。
 *
 * @param ctx - 客户端根上下文。
 * @returns `[{id, label, module}]`，按侧栏 `order` 升序（同 order 保持注册顺序）。
 */
function readPanelCatalog(ctx) {
	const mainKeys = readMainKeys(ctx);
	let official;
	const rows = [];
	const seen = new Set();
	for (const entry of liveEntries(ctx, PANEL_LIST_SLOT)) {
		const options = entry !== null && entry !== undefined ? entry.options : undefined;
		const id = options !== undefined && typeof options.id === 'string' ? options.id : '';
		if (id.length === 0 || seen.has(id)) continue;
		if (RESERVED_MAIN_KEYS.has(id) || !mainKeys.has(id)) continue;
		if (SIDEBAR_DSHM_PANELS.has(id)) {
			if (entry.module !== SIDEBAR_DSHM_MODULE) continue;
			official ??= new Map(readSidebarPanelSlots(ctx, true).map(row => [row.panelId, row.label]));
			if (!official.has(id)) continue;
		}
		seen.add(id);
		const order = options !== undefined && typeof options.order === 'number' ? options.order : 0;
		const label = official?.get(id) ?? resolveLabel(entry);
		const moduleId = entry !== null && entry !== undefined && typeof entry.module === 'string' ? entry.module : '';
		rows.push({ id, order, label: label.length > 0 ? label : id, module: moduleId });
	}
	rows.sort((left, right) => left.order - right.order);
	const wantModule = panel.cordis.length > 0 ? CORDIS_MODULE_PREFIX + panel.cordis : '';
	if (!wantModule && SIDEBAR_DSHM_PANELS.has(panel.target) && !seen.has(panel.target)) return [];
	if (wantModule.length === 0) {
		return rows.map((row) => ({ id: row.id, label: row.label, module: row.module }));
	}
	return rows.filter((row) => row.module === wantModule)
		.map((row) => ({ id: row.id, label: row.label, module: row.module }));
}

/** 根布局当前选中的 main 面板 id（`panelInfo.activePanelId`，null ⇒ 会话正文）。 */
function activePanelId(ctx) {
	try {
		const info = ctx.layout !== null && ctx.layout !== undefined ? ctx.layout.panelInfo : undefined;
		if (info !== null && info !== undefined && typeof info.getSnapshot === 'function') {
			const value = info.getSnapshot();
			return value !== null && value !== undefined && typeof value.activePanelId === 'string'
				? value.activePanelId : '';
		}
	} catch (error) { /* 布局未就位 */ }
	return '';
}

/**
 * 用真实 `ctx.layout.selectPanel()` 选中一个 main 面板。
 * 未注册 key 时上游抛错（service.ts:72-80）；这里吞掉并返回 false，由 `ready` 表达结果。
 * @param ctx - 客户端根上下文。
 * @param id - 目录里的 main key。
 * @returns 是否成功发起选择。
 */
function selectMainPanel(ctx, id) {
	try {
		const layout = ctx.layout;
		if (layout !== null && layout !== undefined && typeof layout.selectPanel === 'function') {
			layout.selectPanel(id);
			return true;
		}
	} catch (error) { /* 未注册 / 布局未就位 */ }
	return false;
}

/** 根文档属性：arm / disarm 只在本面里做，卸载时一定撤掉。 */
function setSurfacePanelAttr(id) {
	try {
		const root = typeof document !== 'undefined' && document !== null ? document.documentElement : null;
		if (root !== null && root !== undefined && root.getAttribute(SURFACE_PANEL_ATTR) !== id) {
			root.setAttribute(SURFACE_PANEL_ATTR, id);
		}
	} catch (error) { /* 没有文档根：CSS 不生效，功能不受影响 */ }
}

/** 撤掉根文档属性（只在是我们写的时候撤，避免踩到别处）。 */
function clearSurfacePanelAttr() {
	try {
		const root = typeof document !== 'undefined' && document !== null ? document.documentElement : null;
		if (root !== null && root !== undefined && root.hasAttribute(SURFACE_PANEL_ATTR)) {
			root.removeAttribute(SURFACE_PANEL_ATTR);
		}
	} catch (error) { /* 同上 */ }
}

/** 上游 main 面板包装是否已经在屏（`[data-global-panel]` 只在选中全局面板时出现）。 */
function mainPanelPresent() {
	if (typeof document === 'undefined' || document === null) return false;
	try {
		return document.querySelector('[data-global-panel]') !== null;
	} catch (error) {
		return false;
	}
}

/** 目标面板是否已经真正上屏：选中态与 DOM 锚点同时成立。 */
function mainPanelVisible(ctx) {
	return panel.selected.length > 0
		&& activePanelId(ctx) === panel.selected
		&& mainPanelPresent();
}

/**
 * 维护一条状态：只同步、不重扫（重扫见 `syncPanel`）。
 * @param ctx - 客户端根上下文。
 * @param settleFailed - 有界复查已用尽，仍未上屏才判 `panel-not-visible`。
 * @returns 是否有字段变化。
 */
function refreshPanel(ctx, settleFailed) {
	let changed = false;
	const visible = mainPanelVisible(ctx);
	if (panel.ready !== visible) {
		panel.ready = visible;
		changed = true;
	}
	let next = '';
	if (panel.selected.length > 0) {
		if (!visible && settleFailed === true) next = 'panel-not-visible';
	} else if (panel.cordis.length > 0) {
		// cordis 定向但客户端半包还没注册面板：这是可自愈的等待态（槽位订阅会重扫），
		// 与"宿主里没有任何插件面板"分开报告。
		next = 'cordis-panel-pending';
	} else if (panel.target.length > 0) {
		next = 'panel-not-ready';
	} else if (panel.catalog.length === 0) {
		next = 'no-main-panels';
	}
	if (panel.error !== next) {
		panel.error = next;
		changed = true;
	}
	return changed;
}

/**
 * 重扫目录、维护选中、并按需发起真实选择。
 *
 * 选中语义：
 *   · 原生给了目标 id（`__DSHM_NATIVE_PLUGIN_SURFACE_PANEL_ID__`）⇒ 只认它；
 *     它还没注册就保持空选中（`ready` 假 + `error=panel-not-ready`），不擅自换成别的面板；
 *   · 没给目标 ⇒ 初始取目录第一条；选中的 id 消失时回落到第一条。
 *   · `select(id)` 与目录变化都不抢用户：只在"当前选中不在屏上"时才重新 `selectPanel`。
 *
 * @param ctx - 客户端根上下文。
 * @param schedule - 有界复查的调度器（effect 作用域内）；null 表示这是一次复查，不再排表。
 * @returns 是否有状态变化（调用方据此决定是否 notify）。
 */
function syncPanel(ctx, schedule) {
	const next = readPanelCatalog(ctx);
	let changed = !sameCatalog(panel.catalog, next);
	if (changed) panel.catalog = next;

	const has = (id) => next.some((row) => row.id === id);
	let want = panel.selected;
	if (panel.cordis.length > 0) {
		// cordis 定向：目录已被收窄成该插件客户端半包注册的那一条，选中它（没有就等）。
		// 这一支要先于 `target`：原生可能同时带着一个旧的面板 id，绝不能让它把选择拖走。
		want = next.length > 0 ? next[0].id : '';
	} else if (panel.target.length > 0) {
		want = has(panel.target) ? panel.target : '';
	} else if (!has(want)) {
		want = next.length > 0 ? next[0].id : '';
	}
	const revoked = !want && SIDEBAR_DSHM_PANELS.has(panel.selected) && activePanelId(ctx) === panel.selected;
	if (want !== panel.selected) {
		panel.selected = want;
		changed = true;
	}

	let applied = false;
	if (panel.selected.length > 0) {
		setSurfacePanelAttr(panel.selected);
		if (activePanelId(ctx) !== panel.selected) applied = selectMainPanel(ctx, panel.selected);
	} else {
		clearSurfacePanelAttr();
		// Returning this isolated surface to its empty layout also unmounts a replaced same-key main.
		if (revoked) selectMainPanel(ctx, null);
	}

	if (refreshPanel(ctx, false)) changed = true;
	if (applied && typeof schedule === 'function') schedule();
	return changed;
}

/** main-panel 快照：与设置/右坞同字段（`sections` = 可嵌入的原版面板目录）。 */
function panelSnapshot() {
	return {
		mode: MODE_MAIN_PANEL,
		ready: panel.ready === true,
		sections: panel.catalog.map((row) => ({ id: row.id, label: row.label })),
		selected: panel.selected,
		closeRequested: false,
		panelId: panel.selected,
		error: panel.error
	};
}

/**
 * 原版面板桥。`select(id)`：
 *   · 空串 / 不在目录（= 既有侧栏词条又有 main key）⇒ `false`；
 *   · 命中 ⇒ 记为目标与选中、真实 `selectPanel`，返回 `true`（上屏与否由 `ready` 表达）。
 * @param ctx - 客户端根上下文。
 */
function makePanelBridge(ctx) {
	return {
		snapshot: panelSnapshot,
		select(id) {
			const target = typeof id === 'string' ? id : '';
			if (target.length === 0) return false;
			if (!panel.catalog.some((row) => row.id === target)) return false;
			if ((SIDEBAR_DSHM_PANELS.has(target) || SIDEBAR_DSHM_PANELS.has(panel.target)) &&
				!readPanelCatalog(ctx).some(row => row.id === target)) return false;
			panel.target = target;
			if (panel.selected !== target) panel.selected = target;
			setSurfacePanelAttr(target);
			const applied = selectMainPanel(ctx, target);
			refreshPanel(ctx, false);
			if (applied && typeof schedulePanelSettle === 'function') schedulePanelSettle();
			notify();
			return true;
		}
	};
}

/**
 * 目标会话的真实会话头工具条是否已在屏。
 *
 * 只认 pack 补丁写入的稳定属性，而且**按会话 id 精确匹配**：别的会话（含上一个会话的
 * 残留头）即使同屏也不会命中，因此 `ready` 不可能被旧会话的头点亮。
 *
 * @param sessionId - 目标会话 id。
 * @returns 命中时为 true。
 */
function headerUtilitiesPresent(sessionId) {
	if (typeof document === 'undefined' || document === null || sessionId.length === 0) return false;
	let escaped = sessionId;
	try {
		if (typeof CSS !== 'undefined' && CSS !== null && typeof CSS.escape === 'function') {
			escaped = CSS.escape(sessionId);
		}
	} catch (error) { /* 没有 CSS.escape 就用原串：会话 id 是安全字符集 */ }
	try {
		return document.querySelector(
			'[' + HEADER_UTILITIES_ATTR + '="' + escaped + '"]') !== null;
	} catch (error) {
		return false;
	}
}

/** 会话头弹窗快照：沿用 surface 的 `snapshot()` 形状（`sections=[]`、`selected=''`）。 */
function headerSnapshot() {
	return {
		mode: MODE_SESSION_HEADER,
		ready: header.ready === true,
		sections: [],
		selected: '',
		closeRequested: false,
		sessionId: header.sessionId,
		error: header.error
	};
}

/** 会话头弹窗桥：没有可选页，`select()` 恒 false（原生只需读 `snapshot()`）。 */
function makeHeaderBridge() {
	return {
		snapshot: headerSnapshot,
		select() {
			return false;
		}
	};
}

/**
 * 会话头弹窗模式（第四轮载体）：不注册槽位、不换页，只等上游真实会话头上屏。
 *
 * 顺序与右坞同一条纪律：
 *   1. 用既有交接口 `__DSHM_OPEN_WORKSPACE_SESSION__` 让目标会话在 WebUI 上屏（只调一次）；
 *   2. 有界等待 `data-dshm-session-header-utilities=<sessionId>` 出现（React 还要走一轮才渲染）；
 *   3. 命中才把 `ready` 置真；超时给 `session-header-not-visible`，定时器立刻停。
 * 会话 id 为空 ⇒ `missing-session`，同样不进入等待。
 *
 * @param ctx - 客户端根上下文。
 */
function applySessionHeaderMode(ctx) {
	activeMode = MODE_SESSION_HEADER;
	header.sessionId = readSessionId();

	installStyles();
	const bridge = makeHeaderBridge();

	ctx.effect(() => {
		const root = typeof document !== 'undefined' && document !== null ? document.documentElement : null;
		if (root !== null) root.setAttribute(MODE_ATTR, MODE_SESSION_HEADER);
		globalThis[SURFACE_GLOBAL] = bridge;

		let bindTimer = -1;
		const deadline = Date.now() + BIND_TIMEOUT_MS;

		const check = () => {
			const present = headerUtilitiesPresent(header.sessionId);
			if (header.ready !== present) {
				header.ready = present;
				if (present) header.error = '';
				notify();
			}
			return present;
		};

		const bind = () => {
			bindTimer = -1;
			if (header.sessionId.length === 0) {
				header.error = 'missing-session';
				notify();
				return;
			}
			// 上屏接口成功一次就停，不再重复打开用户已经选中的会话。
			if (!header.opened) header.opened = openSessionOnce(header.sessionId);
			if (check()) return;
			if (Date.now() >= deadline) {
				header.error = 'session-header-not-visible';
				notify();
				return;
			}
			bindTimer = setTimeout(bind, BIND_INTERVAL_MS);
		};

		bind();

		return () => {
			if (bindTimer !== -1) { clearTimeout(bindTimer); bindTimer = -1; }
			if (globalThis[SURFACE_GLOBAL] === bridge) delete globalThis[SURFACE_GLOBAL];
			if (root !== null) root.removeAttribute(MODE_ATTR);
			header.sessionId = '';
			header.opened = false;
			header.ready = false;
			header.error = '';
			removeStyles();
		};
	}, PKG + ': native session header entry');
}

/**
 * stock 会话面板的固定 id 前缀与稳定属性名。它们都由原版 ChatAside / SessionPanel
 * 自己写出，本插件不注入任何构建期锚点：
 * · toggle：`dsh-session-panel-toggle-<sessionId>` + `data-session-panel-toggle`；
 * · panel ：`dsh-session-panel-<sessionId>` + `data-session-panel`。
 */
const SESSION_PANEL_TOGGLE_PREFIX = 'dsh-session-panel-toggle-';
const SESSION_PANEL_PREFIX = 'dsh-session-panel-';
const SESSION_PANEL_TOGGLE_ATTR = 'data-session-panel-toggle';
const SESSION_PANEL_ATTR = 'data-session-panel';

/**
 * 会话面板里的两个**官方 Component Factory** 在真实 DOM 上留下的稳定属性：
 * · `conversation.session.panel.fold`   —— `PanelFold.tsx:22` 的 `data-session-panel-row="fold"`；
 * · `conversation.session.panel.details` —— `PanelDetails.tsx:29` 的 `data-session-panel-details`
 *   （内容经 HoverCard `createPortal` 直挂 `document.body`，所以要在文档根上找，而不是面板子树）。
 * 这两个属性是第三方插件**真的调了** `renderFactorySlot(...)` 之后的产物，本页只按它们
 * 判定"这个工厂确实注册并渲染了"，不按包名/文案猜。
 */
const SESSION_PANEL_ROW_ATTR = 'data-session-panel-row';
const SESSION_PANEL_FOLD_ROW = 'fold';
const SESSION_PANEL_DETAILS_ATTR = 'data-session-panel-details';
const SESSION_PANEL_FOLD_SELECTOR = '[' + SESSION_PANEL_ROW_ATTR + '="' + SESSION_PANEL_FOLD_ROW + '"]';
const SESSION_PANEL_DETAILS_SELECTOR = '[' + SESSION_PANEL_DETAILS_ATTR + ']';

/** 会话面板分区槽位名（官方契约；第三方分区真的注册后才会出现 fold/details 工厂产物）。 */
const SESSION_PANEL_SECTION_SLOT = 'conversation.session.panel.section';

/** 本页给“已确认同 id 的真实 panel”戴的轻量 tag（只在运行期存在，卸载即摘）。 */
const SESSION_PANEL_TAG_ATTR = 'data-dshm-native-session-panel';

/**
 * 同会话右坞（`[data-sidebar-right-panel]`）上“保持当前页签容器”的 tag。
 * 只在活跃页签 occurrence 与首态不同时戴；值就是该 occurrence，读回不一致即不认。
 */
const SESSION_PANEL_DOCK_ATTR = 'data-dshm-native-session-panel-dock';
const SESSION_PANEL_DOCK_TAB_ATTR = 'data-sidebar-right-tab';
const SESSION_PANEL_DOCK_OCCURRENCE_ATTR = 'data-sidebar-right-occurrence';

/** DOM 交接宽限：panel 与 dock 都缺失、且 toggle 明确收起，超过它才报 closeRequested。 */
const SESSION_PANEL_GRACE_MS = 400;

const SESSION_PANEL_SCOPE = 'html[data-dshm-native-plugin-surface="' + MODE_SESSION_PANEL + '"]';

/*
 * 只露这块真实 panel（tag 只在同 id 真面板上），以及它交互出来的原版 portal：
 * · body 用 visibility:hidden 收起整个 stock chat/composer，但不卸载布局；
 * · panel 根置顶铺满并重新可见，内部重排、section 细节与主题 token 全是原版组件自己的；
 * · modal / menu / listbox / toast 是 body 直挂 portal，单独放行；
 * · `[data-shell-overlay]` 只在真的承载这些 portal 时放行，避免点亮同层无关内容。
 */
const SESSION_PANEL_CSS = [
	SESSION_PANEL_SCOPE + '{background:transparent!important}',
	SESSION_PANEL_SCOPE + ' body{visibility:hidden!important;background:transparent!important}',
	SESSION_PANEL_SCOPE + ' [' + SESSION_PANEL_TAG_ATTR + ']{position:fixed!important;inset:0!important;z-index:80!important;width:100vw!important;max-width:100vw!important;height:100%!important;max-height:100%!important;margin:0!important;transform:none!important;visibility:visible!important;overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;background:var(--dsw-alias-bg-base,#f5f6f8);color:var(--dsw-alias-label-primary,#1f2328);box-sizing:border-box}',
	SESSION_PANEL_SCOPE + ' [' + SESSION_PANEL_TAG_ATTR + ']>*{min-width:0}',
	/*
	 * 换页签后保持当前 dock 容器：同样固定铺满、重新可见并透明，靠更高 z-index
	 * 盖住原版 panel；内容仍是右坞自己的真实 DOM，本页只换显隐。
	 */
	SESSION_PANEL_SCOPE + ' [' + SESSION_PANEL_DOCK_ATTR + ']{position:fixed!important;inset:0!important;z-index:90!important;width:100vw!important;max-width:100vw!important;height:100%!important;max-height:100%!important;margin:0!important;transform:none!important;visibility:visible!important;overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;background:transparent!important;color:var(--dsw-alias-label-primary,#1f2328);box-sizing:border-box}',
	SESSION_PANEL_SCOPE + ' [' + SESSION_PANEL_DOCK_ATTR + ']>*{min-width:0}',
	/*
	 * 工厂产物（`conversation.session.panel.fold` / `.details`）的**原版 UI 放行**：
	 * · fold 行本来就在真实 panel 子树里，这里只补一条 visibility，防止 React 换代时
	 *   被上层 `body{visibility:hidden}` 继承成不可见；
	 * · details 是 HoverCard 的 body 直挂 portal（`PanelDetails.tsx` → `HoverCard.tsx`
	 *   `createPortal`），不改写组件、不重画卡片，只让这颗真实卡片重新可见。
	 * 两者都只命中官方 factory 自己写出的属性，不碰任何其它浮层。
	 */
	SESSION_PANEL_SCOPE + ' [' + SESSION_PANEL_ROW_ATTR + '="' + SESSION_PANEL_FOLD_ROW + '"]{visibility:visible!important}',
	SESSION_PANEL_SCOPE + ' [' + SESSION_PANEL_DETAILS_ATTR + ']:not([data-dshm-activity-details]),'
		+ SESSION_PANEL_SCOPE + ' [data-dshm-activity-details="current"]{visibility:visible!important;z-index:110!important}',
	// Activity rows stay inside their original keyed section. HoverCard mounts on body.
	SESSION_PANEL_SCOPE + ' [' + SESSION_PANEL_TAG_ATTR + '] [data-dshm-activity-owner="current"]{visibility:visible!important}',
	SESSION_PANEL_SCOPE + ' [data-dshm-activity-owner="foreign"],'
		+ SESSION_PANEL_SCOPE + ' [data-dshm-activity-details="foreign"]{display:none!important}',
	SESSION_PANEL_SCOPE + ' [data-shell-overlay]:has([role="dialog"],[role="listbox"],[role="menu"],[data-menu-material]){visibility:visible!important;z-index:100!important}',
	SESSION_PANEL_SCOPE + ' [role="dialog"][aria-modal="true"],'
		+ SESSION_PANEL_SCOPE + ' [role="listbox"],'
		+ SESSION_PANEL_SCOPE + ' [role="menu"],'
		+ SESSION_PANEL_SCOPE + ' [data-menu-material],'
		+ SESSION_PANEL_SCOPE + ' [role="alert"][style*="--dsh-toast-hold"]{visibility:visible!important;z-index:100!important}'
].join('');

/**
 * 会话面板面状态。`shown` 记录“这块同 id 真面板确实上屏过”，只有它之后转终态才报
 * `closeRequested`；`clicked` 保证每个挂载周期最多点一次原版 toggle。
 */
const sessionPanel = {
	sessionId: '',
	opened: false,
	shown: false,
	clicked: false,
	ready: false,
	closeRequested: false,
	startDockKey: '',
	dockNode: null,
	missingAt: 0,
	/** 当前会话面板分区里**真实注册**的第三方分区 id（工厂调用的前提）。 */
	externalSections: [],
	/** 两个官方工厂的真实产物是否在屏（每次 refresh 现读 DOM）。 */
	details: false,
	fold: false,
	error: ''
};

/** 读元素属性文本；缺节点/抛错都当空串。 */
function sessionPanelAttr(node, name) {
	try {
		const value = node !== null && node !== undefined && typeof node.getAttribute === 'function'
			? node.getAttribute(name) : null;
		return typeof value === 'string' ? value : '';
	} catch (error) {
		return '';
	}
}

/**
 * 精确找原版 toggle：`getElementById` 天然按会话 id 精确匹配，再确认 stock 属性在场，
 * 避免同页别处同名 id 或未来结构变化被误当成可点入口。
 * @param sessionId - 原生注入的会话 id。
 * @returns 真实 toggle 或 null。
 */
function sessionPanelToggleNode(sessionId) {
	if (typeof document === 'undefined' || document === null || sessionId.length === 0) return null;
	try {
		const node = document.getElementById(SESSION_PANEL_TOGGLE_PREFIX + sessionId);
		if (node === null || typeof node.getAttribute !== 'function') return null;
		return node.getAttribute(SESSION_PANEL_TOGGLE_ATTR) !== null ? node : null;
	} catch (error) {
		return null;
	}
}

/**
 * 精确找原版 panel：id 精确 + `data-session-panel` 在场。不按前缀模糊匹配，
 * 同会话的旧残留节点也过不了 id 这一关。
 * @param sessionId - 原生注入的会话 id。
 * @returns 真实 panel 或 null。
 */
function sessionPanelNode(sessionId) {
	if (typeof document === 'undefined' || document === null || sessionId.length === 0) return null;
	try {
		const node = document.getElementById(SESSION_PANEL_PREFIX + sessionId);
		if (node === null || typeof node.getAttribute !== 'function') return null;
		return node.getAttribute(SESSION_PANEL_ATTR) !== null ? node : null;
	} catch (error) {
		return null;
	}
}

/** 给已确认的同 id 真 panel 戴轻量 tag；值就是会话 id，读回不一致即不认。 */
function tagSessionPanel(node, sessionId) {
	if (node === null || sessionId.length === 0) return false;
	try {
		if (node.getAttribute(SESSION_PANEL_TAG_ATTR) !== sessionId) {
			node.setAttribute(SESSION_PANEL_TAG_ATTR, sessionId);
		}
		return node.getAttribute(SESSION_PANEL_TAG_ATTR) === sessionId;
	} catch (error) {
		return false;
	}
}

/** 现读同会话实际已展开的 dock；`rightGuidePanelNode` 已只返回可见展开的同会话那块。 */
function sessionPanelDockNode(sessionId) {
	return rightGuidePanelNode(sessionId);
}

/** 同会话右坞里活跃页签的 occurrence（优先 `data-sidebar-right-occurrence`，退回 tab 值）。 */
function sessionPanelDockKey(dock) {
	if (dock === null) return '';
	let tabs = null;
	try {
		tabs = typeof dock.querySelectorAll === 'function'
			? dock.querySelectorAll('[' + SESSION_PANEL_DOCK_TAB_ATTR + ']') : null;
	} catch (error) {
		return '';
	}
	if (tabs === null || tabs.length === 0) return '';
	for (let index = 0; index < tabs.length; index += 1) {
		const tab = tabs[index];
		let key = sessionPanelAttr(tab, SESSION_PANEL_DOCK_OCCURRENCE_ATTR);
		if (key.length === 0) key = sessionPanelAttr(tab, SESSION_PANEL_DOCK_TAB_ATTR);
		if (key.length === 0) continue;
		// 只认真正在屏的那块页签体；收起/零尺寸的同名旧容器跳过。
		if (sessionPanelExited(tab) === true) continue;
		return key;
	}
	return '';
}

/** 给保持中的 dock 戴 tag；值就是当前 occurrence，读回不一致即不认。 */
function tagSessionPanelDock(node, key) {
	if (node === null || key.length === 0) return false;
	try {
		if (node.getAttribute(SESSION_PANEL_DOCK_ATTR) !== key) {
			node.setAttribute(SESSION_PANEL_DOCK_ATTR, key);
		}
		return node.getAttribute(SESSION_PANEL_DOCK_ATTR) === key;
	} catch (error) {
		return false;
	}
}

/** dock 仍在 DOM 里且 tag 读回等于当前 key。 */
function sessionPanelDockPresent(node, key) {
	return node !== null && key.length > 0
		&& sessionPanelAttr(node, SESSION_PANEL_DOCK_ATTR) === key;
}

/**
 * 真实工厂产物是否**在屏**：必须仍连接在文档里、没有被 `aria-hidden` / `hidden`
 * 标记、且几何非零。HoverCard 的 portal 会被 `body{visibility:hidden}` 继承成不可见，
 * 所以这里不看 computed visibility（本页 CSS 会把它重新放行），只看结构与几何。
 */
function sessionPanelFactoryVisible(node) {
	if (node === null || node === undefined) return false;
	try {
		if (node.isConnected === false) return false;
		if (typeof node.getAttribute === 'function'
			&& (node.getAttribute('aria-hidden') === 'true' || node.hasAttribute('hidden'))) return false;
		if (typeof node.getClientRects === 'function' && node.getClientRects().length === 0) return false;
		if (typeof node.getBoundingClientRect === 'function') {
			const rect = node.getBoundingClientRect();
			if (rect.width <= 0 || rect.height <= 0) return false;
		}
	} catch (error) {
		return false;
	}
	return true;
}

/** 在给定根里找唯一可见的工厂产物；>1 或 0 都不算（不做"随便挑一个"的猜测）。 */
function sessionPanelFactoryNode(root, selector) {
	if (root === null || root === undefined || typeof root.querySelectorAll !== 'function') return null;
	let list = [];
	try {
		list = root.querySelectorAll(selector);
	} catch (error) {
		return null;
	}
	let found = null;
	for (const node of list) {
		if (!sessionPanelFactoryVisible(node)) continue;
		// Activity hover cards share PanelDetails but are not third-party factory invocations.
		if (selector === SESSION_PANEL_DETAILS_SELECTOR && node.hasAttribute?.('data-dshm-activity-details')) continue;
		if (found !== null) return null;
		found = node;
	}
	return found;
}

/**
 * 第三方会话面板分区**真实注册**清单：只认 `conversation.session.panel.section` 的
 * in-force 项，且模块来自随包之外的第三方（`isExternalWebModule`）。没有第三方分区
 * 就没有任何插件会调这两个工厂，本页也就绝不把工厂标成 ready。
 */
function externalSessionPanelSectionIds(ctx) {
	let entries = [];
	try {
		entries = ctx.slots.entriesOfSlot(SESSION_PANEL_SECTION_SLOT);
	} catch (error) {
		return [];
	}
	if (!Array.isArray(entries)) return [];
	const ids = [];
	const seen = new Set();
	for (const entry of entries) {
		if (entry === null || entry === undefined) continue;
		const options = entry.options;
		const id = options !== undefined && typeof options.id === 'string' ? options.id : '';
		if (id.length === 0 || seen.has(id)) continue;
		seen.add(id);
		if (!isExternalWebModule(entry.module)) continue;
		ids.push(id);
	}
	return ids;
}

/**
 * 两个工厂的**真实注册 + 原版渲染**事实：
 * · 必须已有第三方分区注册（否则工厂不可能被调用）；
 * · fold 只在同 id 真 panel 子树里找 `data-session-panel-row="fold"`；
 * · details 是 HoverCard 的 body portal，在文档根上找 `data-session-panel-details`，
 *   但同样要求精确会话的真 panel 已在屏（调用方先确认 `present`），避免把别的页面的残卡算进来。
 * @returns `{details, fold}`；任一环节不成立即为 false，绝不猜。
 */
function sessionPanelFactoryFacts(sessionId, panelNode, externalSections) {
	const facts = { details: false, fold: false };
	if (sessionId.length === 0 || panelNode === null || externalSections.length === 0) return facts;
	facts.fold = sessionPanelFactoryNode(panelNode, SESSION_PANEL_FOLD_SELECTOR) !== null;
	if (typeof document !== 'undefined' && document !== null) {
		facts.details = sessionPanelFactoryNode(document, SESSION_PANEL_DETAILS_SELECTOR) !== null;
	}
	return facts;
}

/** ready 的独立证据：同 id 真 panel 在 DOM 里，且本页 tag 读回逐字等于会话 id。 */
function sessionPanelPresent(sessionId) {
	if (typeof document === 'undefined' || document === null || sessionId.length === 0) return false;
	return tagSessionPanel(sessionPanelNode(sessionId), sessionId);
}

/** 真实部件是否已隐藏/退场（卸载、aria-hidden、hidden、或几何归零）。 */
function sessionPanelExited(node) {
	if (node === null) return true;
	try {
		if (node.getAttribute('aria-hidden') === 'true' || node.hasAttribute('hidden')) return true;
		if (typeof node.getClientRects === 'function' && node.getClientRects().length === 0) return true;
		if (typeof getComputedStyle === 'function' && getComputedStyle(node).display === 'none') return true;
	} catch (error) { /* 读不到几何：交给 aria/hidden 判定 */ }
	return false;
}

/** toggle 是否处于启用态（stock 用 `aria-disabled` 表达不可用，另兼容原生 disabled）。 */
function sessionPanelToggleEnabled(toggle) {
	if (toggle === null) return false;
	try {
		if (toggle.getAttribute('aria-disabled') === 'true') return false;
		if (toggle.disabled === true) return false;
	} catch (error) { /* 读不到就当启用，真正的点击失败另有原因码 */ }
	return true;
}

/**
 * 对齐一次真实状态：panel 上屏 ⇒ ready；之前上屏过、toggle 已 `aria-expanded=false`
 * 且真实部件隐藏/退场 ⇒ `closeRequested`（Esc / 外点收起仍由 stock 自己完成）。
 * @returns 是否有字段变化（调用方据此决定是否 notify）。
 */
function refreshSessionPanel(state) {
	let changed = false;
	if (state.sessionId.length === 0) return false;

	const present = sessionPanelPresent(state.sessionId);
	const panelNode = present === true ? sessionPanelNode(state.sessionId) : null;
	// 工厂事实只在"同 id 真 panel 已确认 + 第三方分区真的注册"时才现读；
	// 否则一律归 false，避免把上一会话 / 别的页面的残卡当成这次的原版 UI。
	const factories = sessionPanelFactoryFacts(state.sessionId, panelNode, state.externalSections);
	if (state.details !== factories.details) {
		state.details = factories.details;
		changed = true;
	}
	if (state.fold !== factories.fold) {
		state.fold = factories.fold;
		changed = true;
	}
	const dock = sessionPanelDockNode(state.sessionId);
	const dockKey = sessionPanelDockKey(dock);
	if (present === true && state.shown !== true) {
		// 首态先记真实 dock 的当前页签；之后只有换到别的 occurrence 才接管容器。
		state.startDockKey = dockKey;
		state.shown = true;
		changed = true;
	}

	const hold = dock !== null && state.shown === true
		&& (state.dockNode === dock || (dockKey.length > 0 && dockKey !== state.startDockKey));
	if (hold === true) {
		tagSessionPanelDock(dock, dockKey);
		state.dockNode = dock;
	} else if (state.dockNode !== null) {
		// 回到首态或 key 读不到：摘掉本页 dock tag，交还原版 panel。
		try {
			if (state.dockNode.getAttribute(SESSION_PANEL_DOCK_ATTR) !== null) {
				state.dockNode.removeAttribute(SESSION_PANEL_DOCK_ATTR);
			}
		} catch (error) { /* 节点已随重挂移除 */ }
		state.dockNode = null;
		changed = true;
	}
	const dockReady = hold === true && state.dockNode === dock
		&& sessionPanelDockPresent(dock, dockKey)
		&& dock.isConnected !== false;

	const ready = present === true || dockReady === true;
	if (state.ready !== ready) {
		state.ready = ready;
		changed = true;
	}
	if (ready === true) {
		if (state.error !== '') {
			state.error = '';
			changed = true;
		}
		if (state.missingAt !== 0) {
			state.missingAt = 0;
			changed = true;
		}
	} else if (state.shown === true && state.closeRequested !== true) {
		if (state.missingAt === 0) {
			state.missingAt = Date.now();
			changed = true;
		}
		const toggle = sessionPanelToggleNode(state.sessionId);
		if (toggle !== null
			&& sessionPanelAttr(toggle, 'aria-expanded') === 'false'
			&& state.missingAt !== 0
			&& Date.now() - state.missingAt > SESSION_PANEL_GRACE_MS) {
			state.closeRequested = true;
			changed = true;
		}
	}
	return changed;
}

/**
 * 伴生快照：`{sessionId, ready, closeRequested, error}` 是原生关闭/就绪判定的老字段；
 * 另带 `details` / `fold` 两个**工厂事实**（同 id 真 panel + 第三方分区注册 + 原版
 * factory 产物真的在屏），供原生在会话面板位置核对这两个原生工厂是否已经挂上。
 * 每次现读真实 DOM。
 */
function sessionPanelSnapshot(state) {
	refreshSessionPanel(state);
	return {
		sessionId: state.sessionId,
		ready: state.ready === true,
		closeRequested: state.closeRequested === true,
		details: state.details === true,
		fold: state.fold === true,
		error: state.closeRequested === true ? '' : (state.ready === true ? '' : state.error)
	};
}

/**
 * 会话面板面（mode `session-panel`）：不注册槽位、不重画面板。
 *
 * 顺序：
 *   1. 按精确注入会话 `openSessionOnce` 绑定（有界重试，不换成活动会话）；
 *   2. 等原版 `dsh-session-panel-toggle-<id>` 出现；`aria-expanded` 已为 true 或真
 *      panel 已在屏时不点，否则**只 click 一次**这个启用状态的 toggle；
 *   3. `dsh-session-panel-<id>`（带 `data-session-panel`）挂载并戴上本页 tag 后
 *      `ready=true`；CSS 只放行这块 panel 与相关 modal/menu/toast portal；
 *   4. 之后收起完全交给 stock（Esc / 外点）；看到 `aria-expanded=false` 且真实部件
 *      已隐藏/退场才报 `closeRequested`，随即停掉计时器与观察器。
 * 所有等待都有界；会话 id 为空 ⇒ `session-panel-missing-session`，不进入等待。
 *
 * @param ctx - 客户端根上下文。
 */
function applySessionPanelMode(ctx) {
	activeMode = MODE_SESSION_PANEL;
	sessionPanel.sessionId = readSessionId();
	sessionPanel.opened = false;
	sessionPanel.shown = false;
	sessionPanel.clicked = false;
	sessionPanel.ready = false;
	sessionPanel.closeRequested = false;
	sessionPanel.startDockKey = '';
	sessionPanel.dockNode = null;
	sessionPanel.missingAt = 0;
	// 第三方分区真实注册清单：两个官方工厂只有在其消费者（第三方分区）真的注册后才可能被调用。
	sessionPanel.externalSections = externalSessionPanelSectionIds(ctx);
	sessionPanel.details = false;
	sessionPanel.fold = false;
	sessionPanel.error = sessionPanel.sessionId.length === 0 ? 'session-panel-missing-session' : '';

	const bridge = {
		snapshot() { return sessionPanelSnapshot(sessionPanel); },
		select() { return false; }
	};

	ctx.effect(() => {
		const root = typeof document !== 'undefined' && document !== null ? document.documentElement : null;
		if (root !== null) root.setAttribute(MODE_ATTR, MODE_SESSION_PANEL);
		globalThis[SURFACE_GLOBAL] = bridge;

		let cssTag = null;
		if (typeof document !== 'undefined' && document !== null && document.head) {
			cssTag = document.createElement('style');
			cssTag.dataset.plugin = PKG;
			cssTag.dataset.pluginCss = CSS_TAG + '/session-panel';
			cssTag.textContent = SESSION_PANEL_CSS;
			document.head.appendChild(cssTag);
		}

		let bindTimer = -1;
		let observer = null;
		let graceTimer = -1;
		const deadline = Date.now() + BIND_TIMEOUT_MS;

		const stopBind = () => {
			if (bindTimer !== -1) { clearTimeout(bindTimer); bindTimer = -1; }
		};
		const stopWatch = () => {
			if (observer !== null) {
				try { observer.disconnect(); } catch (error) { /* 已断开 */ }
				observer = null;
			}
		};
		const stopGrace = () => {
			if (graceTimer !== -1) { clearTimeout(graceTimer); graceTimer = -1; }
		};
		// 快照与观察器都走这里；一旦判定结束就收掉所有计时器与观察，关完不轮询。
		const publish = () => {
			// 第三方分区可能在 apply 之后才注册：每拍现读一次，工厂事实才不会永久停在 false。
			sessionPanel.externalSections = externalSessionPanelSectionIds(ctx);
			const changed = refreshSessionPanel(sessionPanel);
			if (changed === true) notify();
			if (sessionPanel.closeRequested === true) {
				stopBind();
				stopWatch();
				stopGrace();
			} else if (sessionPanel.missingAt !== 0 && graceTimer === -1
				&& Date.now() - sessionPanel.missingAt <= SESSION_PANEL_GRACE_MS + 200) {
				// DOM 交接宽限：时间窗内再对一次账，回填会在下一轮清掉 missingAt。
				graceTimer = setTimeout(() => { graceTimer = -1; publish(); }, SESSION_PANEL_GRACE_MS + 40);
			}
		};

		const bind = () => {
			bindTimer = -1;
			if (sessionPanel.closeRequested === true) return;
			if (sessionPanel.sessionId.length === 0) return;
			if (sessionPanel.ready === true) { publish(); return; }
			if (sessionPanel.opened !== true) {
				sessionPanel.opened = openSessionOnce(sessionPanel.sessionId) === true;
			}
			const toggle = sessionPanelToggleNode(sessionPanel.sessionId);
			const node = sessionPanelNode(sessionPanel.sessionId);
			if (node !== null) {
				// 原版可能已经打开（aria-expanded=true）或 panel 已在屏：不点，直接对账。
				// shown/startDockKey 交给 refreshSessionPanel 记录（首态只在这里发生一次）。
				if (refreshSessionPanel(sessionPanel)) notify();
				if (sessionPanel.ready === true) return;
			}
			if (sessionPanel.clicked !== true
				&& node === null
				&& toggle !== null
				&& sessionPanelAttr(toggle, 'aria-expanded') !== 'true'
				&& sessionPanelToggleEnabled(toggle) === true) {
				sessionPanel.clicked = true;
				try {
					toggle.click();
				} catch (error) {
					sessionPanel.error = 'session-panel-toggle-click-failed';
					notify();
				}
				publish();
				if (sessionPanel.ready === true) return;
			}
			if (Date.now() >= deadline) {
				if (sessionPanel.opened !== true) sessionPanel.error = 'session-panel-session-not-ready';
				else if (toggle === null) sessionPanel.error = 'session-panel-toggle-missing';
				else if (sessionPanelToggleEnabled(toggle) !== true) sessionPanel.error = 'session-panel-toggle-disabled';
				else sessionPanel.error = 'session-panel-not-ready';
				notify();
				return;
			}
			bindTimer = setTimeout(bind, OVERLAY_TICK_MS);
		};

		try {
			if (typeof MutationObserver === 'function'
				&& typeof document !== 'undefined' && document !== null && document.body) {
				// 上屏后不再轮询：toggle 的 aria-expanded / panel 的隐藏与卸载都从 DOM 观察。
				observer = new MutationObserver(() => { publish(); });
				observer.observe(document.body, {
					childList: true,
					subtree: true,
					attributes: true,
					attributeFilter: ['aria-expanded', 'aria-hidden', 'hidden', SESSION_PANEL_ATTR]
				});
			}
		} catch (error) { /* 没有观察器：退回有界轮询 */ }

		bind();

		return () => {
			stopBind();
			stopWatch();
			stopGrace();
			if (globalThis[SURFACE_GLOBAL] === bridge) delete globalThis[SURFACE_GLOBAL];
			if (root !== null) root.removeAttribute(MODE_ATTR);
			// 只摘本页戴的 tag；原版节点自己的属性一个都不动。
			const node = sessionPanelNode(sessionPanel.sessionId);
			try {
				if (node !== null && node.getAttribute(SESSION_PANEL_TAG_ATTR) === sessionPanel.sessionId) {
					node.removeAttribute(SESSION_PANEL_TAG_ATTR);
				}
			} catch (error) { /* 节点已随卸载移除 */ }
			try {
				const dock = sessionPanel.dockNode;
				if (dock !== null && dock.getAttribute(SESSION_PANEL_DOCK_ATTR) !== null) {
					dock.removeAttribute(SESSION_PANEL_DOCK_ATTR);
				}
			} catch (error) { /* 节点已随卸载移除 */ }
			if (cssTag !== null && cssTag.parentNode) cssTag.parentNode.removeChild(cssTag);
			sessionPanel.sessionId = '';
			sessionPanel.opened = false;
			sessionPanel.shown = false;
			sessionPanel.clicked = false;
			sessionPanel.ready = false;
			sessionPanel.closeRequested = false;
			sessionPanel.startDockKey = '';
			sessionPanel.dockNode = null;
			sessionPanel.missingAt = 0;
			sessionPanel.externalSections = [];
			sessionPanel.details = false;
			sessionPanel.fold = false;
			sessionPanel.error = '';
		};
	}, PKG + ': native session panel entry');
}

/**
 * 取 stock 上下文菜单能力。**不写进 `inject`**：其它四个载体不需要它，声明成硬依赖会让
 * 本插件在没有 context-menu 的构建里永远不 apply。缺失时按 `context-menu-unavailable` 报。
 * @param ctx - 客户端根上下文。
 * @returns `ContextMenus` 或 undefined。
 */
function contextMenusOf(ctx) {
	try {
		if (ctx !== null && ctx !== undefined && typeof ctx.get === 'function') {
			const viaGet = ctx.get('contextMenus');
			if (viaGet !== null && viaGet !== undefined) return viaGet;
		}
	} catch (error) { /* 服务尚未 provide：继续走属性访问 */ }
	try {
		return ctx !== null && ctx !== undefined ? ctx.contextMenus : undefined;
	} catch (error) {
		return undefined;
	}
}

/** 已注册的 target kind 列表；台账不可读时返回 null（⇒ 不做这个前置判定）。 */
function registeredKindsOf(menus) {
	try {
		const snapshot = menus !== null && menus !== undefined && menus.registeredKinds !== undefined
			? menus.registeredKinds.getSnapshot()
			: undefined;
		return Array.isArray(snapshot) ? snapshot : null;
	} catch (error) {
		return null;
	}
}

/** stock 菜单是否真的在屏（`[data-context-menu][role="menu"]`，不看哈希类名）。 */
function overlayMenuPresent() {
	if (typeof document === 'undefined' || document === null) return false;
	try {
		return document.querySelector(OVERLAY_MENU_SELECTOR) !== null;
	} catch (error) {
		return false;
	}
}

/**
 * stock 记的当前菜单目标是不是本次捕获的那个对象。
 * 台账不可读（没有 `active`）时返回 true：此时只按 DOM 锚点判定，不因缺台账就永远 ready 不了。
 * @param ctx - 客户端根上下文。
 * @returns 目标匹配时为 true。
 */
function overlayMenuActive(ctx) {
	return menuPopupActive(ctx, overlay.target);
}

/**
 * stock 记的当前菜单目标是否与本插件捕获的目标**同 kind、同 id**。
 *
 * 只比较身份，不比较展示字段（displayTitle/path 不参与），也不会用"当前会话"
 * 或"第一条"替换捕获目标 —— 菜单服务里换目标等于换错对象。
 * 台账不可读时返回 true：此时只按 DOM 锚点判定。
 * @param ctx - 客户端根上下文。
 * @param expected - 本次捕获的 `sessionHeader` / `session` / `workspace` 目标。
 * @returns 目标匹配时为 true。
 */
function menuPopupActive(ctx, expected) {
	if (expected === null || expected === undefined) return false;
	const menus = contextMenusOf(ctx);
	const active = menus !== null && menus !== undefined ? menus.active : undefined;
	if (active === undefined || active === null || typeof active.getSnapshot !== 'function') return true;
	let target;
	try {
		target = active.getSnapshot();
	} catch (error) {
		return true;
	}
	if (!isRecord(target) || target.kind !== expected.kind) return false;
	const value = target.value;
	if (!isRecord(value)) return false;
	if (expected.kind === 'workspace') return value.workspaceId === expected.value.workspaceId;
	return value.sessionId === expected.value.sessionId;
}

/**
 * 从工作台菜单打开时，将原版菜单放在嵌入视口的中央。
 * @returns `{x, y}`。
 */
function readOverlayPoint() {
	let x = 0;
	let y = 0;
	try {
		const view = typeof window !== 'undefined' && window !== null ? window : null;
		if (view !== null && typeof view.innerWidth === 'number') x = Math.round(view.innerWidth / 2);
		if (view !== null && typeof view.innerHeight === 'number') y = Math.round(view.innerHeight / 2);
	} catch (error) { /* 没有 window：退回 0,0 */ }
	return { x, y };
}

/** shell-overlay 快照：沿用 surface 形状（`sections=[]`、`selected=''`，没有可选页）。 */
function overlaySnapshot() {
	return {
		mode: MODE_SHELL_OVERLAY,
		ready: overlay.ready === true,
		sections: [],
		selected: '',
		closeRequested: overlay.closeRequested === true,
		sessionId: overlay.sessionId,
		targetKind: overlay.target !== null ? overlay.target.kind : '',
		targetId: menuTargetId(overlay.target),
		error: overlay.error
	};
}

/** shell-overlay 沿用插件表面的快照协议。 */
function makeOverlayBridge() {
	return {
		snapshot: overlaySnapshot,
		select() {
			return false;
		}
	};
}

/**
 * shell-overlay 模式（第五轮载体）：原生 ROOT WebUI 里的真实上下文菜单。
 *
 * 纪律同前四轮，且**不重画菜单**：
 *   1. 只用 stock `ctx.contextMenus.open({kind:'sessionHeader', value:{sessionId}}, point)`
 *      发起，不合成指针事件、不自己写弹层；
 *   2. `ready` 只在"stock 台账的当前目标就是这条会话 + `[data-context-menu][role="menu"]`
 *      真的在屏"时置真；provider 还没注册 `sessionHeader` 时按节拍有限重试；
 *   3. 上屏过一次后转终态（目标清空 / 锚点消失）⇒ 等一个短宽限（退出动画 / toast 换面），
 *      仍是终态才置 `closeRequested`，随后**立刻停掉所有定时器与监听**（关完不轮询）；
 *   4. Esc、外点、滚轮等关闭语义全部留在 stock provider（它有 document 监听），这里不接管；
 *   5. 只有 `sessionHeader` 目标需要先用 `__DSHM_OPEN_WORKSPACE_SESSION__` 把会话嵌入
 *      WebUI；侧栏 `session` / `workspace` 行直接用捕获对象解析，不导航当前 ArkUI。
 *
 * @param ctx - 客户端根上下文。
 */
function applyShellOverlayMode(ctx) {
	activeMode = MODE_SHELL_OVERLAY;
	const captured = readMenuTarget();
	overlay.target = captured.target;
	overlay.sessionId = menuTargetSessionId(captured.target);
	overlay.error = captured.error;

	installStyles();
	const bridge = makeOverlayBridge();

	ctx.effect(() => {
		const root = typeof document !== 'undefined' && document !== null ? document.documentElement : null;
		if (root !== null) root.setAttribute(MODE_ATTR, MODE_SHELL_OVERLAY);
		globalThis[SURFACE_GLOBAL] = bridge;

		let tickTimer = -1;
		let graceTimer = -1;
		let attemptsLeft = 0;
		let menuRequested = false;
		let offActive = () => {};
		let observer = null;
		let watching = false;
		// 宽限回调自己也会 reconcile：置真时不得再排队，否则会自我续命（永远关不掉）。
		let probingGrace = false;

		const stopTick = () => {
			if (tickTimer !== -1) { clearTimeout(tickTimer); tickTimer = -1; }
		};
		const stopGrace = () => {
			if (graceTimer !== -1) { clearTimeout(graceTimer); graceTimer = -1; }
		};
		const setError = (code) => {
			if (overlay.error === code) return;
			overlay.error = code;
			notify();
		};

		const stopWatch = () => {
			try { offActive(); } catch (error) { /* 订阅方已销毁 */ }
			offActive = () => {};
			if (observer !== null) {
				try { observer.disconnect(); } catch (error) { /* 同上 */ }
				observer = null;
			}
			watching = false;
		};

		// 上屏之后不再轮询：靠 stock 的 `active` snapshot 与 body 上的 DOM 变更驱动。
		const startWatch = () => {
			if (watching) return;
			watching = true;
			try {
				const menus = contextMenusOf(ctx);
				const active = menus !== null && menus !== undefined ? menus.active : undefined;
				if (active !== undefined && active !== null && typeof active.subscribe === 'function') {
					offActive = active.subscribe(() => { reconcile(); });
				}
			} catch (error) { /* 没有台账：DOM 观察兜底 */ }
			try {
				if (typeof MutationObserver === 'function'
					&& typeof document !== 'undefined' && document !== null && document.body) {
					// 菜单是 `document.body` 的直接 portal 子节点（Menu.tsx:650）：
					// 只看 body 的直接子层，避免会话流式渲染时 subtree 变更把这里打成热路径。
					observer = new MutationObserver(() => { reconcile(); });
					observer.observe(document.body, {
						childList: true,
						attributes: true,
						attributeFilter: ['role', 'data-context-menu']
					});
				}
			} catch (error) { /* 同上 */ }
		};

		// 终态宽限：退出动画/toast 换面期间先别判死；宽限内又上屏就撤掉。
		const armGrace = () => {
			if (graceTimer !== -1 || overlay.closeRequested === true) return;
			graceTimer = setTimeout(() => {
				graceTimer = -1;
				if (overlay.closeRequested === true) return;
				probingGrace = true;
				const live = reconcile();
				probingGrace = false;
				if (live) return;
				overlay.closeRequested = true;
				stopTick();
				stopWatch();
				notify();
			}, CLOSE_GRACE_MS);
		};

		/**
		 * 对齐一次真实状态。上屏 ⇒ ready；转终态 ⇒ 起宽限。
		 * @returns 当前是否上屏。
		 */
		const reconcile = () => {
			const live = overlayMenuPresent() && overlayMenuActive(ctx);
			let changed = false;
			if (overlay.ready !== live) {
				overlay.ready = live;
				changed = true;
			}
			if (live) {
				overlay.shown = true;
				if (overlay.error !== '') { overlay.error = ''; changed = true; }
				stopGrace();
			} else if (overlay.shown === true && probingGrace !== true) {
				armGrace();
			}
			if (changed) notify();
			return live;
		};

		/**
		 * 发起一次 stock 打开。
		 * @returns `fatal`（不再重试）/ `retry`（provider 未就绪，按节拍再来）。
		 */
		const openAttempt = () => {
			const target = overlay.target;
			if (target === null) {
				setError(overlay.error.length > 0 ? overlay.error : 'invalid-menu-target');
				return 'fatal';
			}
			const menus = contextMenusOf(ctx);
			if (menus === undefined || menus === null || typeof menus.open !== 'function') {
				// provider 可能还没上线（各模块并行加载）：按节拍等，不立刻判死。
				setError('context-menu-unavailable');
				return 'retry';
			}
			const kinds = registeredKindsOf(menus);
			// 已证明自带原版内容的目标不依赖结构化 provider 注册：直接开，别被无关 provider 拖到重试耗尽。
			if (kinds !== null && kinds.indexOf(target.kind) < 0 && !needsOriginalMenu(ctx, target)) {
				setError(target.kind === OVERLAY_MENU_KIND ? 'session-header-menu-unavailable' : 'menu-unavailable');
				return 'retry';
			}
			// 只有会话头需要把目标会话嵌进 WebUI；侧栏会话/工作区行直接解析捕获对象，
			// 不导航当前 ArkUI，也不新建会话。
			if (target.kind === OVERLAY_MENU_KIND) {
				if (!overlay.opened) overlay.opened = openSessionOnce(target.value.sessionId);
				if (!overlay.opened) return 'retry';
			}
			if (overlay.error !== '') { overlay.error = ''; notify(); }
			try {
				menus.open(target, readOverlayPoint(), { opener: 'dshm-native-shell-overlay' });
				menuRequested = true;
			} catch (error) {
				setError('context-menu-open-failed');
				return 'fatal';
			}
			return 'retry';
		};

		const tick = () => {
			tickTimer = -1;
			if (overlay.closeRequested === true) return;
			if (reconcile()) { startWatch(); return; }
			if (attemptsLeft <= 0) {
				if (overlay.error === '') setError('menu-not-visible');
				return;
			}
			attemptsLeft -= 1;
			// 原版菜单可能要异步解析动作。请求发出后，只等待它上屏。
			if (!menuRequested && openAttempt() === 'fatal') { attemptsLeft = 0; return; }
			tickTimer = setTimeout(tick, OVERLAY_TICK_MS);
		};

		// 首帧：等 provider 注册完 `sessionHeader` 族再开，避免开出一个空菜单。
		attemptsLeft = OVERLAY_ATTEMPTS;
		tick();

		return () => {
			stopTick();
			stopGrace();
			stopWatch();
			// stock provider 自己保持"同一目标就关闭"的开关状态：这里不代为关闭，
			// 但退出时必须把它当前的菜单收掉，避免退出动画残留在下一面。
			try {
				const menus = contextMenusOf(ctx);
				if (menus !== null && menus !== undefined && typeof menus.close === 'function') menus.close();
			} catch (error) { /* provider 已卸载 */ }
			if (globalThis[SURFACE_GLOBAL] === bridge) delete globalThis[SURFACE_GLOBAL];
			if (root !== null) root.removeAttribute(MODE_ATTR);
			overlay.target = null;
			overlay.sessionId = '';
			overlay.opened = false;
			overlay.shown = false;
			overlay.ready = false;
			overlay.closeRequested = false;
			overlay.error = '';
			removeStyles();
		};
	}, PKG + ': native shell overlay entry');
}

/**
 * `MenuActionView` 树 ⇒ 原生扁平表（顺序即渲染顺序；`parentId` 空串 = 根）。
 *
 * 字段只来自 stock 的 `MenuActionView` 契约（types.ts:71-83）：
 * `{id,label,disabled,icon?,danger?,separatorBefore?,children?}`。当前契约**没有** `checked`
 * 字段（核实的 alpha.3 里菜单项没有勾选态），这里按同一名字宽松读取 `action.checked === true`，
 * 上游日后加这一字段即可直接透出，不必改原生。分隔线由 `separatorBefore` 表达，
 * 不把 stock 合成的 `id:separator` 伪项混进表里。图标只传 `icon.key`，**不传**
 * `icon.src`（URL 由 stock 渲染器自己决定，原生不需要也不应该拿到任意 URL）。
 *
 * `commandId` 原样透出（stock 契约字段，缺省空串）：原生可拿它对齐 ArkUI 自己已有
 * 键绑定的同 commandId 项（ArkWeb 被 stock shortcuts 识别成 web:linux、没有默认时，
 * 原生仍能按这个字段命中自己的绑定）。这里**只读**，不改写任何绑定。
 *
 * `commandId` 精确命中 stock shortcuts catalog 的条目时，额外带 `shortcutLabel`：
 * 只读 catalog 里已经绑好的展示键，剔除无效项后用普通空格连接，**不新增/改写任何键绑定**。
 * catalog 缺席 ⇒ 所有行的 `shortcutLabel` 都是空串，原生照常画菜单、只是没有 keycap。
 *
 * @param views - `resolution.source.getSnapshot()`。
 * @param catalog - 可选，`ctx.shortcuts.catalog.getSnapshot()` 的条目数组。
 * @returns `[{id,parentId,label,commandId,disabled,checked,danger,separatorBefore,hasChildren,iconKey,shortcutLabel}]`。
 */
function shortcutKeysLabel(keys) {
	if (typeof keys === 'string') return keys.trim();
	if (!Array.isArray(keys)) return '';
	const parts = [];
	for (const key of keys) {
		if (typeof key !== 'string') continue;
		const text = key.trim();
		if (text.length > 0) parts.push(text);
	}
	return parts.join(' ');
}

function projectMenuItems(views, catalog, rootExtras) {
	const shortcuts = new Map();
	for (const entry of Array.isArray(catalog) ? catalog : []) {
		if (!isRecord(entry) || typeof entry.id !== 'string' || entry.id.length === 0) continue;
		if (shortcuts.has(entry.id)) continue;
		const label = shortcutKeysLabel(entry.keys);
		if (label.length > 0) shortcuts.set(entry.id, label);
	}
	const rows = [];
	const walk = (list, parentId, extras) => {
		for (let index = 0; index < list.length; index += 1) {
			const view = list[index];
			if (view === null || view === undefined) continue;
			const id = typeof view.id === 'string' ? view.id : '';
			if (id.length === 0) continue;
			const commandId = typeof view.commandId === 'string' ? view.commandId : '';
			const icon = view.icon;
			const children = Array.isArray(view.children) ? view.children : [];
			const row = {
				id,
				parentId,
				label: typeof view.label === 'string' ? view.label : '',
				// stock 契约字段，缺省空串：原生据此对齐自己同 commandId 的原生键绑定。
				commandId: commandId,
				disabled: view.disabled === true,
				checked: view.checked === true,
				danger: view.danger === true,
				separatorBefore: view.separatorBefore === true,
				hasChildren: children.length > 0,
				iconKey: icon !== null && icon !== undefined && typeof icon.key === 'string' ? icon.key : '',
				shortcutLabel: commandId.length > 0 ? (shortcuts.get(commandId) || '') : ''
			};
			const extra = Array.isArray(extras) ? extras[index] : null;
			if (extra !== null && extra !== undefined) {
				if (typeof extra.beforeBuiltinId === 'string' && extra.beforeBuiltinId.length > 0) {
					row.beforeBuiltinId = extra.beforeBuiltinId;
				}
				if (typeof extra.afterBuiltinId === 'string' && extra.afterBuiltinId.length > 0) {
					row.afterBuiltinId = extra.afterBuiltinId;
				}
				if (extra.afterContent === true) row.afterContent = true;
			}
			rows.push(row);
			if (children.length > 0) walk(children, id, null);
		}
	};
	walk(Array.isArray(views) ? views : [], '', rootExtras);
	return rows;
}

const SIDEBAR_MENU_PROVIDER_ORDER = Symbol.for('dshm.menu-provider-order');
const SIDEBAR_MENU_PROVIDER_ID = Symbol.for('dshm.menu-provider-id');
const SIDEBAR_SESSION_MENU_ANCHOR_IDS = new Set([
	'session.pin/pin',
	'session.rename/rename',
	'session.read-state/mark',
	'session.fork/fork',
	'session.id/copy',
	'session.archive/archive'
]);
const SIDEBAR_WORKSPACE_MENU_ANCHOR_IDS = new Set([
	'workspace.rename/rename',
	'open-in-app.workspace/reveal',
	'workspace.delete/delete'
]);

/**
 * 核实的官方菜单 provider rank（升序，按阶段分组）。
 * 仅作为隐藏侧栏目标取不到可信内建邻接时的回退；会话 archive 只属于 footer 阶段。
 */
const SIDEBAR_SESSION_MENU_RANKS = {
	body: [
		{ id: 'session.pin/pin', order: 100 },
		{ id: 'session.rename/rename', order: 200 },
		{ id: 'session.read-state/mark', order: 250 },
		{ id: 'session.fork/fork', order: 300 },
		{ id: 'session.id/copy', order: 450 }
	],
	footer: [
		{ id: 'session.archive/archive', order: 600 }
	]
};
const SIDEBAR_WORKSPACE_MENU_RANKS = {
	body: [
		{ id: 'workspace.rename/rename', order: 100 },
		{ id: 'open-in-app.workspace/reveal', order: 200 },
		{ id: 'workspace.delete/delete', order: 300 }
	],
	footer: []
};

/** 内建菜单项：必须带 ArkUI 可映射的稳定 id 与可信 owner（已登记且不在外部模块集合）。 */
function isTrustedBuiltinMenuView(view, owner, anchors) {
	if (view === null || view === undefined || typeof view.id !== 'string' || view.id.length === 0) return false;
	if (!anchors.has(view.id)) return false;
	const moduleId = view[owner];
	return typeof moduleId === 'string' && moduleId.length > 0 && !isExternalWebModule(moduleId);
}

/** 第三方根视图携带的内部 provider order；只接受有限数，旧包缺失时返回 null。 */
function readMenuProviderOrder(view) {
	if (view === null || view === undefined) return null;
	let order;
	try {
		order = view[SIDEBAR_MENU_PROVIDER_ORDER];
	} catch (error) {
		return null;
	}
	return typeof order === 'number' && Number.isFinite(order) ? order : null;
}

/** 官方 provider id：各映射锚点完整动作 id 最后斜线之前的部分。 */
function sidebarAnchorProviderId(anchorId) {
	if (typeof anchorId !== 'string') return '';
	const slash = anchorId.lastIndexOf('/');
	return slash > 0 ? anchorId.slice(0, slash) : '';
}

/** 第三方根视图携带的内部 provider id；旧核心缺失或非字符串时返回空串。 */
function readMenuProviderId(view) {
	if (view === null || view === undefined) return '';
	let providerId;
	try {
		providerId = view[SIDEBAR_MENU_PROVIDER_ID];
	} catch (error) {
		return '';
	}
	return typeof providerId === 'string' ? providerId : '';
}

/**
 * 用官方 rank 反查同阶段最近的内建锚点（after = 排序在前的最近一个，before = 排序在后的最近一个）。
 * 真实 WebUI Registry 排序为 `a.order - b.order || a.id.localeCompare(b.id)`：
 * 与官方项同 rank 时用真实 provider id 做同样的平局比较以决定先后；
 * 旧核心缺 provider id 或平局比较相等时返回 null，保留旧的未锚定形态。
 */
function sidebarRankAnchors(order, ranks, providerId) {
	let afterBuiltinId = '';
	let beforeBuiltinId = '';
	let afterOrder = -Infinity;
	let afterProviderId = '';
	let beforeOrder = Infinity;
	let beforeProviderId = '';
	for (const entry of ranks) {
		const entryProviderId = sidebarAnchorProviderId(entry.id);
		let direction;
		if (entry.order < order) {
			direction = -1;
		} else if (entry.order > order) {
			direction = 1;
		} else {
			if (providerId.length === 0 || entryProviderId.length === 0) return null;
			const tie = providerId.localeCompare(entryProviderId);
			if (tie === 0) return null;
			direction = tie < 0 ? 1 : -1;
		}
		if (direction < 0) {
			if (entry.order > afterOrder
				|| (entry.order === afterOrder && entryProviderId.localeCompare(afterProviderId) > 0)) {
				afterOrder = entry.order;
				afterProviderId = entryProviderId;
				afterBuiltinId = entry.id;
			}
		} else if (entry.order < beforeOrder
			|| (entry.order === beforeOrder && entryProviderId.localeCompare(beforeProviderId) < 0)) {
			beforeOrder = entry.order;
			beforeProviderId = entryProviderId;
			beforeBuiltinId = entry.id;
		}
	}
	return { afterBuiltinId, beforeBuiltinId };
}

/**
 * 侧栏第三方菜单：过滤前正向 + 逆向两遍线性扫描，为每个插件根记录同一
 * `afterContent` 阶段内最近可信内建锚点（after = 上一个，before = 下一个）。
 * 隐藏目标只含第三方根、完全取不到可信邻接时，才按插件根上的内部 provider order
 * 和核实的官方 rank 回退；真实邻接优先，同 rank 按注册表 order+id 平局比较，缺 provider id
 * 的旧包维持旧形状。
 * 仅根行带锚点；插件子级、权限、选择与回调沿用原投影。
 */
function projectSidebarThirdPartyMenuItems(actions, owner, catalog, targetKind) {
	const list = Array.isArray(actions) ? actions : [];
	const anchors = targetKind === 'workspace' ? SIDEBAR_WORKSPACE_MENU_ANCHOR_IDS : SIDEBAR_SESSION_MENU_ANCHOR_IDS;
	const rankTable = targetKind === 'workspace' ? SIDEBAR_WORKSPACE_MENU_RANKS : SIDEBAR_SESSION_MENU_RANKS;
	const extrasByIndex = new Array(list.length).fill(null);
	const pluginIndexes = [];
	const lastByPhase = ['', ''];
	for (let index = 0; index < list.length; index += 1) {
		const view = list[index];
		if (isExternalWebModule(view?.[owner])) {
			const afterContent = view.afterContent === true;
			extrasByIndex[index] = { beforeBuiltinId: '', afterBuiltinId: lastByPhase[afterContent ? 1 : 0], afterContent };
			pluginIndexes.push(index);
		} else if (isTrustedBuiltinMenuView(view, owner, anchors)) {
			lastByPhase[view.afterContent === true ? 1 : 0] = view.id;
		}
	}
	const nextByPhase = ['', ''];
	for (let index = list.length - 1; index >= 0; index -= 1) {
		const extra = extrasByIndex[index];
		if (extra !== null) {
			extra.beforeBuiltinId = nextByPhase[extra.afterContent ? 1 : 0];
		} else if (isTrustedBuiltinMenuView(list[index], owner, anchors)) {
			nextByPhase[list[index].afterContent === true ? 1 : 0] = list[index].id;
		}
	}
	const selected = [];
	const rootExtras = [];
	for (const index of pluginIndexes) {
		const extra = extrasByIndex[index];
		if (extra.afterBuiltinId === '' && extra.beforeBuiltinId === '') {
			const order = readMenuProviderOrder(list[index]);
			if (order !== null) {
				const ranked = sidebarRankAnchors(order, extra.afterContent ? rankTable.footer : rankTable.body,
					readMenuProviderId(list[index]));
				if (ranked !== null) {
					extra.afterBuiltinId = ranked.afterBuiltinId;
					extra.beforeBuiltinId = ranked.beforeBuiltinId;
				}
			}
		}
		selected.push(list[index]);
		rootExtras.push(extra);
	}
	return projectMenuItems(selected, catalog, rootExtras);
}

/**
 * 取 stock shortcuts catalog 的当前条目；服务缺席、store 抛错或快照形状不符都返回空数组。
 * 只给 native-menu 读取，不在入口声明依赖，因此其它模式不会被这个服务卡住。
 */
function readShortcutCatalog(ctx) {
	const shortcuts = clientService(ctx, 'shortcuts');
	const catalog = shortcuts !== null && shortcuts !== undefined ? shortcuts.catalog : undefined;
	if (catalog === undefined || catalog === null || typeof catalog.getSnapshot !== 'function') return [];
	const snapshot = storeSnapshot(catalog);
	return Array.isArray(snapshot) ? snapshot : [];
}

/** 两张扁平表是否等价（避免流式重解析把原生打成热路径）。 */
function sameMenuItems(left, right) {
	if (left.length !== right.length) return false;
	for (let index = 0; index < left.length; index += 1) {
		const a = left[index];
		const b = right[index];
		if (a.id !== b.id || a.parentId !== b.parentId || a.label !== b.label
			|| a.commandId !== b.commandId
			|| a.disabled !== b.disabled || a.checked !== b.checked || a.danger !== b.danger
			|| a.separatorBefore !== b.separatorBefore || a.hasChildren !== b.hasChildren
			|| a.iconKey !== b.iconKey || a.shortcutLabel !== b.shortcutLabel
			|| a.beforeBuiltinId !== b.beforeBuiltinId || a.afterBuiltinId !== b.afterBuiltinId
			|| a.afterContent !== b.afterContent) return false;
	}
	return true;
}

/** 原版可见效果在屏：modal 可交互，toast 只读（不挡原生输入）。 */
function readOriginalOverlay() {
	let modal = false;
	let toast = false;
	if (typeof document !== 'undefined' && document !== null) {
		try { modal = document.querySelector(OVERLAY_MODAL_SELECTOR) !== null; } catch (error) { modal = false; }
		try { toast = document.querySelector(OVERLAY_TOAST_SELECTOR) !== null; } catch (error) { toast = false; }
	}
	return { modal, toast, visible: modal || toast };
}

/** native-menu 快照：沿用 surface 形状，外加原生投影所需的四项。 */
function menuSnapshot() {
	return {
		mode: MODE_NATIVE_MENU,
		ready: menu.ready === true,
		sections: [],
		selected: menu.selected,
		closeRequested: menu.closeRequested === true,
		sessionId: menu.sessionId,
		targetKind: menu.target !== null ? menu.target.kind : '',
		targetId: menuTargetId(menu.target),
		error: menu.error,
		menuOpen: menu.menuOpen === true,
		menuItems: menu.items.map((row) => {
			const item = {
				id: row.id,
				parentId: row.parentId,
				label: row.label,
				commandId: row.commandId,
				disabled: row.disabled,
				checked: row.checked,
				danger: row.danger,
				separatorBefore: row.separatorBefore,
				hasChildren: row.hasChildren,
				iconKey: row.iconKey,
				shortcutLabel: row.shortcutLabel
			};
			if (typeof row.beforeBuiltinId === 'string' && row.beforeBuiltinId.length > 0) {
				item.beforeBuiltinId = row.beforeBuiltinId;
			}
			if (typeof row.afterBuiltinId === 'string' && row.afterBuiltinId.length > 0) {
				item.afterBuiltinId = row.afterBuiltinId;
			}
			if (row.afterContent === true) item.afterContent = true;
			return item;
		}),
		overlayVisible: menu.overlayVisible === true,
		overlayInteractive: menu.overlayInteractive === true
	};
}

/**
 * 原生菜单投影桥。`select(id)` 沿用既有入口语义（`true` = 已交给原版动作）：
 *   · 空串 / 不在表里 / 已禁用 / 有子项 ⇒ `false`（原生据此提示"这一项不可执行"）；
 *   · 命中 ⇒ **只调一次** `resolution.select(id)`（stock 契约返回 void，且内部自己
 *     `dispose()`；这里再 dispose 一次是幂等的保险），随后进入"等原版可见效果"的宽限。
 * @returns 桥对象。
 */
function makeMenuBridge() {
	return {
		snapshot: menuSnapshot,
		select(id) {
			const target = typeof id === 'string' ? id : '';
			if (target.length === 0 || menu.closeRequested === true) return false;
			const row = menu.items.find((item) => item.id === target);
			if (row === undefined || row.disabled === true || row.hasChildren === true) return false;
			const resolution = activeMenuResolution;
			if (resolution === null) return false;
			activeMenuResolution = null;
			menu.selected = target;
			menu.menuOpen = false;
			menu.items = [];
			try { resolution.select(target); } catch (error) { /* 原版自己报告失败 */ }
			try { resolution.dispose(); } catch (error) { /* 已释放 */ }
			if (typeof scheduleMenuAfterSelect === 'function') scheduleMenuAfterSelect();
			notify();
			return true;
		}
	};
}

/**
 * 目标已有原版 Web 菜单内容时，不接管为原生菜单（错误码 `menu-custom-content`）。
 * @param ctx - 客户端根上下文。
 * @param target - 捕获的菜单目标（可能为 null）。
 */
function needsOriginalMenu(ctx, target) {
	if (target === null || target === undefined) return false;
	if (target.kind === 'session' && liveEntries(ctx, 'sidebar.workspaces.session.menu.item').length > 0) return true;
	return liveEntries(ctx, 'contextMenu.content').some((entry) => entry?.options?.key === target.kind
		&& !(target.kind === 'session' && entry.module === '@deepseek-ai/dsh-client-ui-workspace'));
}

/**
 * 原生 ArkUI 菜单投影模式（第六轮载体）：**不打开 Web 菜单**，只解析同一份 stock 动作。
 *
 * 纪律：
 *   1. 只用 `ctx.contextMenus.resolve(<captured target>)`（`sessionHeader` / `session` /
 *      `workspace`）；**不** `open()`（否则 Web 菜单会和 ArkUI 菜单叠在一起）；
 *   2. `resolution.ready` + `source.subscribe()` ⇒ 原生拿到的永远是 stock 现算的表；
 *      不抓 DOM 文本、不跨边界传回调函数；
 *   3. `resolution.select(id)` 只在原生选中一个"启用且无子项"的叶子时调用一次
 *      （stock `MenuOverlay` 的 select 同一条路径：选中即 `dispose()`）；
 *   4. 选中之后保留本层，等原版异步可见效果上屏：modal（`role=dialog` + `aria-modal`）
 *      可交互，toast（`role=alert`，`--dsh-toast-hold`）只读所以**原生输入不被占用**；
 *      效果消退后再走 `shell-overlay` 同一个短宽限，然后 `closeRequested`；
 *   5. Esc / 外点 / 关闭语义留给原生外壳（本模式没有 Web 弹层可关）。
 *
 * @param ctx - 客户端根上下文。
 */
function applyNativeMenuMode(ctx) {
	activeMode = MODE_NATIVE_MENU;
	const thirdPartyOnly = globalThis.__DSHM_NATIVE_PLUGIN_THIRD_PARTY_MENU__ === true;
	const owner = Symbol.for('dshm.menu-provider-module');
	const captured = readMenuTarget();
	menu.target = captured.target;
	menu.sessionId = menuTargetSessionId(captured.target);
	menu.error = captured.error;

	installStyles();
	const bridge = makeMenuBridge();

	ctx.effect(() => {
		const root = typeof document !== 'undefined' && document !== null ? document.documentElement : null;
		if (root !== null) root.setAttribute(MODE_ATTR, MODE_NATIVE_MENU);
		globalThis[SURFACE_GLOBAL] = bridge;

		let tickTimer = -1;
		let graceTimer = -1;
		let attemptsLeft = 0;
		let offSource = () => {};
		let offShortcuts = () => {};
		let offCustomSlots = [];
		let offActive = () => {};
		let observer = null;
		let watching = false;
		let probingGrace = false;

		const stopTick = () => {
			if (tickTimer !== -1) { clearTimeout(tickTimer); tickTimer = -1; }
		};
		const stopGrace = () => {
			if (graceTimer !== -1) { clearTimeout(graceTimer); graceTimer = -1; }
		};
		const setError = (code) => {
			if (menu.error === code) return;
			menu.error = code;
			notify();
		};

		const stopWatch = () => {
			try { offSource(); } catch (error) { /* 订阅方已销毁 */ }
			offSource = () => {};
			try { offShortcuts(); } catch (error) { /* 同上 */ }
			offShortcuts = () => {};
			for (const off of offCustomSlots) {
				try { off(); } catch (error) { /* 同上 */ }
			}
			offCustomSlots = [];
			try { offActive(); } catch (error) { /* 同上 */ }
			offActive = () => {};
			if (observer !== null) {
				try { observer.disconnect(); } catch (error) { /* 同上 */ }
				observer = null;
			}
			watching = false;
		};

		/**
		 * 目标槽位出现真实原版内容 ⇒ 放弃原生投影（退回 shell-overlay）。
		 * 选中后等 overlay 的宽限、已经收尾、或没有实际 legacy 条目时都不动。
		 * @returns 是否已放弃投影。
		 */
		const fallbackForCustomContent = () => {
			if (menu.error === 'menu-custom-content' && activeMenuResolution === null) return true;
			if (menu.selecting === true || menu.closeRequested === true) return false;
			if (!needsOriginalMenu(ctx, menu.target)) return false;
			stopTick();
			const resolution = activeMenuResolution;
			activeMenuResolution = null;
			if (resolution !== null) {
				try { resolution.dispose(); } catch (error) { /* 已释放 */ }
			}
			menu.items = [];
			menu.menuOpen = false;
			menu.ready = false;
			stopWatch();
			setError('menu-custom-content');
			return true;
		};

		/** 槽位登记/变更 ⇒ 复查是否已出现原版内容；槽位或退订不可调用时跳过。 */
		const refresh = () => { fallbackForCustomContent(); };

		// 原版 modal / toast 都是 body 上的 portal：只看锚点属性变化，不抓内容。
		const startWatch = () => {
			if (watching) return;
			watching = true;
			try {
				const menus = contextMenusOf(ctx);
				const active = menus !== null && menus !== undefined ? menus.active : undefined;
				if (active !== undefined && active !== null && typeof active.subscribe === 'function') {
					offActive = active.subscribe(() => { reconcile(); });
				}
			} catch (error) { /* 没有台账：DOM 观察兜底 */ }
			try {
				if (typeof MutationObserver === 'function'
					&& typeof document !== 'undefined' && document !== null && document.body) {
					observer = new MutationObserver(() => { reconcile(); });
					// modal / toast 都是 `document.body` 的直接 portal 子节点（Toast.tsx 的
					// createPortal、Modal 同）：只看直接子层，避免会话正文把这里打成热路径。
					observer.observe(document.body, {
						childList: true,
						attributes: true,
						attributeFilter: ['role', 'aria-modal', 'data-context-menu']
					});
				}
			} catch (error) { /* 同上 */ }
			// 目标槽位动态注册原版内容 ⇒ 立刻退回，不再等节拍耗尽。
			if (typeof refresh === 'function') {
				const slots = ctx !== null && ctx !== undefined ? ctx.slots : undefined;
				if (slots !== null && slots !== undefined && typeof slots.subscribe === 'function') {
					try {
						const offCustom = slots.subscribe('contextMenu.content', refresh);
						if (typeof offCustom === 'function') offCustomSlots.push(offCustom);
					} catch (error) { /* 槽位未声明 */ }
					if (menu.target !== null && menu.target.kind === 'session') {
						try {
							const offSession = slots.subscribe('sidebar.workspaces.session.menu.item', refresh);
							if (typeof offSession === 'function') offCustomSlots.push(offSession);
						} catch (error) { /* 同上 */ }
					}
				}
			}
		};

		const finish = () => {
			if (menu.closeRequested === true) return;
			menu.closeRequested = true;
			stopTick();
			stopGrace();
			stopWatch();
			notify();
		};

		// 与 shell-overlay 同一个宽限：退出动画 / 效果换面期间先别判死。
		const armGrace = (delay) => {
			if (graceTimer !== -1 || menu.closeRequested === true) return;
			graceTimer = setTimeout(() => {
				graceTimer = -1;
				if (menu.closeRequested === true) return;
				probingGrace = true;
				const live = reconcile();
				probingGrace = false;
				if (live) return;
				finish();
			}, delay);
		};

		/**
		 * 对齐一次投影与可见效果。@returns 原版效果是否在屏。
		 */
		const reconcile = () => {
			const overlayNow = readOriginalOverlay();
			const popup = menu.selecting && overlayMenuPresent() && menuPopupActive(ctx, menu.target);
			const visible = menu.selecting && (overlayNow.visible || popup);
			const interactive = menu.selecting && (overlayNow.modal || popup);
			let changed = false;
			if (menu.overlayVisible !== visible) { menu.overlayVisible = visible; changed = true; }
			if (menu.overlayInteractive !== interactive) { menu.overlayInteractive = interactive; changed = true; }
			if (visible) {
				menu.overlayShown = true;
				stopGrace();
				if (menu.error !== '' && menu.selecting === true) { menu.error = ''; changed = true; }
			} else if (menu.selecting === true && menu.overlayShown === true && probingGrace !== true) {
				armGrace(CLOSE_GRACE_MS);
			}
			if (changed) notify();
			return visible;
		};

		/** 把一次 `MenuResolution` 的现算结果投影到 `menu.items`。 */
		const publish = (resolution) => {
			if (activeMenuResolution !== resolution) return;
			if (fallbackForCustomContent()) return;
			let rows = [];
			try {
				const actions = resolution.source.getSnapshot();
				const sidebarThirdParty = thirdPartyOnly && menu.target !== null
					&& (menu.target.kind === 'session' || menu.target.kind === 'workspace');
				if (sidebarThirdParty) {
					rows = projectSidebarThirdPartyMenuItems(actions, owner, readShortcutCatalog(ctx), menu.target.kind);
				} else {
					const selected = thirdPartyOnly ? actions.filter((view) => isExternalWebModule(view?.[owner])) : actions;
					rows = projectMenuItems(selected, readShortcutCatalog(ctx));
				}
			} catch (error) { rows = []; }
			const ready = rows.length > 0;
			let changed = false;
			if (!sameMenuItems(menu.items, rows)) { menu.items = rows; changed = true; }
			if (menu.ready !== ready) { menu.ready = ready; changed = true; }
			if (menu.menuOpen !== ready) { menu.menuOpen = ready; changed = true; }
			if (ready) {
				if (menu.error !== '') { menu.error = ''; changed = true; }
				stopTick();
				startWatch();
			} else if (menu.selecting !== true && menu.error !== 'menu-empty') {
				// 解析完却没有一条项：原生该退回 shell-overlay（真实 Web 菜单）。
				menu.error = 'menu-empty';
				changed = true;
			}
			if (changed) notify();
		};

		/** 绑定 `ready` / `source`：stock 每次 provider 更新都会推新表。 */
		const attach = (resolution) => {
			try {
				const off = resolution.source.subscribe(() => { publish(resolution); });
				if (activeMenuResolution === resolution) offSource = off;
				else off();
			} catch (error) { /* 没有 source：ready 之后仍会投影一次 */ }
			try {
				const offCatalog = clientService(ctx, 'shortcuts')?.catalog?.subscribe?.(() => { publish(resolution); });
				if (typeof offCatalog === 'function') {
					if (activeMenuResolution === resolution) offShortcuts = offCatalog;
					else offCatalog();
				}
			} catch (error) { /* 没有快捷键目录：菜单照旧投影 */ }
			try {
				void Promise.resolve(resolution.ready)
					.then(() => { publish(resolution); })
					.catch(() => { if (activeMenuResolution === resolution) setError('menu-resolve-failed'); });
			} catch (error) { setError('menu-resolve-failed'); }
			// 同步盘里可能已经有初始表；异步 provider 由 source 订阅补齐。
			publish(resolution);
		};

		/**
		 * 发起一次解析。
		 * @returns `fatal`（不再重试）/ `retry`（provider 迟到，按节拍再来）/ `done`。
		 */
		const attemptResolve = () => {
			const target = menu.target;
			if (target === null) {
				setError(menu.error.length > 0 ? menu.error : 'invalid-menu-target');
				return 'fatal';
			}
			if (needsOriginalMenu(ctx, target)) {
				setError('menu-custom-content');
				return 'fatal';
			}
			const menus = contextMenusOf(ctx);
			if (menus === undefined || menus === null || typeof menus.resolve !== 'function') {
				setError('context-menu-unavailable');
				return 'retry';
			}
			const kinds = registeredKindsOf(menus);
			if (kinds !== null && kinds.indexOf(target.kind) < 0) {
				setError(target.kind === OVERLAY_MENU_KIND ? 'session-header-menu-unavailable' : 'menu-unavailable');
				return 'retry';
			}
			// 只有会话头需要把目标会话嵌进 WebUI；侧栏会话/工作区行直接解析捕获对象，
			// 不导航当前 ArkUI，也不新建会话。
			if (target.kind === OVERLAY_MENU_KIND) {
				if (!menu.opened) menu.opened = openSessionOnce(target.value.sessionId);
				if (!menu.opened) return 'retry';
			}
			let resolution;
			try {
				resolution = menus.resolve(target);
			} catch (error) {
				setError('menu-resolve-failed');
				return 'fatal';
			}
			activeMenuResolution = resolution;
			attach(resolution);
			if (activeMenuResolution === resolution) startWatch();
			return 'done';
		};

		const tick = () => {
			tickTimer = -1;
			if (menu.closeRequested === true || menu.selecting === true || menu.ready === true) return;
			if (attemptResolve() !== 'retry') return;
			if (attemptsLeft <= 0) {
				if (menu.error === '') setError('menu-not-ready');
				return;
			}
			attemptsLeft -= 1;
			tickTimer = setTimeout(tick, OVERLAY_TICK_MS);
		};

		/** 选中之后：等原版异步可见效果（modal / toast）出现，再按宽限收尾。 */
		scheduleMenuAfterSelect = () => {
			if (menu.closeRequested === true) return;
			menu.selecting = true;
			menu.overlayShown = false;
			startWatch();
			reconcile();
			if (menu.overlayShown === true) return;
			armGrace(MENU_SELECT_GRACE_MS);
		};

		attemptsLeft = Math.ceil(BIND_TIMEOUT_MS / OVERLAY_TICK_MS);
		tick();

		return () => {
			stopTick();
			stopGrace();
			stopWatch();
			scheduleMenuAfterSelect = null;
			const resolution = activeMenuResolution;
			activeMenuResolution = null;
			if (resolution !== null) {
				try { resolution.dispose(); } catch (error) { /* 已释放 */ }
			}
			if (globalThis[SURFACE_GLOBAL] === bridge) delete globalThis[SURFACE_GLOBAL];
			if (root !== null) root.removeAttribute(MODE_ATTR);
			menu.target = null;
			menu.sessionId = '';
			menu.opened = false;
			menu.ready = false;
			menu.selecting = false;
			menu.selected = '';
			menu.closeRequested = false;
			menu.overlayVisible = false;
			menu.overlayInteractive = false;
			menu.overlayShown = false;
			menu.menuOpen = false;
			menu.items = [];
			menu.error = '';
			removeStyles();
		};
	}, PKG + ': native menu projection entry');
}

/** 按名取客户端服务；缺失时返回 undefined（不写进 inject，避免其它载体被硬依赖卡住）。 */
function clientService(ctx, name) {
	try {
		if (ctx !== null && ctx !== undefined && typeof ctx.get === 'function') {
			const value = ctx.get(name);
			if (value !== undefined && value !== null) return value;
		}
	} catch (error) { /* service 尚未 provide：继续走属性访问 */ }
	try {
		return ctx !== null && ctx !== undefined ? ctx[name] : undefined;
	} catch (error) {
		return undefined;
	}
}

/** 读一个 SnapshotStore 的当前值；store 缺失/抛错都返回 null。 */
function storeSnapshot(store) {
	try {
		return store !== null && store !== undefined && typeof store.getSnapshot === 'function'
			? store.getSnapshot() : null;
	} catch (error) {
		return null;
	}
}

/** 精确会话 scope：`sessions.scope(sessionId)`；scope 未建立时返回 null。 */
function commandScopeOf(ctx, sessionId) {
	const sessions = clientService(ctx, 'sessions');
	if (sessions === undefined || sessions === null || typeof sessions.scope !== 'function') return null;
	if (typeof sessionId !== 'string' || sessionId.length === 0) return null;
	try {
		return sessions.scope(sessionId) || null;
	} catch (error) {
		return null;
	}
}

/** 原版每会话命令菜单控制器（scope 尚不 retained 时返回 null，由调用方有界重试）。 */
function commandControllerOf(ctx, actx) {
	const triggers = clientService(ctx, 'inputTriggers');
	if (triggers === undefined || triggers === null || typeof triggers.sessionOf !== 'function') return null;
	try {
		return triggers.sessionOf(actx) || null;
	} catch (error) {
		return null;
	}
}

/** Native composer input-trigger scope; this bridge never touches the Web composer store. */
function applyInputTriggerTrack(text, caret, revision) {
	if (activeInputTriggerController === null || !Number.isSafeInteger(revision) || revision < 0 ||
		typeof text !== 'string' || text.length > 4096 || !Number.isSafeInteger(caret) ||
		caret < 0 || caret > text.length || revision < inputTriggerMenu.revision) return false;
	if (revision === inputTriggerMenu.revision && text === inputTriggerMenu.draft && caret === inputTriggerMenu.caret) return true;
	inputTriggerMenu.draft = text;
	inputTriggerMenu.caret = caret;
	inputTriggerMenu.revision = revision;
	inputTriggerMenu.insertText = '';
	inputTriggerMenu.insertRevision = -1;
	inputTriggerMenu.insertStart = -1;
	inputTriggerMenu.insertEnd = -1;
	inputTriggerMenu.error = '';
	try {
		activeInputTriggerController.track(text, caret, { tier: 'plain' }, revision);
		return true;
	} catch (error) {
		inputTriggerMenu.error = 'trigger-track-failed';
		return false;
	}
}

function inputTriggerSnapshot() {
	const controller = activeInputTriggerController;
	const state = controller !== null ? storeSnapshot(controller.menu) : null;
	const hit = isRecord(state) && isRecord(state.hit) ? state.hit : null;
	const rows = state !== null && state.open === true && hit !== null && hit.trigger === '@'
		? commandCandidateRows(state).map((row) => ({ ...row, id: 'input:' + row.source + ':' + String(row.index) }))
		: [];
	inputTriggerMenu.rows = rows;
	return {
		mode: MODE_INPUT_TRIGGER_MENU,
		ready: controller !== null,
		menuOpen: isRecord(state) && state.open === true && hit !== null && hit.trigger === '@',
		menuItems: rows.map((row) => ({ id: row.id, label: row.label,
			detail: row.source + (row.detail.length > 0 ? ' · ' + row.detail : ''),
			disabled: row.disabled, separatorBefore: row.separatorBefore, iconKey: row.iconKey })),
		sessionId: inputTriggerMenu.sessionId,
		revision: inputTriggerMenu.revision,
		insertText: inputTriggerMenu.insertText,
		insertRevision: inputTriggerMenu.insertRevision,
		insertStart: inputTriggerMenu.insertStart,
		insertEnd: inputTriggerMenu.insertEnd,
		error: inputTriggerMenu.error
	};
}

function selectInputTriggerRow(id) {
	if (typeof id !== 'string' || activeInputTriggerController === null ||
		inputTriggerMenu.revision < 0 || inputTriggerMenu.insertRevision === inputTriggerMenu.revision) return false;
	const row = inputTriggerMenu.rows.find((item) => item.id === id && item.disabled !== true);
	const state = storeSnapshot(activeInputTriggerController.menu);
	const hit = isRecord(state) && isRecord(state.hit) ? state.hit : null;
	if (row === undefined || !isRecord(state) || state.open !== true || hit === null || hit.trigger !== '@' ||
		hit.span?.draftRev !== inputTriggerMenu.revision) return false;
	let accepted = false;
	let unsupported = false;
	let offText = () => {};
	let offClaim = () => {};
	let offReference = () => {};
	const on = activeInputTriggerScope !== null && typeof activeInputTriggerScope.on === 'function'
		? activeInputTriggerScope.on.bind(activeInputTriggerScope) : null;
	if (on === null) return false;
	const sameSpan = (request) => request !== null && request !== undefined && isRecord(request.span) &&
		request.span.draftRev === inputTriggerMenu.revision && request.span.start === hit.span.start &&
		request.span.end === hit.span.end;
	try {
		offText = on('slash/input-insert-text', (request) => {
			if (!sameSpan(request) || typeof request.text !== 'string' || request.text.length > 4096) return undefined;
			inputTriggerMenu.insertText = request.text;
			inputTriggerMenu.insertRevision = inputTriggerMenu.revision;
			inputTriggerMenu.insertStart = hit.span.start;
			inputTriggerMenu.insertEnd = hit.span.end;
			accepted = true;
			return true;
		}, { prepend: true });
		offClaim = on('slash/input-begin-command', (request) => {
			if (!sameSpan(request)) return undefined;
			unsupported = true;
			return true;
		}, { prepend: true });
		offReference = on('slash/input-insert-reference', (request) => {
			if (!sameSpan(request)) return undefined;
			unsupported = true;
			return true;
		}, { prepend: true });
		activeInputTriggerController.pick(row.source, row.index);
	} catch (error) {
		inputTriggerMenu.error = 'trigger-pick-failed';
		return false;
	} finally {
		for (const off of [offText, offClaim, offReference]) {
			if (typeof off === 'function') { try { off(); } catch (error) { /* scoped disposer */ } }
		}
	}
	if (!accepted) inputTriggerMenu.error = unsupported ? 'unsupported-outcome' : 'stale-trigger-span';
	return accepted;
}

function makeInputTriggerBridge() {
	return {
		mode: MODE_INPUT_TRIGGER_MENU,
		snapshot: inputTriggerSnapshot,
		track: applyInputTriggerTrack,
		select: selectInputTriggerRow
	};
}

/** 原版每会话 popupSelect 控制器（与 `controller.pick` 打开的是同一实例）。 */
function commandPopupOf(ctx, actx) {
	const ui = clientService(ctx, 'commandUi');
	if (ui === undefined || ui === null || typeof ui.popupFor !== 'function') return null;
	try {
		return ui.popupFor(actx) || null;
	} catch (error) {
		return null;
	}
}

/** 候选行 id：source 与组内索引共同定位原版 controller 的 pick 参数。 */
function commandCandidateId(source, index) {
	return 'cmd:' + source + ':' + String(index);
}

/**
 * 命令候选 ⇒ 原生扁平行。组序即菜单组序、组内索引即 `pick(source,index)`
 * 的索引；分隔线只表达"组/小节边界"，不合成伪行。pending 组的旧行保留但
 * 禁用（原版 stale-while-revalidate 的渲染语义）。
 * @param menuState - `controller.menu.getSnapshot()`。
 * @returns 带内部 source/index 的扁平行。
 */
function commandCandidateRows(menuState) {
	const rows = [];
	let prior = null;
	const groups = isRecord(menuState) && Array.isArray(menuState.groups) ? menuState.groups : [];
	for (const group of groups) {
		if (!isRecord(group)) continue;
		const source = typeof group.source === 'string' ? group.source : '';
		const ready = group.status === 'ready';
		const items = Array.isArray(group.items) ? group.items : [];
		const firstSection = items.length > 0 && typeof items[0].section === 'string'
			? items[0].section : source;
		for (let index = 0; index < items.length; index += 1) {
			const item = items[index];
			if (!isRecord(item)) continue;
			const name = typeof item.name === 'string' ? item.name : '';
			if (name.length === 0) continue;
			const section = typeof item.section === 'string' ? item.section : firstSection;
			const label = typeof item.label === 'string' && item.label.length > 0 ? item.label : name;
			const detail = typeof item.description === 'string' ? item.description
				: typeof item.hint === 'string' ? item.hint : '';
			rows.push({
				id: commandCandidateId(source, index),
				source,
				index,
				name,
				label,
				detail,
				disabled: ready !== true,
				checked: false,
				danger: false,
				separatorBefore: rows.length > 0 && (index === 0 || section !== prior),
				hasChildren: false,
				iconKey: typeof item.icon === 'string' ? item.icon : ''
			});
			prior = section;
		}
		if (items.length === 0) prior = firstSection;
	}
	return rows;
}

/**
 * 与 pinned `option-groups.ts` 的分组键完全一致：未分组/缺名为 `undefined`，
 * 显式空串名仍是独立分组，不能归一成同一个桶。
 * @param option - `popup.state.options` 的一项。
 * @returns 原版 `option.group?.name` 分组键。
 */
function commandOptionGroupKey(option) {
	if (!isRecord(option)) return undefined;
	const group = option.group;
	if (group === null || group === undefined) return undefined;
	return group.name;
}

/**
 * popupSelect 的显示顺序：与 pinned `option-groups.ts` 相同——按 group 名
 * 首次出现分组、组内保持原序。空白 search 下 `filterOptions` 原样返回这个
 * 顺序，所以该索引就是 `popup.select(index)` 的 filtered index。
 * @param options - `popup.state.options`。
 * @returns 重排后的选项数组。
 */
function orderCommandOptions(options) {
	const groups = new Map();
	if (!Array.isArray(options)) return [];
	for (const option of options) {
		if (!isRecord(option)) continue;
		const name = commandOptionGroupKey(option);
		const bucket = groups.get(name);
		if (bucket === undefined) groups.set(name, [option]);
		else bucket.push(option);
	}
	const rows = [];
	for (const bucket of groups.values()) {
		for (const option of bucket) rows.push(option);
	}
	return rows;
}

/** 逐项比较两组选项引用是否完全相同（保留原对象 identity）。 */
function sameOptionRefs(left, right) {
	if (left === right) return true;
	if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
	for (let index = 0; index < left.length; index += 1) {
		if (left[index] !== right[index]) return false;
	}
	return true;
}

/** popup.state.search 的字符串快照（缺省按空搜索处理）。 */
function commandPopupSearch(popupState) {
	return isRecord(popupState) && typeof popupState.search === 'string' ? popupState.search : '';
}

let commandOptionBatchSearch = '';
let commandOptionBatchOptions = null;
let commandOptionBatchBinding = null;
let commandOptionVersion = 0;

/**
 * 原版弹窗当前可见行：从当前 `activeCommandPopup` 的 `dshmFilterOptions(options, search)`
 * 取同一原版选项数组；缺失、返回非数组或抛错时只回退到既有分组排序
 * （`filtered:false`，调用方对非空搜索保持禁用/拒绝）。
 * @returns `{filtered, options, search, token}`。
 */
function commandOptionView(popupState) {
	const options = isRecord(popupState) && Array.isArray(popupState.options)
		? popupState.options : [];
	const search = commandPopupSearch(popupState);
	let filteredOptions = null;
	const popup = activeCommandPopup;
	if (popup !== null && typeof popup.dshmFilterOptions === 'function') {
		try {
			const filtered = popup.dshmFilterOptions(options, search);
			if (Array.isArray(filtered)) filteredOptions = filtered;
		} catch (error) {
			// 原版筛选抛错：继续走 fail-closed 回退。
		}
	}
	const filtered = filteredOptions !== null;
	const ordered = filtered ? filteredOptions : orderCommandOptions(options);
	const tokenized = filtered === true && search.length > 0;
	let token = '';
	if (tokenized) {
		const binding = commandPopupBindingOf(activeCommandPopup);
		if (commandOptionBatchOptions === null
			|| commandOptionBatchSearch !== search
			|| commandOptionBatchBinding !== binding
			|| !sameOptionRefs(commandOptionBatchOptions, ordered)) {
			commandOptionVersion += 1;
			commandOptionBatchSearch = search;
			commandOptionBatchBinding = binding;
			commandOptionBatchOptions = ordered;
		}
		token = 'v' + String(commandOptionVersion);
	} else {
		commandOptionBatchSearch = '';
		commandOptionBatchBinding = null;
		commandOptionBatchOptions = null;
	}
	return { filtered, options: ordered, search, token };
}

/**
 * 原版 popup 已经 ready 且没有可显示选项（空搜索无数据或筛选无命中都算）。
 * 此时不能当成 loading（会超时自关），由 `commandOptionRows` 投影真实空态行。
 * @param popupState - `popup.state` 快照。
 * @returns 是否为"已就绪但无可显示选项"。
 */
function commandOptionsEmpty(popupState) {
	return isRecord(popupState)
		&& popupState.status === 'ready'
		&& commandOptionView(popupState).options.length === 0;
}

/** 原版本地化的空态文案（`searchLabels.empty`）；缺省返回空串（不伪造文案）。 */
function commandEmptyLabel(popupState) {
	const labels = isRecord(popupState) && isRecord(popupState.searchLabels)
		? popupState.searchLabels : null;
	return labels !== null && typeof labels.empty === 'string' ? labels.empty : '';
}

/** 原版本地化的无匹配文案（`searchLabels.noResults`）；缺省返回空串（不伪造文案）。 */
function commandNoResultsLabel(popupState) {
	const labels = isRecord(popupState) && isRecord(popupState.searchLabels)
		? popupState.searchLabels : null;
	return labels !== null && typeof labels.noResults === 'string' ? labels.noResults : '';
}

/** popupSelect 选项 ⇒ 原生扁平行；`opt:<filteredIndex>` 可直接交给原版 `select`。 */
function commandOptionRows(popupState) {
	const view = commandOptionView(popupState);
	const ordered = view.options;
	const search = commandPopupSearch(popupState);
	const tokenized = view.token.length > 0;
	// 非空搜索只有在原版筛选真实可用时才允许选择；提交中同样不可选。
	const ready = isRecord(popupState) && popupState.status === 'ready'
		&& (view.filtered === true || search.length === 0)
		&& popupState.submitting !== true;
	const rows = [];
	let prior = null;
	for (let index = 0; index < ordered.length; index += 1) {
		const option = ordered[index];
		const groupKey = commandOptionGroupKey(option);
		rows.push({
			// 非搜索状态的 opt:<index> 原行为不带版本 token，仅搜索时附加 view.token。
			id: (tokenized ? 'opt:' + view.token + ':' : 'opt:') + String(index),
			index,
			label: isRecord(option) && typeof option.label === 'string' ? option.label : '',
			detail: isRecord(option) && typeof option.detail === 'string' ? option.detail : '',
			disabled: ready !== true,
			checked: isRecord(option) && option.active === true,
			danger: false,
			separatorBefore: index > 0 && groupKey !== prior,
			hasChildren: false,
			iconKey: ''
		});
		prior = groupKey;
	}
	if (ordered.length === 0 && isRecord(popupState) && popupState.status === 'ready') {
		const hasOptions = Array.isArray(popupState.options) && popupState.options.length > 0;
		const label = hasOptions ? commandNoResultsLabel(popupState) : commandEmptyLabel(popupState);
		if (label.length > 0) {
			// 真实的空态/无匹配也是一行：禁用 ⇒ 原生不会把它交给原版 select。
			rows.push({
				id: hasOptions ? 'popup:noResults' : 'popup:empty',
				index: -1,
				label,
				detail: '',
				disabled: true,
				checked: false,
				danger: false,
				separatorBefore: false,
				hasChildren: false,
				iconKey: ''
			});
		}
	}
	return rows;
}

/** 原版风险确认门 ⇒ 原生行：三个标签原样取 `confirmation` 文案，勾选态取 `acknowledged`。 */
function commandGateRows(popupState) {
	const confirming = isRecord(popupState.confirming) ? popupState.confirming : {};
	const confirmation = isRecord(confirming.confirmation) ? confirming.confirmation : {};
	const label = (key) => typeof confirmation[key] === 'string' ? confirmation[key] : '';
	const row = (id, text, disabled, checked) => ({
		id,
		label: text,
		detail: '',
		disabled,
		checked,
		danger: false,
		separatorBefore: false,
		hasChildren: false,
		iconKey: ''
	});
	return [
		row('gate:ack', label('acknowledgeLabel'), false, popupState.acknowledged === true),
		row('gate:cancel', label('cancelLabel'), false, false),
		row('gate:confirm', label('confirmLabel'), popupState.acknowledged !== true, false)
	];
}

/** 选项加载失败 ⇒ 一行重试；detail 保留原版错误文案，不伪造选项。 */
function commandRetryRows(popupState) {
	return [{
		id: 'popup:retry',
		label: '重试',
		detail: typeof popupState.error === 'string' ? popupState.error : '',
		disabled: false,
		checked: false,
		danger: false,
		separatorBefore: false,
		hasChildren: false,
		iconKey: ''
	}];
}

/** 两张命令行表是否等价（避免订阅回调把原生打成热路径）。 */
function sameCommandItems(left, right) {
	if (left.length !== right.length) return false;
	for (let index = 0; index < left.length; index += 1) {
		const a = left[index];
		const b = right[index];
		if (a.id !== b.id || a.label !== b.label || a.detail !== b.detail
			|| a.disabled !== b.disabled || a.checked !== b.checked || a.danger !== b.danger
			|| a.separatorBefore !== b.separatorBefore || a.hasChildren !== b.hasChildren
			|| a.iconKey !== b.iconKey) return false;
	}
	return true;
}

/**
 * 对齐一次命令菜单投影。候选/选项/确认门三态互斥；只有原版 popup 真的
 * 关闭（成功）或确认等待中才不判结束，`submitting` 期间绝不提前 close。
 * @param controller - 原版命令控制器（可为 null）。
 * @param popup - 原版 popupSelect 控制器（可为 null）。
 */
function refreshCommandMenu(controller, popup) {
	const menuState = controller !== null ? storeSnapshot(controller.menu) : null;
	const popupState = popup !== null ? storeSnapshot(popup.state) : null;
	const menuOpen = isRecord(menuState) && menuState.open === true;
	const popupOpen = isRecord(popupState) && popupState.open === true;

	let stage = '';
	let rows = [];
	let error = '';
	let selecting = false;
	let confirmTitle = '';
	let confirmDescription = '';
	if (menuOpen) commandMenu.opened = true;
	if (menuOpen && commandMenu.closeRequested === true && commandMenu.pendingConsumeName.length > 0) {
		commandMenu.pendingConsumeName = '';
	}
	// 原版 popupSelect 真的上屏过 ⇒ 它的关闭就是原版结算，立刻收尾，不再等 body 效果。
	const hadPopup = commandMenu.hadPopup === true || popupOpen;

	if (popupOpen) {
		const confirming = isRecord(popupState.confirming) ? popupState.confirming : null;
		if (confirming !== null) {
			stage = 'confirm';
			rows = commandGateRows(popupState);
			const confirmation = isRecord(confirming.confirmation) ? confirming.confirmation : {};
			confirmTitle = typeof confirmation.title === 'string' ? confirmation.title : '';
			confirmDescription = typeof confirmation.description === 'string'
				? confirmation.description : '';
			selecting = popupState.submitting === true;
		} else if (popupState.status === 'failed') {
			stage = 'options';
			rows = commandRetryRows(popupState);
			error = typeof popupState.error === 'string' && popupState.error.length > 0
				? popupState.error : 'popup-options-failed';
		} else {
			stage = 'options';
			rows = commandOptionRows(popupState);
			if (typeof popupState.error === 'string') error = popupState.error;
			selecting = popupState.submitting === true;
		}
	} else if (menuOpen) {
		stage = 'candidate';
		rows = commandCandidateRows(menuState);
	}

	// 只有"候选已选中、没有 popupSelect 承接过、且菜单确实已关"的这一刻才可能是原版
	// 异步效果：modal（role=dialog[aria-modal]）可交互，toast（role=alert）只读。
	// 选中之前一律不读锚点 ⇒ 不会把既有 modal 误报成本次效果。
	let overlayVisible = false;
	let overlayInteractive = false;
	if (!popupOpen && !menuOpen && commandMenu.picked === true && hadPopup !== true) {
		const effect = readOriginalOverlay();
		overlayVisible = effect.visible;
		overlayInteractive = effect.modal;
		if (overlayVisible === true) commandMenu.effectSeen = true;
	}

	let closeRequested = commandMenu.closeRequested;
	if (closeRequested !== true && !popupOpen && !menuOpen && commandMenu.opened === true) {
		if (commandMenu.picked === true && hadPopup !== true) {
			// 效果在屏 ⇒ 本层活着；还没出现 ⇒ 宽限内继续等（原生只在本面存活期间轮询）；
			// 见过一次后消退、或宽限用尽仍没出现 ⇒ 正常关闭。
			if (overlayVisible === true
				|| (commandMenu.effectSeen !== true && Date.now() < commandMenu.effectUntil)) {
				closeRequested = false;
			} else {
				closeRequested = true;
			}
		} else {
			// 选中后的关闭是成功终态；没选中就关说明候选全空/全失败，保留原因。
			if (commandMenu.picked !== true && error.length === 0) error = 'menu-empty';
			closeRequested = true;
		}
	}
	if (closeRequested === true) {
		rows = [];
		stage = '';
		selecting = false;
	}
	if (closeRequested === true || stage !== 'candidate' || menuOpen !== true) releaseCommandMenuIconState();

	let changed = false;
	const menuOpenNext = popupOpen || menuOpen;
	if (commandMenu.ready !== (rows.length > 0)) { commandMenu.ready = rows.length > 0; changed = true; }
	if (commandMenu.menuOpen !== menuOpenNext) { commandMenu.menuOpen = menuOpenNext; changed = true; }
	if (commandMenu.stage !== stage) { commandMenu.stage = stage; changed = true; }
	if (commandMenu.selecting !== selecting) { commandMenu.selecting = selecting; changed = true; }
	if (commandMenu.closeRequested !== closeRequested) { commandMenu.closeRequested = closeRequested; changed = true; }
	if (commandMenu.error !== error) { commandMenu.error = error; changed = true; }
	if (commandMenu.hadPopup !== hadPopup) { commandMenu.hadPopup = hadPopup; changed = true; }
	if (commandMenu.overlayVisible !== overlayVisible) {
		commandMenu.overlayVisible = overlayVisible;
		changed = true;
	}
	if (commandMenu.overlayInteractive !== overlayInteractive) {
		commandMenu.overlayInteractive = overlayInteractive;
		changed = true;
	}
	if (commandMenu.confirmTitle !== confirmTitle) { commandMenu.confirmTitle = confirmTitle; changed = true; }
	if (commandMenu.confirmDescription !== confirmDescription) {
		commandMenu.confirmDescription = confirmDescription;
		changed = true;
	}
	if (!sameCommandItems(commandMenu.items, rows)) { commandMenu.items = rows; changed = true; }
	if (changed) notify();
	return changed;
}

/** 命令候选行 → 原始 React 组件，只留在 Host 内部解析器；绝不写入行对象或快照（input-trigger 共用行投影）。 */
function commandCandidateIcons(menuState) {
	const icons = new Map();
	const groups = isRecord(menuState) && Array.isArray(menuState.groups) ? menuState.groups : [];
	for (const group of groups) {
		if (!isRecord(group)) continue;
		const source = typeof group.source === 'string' ? group.source : '';
		const items = Array.isArray(group.items) ? group.items : [];
		for (let index = 0; index < items.length; index += 1) {
			const item = items[index];
			if (!isRecord(item)) continue;
			const name = typeof item.name === 'string' ? item.name : '';
			if (name.length === 0) continue;
			const icon = item.icon;
			if (icon === undefined || icon === null || typeof icon === 'string'
				|| typeof icon === 'number' || typeof icon === 'boolean') continue;
			icons.set(commandCandidateId(source, index), { source, name, icon });
		}
	}
	return icons;
}
/* R712/R719 · 单次命令菜单打开生命周期内的有界惰性图标解析：
 *   · 每次打开只有一张按组件引用为唯一键的 records map，最多 COMMAND_ICON_MAX_RENDERS 项（含失败尝试）；
 *     name/source 只用于同一拍 controller 快照的行身份核对，不再参与缓存分桶；
 *   · 同一 icon 引用同批重复只占 1 个预算、只渲染 1 次；每次 flush ≤4、单张快照 iconData 总量 ≤ COMMAND_ICON_MAX_TOTAL；
 *   · 底层 resolver 使用每个组件的稳定 id，主题颜色变化时仅按需失效并重渲染已着色项，不新增组件、不消耗预算；
 *   · currentColor 按 --dsw-alias-menu-icon 着色；只输出 iconData；
 *   · 关闭/弹出选项阶段/离开模式即释放 detached root 与全部缓存；候选为空/无图标不清空缓存（搜索恢复不重渲染）。 */
const COMMAND_ICON_MAX_RENDERS = 24, COMMAND_ICON_MAX_TOTAL = 64 * 1024, COMMAND_ICON_MAX_ROWS = 128;
let commandMenuIconState = null;
function releaseCommandMenuIconState() {
	const state = commandMenuIconState;
	commandMenuIconState = null;
	if (state === null) return;
	try { state.resolver.release(); } catch (error) { /* 丢弃引用 */ }
}
/** rows 为 commandMenu.items 的候选行；icons 来自同一拍 controller.menu 的 commandCandidateIcons。返回 row.id → iconData。 */
function resolveCommandMenuIcons(rows, icons, open) {
	const resolved = new Map();
	if (open !== true) {
		releaseCommandMenuIconState();
		return resolved;
	}
	if (!Array.isArray(rows) || rows.length === 0 || !(icons instanceof Map) || icons.size === 0) return resolved;
	if (commandMenuIconState === null) {
		commandMenuIconState = {
			resolver: createFileActionIconResolver({ component: true }),
			records: new Map(), nextId: 0
		};
	}
	const state = commandMenuIconState;
	const pending = [];
	let color = null;
	const limit = Math.min(rows.length, COMMAND_ICON_MAX_ROWS);
	for (let rowIndex = 0; rowIndex < limit; rowIndex += 1) {
		const row = rows[rowIndex];
		if (!isRecord(row) || typeof row.name !== 'string' || row.name.length === 0 || typeof row.id !== 'string') continue;
		const source = typeof row.source === 'string' ? row.source : '';
		const entry = icons.get(row.id);
		if (!isRecord(entry) || entry.name !== row.name || entry.source !== source) continue;
		const icon = entry.icon;
		if (color === null) color = String(fileActionIconColors(true).primary || '');
		let record = state.records.get(icon);
		if (record === undefined) {
			if (state.records.size >= COMMAND_ICON_MAX_RENDERS) continue;
			record = { id: 'cmd-icon:' + String(state.nextId), icon, data: '', tinted: false,
				color, status: 'pending', ids: [row.id] };
			state.nextId += 1;
			state.records.set(icon, record);
			pending.push(record);
			continue;
		}
		if (record.status === 'pending') {
			record.ids.push(row.id);
			continue;
		}
		if (record.tinted === true && record.data.length > 0 && record.color !== color) {
			state.resolver.invalidate(record.id);
			record.status = 'pending';
			record.color = color;
			record.ids = [row.id];
			pending.push(record);
			continue;
		}
		if (record.data.length > 0) resolved.set(row.id, record.data);
	}
	for (let offset = 0; offset < pending.length; ) {
		const batch = pending.slice(offset, offset + FILE_ACTION_ICON_BATCH);
		offset += batch.length;
		const items = batch.map((record) => ({ id: record.id }));
		const actions = new Map();
		batch.forEach((record, index) => { actions.set(items[index].id, record); });
		try { state.resolver.resolve(items, actions); }
		catch (error) { for (const item of items) delete item.iconData; }
		batch.forEach((record, index) => {
			const data = typeof items[index].iconData === 'string' ? items[index].iconData : '';
			const ok = data.length > 0 && data.length <= FILE_ACTION_ICON_MAX_DATA && data.startsWith(FILE_ACTION_ICON_PREFIX);
			const tinted = ok && state.resolver.tone(record.id) === 'currentColor';
			record.data = ok ? data : '';
			record.tinted = tinted;
			if (!tinted) record.color = '';
			record.status = 'done';
			if (ok) for (const id of record.ids) resolved.set(id, data);
			record.ids = [];
		});
	}
	const bounded = new Map();
	let total = 0;
	for (let index = 0; index < limit; index += 1) {
		const row = rows[index];
		const data = isRecord(row) && typeof row.id === 'string' ? resolved.get(row.id) : undefined;
		if (typeof data !== 'string' || data.length === 0 || total + data.length > COMMAND_ICON_MAX_TOTAL) continue;
		total += data.length;
		bounded.set(row.id, data);
	}
	return bounded;
}
/** command-menu 快照：沿用 surface 形状，`menuItems` 字段与 native-menu 一致。 */
function commandMenuSnapshot() {
	// 选中之后原版效果的可见性只能从 DOM 现读；原生只在本面存活期间轮询，
	// 所以借同一次 snapshot 对齐，不另起定时器（原生停止轮询即自然停止）。
	if (commandMenu.picked === true && commandMenu.closeRequested !== true) {
		refreshCommandMenu(activeCommandController, activeCommandPopup);
	}
	const consumePending = commandMenu.commandDraftKind.length === 0
		&& commandMenu.pendingConsumeName.length > 0
		&& commandMenu.closeRequested === true;
	const iconOpen = commandMenu.stage === 'candidate' && commandMenu.menuOpen === true
		&& commandMenu.closeRequested !== true;
	const iconState = iconOpen && activeCommandController !== null ? storeSnapshot(activeCommandController.menu) : null;
	const resolvedIcons = resolveCommandMenuIcons(iconOpen ? commandMenu.items : [],
		iconOpen && iconState !== null ? commandCandidateIcons(iconState) : new Map(), iconOpen);
	const menuItems = commandMenu.items.map((row) => {
		const item = {
			id: row.id,
			parentId: '',
			label: row.label,
			commandId: row.name,
			detail: row.detail,
			disabled: row.disabled,
			checked: row.checked,
			separatorBefore: row.separatorBefore,
			hasChildren: false,
			iconKey: row.iconKey,
			danger: row.danger
		};
		const iconData = resolvedIcons.get(row.id);
		if (typeof iconData === 'string') item.iconData = iconData;
		return item;
	});
	return {
		mode: MODE_COMMAND_MENU,
		ready: commandMenu.ready === true,
		sections: [],
		selected: commandMenu.selected,
		closeRequested: commandMenu.closeRequested === true,
		sessionId: commandMenu.sessionId,
		// 只报"原版 /file 的授权 pick 里钩子被真正调用过一次"；不含文件、路径或权限。
		attachmentRequested: commandMenu.attachmentRequested === true,
		commandDraftKind: consumePending ? 'consume' : commandMenu.commandDraftKind,
		commandDraftText: consumePending ? commandMenu.pendingConsumeName : commandMenu.commandDraftText,
		commandDraftContinue: consumePending ? false : commandMenu.commandDraftContinue,
		stage: commandMenu.stage,
		menuOpen: commandMenu.menuOpen === true,
		overlayVisible: commandMenu.overlayVisible === true,
		overlayInteractive: commandMenu.overlayInteractive === true,
		menuItems,
		confirming: commandMenu.stage === 'confirm',
		confirmTitle: commandMenu.confirmTitle,
		confirmDescription: commandMenu.confirmDescription,
		commandSearch: commandSearchSnapshot(),
		error: commandMenu.error
	};
}

function installCommandDraftPickHooks(actx) {
	const registeredDisposers = [];
	const canSubscribe = Boolean(actx) && typeof actx.on === "function";

	function subscribe(eventName, handler) {
		if (!canSubscribe) return;
		try {
			const dispose = actx.on(eventName, handler, { prepend: true });
			if (typeof dispose === "function") registeredDisposers.push(dispose);
		} catch (error) {
			// Each subscription fails independently; keep the other one intact.
		}
	}

	function pickIsAllowed(request) {
		if (!commandDraftArmed) return false;
		if (!commandMenu || commandMenu.closeRequested) return false;
		if (!request || !sameCommandHitSpan(request.span)) return false;
		return true;
	}

	function handleClaim(request) {
		if (!pickIsAllowed(request)) return undefined;

		const name = request.claim?.name;
		if (!commandClaimNameValid(name, commandDraftRowName)) return undefined;

		commandDraftArmed = false;
		commandMenu.commandDraftKind = "claim";
		commandMenu.commandDraftText = name;
		return true;
	}

	function handleText(request) {
		if (!pickIsAllowed(request)) return undefined;
		const text = request.text;
		if (!commandDraftTextValid(text)) return undefined;

		commandDraftArmed = false;
		commandMenu.commandDraftKind = "text";
		commandMenu.commandDraftText = text;
		commandMenu.commandDraftContinue = request.continue === true;
		return true;
	}

	function handleConsumeToken(request) {
		if (activeCommandDraftScope !== actx) return undefined;
		if (!commandDraftArmed) return undefined;
		if (!commandMenu || commandMenu.closeRequested) return undefined;
		if (commandDraftRowName === 'file') return undefined;
		if (!commandConsumeNameValid(commandDraftRowName)) return undefined;
		if (!request || !isRecord(request.guard)) return undefined;
		if (request.guard.kind !== 'span') return undefined;
		if (!sameCommandHitSpan(request.guard.span)) return undefined;

		// 只暂存，不消费授权窗/不写 claim/text，让同次更高优先的事件先手且原版事件链继续。
		commandMenu.pendingConsumeName = commandDraftRowName;
		return undefined;
	}

	subscribe("slash/input-begin-command", handleClaim);
	subscribe("slash/input-insert-text", handleText);
	subscribe("slash/input-consume-token", handleConsumeToken);

	return function cleanupCommandDraftPickHooks() {
		while (registeredDisposers.length > 0) {
			const dispose = registeredDisposers.pop();
			try {
				dispose();
			} catch (error) {
				// Cleanup must run every registered disposer regardless of failures.
			}
		}
	};
}

/** 选中一个候选行：只接受当前菜单快照里 ready 的授权行，再走原版 `pick`。 */
function selectCommandCandidate(controller, menuState, target) {
	const row = commandCandidateRows(menuState).find((item) => item.id === target);
	if (row === undefined || row.disabled === true) return false;
	commandMenu.selected = target;
	commandMenu.selecting = true;
	commandMenu.picked = true;
	// 新一轮选择先清掉上一轮未被消费的请求，避免原生把旧信号当成这次附件意图。
	commandMenu.attachmentRequested = false;
	commandMenu.pendingConsumeName = '';
	// 授权 pick 之前就开宽限：原版可能先关菜单、再过几帧才上屏 modal / toast。
	commandMenu.effectUntil = Date.now() + MENU_SELECT_GRACE_MS;
	notify();
	const filePick = row.name === 'file';
	if (filePick) filePickArmed = true;
	commandDraftArmed = !filePick;
	commandDraftRowName = row.name;
	const offDraft = installCommandDraftPickHooks(activeCommandDraftScope);
	const pickPopupBefore = activeCommandPopup;
	const pickBindingBefore = commandPopupBindingOf(pickPopupBefore);
	try {
		controller.pick(row.source, row.index);
	} catch (error) {
		commandMenu.selected = '';
		commandMenu.picked = false;
		commandMenu.selecting = false;
		commandMenu.commandDraftKind = '';
		commandMenu.commandDraftText = '';
		commandMenu.commandDraftContinue = false;
		commandMenu.pendingConsumeName = '';
		commandMenu.error = 'command-select-failed';
		notify();
		return false;
	} finally {
		// 授权只覆盖这次同步 pick：原版若异步才走到 input.click，钩子会自然落下。
		if (filePick) filePickArmed = false;
		commandDraftArmed = false;
		commandDraftRowName = '';
		offDraft();
	}
	// 只有本次 pick 真正新开了同名原版 popup 才记为归属：比较 pick 前后 binding 身份，
	// 预开的同名 popup（binding 未换）与之后别处 reopen 的新 binding 都不能认领/误关。
	const openedPopup = activeCommandPopup;
	const openedState = openedPopup !== null ? storeSnapshot(openedPopup.state) : null;
	const openedBinding = commandPopupBindingOf(openedPopup);
	if (openedPopup !== null && isRecord(openedState) && openedState.open === true
		&& openedState.command === row.name && activeCommandMenuOwner !== null
		&& openedBinding !== COMMAND_POPUP_BINDING_UNKNOWN && openedBinding !== null
		&& pickBindingBefore !== COMMAND_POPUP_BINDING_UNKNOWN
		&& openedBinding !== pickBindingBefore) {
		commandPopupOwners.set(openedPopup, {
			owner: activeCommandMenuOwner,
			binding: openedBinding,
			command: row.name
		});
	}
	if (commandMenu.commandDraftKind.length > 0) {
		commandMenu.closeRequested = true;
		notify();
	}
	refreshCommandMenu(controller, activeCommandPopup);
	return true;
}

/**
 * 精确解析 `opt:<index>` / 非空搜索 `opt:<token>:<index>` 到当前视图里的有效 index。
 * 保留前缀、非空过滤/token、canonical 整数、长度与空搜索旧契约；无效返回 -1。
 */
function commandOptionIndex(view, target) {
	if (typeof target !== 'string' || !target.startsWith('opt:')) return -1;
	const search = typeof view.search === 'string' ? view.search : '';
	// 非空搜索只有在原版筛选真实可用时才交出 filtered index；不可用时 fail-closed。
	if (search.length > 0 && view.filtered !== true) return -1;
	const suffix = target.slice(4);
	let index = -1;
	if (search.length > 0) {
		const separator = suffix.indexOf(':');
		if (separator <= 0 || view.token.length === 0) return -1;
		const token = suffix.slice(0, separator);
		const rest = suffix.slice(separator + 1);
		if (token !== view.token) return -1;
		index = Number(rest);
		if (!Number.isInteger(index) || index < 0 || String(index) !== rest) return -1;
	} else {
		// 空搜索保持既有 opt:<index> 契约；上一批带令牌的筛选行在这里同样被拒绝。
		index = Number(suffix);
		if (!Number.isInteger(index) || index < 0 || String(index) !== suffix) return -1;
	}
	if (index >= view.options.length) return -1;
	return index;
}

/** 选中一个 popup 行：选项索引按 pinned `popup.ts` 的 filtered 顺序；确认门走原版方法。 */
function selectCommandOption(popup, popupState, target) {
	if (target === 'popup:retry') {
		if (popupState.status !== 'failed') return false;
		try { popup.retry(); } catch (error) { return false; }
		refreshCommandMenu(activeCommandController, popup);
		return true;
	}

	const confirming = isRecord(popupState.confirming) ? popupState.confirming : null;
	if (confirming !== null) {
		if (popupState.submitting === true) return false;
		try {
			if (target === 'gate:ack') popup.acknowledge(popupState.acknowledged !== true);
			else if (target === 'gate:cancel') popup.cancelConfirmation();
			else if (target === 'gate:confirm') {
				if (popupState.acknowledged !== true) return false;
				commandMenu.selecting = true;
				notify();
				void Promise.resolve(popup.confirm()).catch(() => {
					refreshCommandMenu(activeCommandController, popup);
				});
			} else return false;
		} catch (error) {
			commandMenu.error = 'confirmation-failed';
			commandMenu.selecting = false;
			notify();
			return false;
		}
		refreshCommandMenu(activeCommandController, popup);
		return true;
	}

	if (popupState.status !== 'ready' || popupState.submitting === true) return false;
	if (!target.startsWith('opt:')) return false;
	const view = commandOptionView(popupState);
	const index = commandOptionIndex(view, target);
	if (index < 0) return false;

	commandMenu.selected = target;
	commandMenu.selecting = true;
	try {
		// 原版 select() 自己维护 submitting / confirming / error / close；
		// 先调用再 notify，避免同步重入在本轮选择前重排投影；不 await 到 UI 结束，也不提前写 closeRequested。
		const pending = popup.select(index);
		notify();
		void Promise.resolve(pending).catch(() => {
			refreshCommandMenu(activeCommandController, popup);
		});
	} catch (error) {
		commandMenu.selecting = false;
		commandMenu.error = 'option-select-failed';
		notify();
		return false;
	}
	refreshCommandMenu(activeCommandController, popup);
	return true;
}

/** command-menu 桥：`select(id)` 只认当前快照里的授权行。 */
function selectCommandRow(id) {
	const target = typeof id === 'string' ? id : '';
	if (target.length === 0 || commandMenu.closeRequested === true) return false;
	if (commandMenu.selecting === true) return false;
	const popup = activeCommandPopup;
	const popupState = popup !== null ? storeSnapshot(popup.state) : null;
	if (isRecord(popupState) && popupState.open === true) {
		return selectCommandOption(popup, popupState, target);
	}
	const controller = activeCommandController;
	const menuState = controller !== null ? storeSnapshot(controller.menu) : null;
	if (!isRecord(menuState) || menuState.open !== true) return false;
	return selectCommandCandidate(controller, menuState, target);
}

/** 命令菜单桥。 */
function makeCommandMenuBridge() {
	const bridge = {
		snapshot: commandMenuSnapshot,
		select(id) {
			return selectCommandRow(id);
		}
	};
	bridge.setSearch = (query) => setCommandSearch(bridge, query);
	bridge.moveSearch = (direction, query, anchorRowId) => moveCommandSearch(bridge, direction, query, anchorRowId);
	bridge.highlightSearch = (query, rowId) => highlightCommandSearch(bridge, query, rowId);
	return bridge;
}

/**
 * 找 pack 标记的真实侧栏 / 右侧「更多」按钮；只有能 `click()` 的元素才算。
 * `scope` 给定时只在该子树里找（right-guide-more 的真实替换触发限定在会话面板内）。
 */
function sidebarMoreTriggerNode(selector, scope) {
	if (typeof document === 'undefined' || document === null) return null;
	try {
		const root = scope !== null && scope !== undefined ? scope : document;
		if (root === null || root === undefined || typeof root.querySelector !== 'function') return null;
		const node = root.querySelector(selector);
		return node !== null && node !== undefined && typeof node.click === 'function' ? node : null;
	} catch (error) {
		return null;
	}
}

/**
 * 精确会话的**可见已展开**真实右侧面板。
 *
 * 选择器严格只认 stock 的两个数据属性：`[data-sidebar-right-panel]` 与精确
 * `[data-sidebar-right-session=<id>]`。展开/可见性不看本面自己的 `visibility` CSS
 * （整页被压成 hidden），只用 aria-hidden 与几何位置：收起态是 translateX 移出视口
 * （或零尺寸），展开态在视口内有真实宽高。个别形态把 `data-sidebar-right-open`
 * 挂在零尺寸包装层上，所以不把它当同元素必选条件（见 WebApp.ets 的同一兜底）。
 *
 * @param sessionId - 精确捕获的会话 id（空串直接返回 null）。
 * @returns 面板元素或 null（no-tab / 面板未展开都按 null 安全失败）。
 */
function rightGuidePanelNode(sessionId) {
	if (typeof document === 'undefined' || document === null || sessionId.length === 0) return null;
	let escaped = sessionId;
	try {
		if (typeof CSS !== 'undefined' && CSS !== null && typeof CSS.escape === 'function') {
			escaped = CSS.escape(sessionId);
		}
	} catch (error) { /* 没有 CSS.escape 就用原串：会话 id 是安全字符集 */ }
	let list = [];
	try {
		list = document.querySelectorAll(
			'[' + PANEL_ATTR + '][' + PANEL_SESSION_ATTR + '="' + escaped + '"]');
	} catch (error) {
		return null;
	}
	let firstVisible = null;
	for (const node of list) {
		if (node === null || node === undefined) continue;
		try {
			if (typeof node.getAttribute === 'function' && node.getAttribute('aria-hidden') === 'true') continue;
		} catch (error) { /* 属性读不到：继续用几何判定 */ }
		let visible = true;
		try {
			if (typeof node.getBoundingClientRect === 'function') {
				const rect = node.getBoundingClientRect();
				const view = typeof window !== 'undefined' && window !== null ? window : null;
				const vw = view !== null && typeof view.innerWidth === 'number' ? view.innerWidth : 1;
				const vh = view !== null && typeof view.innerHeight === 'number' ? view.innerHeight : 1;
				if (rect.width <= 0 || rect.height <= 0) visible = false;
				else if (rect.right <= 0 || rect.bottom <= 0 || rect.left >= vw || rect.top >= vh) visible = false;
			}
		} catch (error) { visible = true; }
		if (!visible) continue;
		// 同会话若同时命中展开标记的面板，优先它；否则退回第一个可见面板。
		if (panelOpenMarked(node)) return node;
		if (firstVisible === null) firstVisible = node;
	}
	return firstVisible;
}

/**
 * 右侧面板是否带展开标记（`data-sidebar-right-open`）。展开标记通常在面板自身上，
 * 个别形态在包装层；只作为诊断/加固信号，不作为唯一判据。
 */
function panelOpenMarked(node) {
	try {
		if (node === null || node === undefined || typeof node.hasAttribute !== 'function') return false;
		if (node.hasAttribute(PANEL_OPEN_ATTR)) return true;
		if (typeof node.closest === 'function' && node.closest('[' + PANEL_OPEN_ATTR + ']') !== null) return true;
		if (typeof node.querySelector === 'function'
			&& node.querySelector('[' + PANEL_OPEN_ATTR + ']') !== null) return true;
	} catch (error) { /* 读不到 */ }
	return false;
}

/** 本次点击前 body 直挂的菜单 portal 集合（只有 body 的直接子节点才算）。 */
function bodyMenuPortalSet() {
	const set = new Set();
	if (typeof document === 'undefined' || document === null || !document.body) return set;
	let list = [];
	try {
		list = document.querySelectorAll(MENU_MATERIAL_SELECTOR);
	} catch (error) {
		return set;
	}
	for (const node of list) {
		if (node !== null && node !== undefined && node.parentNode === document.body) set.add(node);
	}
	return set;
}

/**
 * body 直挂菜单 portal 是否有可见几何。
 * 本面 CSS 会把 body 压成 `visibility:hidden`（只有打过共用类的菜单才放行），
 * 所以新鲜菜单在打类之前 computed visibility 一定是 hidden ⇒ 只能看几何。
 */
function bodyMenuPortalVisible(node) {
	try {
		if (typeof node.getAttribute === 'function' && node.getAttribute('aria-hidden') === 'true') return false;
		if (typeof node.getBoundingClientRect === 'function') {
			const rect = node.getBoundingClientRect();
			if (rect.width <= 0 && rect.height <= 0) return false;
		}
	} catch (error) { /* 读不到就按存在判定 */ }
	return true;
}

/**
 * 点击之后**新出现**的、body 直挂、可见、`role=menu` 的 `data-menu-material` 元素。
 * 必须恰好一个才算数：0 ⇒ 还没上屏（继续等），>1 ⇒ 不唯一（安全地不认）。
 * 点击前就已在基线里的元素永不算新 ⇒ 不会标记既有/无关菜单（stale 基线安全）。
 *
 * @param baseline - `bodyMenuPortalSet()` 的结果。
 * @returns 唯一的新鲜菜单元素或 null。
 */
function freshBodyMenuPortal(baseline) {
	if (typeof document === 'undefined' || document === null || !document.body) return null;
	let list = [];
	try {
		list = document.querySelectorAll(MENU_MATERIAL_SELECTOR);
	} catch (error) {
		return null;
	}
	const fresh = [];
	for (const node of list) {
		if (node === null || node === undefined || node.parentNode !== document.body) continue;
		if (baseline !== null && baseline !== undefined && baseline.has(node)) continue;
		if (typeof node.getAttribute === 'function' && node.getAttribute('role') !== 'menu') continue;
		if (!bodyMenuPortalVisible(node)) continue;
		fresh.push(node);
	}
	return fresh.length === 1 ? fresh[0] : null;
}

/** 给真实菜单 portal 打上共用类（CSS 放行 + 观察器按类识别）；返回是否成功。 */
function tagSidebarMoreMenu(node) {
	try {
		if (node !== null && node !== undefined && node.classList !== undefined
			&& typeof node.classList.add === 'function') {
			node.classList.add(SIDEBAR_MORE_MENU_CLASS);
			return true;
		}
	} catch (error) { /* 元素已失效 */ }
	return false;
}

/** 撤掉本页加过的类（只对确实带类的元素做，幂等；stale 元素也能安全摘）。 */
function untagSidebarMoreMenu(node) {
	try {
		if (node !== null && node !== undefined && node.classList !== undefined
			&& typeof node.classList.remove === 'function') {
			node.classList.remove(SIDEBAR_MORE_MENU_CLASS);
		}
	} catch (error) { /* 元素已失效 */ }
}

/**
 * 真实「更多」菜单 portal 是否在屏。pack 在退出过渡中会先给列表加
 * `aria-hidden="true"`，此时不算打开（也就不会提前授权一次动作）。
 */
function sidebarMoreMenuPresent() {
	if (typeof document === 'undefined' || document === null) return null;
	try {
		const node = document.querySelector(SIDEBAR_MORE_MENU_SELECTOR);
		if (node === null || node === undefined) return null;
		if (typeof node.getAttribute === 'function' && node.getAttribute('aria-hidden') === 'true') return null;
		return node;
	} catch (error) {
		return null;
	}
}

/**
 * 只接受原版侧栏「更多」里的两个精确动作：
 * · `browse-plugins`：草稿必须恰好为空串（该入口不携带 prompt）；
 * · `create-plugin`：原始草稿必须非空白且 ≤4096（按原始长度判定，不 trim 后再报）。
 * 其它 action / 非字符串一律拒绝，不做任意路由。
 */
function sidebarMoreActionValid(action, prompt) {
	if (typeof action !== 'string' || typeof prompt !== 'string') return false;
	if (action === SIDEBAR_ACTION_BROWSE) return prompt.length === 0;
	if (action !== SIDEBAR_ACTION_CREATE) return false;
	if (prompt.length === 0 || prompt.length > SIDEBAR_PROMPT_MAX) return false;
	return prompt.trim().length > 0;
}

/** 侧栏「更多」快照：沿用 surface 形状，外加一次性动作与会话范围。 */
function sidebarMoreSnapshot() {
	// 原生只在面存活期间轮询；借同一次快照对齐一次真实 DOM，不额外排定时器。
	if (refreshSidebarMore !== null && sidebarMore.seenOpen === true
		&& sidebarMore.closeRequested !== true) {
		refreshSidebarMore();
	}
	return {
		mode: sidebarMore.mode,
		ready: sidebarMore.ready === true,
		sections: [],
		selected: '',
		closeRequested: sidebarMore.closeRequested === true,
		sessionId: sidebarMore.sessionId,
		sidebarAction: sidebarMore.action,
		sidebarPrompt: sidebarMore.prompt,
		menuOpen: sidebarMore.menuOpen === true,
		overlayVisible: sidebarMore.overlayVisible === true,
		overlayInteractive: sidebarMore.overlayInteractive === true,
		error: sidebarMore.error
	};
}

/** 侧栏「更多」桥：没有可选页，`select()` 恒 false（不做任意动作路由）。 */
function makeSidebarMoreBridge() {
	return {
		snapshot: sidebarMoreSnapshot,
		select() {
			return false;
		}
	};
}

/**
 * 侧栏 / 右侧「更多」菜单的共用实现（第八、九轮载体）。
 *
 * 两个模式只差三件事：根属性与快照里的 mode、触发按钮的稳定属性、以及是否要求
 * 先绑定注入会话并打开真实 `guide` 页签。其余生命周期（只点一次真实 toggle、
 * DOM 对齐、宽限收尾、一次性动作交接、清理）逐行共用。
 *
 * 纪律：
 *   1. **不重画菜单**：pack 已在真实 stock `SidebarRoot` 的 PanelMoreMenu 按钮上写
 *      `[data-dshm-sidebar-more-trigger]` / 右侧 GuideMoreMenu 上写
 *      `[data-dshm-right-guide-more-trigger]`，并在真实 portal 列表上写
 *      `.dshm-sidebar-more-menu`；本页只在挂载时 `click()` 这一次真实 toggle
 *      （`aria-expanded` 已是 true 时不再点）。
 *   2. **CSS 只隐藏可见性**：body / AppFrame 网格用 `visibility:hidden`（保留真实按钮的
 *      布局与 portal 锚点），再把菜单 portal 及其后代、真实 modal/toast 恢复可见；
 *      html/body 底色透明，原生 ArkUI 的沉浸材质才能透上来。
 *   3. `ready` 要等真实菜单 portal 上屏；`seenOpen` 是随后动作回调的授权门。Esc / 外点 /
 *      关闭动画全由 stock 菜单自己处理，本页只观察（MutationObserver + 无观察器时的
 *      有界节拍），菜单消失后给短宽限，期间出现 modal/toast 就不收尾。
 *   4. pack 的真实入口回调只通过 `globalThis.__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__` 交接：
 *      仅 `browse-plugins`（空 prompt）或 `create-plugin`（非空白原始 prompt ≤4096），
 *      且必须已经见过真实菜单打开；同步返回 `true`，每个挂载周期只接受一次。
 *      菜单关闭后同一 UI 帧里到达的同步回调仍算数（`accepted` 不看当前 `menuOpen`）。
 *   5. `right-guide-more` 在点开菜单之前必须先有非空注入会话：用既有
 *      `openSessionOnce` 让真实会话上屏，有界等待同一会话的 `dockActions` 就位，
 *      再用 `openDockTab(ctx, 'guide', 该会话)` 打开真实页签；任一环失败即 fail closed，
 *      不点菜单、不路由其它目标。左侧 `sidebar-more` 不做这段前置（会话可空）。
 *   6. Better Sidebar 0.33.0 用真实插件替换了 stock GuideBody ⇒ 没有 pack 标记的右侧
 *      触发。此时只在该会话的**可见已展开真实面板**
 *      (`[data-sidebar-right-panel][data-sidebar-right-session]` + `data-sidebar-right-open`)
 *      里回落找插件自绘的 `[data-guide-more="true"][aria-haspopup="menu"]`；点开前抓
 *      body 直挂 `[data-menu-material]` portal 基线，之后只认基线之外**恰好一个**新鲜
 *      可见 `role=menu` 元素并标成 `.dshm-sidebar-more-menu`，其余既有/无关菜单永不标记。
 *      面板缺失（no-tab）不点不标；菜单缺失走有界 `menu-timeout`；跟踪元素脱离文档
 *      （stale）只清类与引用。左侧模式完全不进这段。
 *   7. 所有定时器、MutationObserver、全局钩子与根属性（含本页加过的菜单类）都在
 *      effect 清理里撤掉。
 *
 * @param ctx - 客户端根上下文。
 * @param plan - `{mode, triggerSelector, sessionGate, entryName}`。
 */
function applyMoreMenuMode(ctx, plan) {
	activeMode = plan.mode;
	sidebarMore.mode = plan.mode;
	sidebarMore.sessionId = readSessionId();
	sidebarMore.seenOpen = false;
	sidebarMore.ready = false;
	sidebarMore.menuOpen = false;
	sidebarMore.action = '';
	sidebarMore.prompt = '';
	sidebarMore.accepted = false;
	sidebarMore.closeRequested = false;
	sidebarMore.overlayVisible = false;
	sidebarMore.overlayInteractive = false;
	sidebarMore.error = '';
	refreshSidebarMore = null;

	installStyles();
	const bridge = makeSidebarMoreBridge();

	ctx.effect(() => {
		const root = typeof document !== 'undefined' && document !== null ? document.documentElement : null;
		if (root !== null) root.setAttribute(MODE_ATTR, plan.mode);
		globalThis[SURFACE_GLOBAL] = bridge;

		let stopped = false;
		let tickTimer = -1;
		let watchTimer = -1;
		let graceTimer = -1;
		let observer = null;
		let watching = false;
		let probingGrace = false;
		let trigger = null;
		let clicked = false;
		let sessionOpened = false;
		let dockOpened = false;
		let attemptsLeft = Math.ceil(BIND_TIMEOUT_MS / OVERLAY_TICK_MS);
		// right-guide-more 的 Better Sidebar 替换路径：切换到插件自绘触发点时，点开前
		// 抓一份 body 直挂菜单基线，之后只认基线之外新出现的唯一一个菜单 portal。
		let replacementTrigger = false;
		let replacementBaseline = null;
		let taggedMenuNode = null;
		let sidebarMoreGuard = null;

		const stopTick = () => {
			if (tickTimer !== -1) { clearTimeout(tickTimer); tickTimer = -1; }
		};
		const stopWatchTimer = () => {
			if (watchTimer !== -1) { clearTimeout(watchTimer); watchTimer = -1; }
		};
		const stopGrace = () => {
			if (graceTimer !== -1) { clearTimeout(graceTimer); graceTimer = -1; }
		};
		const stopObserver = () => {
			if (observer !== null) {
				try { observer.disconnect(); } catch (error) { /* 已销毁 */ }
				observer = null;
			}
			watching = false;
		};
		// 只摘本页加过的类；跟踪元素已 stale（脱离文档）也照样能安全摘。
		const clearTaggedMenu = () => {
			if (taggedMenuNode === null) return;
			untagSidebarMoreMenu(taggedMenuNode);
			taggedMenuNode = null;
		};
		const setError = (code) => {
			if (sidebarMore.error === code) return;
			sidebarMore.error = code;
			notify();
		};

		/**
		 * pack 的真实入口回调。同步返回布尔值；不接受前先看"真实菜单见过打开"。
		 * 关闭同一帧里到达也算（此时 `menuOpen` 可能已是 false，但 `seenOpen` 仍真）。
		 */
		const sidebarActionHook = (action, prompt) => {
			if (stopped || sidebarMore.closeRequested === true) return false;
			if (sidebarMore.seenOpen !== true || sidebarMore.accepted === true) return false;
			if (!sidebarMoreActionValid(action, prompt)) return false;
			sidebarMore.accepted = true;
			sidebarMore.action = action;
			sidebarMore.prompt = action === SIDEBAR_ACTION_CREATE ? prompt : '';
			notify();
			return true;
		};
		globalThis[SIDEBAR_ACTION_GLOBAL] = sidebarActionHook;

		const finish = () => {
			if (sidebarMore.closeRequested === true) return;
			sidebarMore.closeRequested = true;
			sidebarMore.menuOpen = false;
			sidebarMore.overlayVisible = false;
			sidebarMore.overlayInteractive = false;
			stopTick();
			stopWatchTimer();
			stopGrace();
			stopObserver();
			// 收尾后不再需要给替换菜单放行：立刻摘类，避免退出动画之后再留可见残留。
			clearTaggedMenu();
			notify();
		};

		// 菜单消失后的短宽限：退出动画、toast / modal 换面期间先不判死。
		const armGrace = () => {
			if (stopped || graceTimer !== -1 || sidebarMore.closeRequested === true) return;
			graceTimer = setTimeout(() => {
				graceTimer = -1;
				if (stopped || sidebarMore.closeRequested === true) return;
				probingGrace = true;
				const live = reconcile();
				probingGrace = false;
				if (live) return;
				finish();
			}, CLOSE_GRACE_MS);
		};

		/**
		 * 对齐一次真实菜单与它的原版效果。
		 * @returns 真实菜单当前是否在屏。
		 */
		const reconcile = () => {
			if (stopped) return false;
			// right-guide-more 的替换路径：Better Sidebar 用真实插件替换了 stock GuideBody，
			// 菜单是插件自己的 body 直挂 portal。只在本面点开过替换触发、且还没见过菜单时，
			// 把**基线之外新出现的唯一一个**可见 role=menu data-menu-material 标成共用类；
			// 左侧 sidebar-more 与 stock 触发（pack 已标类）完全不进这段。
			if (plan.mode === MODE_RIGHT_GUIDE_MORE && replacementTrigger === true
				&& sidebarMore.seenOpen !== true && taggedMenuNode === null) {
				// 同一个替换触发点必须仍报展开：关闭期间由别处冒出来的 portal 不能被标成这次的新鲜菜单。
				let stillExpanded = false;
				try {
					stillExpanded = trigger !== null && typeof trigger.getAttribute === 'function'
						&& trigger.getAttribute('aria-expanded') === 'true';
				} catch (error) { stillExpanded = false; }
				const fresh = stillExpanded ? freshBodyMenuPortal(replacementBaseline) : null;
				if (fresh !== null && tagSidebarMoreMenu(fresh)) taggedMenuNode = fresh;
			}
			// stale：跟踪的菜单节点已脱离文档 ⇒ 只清类与引用，本次仍按“菜单不在屏”处理。
			if (taggedMenuNode !== null) {
				let stale = false;
				try { stale = taggedMenuNode.isConnected === false; } catch (error) { stale = false; }
				if (stale) clearTaggedMenu();
			}
			const node = sidebarMoreMenuPresent();
			// 真实 portal 列表本身就是"菜单已打开"的证据；trigger 只在挂载时负责点开。
			const live = node !== null;
			let changed = false;
			if (live) {
				stopTick();
				stopGrace();
				if (sidebarMore.seenOpen !== true) {
					sidebarMore.seenOpen = true;
					sidebarMore.ready = true;
					changed = true;
				}
				if (sidebarMore.menuOpen !== true) {
					sidebarMore.menuOpen = true;
					changed = true;
				}
				if (sidebarMore.error !== '') {
					sidebarMore.error = '';
					changed = true;
				}
				if (changed) notify();
				return true;
			}
			if (sidebarMore.menuOpen !== false) {
				sidebarMore.menuOpen = false;
				changed = true;
			}
			if (sidebarMore.seenOpen === true && sidebarMore.closeRequested !== true) {
				// 只有真实菜单出现过之后才读原版效果，避免把页面既有的 modal 误算进来。
				const effect = readOriginalOverlay();
				if (sidebarMore.overlayVisible !== effect.visible) {
					sidebarMore.overlayVisible = effect.visible;
					changed = true;
				}
				if (sidebarMore.overlayInteractive !== effect.modal) {
					sidebarMore.overlayInteractive = effect.modal;
					changed = true;
				}
				if (effect.visible) stopGrace();
				else if (probingGrace !== true) armGrace();
			}
			if (changed) notify();
			return false;
		};
		refreshSidebarMore = reconcile;

		const watchTick = () => {
			watchTimer = -1;
			if (stopped || sidebarMore.closeRequested === true) return;
			reconcile();
			if (stopped !== true && sidebarMore.closeRequested !== true) {
				watchTimer = setTimeout(watchTick, OVERLAY_TICK_MS);
			}
		};

		// 上屏之后靠 body 子树上的属性 / childList 变化驱动；没有 MutationObserver 时
		// 退回有界节拍（只观察菜单与 modal/toast 的稳定属性，不抓正文内容）。
		const startWatch = () => {
			if (watching || stopped) return;
			watching = true;
			let observed = false;
			try {
				if (typeof MutationObserver === 'function'
					&& typeof document !== 'undefined' && document !== null) {
					const target = document.body || document.documentElement;
					if (target !== null && target !== undefined) {
						observer = new MutationObserver(() => { reconcile(); });
						observer.observe(target, {
							childList: true,
							subtree: true,
							attributes: true,
							attributeFilter: ['aria-expanded', 'aria-hidden', 'role', 'aria-modal', 'class', 'style']
						});
						observed = true;
					}
				}
			} catch (error) {
				observer = null;
				observed = false;
			}
			if (!observed) watchTimer = setTimeout(watchTick, OVERLAY_TICK_MS);
		};

		if (plan.mode === MODE_SIDEBAR_MORE) {
			sidebarMoreGuard = createSidebarDrawerAnchorInertGuard(() => {
				if (typeof document === 'undefined' || document === null) return null;
				let list = [];
				try { list = document.querySelectorAll(SIDEBAR_MORE_TRIGGER_SELECTOR); } catch (error) { return null; }
				return list.length === 1 ? list[0] : null;
			});
			sidebarMoreGuard.sync();
		}
		const start = () => {
			tickTimer = -1;
			if (stopped || sidebarMore.closeRequested === true) return;
			if (sidebarMoreGuard !== null) sidebarMoreGuard.sync();
			// 会话绑定 / 打开 guide 页签 / 定位真实面板只发生在**点击之前**：点开之后
			// 即使面板被 React 重渲染替换，也不再用面板几何反过来阻断菜单识别。
			if (plan.sessionGate === true && clicked !== true) {
				// 右侧「更多」按当前会话定位：没有非空注入会话就 fail closed，
				// 不点菜单、不退回"任意会话"。
				if (sidebarMore.sessionId.length === 0) {
					setError('missing-session');
					return;
				}
				if (!sessionOpened) sessionOpened = openSessionOnce(sidebarMore.sessionId);
				// 只等这条会话自己的 dock actions：别的会话已就位也不算数。
				if (dockActions(ctx, sidebarMore.sessionId) === undefined) {
					if (attemptsLeft <= 0) {
						setError('session-not-ready');
						return;
					}
					attemptsLeft -= 1;
					tickTimer = setTimeout(start, OVERLAY_TICK_MS);
					return;
				}
				if (!dockOpened) {
					// 复用既有右坞工具，显式传入本次捕获的会话，不读全局 dock.sessionId。
					dockOpened = openDockTab(ctx, RIGHT_GUIDE_DOCK_KIND, sidebarMore.sessionId);
					if (!dockOpened) {
						setError('tab-open-failed');
						return;
					}
				}
				// Better Sidebar 0.33.0 用真实插件替换了 stock GuideBody：pack 标记的右侧
				// 触发可能根本不存在。只在**精确会话的可见已展开真实面板**里找触发点 ——
				// 先认 pack 标记的 stock 按钮，再退回插件自绘的 `[data-guide-more]`。
				// 面板未上屏/不可见（no-tab）⇒ 不点、不标记，有界等待后安全报错。
				const panelNode = rightGuidePanelNode(sidebarMore.sessionId);
				if (panelNode === null) {
					if (attemptsLeft <= 0) {
						setError(plan.mode + '-panel-missing');
						return;
					}
					attemptsLeft -= 1;
					tickTimer = setTimeout(start, OVERLAY_TICK_MS);
					return;
				}
				if (trigger === null) trigger = sidebarMoreTriggerNode(plan.triggerSelector, panelNode);
				if (trigger === null) {
					const replacement = sidebarMoreTriggerNode(RIGHT_GUIDE_REPLACEMENT_TRIGGER_SELECTOR, panelNode);
					if (replacement !== null) {
						trigger = replacement;
						replacementTrigger = true;
					}
				}
			} else if (trigger === null) {
				trigger = sidebarMoreTriggerNode(plan.triggerSelector);
			}
			if (trigger !== null && sidebarMoreGuard !== null) sidebarMoreGuard.sync();
			if (trigger !== null && clicked !== true) {
				clicked = true;
				let expanded = false;
				try {
					expanded = typeof trigger.getAttribute === 'function'
						&& trigger.getAttribute('aria-expanded') === 'true';
				} catch (error) { expanded = false; }
				// 已经打开时不再点（否则反而把真菜单关掉）；否则只点这一次真实 toggle。
				if (!expanded) {
					// 替换触发点的菜单不在 pack 标记里：点之前在同一同步窗口抓 body 直挂
					// portal 基线，之后只认基线之外新出现的唯一菜单（既有/无关菜单永不标记）。
					if (replacementTrigger === true && replacementBaseline === null) {
						replacementBaseline = bodyMenuPortalSet();
					}
					try {
						trigger.click();
					} catch (error) {
						setError(plan.mode + '-trigger-failed');
						return;
					}
				} else if (replacementTrigger === true && replacementBaseline === null) {
					// 触发点本来就展开：菜单在点击之前就已经在屏，不存在可追溯的关联
					// （每次请求浏览器都是新的），不能把既有菜单当成这次的新鲜菜单 ⇒ 安全失败。
					setError(plan.mode + '-replacement-already-open');
					return;
				}
			}
			if (reconcile()) {
				startWatch();
				return;
			}
			if (attemptsLeft <= 0) {
				setError(trigger === null ? plan.mode + '-trigger-missing' : plan.mode + '-menu-timeout');
				return;
			}
			attemptsLeft -= 1;
			tickTimer = setTimeout(start, OVERLAY_TICK_MS);
		};

		start();
		if (sidebarMore.seenOpen === true) startWatch();

		return () => {
			stopped = true;
			stopTick();
			stopWatchTimer();
			stopGrace();
			stopObserver();
			if (sidebarMoreGuard !== null) {
				sidebarMoreGuard.dispose();
				sidebarMoreGuard = null;
			}
			// 卸载时一定摘掉本页加过的菜单类（如果菜单元素还在文档里），再清引用。
			clearTaggedMenu();
			replacementTrigger = false;
			replacementBaseline = null;
			if (refreshSidebarMore === reconcile) refreshSidebarMore = null;
			if (globalThis[SIDEBAR_ACTION_GLOBAL] === sidebarActionHook) delete globalThis[SIDEBAR_ACTION_GLOBAL];
			if (globalThis[SURFACE_GLOBAL] === bridge) delete globalThis[SURFACE_GLOBAL];
			if (root !== null) root.removeAttribute(MODE_ATTR);
			sidebarMore.mode = MODE_SIDEBAR_MORE;
			sidebarMore.sessionId = '';
			sidebarMore.seenOpen = false;
			sidebarMore.ready = false;
			sidebarMore.menuOpen = false;
			sidebarMore.action = '';
			sidebarMore.prompt = '';
			sidebarMore.accepted = false;
			sidebarMore.closeRequested = false;
			sidebarMore.overlayVisible = false;
			sidebarMore.overlayInteractive = false;
			sidebarMore.error = '';
			removeStyles();
		};
	}, PKG + ': native ' + plan.entryName + ' entry');
}

/** 第八轮：左侧（侧栏）「更多」。会话允许为空，不绑定右坞页签。 */
function applySidebarMoreMode(ctx) {
	applyMoreMenuMode(ctx, {
		mode: MODE_SIDEBAR_MORE,
		triggerSelector: SIDEBAR_MORE_TRIGGER_SELECTOR,
		sessionGate: false,
		entryName: 'sidebar-more'
	});
}

/**
 * 第九轮：右侧 GuideMoreMenu。复用同一套 `sidebarMore` 生命周期 / 快照 / 动作校验，
 * 只在点开菜单之前多一段会话绑定：非空注入会话 ⇒ `openSessionOnce` ⇒ 有界等待
 * 同一会话的 `dockActions` ⇒ `openDockTab(ctx, 'guide', 会话)`。
 *
 * Better Sidebar 0.33.0 用真实插件替换 stock GuideBody 后没有 pack 标记的触发，
 * 所以在同一真实面板里回落 `[data-guide-more="true"][aria-haspopup="menu"]`，并用
 * body 直挂 `[data-menu-material]` 基线 + 唯一新鲜 `role=menu` 识别它自己的菜单。
 */
function applyRightGuideMoreMode(ctx) {
	applyMoreMenuMode(ctx, {
		mode: MODE_RIGHT_GUIDE_MORE,
		triggerSelector: RIGHT_GUIDE_MORE_TRIGGER_SELECTOR,
		sessionGate: true,
		entryName: 'right-guide-more'
	});
}

/**
 * 只投影真实注册的插件会话视图：id/label 都是非空字符串、id 不重复、
 * 且不是内置聊天。没有包名白名单——trajectory、stats 以及后续任何真实注册的
 * 视图都按上游给的 label 原样放行。
 */
function projectConversationViews(tabs) {
	const rows = [];
	const seen = new Set();
	if (!Array.isArray(tabs)) return rows;
	for (const tab of tabs) {
		if (!isRecord(tab)) continue;
		const id = typeof tab.id === 'string' ? tab.id : '';
		const label = typeof tab.label === 'string' ? tab.label : '';
		if (id.length === 0 || label.length === 0) continue;
		if (BUILTIN_CHAT_VIEW_IDS.has(id) || seen.has(id)) continue;
		seen.add(id);
		rows.push({ id, label });
	}
	return rows;
}

/** 两版投影的 id/label 是否完全一致（避免每帧 React 重渲染都触发通知）。 */
function sameConversationCatalog(a, b) {
	if (a.length !== b.length) return false;
	for (let index = 0; index < a.length; index += 1) {
		if (a[index].id !== b[index].id || a[index].label !== b[index].label) return false;
	}
	return true;
}

/**
 * 独立确认“这个 id 的真实视图正文真的在屏”：只认 pack 写的
 * `data-dshm-conversation-view=<id>`，再排除 aria-hidden / display:none /
 * visibility:hidden / 零尺寸的隐藏副本。React 上报名与 DOM 事实现读互证。
 */
function conversationViewNode(id) {
	if (typeof document === 'undefined' || document === null || id.length === 0) return null;
	let escaped = id;
	try {
		if (typeof CSS !== 'undefined' && CSS !== null && typeof CSS.escape === 'function') {
			escaped = CSS.escape(id);
		}
	} catch (error) { /* 没有 CSS.escape 就用原串：视图 id 是安全字符集 */ }
	let list = null;
	try {
		list = document.querySelectorAll('[' + CONVERSATION_VIEW_ATTR + '="' + escaped + '"]');
	} catch (error) { return null; }
	if (list === null) return null;
	for (const node of list) {
		let hidden = false;
		try { hidden = node.getAttribute('aria-hidden') === 'true'; } catch (error) { hidden = false; }
		if (hidden) continue;
		try {
			const view = typeof window !== 'undefined' && window !== null ? window : globalThis;
			const style = view !== null && view !== undefined && typeof view.getComputedStyle === 'function'
				? view.getComputedStyle(node) : null;
			if (style !== null && style !== undefined) {
				if (style.display === 'none' || style.visibility === 'hidden') continue;
			}
		} catch (error) { /* 没有计算样式：退到尺寸判定 */ }
		try {
			if (typeof node.getBoundingClientRect === 'function') {
				const rect = node.getBoundingClientRect();
				if (rect.width <= 0 && rect.height <= 0) continue;
			}
		} catch (error) { /* 没有几何信息：属性 + aria 已足够区分 */ }
		return node;
	}
	return null;
}

/** 给已确认可见的视图正文打上本插件独占类（幂等）；返回是否成功。 */
function tagConversationView(node) {
	try {
		if (node === null || node === undefined) return false;
		if (node.classList === undefined || node.classList === null) return false;
		if (typeof node.classList.add !== 'function') return false;
		if (typeof node.classList.contains !== 'function' || node.classList.contains(CONVERSATION_VIEW_ACTIVE_CLASS) !== true) {
			node.classList.add(CONVERSATION_VIEW_ACTIVE_CLASS);
		}
		return true;
	} catch (error) { return false; }
}

/** 摘掉本插件独占类（只动自己打的标记）。 */
function untagConversationView(node) {
	try {
		if (node === null || node === undefined) return;
		if (node.classList === undefined || node.classList === null) return;
		if (typeof node.classList.remove === 'function') node.classList.remove(CONVERSATION_VIEW_ACTIVE_CLASS);
	} catch (error) { /* 节点已销毁：类随之消失，无需补救 */ }
}

/** 清掉当前登记的正文档位标记。 */
function clearTaggedConversationView() {
	const node = conversationViews.tagged;
	conversationViews.tagged = null;
	if (node !== null) untagConversationView(node);
}

/**
 * 把 hook 送来的 React 事实登记进来（**只接受精确注入会话**）。
 *
 * 约束：
 *   · `sessionId` 必须与 `__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__` 完全相等且非空；
 *     不相等/为空一律 no-op，避免同一页面里别的会话把当前投影顶掉。
 *   · 只收 id/label 都好的真实注册视图；内置聊天按 id 排除（原生会话页仍有聊天）。
 *   · `activeId` 若在同一批投影里就沿用；否则经 stock `selectView` 选中第一条投影。
 *   · 返回值是 **scoped cleanup**：只允许当前这次登记清账，旧 effect 的清理
 *     （React 换代 / StrictMode 重放）不会误删新事实。
 */
function registerConversationViews(sessionId, tabs, activeId, selectView) {
	const noop = () => {};
	if (activeMode !== MODE_CONVERSATION_VIEWS) return noop;
	if (conversationViews.sessionId.length === 0) return noop;
	if (typeof sessionId !== 'string' || sessionId !== conversationViews.sessionId) return noop;

	const rows = projectConversationViews(tabs);
	const selectable = typeof selectView === 'function';
	const nextActive = typeof activeId === 'string' ? activeId : '';
	const wasRegistered = conversationViews.registered === true;
	const prevSelectable = conversationViews.selectable;
	const prevSelected = conversationViews.selected;
	const prevTabs = conversationViews.tabs;
	const prevError = conversationViews.error;

	// 身份 = 这次登记的事实对象本身（唯一对象引用）。不用可回绕/可复用的数字
	// token：一次有效清理之后重新登记，不会与延迟到达的旧清理撞号。
	const facts = {
		sessionId,
		tabs: rows,
		activeId: nextActive,
		selectView: selectable ? selectView : null
	};
	conversationViews.registered = true;
	conversationViews.selectable = selectable;
	conversationViews.tabs = rows;
	conversationViews.facts = facts;
	conversationViews.selected = rows.some((row) => row.id === nextActive) ? nextActive : '';
	if (conversationViews.error === 'conversation-views-not-ready'
		|| conversationViews.error === 'conversation-view-not-visible'
		|| conversationViews.error === 'conversation-view-select-failed') {
		conversationViews.error = '';
	}

	// activeId 是内置聊天（或空）时不能拿它当投影值；原生要的是插件视图，
	// 所以经同一个 stock 回调选中第一条真实注册视图（绝不点 DOM / 改 URL）。
	if (conversationViews.selected.length === 0 && rows.length > 0 && selectable) {
		const first = rows[0].id;
		conversationViews.selected = first;
		try {
			selectView(first);
		} catch (error) {
			// 回调期间可能已经重登记：只回滚仍属于这次登记的状态。
			if (conversationViews.facts === facts) {
				conversationViews.selected = '';
				conversationViews.error = 'conversation-view-select-failed';
			}
		}
	}

	// 只有仍持有事实对象的这次登记才推导一致性字段：回调里若已重登记，
	// 新登记自己已经通知过，旧登记不再覆盖它。
	if (conversationViews.facts === facts) {
		// selected 就是 ready / 正文标记 / 根属性的所有者：真实插件登记被撤掉
		// 或活动视图被换掉时，旧正文不能继续冒充“已就绪”，由 settle/snapshot
		// 用 DOM 重新确认新 id。
		if (conversationViews.selected !== prevSelected) {
			conversationViews.ready = false;
			clearTaggedConversationView();
			clearSurfacePanelAttr();
		}
		if (conversationViews.selected.length === 0) {
			conversationViews.ready = false;
			clearTaggedConversationView();
			clearSurfacePanelAttr();
			if (conversationViews.error !== 'conversation-view-select-failed') {
				conversationViews.error = rows.length === 0
					? 'conversation-views-empty'
					: selectable !== true
						? 'conversation-view-select-unavailable'
						: 'conversation-view-unselected';
			}
		}

		if (wasRegistered !== true
			|| prevSelectable !== selectable
			|| prevSelected !== conversationViews.selected
			|| prevError !== conversationViews.error
			|| !sameConversationCatalog(prevTabs, rows)) {
			notify();
		}
		if (typeof scheduleConversationViewsSettle === 'function') scheduleConversationViewsSettle();
	}

	return () => {
		if (conversationViews.facts !== facts) return;
		conversationViews.facts = null;
		conversationViews.registered = false;
		conversationViews.selectable = false;
		conversationViews.tabs = [];
		conversationViews.selected = '';
		conversationViews.ready = false;
		conversationViews.error = conversationViews.sessionId.length === 0 ? 'missing-session' : 'conversation-views-not-ready';
		clearTaggedConversationView();
		clearSurfacePanelAttr();
		notify();
	};
}

/**
 * 对齐一次投影与真实 DOM：只给 `selected` 的精确正文档位打类、只在该 id 仍存在
 * 时 armed 根属性。返回是否有快照可见字段变化。
 */
function refreshConversationViews(settleFailed) {
	let changed = false;
	const node = conversationViews.selected.length > 0 ? conversationViewNode(conversationViews.selected) : null;

	if (node !== null) {
		if (conversationViews.tagged !== node) {
			clearTaggedConversationView();
			conversationViews.tagged = node;
			tagConversationView(node);
			changed = true;
		} else {
			// React 换 className 时类可能被抹掉；快照现读时补回来，不依赖观察器。
			tagConversationView(node);
		}
		setSurfacePanelAttr(conversationViews.selected);
	} else {
		clearTaggedConversationView();
		// 根属性只在本插件真正确认到可见正文时 armed；空态 / 换面中撤掉，
		// 让页面回到原版（原生外壳的重新挂载 / 返回不受影响）。
		clearSurfacePanelAttr();
	}

	const ready = conversationViews.registered === true && node !== null;
	if (conversationViews.ready !== ready) {
		conversationViews.ready = ready;
		changed = true;
	}

	let next = '';
	if (conversationViews.sessionId.length === 0) next = 'missing-session';
	else if (conversationViews.registered !== true) {
		if (conversationViews.error === 'conversation-views-not-ready') next = conversationViews.error;
	} else if (conversationViews.tabs.length === 0) next = 'conversation-views-empty';
	else if (conversationViews.selectable !== true) next = 'conversation-view-select-unavailable';
	else if (conversationViews.error === 'conversation-view-select-failed') next = conversationViews.error;
	else if (conversationViews.selected.length === 0) next = 'conversation-view-unselected';
	else if (node === null && settleFailed === true) next = 'conversation-view-not-visible';

	if (conversationViews.error !== next) {
		conversationViews.error = next;
		changed = true;
	}
	return changed;
}

/** 真实会话正文根的稳定锚点（stock ConversationContent 自己写入）。 */
const CONVERSATION_CONTENT_SELECTOR = '[data-conversation-content]';
const CONVERSATION_CONTENT_SESSION_ATTR = 'data-conversation-session';

/**
 * 正文根自身或其祖先是否被 display:none / hidden / aria-hidden 隐藏。
 *
 * 祖先一直查到 body / #root / documentElement 之前停下：本插件与原生宿主
 * 会自行隐藏 body / #root（如 assistant-actions 的 visibility:hidden、
 * hero-options 的 #root 收起），那不代表会话未绑定；只按真实显示态排除
 * 被折叠标签 / 隐藏容器收起的根。不判 computed visibility（同上）。
 * @param node - 候选正文根。
 * @returns 是否被自身或非宿主边界祖先隐藏。
 */
function conversationContentNodeHidden(node) {
	if (node === null || node === undefined || typeof node.getAttribute !== 'function') return true;
	const doc = typeof document !== 'undefined' && document !== null ? document : null;
	const body = doc !== null ? doc.body : null;
	const docEl = doc !== null ? doc.documentElement : null;
	let current = node;
	let steps = 0;
	while (current !== null && current !== undefined && steps < 512) {
		steps += 1;
		if (current !== node) {
			if ((body !== null && body !== undefined && current === body) ||
				(docEl !== null && docEl !== undefined && current === docEl)) break;
			let id = '';
			try { id = typeof current.id === 'string' ? current.id : ''; } catch (error) { id = ''; }
			if (id === 'root') break;
		}
		let ariaHidden = false;
		try { ariaHidden = typeof current.getAttribute === 'function' && current.getAttribute('aria-hidden') === 'true'; } catch (error) { ariaHidden = false; }
		if (ariaHidden) return true;
		let hiddenAttr = false;
		try {
			hiddenAttr = typeof current.hasAttribute === 'function'
				? current.hasAttribute('hidden')
				: (typeof current.getAttribute === 'function' && current.getAttribute('hidden') !== null);
		} catch (error) { hiddenAttr = false; }
		if (hiddenAttr) return true;
		let display = '';
		try {
			const view = typeof window !== 'undefined' && window !== null ? window : globalThis;
			const style = view !== null && view !== undefined && typeof view.getComputedStyle === 'function'
				? view.getComputedStyle(current) : null;
			if (style !== null && style !== undefined && typeof style.display === 'string') display = style.display;
		} catch (error) { display = ''; }
		if (display.length === 0) {
			try { display = current.style && typeof current.style.display === 'string' ? current.style.display : ''; } catch (error) { display = ''; }
		}
		if (display === 'none') return true;
		let parent = null;
		try { parent = current.parentElement !== undefined ? current.parentElement : null; } catch (error) { parent = null; }
		if (parent === null || parent === undefined) break;
		current = parent;
	}
	return false;
}

/**
 * 节点自身或其祖先是否为原版 ChatGroupSeat 的过程子层（data-step-process-content）。
 * 原版 ChatGroupSeat.tsx:206 的 process 展开体同时带 data-chat-flow=""，
 * 但它不是 ChatView.tsx:250 的消息列，不能计入消息列唯一性。
 */
function conversationNodeInProcessContent(node) {
	if (node === null || node === undefined) return false;
	let current = node;
	let steps = 0;
	while (current !== null && current !== undefined && steps < 256) {
		steps += 1;
		let marked = false;
		try {
			marked = typeof current.hasAttribute === 'function'
				? current.hasAttribute('data-step-process-content')
				: (typeof current.getAttribute === 'function' && current.getAttribute('data-step-process-content') !== null);
		} catch (error) { marked = false; }
		if (marked) return true;
		let parent = null;
		try { parent = current.parentElement !== undefined ? current.parentElement : null; } catch (error) { parent = null; }
		current = parent;
	}
	return false;
}

/** 节点是否归属于给定正文根（按 closest 排除嵌套子会话根里的节点）。 */
function conversationNodeOwnedByRoot(node, root) {
	if (node === null || node === undefined || root === null || root === undefined) return false;
	if (typeof node.closest !== 'function') return false;
	let owner = null;
	try { owner = node.closest(CONVERSATION_CONTENT_SELECTOR); } catch (error) { owner = null; }
	return owner === root;
}

/** 在已绑定正文根子树内查询并排除嵌套 [data-conversation-content] 子会话里的节点。 */
function queryConversationRoot(root, selector) {
	const out = [];
	if (root === null || root === undefined || typeof root.querySelectorAll !== 'function') return out;
	let list = null;
	try { list = root.querySelectorAll(selector); } catch (error) { return out; }
	if (list === null || list === undefined) return out;
	// 消息列查询额外排除过程子层：原版 ChatGroupSeat.tsx:206 的 process 内容层也带
	// data-chat-flow=""，只有 ChatView 的真实消息列才计入唯一性。
	const isChatFlowColumnQuery = selector === '[data-chat-flow]';
	for (const node of list) {
		if (!conversationNodeOwnedByRoot(node, root)) continue;
		if (isChatFlowColumnQuery && conversationNodeInProcessContent(node)) continue;
		out.push(node);
	}
	return out;
}

/**
 * 当前真正绑定的会话正文根：只认 stock ConversationContent 自己写在
 * `[data-conversation-content]` 上的 `data-conversation-session=<sessionId>`。
 *
 * 注入值本身、openSessionOnce 成功、甚至孤立的 hook 登记都不能证明当前页面
 * 真的是这条会话；只让**归属逐字等于目标**且自身 / 非宿主边界祖先未被
 * display:none / hidden / aria-hidden 隐藏的根参与判定。其它会话的可见嵌入根
 * （右侧栏子智能体 / Forge 评审等）不算冲突；目标会话 0 个或重复多个根一律
 * 拒绝。空 / 错 / 未绑定 / 切换后旧根消失都会在下一拍现读时立即返回 null，
 * 原位通道只复用由结构变更立即失效的候选列表，不缓存绑定结论。
 * @param sessionId - 待核对的目标会话 id。
 * @returns 命中的唯一目标正文根；未绑定 / 重复返回 null。
 */
function boundConversationSessionRoot(sessionId, laneIndex) {
	if (typeof sessionId !== 'string' || sessionId.length === 0) return null;
	if (typeof document === 'undefined' || document === null) return null;
	let list = null;
	try { list = laneIndex ? laneIndex.roots() : document.querySelectorAll(CONVERSATION_CONTENT_SELECTOR); } catch (error) { return null; }
	if (list === null) return null;
	const roots = [];
	for (const node of list) {
		if (node === null || node === undefined || typeof node.getAttribute !== 'function') continue;
		let owner = null;
		try { owner = node.getAttribute(CONVERSATION_CONTENT_SESSION_ATTR); } catch (error) { owner = null; }
		if (typeof owner !== 'string' || owner.length === 0 || owner !== sessionId) continue;
		if (conversationContentNodeHidden(node)) continue;
		roots.push(node);
	}
	if (roots.length !== 1) return null;
	return roots[0];
}

/** 本模式对原生暴露的快照：沿用统一字段，另带 sessionId / viewId 便于原生核对。 */
function conversationViewsSnapshot() {
	// 原生轮询即视为一次现读：视图正文被换掉/隐藏时 ready 会立刻转 false。
	if (conversationViews.registered === true) refreshConversationViews(false);
	// 正文槽注册再次现读：factory 没有变更订阅，晚注册只能靠轮询收敛。
	if (typeof conversationViews.readChatBodySlots === 'function') {
		conversationViews.chatBodySlots = conversationViews.readChatBodySlots();
	}
	// 正文子槽注册信号随**真实绑定**的精确会话隔离：注入值非空 / openSessionOnce 成功
	// 都不算绑定，只有当前文档里唯一且归属逐字相等的会话正文根才放行；空、错、未绑定、
	// 切换、销毁时现读失败立即撤回整份清单（不依赖非 chat 视图登记或 trajectory 选中）。
	const sessionBound = boundConversationSessionRoot(conversationViews.sessionId) !== null;
	const chatBodySlotNames = sessionBound && Array.isArray(conversationViews.chatBodySlots)
		? conversationViews.chatBodySlots : [];
	return {
		mode: MODE_CONVERSATION_VIEWS,
		ready: conversationViews.ready,
		sections: conversationViews.tabs.map((row) => ({ id: row.id, label: row.label })),
		selected: conversationViews.selected,
		closeRequested: false,
		sessionId: conversationViews.sessionId,
		viewId: conversationViews.selected,
		// 原生入口信号：只有第三方真实注册的正文槽才点亮 assistant-render 入口。
		chatBodySlotCount: chatBodySlotNames.length,
		chatBodySlotNames,
		error: conversationViews.error
	};
}

/**
 * 原生选中一个视图：只接受当前投影里的 id，且只调用**最近一次登记**的 stock
 * `selectView`。先乐观投影 selected，notify 之后再把**同一个 id** 对到最新的
 * facts/tabs 与会话上（插件可能在这一刻消失或重登记），才真正调用；随后由有界
 * 复查用 `data-dshm-conversation-view` 独立确认。回调抛错则回退，不猜 DOM、
 * 不合成点击、不换 id / 会话。
 */
function selectConversationView(id) {
	const target = typeof id === 'string' ? id : '';
	if (target.length === 0) return false;
	if (conversationViews.registered !== true) return false;
	if (!conversationViews.tabs.some((row) => row.id === target)) return false;
	const facts = conversationViews.facts;
	if (facts === null
		|| facts.sessionId !== conversationViews.sessionId
		|| typeof facts.selectView !== 'function'
		|| !Array.isArray(facts.tabs)
		|| !facts.tabs.some((row) => row.id === target)) return false;

	if (conversationViews.selected === target) {
		if (typeof scheduleConversationViewsSettle === 'function') scheduleConversationViewsSettle();
		return true;
	}

	conversationViews.selected = target;
	if (conversationViews.error === 'conversation-view-not-visible' || conversationViews.error === 'conversation-view-unselected') {
		conversationViews.error = '';
	}
	notify();

	// notify 有可能同步触发 React 换代 / 插件撤销：真正调用前再取一次最近登记
	// 的事实，并把这个**同一个** id 重新对到最新 facts/tabs 与会话上；
	// 不换成别的 id、不换会话，也不在旧闭包上切视图。
	const live = conversationViews.facts;
	const liveOwns = conversationViews.registered === true
		&& live !== null
		&& live.sessionId === conversationViews.sessionId
		&& Array.isArray(live.tabs)
		&& live.tabs.some((row) => row.id === target)
		&& typeof live.selectView === 'function'
		&& conversationViews.selected === target;
	if (liveOwns !== true) {
		// 只在乐观投影仍属于这次调用时回滚；新登记已经选了别的 id 就原样保留。
		if (conversationViews.selected === target) {
			conversationViews.selected = '';
			conversationViews.error = 'conversation-view-select-unavailable';
			notify();
		}
		return false;
	}

	try {
		live.selectView(target);
	} catch (error) {
		// 回调里若已重登记，旧登记不得回滚新登记的状态。
		if (conversationViews.facts === live) {
			conversationViews.selected = '';
			conversationViews.error = 'conversation-view-select-failed';
			clearTaggedConversationView();
			clearSurfacePanelAttr();
			notify();
		}
		return false;
	}

	if (typeof scheduleConversationViewsSettle === 'function') scheduleConversationViewsSettle();
	return true;
}

/**
 * 第十轮：原生会话视图页。
 *
 * 顺序：
 *   1. 读精确注入会话；为空报 `missing-session`，页面保持原样（原生外壳的
 *      重新挂载 / 返回仍然可用），不猜活动会话。
 *   2. `openSessionOnce` 有界重试同一条会话，直到 pack 编译钩子把真实 React
 *      事实送进来；超时报 `conversation-views-not-ready`。
 *   3. 只用 hook 的真实注册视图投影 sections；内置聊天排除，其它（trajectory /
 *      stats / 第三方）按上游 label 全放行。
 *   4. 选中只走 stock `selectView`；`ready` 另由 DOM 上的
 *      `data-dshm-conversation-view=<selected>` 独立确认。
 *   5. 确认可见后才给该正文打独占类并 armed 根属性，CSS 只放行这一块；
 *      没有选中/没有可见正文时一条布局规则都不生效（空态保持原版页面）。
 */
function applyConversationViewsMode(ctx) {
	activeMode = MODE_CONVERSATION_VIEWS;
	conversationViews.sessionId = readSessionId();
	conversationViews.registered = false;
	conversationViews.selectable = false;
	conversationViews.tabs = [];
	conversationViews.selected = '';
	conversationViews.ready = false;
	conversationViews.error = conversationViews.sessionId.length === 0 ? 'missing-session' : '';
	conversationViews.facts = null;
	conversationViews.tagged = null;
	conversationViews.chatBodySlots = [];
	conversationViews.readChatBodySlots = null;

	installStyles();
	const bridge = {
		snapshot: conversationViewsSnapshot,
		select: selectConversationView
	};

	ctx.effect(() => {
		const root = typeof document !== 'undefined' && document !== null ? document.documentElement : null;
		try {
			if (root !== null && root !== undefined && typeof root.setAttribute === 'function') {
				root.setAttribute(MODE_ATTR, MODE_CONVERSATION_VIEWS);
			}
		} catch (error) { /* 没有文档根：功能降级为 no-op */ }
		globalThis[SURFACE_GLOBAL] = bridge;
		globalThis[CONVERSATION_VIEWS_GLOBAL] = registerConversationViews;

		// 正文槽第三方注册信号：这是原生「原版助手渲染」入口的驱动事实。首帧现读台账，
		// 之后随槽位 / factory 生命周期订阅刷新；官方随包注册不计，读数缺失即空。
		const refreshChatBodySlots = () => { conversationViews.chatBodySlots = readRegisteredChatBodySlots(ctx); };
		refreshChatBodySlots();
		conversationViews.readChatBodySlots = () => readRegisteredChatBodySlots(ctx);
		const subscribeSlots = (names, handler) => names.map((name) => {
			try {
				if (typeof ctx.slots.subscribe !== 'function') return () => {};
				const off = ctx.slots.subscribe(name, handler);
				return typeof off === 'function' ? off : () => {};
			} catch (error) { return () => {}; }
		});
		const offChatBodySubs = subscribeSlots(ASSISTANT_RENDER_CHAT_BODY_SLOTS, refreshChatBodySlots);
		// Factory 槽没有独立的变更订阅（registry 只对槽位 key 发通知）；首帧读数已覆盖
		// 启动期注册，后续随任一正文槽变更 / 页面重新挂载再刷新，避免伪造 `factory:` 槽记录。
		const offFactorySubs = [];

		let tickTimer = -1;
		let settleTimer = -1;
		let settleLeft = 0;
		let attemptsLeft = Math.ceil(BIND_TIMEOUT_MS / OVERLAY_TICK_MS);
		let opened = false;
		let stopped = false;

		const stopTick = () => {
			if (tickTimer === -1) return;
			clearTimeout(tickTimer);
			tickTimer = -1;
		};

		const stopSettle = () => {
			settleLeft = 0;
			if (settleTimer === -1) return;
			clearTimeout(settleTimer);
			settleTimer = -1;
		};

		const setError = (code) => {
			if (conversationViews.error === code) return;
			conversationViews.error = code;
			notify();
		};

		// 有界复查：只等真实正文上屏/换面，超时后如实报 not-visible，不无限轮询。
		const settle = () => {
			stopSettle();
			settleLeft = SETTLE_BUDGET;
			const step = () => {
				settleTimer = -1;
				if (stopped === true) return;
				if (conversationViews.registered !== true) return;
				const failed = settleLeft <= 0;
				if (refreshConversationViews(failed)) notify();
				if (conversationViews.ready === true || failed) {
					settleLeft = 0;
					return;
				}
				settleLeft -= 1;
				settleTimer = setTimeout(step, SETTLE_INTERVAL_MS);
			};
			settleTimer = setTimeout(step, SETTLE_INTERVAL_MS);
		};
		scheduleConversationViewsSettle = settle;

		const tick = () => {
			tickTimer = -1;
			if (stopped === true) return;
			if (conversationViews.registered === true) return;
			if (conversationViews.sessionId.length === 0) {
				setError('missing-session');
				return;
			}
			if (opened !== true) opened = openSessionOnce(conversationViews.sessionId) === true;
			if (attemptsLeft <= 0) {
				setError('conversation-views-not-ready');
				return;
			}
			attemptsLeft -= 1;
			tickTimer = setTimeout(tick, OVERLAY_TICK_MS);
		};
		tick();

		return () => {
			stopped = true;
			stopTick();
			stopSettle();
			for (const off of offChatBodySubs) { try { off(); } catch (error) { /* 退订缺失 */ } }
			for (const off of offFactorySubs) { try { off(); } catch (error) { /* 退订缺失 */ } }
			if (scheduleConversationViewsSettle === settle) scheduleConversationViewsSettle = null;
			if (globalThis[CONVERSATION_VIEWS_GLOBAL] === registerConversationViews) delete globalThis[CONVERSATION_VIEWS_GLOBAL];
			if (globalThis[SURFACE_GLOBAL] === bridge) delete globalThis[SURFACE_GLOBAL];
			try {
				if (root !== null && root !== undefined && typeof root.removeAttribute === 'function') {
					root.removeAttribute(MODE_ATTR);
				}
			} catch (error) { /* 文档根已换：nothing to undo */ }
			clearTaggedConversationView();
			clearSurfacePanelAttr();
			conversationViews.registered = false;
			conversationViews.selectable = false;
			conversationViews.tabs = [];
			conversationViews.selected = '';
			conversationViews.ready = false;
			conversationViews.error = '';
			conversationViews.facts = null;
			conversationViews.chatBodySlots = [];
			conversationViews.readChatBodySlots = null;
			removeStyles();
		};
	}, PKG + ': native conversation views entry');
}

/**
 * 浏览器伴随命令菜单（第七轮载体）：Workbench 保留原生会话与草稿，只在
 * 这次页面被原生主动加载时投影一次菜单；没有全局轮询。
 *
 * 顺序：
 *   1. 精确绑定 `__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__` 的会话 scope
 *      （既有 `__DSHM_OPEN_WORKSPACE_SESSION__` 只调一次）；拿不到就按节拍
 *      有界重试，不换成活动会话。
 *   2. `sessionOf(actx)` 取原版命令控制器、`popupFor(actx)` 取同一会话的
 *      popupSelect 控制器；订阅两个快照 store，之后不再轮询。
 *   3. 用 `toggleSource('command', hit)` 开候选；ready 前如实报 loading，
 *      空表报 `menu-empty`，加载超时报 `menu-load-timeout`。
 *   4. `select(id)` 只接受当前投影里的授权行：候选交 `pick(source,index)`，
 *      选项交 `popup.select(filteredIndex)`，确认门交 acknowledge / cancel /
 *      confirm。原版结果未落定（submitting）时保持打开。
 */
function applyCommandMenuMode(ctx) {
	activeMode = MODE_COMMAND_MENU;
	releaseCommandMenuIconState();
	commandMenu.sessionId = readSessionId();
	commandMenu.opened = false;
	commandMenu.picked = false;
	commandMenu.ready = false;
	commandMenu.menuOpen = false;
	commandMenu.stage = '';
	commandMenu.selecting = false;
	commandMenu.selected = '';
	commandMenu.closeRequested = false;
	commandMenu.items = [];
	commandMenu.error = '';
	commandMenu.confirmTitle = '';
	commandMenu.confirmDescription = '';
	commandMenu.effectUntil = 0;
	commandMenu.effectSeen = false;
	commandMenu.hadPopup = false;
	commandMenu.attachmentRequested = false;
	commandMenu.overlayVisible = false;
	commandMenu.overlayInteractive = false;
	activeCommandController = null;
	activeCommandPopup = null;
	activeCommandDraftScope = null;
	commandDraftArmed = false;
	commandDraftRowName = '';
	commandMenu.commandDraftKind = '';
	commandMenu.commandDraftText = '';
	commandMenu.commandDraftContinue = false;
	commandMenu.pendingConsumeName = '';
	filePickArmed = false;

	installStyles();
	const bridge = makeCommandMenuBridge();

	ctx.effect(() => {
		const menuOwner = {};
		activeCommandMenuOwner = menuOwner;
		const root = typeof document !== 'undefined' && document !== null ? document.documentElement : null;
		if (root !== null) root.setAttribute(MODE_ATTR, MODE_COMMAND_MENU);
		globalThis[SURFACE_GLOBAL] = bridge;

		// pack 只在原版 `/file` 贡献的 `input.click()` 之前调用这个钩子。
		// 授权窗由 selectCommandCandidate 的同步 pick 开关；命中即自清 ⇒ 一次授权
		// 只放行一次，重复调用与其它候选都返回 false（原版照常走自己的路径）。
		const filePickHook = () => {
			if (filePickArmed !== true || commandMenu.closeRequested === true) return false;
			filePickArmed = false;
			if (commandMenu.attachmentRequested !== true) {
				commandMenu.attachmentRequested = true;
				notify();
			}
			return true;
		};
		globalThis[FILE_PICK_GLOBAL] = filePickHook;

		let controller = null;
		let popup = null;
		let offMenu = () => {};
		let offPopup = () => {};
		let tickTimer = -1;
		let loadTimer = -1;
		let attemptsLeft = Math.ceil(BIND_TIMEOUT_MS / OVERLAY_TICK_MS);
		let adopted = false;
		let loadArmed = false;

		const stopTick = () => {
			if (tickTimer !== -1) { clearTimeout(tickTimer); tickTimer = -1; }
		};
		const stopLoad = () => {
			if (loadTimer !== -1) { clearTimeout(loadTimer); loadTimer = -1; }
		};
		const fail = (code) => {
			if (commandMenu.error === code) return;
			commandMenu.error = code;
			notify();
		};

		const refresh = () => { refreshCommandMenu(controller, popup); };

		// 打开过一次之后的唯一超时：候选/选项一直 loading 时给原因并结束，不再轮询。
		const armLoadTimeout = () => {
			if (loadArmed || commandMenu.closeRequested === true) return;
			loadArmed = true;
			loadTimer = setTimeout(() => {
				loadTimer = -1;
				if (commandMenu.closeRequested === true || commandMenu.selecting === true) return;
				if (commandMenu.menuOpen === true && commandMenu.ready !== true) {
					commandMenu.error = 'menu-load-timeout';
					commandMenu.closeRequested = true;
					commandMenu.menuOpen = false;
					commandMenu.stage = '';
					commandMenu.items = [];
					stopTick();
					notify();
				}
			}, BIND_TIMEOUT_MS);
		};

		const bind = () => {
			const actx = commandScopeOf(ctx, commandMenu.sessionId);
			if (actx === null) return false;
			const next = commandControllerOf(ctx, actx);
			if (next === null) return false;
			const nextPopup = commandPopupOf(ctx, actx);
			controller = next;
			popup = nextPopup;
			activeCommandController = next;
			activeCommandPopup = nextPopup;
			activeCommandDraftScope = actx;
			try { offMenu = controller.menu.subscribe(refresh); } catch (error) { /* 没有 store */ }
			try {
				if (popup !== null) offPopup = popup.state.subscribe(refresh);
			} catch (error) { /* 同上 */ }
			refresh();
			return true;
		};

		const tick = () => {
			tickTimer = -1;
			if (commandMenu.closeRequested === true) return;
			if (commandMenu.sessionId.length === 0) {
				fail('missing-session');
				return;
			}
			if (controller === null) {
				// 采纳失败不能记成已尝试：stock 首帧可能还没接受这个 id，必须在同一
				// 有界窗口里重发；只有真正接受后才允许绑定，避免绑到一个未上屏的 scope。
				if (!adopted) {
					adopted = openSessionOnce(commandMenu.sessionId) === true;
					if (!adopted) {
						if (attemptsLeft <= 0) { fail('command-menu-unavailable'); return; }
						attemptsLeft -= 1;
						tickTimer = setTimeout(tick, OVERLAY_TICK_MS);
						return;
					}
				}
				if (!bind()) {
					if (attemptsLeft <= 0) { fail('command-menu-unavailable'); return; }
					attemptsLeft -= 1;
					tickTimer = setTimeout(tick, OVERLAY_TICK_MS);
					return;
				}
			}
			if (commandMenu.opened !== true) {
				let openedNow = false;
				try {
					controller.toggleSource(COMMAND_SOURCE, commandMenuHit());
					openedNow = controller.menu.getSnapshot().open === true;
				} catch (error) {
					fail('command-menu-unavailable');
				}
				if (openedNow) commandMenu.opened = true;
				refresh();
				if (commandMenu.opened !== true) {
					if (attemptsLeft <= 0) { fail('command-menu-unavailable'); return; }
					attemptsLeft -= 1;
					tickTimer = setTimeout(tick, OVERLAY_TICK_MS);
					return;
				}
				armLoadTimeout();
				return;
			}
			refresh();
			if (commandMenu.menuOpen === true) armLoadTimeout();
		};

		attemptsLeft = Math.ceil(BIND_TIMEOUT_MS / OVERLAY_TICK_MS);
		tick();

		return () => {
			stopTick();
			stopLoad();
			offMenu();
			offPopup();
			offMenu = () => {};
			offPopup = () => {};
			// 清理前再核对仍是本次打开且归属它的原版 popup binding；不传 focusComposer，
			// dismiss 只撤销 binding/中止加载，不触发确认、提交或误关节奏更新的新 popup。
			const ownedPopup = popup !== null ? commandPopupOwners.get(popup) : undefined;
			if (ownedPopup !== undefined && ownedPopup.owner === menuOwner) {
				commandPopupOwners.delete(popup);
				const nowState = storeSnapshot(popup.state);
				if (commandPopupBindingOf(popup) === ownedPopup.binding
					&& isRecord(nowState) && nowState.open === true && nowState.command === ownedPopup.command
					&& typeof popup.dismiss === 'function') {
					try { popup.dismiss(); } catch (error) { /* 已销毁 */ }
				}
			}
			if (activeCommandMenuOwner === menuOwner) activeCommandMenuOwner = null;
			// 钩子只活在本模式作用域里：退出即摘，别让别的页面看到残留授权入口。
			if (globalThis[FILE_PICK_GLOBAL] === filePickHook) delete globalThis[FILE_PICK_GLOBAL];
			filePickArmed = false;
			if (activeCommandController === controller) {
				activeCommandController = null;
				activeCommandDraftScope = null;
			}
			commandDraftArmed = false;
			commandDraftRowName = '';
			commandMenu.commandDraftKind = '';
			commandMenu.commandDraftText = '';
			commandMenu.commandDraftContinue = false;
			commandMenu.pendingConsumeName = '';
			if (activeCommandPopup === popup) activeCommandPopup = null;
			if (globalThis[SURFACE_GLOBAL] === bridge) delete globalThis[SURFACE_GLOBAL];
			if (root !== null) root.removeAttribute(MODE_ATTR);
			commandMenu.sessionId = '';
			commandMenu.opened = false;
			commandMenu.picked = false;
			commandMenu.ready = false;
			commandMenu.menuOpen = false;
			commandMenu.stage = '';
			commandMenu.selecting = false;
			commandMenu.selected = '';
			commandMenu.closeRequested = false;
			commandMenu.items = [];
			commandMenu.error = '';
			commandMenu.confirmTitle = '';
			commandMenu.confirmDescription = '';
			commandMenu.effectUntil = 0;
			commandMenu.effectSeen = false;
			commandMenu.hadPopup = false;
			commandMenu.attachmentRequested = false;
			commandMenu.pendingConsumeName = '';
			commandMenu.overlayVisible = false;
			commandMenu.overlayInteractive = false;
			releaseCommandMenuIconState();
			removeStyles();
		};
	}, PKG + ': native command menu entry');
}

/** Structured input-trigger projection for the native composer; source callbacks remain stock-owned. */
function applyInputTriggerMenuMode(ctx) {
	activeMode = MODE_INPUT_TRIGGER_MENU;
	inputTriggerMenu.sessionId = readSessionId();
	inputTriggerMenu.draft = '';
	inputTriggerMenu.caret = -1;
	inputTriggerMenu.revision = -1;
	inputTriggerMenu.rows = [];
	inputTriggerMenu.insertText = '';
	inputTriggerMenu.insertRevision = -1;
	inputTriggerMenu.insertStart = -1;
	inputTriggerMenu.insertEnd = -1;
	inputTriggerMenu.error = '';
	activeInputTriggerController = null;
	activeInputTriggerScope = null;
	const bridge = makeInputTriggerBridge();
	ctx.effect(() => {
		const root = typeof document !== 'undefined' && document !== null ? document.documentElement : null;
		if (root !== null) root.setAttribute(MODE_ATTR, MODE_INPUT_TRIGGER_MENU);
		globalThis[SURFACE_GLOBAL] = bridge;
		let controller = null;
		let scope = null;
		let offMenu = () => {};
		let timer = -1;
		let attempts = Math.ceil(BIND_TIMEOUT_MS / OVERLAY_TICK_MS);
		let adopted = false;
		const fail = (code) => {
			if (inputTriggerMenu.error === code) return;
			inputTriggerMenu.error = code;
			notify();
		};
		const tick = () => {
			timer = -1;
			if (controller !== null) return;
			if (inputTriggerMenu.sessionId.length === 0) {
				fail('missing-session');
				return;
			}
			if (!adopted) {
				adopted = openSessionOnce(inputTriggerMenu.sessionId) === true;
				if (!adopted) {
					if (attempts <= 0) { fail('input-trigger-session-not-ready'); return; }
					attempts -= 1;
					timer = setTimeout(tick, OVERLAY_TICK_MS);
					return;
				}
			}
			const candidateScope = commandScopeOf(ctx, inputTriggerMenu.sessionId);
			const candidate = candidateScope !== null ? commandControllerOf(ctx, candidateScope) : null;
			if (candidate !== null) {
				scope = candidateScope;
				controller = candidate;
				inputTriggerMenu.error = '';
				activeInputTriggerScope = scope;
				activeInputTriggerController = controller;
				try { offMenu = controller.menu.subscribe(() => { notify(); }); } catch (error) { /* optional store */ }
				notify();
			} else if (attempts > 0) {
				attempts -= 1;
				timer = setTimeout(tick, OVERLAY_TICK_MS);
			} else {
				fail('input-trigger-session-not-ready');
			}
		};
		tick();
		return () => {
			if (timer !== -1) clearTimeout(timer);
			try { offMenu(); } catch (error) { /* optional disposer */ }
			if (activeInputTriggerController === controller) activeInputTriggerController = null;
			if (activeInputTriggerScope === scope) activeInputTriggerScope = null;
			if (globalThis[SURFACE_GLOBAL] === bridge) delete globalThis[SURFACE_GLOBAL];
			if (root !== null) root.removeAttribute(MODE_ATTR);
			inputTriggerMenu.rows = [];
			inputTriggerMenu.insertText = '';
		};
	}, PKG + ': native input trigger projection');
}

/**
 * 注入样式（只做一次；按包名登记，卸载时由 dsh-client-modules 精确摘除）。
 *
 * 【为什么这么写 CSS】
 * · 设置模式：`.dshmNativeSurface_root` 是 `position:fixed; inset:0`，z-index 80 ——
 *   高于框架里的抽屉侧栏（AppFrame.module.css:71）、dockkit（70）与拖拽手柄（11），
 *   低于**所有插件 portal**：Modal/Menu/Toast/Tooltip/ImageLightbox 都在 1000–1101
 *   （ui-primitives 各自 module.css），SettingsRoot 是 1000。
 *   ⇒ 弹层、菜单、输入法候选、toast 仍然画在本面之上、点得到。
 * · **不碰 body / #root / [data-shell-overlay]**：portal 目标仍是原处（不隐藏、不改
 *   pointer-events、不改 overflow），"preserve plugin portals/input" 就是这条。
 * · 只在"本面确实挂载"时才收起 dsh 自己的列：首帧/未选中时不动布局；收起的是与正文
 *   同级的列、底栏、leading 座、手柄、抽屉遮罩，`[data-shell-overlay]`（插件 portal
 *   的家）**显式排除**。
 * · 右坞模式：**不重画面板**，把上游 `[data-sidebar-right-panel]` 铺满视口并顶掉
 *   侧栏宽度变量（`--dsh-sidebar-right-panel-width` 是行内 style，故必须 `!important`
 *   才能盖过它），再收起同帧其它列。`transform:none` 兜住"收起态 translateX"。
 *   面板仍是上游那棵 React 树 ⇒ 页签体、菜单、拖拽、滚动全是原版。
 * · 原版 main 面板模式：同样**不重画**，把上游的 `[data-global-panel]`（选中全局面板
 *   时才出现的 main 面板包装，AppFrame.tsx:57）铺满视口并清掉抽屉给它的
 *   leading 内边距（原生标题栏/返回在原生侧，不在页面里再让一次位），再收起同帧
 *   其它列。三道规则都挂在 `[data-dshm-native-surface-panel]`（本插件自己 arm 的根
 *   属性）与 `:has([data-global-panel])` 上：选中前、或上游把面板切走时布局原样不动。
 * · 帧的 class 是 CSS modules 哈希名，不能硬编码；用结构定位：
 *   `div:has(> [data-shell-bottom])` 唯一命中 AppFrame 的帧
 *   （AppFrame.tsx:336 无条件渲染 `[data-shell-bottom]`）。
 * · ROOT 浮层模式（shell-overlay）：**不画任何自己的节点**，只把帧内除
 *   `[data-shell-overlay]` 以外的列/底栏/手柄收起，并把 html/body/帧底色清零 ——
 *   原生外壳要透出来，页面不能自带不透明底。stock 菜单 portal 到 `document.body`
 *   （Menu.tsx:650），不在这棵被收起的子树里，所以菜单、子菜单、toast 全是原版；
 *   没有真实菜单时页面上没有任何本插件产生的空浮层（"no phantom"）。
 *
 * `:has()` 在 ArkWeb（Chromium 内核）可用；万一不支持也只是"少收几列"，
 * 因为固定层（z-index 80）已经盖住了它们。
 */
/**
 * `sidebar-more` 与 `right-guide-more` 共用同一段透明 portal 规则：两者文档根属性
 * 不同，但"隐藏整页 / 放行真实菜单 portal / `position-visibility:always` / 放行
 * 原版 modal、toast"必须逐条一致（背后是同一套 stock 菜单实现）。
 * `moreSurfaceRule(suffix)` 把同一条后缀同时挂到两个模式的根属性上，避免两份规则
 * 日后漂移，也避免 `A,B body` 只命中后一个选择器这种拼接陷阱。
 */
const MORE_SIDEBAR_SCOPE = 'html[data-dshm-native-plugin-surface="' + MODE_SIDEBAR_MORE + '"]';
const MORE_RIGHT_GUIDE_SCOPE = 'html[data-dshm-native-plugin-surface="' + MODE_RIGHT_GUIDE_MORE + '"]';
function moreSurfaceRule(suffix) {
	return MORE_SIDEBAR_SCOPE + suffix + ',' + MORE_RIGHT_GUIDE_SCOPE + suffix;
}

/*
 * 会话整域回退面（第五轮载体）：会话头 / 会话正文两段。
 *
 * 原生工作台的会话头 / 会话正文都是 ArkUI 自绘，原版这两段的槽位此前只能退回整页 WebUI。
 * 这两个形态把**真实原版**的整段区域搬进原生。审批卡 / 计划评审动作条不在本域接通，
 * 由对应的领域组负责，这里不留模式预留，避免与它们的实现抢同名形态。
 *
 * 这些常量必须先于 `CSS` 求值：`regionRule()` 在 `CSS` 组装时就要读 `REGION_MODES`，
 * 放到文件后半段会撞上 const 的暂时性死区（整包页面在模块初始化时就抛 ReferenceError）。
 */
const MODE_CONVERSATION_HEADER = 'conversation-header';
const MODE_CONVERSATION_BODY = 'conversation-body';

/** 会话整域回退面：槽位名 → 选座规范（slots 按"整段 → 子段"排列）。 */
const REGION_SPECS = Object.freeze({
	[MODE_CONVERSATION_HEADER]: Object.freeze({
		slots: Object.freeze(['conversation.header', 'conversation.header.leading', 'conversation.session.header',
			'conversation.session.header.actions', 'conversation.session.header.corner',
			'conversation.session.header.lineage', 'conversation.session.header.views.actions']),
		missing: 'conversation-header-not-visible'
	}),
	[MODE_CONVERSATION_BODY]: Object.freeze({
		slots: Object.freeze(['main.conversation', 'conversation.content', 'conversation.session']),
		missing: 'conversation-body-not-visible'
	})
});

const REGION_MODES = Object.freeze(Object.keys(REGION_SPECS));
/** 选择器是否含顶层逗号（忽略属性 / 伪类括号与引号内部）。 */
function regionRuleHasTopLevelComma(selector) {
	let depth = 0;
	let quote = '';
	for (let index = 0; index < selector.length; index += 1) {
		const ch = selector[index];
		if (quote.length > 0) {
			if (ch === quote && selector[index - 1] !== '\\') quote = '';
			continue;
		}
		if (ch === '"' || ch === "'") { quote = ch; continue; }
		if (ch === '[' || ch === '(') { depth += 1; continue; }
		if (ch === ']' || ch === ')') { depth = Math.max(0, depth - 1); continue; }
		if (ch === ',' && depth === 0) return true;
	}
	return false;
}
/**
 * `html[mode]<suffix>` 的联合选择器；suffix 自带花括号，逐模式展开。
 * 逗号分隔的选择器整体包进 `:is()`：每个模式前缀只作用于整个选择器列表，
 * 杜绝 `A,B` 只给第一项加前缀导致尾项泄漏到其它模式 / 普通页面。
 */
function regionRule(suffix) {
	const cut = suffix.indexOf('{');
	const raw = cut < 0 ? suffix : suffix.slice(0, cut);
	const block = cut < 0 ? '' : suffix.slice(cut);
	const trimmed = raw.trim();
	const selector = trimmed.length > 0 && regionRuleHasTopLevelComma(trimmed)
		? ' :is(' + trimmed + ')' : raw;
	return REGION_MODES.map((mode) => 'html[' + MODE_ATTR + '="' + mode + '"]' + selector).join(',') + block;
}

/** 消息流缺口专用作用域：仅 html 正文模式且真实 chat-flow 目标在屏时才生效。 */
const CHAT_FLOW_BODY_SCOPE = 'html[' + MODE_ATTR + '="' + MODE_CONVERSATION_BODY
	+ '"]:has([data-dshm-native-chat-flow-target])';

const CSS = [
	'.dshmNativeSurface_root{position:fixed;inset:0;z-index:80;box-sizing:border-box;display:flex;flex-direction:column;min-width:0;min-height:0;overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;background:var(--dsw-alias-bg-base,#f5f6f8);color:var(--dsw-alias-label-primary,#1f2328);font-family:var(--dsw-font-family)}',
	'.dshmNativeSurface_root>*{flex:none;min-width:0}',
	// 侧栏槽位投影：内容单层不撑满固定根，原生量到的才是内容自然高度。
	'.dshmNativeSurface_root>[data-dshm-native-slot-content]{flex:none;min-width:0;width:100%}',
	'.dshmNativeSurface_empty{display:flex;flex:1 1 auto;min-height:0;align-items:center;justify-content:center;padding:24px;box-sizing:border-box;color:var(--dsw-alias-label-secondary,#6b7280);font-size:13px;line-height:20px;text-align:center}',
	'.dshmNativeSurface_emptyText{margin:0;max-width:32em}',
	'html[data-dshm-native-plugin-surface]{background:var(--dsw-alias-bg-base,#f5f6f8)}',
	// 框架的 shell.overlay（插件 toast/角标的家）在 AppFrame.module.css:392-399 是 z-index 20：
	// 本面 z-index 80 会盖住它。抬到 90 ⇒ 本面的正文不压住插件自己的浮层；该层本身
	// pointer-events:none，只有条目自己 opt-in，不会挡住分区里的输入。
	'html[data-dshm-native-plugin-surface] [data-shell-overlay]{z-index:90}',
	'html[data-dshm-native-plugin-surface]:has([data-dshm-native-surface-root]) div:has(> [data-shell-bottom]){grid-template-columns:0 minmax(0,1fr) 0!important}',
	'html[data-dshm-native-plugin-surface]:has([data-dshm-native-surface-root]) div:has(> [data-shell-bottom])>:not(:has([data-dshm-native-surface-root])):not([data-shell-overlay]){display:none!important}',
	// ── right-dock：让上游 rightbar 独占视口 ────────────────────────────
	'html[data-dshm-native-plugin-surface="right-dock"] [data-sidebar-right-panel]{position:fixed!important;inset:0!important;z-index:80!important;width:100vw!important;max-width:100vw!important;height:100%!important;--dsh-sidebar-right-panel-width:100vw!important;transform:none!important;visibility:visible!important;box-shadow:none!important;border-radius:0!important;background:var(--dsw-alias-bg-base,#f5f6f8);overscroll-behavior:contain}',
	'html[data-dshm-native-plugin-surface="right-dock"] [data-sidebar-right-panel]>*{min-width:0;width:100%}',
	'html[data-dshm-native-plugin-surface="right-dock"] div:has(> [data-shell-bottom])>:not(:has([data-sidebar-right-panel])):not([data-shell-overlay]){display:none!important}',
	// ── main-panel：只放行被选中的原版 main 面板 ──────────────────────────
	// 三道规则都以 arm 的根属性 + `[data-global-panel]` 为门：没有真正选中面板时
	// 一行都不生效，页面保持原样（原生据此看到 ready=false）。
	'html[data-dshm-native-plugin-surface="main-panel"][data-dshm-native-surface-panel]:has([data-global-panel]) [data-global-panel]{position:fixed!important;inset:0!important;z-index:80!important;width:auto!important;height:auto!important;min-width:0!important;min-height:0!important;padding-top:0!important;box-sizing:border-box;overflow:hidden;background:var(--dsw-alias-bg-base,#f5f6f8)}',
	'html[data-dshm-native-plugin-surface="main-panel"][data-dshm-native-surface-panel]:has([data-global-panel]) div:has(> [data-shell-bottom]){grid-template-columns:0 minmax(0,1fr) 0!important}',
	'html[data-dshm-native-plugin-surface="main-panel"][data-dshm-native-surface-panel]:has([data-global-panel]) div:has(> [data-shell-bottom])>:not(:has([data-global-panel])):not([data-shell-overlay]){display:none!important}',
	// ── conversation-views：只放行被选中的真实会话视图正文 ───────────────────
	// 与 main-panel 同一套布局纪律：根属性由本页在“选中 id 非空”时 arm，真正的
	// 正文只在 `data-dshm-conversation-view=<selected>` 被独立确认可见后才打上
	// `.dshm-conversation-view-active`。因此没有选中、选中未上屏、空目录时这些
	// 规则一条都不生效，原版页面原样保留（原生外壳的重新挂载 / 返回仍可用）。
	// 视图正文是上游 React 树本身：不重画、不改内容，只把它铺到主工作区并给触屏滚动。
	'html[data-dshm-native-plugin-surface="conversation-views"][data-dshm-native-surface-panel]:has(.dshm-conversation-view-active) .dshm-conversation-view-active{position:fixed!important;inset:0!important;z-index:80!important;width:auto!important;height:auto!important;min-width:0!important;min-height:0!important;box-sizing:border-box;overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;touch-action:pan-y;background:var(--dsw-alias-bg-base,#f5f6f8);color:var(--dsw-alias-label-primary,#1f2328)}',
	'html[data-dshm-native-plugin-surface="conversation-views"][data-dshm-native-surface-panel]:has(.dshm-conversation-view-active) .dshm-conversation-view-active>*{min-width:0}',
	'html[data-dshm-native-plugin-surface="conversation-views"][data-dshm-native-surface-panel]:has(.dshm-conversation-view-active) div:has(> [data-shell-bottom]){grid-template-columns:0 minmax(0,1fr) 0!important}',
	'html[data-dshm-native-plugin-surface="conversation-views"][data-dshm-native-surface-panel]:has(.dshm-conversation-view-active) div:has(> [data-shell-bottom])>:not(:has(.dshm-conversation-view-active)):not([data-shell-overlay]){display:none!important}',
	// Web 页头 / 视图页签 / 输入区 / 右列：原生已有对应 chrome，这里不再显示。
	// 只 display:none 页面 chrome，不碰草稿状态；真实 modal / toast 是 body portal，保留。
	'html[data-dshm-native-plugin-surface="conversation-views"][data-dshm-native-surface-panel]:has(.dshm-conversation-view-active) div:has(> [data-conversation-header-leading]){display:none!important}',
	'html[data-dshm-native-plugin-surface="conversation-views"][data-dshm-native-surface-panel]:has(.dshm-conversation-view-active) [data-conversation-tabs]{display:none!important}',
	'html[data-dshm-native-plugin-surface="conversation-views"][data-dshm-native-surface-panel]:has(.dshm-conversation-view-active) [data-conversation-region="composer"],html[data-dshm-native-plugin-surface="conversation-views"][data-dshm-native-surface-panel]:has(.dshm-conversation-view-active) [data-composer-seat]{display:none!important}',
	'html[data-dshm-native-plugin-surface="conversation-views"][data-dshm-native-surface-panel]:has(.dshm-conversation-view-active) [data-rightbar-col]{display:none!important}',
	// ── session-header：只放行真实会话头工具条，其余会话 chrome 收起 ───────────
	// 属性由 pack 补丁写入（值是会话 id）；规则全部挂在显式模式 + 属性存在上，
	// 头没上屏时一行都不生效（其它页面/其它模式原样不动）。
	// The closed Session island and its Collapse animation remain owned by SessionPanelToggle.
	'html[data-dshm-native-plugin-surface="session-header"] [data-dshm-activity-icon="foreign"]{display:none!important}',
	'html[data-dshm-native-plugin-surface="session-header"] [data-dshm-session-header-utilities]{position:fixed!important;top:0!important;left:0!important;right:0!important;z-index:80;display:flex;align-items:center;gap:6px;height:44px;padding:0 10px;box-sizing:border-box;flex-wrap:nowrap;overflow-x:auto;overflow-y:hidden;background:var(--dsw-alias-bg-base,#f5f6f8);border-bottom:1px solid var(--dsw-alias-border-subtle,rgba(0,0,0,.08))}',
	// 工具条里的按钮保持原尺寸（真实 header 按钮自带 padding，这里只做紧凑排列）
	'html[data-dshm-native-plugin-surface="session-header"] [data-dshm-session-header-utilities]>*{flex:none;min-width:0}',
	// 同一行里的内置 chrome（crumbs/标题簇、corner）在弹层里不再显示；工具条本身不动
	'html[data-dshm-native-plugin-surface="session-header"] div:has(> [data-dshm-session-header-utilities])>*:not([data-dshm-session-header-utilities]){display:none!important}',
	// 会话正文 / 输入区 / 页签：只在"这条会话的真实会话头已上屏"时才收
	// 插件浮层会测量 WebUI 的会话正文。保留正文布局尺寸，避免原版面板拿到零宽度。
	'html[data-dshm-native-plugin-surface="session-header"]:has([data-dshm-session-header-utilities]) [data-conversation-region]{visibility:hidden!important;pointer-events:none!important}',
	'html[data-dshm-native-plugin-surface="session-header"]:has([data-dshm-session-header-utilities]) [data-conversation-tabs]{display:none!important}',
	// 帧里的其它列（侧栏/底栏/拖拽手柄…）收起，但放行工具条所在列与 shell.overlay
	'html[data-dshm-native-plugin-surface="session-header"]:has([data-dshm-session-header-utilities]) div:has(> [data-shell-bottom])>:not(:has([data-dshm-session-header-utilities],[data-sidebar-right-open])):not([data-shell-overlay],[data-sidebar-right-open]){display:none!important}',
	// 内嵌的原版右停靠面板：从 44px 工具条下沿铺到视口底部，宽度沿用自身变量
	// （Better Sidebar 的实测宽度不被改写），层级高于本页、低于插件浮层。
	'html[data-dshm-native-plugin-surface="session-header"] [data-sidebar-right-panel][data-sidebar-right-open]{position:fixed!important;top:44px!important;right:0!important;bottom:0!important;left:auto!important;height:auto!important;max-height:none!important;width:var(--dsh-sidebar-right-panel-width,100vw)!important;max-width:100vw!important;z-index:90!important;transform:none!important;visibility:visible!important;box-sizing:border-box}',
	// 插件自己的浮层（原版诊断弹窗等）仍画在工具条之上：只抬在这一种模式里
	'html[data-dshm-native-plugin-surface="session-header"] [data-shell-overlay]{z-index:100}',
	// ── shell-overlay：只留 stock shell.overlay/portal，Web 底色透明 ───────────
	// 原生 ROOT 外壳在自己的窗口里画玻璃底，WebView 必须是"只有菜单"的一层：
	// html/body/帧底色清零，帧内除 `[data-shell-overlay]` 以外的列全部收起。
	// 不碰 `[data-shell-overlay]` 本身（pointer-events:none 与子项 auto 保持 stock），
	// 也不碰 body 上的菜单 portal（Menu.tsx 的 createPortal 目标是 document.body）。
	'html[data-dshm-native-plugin-surface="shell-overlay"]{background:transparent!important}',
	'html[data-dshm-native-plugin-surface="shell-overlay"] body{background:transparent!important}',
	'html[data-dshm-native-plugin-surface="shell-overlay"] div:has(> [data-shell-bottom]){background:transparent!important;box-shadow:none!important}',
	'html[data-dshm-native-plugin-surface="shell-overlay"] div:has(> [data-shell-bottom])>:not([data-shell-overlay]){display:none!important}',
	// ── native-menu：页面只是原版效果的承载层（菜单由 ArkUI 画） ───────────────
	// 菜单投影期间 Web 侧一个菜单都不开，所以底色透明、帧里的列全收起；原版
	// modal / toast 是 body 上的直接 portal，不受这些规则影响，`[data-shell-overlay]`
	// 仍放行（插件自己的定位浮层需要它）。选中后到效果消退前，本页就是那层玻璃底。
	'html[data-dshm-native-plugin-surface="native-menu"]{background:transparent!important}',
	'html[data-dshm-native-plugin-surface="native-menu"] body{background:transparent!important}',
	'html[data-dshm-native-plugin-surface="native-menu"] div:has(> [data-shell-bottom]){background:transparent!important;box-shadow:none!important}',
	'html[data-dshm-native-plugin-surface="native-menu"] div:has(> [data-shell-bottom])>:not([data-shell-overlay]){display:none!important}',
	// ── command-menu：菜单由 ArkUI 画，页面只做原版效果的透明承载层 ───────────
	// 与 native-menu 同一条纪律：不画 Web 菜单、不重画列表；原版 popup 只提供
	// 状态（候选 / 选项 / 确认门），其 portal 仍可画在 body 上。
	'html[data-dshm-native-plugin-surface="command-menu"]{background:transparent!important}',
	'html[data-dshm-native-plugin-surface="command-menu"] body{background:transparent!important}',
	'html[data-dshm-native-plugin-surface="command-menu"] div:has(> [data-shell-bottom]){background:transparent!important;box-shadow:none!important}',
	'html[data-dshm-native-plugin-surface="command-menu"] div:has(> [data-shell-bottom])>:not([data-shell-overlay]){display:none!important}',
	// ── sidebar-more / right-guide-more：只让原版「更多」portal 及其原版效果可见 ──
	// 用 visibility:hidden（不是 display:none）：真实 PanelMoreMenu / GuideMoreMenu 按钮
	// 的布局仍在，stock 菜单的锚点位置不变；页面其余正文 / AppFrame 网格只是不可见。
	// html/body 透明 ⇒ ArkUI 原生沉浸材质能透上来；菜单按钮本身也不显示。
	moreSurfaceRule('{background:transparent!important}'),
	moreSurfaceRule(' body{background:transparent!important;visibility:hidden!important}'),
	moreSurfaceRule(' div:has(> [data-shell-bottom]){background:transparent!important;box-shadow:none!important;visibility:hidden!important}'),
	moreSurfaceRule(' [data-dshm-sidebar-more-trigger]') + ',' + moreSurfaceRule(' [data-dshm-right-guide-more-trigger]') + '{visibility:hidden!important}',
	// 只放行真实菜单 portal 自身及后代（pack 写在真实 portal 列表元素上）。
	moreSurfaceRule(' .dshm-sidebar-more-menu') + ',' + moreSurfaceRule(' .dshm-sidebar-more-menu *') + '{visibility:visible!important}',
	// stock `position-visibility:anchor-visible` 会把已透视的菜单整层排除在命中测试外，
	// 这里只对菜单容器本身把该开关强制为 always，几何与透明不变。
	moreSurfaceRule(' .dshm-sidebar-more-menu{position-visibility:always!important}'),
	// 左侧 sidebar-more 的触发点在窄屏抽屉折叠的侧栏列内：仅当该列真的含有该触发点时
	// 解除该列 transform（保持 visibility:hidden，不暴露整栏）；right-guide-more 不接入。
	sidebarDrawerColumnRule(MORE_SIDEBAR_SCOPE, '[data-dshm-sidebar-more-trigger]'),
	// 原版 modal / toast 都是 body 上的真实 portal：它们出现时仍必须是可交互的一层。
	moreSurfaceRule(' [role="dialog"][aria-modal="true"]') + ',' + moreSurfaceRule(' [role="dialog"][aria-modal="true"] *') + '{visibility:visible!important}',
	moreSurfaceRule(' [role="alert"][style*="--dsh-toast-hold"]') + ',' + moreSurfaceRule(' [role="alert"][style*="--dsh-toast-hold"] *') + '{visibility:visible!important}',
	// ── 会话整域回退面：只让命中槽的真原版子树可见，并把它固定到视口 ──────────
	// 与 session-header / sidebar-more 同一条纪律：用 visibility 而不是 display，
	// stock 的布局与测量一并不变；命中子树自身恢复可见后整块落在视口里。
	// 整域回退面基础样式：与 hostcore baseline 行为一致（header 模式只共享这些规则）。
	regionRule('{background:transparent!important}'),
	regionRule(' body{background:transparent!important;visibility:hidden!important;margin:0!important;overflow:hidden!important}'),
	// 非目标节点显式隔离：原版子元素自带 visibility:visible 时会穿透 body 的隐藏层。
	// 只隐藏目标及后代之外的节点（目标祖先也封住），目标子树保留原版可见性级联，
	// 不再无条件把所有后代点亮——原本隐藏的后代继续隐藏。
	regionRule(' body *:not([data-dshm-native-region-target]):not([data-dshm-native-region-target] *){visibility:hidden!important}'),
	// 选座目标虽然 fixed 到视口，仍是真实槽位的 DOM 后代：上游祖先可能带 overflow:clip/hidden、
	// mask-image、transform/filter/contain 等裁剪与遮罩，Chromium 会据此把目标的绘制与命中一并裁掉
	// （实测 titleCluster 的 overflow:clip + mask-image 令按钮中心 elementsFromPoint 只剩 html）。
	// 只对目标祖先解除这些裁剪/遮罩/包含块约束，不动它们的 visibility，旁边内容仍被隔离隐藏。
	regionRule(' body *:has([data-dshm-native-region-target]){overflow:visible!important;clip-path:none!important;' +
		'mask-image:none!important;-webkit-mask-image:none!important;transform:none!important;' +
		'perspective:none!important;filter:none!important;backdrop-filter:none!important;' +
		'contain:none!important;content-visibility:visible!important;will-change:auto!important}'),
	regionRule(' [data-dshm-native-region-target]{display:block!important;position:fixed!important;' +
		'top:0!important;left:0!important;right:0!important;bottom:0!important;margin:0!important;padding:0!important;' +
		'transform:none!important;width:auto!important;height:auto!important;max-width:none!important;' +
		'max-height:none!important;overflow:auto!important;visibility:visible!important;pointer-events:auto!important;' +
		'background:var(--dsw-alias-bg-base,#fff)!important;z-index:2147483000!important}'),
	// ── 消息流缺口：以下规则全部严格限定为 html 正文模式且存在 [data-dshm-native-chat-flow-target] ──
	// 不进入 regionRule，因此 conversation-header 与普通页面逐条不命中；选择器列表用 :is() 包住防逗号泄漏。
	// 目标存在时，body 与目标祖先必须是可见语义（原版 useTextInteraction 的 available() 会逐级检查
	// visibility）；祖先用 display:contents 去掉自身盒，既不算外部可见内容，也不改变目标的包含块
	// （其它整域目标仍 fixed 到视口；消息流 .scroll 目标见下方 absolute 规则）。
	CHAT_FLOW_BODY_SCOPE + ' body{visibility:visible!important}',
	CHAT_FLOW_BODY_SCOPE + ' body *:has([data-dshm-native-chat-flow-target]){overflow:visible!important;clip-path:none!important;' +
		'mask-image:none!important;-webkit-mask-image:none!important;transform:none!important;' +
		'perspective:none!important;filter:none!important;backdrop-filter:none!important;' +
		'contain:none!important;container-type:normal!important;content-visibility:visible!important;will-change:auto!important;' +
		'display:contents!important;visibility:visible!important}',
	// 会话消息流缺口：目标就是原版 ChatView 的滚动容器（.scroll），不是 flow 锚点本身。
	// 沿用原版滚动与列内布局，保留原版 padding 与选区弹层的绝对定位包含块；只把外层视口交给原生实测区域。
	// 目标用 position:absolute + z-index:auto（fixed 会让嵌入侧文本改用灰度抗锯齿），
	// 并保留原版 bg-base 不透明背景；其它整域目标仍走 fixed。
	CHAT_FLOW_BODY_SCOPE + ' [data-dshm-native-region-target][data-dshm-native-chat-flow-target]{display:block!important;position:absolute!important;' +
		'top:0!important;left:0!important;right:0!important;bottom:0!important;margin:0!important;box-sizing:border-box!important;' +
		// 嵌入的是原版 .scroll（外层 .scrollBody 不参与嵌入）：不再叠加 .scrollBody 的右侧 2px / 稳定 gutter / end-inset；
		// 顶部/底部仍为原版 .scroll 的 16px，不叠加原生 composer 高度。
		'padding:16px calc(var(--dsh-composer-side-clearance, 16px) + 16px)!important;' +
		'transform:none!important;width:auto!important;height:auto!important;max-width:none!important;max-height:none!important;' +
		'overflow-x:clip!important;overflow-y:auto!important;overscroll-behavior:contain!important;' +
		'-webkit-overflow-scrolling:touch;touch-action:pan-y;visibility:visible!important;pointer-events:auto!important;' +
		'background:var(--dsw-alias-bg-base,#fff)!important;z-index:auto!important}',
	// 原版代码块横幅（.bannerWrap，position:sticky+z-index）在合成滚动的外层 .scrollBody 中独立成层，
	// 文字为灰度抗锯齿；嵌入侧 .scroll 自身成为滚动容器后该层未合成，文字变回 RGB 子像素。
	// 只把流目标里承载原版横幅的 sticky 包装层提升为独立合成层，复现原版栅格化，不改变 sticky 定位。
	CHAT_FLOW_BODY_SCOPE + ' [data-dshm-native-region-target][data-dshm-native-chat-flow-target] *:has(> [data-code-block-banner]){transform:translateZ(0)!important}',
	// 原版 .scrollBody 的滚动条轨道上下各缩进 2px（ConversationRoot.module.css:582-586），只命中消息流滚动目标。
	CHAT_FLOW_BODY_SCOPE + ' [data-dshm-native-region-target][data-dshm-native-chat-flow-target]::-webkit-scrollbar-track{margin:2px!important}',
	// 目标外兄弟节点（原版 composer seat / 标题 chrome）即便 visibility:hidden 仍占布局，
	// 原版 useTextInteraction.visibleBounds() 会用 composer 矩形扣减选区下界而收起选区弹层；
	// 在消息流作用域内用 display:none 整体移出布局。只列原版锚点，不列 textarea/contenteditable，
	// 避免误伤第三方自己的输入控件；:is() 保证逗号列表整体受作用域约束，非 flow / 标题模式不命中。
	CHAT_FLOW_BODY_SCOPE + ' :is(' +
		'[data-composer-seat],' +
		'[data-conversation-region="composer"],' +
		'[data-slot="conversation.composer"],' +
		'[data-slot="conversation.composer.bar"],' +
		'[data-slot="conversation.header"],' +
		'[data-slot="conversation.session.header"],' +
		'[data-conversation-header-leading],' +
		'[data-dshm-session-header-utilities],' +
		'[data-conversation-header-corner],' +
		'[data-conversation-tabs],' +
		'[data-slot="conversation.session.header.actions"]' +
		'){display:none!important;visibility:hidden!important}'
].join('');

/* ── 会话整域回退面：选座、标记与快照 ─────────────────────────────────────── */

/** stock 包模块名（这些不是第三方注册；其余非空 `data-plugin` 一律按插件处理）。 */
const STOCK_MODULE_PREFIXES = Object.freeze([
	'dsh-client-', 'dsh-experimental-client-ui-', 'dsh-api-', 'dsh-cordis-', '@deepseek-ai/'
]);

/** 就绪后的慢轮询：插件停用 / 启用后区域要能自己退回原生或重新长出内容。 */
const REGION_SETTLE_INTERVAL_MS = 2000;
/** 已落"原生兜底"结论后的复查周期：不抢会话首屏，但要能接住插件热启用。 */
const REGION_FALLBACK_INTERVAL_MS = 1200;

const region = {
	mode: '',
	sessionId: '',
	slot: '',
	plugin: '',
	ready: false,
	error: '',
	opened: false,
	deadline: 0,
	target: null,
	ctx: null
};

/**
 * `data-plugin` 是否表示第三方注册。
 *
 * stock 每个槽位包装都写 `data-plugin`（未注册时写的是渲染方自己的模块名，如
 * `dsh-client-ui-conversation`），所以"是否第三方"只能按模块名判定，不能按属性有无。
 */
function isThirdPartyModule(module) {
	if (typeof module !== 'string' || module.length === 0) return false;
	for (const prefix of STOCK_MODULE_PREFIXES) {
		if (module.lastIndexOf(prefix, 0) === 0) return false;
	}
	return true;
}

/** 选座标记：命中包装（或其后代注册项）的唯一稳定属性。 */
const REGION_TARGET_ATTR = 'data-dshm-native-region-target';

/**
 * 多项注册的条目包装：stock scoped-slots 除了 `[data-slot]` / `[data-slot-factory]`
 * 外，还会给 list 的每一项、hoc 的每一层、factory 的每个 local 各包一层
 * `[data-slot-item]` / `[data-slot-children]` / `[data-slot-factory-children]`，
 * 条目自己带 `data-plugin`。第三方可能排在官方项之后，必须逐项扫。
 */
const REGION_SLOT_ITEM_SELECTOR =
	'[data-slot-item][data-plugin], [data-slot-children][data-plugin], [data-slot-factory-children][data-plugin]';

/** 槽包装边界：离节点最近的外层 `[data-slot]` / `[data-slot-factory]`。 */
const REGION_WRAPPER_SELECTOR = '[data-slot], [data-slot-factory]';

/**
 * 当前注入会话的真实主会话面板根。
 *
 * 只认 `[data-slot="main.conversation"]` 内唯一的
 * `[data-conversation-content][data-conversation-session]` 且其会话逐字等于注入值。
 * 找不到 / 多个 / 会话不符（已切走、内嵌子会话）一律 null，绝不全局乱扫。
 */
function regionScopeRoot(sessionId) {
	if (typeof document === 'undefined' || document === null) return null;
	if (typeof sessionId !== 'string' || sessionId.length === 0) return null;
	let mains = [];
	try {
		mains = document.querySelectorAll('[data-slot="main.conversation"]');
	} catch (error) {
		return null;
	}
	if (mains === null || mains === undefined) return null;
	const matched = [];
	for (const main of Array.from(mains)) {
		if (main === null || main === undefined) continue;
		if (typeof main.querySelectorAll !== 'function') continue;
		let contents = [];
		try {
			contents = main.querySelectorAll('[data-conversation-content][data-conversation-session]');
		} catch (error) {
			contents = [];
		}
		if (contents === null || contents === undefined || contents.length !== 1) continue;
		const content = contents[0];
		let value = null;
		let owner = null;
		try {
			value = content.getAttribute('data-conversation-session');
			owner = typeof content.closest === 'function' ? content.closest('[data-slot="main.conversation"]') : null;
		} catch (error) {
			value = null;
			owner = null;
		}
		if (value !== sessionId) continue;
		if (owner !== null && owner !== main) continue;
		matched.push(main);
	}
	return matched.length === 1 ? matched[0] : null;
}

/** 一个槽名的全部包装节点（仅当前会话真实主会话根内；单值 / keyed 用 `data-slot`，工厂用 `data-slot-factory`）。 */
function regionSlotNodes(slot, sessionId) {
	const root = regionScopeRoot(sessionId);
	if (root === null) return [];
	const out = [];
	try {
		if (root.getAttribute('data-slot') === slot || root.getAttribute('data-slot-factory') === slot) out.push(root);
	} catch (error) { /* 根不可读：只扫后代 */ }
	let nodes = [];
	try {
		nodes = root.querySelectorAll('[data-slot="' + slot + '"], [data-slot-factory="' + slot + '"]');
	} catch (error) {
		nodes = [];
	}
	if (nodes !== null && nodes !== undefined) {
		for (const node of Array.from(nodes)) {
			if (node === null || node === undefined) continue;
			try {
				if (typeof node.closest === 'function' && node.closest('[data-slot="main.conversation"]') !== root) continue;
			} catch (error) { continue; }
			out.push(node);
		}
	}
	return out;
}

/**
 * 注册项是否真的属于这个槽包装（按最近的槽边界，不递归嵌套子槽）。
 *
 * · `[data-slot-item]` / `[data-slot-children]`：最近包装必须就是 `node`；
 * · `[data-slot-factory-children]`：最近工厂包装必须是 `node`，且 local 键属于本槽
 *   （`<槽名>:<local>`；factory local 可渲染在子槽内部，不能按最近 `[data-slot]` 过滤）。
 * 非真实 DOM 的合成桩没有 closest 时沿用旧判据，避免只读台账桩失效。
 */
function regionSlotItemOwned(node, slot, item) {
	if (item === null || item === undefined) return false;
	if (typeof item.closest !== 'function') return true;
	let factoryChildren = null;
	try {
		factoryChildren = typeof item.getAttribute === 'function' ? item.getAttribute('data-slot-factory-children') : null;
	} catch (error) {
		factoryChildren = null;
	}
	if (factoryChildren !== null && factoryChildren !== undefined) {
		let closestFactory = null;
		try { closestFactory = item.closest('[data-slot-factory]'); } catch (error) { closestFactory = null; }
		if (closestFactory !== node) return false;
		const name = typeof slot === 'string' && slot.length > 0 ? slot
			: (typeof node.getAttribute === 'function' ? (node.getAttribute('data-slot-factory') ?? '') : '');
		if (name.length === 0) return false;
		return factoryChildren === name || factoryChildren.lastIndexOf(name + ':', 0) === 0;
	}
	let closestWrapper = null;
	try { closestWrapper = item.closest(REGION_WRAPPER_SELECTOR); } catch (error) { closestWrapper = null; }
	return closestWrapper === node;
}

/**
 * 本槽包装自身或直接归属注册项里的第三方模块 id。
 *
 * 只读真实 DOM 属性，不按包装数量或顺序臆造注册：单值槽看包装自己的 `data-plugin`；
 * list / hoc / factory 还要看 `data-slot-item` / `data-slot-children` /
 * `data-slot-factory-children` 各条目的 `data-plugin`（官方项在前时尤其会漏），
 * 但只认最近槽边界属于本包装的项，嵌套子槽的注册归子槽自己。
 * @param node - `[data-slot]` / `[data-slot-factory]` 包装。
 * @param slot - 该包装的槽名（缺省时从节点属性读取）。
 * @returns 第一个第三方模块 id；没有则空串。
 */
function regionSlotPlugin(node, slot) {
	if (node === null || node === undefined) return '';
	let own = '';
	let name = typeof slot === 'string' ? slot : '';
	try {
		own = typeof node.getAttribute === 'function' ? node.getAttribute('data-plugin') ?? '' : '';
		if (name.length === 0 && typeof node.getAttribute === 'function') {
			name = node.getAttribute('data-slot') ?? node.getAttribute('data-slot-factory') ?? '';
		}
	} catch (error) {
		own = '';
	}
	if (isThirdPartyModule(own)) return own;
	let items = [];
	try {
		items = typeof node.querySelectorAll === 'function' ? node.querySelectorAll(REGION_SLOT_ITEM_SELECTOR) : [];
	} catch (error) {
		items = [];
	}
	if (items === null || items === undefined) return '';
	for (const item of items) {
		if (!regionSlotItemOwned(node, name, item)) continue;
		let module = '';
		try {
			module = typeof item.getAttribute === 'function' ? item.getAttribute('data-plugin') ?? '' : '';
		} catch (error) {
			module = '';
		}
		if (isThirdPartyModule(module)) return module;
	}
	return '';
}

/** 当前会话根内、一个槽名的**第一个**第三方注册包装（按真实 DOM 顺序，官方项之后也扫到）。 */
function regionSlotOf(slot, sessionId) {
	for (const node of regionSlotNodes(slot, sessionId)) {
		const plugin = regionSlotPlugin(node, slot);
		if (plugin.length === 0) continue;
		let children = 0;
		try {
			children = typeof node.childElementCount === 'number' ? node.childElementCount : 0;
		} catch (error) {
			children = 0;
		}
		if (children < 1) continue;
		return { node, plugin };
	}
	return null;
}

/** 当前会话根内槽位是否有第三方注册（纯扫描，不打标记；供整域快照一次读两段）。 */
function regionHasThirdParty(spec, sessionId) {
	if (spec === undefined || spec === null) return false;
	for (const slot of spec.slots) {
		if (regionSlotOf(slot, sessionId) !== null) return true;
	}
	return false;
}

/** 当前会话根内命中：第一个带**第三方**注册且确有内容的槽位（按 spec.slots 的优先级）。 */
function regionTargetFor(spec, sessionId) {
	for (const slot of spec.slots) {
		const found = regionSlotOf(slot, sessionId);
		if (found === null) continue;
		return { node: found.node, slot, plugin: found.plugin };
	}
	return null;
}

/** 当前会话根内任一槽位包装是否存在（用于"无插件原生兜底"与"会话还没上屏"两种结论的分流）。 */
function firstRegionSlot(spec, sessionId) {
	for (const slot of spec.slots) {
		const nodes = regionSlotNodes(slot, sessionId);
		if (nodes.length > 0) return { node: nodes[0], plugin: regionSlotPlugin(nodes[0], slot) };
	}
	return null;
}

/** 会话消息流内可随原版消息列一起承载的槽位。 */
const CHAT_FLOW_SLOT = 'conversation.chat.flow';
const TEXT_INTERACTION_SLOT = 'conversation.chat.text-interaction';
const SELECTION_ACTIONS_SLOT = 'conversation.chat.selection-actions';
const MARKDOWN_FENCE_SLOT = 'conversation.chat.markdown.fence';
/** 消息流目标自有标记：只有原版 ChatView 的滚动容器会由本插件打上（与 region 标记并存）。 */
const CHAT_FLOW_TARGET_ATTR = 'data-dshm-native-chat-flow-target';
/** 原版 ChatView 消息列稳定锚点（ChatView.tsx:250）。 */
const CHAT_FLOW_COLUMN_SELECTOR = '[data-chat-flow]';

/** 台账槽位服务：优先显式 ctx.slots，其次 apply() 捕获的只读 slotLedger。 */
function regionLedgerSlots(ctx) {
	if (ctx !== null && ctx !== undefined && typeof ctx === 'object') {
		if (ctx.slots !== null && ctx.slots !== undefined && typeof ctx.slots === 'object') return ctx.slots;
		if (typeof ctx.entriesOfSlot === 'function' || typeof ctx.entries === 'function') return ctx;
	}
	return slotLedger;
}

function entryModuleId(entry) {
	if (entry === null || entry === undefined || typeof entry !== 'object') return '';
	return typeof entry.module === 'string' ? entry.module : '';
}

/**
 * 槽位真实胜出条目：只认 entriesOfSlot()（每格胜出者，已按最小 priority / 存活态裁决）。
 *
 * 缺少该方法、抛错或返回值不可迭代时一律返回空数组（原生兜底）：绝不回退原始 entries()
 * 重算胜者——原始台账含未胜出 / 已 abdicated 条目，且脱离 stock 内部裁决状态，
 * 凭 priority 猜出来的「胜者」没有依据，会把未生效注册误当第三方点亮。
 * abdicated 条目同样剔除（合成桩显式标记）。
 */
function slotWinningEntries(ctx, name, kind) {
	if (typeof kind !== 'string') return [];
	const slots = regionLedgerSlots(ctx);
	if (slots === null || slots === undefined) return [];
	if (typeof slots.entriesOfSlot !== 'function') return [];
	let winners = null;
	try { winners = slots.entriesOfSlot(name); } catch (error) { return []; }
	if (winners === null || winners === undefined || typeof winners === 'string'
		|| typeof winners[Symbol.iterator] !== 'function') return [];
	try {
		return Array.from(winners).filter((entry) => entry !== null && entry !== undefined
			&& typeof entry === 'object' && entry.abdicated !== true);
	} catch (error) {
		return [];
	}
}

/** 槽位胜出项里的首个第三方模块 id；官方随包/stock 前缀与未声明一律空串。 */
function thirdPartySlotPlugin(ctx, name, kind) {
	const entries = slotWinningEntries(ctx, name, kind);
	for (const entry of entries) {
		const moduleId = entryModuleId(entry);
		if (!isThirdPartyModule(moduleId)) continue;
		if (!isExternalWebModule(moduleId)) continue;
		return moduleId;
	}
	return '';
}

function regionAttrOf(node, name) {
	if (node === null || node === undefined || typeof node.getAttribute !== 'function') return '';
	try {
		const value = node.getAttribute(name);
		return typeof value === 'string' ? value : '';
	} catch (error) { return ''; }
}

function regionChildCount(node) {
	try { return node !== null && node !== undefined && typeof node.childElementCount === 'number' ? node.childElementCount : 0; } catch (error) { return 0; }
}

function regionHasContent(node) {
	if (node === null || node === undefined) return false;
	if (regionChildCount(node) > 0) return true;
	try { return typeof node.textContent === 'string' && node.textContent.trim().length > 0; } catch (error) { return false; }
}

/**
 * 原版 ChatView 的滚动容器：消息列 [data-chat-flow] 的最近滚动祖先（真实 DOM 为
 * .root[data-conversation-overscroll] > .scroll > .column[data-chat-flow] 的 .scroll）。
 * 只在目标会话正文根子树内向上找；优先按计算样式 overflow-y 核验，无样式环境退回列的直接父节点。
 */
function chatFlowScrollContainer(column, root) {
	if (column === null || column === undefined || root === null || root === undefined) return null;
	// 只认消息列 [data-chat-flow] 的直接父节点：ChatView 的 .scroll 就是消息流滚动容器。
	// 会话正文外层还有一个滚动宿主 .scrollBody[data-conversation-scroll]（同时包含原生
	// 输入区 composerSeat）；绝不能沿计算样式向上走到它，否则会把 Web 输入区和正文一起嵌入。
	// 也不能依赖计算样式（首次检查时样式可能未就绪，且宿主内 .scroll 的 overflow-y 为 visible）。
	let parent = null;
	try { parent = column.parentElement !== undefined ? column.parentElement : null; } catch (error) { parent = null; }
	if (parent === null || parent === root) return null;
	let inside = false;
	try { inside = typeof root.contains === 'function' ? root.contains(parent) : true; } catch (error) { inside = false; }
	if (!inside) return null;
	// 父节点必须包住消息列自身（真实 ChatView 结构），否则不接管。
	try {
		if (typeof parent.contains === 'function' && !parent.contains(column)) return null;
	} catch (error) { return null; }
	// 若直接父节点同时包住 composerSeat，说明命中了外层宿主而不是 .scroll：拒绝。
	try {
		if (typeof parent.querySelector === 'function' && parent.querySelector('[data-composer-seat]') !== null) return null;
	} catch (error) { /* 只读失败时按直接父节点处理 */ }
	return parent;
}

/**
 * 当前注入会话的唯一消息流区域（严格 session 归属 + 唯一消息列 + 唯一 flow 槽 + 唯一滚动容器）。
 * 嵌套子会话里的消息列 / flow 槽由 queryConversationRoot 按最近 [data-conversation-content] 排除。
 */
function chatFlowAreaFor(sessionId) {
	if (typeof sessionId !== 'string' || sessionId.length === 0) return null;
	const root = boundConversationSessionRoot(sessionId);
	if (root === null) return null;
	const columns = queryConversationRoot(root, CHAT_FLOW_COLUMN_SELECTOR);
	if (columns.length !== 1) return null;
	const column = columns[0];
	// 唯一消息列必须是真实消息列，不能是过程子层里的 [data-chat-flow]。
	if (conversationNodeInProcessContent(column)) return null;
	const flows = queryConversationRoot(root, '[data-slot="' + CHAT_FLOW_SLOT + '"]');
	if (flows.length !== 1) return null;
	const flow = flows[0];
	let ownedColumn = null;
	try { ownedColumn = typeof flow.closest === 'function' ? flow.closest(CHAT_FLOW_COLUMN_SELECTOR) : null; } catch (error) { ownedColumn = null; }
	if (ownedColumn !== null) {
		if (ownedColumn !== column) return null;
	} else {
		let inside = false;
		try { inside = typeof column.contains === 'function' && column.contains(flow); } catch (error) { inside = false; }
		if (!inside) return null;
	}
	const scroll = chatFlowScrollContainer(column, root);
	if (scroll === null) return null;
	return { root, column, scroll, flow };
}

/** hoc 围栏层的第三方真实模块：外层槽锚点自身，或其内层 [data-slot-children] 第三方 HOC 层。 */
function fenceThirdPartyPlugin(node) {
	const own = regionAttrOf(node, 'data-plugin');
	if (isThirdPartyModule(own) && isExternalWebModule(own)) return own;
	let layers = [];
	try {
		layers = typeof node.querySelectorAll === 'function'
			? node.querySelectorAll('[data-slot-children="' + MARKDOWN_FENCE_SLOT + '"][data-plugin]') : [];
	} catch (error) { layers = []; }
	if (layers !== null && layers !== undefined) {
		for (const layer of Array.from(layers)) {
			const moduleId = regionAttrOf(layer, 'data-plugin');
			if (isThirdPartyModule(moduleId) && isExternalWebModule(moduleId)) return moduleId;
		}
	}
	return '';
}

/**
 * 会话消息流缺口命中：复用 conversation-body 的整域载体，但只在下列**真实第三方**信号之一下
 * 把当前会话唯一 ChatView 滚动容器选为嵌入目标（原生 input / 标题由原生继续承载）：
 *   1. conversation.chat.flow 单值槽胜出项为第三方且槽锚点确有内容；
 *   2. conversation.chat.text-interaction keyed 槽存在第三方胜出注册；
 *   3. conversation.chat.markdown.fence hoc 槽存在第三方胜出注册，且当前会话正文里确有带内容的对应代码块；
 *   4. 原版 quote 仍持有选区交互，且它的 selection-actions 子槽有生效的第三方注册。
 * 官方 / 空 / 未就绪 / 未胜出 / 跨会话 / 多根一律返回 null（原生兜底）。
 */
function chatFlowGapTarget(ctx, sessionId) {
	const area = chatFlowAreaFor(sessionId);
	if (area === null) return null;
	const flowLedger = thirdPartySlotPlugin(ctx, CHAT_FLOW_SLOT, 'single');
	if (flowLedger.length > 0 && regionHasContent(area.flow)) {
		// DOM 锚点必须显式标着第三方注册方；缺 data-plugin 的合成 / 无归属锚点不借台账兜底。
		const domPlugin = regionAttrOf(area.flow, 'data-plugin');
		if (isThirdPartyModule(domPlugin) && isExternalWebModule(domPlugin)) {
			return { node: area.scroll, slot: CHAT_FLOW_SLOT, plugin: flowLedger };
		}
	}
	const textLedger = thirdPartySlotPlugin(ctx, TEXT_INTERACTION_SLOT, 'keyed');
	if (textLedger.length > 0) {
		return { node: area.scroll, slot: TEXT_INTERACTION_SLOT, plugin: textLedger };
	}
	const fenceLedger = thirdPartySlotPlugin(ctx, MARKDOWN_FENCE_SLOT, 'hoc');
	if (fenceLedger.length > 0) {
		const fences = queryConversationRoot(area.root, '[data-slot="' + MARKDOWN_FENCE_SLOT + '"]');
		for (const fence of fences) {
			if (!regionHasContent(fence)) continue;
			const plugin = fenceThirdPartyPlugin(fence);
			if (plugin.length > 0) {
				return { node: area.scroll, slot: MARKDOWN_FENCE_SLOT, plugin };
			}
			// 显式 stock 标记（或 stock 外层且无第三方内层）不得借台账点亮；缺属性的合成场景才信任台账。
			if (regionAttrOf(fence, 'data-plugin').length > 0) continue;
			return { node: area.scroll, slot: MARKDOWN_FENCE_SLOT, plugin: fenceLedger };
		}
	}
	// 选区出现后 quote 才挂载子槽。预检须看胜出注册，由真实消息列持有选区并提供 readText 等回调。
	const selectionPlugin = thirdPartySlotPlugin(ctx, SELECTION_ACTIONS_SLOT, 'list');
	if (selectionPlugin && regionHasContent(area.flow) &&
		slotWinningEntries(ctx, TEXT_INTERACTION_SLOT, 'keyed').some(entry =>
			entry.options?.key === 'quote' && (entry.module === '@deepseek-ai/dsh-message-quotes' ||
				entry.module === 'dsh-message-quotes'))) {
		return { node: area.scroll, slot: SELECTION_ACTIONS_SLOT, plugin: selectionPlugin };
	}
	return null;
}

/** 当前会话消息流区域是否已在屏（用于区分"原生兜底"与"会话尚未上屏"）。 */
function chatFlowAreaPresent(sessionId) {
	if (typeof sessionId !== 'string' || sessionId.length === 0) return false;
	const root = boundConversationSessionRoot(sessionId);
	if (root === null) return false;
	const columns = queryConversationRoot(root, CHAT_FLOW_COLUMN_SELECTOR);
	if (columns.length !== 1) return false;
	return !conversationNodeInProcessContent(columns[0]);
}

/** 摘掉选座标记（只动自己打的属性，含消息流目标标记）。 */
function untagRegionTarget() {
	const node = region.target;
	region.target = null;
	if (node === null || node === undefined) return;
	try {
		node.removeAttribute(REGION_TARGET_ATTR);
		node.removeAttribute(CHAT_FLOW_TARGET_ATTR);
	} catch (error) { /* 节点已销毁：属性随之消失 */ }
}

/** 给命中节点打选座标记；值用模块 id，便于门禁与日志区分是谁的内容。 */
function tagRegionTarget(node, plugin, chatFlow) {
	if (region.target !== null && region.target !== node) untagRegionTarget();
	region.target = node;
	try {
		node.setAttribute(REGION_TARGET_ATTR, plugin);
		if (chatFlow === true) node.setAttribute(CHAT_FLOW_TARGET_ATTR, plugin);
		else node.removeAttribute(CHAT_FLOW_TARGET_ATTR);
	} catch (error) { /* 只读节点：CSS 退化为整页不可见，原生仍兜底 */ }
}

/** 整域回退面快照：字段与既有 `snapshot()` 同形，另带 `regionSlot` / `regionPlugin`。 */
function regionSnapshot(ctx) {
	const ledger = ctx !== null && ctx !== undefined ? ctx : region.ctx;
	return {
		mode: region.mode,
		ready: region.ready === true,
		sections: [],
		selected: '',
		closeRequested: false,
		sessionId: region.sessionId,
		error: region.error,
		regionSlot: region.slot,
		regionPlugin: region.plugin,
		// 同一份文档里两段整域有无第三方注册：ArkUI 只用一块探针页面就能决定
		// 是否按需再挂正文面（未注册会话因此不会常驻两块完整 WebView）。
		regionHeader: regionHasThirdParty(REGION_SPECS[MODE_CONVERSATION_HEADER], region.sessionId),
		regionBody: regionHasThirdParty(REGION_SPECS[MODE_CONVERSATION_BODY], region.sessionId)
			|| chatFlowGapTarget(ledger, region.sessionId) !== null
	};
}

/** 整域回退面桥：没有可选页，`select()` 恒 false（原生只读 `snapshot()`）。 */
function makeRegionBridge(ctx) {
	return {
		snapshot() {
			return regionSnapshot(ctx);
		},
		select() {
			return false;
		}
	};
}

/**
 * 会话整域回退面（第五轮载体）。
 *
 * 顺序：注入会话 id → 用既有交接口 `__DSHM_OPEN_WORKSPACE_SESSION__` 让目标会话上屏（只调一次）
 * → 有界等待目标槽位的**第三方**注册出现 → 命中才打标记并置 `ready`。
 * 槽包装存在但仍是 stock 注册 ⇒ `region-native-fallback`（原生继续画自己的 UI）；
 * 槽包装一直不出现 ⇒ `spec.missing`。两种结论都不算失败，只是"该由原生兜底"。
 *
 * @param ctx - 客户端根上下文。
 * @param mode - 两个整域形态之一（会话头 / 会话正文）。
 */
function applyConversationRegionMode(ctx, mode) {
	const spec = REGION_SPECS[mode];
	if (spec === undefined) return;
	activeMode = mode;
	region.mode = mode;
	region.ctx = ctx;
	region.sessionId = readSessionId();
	region.deadline = Date.now() + BIND_TIMEOUT_MS;

	installStyles();
	const bridge = makeRegionBridge(ctx);

	ctx.effect(() => {
		const root = typeof document !== 'undefined' && document !== null ? document.documentElement : null;
		if (root !== null) root.setAttribute(MODE_ATTR, mode);
		globalThis[SURFACE_GLOBAL] = bridge;

		let timer = -1;

		const findTarget = () => {
			const whole = regionTargetFor(spec, region.sessionId);
			if (whole !== null) return { node: whole.node, slot: whole.slot, plugin: whole.plugin, chatFlow: false };
			// 正文整域未接管时，再检查消息流、文本交互、围栏和选区动作。
			if (mode === MODE_CONVERSATION_BODY) {
				const gap = chatFlowGapTarget(ctx, region.sessionId);
				if (gap !== null) return { node: gap.node, slot: gap.slot, plugin: gap.plugin, chatFlow: true };
			}
			return null;
		};

		const check = () => {
			const found = findTarget();
			if (found === null) {
				untagRegionTarget();
				const hadSlot = region.slot.length > 0 || region.ready === true;
				region.ready = false;
				region.slot = '';
				region.plugin = '';
				if (firstRegionSlot(spec, region.sessionId) !== null
					|| (mode === MODE_CONVERSATION_BODY && chatFlowAreaPresent(region.sessionId))) {
					// 槽在屏、注册方仍是 stock（或只有原版消息流区域）：明确的"无插件原生兜底"结论。
					region.error = 'region-native-fallback';
				} else if (Date.now() >= region.deadline && region.error.length === 0) {
					region.error = spec.missing;
				}
				if (hadSlot) notify();
				return false;
			}
			const previousTarget = region.target;
			tagRegionTarget(found.node, found.plugin, found.chatFlow);
			const changed = region.ready !== true || region.slot !== found.slot || region.plugin !== found.plugin
				|| previousTarget !== found.node;
			region.ready = true;
			region.slot = found.slot;
			region.plugin = found.plugin;
			region.error = '';
			if (changed) notify();
			return true;
		};

		const bind = () => {
			timer = -1;
			if (region.sessionId.length === 0) {
				// 会话归属非空是宿主保证；空串只可能来自注入缺失，不进入等待。
				region.error = 'missing-session';
				notify();
				return;
			}
			// 上屏接口成功一次就停，不重复打开用户已经选中的会话。
			if (!region.opened) region.opened = openSessionOnce(region.sessionId);
			check();
			if (!region.ready && region.error.length === 0 && Date.now() >= region.deadline) {
				region.error = spec.missing;
				notify();
			}
			timer = setTimeout(bind, region.ready ? REGION_SETTLE_INTERVAL_MS :
				region.error.length > 0 ? REGION_FALLBACK_INTERVAL_MS : BIND_INTERVAL_MS);
		};

		bind();

		return () => {
			if (timer !== -1) { clearTimeout(timer); timer = -1; }
			untagRegionTarget();
			if (globalThis[SURFACE_GLOBAL] === bridge) delete globalThis[SURFACE_GLOBAL];
			if (root !== null) root.removeAttribute(MODE_ATTR);
			region.sessionId = '';
			region.slot = '';
			region.plugin = '';
			region.ready = false;
			region.error = '';
			region.opened = false;
			region.ctx = null;
			removeStyles();
		};
	}, PKG + ': native conversation region ' + mode);
}

/** 注入样式标签；已有同 id 标签就跳过（热重载/重复求值都安全）。 */
function installStyles() {
	if (typeof document === 'undefined' || document === null || !document.head) return;
	if (document.querySelector('style[data-plugin-css="' + CSS_TAG + '"]') !== null) return;
	const tag = document.createElement('style');
	tag.dataset.plugin = PKG;
	tag.dataset.pluginCss = CSS_TAG;
	tag.textContent = CSS;
	document.head.appendChild(tag);
}

/** 摘掉本插件注入的样式标签（只认自己登记的 id）。 */
function removeStyles() {
	if (typeof document === 'undefined' || document === null || !document.head) return;
	const tag = document.querySelector('style[data-plugin-css="' + CSS_TAG + '"]');
	if (tag === null) return;
	if (typeof tag.remove === 'function') tag.remove();
	else if (tag.parentNode) tag.parentNode.removeChild(tag);
}

/**
 * 通用设置扩展的辅助逻辑。
 * 只做筛选与订阅：不接线仓库、不执行渲染、不写任何全局变量。
 * liveEntries(ctx, slot) 由已有的插槽运行时提供，返回该插槽胜出的注册项。
 */

const GENERAL_EXTENSIONS_GLOBAL = "__DSHM_NATIVE_GENERAL_EXTENSIONS__";
const BUNDLED_WEB_MODULES = new Set(/* DSHM_BUNDLED_WEB_MODULES */ []);

const STOCK_GROUP_SLOT = "settings.general.group";
const STOCK_SETTINGS_MODULE = "@deepseek-ai/dsh-client-ui-settings-general";

// 库存分组 id 与子插槽的对应关系。
const STOCK_ITEM_SLOTS = Object.freeze({
  general: "settings.general.item",
  display: "settings.general.group.display.item",
  interaction: "settings.general.group.interaction.item",
  notifications: "settings.general.group.notifications.item",
  data: "settings.general.group.data.item",
  updates: "settings.general.group.updates.item",
});

const CHILD_SLOTS = Object.freeze(Object.values(STOCK_ITEM_SLOTS));
const CHILD_SLOT_SET = new Set(CHILD_SLOTS);

function isExternalWebModule(moduleId) {
  return typeof moduleId === "string" && moduleId.length > 0 && !BUNDLED_WEB_MODULES.has(moduleId);
}

function owns(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

function createGeneralExtensions(ctx) {
  const listeners = new Set();
  const disposers = [];
  let version = 0;
  let disposed = false;

  function notify() {
    if (disposed) return;
    version += 1;
    for (const listener of Array.from(listeners)) {
      try {
        listener();
      } catch {
        // 单个订阅者出错不影响其他订阅者
      }
    }
  }

  function itemIds(slot) {
    if (!CHILD_SLOT_SET.has(slot)) return [];

    const ids = [];
    const seen = new Set();
    for (const entry of liveEntries(ctx, slot)) {
      const id = entry.options.id;
      if (typeof id !== "string" || seen.has(id)) continue;
      if (!isExternalWebModule(entry.module)) continue;
      seen.add(id);
      ids.push(id);
    }
    return ids;
  }

  function groupIds() {
    const ids = [];
    const seen = new Set();
    for (const entry of liveEntries(ctx, STOCK_GROUP_SLOT)) {
      const id = entry.options.id;
      if (typeof id !== "string" || seen.has(id)) continue;

      // 原版通用分组只作为第三方子项的容器。第三方胜出的分组使用它自己的内容。
      if (entry.module === STOCK_SETTINGS_MODULE) {
        if (!owns(STOCK_ITEM_SLOTS, id) || itemIds(STOCK_ITEM_SLOTS[id]).length === 0) continue;
      } else if (!isExternalWebModule(entry.module)) continue;

      seen.add(id);
      ids.push(id);
    }
    return ids;
  }

  function subscribe(listener) {
    if (disposed || typeof listener !== "function") return () => {};
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  function getVersion() {
    return version;
  }

  function track(register, ...args) {
    try {
      const off = register(...args);
      if (typeof off === "function") disposers.push(off);
    } catch {
      // 单个插槽订阅失败时继续尝试其余插槽
    }
  }

  const slots = ctx && ctx.slots;
  if (slots && typeof slots.subscribe === "function") {
    const subscribeSlot = slots.subscribe.bind(slots);
    track(subscribeSlot, STOCK_GROUP_SLOT, notify);
    for (const slot of CHILD_SLOTS) track(subscribeSlot, slot, notify);
  }

  const locale = ctx && ctx.locale;
  if (locale && typeof locale.subscribe === "function") {
    track(locale.subscribe.bind(locale), notify);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const off of disposers.splice(0)) {
      try {
        off();
      } catch {
        // 单个清理失败不影响其余清理
      }
    }
    listeners.clear();
  }

  return {
    api: { groupIds, itemIds, subscribe, getVersion },
    dispose,
  };
}

/**
 * 设置模式（第一轮载体）：专用 main 面板 + 官方 `settings.section.view`。
 * 行为与上一轮逐字节等价，唯一的改动是搬进独立函数。
 * @param ctx - 客户端根上下文。
 */
function applySettingsMode(ctx, mode = MODE_SETTINGS) {
	activeMode = mode;

	installStyles();
	const bridge = makeBridge(ctx);

	// 模式入口：文档根属性、原生桥、目录订阅与初始选择。全部收在一个 effect 里，
	// 插件卸载（ctx 销毁）时原样撤掉，不留全局残留。
	ctx.effect(() => {
		const root = typeof document !== 'undefined' && document !== null ? document.documentElement : null;
		if (root !== null) root.setAttribute(MODE_ATTR, mode);
		const previous = globalThis[SURFACE_GLOBAL];
		globalThis[SURFACE_GLOBAL] = bridge;
		const general = mode === MODE_GENERAL_EXTENSIONS ? createGeneralExtensions(ctx) : null;
		if (general !== null) {
			globalThis[GENERAL_EXTENSIONS_GLOBAL] = general.api;
			state.selected = 'general';
			state.catalog = [];
		}
		let offCatalog = () => {};
		let offLocale = () => {};
		try {
			if (ctx.slots && typeof ctx.slots.subscribe === 'function') {
				offCatalog = ctx.slots.subscribe(SECTION_SLOT, () => { syncCatalog(ctx); });
			}
		} catch (error) { /* 订阅失败：仍然用下面这一次同步结果兜底 */ }
		try {
			// label 可能是 locale thunk（官方 shell 同样订阅 locale 重扫，index.ts:226-233）
			if (ctx.locale && typeof ctx.locale.subscribe === 'function') {
				offLocale = ctx.locale.subscribe(() => { syncCatalog(ctx); });
			}
		} catch (error) { /* 同上 */ }
		syncCatalog(ctx);
		return () => {
			offCatalog();
			offLocale();
			disposeCompatUi();
			if (general !== null) {
				if (globalThis[GENERAL_EXTENSIONS_GLOBAL] === general.api) delete globalThis[GENERAL_EXTENSIONS_GLOBAL];
				general.dispose();
			}
			if (globalThis[SURFACE_GLOBAL] === bridge) delete globalThis[SURFACE_GLOBAL];
			if (root !== null) root.removeAttribute(MODE_ATTR);
			// 卸载后不要把状态留给下一次：ready 必须重新由挂载置真
			state.ready = false;
			state.sectionChosen = false;
			state.selected = '';
			state.closeRequested = false;
			state.catalog = [];
			removeStyles();
		};
	}, PKG + ': native surface mode entry');

	// 专用 main 面板：keyed 槽位 `main` 由 ui-layout 的 root 注册声明；
	// `slots.inject` 等声明就位后才注册，未声明时自己等待（registry.ts:228-290）。
	ctx.effect(() => ctx.slots.inject('main', () => {
		const dispose = ctx.slots.register({ name: 'main', key: MAIN_KEY }, NativePluginSurfaceBody);
		// 先注册、后 select：selectPanel 对未注册 key 抛错（service.ts:72-80）。
		if (mode === MODE_SETTINGS) {
			const cancel = activateSettingsPanel(ctx, bridge);
			return () => { cancel(); dispose(); };
		}
		ensurePanel(ctx);
		return () => { dispose(); };
	}), PKG + ': native surface main panel');
}

/**
 * 读原生注入的设置域目标；未知槽一律返回 null（不猜、不回退到第一条）。
 * @returns {{slot:string,key:string,label:string,section:string}|null} 目标。
 */
function readDomainRequest() {
	const slot = typeof globalThis[DOMAIN_SLOT_GLOBAL] === 'string' ? globalThis[DOMAIN_SLOT_GLOBAL] : '';
	if (!DOMAIN_SLOTS.has(slot)) return null;
	let section = typeof globalThis[DOMAIN_SECTION_GLOBAL] === 'string' ? globalThis[DOMAIN_SECTION_GLOBAL] : '';
	const sectionInjected = globalThis[DOMAIN_SECTION_GLOBAL];
	if (sectionInjected !== null && typeof sectionInjected === 'object'
		&& typeof sectionInjected.section === 'string') {
		section = sectionInjected.section;
	}
	return {
		slot,
		key: typeof globalThis[DOMAIN_KEY_GLOBAL] === 'string' ? globalThis[DOMAIN_KEY_GLOBAL] : '',
		label: typeof globalThis[DOMAIN_LABEL_GLOBAL] === 'string' ? globalThis[DOMAIN_LABEL_GLOBAL] : '',
		section,
		activeSection: readDomainActiveSection()
	};
}

/** 读取 ArkUI 注入的当前真实选中分区（支持字符串 global 或带 activeSection 属性的注入对象）。 */
function readDomainActiveSection() {
	const raw = globalThis[DOMAIN_ACTIVE_SECTION_GLOBAL];
	if (typeof raw === 'string') return raw;
	if (raw !== null && typeof raw === 'object' && typeof raw.activeSection === 'string') return raw.activeSection;
	const request = globalThis[DOMAIN_SECTION_GLOBAL];
	if (request !== null && typeof request === 'object' && typeof request.activeSection === 'string') {
		return request.activeSection;
	}
	return '';
}

/** 本模式的样式：除选中的槽之外全部不可见，选中槽钉到页面左上角。 */
const DOMAIN_CSS = `
html[data-dshm-native-plugin-surface="settings-domain"],
html[data-dshm-native-plugin-surface="settings-domain"] body {
	margin: 0 !important;
	padding: 0 !important;
	overflow: hidden !important;
	background: transparent !important;
}
html[data-dshm-native-plugin-surface="settings-domain"] body * {
	visibility: hidden !important;
}
html[data-dshm-native-plugin-surface="settings-domain"] [data-dshm-domain-target],
html[data-dshm-native-plugin-surface="settings-domain"] [data-dshm-domain-target] * {
	visibility: visible !important;
}
/*
 * 槽的外层 outlet 是调用方（stock）节点，真正的注册项是它下面的
 * [data-slot-item]（每个项自己的 data-plugin 才是注册模块）。只露出
 * data-dshm-domain-item 标中的可露出项，未标记的项继续 display:none，
 * 既不靠肉眼猜节点，也不让隐藏项继续占高度。
 */
html[data-dshm-native-plugin-surface="settings-domain"] [data-dshm-domain-target] > [data-slot-item]:not([data-dshm-domain-item]) {
	display: none !important;
	visibility: hidden !important;
}
/*
 * 嵌套的独立槽不能再跟着父槽画一遍：notice 里嵌着 launcher.notifications，
 * onboarding 步骤里嵌着 models.sign-in，二者都有各自的 WebView。父槽目标子树里
 * 把它们收掉，避免同一份通知 / 登录内容出现两次。
 */
html[data-dshm-native-plugin-surface="settings-domain"] [data-dshm-domain-target] [data-slot="settings.launcher.notifications"],
html[data-dshm-native-plugin-surface="settings-domain"] [data-dshm-domain-target] [data-slot="settings.models.sign-in"] {
	display: none !important;
	visibility: hidden !important;
}
html[data-dshm-native-plugin-surface="settings-domain"] [data-dshm-domain-target] {
	display: block !important;
	position: fixed !important;
	top: 0 !important;
	left: 0 !important;
	right: auto !important;
	bottom: auto !important;
	width: 100% !important;
	max-width: 100% !important;
	height: auto !important;
	max-height: none !important;
	margin: 0 !important;
	padding: 0 !important;
	z-index: 2147483647 !important;
	box-sizing: border-box !important;
}
/* display:contents 的 outlet / item 锚点没有盒，但内部注册内容必须真正可见。 */
html[data-dshm-native-plugin-surface="settings-domain"] [data-dshm-domain-target] [data-slot],
html[data-dshm-native-plugin-surface="settings-domain"] [data-dshm-domain-target] [data-slot-item] {
	visibility: visible !important;
}
/* 分区图标槽：真实宿主是 16vp 图标位，不能套用整列宽度。
 * documentElement 同时承载模式与槽位两个属性，选择器必须是同一元素上的复合条件。 */
html[data-dshm-native-plugin-surface="settings-domain"][data-dshm-domain-slot="settings.section.icon"] [data-dshm-domain-target] {
	display: flex !important;
	align-items: center !important;
	justify-content: center !important;
	width: 16px !important;
	min-width: 0 !important;
	max-width: 16px !important;
	height: 16px !important;
	min-height: 0 !important;
	max-height: 16px !important;
	margin: 0 !important;
	padding: 0 !important;
	overflow: hidden !important;
	line-height: 0 !important;
	box-sizing: border-box !important;
}
html[data-dshm-native-plugin-surface="settings-domain"][data-dshm-domain-slot="settings.section.icon"] [data-dshm-domain-target] * {
	visibility: visible !important;
	min-width: 0 !important;
	min-height: 0 !important;
	max-width: 16px !important;
	max-height: 16px !important;
	margin: 0 !important;
	padding: 0 !important;
	line-height: 0 !important;
	vertical-align: top !important;
	box-sizing: border-box !important;
}
/* 真实内嵌 span / inline SVG：flex 化去掉行盒基线偏移，图标固定在内 0..16。 */
html[data-dshm-native-plugin-surface="settings-domain"][data-dshm-domain-slot="settings.section.icon"] [data-dshm-domain-target] span {
	display: flex !important;
	align-items: center !important;
	justify-content: center !important;
	width: 16px !important;
	height: 16px !important;
	overflow: hidden !important;
}
html[data-dshm-native-plugin-surface="settings-domain"][data-dshm-domain-slot="settings.section.icon"] [data-dshm-domain-target] svg {
	display: block !important;
	width: 16px !important;
	height: 16px !important;
	max-width: 16px !important;
	max-height: 16px !important;
	flex: none !important;
}
html[data-dshm-native-plugin-surface="settings-domain"]::-webkit-scrollbar,
html[data-dshm-native-plugin-surface="settings-domain"] body::-webkit-scrollbar {
	display: none !important;
}
`;

/** 登记本模式的样式表（按 id 幂等；页面卸载时摘掉）。 */
function installDomainStyles() {
	if (typeof document === 'undefined' || document === null || document.head === null) return;
	if (document.getElementById(DOMAIN_CSS_ID) !== null) return;
	const style = document.createElement('style');
	style.id = DOMAIN_CSS_ID;
	style.setAttribute('data-plugin', PKG);
	style.textContent = DOMAIN_CSS;
	document.head.appendChild(style);
}

/** 摘除本模式的样式表。 */
function removeDomainStyles() {
	if (typeof document === 'undefined' || document === null) return;
	const style = document.getElementById(DOMAIN_CSS_ID);
	if (style !== null) style.remove();
}

/**
 * 预检模式的样式：整页不可见、透明底即可。预检页只读注册表，不渲染任何槽内容，
 * 因此不需要也不应该把某个 DOM 子树放出来。
 */
const DOMAIN_REGISTRY_CSS_ID = PKG + '/SettingsDomainRegistry.css';
const DOMAIN_REGISTRY_CSS = `
html[data-dshm-native-plugin-surface="settings-domain-registry"],
html[data-dshm-native-plugin-surface="settings-domain-registry"] body {
	margin: 0 !important;
	padding: 0 !important;
	overflow: hidden !important;
	background: transparent !important;
}
html[data-dshm-native-plugin-surface="settings-domain-registry"] body * {
	visibility: hidden !important;
}
`;

/** 登记预检样式（按 id 幂等；卸载时摘掉）。 */
function installDomainRegistryStyles() {
	if (typeof document === 'undefined' || document === null || document.head === null) return;
	if (document.getElementById(DOMAIN_REGISTRY_CSS_ID) !== null) return;
	const style = document.createElement('style');
	style.id = DOMAIN_REGISTRY_CSS_ID;
	style.setAttribute('data-plugin', PKG);
	style.textContent = DOMAIN_REGISTRY_CSS;
	document.head.appendChild(style);
}

/** 摘除预检样式。 */
function removeDomainRegistryStyles() {
	if (typeof document === 'undefined' || document === null) return;
	const style = document.getElementById(DOMAIN_REGISTRY_CSS_ID);
	if (style !== null) style.remove();
}

/**
 * 模块名归一化：stock 台账用 `dsh-client-*`（不带 scope），注册表里的
 * `entry.module` 通常带 `@deepseek-ai/`。两处只在比较时归一，不改 DOM 上的原值。
 * @param module - 注册项的模块名。
 * @returns 去掉第一方 scope 的模块名。
 */
function normalizeDomainModule(module) {
	const text = typeof module === 'string' ? module : '';
	return text.startsWith('@deepseek-ai/') ? text.slice('@deepseek-ai/'.length) : text;
}

/**
 * 该注册项是否由**原生已经复刻**的模块提供（例如设置壳自己的 header / close /
 * trigger，或原生远程连接已重写的正文）。这些项再画一遍会与原生控件重复。
 * @param slot - 槽位 id。
 * @param module - 注册项模块名。
 * @returns 应排除时为 true。
 */
function isDomainExcludedEntry(slot, module) {
	const owner = DOMAIN_SLOT_EXCLUDED_MODULE[slot];
	if (typeof owner !== 'string' || owner.length === 0) return false;
	const normalized = normalizeDomainModule(module);
	return normalized === owner || normalized.startsWith(owner + '/');
}

/**
 * 一个槽位当前**真实生效且应当露出**的注册项（`entriesOfSlot` 是每格赢家）。
 * 只排除原生已复刻的模块；stock 功能包（account / models / connectors 等）注册的
 * 原版内容照常保留，不能因为“不是第三方包名”就把原版 UI 砍掉。
 * @param ctx - 客户端根上下文。
 * @param slot - 槽位 id。
 * @returns StoredEntry 数组（永不 null）。
 */
function domainRegisteredEntries(ctx, slot) {
	let entries = [];
	try {
		entries = typeof ctx.slots.entriesOfSlot === 'function' ? (ctx.slots.entriesOfSlot(slot) || []) : [];
	} catch (error) {
		entries = [];
	}
	const rows = [];
	for (const entry of entries) {
		const module = entry !== null && entry !== undefined && typeof entry.module === 'string' ? entry.module : '';
		if (module.length === 0 || isDomainExcludedEntry(slot, module)) continue;
		rows.push(entry);
	}
	return rows;
}

/** 一个注册项的稳定键：keyed 槽取 `options.key`，list 槽取 `options.id`。 */
function domainEntryKey(entry, preferId = false) {
	const options = entry !== null && entry !== undefined ? entry.options : undefined;
	if (options === null || options === undefined) return '';
	if (preferId !== true && typeof options.key === 'string' && options.key.length > 0) return options.key;
	return typeof options.id === 'string' ? options.id : '';
}

/**
 * 本槽位在当前请求下要展示的真实注册项。
 * · `settings.section.icon` 按原版分区 id（`options.id`）选行；
 * · keyed 槽优先按 `options.key` 精确匹配，匹配不到时保留全部（DOM 再按卡内文本选）；
 * · 其它 list / single 槽保留所有未被原生复刻的注册项。
 * @param ctx - 客户端根上下文。
 * @param request - 原生目标（slot/key/label/section）。
 * @returns StoredEntry 数组。
 */
function domainRequestEntries(ctx, request) {
	const rows = domainRegisteredEntries(ctx, request.slot);
	if (request.slot === 'settings.section.icon') {
		if (request.section.length === 0) return rows;
		return rows.filter((entry) => domainEntryKey(entry, true) === request.section);
	}
	if (request.key.length === 0) return rows;
	const wanted = request.key.toLowerCase();
	const exact = rows.filter((entry) => domainEntryKey(entry).toLowerCase() === wanted);
	// keyed 槽（provider-card）按 key 分发：请求的 key 没有注册项时该卡片本就不渲染
	// 任何插件内容，绝不能退回全部注册项（否则会命中别的 key 的 outlet）。
	if (request.slot === 'settings.models.provider-card') return exact;
	return exact.length > 0 ? exact : rows;
}

/**
 * 注册表预检快照：只报槽 id、可露出项数与 key（不含内容、资源和用户数据）。
 * @param ctx - 客户端根上下文。
 * @returns `{ready, slots:[{slot,count,keys}], error}`。
 */
function domainRegistrySnapshot(ctx) {
	const slots = [];
	for (const slot of DOMAIN_SLOTS) {
		// 工厂槽不是 `entriesOfSlot` 的注册项；它的原生投影由 DesktopConnectorAccountView 承担。
		if (slot === 'connector.account') continue;
		const entries = domainRegisteredEntries(ctx, slot);
		const keys = [];
		for (const entry of entries) {
			const key = domainEntryKey(entry, slot === 'settings.section.icon').trim();
			if (key.length === 0 || key.length > DOMAIN_REGISTRY_MAX_KEY_CHARS) continue;
			if (keys.indexOf(key) >= 0) continue;
			keys.push(key);
			if (keys.length >= DOMAIN_REGISTRY_MAX_KEYS) break;
		}
		// count 是**真实注册项数**，不是 key 数：single / list 槽的注册项可以没有
		// id/key（例如 stock launcher / custom section），它们仍然必须让原生挂载。
		slots.push({ slot, count: entries.length, keys });
	}
	return { ready: true, slots, error: '' };
}

/**
 * 预检模式入口：不注册任何槽位、不切面板、不打开设置窗口，只读真实注册表。
 * 原生侧看到 `ready` 后才按槽挂内容 ArkWeb；预检页自己永远 1vp 透明。
 * @param ctx - 客户端根上下文。
 */
function applySettingsDomainRegistryMode(ctx) {
	activeMode = MODE_SETTINGS_DOMAIN_REGISTRY;
	installDomainRegistryStyles();
	const root = typeof document !== 'undefined' && document !== null ? document.documentElement : null;
	if (root !== null) root.setAttribute(MODE_ATTR, MODE_SETTINGS_DOMAIN_REGISTRY);
	globalThis[DOMAIN_REGISTRY_GLOBAL] = { snapshot: () => domainRegistrySnapshot(ctx) };
	ctx.effect(() => () => {
		if (globalThis[DOMAIN_REGISTRY_GLOBAL] !== undefined) delete globalThis[DOMAIN_REGISTRY_GLOBAL];
		if (root !== null) root.removeAttribute(MODE_ATTR);
		removeDomainRegistryStyles();
	}, PKG + ': settings domain registry entry');
}

/** 一个 DOM 节点是否有可露出的语义内容（空 `[data-slot]` / `[data-slot-item]` 包装不算）。 */
function domainNodeHasContent(node) {
	if (node === null || node === undefined) return false;
	if ((node.textContent || '').trim().length > 0) return true;
	let elements = [];
	try {
		elements = Array.from(node.querySelectorAll('*'));
	} catch (error) {
		return false;
	}
	for (const element of elements) {
		const tag = typeof element.tagName === 'string' ? element.tagName.toUpperCase() : '';
		if (tag === 'STYLE' || tag === 'SCRIPT' || tag === 'TEMPLATE') continue;
		if (element.getAttribute('hidden') !== null) continue;
		if (element.getAttribute('data-slot') !== null || element.getAttribute('data-slot-item') !== null) continue;
		if (element.getAttribute('aria-hidden') === 'true') continue;
		return true;
	}
	return false;
}


/**
 * 分区正文：只把原版 `settings.section.view` 的一个分区挂进专用 main 面板。
 * 分区内部的 `renderSlot(...)` 仍由原版组件按自己的 DOM 结构分发。
 * @param props - `{renderFactorySlot}`。
 * @returns 分区正文节点；缺渲染器或渲染抛错时为 null。
 */
function SettingsDomainSectionBody(props) {
	try {
		if (typeof props.renderFactorySlot !== 'function' || domainSectionId.length === 0) return null;
		return props.renderFactorySlot(SECTION_VIEW_FACTORY, { id: domainSectionId, close: () => {} }, { fallback: null });
	} catch (error) {
		return null;
	}
}

/**
 * 选中原版设置壳里的分区导航行。
 * @param ctx - 客户端根上下文（读 `settings.section` 注册顺序）。
 * @param id - 原版分区 id。
 */
/** 真实 SettingsRoot modal（portal 到 body 的 role=dialog 面板）；未打开时返回 null。 */
function domainSettingsDialog() {
	if (typeof document === 'undefined' || document === null) return null;
	return document.querySelector('[role="dialog"][data-shortcut-modal="settings"]');
}

/**
 * 在真实 settings modal 的导航里按 SettingsRoot 的渲染顺序绑定分区按钮。
 * SettingsRoot 按 `options.order` 稳定排序 `settings.section` 注册项并为每个 id 渲染
 * 一个 nav button；这里用同一排序与下标绑定，modal 缺失 / 行数不符时返回 undefined，
 * 绝不回落到 document 全局查找。
 */
function domainSectionIds(ctx) {
	try {
		const entries = ctx !== null && ctx !== undefined && ctx.slots !== null && ctx.slots !== undefined
			&& typeof ctx.slots.entries === 'function' ? (ctx.slots.entries(SECTION_SLOT) || []) : [];
		return entries.map((entry, at) => {
			const options = entry !== null && entry !== undefined ? entry.options : undefined;
			return {
				id: options !== null && options !== undefined && typeof options.id === 'string' ? options.id : '',
				order: options !== null && options !== undefined && typeof options.order === 'number' ? options.order : 0,
				at,
			};
		}).sort((left, right) => left.order - right.order || left.at - right.at).map((item) => item.id);
	} catch (error) { return []; }
}

function domainSectionButton(ctx, id) {
	if (typeof id !== 'string' || id.length === 0) return undefined;
	const modal = domainSettingsDialog();
	if (modal === null) return undefined;
	const nav = modal.querySelector(':scope > nav');
	if (nav === null) return undefined;
	const rows = Array.from(nav.querySelectorAll('button'));
	if (rows.length === 0) return undefined;
	const sortedIds = domainSectionIds(ctx);
	if (rows.length !== sortedIds.length) return undefined;
	const index = sortedIds.indexOf(id);
	if (index < 0) return undefined;
	return rows[index];
}

/**
 * settings.section.icon 在原版设置壳里应当处于 active 的分区：
 * 首选 ArkUI 注入的真实当前选中行 request.activeSection；它缺失或不再注册时，
 * 才退回仍然注册的目标分区 request.section（另一个安全导航行）；都没有则留空，
 * 由原版按自己的默认 activeId 渲染。
 */
function domainIconDesiredSection(ctx, request) {
	const ids = domainSectionIds(ctx);
	const active = request !== null && request !== undefined && typeof request.activeSection === 'string'
		? request.activeSection : '';
	if (active.length > 0 && ids.indexOf(active) >= 0) return active;
	const target = request !== null && request !== undefined && typeof request.section === 'string'
		? request.section : '';
	if (target.length > 0 && ids.indexOf(target) >= 0) return target;
	return '';
}

/**
 * 通过随包安全交接入口 __DSHM_OPEN_WORKSPACE_SETTINGS__ 让原版设置壳的 activeId
 * 落到期望分区（入口自身校验分区仍注册，并调用 shellInstance.actions.openSection）。
 * 这里绝不点击导航按钮或任意未知按钮；入口不存在 / 未接受时返回 false，由调用方
 * 继续走原有账号菜单打开设置壳并保留原版默认选中行。
 */
function alignDomainIconSection(ctx, request, domain) {
	const ids = domainSectionIds(ctx);
	const active = request !== null && request !== undefined && typeof request.activeSection === 'string'
		? request.activeSection : '';
	const hasActive = active.length > 0 && ids.indexOf(active) >= 0;
	const desired = domainIconDesiredSection(ctx, request);
	const modal = domainSettingsDialog();
	if (desired.length === 0) return modal !== null;
	if (modal !== null) {
		const current = domainSectionButton(ctx, desired);
		if (current !== undefined && current.getAttribute('aria-current') === 'true') return true;
	}
	// 没有可用的真实 activeSection 时只做一次安全的默认落位（原版默认行或目标分区），
	// 之后保留原版自己的选中状态，不反复强行改回。
	if (!hasActive && domain !== null && domain !== undefined && domain.iconFallbackApplied === true) {
		return modal !== null;
	}
	const handoff = globalThis.__DSHM_OPEN_WORKSPACE_SETTINGS__;
	if (typeof handoff !== 'function') return modal !== null;
	const now = Date.now();
	if (domain !== null && domain !== undefined) {
		if (domain.sectionSelectId === desired && now - domain.sectionSelectAt < DOMAIN_PROBE_INTERVAL_MS * 3) {
			return true;
		}
		domain.sectionSelectId = desired;
		domain.sectionSelectAt = now;
	}
	let applied = false;
	try {
		applied = handoff(desired) === true;
	} catch (error) {
		applied = false;
	}
	if (applied && !hasActive && domain !== null && domain !== undefined) {
		domain.iconFallbackApplied = true;
	}
	return applied || modal !== null;
}

/** 账号菜单触发钮：精确限定在 stock `settings.launcher` 槽内的 aria-haspopup=menu 按钮。 */
function domainAccountMenuTrigger() {
	if (typeof document === 'undefined' || document === null) return null;
	const launcher = document.querySelector('[data-slot="settings.launcher"]');
	if (launcher === null) return null;
	const buttons = Array.from(launcher.querySelectorAll('button[aria-haspopup="menu"]'));
	return buttons.length === 1 ? buttons[0] : null;
}

/**
 * 账号菜单里的设置项：按原版 `settings.account` 字典的 `settings` 文案精确匹配
 * 菜单项可见 label（span 且非 aria-hidden），不写死语言、不点登录/其它项。
 */
function domainAccountMenuSettingsItem(ctx) {
	if (typeof document === 'undefined' || document === null) return null;
	let label = '';
	try {
		if (ctx.locale !== null && ctx.locale !== undefined && typeof ctx.locale.bind === 'function') {
			const value = ctx.locale.bind('settings.account')('settings');
			if (typeof value === 'string') label = value.trim().toLowerCase();
		}
	} catch (error) { label = ''; }
	if (label.length === 0) return null;
	const matches = [];
	const menus = Array.from(document.querySelectorAll('[role="menu"]'));
	for (const menu of menus) {
		for (const item of Array.from(menu.querySelectorAll('button[role="menuitem"]'))) {
			const spans = Array.from(item.querySelectorAll(':scope > span')).filter((span) => span.getAttribute('aria-hidden') !== 'true');
			const text = spans.length > 0
				? spans.map((span) => (span.textContent || '').trim().toLowerCase()).join(' ')
				: (item.textContent || '').trim().toLowerCase();
			if (text !== label) continue;
			matches.push(item);
		}
	}
	return matches.length === 1 ? matches[0] : null;
}

/**
 * 用真实 WebUI 入口打开设置 modal：先点账号菜单触发钮，再点原版 settings 菜单项。
 * 只在没有 modal 时动作；菜单已展开时不重复点触发钮，点击间隔受轮询节流。
 */
function openSettingsSurface(ctx, domain) {
	if (typeof document === 'undefined' || document === null) return;
	if (domainSettingsDialog() !== null) return;
	const state = domain !== null && domain !== undefined ? domain : null;
	const now = Date.now();
	const item = domainAccountMenuSettingsItem(ctx);
	if (item !== null) {
		if (state !== null && now - state.openItemAt < DOMAIN_PROBE_INTERVAL_MS * 4) return;
		if (state !== null) state.openItemAt = now;
		item.click();
		return;
	}
	const trigger = domainAccountMenuTrigger();
	if (trigger === null) return;
	if (trigger.getAttribute('aria-expanded') === 'true') return;
	if (state !== null && now - state.openTriggerAt < DOMAIN_PROBE_INTERVAL_MS * 4) return;
	if (state !== null) state.openTriggerAt = now;
	trigger.click();
}

/** 原版 Connectors 页签的本地化标题（由原版字典给，不在这里写死中文）。 */
function connectorTabLabel(ctx) {
	try {
		if (ctx.locale === null || ctx.locale === undefined || typeof ctx.locale.bind !== 'function') return '';
		const text = ctx.locale.bind('connectors')('title');
		return typeof text === 'string' ? text : '';
	} catch (error) {
		return '';
	}
}

/** 切到原版插件管理器的 Connectors 页签（按精确标题，其次按已知词根兜底）。 */
function openConnectorTab(ctx) {
	if (typeof document === 'undefined' || document === null) return;
	const host = document.querySelector('[data-plugin-header-part="tabs"]');
	const tabs = host !== null ? Array.from(host.querySelectorAll('button, [role="tab"]')) : [];
	const wanted = connectorTabLabel(ctx).trim().toLowerCase();
	for (const tab of tabs) {
		const text = (tab.textContent || '').trim().toLowerCase();
		if (text.length === 0) continue;
		if ((wanted.length > 0 && (text === wanted || text.includes(wanted)))
			|| /connector|连接器|コネクタ|커넥터/.test(text)) {
			tab.click();
			return;
		}
	}
}

/**
 * 精确选中目标槽的 DOM 节点（返回 outlet 与被选中的第三方 item）。
 *
 * 依据是**真实注册表 + scoped-slots 的 DOM 合同**：
 *   · `single` / `keyed`：`[data-slot="<id>"]` 自己的 `data-plugin` 就是注册模块；
 *     只有该模块在当前可露出注册项集合里才命中，调用方兜底/空态一律不算；
 *   · `list`：outer outlet 属于调用方（stock），真正的注册项是它下面的
 *     `[data-slot-item]`，逐项按 `data-plugin` 过滤，绝不把 stock 内建项一起露出；
 *   · `settings.section.icon`：先在原版导航行里定位该分区，再用同一套 item 过滤。
 *
 * @param ctx - 客户端根上下文。
 * @param request - 原生目标。
 * @returns `{node, items}`；没有真实第三方内容时为 null。
 */
function domainTargetNode(ctx, request) {
	const entries = domainRequestEntries(ctx, request);
	if (entries.length === 0) return null;
	const modules = new Set();
	for (const entry of entries) {
		if (typeof entry.module === 'string' && entry.module.length > 0) modules.add(entry.module);
	}
	if (modules.size === 0) return null;
	const selector = '[data-slot="' + request.slot + '"]';
	const itemsOf = (node) => {
		if (node === null) return [];
		const children = Array.from(node.children || []);
		return children.filter((child) => child.getAttribute('data-slot-item') !== null
			&& modules.has(child.getAttribute('data-plugin') || ''));
	};
	if (request.slot === 'settings.section.icon') {
		if (typeof request.section !== 'string' || request.section.length === 0) return null;
		const row = domainSectionButton(ctx, request.section);
		if (row === undefined) return null;
		const outlet = row.querySelector(selector);
		if (outlet === null) return null;
		const items = itemsOf(outlet);
		return items.length > 0 ? { node: items[0], items } : null;
	}
	const nodes = Array.from(document.querySelectorAll(selector));
	if (nodes.length === 0) return null;
	if (request.slot === 'settings.models.provider-card') {
		// keyed 槽：注册项已按真实 options.key（adapterNs）精确过滤；DOM 侧只接受
		// 卡内有元素文本精确等于请求 key / label 的唯一卡片，不做子串或首个兜底。
		const wantedTexts = [request.key.toLowerCase(), request.label.toLowerCase()]
			.filter((value) => value.length > 0);
		if (wantedTexts.length === 0) return null;
		const cardOf = (node) => node.closest('li, [data-connector-account], [data-settings-provider]');
		const eligible = nodes.filter((node) => {
			const card = cardOf(node);
			return card !== null && (modules.has(node.getAttribute('data-plugin') || '') || itemsOf(node).length > 0);
		});
		const matched = eligible.filter((node) => {
			const card = cardOf(node);
			if (card === null) return false;
			const elements = Array.from(card.querySelectorAll('span, div, p, strong, b, label, button, h1, h2, h3, h4, h5, h6'));
			return elements.some((element) => {
				const text = (element.textContent || '').trim().toLowerCase();
				return text.length > 0 && wantedTexts.indexOf(text) >= 0;
			});
		});
		const unique = [];
		for (const node of matched) {
			const card = cardOf(node);
			if (!unique.some((seen) => cardOf(seen) === card)) unique.push(node);
		}
		if (unique.length !== 1) return null;
		const items = itemsOf(unique[0]);
		return items.length > 0 ? { node: unique[0], items } : { node: unique[0], items: [] };
	}
	for (const node of nodes) {
		const items = itemsOf(node);
		if (items.length > 0) return { node, items };
		const owner = node.getAttribute('data-plugin') || '';
		if (owner.length > 0 && modules.has(owner)) return { node, items: [] };
	}
	return null;
}

/**
 * 给命中节点打标记（同一时刻只保留一个目标）。
 * list 槽额外给可露出的 `[data-slot-item]` 打 item 标记，CSS 只放行这些项。
 * 最后把目标视口左上角钉到页面原点。
 * @param target - `{node, items}`。
 */
function markDomainTarget(target) {
	const previous = document.querySelectorAll('[data-dshm-domain-target]');
	for (const row of previous) {
		row.removeAttribute('data-dshm-domain-target');
		// 只撤销本模式自己施加的位移，原版节点自己的 transform 不动。
		if (row.getAttribute('data-dshm-domain-moved') === '1') {
			row.style.removeProperty('transform');
			row.removeAttribute('data-dshm-domain-moved');
		}
	}
	const previousItems = document.querySelectorAll('[data-dshm-domain-item]');
	for (const row of previousItems) row.removeAttribute('data-dshm-domain-item');
	const node = target.node;
	for (const item of target.items) item.setAttribute('data-dshm-domain-item', '');
	if (node.getAttribute('data-dshm-domain-moved') === '1') {
		node.style.removeProperty('transform');
		node.removeAttribute('data-dshm-domain-moved');
	}
	node.setAttribute('data-dshm-domain-target', '');
	const box = node.getBoundingClientRect();
	// 祖先若带 transform / 居中布局，fixed 会相对该祖先定位；用实测视口坐标把它移回原点。
	node.style.setProperty('transform', 'translate(' + (-box.left) + 'px,' + (-box.top) + 'px)', 'important');
	node.setAttribute('data-dshm-domain-moved', '1');
}


/**
 * 周期探针：驱动原版页面就位、选中目标、测量高度并发布快照。
 * @param ctx - 客户端根上下文。
 * @param request - 原生目标。
 * @param domain - 本页状态（直接写快照）。
 */
function startDomainProbe(ctx, request, domain) {
	const started = Date.now();
	let timer = 0;
	let observer = null;
	let targetSeenAt = 0;
	const stop = () => { if (timer !== 0) { window.clearInterval(timer); timer = 0; } };
	const publish = (target) => {
		const node = target.node;
		const items = target.items;
		const contentNodes = items.length > 0 ? items : [node];
		const empty = contentNodes.every((item) => !domainNodeHasContent(item));
		const rect = node.getBoundingClientRect();
		const measured = Math.ceil(Math.max(rect.height, node.scrollHeight));
		domain.ready = true;
		domain.empty = empty;
		domain.height = empty ? 0 : Math.min(Math.max(measured, 0), DOMAIN_MAX_HEIGHT);
		domain.error = '';
	};
	const refresh = () => {
		const next = domainTargetNode(ctx, request);
		if (next === null) {
			domain.ready = true;
			domain.empty = true;
			domain.height = 0;
			domain.error = 'slot-not-rendered';
			return;
		}
		markDomainTarget(next);
		publish(next);
	};
	const watch = (target) => {
		if (typeof ResizeObserver !== 'function') return;
		try {
			// 内容尺寸变化时重选一次：list 槽新增 / 移除 action 后，新 item 也能被精确标记，
			// 而不是继续用第一次的 item 集合。
			observer = new ResizeObserver(() => { try { refresh(); } catch (error) { /* 节点已卸载 */ } });
			observer.observe(target.node);
		} catch (error) { observer = null; }
	};
	const tick = () => {
		try {
			if (domainRequestEntries(ctx, request).length === 0) {
				// 内容页的插件注册可能晚于模式入口；有界等待，超时再如实报空。
				if (Date.now() - started > DOMAIN_PROBE_TIMEOUT_MS) {
					domain.ready = true;
					domain.empty = true;
					domain.height = 0;
					domain.error = 'slot-unregistered';
					stop();
				}
				return;
			}
			if (request.slot === 'settings.section.icon') {
				// 图标槽按注入的真实当前选中行决定 active，不再点击导航行强制点亮目标图标。
				request.activeSection = readDomainActiveSection();
				if (!alignDomainIconSection(ctx, request, domain)) openSettingsSurface(ctx, domain);
			} else if (DOMAIN_MODAL_SLOTS.has(request.slot)) openSettingsSurface(ctx, domain);
			else if (DOMAIN_CONNECTOR_SLOTS.has(request.slot)) openConnectorTab(ctx);
			const target = domainTargetNode(ctx, request);
			if (target !== null) {
				targetSeenAt = Date.now();
				markDomainTarget(target);
				publish(target);
				if (request.slot === 'settings.section.icon') {
					// 图标页不重载：保持探针，activeSection 由 ArkUI 注入更新时继续对齐 active。
					return;
				}
				watch(target);
				stop();
				return;
			}
			const missingSince = targetSeenAt > 0 ? targetSeenAt : started;
			if (Date.now() - missingSince > DOMAIN_PROBE_TIMEOUT_MS) {
				domain.ready = true;
				domain.empty = true;
				domain.height = 0;
				domain.error = request.slot === 'settings.models.sign-in' ? 'sign-in-not-active' : 'slot-not-rendered';
				stop();
			}
		} catch (error) {
			domain.ready = true;
			domain.empty = true;
			domain.height = 0;
			domain.error = 'probe-failed';
			stop();
		}
	};
	timer = window.setInterval(tick, DOMAIN_PROBE_INTERVAL_MS);
	tick();
	ctx.effect(() => () => {
		stop();
		if (observer !== null) { try { observer.disconnect(); } catch (error) { /* 已卸载 */ } }
	}, PKG + ': settings domain probe');
}

/**
 * 设置域槽位模式入口。
 * @param ctx - 客户端根上下文。
 */
function applySettingsDomainMode(ctx) {
	activeMode = MODE_SETTINGS_DOMAIN;
	installStyles();
	installDomainStyles();
	const root = typeof document !== 'undefined' && document !== null ? document.documentElement : null;
	if (root !== null) root.setAttribute(MODE_ATTR, MODE_SETTINGS_DOMAIN);
	const request = readDomainRequest();
	if (root !== null) {
		if (request !== null) root.setAttribute(DOMAIN_SLOT_ATTR, request.slot);
		else root.removeAttribute(DOMAIN_SLOT_ATTR);
	}
	const domain = {
		slot: request !== null ? request.slot : '',
		key: request !== null ? request.key : '',
		ready: request === null,
		empty: true,
		height: 0,
		error: request === null ? 'invalid-slot' : '',
		openTriggerAt: 0,
		openItemAt: 0,
		sectionSelectId: '',
		sectionSelectAt: 0,
		iconFallbackApplied: false
	};
	globalThis[DOMAIN_BRIDGE_GLOBAL] = { snapshot: () => ({
		slot: domain.slot,
		key: domain.key,
		ready: domain.ready === true,
		empty: domain.empty === true,
		height: domain.height,
		error: domain.error
	}) };
	ctx.effect(() => () => {
		if (globalThis[DOMAIN_BRIDGE_GLOBAL] !== undefined) delete globalThis[DOMAIN_BRIDGE_GLOBAL];
		if (root !== null) { root.removeAttribute(MODE_ATTR); root.removeAttribute(DOMAIN_SLOT_ATTR); }
		removeDomainStyles();
		removeStyles();
	}, PKG + ': settings domain mode entry');
	if (request === null) return;

	const section = DOMAIN_SECTION_ROUTES[request.slot];
	if (section !== undefined) {
		domainSectionId = section;
		ctx.effect(() => ctx.slots.inject('main', () => {
			const dispose = ctx.slots.register({ name: 'main', key: DOMAIN_MAIN_KEY }, SettingsDomainSectionBody);
			try {
				if (ctx.layout !== null && ctx.layout !== undefined && typeof ctx.layout.selectPanel === 'function') {
					ctx.layout.selectPanel(DOMAIN_MAIN_KEY);
				}
			} catch (error) { /* 选择失败由探针超时如实报空，不阻断页面 */ }
			return () => { dispose(); };
		}), PKG + ': settings domain section panel');
	} else if (DOMAIN_CONNECTOR_SLOTS.has(request.slot)) {
		try {
			if (ctx.layout !== null && ctx.layout !== undefined && typeof ctx.layout.selectPanel === 'function') {
				ctx.layout.selectPanel('plugins');
			}
		} catch (error) { /* 同上：保留探针的明确失败出口 */ }
	}
	startDomainProbe(ctx, request, domain);
}

/**
 * 右坞模式（第二轮载体）：保持 WebUI 原页，只让上游 `rightbar` 显示。
 *
 * 顺序是硬的，不能反：
 *   1. 用既有交接口让目标会话在 WebUI 上屏（否则 `actionsFor` 永远 undefined，
 *      `openTabIn` 静默 no-op，`openTab` 直接抛 `no session surface is mounted`）；
 *   2. 有界等待会话被 adopt（首帧 30–60s 解包窗口之外通常 < 1s）；
 *   3. `actions.setExpanded(sessionId,true)` + `openTabIn(sessionId, kind)`；
 *   4. 有界复查 `[data-sidebar-right-panel][data-sidebar-right-session]` 上屏后才置 ready。
 * 任一环超时：`snapshot().error` 给出原因，`ready` 保持 false，定时器立刻停。
 *
 * @param ctx - 客户端根上下文。
 */
const MODE_FILE_ACTIONS = 'file-actions';

/** 文件动作路径：非空绝对路径（POSIX 或盘符），无控制字符，≤4096。 */
function fileActionPathValid(value) {
	return typeof value === 'string' && value.length <= 4096
		&& /^(?:\/|[A-Za-z]:[\\/])/.test(value) && !/[\u0000-\u001f\u007f]/.test(value);
}

function readFileActionRow() {
	const value = globalThis.__DSHM_NATIVE_PLUGIN_FILE_ACTION_TARGET__;
	const sessionId = readSessionId();
	const absolute = fileActionPathValid;
	if (!isRecord(value) || sessionId.length === 0 || !absolute(value.path) || typeof value.isDir !== 'boolean'
		|| (value.root !== '' && value.root !== undefined && !absolute(value.root))) return null;
	return { path: value.path, root: value.root || undefined, sessionId, isDir: value.isDir };
}

function fileActionApplies(action, row, requireRun = true) {
	if (!action || typeof action.id !== 'string' || action.id.length === 0
		|| (requireRun && typeof action.run !== 'function')
		|| (row.isDir && action.dirs !== true)) return false;
	try {
		return typeof action.when !== 'function' || action.when(row) === true;
	} catch (error) {
		return false;
	}
}

function fileActionLabel(action) {
	try {
		const label = typeof action.label === 'function' ? action.label() : action.label;
		return typeof label === 'string' && label.trim() ? label : action.id;
	} catch (error) {
		return action.id;
	}
}

/** 公共文件动作执行器：同步/异步只完成一次；原右键菜单与行内按钮共用同一 runner。 */
function runFileAction(action, target, fail, done) {
	let ended = false;
	const finish = error => {
		if (ended) return;
		ended = true;
		done(error);
	};
	const reject = error => {
		try { fail(error !== null && typeof error === 'object' ? error.message : undefined); } catch (failure) { /* 失败回调异常不阻断收敛 */ }
		finish(error);
	};
	try {
		const outcome = action.run({ ...target, fail });
		Promise.resolve(outcome).then(() => finish(undefined), reject);
	} catch (error) {
		reject(error);
	}
}

/* R262 · file-actions 原版图标桥（窄范围）：合法 ReactNode / `(size) => ReactNode`(14) 在严格 detached
 * HTML document 的单个惰性 React root 中按小批渲染普通单 `<svg>` 与静态基本图元（属性显式 allowlist），
 * 封成 `data:image/svg+xml;base64,...`（≤ 12 KiB）；其余省略 iconData，完整净化仍由 ArkUI desktopPluginSvg 负责。 */
const FILE_ACTION_ICON_SIZE = 14, FILE_ACTION_ICON_PREFIX = 'data:image/svg+xml;base64,', FILE_ACTION_ICON_MAX_DATA = 12 * 1024;
const FILE_ACTION_ICON_BATCH = 4, FILE_ACTION_ICON_SVG_NS = 'http://www.w3.org/2000/svg';
const FILE_ACTION_ICON_TAGS = new Set(['svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon']);
const FILE_ACTION_ICON_ATTRS = new Set(('viewbox width height fill stroke stroke-width stroke-linecap stroke-linejoin '
	+ 'stroke-miterlimit stroke-dasharray stroke-dashoffset fill-rule clip-rule opacity fill-opacity stroke-opacity '
	+ 'transform vector-effect d points x y x1 x2 y1 y2 cx cy r rx ry class aria-hidden focusable role').split(' '));
const FILE_ACTION_ICON_COLOR = /^(?:#[0-9a-f]{3,4}|#[0-9a-f]{6}|#[0-9a-f]{8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\))$/i;
const FILE_ACTION_ICON_UNSAFE = /url\s*\(|(?:https?|ftp|file|blob|data|javascript)\s*:|@import|:\/\/|(?:^|[\s("'])\/\/|\\/i;

function fileActionIconColors(menuIcon) {
	let rootStyle = null, bodyStyle = null;
	try {
		if (typeof getComputedStyle === 'function' && document?.documentElement) rootStyle = getComputedStyle(document.documentElement);
	} catch (error) { /* 无 root 样式 */ }
	try {
		if (typeof getComputedStyle === 'function' && document?.body) bodyStyle = getComputedStyle(document.body);
	} catch (error) { /* 无 body 样式 */ }
	const pickToken = name => {
		for (const style of [rootStyle, bodyStyle]) {
			if (!style || typeof style.getPropertyValue !== 'function') continue;
			try {
				const value = String(style.getPropertyValue(name) || '').trim();
				if (FILE_ACTION_ICON_COLOR.test(value)) return value;
			} catch (error) { /* 忽略无效样式 */ }
		}
		return '';
	};
	const primaryToken = pickToken(menuIcon === true ? '--dsw-alias-menu-icon' : '--dsw-alias-label-primary');
	const tertiaryToken = menuIcon === true ? primaryToken : pickToken('--dsw-alias-label-tertiary');
	let fallbackColor = '';
	try { if (rootStyle && typeof rootStyle.color === 'string') fallbackColor = rootStyle.color.trim(); } catch (error) { /* 无 fallback */ }
	if (!FILE_ACTION_ICON_COLOR.test(fallbackColor)) {
		try {
			const bodyColor = bodyStyle && typeof bodyStyle.color === 'string' ? bodyStyle.color.trim() : '';
			if (FILE_ACTION_ICON_COLOR.test(bodyColor)) fallbackColor = bodyColor;
		} catch (error) { /* 无 fallback */ }
	}
	const primary = primaryToken || fallbackColor;
	const tertiary = tertiaryToken || primary;
	return { primary, tertiary };
}
/** 只替换 fill / stroke 属性值里的 currentColor 词，固定色和混色图标的其它路径保持原样。 */
function fileActionIconTint(xml, color) {
	if (!color) return xml;
	return xml.replace(/(\b(?:fill|stroke)\s*=\s*)(["'])([^"']*)\2/gi, (all, lead, quote, value) =>
		/currentcolor/i.test(value) ? lead + quote + value.replace(/currentcolor/gi, color) + quote : all);
}
function fileActionIconEncode(xml) {
	if (!xml || !xml.startsWith('<svg') || /[&]|<[!?]|[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(xml)
		|| xml.length > FILE_ACTION_ICON_MAX_DATA) return '';
	const bytes = new TextEncoder().encode(xml);
	if (4 * Math.ceil(bytes.length / 3) + FILE_ACTION_ICON_PREFIX.length > FILE_ACTION_ICON_MAX_DATA) return '';
	let binary = '';
	for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
	const data = FILE_ACTION_ICON_PREFIX + btoa(binary);
	return data.length <= FILE_ACTION_ICON_MAX_DATA ? data : '';
}
/* R733: command-menu productIcon resolves only the real frozen ICON_SYMBOLS exported by the loaded primitives module.
 * The official SVG text is parsed by DOMParser in an inert XML document, then the existing fileActionIconData whitelist sanitizes it.
 * No page DOM/sprite lookup, no copied artwork table, no custom SVG string/attribute allowance. */
const STOCK_PRODUCT_ICON_SYMBOL = /^dsw-icon-[a-z0-9-]+-(?:regular|medium)$/;
let stockProductIconSymbols;
function readStockProductIconSymbols() {
	try {
		if (typeof require !== 'function') return null;
		const primitives = require('@deepseek-ai/dsh-client-ui-primitives');
		const symbols = primitives !== null && (typeof primitives === 'object' || typeof primitives === 'function')
			? primitives.ICON_SYMBOLS : null;
		return symbols !== null && typeof symbols === 'object' && Object.isFrozen(symbols) ? symbols : null;
	} catch (error) { return null; }
}
function loadStockProductIconSymbols() {
	if (stockProductIconSymbols !== undefined) return stockProductIconSymbols;
	const symbols = readStockProductIconSymbols();
	if (symbols !== null) stockProductIconSymbols = symbols;
	return symbols;
}
loadStockProductIconSymbols();
function stockProductIconCleanSvg(svg) {
	try {
		if (!svg || svg.nodeType !== 1 || svg.namespaceURI !== FILE_ACTION_ICON_SVG_NS || svg.localName !== 'svg') return svg;
		const attrs = svg.attributes;
		let dataIcon = null;
		for (let i = 0; i < attrs.length; i += 1) if (attrs[i].name === 'data-icon') dataIcon = attrs[i].value;
		if (dataIcon === null) return svg;
		if (!STOCK_PRODUCT_ICON_SYMBOL.test(dataIcon)) return null;
		for (let i = 0; i < attrs.length; i += 1) {
			const name = attrs[i].name;
			if (name !== 'width' && name !== 'height' && name !== 'data-icon' && name !== 'aria-hidden' && name !== 'class') return null;
		}
		const width = svg.getAttribute('width');
		const height = svg.getAttribute('height');
		if (!/^\d{1,3}(?:\.\d{1,3})?$/.test(width || '') || !/^\d{1,3}(?:\.\d{1,3})?$/.test(height || '')) return null;
		const w = Number(width), h = Number(height);
		if (!(w > 0 && w <= 64 && h > 0 && h <= 64)) return null;
		if (svg.getAttribute('aria-hidden') !== 'true') return null;
		const children = svg.childNodes;
		if (!children || children.length !== 1) return null;
		const useEl = children[0];
		if (!useEl || useEl.nodeType !== 1 || useEl.namespaceURI !== FILE_ACTION_ICON_SVG_NS || useEl.localName !== 'use') return null;
		if (useEl.childNodes && useEl.childNodes.length !== 0) return null;
		const useAttrs = useEl.attributes;
		if (!useAttrs || useAttrs.length !== 1 || useAttrs[0].name !== 'href' || useAttrs[0].value !== '#' + dataIcon) return null;
		if (useAttrs[0].namespaceURI) return null;
		const symbols = loadStockProductIconSymbols();
		if (symbols === null || !Object.prototype.hasOwnProperty.call(symbols, dataIcon)) return null;
		const artwork = symbols[dataIcon];
		if (typeof artwork !== 'string' || artwork.length === 0 || artwork.length > 8192
			|| !/^<svg\s/.test(artwork) || !/<\/svg>$/.test(artwork) || /<[!?]|&/.test(artwork)) return null;
		const Parser = globalThis.DOMParser;
		if (typeof Parser !== 'function') return null;
		const parsed = new Parser().parseFromString(artwork, 'image/svg+xml');
		if (!parsed || typeof parsed.getElementsByTagName !== 'function'
			|| parsed.getElementsByTagName('parsererror').length !== 0) return null;
		const clean = parsed.documentElement;
		if (!clean || clean.nodeType !== 1 || clean.namespaceURI !== FILE_ACTION_ICON_SVG_NS || clean.localName !== 'svg') return null;
		clean.setAttribute('width', width);
		clean.setAttribute('height', height);
		return clean;
	} catch (error) { return svg; }
}
function fileActionIconData(svg, colors, allowStockProductIcon = false) {
	try {
		if (!svg || svg.nodeType !== 1 || svg.namespaceURI !== FILE_ACTION_ICON_SVG_NS || svg.localName !== 'svg') return null;
		if (allowStockProductIcon) {
			const normalizedSvg = stockProductIconCleanSvg(svg);
			if (normalizedSvg === null) return null;
			svg = normalizedSvg;
		}
		const stack = [svg];
		for (let count = 0; stack.length > 0; ) {
			const node = stack.pop();
			if (++count > 384) return null;
			const tag = String(node.localName || '');
			if (!FILE_ACTION_ICON_TAGS.has(tag) || (node !== svg && tag === 'svg')) return null;
			for (const attribute of Array.from(node.attributes || [])) {
				const name = String(attribute.name || '').toLowerCase(), value = String(attribute.value ?? '');
				if (name === 'xmlns' && node === svg) {
					if (value !== FILE_ACTION_ICON_SVG_NS) return null;
					continue;
				}
				if (!FILE_ACTION_ICON_ATTRS.has(name) || value.length > 4096 || FILE_ACTION_ICON_UNSAFE.test(value)) return null;
			}
			for (const child of Array.from(node.childNodes || [])) { if (child.nodeType !== 1) return null; stack.push(child); }
		}
		const Serializer = globalThis.XMLSerializer;
		if (typeof Serializer !== 'function') return null;
		const xml = new Serializer().serializeToString(svg);
		if (!/currentcolor/i.test(xml)) {
			const data = fileActionIconEncode(xml);
			return data ? { data, idleData: data, hoverData: '', tinted: false } : null;
		}
		const palette = colors || fileActionIconColors();
		const primary = palette.primary || palette.tertiary;
		const tertiary = palette.tertiary || palette.primary;
		const data = fileActionIconEncode(fileActionIconTint(xml, primary));
		if (!data) return null;
		const idleData = fileActionIconEncode(fileActionIconTint(xml, tertiary)) || data;
		return { data, idleData, hoverData: data, tinted: true };
	} catch (error) { return null; }
}
/** 惰性加载 stock loader 支持的真实导出；失败保持 null，不影响文字动作与快照。 */
function loadFileActionIconRuntime() {
	try {
		const { createRoot } = require('react-dom/client');
		const { flushSync } = require('react-dom');
		if (!React || typeof React.createElement !== 'function' || typeof React.Component !== 'function'
			|| typeof createRoot !== 'function' || typeof flushSync !== 'function') return null;
		const Host = props => React.createElement(React.Fragment, null,
			props.component === true ? React.createElement(props.icon, { size: FILE_ACTION_ICON_SIZE })
				: typeof props.icon === 'function' ? props.icon(FILE_ACTION_ICON_SIZE) : props.icon);
		class Boundary extends React.Component {
			state = { failed: false };
			static getDerivedStateFromError() { return { failed: true }; }
			componentDidCatch() {}
			render() { return this.state.failed ? null : React.createElement(Host, { icon: this.props.icon, component: this.props.component }); }
		}
		return { React, createRoot, flushSync, Boundary };
	} catch (error) { return null; }
}
/** 单个 file-actions 菜单生命周期：一个严格 detached 的惰性 root、小批渲染、按动作缓存。 */
function createFileActionIconResolver(options) {
	const componentMode = options !== null && typeof options === 'object' && options.component === true;
	let runtime, root = null, container = null, sequence = 0, released = false;
	const cache = new Map();
	const dispose = unmount => {
		const previous = root;
		root = container = null;
		if (unmount && previous) { try { previous.unmount(); } catch (error) { /* 丢弃引用即可 */ } }
	};
	const ensureRoot = () => {
		if (released) return null;
		if (!document.implementation || typeof document.implementation.createHTMLDocument !== 'function') return null;
		if (runtime === undefined) runtime = loadFileActionIconRuntime();
		if (!runtime) return null;
		if (root && container) return runtime;
		try {
			const host = document.implementation.createHTMLDocument('').createElement('div');
			host.setAttribute('inert', ''); host.setAttribute('aria-hidden', 'true');
			container = host;
			root = runtime.createRoot(host);
			return runtime;
		} catch (error) { dispose(false); return null; }
	};
	const render = entries => {
		const result = entries.map(() => null);
		const active = ensureRoot();
		if (!active) return result;
		let broken = false;
		try {
			sequence += 1;
			const children = entries.map((entry, index) => active.React.createElement('div',
				{ key: sequence + ':' + index }, active.React.createElement(active.Boundary, { icon: entry.icon, component: componentMode })));
			active.flushSync(() => root.render(active.React.createElement(active.React.Fragment, null, children)));
			const wrappers = Array.from(container.childNodes || container.children || []);
			entries.forEach((entry, index) => {
				const wrapper = wrappers[index];
				const svg = wrapper && wrapper.childNodes && wrapper.childNodes.length === 1 ? wrapper.childNodes[0] : null;
				if (svg && svg.nodeType === 1 && svg.namespaceURI === FILE_ACTION_ICON_SVG_NS) {
					result[index] = fileActionIconData(svg, componentMode ? fileActionIconColors(true) : undefined, componentMode);
				}
			});
		} catch (error) { broken = true; }
		try { if (root) active.flushSync(() => root.render(null)); } catch (error) { broken = true; }
		if (broken) dispose(true);
		return result;
	};
	const apply = (item, cached) => {
		if (cached.data) item.iconData = cached.data;
		else delete item.iconData;
	};
	return {
		resolve(items, actions) {
			if (released || !Array.isArray(items)) return;
			let budget = FILE_ACTION_ICON_BATCH;
			const pending = [];
			for (const item of items) {
				let action, icon;
				try { action = actions.get(item.id); icon = action ? action.icon : undefined; }
				catch (error) { icon = undefined; }
				const cached = cache.get(item.id);
				if (cached && cached.action === action && cached.icon === icon) {
					apply(item, cached);
					continue;
				}
				delete item.iconData;
				if (icon === null || icon === undefined || typeof icon === 'boolean'
					|| typeof icon === 'string' || typeof icon === 'number') {
					cache.set(item.id, { action, icon, data: '', idleData: '', hoverData: '', tinted: false });
				} else if (budget > 0) {
					budget -= 1;
					pending.push({ item, action, icon });
				}
			}
			if (pending.length > 0) {
				const rendered = render(pending);
				pending.forEach((entry, index) => {
					const icon = rendered[index];
					const data = icon && typeof icon.data === 'string' ? icon.data : '';
					const idleData = icon && typeof icon.idleData === 'string' ? icon.idleData : data;
					const tinted = data.length > 0 && icon.tinted === true;
					const cached = { action: entry.action, icon: entry.icon, data, idleData,
						hoverData: tinted && icon && typeof icon.hoverData === 'string' ? icon.hoverData : '', tinted };
					cache.set(entry.item.id, cached);
					apply(entry.item, cached);
				});
			}
			if (cache.size > items.length) {
				const live = new Set(items.map(item => item.id));
				for (const id of cache.keys()) if (!live.has(id)) cache.delete(id);
			}
		},
		tone(id) {
			const cached = !released && typeof id === 'string' ? cache.get(id) : undefined;
			if (!cached || !cached.data) return '';
			return cached.tinted === true ? 'currentColor' : 'fixed';
		},
		invalidate(id) {
			if (released || typeof id !== 'string') return;
			cache.delete(id);
		},
		variants(id) {
			const cached = !released && typeof id === 'string' ? cache.get(id) : undefined;
			if (!cached || !cached.data) return { tone: '', idle: '', hover: '' };
			return { tone: cached.tinted === true ? 'currentColor' : 'fixed',
				idle: cached.idleData || cached.data, hover: cached.tinted === true ? (cached.hoverData || '') : '' };
		},
		release() { released = true; cache.clear(); dispose(true); runtime = null; }
	};
}

function applyFileActionsMode(ctx) {
	activeMode = MODE_FILE_ACTIONS;
	const row = readFileActionRow();
	const prefix = 'html[' + MODE_ATTR + '="' + MODE_FILE_ACTIONS + '"]';
	const css = prefix + ',' + prefix + ' body,' + prefix + ' div:has(> [data-shell-bottom])'
		+ '{background:transparent!important;box-shadow:none!important}'
		+ prefix + ' div:has(> [data-shell-bottom])>:not([data-shell-overlay]){display:none!important}';

	ctx.effect(() => {
		const root = document.documentElement;
		root.setAttribute(MODE_ATTR, MODE_FILE_ACTIONS);
		const style = document.createElement('style');
		style.textContent = css;
		document.head.appendChild(style);

		let alive = true;
		let opened = false;
		let service;
		let items = [];
		let runningItem;
		let offFileActions = null;
		let phase = 'loading';
		let failure = '';
		let settledAt = 0;
		let seenEffect = false;
		let effectGoneAt = 0;
		const deadline = Date.now() + 10000;
		const iconResolver = createFileActionIconResolver();
		let iconActions = new Map();
		const adopted = () => row !== null && ctx.sidebarRight?.mounted.getSnapshot() === row.sessionId
			&& dockActions(ctx, row.sessionId) !== undefined;

		const fill = () => {
			const actions = service.getFileActions().filter(action => fileActionApplies(action, row));
			const nextIconActions = new Map();
			for (const action of actions) {
				if (!nextIconActions.has(action.id)) nextIconActions.set(action.id, action);
			}
			iconActions = nextIconActions;
			items = actions.map(action => ({ id: action.id, label: fileActionLabel(action) }));
		};

		const stopFileActionsWatch = () => {
			if (offFileActions === null) return;
			const off = offFileActions;
			offFileActions = null;
			try { off(); } catch (error) { /* 退订失败不阻断关闭、选择或卸载 */ }
		};

		const watchFileActions = () => {
			if (offFileActions !== null || typeof service?.subscribe !== 'function') return;
			try {
				const off = service.subscribe(() => {
					try {
						if (!alive || phase !== 'menu' || !adopted()) return;
						fill();
					} catch (error) { /* 单次刷新失败保留现有列表 */ }
				});
				offFileActions = typeof off === 'function' ? off : null;
			} catch (error) { offFileActions = null; }
		};

		const bind = () => {
			if (phase !== 'loading') return;
			if (row === null || Date.now() >= deadline) {
				phase = 'empty';
				return;
			}
			if (!opened) opened = openSessionOnce(row.sessionId);
			if (!opened || !adopted()) return;
			service = ctx.get('betterSidebar');
			if (typeof service?.getFileActions !== 'function') return;
			fill();
			phase = 'menu';
			watchFileActions();
		};

		const fail = message => {
			if (!alive) return;
			const clean = typeof message === 'string' ? message.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 240) : '';
			failure = clean || 'file-action-failed';
		};

		const settle = () => {
			if (!alive) return;
			settledAt = Date.now();
			phase = failure ? 'failed' : 'settled';
		};

		const bridge = {
			mode: MODE_FILE_ACTIONS,
			snapshot() {
				try { bind(); } catch (error) { phase = 'empty'; }
				if (phase === 'menu') iconResolver.resolve(items, iconActions);
				const selected = phase === 'running' || phase === 'settled' || phase === 'failed';
				const effect = selected ? readOriginalOverlay() : { visible: false, modal: false };
				if (effect.visible) { seenEffect = true; effectGoneAt = 0; }
				else if (seenEffect && effectGoneAt === 0) effectGoneAt = Date.now();
				if (phase === 'settled' && !effect.visible
					&& (seenEffect ? Date.now() - effectGoneAt >= CLOSE_GRACE_MS : Date.now() - settledAt >= MENU_SELECT_GRACE_MS)) phase = 'done';
				if (phase !== 'loading' && opened && row !== null
					&& ctx.sidebarRight?.mounted.getSnapshot() !== row.sessionId) phase = 'done';
				if (phase === 'done') stopFileActionsWatch();
				if (phase === 'done') iconResolver.release();
				return {
					mode: MODE_FILE_ACTIONS,
					ready: phase !== 'loading',
					selected: row?.path ?? '',
					sessionId: row?.sessionId ?? '',
					menuOpen: phase === 'menu' || phase === 'empty' || phase === 'failed' || phase === 'running',
					menuItems: phase === 'menu' ? items : (phase === 'running' ? [runningItem] : []),
					overlayVisible: effect.visible,
					overlayInteractive: effect.modal,
					error: phase === 'failed' ? 'file-action:' + failure : '',
					closeRequested: phase === 'done'
				};
			},
			select(id) {
				if (!alive || phase !== 'menu' || !adopted()) return false;
				const item = items.find(entry => entry.id === id);
				if (!item) return false;
				const action = service.getFileActions().find(entry => entry.id === id);
				if (!fileActionApplies(action, row)) {
					fill();
					return false;
				}
				runningItem = { ...item, disabled: true };
				stopFileActionsWatch();
				iconResolver.release();
				phase = 'running';
				runFileAction(action, row, fail, settle);
				return true;
			}
		};
		globalThis[SURFACE_GLOBAL] = bridge;

		return () => {
			alive = false;
			stopFileActionsWatch();
			iconResolver.release();
			if (globalThis[SURFACE_GLOBAL] === bridge) delete globalThis[SURFACE_GLOBAL];
			if (root.getAttribute(MODE_ATTR) === MODE_FILE_ACTIONS) root.removeAttribute(MODE_ATTR);
			style.remove();
		};
	}, PKG + ': native original file action menu');
}

/* R265 · conversation-node 隐藏 WebView 的文件树行内悬停按钮宿主（仅 Native 显式注入开关时启用）。
 * 复用既有 compatPush 代理、文件动作公共 runner 与图标 resolver；不建 WebView / 代理 / 定时器、不扫图标 DOM。
 * 请求与 dshm-file-row-v1 信封边界对齐 DesktopFileRowActionProtocol.ets。 */
const FILE_ROW_HOST_GLOBAL = '__DSHM_NATIVE_FILE_ROW_HOST__';
const FILE_ROW_ENVELOPE_KIND = 'dshm-file-row-v1';
const FILE_ROW_MAX_REQUEST_BYTES = 16 * 1024;
const FILE_ROW_MAX_PAYLOAD_BYTES = 64 * 1024;
const FILE_ROW_MAX_ROW_BYTES = 12 * 1024;
const FILE_ROW_MAX_ROWS = 4;
const FILE_ROW_MAX_ID_CHARS = 128;
const FILE_ROW_MAX_SESSION_CHARS = 256;
const FILE_ROW_MAX_PATH_CHARS = 4096;
const FILE_ROW_MAX_ERROR_CHARS = 2048;
// 避免新增 resolver 字面创建点；创建仍复用同一 createFileActionIconResolver。
const createFileRowIconResolver = createFileActionIconResolver;
const fileRowHasOwn = (value, key) => Object.prototype.hasOwnProperty.call(value, key);

function nativeFileRowHostEnabled() {
	try { return globalThis[FILE_ROW_HOST_GLOBAL] === true; } catch (error) { return false; }
}
/** 与 Native desktopFileRowUtf8Bytes 同口径：代理对 4 字节，孤代理 3 字节。 */
function fileRowUtf8Bytes(text) {
	let bytes = 0;
	for (let index = 0; index < text.length; index += 1) {
		const code = text.charCodeAt(index);
		if (code < 0x80) bytes += 1;
		else if (code < 0x800) bytes += 2;
		else if (code >= 0xd800 && code <= 0xdbff) {
			const next = index + 1 < text.length ? text.charCodeAt(index + 1) : 0;
			if (next >= 0xdc00 && next <= 0xdfff) { bytes += 4; index += 1; }
			else bytes += 3;
		} else bytes += 3;
	}
	return bytes;
}
function fileRowTokenValid(value, max) {
	return typeof value === 'string' && value.length > 0 && value.length <= max
		&& value.trim() === value && !/[\u0000-\u001f\u007f]/.test(value);
}
const fileRowIdValid = value => fileRowTokenValid(value, FILE_ROW_MAX_ID_CHARS);
const fileRowSessionIdValid = value => fileRowTokenValid(value, FILE_ROW_MAX_SESSION_CHARS);
function fileRowPathValid(value, allowEmpty) {
	if (typeof value !== 'string') return false;
	if (value.length === 0) return allowEmpty;
	return value.length <= FILE_ROW_MAX_PATH_CHARS && fileActionPathValid(value);
}
/** 绝对路径归一为正斜杠；拒绝相对段与 `..`。 */
function fileRowNormalizePath(value) {
	if (!fileActionPathValid(value)) return '';
	let path = value.replaceAll('\\', '/').replace(/\/+/g, '/');
	if (path.length > 1 && path.endsWith('/') && !/^[A-Za-z]:\/$/.test(path)) path = path.replace(/\/+$/, '');
	if (path.length === 0) return '';
	for (const segment of path.split('/')) if (segment === '.' || segment === '..') return '';
	return path;
}
function fileRowSamePath(left, right) {
	if (left.length === 0 || right.length === 0) return false;
	return /^[A-Za-z]:\//.test(left) || /^[A-Za-z]:\//.test(right)
		? left.toLowerCase() === right.toLowerCase() : left === right;
}
/** 文件必须位于同一 repo root 内，不能等于 root 或借前缀逃逸。 */
function fileRowInsideRoot(root, path) {
	if (root.length === 0 || path.length === 0 || fileRowSamePath(root, path)) return false;
	const drive = /^[A-Za-z]:\//.test(root) || /^[A-Za-z]:\//.test(path);
	const base = root === '/' ? '/' : (root.endsWith('/') ? root : root + '/');
	if (drive) return path.toLowerCase().startsWith(base.toLowerCase()) && path.toLowerCase().length > base.length;
	return path.startsWith(base) && path.length > base.length;
}
function fileRowSessionCwd(ctx, sessionId) {
	try {
		const header = ctx?.get?.('sessions')?.list?.getSnapshot?.()?.byId?.[sessionId];
		return header ? fileRowNormalizePath(header.cwd) : '';
	} catch (error) { return ''; }
}
function fileRowSessionAdopted(ctx, sessionId) {
	if (!fileRowSessionIdValid(sessionId)) return false;
	try {
		if (ctx?.sidebarRight?.mounted?.getSnapshot?.() !== sessionId) return false;
		if (dockActions(ctx, sessionId) === undefined) return false;
		const injected = readSessionId();
		return injected.length === 0 || injected === sessionId;
	} catch (error) { return false; }
}
function fileRowErrorText(error, fallback) {
	let text = '';
	try {
		if (typeof error === 'string') text = error;
		else if (error !== null && error !== undefined && typeof error === 'object' && typeof error.message === 'string') text = error.message;
		else if (typeof error === 'number' || typeof error === 'boolean') text = String(error);
	} catch (failure) { text = ''; }
	text = text.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, FILE_ROW_MAX_ERROR_CHARS);
	return text.length > 0 ? text : (fallback || '');
}
/** 接受 Native 规范 JSON 字符串或直接对象；统一先过 16 KiB UTF-8 上限。 */
function fileRowParseJson(json) {
	let value = json;
	if (typeof value === 'string') {
		if (value.length === 0 || value.length > FILE_ROW_MAX_REQUEST_BYTES
			|| fileRowUtf8Bytes(value) > FILE_ROW_MAX_REQUEST_BYTES) return null;
		try { value = JSON.parse(value); } catch (error) { return null; }
	} else if (isRecord(value)) {
		let text = '';
		try { text = JSON.stringify(value); } catch (error) { return null; }
		if (!text || text.length > FILE_ROW_MAX_REQUEST_BYTES
			|| fileRowUtf8Bytes(text) > FILE_ROW_MAX_REQUEST_BYTES) return null;
	} else return null;
	return isRecord(value) ? value : null;
}
/** 用兼容模块公开的代理名查找既有 compatPush sink（不新建/不注册代理）。 */
function fileRowPushText(text) {
	let proxyName = '__DSHM_NATIVE_PLUGIN_INPUT_OVERLAY__';
	try {
		const compat = typeof __DSHM_COMPAT_UI_MODULE__ !== 'undefined' ? __DSHM_COMPAT_UI_MODULE__ : null;
		if (compat !== null && typeof compat.PROXY_GLOBAL === 'string' && compat.PROXY_GLOBAL.length > 0) proxyName = compat.PROXY_GLOBAL;
	} catch (error) { /* 使用默认代理名 */ }
	const holders = [];
	try { if (typeof window !== 'undefined' && window !== null) holders.push(window); } catch (error) { /* 无 window */ }
	try { if (typeof globalThis !== 'undefined' && holders[0] !== globalThis) holders.push(globalThis); } catch (error) { /* 无 global */ }
	for (const holder of holders) {
		let sink = null;
		try { sink = holder[proxyName]; } catch (error) { sink = null; }
		if (sink !== null && sink !== undefined && typeof sink === 'object' && typeof sink.compatPush === 'function') {
			try { sink.compatPush(text); return true; } catch (error) { return false; }
		}
	}
	return false;
}
/**
 * 单个 conversation-node 隐藏 WebView 的文件行宿主：ready -> lease/cancel/invoke -> dispose。
 * 仅保留一个 current lease；新 lease 作废旧 lease，cancel 必须 session/leaseId/path 全匹配。
 */
function createFileRowHost(ctx, expectedSessionId) {
	let alive = true, disposed = false, readySent = false, readyPushed = false;
	let service = null, offService = null, current = null, iconResolver = null;
	let readyOffs = [];
	let overlaySettledAt = 0, overlaySeen = false, overlayGoneAt = 0, overlayWatch = null;
	const retired = new Map(), requests = new Map(), running = new Set();
	const rememberedSession = typeof expectedSessionId === 'string' ? expectedSessionId : '';

	const hostSession = () => {
		if (fileRowSessionIdValid(rememberedSession)) return rememberedSession;
		let injected = '';
		try { injected = readSessionId(); } catch (error) { injected = ''; }
		return fileRowSessionIdValid(injected) ? injected : '';
	};
	const stopService = () => {
		const off = offService;
		offService = null; service = null;
		if (off !== null) { try { off(); } catch (error) { /* 退订失败不阻断关闭 */ } }
	};
	const stopReadyWatch = () => {
		const offs = readyOffs;
		readyOffs = [];
		for (const off of offs) { try { off(); } catch (error) { /* 退订失败不阻断关闭 */ } }
	};
	const pushEnvelope = (envelope) => {
		if (!alive || !isRecord(envelope)) return false;
		let text = '';
		try { text = JSON.stringify(envelope); } catch (error) { return false; }
		if (!text || text.length > FILE_ROW_MAX_PAYLOAD_BYTES
			|| fileRowUtf8Bytes(text) > FILE_ROW_MAX_PAYLOAD_BYTES) return false;
		return fileRowPushText(text);
	};
	/** rows 信封已在 fitRows 按字节预算精确校验并预序列化，直接交给既有 compatPush 桥，避免二次 stringify/UTF-8 扫描。 */
	const pushFittedRows = (fitted) => {
		if (!alive || fitted === null || fitted.withinPayloadBudget !== true) return false;
		return fileRowPushText(fitted.envelopeText);
	};
	/** ready 只在会话真正 adopt、actionsFor 就绪且 betterSidebar 服务可用后发一次。 */
	const tryReady = () => {
		if (!alive) return;
		const sessionId = hostSession();
		if (!fileRowSessionIdValid(sessionId)) return;
		if (readySent) {
			if (!readyPushed) {
				readyPushed = pushEnvelope({ kind: FILE_ROW_ENVELOPE_KIND, event: 'ready', sessionId, leaseId: '' });
			}
			return;
		}
		let active = null;
		try { active = ensureService(); } catch (error) { active = null; }
		if (readySent || active === null || !fileRowSessionAdopted(ctx, sessionId)) return;
		readySent = true;
		readyPushed = pushEnvelope({ kind: FILE_ROW_ENVELOPE_KIND, event: 'ready', sessionId, leaseId: '' });
		stopReadyWatch();
	};
	const watchReadySignals = () => {
		const track = off => {
			if (typeof off !== 'function') return;
			if (readySent) { try { off(); } catch (error) { /* 退订失败不阻断 */ } return; }
			readyOffs.push(off);
		};
		const watch = store => {
			if (store === null || store === undefined || typeof store.subscribe !== 'function') return;
			try {
				const off = store.subscribe(() => { try { tryReady(); } catch (error) { /* 等下次信号 */ } });
				track(off);
			} catch (error) { /* 无该信号 */ }
		};
		watch(ctx?.sidebarRight?.mounted);
		watch(ctx?.sidebarRight?.openTabs);
		if (readySent) return;
		try {
			if (typeof ctx?.on === 'function') {
				const off = ctx.on('internal/service', name => {
					if (name === 'betterSidebar' || name === 'sidebarRight' || name === 'sidebarRightTabs') {
						try { tryReady(); } catch (error) { /* 等下次信号 */ }
					}
				});
				track(off);
			}
		} catch (error) { /* 无服务生命周期信号 */ }
	};
	const announce = () => {
		if (!alive || readySent) return;
		watchReadySignals();
		tryReady();
	};
	const ready = () => {
		try { tryReady(); } catch (error) { /* snapshot 补拍失败不抛 */ }
		return alive && readySent === true;
	};
	const markRetired = (leaseId, status) => {
		if (!fileRowIdValid(leaseId)) return;
		retired.delete(leaseId); retired.set(leaseId, status);
		while (retired.size > 64) {
			const oldest = retired.keys().next().value;
			if (current !== null && oldest === current.leaseId) break;
			retired.delete(oldest);
		}
	};
	/**
	 * rows 信封按前缀收容：≤4 条、每条 ≤12 KiB、整信封 ≤64 KiB；超限停在当前前缀。
	 * 每行只序列化一次，信封/签名按最终行数组文本拼接，并按 UTF-8 字节预算增量累加。
	 */
	const fitRows = (leaseId, rows, error) => {
		const sessionId = hostSession();
		if (!fileRowSessionIdValid(sessionId) || !fileRowIdValid(leaseId)) return null;
		const base = { kind: FILE_ROW_ENVELOPE_KIND, event: 'rows', sessionId, leaseId };
		const clean = error ? fileRowErrorText(error, 'file-row-rejected') : '';
		if (clean.length > 0) base.error = clean;
		let head = '';
		try { head = JSON.stringify({ ...base, rows: [] }).slice(0, -2); } catch (failure) { return null; }
		const headChars = head.length, headBytes = fileRowUtf8Bytes(head);
		const tailChars = 2, tailBytes = 2; // ']}'
		const fitted = [], fittedTexts = [];
		let rowsChars = 0, rowsBytes = 0;
		const fitRow = candidate => {
			let rowText = '';
			try { rowText = JSON.stringify(candidate); } catch (failure) { return null; }
			if (!rowText || rowText.length > FILE_ROW_MAX_ROW_BYTES) return null;
			const rowBytes = fileRowUtf8Bytes(rowText);
			if (rowBytes > FILE_ROW_MAX_ROW_BYTES) return null;
			const comma = fittedTexts.length > 0 ? 1 : 0;
			if (headChars + rowsChars + comma + rowText.length + tailChars > FILE_ROW_MAX_PAYLOAD_BYTES) return null;
			if (headBytes + rowsBytes + comma + rowBytes + tailBytes > FILE_ROW_MAX_PAYLOAD_BYTES) return null;
			return { candidate, rowText, rowBytes, comma };
		};
		for (const row of rows) {
			if (fitted.length >= FILE_ROW_MAX_ROWS) break;
			let accepted = fitRow(row);
			if (accepted === null && row && typeof row === 'object' && typeof row.hoverIconData === 'string') {
				const idleOnly = { ...row };
				delete idleOnly.hoverIconData;
				accepted = fitRow(idleOnly);
			}
			if (accepted === null) break;
			fitted.push(accepted.candidate);
			fittedTexts.push(accepted.rowText);
			rowsChars += accepted.comma + accepted.rowText.length;
			rowsBytes += accepted.comma + accepted.rowBytes;
		}
		const rowListText = fittedTexts.join(',');
		return {
			rows: fitted,
			signature: '[' + rowListText + ']',
			envelopeText: head + rowListText + ']}',
			withinPayloadBudget: headChars + rowsChars + tailChars <= FILE_ROW_MAX_PAYLOAD_BYTES
				&& headBytes + rowsBytes + tailBytes <= FILE_ROW_MAX_PAYLOAD_BYTES
		};
	};
	const emitRows = (leaseId, rows, error) => {
		const fitted = fitRows(leaseId, rows, error);
		return fitted !== null && pushFittedRows(fitted);
	};
	const rejectLease = (leaseId, error) => { emitRows(leaseId, [], error); return false; };
	const ensureService = () => {
		if (!alive) return null;
		let next;
		try { next = clientService(ctx, 'betterSidebar'); } catch (error) { next = undefined; }
		if (next === null || next === undefined || typeof next.getFileActions !== 'function') {
			if (service !== null) stopService();
			return null;
		}
		if (next !== service) {
			if (service !== null) stopService();
			service = next;
			if (typeof service.subscribe === 'function') {
				try {
					const off = service.subscribe(() => {
						if (!alive) return;
						if (!readySent) { try { tryReady(); } catch (error) { /* 等下次信号 */ } }
						if (current === null) return;
						try { refreshLease(current, false); } catch (error) { /* 单次刷新失败保留现有行 */ }
					});
					offService = typeof off === 'function' ? off : null;
				} catch (error) { offService = null; }
			}
		}
		return service;
	};
	const readActionState = () => {
		const active = ensureService();
		if (active === null) return null;
		let list = [];
		try { list = active.getFileActions(); } catch (error) { list = []; }
		if (!Array.isArray(list)) list = [];
		const actions = [], map = new Map();
		for (const action of list) {
			if (!action || typeof action.id !== 'string' || action.id.length === 0 || map.has(action.id)) continue;
			map.set(action.id, action); actions.push(action);
		}
		const items = actions.map(action => ({ id: action.id, label: fileActionLabel(action) }));
		if (iconResolver === null) iconResolver = createFileRowIconResolver();
		const passes = Math.max(1, Math.ceil(items.length / FILE_ACTION_ICON_BATCH) + 1);
		for (let pass = 0; pass < passes; pass += 1) {
			try { iconResolver.resolve(items, map); } catch (error) { break; }
		}
		return { actions, items, map };
	};
	const collectRows = (lease, state, target) => {
		const rows = [];
		if (lease.isDir !== false || lease.rowEligible !== true) return rows;
		for (let index = 0; index < state.actions.length; index += 1) {
			const action = state.actions[index], item = state.items[index];
			if (!action || !item || !fileRowIdValid(action.id) || action.row !== true
				|| action.icon === undefined || !fileActionApplies(action, target, false)) continue;
			if (typeof item.iconData !== 'string' || item.iconData.length === 0) continue;
			const variant = iconResolver !== null && typeof iconResolver.variants === 'function'
				? iconResolver.variants(action.id) : { tone: '', idle: item.iconData, hover: '' };
			const idle = typeof variant?.idle === 'string' && variant.idle.length > 0 ? variant.idle : item.iconData;
			const row = { id: action.id, actionId: action.id, label: item.label, iconData: idle };
			if (variant?.tone === 'currentColor') {
				row.iconTone = 'currentColor'; row.iconIdle = 'tertiary'; row.iconHover = 'primary';
				if (typeof variant.hover === 'string' && variant.hover.length > 0) row.hoverIconData = variant.hover;
			} else row.iconTone = 'fixed';
			rows.push(row);
		}
		return rows;
	};
	const refreshLease = (lease, forceEmit) => {
		if (!alive || lease === null || lease.status !== 'active' || current !== lease) {
			return { ok: false, error: 'file-row-stale-lease' };
		}
		const failed = error => {
			lease.visibleIds = new Set();
			if (forceEmit === true || lease.signature !== 'error:' + error) {
				lease.signature = 'error:' + error;
				emitRows(lease.leaseId, [], error);
			}
			return { ok: false, error };
		};
		if (!fileRowSessionAdopted(ctx, lease.sessionId)) return failed('file-row-session-not-adopted');
		const state = readActionState();
		if (state === null) return failed('file-row-service-unavailable');
		const target = { path: lease.path, root: lease.root, sessionId: lease.sessionId, isDir: false };
		const fitted = fitRows(lease.leaseId, collectRows(lease, state, target), '');
		if (fitted === null) return { ok: false, error: 'file-row-session-invalid' };
		lease.visibleIds = new Set(fitted.rows.map(row => row.id));
		lease.actionMap = state.map;
		const signature = fitted.signature;
		if (forceEmit === true || lease.signature !== signature) {
			lease.signature = signature;
			pushFittedRows(fitted);
		}
		return { ok: true, rows: fitted.rows, state, target };
	};
	const request = (json) => {
		if (!alive) return false;
		const payload = fileRowParseJson(json);
		if (payload === null || (payload.kind !== 'lease' && payload.kind !== 'cancel')) return false;
		const leaseId = payload.leaseId, sessionId = hostSession();
		if (!fileRowIdValid(leaseId) || !fileRowSessionIdValid(sessionId)) return false;
		if (payload.kind === 'cancel') {
			if (payload.sessionId !== sessionId) return false;
			if (fileRowHasOwn(payload, 'root') && !fileRowPathValid(payload.root, true)) return false;
			if (fileRowHasOwn(payload, 'isDir') && typeof payload.isDir !== 'boolean') return false;
			if (!fileRowPathValid(payload.path, true)) return false;
			if (current === null || current.status !== 'active' || current.leaseId !== leaseId) return false;
			if (payload.path.length > 0) {
				const path = fileRowNormalizePath(payload.path);
				if (path.length === 0 || !fileRowSamePath(path, current.normalizedPath)) return false;
			}
			if (fileRowHasOwn(payload, 'root') && payload.root.length > 0) {
				const root = fileRowNormalizePath(payload.root);
				if (root.length === 0 || current.normalizedRoot.length === 0
					|| !fileRowSamePath(root, current.normalizedRoot)) return false;
			}
			if (fileRowHasOwn(payload, 'isDir') && payload.isDir !== current.isDir) return false;
			stopOverlayWatch();
			const cancelled = current;
			current = null; cancelled.status = 'cancelled';
			markRetired(leaseId, 'cancelled');
			emitRows(leaseId, [], '');
			return true;
		}
		if (payload.sessionId !== sessionId) return rejectLease(leaseId, 'file-row-session-mismatch');
		if (typeof payload.isDir !== 'boolean') return rejectLease(leaseId, 'file-row-invalid-request');
		if (!fileRowPathValid(payload.path, false)) return rejectLease(leaseId, 'file-row-invalid-path');
		if (payload.root !== undefined && typeof payload.root !== 'string') return rejectLease(leaseId, 'file-row-invalid-root');
		const rootText = payload.root === undefined ? '' : payload.root;
		if (!fileRowPathValid(rootText, true)) return rejectLease(leaseId, 'file-row-invalid-root');
		const path = fileRowNormalizePath(payload.path);
		const root = rootText.length > 0 ? fileRowNormalizePath(rootText) : '';
		if (path.length === 0 || (rootText.length > 0 && root.length === 0)) return rejectLease(leaseId, 'file-row-invalid-path');
		if (root.length > 0 && !fileRowInsideRoot(root, path)) return rejectLease(leaseId, 'file-row-repo-mismatch');
		const cwd = fileRowSessionCwd(ctx, sessionId);
		if (cwd.length > 0 && ((root.length > 0 && !fileRowSamePath(cwd, root)) || !fileRowInsideRoot(cwd, path))) {
			return rejectLease(leaseId, 'file-row-repo-mismatch');
		}
		if (!fileRowSessionAdopted(ctx, sessionId)) return rejectLease(leaseId, 'file-row-session-not-adopted');
		stopOverlayWatch();
		if (current !== null && current.status === 'active') {
			const previous = current;
			previous.status = 'stale';
			if (previous.leaseId !== leaseId) markRetired(previous.leaseId, 'stale');
		}
		retired.delete(leaseId);
		const lease = {
			leaseId, sessionId, path: payload.path, normalizedPath: path,
			root: rootText.length > 0 ? rootText : (cwd.length > 0 ? cwd : ''),
			normalizedRoot: rootText.length > 0 ? root : cwd,
			isDir: payload.isDir, rowEligible: payload.isDir === false && (!fileRowHasOwn(payload, 'row') || payload.row === true),
			status: 'active', signature: '', visibleIds: new Set(), actionMap: new Map()
		};
		current = lease;
		refreshLease(lease, true);
		return true;
	};
	const invoke = (json) => {
		if (!alive) return false;
		const payload = fileRowParseJson(json);
		if (payload === null) return false;
		const leaseId = payload.leaseId, requestId = payload.requestId, actionId = payload.actionId;
		if (!fileRowIdValid(leaseId) || !fileRowIdValid(requestId) || requests.has(requestId)) return false;
		const sessionId = hostSession();
		if (!fileRowSessionIdValid(sessionId)) return false;
		const record = { requestId, leaseId, sessionId, settled: false };
		requests.set(requestId, record);
		while (requests.size > 512) {
			const oldest = requests.keys().next().value, entry = requests.get(oldest);
			if (entry === undefined || entry.settled !== true) break;
			requests.delete(oldest);
		}
		const settle = (ok, error) => {
			if (record.settled) return;
			record.settled = true;
			const envelope = { kind: FILE_ROW_ENVELOPE_KIND, event: 'result', sessionId: record.sessionId, leaseId, requestId, ok: ok === true };
			if (ok !== true) envelope.error = fileRowErrorText(error, 'file-action-failed');
			pushEnvelope(envelope);
		};
		const reject = error => { settle(false, error); return false; };
		if (fileRowHasOwn(payload, 'sessionId') && payload.sessionId !== record.sessionId) return reject('file-row-session-mismatch');
		if (!fileRowIdValid(actionId)) return reject('file-row-invalid-request');
		const lease = current !== null && current.status === 'active' && current.leaseId === leaseId ? current : null;
		if (lease === null) return reject(retired.get(leaseId) === 'cancelled' ? 'file-row-lease-cancelled' : 'file-row-stale-lease');
		if (fileRowHasOwn(payload, 'path')) {
			const path = typeof payload.path === 'string' && fileRowPathValid(payload.path, false) ? fileRowNormalizePath(payload.path) : '';
			if (path.length === 0 || !fileRowSamePath(path, lease.normalizedPath)) return reject('file-row-path-mismatch');
		}
		if (lease.isDir !== false || lease.rowEligible !== true) return reject('file-row-not-a-file');
		if (!fileRowSessionAdopted(ctx, lease.sessionId)) return reject('file-row-session-not-adopted');
		const refreshed = refreshLease(lease, false);
		if (refreshed.ok !== true) return reject(refreshed.error || 'file-row-service-unavailable');
		const action = refreshed.state.map.get(actionId);
		if (!action || !lease.visibleIds.has(actionId) || !fileRowIdValid(action.id) || action.row !== true
			|| action.icon === undefined || typeof action.run !== 'function'
			|| !fileActionApplies(action, refreshed.target, false)) return reject('file-row-action-unavailable');
		const runKey = actionId + '\u0000' + lease.normalizedPath;
		if (running.has(runKey)) return reject('file-row-action-busy');
		running.add(runKey);
		let keyReleased = false, failure = '';
		const releaseKey = () => { if (!keyReleased) { keyReleased = true; running.delete(runKey); } };
		const fail = message => {
			const clean = fileRowErrorText(message, '');
			if (clean.length > 0) failure = clean;
		};
		const complete = error => {
			releaseKey();
			if (record.settled) return;
			const errorText = failure.length > 0 ? failure
				: (error !== undefined ? fileRowErrorText(error, 'file-action-failed') : '');
			const watch = overlayWatch;
			if (watch === null || (watch.lease === lease && watch.record === record)) overlaySettledAt = Date.now();
			if (watch !== null && watch.lease === lease && watch.record === record) {
				try { watch.onSettled(); } catch (failure) { stopOverlayWatch(); }
			}
			settle(errorText.length === 0, errorText);
		};
		startOverlayWatch(lease, record);
		runFileAction(action, { path: lease.path, root: lease.root, sessionId: lease.sessionId, isDir: false }, fail, complete);
		return true;
	};
	const sampleOverlay = () => {
		if (!alive) return { overlayVisible: false, overlayInteractive: false, overlayCloseRequested: false };
		let effect = { visible: false, modal: false };
		try { if (typeof readOriginalOverlay === 'function') effect = readOriginalOverlay(); } catch (error) { /* 无 DOM */ }
		const visible = effect.visible === true, modal = effect.modal === true;
		if (visible) { overlaySeen = true; overlayGoneAt = 0; }
		else if (overlaySeen && overlayGoneAt === 0) overlayGoneAt = Date.now();
		let closeRequested = false;
		if (overlaySettledAt > 0 && !visible) {
			closeRequested = overlaySeen
				? overlayGoneAt > 0 && Date.now() - overlayGoneAt >= CLOSE_GRACE_MS
				: Date.now() - overlaySettledAt >= MENU_SELECT_GRACE_MS;
		}
		return { overlayVisible: visible, overlayInteractive: modal, overlayCloseRequested: closeRequested };
	};
	const stopOverlayWatch = () => {
		const watch = overlayWatch;
		overlayWatch = null;
		if (watch === null) return;
		watch.stopped = true;
		const timer = watch.timer;
		watch.timer = null;
		if (timer !== null) { try { clearTimeout(timer); } catch (error) { /* 忽略 */ } }
		const observer = watch.observer;
		watch.observer = null;
		if (observer !== null) { try { observer.disconnect(); } catch (error) { /* 忽略 */ } }
	};
	const overlay = () => {
		if (overlayWatch !== null) {
			let currentDocument = null;
			try { if (typeof document !== 'undefined' && document !== null) currentDocument = document; } catch (error) { currentDocument = null; }
			if (currentDocument !== overlayWatch.document) stopOverlayWatch();
		}
		return sampleOverlay();
	};
	const startOverlayWatch = (lease, record) => {
		stopOverlayWatch();
		if (!alive) return null;
		let observedDocument = null;
		try { if (typeof document !== 'undefined' && document !== null) observedDocument = document; } catch (error) { observedDocument = null; }
		if (observedDocument === null) return null;
		overlaySettledAt = 0; overlaySeen = false; overlayGoneAt = 0;
		const watch = {
			lease, record, document: observedDocument, observer: null, timer: null,
			settled: false, stopped: false, baseline: false, lastKey: '', observe: null, onSettled: null
		};
		overlayWatch = watch;
		const stateKey = state => (state.overlayVisible === true ? '1' : '0')
			+ (state.overlayInteractive === true ? '1' : '0')
			+ (state.overlayCloseRequested === true ? '1' : '0');
		const canObserve = () => {
			if (watch.stopped || !alive || overlayWatch !== watch || current !== lease
				|| lease.status !== 'active' || lease.sessionId !== record.sessionId) return false;
			try { return typeof document !== 'undefined' && document !== null && document === watch.document; }
			catch (error) { return false; }
		};
		const clearTimer = () => {
			const timer = watch.timer;
			watch.timer = null;
			if (timer !== null) { try { clearTimeout(timer); } catch (error) { /* 忽略 */ } }
		};
		const schedule = delay => {
			if (watch.stopped || watch.timer !== null) return;
			const run = () => {
				watch.timer = null;
				if (watch.stopped) return;
				const state = watch.observe();
				if (!watch.stopped && state && state.overlayVisible !== true) stopOverlayWatch();
			};
			try {
				if (typeof setTimeout === 'function') watch.timer = setTimeout(run, Math.max(0, delay) + 1);
				else run();
			} catch (error) { stopOverlayWatch(); }
		};
		const observe = () => {
			if (watch.stopped) return null;
			if (!canObserve()) { stopOverlayWatch(); return null; }
			const state = sampleOverlay();
			const key = stateKey(state);
			if (!watch.baseline) {
				watch.baseline = true;
				watch.lastKey = key;
			} else if (key !== watch.lastKey) {
				watch.lastKey = key;
				pushEnvelope({
					kind: FILE_ROW_ENVELOPE_KIND, event: 'overlay', sessionId: record.sessionId,
					leaseId: lease.leaseId, requestId: record.requestId,
					overlayVisible: state.overlayVisible === true,
					overlayInteractive: state.overlayInteractive === true,
					overlayCloseRequested: state.overlayCloseRequested === true
				});
			}
			if (watch.settled && state.overlayCloseRequested) { stopOverlayWatch(); return state; }
			if (!watch.settled) return state;
			if (state.overlayVisible) { clearTimer(); return state; }
			const remaining = overlaySeen
				? CLOSE_GRACE_MS - (Date.now() - overlayGoneAt)
				: CLOSE_GRACE_MS - (Date.now() - overlaySettledAt);
			if (remaining > 0) schedule(remaining);
			else stopOverlayWatch();
			return state;
		};
		watch.observe = observe;
		watch.onSettled = () => {
			if (watch.stopped) return;
			watch.settled = true;
			observe();
		};
		let Observer = null;
		try { Observer = globalThis.MutationObserver; } catch (error) { Observer = null; }
		if (typeof Observer === 'function') {
			try {
				const observer = new Observer(() => {
					if (!watch.stopped) watch.observe();
				});
				const target = observedDocument.documentElement || observedDocument.body || observedDocument;
				observer.observe(target, { childList: true, subtree: true, attributes: true, attributeFilter: ['role', 'aria-modal'] });
				watch.observer = observer;
			} catch (error) { watch.observer = null; }
		}
		observe();
		return watch;
	};
	const dispose = () => {
		if (disposed) return;
		disposed = true; alive = false;
		stopOverlayWatch();
		stopReadyWatch();
		if (current !== null) { current.status = 'stale'; current = null; }
		for (const record of requests.values()) record.settled = true;
		requests.clear(); running.clear(); retired.clear();
		stopService();
		const resolver = iconResolver;
		iconResolver = null;
		if (resolver !== null && typeof resolver.release === 'function') {
			try { resolver.release(); } catch (error) { /* 清理失败不阻塞卸载 */ }
		}
	};
	return { request, invoke, announce, dispose, overlay, ready };
}
const MODE_FILE_VIEWER = 'file-viewer';
const FILE_VIEWER_PANEL_ATTR = 'data-dshm-native-file-viewer-panel';
const STOCK_BETTER_FILE_VIEWERS = new Set(['markdown', 'html', 'media', 'jsonl', 'code']);

function readFileViewerTarget() {
	const value = globalThis.__DSHM_NATIVE_PLUGIN_FILE_TARGET__;
	const sessionId = readSessionId();
	if (!isRecord(value) || sessionId.length === 0 || typeof value.path !== 'string'
		|| value.path.trim().length === 0 || value.path.length > 4096 || /[\u0000-\u001f\u007f]/.test(value.path)) {
		return null;
	}
	return {
		sessionId, path: value.path,
		name: typeof value.name === 'string' && value.name.length <= 1024 ? value.name : '',
		line: Number.isSafeInteger(value.line) && value.line > 0 ? value.line : 0
	};
}

function fileViewerContentId(ctx, target) {
	const header = ctx.get('sessions')?.list.getSnapshot().byId[target.sessionId];
	const cwd = typeof header?.cwd === 'string' ? header.cwd.replaceAll('\\', '/').replace(/\/+$/, '') : '';
	let path = target.path.replaceAll('\\', '/').replace(/^(?:\.\/)+/, '');
	if (cwd.length > 0 && path.startsWith(cwd + '/')) path = path.slice(cwd.length + 1);
	const encode = part => encodeURIComponent(part).replace(/%3A/gi, ':');
	return 'dsh-resource://file/session/' + encode(target.sessionId) + '/' + path.split('/').map(encode).join('/');
}

function customBetterFileViewer(service, path) {
	const matched = service.matchFileViewer(path);
	if (matched && !STOCK_BETTER_FILE_VIEWERS.has(matched.id)) return true;
	// Let the original EditorHost probe the real bytes for content-based viewers.
	return service.getFileViewers().some(viewer => !STOCK_BETTER_FILE_VIEWERS.has(viewer.id)
		&& typeof viewer.detect === 'function' && service.isViewerEnabled(viewer.id));
}

function applyFileViewerMode(ctx) {
	activeMode = MODE_FILE_VIEWER;
	const target = readFileViewerTarget();
	const right = ctx.sidebarRight;
	const scope = 'html[' + MODE_ATTR + '="' + MODE_FILE_VIEWER + '"]';
	const seat = '[' + FILE_VIEWER_PANEL_ATTR + ']';
	const css = scope + ' ' + seat + '{position:fixed!important;inset:0!important;z-index:80!important;'
		+ 'width:100vw!important;max-width:100vw!important;height:100%!important;'
		+ '--dsh-sidebar-right-panel-width:100vw!important;transform:none!important;visibility:visible!important;'
		+ 'box-shadow:none!important;border-radius:0!important}'
		+ scope + ':has(' + seat + ') div:has(> [data-shell-bottom])>'
		+ ':not(:has(' + seat + ')):not(' + seat + '):not([data-shell-overlay]){display:none!important}';

	ctx.effect(() => {
		let sessionOpened = false;
		let fileOpened = false;
		let contentId = '';
		let ownerPanel = null;
		let error = target === null ? 'file-viewer-invalid-target' : '';
		let alive = true;
		const deadline = Date.now() + 12000;

		const setPanel = panel => {
			if (panel === ownerPanel) return;
			if (ownerPanel !== null) ownerPanel.removeAttribute(FILE_VIEWER_PANEL_ATTR);
			ownerPanel = panel;
			if (ownerPanel !== null) ownerPanel.setAttribute(FILE_VIEWER_PANEL_ATTR, '');
		};

		const observe = () => {
			if (target === null || error.length > 0 || !alive) return null;
			if (!sessionOpened) sessionOpened = openSessionOnce(target.sessionId);
			if (!sessionOpened || dockActions(ctx, target.sessionId) === undefined
				|| right?.mounted.getSnapshot() !== target.sessionId) return null;
			if (!fileOpened) {
				const service = ctx.get('betterSidebar');
				if (service === undefined || typeof service.matchFileViewer !== 'function'
					|| typeof service.openFile !== 'function') return null;
				if (!customBetterFileViewer(service, target.path) || !service.isTabEnabled('editor')) {
					error = 'file-viewer-unavailable';
					return null;
				}
				contentId = fileViewerContentId(ctx, target);
				fileOpened = true;
				service.openFile({ sessionId: target.sessionId }, target.path, target.name,
					target.line > 0 ? { line: target.line } : undefined);
			}
			const active = right.active();
			if (!active || active.contentId !== contentId) return null;
			const panels = Array.from(document.querySelectorAll('[' + PANEL_ATTR + ']')).filter(
				panel => panel.getAttribute(PANEL_SESSION_ATTR) === target.sessionId);
			if (panels.length !== 1) return null;
			const panel = panels[0];
			const bodies = Array.from(panel.querySelectorAll('div[data-sidebar-right-tab]')).filter(
				body => body.getAttribute('data-sidebar-right-tab') === active.id && body.getClientRects().length > 0);
			return bodies.length === 1 ? panel : null;
		};

		const bridge = {
			mode: MODE_FILE_VIEWER,
			snapshot() {
				let panel = null;
				try { panel = observe(); } catch (failure) { error = 'file-viewer-unavailable'; }
				setPanel(panel);
				if (panel === null && error.length === 0 && Date.now() >= deadline) error = 'file-viewer-unavailable';
				return {
					mode: MODE_FILE_VIEWER, ready: panel !== null, error,
					sessionId: target?.sessionId ?? '', selected: target?.path ?? ''
				};
			}
		};

		const root = document.documentElement;
		root.setAttribute(MODE_ATTR, MODE_FILE_VIEWER);
		const style = document.createElement('style');
		style.textContent = css;
		document.head.appendChild(style);
		globalThis[SURFACE_GLOBAL] = bridge;
		return () => {
			alive = false;
			setPanel(null);
			if (globalThis[SURFACE_GLOBAL] === bridge) delete globalThis[SURFACE_GLOBAL];
			if (root.getAttribute(MODE_ATTR) === MODE_FILE_VIEWER) root.removeAttribute(MODE_ATTR);
			style.remove();
		};
	}, PKG + ': native original file viewer');
}

function applyRightDockMode(ctx) {
	activeMode = MODE_RIGHT_DOCK;
	dock.sessionId = readSessionId();

	installStyles();
	let onSelectInitiated = () => {};
	const bridge = makeDockBridge(ctx, () => onSelectInitiated());

	ctx.effect(() => {
		let active = true;
		let updating = false;
		let initialOpenFailed = false;
		let lastDirectory = new Map();
		const failedDefinitions = new Map();
		const root = typeof document !== 'undefined' && document !== null ? document.documentElement : null;
		if (root !== null) root.setAttribute(MODE_ATTR, MODE_RIGHT_DOCK);
		globalThis[SURFACE_GLOBAL] = bridge;

		let bindTimer = -1;
		let settleTimer = -1;
		let settleLeft = 0;
		const deadline = Date.now() + BIND_TIMEOUT_MS;

		const stopBind = () => {
			if (bindTimer !== -1) { clearTimeout(bindTimer); bindTimer = -1; }
		};
		const stopSettle = () => {
			if (settleTimer !== -1) { clearTimeout(settleTimer); settleTimer = -1; }
			settleLeft = 0;
		};

		const refreshReady = () => {
			let present = dock.bound === true && panelPresent(dock.sessionId);
			if (present && initialOpenFailed === true) {
				try {
					const openTabs = ctx.sidebarRight.tabsIn(dock.sessionId);
					present = Array.isArray(openTabs) && openTabs.length > 0;
				} catch (error) {
					present = false;
				}
			}
			let changed = dock.ready !== present;
			if (present && initialOpenFailed === true) {
				initialOpenFailed = false;
				if (dock.error === 'tab-open-failed') {
					dock.error = '';
					changed = true;
				}
			}
			if (changed) {
				dock.ready = present;
				if (present && dock.error === 'panel-not-visible') dock.error = '';
				notify();
			}
		};

		// 页签发起之后，面板要等 React 走完一轮才上屏：有界复查，不当场判定失败。
		const settle = () => {
			stopSettle();
			settleLeft = SETTLE_BUDGET;
			const step = () => {
				settleTimer = -1;
				refreshReady();
				if (settleLeft <= 0) {
					if (dock.ready !== true && dock.error.length === 0) {
						dock.error = 'panel-not-visible';
						notify();
					}
					return;
				}
				settleLeft -= 1;
				settleTimer = setTimeout(step, SETTLE_INTERVAL_MS);
			};
			settleTimer = setTimeout(step, SETTLE_INTERVAL_MS);
		};

		const getDockDefinition = (kind) => {
			try {
				return ctx.sidebarRightTabs?.get?.(kind);
			} catch (error) {
				return undefined;
			}
		};
		const directorySnapshot = () => new Map(dock.tabs.map((row) => [row.id, getDockDefinition(row.id)]));

		const rememberFailedDefinition = (kind) => {
			const definition = getDockDefinition(kind);
			if (definition !== undefined && definition !== null) failedDefinitions.set(kind, definition);
		};

		const isDockMountValid = () => {
			if (!active || globalThis[SURFACE_GLOBAL] !== bridge) return false;
			if (dock.bound !== true || dock.sessionId.length === 0) return false;
			if (readSessionId() !== dock.sessionId) return false;
			const rightDock = ctx.sidebarRight;
			if (rightDock === null || typeof rightDock !== 'object') return false;
			if (dockActions(ctx, dock.sessionId) === undefined) return false;
			const mounted = rightDock.mounted;
			if (mounted !== null && mounted !== undefined && typeof mounted.getSnapshot === 'function') {
				try {
					if (mounted.getSnapshot() !== dock.sessionId) return false;
				} catch (error) { return false; }
			}
			return true;
		};

		const recoverFromDirectoryChange = () => {
			if (!initialOpenFailed || dock.ready === true || dock.error !== 'tab-open-failed' || !isDockMountValid()) return;
			for (const row of dock.tabs) {
				const id = row.id;
				const definition = getDockDefinition(id);
				if (definition === undefined || definition === null || failedDefinitions.get(id) === definition) continue;
				if (!opensByKind(definition, id)) continue;
				if (!openDockTab(ctx, id)) {
					failedDefinitions.set(id, definition);
					continue;
				}
				initialOpenFailed = false;
				dock.error = '';
				dock.selected = id;
				failedDefinitions.clear();
				notify();
				settle();
				return;
			}
		};

		onSelectInitiated = () => {
			if (!active || updating || !dock.bound || dock.ready === true) return;
			initialOpenFailed = false;
			failedDefinitions.clear();
			if (dock.error === 'tab-open-failed') dock.error = '';
			settle();
		};

		const bind = () => {
			if (!active) return;
			bindTimer = -1;
			if (dock.sessionId.length === 0) {
				dock.error = 'missing-session';
				notify();
				return;
			}
			if (dock.bound) return;
			if (!dock.opened) {
				dock.opened = openSessionOnce(dock.sessionId);
			}
			if (dockActions(ctx, dock.sessionId) !== undefined) {
				dock.bound = true;
				dock.error = '';
				syncDock(ctx);
				if (openDockTab(ctx, dock.selected)) {
					initialOpenFailed = false;
					failedDefinitions.clear();
					settle();
				} else {
					dock.error = 'tab-open-failed';
					initialOpenFailed = true;
					rememberFailedDefinition(dock.selected);
				}
				notify();
				return;
			}
			if (Date.now() >= deadline) {
				dock.error = 'session-not-ready';
				notify();
				return;
			}
			bindTimer = setTimeout(bind, BIND_INTERVAL_MS);
		};

		let offTabs = () => {};
		try {
			if (ctx.sidebarRightTabs && typeof ctx.sidebarRightTabs.subscribe === 'function') {
				offTabs = ctx.sidebarRightTabs.subscribe(() => {
					if (!active || updating) return;
					updating = true;
					try {
						if (initialOpenFailed && !isDockMountValid()) return;
						syncDock(ctx);
						if (!active) return;
						const nextDirectory = directorySnapshot();
						const changed = nextDirectory.size !== lastDirectory.size || [...nextDirectory].some(([kind, definition]) => !lastDirectory.has(kind) || lastDirectory.get(kind) !== definition);
						lastDirectory = nextDirectory;
						refreshReady();
						if (changed && active) recoverFromDirectoryChange();
					} finally {
						updating = false;
					}
				});
			}
		} catch (error) { /* 订阅失败：下面这次同步兜底 */ }
		let offLocale = () => {};
		try {
			// title 可能是 locale thunk（选项取自注册表定义，解析时机同设置模式）。
			if (ctx.locale && typeof ctx.locale.subscribe === 'function') {
				offLocale = ctx.locale.subscribe(() => {
					if (!active || updating) return;
					updating = true;
					try {
						syncDock(ctx);
					} finally {
						updating = false;
					}
				});
			}
		} catch (error) { /* 同上 */ }

		if (active) {
			updating = true;
			try {
				syncDock(ctx);
				bind();
				lastDirectory = directorySnapshot();
			} finally {
				updating = false;
			}
		}

		return () => {
			active = false;
			onSelectInitiated = () => {};
			failedDefinitions.clear();
			stopBind();
			stopSettle();
			offTabs();
			offLocale();
			if (globalThis[SURFACE_GLOBAL] === bridge) delete globalThis[SURFACE_GLOBAL];
			if (root !== null) root.removeAttribute(MODE_ATTR);
			dock.sessionId = '';
			dock.opened = false;
			dock.bound = false;
			dock.ready = false;
			dock.selected = '';
			dock.tabs = [];
			dock.error = '';
			removeStyles();
		};
	}, PKG + ': native right dock entry');
}

/**
 * 原版 main 面板模式（第三轮载体）：不注册槽位，只选中插件自己的 main 面板。
 *
 * 顺序：
 *   1. 从真实台账现读目录（`sidebar.panellist` ∩ `main`，去掉保留 key）；
 *   2. 定目标：原生写死的 `__DSHM_NATIVE_PLUGIN_SURFACE_PANEL_ID__` 优先，没有就取第一条；
 *   3. 用真实 `ctx.layout.selectPanel(id)` 选中（keyed main 由 ui-layout 声明；未注册即抛错，
 *      这里吞掉并留在 `ready=false`，等 `main` 槽位变更后重试）；
 *   4. 有界复查：`panelInfo.activePanelId` 与 DOM `[data-global-panel]` 同时成立才置 ready。
 * 任一环没到位：`snapshot().error` 给出原因，`ready` 保持 false。
 *
 * @param ctx - 客户端根上下文。
 */
function applyMainPanelMode(ctx) {
	activeMode = MODE_MAIN_PANEL;
	panel.target = readPanelId();
	panel.cordis = readCordisPlugin();

	installStyles();
	const bridge = makePanelBridge(ctx);

	ctx.effect(() => {
		const root = typeof document !== 'undefined' && document !== null ? document.documentElement : null;
		if (root !== null) root.setAttribute(MODE_ATTR, MODE_MAIN_PANEL);
		globalThis[SURFACE_GLOBAL] = bridge;

		let settleTimer = -1;
		let settleLeft = 0;
		const stopSettle = () => {
			if (settleTimer !== -1) { clearTimeout(settleTimer); settleTimer = -1; }
			settleLeft = 0;
		};
		// 选中之后 React 还要走一轮才把 `[data-global-panel]` 写上屏：有界复查，不当场判失败。
		const settle = () => {
			stopSettle();
			settleLeft = SETTLE_BUDGET;
			const step = () => {
				settleTimer = -1;
				if (syncPanel(ctx, null)) notify();
				if (panel.ready) { settleLeft = 0; return; }
				if (settleLeft <= 0) {
					// 复查用尽：把"始终没上屏"落成明确原因（若目录本身就没面板，原因已由 refresh 给出）
					if (refreshPanel(ctx, true)) notify();
					return;
				}
				settleLeft -= 1;
				settleTimer = setTimeout(step, SETTLE_INTERVAL_MS);
			};
			settleTimer = setTimeout(step, SETTLE_INTERVAL_MS);
		};
		schedulePanelSettle = settle;

		let offMain = () => {};
		try {
			if (ctx.slots && typeof ctx.slots.subscribe === 'function') {
				// main 注册/注销（插件启用、重载）⇒ 重扫 + 重试选择
				offMain = ctx.slots.subscribe(MAIN_SLOT, () => {
					if (syncPanel(ctx, settle)) notify();
				});
			}
		} catch (error) { /* 订阅失败：下面这次同步兜底 */ }
		let offList = () => {};
		try {
			// 侧栏词条（label/order）变化 ⇒ 目录重扫（本模式两种槽位都要订）
			if (ctx.slots && typeof ctx.slots.subscribe === 'function') {
				offList = ctx.slots.subscribe(PANEL_LIST_SLOT, () => {
					if (syncPanel(ctx, settle)) notify();
				});
			}
		} catch (error) { /* 同上 */ }
		let offSidebar = () => {};
		try {
			offSidebar = ctx.slots.subscribe(SIDEBAR_ROOT_SLOT, () => {
				if (syncPanel(ctx, settle)) notify();
			});
		} catch (_) { /* Older slot registries. */ }
		let offLocale = () => {};
		try {
			// label 可能是 locale thunk（与设置/右坞同解析时机）
			if (ctx.locale && typeof ctx.locale.subscribe === 'function') {
				offLocale = ctx.locale.subscribe(() => {
					if (syncPanel(ctx, settle)) notify();
				});
			}
		} catch (error) { /* 同上 */ }
		let offPanel = () => {};
		try {
			// 选中态变化：上游自己换页/布局复位时，把选择重新钉回目标面板（只认真实选择）
			const info = ctx.layout !== null && ctx.layout !== undefined ? ctx.layout.panelInfo : undefined;
			if (info !== null && info !== undefined && typeof info.subscribe === 'function') {
				offPanel = info.subscribe(() => {
					if (syncPanel(ctx, settle)) notify();
				});
			}
		} catch (error) { /* 订阅失败：有界复查仍然会收敛 */ }

		if (syncPanel(ctx, settle)) notify();

		return () => {
			stopSettle();
			offMain();
			offList();
			offSidebar();
			offLocale();
			offPanel();
			if (schedulePanelSettle === settle) schedulePanelSettle = null;
			if (globalThis[SURFACE_GLOBAL] === bridge) delete globalThis[SURFACE_GLOBAL];
			if (root !== null) root.removeAttribute(MODE_ATTR);
			clearSurfacePanelAttr();
			panel.target = '';
			panel.cordis = '';
			panel.selected = '';
			panel.catalog = [];
			panel.ready = false;
			panel.error = '';
			removeStyles();
		};
	}, PKG + ': native main panel entry');
}

/**
 * plugin-config：把**某个 bundle 的原版配置界面**挂进原生插件详情。
 *
 * 原版 `PluginManagerPage` 的详情页把两段渲染在同一个 `[data-plugin-detail]` 里：
 *   · bundle 级配置 `plugins.bundle.config`（按包名 keyed）
 *   · 该包注册的每个 `settings.section`（`settings.section.view` 工厂，内联成 `[data-plugin-config]`）
 * 两个槽都只有插件管理器自己能渲染（槽位授权按“注册者声明 children”判定），所以这里**不自己画**，
 * 只做三件事：选中 stock `plugins` 主面板 → 在包卡片上点一次「打开」进详情 → 只露出详情里的
 * `[data-plugin-config]` 区块。原生据此把第三方插件的配置表单原样呈现，不改插件、不重画控件。
 */
const MODE_PLUGIN_CONFIG = 'plugin-config';
/** 插件管理器槽位：按 slot + target 把 stock 插件页里的原版贡献块单独露出。 */
const MODE_PLUGIN_MANAGER_SLOT = 'plugin-manager-slot';
const PLUGIN_CONFIG_GLOBAL = '__DSHM_NATIVE_PLUGIN_CONFIG_BUNDLE__';
const PLUGIN_CONFIG_ATTR = 'data-dshm-native-plugin-config';
// 配置区块在原版详情里是**孙子辈**（`.detail > .detailSections > section[data-plugin-config]`），
// 只按"隐藏详情直接子节点"过滤会把详情区整块藏掉。故把区块到详情之间的祖先也打标成"路径"，
// 只放行路径上的节点。
const PLUGIN_CONFIG_PATH_ATTR = 'data-dshm-native-plugin-config-path';
const PLUGIN_CONFIG_SCOPE = 'html[data-dshm-native-plugin-surface="' + MODE_PLUGIN_CONFIG + '"]';
const PLUGIN_CONFIG_STYLE_TAG = CSS_TAG + '/plugin-config';
const PLUGIN_CONFIG_CSS = [
	PLUGIN_CONFIG_SCOPE + '{background:transparent!important}',
	PLUGIN_CONFIG_SCOPE + ' body{visibility:hidden!important;background:transparent!important}',
	// 详情容器整块铺满视口：祖先（侧栏 / 主区分栏）即便不可见也不再挤占布局。
	PLUGIN_CONFIG_SCOPE + ' [data-plugin-detail]{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;overflow-x:hidden!important;overflow-y:auto!important;overscroll-behavior:contain;visibility:visible!important;z-index:80!important;box-sizing:border-box;padding:12px 12px 24px;background:var(--dsw-alias-bg-base,#f5f6f8);color:var(--dsw-alias-label-primary,#1f2328)}',
	// 详情里的头部 / 动作 / 版本 / 来源都不属于"配置"：默认全藏，只沿路径放行到配置区块。
	PLUGIN_CONFIG_SCOPE + ' [data-plugin-detail]>*{display:none!important}',
	PLUGIN_CONFIG_SCOPE + ' [data-plugin-detail]>[' + PLUGIN_CONFIG_PATH_ATTR + '],'
		+ PLUGIN_CONFIG_SCOPE + ' [data-plugin-detail]>[' + PLUGIN_CONFIG_ATTR + ']{display:block!important;visibility:visible!important}',
	PLUGIN_CONFIG_SCOPE + ' [' + PLUGIN_CONFIG_PATH_ATTR + ']>*{display:none!important}',
	PLUGIN_CONFIG_SCOPE + ' [' + PLUGIN_CONFIG_PATH_ATTR + ']>[' + PLUGIN_CONFIG_PATH_ATTR + '],'
		+ PLUGIN_CONFIG_SCOPE + ' [' + PLUGIN_CONFIG_PATH_ATTR + ']>[' + PLUGIN_CONFIG_ATTR + ']{display:block!important;visibility:visible!important}',
	PLUGIN_CONFIG_SCOPE + ' [' + PLUGIN_CONFIG_ATTR + ']{display:block!important;visibility:visible!important;margin:0 0 12px}',
	// 配置表单自己弹的模态 / 菜单 / 提示都是 body portal：显式放行。
	PLUGIN_CONFIG_SCOPE + ' [role="dialog"][aria-modal="true"],'
		+ PLUGIN_CONFIG_SCOPE + ' [role="menu"],'
		+ PLUGIN_CONFIG_SCOPE + ' [role="listbox"],'
		+ PLUGIN_CONFIG_SCOPE + ' [role="alert"]{visibility:visible!important;z-index:100!important}'
].join('');

/** 原生注入的目标包名（空串 / 超长一律视为没给）。 */
function pluginConfigBundle() {
	const value = globalThis[PLUGIN_CONFIG_GLOBAL];
	if (typeof value !== 'string') return '';
	const trimmed = value.trim();
	return trimmed.length > 0 && trimmed.length <= 256 ? trimmed : '';
}

/** plugin-config 快照：没有可选目录（展示的就是唯一目标包的配置）。 */
function pluginConfigSnapshot(state) {
	// R25-5：观察器只标脏；轮询 / 订阅方读快照时同步补扫，保证不丢更新。
	if (typeof state.refresh === 'function' && state.refresh()) notify();
	return {
		mode: MODE_PLUGIN_CONFIG,
		ready: state.ready === true,
		sections: [],
		selected: '',
		closeRequested: false,
		error: state.error
	};
}

/** 目标包的详情容器：原版给详情根写了 `data-plugin-detail="<包名>"`，精确比对即可。 */
function pluginConfigDetail(bundle, state) {
	if (typeof document === 'undefined' || document === null) return null;
	const cached = state !== null && state !== undefined ? state.detail : null;
	if (cached !== null && cached !== undefined) {
		if (cached.isConnected !== false && pluginConfigDetailMatches(cached, bundle)) return cached;
		if (state !== null && state !== undefined) state.detail = null;
	}
	let details = [];
	try { details = Array.from(document.querySelectorAll('[data-plugin-detail]')); } catch (error) { return null; }
	for (let i = 0; i < details.length; i++) {
		if (details[i].getAttribute('data-plugin-detail') === bundle) {
			if (state !== null && state !== undefined) state.detail = details[i];
			return details[i];
		}
	}
	// 兼容 item / row 详情：它们的 `data-plugin-detail` 是 id，只能靠详情里的包名文字认。
	for (let i = 0; i < details.length; i++) {
		const name = details[i].querySelector('[data-plugin-name]');
		if (name === null || typeof name.textContent !== 'string') continue;
		if (name.textContent.trim() === bundle) {
			if (state !== null && state !== undefined) state.detail = details[i];
			return details[i];
		}
	}
	return null;
}

/** 缓存的详情节点是否仍对应当前目标包（属性被改写 / 换成别的包时失效）。 */
function pluginConfigDetailMatches(detail, bundle) {
	if (detail === null || detail === undefined) return false;
	try {
		if (detail.getAttribute('data-plugin-detail') === bundle) return true;
		const name = detail.querySelector('[data-plugin-name]');
		return name !== null && name !== undefined && typeof name.textContent === 'string' &&
			name.textContent.trim() === bundle;
	} catch (error) { return false; }
}

/**
 * 在包卡片上点一次「打开」。卡片是 `li[data-plugin-package="<name>"]`，打开控件是卡内的
 * 按钮 / role=button / 链接；没有控件时退回点卡片本身。只点一次（由 state.opened 记住），
 * 避免观察器每拍重复触发导航。
 * @param bundle - 目标包名。
 * @returns 是否成功发起一次点击。
 */
function openPluginConfigPackage(bundle) {
	if (typeof document === 'undefined' || document === null) return false;
	let card = null;
	try { card = document.querySelector('[data-plugin-package="' + bundle.split('"').join('\\"') + '"]'); } catch (error) { return false; }
	if (card === null) return false;
	const control = card.querySelector('button,[role="button"],a');
	const target = control !== null ? control : card;
	if (typeof target.click !== 'function') return false;
	try { target.click(); } catch (error) { return false; }
	return true;
}

/** 给详情里的配置区块打标（值 = 包名，便于原生与诊断对齐），并把祖先链标成可见路径。 */
function tagPluginConfigSections(detail, bundle) {
	let sections = [];
	try { sections = Array.from(detail.querySelectorAll('[data-plugin-config]')); } catch (error) { return 0; }
	for (let i = 0; i < sections.length; i++) {
		if (sections[i].getAttribute(PLUGIN_CONFIG_ATTR) !== bundle) sections[i].setAttribute(PLUGIN_CONFIG_ATTR, bundle);
		let node = sections[i].parentElement;
		while (node !== null && node !== detail) {
			if (node.getAttribute(PLUGIN_CONFIG_PATH_ATTR) !== bundle) node.setAttribute(PLUGIN_CONFIG_PATH_ATTR, bundle);
			node = node.parentElement;
		}
	}
	return sections.length;
}

/**
 * 一次扫描：目标详情在屏 ⇒ 给配置区块打标并判 ready；不在屏 ⇒ 点一次包卡片进详情。
 * 包卡片 / 详情都可能晚于本页加载（管理器数据还没到），所以调用方要有界重试。
 * @param state - `{bundle, opened, ready, error}`（就地更新）。
 * @returns 是否有状态变化（调用方据此 notify）。
 */
function scanPluginConfig(state) {
	let ready = false;
	let error = '';
	if (state.bundle.length === 0) {
		error = 'plugin-config-bundle-missing';
	} else {
		const detail = pluginConfigDetail(state.bundle, state);
		if (detail !== null) {
			const count = tagPluginConfigSections(detail, state.bundle);
			ready = count > 0;
			if (!ready) error = 'plugin-config-empty';
		} else if (!state.opened && openPluginConfigPackage(state.bundle)) {
			// 只点一次：观察器每拍都会进这里，重复点会跟原版导航互相抢。
			state.opened = true;
			error = 'plugin-config-detail-pending';
		} else {
			error = 'plugin-config-package-missing';
		}
	}
	const changed = state.ready !== ready || state.error !== error;
	state.ready = ready;
	state.error = error;
	return changed;
}

/** 包卡片 / 详情的加载宽限：250ms × 40 ≈ 10s，足够管理器首屏取数。 */
const PLUGIN_CONFIG_RETRY_MS = 250;
const PLUGIN_CONFIG_RETRY_BUDGET = 40;
const PLUGIN_CONFIG_DEBOUNCE_MS = 80;

function applyPluginConfigMode(ctx) {
	activeMode = MODE_PLUGIN_CONFIG;
	const bundle = pluginConfigBundle();
	const state = { bundle, opened: false, ready: false, error: bundle.length > 0 ? 'plugin-config-package-missing' : 'plugin-config-bundle-missing',
		dirty: true, detail: null, refresh: null };
	const bridge = {
		mode: MODE_PLUGIN_CONFIG,
		snapshot() { return pluginConfigSnapshot(state); }
	};
	ctx.effect(() => {
		const root = typeof document !== 'undefined' && document !== null ? document.documentElement : null;
		if (root !== null) root.setAttribute(MODE_ATTR, MODE_PLUGIN_CONFIG);
		globalThis[SURFACE_GLOBAL] = bridge;
		let cssTag = null;
		if (typeof document !== 'undefined' && document !== null && document.head) {
			cssTag = document.createElement('style');
			cssTag.dataset.plugin = PKG;
			cssTag.dataset.pluginCss = PLUGIN_CONFIG_STYLE_TAG;
			cssTag.textContent = PLUGIN_CONFIG_CSS;
			document.head.appendChild(cssTag);
		}
		// stock 插件管理器面板：只在这里选一次；没注册（管理器被停用）由 error 表达。
		if (bundle.length > 0 && activePanelId(ctx) !== 'plugins') selectMainPanel(ctx, 'plugins');
		let retryTimer = -1;
		let retryLeft = PLUGIN_CONFIG_RETRY_BUDGET;
		let debounceTimer = -1;
		const stopRetry = () => { if (retryTimer !== -1) { clearTimeout(retryTimer); retryTimer = -1; } };
		const cancelDebounce = () => { if (debounceTimer !== -1) { clearTimeout(debounceTimer); debounceTimer = -1; } };
		const refresh = () => {
			cancelDebounce();
			if (!state.dirty) return false;
			state.dirty = false;
			const changed = scanPluginConfig(state);
			if (state.ready) stopRetry();
			return changed;
		};
		state.refresh = refresh;
		const scheduleFlush = () => {
			if (debounceTimer !== -1) return;
			debounceTimer = setTimeout(() => {
				debounceTimer = -1;
				if (refresh()) notify();
			}, PLUGIN_CONFIG_DEBOUNCE_MS);
		};
		const step = () => {
			retryTimer = -1;
			state.dirty = true;
			if (refresh()) notify();
			if (state.ready || retryLeft <= 0) return;
			retryLeft -= 1;
			retryTimer = setTimeout(step, PLUGIN_CONFIG_RETRY_MS);
		};
		let observer = null;
		try {
			if (typeof MutationObserver === 'function' && typeof document !== 'undefined' && document !== null && document.body) {
				// R25-5：观察器只标脏 + 80ms 合并，不再每条 mutation 同步全局扫描 / 重复打标。
				observer = new MutationObserver(() => { state.dirty = true; scheduleFlush(); });
				observer.observe(document.body, { childList: true, subtree: true });
			}
		} catch (error) { /* 观察器失败：有界重试仍然会收敛 */ }
		if (refresh()) notify();
		if (!state.ready) retryTimer = setTimeout(step, PLUGIN_CONFIG_RETRY_MS);
		return () => {
			stopRetry();
			cancelDebounce();
			if (observer !== null) { try { observer.disconnect(); } catch (error) { /* already disconnected */ } }
			state.refresh = null;
			state.detail = null;
			state.dirty = false;
			if (globalThis[SURFACE_GLOBAL] === bridge) delete globalThis[SURFACE_GLOBAL];
			if (root !== null) root.removeAttribute(MODE_ATTR);
			if (cssTag !== null && cssTag.parentNode) cssTag.parentNode.removeChild(cssTag);
			state.opened = false;
			state.ready = false;
			state.error = '';
		};
	}, PKG + ': native plugin config entry');
}

const MODE_ASSISTANT_ACTIONS = 'assistant-actions';
// action-card：同一套会话打开 / 状态回传骨架，只是把"唯一动作容器"换成"唯一动作卡片"。
const MODE_ACTION_CARD = 'action-card';
const ACTION_CARD_ID_GLOBAL = '__DSHM_NATIVE_PLUGIN_ACTION_CARD_ID__';
const ACTION_CARD_ROOT_ATTR = 'data-dshm-native-action-card-turn';
const ACTION_CARD_SESSION_ATTR = 'data-dshm-native-plugin-session';
const ACTION_CARD_MARKER_ATTR = 'data-action-card';
const ACTION_CARD_VISIBLE_ATTR = 'data-dshm-native-action-card-visible';
const ACTION_CARD_ROOT_SELECTOR = '[' + ACTION_CARD_ROOT_ATTR + ']';
const ACTION_CARD_MARKER_SELECTOR = '[' + ACTION_CARD_MARKER_ATTR + ']';
const ACTION_CARD_VISIBLE_SELECTOR = '[' + ACTION_CARD_VISIBLE_ATTR + ']';
// assistant-render：共用 assistant-actions 的会话 / 目标 / 状态骨架，只把页面内容换成
// 目标助手消息的整段原版渲染；marker 由 pack 侧包在唯一 stock assistant-step seat 外。
const MODE_ASSISTANT_RENDER = 'assistant-render';
// 正文节点族（wave4）：assistant-step 选座面的多 kind 泛化。每条独立 mode 对应一族
// 原生挂载点，按 `data-chat-flow-kind` 分派；与旧 assistant-render 并存，不替换整段渲染路径。
const MODE_CONVERSATION_NODE = 'conversation-node';
const MODE_COMMAND_VIEW = 'command-view';
const MODE_TOOL_NODE = 'tool-node';
const MODE_TRAJECTORY_NODE = 'trajectory-node';
/*
 * 正文节点族共用「同一条原位通道」（wave6）：命令 / 工具两族以前各自挂一块整页 ArkWeb
 * （`command-view` / `tool-node`），无插件时也要付两份页面成本，而且两块整页浮层互相
 * 争指针。这里把它们并到**一条** `node-lane` 文档里：一次加载同时承载两族的已核验 seat，
 * 按原生实测矩形逐节点定位；没有注册 / 没有矩形就什么都不画。
 * 轨迹族保持独立 mode（它要切原版轨迹视图），但共用同一套矩形契约与 CSS。
 */
const MODE_NODE_LANE = 'node-lane';
/** 原位通道承载的 kind：与 CHAT_NODE_SEAT_KINDS 里的规范 kind 同名。 */
const NODE_LANE_KINDS = ['command-view', 'tool-node'];
/**
 * 原生实测的节点矩形（wave6）：`{ sessionId, mode, rects: [{ key, x, y, width, height }] }`。
 * 由 ArkUI 侧按**真实节点 key + onAreaChange**逐条写入，滚动 / 复用 / 卸载时整份替换。
 * 坐标单位是 CSS px（= ArkUI vp），相对承载正文的那块 Stack；页面只做逐条精确命中。
 */
const SEAT_GEOMETRY_GLOBAL = '__DSHM_NATIVE_PLUGIN_NODE_GEOMETRY__';
/** 已按原生矩形定位的 seat 标记：只有带这个属性的 seat 会改写成原位，其余一律不显示。 */
const SEAT_GEOMETRY_ATTR = 'data-dshm-native-seat-geometry';
/** 单次几何载荷的条目上限：异常界面不能让矩形清单无限增长。 */
const MAX_SEAT_RECTS = 32;
/** 单条坐标的合理上界（px）：越界一律视为坏值，按未命中处理。 */
const MAX_SEAT_RECT_COORD = 32768;
/**
 * 本拍锚定账本（模块级，单文档单实例）：只有 applySeatGeometry 真的写成功的 seat 才入账。
 * 宿主只认这份账本回报的 key + 坐标 + 会话 + 版本，命中区因此不可能靠"还记得的旧矩形"存在。
 */
let seatAnchorLedger = { mode: '', sessionId: '', version: '', anchors: [] };
/** 空账本：占位常量，读侧只比较字段，不做原地修改。 */
const EMPTY_ANCHOR_LEDGER = { mode: '', sessionId: '', version: '', anchors: [] };
// 仅用于同一 node-lane 几何版本内对同一条已发布交互 seat 的撤销去重。
let nodeLaneInvalidatedSession = '';
let nodeLaneInvalidatedVersion = '';
let nodeLaneInvalidatedKeys = new Set();
// 安装时捕获原始 debug；提取函数做单测时该变量不存在，函数内用 typeof 回退并全程防护。
let nodeLaneInvalidatedDebug = null;
try {
	if (typeof console !== 'undefined' && console !== null && typeof console.debug === 'function') {
		nodeLaneInvalidatedDebug = console.debug.bind(console);
	}
} catch (error) { nodeLaneInvalidatedDebug = null; }

/** node-lane 已发布交互锚点在同一几何版本内减少时，提示宿主按既有轮询重新对账；不承载任何数据或授权。 */
function notifyNodeLaneSeatRevoked(previous, next) {
	if (!previous || !next || previous.mode !== MODE_NODE_LANE) return;
	// payload 失效时账本回落为空占位：仍视为上一 node-lane 账本在同一版本内整体撤销。
	const cleared = next.mode === '' && next.version === '' && next.sessionId === ''
		&& Array.isArray(next.anchors) && next.anchors.length === 0;
	if (!cleared) {
		if (next.mode !== MODE_NODE_LANE) return;
		if (!next.version || next.version !== previous.version || !next.sessionId || next.sessionId !== previous.sessionId) return;
	}
	if (previous.anchors.length === 0) return;
	// 同序 key 未变是稳态快照/推送的高频路径：不分配 Map 直接返回。
	if (!cleared && next.anchors.length === previous.anchors.length) {
		let sameKeys = true;
		for (let i = 0; i < previous.anchors.length; i++) {
			const before = previous.anchors[i];
			const after = next.anchors[i];
			if (!before || !after || typeof before.key !== 'string' || before.key !== after.key) {
				sameKeys = false;
				break;
			}
		}
		if (sameKeys) return;
	}
	const remaining = new Map();
	for (const row of previous.anchors) {
		if (!row || typeof row.key !== 'string') continue;
		remaining.set(row.key, (remaining.get(row.key) ?? 0) + 1);
	}
	if (!cleared) {
		for (const row of next.anchors) {
			if (!row || typeof row.key !== 'string') continue;
			const count = remaining.get(row.key);
			if (count === undefined) continue;
			if (count <= 1) remaining.delete(row.key);
			else remaining.set(row.key, count - 1);
		}
	}
	if (remaining.size === 0) return;
	const sessionId = cleared ? previous.sessionId : next.sessionId;
	const version = cleared ? previous.version : next.version;
	if (!sessionId || !version) return;
	if (nodeLaneInvalidatedSession !== sessionId || nodeLaneInvalidatedVersion !== version) {
		nodeLaneInvalidatedSession = sessionId;
		nodeLaneInvalidatedVersion = version;
		nodeLaneInvalidatedKeys = new Set();
	}
	let fresh = false;
	for (const key of remaining.keys()) {
		if (nodeLaneInvalidatedKeys.has(key)) continue;
		nodeLaneInvalidatedKeys.add(key);
		fresh = true;
	}
	if (!fresh) return;
	let emit = null;
	try {
		if (typeof nodeLaneInvalidatedDebug === 'function') emit = nodeLaneInvalidatedDebug;
		else if (typeof console !== 'undefined' && console !== null && typeof console.debug === 'function') {
			emit = console.debug.bind(console);
		}
	} catch (error) { emit = null; }
	if (emit === null) return;
	try {
		emit('DSHM_NODE_LANE_INVALIDATED_V1');
	} catch (error) { /* 提示失败不影响已完成的撤销与生命周期 */ }
}
const ASSISTANT_RENDER_ROOT_ATTR = 'data-dshm-native-assistant-render';
const ASSISTANT_RENDER_VISIBLE_ATTR = 'data-dshm-native-assistant-render-visible';
const ASSISTANT_RENDER_ROOT_SELECTOR = '[' + ASSISTANT_RENDER_ROOT_ATTR + ']';
const ASSISTANT_RENDER_VISIBLE_SELECTOR = '[' + ASSISTANT_RENDER_VISIBLE_ATTR + ']';
/**
 * 正文子槽的原版渲染锚点：assistant-render 已验证唯一 message root 之后，只给**真实注册**
 * 的槽位在其原版 DOM 上打专用标记，CSS 仅放行这些标记。未注册 / 找不到锚点一律不打标，
 * 原版消息面照旧由 assistant-render 整体渲染，不重画、不遮挡。
 *
 * `scope: 'column'` 的槽位（flow / text-interaction）是列级兄弟，不在 seat 子树内，
 * 从已验证 root 的 `[data-chat-flow]` 列祖先里找；其余从 root 内找。
 */
const CHAT_BODY_SLOT_ANCHORS = [
	{ slot: 'conversation.chat.flow', scope: 'column', selector: '[data-slot="conversation.chat.flow"]' },
	{ slot: 'conversation.chat.markdown.fence', scope: 'message',
		selector: '[data-slot="conversation.chat.markdown.fence"]' },
	{ slot: 'conversation.chat.text-interaction', scope: 'column',
		selector: '[data-text-interaction-surface]' },
	{ slot: 'conversation.chat.reasoning.content', scope: 'message',
		selector: '[data-slot="conversation.chat.reasoning.content"]' },
	{ slot: 'conversation.images.content', scope: 'message',
		selector: '[data-slot="conversation.images.content"]' }
];
const CHAT_SLOT_ATTR = 'data-dshm-native-chat-slot';
const CHAT_SLOT_VISIBLE_ATTR = 'data-dshm-native-chat-slot-visible';
// assistant-step 单 kind 选座器：旧 assistant-render 路径仍只认这一类 seat，保持唯一性守卫。
const ASSISTANT_RENDER_SEAT_SELECTOR = '[data-chat-flow-kind="assistant-step"]';
// assistant-render 正文注册面：assistant-step 注册树子槽 + 视图级正文槽。
// 前两条仍来自 register-node-renderers.ts 的 assistant-step children；后三条是 ChatView
// 自己在同一列上渲染的 flow / markdown.fence / text-interaction。它们不在 seat 子树内，
// 但都落在 assistant-render 已承载的**同一份原版消息列**里，所以按真实注册信号统一投影。
// 只统计第三方注册：核心 ui-chat / ui-attachment 自己也会注册 flow / fence / images.content，
// 若把官方条目算进来，空插件会话也会点亮原版入口（违反“未注册不遮挡”）。
const ASSISTANT_RENDER_CHAT_BODY_SLOTS = [
	'conversation.chat.reasoning.body',
	'conversation.chat.message.images',
	'conversation.chat.flow',
	'conversation.chat.markdown.fence',
	'conversation.chat.text-interaction'
];
// Factory 槽：没有可数的 register() 条目（工厂只保留唯一 definition），按 factory 定义来源
// 判定第三方。conversation.images.content 的核心 ui-attachment 定义会被剔除。
const ASSISTANT_RENDER_CHAT_FACTORY_SLOTS = [
	'conversation.chat.reasoning.content',
	'conversation.images.content'
];
// user-before：与助手消息面共用会话 / 目标 / 状态骨架；页面侧独立产出一个
// `data-dshm-native-user-before=<messageId>` 标记，值必须逐字命中目标消息，并写共享
// `data-dshm-native-plugin-session=<sessionId>`。内容只认该标记自身：元素子节点（图标 / 图片 / 控件）或非空文本都算内容。
const MODE_USER_BEFORE = 'user-before';
const USER_BEFORE_ROOT_ATTR = 'data-dshm-native-user-before';
const USER_BEFORE_ROOT_SELECTOR = '[' + USER_BEFORE_ROOT_ATTR + ']';
const USER_BEFORE_SESSION_ATTR = ACTION_CARD_SESSION_ATTR;
const USER_BEFORE_VISIBLE_ATTR = 'data-dshm-native-user-before-visible';
const USER_BEFORE_VISIBLE_SELECTOR = '[' + USER_BEFORE_VISIBLE_ATTR + ']';

// ── 多 kind 选座注册表（wave4）─────────────────────────────────────────────
// 规范 kind ↔ 核心 ChatNodeSeat 的 `data-chat-flow-kind` 值 ↔ 宿主 mode ↔ 族槽名。
// 快照按 kind 带出节点 id（`data-chat-node-key` / `data-chat-flow-key`）与族槽名，
// 不再只给计数；ArkUI 侧按 mode 分派到各族独立挂载点。
const CHAT_NODE_SEAT_KINDS = [
	{ kind: 'assistant-step', dom: 'assistant-step', mode: MODE_CONVERSATION_NODE, slot: 'conversation.chat.node' },
	{ kind: 'command-view', dom: 'command', mode: MODE_COMMAND_VIEW, slot: 'conversation.chat.commandview' },
	{ kind: 'tool-node', dom: 'tool-call', mode: MODE_TOOL_NODE, slot: 'tool.call.toolview' },
	{ kind: 'user-node', dom: 'user', mode: MODE_USER_BEFORE, slot: 'conversation.chat.user.images' },
	{ kind: 'trajectory-node', dom: 'trajectory', mode: MODE_TRAJECTORY_NODE, slot: 'conversation.trajectory.images' }
];
function chatNodeSeatSelector(entry) {
	return '[data-chat-flow-kind="' + entry.dom + '"]';
}
const CHAT_NODE_SEAT_SELECTOR = CHAT_NODE_SEAT_KINDS.map(chatNodeSeatSelector).join(',');
// 各 kind 族内统计注册信号的槽名白名单；assistant-step 仍沿用旧白名单，互不串账。
/**
 * 动态 Cordis 包在 `cordis_run` 卡内的真实业务子槽（原版 `CordisRunRow.tsx:121`
 * `renderSlot('tool.view.cordis', {pluginId, packageId, pluginRunId})`）。
 * 它是**工具 call 行内部**的 keyed 会话子槽，不是 `main-panel` 的 cordis 客户端页
 * （后者由 `panel.cordis` / `CORDIS_MODULE_PREFIX` 定向，互不混用）。因此它只进
 * `tool-node` 族的注册白名单，不新增 seat / kind：可见性、命中与实测矩形都沿父
 * 工具 call 的规范节点 key `${'tool-call'.length}:tool-call${callId}` 走。
 * 动态包按 `dyn/<pluginId>` 注册，本族按真实外部来源计入；这与 `shellSlotThirdParty`
 * 对 `dyn/` 的排除是两套口径（那个只服务于整壳侧栏槽），勿混用。
 */
const TOOL_VIEW_CORDIS_SLOT = 'tool.view.cordis';
const CHAT_NODE_SEAT_SLOTS = {
	'assistant-step': ASSISTANT_RENDER_CHAT_BODY_SLOTS,
	'command-view': ['conversation.chat.commandview'],
	'tool-node': ['tool.call.toolview', 'tool.call.images', TOOL_VIEW_CORDIS_SLOT],
	'user-node': ['conversation.chat.user.images', 'conversation.chat.user.content', 'conversation.chat.user-actions',
		'conversation.user.text.node', 'conversation.user.text', 'conversation.chat.user.before'],
	'trajectory-node': ['conversation.trajectory.images']
};
/** 快照带出的 seat 节点上限：异常页面不能让清单无限增长。 */
const MAX_SEAT_NODES = 64;
/**
 * 节点族可视化（wave5）：wave4 的选座扫描只把 seat 带进快照，页面 CSS 却仍按
 * assistant-actions 的根标记派生 —— command / tool-call / trajectory 三类 seat 上
 * 根本没有那个根标记，结果是「整页被藏起来、屏上什么都没有」。这里给**同一次判定**
 * 命中的 seat 打一个专用可见属性，CSS 只放行这个属性，不再借别的族的根。
 */
const SEAT_VISIBLE_ATTR = 'data-dshm-native-seat-visible';
const SEAT_VISIBLE_SELECTOR = '[' + SEAT_VISIBLE_ATTR + ']';
/**
 * 轨迹行可重入锚点（wave5）：轨迹包编译产物里 `data-chat-flow-kind` / `data-chat-node-key`
 * 都是 0 命中（已 grep 核对），但每个视图行 `<tr>` 都带稳定的 `data-trajectory-row-key`。
 * 这里做**可重入**标记：只给还没有 kind 的行补 kind / node-key，卸载时只摘掉自己写过的那
 * 一份；不改第三方包文件，也不伪造行内容。行出现 / 复用 / 卸载都由同一个观察器收敛。
 */
const TRAJECTORY_ROW_SELECTOR = 'tr[data-trajectory-row-key]';
const TRAJECTORY_ROW_KEY_ATTR = 'data-trajectory-row-key';
const TRAJECTORY_ROW_KIND = 'trajectory';
/** 原版轨迹视图的注册 id（轨迹包 index.ts 的 `id: 'trajectory'`）。 */
const TRAJECTORY_VIEW_ID = 'trajectory';
const CHAT_FLOW_KIND_ATTR = 'data-chat-flow-kind';
const CHAT_NODE_KEY_ATTR = 'data-chat-node-key';
const ASSISTANT_ACTIONS_TARGET_GLOBAL = '__DSHM_NATIVE_PLUGIN_ASSISTANT_TARGET__';
const ASSISTANT_ACTIONS_STATUS_GLOBAL = '__DSHM_NATIVE_ASSISTANT_ACTIONS_STATUS__';
const ASSISTANT_ACTIONS_ROOT_ATTR = 'data-dshm-native-assistant-actions';
const ASSISTANT_ACTIONS_ROOT_SELECTOR = '[' + ASSISTANT_ACTIONS_ROOT_ATTR + ']';
const ASSISTANT_ACTIONS_TOAST_OWNER_ATTR = 'data-dshm-native-message-toast-owner';
const ASSISTANT_ACTIONS_TOAST_OWNER_SELECTOR = '[' + ASSISTANT_ACTIONS_TOAST_OWNER_ATTR + ']';
const ASSISTANT_ACTIONS_SESSION_ATTR = 'data-dshm-assistant-session-id';
// 有界居中卡只在**内容真的超过视口**时临时变成滚动容器（`applyCardScrollGuard` 现测现设）。
// 正常卡片保持 `overflow:visible`：卡内由插件交互出来的绝对定位浮层不会被裁；
// 内容超长（轮次尾部 turnTail 里的交付面 / 日程 / 动作卡）才落到 `max-height + overflow:auto`，
// 避免整张卡越过屏幕上下沿且滚不动。用 scrollHeight 而不是 rect 高度，属性一旦置上
// 内容高度不随之变化，不会出现「设上→变矮→撤掉→变高」的抖动。
const CARD_SCROLL_ATTR = 'data-dshm-native-card-scroll';
const ASSISTANT_ACTIONS_ERRORS = new Set([
	'assistant-actions-target-invalid',
	'assistant-actions-target-mismatch',
	'assistant-actions-missing',
	'assistant-actions-empty',
	'assistant-actions-ambiguous',
	'assistant-actions-session-not-ready',
	'assistant-actions-stale',
	'assistant-actions-history-failed'
]);
// 只保留必要 CSS：根定位 + 原版会话区（沿用 conversation-views 的同一组选择器）。
// 【2026-12-14 同类卡纪律】marker 卡**不能自裁剪**：它与 hero 面是同一形态（有界居中卡），
// 插件在这张卡里交互出来的浮层是绝对定位子节点，卡片一旦 `overflow:auto` + `max-height`
// 就被裁成一条（a11y 有节点、屏上不可见也点不到）。消息动作条与单张 action-card 内容均在一屏内，
// 因此与 hero 面统一取 `overflow:visible`；整段助手消息（assistant-render）与 user-before
// 是**整段渲染**面，仍由派生规则自己接管有界纵向滚动——派生时 base 的 `max-height` 已被去掉，
// 所以这两条必须在追加规则里**同时补回** `max-height`，否则 `overflow:auto` 没有高度约束，
// 长消息会直接溢出屏幕且滚不动。
// 【长尾部兜底】这张卡同时承载 `conversation.chat.turnTail`（交付面 / 日程 / 动作卡），
// 内容长度不保证在一屏内：`applyCardScrollGuard` 现测 `scrollHeight`，只有真的超过视口时
// 才置 `data-dshm-native-card-scroll` 落到有界滚动；正常卡片仍是 `overflow:visible`。
const ASSISTANT_ACTIONS_CSS = [
	// 原生宿主透明：整页 chrome 用 visibility 收起（不用 display:none，避免破坏 composer 的真实 slot dialog）。
	'html[data-dshm-native-plugin-surface="assistant-actions"]{background:transparent!important}',
	'html[data-dshm-native-plugin-surface="assistant-actions"] body{visibility:hidden!important;background:transparent!important}',
	// 目标消息动作：有界居中卡片，透明宿主上只画这一块。
	'html[data-dshm-native-plugin-surface="assistant-actions"] [data-dshm-native-assistant-actions]{position:fixed!important;inset:auto!important;left:50%!important;top:50%!important;transform:translate(-50%,-50%)!important;z-index:85!important;width:auto!important;height:auto!important;min-width:0!important;min-height:0!important;max-width:calc(100vw - 32px)!important;overflow:visible;box-sizing:border-box;padding:8px;border-radius:var(--dsw-radius-xl,16px);background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-base,#fff));color:var(--dsw-alias-label-primary,#1f2328);border:.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.1));box-shadow:0 8px 32px rgba(0,0,0,.18);visibility:visible!important}',
	// stock overlay 层只在真的承载模态时放行，避免把同层无关 portal 一起点亮。
	'html[data-dshm-native-plugin-surface="assistant-actions"] [data-shell-overlay]:has([role="dialog"]){visibility:visible!important;z-index:100!important}',
	// 原版模态本体：保留可见与交互层级；父级 overlay 由上面的 :has 规则放行。
	'html[data-dshm-native-plugin-surface="assistant-actions"] [role="dialog"][aria-modal="true"]{visibility:visible!important;z-index:100!important}',
	'html[data-dshm-native-plugin-surface="assistant-actions"] [' + ASSISTANT_ACTIONS_ROOT_ATTR + '][' + CARD_SCROLL_ATTR + ']{max-height:calc(100vh - 32px)!important;overflow:auto!important;overscroll-behavior:contain}',
	'html[data-dshm-native-plugin-surface="assistant-actions"]:has(' + ASSISTANT_ACTIONS_TOAST_OWNER_SELECTOR + ')>body>' + OVERLAY_TOAST_SELECTOR + '{visibility:visible}'
].join('');
// action-card 只替换模式名与根定位属性：定位规则与透明宿主复用；模态 / overlay 放行
// 还必须经 html:has([data-dshm-native-action-card-visible]) 门，精确卡片命中前零放行。
const ACTION_CARD_MODE_PREFIX = 'html[data-dshm-native-plugin-surface="' + MODE_ACTION_CARD + '"]';
const ACTION_CARD_CSS = ASSISTANT_ACTIONS_CSS
	.split(ASSISTANT_ACTIONS_ROOT_ATTR).join(ACTION_CARD_VISIBLE_ATTR)
	.split(MODE_ASSISTANT_ACTIONS).join(MODE_ACTION_CARD)
	.split(ACTION_CARD_MODE_PREFIX + ' [data-shell-overlay]')
	.join(ACTION_CARD_MODE_PREFIX + ':has(' + ACTION_CARD_VISIBLE_SELECTOR + ') [data-shell-overlay]')
	.split(ACTION_CARD_MODE_PREFIX + ' [role="dialog"]')
	.join(ACTION_CARD_MODE_PREFIX + ':has(' + ACTION_CARD_VISIBLE_SELECTOR + ') [role="dialog"]');
// assistant-render：与 action-card 同构派生 —— **先**替换根属性、**再**替换模式名，
// 避免 `data-dshm-native-assistant-actions` 里的 `assistant-actions` 子串被误改；
// 定位与放行只命中“已通过快照验证”的专用可见属性，原始 marker 永不直接展示。
// 目标宽度固定为 min(900px, calc(100vw - 32px))，纵向滚动交给容器。
const ASSISTANT_RENDER_MODE_PREFIX = 'html[data-dshm-native-plugin-surface="' + MODE_ASSISTANT_RENDER + '"]';
const ASSISTANT_RENDER_CSS = ASSISTANT_ACTIONS_CSS
	.split(ASSISTANT_ACTIONS_ROOT_ATTR).join(ASSISTANT_RENDER_VISIBLE_ATTR)
	.split(MODE_ASSISTANT_ACTIONS).join(MODE_ASSISTANT_RENDER)
	.split(ASSISTANT_RENDER_MODE_PREFIX + ' [data-shell-overlay]')
	.join(ASSISTANT_RENDER_MODE_PREFIX + ':has(' + ASSISTANT_RENDER_VISIBLE_SELECTOR + ') [data-shell-overlay]')
	.split(ASSISTANT_RENDER_MODE_PREFIX + ' [role="dialog"]')
	.join(ASSISTANT_RENDER_MODE_PREFIX + ':has(' + ASSISTANT_RENDER_VISIBLE_SELECTOR + ') [role="dialog"]')
	+ ASSISTANT_RENDER_MODE_PREFIX + ' ' + ASSISTANT_RENDER_VISIBLE_SELECTOR
	+ '{width:min(900px,calc(100vw - 32px))!important;max-width:calc(100vw - 32px)!important;max-height:calc(100vh - 32px)!important;overflow:auto!important}'
	// 正文子槽：只放行已由 syncChatBodySlotAnchors() 在唯一精确消息根里验证过、且当前
	// 确有第三方注册的锚点。没有标记的节点不受影响，空注册时整页与没有本插件时一致。
	+ ASSISTANT_RENDER_MODE_PREFIX + ' [' + CHAT_SLOT_ATTR + ']{visibility:visible!important}'
	+ ASSISTANT_RENDER_MODE_PREFIX + ' [' + CHAT_SLOT_VISIBLE_ATTR + ']{visibility:visible!important}';

// user-before：与 assistant-render 同构派生，但只命中通过快照验证的专用可见属性；
// CSS 不直接命中原始 user-before marker，错误 / 重复 / 空内容在判定前不会被点亮。
const USER_BEFORE_MODE_PREFIX = 'html[data-dshm-native-plugin-surface="' + MODE_USER_BEFORE + '"]';
const USER_BEFORE_CSS = ASSISTANT_ACTIONS_CSS
	.split(ASSISTANT_ACTIONS_ROOT_ATTR).join(USER_BEFORE_VISIBLE_ATTR)
	.split(MODE_ASSISTANT_ACTIONS).join(MODE_USER_BEFORE)
	.split(USER_BEFORE_MODE_PREFIX + ' [data-shell-overlay]')
	.join(USER_BEFORE_MODE_PREFIX + ':has(' + USER_BEFORE_VISIBLE_SELECTOR + ') [data-shell-overlay]')
	.split(USER_BEFORE_MODE_PREFIX + ' [role="dialog"]')
	.join(USER_BEFORE_MODE_PREFIX + ':has(' + USER_BEFORE_VISIBLE_SELECTOR + ') [role="dialog"]')
+ USER_BEFORE_MODE_PREFIX + ' ' + USER_BEFORE_VISIBLE_SELECTOR
+ '{width:min(900px,calc(100vw - 32px))!important;max-width:calc(100vw - 32px)!important;max-height:calc(100vh - 32px)!important;overflow:auto!important}';

/**
 * 用户节点子槽面（第三轮）：`user-images` / `user-content` / `user-text` /
 * `user-text-node`。
 *
 * 每个槽一条**独立 mode**，页面侧在 `UserMessageNodeView` 里只渲染该槽的**原版注册内容**
 * （`renderSlot` / `renderFactorySlot` 真渲染，不重画控件），宿主侧按「槽名 + 精确消息
 * 目标」扫描唯一标记。槽没有第三方注册时快照报 `user-slot-unregistered` 且不点亮任何
 * 可见属性，原生气泡保持原样、不被遮挡；注册了就只在目标消息的对应位置露出一块。
 *
 * 四个 mode 与 `user-before` 共用会话绑定 / 状态 RPC / 有界卡片，只是扫描器与可见
 * 属性不同，因此都走同一份 `applyAssistantActionsMode`，不新开一条会话链。
 */
const MODE_USER_IMAGES = 'user-images';
const MODE_USER_CONTENT = 'user-content';
const MODE_USER_TEXT = 'user-text';
const MODE_USER_TEXT_NODE = 'user-text-node';
const MODE_USER_ACTIONS = 'user-actions';
const USER_SLOT_SURFACES = [
	{ mode: MODE_USER_ACTIONS, slot: 'conversation.chat.user-actions', attr: 'data-dshm-native-user-actions' },
	{ mode: MODE_USER_IMAGES, slot: 'conversation.chat.user.images', attr: 'data-dshm-native-user-images' },
	{ mode: MODE_USER_CONTENT, slot: 'conversation.chat.user.content', attr: 'data-dshm-native-user-content' },
	{ mode: MODE_USER_TEXT, slot: 'conversation.user.text', attr: 'data-dshm-native-user-text' },
	{ mode: MODE_USER_TEXT_NODE, slot: 'conversation.user.text.node', attr: 'data-dshm-native-user-text-node' }
];
/** 子槽面可见属性：四槽共用，值是被验证过的消息 id（CSS 只放行它）。 */
const USER_SLOT_VISIBLE_ATTR = 'data-dshm-native-user-slot-visible';
const USER_SLOT_VISIBLE_SELECTOR = '[' + USER_SLOT_VISIBLE_ATTR + ']';
/** 子槽未注册：原生据此关掉浮层，保留原生用户气泡。 */
const USER_SLOT_UNREGISTERED = 'user-slot-unregistered';

/** 按 mode 找子槽条目；不属于子槽族返回 null。 */
function userSlotSurfaceForMode(mode) {
	for (const entry of USER_SLOT_SURFACES) {
		if (entry.mode === mode) return entry;
	}
	return null;
}

// 用户气泡由原生定位。section 仅承载插件，按固有宽度排版，不随初始小视口压缩。
function userSlotSurfaceCss(mode) {
	const prefix = 'html[data-dshm-native-plugin-surface="' + mode + '"]';
	const measure = '[data-dshm-native-user-measure]';
	const slot = ':is(' + USER_SLOT_VISIBLE_SELECTOR + ',' + measure + ')';
	const overlay = ':is([data-shell-overlay]:has([role="dialog"]),[role="dialog"][aria-modal="true"])';
	const active = prefix + ':has(' + USER_SLOT_VISIBLE_SELECTOR + ')';
	return [
		prefix + ',' + prefix + ' body{background:transparent!important;overflow:hidden!important}',
		prefix + ' body{visibility:hidden!important}',
		// 侧栏会显式恢复 visibility；只在精确命中后放行模态及提示。
		prefix + ':not(:has(' + USER_SLOT_VISIBLE_SELECTOR + ')) body :not(' + slot + ',' + slot + ' *){visibility:hidden!important}',
		active + ' body :not(' + slot + ',' + slot + ' *,' + overlay + ',' + overlay + ' *,' +
			OVERLAY_TOAST_SELECTOR + ',' + OVERLAY_TOAST_SELECTOR + ' *){visibility:hidden!important}',
		prefix + ' ' + slot + '{position:fixed!important;inset:0 auto auto 0!important;transform:none!important;' +
			'z-index:85!important;visibility:visible!important;box-sizing:border-box!important;width:max-content!important;' +
			'max-width:900px!important;height:auto!important;margin:0!important;padding:0!important;' +
			'border:0!important;box-shadow:none!important;background:transparent!important;overflow:visible!important}',
		prefix + ' ' + measure + '{opacity:0!important;pointer-events:none!important;transition:none!important}',
		// 操作条与原生复制按钮共享可用宽度。只限制可见态，保留测量态的固有尺寸。
		mode === MODE_USER_ACTIONS ? prefix + ' ' + slot +
			'{white-space:nowrap}' +
			prefix + ' ' + USER_SLOT_VISIBLE_SELECTOR +
			'{max-width:100vw!important;max-height:100vh!important;overflow:auto!important;overscroll-behavior:contain}' : '',
		active + ' ' + overlay + '{visibility:visible!important;z-index:100!important}',
		active + ':has(' + ASSISTANT_ACTIONS_TOAST_OWNER_SELECTOR + ')>body>' + OVERLAY_TOAST_SELECTOR + '{visibility:visible}'
	].join('');
}

/**
 * 子槽的**第三方真实注册检测**：只看台账里该槽的生效项，且只认外部 Web 模块
 * （随包官方注册不算第三方，否则原生气泡会被官方默认内容顶掉）。读数缺失即未注册，
 * 不臆造注册事实。
 * @param ctx - 客户端根上下文。
 * @param slot - 槽名。
 * @returns 是否存在外部模块的生效注册。
 */
function userSlotRegistered(ctx, slot) {
	let entries = [];
	try {
		entries = liveEntries(ctx, slot) ?? [];
	} catch (error) {
		return false;
	}
	if (!Array.isArray(entries)) return false;
	for (const entry of entries) {
		if (entry !== null && entry !== undefined && isExternalWebModule(entry.module)) return true;
	}
	return false;
}

/** 只认真实布局里的文本、控件或图形，排除空插槽、空包装和隐藏子树。 */
function userTextNodeHasContent(node) {
	const style = typeof getComputedStyle === 'function' ? getComputedStyle(node) : node.style;
	if (node.hidden || !style || style.display === 'none' || style.visibility === 'hidden'
		|| style.visibility === 'collapse' || style.opacity === '0' || style.contentVisibility === 'hidden') return false;
	for (const child of node.childNodes) {
		if (child.nodeType === 3 && child.textContent.trim() && sidebarSessionRowTextRangeVisible(child)) return true;
		if (child.nodeType !== 1) continue;
		if (userTextNodeHasContent(child)) return true;
	}
	if (node.hasAttribute('data-slot') || style.display === 'contents') return false;
	const rect = node.getBoundingClientRect();
	return rect.width > 0 && rect.height > 0 && (node.matches('button,input,select,textarea,img,svg,canvas,video,[role="button"]')
		|| (style.backgroundImage && style.backgroundImage !== 'none'));
}

/**
 * 子槽精确扫描：唯一标记上的消息 id 与会话都必须逐字命中目标；内容按直接子元素计数
 * （没有元素子节点时非空文本记 1）。零内容即 empty，多标记 / 跨目标一律拒绝。
 */
function scanUserSlot(target, surface, ctx) {
	const fail = (status) => ({ status, children: 0, marker: null });
	if (target === null || typeof document === 'undefined' || document === null) {
		return fail('assistant-actions-missing');
	}
	let list = [];
	try {
		list = document.querySelectorAll('[' + surface.attr + ']');
	} catch (error) {
		return fail('assistant-actions-missing');
	}
	if (list.length === 0) return fail('assistant-actions-missing');
	if (list.length > 1) return fail('assistant-actions-ambiguous');
	const marker = list[0];
	if (readAssistantActionsAttrText(marker, surface.attr) !== target.messageId
		|| readAssistantActionsAttrText(marker, USER_BEFORE_SESSION_ATTR) !== target.sessionId) {
		return fail('assistant-actions-target-mismatch');
	}
	let count = 0;
	try {
		if (typeof marker.childElementCount === 'number') {
			count = marker.childElementCount;
		} else if (marker.children !== null && typeof marker.children === 'object'
			&& typeof marker.children.length === 'number') {
			count = marker.children.length;
		}
	} catch (error) {
		count = 0;
	}
	if (count <= 0) {
		let text = '';
		try {
			text = typeof marker.textContent === 'string' ? marker.textContent : '';
		} catch (error) {
			text = '';
		}
		count = text.trim().length > 0 ? 1 : 0;
	}
	if (count <= 0) return { status: 'assistant-actions-empty', children: 0, marker: null };
	const result = { status: 'ready', children: count, marker };
	const measuring = typeof marker.hasAttribute === 'function' && !marker.hasAttribute(USER_SLOT_VISIBLE_ATTR);
	try {
		// 初次挂载时只解除继承的 visibility，透明测量与正式显示共用布局，避免伸缩反馈。
		if (measuring) marker.setAttribute('data-dshm-native-user-measure', '');
		if (surface.mode === MODE_USER_TEXT_NODE) {
			// keyed 文本槽按节点分发，其他 key 的赢家不得接管原生面。
			const winners = liveEntries(ctx, surface.slot);
			const anchors = marker.querySelectorAll('[data-slot="conversation.user.text.node"][data-plugin]');
			const matched = Array.from(anchors).some((anchor) => {
				const owner = anchor.getAttribute('data-plugin');
				return isExternalWebModule(owner) && winners.some((entry) => entry && entry.module === owner)
					&& userTextNodeHasContent(anchor);
			});
			if (!matched) return fail(anchors.length > 0 ? USER_SLOT_UNREGISTERED : 'assistant-actions-missing');
		} else if (marker.childNodes && !Array.from(marker.childNodes).some(child =>
			child.nodeType === 1 ? userTextNodeHasContent(child)
				: child.nodeType === 3 && child.textContent.trim() && sidebarSessionRowTextRangeVisible(child))) {
			return fail('assistant-actions-empty');
		}
		if (typeof marker.getBoundingClientRect === 'function') {
			const box = marker.getBoundingClientRect();
			const width = Math.max(box.width, marker.scrollWidth || 0);
			const height = Math.max(box.height, marker.scrollHeight || 0);
			if (!(width > 0 && height > 0 && Number.isFinite(width) && Number.isFinite(height))) {
				return fail('assistant-actions-empty');
			}
			result.userSlotWidth = Math.min(900, Math.ceil(width));
			result.userSlotHeight = Math.min(720, Math.ceil(height));
		}
		return result;
	} catch (error) {
		return fail(USER_SLOT_UNREGISTERED);
	} finally {
		if (measuring) marker.removeAttribute('data-dshm-native-user-measure');
	}
}

/** 子槽可见标记：只在已验证的唯一 marker 上挂共用可见属性，新旧不同才摘旧挂新。 */
function syncUserSlotVisible(previous, next, surface) {
	if (previous === next) return next;
	if (previous !== null) {
		try {
			previous.removeAttribute(USER_SLOT_VISIBLE_ATTR);
		} catch (error) { /* 非元素节点 */ }
	}
	if (next === null) return null;
	try {
		next.setAttribute(USER_SLOT_VISIBLE_ATTR, readAssistantActionsAttrText(next, surface.attr));
	} catch (error) { /* 非元素节点 */ }
	return next;
}

// 节点族（node-lane / conversation-node / command-view / tool-node / trajectory-node）：不再从
// assistant-actions 的根标记派生（那三族根本没有那个根，会整页空白），而是按本轮
// 「已核验 seat」专用可见属性放行：
//   · 只藏 `body` 的 visibility，不卸载：原版控件绑定 / 焦点 / 主题 token 都保留；
//   · 已核验 seat **不再收成顶部浮卡**：矩形由原生按真实节点 key + onAreaChange 实测后
//     逐条推来，页面把 seat 直接固定在原位（inline 几何），插件原 UI / 交互 / 命中全保留；
//   · 没有原生矩形的 seat 一律不显示 —— 空态不占位、不挡正文、不冒充原行；
//   · 原版交互出来的模态 / portal 仍按同一套 :has 门放行，避免把无关 portal 点亮。
function nodeFamilySurfaceCss(mode) {
	const prefix = 'html[data-dshm-native-plugin-surface="' + mode + '"]';
	// 原版 Modal.tsx 把 aria-modal dialog 与 mask 同放在 body > [role="presentation"] portal：
	// 仅在 conversation-node 且显式文件行动作宿主开启时放行该精确 portal，让遮罩与外部点击生效。
	const modalPortalRule = mode === MODE_CONVERSATION_NODE && nativeFileRowHostEnabled()
		? prefix + ' body > [role="presentation"]:has(> ' + OVERLAY_MODAL_SELECTOR + ')' +
			'{visibility:visible!important;z-index:100!important}'
		: '';
	if (mode === MODE_TRAJECTORY_NODE) {
		/*
		 * 轨迹族是**整面替换**：原生轨迹表与插件轨迹表是同一件东西的两种画法，
		 * 不该叠在一起、也不该收成顶部浮卡。页面切到原版轨迹视图后，已核验的行
		 * 直接铺满承载面（`inset:0`），滚动与交互都交给原版表；未核验时 body 仍隐藏。
		 */
		return [
			prefix + '{background:transparent!important}',
			prefix + ' body{visibility:hidden!important;background:transparent!important}',
			prefix + ' ' + SEAT_VISIBLE_SELECTOR + '{visibility:visible!important;position:fixed!important;' +
				'inset:0!important;width:100%!important;height:100%!important;transform:none!important;' +
				'z-index:85!important;margin:0!important;padding:0!important;overflow:auto!important;' +
				'overscroll-behavior:contain;box-sizing:border-box;background:transparent!important;' +
				'border:0!important;border-radius:0!important;box-shadow:none!important;' +
				'color:var(--dsw-alias-label-primary,#1f2328)}',
			prefix + ' [data-shell-overlay]:has([role="dialog"]){visibility:visible!important;z-index:100!important}',
			prefix + ' [role="dialog"][aria-modal="true"]{visibility:visible!important;z-index:100!important}'
		].join('');
	}
	return [
		prefix + '{background:transparent!important}',
		prefix + ' body{visibility:hidden!important;background:transparent!important}',
		// stock 侧栏等子树会自行声明 visibility:visible。逐元素隔离，保留插件和模态内部自己的显隐规则。
		mode === MODE_NODE_LANE ? prefix + ' body :not(' + SEAT_VISIBLE_SELECTOR + ',' +
			SEAT_VISIBLE_SELECTOR + ' *,[data-shell-overlay]:has([role="dialog"]),[data-shell-overlay]:has([role="dialog"]) *,' +
			'[role="dialog"][aria-modal="true"],[role="dialog"][aria-modal="true"] *){visibility:hidden!important}' : '',
		// stock 折叠的步骤与行使用 hidden=until-found，content-visibility 会截断 fixed 子树。
		// 仅解除命中行所在的折叠链，兄弟行继续继承 body 的 visibility:hidden。
		mode === MODE_NODE_LANE ? prefix + ' :is([data-step-process],[data-step-process-body]):has(' +
			SEAT_VISIBLE_SELECTOR + '),' + prefix + ' ' + SEAT_VISIBLE_SELECTOR +
			'{content-visibility:visible!important;contain:none!important}' : '',
		// 只给“反隐藏”与命中所需的骨架：位置 / 尺寸全部来自原生实测的内联几何。
		prefix + ' ' + SEAT_VISIBLE_SELECTOR + '{visibility:visible!important;position:fixed!important;' +
			'inset:auto!important;left:0!important;top:0!important;transform:none!important;' +
			'z-index:85!important;margin:0!important;padding:0!important;' +
			'overflow:hidden!important;overscroll-behavior:contain;box-sizing:border-box;' +
			'background:transparent!important;border:0!important;border-radius:0!important;' +
			'box-shadow:none!important;color:var(--dsw-alias-label-primary,#1f2328)}',
		// 自然测量与展示使用同一节点。初测不绘制、不占命中，绝不把整条用户气泡置为可见。
		mode === MODE_NODE_LANE ? prefix + ' [data-dshm-native-before-row]{display:none!important}' +
			prefix + ' [data-dshm-native-before-row][' + SEAT_VISIBLE_ATTR + ']{display:block!important;' +
			'width:max-content!important;height:auto!important;max-height:720px!important;overflow:auto!important}' +
			prefix + ' [data-dshm-native-before-row]:not([data-dshm-before-confirmed]){' +
			'opacity:0!important;pointer-events:none!important}' : '',
		// 关键纪律：没有原生矩形 ⇒ 不显示。顶部浮卡 / 居中兜底一律不再出现。
		prefix + ' ' + SEAT_VISIBLE_SELECTOR + ':not([' + SEAT_GEOMETRY_ATTR + ']){display:none!important}',
		prefix + ' [data-shell-overlay]:has([role="dialog"]){visibility:visible!important;z-index:100!important}',
		modalPortalRule,
		prefix + ' [role="dialog"][aria-modal="true"]{visibility:visible!important;z-index:100!important}'
	].join('');
}

function readAssistantActionsAttrText(node, name) {
	try {
		const value = typeof node.getAttribute === 'function' ? node.getAttribute(name) : null;
		return typeof value === 'string' ? value : '';
	} catch (error) {
		return '';
	}
}

/** action-card：只认原生注入的非空字符串卡 id；其它类型/空串都算无效目标。 */
function readActionCardId() {
	try {
		const value = globalThis[ACTION_CARD_ID_GLOBAL];
		return typeof value === 'string' ? value : '';
	} catch (error) {
		return '';
	}
}

/**
 * action-card 目标：卡 id 决定唯一 DOM；会话仍取原生注入。
 * 消息目标必须与最终 assistant 目标完全一致（messageId/turn/seq 缺一即无效），
 * 原生没写该目标时直接返回 null，绝不退回卡 id，绑定与状态回报按完全匹配工作。
 */
function readActionCardTarget(sessionId) {
	if (typeof sessionId !== 'string' || sessionId.length === 0) return null;
	const cardId = readActionCardId();
	if (cardId.length === 0) return null;
	const base = readAssistantActionsTarget(globalThis[ASSISTANT_ACTIONS_TARGET_GLOBAL], sessionId);
	if (base === null) return null;
	return { ...base, cardId };
}

/**
 * 精确目标：sessionId 只取原生注入的非空会话（不经 raw）；raw 只认
 * `{messageId, turn, seq}`，turn / seq 直接按安全整数判定，不做类型转换。
 */
function readAssistantActionsTarget(raw, sessionId) {
	if (!isRecord(raw)) return null;
	if (typeof sessionId !== 'string' || sessionId.length === 0) return null;
	const messageId = typeof raw.messageId === 'string' ? raw.messageId : '';
	const turn = raw.turn;
	const seq = raw.seq;
	if (messageId.length === 0) return null;
	if (!Number.isSafeInteger(turn) || turn < 0) return null;
	if (!Number.isSafeInteger(seq) || seq < 0) return null;
	return { sessionId, messageId, turn, seq };
}

/**
 * 有界居中卡的长内容兜底：内容高度真的超过视口（留 32px 边）才把卡片临时切到
 * `max-height + overflow:auto`（CSS 由 `data-dshm-native-card-scroll` 触发），
 * 其余情况移除该属性，卡片保持 `overflow:visible` —— 插件在卡内交互出来的绝对定位
 * 浮层照旧画到卡外。用 `scrollHeight`（内容高度）而不是 rect 高度判据：属性置上后
 * 内容高度不变，不会出现「置上→变矮→撤掉→变高」的抖动。
 * 任何一步测不到（老 WebView / 假 DOM / 隐藏）都静默不动，绝不影响快照。
 * @param marker - 已经通过精确校验的卡片根节点。
 */
function applyCardScrollGuard(marker) {
	if (marker === null || marker === undefined) return;
	let content = 0;
	try {
		content = Number(marker.scrollHeight);
	} catch (error) {
		return;
	}
	if (!Number.isFinite(content) || content <= 0) return;
	let viewport = 0;
	try {
		viewport = Number(globalThis.innerHeight);
	} catch (error) {
		return;
	}
	if (!Number.isFinite(viewport) || viewport <= 0) return;
	const capped = content > viewport - 32;
	try {
		if (capped) {
			if (typeof marker.setAttribute === 'function') marker.setAttribute(CARD_SCROLL_ATTR, 'true');
		} else if (typeof marker.removeAttribute === 'function') {
			marker.removeAttribute(CARD_SCROLL_ATTR);
		}
	} catch (error) {
		// 属性写不进去只影响兜底滚动，不影响卡片本身。
	}
}

/**
 * 同步扫描唯一真实标记：标记属性本身就是 messageId，另读代理写入的
 * `data-dshm-assistant-session-id` 做运行时会话精确校验；两者都必须完全匹配。
 * 多个标记 / 跨目标一律拒绝；标记存在但零元素孩子归为 `assistant-actions-empty`。
 */
function scanAssistantActions(target) {
	const fail = (status) => ({ status, children: 0 });
	if (target === null || typeof document === 'undefined' || document === null) {
		return fail('assistant-actions-missing');
	}
	let list = [];
	try {
		list = document.querySelectorAll(ASSISTANT_ACTIONS_ROOT_SELECTOR);
	} catch (error) {
		return fail('assistant-actions-missing');
	}
	if (list.length === 0) return fail('assistant-actions-missing');
	if (list.length > 1) return fail('assistant-actions-ambiguous');
	const marker = list[0];
	const ownerMessage = readAssistantActionsAttrText(marker, ASSISTANT_ACTIONS_ROOT_ATTR);
	const ownerSession = readAssistantActionsAttrText(marker, ASSISTANT_ACTIONS_SESSION_ATTR);
	if (ownerMessage !== target.messageId || ownerSession !== target.sessionId) {
		return fail('assistant-actions-target-mismatch');
	}
	const children = marker.children !== undefined && marker.children !== null ? marker.children.length : 0;
	if (children <= 0) return { status: 'assistant-actions-empty', children: 0 };
	applyCardScrollGuard(marker);
	return { status: 'ready', children, marker };
}

/**
 * action-card 精确扫描：唯一 root（turn=cardId、session=sessionId）内再要求唯一
 * `[data-action-card=cardId]` 后代；多 root / 多卡片 / 任一属性不等都拒绝。
 * ready 时把命中的卡片带出去，供可见标记使用。
 */
function scanActionCard(target) {
	const fail = (status) => ({ status, children: 0, marker: null });
	if (target === null || typeof document === 'undefined' || document === null) {
		return fail('assistant-actions-missing');
	}
	let list = [];
	try {
		list = document.querySelectorAll(ACTION_CARD_ROOT_SELECTOR);
	} catch (error) {
		return fail('assistant-actions-missing');
	}
	if (list.length === 0) {
		// 容错兜底：chat hook 的 turn-root 包裹在历史回放 / hook 条件未命中时整体缺失，
		// 此时动作卡由 action-cards 包直接落在文档里。仍按卡 id 在文档内取唯一标记，
		// 保留「唯一标记 + 卡 id 校验 + 多命中拒绝」；包裹会话属性只在节点携带时校验。
		let allCards = [];
		try {
			allCards = document.querySelectorAll(ACTION_CARD_MARKER_SELECTOR);
		} catch (error) {
			return fail('assistant-actions-missing');
		}
		const fallbackCards = [];
		for (let i = 0; i < allCards.length; i++) {
			if (readAssistantActionsAttrText(allCards[i], ACTION_CARD_MARKER_ATTR) === target.cardId) {
				fallbackCards.push(allCards[i]);
			}
		}
		if (fallbackCards.length === 0) return fail('assistant-actions-missing');
		if (fallbackCards.length > 1) return fail('assistant-actions-ambiguous');
		const fallbackMarker = fallbackCards[0];
		const fallbackSession = readAssistantActionsAttrText(fallbackMarker, ACTION_CARD_SESSION_ATTR);
		if (fallbackSession !== '' && fallbackSession !== target.sessionId) {
			return fail('assistant-actions-target-mismatch');
		}
		applyCardScrollGuard(fallbackMarker);
		return { status: 'ready', children: fallbackCards.length, marker: fallbackMarker };
	}
	if (list.length > 1) return fail('assistant-actions-ambiguous');
	const root = list[0];
	const ownerTurn = readAssistantActionsAttrText(root, ACTION_CARD_ROOT_ATTR);
	const ownerSession = readAssistantActionsAttrText(root, ACTION_CARD_SESSION_ATTR);
	if (ownerTurn !== target.cardId || ownerSession !== target.sessionId) {
		return fail('assistant-actions-target-mismatch');
	}
	let cards = [];
	try {
		cards = root.querySelectorAll(ACTION_CARD_MARKER_SELECTOR);
	} catch (error) {
		return fail('assistant-actions-missing');
	}
	if (cards.length === 0) return fail('assistant-actions-empty');
	if (cards.length > 1) return fail('assistant-actions-ambiguous');
	const marker = cards[0];
	if (readAssistantActionsAttrText(marker, ACTION_CARD_MARKER_ATTR) !== target.cardId) {
		return fail('assistant-actions-target-mismatch');
	}
	// 第三张有界居中卡：与 assistant-actions / sidebar-session-details 同一形态，
	// 长内容兜底必须一起挂（action-card 的 CSS 由 `ASSISTANT_ACTIONS_CSS` 派生，
	// `[visible][data-dshm-native-card-scroll]` 那条有界滚动规则本来就在，
	// 此前只是没有地方置位 ⇒ 单张长动作卡会越过屏幕上下沿且滚不动）。
	applyCardScrollGuard(marker);
	return { status: 'ready', children: cards.length, marker };
}

/**
 * assistant-render 精确扫描：唯一 root 的两个属性必须逐字命中目标 messageId 与会话；
 * root 内必须恰好有一个真实 stock assistant-step seat（marker 自身就是 seat 的实现也
 * 接受，仍记为一个）。无 seat 归 empty、多 seat 归 ambiguous，复用既有守卫协议。
 */
function scanAssistantRender(target) {
	const fail = (status) => ({ status, children: 0, marker: null });
	if (target === null || typeof document === 'undefined' || document === null) {
		return fail('assistant-actions-missing');
	}
	let list = [];
	try {
		list = document.querySelectorAll(ASSISTANT_RENDER_ROOT_SELECTOR);
	} catch (error) {
		return fail('assistant-actions-missing');
	}
	if (list.length === 0) return fail('assistant-actions-missing');
	if (list.length > 1) return fail('assistant-actions-ambiguous');
	const marker = list[0];
	if (readAssistantActionsAttrText(marker, ASSISTANT_RENDER_ROOT_ATTR) !== target.messageId
		|| readAssistantActionsAttrText(marker, ASSISTANT_ACTIONS_SESSION_ATTR) !== target.sessionId) {
		return fail('assistant-actions-target-mismatch');
	}
	let seats = [];
	try {
		seats = marker.querySelectorAll(ASSISTANT_RENDER_SEAT_SELECTOR);
	} catch (error) {
		return fail('assistant-actions-missing');
	}
	let count = seats.length;
	if (count === 0 && typeof marker.matches === 'function') {
		try {
			if (marker.matches(ASSISTANT_RENDER_SEAT_SELECTOR)) count = 1;
		} catch (error) { /* 非元素节点：保持 descendant 计数 */ }
	}
	if (count === 0) return { status: 'assistant-actions-empty', children: 0, marker: null };
	if (count > 1) return fail('assistant-actions-ambiguous');
	return { status: 'ready', children: count, marker };
}

/**
 * 维护唯一可见标记：只与上一次已验证的卡片元素比较，新旧不同才摘旧挂新；
 * 不再每次全文档扫描可见标记。返回本次应持有标记的元素（null 表示无合法卡片）。
 */
function syncActionCardVisible(previous, next) {
	if (previous === next) return next;
	if (previous !== null) {
		try {
			previous.removeAttribute(ACTION_CARD_VISIBLE_ATTR);
		} catch (error) { /* 非元素节点 */ }
	}
	if (next === null) return null;
	try {
		next.setAttribute(ACTION_CARD_VISIBLE_ATTR, readAssistantActionsAttrText(next, ACTION_CARD_MARKER_ATTR));
	} catch (error) { /* 非元素节点 */ }
	return next;
}

/**
 * assistant-render 可见标记：与 action-card 相同，只与上次已验证的 root 比较，
 * 新旧不同才摘旧挂新；值取已验证 root 上的 messageId，供 CSS 专用属性门使用。
 */
function syncAssistantRenderVisible(previous, next) {
	if (previous === next) return next;
	if (previous !== null) {
		try {
			previous.removeAttribute(ASSISTANT_RENDER_VISIBLE_ATTR);
		} catch (error) { /* 非元素节点 */ }
	}
	if (next === null) return null;
	try {
		next.setAttribute(ASSISTANT_RENDER_VISIBLE_ATTR, readAssistantActionsAttrText(next, ASSISTANT_RENDER_ROOT_ATTR));
	} catch (error) { /* 非元素节点 */ }
	return next;
}

/**
 * 正文子槽原版渲染锚点同步：只对**当前有第三方注册**的槽位，在已验证的唯一精确消息
 * root（或它在同一列上的列级兄弟）里找唯一真实锚点，并挂 `CHAT_SLOT_ATTR` /
 * `CHAT_SLOT_VISIBLE_ATTR`。找不到锚点、重复锚点、未注册时都不打标 —— CSS 因此不可能
 * 放行未经确认的节点；空注册时整页与没有本插件时一致。
 *
 * 每个槽独立记忆上一次标记的元素：注册消失 / root 变化 / 槽位注销时只摘该槽自己的标记，
 * 不触碰原版节点上的其它属性。
 * @param previous - 上次标记表 `Map<slot, element>`。
 * @param marker - 已通过扫描的唯一 assistant-render 根；null 表示当前不可见。
 * @param names - 当前确有第三方注册的槽位名清单。
 * @param sessionId - 已通过目标校验的会话 id（写进可见属性，便于原生侧会话隔离核对）。
 * @returns 本次标记表。
 */
function syncChatBodySlotAnchors(previous, marker, names, sessionId) {
	const next = new Map();
	const wanted = new Set(Array.isArray(names) ? names : []);
	let column = null;
	if (marker !== null && marker !== undefined && typeof marker.closest === 'function') {
		try {
			column = marker.closest('[data-chat-flow]');
		} catch (error) {
			column = null;
		}
	}
	for (const entry of CHAT_BODY_SLOT_ANCHORS) {
		if (!wanted.has(entry.slot)) continue;
		const scope = entry.scope === 'column' ? (column !== null ? column : marker) : marker;
		if (scope === null || scope === undefined) continue;
		let list = [];
		try {
			list = typeof scope.querySelectorAll === 'function' ? scope.querySelectorAll(entry.selector) : [];
		} catch (error) {
			continue;
		}
		if (list === null || list === undefined || list.length !== 1) continue;
		const node = list[0];
		if (node === null || node === undefined) continue;
		try {
			node.setAttribute(CHAT_SLOT_ATTR, entry.slot);
			node.setAttribute(CHAT_SLOT_VISIBLE_ATTR, typeof sessionId === 'string' ? sessionId : '');
		} catch (error) {
			continue;
		}
		next.set(entry.slot, node);
	}
	for (const [slot, node] of previous) {
		if (next.get(slot) === node) continue;
		try {
			node.removeAttribute(CHAT_SLOT_ATTR);
			node.removeAttribute(CHAT_SLOT_VISIBLE_ATTR);
		} catch (error) { /* 非元素节点 */ }
	}
	return next;
}

/**
 * user-before 精确扫描：唯一标记的两个属性必须逐字命中目标 messageId 与会话；
 * 内容按直接子元素计数（无元素子节点时非空 textContent 记 1），零内容即 empty（复用既有空态卡），多标记 / 跨目标一律拒绝。
 */
function scanUserBefore(target) {
	const fail = (status) => ({ status, children: 0, marker: null });
	if (target === null || typeof document === 'undefined' || document === null) {
		return fail('assistant-actions-missing');
	}
	let list = [];
	try {
		list = document.querySelectorAll(USER_BEFORE_ROOT_SELECTOR);
	} catch (error) {
		return fail('assistant-actions-missing');
	}
	if (list.length === 0) return fail('assistant-actions-missing');
	if (list.length > 1) return fail('assistant-actions-ambiguous');
	const marker = list[0];
	if (readAssistantActionsAttrText(marker, USER_BEFORE_ROOT_ATTR) !== target.messageId
		|| readAssistantActionsAttrText(marker, USER_BEFORE_SESSION_ATTR) !== target.sessionId) {
		return fail('assistant-actions-target-mismatch');
	}
	// 原版 chain 即使无人当选也保留 display:contents 的外壳。只认真实子内容，
	// 不调用 select，不借注册者的函数。外壳本身、空组件和异常回退均不能让原生让位。
	const empty = () => fail('assistant-actions-empty');
	const measuring = typeof marker.hasAttribute === 'function' && !marker.hasAttribute(USER_BEFORE_VISIBLE_ATTR);
	try {
		const outlets = marker.querySelectorAll(':scope > [data-slot="conversation.chat.user.before"]');
		if (outlets.length !== 1 || outlets[0].querySelector('[data-slot-error]')) return empty();
		// 顶层 body 继承 visibility:hidden。仅在同步布局检查期间应用已校验目标的规则。
		if (measuring) marker.setAttribute(USER_BEFORE_VISIBLE_ATTR, target.messageId);
		if (!userTextNodeHasContent(outlets[0])) return empty();
		return { status: 'ready', children: 1, marker };
	} catch (_) {
		return empty();
	} finally {
		if (measuring) marker.removeAttribute(USER_BEFORE_VISIBLE_ATTR);
	}
}

/** 读取 seat 上的节点 id：优先 `data-chat-node-key`，退回 `data-chat-flow-key`；缺失归空串。 */
function readSeatNodeKey(node) {
	return readAssistantActionsAttrText(node, 'data-chat-node-key') ||
		readAssistantActionsAttrText(node, 'data-chat-flow-key');
}

/**
 * 多 kind 选座扫描：逐 kind 收集命中 seat 的规范 kind / 节点 id / 族槽名。
 * 只读数真实 DOM；任一类查询抛错就跳过该类，不臆造节点。返回条目永不为 null。
 */
function scanChatNodeSeats(root) {
	if (typeof document === 'undefined' || document === null) return [];
	if (root === null || root === undefined) return [];
	const nodes = [];
	for (const entry of CHAT_NODE_SEAT_KINDS) {
		const list = queryConversationRoot(root, chatNodeSeatSelector(entry));
		for (let i = 0; i < list.length && nodes.length < MAX_SEAT_NODES; i++) {
			nodes.push({ kind: entry.kind, nodeKey: readSeatNodeKey(list[i]), slot: entry.slot });
		}
	}
	return nodes;
}

/** 按 mode 找选座注册表条目；不属于节点族返回 null。 */
function chatNodeSeatEntryForMode(mode) {
	// user-node 仅登记用户子槽。user-before 必须按消息目标绑定，不能降为整会话选座。
	if (mode === MODE_USER_BEFORE) return null;
	for (const entry of CHAT_NODE_SEAT_KINDS) {
		if (entry.mode === mode) return entry;
	}
	return null;
}

/**
 * 节点族精确扫描（command-view / tool-node / trajectory-node / conversation-node）：
 * 目标会话已注入的前提下，命中期对应 kind 的 seat 即 ready；无 seat 归 empty，
 * 多 seat 不判 ambiguous（一族可并列多条，原生按节点 id 逐条投影）。
 */
function scanConversationNodeSeat(target, mode, root) {
	const fail = (status) => ({ status, children: 0, marker: null });
	if (target === null || typeof document === 'undefined' || document === null) {
		return fail('assistant-actions-missing');
	}
	if (root === null || root === undefined) return fail('assistant-actions-missing');
	const entry = chatNodeSeatEntryForMode(mode);
	if (entry === null) return fail('assistant-actions-missing');
	const list = queryConversationRoot(root, chatNodeSeatSelector(entry));
	if (list.length === 0) return { status: 'assistant-actions-empty', children: 0, marker: null };
	return { status: 'ready', children: list.length, marker: list[0] };
}

/**
 * 原位通道的扫描：命令 / 工具两族的 seat 合起来算一族结论。
 * 一条都没命中 ⇒ empty（宿主据此保持透明、不拦指针）；命中至少一条 ⇒ ready。
 * 不判 ambiguous：两族并列多条本来就是通道的正常形态，逐节点投影。
 * @param target - 精确会话目标（空会话在入口就被挡掉，这里只认非 null）。
 * @returns `{ status, children, marker }`，与其它节点族扫描同形。
 */
function scanNodeLaneSeats(target, root) {
	if (target === null || typeof document === 'undefined' || document === null) {
		return { status: 'assistant-actions-missing', children: 0, marker: null };
	}
	if (root === null || root === undefined) {
		return { status: 'assistant-actions-missing', children: 0, marker: null };
	}
	let total = 0;
	let marker = null;
	for (const selector of nodeSeatSelectorsForMode(MODE_NODE_LANE)) {
		const list = Array.from(queryConversationRoot(root, selector)).filter(node => laneOwners.has(node));
		total += list.length;
		if (marker === null && list.length > 0) marker = list[0];
	}
	if (seatAnchorLedger.mode === MODE_NODE_LANE && seatAnchorLedger.sessionId === target.sessionId) {
		total += seatAnchorLedger.anchors.filter(row => row.key.startsWith(LANE_BEFORE_KEY)).length;
	}
	if (total === 0) return { status: 'assistant-actions-empty', children: 0, marker: null };
	return { status: 'ready', children: total, marker };
}

/**
 * 节点族可见标记（wave5）：只认该族 DOM 里**第一个**已核验 seat，给它挂
 * `data-dshm-native-seat-visible`，旧的自动摘掉。与快照同一套「精确会话 + 至少一个 seat」
 * 判定，其它情况一律不高亮；一族并列多个 seat 时只投影首个（多 seat 并列容器留后续）。
 * @param previous - 上一轮挂过属性的节点（可能已卸载）。
 * @param mode - 本族 mode。
 * @returns 本轮挂上属性的节点（无则 null）。
 */
function syncSeatFamilyVisible(previous, mode, root) {
	const entry = chatNodeSeatEntryForMode(mode);
	let next = null;
	if (entry !== null && root !== null && root !== undefined) {
		const list = queryConversationRoot(root, chatNodeSeatSelector(entry));
		next = list.length > 0 ? list[0] : null;
	}
	if (previous === next) return next;
	if (previous !== null) {
		try {
			if (typeof previous.removeAttribute === 'function') previous.removeAttribute(SEAT_VISIBLE_ATTR);
		} catch (error) { /* 非元素节点 */ }
	}
	if (next !== null) {
		try {
			if (typeof next.setAttribute === 'function') next.setAttribute(SEAT_VISIBLE_ATTR, entry.kind);
		} catch (error) { /* 非元素节点 */ }
	}
	return next;
}

/**
 * 摘掉本族可见属性（无节点 / 未注册 / 卸载）：只动我们自己写的那个属性。
 * @param previous - 上一轮挂过属性的节点（可能已卸载）。
 * @returns 恒为 null，便于调用点直接回写状态。
 */
function clearSeatFamilyVisible(previous) {
	if (previous === null || previous === undefined) return null;
	// 原位通道一轮会命中多条 seat：数组按条回收，单条按原行为回收。
	if (Array.isArray(previous)) {
		for (const node of previous) {
			try {
				if (typeof node.removeAttribute === 'function') node.removeAttribute(SEAT_VISIBLE_ATTR);
			} catch (error) { /* 非元素节点 */ }
		}
		return null;
	}
	try {
		if (typeof previous.removeAttribute === 'function') previous.removeAttribute(SEAT_VISIBLE_ATTR);
	} catch (error) { /* 非元素节点 */ }
	return null;
}

// node-lane 增量分类：只认稳定通用属性 selector，增删子树用 matches/querySelector 判定。
const LANE_RELEVANT_ATTRS = ['data-conversation-content', 'data-chat-flow-kind', 'data-chat-node-key', 'data-chat-flow-key', 'data-dshm-native-before-row'];
const LANE_RELEVANT_SELECTOR = LANE_RELEVANT_ATTRS.map(name => '[' + name + ']').join(',');
const LANE_SEAT_SELECTOR = LANE_RELEVANT_ATTRS.slice(1).map(name => '[' + name + ']').join(',');
function laneSubtreeRelevant(node) {
	if (node === null || node === undefined || typeof node !== 'object') return true;
	if (node.nodeType === 3 || node.nodeType === 8) return false;
	try {
		if (typeof node.matches === 'function' && node.matches(LANE_RELEVANT_SELECTOR)) return true;
		if (typeof node.querySelector === 'function') return node.querySelector(LANE_RELEVANT_SELECTOR) !== null;
	} catch (error) { return true; }
	return true;
}
function laneMutationRelevant(record) {
	try {
		if (record === null || record === undefined || typeof record !== 'object') return true;
		const target = record.target;
		if (target === null || target === undefined || typeof target !== 'object') return true;
		if (target.isConnected === false) return true;
		if (typeof target.closest !== 'function' || typeof target.matches !== 'function') return true;
		if (target.closest(LANE_SEAT_SELECTOR) !== null || target.matches(LANE_RELEVANT_SELECTOR)) return true;
		if (record.type === 'childList') {
			if (!record.addedNodes || !record.removedNodes) return true;
			for (const node of record.addedNodes) if (laneSubtreeRelevant(node)) return true;
			for (const node of record.removedNodes) if (laneSubtreeRelevant(node)) return true;
			return false;
		}
		if (record.type === 'attributes') {
			if (LANE_RELEVANT_ATTRS.includes(record.attributeName)) return true;
			return target.querySelector(LANE_SEAT_SELECTOR) !== null;
		}
		return true;
	} catch (error) { return true; }
}

// 索引仅记录结构候选。每次同步读取前先取出同一任务内尚未投递的变更，
// 会话归属、唯一性、显隐、插件来源与布局仍按现场重新校验。
function createLaneIndex() {
	if (typeof document === 'undefined' || typeof MutationObserver !== 'function') return null;
	let roots = null;
	let scope = null;
	const lists = new Map();
	const clear = () => { roots = scope = null; lists.clear(); };
	const handle = (records) => {
		if (!Array.isArray(records)) { clear(); return; }
		if (records.some(laneMutationRelevant)) clear();
	};
	let observer;
	try {
		observer = new MutationObserver(handle);
		if (typeof observer.takeRecords !== 'function' || typeof observer.observe !== 'function') return null;
		observer.observe(document, { childList: true, subtree: true, attributes: true,
			attributeFilter: LANE_RELEVANT_ATTRS });
	} catch (error) { return null; }
	const drain = () => {
		const records = observer.takeRecords();
		if (!Array.isArray(records)) { clear(); return; }
		if (records.some(laneMutationRelevant)) clear();
	};
	return {
		roots() {
			drain();
			if (roots === null) roots = document.querySelectorAll(CONVERSATION_CONTENT_SELECTOR);
			return roots;
		},
		rows(root, selector, keys) {
			drain();
			if (scope !== root) { lists.clear(); scope = root; }
			let byKey = lists.get(selector);
			if (!byKey) {
				byKey = new Map();
				for (const node of root.querySelectorAll(selector)) for (const key of seatGeometryKeys(node)) {
					const bucket = byKey.get(key);
					if (bucket) bucket.push(node); else byKey.set(key, [node]);
				}
				lists.set(selector, byKey);
			}
			const found = new Set();
			for (const key of keys.keys()) for (const node of byKey.get(key) || []) {
				if (node.isConnected && conversationNodeOwnedByRoot(node, root) && seatGeometryKeys(node).includes(key)) found.add(node);
			}
			return Array.from(found);
		},
		close() { observer.disconnect(); clear(); }
	};
}

function laneRows(root, selector, keys, index) {
	if (!keys) return queryConversationRoot(root, selector);
	if (!keys.size) return [];
	if (index) return index.rows(root, selector, keys);
	return queryConversationRoot(root, selector).filter(node => seatGeometryKeys(node).some(key => keys.has(key)));
}

// 只认 stock 在当前行内为获胜插件渲染的包装层。仅按族注册会误接管同族其他 key 的原生行。
const laneOwners = new WeakMap();
function nodeLaneOwners(ctx, node, kind, modulesBySlot) {
	if (typeof node.querySelectorAll !== 'function') return [];
	const owners = [];
	for (const wrapper of node.querySelectorAll('[data-slot][data-plugin]')) {
		const slot = readAssistantActionsAttrText(wrapper, 'data-slot');
		const moduleId = readAssistantActionsAttrText(wrapper, 'data-plugin');
		if (!CHAT_NODE_SEAT_SLOTS[kind].includes(slot) || !isExternalWebModule(moduleId)) continue;
		if (wrapper.closest('[data-chat-node-key]') !== node) continue;
		if (!wrapper.childElementCount && !String(wrapper.textContent || '').trim()) continue;
		// 每次同步重新读取获胜模块，同槽多行共享这一轮读数，不跨注册变更缓存。
		if (!modulesBySlot.has(slot)) {
			const entries = liveEntries(ctx, slot);
			const modules = new Set();
			if (Array.isArray(entries)) for (const row of entries) if (row) modules.add(row.module);
			modulesBySlot.set(slot, modules);
		}
		if (modulesBySlot.get(slot).has(moduleId)) owners.push(wrapper);
	}
	return owners;
}

// null 表示没有命中；0 表示命中但无独立高度。只读获胜插件自己的内容，
// 不读已固定高度的 seat / stock 容器，也不把百分比撑满的盒子反馈给原生。
function nodeLaneContentHeight(node, rect) {
	if (typeof node.getBoundingClientRect !== 'function') return node.ownerDocument ? null : 0;
	const box = node.getBoundingClientRect();
	if (Math.abs(box.left - rect.x) > 1 || Math.abs(box.top - rect.y) > 1) return null;
	let painted = false;
	let top = Infinity;
	let bottom = -Infinity;
	const measure = (r, el) => {
		if (!(r.height > 0) || Math.max(box.left, r.left, 0) >= Math.min(box.right, r.right, innerWidth)) return;
		if (Math.max(box.top, r.top, 0) < Math.min(box.bottom, r.bottom, innerHeight)) painted = true;
		if (el) {
			// Typed OM 保留百分比与 calc；getComputedStyle().height 已解析成像素。
			const sizing = typeof el.computedStyleMap === 'function' ? el.computedStyleMap() : el.style;
			const height = sizing && typeof sizing.get === 'function' ? sizing.get('height') : sizing?.height;
			if (String(height).includes('%')) return;
		}
		top = Math.min(top, r.top);
		bottom = Math.max(bottom, r.bottom);
	};
	for (const wrapper of laneOwners.get(node) || []) {
		for (const item of wrapper.childNodes) {
			if (item.nodeType === 3 && item.textContent.trim()) {
				const range = document.createRange();
				range.selectNodeContents(item);
				measure(range.getBoundingClientRect(), null);
			}
		}
		// 取插件各块的并集，包含被 seat 底边截断的后续内容，不累加嵌套高度。
		for (const el of wrapper.querySelectorAll('*')) {
			const r = el.getBoundingClientRect();
			if (!(r.height > 0 && r.width > 0)) continue;
			if (typeof el.checkVisibility === 'function' && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
			measure(r, el);
		}
	}
	if (!painted) return null;
	return bottom > top ? Math.min(720, Math.ceil(bottom - top)) : 0;
}

/**
 * 原位通道的可见标记：初始发现命令 / 工具行，收到几何后只核对本帧请求的键。
 * 与 `syncSeatFamilyVisible` 同一判定口径（注册 + 会话已在宿主的注入闸门里），
 * 差异只在"一族并列多条时不止投影首个"—— 原位几何本来就是逐节点定位。
 * @param previous - 上一轮挂过属性的节点或节点数组（可能已卸载）。
 * @returns 本轮挂上属性的节点数组（无则空数组）。
 */
function syncNodeLaneSeats(previous, root, ctx, rects, index) {
	const modulesBySlot = new Map();
	const next = [];
	const stale = Array.isArray(previous) ? previous : (previous === null || previous === undefined ? [] : [previous]);
	for (const node of stale) laneOwners.delete(node);
	if (typeof document === 'undefined' || document === null || root === null || root === undefined) {
		for (const node of stale) {
			try {
				if (typeof node.removeAttribute === 'function') node.removeAttribute(SEAT_VISIBLE_ATTR);
			} catch (error) { /* 非元素节点 */ }
		}
		return next;
	}
	for (const entry of CHAT_NODE_SEAT_KINDS) {
		if (!NODE_LANE_KINDS.includes(entry.kind)) continue;
		const list = laneRows(root, chatNodeSeatSelector(entry), rects, index);
		for (let i = 0; i < list.length && next.length < MAX_SEAT_NODES; i++) {
			const node = list[i];
			if (!node || typeof node !== 'object') continue;
			const owners = nodeLaneOwners(ctx, node, entry.kind, modulesBySlot);
			if (!owners.length) continue;
			laneOwners.set(node, owners);
			next.push(node);
			try {
				if (typeof node.setAttribute === 'function' && readAssistantActionsAttrText(node, SEAT_VISIBLE_ATTR) !== entry.kind) {
					node.setAttribute(SEAT_VISIBLE_ATTR, entry.kind);
				}
			} catch (error) { /* 非元素节点 */ }
		}
	}
	for (const node of stale) {
		if (next.includes(node)) continue;
		try {
			if (typeof node.removeAttribute === 'function') node.removeAttribute(SEAT_VISIBLE_ATTR);
		} catch (error) { /* 非元素节点 */ }
	}
	return next;
}

/**
 * 本 mode 承载的规范 kind 集合：`node-lane` 一条文档同时承载命令 / 工具两族，
 * 其余节点族按注册表单 kind（轨迹族仍是独立 view）。
 * @param mode - 生效模式。
 * @returns 规范 kind 数组；非节点族返回空数组。
 */
function nodeSeatKindsForMode(mode) {
	if (mode === MODE_NODE_LANE) return NODE_LANE_KINDS.slice();
	const entry = chatNodeSeatEntryForMode(mode);
	return entry === null ? [] : [entry.kind];
}

/**
 * 本 mode 要扫的 seat 选择器：与 `nodeSeatKindsForMode` 同源，一族可对应多个规范 kind。
 * @param mode - 生效模式。
 * @returns DOM 选择器数组（去重）。
 */
function nodeSeatSelectorsForMode(mode) {
	const selectors = [];
	for (const entry of CHAT_NODE_SEAT_KINDS) {
		if (nodeSeatKindsForMode(mode).includes(entry.kind) && !selectors.includes(chatNodeSeatSelector(entry))) {
			selectors.push(chatNodeSeatSelector(entry));
		}
	}
	return selectors;
}

/**
 * 命令、工具和用户前置分别要求真实外部注册。
 * 所有座位共用同一份会话文档，未注册的槽不能生成业务内容。
 */
const LANE_BEFORE_SLOT = 'conversation.chat.user.before';
const LANE_BEFORE_KEY = '13:input-message';
const LANE_BEFORE_ATTR = 'data-dshm-native-before-row';
function isBeforeSlot(row) {
	return row?.kind === 'user-node' && row.name === LANE_BEFORE_SLOT;
}

// 只在唯一会话根内授权当前可见的正式用户节点。选择器和组件均由原版 React 运行时执行。
// 页面只读获胜模块与已渲染内容；移动同一组座位时，不发新的 React 挂载通知。
function createLaneBefore(ctx, sessionId, index) {
	let active = new Map();
	let requests = '';
	let registered = false;
	function replace(next, signature) {
		const previous = active;
		active = next;
		for (const node of previous.keys()) {
			if (next.has(node)) continue;
			node.removeAttribute(SEAT_VISIBLE_ATTR);
			node.removeAttribute(SEAT_GEOMETRY_ATTR);
			node.removeAttribute('data-dshm-before-confirmed');
			node.toggleAttribute('inert', true);
			node.dispatchEvent(new Event('dshm-before-seat'));
		}
		for (const [node, row] of next) {
			const old = previous.get(node);
			if (!old || old.key !== row.key || old.seq !== row.seq || old.turn !== row.turn) {
				node.dispatchEvent(new Event('dshm-before-seat'));
			}
		}
		if (requests !== signature) {
			requests = signature;
			if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
				window.dispatchEvent(new Event('dshm-node-before-change'));
			}
		}
	}
	function clear() {
		registered = false;
		if (active.size || requests) replace(new Map(), '');
	}
	function sync(root, slots) {
		const ledger = seatAnchorLedger;
		if (!root || !slots.some(isBeforeSlot) || ledger.mode !== MODE_NODE_LANE ||
			!ledger.version || ledger.sessionId !== sessionId) { clear(); return 0; }
		const payload = readSeatGeometryPayload(MODE_NODE_LANE);
		if (!payload || payload.sessionId !== sessionId || payload.version !== ledger.version) { clear(); return 0; }
		const rows = payload.before;
		ledger.nodeBeforeSizes = [];
		if (!rows.size) { clear(); return 0; }
		const modules = new Set(slotWinningEntries(ctx, LANE_BEFORE_SLOT, 'chain')
			.filter(row => typeof row.select === 'function' && isThirdPartyModule(row.module) &&
				isExternalWebModule(row.module)).map(row => row.module));
		if (!modules.size) { clear(); return 0; }
		registered = true;
		const candidates = new Map();
		for (const seat of laneRows(root, '[data-chat-flow-kind="user"]', rows, index)) {
			const key = seat.getAttribute('data-chat-node-key');
			if (!rows.has(key)) continue;
			candidates.set(key, candidates.has(key) ? null : seat);
		}
		const next = new Map();
		for (const [key, row] of rows) {
			const seat = candidates.get(key);
			if (!seat || seat.isConnected === false || seat.getAttribute('data-chat-turn') !== String(row.turn) ||
				seat.closest('[hidden],[aria-hidden="true"],[inert]')) continue;
			const nodes = seat.querySelectorAll(':scope > [' + LANE_BEFORE_ATTR + ']');
			if (nodes.length !== 1) continue;
			const node = nodes[0];
			if (node.getAttribute(USER_BEFORE_SESSION_ATTR) !== sessionId ||
				node.getAttribute('data-dshm-before-seq') !== String(row.seq)) continue;
			next.set(node, row);
		}
		replace(next, JSON.stringify(Array.from(rows.values(), r => [r.key, r.turn, r.seq])));
		const measuring = [];
		for (const [node, row] of active) {
			const outlets = node.querySelectorAll(':scope > [data-slot="conversation.chat.user.before"]');
			const outlet = outlets[0];
			if (outlets.length !== 1 || !modules.has(outlet.getAttribute('data-plugin')) ||
				outlet.querySelector('[data-slot-error],[data-factory-error]')) {
				node.removeAttribute(SEAT_VISIBLE_ATTR);
				node.removeAttribute(SEAT_GEOMETRY_ATTR);
				node.removeAttribute('data-dshm-before-confirmed');
				node.toggleAttribute('inert', true);
				continue;
			}
			if (node.getAttribute(SEAT_VISIBLE_ATTR) !== 'user-before') node.setAttribute(SEAT_VISIBLE_ATTR, 'user-before');
			if (node.getAttribute(SEAT_GEOMETRY_ATTR) !== '1') node.setAttribute(SEAT_GEOMETRY_ATTR, '1');
			for (const [name, value] of [['max-width', row.maxWidth], ['left', row.x], ['top', row.y]]) {
				const px = value + 'px';
				if (node.style.getPropertyValue?.(name) !== px || node.style.getPropertyPriority?.(name) !== 'important') {
					node.style.setProperty(name, px, 'important');
				}
			}
			measuring.push({ node, row, outlet });
		}
		const confirmed = new Set();
		for (const { node, row, outlet } of measuring) {
			const box = node.getBoundingClientRect();
			const width = Math.ceil(box.width), height = Math.ceil(box.height);
			if (!(width > 0 && width <= row.maxWidth && height > 0 && height <= 720) ||
				!userTextNodeHasContent(outlet)) continue;
			const { key, turn, seq, x, y } = row;
			ledger.nodeBeforeSizes.push({ key, turn, seq, width, height });
			if (row.measureOnly || row.width !== width || row.height !== height ||
				!Number.isFinite(box.left) || !Number.isFinite(box.top) ||
				Math.abs(box.left - x) > 0.5 || Math.abs(box.top - y) > 0.5 ||
				ledger.anchors.length >= MAX_SEAT_RECTS) continue;
			confirmed.add(node);
			ledger.anchors.push({ key, turn, seq, x, y, width, height });
		}
		for (const { node } of measuring) {
			node.toggleAttribute('data-dshm-before-confirmed', confirmed.has(node));
			node.toggleAttribute('inert', !confirmed.has(node));
		}
		return confirmed.size;
	}
	return {
		sync, clear,
		beforeRowsActive() { return registered && requests.length > 0 && boundConversationSessionRoot(sessionId) !== null; },
		beforeRowActive(element, key, turn, seq) {
			const row = active.get(element);
			return !!row && row.key === key && row.turn === turn && row.seq === seq;
		}
	};
}

function nodeLaneRegistered(state) {
	if (!Array.isArray(state.seatSlotNames)) return false;
	return state.seatSlotNames.some(entry => entry && (NODE_LANE_KINDS.includes(entry.kind) || isBeforeSlot(entry)));
}

/**
 * 读取原生实测的节点矩形。
 *
 * **双匹配**：载荷的 `sessionId` 必须与注入的精确会话逐字相等，`mode` 必须是本模式；
 * 每条矩形的 `key` 还要与 seat 的核心节点 key 逐字相等（`${kind.length}:${kind}${id}`），
 * 不做末段 / 前缀变体。任一不符、坏 JSON、越界坐标、非正尺寸都按「没有矩形」处理 ——
 * 宁可这条 seat 不显示，也不把别的会话 / 别的节点 / 坏几何画到当前正文上。
 * @param mode - 生效模式。
 * @returns Map<节点 key, {x,y,width,height}>；无可用几何返回 null。
 */
function readSeatGeometryPayload(mode) {
	let raw = null;
	try { raw = globalThis[SEAT_GEOMETRY_GLOBAL]; } catch (error) { return null; }
	if (!raw || typeof raw !== 'object') return null;
	const sessionId = readSessionId();
	if (typeof sessionId !== 'string' || sessionId.length === 0) return null;
	if (raw.sessionId !== sessionId || raw.mode !== mode) return null;
	const version = typeof raw.version === 'string' && raw.version.length <= 64 ? raw.version : '';
	const list = Array.isArray(raw.rects) ? raw.rects : [];
	if (list.length > MAX_SEAT_RECTS) return null;
	const rects = new Map();
	const before = new Map();
	const seenBefore = new Set();
	for (let i = 0; i < list.length && rects.size < MAX_SEAT_RECTS; i++) {
		const row = list[i];
		if (!row || typeof row !== 'object') continue;
		if (typeof row.key !== 'string' || row.key.length === 0 || row.key.length > 512) continue;
		const x = Number(row.x);
		const y = Number(row.y);
		const width = Number(row.width);
		const height = Number(row.height);
		if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(width) || !Number.isFinite(height)) continue;
		if (Math.abs(x) > MAX_SEAT_RECT_COORD || Math.abs(y) > MAX_SEAT_RECT_COORD) continue;
		if (!(width > 0) || !(height > 0) || width > MAX_SEAT_RECT_COORD || height > MAX_SEAT_RECT_COORD) continue;
		// 可选垂直裁剪：仅 node-lane 的命令 / 工具 seat 允许携带 clipTop / clipBottom，
		// 值为相对整行顶 / 底裁掉的非负 vp 像素。出现字段即严格校验，非法则该条按未命中处理。
		let clipTop = 0;
		let clipBottom = 0;
		let clipSum = 0;
		if (mode === MODE_NODE_LANE) {
			const rawClipTop = row.clipTop;
			const rawClipBottom = row.clipBottom;
			const hasClip = rawClipTop !== undefined || rawClipBottom !== undefined;
			const clipAllowed = row.key.startsWith('9:tool-call') || row.key.startsWith('7:command');
			if (hasClip && !clipAllowed) continue;
			if (hasClip) {
				if (rawClipTop !== undefined) {
					if (typeof rawClipTop !== 'number' || !Number.isFinite(rawClipTop) || rawClipTop < 0) continue;
					clipTop = rawClipTop;
				}
				if (rawClipBottom !== undefined) {
					if (typeof rawClipBottom !== 'number' || !Number.isFinite(rawClipBottom) || rawClipBottom < 0) continue;
					clipBottom = rawClipBottom;
				}
				clipSum = clipTop + clipBottom;
				if (!Number.isFinite(clipSum) || clipSum >= height) continue;
			}
		}
		if (mode === MODE_NODE_LANE && row.key.startsWith(LANE_BEFORE_KEY)) {
			if (seenBefore.has(row.key)) { before.delete(row.key); continue; }
			seenBefore.add(row.key);
			const { key, turn, seq, maxWidth, measureOnly } = row;
			if (!version || key.length <= LANE_BEFORE_KEY.length || !Number.isSafeInteger(turn) || turn < 0 ||
				!Number.isSafeInteger(seq) || seq < 0 || typeof measureOnly !== 'boolean' ||
				!Number.isInteger(maxWidth) || maxWidth < 1 || maxWidth > 900 ||
				row.x !== x || row.y !== y || row.width !== width || row.height !== height ||
				width > maxWidth || height > 720 || (measureOnly && height !== 1) ||
				x + width <= 0 || y + height <= 0 || x >= globalThis.innerWidth || y >= globalThis.innerHeight) continue;
			before.set(key, { key, turn, seq, maxWidth, measureOnly, x, y, width, height });
			continue;
		}
		// 只按核心节点 key **逐字**入表：核心 `conversationContextKey(kind,id)` 是
		// `${kind.length}:${kind}${id}`（命令 `7:command<id>`、工具 `9:tool-call<callId>`），
		// 宿主按同一编码下发。禁止再按 `:` / `/` 末段做模糊变体，否则不同会话 / 不同节点的
		// 同尾 key 会互相串目标（坐标碰撞）。会话唯一性由整份载荷的 `sessionId` 闸门保证。
		// 原始 x/y/width/height 始终保持不变，clipTop / clipBottom 仅作为可选的视觉裁剪附加字段。
		rects.set(row.key, clipSum > 0
			? { x, y, width, height, clipTop, clipBottom }
			: { x, y, width, height });
	}
	// 版本：宿主每次推几何都会带一个新序号；页面把**应用过的那个**原样回报，
	// 宿主只认与"最后一次推出去"相同的版本，滚动后旧的锚定不再有资格接管命中。
	return { sessionId, version, rects, before };
}

/** 兼容旧的只读矩形入口：没有可用几何时仍是 null。 */
function readSeatGeometry(mode) {
	const payload = readSeatGeometryPayload(mode);
	return payload === null || payload.rects.size === 0 ? null : payload.rects;
}

/** 一条 seat 的所有可用 key：核心节点 key 优先，退回 flow key（同一套精确读数）。 */
function seatGeometryKeys(node) {
	const keys = [];
	const nodeKey = readSeatNodeKey(node);
	if (nodeKey.length > 0) keys.push(nodeKey);
	const flowKey = readAssistantActionsAttrText(node, 'data-chat-flow-key');
	if (flowKey.length > 0 && flowKey !== nodeKey) keys.push(flowKey);
	return keys;
}

/** 可选垂直裁剪对应的 CSS `clip-path: inset(...)` 值；无裁剪返回空串。 */
function seatClipPathValue(rect) {
	const clipTop = rect && typeof rect.clipTop === 'number' && Number.isFinite(rect.clipTop) && rect.clipTop > 0
		? rect.clipTop : 0;
	const clipBottom = rect && typeof rect.clipBottom === 'number' && Number.isFinite(rect.clipBottom) && rect.clipBottom > 0
		? rect.clipBottom : 0;
	if (clipTop === 0 && clipBottom === 0) return '';
	const px = (value) => Math.round(value * 100) / 100 + 'px';
	return 'inset(' + px(clipTop) + ' 0px ' + px(clipBottom) + ' 0px)';
}

const seatClipPathOriginals = new WeakMap();

/** 还原首次覆盖前的内联 clip-path 与优先级；未覆盖过的节点不动。 */
function restoreSeatClipPath(node) {
	const original = seatClipPathOriginals.get(node);
	if (original === undefined) return;
	seatClipPathOriginals.delete(node);
	const style = node && node.style;
	if (!style) return;
	try {
		if (original.value) {
			style.setProperty('clip-path', original.value, original.priority);
		} else if (typeof style.removeProperty === 'function') {
			style.removeProperty('clip-path');
		}
	} catch (error) { /* 属性缺失 */ }
}

/** 只在 node-lane 需要裁剪时写入内联 clip-path；无裁剪时精确还原。 */
function applySeatClipPath(node, value) {
	const style = node && node.style;
	if (!style) return;
	if (!value) {
		restoreSeatClipPath(node);
		return;
	}
	if (typeof style.setProperty !== 'function') return;
	const currentValue = typeof style.getPropertyValue === 'function' ? style.getPropertyValue('clip-path') : '';
	const currentPriority = typeof style.getPropertyPriority === 'function' ? style.getPropertyPriority('clip-path') : '';
	if (currentValue === value && currentPriority === 'important') return;
	if (!seatClipPathOriginals.has(node)) {
		seatClipPathOriginals.set(node, { value: currentValue, priority: currentPriority });
	}
	style.setProperty('clip-path', value, 'important');
}

/** 逐条把矩形写成 inline 几何（`!important` 才压得住样式表里的本族规则）。 */
function writeSeatGeometry(node, rect) {
	const style = node && node.style;
	if (!style || typeof style.setProperty !== 'function') return false;
	const px = (value) => Math.round(value * 100) / 100 + 'px';
	style.setProperty('position', 'fixed', 'important');
	style.setProperty('left', px(rect.x), 'important');
	style.setProperty('top', px(rect.y), 'important');
	style.setProperty('width', px(rect.width), 'important');
	style.setProperty('height', px(rect.height), 'important');
	style.setProperty('margin', '0', 'important');
	style.setProperty('padding', '0', 'important');
	style.setProperty('transform', 'none', 'important');
	style.setProperty('right', 'auto', 'important');
	style.setProperty('bottom', 'auto', 'important');
	style.setProperty('z-index', '85', 'important');
	style.setProperty('overflow', 'hidden', 'important');
	style.setProperty('box-sizing', 'border-box', 'important');
	style.setProperty('background', 'transparent', 'important');
	style.setProperty('border', '0', 'important');
	style.setProperty('box-shadow', 'none', 'important');
	style.setProperty('border-radius', '0', 'important');
	style.setProperty('visibility', 'visible', 'important');
	if (typeof node.setAttribute === 'function') node.setAttribute(SEAT_GEOMETRY_ATTR, '1');
	return true;
}

/** 收回一条 seat 的原位几何：滚动出屏 / 行被复用 / 会话切换都走这里，不留旧坐标。 */
function clearSeatGeometry(node) {
	laneStyles.delete(node);
	restoreSeatClipPath(node);
	const style = node && node.style;
	if (typeof node?.removeAttribute === 'function') {
		try { node.removeAttribute(SEAT_GEOMETRY_ATTR); } catch (error) { /* 非元素节点 */ }
	}
	if (!style || typeof style.removeProperty !== 'function') return;
	for (const name of ['position', 'left', 'top', 'width', 'height', 'margin', 'padding', 'transform',
		'inset', 'z-index', 'overflow', 'box-sizing', 'background', 'border', 'box-shadow', 'border-radius',
		'visibility']) {
		try { style.removeProperty(name); } catch (error) { /* 属性缺失 */ }
	}
}

/**
 * 全量对位：把本 mode 的每条 seat 按 key 精确映射到原生矩形。
 * 只有命中矩形的 seat 才在原位显示并可交互；其余收回内联样式（CSS 之后一律不显示）。
 * 每次快照 / 观察器回调 / 原生推几何都跑一遍 —— 滚动、复用、卸载都收敛到同一条路径。
 * @param mode - 生效模式。
 * @returns 命中并完成定位的 seat 条数（0 = 空态，整层不占位、不拦指针）。
 */
/** 本拍真正写过原位几何的节点集合（用于目标失效 / 卸载时逐条收回内联样式）。 */
let seatGeometryNodes = new Set();

/** 收回本拍之前写过的全部几何与缓存（目标根失效 / 模式卸载）。 */
function clearTrackedSeatGeometry() {
	const tracked = seatGeometryNodes;
	seatGeometryNodes = new Set();
	for (const node of tracked) clearSeatGeometry(node);
	seatAnchorLedger = EMPTY_ANCHOR_LEDGER;
}

// 只复用仍与上轮完全相同的行内样式。stock 复用行、重写样式或摘掉标记时完整恢复。
const laneStyles = new WeakMap();
function writeLaneGeometry(node, rect) {
	const last = laneStyles.get(node);
	const clipValue = seatClipPathValue(rect);
	const lastClip = last === undefined ? '' : seatClipPathValue(last.rect);
	if (last && readAssistantActionsAttrText(node, SEAT_GEOMETRY_ATTR) === '1'
		&& readAssistantActionsAttrText(node, 'style') === last.css) {
		for (const [key, name] of [['x', 'left'], ['y', 'top'], ['width', 'width'], ['height', 'height']]) {
			if (last.rect[key] === rect[key]) continue;
			node.style.setProperty(name, Math.round(rect[key] * 100) / 100 + 'px', 'important');
		}
		if (lastClip !== clipValue) {
			applySeatClipPath(node, clipValue);
		}
	} else {
		if (!writeSeatGeometry(node, rect)) return false;
		if (clipValue || lastClip !== clipValue) applySeatClipPath(node, clipValue);
	}
	const css = readAssistantActionsAttrText(node, 'style');
	if (css) laneStyles.set(node, { rect, css });
	return true;
}

function applySeatGeometry(mode, laneRoot, laneSeats, index) {
	const previousLedger = seatAnchorLedger;
	const selectors = nodeSeatSelectorsForMode(mode);
	const sessionId = typeof readSessionId === 'function' ? readSessionId() : '';
	const root = selectors.length === 0 || typeof document === 'undefined' || document === null
		|| typeof sessionId !== 'string' || sessionId.length === 0
		? null : boundConversationSessionRoot(sessionId, index);
	if (selectors.length === 0 || typeof document === 'undefined' || document === null || root === null) {
		// 目标根缺失 / 失效：收回旧内联几何、可见标记依赖的几何属性与锚定账本缓存。
		clearTrackedSeatGeometry();
		if (mode === MODE_NODE_LANE) notifyNodeLaneSeatRevoked(previousLedger, seatAnchorLedger);
		return 0;
	}
	// 读取失败（会话 / 形态不符、坏 JSON、空载荷）⇒ 本拍没有任何锚定，账本必须一起清空：
	// 否则上一拍的旧坐标会继续被当成已锚定上报给宿主。
	const payload = readSeatGeometryPayload(mode);
	const rects = payload === null || payload.rects.size === 0 ? null : payload.rects;
	const anchored = [];
	const nextNodes = new Set();
	// 只复用本次同步、同一根下的已核验列表。每帧仍需重新核对插件注册和真实可见性。
	const lane = mode === MODE_NODE_LANE;
	const candidates = [];
	const lists = lane ? (root === laneRoot && Array.isArray(laneSeats) ? [laneSeats] : [])
		: selectors.map(selector => queryConversationRoot(root, selector));
	for (const list of lists) {
		for (const node of list) {
			if (!node || typeof node !== 'object') continue;
			let rect = null;
			let usedKey = '';
			if (rects !== null) {
				for (const key of seatGeometryKeys(node)) {
					if (rects.has(key)) { rect = rects.get(key); usedKey = key; break; }
				}
			}
			if (rect === null) continue;
			if (!(lane ? writeLaneGeometry(node, rect) : writeSeatGeometry(node, rect))) continue;
			nextNodes.add(node);
			candidates.push({ node, rect, usedKey });
		}
	}
	for (const node of seatGeometryNodes) {
		if (!nextNodes.has(node)) clearSeatGeometry(node);
	}
	seatGeometryNodes = nextNodes;
	// 先写完全部坐标，再连续读取布局，最后统一回收隐藏项，避免每行触发同步布局。
	const hidden = [];
	for (const { node, rect, usedKey } of candidates) {
		const contentHeight = lane ? nodeLaneContentHeight(node, rect) : 0;
		if (contentHeight === null) {
			hidden.push(node);
			continue;
		}
		if (anchored.length < MAX_SEAT_RECTS) {
			const anchor = { key: usedKey, x: rect.x, y: rect.y, width: rect.width, height: rect.height };
			if (contentHeight > 0) anchor.contentHeight = contentHeight;
			anchored.push(anchor);
		}
	}
	for (const node of hidden) {
		nextNodes.delete(node);
		clearSeatGeometry(node);
	}
	seatAnchorLedger = payload === null ? EMPTY_ANCHOR_LEDGER
		: { mode, sessionId: payload.sessionId, version: payload.version, anchors: anchored };
	notifyNodeLaneSeatRevoked(previousLedger, seatAnchorLedger);
	return nextNodes.size;
}

/**
 * 本拍真实锚定的 seat 清单（快照回报宿主的唯一来源）。
 *
 * 每条形如 {key,x,y,width,height}，只包含这一拍 applySeatGeometry 真的写进 DOM 的
 * 精确节点 key 与坐标；sessionId / version 是页面实际应用的那份载荷的归属与版本。
 * 未注册、无载荷、会话不符、空载荷一律返回空清单 —— 宿主据此关闭整层命中，
 * 绝不拿上一拍还记得的矩形继续拦截指针。
 * @param mode - 生效模式。
 * @returns sessionId / version / anchors 三元读数。
 */
function readAnchoredSeatAnchors(mode) {
	const empty = { sessionId: '', version: '', anchors: [] };
	if (seatAnchorLedger.mode !== mode || (seatAnchorLedger.anchors.length === 0 &&
		!seatAnchorLedger.nodeBeforeSizes?.length)) return empty;
	const sessionId = readSessionId();
	if (typeof sessionId !== 'string' || sessionId.length === 0) return empty;
	if (boundConversationSessionRoot(sessionId) === null) return empty;
	if (seatAnchorLedger.sessionId !== sessionId) return empty;
	return { sessionId: seatAnchorLedger.sessionId, version: seatAnchorLedger.version,
		anchors: seatAnchorLedger.anchors, beforeSizes: seatAnchorLedger.nodeBeforeSizes ?? [] };
}

/**
 * 已按原生矩形定位的 seat 条数（快照上报用）。
 * 只数带几何标记的元素，不重新读原生载荷 —— 与 `applySeatGeometry` 的结论严格同源。
 * @param mode - 生效模式。
 * @returns 当前在屏、已定位的 seat 条数。
 */
function readAnchoredSeatCount(mode) {
	const selectors = nodeSeatSelectorsForMode(mode);
	if (selectors.length === 0 || typeof document === 'undefined' || document === null) return 0;
	const sessionId = readSessionId();
	if (typeof sessionId !== 'string' || sessionId.length === 0) return 0;
	const root = boundConversationSessionRoot(sessionId);
	if (root === null) return 0;
	let count = 0;
	for (const selector of selectors) {
		count += queryConversationRoot(root, selector + '[' + SEAT_GEOMETRY_ATTR + ']').length;
	}
	return count;
}

/**
 * 轨迹行可重入标记：把每个 `tr[data-trajectory-row-key]` 补成规范 seat
 * （`data-chat-flow-kind="trajectory"` + `data-chat-node-key=<行 key>`）。
 * 只补缺的字段；已有别的 kind 的行一律跳过（别的族不能串账）。返回本轮命中的行清单，
 * 上一轮写过而这一轮不在清单里的行，属性会被摘掉 —— 幂等且可回退。
 * @param tagged - 上一轮命中的行。
 * @returns 本轮命中的行。
 */
function tagTrajectoryRows(tagged, root) {
	const next = [];
	if (typeof document === 'undefined' || document === null) return next;
	if (root === null || root === undefined) {
		untagTrajectoryRows(tagged);
		return next;
	}
	const rows = queryConversationRoot(root, TRAJECTORY_ROW_SELECTOR);
	for (let i = 0; i < rows.length && next.length < MAX_SEAT_NODES; i++) {
		const row = rows[i];
		const key = readAssistantActionsAttrText(row, TRAJECTORY_ROW_KEY_ATTR);
		if (key.length === 0) continue;
		const kind = readAssistantActionsAttrText(row, CHAT_FLOW_KIND_ATTR);
		if (kind.length > 0 && kind !== TRAJECTORY_ROW_KIND) continue;
		try {
			if (kind !== TRAJECTORY_ROW_KIND) row.setAttribute(CHAT_FLOW_KIND_ATTR, TRAJECTORY_ROW_KIND);
			if (readAssistantActionsAttrText(row, CHAT_NODE_KEY_ATTR) !== key) {
				row.setAttribute(CHAT_NODE_KEY_ATTR, key);
			}
		} catch (error) {
			continue;
		}
		next.push(row);
	}
	untagTrajectoryRows(tagged.filter((row) => next.indexOf(row) === -1));
	return next;
}

/** 只摘掉本补丁写过的轨迹标记（kind 仍是 trajectory 才动），不改行本身。 */
function untagTrajectoryRows(tagged) {
	for (const row of tagged) {
		try {
			if (readAssistantActionsAttrText(row, CHAT_FLOW_KIND_ATTR) === TRAJECTORY_ROW_KIND) {
				row.removeAttribute(CHAT_FLOW_KIND_ATTR);
			}
			const key = readAssistantActionsAttrText(row, TRAJECTORY_ROW_KEY_ATTR);
			if (key.length > 0 && readAssistantActionsAttrText(row, CHAT_NODE_KEY_ATTR) === key) {
				row.removeAttribute(CHAT_NODE_KEY_ATTR);
			}
		} catch (error) { /* 行已卸载 */ }
	}
}

/** 某族是否有插件注册：只有注册了才允许切视图 / 打标记，绝不用 Web 版重画原生已有内容。 */
function seatFamilyRegistered(state, kind) {
	const rows = Array.isArray(state.seatSlotNames) ? state.seatSlotNames : [];
	return rows.some((entry) => entry !== null && typeof entry === 'object' && entry.kind === kind);
}

/** 各 kind 族白名单槽的当前注册清单：返回 `[{ kind, name }]`；读数缺失即空，不臆造。 */
function readRegisteredSeatSlots(ctx, laneOnly = false) {
	const out = [];
	for (const entry of CHAT_NODE_SEAT_KINDS) {
		if (laneOnly && !NODE_LANE_KINDS.includes(entry.kind) && entry.kind !== 'user-node') continue;
		const names = laneOnly && entry.kind === 'user-node' ? [LANE_BEFORE_SLOT] : CHAT_NODE_SEAT_SLOTS[entry.kind] ?? [];
		for (const name of names) {
			if (name === 'conversation.chat.user.before') {
				// 仅确认存在外部链注册。原版按消息来源调用 select，探针不构造消息或执行选择器。
				if (!slotWinningEntries(ctx, name, 'chain').some(row =>
					typeof row.select === 'function' && isThirdPartyModule(row.module) && isExternalWebModule(row.module))) continue;
			} else if (!hasThirdPartySlotRegistration(ctx, name)) continue;
			out.push({ kind: entry.kind, name });
		}
	}
	return out;
}

/**
 * user-before 可见标记：与 assistant-render 相同，只与上次已验证的 marker 比较，
 * 新旧不同才摘旧挂新；值取已验证 marker 上的 messageId，供 CSS 专用属性门使用。
 */
function syncUserBeforeVisible(previous, next) {
	if (previous === next) return next;
	if (previous !== null) {
		try {
			previous.removeAttribute(USER_BEFORE_VISIBLE_ATTR);
		} catch (error) { /* 非元素节点 */ }
	}
	if (next === null) return null;
	try {
		next.setAttribute(USER_BEFORE_VISIBLE_ATTR, readAssistantActionsAttrText(next, USER_BEFORE_ROOT_ATTR));
	} catch (error) { /* 非元素节点 */ }
	return next;
}

function syncAssistantActionsToastOwner(previous, next) {
	if (previous === next) return next;
	if (previous !== null) {
		try {
			if (typeof previous.removeAttribute === 'function') previous.removeAttribute(ASSISTANT_ACTIONS_TOAST_OWNER_ATTR);
		} catch (error) { /* 非元素节点 */ }
	}
	if (next === null) return null;
	try {
		if (typeof next.setAttribute === 'function') next.setAttribute(ASSISTANT_ACTIONS_TOAST_OWNER_ATTR, '');
	} catch (error) { /* 非元素节点 */ }
	return next;
}

function assistantActionsSnapshot(state) {
	const userSurface = userSlotSurfaceForMode(state.mode);
	const seatEntry = chatNodeSeatEntryForMode(state.mode);
	const target = state.target;
	// 目标会话的唯一真实正文根：节点族扫描 / 可见 / 几何只在该根内生效；
	// 没有根时注入值不能证明真实会话，也不能投影任何节点族信号。
	const sessionRoot = target !== null && typeof target.sessionId === 'string' && target.sessionId.length > 0
		? boundConversationSessionRoot(target.sessionId) : null;
	const emptySeatScan = { status: 'assistant-actions-empty', children: 0, marker: null };
	let scan;
	if (userSurface !== null) {
		scan = scanUserSlot(state.target, userSurface, state.ctx);
	} else if (seatEntry !== null && !seatFamilyRegistered(state, seatEntry.kind)) {
		// 节点族注册门（wave5）：没有插件注册就没有要投影的插件 UI，绝不能拿 Web 版
		// 重画原生已经自绘好的内容（命令行 / 工具行 / 轨迹表）。未注册统一归空态。
		scan = emptySeatScan;
	} else if (state.mode === MODE_NODE_LANE) {
		scan = nodeLaneRegistered(state) ? scanNodeLaneSeats(state.target, sessionRoot) : emptySeatScan;
	} else if (state.mode === MODE_ACTION_CARD) {
		scan = scanActionCard(state.target);
	} else if (state.mode === MODE_ASSISTANT_RENDER) {
		scan = scanAssistantRender(state.target);
	} else if (state.mode === MODE_USER_BEFORE) {
		scan = scanUserBefore(state.target);
		// 尺寸或字体加载可能没有 DOM 变更。快照与观察者共用可见标记，避免上次空状态残留。
		state.visibleUserBefore = syncUserBeforeVisible(state.visibleUserBefore ?? null,
			scan.status === 'ready' ? scan.marker : null);
	} else if (seatEntry !== null) {
		scan = scanConversationNodeSeat(state.target, state.mode, sessionRoot);
	} else {
		scan = scanAssistantActions(state.target);
	}
	const registered = userSurface !== null && state.ctx !== undefined
		? userSlotRegistered(state.ctx, userSurface.slot)
		: (userSurface !== null && state.registered === true);
	if (userSurface !== null) state.registered = registered;
	state.toastOwner = syncAssistantActionsToastOwner(
		state.toastOwner,
		scan.status === 'ready' && scan.marker !== undefined ? scan.marker : null
	);
	// scan 的 ready/empty/missing 只作为本次快照结论，不写回 state.error；
	// 非 ready 时优先保留上游明确上报的 terminal error。子槽未注册是最高优先级结论：
	// 页面不得点亮浮层，原生气泡保持原样。
	const error = userSurface !== null && (!registered || scan.status === USER_SLOT_UNREGISTERED)
		? USER_SLOT_UNREGISTERED
		: (scan.status === 'ready'
			? ''
			: (state.error.length > 0 ? state.error : scan.status));
	// 注册信号随**真实绑定**的精确目标隔离：目标对象存在 / 注入非空 / openSessionOnce 成功
	// 都不够，必须由当前唯一且归属逐字相等的目标会话正文根证明；只有**已有精确归属的
	// 非节点族 marker**（assistant-actions / assistant-render / user-before / 用户子槽）
	// 保留用其自身会话属性作绑定证据的原有行为。节点族 seat marker 不带会话属性，
	// 不得回退到注入值证明真实会话。
	const nodeFamilyMode = seatEntry !== null || state.mode === MODE_NODE_LANE;
	const markerOwnershipMode = !nodeFamilyMode && (userSurface !== null
		|| state.mode === MODE_ASSISTANT_ACTIONS || state.mode === MODE_ACTION_CARD
		|| state.mode === MODE_ASSISTANT_RENDER || state.mode === MODE_USER_BEFORE);
	const scanBound = markerOwnershipMode && scan.status === 'ready' && scan.marker !== null && scan.marker !== undefined
		&& readAssistantActionsAttrText(scan.marker,
			userSurface !== null ? USER_BEFORE_SESSION_ATTR : ASSISTANT_ACTIONS_SESSION_ATTR) === target?.sessionId
		&& typeof target?.sessionId === 'string' && target.sessionId.length > 0;
	const sessionBound = target !== null
		&& (sessionRoot !== null || scanBound);
	const chatBodySlotNames = sessionBound && Array.isArray(state.chatBodySlots) ? state.chatBodySlots : [];
	// 多 kind 选座清单：仅在目标正文根内现扫（带 kind + 节点 id + 族槽名），排除嵌套子会话。
	const seatNodes = sessionBound && sessionRoot !== null ? scanChatNodeSeats(sessionRoot) : [];
	const seatSlotNames = sessionBound && Array.isArray(state.seatSlotNames) ? state.seatSlotNames : [];
	const seatKindCounts = {};
	for (const node of seatNodes) {
		seatKindCounts[node.kind] = (seatKindCounts[node.kind] ?? 0) + 1;
	}
	return {
		mode: state.mode,
		ready: scan.status === 'ready' && (userSurface === null || registered),
		// 子槽面额外带「槽名 + 第三方是否真实注册」；非子槽面不带这两个字段。
		...(userSurface === null ? {} : { slot: userSurface.slot, registered }),
		...(userSurface && registered && scan.userSlotWidth > 0 && scan.userSlotHeight > 0
			? { userSlotWidth: scan.userSlotWidth, userSlotHeight: scan.userSlotHeight } : {}),
		sessionId: target !== null ? target.sessionId : '',
		messageId: target !== null ? target.messageId : '',
		selected: target !== null ? target.messageId : '',
		turn: target !== null ? target.turn : -1,
		seq: target !== null ? target.seq : -1,
		children: scan.children,
		status: scan.status,
		error,
		// 注册驱动的入口信号：白名单正文槽当前有插件注册的数量与槽名清单（0 = 无注册）。
		chatBodySlotCount: chatBodySlotNames.length,
		chatBodySlotNames,
		// 多 kind 选座：节点清单（kind + 节点 id + 族槽名）、族内注册槽名清单、逐 kind 计数。
		seatNodes,
		seatSlotNames,
		seatKindCounts
	};
}

/**
 * 节点族的注入目标：只绑**精确会话**，不绑单条消息。命令 / 工具 / 轨迹三族本来就按
 * 族内全部 seat 投影（一族可并列多条），要求 messageId 反而会把真页面挡在
 * `assistant-actions-target-invalid`。空会话仍返回 null（不加载）。
 * @param sessionId - 原生注入的会话 id。
 */
function readNodeFamilyTarget(sessionId) {
	if (typeof sessionId !== 'string' || sessionId.length === 0) return null;
	return { sessionId, messageId: '', turn: -1, seq: -1 };
}

/**
 * assistant-actions / action-card / assistant-render / user-before 模式：只按精确目标
 * 打开一次会话，等待唯一真实标记上屏。后三者复用同一套绑定、CSS 与状态 RPC，
 * 只把扫描、可见标记和页面载荷换成各自版本（user-before 认标记自身的元素子节点或非空文本）。
 * @param ctx - 客户端根上下文。
 * @param mode - 生效模式（默认 assistant-actions，避免老调用点改变行为）。
 */
function applyAssistantActionsMode(ctx, mode = MODE_ASSISTANT_ACTIONS) {
	const effective = mode === MODE_ACTION_CARD
		? MODE_ACTION_CARD
		: (mode === MODE_ASSISTANT_RENDER
			? MODE_ASSISTANT_RENDER
			: (mode === MODE_USER_BEFORE ? MODE_USER_BEFORE
				: (userSlotSurfaceForMode(mode) !== null
					? mode
					: (chatNodeSeatEntryForMode(mode) !== null || mode === MODE_NODE_LANE
						? mode : MODE_ASSISTANT_ACTIONS))));
	activeMode = effective;
	const userSurface = userSlotSurfaceForMode(effective);
	const sessionId = readSessionId();
	const nodeFamily = chatNodeSeatEntryForMode(effective) !== null || effective === MODE_NODE_LANE;
	const target = effective === MODE_ACTION_CARD
		? readActionCardTarget(sessionId)
		: (nodeFamily ? readNodeFamilyTarget(sessionId)
			: readAssistantActionsTarget(globalThis[ASSISTANT_ACTIONS_TARGET_GLOBAL], sessionId));
	const state = {
		mode: effective,
		target,
		toastOwner: null,
		// 子槽面：该槽当前是否存在第三方生效注册；快照每次现读台账，订阅只用于跟手隐藏。
		ctx,
		registered: userSurface !== null ? userSlotRegistered(ctx, userSurface.slot) : false,
		error: target !== null ? '' : 'assistant-actions-target-invalid',
		// assistant-step seat 白名单槽的当前注册清单；effect 内现读并随台账订阅刷新。
		chatBodySlots: [],
		// 多 kind 族槽注册清单（[{ kind, name }]）；同 chatBodySlots 口径现读 + 订阅刷新。
		seatSlotNames: []
	};
	let syncNodeSeatVisuals = () => {};
	const laneIndex = effective === MODE_NODE_LANE ? createLaneIndex() : null;
	const beforeLane = effective === MODE_NODE_LANE ? createLaneBefore(ctx, sessionId, laneIndex) : null;
	let fileRowHost = null;
	const bridge = {
		mode: effective,
		sessionId: target !== null ? target.sessionId : '',
		selected: target !== null ? target.messageId : '',
		/*
		 * 每拍把原生矩形重新对一次位：滚动 / 复用 / 几何变化都靠这一拍收敛，
		 * 页面渲染导致的 seat 重建也能立刻回到原位。非节点族零开销。
		 */
		snapshot() {
			// 先同步目标根内的可见标记 / 对位再出快照：目标根失效时同拍收回旧标记、
			// 内联几何与锚定账本，宿主不会读到上一拍的残留。非节点族零开销。
			if (nodeFamily) {
				if (typeof syncNodeSeatVisuals === 'function') syncNodeSeatVisuals();
				else { try { applySeatGeometry(effective); } catch (error) { /* 无 DOM */ } }
			}
			const value = assistantActionsSnapshot(state);
			if (effective === MODE_CONVERSATION_NODE && fileRowHost !== null) {
				try {
					value.fileRowReady = fileRowHost.ready() === true;
					const overlay = fileRowHost.overlay();
					value.overlayVisible = value.overlayVisible === true || overlay.overlayVisible === true;
					value.overlayInteractive = value.overlayInteractive === true || overlay.overlayInteractive === true;
					value.overlayCloseRequested = overlay.overlayCloseRequested === true;
				} catch (error) { /* 无 DOM 或宿主已清理 */ }
			}
			value.seatAnchored = nodeFamily ? readAnchoredSeatCount(effective) : 0;
			// 原位通道的命中凭据：族未注册时一并清空，绝不带出任何 seat 或矩形。
			const laneRegistered = effective === MODE_NODE_LANE ? nodeLaneRegistered(state) : true;
			const anchors = nodeFamily && laneRegistered
				? readAnchoredSeatAnchors(effective) : { sessionId: '', version: '', anchors: [] };
			value.nodeAnchors = anchors.anchors;
			if (beforeLane) value.nodeBeforeSizes = anchors.beforeSizes ?? [];
			value.nodeAnchorSessionId = anchors.sessionId;
			value.nodeGeometryVersion = anchors.version;
			return value;
		},
		/*
		 * 原生实测几何的入口（wave6）：宿主按真实节点 key + onAreaChange 收集矩形，
		 * 滚动 / 复用 / 卸载后整份推来。这里只做逐条精确对位，不合成事件、不改插件 DOM 内容，
		 * 也不接管插件自己的点击 —— 命中区域由宿主 responseRegion 限定到这些矩形。
		 */
		setNodeGeometry(payload, version) {
			return pushGeometry(payload, version, false);
		}
	};
	// 仅通道支持推送即回执。与旧布尔接口共用校验和对位，回执不再调用整页 snapshot。
	if (effective === MODE_NODE_LANE) {
		bridge.beforeRowsActive = () => globalThis[SURFACE_GLOBAL] === bridge && readSessionId() === sessionId &&
			beforeLane.beforeRowsActive();
		bridge.beforeRowActive = (element, key, turn, seq) => globalThis[SURFACE_GLOBAL] === bridge &&
			readSessionId() === sessionId && beforeLane.beforeRowActive(element, key, turn, seq);
		bridge.setNodeGeometryAndSnapshot = (payload, version) => pushGeometry(payload, version, true) || null;
	}

	function pushGeometry(payload, version, receipt) {
		if (!nodeFamily || !payload || typeof payload !== 'object') return false;
		const session = readSessionId();
		if (payload.sessionId !== session || payload.mode !== effective || target?.sessionId !== session) return false;
		const root = boundConversationSessionRoot(session, laneIndex);
		if (root === null) {
			beforeLane?.clear();
			try { applySeatGeometry(effective); } catch (error) { /* 无 DOM */ }
			return false;
		}
		if (typeof version !== 'string' || version.length === 0 || version.length > 64) return false;
		if (receipt && globalThis[SURFACE_GLOBAL] !== bridge) return false;
		try {
			const composed = { sessionId: session, mode: effective, version,
				rects: Array.isArray(payload.rects) ? payload.rects : [] };
			globalThis[SEAT_GEOMETRY_GLOBAL] = composed;
			// 滚动热路径只读通道承载的三族，不重查其它族，也不替换它们的订阅结果。
			const slots = receipt ? readRegisteredSeatSlots(ctx, true) : null;
			if (receipt) state.seatSlotNames = state.seatSlotNames.filter(row =>
				!NODE_LANE_KINDS.includes(row.kind) && !isBeforeSlot(row)).concat(slots);
			const previous = seatAnchorLedger;
			const ready = effective === MODE_NODE_LANE ? syncNodeSeatVisuals() : applySeatGeometry(effective);
			if (!receipt) return true;
			// 仅承认本次同步实际生成的账本，包括已撤回所有命中的空帧。
			const ledger = seatAnchorLedger;
			if (ledger === previous || ledger.mode !== effective || ledger.sessionId !== session || ledger.version !== version
				|| globalThis[SEAT_GEOMETRY_GLOBAL] !== composed || globalThis[SURFACE_GLOBAL] !== bridge
				|| readSessionId() !== session || boundConversationSessionRoot(session, laneIndex) !== root) return false;
			return {
				mode: effective, sessionId: session, ready: ready === true,
				error: ready ? '' : state.error || 'assistant-actions-empty',
				seatSlotNames: slots.map(row => ({ ...row })),
				nodeAnchors: ledger.anchors.map(row => ({ ...row })),
				nodeBeforeSizes: (ledger.nodeBeforeSizes ?? []).map(row => ({ ...row })),
				nodeGeometryVersion: ledger.version, nodeAnchorSessionId: ledger.sessionId
			};
		} catch (error) { return false; }
	}

	ctx.effect(() => {
		const root = typeof document !== 'undefined' && document !== null ? document.documentElement : null;
		// R265 文件树行内悬停宿主：只有显式注入 === true 的 conversation-node 隐藏 WebView 才挂这两组方法。
		let rowHost = null;
		if (effective === MODE_CONVERSATION_NODE && nativeFileRowHostEnabled()) {
			rowHost = createFileRowHost(ctx, sessionId);
			fileRowHost = rowHost;
			bridge.fileRowRequest = json => (rowHost !== null && rowHost.request(json));
			bridge.fileRowInvoke = json => (rowHost !== null && rowHost.invoke(json));
		}
		if (root !== null) root.setAttribute(MODE_ATTR, effective);
		globalThis[SURFACE_GLOBAL] = bridge;
		if (rowHost !== null) rowHost.announce();

		// 注册驱动的正文入口：首帧现读白名单注册清单，之后随台账订阅刷新；读数缺失即空，不臆造。
		// `syncChatBodyVisuals` 在 assistant-render 分支定义后接管已上屏锚点的重打标；
		// 首帧读取发生时它还是空实现，等分支同步时再统一跑一次。
		let syncChatBodyVisuals = () => {};
		const refreshChatBodySlots = () => {
			state.chatBodySlots = readRegisteredChatBodySlots(ctx);
			syncChatBodyVisuals();
		};
		refreshChatBodySlots();
		const offChatBodySubs = ASSISTANT_RENDER_CHAT_BODY_SLOTS.map((name) => {
			try {
				if (typeof ctx.slots.subscribe !== 'function') return () => {};
				const off = ctx.slots.subscribe(name, refreshChatBodySlots);
				return typeof off === 'function' ? off : () => {};
			} catch (error) { return () => {}; }
		});
		// Factory 槽无独立订阅：首帧读数覆盖启动期注册，后续随正文槽变更刷新。
		const offFactorySubs = [];

		// 多 kind 族槽注册清单：同口径首帧现读 + 订阅刷新；族名归并去重后逐条退订。
		const refreshSeatSlots = () => {
			state.seatSlotNames = readRegisteredSeatSlots(ctx);
			if (beforeLane) syncNodeSeatVisuals();
		};
		refreshSeatSlots();
		const subscribedSeatSlots = [...new Set(Object.values(CHAT_NODE_SEAT_SLOTS).flat())];
		const offSeatSlotSubs = subscribedSeatSlots.map((name) => {
			try {
				if (typeof ctx.slots.subscribe !== 'function') return () => {};
				const off = ctx.slots.subscribe(name, refreshSeatSlots);
				return typeof off === 'function' ? off : () => {};
			} catch (error) { return () => {}; }
		});

		// 子槽面的第三方注册信号：只订它自己的槽；首帧已现读，这里保证注册/卸载后跟手。
		let offUserSlotSub = () => {};
		let syncUserSlotVisibility = () => {};
		if (userSurface !== null) {
			const refreshUserSlot = () => {
				const next = userSlotRegistered(ctx, userSurface.slot);
				state.registered = next;
				syncUserSlotVisibility();
			};
			refreshUserSlot();
			try {
				if (typeof ctx.slots.subscribe === 'function') {
					const off = ctx.slots.subscribe(userSurface.slot, refreshUserSlot);
					if (typeof off === 'function') offUserSlotSub = off;
				}
			} catch (error) { /* 订阅缺失：首帧读数仍是唯一事实 */ }
		}

		let cssTag = null;
		if (typeof document !== 'undefined' && document !== null && document.head) {
			cssTag = document.createElement('style');
			cssTag.dataset.plugin = PKG;
			cssTag.dataset.pluginCss = CSS_TAG + '/' + effective;
			cssTag.textContent = effective === MODE_ACTION_CARD
				? ACTION_CARD_CSS
				: (effective === MODE_ASSISTANT_RENDER
					? ASSISTANT_RENDER_CSS
					: (effective === MODE_USER_BEFORE ? USER_BEFORE_CSS
						: (userSurface !== null ? userSlotSurfaceCss(effective)
							: (chatNodeSeatEntryForMode(effective) !== null || effective === MODE_NODE_LANE
								? nodeFamilySurfaceCss(effective)
								: ASSISTANT_ACTIONS_CSS))));
			document.head.appendChild(cssTag);
		}

		let bindTimer = -1;
		let opened = false;
		const deadline = Date.now() + BIND_TIMEOUT_MS;
		const stopBind = () => {
			if (bindTimer !== -1) { clearTimeout(bindTimer); bindTimer = -1; }
		};
		// 成功打开后不再重复尝试；未成功则按 OVERLAY_TICK_MS 走到 BIND_TIMEOUT_MS。
		const bind = () => {
			bindTimer = -1;
			if (opened || target === null) return;
			opened = openSessionOnce(target.sessionId) === true;
			if (opened) {
				if (state.error === 'assistant-actions-session-not-ready') state.error = '';
				return;
			}
			if (Date.now() >= deadline) {
				state.error = 'assistant-actions-session-not-ready';
				return;
			}
			bindTimer = setTimeout(bind, OVERLAY_TICK_MS);
		};

		// 真签名是 (sessionId, messageId, error)：只消费完全匹配目标的回报；
		// 空串表示清空，stale / history-failed 等 terminal error 原样区分上报。
		const statusHandler = (sessionId, messageId, error) => {
			if (target === null) return false;
			if (typeof sessionId !== 'string' || sessionId !== target.sessionId) return false;
			if (typeof messageId !== 'string' || messageId !== target.messageId) return false;
			const code = typeof error === 'string' ? error : '';
			if (code.length > 0 && !ASSISTANT_ACTIONS_ERRORS.has(code)) return false;
			state.error = code;
			return true;
		};
		globalThis[ASSISTANT_ACTIONS_STATUS_GLOBAL] = statusHandler;

		// action-card：可见标记只挂到唯一精确命中的卡片；DOM 增删后重扫，但只比较
		// 上一次已验证的卡片元素，新旧不同才摘旧挂新（快照每次现场扫描，不复用状态）。
		let cardObserver = null;
		let visibleCard = null;
		const syncActionCardMarker = () => {
			const scan = scanActionCard(state.target);
			visibleCard = syncActionCardVisible(visibleCard, scan.status === 'ready' ? scan.marker : null);
		};
		if (effective === MODE_ACTION_CARD) {
			syncActionCardMarker();
			if (root !== null && typeof MutationObserver !== 'undefined') {
				try {
					cardObserver = new MutationObserver(syncActionCardMarker);
					cardObserver.observe(root, {
						childList: true,
						subtree: true,
						attributes: true,
						attributeFilter: [ACTION_CARD_ROOT_ATTR, ACTION_CARD_SESSION_ATTR, ACTION_CARD_MARKER_ATTR]
					});
				} catch (error) {
					cardObserver = null;
				}
			}
		}

		// assistant-render：同一套“先验证、后可见”门；只在唯一精确 root 上挂专用可见属性，
		// CSS 不直接命中原始 marker，因此错误 marker 在快照判定前绝不会被点亮。
		let renderObserver = null;
		let visibleRender = null;
		let bodySlotAnchors = new Map();
		const syncAssistantRenderMarker = () => {
			const scan = scanAssistantRender(state.target);
			visibleRender = syncAssistantRenderVisible(visibleRender, scan.status === 'ready' ? scan.marker : null);
			// 正文子槽只跟随已验证 root + 真实第三方注册；扫描失败时立即摘掉全部旧标记。
			bodySlotAnchors = syncChatBodySlotAnchors(
				bodySlotAnchors,
				scan.status === 'ready' ? scan.marker : null,
				state.chatBodySlots,
				target !== null ? target.sessionId : ''
			);
		};
		syncChatBodyVisuals = syncAssistantRenderMarker;
		if (effective === MODE_ASSISTANT_RENDER) {
			syncAssistantRenderMarker();
			if (root !== null && typeof MutationObserver !== 'undefined') {
				try {
					renderObserver = new MutationObserver(syncAssistantRenderMarker);
					renderObserver.observe(root, {
						childList: true,
						subtree: true,
						attributes: true,
						attributeFilter: [ASSISTANT_RENDER_ROOT_ATTR, ASSISTANT_ACTIONS_SESSION_ATTR]
					});
				} catch (error) {
					renderObserver = null;
				}
			}
		}

		// user-before：只认唯一精确标记自身的元素子节点 / 非空文本；内容增删 / 清空后重扫，
		// 空内容立即释放专用可见属性，CSS 不会在验证前点亮原始 portal。
		let userBeforeObserver = null;
		state.visibleUserBefore = null;
		const syncUserBeforeMarker = () => {
			const scan = scanUserBefore(state.target);
			state.visibleUserBefore = syncUserBeforeVisible(state.visibleUserBefore, scan.status === 'ready' ? scan.marker : null);
		};
		if (effective === MODE_USER_BEFORE) {
			syncUserBeforeMarker();
			if (root !== null && typeof MutationObserver !== 'undefined') {
				try {
					userBeforeObserver = new MutationObserver(syncUserBeforeMarker);
					userBeforeObserver.observe(root, {
						childList: true,
						subtree: true,
						characterData: true,
						attributes: true,
						attributeFilter: [USER_BEFORE_ROOT_ATTR, USER_BEFORE_SESSION_ATTR]
					});
				} catch (error) {
					userBeforeObserver = null;
				}
			}
		}

		// 用户节点子槽面：同一套「先验证、后可见」门；只在唯一精确标记上挂共用可见属性，
		// 槽未注册时一个属性都不挂，原生气泡因此不会被这块透明宿主遮住。
		let userSlotObserver = null;
		let visibleUserSlot = null;
		const syncUserSlotMarker = () => {
			if (state.registered !== true) {
				visibleUserSlot = syncUserSlotVisible(visibleUserSlot, null, userSurface ?? USER_SLOT_SURFACES[0]);
				return;
			}
			const scan = scanUserSlot(state.target, userSurface ?? USER_SLOT_SURFACES[0], ctx);
			visibleUserSlot = syncUserSlotVisible(
				visibleUserSlot, scan.status === 'ready' ? scan.marker : null, userSurface ?? USER_SLOT_SURFACES[0]);
		};
		syncUserSlotVisibility = syncUserSlotMarker;
		if (userSurface !== null) {
			syncUserSlotMarker();
			if (root !== null && typeof MutationObserver !== 'undefined') {
				try {
					userSlotObserver = new MutationObserver(syncUserSlotMarker);
					userSlotObserver.observe(root, {
						childList: true,
						subtree: true,
						characterData: true,
						attributes: true,
						attributeFilter: [userSurface.attr, USER_BEFORE_SESSION_ATTR, 'data-slot', 'data-plugin', 'style', 'class', 'hidden']
					});
				} catch (error) {
					userSlotObserver = null;
				}
			}
		}

		// 轨迹族可视化（wave5）：选座扫描命中的 seat 必须真的上屏。轨迹族每拍先做一次
		// 可重入的行标记（行出现 / 复用 / 卸载都收敛到同一处），再按族挂可见属性；
		// 其它三族只做可见属性。观察器只在节点族 mode 下建立，别的模式零开销。
		let seatObserver = null;
		let visibleSeat = null;
		let taggedTrajectoryRows = [];
		// 轨迹族还得先让页面切到**同一条原版轨迹视图**（view id `trajectory`）：原生轨迹表
		// 打开时 WebUI 仍在默认聊天视图，行根本不存在。钩子由 pack 的会话头注入
		// （同一全局名），只在本模式安装；不碰别的模式的全局。
		let trajectoryViewRequested = false;
		let trajectoryViewRetries = 0;
		let trajectorySelectView = null;
		const trySelectTrajectoryView = () => {
			if (effective !== MODE_TRAJECTORY_NODE || trajectoryViewRequested) return;
			if (typeof trajectorySelectView !== 'function') return;
			if (!seatFamilyRegistered(state, 'trajectory-node')) {
				// 台账读数可能晚于会话头首帧：有界重试（250ms × 20 ≈ 5s），超时即原生兜底。
				if (trajectoryViewRetries < 20) {
					trajectoryViewRetries += 1;
					setTimeout(trySelectTrajectoryView, 250);
				}
				return;
			}
			trajectoryViewRequested = true;
			try { trajectorySelectView(TRAJECTORY_VIEW_ID); } catch (error) { /* 视图不可用：原生托盘兜底 */ }
		};
		const trajectoryViewHook = (viewSessionId, tabs, activeViewId, selectView) => {
			if (typeof selectView !== 'function') return undefined;
			if (typeof viewSessionId !== 'string' || viewSessionId !== sessionId) return undefined;
			trajectorySelectView = selectView;
			if (activeViewId !== TRAJECTORY_VIEW_ID) {
				setTimeout(trySelectTrajectoryView, 0);
			}
			return undefined;
		};
		if (effective === MODE_TRAJECTORY_NODE) {
			globalThis[CONVERSATION_VIEWS_GLOBAL] = trajectoryViewHook;
		}
		const syncNodeSeats = () => {
			const entry = chatNodeSeatEntryForMode(effective);
			const lane = effective === MODE_NODE_LANE;
			if (entry === null && !lane) return;
			// 目标根是全部节点族投影的唯一范围：根缺失 / 失效时立即收回旧标记、轨迹标签、
			// 可见属性与内联几何；没有根时绝不用注入值证明真实会话或跨会话投影。
			const sessionRoot = target !== null && typeof target.sessionId === 'string' && target.sessionId.length > 0
				? boundConversationSessionRoot(target.sessionId, laneIndex) : null;
			// 没有插件注册 = 没有要投影的插件 UI：不打标记、不切视图、不定位，原生自绘面原样保留。
			// 原位通道要求**任一被承载的族**注册（命令 / 工具 / 用户前置），三族都未注册即整条通道空转。
			const registered = lane ? nodeLaneRegistered(state) : seatFamilyRegistered(state, entry.kind);
			if (sessionRoot === null || !registered) {
				beforeLane?.clear();
				if (lane) for (const old of visibleSeat || []) laneOwners.delete(old);
				if (taggedTrajectoryRows.length > 0) {
					untagTrajectoryRows(taggedTrajectoryRows);
					taggedTrajectoryRows = [];
				}
				visibleSeat = clearSeatFamilyVisible(visibleSeat);
				applySeatGeometry(effective);
				return;
			}
			if (effective === MODE_TRAJECTORY_NODE) {
				taggedTrajectoryRows = tagTrajectoryRows(taggedTrajectoryRows, sessionRoot);
			}
			// 通道：两族 seat 全部挂可见属性（一族可并列多条），其余节点族仍只认首个。
			const payload = lane ? readSeatGeometryPayload(effective) : null;
			visibleSeat = lane ? syncNodeLaneSeats(visibleSeat, sessionRoot, ctx, payload?.rects, laneIndex)
				: syncSeatFamilyVisible(visibleSeat, effective, sessionRoot);
			// 标记落定后立刻对位：原地显示 / 越界收回都在这一处收敛。
			applySeatGeometry(effective, sessionRoot, visibleSeat, laneIndex);
			const beforeCount = beforeLane?.sync(sessionRoot, state.seatSlotNames) ?? 0;
			return lane && (visibleSeat.length > 0 || beforeCount > 0);
		};
		syncNodeSeatVisuals = syncNodeSeats;
		const handleSeatMutations = (records) => {
			if (effective !== MODE_NODE_LANE) { syncNodeSeats(); return; }
			if (!Array.isArray(records) || records.length === 0) { syncNodeSeats(); return; }
			for (const record of records) if (laneMutationRelevant(record)) { syncNodeSeats(); return; }
		};
		if (chatNodeSeatEntryForMode(effective) !== null || effective === MODE_NODE_LANE) {
			syncNodeSeats();
			if (root !== null && typeof MutationObserver !== 'undefined') {
				try {
					seatObserver = new MutationObserver(handleSeatMutations);
					seatObserver.observe(root, effective === MODE_NODE_LANE
						? { childList: true, subtree: true, attributes: true,
							attributeFilter: ['hidden', 'aria-hidden', 'inert'] }
						: { childList: true, subtree: true });
				} catch (error) {
					seatObserver = null;
				}
			}
		}

		bind();
		assistantActionsSnapshot(state);

		return () => {
			stopBind();
			if (rowHost !== null) {
				if (fileRowHost === rowHost) fileRowHost = null;
				try { rowHost.dispose(); } catch (error) { /* 清理失败不阻塞卸载 */ }
				delete bridge.fileRowRequest;
				delete bridge.fileRowInvoke;
			}
			syncChatBodyVisuals = () => {};
			syncNodeSeatVisuals = () => {};
			for (const off of offChatBodySubs) { try { off(); } catch (error) { /* 退订缺失 */ } }
			for (const off of offFactorySubs) { try { off(); } catch (error) { /* 退订缺失 */ } }
			for (const off of offSeatSlotSubs) { try { off(); } catch (error) { /* 退订缺失 */ } }
			try { offUserSlotSub(); } catch (error) { /* 退订缺失 */ }
			if (cardObserver !== null) cardObserver.disconnect();
			if (renderObserver !== null) renderObserver.disconnect();
			if (userBeforeObserver !== null) userBeforeObserver.disconnect();
			if (userSlotObserver !== null) userSlotObserver.disconnect();
			if (seatObserver !== null) seatObserver.disconnect();
			laneIndex?.close();
			if (effective === MODE_TRAJECTORY_NODE &&
				globalThis[CONVERSATION_VIEWS_GLOBAL] === trajectoryViewHook) {
				delete globalThis[CONVERSATION_VIEWS_GLOBAL];
			}
			if (taggedTrajectoryRows.length > 0) {
				untagTrajectoryRows(taggedTrajectoryRows);
				taggedTrajectoryRows = [];
			}
			if (visibleSeat !== null) {
				visibleSeat = clearSeatFamilyVisible(visibleSeat);
			}
			beforeLane?.clear();
			if (nodeFamily) clearTrackedSeatGeometry();
			if (effective === MODE_ACTION_CARD) visibleCard = syncActionCardVisible(visibleCard, null);
			if (effective === MODE_ASSISTANT_RENDER) {
				visibleRender = syncAssistantRenderVisible(visibleRender, null);
				bodySlotAnchors = syncChatBodySlotAnchors(bodySlotAnchors, null, [], '');
			}
			if (effective === MODE_USER_BEFORE) state.visibleUserBefore = syncUserBeforeVisible(state.visibleUserBefore, null);
			if (userSurface !== null) visibleUserSlot = syncUserSlotVisible(visibleUserSlot, null, userSurface);
			state.toastOwner = syncAssistantActionsToastOwner(state.toastOwner, null);
			if (globalThis[ASSISTANT_ACTIONS_STATUS_GLOBAL] === statusHandler) {
				delete globalThis[ASSISTANT_ACTIONS_STATUS_GLOBAL];
			}
			if (globalThis[SURFACE_GLOBAL] === bridge) delete globalThis[SURFACE_GLOBAL];
			if (root !== null) root.removeAttribute(MODE_ATTR);
			if (cssTag !== null && cssTag.parentNode) cssTag.parentNode.removeChild(cssTag);
			state.error = '';
		};
	}, PKG + ': native assistant actions entry');
}

const MODE_HERO_OPTIONS = 'hero-options';
const HERO_OPTIONS_ATTR = 'data-dshm-native-hero-options';
// hero 面沿用 assistant-actions 的可见性方案：整页只隐藏可见性、不卸载，原版内联控件
// （Forge branch tool 等）与 body 直挂的 portal 对话框因此保留自己的绑定、焦点与主题 token。
// 【2026-12-13 样本 #5 修正】只藏应用外壳 `#root`，**不**藏 body：插件控件自带的下拉就挂在
// hero 槽位里（`@dr-co/dsh-assistants` 的助手/用户选择器实测），藏 body 会连它一起藏掉。
// 同一实测还证明 marker 卡**不能裁剪**：选择器的浮层是绝对定位子节点，卡片一旦 `overflow:auto`
// 就被裁成一条，屏上只剩 a11y 节点、必须在小卡里滚动才看得到。CSS 仍放行交互出来的原版弹层。
const HERO_OPTIONS_CSS = [
	'html[data-dshm-native-plugin-surface="hero-options"]{background:transparent!important}',
	'html[data-dshm-native-plugin-surface="hero-options"] body{background:transparent!important}',
	'html[data-dshm-native-plugin-surface="hero-options"] #root{visibility:hidden!important}',
	'html[data-dshm-native-plugin-surface="hero-options"] [data-dshm-native-hero-options]{position:fixed!important;inset:auto!important;left:50%!important;top:50%!important;transform:translate(-50%,-50%)!important;z-index:85!important;width:auto!important;height:auto!important;min-width:0!important;min-height:0!important;max-width:calc(100vw - 32px)!important;overflow:visible;box-sizing:border-box;padding:8px;border-radius:var(--dsw-radius-xl,16px);background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-base,#fff));color:var(--dsw-alias-label-primary,#1f2328);border:.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.1));box-shadow:0 8px 32px rgba(0,0,0,.18);visibility:visible!important}',
	// stock overlay 层只在真的承载模态/选择弹层时放行，避免把同层无关 portal 一起点亮。
	'html[data-dshm-native-plugin-surface="hero-options"] [data-shell-overlay]:has([role="dialog"],[role="listbox"]){visibility:visible!important;z-index:100!important}',
	// 原版 WorktreeNameDialog（role=dialog + aria-modal）与 branch 选择弹层（listbox）本体。
	'html[data-dshm-native-plugin-surface="hero-options"] [role="dialog"][aria-modal="true"],html[data-dshm-native-plugin-surface="hero-options"] [role="listbox"]{visibility:visible!important;z-index:100!important}',
	// 原版 WorktreeMenu 用 Menu(role=menu)，真实节点带 `data-forge-worktree-menu`（portal 直挂
	// body）；单独放行这个菜单，以及它作为 role=menu 子树出现的形态。
	'html[data-dshm-native-plugin-surface="hero-options"] [data-forge-worktree-menu],html[data-dshm-native-plugin-surface="hero-options"] [role="menu"]:has([data-forge-worktree-menu]){visibility:visible!important;z-index:100!important}'
].join('');

/** 读 marker 上的属性文本（缺节点/抛错都当空串）。 */
function readHeroOptionsAttr(node, name) {
	try {
		const value = typeof node.getAttribute === 'function' ? node.getAttribute(name) : null;
		return typeof value === 'string' ? value : '';
	} catch (error) {
		return '';
	}
}

/** hero 里的“包装 / 非语义节点”：data-slot 与 data-slot-item 包装、hidden、style/script/template。 */
function heroOptionsIgnoredElement(node) {
	if (node === null || node === undefined) return true;
	const tag = typeof node.tagName === 'string' ? node.tagName.toUpperCase() : '';
	if (tag === 'STYLE' || tag === 'SCRIPT' || tag === 'TEMPLATE') return true;
	try {
		if (node.hidden === true) return true;
		if (typeof node.getAttribute === 'function'
			&& (node.getAttribute('hidden') !== null
				|| node.getAttribute('data-slot') !== null
				|| node.getAttribute('data-slot-item') !== null)) return true;
	} catch (error) { /* 非元素节点 */ }
	return false;
}

/** 节点是否已有真正可见语义内容：非空文本，或包装/隐藏节点之外的任何真实元素。 */
function heroOptionsHasContent(node) {
	if (node === null || node === undefined) return false;
	const text = typeof node.textContent === 'string' ? node.textContent : '';
	if (text.trim().length > 0) return true;
	let elements = [];
	try {
		elements = typeof node.querySelectorAll === 'function'
			? node.querySelectorAll('*')
			: (node.children !== undefined && node.children !== null ? node.children : []);
	} catch (error) {
		elements = node.children !== undefined && node.children !== null ? node.children : [];
	}
	for (const element of elements) {
		if (!heroOptionsIgnoredElement(element)) return true;
	}
	return false;
}

/**
 * marker 内“可用内容”的项数：优先精确检查每个 `[data-slot-item]`。真实原版无内容时
 * marker 仍保留 `div[data-slot] > div[data-slot-item]` 空包装（`children.length === 1`），
 * 不能据此判 ready，必须看 item 里是否有真正可见语义子元素或非空文本。
 * VM fake 若实现 selector 走同一分支；没有 selector 的老实现退回 `.children`，仍按同一套
 * 内容判定，不把包装器算作内容。
 * @param marker - 唯一的 hero marker。
 * @returns 可用内容项数（0 ⇒ empty）。
 */
function heroOptionsUsableContent(marker) {
	let items = null;
	try {
		items = typeof marker.querySelectorAll === 'function'
			? marker.querySelectorAll('[data-slot-item]')
			: null;
	} catch (error) {
		items = null;
	}
	if (items !== null && items.length > 0) {
		let usable = 0;
		for (const item of items) {
			if (heroOptionsHasContent(item)) usable += 1;
		}
		return usable;
	}
	const children = marker.children !== undefined && marker.children !== null ? marker.children : [];
	let usable = 0;
	for (const child of children) {
		if (heroOptionsHasContent(child)) usable += 1;
	}
	return usable;
}

/**
 * 同步扫描 hero 容器：marker **全页唯一**、属性值**逐字等于**注入会话、容器内至少有
 * 一项真正可见语义内容，三者同时成立才是 ready。真实原版无内容时 marker 仍保留
 * `div[data-slot] > div[data-slot-item]` 空包装（不能按 `children.length` 判 ready），
 * 所以逐项检查 `[data-slot-item]` 的内容；没有任何可用内容才 `hero-options-empty`
 * （插件未启用/尚未热启），保留挂载、继续观察，后续内容出现即自行恢复。
 * @param sessionId - 原生注入的目标会话。
 * @returns `{status, children, error}`；`status` 仅用于内部对账。
 */
function scanHeroOptions(sessionId) {
	if (typeof sessionId !== 'string' || sessionId.length === 0) {
		return { status: 'missing-session', children: 0, error: 'hero-options-missing-session' };
	}
	if (typeof document === 'undefined' || document === null) {
		return { status: 'missing', children: 0, error: 'hero-options-missing' };
	}
	let list = [];
	try {
		list = document.querySelectorAll('[' + HERO_OPTIONS_ATTR + ']');
	} catch (error) {
		return { status: 'missing', children: 0, error: 'hero-options-missing' };
	}
	if (list.length === 0) return { status: 'missing', children: 0, error: 'hero-options-missing' };
	if (list.length > 1) return { status: 'ambiguous', children: 0, error: 'hero-options-ambiguous' };
	const marker = list[0];
	if (readHeroOptionsAttr(marker, HERO_OPTIONS_ATTR) !== sessionId) {
		return { status: 'mismatch', children: 0, error: 'hero-options-target-mismatch' };
	}
	const usable = heroOptionsUsableContent(marker);
	if (usable <= 0) return { status: 'empty', children: 0, error: 'hero-options-empty' };
	return { status: 'ready', children: usable, error: '' };
}

/** 伴生快照：严格只有 `{sessionId, ready, error}` 三项（每次现读真实 DOM）。 */
function heroOptionsSnapshot(state) {
	const scan = scanHeroOptions(state.sessionId);
	return {
		sessionId: state.sessionId,
		ready: scan.status === 'ready',
		error: scan.status === 'ready' ? '' : (state.error.length > 0 ? state.error : scan.error)
	};
}

/**
 * hero-options 模式：复用同一个按需 WebView，只显示 stock `ConversationContent` 里
 * 真实的 heroOptions 容器（属性由 `tools/lib/settings-handoff.mjs` 的
 * `heroOptionsSource` 写在原版容器上，值 = 会话 id）。
 *
 * 顺序沿用 assistant-actions：先按注入会话 `openSessionOnce` 一次，再有界等待唯一
 * marker；就绪后停止轮询，但 MutationObserver 一直保留到模式卸载，因此
 * `hero-options-empty` 的页面在插件热启/延迟渲染后能自行转 ready。非匹配页
 * （无 marker / 多个 marker / 别的会话）一律不展示，且不改任何原版工作区类。
 * @param ctx - 客户端根上下文。
 */
/* ────────────────────────── plugin-manager-slot ────────────────────────── */
/*
 * `plugins.*` 槽位的原生内嵌面。原版 `PluginManagerPage` 把每个贡献渲染在固定
 * 位置，但只有部分位置有稳定标记：
 *   · 页签：`role=tab` / `role=tabpanel`，id 以 `-<tabId>` / `-<tabId>-panel` 结尾；
 *   · 官方插件卡：`[data-plugin-item]`，详情 `[data-plugin-item-detail]`；
 *   · 行详情：`[data-plugin-row-detail]`（值 = `<包名>#<行 id>`）；
 *   · 包详情：`[data-plugin-detail]`，配置块 `[data-plugin-config]`；
 *   · 添加菜单：`role=menu` + `role=menuitem`。
 * 本面只认这些锚点与它们的**直接子序**（贡献项在 stock 渲染顺序里的固定位置），
 * 不做类名 / 文案匹配。
 *
 * 2026-12-14：核心 `scoped-slots.tsx` 的 `SlotOutlet` 对每一次 `renderSlot` 都输出
 * `[data-slot="<key>"]`（`display:contents`），list 逐项另有 `[data-slot-item]`。这给
 * 每个槽一个**由核心保证的贡献边界**，于是原先把"bundle 级详情头 / 启用引导"判成
 * 不可隔离的两处可以精确转正：动作 / 标签 / 分区只切出口内的子项，stock 的更新、
 * 卸载、版本、来源标签一个都不带。出口不存在或为空 ⇒ 明确的空态（未注册），
 * 不再退成"整块不可隔离"，也绝不把"没贡献"伪装成"已挂载"。
 * 需要精确定位包名的槽（`plugins.bundle.activation`）仍由原生把 target 钉到
 * `bundle:<包名>`；stock 同时只保留一个 activation 状态，当前出口即该包的贡献。
 */
const PLUGIN_MANAGER_SLOT_GLOBAL = '__DSHM_NATIVE_PLUGIN_MANAGER_SLOT__';
const PLUGIN_MANAGER_SLOT_ATTR = 'data-dshm-native-plugin-manager-slot';
const PLUGIN_MANAGER_SLOT_PATH_ATTR = 'data-dshm-native-plugin-manager-slot-path';
const PLUGIN_MANAGER_SLOT_SCOPE = 'html[data-dshm-native-plugin-surface="' + MODE_PLUGIN_MANAGER_SLOT + '"]';
const PLUGIN_MANAGER_SLOT_STYLE_TAG = CSS_TAG + '/plugin-manager-slot';
const PLUGIN_MANAGER_SLOT_IDS = [
	'plugins.item.control',
	'plugins.tab',
	'plugins.item',
	'plugins.bundle.config',
	'plugins.row.config',
	'plugins.detail.actions',
	'plugins.detail.badge',
	'plugins.detail.section',
	'plugins.add.actions',
	'plugins.bundle.activation'
];
/** 管理器数据首读宽限：250ms × 40 ≈ 10s。 */
const PLUGIN_MANAGER_SLOT_RETRY_MS = 250;
const PLUGIN_MANAGER_SLOT_RETRY_BUDGET = 40;
const PLUGIN_MANAGER_SLOT_OBSERVER_DEBOUNCE_MS = 80;
const PLUGIN_MANAGER_SLOT_MAX_HEIGHT = 4000;
// 行目标与 DesktopPluginManagerSlot.ets 的 SLOT_TARGET_ROW_PATTERN 同口径（包名<=214含@、行名<=128）。
const PLUGIN_MANAGER_SLOT_ROW_PATTERN = /^(?=[^#]{1,214}#)@?[A-Za-z0-9][A-Za-z0-9._@/-]{0,213}#[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
// R25-5：观察器只做「失效缓存 + rAF 合并」，不再在回调里同步全量扫描 / 清打属性。
const PLUGIN_MANAGER_SLOT_OBSERVE_ATTRS = ['role', 'aria-selected', 'aria-controls', 'aria-modal', 'aria-busy',
	'data-plugin-item', 'data-plugin-item-detail', 'data-plugin-row-detail', 'data-plugin-detail', 'data-plugin-config',
	'data-plugin-loading', 'data-plugin-panel', 'data-global-panel', 'hidden', 'inert', 'data-sidebar-collapsed',
	'data-sidebar-drawer', 'style', 'class', 'data-slot', 'data-plugin'];
const PLUGIN_MANAGER_SLOT_CSS = [
	// The stock main region reserves toolbar space. Only flatten the ancestor
	// path of managed cards, keeping the card and dialog subtrees intact.
	PLUGIN_MANAGER_SLOT_SCOPE + ' [' + PLUGIN_MANAGER_SLOT_PATH_ATTR + '="plugins.item.control|cards"]{display:contents!important}',
	PLUGIN_MANAGER_SLOT_SCOPE + ' li[' + PLUGIN_MANAGER_SLOT_ATTR + '="plugins.item.control|cards"] + li[' + PLUGIN_MANAGER_SLOT_ATTR + '="plugins.item.control|cards"]{margin-top:2px!important}',
	PLUGIN_MANAGER_SLOT_SCOPE + '{background:transparent!important}',
	PLUGIN_MANAGER_SLOT_SCOPE + ' body{visibility:hidden!important;background:transparent!important;margin:0!important;padding:0!important}',
	// 只保留目标祖先链：body 下不在链上的块整块不参与布局。
	PLUGIN_MANAGER_SLOT_SCOPE + ' body>*:not([' + PLUGIN_MANAGER_SLOT_PATH_ATTR + ']):not([' + PLUGIN_MANAGER_SLOT_ATTR + '="plugins.item.control|cards"]){display:none!important}',
	// 祖先链保持各自原 display（改成 block 会把 flex/grid 布局压坏，量到的宽高都不对）。
	PLUGIN_MANAGER_SLOT_SCOPE + ' [' + PLUGIN_MANAGER_SLOT_PATH_ATTR + ']{visibility:visible!important}',
	// 独立正文投影：页头与外留白由宿主承担，只对活动目标祖先链归零抽屉主面板顶距
	// 与 stock pageBody 上下留白，避免窄窗正文多出 48px 顶部空白和底部双留白。
	PLUGIN_MANAGER_SLOT_SCOPE + ' [' + PLUGIN_MANAGER_SLOT_PATH_ATTR + '][data-global-panel]{padding-top:0!important}',
	PLUGIN_MANAGER_SLOT_SCOPE + ' [' + PLUGIN_MANAGER_SLOT_PATH_ATTR + '][data-plugin-panel]>[' + PLUGIN_MANAGER_SLOT_PATH_ATTR + '][data-plugin-body]{padding-top:0!important;padding-bottom:0!important}',
	PLUGIN_MANAGER_SLOT_SCOPE + ' [' + PLUGIN_MANAGER_SLOT_PATH_ATTR + ']>*:not([' + PLUGIN_MANAGER_SLOT_PATH_ATTR + ']):not([' + PLUGIN_MANAGER_SLOT_ATTR + ']){display:none!important}',
	PLUGIN_MANAGER_SLOT_SCOPE + ' [' + PLUGIN_MANAGER_SLOT_ATTR + ']{visibility:visible!important;margin:0!important;min-width:0!important;max-width:none!important}',
	// 原版控件自己的菜单 / 对话框 / 提示 portal 到 body：显式放行，否则打开下拉就被藏掉。
	PLUGIN_MANAGER_SLOT_SCOPE + ' body>[role="menu"],' + PLUGIN_MANAGER_SLOT_SCOPE + ' body>[role="dialog"],' +
		PLUGIN_MANAGER_SLOT_SCOPE + ' body>[role="alert"]{display:block!important;visibility:visible!important;z-index:100!important}',
	// 添加菜单（真实 path 属性值 = "plugins.add.actions|<target>"，原生为 "plugins.add.actions|add"，非空）：
	// 只命中该隔离槽里被打了 path 标记的外层 portal/menu 与其父链（贡献行本身是 slot 标记，第三方子树无 path 标记）。
	// 原生弹层已承载卡片外框与内边距，这里归零原版卡片的定位锚定 / 限高 / 留白 / 边框阴影，铺满整宽并按实际高度展开。
	PLUGIN_MANAGER_SLOT_SCOPE + ' [' + PLUGIN_MANAGER_SLOT_PATH_ATTR + '^="plugins.add.actions|"]{position:static!important;inset:auto!important;top:auto!important;right:auto!important;bottom:auto!important;left:auto!important;width:100%!important;min-width:0!important;max-width:none!important;max-height:none!important;height:auto!important;margin:0!important;padding:0!important;border:0!important;border-radius:0!important;box-shadow:none!important;background:transparent!important;overflow:visible!important;box-sizing:border-box!important;transform:none!important}'
].join('');

// Keep the actual ItemCard and ItemDetail trees, including the original
// keyed registration, disabled state, errors, permission flow and React events.
const ITEM_CONTROL_SLOT = 'plugins.item.control';
const PLUGIN_MANAGER_TAB_SLOT = 'plugins.tab';
const PLUGIN_MANAGER_TAB_MAX_COUNT = 32;
const PLUGIN_MANAGER_TAB_MAX_ID_CHARS = 256;
const PLUGIN_MANAGER_TAB_MAX_LABEL_CHARS = 120;
// 原版页面自己的页签 value 只有 INSTALLED_TAB = 'installed'（PluginManagerPage.tsx:1022）；
// 其它词不是原版 UI 命名空间，不能拿原生旧页签名去误伤合法贡献 id。
const PLUGIN_MANAGER_TAB_RESERVED_IDS = ['installed'];
const PLUGIN_MANAGER_TAB_ID_FORBIDDEN = /[\s\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/;

function pluginManagerTabId(value) {
	if (typeof value !== 'string' || value.length === 0 || value.length > PLUGIN_MANAGER_TAB_MAX_ID_CHARS) return '';
	if (value.trim() !== value || PLUGIN_MANAGER_TAB_ID_FORBIDDEN.test(value)) return '';
	if (PLUGIN_MANAGER_TAB_RESERVED_IDS.indexOf(value) >= 0) return '';
	return value;
}

function pluginManagerTabLabel(value, fallback) {
	if (typeof value !== 'string') return fallback;
	let out = '';
	for (let i = 0; i < value.length && out.length < PLUGIN_MANAGER_TAB_MAX_LABEL_CHARS; i++) {
		const code = value.charCodeAt(i);
		if (code < 0x20 || code === 0x7f || (code >= 0x200b && code <= 0x200f) ||
			(code >= 0x202a && code <= 0x202e) || (code >= 0x2060 && code <= 0x206f) || code === 0xfeff) continue;
		out += value.charAt(i);
	}
	out = out.trim();
	return out.length > 0 ? out : fallback;
}

/**
 * 原版 `tabLedgerSource(ctx)` 的只读投影：entries 原始顺序 + 语言 revision 失效。
 * 返回数组的函数带 `ready` 布尔：仅当本次读取来自已声明（spec 存在）的 plugins.tab、
 * entries 是数组且整次读取 / 解析成功时为 true。未声明（切换窗口 / 重载 / 注销）或异常时
 * ready=false 且清空缓存，空数组不能当作“权威空目录”去清 UI。
 * 不改槽位台账、不碰 DOM；缓存只在整次成功后提交；无版本 / 无 revision 时不缓存。
 */
function pluginManagerTabLedger(ctx) {
	let initialized = false;
	let version = 0;
	let revision = 0;
	let tabs = [];
	let cachedReady = false;
	const read = () => {
		read.ready = false;
		try {
			const slots = ctx && ctx.slots;
			const locale = ctx && ctx.locale;
			if (!slots || typeof slots.entries !== 'function') return [];
			// 槽位未声明时 entries 恒为空（原版切窗口 / 重载 / 注销期），不能当成空目录。
			let declared = null;
			if (typeof slots.spec === 'function') {
				const slotSpec = slots.spec(PLUGIN_MANAGER_TAB_SLOT);
				declared = slotSpec !== undefined && slotSpec !== null;
				if (!declared) {
					initialized = false;
					version = 0;
					revision = 0;
					tabs = [];
					cachedReady = false;
					return [];
				}
			}
			let nextVersion = null;
			if (typeof slots.getVersion === 'function') {
				const rawVersion = slots.getVersion(PLUGIN_MANAGER_TAB_SLOT);
				// -1 是旧哨兵 / 未知版本，不是可缓存版本号（原版槽位版本从 0 起单调递增）。
				if (typeof rawVersion === 'number' && Number.isFinite(rawVersion) && rawVersion >= 0) nextVersion = rawVersion;
			}
			let nextRevision = null;
			if (locale && typeof locale.getSnapshot === 'function') {
				const localeSnapshot = locale.getSnapshot();
				if (localeSnapshot && typeof localeSnapshot.revision === 'number' && Number.isFinite(localeSnapshot.revision) &&
					localeSnapshot.revision >= 0) {
					nextRevision = localeSnapshot.revision;
				}
			}
			const cacheable = nextVersion !== null && nextRevision !== null;
			if (initialized && cacheable && nextVersion === version && nextRevision === revision) {
				read.ready = cachedReady;
				return tabs;
			}
			const entries = slots.entries(PLUGIN_MANAGER_TAB_SLOT);
			if (!Array.isArray(entries)) throw new Error('plugin-manager-tab-entries-invalid');
			const out = [];
			const seen = [];
			for (let i = 0; i < entries.length && out.length < PLUGIN_MANAGER_TAB_MAX_COUNT; i++) {
				const options = entries[i] && entries[i].options;
				const id = pluginManagerTabId(options && options.id);
				if (id.length === 0 || seen.indexOf(id) >= 0) continue;
				seen.push(id);
				let rawLabel = '';
				try {
					const label = options.label;
					rawLabel = typeof label === 'function' ? label() : label;
				} catch (error) { rawLabel = ''; }
				out.push({ id, label: pluginManagerTabLabel(rawLabel, id) });
			}
			// 全部成功后一次性提交；无版本 / 无 revision 时保持未初始化，下一次必重读。
			// 旧运行环境无 spec 探测时，只有非空成功结果能证明槽位已注册；空数组不降级成权威空目录。
			const nextReady = declared === true || out.length > 0;
			tabs = out;
			if (cacheable) {
				version = nextVersion;
				revision = nextRevision;
				initialized = true;
				cachedReady = nextReady;
			} else {
				initialized = false;
				cachedReady = false;
			}
			read.ready = nextReady;
			return tabs;
		} catch (error) {
			initialized = false;
			version = 0;
			revision = 0;
			tabs = [];
			cachedReady = false;
			return [];
		}
	};
	read.ready = false;
	return read;
}

function itemControlOwner(root, id, ctx) {
	if (!id || !root || root.isConnected === false || root.closest('[hidden],[inert]')) return null;
	const live = ctx.slots.entriesOfSlot(ITEM_CONTROL_SLOT).find(entry => entry.options?.key === id);
	if (!live) return null;
	const candidates = Array.from(root.querySelectorAll('[data-slot="plugins.item.control"]')).filter(node =>
		node.closest('[data-plugin-item],[data-plugin-item-detail]') === root &&
		node.parentElement?.closest('[data-slot]')?.getAttribute('data-slot') === 'main');
	if (candidates.length !== 1) return null;
	const node = candidates[0];
	if (!live.module || node.getAttribute('data-plugin') !== live.module ||
		node.querySelector('[data-slot-error]')) return null;
	const rendered = Array.from(node.children).some(child =>
		!child.hidden && !child.closest('[hidden],[inert]') && getComputedStyle(child).display !== 'none' &&
		child.style.visibility !== 'hidden' && (child.matches('button,input,select,textarea,[role=button],[role=switch]') || heroOptionsHasContent(child)));
	return rendered ? node : null;
}

function managedPluginPanel() {
	const owners = document.querySelectorAll('[data-global-panel] [data-slot="main"][data-plugin="@deepseek-ai/dsh-client-ui-plugin-manager"] > [data-plugin-panel]');
	return owners.length === 1 ? owners[0] : null;
}

/**
 * 原版页签栏的精确边界：唯一管理页面板 → 其 header 的 tabs 区域 → 唯一 tablist。
 * 原版 `SegmentedTabs` 把 `id` / `aria-controls` 生成为 `${useId()}-${value}` /
 * `${useId()}-${value}-panel`（PluginManagerPage.tsx:1661,1872-1873）。useId 前缀只从
 * 同一 tablist 里固定的 `installed` 页签取一次，之后按完整字符串比较，绝不做后缀猜测。
 */
function pluginManagerTabsHeader(panel) {
	if (panel === null || panel === undefined) return { pending: true };
	if (typeof panel.closest === 'function' && panel.closest('[inert]')) return { pending: true };
	let hosts = [];
	let lists = [];
	try {
		hosts = Array.from(panel.querySelectorAll('[data-plugin-header-part="tabs"]'));
		if (hosts.length === 0) return { pending: true, absent: true };
		if (hosts.length !== 1) return { error: 'plugin-manager-slot-tab-ambiguous' };
		lists = Array.from(hosts[0].querySelectorAll('[role="tablist"]'));
	} catch (error) { return { pending: true }; }
	if (lists.length === 0) return { pending: true };
	if (lists.length !== 1) return { error: 'plugin-manager-slot-tab-ambiguous' };
	const tablist = lists[0];
	const children = tablist.children === undefined || tablist.children === null ? [] : Array.from(tablist.children);
	const buttons = [];
	for (let i = 0; i < children.length; i++) {
		const button = children[i];
		if (button === null || button === undefined || typeof button.getAttribute !== 'function') continue;
		if (button.getAttribute('role') !== 'tab') continue;
		buttons.push(button);
	}
	// 原版 SegmentedTabs 的第一项固定是内置 installed（PluginManagerPage.tsx:1872）；
	// 只从第一项推前缀，后面的贡献项即使叫 `team-installed` 也不会被误当成内置项。
	if (buttons.length === 0) return { pending: true };
	const installedId = buttons[0].getAttribute('id') || '';
	const installedControls = buttons[0].getAttribute('aria-controls') || '';
	const prefix = installedId.slice(0, -'installed'.length);
	if (prefix.length < 2 || installedId.slice(-'installed'.length) !== 'installed' ||
		prefix.charAt(prefix.length - 1) !== '-' || installedControls !== installedId + '-panel') return { pending: true };
	return { tablist, buttons, prefix };
}

/**
 * 子详情 / 自属页面会把原版 header 隐藏并撤掉旧 tabpanel 的 role/id，但 React 复用的
 * 仍是同一管理页面板里的同一贡献容器。仅在 header 明确不存在时，沿用上一次已按完整
 * id + aria-labelledby 验证过的精确 panelId / 元素继续显示；注销、换节点、元素自带新 id、
 * 或被别的节点占用同一 id、或不再承载 plugins.tab 出口都立即失效，不按后缀猜测。
 */
function pluginManagerTabRetainedPanel(state, panel, target) {
	if (state === null || state === undefined || !panel) return null;
	if (state.tabPanelTarget !== target || typeof state.tabPanelId !== 'string' ||
		state.tabPanelId.length === 0 || !state.tabPanelElement) return null;
	const saved = state.tabPanelElement;
	if (saved.isConnected === false) return null;
	let owner = null;
	try { owner = typeof saved.closest === 'function' ? saved.closest('[data-plugin-panel]') : null; } catch (error) { return null; }
	if (owner !== panel) return null;
	try {
		const byId = typeof document !== 'undefined' && document !== null && typeof document.getElementById === 'function' ?
			document.getElementById(state.tabPanelId) : null;
		if (byId !== null && byId !== saved) return null;
	} catch (error) { return null; }
	const liveId = typeof saved.getAttribute === 'function' ? (saved.getAttribute('id') || '') : '';
	if (liveId.length > 0 && liveId !== state.tabPanelId) return null;
	if (pluginManagerSlotOutlet(saved, PLUGIN_MANAGER_TAB_SLOT) === null) return null;
	return { elements: [saved] };
}

/** R289：只允许 plugins.tab（目录 / 展示）与既有 CONTROL/cards 槽读取并上提页签目录；探针不读表。 */
function pluginManagerTabLedgerSlot(slot, target, probe) {
	if (probe === true) return false;
	return slot === PLUGIN_MANAGER_TAB_SLOT || (slot === ITEM_CONTROL_SLOT && target === 'cards');
}

/** 选中后对真实 panel 复核归属：完整 id、role、aria-labelledby 和管理页面板祖先。 */
function pluginManagerTabPanel(panel, button, controls) {
	let targetPanel = null;
	try { targetPanel = document.getElementById(controls); } catch (error) { targetPanel = null; }
	if (targetPanel === null || targetPanel === undefined) return { pending: true };
	if (targetPanel.getAttribute('role') !== 'tabpanel') return { error: 'plugin-manager-slot-tab-panel-invalid' };
	if (targetPanel.getAttribute('aria-labelledby') !== button.getAttribute('id')) return { error: 'plugin-manager-slot-tab-panel-invalid' };
	let owner = null;
	try { owner = typeof targetPanel.closest === 'function' ? targetPanel.closest('[data-plugin-panel]') : null; } catch (error) { owner = null; }
	if (owner !== panel) return { error: 'plugin-manager-slot-tab-panel-invalid' };
	return { elements: [targetPanel] };
}

function itemControlProjection(state) {
	const panel = managedPluginPanel();
	if (!panel || panel.querySelector('[data-plugin-loading]')) return { pending: true };
	if (panel.closest('[inert]')) return { pending: true };
	const details = panel.querySelectorAll('[data-plugin-item-detail]');
	if (details.length > 0) {
		const detail = details[0];
		const id = detail.getAttribute('data-plugin-item-detail');
		if (details.length !== 1 || !state.controlKeys.has(id) || !itemControlOwner(detail, id, state.ctx)) {
			return { elements: [] };
		}
		return { elements: [detail] };
	}
	const cards = Array.from(panel.querySelectorAll('li[data-plugin-item]'));
	// R25-5：单趟计数替代原来每张卡都 filter 全表（O(n²) 全局读取）的重复 id 判定。
	const seenIds = new Set();
	const duplicateIds = new Set();
	const ids = [];
	for (let i = 0; i < cards.length; i++) {
		const id = cards[i].getAttribute('data-plugin-item');
		ids.push(id);
		if (!id) continue;
		if (seenIds.has(id)) duplicateIds.add(id);
		else seenIds.add(id);
	}
	const keys = new Set();
	const elements = [];
	for (let i = 0; i < cards.length; i++) {
		const id = ids[i];
		if (!id || duplicateIds.has(id)) continue;
		const outlet = itemControlOwner(cards[i], id, state.ctx);
		if (!outlet) continue;
		keys.add(id);
		elements.push(cards[i]);
	}
	if (cards.length > 0) state.controlKeys = keys;
	return { elements };
}

function pluginManagerSlotRequest() {
	const value = globalThis[PLUGIN_MANAGER_SLOT_GLOBAL];
	if (!isRecord(value)) return null;
	const rawSlot = typeof value.slot === 'string' ? value.slot : '';
	const rawTarget = typeof value.target === 'string' ? value.target : '';
	const slot = rawSlot.trim();
	const target = rawTarget.trim();
	const tabsOnly = value.tabsOnly === true;
	const probe = value.probe === true;
	if (PLUGIN_MANAGER_SLOT_IDS.indexOf(slot) < 0) {
		return { slot, target, probe: false, tabsOnly: false, error: 'plugin-manager-slot-request-invalid' };
	}
	if (slot !== rawSlot || target !== rawTarget) {
		return { slot, target, probe: false, tabsOnly: false, error: 'plugin-manager-slot-request-invalid' };
	}
	if (tabsOnly) {
		// 只读目录不能夹带探针语义；严格要求 plugins.tab + 空 target + 精确字段形态。
		if (slot !== PLUGIN_MANAGER_TAB_SLOT || target.length > 0 || probe) {
			return { slot, target, probe: false, tabsOnly: false, error: 'plugin-manager-slot-request-invalid' };
		}
		return { slot, target: '', probe: false, tabsOnly: true, error: '' };
	}
	if (probe && slot === PLUGIN_MANAGER_TAB_SLOT) {
		return { slot, target, probe: false, tabsOnly: false, error: 'plugin-manager-slot-request-invalid' };
	}
	if (target.length === 0 || target.length > 256 || /[\u0000-\u001f\u007f]/.test(target)) {
		return { slot, target, probe: false, tabsOnly: false, error: 'plugin-manager-slot-request-invalid' };
	}
	if (slot === PLUGIN_MANAGER_TAB_SLOT) {
		if (pluginManagerTabId(target) === '') {
			return { slot, target, probe: false, tabsOnly: false, error: 'plugin-manager-slot-request-invalid' };
		}
	} else if (slot === 'plugins.row.config') {
		if (!PLUGIN_MANAGER_SLOT_ROW_PATTERN.test(target)) {
			return { slot, target, probe: false, tabsOnly: false, error: 'plugin-manager-slot-request-invalid' };
		}
	} else if (target.startsWith('row:') && !PLUGIN_MANAGER_SLOT_ROW_PATTERN.test(target.slice(4))) {
		return { slot, target, probe: false, tabsOnly: false, error: 'plugin-manager-slot-request-invalid' };
	}
	return { slot, target, probe, tabsOnly: false, error: '' };
}

function pluginManagerSlotEsc(value) {
	return String(value).split('"').join('\\"').split('\\').join('\\\\');
}

/**
 * R25-5：清掉本页**自己打过**的标记（只撤 state 里登记过的节点，不再全文档 querySelectorAll）。
 * 换目标 / 卸载时不留 DOM 残留；未登记的兄弟节点一个都不碰。
 */
function clearPluginManagerSlotTags(state) {
	if (state === null || state === undefined) return;
	const elements = Array.isArray(state.taggedElements) ? state.taggedElements : [];
	const paths = Array.isArray(state.taggedPaths) ? state.taggedPaths : [];
	for (let i = 0; i < elements.length; i++) {
		try { elements[i].removeAttribute(PLUGIN_MANAGER_SLOT_ATTR); } catch (error) { /* detached */ }
	}
	for (let i = 0; i < paths.length; i++) {
		try { paths[i].removeAttribute(PLUGIN_MANAGER_SLOT_PATH_ATTR); } catch (error) { /* detached */ }
	}
	state.taggedElements = [];
	state.taggedPaths = [];
}

function pluginManagerSlotSetAttr(node, name, value) {
	if (node === null || node === undefined) return;
	try {
		if (typeof node.getAttribute === 'function' && node.getAttribute(name) === value) return;
		if (typeof node.setAttribute === 'function') node.setAttribute(name, value);
	} catch (error) { /* 节点已脱离 */ }
}

/**
 * 给目标块与它的祖先链打标；其余兄弟块由 CSS 收起。
 * R25-5：只对「值变了」的节点写属性，并登记本轮打过的节点，供下一次只撤自己的旧标记。
 */
function tagPluginManagerSlot(state, elements, slot, target) {
	const value = slot + '|' + target;
	const nextElements = [];
	const nextPaths = [];
	const seenElements = new Set();
	const seenPaths = new Set();
	for (let i = 0; i < elements.length; i++) {
		const element = elements[i];
		if (element === null || element === undefined || typeof element.setAttribute !== 'function') continue;
		if (!seenElements.has(element)) { seenElements.add(element); nextElements.push(element); }
		let node = element.parentElement;
		let steps = 0;
		while (node !== null && node !== undefined && node !== document.body && node !== document.documentElement && steps < 128) {
			steps += 1;
			if (!seenPaths.has(node)) { seenPaths.add(node); nextPaths.push(node); }
			node = node.parentElement;
		}
	}
	const prevElements = Array.isArray(state.taggedElements) ? state.taggedElements : [];
	const prevPaths = Array.isArray(state.taggedPaths) ? state.taggedPaths : [];
	for (let i = 0; i < prevElements.length; i++) {
		if (seenElements.has(prevElements[i])) continue;
		try { prevElements[i].removeAttribute(PLUGIN_MANAGER_SLOT_ATTR); } catch (error) { /* detached */ }
	}
	for (let i = 0; i < prevPaths.length; i++) {
		if (seenPaths.has(prevPaths[i])) continue;
		try { prevPaths[i].removeAttribute(PLUGIN_MANAGER_SLOT_PATH_ATTR); } catch (error) { /* detached */ }
	}
	for (let i = 0; i < nextElements.length; i++) pluginManagerSlotSetAttr(nextElements[i], PLUGIN_MANAGER_SLOT_ATTR, value);
	for (let i = 0; i < nextPaths.length; i++) pluginManagerSlotSetAttr(nextPaths[i], PLUGIN_MANAGER_SLOT_PATH_ATTR, value);
	state.taggedElements = nextElements;
	state.taggedPaths = nextPaths;
}

/** 观察器缩圈用的目标根：目标在 body 下的最顶层祖先（body 之下的应用根 / portal 子树）。 */
function pluginManagerSlotWatchRoot(elements) {
	if (elements.length === 0 || typeof document === 'undefined' || document === null) return null;
	let node = elements[0];
	let steps = 0;
	while (node !== null && node !== undefined && node.parentElement !== null && node.parentElement !== undefined &&
		node.parentElement !== document.body && node.parentElement !== document.documentElement && steps < 128) {
		steps += 1;
		node = node.parentElement;
	}
	return node === null || node === undefined ? null : node;
}

/**
 * R25-5：只在目标块当前不在视口内时才滚动（目标变高 / 换锚点后仍能恢复可见）；
 * 滚动本身会触发一次布局，量高排在滚动之后以拿到滚定后的几何。
 */
function scrollPluginManagerSlotIfNeeded(state, elements) {
	if (state.slot === ITEM_CONTROL_SLOT) return;
	const first = elements[0];
	if (first === null || first === undefined || typeof first.scrollIntoView !== 'function') return;
	let rect = null;
	try { rect = first.getBoundingClientRect(); } catch (error) { rect = null; }
	const viewportWidth = Number(globalThis.innerWidth);
	const viewportHeight = Number(globalThis.innerHeight);
	let visible = false;
	if (rect !== null && rect !== undefined && Number.isFinite(rect.top) && Number.isFinite(rect.bottom) &&
		Number.isFinite(rect.left) && Number.isFinite(rect.right)) {
		const heightOk = rect.top >= 0 && rect.bottom > 0 &&
			(!(viewportHeight > 0) || rect.height > viewportHeight || rect.bottom <= viewportHeight);
		const widthOk = rect.left >= 0 && rect.right > 0 &&
			(!(viewportWidth > 0) || rect.width > viewportWidth || rect.right <= viewportWidth);
		visible = heightOk && widthOk;
	}
	if (visible) return;
	try { first.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (error) { /* 没有 scrollIntoView：几何仍可量 */ }
}

/** 贡献块的自然高度。其他槽：多块取和 + 2px 间距（原有算法不变）；添加菜单：外接竖向跨度（不虚加 2px）。 */
function measurePluginManagerSlot(elements) {
	let addActions = false;
	for (let i = 0; i < elements.length; i++) {
		let marker = '';
		try { marker = typeof elements[i].getAttribute === 'function' ? (elements[i].getAttribute(PLUGIN_MANAGER_SLOT_ATTR) || '') : ''; } catch (error) { marker = ''; }
		if (marker.indexOf('plugins.add.actions|') === 0) { addActions = true; break; }
	}
	if (addActions) {
		let top = null;
		let bottom = null;
		for (let i = 0; i < elements.length; i++) {
			let rect = null;
			try { rect = elements[i].getBoundingClientRect(); } catch (error) { rect = null; }
			if (rect === null || !Number.isFinite(rect.height) || rect.height <= 0) continue;
			const rectTop = Number.isFinite(rect.top) ? rect.top : rect.bottom - rect.height;
			const rectBottom = Number.isFinite(rect.bottom) ? rect.bottom : rect.top + rect.height;
			if (!Number.isFinite(rectTop) || !Number.isFinite(rectBottom)) continue;
			if (top === null || rectTop < top) top = rectTop;
			if (bottom === null || rectBottom > bottom) bottom = rectBottom;
		}
		if (top === null || bottom === null) return 0;
		const span = Math.ceil(bottom - top);
		if (!(span > 0)) return 0;
		return span < PLUGIN_MANAGER_SLOT_MAX_HEIGHT ? span : PLUGIN_MANAGER_SLOT_MAX_HEIGHT;
	}
	let height = 0;
	for (let i = 0; i < elements.length; i++) {
		let rect = null;
		try { rect = elements[i].getBoundingClientRect(); } catch (error) { rect = null; }
		if (rect === null || !Number.isFinite(rect.height)) continue;
		height += Math.ceil(rect.height);
		if (i > 0) height += 2;
	}
	if (height < 0) return 0;
	return height < PLUGIN_MANAGER_SLOT_MAX_HEIGHT ? height : PLUGIN_MANAGER_SLOT_MAX_HEIGHT;
}

/**
 * 原版槽位出口锚点。
 *
 * `@deepseek-ai/dsh-client-ui-renderer` 的 `scoped-slots.tsx` 给**每一次** `renderSlot`
 * 都包一层 `[data-slot="<key>"]`（`style={display:contents}`，布局中性）；list 的每一项
 * 另有 `[data-slot-item]`，hoc 的子内容另有 `[data-slot-children]`。这是唯一由核心保证、
 * 不随类名哈希漂移的贡献边界 —— bundle 详情的动作行 / 标签行里混有 stock 更新、卸载、
 * 开关，只有这个出口能把贡献项整段切出来，不必伪造"相邻节点就是贡献"。
 * @param root - 搜索起点（详情根 / 页面文档）。
 * @param slot - 原版槽位名。
 * @returns 出口锚点；缺锚点 / 抛错时为 null。
 */
function pluginManagerSlotOutlet(root, slot) {
	if (root === null || root === undefined || typeof slot !== 'string' || slot.length === 0) return null;
	try { return root.querySelector('[data-slot="' + slot + '"]'); } catch (error) { return null; }
}

/**
 * 出口里的真实贡献项。
 *
 * list 逐项读 `[data-slot-item]`；single / keyed / hoc 退到出口的直接子元素。空包装
 * （原版无注册时仍保留的 `div[data-slot] > div[data-slot-item]`）不算贡献 —— 与 hero
 * 面同一套内容判定，未注册时返回空数组，原生按"可选贡献"保持 0 高不占位。
 *
 * 所有出口锚点都是 `display:contents`（核心约定，布局中性），自身没有盒子、
 * `getBoundingClientRect()` 恒为 0。所以 list 项要落到它的元素子节点上量高，
 * 否则贡献永远量不到、槽位永远不 ready。
 * @param outlet - `pluginManagerSlotOutlet` 的结果。
 * @param omitCreator - 仅 `plugins.add.actions` 显式启用：原生已有固定 Creator 行，
 *   只略过可信直接 wrapper 上 owner + id 都精确匹配的原版 `create-plugin` 项；
 *   默认不过滤任何槽，缺元数据 / 深层节点 / 其它 owner 或 id 一律保留。
 * @returns 有真实内容、可量测的贡献项（可能为空）。
 */
function pluginManagerSlotOutletItems(outlet, omitCreator) {
	if (outlet === null || outlet === undefined) return [];
	let items = [];
	try { items = Array.from(outlet.querySelectorAll('[data-slot-item]')); } catch (error) { items = []; }
	const out = [];
	if (items.length > 0) {
		for (let i = 0; i < items.length; i++) {
			const item = items[i];
			if (!heroOptionsHasContent(item)) continue;
			if (omitCreator === true && item.parentElement === outlet &&
				item.getAttribute('data-plugin') === '@deepseek-ai/dsh-client-ui-agent-preset' &&
				item.getAttribute('data-slot-entry-id') === 'create-plugin') continue;
			const children = item.children === undefined || item.children === null ? [] : item.children;
			if (children.length === 0) { out.push(item); continue; }
			for (let j = 0; j < children.length; j++) out.push(children[j]);
		}
		return out;
	}
	const children = outlet.children === undefined || outlet.children === null ? [] : outlet.children;
	for (let i = 0; i < children.length; i++) {
		if (heroOptionsHasContent(children[i])) out.push(children[i]);
	}
	return out;
}

/** `[data-plugin-item-detail]` / `[data-plugin-row-detail]` / `[data-plugin-detail]` 的精确详情根。 */
function pluginManagerSlotDetail(target) {
	if (typeof document === 'undefined' || document === null || typeof target !== 'string') return null;
	let detail = null;
	try {
		if (target.startsWith('item:')) {
			detail = document.querySelector('[data-plugin-item-detail="' + pluginManagerSlotEsc(target.slice(5)) + '"]');
		} else if (target.startsWith('row:')) {
			const rowTarget = target.slice(4);
			if (!PLUGIN_MANAGER_SLOT_ROW_PATTERN.test(rowTarget)) return null;
			const rows = document.querySelectorAll('[data-plugin-row-detail="' + pluginManagerSlotEsc(rowTarget) + '"]');
			if (rows.length !== 1 || rows[0].getAttribute('data-plugin-row-detail') !== rowTarget) return null;
			detail = rows[0];
		} else if (target.startsWith('bundle:')) {
			detail = document.querySelector('[data-plugin-detail="' + pluginManagerSlotEsc(target.slice(7)) + '"]');
		}
	} catch (error) { return null; }
	return detail;
}

/** 行目标解析：`plugins.row.config` 用 `<bundle>#<rowId>`，详情槽用 `row:<bundle>#<rowId>`。 */
function pluginManagerSlotRowTarget(slot, target) {
	if (typeof target !== 'string') return null;
	let value = '';
	if (slot === 'plugins.row.config') {
		if (target.startsWith('row:')) return null;
		value = target;
	} else if (slot === 'plugins.detail.actions' || slot === 'plugins.detail.badge' || slot === 'plugins.detail.section') {
		if (!target.startsWith('row:')) return null;
		value = target.slice(4);
	} else {
		return null;
	}
	if (!PLUGIN_MANAGER_SLOT_ROW_PATTERN.test(value)) return null;
	const hash = value.indexOf('#');
	if (hash <= 0 || hash >= value.length - 1) return null;
	const bundle = value.slice(0, hash);
	const rowId = value.slice(hash + 1);
	return bundle.length > 0 && rowId.length > 0 ? { bundle: bundle, rowId: rowId } : null;
}

/** 卡片打开控件与行打开控件共用的隐藏 / 禁用 / inert 守卫。 */
function pluginManagerSlotButtonAllowed(host, control) {
	if (host === null || host === undefined || control === null || control === undefined) return false;
	try {
		if (control.disabled === true || control.getAttribute('aria-disabled') === 'true' ||
			control.getAttribute('disabled') !== null ||
			control.hidden === true || control.getAttribute('hidden') !== null ||
			control.getAttribute('aria-hidden') === 'true' ||
			host.hidden === true || host.getAttribute('hidden') !== null ||
			host.getAttribute('aria-hidden') === 'true' ||
			control.closest('[hidden],[inert],[aria-hidden="true"]') !== null) return false;
	} catch (error) { return false; }
	return true;
}

/** 唯一原版打开控件：selector 精确到 stock 直接子序，class token 必须带指定后缀。 */
function pluginManagerSlotOpenButton(host, selector, suffix) {
	if (host === null || host === undefined || typeof host.querySelectorAll !== 'function') return null;
	let buttons = [];
	try { buttons = host.querySelectorAll(selector); } catch (error) { return null; }
	if (buttons === null || buttons === undefined || buttons.length !== 1) return null;
	const button = buttons[0];
	if (button === null || button === undefined || typeof button.click !== 'function') return null;
	const label = button.getAttribute('aria-label');
	if (typeof label !== 'string' || label.trim().length === 0) return null;
	if (!pluginManagerSlotButtonAllowed(host, button)) return null;
	const tokens = (button.getAttribute('class') || '').split(/\s+/);
	for (let i = 0; i < tokens.length; i++) {
		if (tokens[i].endsWith(suffix)) return button;
	}
	return null;
}

/** 在原版卡片上按同一 clicked 集合每层最多点一次打开。 */
function openManagerSlotCard(state, kind, attr, expected) {
	if (state === null || state === undefined || typeof document === 'undefined' || document === null) {
		return { error: 'plugin-manager-slot-detail-missing' };
	}
	if (expected.length === 0) return { error: 'plugin-manager-slot-target-invalid' };
	if (state.clicked.has(kind)) return { pending: true };
	let open = null;
	try {
		const cards = document.querySelectorAll('li[' + attr + '="' + pluginManagerSlotEsc(expected) + '"]');
		if (cards.length !== 1) return { pending: true };
		const card = cards[0];
		if (card === null || card === undefined || card.getAttribute(attr) !== expected) return { pending: true };
		open = pluginManagerSlotOpenButton(
			card,
			':scope > div > div > div > button[type="button"][aria-label]',
			'_cardOpen');
		if (open === null) return { pending: true };
	} catch (error) {
		return { pending: true };
	}
	state.clicked.add(kind);
	try {
		open.click();
	} catch (error) {
		return { error: 'plugin-manager-slot-item-click-failed' };
	}
	return { pending: true };
}

/**
 * 行目标导航：先沿卡片路径进入唯一精确包详情，再在其 [data-plugin-rows] 下找唯一
 * li[data-dshm-plugin-row-id]，只点唯一 stock `_rowOpen` 控件；两层点击各限一次。
 */
function openManagerSlotRow(state, row) {
	if (state === null || state === undefined || typeof document === 'undefined' || document === null) {
		return { error: 'plugin-manager-slot-detail-missing' };
	}
	const bundle = row.bundle;
	const rowId = row.rowId;
	const rowKey = bundle + '#' + rowId;
	let existing = [];
	try {
		existing = document.querySelectorAll('[data-plugin-row-detail="' + pluginManagerSlotEsc(rowKey) + '"]');
	} catch (error) { return { pending: true }; }
	if (existing.length > 0) return { pending: true };
	if (state.clicked.has('row')) return { pending: true };
	let details = [];
	try {
		details = document.querySelectorAll('[data-plugin-detail="' + pluginManagerSlotEsc(bundle) + '"]');
	} catch (error) { return { pending: true }; }
	if (details.length > 1) return { pending: true };
	if (details.length === 0) return openManagerSlotCard(state, 'bundle', 'data-plugin-package', bundle);
	const packageDetail = details[0];
	if (packageDetail === null || packageDetail === undefined ||
		packageDetail.getAttribute('data-plugin-detail') !== bundle) return { pending: true };
	let rowsSections = [];
	try { rowsSections = packageDetail.querySelectorAll('[data-plugin-rows]'); } catch (error) { return { pending: true }; }
	if (rowsSections.length !== 1) return { pending: true };
	const rowsSection = rowsSections[0];
	if (rowsSection === null || rowsSection === undefined || typeof rowsSection.querySelectorAll !== 'function') {
		return { pending: true };
	}
	let rows = [];
	try {
		rows = rowsSection.querySelectorAll('li[data-dshm-plugin-row-id="' + pluginManagerSlotEsc(rowId) + '"]');
	} catch (error) { return { pending: true }; }
	if (rows.length !== 1) return { pending: true };
	const rowNode = rows[0];
	if (rowNode === null || rowNode === undefined ||
		rowNode.getAttribute('data-dshm-plugin-row-id') !== rowId) return { pending: true };
	const open = pluginManagerSlotOpenButton(
		rowNode,
		':scope > div > div > button[type="button"][aria-label]',
		'_rowOpen');
	if (open === null) return { pending: true };
	state.clicked.add('row');
	try {
		open.click();
	} catch (error) {
		return { error: 'plugin-manager-slot-item-click-failed' };
	}
	return { pending: true };
}

/**
 * 打开 item / bundle / row 详情：只点原版卡片或行里唯一的打开按钮。
 * 详情未出现时返回 pending；每个页面目标每层最多点一次，找不到目标 / 控件不可用时
 * 也返回 pending 保留后续加载机会，绝不触发开关、安装、第三方动作或泛化按钮。
 */
function openManagerSlotDetail(state) {
	if (state === null || state === undefined || typeof document === 'undefined' || document === null) {
		return { error: 'plugin-manager-slot-detail-missing' };
	}
	const target = state.target;
	if (typeof target !== 'string') return { error: 'plugin-manager-slot-detail-missing' };
	if (target.startsWith('item:')) {
		const expected = target.slice(5);
		if (expected.length === 0) return { error: 'plugin-manager-slot-target-invalid' };
		return openManagerSlotCard(state, 'item', 'data-plugin-item', expected);
	}
	if (target.startsWith('bundle:')) {
		const expected = target.slice(7);
		if (expected.length === 0) return { error: 'plugin-manager-slot-target-invalid' };
		return openManagerSlotCard(state, 'bundle', 'data-plugin-package', expected);
	}
	const row = pluginManagerSlotRowTarget(state.slot, target);
	if (row !== null) return openManagerSlotRow(state, row);
	if (target.startsWith('row:') || state.slot === 'plugins.row.config') {
		return { error: 'plugin-manager-slot-target-invalid' };
	}
	return { error: 'plugin-manager-slot-detail-missing' };
}

/**
 * 详情头里的贡献动作：优先原版出口锚点。
 * `allowFallback` 只对 item / row 详情打开 —— 那里的 `.detailActions` 只装该槽，退化安全；
 * bundle 详情的动作行混有 stock 更新 / 卸载 / 开关，出口缺失时绝不退化（报不可隔离）。
 */
function pluginManagerSlotActions(detail, allowFallback) {
	const outlet = pluginManagerSlotOutlet(detail, 'plugins.detail.actions');
	if (outlet !== null) return pluginManagerSlotOutletItems(outlet);
	if (allowFallback !== true) return null;
	const top = detail === null ? null : detail.firstElementChild;
	const head = top === null ? null : top.querySelector('div');
	if (head === null) return null;
	const divs = Array.from(head.children).filter((node) => node.tagName === 'DIV');
	return divs.length === 0 ? null : Array.from(divs[divs.length - 1].children);
}

/** 详情标题行的贡献标签：优先原版出口锚点；bundle 标题行混有 stock 标签，出口缺失即不可隔离。 */
function pluginManagerSlotBadges(detail, allowFallback) {
	const outlet = pluginManagerSlotOutlet(detail, 'plugins.detail.badge');
	if (outlet !== null) return pluginManagerSlotOutletItems(outlet);
	if (allowFallback !== true) return null;
	const title = detail === null ? null : detail.querySelector('h3');
	if (title === null || title.parentElement === null) return null;
	return Array.from(title.parentElement.children).filter((node) => node !== title);
}

/** 详情正文尾部的贡献分区：优先原版出口锚点；bundle 正文混有版本 / 来源，出口缺失即不可隔离。 */
function pluginManagerSlotSections(detail, allowFallback) {
	const outlet = pluginManagerSlotOutlet(detail, 'plugins.detail.section');
	if (outlet !== null) return pluginManagerSlotOutletItems(outlet);
	if (allowFallback !== true) return null;
	const sections = detail === null ? null : detail.lastElementChild;
	const config = sections === null ? null : sections.querySelector('[data-plugin-config]');
	if (config === null) return null;
	const out = [];
	let node = config.nextElementSibling;
	while (node !== null) { out.push(node); node = node.nextElementSibling; }
	return out;
}

/**
 * 探针口径：当前详情**四个贡献槽合并判定**。
 *
 * 上一版探针只认 `plugins.detail.section`：只注册 actions / badge / item 的第三方包
 * 明明渲染了贡献，探针却报空，原生永远停在 stock 层级。这里在**同一次真实 DOM 读取**
 * 里把四个出口都取一遍再合并 —— 探针仍是一条 1vp 页面，不新增任何常驻 WebView：
 *   · `plugins.item`：详情配置容器 `[data-plugin-config]` 内的 page 出口（`row:` 目标改探行配置槽
 *     `plugins.row.config`，同一个配置容器内）；
 *   · `plugins.detail.actions`：详情头动作出口；
 *   · `plugins.detail.badge`：标题行标签出口；
 *   · `plugins.detail.section`：正文尾部区块出口。
 * 任一出口有真实内容即视为"本页有第三方贡献"；四个都空才是真的没有贡献。
 * @param target - 已经归一化的详情目标（`item:` / `row:` / `bundle:`）。
 * @returns 合并后的贡献项（可能为空）。
 */
function pluginManagerSlotProbeElements(target) {
	const detail = pluginManagerSlotDetail(target);
	if (detail === null) return [];
	let config = null;
	try { config = detail.querySelector('[data-plugin-config]'); } catch (error) { config = null; }
	const configOutlet = config === null ? null : (target.startsWith('row:')
		? pluginManagerSlotOutlet(config, 'plugins.row.config')
		: pluginManagerSlotOutlet(config, 'plugins.item'));
	const outlets = [
		configOutlet,
		pluginManagerSlotOutlet(detail, 'plugins.detail.actions'),
		pluginManagerSlotOutlet(detail, 'plugins.detail.badge'),
		pluginManagerSlotOutlet(detail, 'plugins.detail.section')
	];
	const out = [];
	for (let i = 0; i < outlets.length; i++) {
		const items = pluginManagerSlotOutletItems(outlets[i]);
		for (let j = 0; j < items.length; j++) out.push(items[j]);
	}
	return out;
}

/**
 * 按槽位语义定位贡献块。返回 `{ elements }` / `{ pending: true }` / `{ error }`。
 * 点击导航（打开卡 / 页签 / 菜单）每次目标只做一次，避免观察器每拍互相抢。
 */
function locatePluginManagerSlot(state) {
	const slot = state.slot;
	const target = state.target;
	if (typeof document === 'undefined' || document === null) return { error: 'plugin-manager-slot-document-missing' };
	if (slot === ITEM_CONTROL_SLOT) {
		if (target !== 'cards' || state.probe) return { error: 'plugin-manager-slot-target-invalid' };
		// Retain the real portal, mask, focus and the complete stock confirmation UI.
		// Tag the presentation layer, never synthesize an acknowledgement or clear inert.
		const dialogs = Array.from(document.querySelectorAll('body > [role="presentation"]'))
			.filter(node => node.querySelector(':scope > [role="dialog"][aria-modal="true"]'));
		if (dialogs.length > 0) return { elements: dialogs, modal: true };
		return itemControlProjection(state);
	}
	if (state.probe === true) {
		// 探针：四个详情槽合并判定（见 pluginManagerSlotProbeElements）。导航与展示面同口径，
		// 目标详情不在屏上时先点一次入口，下一拍再量；不新增页面、不改任何库存控件。
		const detail = pluginManagerSlotDetail(target);
		if (detail === null) return openManagerSlotDetail(state);
		return { elements: pluginManagerSlotProbeElements(target) };
	}
	if (slot === 'plugins.tab') {
		// 只允许当前已注册且未被过滤的贡献页签打开；绝不让任意 target 顺带点 stock 内置页签。
		if (state.requestValid !== true || typeof state.readManagerTabs !== 'function') {
			return { error: 'plugin-manager-slot-tab-missing' };
		}
		const registered = state.readManagerTabs();
		// 未声明 / 切换窗口 / 读异常：保持 pending，不把过渡空目录误报成 target 注销，也不点任何按钮。
		if (state.readManagerTabs.ready !== true || !Array.isArray(registered)) return { pending: true };
		let known = false;
		for (let i = 0; i < registered.length; i++) {
			if (registered[i] && registered[i].id === target) { known = true; break; }
		}
		if (!known) return { error: 'plugin-manager-slot-tab-missing' };
		const panel = managedPluginPanel();
		const header = pluginManagerTabsHeader(panel);
		if (header.error !== undefined) return { error: header.error };
		if (header.absent === true) {
			const retained = pluginManagerTabRetainedPanel(state, panel, target);
			return retained === null ? { pending: true } : retained;
		}
		if (header.pending === true) return { pending: true };
		const expectedId = header.prefix + target;
		const expectedControls = expectedId + '-panel';
		const matches = [];
		for (let i = 0; i < header.buttons.length; i++) {
			const button = header.buttons[i];
			if ((button.getAttribute('id') || '') !== expectedId) continue;
			if ((button.getAttribute('aria-controls') || '') !== expectedControls) continue;
			matches.push(button);
		}
		if (matches.length === 0) return { pending: true };
		if (matches.length !== 1) return { error: 'plugin-manager-slot-tab-ambiguous' };
		const button = matches[0];
		if (button.getAttribute('aria-selected') !== 'true') {
			// 未选中面板在原版未必已挂载：首次点击前只验证管理页 header 内的完整 id/controls 关系。
			state.tabPanelTarget = '';
			state.tabPanelId = '';
			state.tabPanelElement = null;
			if (!state.clicked.has('tab:' + target) || state.tabClickedButton !== button) {
				state.clicked.add('tab:' + target);
				state.tabClickedButton = button;
				try { button.click(); } catch (error) { return { error: 'plugin-manager-slot-tab-click-failed' }; }
			}
			return { pending: true };
		}
		const locatedPanel = pluginManagerTabPanel(panel, button, expectedControls);
		if (locatedPanel.elements !== undefined) {
			state.tabPanelTarget = target;
			state.tabPanelId = expectedControls;
			state.tabPanelElement = locatedPanel.elements[0];
		} else if (state.tabPanelTarget === target) {
			state.tabPanelTarget = '';
			state.tabPanelId = '';
			state.tabPanelElement = null;
		}
		return locatedPanel;
	}
	if (slot === 'plugins.item') {
		const id = target.startsWith('item:') ? target.slice(5) : '';
		if (id.length === 0) return { error: 'plugin-manager-slot-target-invalid' };
		const detail = pluginManagerSlotDetail(target);
		if (detail !== null) {
			// 详情里 `plugins.item` 有两个出口：概要（`p.detailDesc` 内）与 page
			// （`[data-plugin-config]` 内）。原生要的是 page，只能在配置容器里找，
			// 否则 `querySelector` 会先命中概要，把详情正文换成一行摘要。
			const config = detail.querySelector('[data-plugin-config]');
			const outletItems = pluginManagerSlotOutletItems(
				config === null ? null : pluginManagerSlotOutlet(config, 'plugins.item'));
			if (outletItems.length > 0) return { elements: outletItems };
			if (config !== null) return { elements: [config] };
			const main = detail.children.length > 1 ? detail.children[1] : null;
			const desc = main === null ? null : main.querySelector('p');
			return desc === null ? { error: 'plugin-manager-slot-item-empty' } : { elements: [desc] };
		}
		return openManagerSlotDetail(state);
	}
	if (slot === 'plugins.detail.actions' || slot === 'plugins.detail.badge' || slot === 'plugins.detail.section') {
		const detail = pluginManagerSlotDetail(target);
		if (detail === null) return openManagerSlotDetail(state);
		const exactOnly = !target.startsWith('bundle:');
		if (slot === 'plugins.detail.actions') {
			const actions = pluginManagerSlotActions(detail, exactOnly);
			return actions === null ? { error: 'plugin-manager-slot-unisolated' } : { elements: actions };
		}
		if (slot === 'plugins.detail.badge') {
			const badges = pluginManagerSlotBadges(detail, exactOnly);
			return badges === null ? { error: 'plugin-manager-slot-badge-missing' } : { elements: badges };
		}
		const sections = pluginManagerSlotSections(detail, exactOnly);
		return sections === null ? { error: 'plugin-manager-slot-section-missing' } : { elements: sections };
	}
	if (slot === 'plugins.row.config') {
		if (!PLUGIN_MANAGER_SLOT_ROW_PATTERN.test(target)) {
			return { error: 'plugin-manager-slot-target-invalid' };
		}
		const detail = pluginManagerSlotDetail('row:' + target);
		if (detail === null) return openManagerSlotDetail(state);
		// 同 `plugins.item`：概要出口与 page 出口同名，只在配置容器里取 page。
		const config = detail.querySelector('[data-plugin-config]');
		const items = pluginManagerSlotOutletItems(
			config === null ? null : pluginManagerSlotOutlet(config, 'plugins.row.config'));
		if (items.length > 0) return { elements: items };
		const page = config === null ? null : config.firstElementChild;
		return page === null ? { error: 'plugin-manager-slot-row-config-empty' } : { elements: [page] };
	}
	if (slot === 'plugins.bundle.config') {
		const bundle = target.startsWith('bundle:') ? target.slice(7) : '';
		if (bundle.length === 0) return { error: 'plugin-manager-slot-target-invalid' };
		let detail = null;
		try { detail = document.querySelector('[data-plugin-detail="' + pluginManagerSlotEsc(bundle) + '"]'); } catch (error) { detail = null; }
		if (detail === null) return openManagerSlotDetail(state);
		const items = pluginManagerSlotOutletItems(pluginManagerSlotOutlet(detail, 'plugins.bundle.config'));
		if (items.length > 0) return { elements: items };
		const section = detail.querySelector('[data-plugin-config]');
		return section === null ? { error: 'plugin-manager-slot-bundle-config-empty' } : { elements: [section] };
	}
	if (slot === 'plugins.add.actions') {
		// 添加菜单里的贡献项有自己的出口锚点（首个 stock 自有项之后），优先精确切出。
		let menu = null;
		try { menu = document.querySelector('[role="menu"]'); } catch (error) { menu = null; }
		if (menu === null) {
			// R196-P0.1：这一轮已经见过真菜单，随后菜单 DOM 消失 ⇒ 贡献/菜单明确关闭。
			// latch 之后重复扫描保持 dismissed（幂等），不再点触发器把旧菜单救回来；
			// 首帧（未见过菜单）仍按 pending 打开。
			if (state.dismissed === true || state.menuSeenOpen === true) {
				return { dismissed: true };
			}
			const now = Date.now();
			if (now - state.menuClickedAt > 1000) {
				state.menuClickedAt = now;
				// 必须限定在插件管理器面板的「添加插件」分组里：主页面其它按钮也可能带
				// aria-haspopup=menu，全局 querySelector 会点到无关菜单，添加菜单永远 pending。
				const addPanel = managedPluginPanel();
				const addScope = addPanel !== null ? addPanel : document;
				const trigger = addScope.querySelector('[role="group"] button[aria-haspopup="menu"]') ||
					addScope.querySelector('button[aria-haspopup="menu"]');
				if (trigger !== null) { try { trigger.click(); } catch (error) { return { error: 'plugin-manager-slot-add-click-failed' }; } }
			}
			return { pending: true };
		}
		// R202-P0.1：只要原版菜单 DOM 真的出现过就记「已见菜单」，不能依赖 `menu.children`
		// 直接挂 menuitem——原版菜单把行包在嵌套容器里，children 过滤结果可能为空，导致关闭后
		// menuSeenOpen 仍为 false、被误判成首帧并再次点触发器把菜单重新打开。
		state.menuSeenOpen = true;
		const stockItems = Array.from(menu.children).filter((node) => node.getAttribute('role') === 'menuitem');
		const outlet = pluginManagerSlotOutlet(menu, 'plugins.add.actions');
		const outletItems = pluginManagerSlotOutletItems(outlet, true);
		if (outletItems.length > 0) return { elements: outletItems };
		// 过滤后确实空态：不得回退到 items.slice(1) 复活原版 Creator 项；
		// 没有已知贡献 metadata（出口缺失 / 空包装）时保留原 fallback。
		if (outlet !== null && pluginManagerSlotOutletItems(outlet).length > 0) return { elements: [] };
		return stockItems.length <= 1 ? { elements: [] } : { elements: stockItems.slice(1) };
	}
	if (slot === 'plugins.bundle.activation') {
		const bundle = target.startsWith('bundle:') ? target.slice(7) : '';
		if (bundle.length === 0) return { error: 'plugin-manager-slot-target-invalid' };
		// 原版把启用引导渲染在页面根的子层，但 `renderSlot` 的出口仍带 `[data-slot]`；
		// stock 同时只保留一个 activation 状态，所以当前出口就是刚启用那个包的贡献。
		// 未触发（用户已关掉引导 / 该包没有注册者）时出口不存在或为空 ⇒ 明确空态，
		// 由原生按可选贡献保持 0 高，绝不把"没注册"伪装成"已挂载"。
		const outlet = pluginManagerSlotOutlet(typeof document === 'undefined' ? null : document, 'plugins.bundle.activation');
		return { elements: pluginManagerSlotOutletItems(outlet) };
	}
	return { error: 'plugin-manager-slot-target-invalid' };
}

/** 一次脏扫描：导航未完成 ⇒ pending；命中 ⇒ 打标（仅变更节点）并量高；不可隔离 ⇒ 明确错误。 */
function scanPluginManagerSlot(state) {
	let ready = false;
	let error = '';
	let height = 0;
	let locatedElements = null;
	let locatedModal = false;
	if (state.tabsOnly === true) {
		// 只读目录请求：不碰 DOM / 不点页签 / 不量高；保持非 ready 外壳，避免被当作可测内容触发高度。
		const changed = state.ready !== false || state.error !== '' || state.height !== 0;
		state.located = null;
		state.watchRoot = null;
		state.dirty = false;
		state.ready = false;
		state.error = '';
		state.height = 0;
		return changed;
	}
	if (state.slot.length === 0 || state.target.length === 0) {
		error = 'plugin-manager-slot-request-missing';
	} else {
		let located = null;
		try { located = locatePluginManagerSlot(state); } catch (cause) { located = { error: 'plugin-manager-slot-scan-failed' }; }
		if (located.dismissed === true) {
			// R196-P0.1：添加菜单明确关闭。只 latch 一次，不带高度 / 错误；后续幂等保持。
			state.dismissed = true;
			error = '';
		} else if (located.error !== undefined) {
			error = located.error;
		} else if (located.pending === true) {
			error = 'plugin-manager-slot-pending';
		} else {
			const elements = (located.elements || []).filter((node) => node !== null && node !== undefined);
			if (elements.length === 0) {
				error = 'plugin-manager-slot-empty';
			} else {
				tagPluginManagerSlot(state, elements, state.slot, state.target);
				// 目标可能在原版页的滚动容器里：只在当前不满足可见条件时滚一次（不再每拍滚）。
				scrollPluginManagerSlotIfNeeded(state, elements);
				locatedModal = located.modal === true;
				height = locatedModal ? 640 : measurePluginManagerSlot(elements);
				ready = height > 0;
				if (ready) {
					locatedElements = elements;
				} else {
					error = 'plugin-manager-slot-empty';
				}
			}
		}
	}
	if (ready) {
		state.located = { elements: locatedElements, modal: locatedModal };
		state.watchRoot = pluginManagerSlotWatchRoot(locatedElements);
	} else {
		state.located = null;
		state.watchRoot = null;
		if (state.slot === ITEM_CONTROL_SLOT) clearPluginManagerSlotTags(state);
	}
	state.dirty = false;
	const changed = state.ready !== ready || state.error !== error || state.height !== height;
	state.ready = ready;
	state.error = error;
	state.height = height;
	return changed;
}

function pluginManagerSlotSnapshot(state) {
	// R25-5：缓存有效（未失效 / 目标仍在文档）时零 DOM 读取；失效时在这里同步补扫，轮询轮不丢更新。
	if (typeof state.refresh === 'function' && state.refresh()) notify();
	// 只有 plugins.tab（目录 / 展示）与既有 CONTROL/cards 搭车槽才读贡献目录；其它槽与探针不额外枚举、不执行 label thunk。
	const wantsManagerTabs = state.requestValid === true &&
		pluginManagerTabLedgerSlot(state.slot, state.target, state.probe === true) &&
		typeof state.readManagerTabs === 'function';
	let managerTabs = [];
	let managerTabsReady = false;
	if (wantsManagerTabs) {
		const readTabs = state.readManagerTabs();
		if (Array.isArray(readTabs)) {
			managerTabs = readTabs;
			managerTabsReady = state.readManagerTabs.ready === true;
		}
	}
	return {
		mode: MODE_PLUGIN_MANAGER_SLOT,
		slot: state.slot,
		target: state.target,
		probe: state.probe === true,
		tabsOnly: state.tabsOnly === true,
		managerTabs,
		managerTabsReady,
		ready: state.ready === true,
		sections: [],
		selected: '',
		// R196-P0.1：只有 `plugins.add.actions` 这一轮 latch 了关闭请求才报 true；
		// 其它槽位 / 首帧 / 空槽 / 失败 / 重绘一律 false。
		closeRequested: state.slot === 'plugins.add.actions' && state.dismissed === true,
		contentHeight: state.height,
		error: state.error
	};
}

/**
 * 原生插件管理器的槽位内嵌面。
 *
 * 页面只做三件事：选中 stock 插件页 → 按 slot + target 精确导航到贡献位置 →
 * 给贡献块与祖先链打标，把自然高度写进快照。不注册任何槽位、不重画控件、
 * 不读插件数据；目标不在屏 / 无法隔离时保留明确错误串，由原生退兜底。
 */
function applyPluginManagerSlotMode(ctx) {
	activeMode = MODE_PLUGIN_MANAGER_SLOT;
	const request = pluginManagerSlotRequest();
	const state = {
		ctx, controlKeys: new Set(),
		requestValid: request !== null && request.error === '',
		slot: request === null ? '' : request.slot,
		target: request === null ? '' : request.target,
		tabsOnly: request !== null && request.tabsOnly === true,
		readManagerTabs: request !== null && request.error === '' &&
			pluginManagerTabLedgerSlot(request.slot, request.target, request.probe) ? pluginManagerTabLedger(ctx) : null,
		ready: false,
		height: 0,
		error: request === null ? 'plugin-manager-slot-request-missing' : request.error,
		// 探针请求：一次真实 DOM 读取合并四个详情槽，避免只认 section 时漏掉 actions / badge。
		probe: request !== null && request.probe === true,
		clicked: new Set(),
		tabClickedButton: null,
		tabPanelTarget: '',
		tabPanelId: '',
		tabPanelElement: null,
		menuClickedAt: 0,
		// R196-P0.1：添加菜单这一轮是否已经见过真菜单（带 menuitem）。见过之后菜单 DOM
		// 消失才判为贡献/菜单明确关闭；首帧、空槽、重绘、失败都不置关闭。
		menuSeenOpen: false,
		// 关闭请求是否已 latch：同一挂载轮只上报一次，重开（重新挂载）后新请求可再次生效。
		dismissed: false,
		// R25-5：缓存 / 失效状态。仅结构、目标、几何或视口变化时重算标记与几何。
		dirty: true,
		cached: false,
		located: null,
		watchRoot: null,
		taggedElements: [],
		taggedPaths: [],
		refresh: null
	};
	const bridge = {
		mode: MODE_PLUGIN_MANAGER_SLOT,
		snapshot() { return pluginManagerSlotSnapshot(state); }
	};
	ctx.effect(() => {
		const root = typeof document !== 'undefined' && document !== null ? document.documentElement : null;
		if (root !== null) root.setAttribute(MODE_ATTR, MODE_PLUGIN_MANAGER_SLOT);
		globalThis[SURFACE_GLOBAL] = bridge;
		let cssTag = null;
		if (typeof document !== 'undefined' && document !== null && document.head) {
			cssTag = document.createElement('style');
			cssTag.dataset.plugin = PKG;
			cssTag.dataset.pluginCss = PLUGIN_MANAGER_SLOT_STYLE_TAG;
			cssTag.textContent = PLUGIN_MANAGER_SLOT_CSS;
			document.head.appendChild(cssTag);
		}
		// stock 插件主面板：与 plugin-config 同一入口；管理器被停用时 selectMainPanel 会抛，落到错误串。
		if (state.tabsOnly !== true && state.slot.length > 0 && state.target.length > 0 && activePanelId(ctx) !== 'plugins') {
			try { selectMainPanel(ctx, 'plugins'); } catch (error) { /* 面板未注册：快照保留 pending */ }
		}
		let retryTimer = -1;
		let retryLeft = PLUGIN_MANAGER_SLOT_RETRY_BUDGET;
		const stopRetry = () => { if (retryTimer !== -1) { clearTimeout(retryTimer); retryTimer = -1; } };
		let observer = null;
		let observedRoot = null;
		let observedMode = 'none';
		let resizeObserver = null;
		let resizeObserved = [];
		let rafId = -1;
		let debounceTimer = -1;
		const cancelScheduled = () => {
			if (rafId !== -1) {
				try { if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId); } catch (error) { /* ignore */ }
				rafId = -1;
			}
			if (debounceTimer !== -1) { clearTimeout(debounceTimer); debounceTimer = -1; }
		};
		const markDirty = () => { state.dirty = true; state.cached = false; };
		// R25-5：定位成功前观察 body（必须能找到晚到的目标）；成功后缩圈到目标所在 body 顶层子树。
		const syncObservation = () => {
			if (observer === null) return;
			const targetMode = state.located !== null && state.located.elements.length > 0 && state.watchRoot !== null;
			const nextMode = targetMode ? 'target' : 'body';
			const nextRoot = targetMode ? state.watchRoot
				: (typeof document !== 'undefined' && document !== null ? document.body : null);
			if (nextRoot === null) return;
			if (observedRoot === nextRoot && observedMode === nextMode) return;
			try { observer.disconnect(); } catch (error) { /* ignore */ }
			try {
				observer.observe(nextRoot, { childList: true, subtree: true, attributes: true,
					attributeFilter: PLUGIN_MANAGER_SLOT_OBSERVE_ATTRS });
				// item 控制卡片：弹层 / 菜单是 body 级 portal，只额外看 body 直接子节点的增删。
				if (targetMode && state.slot === ITEM_CONTROL_SLOT && typeof document !== 'undefined' && document !== null &&
					document.body && document.body !== nextRoot) {
					observer.observe(document.body, { childList: true });
				}
				observedRoot = nextRoot;
				observedMode = nextMode;
			} catch (error) { /* 观察器失败：有界重试 / 轮询仍会收敛 */ }
		};
		const syncResizeObservation = () => {
			if (typeof ResizeObserver !== 'function') return;
			const elements = state.located !== null ? state.located.elements : [];
			let same = elements.length === resizeObserved.length;
			if (same) {
				for (let i = 0; i < elements.length; i++) {
					if (elements[i] !== resizeObserved[i]) { same = false; break; }
				}
			}
			if (same) return;
			if (resizeObserver === null) {
				try {
					resizeObserver = new ResizeObserver(() => { markDirty(); scheduleFlush(); });
				} catch (error) { resizeObserver = null; return; }
			}
			try { resizeObserver.disconnect(); } catch (error) { /* ignore */ }
			for (let i = 0; i < elements.length; i++) {
				try { resizeObserver.observe(elements[i]); } catch (error) { /* detached */ }
			}
			resizeObserved = elements.slice();
		};
		const armRetry = () => {
			if (retryTimer !== -1 || state.ready || retryLeft <= 0) return;
			retryLeft -= 1;
			retryTimer = setTimeout(step, PLUGIN_MANAGER_SLOT_RETRY_MS);
		};
		const refresh = () => {
			const located = state.located;
			let cacheValid = state.cached === true && state.dirty !== true && observer !== null;
			if (cacheValid && located !== null) {
				for (let i = 0; i < located.elements.length; i++) {
					const element = located.elements[i];
					if (element === null || element === undefined || element.isConnected === false) { cacheValid = false; break; }
				}
				if (cacheValid && state.watchRoot !== null && state.watchRoot.isConnected === false) cacheValid = false;
			}
			if (cacheValid) return false;
			const wasReady = state.ready;
			state.dirty = true;
			const changed = scanPluginManagerSlot(state);
			state.cached = true;
			syncObservation();
			syncResizeObservation();
			if (state.ready) {
				stopRetry();
			} else {
				if (wasReady) retryLeft = PLUGIN_MANAGER_SLOT_RETRY_BUDGET;
				armRetry();
			}
			return changed;
		};
		state.refresh = refresh;
		const scheduleFlush = () => {
			if (rafId !== -1 || debounceTimer !== -1) return;
			if (typeof requestAnimationFrame === 'function') {
				try {
					rafId = requestAnimationFrame(() => { rafId = -1; if (refresh()) notify(); });
					return;
				} catch (error) { rafId = -1; }
			}
			debounceTimer = setTimeout(() => {
				debounceTimer = -1;
				if (refresh()) notify();
			}, PLUGIN_MANAGER_SLOT_OBSERVER_DEBOUNCE_MS);
		};
		const step = () => {
			retryTimer = -1;
			if (state.ready) return;
			if (state.slot === ITEM_CONTROL_SLOT && !state.ready && !document.querySelector('[role="dialog"][aria-modal="true"]') && activePanelId(ctx) !== 'plugins' &&
				liveEntries(ctx, 'main').some(entry => entry.options?.key === 'plugins')) {
				selectMainPanel(ctx, 'plugins');
			}
			markDirty();
			if (refresh()) notify();
		};
		const ledgerOffs = [];
		const onLedgerChange = (resetTabDom) => {
			if (resetTabDom === true) {
				// 注册表变化会让旧页签按钮 / 面板被卸载或换新；清掉页签点击闩锁，重注册后可再次激活。
				const clickedTabs = Array.from(state.clicked).filter((key) => typeof key === 'string' && key.indexOf('tab:') === 0);
				for (let i = 0; i < clickedTabs.length; i++) state.clicked.delete(clickedTabs[i]);
				state.tabClickedButton = null;
				state.tabPanelTarget = '';
				state.tabPanelId = '';
				state.tabPanelElement = null;
			}
			// 仅语言变化不重挂页签 / 子页面板，保留已验证的精确保留记录；刷新仍走同一个 ledger。
			markDirty();
			notify();
			if (state.tabsOnly !== true) scheduleFlush();
		};
		if (state.requestValid === true && pluginManagerTabLedgerSlot(state.slot, state.target, state.probe === true)) {
			try {
				if (ctx.slots && typeof ctx.slots.subscribe === 'function') {
					ledgerOffs.push(ctx.slots.subscribe(PLUGIN_MANAGER_TAB_SLOT, () => { onLedgerChange(true); }));
				}
			} catch (error) { /* 订阅不可用：快照读取仍按 version 校验 */ }
			try {
				if (ctx.locale && typeof ctx.locale.subscribe === 'function') {
					ledgerOffs.push(ctx.locale.subscribe(() => { onLedgerChange(false); }));
				}
			} catch (error) { /* 订阅不可用：快照读取仍按 locale revision 校验 */ }
		}
		try {
			if (state.tabsOnly !== true && typeof MutationObserver === 'function' && typeof document !== 'undefined' && document !== null && document.body) {
				observer = new MutationObserver(() => { markDirty(); scheduleFlush(); });
			}
		} catch (error) { observer = null; }
		const onViewportChange = () => { markDirty(); scheduleFlush(); };
		if (state.tabsOnly !== true && typeof window !== 'undefined' && window !== null && typeof window.addEventListener === 'function') {
			try { window.addEventListener('resize', onViewportChange); } catch (error) { /* ignore */ }
		}
		if (refresh()) notify();
		return () => {
			stopRetry();
			cancelScheduled();
			for (let i = 0; i < ledgerOffs.length; i++) {
				try { ledgerOffs[i](); } catch (error) { /* already detached */ }
			}
			if (observer !== null) { try { observer.disconnect(); } catch (error) { /* already disconnected */ } }
			if (resizeObserver !== null) { try { resizeObserver.disconnect(); } catch (error) { /* ignore */ } }
			if (typeof window !== 'undefined' && window !== null && typeof window.removeEventListener === 'function') {
				try { window.removeEventListener('resize', onViewportChange); } catch (error) { /* ignore */ }
			}
			clearPluginManagerSlotTags(state);
			state.refresh = null;
			state.located = null;
			state.watchRoot = null;
			state.cached = false;
			if (globalThis[SURFACE_GLOBAL] === bridge) delete globalThis[SURFACE_GLOBAL];
			if (root !== null) root.removeAttribute(MODE_ATTR);
			if (cssTag !== null && cssTag.parentNode) cssTag.parentNode.removeChild(cssTag);
			state.clicked.clear();
			state.ready = false;
			state.height = 0;
			state.error = '';
		};
	}, PKG + ': native plugin manager slot mode');
}

function applyHeroOptionsMode(ctx) {
	activeMode = MODE_HERO_OPTIONS;
	const sessionId = readSessionId();
	const state = {
		sessionId,
		opened: false,
		error: sessionId.length > 0 ? '' : 'hero-options-missing-session'
	};
	const bridge = {
		mode: MODE_HERO_OPTIONS,
		sessionId,
		snapshot() { return heroOptionsSnapshot(state); }
	};

	ctx.effect(() => {
		const root = typeof document !== 'undefined' && document !== null ? document.documentElement : null;
		if (root !== null) root.setAttribute(MODE_ATTR, MODE_HERO_OPTIONS);
		globalThis[SURFACE_GLOBAL] = bridge;

		let cssTag = null;
		if (typeof document !== 'undefined' && document !== null && document.head) {
			cssTag = document.createElement('style');
			cssTag.dataset.plugin = PKG;
			cssTag.dataset.pluginCss = CSS_TAG + '/hero-options';
			cssTag.textContent = HERO_OPTIONS_CSS;
			document.head.appendChild(cssTag);
		}

		let bindTimer = -1;
		let observer = null;
		let lastStatus = '';
		const deadline = Date.now() + BIND_TIMEOUT_MS;

		const publish = () => {
			const scan = scanHeroOptions(state.sessionId);
			const status = scan.status + ':' + (scan.children > 0 ? 'shown' : 'blank');
			if (status === lastStatus) return;
			lastStatus = status;
			notify();
		};

		const stopBind = () => {
			if (bindTimer !== -1) { clearTimeout(bindTimer); bindTimer = -1; }
		};

		const bind = () => {
			bindTimer = -1;
			if (state.sessionId.length === 0) return;
			if (!state.opened) {
				state.opened = openSessionOnce(state.sessionId) === true;
				if (state.opened && state.error === 'hero-options-session-not-ready') state.error = '';
			}
			const scan = scanHeroOptions(state.sessionId);
			publish();
			if (scan.status === 'ready') return;
			if (Date.now() >= deadline) {
				if (!state.opened && state.error === '') {
					state.error = 'hero-options-session-not-ready';
					notify();
				}
				return;
			}
			bindTimer = setTimeout(bind, OVERLAY_TICK_MS);
		};

		try {
			if (typeof MutationObserver === 'function'
				&& typeof document !== 'undefined' && document !== null && document.body) {
				// hero 仍在 Web 正文里：子层变化（插件热启）与 marker 写入都要重新对账；
				// 观察保留到模式卸载，空态因此能在后续热启时自行恢复。
				observer = new MutationObserver(() => { publish(); });
				observer.observe(document.body, {
					childList: true,
					subtree: true,
					attributes: true,
					attributeFilter: [HERO_OPTIONS_ATTR]
				});
			}
		} catch (error) { /* 没有观察器：退回有界轮询 */ }

		bind();

		return () => {
			stopBind();
			if (observer !== null) {
				try { observer.disconnect(); } catch (error) { /* 已断开 */ }
				observer = null;
			}
			if (globalThis[SURFACE_GLOBAL] === bridge) delete globalThis[SURFACE_GLOBAL];
			if (root !== null) root.removeAttribute(MODE_ATTR);
			if (cssTag !== null && cssTag.parentNode) cssTag.parentNode.removeChild(cssTag);
			state.sessionId = '';
			state.opened = false;
			state.error = '';
		};
	}, PKG + ': native hero options entry');
}

/**
 * 载体十二：浏览器伴随 composer dock。沿用 hero-options 的“透明宿主 + 只放行真实
 * 原版容器”纪律，只显示唯一 `data-dshm-native-composer-dock=<sessionId>` 标记里的
 * 真实 composer 控件（内联编辑器 / 插件按钮等），不重画、不改草稿或正文。
 *
 * 额外顺手做同会话右坞热交接：原插件控件新开的右坞页签容器由本页打上
 * `data-dshm-native-session-panel-dock`（复用 session-panel 既有的 node/key/tag
 * 判定），再由本模式 CSS 露出；卸载时只摘本页戴的 tag。
 */
const MODE_COMPOSER_DOCK = 'composer-dock';
const COMPOSER_DOCK_ATTR = 'data-dshm-native-composer-dock';
const COMPOSER_DOCK_SCOPE =
	'html[data-dshm-native-plugin-surface="' + MODE_COMPOSER_DOCK + '"]';

// 直接复用 hero-options 的整套透明宿主 / portal 放行规则：先把 marker 换成新属性，
// 再把 mode 换成 composer-dock（marker 里的 `hero-options` 子串已先替换掉），末尾
// 补上“热交接右坞容器”的露出规则 —— 只在本页打过 tag 时生效。
const COMPOSER_DOCK_CSS = HERO_OPTIONS_CSS
	.split(HERO_OPTIONS_ATTR).join(COMPOSER_DOCK_ATTR)
	.split(MODE_HERO_OPTIONS).join(MODE_COMPOSER_DOCK)
	+ [
		COMPOSER_DOCK_SCOPE + ' [' + SESSION_PANEL_DOCK_ATTR + ']{position:fixed!important;inset:0!important;z-index:90!important;width:100vw!important;max-width:100vw!important;height:100%!important;max-height:100%!important;margin:0!important;transform:none!important;visibility:visible!important;overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;background:var(--dsw-alias-bg-base,#f5f6f8);color:var(--dsw-alias-label-primary,#1f2328);box-sizing:border-box}',
		COMPOSER_DOCK_SCOPE + ' [' + SESSION_PANEL_DOCK_ATTR + ']>*{min-width:0}'
	].join('');

/** 原版 conversation.input.overlay：保留 React 入口，壳层只显示精确会话的浮层和其 portals。 */
const MODE_INPUT_OVERLAY = 'input-overlay';
const INPUT_OVERLAY_ATTR = 'data-dshm-native-input-overlay';
const INPUT_OVERLAY_GLOBAL = '__DSHM_NATIVE_PLUGIN_INPUT_OVERLAY__';
const INPUT_OVERLAY_CLIENT_GLOBAL = '__DSHM_NATIVE_PLUGIN_INPUT_OVERLAY_CLIENT__';
const INPUT_OVERLAY_ANCHOR_GLOBAL = '__DSHM_NATIVE_PLUGIN_INPUT_OVERLAY_ANCHOR__';
/** 右槽（conversation.input.right）容器；属性值就是会话 id，与浮层卡片同源。 */
const INPUT_RIGHT_ATTR = 'data-dshm-native-input-right';
const INPUT_RIGHT_CONTENT_ATTR = 'data-dshm-native-input-right-content';
/** 左槽（conversation.input.left）容器；口径与右槽完全一致，只是贴左边。 */
const INPUT_LEFT_ATTR = 'data-dshm-native-input-left';
const INPUT_LEFT_CONTENT_ATTR = 'data-dshm-native-input-left-content';
/** 右槽内联编辑器被“窗口失焦”误伤后要回焦点的重试间隔，以及坚持多久（覆盖宿主焦点交接与键盘弹出）。 */
const INPUT_RIGHT_FOCUS_RETRY_MS = 50;
const INPUT_RIGHT_FOCUS_RETRY_WINDOW_MS = 4000;
/** 只有点右槽之后这么短时间内的失焦才算宿主焦点交接造成的，超过就当成用户真的离开了。 */
const INPUT_RIGHT_BEND_WINDOW_MS = 300;
/** 原生写入的右槽预留矩形（与浮层锚点同一 viewport CSS px 坐标系）。 */
const INPUT_OVERLAY_ANCHOR_GLOBAL_RIGHT = '__DSHM_NATIVE_PLUGIN_INPUT_RIGHT_ANCHOR__';
/** 左槽预留矩形，坐标系与右槽相同。 */
const INPUT_OVERLAY_ANCHOR_GLOBAL_LEFT = '__DSHM_NATIVE_PLUGIN_INPUT_LEFT_ANCHOR__';
const INPUT_OVERLAY_SCOPE = 'html[data-dshm-native-plugin-surface="' + MODE_INPUT_OVERLAY + '"]';

/** 属性选择器值逐字符十六进制转义；不依赖 CSS.escape 可用性，也不把原始会话 id 拼进选择器。 */
function inputOverlayCssValue(sessionId) {
	let out = '';
	for (let i = 0; i < sessionId.length; i += 1) {
		const codePoint = sessionId.codePointAt(i);
		out += '\\' + codePoint.toString(16) + ' ';
		if (codePoint > 0xffff) i += 1;
	}
	return out;
}

function inputOverlaySessionAttrSelector(attr, sessionId) {
	return '[' + attr + '="' + inputOverlayCssValue(sessionId) + '"]';
}

/** 只露出当前会话的左右槽；同页残留的其它会话槽显式隐藏且不可命中。 */
function inputOverlayCss(sessionId) {
	const hasSession = typeof sessionId === 'string' && sessionId.length > 0;
	const rightAttr = inputOverlaySessionAttrSelector(INPUT_RIGHT_ATTR, sessionId);
	const rightContentAttr = inputOverlaySessionAttrSelector(INPUT_RIGHT_CONTENT_ATTR, sessionId);
	const leftAttr = inputOverlaySessionAttrSelector(INPUT_LEFT_ATTR, sessionId);
	const leftContentAttr = inputOverlaySessionAttrSelector(INPUT_LEFT_CONTENT_ATTR, sessionId);
	const rightSlot = INPUT_OVERLAY_SCOPE + ' ' + rightAttr;
	const rightContent = INPUT_OVERLAY_SCOPE + ' ' + rightContentAttr;
	const leftSlot = INPUT_OVERLAY_SCOPE + ' ' + leftAttr;
	const leftContent = INPUT_OVERLAY_SCOPE + ' ' + leftContentAttr;
	const rightAny = INPUT_OVERLAY_SCOPE + ' [' + INPUT_RIGHT_ATTR + ']';
	const rightContentAny = INPUT_OVERLAY_SCOPE + ' [' + INPUT_RIGHT_CONTENT_ATTR + ']';
	const leftAny = INPUT_OVERLAY_SCOPE + ' [' + INPUT_LEFT_ATTR + ']';
	const leftContentAny = INPUT_OVERLAY_SCOPE + ' [' + INPUT_LEFT_CONTENT_ATTR + ']';
	const hiddenSlots = hasSession
		? rightAny + ':not(' + rightAttr + '),' + rightAny + ':not(' + rightAttr + ') *,'
			+ rightContentAny + ':not(' + rightContentAttr + '),' + rightContentAny + ':not(' + rightContentAttr + ') *,'
			+ leftAny + ':not(' + leftAttr + '),' + leftAny + ':not(' + leftAttr + ') *,'
			+ leftContentAny + ':not(' + leftContentAttr + '),' + leftContentAny + ':not(' + leftContentAttr + ') *'
		: rightAny + ',' + rightAny + ' *,' + rightContentAny + ',' + rightContentAny + ' *,'
			+ leftAny + ',' + leftAny + ' *,' + leftContentAny + ',' + leftContentAny + ' *';
	const rules = [
		INPUT_OVERLAY_SCOPE + '{background:transparent!important}',
		INPUT_OVERLAY_SCOPE + ' body{visibility:hidden!important;background:transparent!important}',
		INPUT_OVERLAY_SCOPE + ' body > #root{visibility:hidden!important;opacity:0!important;pointer-events:none!important}',
		INPUT_OVERLAY_SCOPE + ' [' + INPUT_OVERLAY_ATTR + ']{visibility:visible!important;overflow:visible!important;z-index:90!important}',
		INPUT_OVERLAY_SCOPE + ' [' + INPUT_OVERLAY_ATTR + '][data-composer-card]{background:none!important;border:0!important;box-shadow:none!important;outline:0!important;filter:none!important;backdrop-filter:none!important;mask:none!important;-webkit-mask:none!important;box-sizing:border-box!important;pointer-events:none!important}',
		INPUT_OVERLAY_SCOPE + ' [' + INPUT_OVERLAY_ATTR + '][data-composer-card]::before,'
			+ INPUT_OVERLAY_SCOPE + ' [' + INPUT_OVERLAY_ATTR + '][data-composer-card]::after{content:none!important;display:none!important;visibility:hidden!important;background:none!important;box-shadow:none!important;border:0!important}',
		INPUT_OVERLAY_SCOPE + ' [data-dshm-native-input-overlay-portal]{visibility:visible!important;position:fixed!important;z-index:100!important;box-sizing:border-box!important;max-width:calc(100vw - 16px)!important;max-height:calc(100vh - 64px)!important;pointer-events:none!important}',
		INPUT_OVERLAY_SCOPE + ' [data-dshm-native-input-overlay][data-composer-card]{pointer-events:none!important}',
		INPUT_OVERLAY_SCOPE + ' [data-dshm-native-input-overlay-portal] button,'
			+ INPUT_OVERLAY_SCOPE + ' [data-dshm-native-input-overlay-portal] a,'
			+ INPUT_OVERLAY_SCOPE + ' [data-dshm-native-input-overlay-portal] input,'
			+ INPUT_OVERLAY_SCOPE + ' [data-dshm-native-input-overlay-portal] select,'
			+ INPUT_OVERLAY_SCOPE + ' [data-dshm-native-input-overlay-portal] textarea,'
			+ INPUT_OVERLAY_SCOPE + ' [data-dshm-native-input-overlay-portal] [role="button"],'
			+ INPUT_OVERLAY_SCOPE + ' [data-dshm-native-input-overlay-portal] [tabindex]:not([tabindex="-1"]),'
			+ INPUT_OVERLAY_SCOPE + ' [data-dshm-native-input-overlay] button,'
			+ INPUT_OVERLAY_SCOPE + ' [data-dshm-native-input-overlay] a,'
			+ INPUT_OVERLAY_SCOPE + ' [data-dshm-native-input-overlay] input,'
			+ INPUT_OVERLAY_SCOPE + ' [data-dshm-native-input-overlay] select,'
			+ INPUT_OVERLAY_SCOPE + ' [data-dshm-native-input-overlay] textarea,'
			+ INPUT_OVERLAY_SCOPE + ' [data-dshm-native-input-overlay] [role="button"],'
			+ INPUT_OVERLAY_SCOPE + ' [data-dshm-native-input-overlay] [tabindex]:not([tabindex="-1"]){pointer-events:auto!important}',
		// 非当前会话的旧左右槽：无论迟到投影还是残留节点都隐藏且不可命中。
		hiddenSlots + '{visibility:hidden!important;opacity:0!important;pointer-events:none!important}'
	];
	if (hasSession) {
		rules.push(
			// 右槽容器：与浮层卡片同一套露出纪律（容器不吃事件、真实控件吃事件）。
			// 隐藏态由 web 侧内联 !important 覆盖（行内优先），这里只保证“上屏即可见”。
			rightSlot + '{visibility:visible!important;box-sizing:border-box!important;pointer-events:none!important}',
			// 万一容器被塞进被隐藏的正文内容里，至少别把宿主装饰/透明度传染给真实控件。
			rightSlot + ',' + rightContent + '{opacity:1!important;filter:none!important;background:none!important;border:0!important;box-shadow:none!important}',
			rightSlot + ' button,'
				+ rightSlot + ' a,'
				+ rightSlot + ' input,'
				+ rightSlot + ' select,'
				+ rightSlot + ' textarea,'
				+ rightSlot + ' [role="button"],'
				+ rightSlot + ' [tabindex]:not([tabindex="-1"]){pointer-events:auto!important}',
			// 左槽容器：与右槽同一套露出纪律（容器不吃事件、真实控件吃事件）。
			leftSlot + '{visibility:visible!important;box-sizing:border-box!important;pointer-events:none!important}',
			leftSlot + ',' + leftContent + '{opacity:1!important;filter:none!important;background:none!important;border:0!important;box-shadow:none!important}',
			leftSlot + ' button,'
				+ leftSlot + ' a,'
				+ leftSlot + ' input,'
				+ leftSlot + ' select,'
				+ leftSlot + ' textarea,'
				+ leftSlot + ' [role="button"],'
				+ leftSlot + ' [tabindex]:not([tabindex="-1"]){pointer-events:auto!important}'
		);
	}
	return rules.join('');
}

function inputOverlaySnapshot(state) {
	// 同一份输入浮层快照顺带探测 composer / input / hero 槽是否真有第三方贡献；
	// 原生据此决定要不要再起 composer-seats 全页面，未注册时保持原生控件、零额外 WebView。
	// 独立 dock 高度同源实测：0..240（精确会话 + 可见第三方项才 >0；整卡 / bar 接管为 0）。
	const composerDockHeight = state.sessionId.length > 0
		? composerDockHeightProbe(state.sessionId) : 0;
	const composerSeatContribution = state.sessionId.length > 0
		? (composerSeatContributionProbe(state.sessionId) || composerDockHeight > 0) : false;
	// 同一份探测顺带报告 hero.frame 的第三方 HOC 注册：原生据此才决定是否再起一块
	// 全页 hero-frame 承载面。只有注册台账、没有 DOM 标记，所以必须在这里读。
	const heroFrameContribution = state.sessionId.length > 0
		? heroFrameContributionProbe() : false;
	const bridge = globalThis[INPUT_OVERLAY_CLIENT_GLOBAL];
	if (bridge !== null && typeof bridge === 'object' && bridge.sessionId === state.sessionId
		&& typeof bridge.snapshot === 'function') {
		try {
			const value = bridge.snapshot();
			if (value !== null && typeof value === 'object' && value.sessionId === state.sessionId) {
				return { ...value, composerSeatContribution, composerDockHeight, heroFrameContribution };
			}
		} catch (error) { /* snapshot polls retry against the live DOM */ }
	}
	return {
		sessionId: state.sessionId,
		ready: false,
		error: state.error.length > 0 ? state.error : 'input-overlay-missing',
		rootRect: state.anchor,
		controls: [],
		portals: [],
		right: { width: 0, height: 0, controls: [] },
		left: { width: 0, height: 0, controls: [] },
		composerSeatContribution,
		composerDockHeight,
		heroFrameContribution
	};
}

/**
 * 侧槽（右 / 左）预留矩形的校验。`null` 与非有限 / 负值 / 越界一律归为“不预留空间”，
 * 由 web 侧把容器切到隐藏态（fail closed：宁可少画，也不给错位留口子）。
 * @param value - 原生下发的 `{x,y,width?,height?}` 或 `null`。
 * @returns 规范化矩形，或 `null`。
 */
function inputSideAnchorValue(value) {
	if (value === null) return null;
	if (!isRecord(value) || !Number.isFinite(value.x) || !Number.isFinite(value.y)) return null;
	const width = value.width === undefined || value.width === null ? 0 : value.width;
	const height = value.height === undefined || value.height === null ? 0 : value.height;
	if (!Number.isFinite(width) || !Number.isFinite(height) || width < 0 || height < 0) return null;
	if (Math.abs(value.x) > 100000 || Math.abs(value.y) > 100000 || width > 100000 || height > 100000) return null;
	if (width === 0 || height === 0) return null;
	return { x: value.x, y: value.y, width, height };
}

/** 右槽预留矩形（保留旧名：调用点与门禁都按这个入口读）。 */
function inputRightAnchorValue(value) { return inputSideAnchorValue(value); }

function applyInputOverlayMode(ctx) {
	activeMode = MODE_INPUT_OVERLAY;
	const sessionId = readSessionId();
	let rightPressPoint = null;
	let clearRightRuntimeState = null;
	const state = {
		sessionId,
		opened: false,
		error: sessionId.length > 0 ? '' : 'input-overlay-missing-session',
		anchor: null,
		rightAnchor: null,
		leftAnchor: null
	};
	const bridge = {
		mode: MODE_INPUT_OVERLAY,
		sessionId,
		snapshot() { return inputOverlaySnapshot(state); },
		dismissIfOutside(x, y) {
			if (!Number.isFinite(x) || !Number.isFinite(y) || state.sessionId.length === 0) return false;
			const sameSession = readSessionId() === state.sessionId;
			if (!sameSession) {
				rightPressPoint = null;
				if (clearRightRuntimeState !== null) clearRightRuntimeState();
			}
			// 原生 Down 的异步检查到达时，按钮可能已被编辑器替换，旧命中区随之消失。
			// 同一次真实按下仍属槽内，沿用原生 requestInputOverlayDismiss 的坐标容差。
			if (sameSession && rightPressPoint !== null && Date.now() <= rightPressPoint.deadline
				&& Math.abs(rightPressPoint.x - x) <= 3 && Math.abs(rightPressPoint.y - y) <= 3) return false;
			const snapshot = inputOverlaySnapshot(state);
			if (snapshot.sessionId !== state.sessionId || !Array.isArray(snapshot.portals)
				|| !Array.isArray(snapshot.controls)) return false;
			// 两侧槽的控件都算“里面”：否则按插件按钮会先把浮层关掉再触发按钮，动作丢失。
			const rightControls = isRecord(snapshot.right) && Array.isArray(snapshot.right.controls)
				? snapshot.right.controls : [];
			const leftControls = isRecord(snapshot.left) && Array.isArray(snapshot.left.controls)
				? snapshot.left.controls : [];
			const regions = snapshot.portals.concat(snapshot.controls, rightControls, leftControls);
			for (let i = 0; i < regions.length; i++) {
				const rect = regions[i].rect;
				if (rect && x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height) return false;
			}
			if (typeof document === 'undefined' || document.body === null) return false;
			document.body.dispatchEvent(new Event('pointerdown', { bubbles: true, cancelable: true }));
			return true;
		},
		setInputState(value) {
			if (value === null || typeof value !== 'object' || value.sessionId !== sessionId
				|| typeof value.draft !== 'string' || typeof value.busy !== 'boolean'
				|| !Number.isSafeInteger(value.draftRev)) return false;
			globalThis.__DSHM_NATIVE_PLUGIN_INPUT_OVERLAY_STATE__ = {
				sessionId: value.sessionId, draft: value.draft, busy: value.busy, draftRev: value.draftRev
			};
			if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
				window.dispatchEvent(new Event('dshm-native-input-overlay-state'));
			}
			return true;
		},
		setAnchor(value) {
			if (!isRecord(value) || !Number.isFinite(value.x) || !Number.isFinite(value.y)
				|| !Number.isFinite(value.width) || !Number.isFinite(value.height)
				|| value.width <= 0 || value.height <= 0) return false;
			state.anchor = { x: value.x, y: value.y, width: value.width, height: value.height };
			globalThis[INPUT_OVERLAY_ANCHOR_GLOBAL] = state.anchor;
			const child = globalThis[INPUT_OVERLAY_CLIENT_GLOBAL];
			return child !== null && typeof child === 'object' && child.sessionId === sessionId
				&& typeof child.setAnchor === 'function' ? child.setAnchor(state.anchor) === true : true;
		},
		setInputRightAnchor(value) {
			// 契约：`null` / 非法输入 ⇒ 隐藏右槽；合法则发布给 web 侧并转发。
			const anchor = inputSideAnchorValue(value);
			state.rightAnchor = anchor;
			if (anchor === null) delete globalThis[INPUT_OVERLAY_ANCHOR_GLOBAL_RIGHT];
			else globalThis[INPUT_OVERLAY_ANCHOR_GLOBAL_RIGHT] = anchor;
			const child = globalThis[INPUT_OVERLAY_CLIENT_GLOBAL];
			const applied = child !== null && typeof child === 'object' && child.sessionId === sessionId
				&& typeof child.setRightAnchor === 'function' ? child.setRightAnchor(anchor) === true : true;
			return anchor !== null && applied;
		},
		setInputLeftAnchor(value) {
			// 左槽与右槽同一契约；两侧互不影响（各自只写自己的全局与容器）。
			const anchor = inputSideAnchorValue(value);
			state.leftAnchor = anchor;
			if (anchor === null) delete globalThis[INPUT_OVERLAY_ANCHOR_GLOBAL_LEFT];
			else globalThis[INPUT_OVERLAY_ANCHOR_GLOBAL_LEFT] = anchor;
			const child = globalThis[INPUT_OVERLAY_CLIENT_GLOBAL];
			const applied = child !== null && typeof child === 'object' && child.sessionId === sessionId
				&& typeof child.setLeftAnchor === 'function' ? child.setLeftAnchor(anchor) === true : true;
			return anchor !== null && applied;
		},
		captureInputOverlay() {
			const api = globalThis[INPUT_OVERLAY_GLOBAL];
			return api !== null && typeof api === 'object' && typeof api.captureInputOverlay === 'function'
				? api.captureInputOverlay() : '';
		},
		insertInputOverlayText(captureJson, text) {
			const api = globalThis[INPUT_OVERLAY_GLOBAL];
			return api !== null && typeof api === 'object' && typeof api.insertInputOverlayText === 'function'
				? api.insertInputOverlayText(captureJson, text) === true : false;
		},
		captureInputRightAction() {
			const api = globalThis[INPUT_OVERLAY_GLOBAL];
			return api !== null && typeof api === 'object' && typeof api.captureInputRightAction === 'function'
				? api.captureInputRightAction() : '';
		},
		submitInputRightAction(captureJson, text, payloadJson) {
			const api = globalThis[INPUT_OVERLAY_GLOBAL];
			return api !== null && typeof api === 'object' && typeof api.submitInputRightAction === 'function'
				? api.submitInputRightAction(captureJson, text, payloadJson) === true : false;
		}
	};

	ctx.effect(() => {
		const root = typeof document !== 'undefined' && document !== null ? document.documentElement : null;
		if (root !== null) root.setAttribute(MODE_ATTR, MODE_INPUT_OVERLAY);
		globalThis[SURFACE_GLOBAL] = bridge;
		let cssTag = null;
		if (typeof document !== 'undefined' && document !== null && document.head) {
			cssTag = document.createElement('style');
			cssTag.dataset.plugin = PKG;
			cssTag.dataset.pluginCss = CSS_TAG + '/input-overlay';
			cssTag.textContent = inputOverlayCss(sessionId);
			document.head.appendChild(cssTag);
		}

		// 右槽里的内联编辑器（原版插件的铅笔 → 输入框）只靠 focus 活着：它一失焦就把内容提交回去。
		// ArkWeb 拿到平台焦点时会把 DOM 焦点退回 body，而 ArkUI 恰好是在**点击之后**才把焦点交给
		// ArkWeb，于是“点铅笔 → 输入框上屏 → 立刻被判成点了别处”必然发生。
		// 只有“刚点过右槽、紧接着这一下失焦”才算宿主造成的假失焦：拦下它、并把焦点还给原控件。
		// 点页面别处、点原生输入框都是用户真的要离开，照旧让插件提交。
		let rightFocusTarget = null;
		let rightFocusItem = null;
		let rightFocusTimer = -1;
		let rightFocusDeadline = 0;
		let rightFocusSequence = 0;
		let rightWindowBlurred = false;
		let rightPointerAt = 0;
		let rightPointerTarget = null;
		let rightPointerItem = null;
		// 点击聚焦保护（与 hasFocus 初值、window blur 均无关）：ArkWeb 先发 pointerdown，点击后右槽同项
		// 新挂载可编辑节点刚 focusin 就收到 relatedTarget 为空/body 的伪 blur/focusout。
		// 只在 pointerdown 后 300ms 内、同右槽同 item、点击前非可编辑、点击后新可编辑节点上拦截并复用旧恢复。
		let rightPressAt = 0;
		let rightPressEditable = false;
		let rightPressActive = null;
		let rightGuardTarget = null;
		let rightGuardItem = null;
		let rightGuardDeadline = 0;
		let rightGuardRestoreArmed = false;
		let rightGuardForceRefocus = false;
		const stopRightFocusTimer = () => {
			if (rightFocusTimer !== -1) { clearTimeout(rightFocusTimer); rightFocusTimer = -1; }
		};
		// 取消旧恢复：目标、所属项、在途定时器与代号一起作废，已排队的旧回调不得再夺焦。
		const clearRightFocusRestore = () => {
			rightFocusSequence += 1;
			stopRightFocusTimer();
			rightFocusTarget = null;
			rightFocusItem = null;
			rightFocusDeadline = 0;
			rightGuardRestoreArmed = false;
			rightGuardForceRefocus = false;
		};
		const clearRightPressGuard = () => {
			rightPressPoint = null;
			rightPressAt = 0;
			rightPressEditable = false;
			rightPressActive = null;
			rightGuardTarget = null;
			rightGuardItem = null;
			rightGuardDeadline = 0;
		};
		const clearRightPointer = () => {
			rightPointerAt = 0;
			rightPointerTarget = null;
			rightPointerItem = null;
		};
		const rightSessionCurrent = () => state.sessionId.length > 0 && readSessionId() === state.sessionId;
		const resetRightRuntimeSession = () => {
			clearRightPressGuard();
			clearRightFocusRestore();
			clearRightPointer();
			rightWindowBlurred = false;
		};
		clearRightRuntimeState = resetRightRuntimeSession;
		const rightSlotOf = (node) => {
			if (!rightSessionCurrent()) return null;
			if (node === null || typeof node !== 'object' || typeof node.closest !== 'function') return null;
			let root = null;
			try { root = node.closest('[' + INPUT_RIGHT_ATTR + ']'); } catch (error) { return null; }
			if (root === null || root === undefined || typeof root.getAttribute !== 'function') return null;
			try {
				return root.getAttribute(INPUT_RIGHT_ATTR) === state.sessionId ? root : null;
			} catch (error) { return null; }
		};
		// 明确属于另一会话的残留左右槽节点：其事件既不是当前槽操作，也不是真实外部点击。
		const staleInputSlot = (node) => {
			if (node === null || node === undefined || typeof node !== 'object' || typeof node.closest !== 'function') return false;
			let root = null;
			try { root = node.closest('[' + INPUT_RIGHT_ATTR + '],[' + INPUT_LEFT_ATTR + ']'); } catch (error) { return false; }
			if (root === null || root === undefined || typeof root.getAttribute !== 'function') return false;
			try {
				const right = root.getAttribute(INPUT_RIGHT_ATTR);
				if (typeof right === 'string' && right !== state.sessionId) return true;
				const left = root.getAttribute(INPUT_LEFT_ATTR);
				return typeof left === 'string' && left !== state.sessionId;
			} catch (error) { return false; }
		};
		// 真实 DOM 身份：点中的铅笔被内联编辑框替换后，仍按同一个 [data-slot-item] 认回所属项；
		// 同名铅笔（aria-label 相同）因此不会串项。
		const rightItemOf = (node) => {
			if (rightSlotOf(node) === null) return null;
			try {
				const item = node.closest('[data-slot-item]');
				if (item !== null && typeof item === 'object') return item;
			} catch (error) { return null; }
			// 兜底：没有逐项标记时，以右槽内容层/根下的一级包裹为项身份，绝不退化成全槽共用身份。
			const root = rightSlotOf(node);
			let cursor = node;
			while (cursor !== null && cursor !== undefined && cursor !== root) {
				const parent = cursor.parentElement;
				if (parent === null || parent === undefined || parent === root) return cursor;
				if (typeof parent.getAttribute === 'function'
					&& parent.getAttribute(INPUT_RIGHT_CONTENT_ATTR) !== null) return cursor;
				cursor = parent;
			}
			return null;
		};
		const rightNodeContains = (holder, node) => {
			if (holder === null || holder === undefined || node === null || node === undefined) return false;
			if (holder === node) return true;
			if (typeof holder.contains !== 'function') return false;
			try { return holder.contains(node) === true; } catch (error) { return false; }
		};
		const rightItemMatches = (node, item) => {
			if (node === null || typeof node !== 'object' || item === null || item === undefined) return false;
			if (rightNodeContains(item, node)) return true;
			return rightItemOf(node) === item;
		};
		const rightIsRestingFocus = (node) => {
			if (node === null || node === undefined) return true;
			if (typeof document !== 'undefined' && document !== null) {
				if (node === document.body || node === document.documentElement) return true;
			}
			return false;
		};
		const rightDocumentFocused = () => {
			try {
				if (typeof document === 'undefined' || document === null) return false;
				if (typeof document.hasFocus !== 'function') return true;
				return document.hasFocus() === true;
			} catch (error) { return false; }
		};
		const rightIsEditable = (node) => {
			if (node === null || node === undefined || typeof node !== 'object') return false;
			if (node.nodeType !== undefined && node.nodeType !== 1) return false;
			if (node.isConnected === false) return false;
			const tag = typeof node.tagName === 'string' ? node.tagName.toUpperCase() : '';
			if (tag === 'INPUT') {
				if (node.disabled === true || node.readOnly === true) return false;
				const type = typeof node.type === 'string' && node.type.length > 0 ? node.type.toLowerCase() : 'text';
				return type !== 'hidden' && type !== 'button' && type !== 'submit' && type !== 'reset'
					&& type !== 'checkbox' && type !== 'radio' && type !== 'file' && type !== 'image'
					&& type !== 'range' && type !== 'color';
			}
			if (tag === 'TEXTAREA') return node.disabled !== true && node.readOnly !== true;
			if (node.isContentEditable === true) return true;
			let editable = null;
			try { editable = typeof node.getAttribute === 'function' ? node.getAttribute('contenteditable') : null; } catch (error) { editable = null; }
			return editable !== null && editable !== undefined && editable !== 'false';
		};
		const rightFocusSettled = () => {
			const active = typeof document !== 'undefined' && document !== null ? document.activeElement : null;
			if (active === null || active === undefined) return false;
			if (rightFocusTarget !== null && (active === rightFocusTarget || rightNodeContains(rightFocusTarget, active))) return true;
			return rightFocusItem !== null && rightItemMatches(active, rightFocusItem);
		};
		const armRightFocusRestore = (target, item, delay) => {
			if (!rightSessionCurrent() || rightSlotOf(target) === null) { resetRightRuntimeSession(); return; }
			rightFocusSequence += 1;
			stopRightFocusTimer();
			rightFocusTarget = target;
			rightFocusItem = item;
			rightFocusDeadline = Date.now() + INPUT_RIGHT_FOCUS_RETRY_WINDOW_MS;
			rightGuardRestoreArmed = false;
			rightGuardForceRefocus = false;
			const sequence = rightFocusSequence;
			rightFocusTimer = setTimeout(() => restoreRightFocus(sequence), delay);
		};
		// 宿主侧的焦点交接会来回好几次（点击 → 平台焦点 → 键盘），所以按“直到焦点真的回来”重试，
		// 而不是试一两次就放弃：编辑框已经上屏却没人持有焦点，是唯一不可接受的状态。
		// 重试只属于发起它的那个真实目标/所属项：切到别的控件、目标 detach 或销毁都必须立刻停手。
		const restoreRightFocus = (sequence) => {
			if (sequence !== rightFocusSequence) return;
			if (!rightSessionCurrent()) { resetRightRuntimeSession(); return; }
			rightFocusTimer = -1;
			const target = rightFocusTarget;
			if (target === null) return;
			if (target.isConnected !== true) { clearRightFocusRestore(); return; }
			if (rightSlotOf(target) === null) { clearRightFocusRestore(); return; }
			const forceRefocus = rightGuardForceRefocus;
			rightGuardForceRefocus = false;
			// 点击聚焦保护拦下的伪失焦：即使 DOM 仍把原编辑器当 activeElement，也要把焦点真正还给它一次。
			if (rightFocusSettled() && !forceRefocus) { clearRightFocusRestore(); return; }
			const active = typeof document !== 'undefined' && document !== null ? document.activeElement : null;
			// 另一个真实控件已经拿到焦点（用户点别处/切换焦点，或原组件内部重挂了新焦点）：不再抢回来。
			// 唯一例外：点击聚焦保护强制还焦时，DOM 仍把原编辑器当 activeElement 也要真正 focus 一次。
			if (!rightIsRestingFocus(active) && !(forceRefocus && (active === target || rightNodeContains(target, active)))) { clearRightFocusRestore(); return; }
			if (Date.now() > rightFocusDeadline) { clearRightFocusRestore(); return; }
			if (!rightSessionCurrent() || rightSlotOf(target) === null) { resetRightRuntimeSession(); return; }
			try {
				target.focus({ preventScroll: true });
			} catch (error) { /* 焦点回不去也不致命：内容仍停在上一次提交前的样子 */ }
			if (sequence !== rightFocusSequence || rightFocusTarget !== target) return;
			if (target.isConnected !== true || rightFocusSettled()) { clearRightFocusRestore(); return; }
			const after = typeof document !== 'undefined' && document !== null ? document.activeElement : null;
			if (!rightIsRestingFocus(after)) { clearRightFocusRestore(); return; }
			if (!rightSessionCurrent()) { resetRightRuntimeSession(); return; }
			if (Date.now() > rightFocusDeadline) { clearRightFocusRestore(); return; }
			rightFocusTimer = setTimeout(() => restoreRightFocus(sequence), INPUT_RIGHT_FOCUS_RETRY_MS);
		};
		const sameRightPointTarget = (node) => {
			if (node === null || typeof node !== 'object') return false;
			if (node === rightPointerTarget || rightNodeContains(rightPointerTarget, node)) return true;
			const item = rightItemOf(node);
			return item !== null && rightPointerItem !== null && item === rightPointerItem;
		};
		const noteRightPointer = (event) => {
			if (!rightSessionCurrent()) { resetRightRuntimeSession(); return; }
			const node = event !== null && typeof event === 'object' ? event.target : null;
			const target = node && node.nodeType === 3 ? node.parentElement : node;
			if (staleInputSlot(target)) return;
			// 任何新的 pointerdown 都取消旧目标的重试；点左键之外/键外控件也不许旧编辑框再夺焦。
			clearRightPressGuard();
			clearRightFocusRestore();
			if (rightSlotOf(target) === null) { clearRightPointer(); return; }
			rightPointerAt = Date.now();
			rightPointerTarget = target;
			rightPointerItem = rightItemOf(target);
			rightPressAt = rightPointerAt;
			rightPressEditable = rightIsEditable(target);
			rightPressActive = typeof document !== 'undefined' && document !== null ? document.activeElement : null;
			if (event.isTrusted === true && rightPointerItem !== null && !rightPressEditable
				&& Number.isFinite(event.clientX) && Number.isFinite(event.clientY)) {
				rightPressPoint = { x: event.clientX, y: event.clientY, deadline: rightPressAt + INPUT_RIGHT_BEND_WINDOW_MS };
			}
		};
		const suppressRightPressFocusLoss = (event) => {
			if (!rightSessionCurrent()) { resetRightRuntimeSession(); return false; }
			if (rightGuardTarget === null) return false;
			const now = Date.now();
			const release = () => {
				const armed = rightGuardRestoreArmed;
				clearRightPressGuard();
				if (armed) clearRightFocusRestore();
				return false;
			};
			if (now > rightGuardDeadline || rightGuardTarget.isConnected !== true) return release();
			if (rightSlotOf(rightGuardTarget) === null) { resetRightRuntimeSession(); return false; }
			const target = event !== null && typeof event === 'object' ? event.target : null;
			if (target === null || target === undefined || rightSlotOf(target) === null) return false;
			if (target !== rightGuardTarget && !rightNodeContains(rightGuardTarget, target)) return false;
			const related = event !== null && typeof event === 'object' ? event.relatedTarget : null;
			// 真实换控件：relatedTarget 指向别的控件时绝不拦、也不恢复，把提交语义完整留给插件。
			if (related !== null && related !== undefined && related !== target && !rightIsRestingFocus(related)) return release();
			if (!rightIsEditable(rightGuardTarget) || rightItemOf(rightGuardTarget) !== rightGuardItem) return release();
			const active = document.activeElement;
			if (!rightIsRestingFocus(active) && !rightNodeContains(rightGuardTarget, active)) return release();
			if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation();
			armRightFocusRestore(rightGuardTarget, rightGuardItem, 0);
			rightGuardRestoreArmed = true;
			rightGuardForceRefocus = true;
			return true;
		};
		const keepRightFocus = (event) => {
			if (suppressRightPressFocusLoss(event)) return;
			if (!rightWindowBlurred) return;
			// 真窗口失焦（document.hasFocus()===false）必须把失焦与提交完整留给插件；旧夹具无 hasFocus 时保持旧恢复。
			if (!rightDocumentFocused()) { rightWindowBlurred = false; return; }
			if (!rightIsRestingFocus(event.relatedTarget)) return;
			if (Date.now() - rightPointerAt > INPUT_RIGHT_BEND_WINDOW_MS) return;
			const target = event !== null && typeof event === 'object' ? event.target : null;
			if (rightSlotOf(target) === null) return;
			if (!sameRightPointTarget(target)) return;
			event.stopImmediatePropagation();
			const item = rightItemOf(target);
			armRightFocusRestore(target, item !== null ? item : rightPointerItem, 0);
		};
		const keepRightBlur = (event) => {
			suppressRightPressFocusLoss(event);
		};
		// window capture 比 React 根容器更早：伪 blur/focusout 在交给插件前就拦下。
		const keepRightEarlyFocusLoss = (event) => {
			if (!rightSessionCurrent()) { resetRightRuntimeSession(); return; }
			const target = event !== null && typeof event === 'object' ? event.target : null;
			if (target === null || target === undefined || target === window) return;
			suppressRightPressFocusLoss(event);
		};
		const noteRightFocusIn = (event) => {
			if (!rightSessionCurrent()) { resetRightRuntimeSession(); return; }
			if (rightGuardTarget !== null && rightSlotOf(rightGuardTarget) === null) clearRightPressGuard();
			if (rightFocusTarget !== null && rightSlotOf(rightFocusTarget) === null) clearRightFocusRestore();
			const target = event !== null && typeof event === 'object' ? event.target : null;
			if (staleInputSlot(target)) return;
			if (target !== null && target !== undefined) {
				const now = Date.now();
				// focusin 时即定位：pointerdown 可能是 SVG path，点击后 wrapper 被换，但真实 [data-slot-item] 同一个。
				if (rightGuardTarget === null && rightPressAt !== 0 && now - rightPressAt >= 0
					&& now - rightPressAt <= INPUT_RIGHT_BEND_WINDOW_MS && rightPressEditable !== true
					&& rightPointerItem !== null && rightItemOf(target) === rightPointerItem
					&& rightIsEditable(target)
					&& target !== rightPressActive && !rightNodeContains(rightPointerTarget, target)) {
					rightGuardTarget = target;
					rightGuardItem = rightPointerItem;
					rightGuardDeadline = rightPressAt + INPUT_RIGHT_BEND_WINDOW_MS;
				}
				if (rightGuardTarget !== null && target !== rightGuardTarget
					&& !rightNodeContains(rightGuardTarget, target) && !rightIsRestingFocus(target)) {
					clearRightPressGuard();
				}
			}
			if (rightFocusTarget === null && rightFocusItem === null && rightFocusTimer === -1) return;
			if (target === null || target === undefined) return;
			// 宿主交接可能把焦点退回 body；真正落到别的控件（或原组件内部重挂的新焦点）都让旧重试作废。
			if (rightIsRestingFocus(target)) return;
			clearRightFocusRestore();
		};
		const noteRightKey = (event) => {
			if (!rightSessionCurrent()) { resetRightRuntimeSession(); return; }
			if (event === null || typeof event !== 'object') return;
			const key = event.key;
			if (key !== 'Tab' && key !== 'Escape' && key !== 'Esc' && key !== 'Enter') return;
			if (staleInputSlot(event.target)) return;
			clearRightPressGuard();
			clearRightPointer();
			clearRightFocusRestore();
		};
		const noteRightWindowBlur = (event) => {
			if (!rightSessionCurrent()) { resetRightRuntimeSession(); return; }
			// capture=true 也会收到子节点冒上来的 blur：只有 target 是 window（旧夹具无 target）才算真窗口失焦。
			if (event !== null && typeof event === 'object' && event.target !== undefined && event.target !== null
				&& event.target !== window) return;
			rightWindowBlurred = true;
			const armed = rightGuardRestoreArmed;
			clearRightPressGuard();
			if (armed) clearRightFocusRestore();
		};
		const noteRightWindowFocus = (event) => {
			if (!rightSessionCurrent()) { resetRightRuntimeSession(); return; }
			if (event !== null && typeof event === 'object' && event.target !== undefined && event.target !== null
				&& event.target !== window) {
				// 捕获原始 focus，即使插件在 document 之前截断 focusin 也能锁定编辑节点。
				noteRightFocusIn(event);
				return;
			}
			rightWindowBlurred = false;
			if (rightFocusTarget === null) return;
			if (rightFocusTarget.isConnected !== true || rightSlotOf(rightFocusTarget) === null) { clearRightFocusRestore(); return; }
			const active = typeof document !== 'undefined' && document !== null ? document.activeElement : null;
			if (rightFocusSettled() || !rightIsRestingFocus(active)) { clearRightFocusRestore(); return; }
			rightFocusDeadline = Date.now() + INPUT_RIGHT_FOCUS_RETRY_WINDOW_MS;
			stopRightFocusTimer();
			const sequence = rightFocusSequence;
			rightFocusTimer = setTimeout(() => restoreRightFocus(sequence), 0);
		};
		document.addEventListener('pointerdown', noteRightPointer, true);
		document.addEventListener('focusout', keepRightFocus, true);
		document.addEventListener('blur', keepRightBlur, true);
		document.addEventListener('focusin', noteRightFocusIn, true);
		document.addEventListener('keydown', noteRightKey, true);
		window.addEventListener('pointerdown', noteRightPointer, true);
		window.addEventListener('keydown', noteRightKey, true);
		window.addEventListener('blur', keepRightEarlyFocusLoss, true);
		window.addEventListener('focusout', keepRightEarlyFocusLoss, true);
		window.addEventListener('blur', noteRightWindowBlur, true);
		window.addEventListener('focus', noteRightWindowFocus, true);

		let bindTimer = -1;
		let observer = null;
		const deadline = Date.now() + BIND_TIMEOUT_MS;
		const stopBind = () => { if (bindTimer !== -1) { clearTimeout(bindTimer); bindTimer = -1; } };
		const publish = () => notify();
		const bind = () => {
			bindTimer = -1;
			if (state.sessionId.length === 0) return;
			if (!state.opened) {
				state.opened = openSessionOnce(state.sessionId) === true;
				if (state.opened) state.error = '';
			}
			publish();
			if (inputOverlaySnapshot(state).ready || Date.now() >= deadline) {
				if (!inputOverlaySnapshot(state).ready && !state.opened && state.error.length === 0) {
					state.error = 'input-overlay-session-not-ready';
					publish();
				}
				return;
			}
			bindTimer = setTimeout(bind, OVERLAY_TICK_MS);
		};
		try {
			if (typeof MutationObserver === 'function' && document !== null && document.body) {
				observer = new MutationObserver(publish);
				observer.observe(document.body, { childList: true, subtree: true, attributes: true,
					attributeFilter: [INPUT_OVERLAY_ATTR, 'aria-hidden', 'role'] });
			}
		} catch (error) { /* snapshot polling remains available */ }
		bind();
		return () => {
			stopBind();
			document.removeEventListener('pointerdown', noteRightPointer, true);
			document.removeEventListener('focusout', keepRightFocus, true);
			document.removeEventListener('blur', keepRightBlur, true);
			document.removeEventListener('focusin', noteRightFocusIn, true);
			document.removeEventListener('keydown', noteRightKey, true);
			window.removeEventListener('pointerdown', noteRightPointer, true);
			window.removeEventListener('keydown', noteRightKey, true);
			window.removeEventListener('blur', keepRightEarlyFocusLoss, true);
			window.removeEventListener('focusout', keepRightEarlyFocusLoss, true);
			window.removeEventListener('blur', noteRightWindowBlur, true);
			window.removeEventListener('focus', noteRightWindowFocus, true);
			clearRightPressGuard();
			clearRightFocusRestore();
			clearRightPointer();
			rightWindowBlurred = false;
			if (clearRightRuntimeState === resetRightRuntimeSession) clearRightRuntimeState = null;
			if (observer !== null) { try { observer.disconnect(); } catch (error) { /* already disconnected */ } }
			if (globalThis[SURFACE_GLOBAL] === bridge) delete globalThis[SURFACE_GLOBAL];
			if (globalThis[INPUT_OVERLAY_ANCHOR_GLOBAL] === state.anchor) delete globalThis[INPUT_OVERLAY_ANCHOR_GLOBAL];
			if (globalThis[INPUT_OVERLAY_ANCHOR_GLOBAL_RIGHT] === state.rightAnchor) {
				delete globalThis[INPUT_OVERLAY_ANCHOR_GLOBAL_RIGHT];
			}
			if (globalThis[INPUT_OVERLAY_ANCHOR_GLOBAL_LEFT] === state.leftAnchor) {
				delete globalThis[INPUT_OVERLAY_ANCHOR_GLOBAL_LEFT];
			}
			if (root !== null) root.removeAttribute(MODE_ATTR);
			if (cssTag !== null && cssTag.parentNode) cssTag.parentNode.removeChild(cssTag);
			state.sessionId = '';
			state.opened = false;
			state.error = '';
			state.anchor = null;
			state.rightAnchor = null;
			state.leftAnchor = null;
		};
	}, PKG + ': native input overlay entry');
}

/**
 * 扫描唯一真实 composer dock 标记：marker 全页唯一、属性值逐字等于注入会话、
 * 容器内至少一项真正内容（复用 heroOptionsUsableContent），三者同时成立才 ready。
 * 缺 / 多 / 错 / 空分别给出原因；每次现读真实 DOM，因此后续出现即可自行恢复。
 * @param sessionId - 原生注入的目标会话。
 * @returns `{status, children, error}`；`status` 仅用于内部对账。
 */
function scanComposerDock(sessionId) {
	if (typeof sessionId !== 'string' || sessionId.length === 0) {
		return { status: 'missing-session', children: 0, error: 'composer-dock-missing-session' };
	}
	if (typeof document === 'undefined' || document === null) {
		return { status: 'missing', children: 0, error: 'composer-dock-missing' };
	}
	let list = [];
	try {
		list = document.querySelectorAll('[' + COMPOSER_DOCK_ATTR + ']');
	} catch (error) {
		return { status: 'missing', children: 0, error: 'composer-dock-missing' };
	}
	if (list.length === 0) return { status: 'missing', children: 0, error: 'composer-dock-missing' };
	if (list.length > 1) return { status: 'ambiguous', children: 0, error: 'composer-dock-ambiguous' };
	const marker = list[0];
	if (readHeroOptionsAttr(marker, COMPOSER_DOCK_ATTR) !== sessionId) {
		return { status: 'mismatch', children: 0, error: 'composer-dock-target-mismatch' };
	}
	const usable = heroOptionsUsableContent(marker);
	if (usable <= 0) return { status: 'empty', children: 0, error: 'composer-dock-empty' };
	return { status: 'ready', children: usable, error: '' };
}

/**
 * 记录原版输入区首次就绪时的右坞页签，随后展示插件在同一会话打开的页签。
 * @param state - 本次效果作用域内的 composer dock 状态。
 */
function handoffComposerDock(state, status) {
	const scoped = status === 'ready' || status === 'empty';
	const dock = scoped ? sessionPanelDockNode(state.sessionId) : null;
	const key = sessionPanelDockKey(dock);
	if (status === 'ready' && state.startDockKey === null) {
		state.startDockKey = key;
	}
	const next = dock !== null && key.length > 0 && state.startDockKey !== null
		&& key !== state.startDockKey ? dock : null;
	if (state.dockNode !== null && state.dockNode !== next) {
		try {
			if (state.dockNode.getAttribute(SESSION_PANEL_DOCK_ATTR) !== null) {
				state.dockNode.removeAttribute(SESSION_PANEL_DOCK_ATTR);
			}
		} catch (error) { /* 节点已随重挂移除 */ }
	}
	state.dockNode = next !== null && tagSessionPanelDock(next, key) ? next : null;
	return state.dockNode !== null;
}

/** 伴生快照：`{sessionId, ready, error}`，每次现读真实 DOM 并同步右坞热交接。 */
function composerDockSnapshot(state) {
	const scan = scanComposerDock(state.sessionId);
	const dockReady = handoffComposerDock(state, scan.status);
	const ready = scan.status === 'ready' || dockReady;
	return {
		sessionId: state.sessionId,
		ready,
		error: ready ? '' : (state.error.length > 0 ? state.error : scan.error)
	};
}

/**
 * composer dock companion：同一块按需 WebView 只显示注入会话里唯一真实的
 * composer dock 容器；不点任何控件、不输入文本、不改草稿与正文。
 *
 * 顺序沿用 hero-options：先按注入会话 `openSessionOnce` 一次（有界重试，成功即停），
 * 再等唯一 marker 出现并带真实内容；就绪后停止打开重试，观察器保留到卸载，
 * 因此 empty / missing 的页面在插件热启或延迟渲染后能自行转 ready。
 * @param ctx - 客户端根上下文。
 */
function applyComposerDockMode(ctx) {
	activeMode = MODE_COMPOSER_DOCK;
	const sessionId = readSessionId();
	const state = {
		sessionId,
		opened: false,
		error: sessionId.length > 0 ? '' : 'composer-dock-missing-session',
		startDockKey: null,
		dockNode: null
	};
	const bridge = {
		mode: MODE_COMPOSER_DOCK,
		sessionId,
		snapshot() { return composerDockSnapshot(state); }
	};

	ctx.effect(() => {
		const root = typeof document !== 'undefined' && document !== null ? document.documentElement : null;
		if (root !== null) root.setAttribute(MODE_ATTR, MODE_COMPOSER_DOCK);
		globalThis[SURFACE_GLOBAL] = bridge;

		let cssTag = null;
		if (typeof document !== 'undefined' && document !== null && document.head) {
			cssTag = document.createElement('style');
			cssTag.dataset.plugin = PKG;
			cssTag.dataset.pluginCss = CSS_TAG + '/composer-dock';
			cssTag.textContent = COMPOSER_DOCK_CSS;
			document.head.appendChild(cssTag);
		}

		let bindTimer = -1;
		let observer = null;
		let lastStatus = '';
		const deadline = Date.now() + BIND_TIMEOUT_MS;

		const publish = () => {
			const scan = scanComposerDock(state.sessionId);
			const dockReady = handoffComposerDock(state, scan.status);
			const status = scan.status + ':' + (dockReady ? 'dock' : 'composer') + ':' + state.error;
			if (status === lastStatus) return;
			lastStatus = status;
			notify();
		};

		const stopBind = () => {
			if (bindTimer !== -1) { clearTimeout(bindTimer); bindTimer = -1; }
		};

		// 成功打开一次后不再重发；未成功则在 BIND_TIMEOUT_MS 内有界重试。
		const bind = () => {
			bindTimer = -1;
			if (state.sessionId.length === 0) return;
			if (!state.opened) {
				state.opened = openSessionOnce(state.sessionId) === true;
				if (state.opened && state.error === 'composer-dock-session-not-ready') state.error = '';
			}
			publish();
			if (scanComposerDock(state.sessionId).status === 'ready') return;
			if (Date.now() >= deadline) {
				if (!state.opened && state.error === '') {
					state.error = 'composer-dock-session-not-ready';
					notify();
				}
				return;
			}
			bindTimer = setTimeout(bind, OVERLAY_TICK_MS);
		};

		try {
			if (typeof MutationObserver === 'function'
				&& typeof document !== 'undefined' && document !== null && document.body) {
				// marker 写入 / 插件热启 / 右坞换页签都要重新对账；观察保留到模式卸载。
				observer = new MutationObserver(() => { publish(); });
				observer.observe(document.body, {
					childList: true,
					subtree: true,
					attributes: true,
					attributeFilter: [
						COMPOSER_DOCK_ATTR,
						SESSION_PANEL_DOCK_TAB_ATTR,
						SESSION_PANEL_DOCK_OCCURRENCE_ATTR,
						'aria-hidden'
					]
				});
			}
		} catch (error) { /* 没有观察器：退回 snapshot 轮询 */ }

		bind();

		return () => {
			stopBind();
			if (observer !== null) {
				try { observer.disconnect(); } catch (error) { /* 已断开 */ }
				observer = null;
			}
			if (globalThis[SURFACE_GLOBAL] === bridge) delete globalThis[SURFACE_GLOBAL];
			if (root !== null) root.removeAttribute(MODE_ATTR);
			if (cssTag !== null && cssTag.parentNode) cssTag.parentNode.removeChild(cssTag);
			// 卸载只摘本页戴的 tag；原版节点自己的属性一个都不动。
			try {
				const dock = state.dockNode;
				if (dock !== null && dock.getAttribute(SESSION_PANEL_DOCK_ATTR) !== null) {
					dock.removeAttribute(SESSION_PANEL_DOCK_ATTR);
				}
			} catch (error) { /* 节点已随卸载移除 */ }
			state.sessionId = '';
			state.opened = false;
			state.error = '';
			state.startDockKey = '';
			state.dockNode = null;
		};
	}, PKG + ': native composer dock entry');
}

const MODE_SIDEBAR_SESSION_DETAILS = 'sidebar-session-details';
const SIDEBAR_SESSION_DETAILS_ATTR = 'data-dshm-native-sidebar-session-details';
const SIDEBAR_SESSION_DETAILS_SCOPE =
	'html[data-dshm-native-plugin-surface="' + MODE_SIDEBAR_SESSION_DETAILS + '"]';
// 与 hero-options 同一条纪律：整页只隐藏可见性、不卸载，原版内联控件与 body 直挂的
// portal 因此保留自己的绑定、焦点与主题 token；差别只在根标记换成侧栏详情 section
// （`data-dshm-native-sidebar-session-details=<sessionId>`），CSS 只放行这块详情卡
// 与它交互出来的真实弹层。
const SIDEBAR_SESSION_DETAILS_CSS = [
	// 原生宿主透明：整页可见性交给下面的目标卡与真实 portal。
	SIDEBAR_SESSION_DETAILS_SCOPE + '{background:transparent!important}',
	SIDEBAR_SESSION_DETAILS_SCOPE + ' body{visibility:hidden!important;background:transparent!important}',
	// 目标卡：原版根 renderer 产出的唯一 section（属性值 = 会话 id），有界居中覆盖。
	// 【2026-12-14 同类卡纪律】与 hero-options / assistant-actions 统一：详情卡不是滚动容器
	// （`overflow:visible`），插件交互出来的菜单 / 列表浮层才能画到卡外；长内容由内层原版
	// 结构自己承担，不靠裁这张卡。
	SIDEBAR_SESSION_DETAILS_SCOPE + ' [' + SIDEBAR_SESSION_DETAILS_ATTR + ']{position:fixed!important;inset:auto!important;left:50%!important;top:50%!important;transform:translate(-50%,-50%)!important;z-index:85!important;width:auto!important;height:auto!important;min-width:0!important;min-height:0!important;max-width:calc(100vw - 32px)!important;overflow:visible;box-sizing:border-box;padding:8px;border-radius:var(--dsw-radius-xl,16px);background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-base,#fff));color:var(--dsw-alias-label-primary,#1f2328);border:.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.1));box-shadow:0 8px 32px rgba(0,0,0,.18);visibility:visible!important}',
	// 长内容兜底：与 assistant-actions 同一口径（`applyCardScrollGuard` 现测 scrollHeight）。
	SIDEBAR_SESSION_DETAILS_SCOPE + ' [' + SIDEBAR_SESSION_DETAILS_ATTR + '][' + CARD_SCROLL_ATTR + ']{max-height:calc(100vh - 32px)!important;overflow:auto!important;overscroll-behavior:contain}',
	// 正常 Web 主区 / 输入区：这是未选中侧栏上下文，原生外壳已有自己的 chrome。
	SIDEBAR_SESSION_DETAILS_SCOPE + ' [data-conversation-region],'
		+ SIDEBAR_SESSION_DETAILS_SCOPE + ' [data-composer-seat],'
		+ SIDEBAR_SESSION_DETAILS_SCOPE + ' [data-conversation-tabs],'
		+ SIDEBAR_SESSION_DETAILS_SCOPE + ' [data-conversation-header-leading],'
		+ SIDEBAR_SESSION_DETAILS_SCOPE + ' [data-rightbar-col]{visibility:hidden!important}',
	// stock overlay 层只在真的承载原版弹层时放行，避免把同层无关 portal 一起点亮。
	SIDEBAR_SESSION_DETAILS_SCOPE + ' [data-shell-overlay]:has([role="dialog"],[role="listbox"],[role="menu"]){visibility:visible!important;z-index:100!important}',
	// 真实 portal：modal / 选择弹层 / 菜单 / toast，保持原版可交互与层级。
	SIDEBAR_SESSION_DETAILS_SCOPE + ' [role="dialog"][aria-modal="true"],'
		+ SIDEBAR_SESSION_DETAILS_SCOPE + ' [role="listbox"],'
		+ SIDEBAR_SESSION_DETAILS_SCOPE + ' [role="menu"],'
		+ SIDEBAR_SESSION_DETAILS_SCOPE + ' [data-menu-material],'
		+ SIDEBAR_SESSION_DETAILS_SCOPE + ' [role="alert"][style*="--dsh-toast-hold"]{visibility:visible!important;z-index:100!important}',
	sidebarDrawerColumnRule(SIDEBAR_SESSION_DETAILS_SCOPE, '[' + SIDEBAR_SESSION_DETAILS_ATTR + ']')
].join('');

/**
 * 同步扫描侧栏详情卡：marker **全页唯一**、属性值**逐字等于**注入会话、卡内至少有
 * 一项真正可见语义内容，三者同时成立才是 ready。内容判定直接复用 heroOptions 的同一
 * 套实现，因此空 `data-slot` / `data-slot-item` 包装不会被算成内容。
 * 无 / 多 / 错 / 空都不 ready，`error` 给出对应原因。
 * @param sessionId - 原生注入的精确会话 id。
 * @returns `{ready, error}`。
 */
function scanSidebarSessionDetails(sessionId) {
	if (typeof sessionId !== 'string' || sessionId.length === 0) {
		return { ready: false, error: 'sidebar-session-details-missing-session' };
	}
	if (typeof document === 'undefined' || document === null) {
		return { ready: false, error: 'sidebar-session-details-missing' };
	}
	let list = [];
	try {
		list = document.querySelectorAll('[' + SIDEBAR_SESSION_DETAILS_ATTR + ']');
	} catch (error) {
		return { ready: false, error: 'sidebar-session-details-missing' };
	}
	if (list.length === 0) return { ready: false, error: 'sidebar-session-details-missing' };
	if (list.length > 1) return { ready: false, error: 'sidebar-session-details-ambiguous' };
	const marker = list[0];
	if (readHeroOptionsAttr(marker, SIDEBAR_SESSION_DETAILS_ATTR) !== sessionId) {
		return { ready: false, error: 'sidebar-session-details-target-mismatch' };
	}
	if (heroOptionsUsableContent(marker) <= 0) {
		return { ready: false, error: 'sidebar-session-details-empty' };
	}
	applyCardScrollGuard(marker);
	return { ready: true, error: '', marker };
}

/** 伴生快照：严格只有 `{sessionId, ready, error}` 三项（每次现读真实 DOM）。 */
function sidebarSessionDetailsSnapshot(state) {
	if (typeof state.syncInert === 'function') state.syncInert();
	const scan = scanSidebarSessionDetails(state.sessionId);
	return {
		sessionId: state.sessionId,
		ready: scan.ready,
		error: scan.ready ? '' : scan.error
	};
}

/**
 * 侧栏详情 companion（第十一轮载体）：原生按需起一块 ArkWeb，原生侧栏未选中任何会话
 * 时展示原版根 renderer 产出的**唯一**详情 section，不重画正文。
 *
 * 纪律：
 *   1. **绝不调用** `openSessionOnce` 或任何打开会话接口 —— 这里本来就是未选中的侧栏
 *      上下文，打开会话会改变用户当前的 WebUI 选择；
 *   2. 只用同源桥（`__DSHM_NATIVE_PLUGIN_SURFACE__`）暴露 `{sessionId, ready, error}`
 *      快照；ready 由 ArkUI 轮询现读 DOM 得到，因此不需要 MutationObserver、定时器或
 *      任何额外全局；
 *   3. 目标卡与真实 portal 的选择、主题、内容全部交给原版 DOM，CSS 只做透明宿主与
 *      放行，正常 WebUI（无 mode）逐字节不变。
 * @param ctx - 客户端根上下文。
 */
function applySidebarSessionDetailsMode(ctx) {
	activeMode = MODE_SIDEBAR_SESSION_DETAILS;
	const state = { sessionId: readSessionId(), syncInert: null };
	const bridge = {
		mode: MODE_SIDEBAR_SESSION_DETAILS,
		sessionId: state.sessionId,
		snapshot() { return sidebarSessionDetailsSnapshot(state); }
	};

	ctx.effect(() => {
		const root = typeof document !== 'undefined' && document !== null ? document.documentElement : null;
		if (root !== null) root.setAttribute(MODE_ATTR, MODE_SIDEBAR_SESSION_DETAILS);
		globalThis[SURFACE_GLOBAL] = bridge;

		let cssTag = null;
		if (typeof document !== 'undefined' && document !== null && document.head) {
			cssTag = document.createElement('style');
			cssTag.dataset.plugin = PKG;
			cssTag.dataset.pluginCss = CSS_TAG + '/sidebar-session-details';
			cssTag.textContent = SIDEBAR_SESSION_DETAILS_CSS;
			document.head.appendChild(cssTag);
		}

		const inertGuard = createSidebarDrawerAnchorInertGuard(() => {
			if (typeof state.sessionId !== 'string' || state.sessionId.length === 0) return null;
			if (typeof document === 'undefined' || document === null) return null;
			let list = [];
			try { list = document.querySelectorAll('[' + SIDEBAR_SESSION_DETAILS_ATTR + ']'); } catch (error) { return null; }
			if (list.length !== 1) return null;
			return readHeroOptionsAttr(list[0], SIDEBAR_SESSION_DETAILS_ATTR) === state.sessionId ? list[0] : null;
		});
		state.syncInert = inertGuard.sync;
		inertGuard.sync();

		return () => {
			state.syncInert = null;
			inertGuard.dispose();
			if (globalThis[SURFACE_GLOBAL] === bridge) delete globalThis[SURFACE_GLOBAL];
			if (root !== null) root.removeAttribute(MODE_ATTR);
			if (cssTag !== null && cssTag.parentNode) cssTag.parentNode.removeChild(cssTag);
			state.sessionId = '';
		};
	}, PKG + ': native sidebar session details entry');
}

const MODE_SIDEBAR_SESSION_ROW = 'sidebar-session-row';
const SIDEBAR_SESSION_ROW_ATTR = 'data-dshm-native-sidebar-session-row';
const SIDEBAR_SESSION_ROW_SCOPE =
	'html[data-dshm-native-plugin-surface="' + MODE_SIDEBAR_SESSION_ROW + '"]';
// 窄屏抽屉帧（AppFrame 只在 viewport < 768 写 data-sidebar-drawer）里，原版
// AppFrame 把 [data-sidebar-mask] 作为 sidebarCol 的紧邻直接前项渲染（AppFrame.tsx
// :323-329）。这里只用稳定 data 属性 + 相邻兄弟关系定位侧栏列，不写任何哈希类名 /
// 品牌样式，也不使用 CSS 规范禁止的 :has() 嵌套。
const SIDEBAR_SESSION_ROW_FRAME_SELECTOR = '[data-sidebar-drawer]';
const SIDEBAR_SESSION_ROW_MASK_SELECTOR = SIDEBAR_SESSION_ROW_FRAME_SELECTOR + ' > [data-sidebar-mask]';
const SIDEBAR_SESSION_ROW_COLUMN_SELECTOR = SIDEBAR_SESSION_ROW_MASK_SELECTOR + ' + div';
// 原生 document start 交给本页的卡面前景色（ArkUI 当前 desktop_surface_label_primary 的
// 实际 #RRGGBB）。只接受严格的 #RRGGBB；缺失 / 非法时退回 documentElement 的主题标记。
const SIDEBAR_SESSION_ROW_FOREGROUND_GLOBAL = '__DSHM_NATIVE_ROW_FOREGROUND__';
const SIDEBAR_SESSION_ROW_FOREGROUND_PROP = '--dshm-native-row-foreground';
const SIDEBAR_SESSION_ROW_FOREGROUND_LIGHT = '#0F1115';
const SIDEBAR_SESSION_ROW_FOREGROUND_DARK = '#F9FAFB';
const SIDEBAR_SESSION_ROW_FOREGROUND_PATTERN = /^#[0-9A-Fa-f]{6}$/;
// 与侧栏详情同一条纪律（只隐藏、不卸载、放行真实 portal），差别只在目标骨架：
// 行内投影要的是**一条 32vp 高、贴左上角**的透明条，不是居中的详情卡。
// 原生只按行几何给出一块 32vp 高的宿主，因此这里不做任何最小宽度 / 居中 / 阴影。
const SIDEBAR_SESSION_ROW_CSS = [
	SIDEBAR_SESSION_ROW_SCOPE + '{background:transparent!important}',
	SIDEBAR_SESSION_ROW_SCOPE + ' body{visibility:hidden!important;background:transparent!important}',
	SIDEBAR_SESSION_ROW_SCOPE + ' [' + SIDEBAR_SESSION_ROW_ATTR + ']{position:fixed!important;left:0!important;top:0!important;right:0!important;bottom:auto!important;margin:0!important;z-index:85!important;width:auto!important;height:auto!important;min-width:0!important;min-height:0!important;max-width:none!important;max-height:none!important;display:flex;flex-direction:column;align-items:flex-start;gap:4px;overflow:hidden;box-sizing:border-box;padding:6px 8px;background:transparent!important;border:0!important;box-shadow:none!important;visibility:visible!important;pointer-events:auto!important;color:var(' + SIDEBAR_SESSION_ROW_FOREGROUND_PROP + ',' + SIDEBAR_SESSION_ROW_FOREGROUND_LIGHT + ')!important;--dsw-alias-label-primary:var(' + SIDEBAR_SESSION_ROW_FOREGROUND_PROP + ',' + SIDEBAR_SESSION_ROW_FOREGROUND_LIGHT + ')!important}',
	// 投影隔离不能只靠继承的 visibility:hidden：第三方皮肤可以给 body 之外的后代
	// 显式 visibility:visible 穿透进来。只在本模式作用域内，对 marker 及其子树之外
	// 的所有元素直接压掉可见性与命中；marker 内部插件样式一律不碰。
	SIDEBAR_SESSION_ROW_SCOPE + ' body *:not([' + SIDEBAR_SESSION_ROW_ATTR + ']):not([' + SIDEBAR_SESSION_ROW_ATTR + '] *){visibility:hidden!important;pointer-events:none!important}',
	// 抽屉态侧栏列的 transform 会把 fixed marker 的包含块换成该列并被
	// translateX(-100%) 推出视口；这里仅对“包裹本模式 marker 的抽屉侧栏列”解除
	// transform/transition，并把列自身保持 visibility:hidden（只由 marker 自己的
	// visibility:visible 覆盖），列的其余内容与装饰不会透出整页；不碰 z-index。
	SIDEBAR_SESSION_ROW_SCOPE + ' ' + SIDEBAR_SESSION_ROW_COLUMN_SELECTOR
		+ '{transform:none!important;transition:none!important;visibility:hidden!important;overflow:visible!important}',
	// 同一帧里的抽屉遮罩是纯装饰：展开态它会接指针并触发 toggleSidebar，收起态也
	// 不应留 backdrop 画面；仅在包裹本模式 marker 的抽屉帧里彻底排除。
	SIDEBAR_SESSION_ROW_SCOPE + ' ' + SIDEBAR_SESSION_ROW_MASK_SELECTOR
		+ '{display:none!important;visibility:hidden!important;opacity:0!important;pointer-events:none!important;backdrop-filter:none!important}',
	SIDEBAR_SESSION_ROW_SCOPE + ' [data-conversation-region],'
		+ SIDEBAR_SESSION_ROW_SCOPE + ' [data-composer-seat],'
		+ SIDEBAR_SESSION_ROW_SCOPE + ' [data-conversation-tabs],'
		+ SIDEBAR_SESSION_ROW_SCOPE + ' [data-conversation-header-leading],'
		+ SIDEBAR_SESSION_ROW_SCOPE + ' [data-rightbar-col]{visibility:hidden!important}',
	// 行内小卡不承载任何弹层：公告 / 菜单 / 对话框一律不进这条卡，
	// 否则首启公告之类会把整张卡占满、行骨架反而拿不到（真机 2026-12-12 实测）。
	SIDEBAR_SESSION_ROW_SCOPE + ' [role="dialog"],'
		+ SIDEBAR_SESSION_ROW_SCOPE + ' [role="alertdialog"],'
		+ SIDEBAR_SESSION_ROW_SCOPE + ' [role="listbox"],'
		+ SIDEBAR_SESSION_ROW_SCOPE + ' [role="menu"],'
		+ SIDEBAR_SESSION_ROW_SCOPE + ' [data-menu-material],'
		+ SIDEBAR_SESSION_ROW_SCOPE + ' [data-shell-overlay]{visibility:hidden!important}'
].join('');


/**
 * 侧栏行投影专用可见性辅助：只遍历 marker 以内的真实 DOM（childNodes），
 * display:contents 包装没有自身盒子，由真正渲染文本 / 元素的子节点决定；
 * hidden、display:none、visibility:hidden 与零布局子树一律剪枝。文本节点用
 * Range 量真实布局（不可用时退回最近布局祖先盒）。单次扫描内按节点缓存
 * getComputedStyle / 矩形，避免每层重复查询；缓存不跨扫描，DOM 变异即现读。
 */
function sidebarSessionRowTag(node) {
	try {
		return node !== null && node !== undefined && typeof node.tagName === 'string'
			? node.tagName.toUpperCase()
			: '';
	} catch (error) {
		return '';
	}
}

function sidebarSessionRowAttr(node, name) {
	try {
		return node !== null && node !== undefined && typeof node.getAttribute === 'function'
			? node.getAttribute(name)
			: null;
	} catch (error) {
		return null;
	}
}

function sidebarSessionRowNodeType(node) {
	try {
		return typeof node.nodeType === 'number' ? node.nodeType : 0;
	} catch (error) {
		return 0;
	}
}

function sidebarSessionRowNodeText(node) {
	try {
		if (typeof node.nodeValue === 'string') return node.nodeValue;
		if (typeof node.textContent === 'string') return node.textContent;
	} catch (error) { /* 忽略 */ }
	return '';
}

function sidebarSessionRowRect(node) {
	try {
		if (node !== null && node !== undefined && typeof node.getBoundingClientRect === 'function') {
			const rect = node.getBoundingClientRect();
			if (rect !== null && rect !== undefined
				&& typeof rect.width === 'number' && typeof rect.height === 'number') {
				return rect;
			}
		}
	} catch (error) { /* 无布局信息 */ }
	return null;
}

/** 单次扫描的元素样式 / 矩形缓存：每个节点只查一次计算样式与布局盒。 */
function sidebarSessionRowInfo(node, cache) {
	let info = cache.get(node);
	if (info !== undefined) return info;
	info = {
		tag: sidebarSessionRowTag(node),
		display: '',
		visibility: '',
		rect: null,
		rectReady: false
	};
	try {
		if (typeof globalThis.getComputedStyle === 'function') {
			const computed = globalThis.getComputedStyle(node);
			if (computed !== null && computed !== undefined) {
				if (typeof computed.display === 'string') info.display = computed.display.trim().toLowerCase();
				if (typeof computed.visibility === 'string') info.visibility = computed.visibility.trim().toLowerCase();
			}
		}
	} catch (error) { /* 无法计算样式时退回内联 */ }
	try {
		const style = node !== null && node !== undefined ? node.style : null;
		if (style !== null && style !== undefined) {
			if (info.display.length === 0 && typeof style.display === 'string') {
				info.display = style.display.trim().toLowerCase();
			}
			if (info.visibility.length === 0 && typeof style.visibility === 'string') {
				info.visibility = style.visibility.trim().toLowerCase();
			}
		}
	} catch (error) { /* 非标准 style 对象 */ }
	cache.set(node, info);
	return info;
}

function sidebarSessionRowInfoRect(node, info) {
	if (!info.rectReady) {
		info.rect = sidebarSessionRowRect(node);
		info.rectReady = true;
	}
	return info.rect;
}

/** 节点自身（不含子节点）是否明确隐藏：hidden / display:none / visibility:hidden / 零布局。 */
function sidebarSessionRowElementHidden(node, info) {
	if (node === null || node === undefined) return true;
	try {
		if (node.hidden === true) return true;
	} catch (error) { /* 忽略 */ }
	if (sidebarSessionRowAttr(node, 'hidden') !== null) return true;
	if (info.tag === 'INPUT' && String(sidebarSessionRowAttr(node, 'type') || '').toLowerCase() === 'hidden') {
		return true;
	}
	if (info.display === 'none') return true;
	if (info.visibility === 'hidden' || info.visibility === 'collapse') return true;
	// display:contents 包装本身不产生盒子，零矩形是正常现象，不能据此判隐藏。
	if (info.display !== 'contents') {
		const rect = sidebarSessionRowInfoRect(node, info);
		if (rect !== null && rect.width <= 0 && rect.height <= 0) return true;
	}
	return false;
}

function sidebarSessionRowIgnoredTag(tag) {
	return tag === 'STYLE' || tag === 'SCRIPT' || tag === 'TEMPLATE' || tag === 'NOSCRIPT'
		|| tag === 'HEAD' || tag === 'META' || tag === 'LINK' || tag === 'BR';
}

/** 元素自身是否是可计数的可见元素：非 data-slot 包装、有真实正宽高。 */
function sidebarSessionRowElementIsContent(node, info) {
	if (sidebarSessionRowIgnoredTag(info.tag)) return false;
	if (sidebarSessionRowAttr(node, 'data-slot') !== null
		|| sidebarSessionRowAttr(node, 'data-slot-item') !== null) return false;
	if (info.display === 'contents') return false;
	const rect = sidebarSessionRowInfoRect(node, info);
	return rect !== null && rect.width > 0 && rect.height > 0;
}

/** 文本节点真实布局：优先 Range.getClientRects；无 Range 返回 null 走祖先盒判断。 */
function sidebarSessionRowTextRangeVisible(textNode) {
	try {
		const doc = textNode.ownerDocument !== undefined && textNode.ownerDocument !== null
			? textNode.ownerDocument
			: (typeof document !== 'undefined' && document !== null ? document : null);
		if (doc === null || doc === undefined || typeof doc.createRange !== 'function') return null;
		const range = doc.createRange();
		if (typeof range.selectNodeContents === 'function') range.selectNodeContents(textNode);
		else if (typeof range.selectNode === 'function') range.selectNode(textNode);
		else return null;
		let rects = null;
		try {
			rects = typeof range.getClientRects === 'function' ? range.getClientRects() : null;
		} catch (error) {
			rects = null;
		}
		if (rects !== null && rects !== undefined && rects.length > 0) {
			for (let index = 0; index < rects.length; index += 1) {
				const rect = rects[index];
				if (rect !== null && rect !== undefined && rect.width > 0 && rect.height > 0) return true;
			}
			return false;
		}
		if (typeof range.getBoundingClientRect === 'function') {
			const rect = range.getBoundingClientRect();
			if (rect !== null && rect !== undefined) return rect.width > 0 && rect.height > 0;
		}
		return false;
	} catch (error) {
		return null;
	}
}

/** 递归遍历真实 DOM 子树：隐藏子树直接剪枝，contents 包装只透传不自身计数。 */
function sidebarSessionRowVisibleInChildren(parent, cache, depth, boxVisible) {
	if (depth > 256) return false;
	let children = null;
	try {
		children = parent !== null && parent !== undefined ? parent.childNodes : null;
	} catch (error) {
		children = null;
	}
	if (children === null || children === undefined || typeof children.length !== 'number') return false;
	for (let index = 0; index < children.length; index += 1) {
		const child = children[index];
		if (child === null || child === undefined) continue;
		const type = sidebarSessionRowNodeType(child);
		if (type === 3 || type === 4) {
			const text = sidebarSessionRowNodeText(child);
			if (text.trim().length === 0) continue;
			const ranged = sidebarSessionRowTextRangeVisible(child);
			if (ranged !== null ? ranged : boxVisible) return true;
			continue;
		}
		if (type !== 1) continue;
		const info = sidebarSessionRowInfo(child, cache);
		if (sidebarSessionRowElementHidden(child, info)) continue;
		if (sidebarSessionRowElementIsContent(child, info)) return true;
		let childBox = false;
		if (info.display === 'contents') childBox = boxVisible;
		else {
			const rect = sidebarSessionRowInfoRect(child, info);
			childBox = rect !== null && rect.width > 0 && rect.height > 0;
		}
		if (sidebarSessionRowVisibleInChildren(child, cache, depth + 1, childBox)) return true;
	}
	return false;
}

/** 行投影的可用可见内容：真实 DOM 只走 childNodes，0 子节点 / 无内容直接为空。 */
function sidebarSessionRowHasVisibleContent(marker) {
	if (marker === null || marker === undefined) return false;
	const cache = new Map();
	const info = sidebarSessionRowInfo(marker, cache);
	if (sidebarSessionRowElementHidden(marker, info)) return false;
	let boxVisible = false;
	if (info.display !== 'contents') {
		const rect = sidebarSessionRowInfoRect(marker, info);
		boxVisible = rect !== null && rect.width > 0 && rect.height > 0;
	}
	return sidebarSessionRowVisibleInChildren(marker, cache, 0, boxVisible);
}

/** 当前唯一且属性值逐字等于注入会话 id 的行 marker；0 / 多 / 不符均返回 null。 */
function sidebarSessionRowUniqueMarker(sessionId) {
	if (typeof sessionId !== 'string' || sessionId.length === 0) return null;
	if (typeof document === 'undefined' || document === null) return null;
	let list = [];
	try {
		list = document.querySelectorAll('[' + SIDEBAR_SESSION_ROW_ATTR + ']');
	} catch (error) {
		return null;
	}
	if (list.length !== 1) return null;
	const marker = list[0];
	if (readHeroOptionsAttr(marker, SIDEBAR_SESSION_ROW_ATTR) !== sessionId) return null;
	return marker;
}

/**
 * 按稳定 data 属性定位包裹当前唯一 marker 的窄屏抽屉侧栏列：
 * 从 marker 向上找到 AppFrame 的 [data-sidebar-drawer] 帧（collapsedOnly 时还要求
 * [data-sidebar-collapsed]），再在该帧的直接子节点里找 [data-sidebar-mask]，取它的
 * 紧邻下一元素兄弟（与 CSS 的 [data-sidebar-mask] + div 及 AppFrame 源码一致），
 * 并用 column.contains(marker) 核对真实归属。0 / 多帧或遮罩歧义时不猜，返回 null。
 */
function sidebarDrawerColumnOfAnchor(anchor, collapsedOnly) {
	if (anchor === null || anchor === undefined) return null;
	let frame = null;
	let node = anchor.parentElement;
	let steps = 0;
	while (node !== null && node !== undefined && steps < 256) {
		steps += 1;
		if (node.nodeType === 1 && sidebarSessionRowAttr(node, 'data-sidebar-drawer') !== null) {
			if (!collapsedOnly || sidebarSessionRowAttr(node, 'data-sidebar-collapsed') !== null) frame = node;
			break;
		}
		node = node.parentElement;
	}
	if (frame === null) return null;
	let children = null;
	try { children = frame.children; } catch (error) { children = null; }
	if (children === null || children === undefined || typeof children.length !== 'number') return null;
	let mask = null;
	for (let index = 0; index < children.length; index += 1) {
		const child = children[index];
		if (child === null || child === undefined || child.nodeType !== 1) continue;
		if (sidebarSessionRowAttr(child, 'data-sidebar-mask') === null) continue;
		if (mask !== null) return null;
		mask = child;
	}
	if (mask === null) return null;
	let hasNextElementSibling = false;
	try { hasNextElementSibling = 'nextElementSibling' in mask; } catch (error) { hasNextElementSibling = false; }
	let column = null;
	if (hasNextElementSibling) {
		try { column = mask.nextElementSibling; } catch (error) { column = null; }
	} else {
		// 仅用于不具备 nextElementSibling 的极简 DOM 夹具：按同一直接子节点序列取紧邻后项。
		for (let index = 0; index < children.length; index += 1) {
			if (children[index] !== mask) continue;
			const next = children[index + 1];
			column = next !== undefined && next !== null && next.nodeType === 1 ? next : null;
			break;
		}
	}
	if (column === null || column === undefined || column.nodeType !== 1) return null;
	try {
		if (typeof column.contains === 'function' && column.contains(anchor)) {
			return { frame, column, marker: anchor };
		}
	} catch (error) { /* 忽略失效节点 */ }
	return null;
}

function sidebarSessionRowDrawerColumn(sessionId, collapsedOnly) {
	const marker = sidebarSessionRowUniqueMarker(sessionId);
	if (marker === null) return null;
	return sidebarDrawerColumnOfAnchor(marker, collapsedOnly);
}

/** 祖先链（不含节点自身）是否带 inert：真正 modal / 全局安全保护原样保留。 */
function sidebarSessionRowHasInertAncestor(node) {
	let parent = node !== null && node !== undefined ? node.parentElement : null;
	let steps = 0;
	while (parent !== null && parent !== undefined && steps < 256) {
		steps += 1;
		if (sidebarSessionRowAttr(parent, 'inert') !== null) return true;
		parent = parent.parentElement;
	}
	return false;
}

/**
 * 只在本隔离投影 WebView 里处理“抽屉折叠直接挂在侧栏列上的 inert”：
 *   · 仅当该列是包裹当前唯一 marker 的 [data-sidebar-drawer][data-sidebar-collapsed]
 *     侧栏列、且其祖先链没有任何 inert 时才摘掉这一列自己的 inert；
 *   · 其它列 / 根 / body 的 inert 一律不碰；
 *   · 观察器只盯 inert 属性（以及新增子树里是否带 inert），摘除后自身触发的
 *     属性记录里目标已无 inert，不会再次写入，因此没有反馈循环；
 *   · dispose 时断开观察器，并把仍处于抽屉折叠态的列恢复为原 inert 属性。
 */
function createSidebarSessionRowInertGuard(sessionId) {
	if (typeof sessionId !== 'string' || sessionId.length === 0) {
		return { sync() {}, dispose() {} };
	}
	const stripped = new Map();
	let observer = null;
	let disposed = false;
	const sync = () => {
		if (disposed) return;
		const target = sidebarSessionRowDrawerColumn(sessionId, true);
		if (target === null) return;
		const column = target.column;
		if (sidebarSessionRowHasInertAncestor(column)) return;
		const original = sidebarSessionRowAttr(column, 'inert');
		if (original === null) return;
		try { column.removeAttribute('inert'); } catch (error) { return; }
		if (!stripped.has(column)) stripped.set(column, original);
	};
	const onMutations = (records) => {
		if (disposed || records === null || records === undefined) return;
		let relevant = false;
		for (let index = 0; index < records.length && !relevant; index += 1) {
			const record = records[index];
			if (record === null || record === undefined) continue;
			if (record.type === 'attributes') {
				if (record.attributeName !== 'inert') continue;
				const targetNode = record.target;
				if (targetNode !== null && targetNode !== undefined && targetNode.nodeType === 1
					&& sidebarSessionRowAttr(targetNode, 'inert') !== null) relevant = true;
				continue;
			}
			if (record.type === 'childList') {
				const added = record.addedNodes;
				if (added === null || added === undefined || typeof added.length !== 'number') continue;
				for (let nodeIndex = 0; nodeIndex < added.length && !relevant; nodeIndex += 1) {
					const addedNode = added[nodeIndex];
					if (addedNode === null || addedNode === undefined || addedNode.nodeType !== 1) continue;
					if (sidebarSessionRowAttr(addedNode, 'inert') !== null) relevant = true;
					else {
						try {
							if (typeof addedNode.querySelector === 'function'
								&& addedNode.querySelector('[inert]') !== null) relevant = true;
						} catch (error) { /* 忽略 */ }
					}
				}
			}
		}
		if (relevant) sync();
	};
	sync();
	try {
		if (typeof MutationObserver === 'function' && typeof document !== 'undefined' && document !== null
			&& document.documentElement !== null) {
			observer = new MutationObserver(onMutations);
			observer.observe(document.documentElement, {
				subtree: true, childList: true, attributes: true, attributeFilter: ['inert']
			});
		}
	} catch (error) { observer = null; }
	const dispose = () => {
		if (disposed) return;
		disposed = true;
		if (observer !== null) {
			try { observer.disconnect(); } catch (error) { /* 忽略 */ }
			observer = null;
		}
		for (const [column, original] of stripped) {
			try {
				if (column === null || column === undefined || column.isConnected === false) continue;
				const frame = column.parentElement;
				if (frame === null || frame === undefined
					|| sidebarSessionRowAttr(frame, 'data-sidebar-drawer') === null
					|| sidebarSessionRowAttr(frame, 'data-sidebar-collapsed') === null) continue;
				if (sidebarSessionRowAttr(column, 'inert') === null) {
					column.setAttribute('inert', original.length > 0 ? original : 'inert');
				}
			} catch (error) { /* 节点已失效 */ }
		}
		stripped.clear();
	};
	return { sync, dispose };
}

/**
 * 与 sidebar-session-row 同源的抽屉列 inert 守卫，但锚点由各模式自己的稳定解析器给出：
 *   · 只有解析器找到唯一真实锚点、且该锚点确实落在 [data-sidebar-drawer][data-sidebar-collapsed]
 *     的遮罩紧邻侧栏列内，才摘掉这一列自己的 inert；
 *   · 锚点在主区 / 其它列 / 帧不折叠时，sync 不做任何 DOM 改动；
 *   · 不碰列以外的 inert，也不改祖先链；锚点换列或消失时恢复上一列；
 *   · 观察器只盯 inert 属性与含 inert 的新增子树；自身摘除后目标已无 inert，不会反馈循环；
 *   · dispose 断开观察器并恢复仍处于折叠抽屉态的列。
 */
function createSidebarDrawerAnchorInertGuard(resolveAnchor) {
	if (typeof resolveAnchor !== 'function') {
		return { sync() {}, dispose() {} };
	}
	const stripped = new Map();
	let observer = null;
	let disposed = false;
	const restore = (column, original) => {
		try {
			if (column === null || column === undefined || column.isConnected === false) return;
			const frame = column.parentElement;
			if (frame === null || frame === undefined
				|| sidebarSessionRowAttr(frame, 'data-sidebar-drawer') === null
				|| sidebarSessionRowAttr(frame, 'data-sidebar-collapsed') === null) return;
			if (sidebarSessionRowAttr(column, 'inert') === null) {
				column.setAttribute('inert', original.length > 0 ? original : 'inert');
			}
		} catch (error) { /* 节点已失效 */ }
	};
	const sync = () => {
		if (disposed) return;
		let target = null;
		try {
			const anchor = resolveAnchor();
			if (anchor !== null && anchor !== undefined) target = sidebarDrawerColumnOfAnchor(anchor, true);
		} catch (error) { target = null; }
		if (target !== null) {
			const column = target.column;
			if (!sidebarSessionRowHasInertAncestor(column)) {
				const original = sidebarSessionRowAttr(column, 'inert');
				if (original !== null) {
					try { column.removeAttribute('inert'); } catch (error) { /* 下一拍再试 */ }
					if (sidebarSessionRowAttr(column, 'inert') === null && !stripped.has(column)) {
						stripped.set(column, original);
					}
				}
			}
		}
		for (const [column, original] of Array.from(stripped)) {
			if (target !== null && column === target.column) continue;
			restore(column, original);
			stripped.delete(column);
		}
	};
	const onMutations = (records) => {
		if (disposed || records === null || records === undefined) return;
		let relevant = false;
		for (let index = 0; index < records.length && !relevant; index += 1) {
			const record = records[index];
			if (record === null || record === undefined) continue;
			if (record.type === 'attributes') {
				if (record.attributeName !== 'inert') continue;
				const targetNode = record.target;
				if (targetNode !== null && targetNode !== undefined && targetNode.nodeType === 1
					&& sidebarSessionRowAttr(targetNode, 'inert') !== null) relevant = true;
				continue;
			}
			if (record.type === 'childList') {
				const added = record.addedNodes;
				if (added === null || added === undefined || typeof added.length !== 'number') continue;
				for (let nodeIndex = 0; nodeIndex < added.length && !relevant; nodeIndex += 1) {
					const addedNode = added[nodeIndex];
					if (addedNode === null || addedNode === undefined || addedNode.nodeType !== 1) continue;
					if (sidebarSessionRowAttr(addedNode, 'inert') !== null) relevant = true;
					else {
						try {
							if (typeof addedNode.querySelector === 'function'
								&& addedNode.querySelector('[inert]') !== null) relevant = true;
						} catch (error) { /* 忽略 */ }
					}
				}
			}
		}
		if (relevant) sync();
	};
	sync();
	try {
		if (typeof MutationObserver === 'function' && typeof document !== 'undefined' && document !== null
			&& document.documentElement !== null) {
			observer = new MutationObserver(onMutations);
			observer.observe(document.documentElement, {
				subtree: true, childList: true, attributes: true, attributeFilter: ['inert']
			});
		}
	} catch (error) { observer = null; }
	const dispose = () => {
		if (disposed) return;
		disposed = true;
		if (observer !== null) {
			try { observer.disconnect(); } catch (error) { /* 忽略 */ }
			observer = null;
		}
		for (const [column, original] of stripped) restore(column, original);
		stripped.clear();
	};
	return { sync, dispose };
}

/**
 * 仅在本模式作用域内、且折叠抽屉侧栏列里真的含有该模式锚点时，解除该列自身的
 * transform/transition 并保持 visibility:hidden（只由锚点自己的 visible 覆盖），
 * 让 fixed 锚点的包含块回到视口、不被 translateX(-100%) 移出；不暴露整栏，也不碰主区。
 */
function sidebarDrawerColumnRule(scope, anchorSelector) {
	return scope + ' [data-sidebar-drawer][data-sidebar-collapsed] > [data-sidebar-mask] + div:has('
		+ anchorSelector + '){transform:none!important;transition:none!important;visibility:hidden!important;overflow:visible!important}';
}

/**
 * marker 与视口必须有真实可见交集（不要求整张 marker 都在视口内：内容高度可能超过
 * 48vp 探测高度；完全离屏一律拒绝），且可见交集中心点的 elementFromPoint 能命中
 * marker 或其子树。
 */
function sidebarSessionRowMarkerHittable(marker) {
	if (marker === null || marker === undefined) return false;
	if (typeof document === 'undefined' || document === null) return false;
	if (typeof document.elementFromPoint !== 'function') return false;
	const rect = sidebarSessionRowRect(marker);
	if (rect === null || !(rect.width > 0) || !(rect.height > 0)) return false;
	const docEl = document.documentElement;
	const fallbackWidth = docEl !== null && docEl !== undefined ? Number(docEl.clientWidth) : 0;
	const fallbackHeight = docEl !== null && docEl !== undefined ? Number(docEl.clientHeight) : 0;
	const width = Number(globalThis.innerWidth) || fallbackWidth || 0;
	const height = Number(globalThis.innerHeight) || fallbackHeight || 0;
	if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return false;
	const visibleLeft = Math.max(rect.left, 0);
	const visibleTop = Math.max(rect.top, 0);
	const visibleRight = Math.min(rect.right, width);
	const visibleBottom = Math.min(rect.bottom, height);
	const visibleWidth = visibleRight - visibleLeft;
	const visibleHeight = visibleBottom - visibleTop;
	if (!(visibleWidth > 0) || !(visibleHeight > 0)) return false;
	let node = marker;
	let steps = 0;
	while (node !== null && node !== undefined && steps < 256) {
		steps += 1;
		if (node.nodeType === 1 && sidebarSessionRowAttr(node, 'inert') !== null) return false;
		node = node.parentElement;
	}
	const info = sidebarSessionRowInfo(marker, new Map());
	if (info.display === 'none' || info.visibility === 'hidden' || info.visibility === 'collapse') return false;
	try {
		if (typeof globalThis.getComputedStyle === 'function') {
			const computed = globalThis.getComputedStyle(marker);
			if (computed !== null && computed !== undefined && typeof computed.pointerEvents === 'string'
				&& computed.pointerEvents.trim().toLowerCase() === 'none') return false;
		}
	} catch (error) { /* 无计算样式时交给命中测试 */ }
	const x = visibleLeft + visibleWidth / 2;
	const y = visibleTop + visibleHeight / 2;
	if (!(x >= 0) || !(x < width) || !(y >= 0) || !(y < height)) return false;
	let hit = null;
	try { hit = document.elementFromPoint(x, y); } catch (error) { hit = null; }
	if (hit === null || hit === undefined) return false;
	try {
		if (hit === marker || (typeof marker.contains === 'function' && marker.contains(hit))) return true;
	} catch (error) { /* 忽略 */ }
	return false;
}

/**
 * 同步扫描侧栏行内投影骨架：marker **全页唯一**、属性值**逐字等于**注入会话、骨架内
 * 至少有一项真正可见语义内容，三者同时成立才是 ready。
 * @param sessionId - 原生注入的精确会话 id。
 * @returns `{ready, error}`。
 */
function scanSidebarSessionRow(sessionId) {
	if (typeof sessionId !== 'string' || sessionId.length === 0) {
		return { ready: false, error: 'sidebar-session-row-missing-session' };
	}
	if (typeof document === 'undefined' || document === null) {
		return { ready: false, error: 'sidebar-session-row-missing' };
	}
	let list = [];
	try {
		list = document.querySelectorAll('[' + SIDEBAR_SESSION_ROW_ATTR + ']');
	} catch (error) {
		return { ready: false, error: 'sidebar-session-row-missing' };
	}
	if (list.length === 0) return { ready: false, error: 'sidebar-session-row-missing' };
	if (list.length > 1) return { ready: false, error: 'sidebar-session-row-ambiguous' };
	const marker = list[0];
	if (readHeroOptionsAttr(marker, SIDEBAR_SESSION_ROW_ATTR) !== sessionId) {
		return { ready: false, error: 'sidebar-session-row-target-mismatch' };
	}
	if (!sidebarSessionRowHasVisibleContent(marker)) {
		return { ready: false, error: 'sidebar-session-row-empty' };
	}
	if (!sidebarSessionRowMarkerHittable(marker)) {
		return { ready: false, error: 'sidebar-session-row-not-hittable' };
	}
	return { ready: true, error: '' };
}

/** 行内投影快照：严格只有 `{sessionId, ready, error}` 三项（每次现读真实 DOM）。 */
function sidebarSessionRowSnapshot(state) {
	const scan = scanSidebarSessionRow(state.sessionId);
	return {
		sessionId: state.sessionId,
		ready: scan.ready,
		error: scan.ready ? '' : scan.error
	};
}

/** 严格接受 #RRGGBB；其余（空串、命名色、rgba、带空白等）一律判失效。 */
function sidebarSessionRowForegroundValue(raw) {
	if (typeof raw !== 'string' || !SIDEBAR_SESSION_ROW_FOREGROUND_PATTERN.test(raw)) return '';
	return raw.toUpperCase();
}

/**
 * 原生前景交接失效时的退路：只看 documentElement 自己的主题标记（不读任何被侧栏皮肤
 * 重写的前景色 / 令牌 / 计算 color）。system 或未知标记按 documentElement 的
 * color-scheme 与系统偏好解析。
 */
function sidebarSessionRowDocumentDark() {
	let root = null;
	try { root = typeof document !== 'undefined' && document !== null ? document.documentElement : null; } catch (error) { root = null; }
	if (root === null || root === undefined) return false;
	let source = '';
	try {
		source = String((root.dataset && root.dataset.dsThemeSource) || root.getAttribute('data-ds-theme-source') || '')
			.trim().toLowerCase();
	} catch (error) { source = ''; }
	if (source === 'dark') return true;
	if (source === 'light') return false;
	try {
		if (typeof globalThis.getComputedStyle === 'function') {
			const computed = globalThis.getComputedStyle(root);
			const scheme = computed !== null && computed !== undefined && typeof computed.colorScheme === 'string'
				? computed.colorScheme.toLowerCase() : '';
			if (scheme.indexOf('dark') >= 0) return true;
			if (scheme.indexOf('light') >= 0) return false;
		}
	} catch (error) { /* 无计算样式时退回系统偏好 */ }
	try {
		if (typeof globalThis.matchMedia === 'function') {
			return globalThis.matchMedia('(prefers-color-scheme: dark)').matches === true;
		}
	} catch (error) { /* 忽略 */ }
	return false;
}

/** 当前行投影卡面的前景色：优先原生 document start 的 #RRGGBB，失效才走根主题。 */
function sidebarSessionRowResolveForeground() {
	let raw = null;
	try { raw = globalThis[SIDEBAR_SESSION_ROW_FOREGROUND_GLOBAL]; } catch (error) { raw = null; }
	const native = sidebarSessionRowForegroundValue(raw);
	if (native.length > 0) return native;
	return sidebarSessionRowDocumentDark() ? SIDEBAR_SESSION_ROW_FOREGROUND_DARK : SIDEBAR_SESSION_ROW_FOREGROUND_LIGHT;
}

/**
 * marker 局部前景守卫：只给唯一匹配会话的 marker 写一个内联自定义属性，由作用域 CSS
 * 在 marker 上消费成 color 与 --dsw-alias-label-primary。不整页逐帧扫描：marker 引用
 * 缓存，仅在断连 / 属性变化时才重新查一次；MutationObserver 只盯 documentElement /
 * body 的主题属性与包含 marker 的增删，dispose 还原 marker 原内联值并断开全部监听。
 */
function createSidebarSessionRowForegroundGuard(sessionId) {
	if (typeof sessionId !== 'string' || sessionId.length === 0) return { sync() {}, dispose() {} };
	let marker = null;
	let original = null;
	let observer = null;
	let mediaQuery = null;
	let mediaListener = null;
	let disposed = false;
	const restore = (node) => {
		if (node === null || node === undefined || original === null) return;
		try {
			if (node.isConnected === false) return;
			const style = node.style;
			if (style === undefined || style === null || typeof style.removeProperty !== 'function') return;
			if (original.value.length > 0) style.setProperty(SIDEBAR_SESSION_ROW_FOREGROUND_PROP, original.value, original.priority);
			else style.removeProperty(SIDEBAR_SESSION_ROW_FOREGROUND_PROP);
		} catch (error) { /* 节点已失效 */ }
	};
	const apply = () => {
		if (disposed) return;
		let usable = marker;
		if (usable !== null) {
			try {
				if (usable.isConnected === false
					|| readHeroOptionsAttr(usable, SIDEBAR_SESSION_ROW_ATTR) !== sessionId) usable = null;
			} catch (error) { usable = null; }
		}
		if (usable === null) {
			if (marker !== null) restore(marker);
			marker = null;
			original = null;
			marker = sidebarSessionRowUniqueMarker(sessionId);
			if (marker === null) return;
		}
		const foreground = sidebarSessionRowResolveForeground();
		try {
			const style = marker.style;
			if (style === undefined || style === null || typeof style.setProperty !== 'function') return;
			if (original === null) {
				const previous = typeof style.getPropertyValue === 'function'
					? style.getPropertyValue(SIDEBAR_SESSION_ROW_FOREGROUND_PROP) : '';
				const priority = typeof style.getPropertyPriority === 'function'
					? style.getPropertyPriority(SIDEBAR_SESSION_ROW_FOREGROUND_PROP) : '';
				original = {
					value: typeof previous === 'string' ? previous : '',
					priority: typeof priority === 'string' ? priority : ''
				};
			}
			if (typeof style.getPropertyValue !== 'function'
				|| style.getPropertyValue(SIDEBAR_SESSION_ROW_FOREGROUND_PROP) !== foreground) {
				style.setProperty(SIDEBAR_SESSION_ROW_FOREGROUND_PROP, foreground, 'important');
			}
		} catch (error) { /* 忽略 */ }
	};
	const onMediaChange = () => { apply(); };
	const containsMarker = (nodes) => {
		if (nodes === null || nodes === undefined || typeof nodes.length !== 'number') return false;
		for (let index = 0; index < nodes.length; index += 1) {
			const node = nodes[index];
			if (node === null || node === undefined || node.nodeType !== 1) continue;
			if (node === marker) return true;
			if (sidebarSessionRowAttr(node, SIDEBAR_SESSION_ROW_ATTR) !== null) return true;
			try {
				if (typeof node.querySelector === 'function'
					&& node.querySelector('[' + SIDEBAR_SESSION_ROW_ATTR + ']') !== null) return true;
			} catch (error) { /* 忽略 */ }
		}
		return false;
	};
	const onMutations = (records) => {
		if (disposed || records === null || records === undefined) return;
		let relevant = false;
		for (let index = 0; index < records.length && !relevant; index += 1) {
			const record = records[index];
			if (record === null || record === undefined) continue;
			if (record.type === 'attributes') {
				relevant = record.attributeName === 'data-ds-theme-source'
					|| record.attributeName === 'data-ds-dark-theme';
				continue;
			}
			if (record.type === 'childList') {
				relevant = containsMarker(record.addedNodes) || containsMarker(record.removedNodes);
			}
		}
		if (relevant) apply();
	};
	apply();
	try {
		if (typeof MutationObserver === 'function' && typeof document !== 'undefined' && document !== null) {
			const root = document.documentElement;
			if (root !== null && root !== undefined) {
				observer = new MutationObserver(onMutations);
				observer.observe(root, {
					attributes: true, attributeFilter: ['data-ds-theme-source'],
					childList: true, subtree: true
				});
				if (document.body !== null && document.body !== undefined) {
					observer.observe(document.body, { attributes: true, attributeFilter: ['data-ds-dark-theme'] });
				}
			}
		}
	} catch (error) { observer = null; }
	try {
		if (typeof globalThis.matchMedia === 'function') {
			mediaQuery = globalThis.matchMedia('(prefers-color-scheme: dark)');
			if (mediaQuery !== null && mediaQuery !== undefined) {
				if (typeof mediaQuery.addEventListener === 'function') {
					mediaListener = onMediaChange;
					mediaQuery.addEventListener('change', mediaListener);
				} else if (typeof mediaQuery.addListener === 'function') {
					mediaListener = onMediaChange;
					mediaQuery.addListener(mediaListener);
				}
			}
		}
	} catch (error) { mediaQuery = null; mediaListener = null; }
	const dispose = () => {
		if (disposed) return;
		disposed = true;
		if (observer !== null) {
			try { observer.disconnect(); } catch (error) { /* 忽略 */ }
			observer = null;
		}
		if (mediaQuery !== null && mediaListener !== null) {
			try {
				if (typeof mediaQuery.removeEventListener === 'function') {
					mediaQuery.removeEventListener('change', mediaListener);
				} else if (typeof mediaQuery.removeListener === 'function') {
					mediaQuery.removeListener(mediaListener);
				}
			} catch (error) { /* 忽略 */ }
		}
		mediaQuery = null;
		mediaListener = null;
		restore(marker);
		marker = null;
		original = null;
	};
	return { sync: apply, dispose };
}

/**
 * 侧栏行内投影 companion：原生在**某一条侧栏行**上按需起一块 32vp 高的透明 ArkWeb，
 * 把该会话原版 `sidebar.session.row.leading / trailing / hover` 三个内联扩展画在行内。
 *
 * 纪律与侧栏详情一致：
 *   1. **绝不调用** `openSessionOnce` 或任何打开会话接口；
 *   2. 只用同源桥暴露 `{sessionId, ready, error}`，ready 由 ArkUI 轮询现读 DOM；
 *   3. 原生宿主只负责定位与尺寸，内容、主题、点击语义全部留在原版 DOM；
 *   4. 无 mode 的正常 WebUI 逐字节不变。
 * @param ctx - 客户端根上下文。
 */
function applySidebarSessionRowMode(ctx) {
	activeMode = MODE_SIDEBAR_SESSION_ROW;
	const state = { sessionId: readSessionId(), syncInert: null, syncForeground: null };
	const bridge = {
		mode: MODE_SIDEBAR_SESSION_ROW,
		sessionId: state.sessionId,
		snapshot() {
			if (typeof state.syncForeground === 'function') state.syncForeground();
			if (typeof state.syncInert === 'function') state.syncInert();
			return sidebarSessionRowSnapshot(state);
		}
	};

	ctx.effect(() => {
		const root = typeof document !== 'undefined' && document !== null ? document.documentElement : null;
		if (root !== null) root.setAttribute(MODE_ATTR, MODE_SIDEBAR_SESSION_ROW);
		globalThis[SURFACE_GLOBAL] = bridge;

		let cssTag = null;
		if (typeof document !== 'undefined' && document !== null && document.head) {
			cssTag = document.createElement('style');
			cssTag.dataset.plugin = PKG;
			cssTag.dataset.pluginCss = CSS_TAG + '/sidebar-session-row';
			cssTag.textContent = SIDEBAR_SESSION_ROW_CSS;
			document.head.appendChild(cssTag);
		}

		const foregroundGuard = createSidebarSessionRowForegroundGuard(state.sessionId);
		state.syncForeground = foregroundGuard.sync;
		const inertGuard = createSidebarSessionRowInertGuard(state.sessionId);
		state.syncInert = inertGuard.sync;

		return () => {
			state.syncForeground = null;
			foregroundGuard.dispose();
			state.syncInert = null;
			inertGuard.dispose();
			if (globalThis[SURFACE_GLOBAL] === bridge) delete globalThis[SURFACE_GLOBAL];
			if (root !== null) root.removeAttribute(MODE_ATTR);
			if (cssTag !== null && cssTag.parentNode) cssTag.parentNode.removeChild(cssTag);
			state.sessionId = '';
		};
	}, PKG + ': native sidebar session row entry');
}

const MODE_SIDEBAR_FOOTER = 'sidebar-footer';

/*
 * 载体八：会话整域回退面（第五轮）的**选座实现**见本文件前半段
 * `MODE_CONVERSATION_*` / `REGION_SPECS` / `regionRule`。它们必须先于 `CSS` 求值，
 * 已提前声明；这里只保留侧栏页脚常量，不再重复定义，避免 const 重复 / 暂时性死区。
 */
const SIDEBAR_FOOTER_ATTR = 'data-dshm-native-sidebar-footer';
const SIDEBAR_FOOTER_SCOPE =
	'html[data-dshm-native-plugin-surface="' + MODE_SIDEBAR_FOOTER + '"]';
/**
 * 页脚投影的露出纪律：只藏应用外壳 `#root`，**不**用 `body{visibility:hidden}` ——
 * 原版余额卡的详情弹层是 `createPortal(..., document.body)`，把 body 藏掉会连弹层一起消失
 * （2026-12-13 试做的第一版就是这么丢掉内容的）。marker 固定到视口左上，宽度由原生宿主给。
 * 透明底：页面根壳自带底色，不压掉会在原生侧栏上留一块暗罩。
 */
const SIDEBAR_FOOTER_CSS = [
	SIDEBAR_FOOTER_SCOPE + '{background:transparent!important}',
	SIDEBAR_FOOTER_SCOPE + ' body{background:transparent!important}',
	SIDEBAR_FOOTER_SCOPE + ' #root{visibility:hidden!important}',
	SIDEBAR_FOOTER_SCOPE + ' [' + SIDEBAR_FOOTER_ATTR + ']{position:fixed!important;left:0!important;'
		+ 'top:0!important;right:0!important;bottom:auto!important;margin:0!important;z-index:85!important;'
		+ 'width:auto!important;min-width:0!important;max-width:none!important;max-height:none!important;'
		+ 'display:flex;flex-direction:column;align-items:stretch;gap:6px;overflow:visible;box-sizing:border-box;'
		+ 'padding:0!important;background:transparent!important;border:0!important;box-shadow:none!important;'
		+ 'visibility:visible!important}',
	// body 级 portal 保持可见（详情弹层就在那里），只把整页接管层挡在外面。
	SIDEBAR_FOOTER_SCOPE + ' [data-shell-overlay]{visibility:hidden!important}',
	sidebarDrawerColumnRule(SIDEBAR_FOOTER_SCOPE, '[' + SIDEBAR_FOOTER_ATTR + ']')
].join('');

/** 原生侧栏这一条的宽度（vp，与页面 CSS px 同刻度）；0 = 未注入。 */
function sidebarFooterWidth() {
	const value = Number(globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SIDEBAR_WIDTH__);
	return Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
}

/**
 * 把页脚块钉到原生侧栏宽度。宿主页按**整窗宽**布局（窄档侧栏会退成抽屉、页脚块被移出屏），
 * 所以页脚块的宽度不能跟着页面侧栏走，必须由原生这一条的宽度决定。
 * @param marker - 唯一的页脚 marker。
 */
function pinSidebarFooterWidth(marker) {
	const width = sidebarFooterWidth();
	const style = marker !== null && marker !== undefined ? marker.style : null;
	if (width <= 0 || style === undefined || style === null) return;
	style.setProperty('width', width + 'px', 'important');
	style.setProperty('right', 'auto', 'important');
}

/**
 * 页脚块可能被祖先（窄栏时的侧栏抽屉）整体平移到屏外：CSS 只能把 marker 自己钉到
 * `left/top:0`，祖先的 `transform` 仍会把它带出去。这里按"布局位置 = 当前 rect 减去
 * 我们上一步施加的位移"算出反向 translate，把块拉回宿主左上角。
 * 用 `dataset` 记住施加量，避免"量到位移 → 抵消 → 再好量到 0 → 撤销"来回抖。
 * @param marker - 唯一的页脚 marker。
 */
function alignSidebarFooter(marker) {
	const style = marker !== null && marker !== undefined ? marker.style : null;
	if (style === undefined || style === null || typeof marker.getBoundingClientRect !== 'function') return;
	let rect = null;
	try {
		rect = marker.getBoundingClientRect();
	} catch (error) {
		return;
	}
	if (rect === null || !Number.isFinite(rect.left) || !Number.isFinite(rect.top)) return;
	const appliedX = Number(marker.dataset === undefined ? NaN : marker.dataset.dshmFooterX);
	const appliedY = Number(marker.dataset === undefined ? NaN : marker.dataset.dshmFooterY);
	const baseLeft = rect.left - (Number.isFinite(appliedX) ? appliedX : 0);
	const baseTop = rect.top - (Number.isFinite(appliedY) ? appliedY : 0);
	const dx = Math.abs(baseLeft) > 1 ? -Math.round(baseLeft) : 0;
	const dy = Math.abs(baseTop) > 1 ? -Math.round(baseTop) : 0;
	if (marker.dataset !== undefined) {
		marker.dataset.dshmFooterX = String(dx);
		marker.dataset.dshmFooterY = String(dy);
	}
	const next = dx === 0 && dy === 0 ? '' : 'translate(' + dx + 'px,' + dy + 'px)';
	if (next.length > 0) style.setProperty('transform', next, 'important');
	else style.removeProperty('transform');
}

/**
 * 同步扫描页脚投影骨架：marker **全页唯一**、块内至少一项真正语义内容、且能量到自然高度，
 * 三者同时成立才 ready。
 * @returns `{ready, error, height}`。
 */
function scanSidebarFooter() {
	if (typeof document === 'undefined' || document === null) {
		return { ready: false, error: 'sidebar-footer-missing', height: 0 };
	}
	let list = [];
	try {
		list = document.querySelectorAll('[' + SIDEBAR_FOOTER_ATTR + ']');
	} catch (error) {
		return { ready: false, error: 'sidebar-footer-missing', height: 0 };
	}
	if (list.length === 0) return { ready: false, error: 'sidebar-footer-missing', height: 0 };
	if (list.length > 1) return { ready: false, error: 'sidebar-footer-ambiguous', height: 0 };
	const marker = list[0];
	pinSidebarFooterWidth(marker);
	alignSidebarFooter(marker);
	if (heroOptionsUsableContent(marker) <= 0) {
		return { ready: false, error: 'sidebar-footer-empty', height: 0 };
	}
	let height = 0;
	try {
		height = Math.ceil(marker.getBoundingClientRect().height);
	} catch (error) {
		height = 0;
	}
	if (!Number.isFinite(height) || height <= 0) {
		return { ready: false, error: 'sidebar-footer-unmeasured', height: 0 };
	}
	return { ready: true, error: '', height };
}

/** 页脚投影快照：`{ready, error, contentHeight}`（每次现读真实 DOM）。 */
function sidebarFooterSnapshot() {
	const scan = scanSidebarFooter();
	return { ready: scan.ready, error: scan.ready ? '' : scan.error, contentHeight: scan.height };
}

/**
 * 侧栏页脚 companion：原生在**账号行之上**起一块与侧栏同宽的透明 ArkWeb，把原版
 * `sidebar.footer.action` 槽位画出来。pack 补丁给 stock `.footerActions` 打了稳定属性，
 * 这里只做露出与测量；内容、主题、点击语义全部留在原版 DOM。
 * @param ctx - 客户端根上下文。
 */
function applySidebarFooterMode(ctx) {
	activeMode = MODE_SIDEBAR_FOOTER;
	const state = { syncInert: null };
	const bridge = {
		mode: MODE_SIDEBAR_FOOTER,
		snapshot() {
			if (typeof state.syncInert === 'function') state.syncInert();
			return sidebarFooterSnapshot();
		}
	};

	ctx.effect(() => {
		const root = typeof document !== 'undefined' && document !== null ? document.documentElement : null;
		if (root !== null) root.setAttribute(MODE_ATTR, MODE_SIDEBAR_FOOTER);
		globalThis[SURFACE_GLOBAL] = bridge;

		let cssTag = null;
		if (typeof document !== 'undefined' && document !== null && document.head) {
			cssTag = document.createElement('style');
			cssTag.dataset.plugin = PKG;
			cssTag.dataset.pluginCss = CSS_TAG + '/sidebar-footer';
			cssTag.textContent = SIDEBAR_FOOTER_CSS;
			document.head.appendChild(cssTag);
		}

		const inertGuard = createSidebarDrawerAnchorInertGuard(() => {
			if (typeof document === 'undefined' || document === null) return null;
			let list = [];
			try { list = document.querySelectorAll('[' + SIDEBAR_FOOTER_ATTR + ']'); } catch (error) { return null; }
			return list.length === 1 ? list[0] : null;
		});
		state.syncInert = inertGuard.sync;
		inertGuard.sync();

		return () => {
			state.syncInert = null;
			inertGuard.dispose();
			if (globalThis[SURFACE_GLOBAL] === bridge) delete globalThis[SURFACE_GLOBAL];
			if (root !== null) root.removeAttribute(MODE_ATTR);
			if (cssTag !== null && cssTag.parentNode) cssTag.parentNode.removeChild(cssTag);
		};
	}, PKG + ': native sidebar footer entry');
}

/*
 * ── 整壳槽位原生面（本轮转正的九个槽） ─────────────────────────────────────
 *
 * shell.leading / shell.bottom / shell.quota-notice / root /
 * workspace.picker.directoryFlow / workspace.toast / contextMenu.button /
 * workspace.picker / workspace.toast.content 此前都按 `webui-fallback` 处理。
 * 这一组不再回退到原版整页：每个槽各自起一个显式原生模式，**只**在本页读到
 * 第三方真实注册时才把该槽自己的原版 DOM 露出来，未注册时快照 `ready=false`，
 * 原生宿主保持透明、不遮挡任何东西。
 *
 * 纪律与既有载体一致：
 *   · 只读 `ctx.slots.entriesOfSlot` / `ctx.slots.subscribe` 的台账事实，不猜
 *     页面内容、不合成点击、不新增桥；
 *   · 原版 UI 仍由原版组件渲染，这里只给该槽的根节点戴一个本模式独占的标记并
 *     在 CSS 里放行它（连同原版 portal），绝不重画；
 *   · 第三方判定只看条目的 `module` / `registrant`：`@deepseek-ai/` 的随包核心与
 *     `dyn/` 的 cordis 半包都不算第三方；
 *   · 快照每次现读真实 DOM，卸载一定摘标记、删样式与全局桥。
 */

const MODE_SHELL_LEADING = 'shell-leading';
const MODE_SHELL_BOTTOM = 'shell-bottom';
const MODE_SHELL_QUOTA_NOTICE = 'shell-quota-notice';
const MODE_ROOT_SLOT = 'root-slot';
const MODE_WORKSPACE_PICKER_DIRECTORY_FLOW = 'workspace-picker-directory-flow';
const MODE_WORKSPACE_TOAST = 'workspace-toast';
const MODE_CONTEXT_MENU_BUTTON = 'context-menu-button';
const MODE_WORKSPACE_PICKER = 'workspace-picker';
const MODE_WORKSPACE_TOAST_CONTENT = 'workspace-toast-content';

/**
 * 整壳槽位注册聚合探针：一张隐藏宿主页，只汇总九个槽里第三方真实注册的模式名。
 * 原生据此决定挂哪几块槽位宿主，未注册的槽不再各起一份完整 ArkWeb。
 */
const MODE_SHELL_SLOTS = 'shell-slots';

/** 本族独占的属性：值就是模式名，CSS 与清理都只认这个精确值。 */
const SHELL_SLOT_MARKER_ATTR = 'data-dshm-native-shell-slot';

/**
 * 槽位 → 原生模式描述。
 *
 * `inspect` 是判定"第三方真实注册"的槽位清单：普通槽就是自己；工厂槽看它真正
 * 承载内容的子槽（`contextMenu.button` 看原版上下文菜单贡献，`workspace.picker`
 * 看目录流洞，`workspace.toast.content` 看 keyed toast 台账）。
 * `anchors` 是原版 DOM 的稳定落点，按顺序取第一个唯一命中。
 */
const SHELL_SLOT_SURFACES = Object.freeze({
	[MODE_SHELL_LEADING]: Object.freeze({
		slot: 'shell.leading',
		inspect: ['shell.leading'],
		anchors: ['[data-shell-leading]']
	}),
	[MODE_SHELL_BOTTOM]: Object.freeze({
		slot: 'shell.bottom',
		inspect: ['shell.bottom'],
		anchors: ['[data-shell-bottom]']
	}),
	[MODE_SHELL_QUOTA_NOTICE]: Object.freeze({
		slot: 'shell.quota-notice',
		inspect: ['shell.quota-notice'],
		anchors: ['[data-shell-overlay] [role="alert"][style*="--dsh-toast-hold"]',
			'[data-shell-overlay] [role="status"]']
	}),
	[MODE_ROOT_SLOT]: Object.freeze({
		slot: 'root',
		inspect: ['root'],
		anchors: ['#root']
	}),
	[MODE_WORKSPACE_PICKER_DIRECTORY_FLOW]: Object.freeze({
		slot: 'workspace.picker.directoryFlow',
		inspect: ['workspace.picker.directoryFlow'],
		anchors: ['[data-shell-overlay] [role="dialog"][aria-modal="true"]',
			'[data-shell-overlay] [role="listbox"]']
	}),
	[MODE_WORKSPACE_TOAST]: Object.freeze({
		slot: 'workspace.toast',
		inspect: ['workspace.toast'],
		anchors: ['body > [role="alert"][style*="--dsh-toast-hold"]',
			'[role="alert"][style*="--dsh-toast-hold"]']
	}),
	[MODE_CONTEXT_MENU_BUTTON]: Object.freeze({
		slot: 'contextMenu.button',
		inspect: ['contextMenu.content', 'contextMenu.icon'],
		anchors: ['[data-context-menu-trigger]']
	}),
	[MODE_WORKSPACE_PICKER]: Object.freeze({
		slot: 'workspace.picker',
		inspect: ['workspace.picker.directoryFlow'],
		anchors: ['[data-shell-overlay] [role="listbox"]',
			'[data-shell-overlay] [data-menu-material]']
	}),
	[MODE_WORKSPACE_TOAST_CONTENT]: Object.freeze({
		slot: 'workspace.toast.content',
		inspect: ['workspace.toast'],
		anchors: ['body > [role="alert"][style*="--dsh-toast-hold"]',
			'[role="alert"][style*="--dsh-toast-hold"]']
	})
});

/**
 * 第三方条目判定：只按台账字段，`@deepseek-ai/` 随包核心与 `dyn/` cordis 半包排除。
 * @param entry - 槽位台账条目。
 * @returns 非随包注册时为 true。
 */
function shellSlotThirdParty(entry) {
	const moduleId = entry !== null && entry !== undefined && typeof entry.module === 'string'
		? entry.module : '';
	const registrant = entry !== null && entry !== undefined && typeof entry.registrant === 'string'
		? entry.registrant : '';
	const value = moduleId.length > 0 ? moduleId : registrant;
	if (value.length === 0) return false;
	if (value.startsWith('dyn/')) return false;
	if (value.startsWith('@deepseek-ai/')) return false;
	return true;
}

/**
 * 现读一个描述里的第三方注册条目数（不缓存，随台账变化即变）。
 * @param ctx - 客户端根上下文。
 * @param descriptor - 槽位描述。
 * @returns 第三方条目数。
 */
function shellSlotRegistrationCount(ctx, descriptor) {
	if (descriptor.slot === 'shell.bottom' || descriptor.slot === 'shell.leading') {
		return shellBarWinner(ctx, descriptor.slot) ? 1 : 0;
	}
	let count = 0;
	for (const name of descriptor.inspect) {
		for (const entry of liveEntries(ctx, name)) {
			if (shellSlotThirdParty(entry)) count += 1;
		}
	}
	return count;
}

// Only the elected single entry owns this surface. A losing registration,
// a missing module or an unrelated portal must not turn on a WebView hit area.
function shellBarWinner(ctx, slot) {
	const entries = liveEntries(ctx, slot);
	if (entries.length !== 1 || !shellSlotThirdParty(entries[0])) return '';
	return typeof entries[0].module === 'string' ? entries[0].module : '';
}

function shellBarGeometry(state, descriptor) {
	const marker = state.marker;
	const winner = shellBarWinner(state.ctx, descriptor.slot);
	if (!winner || !marker?.isConnected || marker.closest('[inert],[hidden],[aria-hidden="true"]')) return null;
	const mounts = marker.querySelectorAll('[data-slot="' + descriptor.slot + '"]');
	if (mounts.length !== 1 || mounts[0].getAttribute('data-plugin') !== winner) return null;
	const owner = mounts[0];
	const box = marker.getBoundingClientRect();
	const controls = [];
	let visible = false;
	const nodes = owner.querySelectorAll('*');
	for (let i = 0; i < Math.min(nodes.length, 256) && controls.length < 32; i++) {
		const node = nodes[i];
		const actionable = node.matches('button,a[href],input,select,textarea,summary,[role="button"],[role="link"],' +
			'[role="tab"],[role="switch"],[role="checkbox"],[contenteditable="true"],[tabindex]:not([tabindex="-1"])');
		if (!actionable && (visible || node.childElementCount || !node.textContent.trim() && !node.matches('img,canvas,svg'))) continue;
		if (node.closest('[inert],[hidden],[aria-hidden="true"]') || node.matches(':disabled,[aria-disabled="true"]')) continue;
		const rect = node.getBoundingClientRect();
		const x = Math.ceil(Math.max(0, box.left, rect.left));
		const y = Math.ceil(Math.max(0, box.top, rect.top));
		const width = Math.floor(Math.min(innerWidth, box.right, rect.right)) - x;
		const height = Math.floor(Math.min(innerHeight, box.bottom, rect.bottom)) - y;
		if (!(width > 0 && height > 0)) continue;
		let hidden = false;
		for (let el = node; el && el !== marker.parentElement; el = el.parentElement) {
			const style = getComputedStyle(el);
			if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
				hidden = true;
				break;
			}
		}
		if (hidden) continue;
		const hit = document.elementFromPoint(x + width / 2, y + height / 2);
		if (!hit || !node.contains(hit)) continue;
		visible = true;
		if (actionable) controls.push({ rect: { x, y, width, height } });
	}
	return visible ? { controls, viewportWidth: innerWidth, viewportHeight: innerHeight } : null;
}

/**
 * 找到该槽唯一的原版根节点。多个命中时只取第一个（同一槽在同一文档里只应有一处
 * 渲染实例）；没有文档 / 选择器抛错都返回 null。
 * @param descriptor - 槽位描述。
 * @returns 原版节点或 null。
 */
function shellSlotAnchor(descriptor) {
	if (typeof document === 'undefined' || document === null) return null;
	for (const selector of descriptor.anchors) {
		try {
			const nodes = document.querySelectorAll(selector);
			if ((descriptor.slot === 'shell.bottom' || descriptor.slot === 'shell.leading') && nodes.length !== 1) return null;
			if (nodes.length > 0) return nodes[0];
		} catch (error) { /* 选择器非法 / 文档换代：继续下一个候选 */ }
	}
	return null;
}

/**
 * 本模式独占的 CSS：藏掉整页，只让带标记的那个原版槽位与它自己的 portal 可见。
 * @param mode - 原生模式名。
 * @returns CSS 文本。
 */
function shellSlotCss(mode) {
	const scope = 'html[' + MODE_ATTR + '="' + mode + '"]';
	const marker = '[' + SHELL_SLOT_MARKER_ATTR + '="' + mode + '"]';
	if (mode === MODE_SHELL_BOTTOM || mode === MODE_SHELL_LEADING) {
		const position = mode === MODE_SHELL_BOTTOM
			? 'bottom:0!important;top:auto!important;width:100%!important;'
			: 'top:50%!important;bottom:auto!important;transform:translateY(-50%)!important;width:max-content!important;';
		return scope + ',' + scope + ' body{background:transparent!important;overflow:hidden!important}' +
			scope + ' body{visibility:hidden!important}' +
			scope + ' ' + marker + '{position:fixed!important;left:0!important;right:auto!important;' +
			'visibility:visible!important;max-width:100vw!important;max-height:100vh!important;' +
			'overflow:auto!important;box-sizing:border-box;background:transparent!important;' + position + '}';
	}
	return [
		scope + '{background:transparent!important}',
		scope + ' body{visibility:hidden!important;background:transparent!important;overflow:hidden!important}',
		scope + ' ' + marker + '{position:fixed!important;left:0!important;top:0!important;right:auto!important;'
			+ 'bottom:auto!important;margin:0!important;z-index:95!important;transform:none!important;'
			+ 'visibility:visible!important;max-width:none!important;max-height:none!important;'
			+ 'box-sizing:border-box;display:flex;flex-direction:column;align-items:flex-start;'
			+ 'gap:4px;width:max-content;max-width:100vw;overflow:visible}',
		scope + ' ' + marker + '>*{min-width:0}',
		// 原版 portal 直挂 body：只放行真正的浮层锚点，避免把整页其它东西一起点亮。
		scope + ' [role="alert"][style*="--dsh-toast-hold"],'
			+ scope + ' [role="dialog"][aria-modal="true"],'
			+ scope + ' [role="listbox"],'
			+ scope + ' [role="menu"],'
			+ scope + ' [data-menu-material]{visibility:visible!important;z-index:100!important}'
	].join('');
}

const MODE_SIDEBAR_SLOT = 'sidebar-slot';
/** 原版 renderer 给每个 slot 渲染点打的稳定锚点：`[data-slot="<slotId>"]`。 */
const SIDEBAR_SLOT_ATTR = 'data-slot';
const SIDEBAR_SLOT_SCOPE = 'html[data-dshm-native-plugin-surface="' + MODE_SIDEBAR_SLOT + '"]';

/**
 * 原生在 document start 写入「要投影的侧栏槽位 id」的全局名（仅 sidebar-slot 模式读）。
 * 只接受本插件负责转正的侧栏槽位白名单；其它字符串一律视为未知槽位，不初始化投影。
 */
const SIDEBAR_SLOT_GLOBAL = '__DSHM_NATIVE_PLUGIN_SURFACE_SLOT_ID__';
/**
 * 逐会话行槽位的真实会话绑定（仅 sidebar-slot 模式读）。
 *
 * 【为什么需要】`sidebar.workspaces.session.row.action` / `sidebar.session.row.*` 是
 * **每行一份**的 list 槽位：页面上有 N 个同名锚点，只按槽名扫描永远"歧义"。原版把它们
 * 渲染在 `[data-row-key="session:<id>"]` 这一行里，因此宿主必须给出本行的真实 sessionId，
 * 页面才能取到唯一锚点；没有绑定就不猜。
 */
const SIDEBAR_SLOT_SESSION_GLOBAL = '__DSHM_NATIVE_PLUGIN_SURFACE_SLOT_SESSION__';
/** 必须按会话行绑定的四个 row 槽位（与 ArkTS 侧 DESKTOP_SIDEBAR_SESSION_SLOT_IDS 同源）。 */
const SIDEBAR_SESSION_SLOT_IDS = ['sidebar.workspaces.session.row.action','sidebar.session.row.leading','sidebar.session.row.trailing','sidebar.session.row.hover'];
/** 原版会话行的稳定身份锚点：`data-row-key="session:<sessionId>"`。 */
const SIDEBAR_ROW_KEY_ATTR = 'data-row-key';
const SIDEBAR_SESSION_ROW_PREFIX = 'session:';

/**
 * 本插件负责转正的 15 个**真实**侧栏槽位 → 该槽位的**内置 owner 包名**（去掉 `@deepseek-ai/` 前缀）。
 *
 * 【为什么不是 `sidebar.files.*` / `sidebar.panel.*`】那些名字在原版核心是
 * `SlotFactoryMap` 的 **Factory 定义**（`registerFactory`，同一名字只允许一个定义），
 * 不是 `SlotMap` 的可注册槽位；`ctx.slots.entriesOfSlot(name)` 对它们永远为空。
 * 第三方真正能注册的是 Factory **声明出来的子槽位**：
 *   · `sidebar.panel.icon`  → `sidebar.panellist`
 *   · `sidebar.panel.trailing` → `sidebar.panellist.trailing`
 * 以及 `ui-workspace` 声明在 `sidebar.workspaces` 下的三个 row 槽位。
 *
 * 判「第三方真实注册」时不看包名白名单，只看条目的 `module` 是否属于**原版核心包**：
 * `@deepseek-ai/...`、`dsh-client-ui-*`、`dsh-experimental-*` 都是随包官方内容（含与槽位
 * 内置 owner 不同的其它官方包：`sidebar.workspaces` 由 ui-workspace 注册、
 * `sidebar.settings` / `sidebar.toggle.badge` 由 settings-general 注册、侧栏面板行由多个
 * 官方面板包注册），不算第三方；`dyn/<pluginId>` 的 cordis 客户端半包与其它模块都算
 * 真实第三方注册。条目没有 `module` 时视为真实注册（槽位台账里确实存在这一条），不造空信号。
 */
/** 根 `sidebar` 槽：第三方接管时锚点里是整棵第三方侧栏组件，没有 `[data-slot-item]` 可数。 */
const SIDEBAR_ROOT_SLOT = 'sidebar';

const SIDEBAR_SLOT_OWNERS = {
	// 根 `sidebar` 槽（single / scope root）：第三方可以**整体接管整列侧栏**。ui-sidebar 自己
	// 的注册永远是原版侧栏，不算接管；只有台账里出现真实第三方条目时才算（旁边的 root 槽是
	// 整树接管，不能混算成 sidebar）。
	'sidebar': 'dsh-client-ui-sidebar',
	'sidebar.brand.mark': 'dsh-client-ui-sidebar',
	'sidebar.brand.name': 'dsh-client-ui-sidebar',
	'sidebar.toggle.badge': 'dsh-client-ui-sidebar',
	'sidebar.panellist': 'dsh-client-ui-sidebar',
	'sidebar.panellist.trailing': 'dsh-client-ui-sidebar',
	'sidebar.panellist.actions': 'dsh-client-ui-sidebar',
	'sidebar.session.action': 'dsh-client-ui-sidebar',
	'sidebar.workspaces': 'dsh-client-ui-sidebar',
	'sidebar.workspaces.directoryFlow': 'dsh-client-ui-workspace',
	'sidebar.workspaces.session.row.action': 'dsh-client-ui-workspace',
	'sidebar.settings': 'dsh-client-ui-sidebar',
	'sidebar.footer.action': 'dsh-client-ui-sidebar',
	'sidebar.session.row.leading': 'dsh-client-ui-workspace',
	'sidebar.session.row.trailing': 'dsh-client-ui-workspace',
	'sidebar.session.row.hover': 'dsh-client-ui-workspace'
};

/**
 * 五个**工厂槽**（原版 `SlotFactoryMap` 里由 `registerFactory` 声明的定义，不是
 * `SlotMap` 可注册槽位）：`ctx.slots.entriesOfSlot(name)` 对它们永远为空，只能按
 * **factory 定义来源**判定第三方，绝不能按槽位台账去查（查了必然空，会被误判成
 * "没有贡献"从而把原版右坞整块丢掉）。
 *
 *   · `sidebar.files.navigator` / `sidebar.files.navigator.toggle` / `sidebar.files.tree`
 *     —— 原版 `FilesBody`（`FilesBody.tsx:72`）、`PreviewFrame`（`PreviewFrame.tsx:29/34`）、
 *     `FileNavigator`（`FileNavigator.tsx:414/421`）的**真实右坞工厂**：它们就是右侧坞
 *     "文件"页签自己的渲染点，所以原生在 right-dock 区按原版 DOM 露出即可，不重画。
 *   · `sidebar.panel.icon` / `sidebar.panel.trailing` —— 原版 `SidebarRoot` 面板行
 *     （`SidebarRoot.tsx:87/94`）里 `renderFactorySlot('sidebar.panel.icon', { id, ... })`
 *     的真实落点：**每个面板行一份**，必须按面板 id 逐行区分，不能整列当成一个锚点。
 */
const SIDEBAR_FACTORY_SLOT_IDS = [
	'sidebar.files.navigator',
	'sidebar.files.navigator.toggle',
	'sidebar.files.tree',
	'sidebar.panel.icon',
	'sidebar.panel.trailing'
];

/**
 * 面板行工厂槽：原版把它们渲染在 `sidebar.panellist` 的**每个第三方面板行**里，
 * 因此投影时必须按面板锁定到唯一一行（见 `sidebarPanelRowAnchor`）。
 */
const SIDEBAR_PANEL_ROW_FACTORY_IDS = ['sidebar.panel.icon', 'sidebar.panel.trailing'];

/**
 * 面板行工厂槽 → 它真正的**注册来源 list 槽**（原版 `PanelRow` 用 `renderFactorySlot`
 * 渲染，工厂 `children` 声明的就是这两个 list 槽：`contract/slots.ts:29/36`）。
 *
 * 判「真实贡献」只看来源 list 里**这个面板 id** 的第三方条目：官方 factory 定义
 * （ui-sidebar `index.ts:88-99` 的 `registerFactory`）永远是原版默认实现，**不要求**第三方
 * 替换它；官方工厂里第三方声明的子项照原样保留在锚点里，不裁剪、不重画。
 */
const SIDEBAR_PANEL_FACTORY_SOURCES = {
	'sidebar.panel.icon': 'sidebar.panellist',
	'sidebar.panel.trailing': 'sidebar.panellist.trailing'
};

/** 面板行工厂槽的来源 list 槽名（不在表里时为空串）。 */
function sidebarPanelFactorySource(slotId) {
	return Object.prototype.hasOwnProperty.call(SIDEBAR_PANEL_FACTORY_SOURCES, slotId)
		? SIDEBAR_PANEL_FACTORY_SOURCES[slotId] : '';
}

/** 右坞工厂槽：原版右侧坞页签自己渲染，legacy `right-dock` 面只读它们的真实几何。 */
const SIDEBAR_RIGHT_DOCK_FACTORY_IDS = [
	'sidebar.files.navigator',
	'sidebar.files.navigator.toggle',
	'sidebar.files.tree'
];

/** 某个槽名是不是本插件识别的**工厂槽**（工厂槽不能进 `entriesOfSlot` 分支）。 */
function isSidebarFactorySlot(name) {
	return SIDEBAR_FACTORY_SLOT_IDS.indexOf(name) >= 0;
}

/** 本页给**选中的那一份**工厂锚点打的专用标记（工厂槽每处渲染一份，不能整列放行）。 */
const SIDEBAR_SLOT_TARGET_ATTR = 'data-dshm-native-sidebar-slot';
/** 工厂槽在真实 DOM 里的包装锚点属性：`<Anchor data-plugin data-slot-factory="<槽名>">`。 */
const SIDEBAR_FACTORY_ATTR = 'data-slot-factory';
/** 工厂槽里第三方条目自己的包装：`<Anchor data-plugin data-slot-factory-children="...">`。 */
const SIDEBAR_FACTORY_CHILD_ATTR = 'data-slot-factory-children';
/** 工厂包装里第三方子项可能落在的三处原版出口锚点（子项 / 工厂子项 / 分组子项）。 */
const SIDEBAR_FACTORY_CHILD_ATTRS = [SIDEBAR_FACTORY_CHILD_ATTR, 'data-slot-item', 'data-slot-children'];
/** 原版面板行的按钮锚点：`<button class="panelRow" aria-label={面板名}>`。 */
const SIDEBAR_PANEL_ROW_SELECTOR = 'button[aria-label]';

/**
 * 工厂定义的模块 id（`module` / `registrant` / `owner`，取第一个非空串）。
 * @param definition - factory 定义或台账条目。
 * @returns 模块 id（缺失为空串）。
 */
function sidebarFactoryModule(definition) {
	if (definition === null || definition === undefined || typeof definition !== 'object') return '';
	for (const field of ['module', 'registrant', 'owner']) {
		const value = definition[field];
		if (typeof value === 'string' && value.trim().length > 0) return value.trim();
	}
	return '';
}

/**
 * 现读一个**工厂槽**的真实定义（只读 `ctx.slots.factory(name)`，绝不用
 * `entriesOfSlot` / `entries`：那两条对工厂名永远为空，用它们判定就等于宣称
 * "原版右坞没有贡献"）。
 * @param ctx - 客户端根上下文。
 * @param name - 工厂槽名（必须在白名单内）。
 * @returns 定义对象（无定义 / 读数缺失为 null）。
 */
function readSidebarFactoryDefinition(ctx, name) {
	if (!isSidebarFactorySlot(name)) return null;
	const slots = ctx !== null && ctx !== undefined ? ctx.slots : null;
	if (slots === null || slots === undefined) return null;
	const read = slots.factory;
	if (typeof read !== 'function') return null;
	try {
		const value = read.call(slots, name);
		if (value !== null && value !== undefined && typeof value === 'object') return value;
	} catch (error) { /* 定义尚未登记者：交给下一拍 */ }
	return null;
}

/**
 * 工厂槽第三方判定：定义来源模块不是随包官方内容才算真实第三方贡献。
 * 官方 factory 定义（`@deepseek-ai/` / `dsh-client-ui-*` / `dsh-experimental-*`）永远
 * 是原版自己的默认实现，不算第三方 —— 没有第三方时原生保留官方原生。
 * @param definition - factory 定义。
 * @returns 非随包定义时为 true。
 */
function sidebarFactoryThirdParty(definition) {
	const moduleId = sidebarFactoryModule(definition);
	if (moduleId.length === 0) return false;
	if (moduleId.startsWith('dyn/')) return true;
	const name = sidebarSlotModuleName({ module: moduleId });
	if (moduleId.startsWith('@deepseek-ai/')) return false;
	if (name.startsWith('dsh-client-ui-') || name.startsWith('dsh-experimental-')) return false;
	return true;
}

/** 预检顺序：固定为上面的注册顺序，页面只回报真实命中的槽位。 */
// 预检清单：15 个真实槽 + 两个面板行工厂；右坞文件工厂只作右坞证明，不进侧栏槽位预检。
const SIDEBAR_SLOT_HIT_IDS = Object.keys(SIDEBAR_SLOT_OWNERS).concat(SIDEBAR_PANEL_ROW_FACTORY_IDS);

/** 侧栏槽位投影状态（每次 `apply()` 重建；不跨模式复用）。 */
const sidebarSlot = {
	ctx: null,
	slotId: '',
	session: '',
	panel: '',
	registrations: [],
	/** 当前打了专用标记的那一份工厂锚点（换面板 / 换页时要摘干净）。 */
	target: null,
	/** 逐会话行槽位：已尝试点开过的折叠工作区分组 key，避免轮询重复点击又折回去。 */
	expandedGroups: new Set(),
	/** 窄屏抽屉侧栏列 inert 守卫的同步函数（仅本模式使用）。 */
	syncInert: null
};

/** 读取原生要投影的侧栏槽位 id；不在白名单里的值一律返回空串。 */
function readSidebarSlotId() {
	const value = globalThis[SIDEBAR_SLOT_GLOBAL];
	if (typeof value !== 'string') return '';
	const id = value.trim();
	// 侧栏槽位面只投影真实 SlotMap 槽与面板行工厂；右坞文件工厂只作右坞证明，这里一律拒绝。
	if (SIDEBAR_PANEL_ROW_FACTORY_IDS.indexOf(id) >= 0) return id;
	return Object.prototype.hasOwnProperty.call(SIDEBAR_SLOT_OWNERS, id) ? id : '';
}

/**
 * 读取原生要投影的会话行槽位的真实 sessionId。
 * 只在槽位本身是 row 槽位时返回非空；面板级槽位 / 非法字符 / 超长一律返回空串。
 * @returns 已裁剪的 sessionId（空串 = 不按会话绑定）。
 */
function readSidebarSlotSession(slotId) {
	if (SIDEBAR_SESSION_SLOT_IDS.indexOf(slotId) < 0) return '';
	const value = globalThis[SIDEBAR_SLOT_SESSION_GLOBAL];
	if (typeof value !== 'string') return '';
	const id = value.trim();
	if (id.length === 0 || id.length > 128) return '';
	for (let i = 0; i < id.length; i++) {
		const code = id.charCodeAt(i);
		if (code < 0x20 || code === 0x7f) return '';
	}
	return id;
}

/** 条目 module → 可比较的裸包名（`@deepseek-ai/x` / `@deepseek-ai/x/sub` → `x`）。 */
function sidebarSlotModuleName(entry) {
	const moduleId = entry !== null && entry !== undefined && typeof entry.module === 'string'
		? entry.module.trim() : '';
	if (moduleId.length === 0) return '';
	if (moduleId.startsWith('@deepseek-ai/')) {
		const rest = moduleId.slice('@deepseek-ai/'.length);
		const slash = rest.indexOf('/');
		return slash >= 0 ? rest.slice(0, slash) : rest;
	}
	return moduleId;
}

/**
 * 现读某个侧栏槽位的**真实注册**（只读 `ctx.slots` 台账，不抓 DOM 文本）。
 *
 * 每条给 `{id, owner, module}`：`id` 取条目声明里的 id/key/kind（只用于原生诊断与去重），
 * `owner` 是该槽位的内置 owner，`module` 是注册模块 id。只保留第三方条目：
 * `module` 非空且等于内置 owner 的条目是原生侧栏自己的内容，不算「第三方真实注册」。
 *
 * @param ctx - 客户端根上下文。
 * @param slotId - 已校验的侧栏槽位 id。
 * @returns 第三方注册行（按台账顺序，永不为 null）。
 */
function readSidebarSlotRegistrations(ctx, slotId) {
	if (slotId.length === 0 || !ctx || !ctx.slots) return [];
	// 面板行工厂槽：贡献来自**来源 list 槽**里对应面板的第三方条目（官方 factory 定义本身
	// 不是第三方，也不要求第三方替换它）。预检阶段还没有目标面板 id：来源 list 里只要真有
	// 第三方条目就算命中；挂载阶段再按注入的面板 id 精确过滤。
	if (SIDEBAR_PANEL_ROW_FACTORY_IDS.indexOf(slotId) >= 0) {
		const rows = readSidebarListRegistrations(ctx, sidebarPanelFactorySource(slotId));
		const panelId = readSidebarSlotPanel(slotId);
		return panelId.length === 0 ? rows : rows.filter((row) => row.id === panelId);
	}
	// 右坞工厂槽：走 factory 定义（`entriesOfSlot` 对工厂名永远为空，不能查）。
	if (isSidebarFactorySlot(slotId)) {
		const definition = readSidebarFactoryDefinition(ctx, slotId);
		if (definition === null || !sidebarFactoryThirdParty(definition)) return [];
		const moduleId = sidebarFactoryModule(definition);
		return [{ id: slotId, owner: moduleId, module: moduleId }];
	}
	return readSidebarListRegistrations(ctx, slotId);
}

/**
 * 台账条目是不是**随包官方内容**（不是第三方贡献）。
 *
 * 判定口径与槽位预检完全同一把尺：`@deepseek-ai/...`、`dsh-client-ui-*`、
 * `dsh-experimental-*` 以及槽位内置 owner 自己的注册都是原版（官方工厂 / 官方面板行）；
 * `dyn/<pluginId>` 客户端半包与其它模块都算真实第三方。`module` 缺失时不当作官方抹掉
 * （台账里确实有这一条注册，不能造空信号）。
 *
 * @param entry - 台账条目。
 * @param owner - 该槽位的内置 owner 包名（可缺省）。
 * @returns 随包官方内容时为 true。
 */
function sidebarListEntryStock(entry, owner) {
	const moduleId = entry !== null && entry !== undefined && typeof entry.module === 'string'
		? entry.module : '';
	const moduleName = sidebarSlotModuleName(entry);
	return moduleName.length > 0 && (moduleId.startsWith('@deepseek-ai/')
		|| moduleName.startsWith('dsh-client-ui-') || moduleName.startsWith('dsh-experimental-')
		|| moduleName === owner);
}

/**
 * 一个真实 `SlotMap` 槽位的第三方注册行（面板行工厂槽也复用这里读来源 list）。
 * @param ctx - 客户端根上下文。
 * @param slotId - 已校验的槽位 id。
 * @returns 第三方注册行（按台账顺序，永不为 null）。
 */
function readSidebarListRegistrations(ctx, slotId) {
	if (slotId.length === 0 || !ctx || !ctx.slots) return [];
	const owner = SIDEBAR_SLOT_OWNERS[slotId];
	const rows = [];
	const seen = new Set();
	for (const entry of liveEntries(ctx, slotId)) {
		if (entry === null || entry === undefined) continue;
		const options = entry.options !== undefined ? entry.options : undefined;
		let id = '';
		if (options !== undefined) {
			if (typeof options.id === 'string') id = options.id;
			else if (typeof options.key === 'string') id = options.key;
			else if (typeof options.kind === 'string') id = options.kind;
		}
		const moduleId = typeof entry.module === 'string' ? entry.module : '';
		// 官方内容（可能来自与槽位 owner 不同的另一个核心包）不算第三方；
		// 空 module 的条目仍按"台账里确实有这一条"算真实注册。
		if (sidebarListEntryStock(entry, owner)) continue;
		const key = id.length > 0 ? id : (moduleId.length > 0 ? moduleId + ':' + rows.length : 'row:' + rows.length);
		if (seen.has(key)) continue;
		seen.add(key);
		rows.push({ id: key, owner: owner, module: moduleId });
	}
	return rows;
}

/**
 * 一次预检：只读 `ctx.slots` 台账，把**确实有第三方注册**的侧栏槽位 id 一次带回原生。
 *
 * 这是"禁止默认起 15 个 WebView"的入口：常驻设置自举面（已有的一块同源 ArkWeb）在
 * 快照里带上这份清单，原生只给命中的槽位挂 `DesktopSidebarSlotMount`；没有命中的槽位
 * 连 WebView 都不创建。
 * @param ctx - 客户端根上下文。
 * @returns 命中槽位 id 清单（固定顺序，无重复）。
 */
function readSidebarSlotHits(ctx) {
	const hits = [];
	for (const slotId of SIDEBAR_SLOT_HIT_IDS) {
		if (readSidebarSlotRegistrations(ctx, slotId).length > 0) hits.push(slotId);
	}
	return hits;
}

/**
 * 面板 id 是否可作**原版面板行**的真实身份（与 `readSidebarSlotPanel` 读注入面板 id 的
 * 边界同界：非空、≤96、无控制字符）。台账里既无 `id` 也无 `key` 的条目没有可锚定的面板
 * 身份，不能拿来当行键。
 * @param panelId - 候选面板 id（原样，不裁剪：下游按 aria-label 精确比对台账 id）。
 * @returns 可用时为 true。
 */
function sidebarPanelIdUsable(panelId) {
	if (typeof panelId !== 'string') return false;
	if (panelId.length === 0 || panelId.length > 96) return false;
	for (let i = 0; i < panelId.length; i++) {
		const code = panelId.charCodeAt(i);
		if (code < 0x20 || code === 0x7f) return false;
	}
	return true;
}

/**
 * 现读一个面板行来源 list 槽里**真有第三方工厂子内容**的面板 id 集合。
 *
 * `sidebar.panel.icon` / `sidebar.panel.trailing` 是**工厂槽**（`registerFactory` 定义），
 * 工厂 `children` 声明的才是这两个 list 槽；因此"这一行有没有第三方图标/尾部内容"只能
 * 从来源 list 里**该面板 id 的第三方条目**读，绝不能去 `entriesOfSlot('sidebar.panel.icon')`
 * 查（那永远为空，会把真有内容的行误判成空）。
 *
 * @param ctx - 客户端根上下文。
 * @param slotId - 来源 list 槽名（必须在 `SIDEBAR_SLOT_OWNERS` 里）。
 * @returns 面板 id 集合（按台账顺序，去重；无第三方时为空集）。
 */
function sidebarPanelThirdPartyIds(ctx, slotId) {
	const ids = new Set();
	if (slotId.length === 0 || ctx === null || ctx === undefined || !ctx.slots) return ids;
	const owner = SIDEBAR_SLOT_OWNERS[slotId];
	for (const entry of liveEntries(ctx, slotId)) {
		if (entry === null || entry === undefined) continue;
		if (sidebarListEntryStock(entry, owner)) continue;
		const options = entry.options !== undefined ? entry.options : undefined;
		const raw = options !== undefined && typeof options.id === 'string' ? options.id
			: (options !== undefined && typeof options.key === 'string' ? options.key : '');
		if (!sidebarPanelIdUsable(raw)) continue;
		ids.add(raw);
	}
	return ids;
}

const SIDEBAR_DSHM_MODULE = '@deepseek-ai/dshm-remote-pc-entry';
const SIDEBAR_DSHM_PANELS = new Set(['dshm-device-control', 'dshm-floating-ball']);

/**
 * Keep only active winners for the two native DSHM launchers. An inspection
 * ledger can contain disabled or shadowed registrations and cannot grant them.
 */
function sidebarDshmMainKeys(ctx) {
	const keys = new Set();
	try {
		const conflicts = new Set();
		for (const entry of ctx.slots.entriesOfSlot(MAIN_SLOT)) {
			const key = entry?.options?.key;
			if (!SIDEBAR_DSHM_PANELS.has(key)) continue;
			if (entry.module !== SIDEBAR_DSHM_MODULE || keys.has(key)) conflicts.add(key);
			else keys.add(key);
		}
		for (const key of conflicts) keys.delete(key);
	} catch (_) { keys.clear(); }
	return keys;
}

/**
 * Re-read the live panel list once per settings snapshot, including labels
 * and late registrations. No new subscription, WebView, or extra polling.
 * Only third-party contributions can cause icon or trailing projections.
 */
function readSidebarPanelSlots(ctx, officialOnly = false) {
	if (!ctx?.slots || readSidebarSlotRegistrations(ctx, SIDEBAR_ROOT_SLOT).length > 0) return [];
	let rows;
	let winners = false;
	try {
		rows = ctx.slots.entriesOfSlot(PANEL_LIST_SLOT);
		winners = Array.isArray(rows);
	} catch (_) { /* Older ledgers still expose third-party contributions. */ }
	if (!winners) rows = liveEntries(ctx, PANEL_LIST_SLOT);
	const trailingIds = officialOnly ? new Set() : sidebarPanelThirdPartyIds(ctx, sidebarPanelFactorySource('sidebar.panel.trailing'));
	const candidates = new Map();
	let mainKeys;
	for (const entry of rows) {
		const options = entry?.options;
		const id = typeof options?.id === 'string' ? options.id : options?.key;
		if (!sidebarPanelIdUsable(id) || id !== id.trim() || (officialOnly && !SIDEBAR_DSHM_PANELS.has(id))) continue;
		if (candidates.has(id)) {
			if (SIDEBAR_DSHM_PANELS.has(id)) candidates.set(id, null);
			continue;
		}
		if (SIDEBAR_DSHM_PANELS.has(id)) {
			if (!winners || options.id !== id || entry.module !== SIDEBAR_DSHM_MODULE) {
				candidates.set(id, null);
				continue;
			}
			mainKeys ??= sidebarDshmMainKeys(ctx);
			if (!mainKeys.has(id)) continue;
		}
		const icon = !sidebarListEntryStock(entry, SIDEBAR_SLOT_OWNERS[PANEL_LIST_SLOT]);
		const trailing = trailingIds.has(id);
		if (!icon && !trailing && !SIDEBAR_DSHM_PANELS.has(id)) continue;
		const label = SIDEBAR_DSHM_PANELS.has(id) ? resolveLabel(entry).trim() : sidebarPanelRowLabel(entry);
		if (!label) continue;
		candidates.set(id, { order: Number.isFinite(options.order) ? options.order : 0,
			row: { panelId: id, icon, trailing, label } });
	}
	return Array.from(candidates.values()).filter(Boolean)
		.sort((a, b) => a.order - b.order).map(item => item.row);
}

/**
 * Forge 评审页预检：与 `evaluateForgeReview` 同一把双闸门（槽位真实注册 + `main` 有
 * `forge-review` key）。常驻设置自举面在快照里带回它，原生据此决定会话标题菜单里
 * 是否露出 Forge 入口；未注册时入口不出现，也不创建任何评审页 ArkWeb。
 * @param ctx - 客户端根上下文。
 * @returns 是否具备真实注册与 main key。
 */
function readForgeReviewHit(ctx) {
	try {
		return liveEntries(ctx, FORGE_REVIEW_SLOT).length > 0
			&& readMainKeys(ctx).has(FORGE_REVIEW_PANEL);
	} catch (error) {
		return false;
	}
}

/**
 * 把原版槽位锚点固定到宿主左上角、宽度取原生侧栏条宽。
 * 锚点内容由原版 renderer 在**真实侧栏位置**渲染，这里只做"露出"，不重画、不换 props。
 * @param marker - 唯一的 `[data-slot="<id>"]` 锚点。
 */
function pinSidebarSlotWidth(marker) {
	const width = Number(globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SIDEBAR_WIDTH__);
	const style = marker !== null && marker !== undefined ? marker.style : null;
	if (!Number.isFinite(width) || width <= 0 || style === undefined || style === null) return;
	style.setProperty('width', Math.round(width) + 'px', 'important');
	style.setProperty('right', 'auto', 'important');
}

/**
 * 侧栏槽位投影 CSS：只隐藏应用外壳的可见性（保留布局与 React 绑定），
 * 再把原版 renderer 打出的 `[data-slot="<slotId>"]` 锚点放行并固定到左上角。
 *
 * 与页脚同一条纪律：**不** `body{visibility:hidden}` —— 第三方内容可能把菜单 / 弹层
 * portal 到 body；藏掉 body 会连原版浮层一起丢失。锚点自身仍是原版 DOM，主题、交互、
 * Host 语义全部照旧。
 * @param slotId - 已校验的槽位 id。
 * @returns 一段只作用于该模式的 CSS 文本。
 */
function sidebarSlotCss(slotId, sessionId) {
	// 工厂槽在页面上有 N 份（每个面板行一份 / 右坞每个页签一份），必须只放行本页选中的那一份。
	const target = isSidebarFactorySlot(slotId)
		? SIDEBAR_SLOT_SCOPE + ' #root [' + SIDEBAR_SLOT_TARGET_ATTR + '="' + slotId + '"]'
		: SIDEBAR_SLOT_SCOPE + ' #root [' + SIDEBAR_SLOT_ATTR + '="' + slotId + '"]';
	const boundSession = typeof sessionId === 'string' ? sessionId : '';
	const guardAnchor = isSidebarFactorySlot(slotId)
		? '[' + SIDEBAR_SLOT_TARGET_ATTR + '="' + slotId + '"],[' + SIDEBAR_FACTORY_ATTR + '="' + slotId + '"]'
		: '[' + SIDEBAR_SLOT_ATTR + '="' + slotId + '"]';
	// 会话行槽位：动作条是行内小件，按内容宽度、不换行、可命中（面板级槽位不加这条）。
	const sessionRule = boundSession.length > 0
		? target + '{width:auto!important;max-width:100%!important;white-space:nowrap!important;'
			+ 'pointer-events:auto!important;}'
		: '';
	return [
		sidebarDrawerColumnRule(SIDEBAR_SLOT_SCOPE, guardAnchor),
		SIDEBAR_SLOT_SCOPE + '{background:transparent!important}',
		SIDEBAR_SLOT_SCOPE + ' body{background:transparent!important;margin:0!important;overflow:hidden!important}',
		SIDEBAR_SLOT_SCOPE + ' #root{visibility:hidden!important}',
		target + '{position:fixed!important;left:0!important;top:0!important;right:auto!important;bottom:auto!important;'
			+ 'margin:0!important;padding:0!important;display:block!important;min-width:0!important;'
			+ 'max-width:none!important;max-height:none!important;overflow:visible!important;z-index:85!important;'
			+ 'visibility:visible!important;background:transparent!important;border:0!important;'
			+ 'box-shadow:none!important;box-sizing:border-box;}',
		sessionRule
	].join('');
}

/**
 * 对齐一次真实状态：注册数、原版锚点、标记与实测尺寸。
 * 未注册 / 锚点不在 / 量不到尺寸都保持 `ready=false`（原生据此不遮挡）。
 * @param state - 本模式的可见状态。
 * @param descriptor - 槽位描述。
 * @returns 是否有可见字段变化。
 */
function refreshShellSlot(state, descriptor) {
	let changed = false;
	const count = shellSlotRegistrationCount(state.ctx, descriptor);
	if (state.registered !== count) {
		state.registered = count;
		changed = true;
	}
	if (count === 0) {
		if (state.marker !== null) clearShellSlotMarker(state);
		if (state.ready !== false) { state.ready = false; changed = true; }
		if (state.width !== 0) { state.width = 0; changed = true; }
		if (state.height !== 0) { state.height = 0; changed = true; }
		if (state.error !== 'shell-slot-unregistered') {
			state.error = 'shell-slot-unregistered';
			changed = true;
		}
		return changed;
	}
	const marker = shellSlotAnchor(descriptor);
	if (marker === null) {
		if (state.marker !== null) clearShellSlotMarker(state);
		if (state.ready !== false) { state.ready = false; changed = true; }
		if (state.width !== 0) { state.width = 0; changed = true; }
		if (state.height !== 0) { state.height = 0; changed = true; }
		if (state.error !== 'shell-slot-not-visible') {
			state.error = 'shell-slot-not-visible';
			changed = true;
		}
		return changed;
	}
	if (state.marker !== marker) {
		if (state.marker !== null) clearShellSlotMarker(state);
		state.marker = marker;
		try {
			marker.setAttribute(SHELL_SLOT_MARKER_ATTR, state.mode);
		} catch (error) { /* 节点已换：下一拍再对 */ }
		changed = true;
	} else {
		// React 重渲染可能抹掉属性：现读时补回，不依赖观察器。
		try {
			if (marker.getAttribute(SHELL_SLOT_MARKER_ATTR) !== state.mode) {
				marker.setAttribute(SHELL_SLOT_MARKER_ATTR, state.mode);
			}
		} catch (error) { /* 同上 */ }
	}
	let width = 0;
	let height = 0;
	try {
		const rect = marker.getBoundingClientRect();
		width = Number.isFinite(rect.width) ? Math.ceil(rect.width) : 0;
		height = Number.isFinite(rect.height) ? Math.ceil(rect.height) : 0;
	} catch (error) {
		width = 0;
		height = 0;
	}
	if (state.width !== width) { state.width = width; changed = true; }
	if (state.height !== height) { state.height = height; changed = true; }
	const ready = width > 0 && height > 0;
	if (state.ready !== ready) { state.ready = ready; changed = true; }
	const nextError = ready ? '' : 'shell-slot-unmeasured';
	if (state.error !== nextError) { state.error = nextError; changed = true; }
	return changed;
}

/** 摘掉本模式戴在节点上的标记（只摘值精确等于本模式的那一个）。 */
function clearShellSlotMarker(state) {
	const marker = state.marker;
	state.marker = null;
	if (marker === null || marker === undefined) return;
	try {
		if (marker.getAttribute(SHELL_SLOT_MARKER_ATTR) === state.mode) {
			marker.removeAttribute(SHELL_SLOT_MARKER_ATTR);
		}
	} catch (error) { /* 节点已随换代移除 */ }
}

/** 本模式的快照：每次轮询现读，原生只依赖 `ready` 与尺寸。 */
function shellSlotSnapshot(state, descriptor) {
	refreshShellSlot(state, descriptor);
	if (state.ready && (state.mode === MODE_SHELL_BOTTOM || state.mode === MODE_SHELL_LEADING)) {
		let geometry = null;
		try { geometry = shellBarGeometry(state, descriptor); } catch (_) { /* Detached or changing document. */ }
		if (!geometry) {
			return { mode: state.mode, slot: state.slot, registered: state.registered, ready: false,
				width: 0, height: 0, controls: [], error: 'shell-slot-not-interactive' };
		}
		return { mode: state.mode, slot: state.slot, registered: state.registered, ready: true,
			width: state.width, height: state.height, error: '', ...geometry };
	}
	return {
		mode: state.mode,
		slot: state.slot,
		registered: state.registered,
		ready: state.ready === true,
		error: state.ready === true ? '' : state.error,
		width: state.width,
		height: state.height
	};
}

// The launcher and its bottom panel are two official registrations from one
// Inspector client. Never build a second panel, invoke a command or read a tab's
// data. The approved client exposes only a live boolean on the launcher entry.
const INSPECTOR_MODULE = '@deepseek-ai/dsh-experimental-inspector';
const INSPECTOR_TAB = 'devtools.bottom.tab';
const INSPECTOR_ROLE = 'data-dshm-inspector-visible';

function inspectorOwner(ctx) {
	if (globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ !== MODE_SHELL_SLOTS ||
		globalThis.__DSHM_NATIVE_SHELL_INSPECTOR_ELIGIBLE__ !== true || window.top !== window) return null;
	const bottom = slotWinningEntries(ctx, 'shell.bottom', 'single');
	if (bottom.length !== 1 || bottom[0].module !== INSPECTOR_MODULE) return null;
	const spec = bottom[0].children?.[INSPECTOR_TAB];
	if (spec?.kind !== 'list' || spec.scope !== 'root') return null;
	const launchers = slotWinningEntries(ctx, 'shell.overlay', 'list')
		.filter(entry => entry.options?.id === 'experimental-inspector.launcher');
	if (launchers.length !== 1 || launchers[0].module !== INSPECTOR_MODULE) return null;
	const inject = launchers[0].inject;
	if (typeof inject !== 'function' || typeof Object.getOwnPropertyDescriptor(inject, 'dshmAccepted')?.get !== 'function'
		|| inject.dshmAccepted !== true) return null;
	const tabs = slotWinningEntries(ctx, INSPECTOR_TAB, 'list');
	const ids = new Set();
	let external = false;
	for (const tab of tabs) {
		const id = tab.options?.id;
		if (typeof id !== 'string' || !id || id === 'nodejs' || ids.has(id)) return null;
		ids.add(id);
		if (isThirdPartyModule(tab.module) && isExternalWebModule(tab.module)) external = true;
	}
	if (!external) return null;
	const only = selector => {
		const list = document.querySelectorAll(selector);
		return list.length === 1 && list[0].isConnected ? list[0] : null;
	};
	const host = only('[data-shell-bottom]');
	const panel = only('[data-inspector-panel]');
	const button = only('[data-dshm-inspector-launcher]');
	const mount = only('[data-slot="shell.bottom"]');
	const overlay = only('[data-shell-overlay]');
	if (!panel || !host || !button || !mount || !overlay ||
		mount.getAttribute('data-plugin') !== INSPECTOR_MODULE || !host.contains(mount) ||
		panel.closest('[data-slot]') !== mount || host.parentElement !== overlay.parentElement ||
		!button.matches('button[aria-haspopup="menu"]') || !overlay.contains(button) ||
		button.closest('[data-slot]')?.getAttribute('data-slot') !== 'shell.overlay' ||
		button.closest('[data-slot-item]')?.getAttribute('data-plugin') !== INSPECTOR_MODULE) return null;
	const blocked = '[inert],[aria-hidden="true"],[hidden]';
	const paused = !!(document.querySelector('[role="dialog"][aria-modal="true"]') ||
		button.closest(blocked) || host.closest(blocked) || button.disabled);
	return { host, panel, button, inject, paused };
}

function inspectorControl(node, kind) {
	if (!node?.isConnected || node.closest('[inert],[aria-hidden="true"],[hidden]')) return null;
	const b = node.getBoundingClientRect();
	const x = Math.ceil(b.left), y = Math.ceil(b.top);
	const width = Math.floor(b.right) - x, height = Math.floor(b.bottom) - y;
	if (!(width > 0 && height > 0 && x >= 0 && y >= 0 && b.right <= innerWidth + 0.5 &&
		b.bottom <= innerHeight + 0.5)) return null;
	if (typeof node.checkVisibility === 'function' && !node.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return null;
	const hit = document.elementFromPoint(x + width / 2, y + height / 2);
	return hit && node.contains(hit) ? { kind, rect: { x, y, width, height } } : null;
}

function inspectorShell(ctx) {
	if (globalThis.__DSHM_NATIVE_SHELL_INSPECTOR_ELIGIBLE__ !== true || typeof document === 'undefined' ||
		!document.head || window.top !== window) return null;
	const scope = 'html[' + MODE_ATTR + '="shell-slots"]';
	const active = '[' + INSPECTOR_ROLE + ']';
	const css = document.createElement('style');
	css.textContent = scope + ',' + scope + ' body{background:transparent!important;overflow:hidden!important}' +
		scope + ' body,' + scope + ' body :not(' + active + ',' + active + ' *){visibility:hidden!important}' +
		scope + ' ' + active + '{visibility:visible!important}' +
		scope + ' [' + INSPECTOR_ROLE + '="panel"]{position:fixed!important;left:0!important;' +
		'right:0!important;bottom:0!important;z-index:90!important}';
	document.head.appendChild(css);
	let holder = null, menu = null, manual = false, armed = false, ticket = 0;
	let closes = null;
	const unmark = node => node?.removeAttribute(INSPECTOR_ROLE);
	function withdraw() {
		unmark(holder?.button);
		unmark(holder?.panel);
		unmark(menu);
		holder = menu = null;
		closes?.disconnect();
		closes = null;
		manual = armed = false;
		ticket++;
	}
	function same(owner) {
		return holder && owner && owner.button === holder.button && owner.panel === holder.panel &&
			owner.inject === holder.inject;
	}
	function onClick(event) {
		if (!event.isTrusted || !holder) return;
		let owner;
		try { owner = inspectorOwner(ctx); } catch (error) { withdraw(); return; }
		if (!same(owner) || owner.paused) { withdraw(); return; }
		if (owner.button.contains(event.target)) {
			armed = owner.button.getAttribute('aria-expanded') !== 'true';
		} else if (armed && menu?.isConnected && menu.contains(event.target) &&
			event.target.closest('button[role="menuitem"]:not(:disabled)')) {
			// On reconnect the original panel can still be open internally. Its
			// last footer item is the explicit open action, not the refresh item.
			const items = menu.querySelectorAll('button[role="menuitem"]');
			if (!owner.panel.hidden && !items[items.length - 1]?.contains(event.target)) return;
			// The stock Menu performs its own selection. A refresh or a cancelled
			// click leaves the panel hidden, and cannot authorize a later opening.
			const turn = ++ticket;
			setTimeout(() => {
				if (ticket !== turn || !same(owner)) return;
				try {
					const live = inspectorOwner(ctx);
					if (!same(live) || live.paused) { withdraw(); return; }
					if (!live.panel.hidden && live.button.getAttribute('aria-expanded') === 'false') manual = true;
				} catch (error) { withdraw(); }
			}, 0);
		}
	}
	document.addEventListener('click', onClick, true);
	function snapshot() {
		const result = { inspectorAvailable: false, inspectorOpen: false, inspectorManual: false,
			viewportWidth: innerWidth, viewportHeight: innerHeight, height: 0, controls: [] };
		try {
			const owner = inspectorOwner(ctx);
			if (!same(owner)) withdraw();
			if (!owner) return result;
			result.inspectorAvailable = true;
			if (owner.paused || innerWidth <= 1 || innerHeight <= 1) { withdraw(); return result; }
			holder = owner;
			const { button, panel } = owner;
			if (!closes && typeof MutationObserver === 'function') {
				closes = new MutationObserver(records => {
					if (records.some(r => r.oldValue === null)) {
						ticket++;
						manual = false;
						unmark(panel);
					}
				});
				closes.observe(panel, { attributes: true, attributeFilter: ['hidden'], attributeOldValue: true });
			}
			button.setAttribute(INSPECTOR_ROLE, 'launcher');
			if (button.getAttribute('aria-expanded') !== 'true') armed = false;
			const menus = armed ? document.querySelectorAll('.dshm-inspector-menu[role="menu"]') : [];
			const next = menus.length === 1 && menus[0].isConnected && !menus[0].closest('[data-slot]') ? menus[0] : null;
			if (next !== menu) unmark(menu);
			menu = next;
			menu?.setAttribute(INSPECTOR_ROLE, 'menu');
			if (panel.hidden) manual = false;
			if (!manual) unmark(panel);
			else panel.setAttribute(INSPECTOR_ROLE, 'panel');
			const open = manual && inspectorControl(panel, 'panel');
			if (open) {
				result.inspectorOpen = result.inspectorManual = true;
				result.height = Math.ceil(panel.getBoundingClientRect().height);
				result.controls.push(open);
			}
			for (const control of [inspectorControl(button, 'launcher'), inspectorControl(menu, 'menu')]) {
				if (control) result.controls.push(control);
			}
			return result;
		} catch (error) { withdraw(); return result; }
	}
	return { snapshot, release() {
		document.removeEventListener('click', onClick, true);
		withdraw();
		css.remove();
	} };
}

/**
 * 整壳槽位注册聚合探针入口。
 *
 * 页面只读九个槽的 `ctx.slots` 台账事实，把「有第三方真实注册」的模式名放进
 * 快照的 `sections`（`id` = 模式名）回报原生。仅获准主窗在当前文档另外测量已连接的官方 Inspector。
 * 原生只在收到清单后才挂对应槽位宿主，未注册时不启动九份完整 ArkWeb。
 * @param ctx - 客户端根上下文。
 */
function applyShellSlotsProbeMode(ctx) {
	activeMode = MODE_SHELL_SLOTS;
	let inspector = null;
	const bridge = {
		mode: MODE_SHELL_SLOTS,
		snapshot() {
			const sections = [];
			for (const mode of Object.keys(SHELL_SLOT_SURFACES)) {
				if (shellSlotRegistrationCount(ctx, SHELL_SLOT_SURFACES[mode]) > 0) {
					sections.push({ id: mode, label: mode });
				}
			}
			return {
				mode: MODE_SHELL_SLOTS,
				...inspector?.snapshot(),
				ready: true,
				error: '',
				sections,
				selected: '',
				closeRequested: false
			};
		},
		select() { return false; }
	};

	ctx.effect(() => {
		const root = typeof document !== 'undefined' && document !== null ? document.documentElement : null;
		if (root !== null) root.setAttribute(MODE_ATTR, MODE_SHELL_SLOTS);
		globalThis[SURFACE_GLOBAL] = bridge;
		inspector = inspectorShell(ctx);
		return () => {
			inspector?.release();
			inspector = null;
			if (globalThis[SURFACE_GLOBAL] === bridge) delete globalThis[SURFACE_GLOBAL];
			if (root !== null) root.removeAttribute(MODE_ATTR);
		};
	}, PKG + ': native shell slot registry probe');
}

/**
 * 扫描真实槽位锚点：`[data-slot="<id>"]` 必须**全页唯一**、锚点内至少一项可用内容、
 * 且能量到自然高度；三者同时成立它才可被原生撑开。
 * @param slotId - 已校验的槽位 id。
 * @returns `{ready, error, height}`。
 */
/**
 * 会话行锚点的“露骨”处理：原版会话行的行尾动作容器平时是 `display:none`（悬停才出现），
 * 被藏起来的祖先不会给子节点布局 ⇒ 锚点量不到尺寸。这里只对**从锚点向上到 #root** 的
 * 祖先里 `display:none` 的那几层补内联样式，副作用面严格限定在这一个锚点的祖先链上，
 * 不改原版任何全局类或样式表（也不动别的行）。
 * @param marker - 已按 sessionId 选中的唯一锚点。
 */
function revealSidebarSessionAnchor(marker) {
	let node = marker !== null && marker !== undefined ? marker.parentElement : null;
	let guard = 0;
	while (node !== null && node !== undefined && guard < 32) {
		let display = '';
		try { display = globalThis.getComputedStyle(node).display; } catch (error) { display = ''; }
		if (display === 'none') {
			try { node.style.setProperty('display', 'inline-flex', 'important'); } catch (error) { /* 下一拍再试 */ }
		}
		if (node.id === 'root') break;
		node = node.parentElement;
		guard += 1;
	}
}

/**
 * 会话行槽位的唯一锚点：只在 `[data-row-key="session:<sessionId>"]` 这一行里找。
 * 行本身必须唯一（同一会话在页面上只出现一次）；找不到 / 多个都判未就绪，不猜。
 * @param slotId - 已校验的 row 槽位 id。
 * @param sessionId - 已裁剪的真实 sessionId。
 * @returns `{ marker, error }`，`marker` 为空表示不可投影。
 */
function sessionRowSlotAnchor(slotId, sessionId) {
	const rowSelector = '[' + SIDEBAR_ROW_KEY_ATTR + '="' + SIDEBAR_SESSION_ROW_PREFIX + sessionId + '"]';
	let rows = [];
	try { rows = document.querySelectorAll(rowSelector); } catch (error) { rows = []; }
	if (rows.length === 0) {
		// R202-R200：原版侧栏默认折叠无子工作区／未分组；原生侧栏已展开的行在隐藏投影面里
		// 可能根本不在 DOM。投影面本来就不是用户界面，只需为目标行临时点开所有折叠工作区
		// 分组让原版渲染该行；每个分组只点一次，避免下一步轮询把它再次折回去。
		let groups = [];
		try { groups = document.querySelectorAll('[data-row-key^="workspace:"][aria-expanded="false"]'); } catch (error) { groups = []; }
		for (let i = 0; i < groups.length; i++) {
			const group = groups[i];
			const key = group.getAttribute('data-row-key') || '';
			if (key.length === 0 || sidebarSlot.expandedGroups.has(key)) continue;
			sidebarSlot.expandedGroups.add(key);
			try { group.click(); } catch (error) { sidebarSlot.expandedGroups.delete(key); }
		}
		return { marker: null, error: 'sidebar-slot-row-missing' };
	}
	if (rows.length > 1) return { marker: null, error: 'sidebar-slot-row-ambiguous' };
	let list = [];
	try { list = rows[0].querySelectorAll('[' + SIDEBAR_SLOT_ATTR + '="' + slotId + '"]'); } catch (error) { list = []; }
	if (list.length === 0) return { marker: null, error: 'sidebar-slot-missing' };
	if (list.length > 1) return { marker: null, error: 'sidebar-slot-ambiguous' };
	return { marker: list[0], error: '' };
}

/**
 * 原生注入的**面板 id**（仅 `sidebar.panel.icon` / `sidebar.panel.trailing` 读）。
 *
 * 【为什么必须有】原版 `SidebarRoot` 在**每个**面板行里都调
 * `renderFactorySlot('sidebar.panel.icon', { id, ... })`，页面上因此有 N 个同名
 * `[data-slot-factory]` 包装（官方面板行也有一份）。只按槽名扫描必然"歧义"，
 * 必须用真实面板 id 锁定那一行 —— 面板 id 也**不能**当成常量写死。
 */
const SIDEBAR_SLOT_PANEL_GLOBAL = '__DSHM_NATIVE_PLUGIN_SURFACE_SLOT_PANEL__';

/** 读取原生要给哪个面板行投影工厂槽；非面板行工厂槽 / 非法串一律返回空串。 */
function readSidebarSlotPanel(slotId) {
	if (SIDEBAR_PANEL_ROW_FACTORY_IDS.indexOf(slotId) < 0) return '';
	const value = globalThis[SIDEBAR_SLOT_PANEL_GLOBAL];
	if (typeof value !== 'string') return '';
	const id = value.trim();
	if (id.length === 0 || id.length > 96) return '';
	for (let i = 0; i < id.length; i++) {
		const code = id.charCodeAt(i);
		if (code < 0x20 || code === 0x7f) return '';
	}
	return id;
}

/** 台账条目的面板名（`label` / `title` 可能是 locale thunk，现解一次）。 */
function sidebarPanelRowLabel(entry) {
	if (entry === null || entry === undefined) return '';
	const options = entry.options !== undefined ? entry.options : entry;
	for (const field of ['label', 'title', 'name']) {
		let value = options !== null && options !== undefined ? options[field] : undefined;
		try { if (typeof value === 'function') value = value(); } catch (error) { value = undefined; }
		if (typeof value === 'string' && value.trim().length > 0) return value.trim();
	}
	return '';
}

/** 面板 id 在原版 `sidebar.panellist` 台账里的真实标签（找不到为空串，不猜）。 */
function sidebarPanelLabelOf(ctx, panelId) {
	if (panelId.length === 0 || ctx === null || ctx === undefined) return '';
	let rows = [];
	try { rows = liveEntries(ctx, 'sidebar.panellist') || []; } catch (error) { rows = []; }
	for (const entry of rows) {
		const options = entry !== null && entry !== undefined ? entry.options : undefined;
		const id = options !== undefined && typeof options.id === 'string' ? options.id
			: (options !== undefined && typeof options.key === 'string' ? options.key : '');
		if (id !== panelId) continue;
		const label = sidebarPanelRowLabel(entry);
		if (label.length > 0) return label;
	}
	return '';
}

/**
 * 一个工厂包装里是否真有第三方贡献。
 *
 * 原版 scoped-slots 把工厂贡献写在两处，任何一处是第三方都算贡献：
 *   · 包装自身的 `data-plugin` —— 第三方**替换了整个工厂定义**（factory 根就是第三方）；
 *   · 后代子项锚点 `[data-slot-factory-children]` / `[data-slot-item]` /
 *     `[data-slot-children]` 的 `data-plugin` —— **官方工厂被包裹、第三方只贡献子项**
 *     （面板行就是这种：官方 `@deepseek-ai/` 工厂 + 第三方面板子项）。
 * 两处都没有第三方 ⇒ 纯官方默认实现，不算贡献。
 * @param wrapper - `[data-slot-factory="<槽名>"]` 包装节点。
 * @returns 真有第三方贡献时为 true。
 */
function sidebarFactoryWrapperThirdParty(wrapper) {
	if (wrapper === null || wrapper === undefined) return false;
	const own = sidebarFactoryThirdParty({ module: sidebarFactoryModuleOf(wrapper) });
	if (own) return true;
	for (const attr of SIDEBAR_FACTORY_CHILD_ATTRS) {
		let items = [];
		try { items = wrapper.querySelectorAll('[' + attr + ']'); } catch (error) { items = []; }
		if (items === null || items === undefined) continue;
		for (const item of items) {
			if (sidebarFactoryThirdParty({ module: sidebarFactoryModuleOf(item) })) return true;
		}
	}
	return false;
}

/** 节点上的 `data-plugin`（原版 scoped-slots 写的注册者模块；缺失为空串）。 */
function sidebarFactoryModuleOf(node) {
	try {
		const value = typeof node.getAttribute === 'function' ? node.getAttribute('data-plugin') : null;
		return typeof value === 'string' ? value : '';
	} catch (error) {
		return '';
	}
}

/**
 * 面板行工厂槽的唯一锚点：先按原生注入的面板 id 找到对应行的真实标签，再只在
 * **那一行**的 `button[aria-label]` 里取该工厂包装；行必须唯一、包装必须唯一、
 * 包装里必须真有第三方贡献。任一条不成立就报精确错误，绝不整列放行。
 * @param slotId - 面板行工厂槽名。
 * @param panelId - 已裁剪的真实面板 id。
 * @returns `{ marker, error }`。
 */
function sidebarPanelRowAnchor(slotId, panelId) {
	if (typeof document === 'undefined' || document === null) {
		return { marker: null, error: 'sidebar-slot-missing' };
	}
	if (panelId.length === 0) return { marker: null, error: 'sidebar-slot-panel-unknown' };
	const label = sidebarPanelLabelOf(sidebarSlot.ctx, panelId);
	if (label.length === 0) return { marker: null, error: 'sidebar-slot-panel-label-missing' };
	let rows = [];
	try { rows = document.querySelectorAll(SIDEBAR_PANEL_ROW_SELECTOR); } catch (error) { rows = []; }
	const matched = [];
	for (const row of rows) {
		const aria = typeof row.getAttribute === 'function' ? row.getAttribute('aria-label') : '';
		if (typeof aria !== 'string' || aria.trim() !== label) continue;
		matched.push(row);
	}
	if (matched.length === 0) return { marker: null, error: 'sidebar-slot-panel-row-missing' };
	if (matched.length > 1) return { marker: null, error: 'sidebar-slot-panel-row-ambiguous' };
	let wrappers = [];
	try { wrappers = matched[0].querySelectorAll('[' + SIDEBAR_FACTORY_ATTR + '="' + slotId + '"]'); } catch (error) { wrappers = []; }
	if (wrappers.length === 0) return { marker: null, error: 'sidebar-slot-missing' };
	if (wrappers.length > 1) return { marker: null, error: 'sidebar-slot-ambiguous' };
	// 判据一（真实 DOM）：这一行的工厂包装里必须真有第三方贡献。官方 factory 定义是原版
	// 默认实现、不要求第三方替换它，所以**根 `data-plugin` 是官方**也放行 —— 只要包装里
	// 有第三方子项锚点（`[data-slot-factory-children]` / `[data-slot-item]`）；反过来，
	// 官方默认行既没有第三方根也没有第三方子项（纯官方）⇒ 这里必须拦住，不能只看台账。
	if (!sidebarFactoryWrapperThirdParty(wrappers[0])) {
		return { marker: null, error: 'sidebar-slot-official-only' };
	}
	// 判据二（台账）：来源 list 里这个面板 id 还得有第三方注册行（没有注册就不是本槽的内容）。
	if (sidebarPanelFactoryContribution(sidebarSlot.ctx, slotId, panelId) === null) {
		return { marker: null, error: 'sidebar-slot-official-only' };
	}
	return { marker: wrappers[0], error: '' };
}

/** 来源 list 里对应面板的第三方贡献行（没有贡献为 null）。 */
function sidebarPanelFactoryContribution(ctx, slotId, panelId) {
	if (panelId.length === 0) return null;
	const source = sidebarPanelFactorySource(slotId);
	if (source.length === 0) return null;
	for (const row of readSidebarListRegistrations(ctx, source)) {
		if (row.id === panelId) return row;
	}
	return null;
}

/** 节点自身的盒子高度（无盒子 / 读数缺失为 0）。 */
function sidebarNodeBoxHeight(node) {
	if (node === null || node === undefined) return 0;
	let rect = null;
	try { rect = node.getBoundingClientRect(); } catch (error) { rect = null; }
	if (rect === null || rect === undefined) return 0;
	const height = Number.isFinite(rect.height) ? rect.height : 0;
	return height > 0 ? Math.ceil(height) : 0;
}

/**
 * 槽位锚点的**真实内容高度**。
 *
 * 原版 renderer 给每一个出口锚点都写 `display:contents`（`ANCHOR_STYLE`，
 * `scoped-slots.tsx:1357`：`[data-slot]` / `[data-slot-factory]` / `[data-slot-factory-children]`
 * 全部布局中性），所以锚点自身高度**恒为 0**；只量锚点会永远报 `sidebar-slot-unmeasured`。
 * 锚点没有盒子时必须量它真实子元素的外接高度（工厂子项 / list 项都在里面）。
 * @param marker - 已选中的唯一锚点。
 * @returns 真实内容高度（无内容为 0）。
 */
function sidebarSlotContentHeight(marker) {
	const own = sidebarNodeBoxHeight(marker);
	if (own > 0) return own;
	let display = '';
	try {
		display = typeof globalThis.getComputedStyle === 'function'
			? String(globalThis.getComputedStyle(marker).display) : '';
	} catch (error) { display = ''; }
	// 有盒子但是空的（display:block 且 0 高）：这就是空态，交给调用方判 empty。
	if (display.length > 0 && display !== 'contents') return own;
	let nodes = [];
	try {
		nodes = typeof marker.querySelectorAll === 'function' ? marker.querySelectorAll('*') : [];
	} catch (error) { nodes = []; }
	if (nodes === null || nodes === undefined || typeof nodes.length !== 'number') return own;
	let top = Infinity;
	let bottom = -Infinity;
	for (let i = 0; i < nodes.length; i++) {
		const node = nodes[i];
		let rect = null;
		try { rect = node.getBoundingClientRect(); } catch (error) { rect = null; }
		if (rect === null || rect === undefined) continue;
		const height = Number.isFinite(rect.height) ? rect.height : 0;
		if (height <= 0) continue;
		const topValue = Number.isFinite(rect.top) ? rect.top : 0;
		if (topValue < top) top = topValue;
		if (topValue + height > bottom) bottom = topValue + height;
	}
	return bottom > top ? Math.ceil(bottom - top) : own;
}

function scanSidebarSlot(slotId, sessionId) {
	if (typeof document === 'undefined' || document === null) {
		return { ready: false, error: 'sidebar-slot-missing', height: 0 };
	}
	let marker = null;
	const boundSession = typeof sessionId === 'string' ? sessionId : '';
	// 工厂槽：先走 factory 定义语义（面板行工厂按面板 id 锁行），绝不落到 `data-slot`。
	if (isSidebarFactorySlot(slotId)) {
		if (SIDEBAR_PANEL_ROW_FACTORY_IDS.indexOf(slotId) >= 0) {
			const found = sidebarPanelRowAnchor(slotId, readSidebarSlotPanel(slotId));
			if (found.marker === null) return { ready: false, error: found.error, height: 0 };
			marker = found.marker;
			pinSidebarSlotWidth(marker);
		} else {
			let list = [];
			try {
				list = document.querySelectorAll('[' + SIDEBAR_FACTORY_ATTR + '="' + slotId + '"]');
			} catch (error) {
				return { ready: false, error: 'sidebar-slot-missing', height: 0 };
			}
			if (list.length === 0) return { ready: false, error: 'sidebar-slot-missing', height: 0 };
			if (list.length > 1) return { ready: false, error: 'sidebar-slot-ambiguous', height: 0 };
			if (!sidebarFactoryWrapperThirdParty(list[0])) {
				return { ready: false, error: 'sidebar-slot-official-only', height: 0 };
			}
			marker = list[0];
			pinSidebarSlotWidth(marker);
		}
	}
	if (marker === null && boundSession.length > 0) {
		const found = sessionRowSlotAnchor(slotId, boundSession);
		if (found.marker === null) return { ready: false, error: found.error, height: 0 };
		marker = found.marker;
		// 行尾动作容器平时 display:none：只补这一条祖先链，锚点才能量到真实尺寸。
		revealSidebarSessionAnchor(marker);
	} else if (marker === null) {
		let list = [];
		try {
			list = document.querySelectorAll('[' + SIDEBAR_SLOT_ATTR + '="' + slotId + '"]');
		} catch (error) {
			return { ready: false, error: 'sidebar-slot-missing', height: 0 };
		}
		if (list.length === 0) return { ready: false, error: 'sidebar-slot-missing', height: 0 };
		if (list.length > 1) return { ready: false, error: 'sidebar-slot-ambiguous', height: 0 };
		marker = list[0];
		pinSidebarSlotWidth(marker);
	}
	// 工厂槽每次渲染一份：只给本页**选中的那一份**打专用标记，CSS 只放行它（官方其它行不动）。
	if (isSidebarFactorySlot(slotId)) {
		if (sidebarSlot.target !== null && sidebarSlot.target !== marker) {
			try { sidebarSlot.target.removeAttribute(SIDEBAR_SLOT_TARGET_ATTR); } catch (error) { /* 节点已换 */ }
		}
		sidebarSlot.target = marker;
		try { marker.setAttribute(SIDEBAR_SLOT_TARGET_ATTR, slotId); } catch (error) { /* 下一拍再对 */ }
	}
	// 面板行 / 右坞工厂槽的内容由工厂子项贡献，没有 `[data-slot-item]` 可数，直接量真实子元素。
	// 根槽接管时锚点里是第三方整棵侧栏组件；工厂槽里是工厂子项 —— 都没有 `[data-slot-item]`，
	// 直接按真实几何判空，空态照样 0 高不占位。
	if (!isSidebarFactorySlot(slotId) && slotId !== SIDEBAR_ROOT_SLOT && heroOptionsUsableContent(marker) <= 0) {
		return { ready: false, error: 'sidebar-slot-empty', height: 0 };
	}
	const height = sidebarSlotContentHeight(marker);
	if (!Number.isFinite(height) || height <= 0) {
		return { ready: false, error: 'sidebar-slot-unmeasured', height: 0 };
	}
	return { ready: true, error: '', height };
}

/**
 * 抽屉 inert 守卫的槽位锚点解析：与 scanSidebarSlot 同一套“唯一真实锚点”口径，
 * 但只查询不标记、不补样式；找不到 / 歧义 / 非第三方时返回 null，不做任何 DOM 改动。
 */
function sidebarSlotGuardAnchor() {
	const slotId = sidebarSlot.slotId;
	if (typeof slotId !== 'string' || slotId.length === 0) return null;
	if (typeof document === 'undefined' || document === null) return null;
	if (isSidebarFactorySlot(slotId)) {
		if (SIDEBAR_PANEL_ROW_FACTORY_IDS.indexOf(slotId) >= 0) {
			const found = sidebarPanelRowAnchor(slotId, readSidebarSlotPanel(slotId));
			return found.marker === null ? null : found.marker;
		}
		let list = [];
		try { list = document.querySelectorAll('[' + SIDEBAR_FACTORY_ATTR + '="' + slotId + '"]'); } catch (error) { return null; }
		if (list.length !== 1) return null;
		if (!sidebarFactoryWrapperThirdParty(list[0])) return null;
		return list[0];
	}
	const boundSession = typeof sidebarSlot.session === 'string' ? sidebarSlot.session : '';
	if (boundSession.length > 0) {
		const found = sessionRowSlotAnchor(slotId, boundSession);
		return found.marker === null ? null : found.marker;
	}
	let list = [];
	try { list = document.querySelectorAll('[' + SIDEBAR_SLOT_ATTR + '="' + slotId + '"]'); } catch (error) { return null; }
	return list.length === 1 ? list[0] : null;
}

/**
 * 侧栏槽位快照：`{mode, slotId, ready, error, sections, contentHeight}`。
 * `sections` 复用原生既有的目录形状（id = 注册条目 id，label = 注册模块 id），
 * 原生据此看到「这一槽位确实有第三方注册」；`ready` 只在**真实台账有第三方注册 +
 * 原版 DOM 锚点唯一 + 锚点有内容 + 量到高度**同时成立时为真。
 */
function sidebarSlotSnapshot(ctx) {
	const slotId = sidebarSlot.slotId;
	const session = sidebarSlot.session;
	if (slotId.length === 0) {
		sidebarSlot.registrations = [];
		return {
			mode: MODE_SIDEBAR_SLOT, slotId: '', session: '', ready: false, error: 'sidebar-slot-unknown',
			sections: [], selected: '', closeRequested: false, contentHeight: 0
		};
	}
	sidebarSlot.registrations = readSidebarSlotRegistrations(ctx, slotId);
	sidebarSlot.panel = readSidebarSlotPanel(slotId);
	const scan = scanSidebarSlot(slotId, session);
	const empty = sidebarSlot.registrations.length === 0;
	const ready = scan.ready && !empty;
	return {
		mode: MODE_SIDEBAR_SLOT,
		slotId: slotId,
		session: session,
		ready: ready,
		error: ready ? '' : (empty ? 'sidebar-slot-empty' : scan.error),
		sections: sidebarSlot.registrations.map((row) => ({ id: row.id, label: row.module })),
		selected: '',
		closeRequested: false,
		contentHeight: ready ? scan.height : 0,
		// 可测工厂事实：本槽是不是工厂槽、工厂定义来源、面板行目标（原生与快照测试都读这里）。
		factory: isSidebarFactorySlot(slotId),
		factoryModule: isSidebarFactorySlot(slotId) ? sidebarFactoryModule(readSidebarFactoryDefinition(ctx, slotId)) : '',
		panelId: sidebarSlot.panel
	};
}

/**
 * 一个整壳槽的原生模式入口。
 *
 * 只登记**本模式独占**的样式与标记；`snapshot()` 由 ArkUI 轮询调用，因此 DOM
 * 晚到 / React 重挂都能在下一拍自然收敛。台账订阅只用于把变化即时广播给 React
 * 订阅者（本面没有 React 消费者，但保持与既有载体同构）。
 * @param ctx - 客户端根上下文。
 * @param mode - 原生模式名（必须是 `SHELL_SLOT_SURFACES` 的键）。
 */
function applyShellSlotMode(ctx, mode) {
	const descriptor = SHELL_SLOT_SURFACES[mode];
	if (descriptor === undefined) return;
	activeMode = mode;
	const state = {
		ctx,
		mode,
		slot: descriptor.slot,
		registered: 0,
		ready: false,
		error: 'shell-slot-unregistered',
		width: 0,
		height: 0,
		marker: null
	};
	const bridge = {
		mode,
		slot: descriptor.slot,
		snapshot() { return shellSlotSnapshot(state, descriptor); },
		select() { return false; }
	};

	ctx.effect(() => {
		const root = typeof document !== 'undefined' && document !== null ? document.documentElement : null;
		if (root !== null) root.setAttribute(MODE_ATTR, mode);
		globalThis[SURFACE_GLOBAL] = bridge;

		let cssTag = null;
		if (typeof document !== 'undefined' && document !== null && document.head) {
			cssTag = document.createElement('style');
			cssTag.dataset.plugin = PKG;
			cssTag.dataset.pluginCss = CSS_TAG + '/' + mode;
			cssTag.textContent = shellSlotCss(mode);
			document.head.appendChild(cssTag);
		}

		const offs = [];
		if (ctx.slots !== null && ctx.slots !== undefined && typeof ctx.slots.subscribe === 'function') {
			for (const name of descriptor.inspect) {
				try {
					offs.push(ctx.slots.subscribe(name, () => { notify(); }));
				} catch (error) { /* 槽位尚未声明：声明时再订阅的载体不适用，交给轮询 */ }
			}
		}

		if (refreshShellSlot(state, descriptor)) notify();

		return () => {
			for (const off of offs) {
				try { off(); } catch (error) { /* 已退订 */ }
			}
			clearShellSlotMarker(state);
			if (globalThis[SURFACE_GLOBAL] === bridge) delete globalThis[SURFACE_GLOBAL];
			if (root !== null) root.removeAttribute(MODE_ATTR);
			if (cssTag !== null && cssTag.parentNode) cssTag.parentNode.removeChild(cssTag);
			state.registered = 0;
			state.ready = false;
			state.error = '';
			state.width = 0;
			state.height = 0;
		};
	}, PKG + ': native ' + mode + ' entry');
}

/**
 * composer-seats：composer / input / hero 族的**原版原位**承载面。
 *
 * 与 hero-options / composer-dock 的"唯一 marker 卡"不同，这一面不包 DOM、不打补丁：
 * stock 槽运行时本来就把每个槽 outlets 在 `[data-slot="<槽名>"]` 里，并在外面写
 * `data-plugin`（当选中的注册者模块；无注册者时为 owner 模块）。因此宿主只做四件事：
 *
 *   1. 按注入会话在真实槽锚点里定位（锚点必须落在
 *      `[data-conversation-session="<会话>"]` 子树内，跨会话 / 多个锚点一律拒绝）；
 *   2. `conversation.composer` / `conversation.composer.bar` 是**接管**槽：只有
 *      `data-plugin` 是非官方外部模块时才露出（没有接管就保持原生 composer，零改观）；
 *      其余子槽只要槽内存在真实内容就露出（官方 model-selection / voice 等原版控件优先）；
 *   3. 原生按自己的控件几何注入 `__DSHM_NATIVE_COMPOSER_SEAT_RECTS__`（viewport CSS px），
 *      页面把锚点 `position:fixed` 钉到同一矩形；没有矩形 / 未就绪的锚点不露出；
 *      浮层类子槽（model.label/options/pane、directoryFlow）随原版 portal 自己出现，不钉；
 *   4. 快照 `{sessionId, ready, seats:[{id,ready,error,width,height}], error}` 由 ArkUI 轮询
 *      现读；某槽未就绪即回退到原生控件，互不牵连。
 *
 * 页面正常模式（无 mode）逐字节不变；本面只隐藏 `#root` 的可见性，不卸载控件，
 * 因此原版输入法、焦点、下拉 portal、toast 与主题 token 都保留自己的绑定。
 */
const MODE_COMPOSER_SEATS = 'composer-seats';
const COMPOSER_SEAT_SLOT_ATTR = 'data-slot';
const COMPOSER_SEAT_PLUGIN_ATTR = 'data-plugin';
const COMPOSER_SEAT_ITEM_ATTR = 'data-slot-item';
const COMPOSER_DOCK_SEAT = 'conversation.composer.dock';
const COMPOSER_DOCK_MAX_HEIGHT = 240;
const COMPOSER_SEAT_SESSION_ATTR = 'data-conversation-session';
const COMPOSER_SEAT_SESSION_SELECTOR = '[data-conversation-session]';
const COMPOSER_SEAT_CONTENT_SELECTOR = '[data-conversation-content]';
const COMPOSER_SEAT_PHASE_ATTR = 'data-content-phase';
const COMPOSER_SEATS_RECTS_GLOBAL = '__DSHM_NATIVE_COMPOSER_SEAT_RECTS__';
/**
 * 逐槽定义：
 * · takeover / externalOnly 是整段接管槽：只认**根锚点** data-plugin 的外部模块；
 * · hero 是空会话根作用域槽：sessionId 尚为空时只允许在唯一 `[data-content-phase=hero]`
 *   的无会话正文里定位，避免跨会话或空态误命中；
 * · 其余子槽只有根或任一嵌套 `[data-slot]` / `[data-slot-item]` 出现**第三方真实内容**才露出，
 *   官方 stock 内容不再把原生模型 / 权限等控件盖掉。
 */
const COMPOSER_SEAT_DEFS = [
	{ seat: 'conversation.composer', takeover: true },
	{ seat: 'conversation.composer.bar', takeover: true },
	{ seat: 'conversation.input.model', takeover: false },
	{ seat: 'conversation.input.permission', takeover: false },
	{ seat: 'conversation.input.plan', takeover: false },
	{ seat: 'conversation.input.attachments', takeover: false },
	{ seat: 'conversation.input.activity', takeover: false },
	{ seat: 'conversation.input.placeholder', takeover: false, inline: true, externalOnly: true },
	{ seat: 'conversation.hero.workspace', takeover: false, hero: true },
	{ seat: 'conversation.hero.agentPreset', takeover: false, hero: true },
	{ seat: 'conversation.hero.brand.mark', takeover: false, hero: true }
];
const COMPOSER_SEATS_SCOPE = 'html[data-dshm-native-plugin-surface="' + MODE_COMPOSER_SEATS + '"]';
const COMPOSER_SEATS_CSS = [
	COMPOSER_SEATS_SCOPE + '{background:transparent!important}',
	COMPOSER_SEATS_SCOPE + ' body{background:transparent!important}',
	// 只藏应用外壳、不藏 body：原版下拉 / 菜单 / toast 是 body 级 portal，藏 body 会一起消失。
	COMPOSER_SEATS_SCOPE + ' #root{visibility:hidden!important}',
	// 承载壳层不吞空白处点击；插件位置由被钉住的根 / 子项内联样式与下方规则显式恢复可点。
	COMPOSER_SEATS_SCOPE + ' #root{pointer-events:none!important}',
	// 静态规则只做"不裁剪、不吞事件"；位置 / 可见性只由 pinComposerSeat 的内联样式给，
	// 因此未就绪的锚点仍然随 #root 隐藏，绝不会因为命中静态规则而提前露出。
	...COMPOSER_SEAT_DEFS.map((def) => COMPOSER_SEATS_SCOPE + ' [' + COMPOSER_SEAT_SLOT_ATTR + '="' + def.seat + '"]'
		+ '{box-sizing:border-box!important;overflow:visible!important;max-width:none!important;'
		+ 'max-height:none!important;pointer-events:none!important}'),
	// 容器不吃事件、真实控件吃事件：整页 WebView 透明命中，空白处仍交给原生控件。
	COMPOSER_SEATS_SCOPE + ' [' + COMPOSER_SEAT_SLOT_ATTR + '] button,'
		+ COMPOSER_SEATS_SCOPE + ' [' + COMPOSER_SEAT_SLOT_ATTR + '] a,'
		+ COMPOSER_SEATS_SCOPE + ' [' + COMPOSER_SEAT_SLOT_ATTR + '] input,'
		+ COMPOSER_SEATS_SCOPE + ' [' + COMPOSER_SEAT_SLOT_ATTR + '] select,'
		+ COMPOSER_SEATS_SCOPE + ' [' + COMPOSER_SEAT_SLOT_ATTR + '] textarea,'
		+ COMPOSER_SEATS_SCOPE + ' [' + COMPOSER_SEAT_SLOT_ATTR + '] [role="button"],'
		+ COMPOSER_SEATS_SCOPE + ' [' + COMPOSER_SEAT_SLOT_ATTR + '] [tabindex]:not([tabindex="-1"])'
		+ '{pointer-events:auto!important}',
	// 原版浮层：菜单 / 选择弹层 / 模态 / 业务 toast。只在真实出现时由原版自己画。
	COMPOSER_SEATS_SCOPE + ' [data-shell-overlay]:has([role="dialog"],[role="listbox"],[role="menu"])'
		+ '{visibility:visible!important;z-index:100!important}',
	COMPOSER_SEATS_SCOPE + ' [role="dialog"][aria-modal="true"],'
		+ COMPOSER_SEATS_SCOPE + ' [role="listbox"],'
		+ COMPOSER_SEATS_SCOPE + ' [role="menu"],'
		+ COMPOSER_SEATS_SCOPE + ' [data-menu-material]{visibility:visible!important;z-index:100!important}',
	// 隔离后的第三方子项 / dock 项：只放行被钉住的插件节点自身，子项按原节点继承，
	// 不用通配规则强改插件内部子树的 pointer-events（避免误伤插件自身的禁用 / 遮罩子项）。
	COMPOSER_SEATS_SCOPE + ' [data-dshm-composer-seat-item]{visibility:visible!important;pointer-events:auto!important}',
	COMPOSER_SEATS_SCOPE + ' [data-dshm-composer-dock-root]{visibility:visible!important;pointer-events:auto!important;overflow-y:auto!important;overflow-x:auto!important;overscroll-behavior:contain;-webkit-overflow-scrolling:touch}',
	COMPOSER_SEATS_SCOPE + ' [data-dshm-composer-dock-root] [data-dshm-composer-dock-hide]{display:none!important}',
	COMPOSER_SEATS_SCOPE + ' [data-dshm-composer-dock-root] [data-dshm-composer-dock-show]{visibility:visible!important;pointer-events:auto!important}'
].join('');

/** 槽锚点的会话归属：必须在 `[data-conversation-session]` 子树内且逐字等于注入会话。 */
function composerSeatSessionOf(node, sessionId) {
	if (node === null || node === undefined || typeof node.closest !== 'function') return '';
	let owner = null;
	try { owner = node.closest(COMPOSER_SEAT_SESSION_SELECTOR); } catch (error) { return ''; }
	if (owner === null || owner === undefined || typeof owner.getAttribute !== 'function') return '';
	const value = owner.getAttribute(COMPOSER_SEAT_SESSION_ATTR);
	return typeof value === 'string' && value.length > 0 && value === sessionId ? value : '';
}

/** 槽锚点的注册者模块（`data-plugin`）；缺失 / 非串一律空串（不猜 owner）。 */
function composerSeatModule(node) {
	try {
		const value = typeof node.getAttribute === 'function' ? node.getAttribute(COMPOSER_SEAT_PLUGIN_ATTR) : null;
		return typeof value === 'string' ? value : '';
	} catch (error) {
		return '';
	}
}

/**
 * 侧栏槽位模式：把原生负责的 `sidebar.*` 槽位从 webui-fallback 提升为原生承载。
 *
 * 【为什么不再注册 main 面板 / 不调 `props.renderSlot`】侧栏槽位的 owner props
 * 由各自 render 点决定（`sidebar.brand.mark` 是 `{size:24}`、`sidebar.workspaces` 还要
 * `hookContext.useSectionScroller`、row 槽位必须带精确 `sessionId` …）。在一块"模拟
 * 主面板"里拿主面板 props 去调 `renderSlot`，既不是原版调用点，也拿不到原版上下文。
 * 原版 renderer 已在**真实位置**渲染每个槽位并打出 `[data-slot]` 锚点；这里只把那个
 * 锚点裁出来，props / DOM / 交互全部沿用原版。
 *
 * 纪律：
 *   1. 槽位 id 由原生 document start 注入，**不在白名单里的 id 只保留空桥**；
 *   2. 不注册任何 main 面板、不调用 `ctx.layout.selectPanel`、不改原版选中态；
 *   3. 就绪只看真实台账（第三方注册）与真实 DOM 锚点，没有第三方注册时报
 *      `sidebar-slot-empty`，原生据此不占位；
 *   4. 卸载只撤模式属性、CSS 与桥；原版节点一个都不动。
 *
 * @param ctx - 客户端根上下文。
 */
function applySidebarSlotMode(ctx) {
	activeMode = MODE_SIDEBAR_SLOT;
	sidebarSlot.ctx = ctx;
	sidebarSlot.slotId = readSidebarSlotId();
	// 逐会话行槽位：真实 sessionId 与槽位一起读，两者不同源就会拿到别的行的锚点。
	sidebarSlot.session = readSidebarSlotSession(sidebarSlot.slotId);
	sidebarSlot.registrations = [];
	sidebarSlot.expandedGroups = new Set();
	sidebarSlot.syncInert = null;

	installStyles();
	const bridge = {
		mode: MODE_SIDEBAR_SLOT,
		snapshot() {
			if (typeof sidebarSlot.syncInert === 'function') sidebarSlot.syncInert();
			return sidebarSlotSnapshot(ctx);
		},
		select() { return false; }
	};

	ctx.effect(() => {
		const root = typeof document !== 'undefined' && document !== null ? document.documentElement : null;
		if (root !== null) root.setAttribute(MODE_ATTR, MODE_SIDEBAR_SLOT);
		globalThis[SURFACE_GLOBAL] = bridge;

		let cssTag = null;
		if (sidebarSlot.slotId.length > 0 && typeof document !== 'undefined' && document !== null && document.head) {
			cssTag = document.createElement('style');
			cssTag.dataset.plugin = PKG;
			cssTag.dataset.pluginCss = CSS_TAG + '/sidebar-slot';
			cssTag.textContent = sidebarSlotCss(sidebarSlot.slotId, sidebarSlot.session);
			document.head.appendChild(cssTag);
		}

		const inertGuard = createSidebarDrawerAnchorInertGuard(sidebarSlotGuardAnchor);
		sidebarSlot.syncInert = inertGuard.sync;
		inertGuard.sync();

		let offSlot = () => {};
		if (sidebarSlot.slotId.length > 0) {
			try {
				if (ctx.slots && typeof ctx.slots.subscribe === 'function') {
					offSlot = ctx.slots.subscribe(sidebarSlot.slotId, () => { notify(); });
				}
			} catch (error) { /* 槽位未声明：保持空注册，交给快照轮询 */ }
		}
		notify();

		return () => {
			try { offSlot(); } catch (error) { /* 订阅方已销毁 */ }
			sidebarSlot.syncInert = null;
			inertGuard.dispose();
			if (globalThis[SURFACE_GLOBAL] === bridge) delete globalThis[SURFACE_GLOBAL];
			if (root !== null) root.removeAttribute(MODE_ATTR);
			if (cssTag !== null && cssTag.parentNode) cssTag.parentNode.removeChild(cssTag);
			if (sidebarSlot.target !== null) {
				try { sidebarSlot.target.removeAttribute(SIDEBAR_SLOT_TARGET_ATTR); } catch (error) { /* 节点已随换代移除 */ }
			}
			sidebarSlot.target = null;
			sidebarSlot.registrations = [];
			removeStyles();
		};
	}, PKG + ': native sidebar slot entry');
}

/**
 * 载体：审批卡（`conversation.approval.card` 工厂 + `conversation.approval.detail` 子槽）。
 *
 * 原生审批卡是自绘面，只有在**第三方真的注册了审批详情子槽**时才需要原版卡：
 *   · 判据取自渲染器自己写的槽锚点：`[data-slot-factory-children="conversation.approval.detail"]`
 *     的 `data-plugin` 非空且不是本插件（未注册 ⇒ 不露出、不遮挡原生自绘卡）；
 *   · 请求与会话必须精确对上：页面从 `ctx.uiSession.pendingInteractions` 现读本会话**最高优先级**
 *     待处理审批（`kind === 'approval'`），并用它的 `key` 对上原版卡根 `[data-approval-key]`，
 *     再与原生注入的 `callId` 逐字比对；任一不符即判过期，整卡 `pointer-events:none`。
 *   · 只露出通过验证的那一张卡（专用可见属性），其余页面保持不可见。
 */
const MODE_APPROVAL_CARD = 'approval-card';
const APPROVAL_DETAIL_SLOT = 'conversation.approval.detail';
const APPROVAL_CARD_SELECTOR = '[data-approval-key]';
const APPROVAL_DETAIL_ANCHOR_SELECTOR = '[data-slot-factory-children="' + APPROVAL_DETAIL_SLOT + '"]';
const APPROVAL_VISIBLE_ATTR = 'data-dshm-native-approval-visible';
const APPROVAL_EXPIRED_ATTR = 'data-dshm-native-approval-expired';
const APPROVAL_SCOPE = 'html[data-dshm-native-plugin-surface="' + MODE_APPROVAL_CARD + '"]';
const APPROVAL_CSS = [
	APPROVAL_SCOPE + '{background:transparent!important}',
	APPROVAL_SCOPE + ' body{visibility:hidden!important;background:transparent!important}',
	// 只露出已验证的那一张原版卡；可见属性由本页在扫描通过后挂上，CSS 不直接命中原始 marker。
	APPROVAL_SCOPE + ' [' + APPROVAL_VISIBLE_ATTR + ']{position:fixed!important;inset:0!important;z-index:85!important;' +
		'width:100vw!important;max-width:100vw!important;height:100%!important;max-height:100%!important;margin:0!important;' +
		'transform:none!important;visibility:visible!important;overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain;' +
		'background:transparent!important;box-sizing:border-box}',
	// 过期（请求已关闭 / 已判定 / 已被替换 / 页面忙）后原版卡仍然可见，但一律不可点击；
	// 必须连同后代一起压住，否则下面"真实控件可点"的同优先级规则会把按钮重新点亮。
	APPROVAL_SCOPE + ' [' + APPROVAL_EXPIRED_ATTR + ']{pointer-events:none!important;opacity:.6!important}',
	APPROVAL_SCOPE + ' [' + APPROVAL_VISIBLE_ATTR + '][' + APPROVAL_EXPIRED_ATTR + '],' +
		APPROVAL_SCOPE + ' [' + APPROVAL_VISIBLE_ATTR + '][' + APPROVAL_EXPIRED_ATTR + '] *{pointer-events:none!important}',
	APPROVAL_SCOPE + ' [' + APPROVAL_VISIBLE_ATTR + '] button,' +
		APPROVAL_SCOPE + ' [' + APPROVAL_VISIBLE_ATTR + '] a,' +
		APPROVAL_SCOPE + ' [' + APPROVAL_VISIBLE_ATTR + '] input,' +
		APPROVAL_SCOPE + ' [' + APPROVAL_VISIBLE_ATTR + '] select,' +
		APPROVAL_SCOPE + ' [' + APPROVAL_VISIBLE_ATTR + '] textarea,' +
		APPROVAL_SCOPE + ' [' + APPROVAL_VISIBLE_ATTR + '] [role="button"],' +
		APPROVAL_SCOPE + ' [' + APPROVAL_VISIBLE_ATTR + '] [tabindex]:not([tabindex="-1"]){pointer-events:auto!important}'
].join('');

/**
 * 载体：计划评审动作条（`conversation.plan-review.actions` 列表槽）。
 *
 * 该槽由原版 `PlanReviewPanel` 在 `.previewActions` 里 `renderSlot`，渲染器给每个注册项包一层
 * `[data-slot-children="conversation.plan-review.actions"]`（`display:contents`）。本页只在
 * **有第三方注册项**时把它的父容器（真正的动作条）标成可见，并按待处理计划评审的 `key`
 * 与注入 `requestKey` 精确绑定；请求关闭即整条不可点击。
 */
const MODE_PLAN_REVIEW_ACTIONS = 'plan-review-actions';
const PLAN_REVIEW_ACTIONS_SLOT = 'conversation.plan-review.actions';
const PLAN_ACTIONS_ANCHOR_SELECTOR = '[data-slot="' + PLAN_REVIEW_ACTIONS_SLOT + '"]';
const PLAN_ACTIONS_ITEM_SELECTOR = PLAN_ACTIONS_ANCHOR_SELECTOR + ' [data-slot-item]';
const PLAN_REVIEW_ROOT_SELECTOR = '[data-plan-review-key]';
const PLAN_ACTIONS_VISIBLE_ATTR = 'data-dshm-native-plan-review-actions-visible';
const PLAN_ACTIONS_EXPIRED_ATTR = 'data-dshm-native-plan-review-actions-expired';
const PLAN_ACTIONS_SCOPE = 'html[data-dshm-native-plugin-surface="' + MODE_PLAN_REVIEW_ACTIONS + '"]';
const PLAN_ACTIONS_CSS = [
	PLAN_ACTIONS_SCOPE + '{background:transparent!important}',
	PLAN_ACTIONS_SCOPE + ' body{visibility:hidden!important;background:transparent!important}',
	PLAN_ACTIONS_SCOPE + ' [' + PLAN_ACTIONS_VISIBLE_ATTR + ']{position:fixed!important;inset:0!important;z-index:85!important;' +
		'width:100vw!important;max-width:100vw!important;height:100%!important;max-height:100%!important;margin:0!important;' +
		'transform:none!important;visibility:visible!important;overflow:visible!important;background:transparent!important;' +
		'box-sizing:border-box;display:flex;align-items:center}',
	PLAN_ACTIONS_SCOPE + ' [' + PLAN_ACTIONS_EXPIRED_ATTR + ']{pointer-events:none!important;opacity:.6!important}',
	PLAN_ACTIONS_SCOPE + ' [' + PLAN_ACTIONS_VISIBLE_ATTR + '][' + PLAN_ACTIONS_EXPIRED_ATTR + '],' +
		PLAN_ACTIONS_SCOPE + ' [' + PLAN_ACTIONS_VISIBLE_ATTR + '][' + PLAN_ACTIONS_EXPIRED_ATTR + '] *{pointer-events:none!important}',
	PLAN_ACTIONS_SCOPE + ' [' + PLAN_ACTIONS_VISIBLE_ATTR + '] button,' +
		PLAN_ACTIONS_SCOPE + ' [' + PLAN_ACTIONS_VISIBLE_ATTR + '] a,' +
		PLAN_ACTIONS_SCOPE + ' [' + PLAN_ACTIONS_VISIBLE_ATTR + '] [role="button"],' +
		PLAN_ACTIONS_SCOPE + ' [' + PLAN_ACTIONS_VISIBLE_ATTR + '] [tabindex]:not([tabindex="-1"]){pointer-events:auto!important}'
].join('');

/**
 * 载体：Forge 评审页（`forge.review.conversation` 所在的原版评审主面板）。
 *
 * `forge.review.conversation` 是评审页内聊天页签的插槽，原版页本身注册为 `main` key
 * `forge-review`。本页只在**该槽有真实注册项**且 `main` 里确实有 `forge-review` 时，
 * 用原版 `ctx.layout.selectPanel('forge-review')` 选中它，并只露出
 * `[data-forge-review-page]`（原版评审页根），不换整页 WebUI、不重画评审内容。
 */
const MODE_FORGE_REVIEW = 'forge-review';
const FORGE_REVIEW_SLOT = 'forge.review.conversation';
const FORGE_REVIEW_PANEL = 'forge-review';
const FORGE_REVIEW_PAGE_SELECTOR = '[data-forge-review-page]';
const FORGE_REVIEW_SCOPE = 'html[data-dshm-native-plugin-surface="' + MODE_FORGE_REVIEW + '"]';
const FORGE_REVIEW_CSS = [
	FORGE_REVIEW_SCOPE + '{background:transparent!important}',
	FORGE_REVIEW_SCOPE + ' body{visibility:hidden!important;background:transparent!important}',
	FORGE_REVIEW_SCOPE + ' ' + FORGE_REVIEW_PAGE_SELECTOR + '{position:fixed!important;inset:0!important;z-index:85!important;' +
		'width:100vw!important;max-width:100vw!important;height:100%!important;max-height:100%!important;margin:0!important;' +
		'transform:none!important;visibility:visible!important;overflow:auto!important;overscroll-behavior:contain;' +
		'background:var(--dsw-alias-bg-base,#f5f6f8);color:var(--dsw-alias-label-primary,#1f2328);box-sizing:border-box}'
].join('');

/** 原生注入的精确请求键 / 调用 id（审批 / 计划评审使用；其它模式不写）。 */
const REQUEST_KEY_GLOBAL = '__DSHM_NATIVE_PLUGIN_SURFACE_REQUEST_KEY__';
const CALL_ID_GLOBAL = '__DSHM_NATIVE_PLUGIN_SURFACE_CALL_ID__';

function readRequestKey() {
	const value = globalThis[REQUEST_KEY_GLOBAL];
	return typeof value === 'string' ? value : '';
}

function readCallId() {
	const value = globalThis[CALL_ID_GLOBAL];
	return typeof value === 'string' ? value : '';
}

/**
 * 空会话 hero 的唯一正文根：没有 `data-conversation-session` 值、且 phase=hero。
 * 全页必须恰好一个；0 个（空态未上屏）或多个（多份空白正文）都不定位，绝不跨会话猜。
 */
function composerSeatBlankHeroRoot() {
	if (typeof document === 'undefined' || document === null) return null;
	let list = [];
	try { list = document.querySelectorAll(COMPOSER_SEAT_CONTENT_SELECTOR); } catch (error) { return null; }
	const roots = [];
	for (const root of list) {
		if (root === null || root === undefined || typeof root.getAttribute !== 'function') continue;
		const session = root.getAttribute(COMPOSER_SEAT_SESSION_ATTR);
		if (typeof session === 'string' && session.length > 0) continue;
		if (root.getAttribute(COMPOSER_SEAT_PHASE_ATTR) !== 'hero') continue;
		roots.push(root);
	}
	return roots.length === 1 ? roots[0] : null;
}

/**
 * 槽是否属于本次注入目标：
 * · 有会话 id：必须落在逐字相等的 `[data-conversation-session]` 内；
 * · 空会话：只允许 hero 根槽，且必须落在唯一 phase=hero 的无会话正文里。
 *   composer / input 等会话内槽在空态一律不认，避免新会话空 id 误命中别人的槽。
 */
function composerSeatOwns(node, sessionId, def) {
	if (sessionId.length > 0) return composerSeatSessionOf(node, sessionId) === sessionId;
	if (def.hero !== true) return false;
	let owner = null;
	try { owner = typeof node.closest === 'function' ? node.closest(COMPOSER_SEAT_SESSION_SELECTOR) : null; } catch (error) { owner = null; }
	if (owner !== null && owner !== undefined && typeof owner.getAttribute === 'function') {
		const value = owner.getAttribute(COMPOSER_SEAT_SESSION_ATTR);
		if (typeof value === 'string' && value.length > 0) return false;
	}
	const root = composerSeatBlankHeroRoot();
	if (root === null) return false;
	try {
		if (typeof root.contains === 'function') return root.contains(node);
		const content = typeof node.closest === 'function' ? node.closest(COMPOSER_SEAT_CONTENT_SELECTOR) : null;
		return content === root;
	} catch (error) {
		return false;
	}
}

/** 读节点样式属性：getComputedStyle 优先，退回内联 style；缺失一律空串。 */
function composerSeatStyleValue(node, prop) {
	if (node === null || node === undefined) return '';
	try {
		const getter = typeof getComputedStyle === 'function' ? getComputedStyle
			: (typeof globalThis !== 'undefined' && typeof globalThis.getComputedStyle === 'function' ? globalThis.getComputedStyle : null);
		if (getter !== null) {
			const computed = getter(node);
			if (computed !== null && computed !== undefined) {
				const value = typeof computed.getPropertyValue === 'function' ? computed.getPropertyValue(prop) : computed[prop];
				if (typeof value === 'string' && value.length > 0) return value;
			}
		}
	} catch (error) { /* 非元素节点 / 无计算样式 */ }
	try {
		const style = node.style;
		if (style !== null && style !== undefined) {
			if (typeof style.getPropertyValue === 'function') {
				const value = style.getPropertyValue(prop);
				if (typeof value === 'string' && value.length > 0) return value;
			}
			if (typeof style[prop] === 'string' && style[prop].length > 0) return style[prop];
		}
	} catch (error) { /* 非元素节点 */ }
	return '';
}

/** 内联样式里显式声明的 visibility（只认节点自己的声明，不认继承）。 */
function composerSeatInlineVisibility(node) {
	try {
		const style = node !== null && node !== undefined ? node.style : null;
		if (style === null || style === undefined) return '';
		if (typeof style.getPropertyValue === 'function') {
			const value = String(style.getPropertyValue('visibility') || '').toLowerCase();
			if (value.length > 0) return value;
		}
		if (typeof style.visibility === 'string') return style.visibility.toLowerCase();
	} catch (error) { /* 非元素节点 */ }
	return '';
}

/**
 * 第三方子项是否可见：显式 hidden / aria-hidden / 自身或插件祖先 display:none /
 * opacity:0 / 显式 visibility:hidden 都不算；input-overlay 等承载面对 #root / body 的
 * 刻意隐藏会让槽根计算样式整体继承 hidden，这不等于插件隐藏自身，按槽根基线放行。
 */
function composerSeatItemVisible(node, root) {
	if (node === null || node === undefined) return false;
	const rootVisibility = composerSeatStyleValue(root, 'visibility').toLowerCase();
	const carrierHidden = rootVisibility === 'hidden' || rootVisibility === 'collapse';
	let current = node;
	let guard = 0;
	while (current !== null && current !== undefined && guard < 256) {
		guard += 1;
		try {
			if (current.hidden === true) return false;
			if (typeof current.getAttribute === 'function') {
				if (current.getAttribute('hidden') !== null || current.getAttribute('aria-hidden') === 'true') return false;
			}
			const display = composerSeatStyleValue(current, 'display').toLowerCase();
			if (display === 'none') return false;
			const opacityText = composerSeatStyleValue(current, 'opacity');
			if (opacityText.length > 0 && Number(opacityText) === 0) return false;
			const inlineVisibility = composerSeatInlineVisibility(current);
			if (inlineVisibility === 'hidden' || inlineVisibility === 'collapse') return false;
			const visibility = composerSeatStyleValue(current, 'visibility').toLowerCase();
			if ((visibility === 'hidden' || visibility === 'collapse') && !carrierHidden) return false;
		} catch (error) { /* 非元素节点 */ }
		if (current === root) break;
		let parent = null;
		try {
			if (current.parentNode !== undefined && current.parentNode !== null) parent = current.parentNode;
			else if (current.parentElement !== undefined && current.parentElement !== null) parent = current.parentElement;
		} catch (error) { parent = null; }
		if (parent === null || parent === undefined) break;
		if (root !== null && root !== undefined && parent !== root && !composerSeatContains(root, parent)) break;
		if (typeof document !== 'undefined' && document !== null && (parent === document.body || parent === document.documentElement)) break;
		if (parent.id === 'root') break;
		current = parent;
	}
	return heroOptionsHasContent(node);
}

/** 子项归属：与槽根必须属于同一条会话（空串仅对应无会话 hero），跨会话一律拒绝。 */
function composerSeatItemOwned(item, root) {
	// 真实 DOM 子项一定有 closest；没有 closest 的夹具 / 非元素节点按根归属处理。
	if (item === null || item === undefined || typeof item.closest !== 'function') return true;
	const ownerOf = (node) => {
		let owner = null;
		try { owner = node !== null && typeof node.closest === 'function' ? node.closest(COMPOSER_SEAT_SESSION_SELECTOR) : null; } catch (error) { owner = null; }
		if (owner === null || owner === undefined) return '';
		return attrText(owner, COMPOSER_SEAT_SESSION_ATTR);
	};
	return ownerOf(item) === ownerOf(root);
}

/** 节点链上是否包含 target（兼容真实 DOM 与数组夹具）。 */
function composerSeatContains(root, target) {
	if (root === null || root === undefined || target === null || target === undefined) return false;
	try {
		if (typeof root.contains === 'function' && root.contains(target)) return true;
	} catch (error) { /* 非 DOM 节点 */ }
	let parent = null;
	try {
		if (target.parentNode !== undefined && target.parentNode !== null) parent = target.parentNode;
		else if (target.parentElement !== undefined && target.parentElement !== null) parent = target.parentElement;
	} catch (error) { parent = null; }
	if (parent !== null && parent !== undefined) {
		if (parent === root) return true;
		if (composerSeatContains(root, parent)) return true;
	}
	// 夹具没有 parent 链时按 root 的直接 children / __items 列表判定归属。
	const lists = [root.children, root.__items];
	for (const list of lists) {
		if (list === null || list === undefined || typeof list.length !== 'number') continue;
		for (let i = 0; i < list.length; i += 1) {
			if (list[i] === target) return true;
		}
	}
	return false;
}

/**
 * 某项是否槽根的直接子项：真实 DOM 要求 parentNode === root；夹具按直接 children /
 * __items 列表归属。嵌套 [data-slot-item]（插件组件内部自己的列表槽）绝不归属外层槽根，
 * 避免被误当 dock 项钉住或打隐藏标记。
 */
function composerSeatItemDirectChild(root, item) {
	if (root === null || root === undefined || item === null || item === undefined || item === root) return false;
	try {
		if (item.parentNode !== undefined && item.parentNode !== null) return item.parentNode === root;
		if (item.parentElement !== undefined && item.parentElement !== null) return item.parentElement === root;
	} catch (error) { /* 非 DOM 节点 */ }
	const lists = [root.children, root.__items];
	let hasDirectList = false;
	for (const list of lists) {
		if (list === null || list === undefined || typeof list.length !== 'number') continue;
		hasDirectList = true;
		for (let i = 0; i < list.length; i += 1) {
			if (list[i] === item) return true;
		}
	}
	if (hasDirectList) return false;
	// 既没有 parent 链也没有直接子列表的极简夹具：只认 querySelectorAll 的直属返回。
	return root.children === undefined && root.__items === undefined;
}

/** 槽根的直接 [data-slot-item] 子项（不递归下层嵌套列表）。 */
function composerSeatDirectItems(node) {
	if (node === null || node === undefined) return [];
	let list = [];
	try {
		list = typeof node.querySelectorAll === 'function' ? node.querySelectorAll('[' + COMPOSER_SEAT_ITEM_ATTR + ']') : [];
	} catch (error) { list = []; }
	const out = [];
	for (const item of list) {
		if (composerSeatItemDirectChild(node, item)) out.push(item);
	}
	return out;
}

/** 某槽内真实的第三方 [data-slot-item] 直接子项（排除官方 / 空 / 隐藏 / 跨会话）。 */
function composerSeatExternalItems(node) {
	if (node === null || node === undefined) return [];
	const out = [];
	for (const item of composerSeatDirectItems(node)) {
		if (!composerSeatExternal(composerSeatModule(item))) continue;
		if (!composerSeatItemOwned(item, node)) continue;
		if (!composerSeatItemVisible(item, node)) continue;
		out.push(item);
	}
	return out;
}

/** 槽根 / dock 是否已被外部模块整段接管（接管时 dock 随整卡走，不另起座）。 */
function composerSeatTakeoverActive(sessionId) {
	for (const def of COMPOSER_SEAT_DEFS) {
		if (def.takeover !== true) continue;
		const owned = composerSeatOwnedNodes(def, sessionId);
		if (owned.length !== 1) continue;
		if (!composerSeatExternal(composerSeatModule(owned[0]))) continue;
		if (heroOptionsUsableContent(owned[0]) > 0) return true;
	}
	return false;
}

/** 把单个布局矩形并入并集桶（无效 / 零面积矩形忽略）。 */
function composerDockUnionRect(bucket, rect) {
	if (bucket === null || bucket === undefined || rect === null || rect === undefined) return;
	const width = Number(rect.width);
	const height = Number(rect.height);
	if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return;
	const top = Number(rect.top);
	const bottom = Number(rect.bottom);
	if (!Number.isFinite(top) || !Number.isFinite(bottom) || bottom <= top) return;
	if (top < bucket.top) bucket.top = top;
	if (bottom > bucket.bottom) bucket.bottom = bottom;
}

/** text 节点的布局矩形：优先 Range.getClientRects，多行逐段并入并集。 */
function composerDockCollectTextRect(textNode, bucket) {
	try {
		const text = typeof textNode.textContent === 'string' ? textNode.textContent : '';
		if (text.trim().length === 0) return;
		const doc = textNode.ownerDocument !== undefined && textNode.ownerDocument !== null
			? textNode.ownerDocument
			: (typeof document !== 'undefined' && document !== null ? document : null);
		if (doc === null || doc === undefined || typeof doc.createRange !== 'function') return;
		const range = doc.createRange();
		if (typeof range.selectNodeContents === 'function') range.selectNodeContents(textNode);
		else if (typeof range.selectNode === 'function') range.selectNode(textNode);
		let rects = null;
		try { rects = typeof range.getClientRects === 'function' ? range.getClientRects() : null; } catch (error) { rects = null; }
		if (rects !== null && rects !== undefined && rects.length > 0) {
			for (let i = 0; i < rects.length; i += 1) composerDockUnionRect(bucket, rects[i]);
			return;
		}
		if (typeof range.getBoundingClientRect === 'function') composerDockUnionRect(bucket, range.getBoundingClientRect());
	} catch (error) { /* Range 不可用：跳过文本节点 */ }
}

/**
 * 递归收集真实布局矩形：display:contents 锚点本身不生成盒子（getBoundingClientRect 恒为 0），
 * 必须深层展开测量其真实子元素；有盒子的元素同时并入自身与子树矩形；文本节点走 Range。
 * 明确 display:none / hidden 的子树整段跳过；承载面造成的继承 visibility:hidden 仍保留布局，
 * 不影响几何测量。
 */
function composerDockCollectRects(node, bucket, depth) {
	if (node === null || node === undefined || depth > 64) return;
	const nodeType = typeof node.nodeType === 'number' ? node.nodeType : null;
	if (nodeType === 3) {
		composerDockCollectTextRect(node, bucket);
		return;
	}
	if (nodeType === 8 || nodeType === 9 || nodeType === 10 || nodeType === 11) return;
	try {
		if (node.hidden === true) return;
		if (typeof node.getAttribute === 'function' && node.getAttribute('hidden') !== null) return;
		const display = composerSeatStyleValue(node, 'display').toLowerCase();
		if (display === 'none') return;
		if (display !== 'contents') {
			const rect = typeof node.getBoundingClientRect === 'function' ? node.getBoundingClientRect() : null;
			composerDockUnionRect(bucket, rect);
		}
	} catch (error) { /* 非元素节点 */ }
	const childNodes = node.childNodes !== undefined && node.childNodes !== null ? node.childNodes : null;
	if (childNodes !== null) {
		for (let i = 0; i < childNodes.length; i += 1) composerDockCollectRects(childNodes[i], bucket, depth + 1);
		return;
	}
	const children = node.children !== undefined && node.children !== null ? node.children : [];
	for (let i = 0; i < children.length; i += 1) composerDockCollectRects(children[i], bucket, depth + 1);
}

/** 单个第三方 dock 项的可见内容并集布局范围；无内容 / 无布局返回 null。 */
function composerDockItemExtent(item) {
	if (item === null || item === undefined) return null;
	if (!heroOptionsHasContent(item)) return null;
	const bucket = { top: Infinity, bottom: -Infinity };
	composerDockCollectRects(item, bucket, 0);
	if (!Number.isFinite(bucket.top) || !Number.isFinite(bucket.bottom) || bucket.bottom <= bucket.top) return null;
	return { top: bucket.top, bottom: bucket.bottom, height: bucket.bottom - bucket.top };
}

/** 某槽是否已有可见且有真实布局的第三方 dock 项（无布局不上报，避免挂起 0 高承载面）。 */
function composerDockHasContribution(sessionId) {
	if (sessionId.length === 0) return false;
	const owned = composerSeatOwnedNodes({ seat: COMPOSER_DOCK_SEAT, hero: false }, sessionId);
	if (owned.length !== 1) return false;
	for (const item of composerSeatExternalItems(owned[0])) {
		if (composerDockItemExtent(item) !== null) return true;
	}
	return false;
}

/** dock 高度（0..240 CSS px≈vp）：深层展开 display:contents 锚点量真实子元素矩形，跨项合并；空/隐藏/无布局/接管为 0。 */
function composerDockHeightProbe(sessionId) {
	if (typeof sessionId !== 'string' || sessionId.length === 0) return 0;
	if (composerSeatTakeoverActive(sessionId)) return 0;
	const owned = composerSeatOwnedNodes({ seat: COMPOSER_DOCK_SEAT, hero: false }, sessionId);
	if (owned.length !== 1) return 0;
	const items = composerSeatExternalItems(owned[0]);
	let minTop = Infinity;
	let maxBottom = -Infinity;
	for (const item of items) {
		const extent = composerDockItemExtent(item);
		if (extent === null) continue;
		if (extent.top < minTop) minTop = extent.top;
		if (extent.bottom > maxBottom) maxBottom = extent.bottom;
	}
	if (!Number.isFinite(minTop) || !Number.isFinite(maxBottom) || maxBottom <= minTop) return 0;
	const height = Math.ceil(maxBottom - minTop);
	if (!Number.isFinite(height) || height <= 0) return 0;
	return Math.min(COMPOSER_DOCK_MAX_HEIGHT, height);
}

/**
 * 本会话当前最高优先级的待处理审批（stock `uiSession.pendingInteractions` 的直接读数）。
 * 返回 `null` 表示没有可绑定的审批；`answerable=false` / `closed` 一律按过期处理。
 */
function readPendingApproval(ctx, sessionId) {
	if (typeof sessionId !== 'string' || sessionId.length === 0) return null;
	let map = null;
	try {
		const observable = ctx.uiSession !== undefined && ctx.uiSession !== null ? ctx.uiSession.pendingInteractions : undefined;
		if (observable !== null && observable !== undefined && typeof observable.getSnapshot === 'function') {
			map = observable.getSnapshot();
		}
	} catch (error) { return null; }
	if (map === null || typeof map.get !== 'function') return null;
	const pending = map.get(sessionId);
	if (pending === null || pending === undefined || pending.kind !== 'approval') return null;
	const snapshot = typeof pending.snapshot === 'function' ? pending.snapshot() : null;
	return {
		key: typeof pending.key === 'string' ? pending.key : '',
		callId: typeof pending.callId === 'string' ? pending.callId : '',
		closed: snapshot !== null && snapshot !== undefined && snapshot.closed === true,
		answerable: pending.answerable !== false
	};
}

/** 本会话当前最高优先级的待处理计划评审（`kind === 'plan-review'`）。 */
function readPendingPlanReview(ctx, sessionId) {
	if (typeof sessionId !== 'string' || sessionId.length === 0) return null;
	let map = null;
	try {
		const observable = ctx.uiSession !== undefined && ctx.uiSession !== null ? ctx.uiSession.pendingInteractions : undefined;
		if (observable !== null && observable !== undefined && typeof observable.getSnapshot === 'function') {
			map = observable.getSnapshot();
		}
	} catch (error) { return null; }
	if (map === null || typeof map.get !== 'function') return null;
	const pending = map.get(sessionId);
	if (pending === null || pending === undefined || pending.kind !== 'plan-review') return null;
	const snapshot = typeof pending.snapshot === 'function' ? pending.snapshot() : null;
	return {
		key: typeof pending.key === 'string' ? pending.key : '',
		callId: typeof pending.callId === 'string' ? pending.callId : '',
		closed: snapshot !== null && snapshot !== undefined && snapshot.closed === true,
		answerable: true
	};
}

/** 节点上的属性文本（缺节点 / 抛错都当空串）。 */
function attrText(node, name) {
	try {
		const value = typeof node.getAttribute === 'function' ? node.getAttribute(name) : null;
		return typeof value === 'string' ? value : '';
	} catch (error) {
		return '';
	}
}

/** 外部插件模块：官方 `@deepseek-ai/*` 与空串都不算接管。 */
function composerSeatExternal(moduleName) {
	return moduleName.length > 0 && !moduleName.startsWith('@deepseek-ai/');
}

/**
 * 槽内是否有第三方**真实内容**：根锚点本身，或任一嵌套 `[data-slot]` / `[data-slot-item]`
 * 的 data-plugin 是非官方模块且带可用内容。根是 stock、只有子项是第三方时也成立；
 * 空包装 / 组件 return null / 官方 stock 内容都不算。
 */
function composerSeatExternalContribution(node) {
	if (node === null || node === undefined) return false;
	if (composerSeatExternal(composerSeatModule(node)) && heroOptionsUsableContent(node)) return true;
	// 真实 scoped-slots：list 子项以 [data-slot-item] 为归属单元，只认其中第三方可见项。
	if (composerSeatExternalItems(node).length > 0) return true;
	let list = [];
	try {
		list = typeof node.querySelectorAll === 'function'
			? node.querySelectorAll('[' + COMPOSER_SEAT_PLUGIN_ATTR + '],[' + COMPOSER_SEAT_SLOT_ATTR + '],[' + COMPOSER_SEAT_ITEM_ATTR + ']')
			: [];
	} catch (error) {
		list = [];
	}
	for (const child of list) {
		if (child === node) continue;
		if (!composerSeatExternal(composerSeatModule(child))) continue;
		if (!composerSeatItemOwned(child, node)) continue;
		if (!composerSeatItemVisible(child, node)) continue;
		return true;
	}
	return false;
}

/** 一次现读某槽属于本目标的锚点（0 / 1 / 多由调用方按同一口径处理）。 */
function composerSeatOwnedNodes(def, sessionId) {
	let list = [];
	try {
		list = document.querySelectorAll('[' + COMPOSER_SEAT_SLOT_ATTR + '="' + def.seat + '"]');
	} catch (error) {
		list = [];
	}
	const owned = [];
	for (const node of list) {
		if (composerSeatOwns(node, sessionId, def)) owned.push(node);
	}
	return owned;
}

/**
 * 输入浮层同页探测：是否存在任何第三方真实贡献的 composer / input / hero 槽。
 * 只读 DOM，不注册、不钉住；原生据此决定是否值得再起一块全页 composer-seats WebView。
 */
function composerSeatContributionProbe(sessionId) {
	for (const def of COMPOSER_SEAT_DEFS) {
		const owned = composerSeatOwnedNodes(def, sessionId);
		if (owned.length !== 1) continue;
		const node = owned[0];
		if (heroOptionsUsableContent(node) <= 0) continue;
		const external = (def.takeover === true || def.externalOnly === true)
			? composerSeatExternal(composerSeatModule(node))
			: composerSeatExternalContribution(node);
		if (external) return true;
	}
	return composerDockHasContribution(sessionId);
}

/** 原生注入的矩形表：`{ "<槽名>": {x,y,width,height} }`；非法项直接丢弃。 */
function composerSeatRectOf(rects, seat) {
	if (!isRecord(rects)) return null;
	const value = rects[seat];
	if (!isRecord(value)) return null;
	const x = value.x;
	const y = value.y;
	const width = value.width;
	const height = value.height;
	if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(width) || !Number.isFinite(height)) return null;
	if (width <= 0 || height <= 0 || width > 4096 || height > 4096) return null;
	if (Math.abs(x) > 16384 || Math.abs(y) > 16384) return null;
	return { x, y, width, height };
}

/** 钉住涉及的内联样式键；解钉时按原值 / 原优先级恢复，避免把原版 display:contents 等样式抹掉。 */
const COMPOSER_SEAT_PIN_PROPS = ['position', 'left', 'top', 'width', 'height', 'display', 'visibility', 'z-index',
	'margin', 'transform', 'box-sizing', 'overflow', 'max-width', 'max-height', 'pointer-events'];

/** 首次钉住前快照节点原内联样式（幂等；同一节点多次改矩形不覆盖快照）。 */
function composerSeatCaptureStyle(node) {
	if (node === null || node === undefined) return null;
	try {
		if (node.__dshmComposerSeatStyle !== undefined && node.__dshmComposerSeatStyle !== null) return node.__dshmComposerSeatStyle;
	} catch (error) { /* 非可扩展节点 */ }
	const style = node !== null && node !== undefined ? node.style : null;
	if (style === undefined || style === null) return null;
	const saved = new Map();
	for (const key of COMPOSER_SEAT_PIN_PROPS) {
		let value = '';
		let priority = '';
		try {
			if (typeof style.getPropertyValue === 'function') value = String(style.getPropertyValue(key) || '');
		} catch (error) { value = ''; }
		try {
			if (typeof style.getPropertyPriority === 'function') priority = String(style.getPropertyPriority(key) || '');
		} catch (error) { priority = ''; }
		saved.set(key, { value, priority });
	}
	try {
		Object.defineProperty(node, '__dshmComposerSeatStyle', { value: saved, configurable: true, writable: true });
	} catch (error) {
		try { node.__dshmComposerSeatStyle = saved; } catch (inner) { /* 冻结节点：放弃快照 */ }
	}
	return saved;
}

/**
 * 祖先是否会成为 fixed 后代的包含块：transform / perspective / filter / backdrop-filter /
 * contain(paint|layout|strict|content) 或 will-change 声明了这些属性。读不到计算样式时按
 * "不构成包含块" 处理，保持旧的视口坐标行为（也兼容门禁里的轻量假 DOM）。
 */
function composerSeatIsFixedContainingBlock(el) {
	if (el === null || el === undefined) return false;
	if (typeof getComputedStyle !== 'function') return false;
	let style = null;
	try { style = getComputedStyle(el); } catch (error) { return false; }
	if (style === null || style === undefined) return false;
	const read = (prop) => {
		try {
			const value = style[prop];
			return typeof value === 'string' ? value.trim().toLowerCase() : '';
		} catch (error) { return ''; }
	};
	for (const prop of ['transform', 'perspective', 'filter', 'backdropFilter', 'webkitBackdropFilter']) {
		const value = read(prop);
		if (value.length > 0 && value !== 'none') return true;
	}
	const contain = read('contain');
	if (contain.length > 0 && /(^|\s)(paint|layout|strict|content)(\s|$)/.test(contain)) return true;
	const willChange = read('willChange');
	if (willChange.length > 0
		&& /(^|[\s,])(transform|perspective|filter|backdrop-filter|webkit-backdrop-filter|contain)([\s,]|$)/.test(willChange)) return true;
	return false;
}

/**
 * 最近 fixed 包含块祖先的 padding-box 视口原点与缩放。
 * fixed 的 left/top 相对它而不是视口；页面祖先常为虚拟滚动 / 布局挂 will-change:transform，
 * 不补偿就会把锚点平移祖先偏移（例如 x=140 被渲染到 280+140=420）。未命中返回 null。
 */
function composerSeatFixedOrigin(node) {
	let current = null;
	try { current = node !== null && node !== undefined ? (node.parentElement ?? null) : null; } catch (error) { return null; }
	let guard = 0;
	while (current !== null && current !== undefined && guard < 64) {
		guard += 1;
		if (composerSeatIsFixedContainingBlock(current)) {
			let box = null;
			try {
				box = typeof current.getBoundingClientRect === 'function' ? current.getBoundingClientRect() : null;
			} catch (error) { box = null; }
			if (box === null || box === undefined || !Number.isFinite(box.left) || !Number.isFinite(box.top)) return null;
			const clientLeft = Number.isFinite(current.clientLeft) ? current.clientLeft : 0;
			const clientTop = Number.isFinite(current.clientTop) ? current.clientTop : 0;
			const offsetWidth = Number.isFinite(current.offsetWidth) ? current.offsetWidth : 0;
			const offsetHeight = Number.isFinite(current.offsetHeight) ? current.offsetHeight : 0;
			const borderWidth = Number.isFinite(box.width) ? box.width : 0;
			const borderHeight = Number.isFinite(box.height) ? box.height : 0;
			const scaleX = offsetWidth > 0 && borderWidth > 0 ? borderWidth / offsetWidth : 1;
			const scaleY = offsetHeight > 0 && borderHeight > 0 ? borderHeight / offsetHeight : 1;
			return {
				left: box.left + clientLeft * scaleX,
				top: box.top + clientTop * scaleY,
				scaleX: scaleX > 0 ? scaleX : 1,
				scaleY: scaleY > 0 ? scaleY : 1
			};
		}
		try { current = current.parentElement ?? null; } catch (error) { return null; }
	}
	return null;
}

/** 钉住期间祖先 overflow 裁剪的临时解除：fixed 节点仍在祖先 DOM 里，祖先 hidden/auto/scroll
 * 会把伸出去的按钮裁掉导致不可点。钉住时按引用计数改成 overflow:visible，解钉时按原内联值
 * 与优先级完整回收；只改内联样式，不动属性，避免触发观察器。 */
const COMPOSER_SEAT_CLIP_PROPS = ['overflow', 'overflow-x', 'overflow-y'];
const composerSeatClipState = new Map();

/** 祖先是否裁剪溢出（computed 优先，退回内联）；非 visible 的 overflow 都视为裁剪。 */
function composerSeatAncestorClips(el) {
	const values = [
		composerSeatStyleValue(el, 'overflow').toLowerCase(),
		composerSeatStyleValue(el, 'overflow-x').toLowerCase(),
		composerSeatStyleValue(el, 'overflow-y').toLowerCase()
	];
	for (const value of values) {
		if (value.length === 0) continue;
		const tokens = value.split(/\s+/);
		for (const token of tokens) {
			if (token.length > 0 && token !== 'visible') return true;
		}
	}
	return false;
}

/** 钉住节点到最近 fixed 包含块之间的裁剪祖先；没有包含块祖先时 fixed 相对视口，不被裁剪。 */
function composerSeatClipAncestors(node) {
	const out = [];
	if (node === null || node === undefined) return out;
	let current = null;
	try { current = node.parentElement ?? null; } catch (error) { return out; }
	const chain = [];
	let hasContainingBlock = false;
	let guard = 0;
	while (current !== null && current !== undefined && guard < 64) {
		guard += 1;
		if (typeof document !== 'undefined' && document !== null
			&& (current === document.body || current === document.documentElement)) break;
		chain.push(current);
		if (!hasContainingBlock && composerSeatIsFixedContainingBlock(current)) hasContainingBlock = true;
		try { current = current.parentElement ?? null; } catch (error) { current = null; }
	}
	if (!hasContainingBlock) return out;
	for (const el of chain) {
		if (composerSeatAncestorClips(el)) out.push(el);
	}
	return out;
}

/** 钉住时解除祖先裁剪（同一节点只解除一次，祖先按引用计数共享）。 */
function composerSeatReleaseClip(node) {
	if (node === null || node === undefined) return;
	try {
		if (node.__dshmComposerSeatClip !== undefined && node.__dshmComposerSeatClip !== null) return;
	} catch (error) { return; }
	const list = composerSeatClipAncestors(node);
	if (list.length === 0) return;
	const held = [];
	for (const el of list) {
		let entry = composerSeatClipState.get(el);
		if (entry === undefined) {
			const saved = new Map();
			const style = el !== null && el !== undefined ? el.style : null;
			for (const key of COMPOSER_SEAT_CLIP_PROPS) {
				let value = '';
				let priority = '';
				try {
					if (style !== null && style !== undefined && typeof style.getPropertyValue === 'function') {
						value = String(style.getPropertyValue(key) || '');
					}
				} catch (error) { value = ''; }
				try {
					if (style !== null && style !== undefined && typeof style.getPropertyPriority === 'function') {
						priority = String(style.getPropertyPriority(key) || '');
					}
				} catch (error) { priority = ''; }
				saved.set(key, { value, priority });
			}
			entry = { count: 0, saved };
			composerSeatClipState.set(el, entry);
		}
		entry.count += 1;
		held.push(el);
		const style = el !== null && el !== undefined ? el.style : null;
		if (style !== null && style !== undefined && typeof style.setProperty === 'function') {
			try {
				style.setProperty('overflow', 'visible', 'important');
				style.setProperty('overflow-x', 'visible', 'important');
				style.setProperty('overflow-y', 'visible', 'important');
			} catch (error) { /* 节点已失效 */ }
		}
	}
	try {
		Object.defineProperty(node, '__dshmComposerSeatClip', { value: held, configurable: true, writable: true });
	} catch (error) {
		try { node.__dshmComposerSeatClip = held; } catch (inner) { /* 冻结节点 */ }
	}
}

/** 解钉时回收祖先裁剪：引用计数归零即恢复原内联 overflow 值 / 优先级。 */
function composerSeatRestoreClip(node) {
	if (node === null || node === undefined) return;
	let held = null;
	try { held = node.__dshmComposerSeatClip !== undefined ? node.__dshmComposerSeatClip : null; } catch (error) { held = null; }
	if (held === null || held === undefined) return;
	try { delete node.__dshmComposerSeatClip; } catch (error) { /* 冻结节点 */ }
	for (const el of held) {
		const entry = composerSeatClipState.get(el);
		if (entry === undefined) continue;
		entry.count -= 1;
		if (entry.count > 0) continue;
		composerSeatClipState.delete(el);
		const style = el !== null && el !== undefined ? el.style : null;
		if (style === null || style === undefined || typeof style.setProperty !== 'function') continue;
		for (const key of COMPOSER_SEAT_CLIP_PROPS) {
			const savedEntry = entry.saved.get(key);
			try {
				if (savedEntry !== null && savedEntry !== undefined && typeof savedEntry.value === 'string'
					&& savedEntry.value.length > 0) {
					style.setProperty(key, savedEntry.value, savedEntry.priority || '');
				} else if (typeof style.removeProperty === 'function') {
					style.removeProperty(key);
				}
			} catch (error) { /* 节点已失效 */ }
		}
	}
}

/** 写钉住样式（不含误差修正）；返回是否写入成功。 */
function applyComposerSeatPin(node, rect, interactive) {
	const style = node !== null && node !== undefined ? node.style : null;
	if (style === undefined || style === null || typeof style.setProperty !== 'function') return false;
	composerSeatCaptureStyle(node);
	// 先解除祖先裁剪：裁剪祖先改 overflow 也可能改变布局，之后的实测会把变化一并吸收。
	composerSeatReleaseClip(node);
	const px = (value) => Math.round(value) + 'px';
	// fixed 相对最近的包含块祖先定位：按真实 DOM 位置换算到该祖先的局部坐标；
	// 没有包含块祖先时保持视口坐标（origin=null），不写死任何偏移。
	const origin = composerSeatFixedOrigin(node);
	const left = origin === null ? rect.x : (rect.x - origin.left) / origin.scaleX;
	const top = origin === null ? rect.y : (rect.y - origin.top) / origin.scaleY;
	try {
		style.setProperty('position', 'fixed', 'important');
		style.setProperty('left', px(left), 'important');
		style.setProperty('top', px(top), 'important');
		style.setProperty('width', px(rect.width), 'important');
		style.setProperty('height', px(rect.height), 'important');
		style.setProperty('display', 'block', 'important');
		style.setProperty('visibility', 'visible', 'important');
		style.setProperty('z-index', '85', 'important');
		style.setProperty('margin', '0', 'important');
		style.setProperty('transform', 'none', 'important');
		style.setProperty('box-sizing', 'border-box', 'important');
		style.setProperty('overflow', interactive === true ? 'auto' : 'visible', 'important');
		style.setProperty('max-width', 'none', 'important');
		style.setProperty('max-height', 'none', 'important');
		style.setProperty('pointer-events', interactive === true ? 'auto' : 'none', 'important');
	} catch (error) {
		return false;
	}
	return true;
}

/** 全部显隐 / 钉住样式落定后的剩余误差修正：实测真实视口矩形与当前包含块原点 / 缩放，
 * 最多两轮；只改 left/top 内联属性，不触发观察器，不写常数偏移。 */
function settleComposerSeatPin(node, rect) {
	const style = node !== null && node !== undefined ? node.style : null;
	if (style === null || style === undefined || typeof style.setProperty !== 'function') return;
	const readPx = (prop) => {
		let raw = '';
		try { raw = typeof style.getPropertyValue === 'function' ? String(style.getPropertyValue(prop) || '') : ''; } catch (error) { raw = ''; }
		const parsed = Number.parseFloat(raw);
		return Number.isFinite(parsed) ? parsed : 0;
	};
	for (let pass = 0; pass < 2; pass += 1) {
		let box = null;
		try {
			box = node !== null && node !== undefined && typeof node.getBoundingClientRect === 'function'
				? node.getBoundingClientRect() : null;
		} catch (error) { box = null; }
		if (box === null || box === undefined || !Number.isFinite(box.left) || !Number.isFinite(box.top)) return;
		// 不可测（无布局的轻量夹具 / display:none）时不修正，避免把零矩形当成真实位置。
		if (!(box.width > 0) || !(box.height > 0)) return;
		const origin = composerSeatFixedOrigin(node);
		const scaleX = origin !== null && Number.isFinite(origin.scaleX) && origin.scaleX > 0 ? origin.scaleX : 1;
		const scaleY = origin !== null && Number.isFinite(origin.scaleY) && origin.scaleY > 0 ? origin.scaleY : 1;
		const deltaX = rect.x - box.left;
		const deltaY = rect.y - box.top;
		if (Math.abs(deltaX) < 0.5 && Math.abs(deltaY) < 0.5) return;
		const nextLeft = readPx('left') + deltaX / scaleX;
		const nextTop = readPx('top') + deltaY / scaleY;
		if (!Number.isFinite(nextLeft) || !Number.isFinite(nextTop)) return;
		const fine = (value) => (Math.round(value * 100) / 100) + 'px';
		try {
			style.setProperty('left', fine(nextLeft), 'important');
			style.setProperty('top', fine(nextTop), 'important');
		} catch (error) { return; }
	}
}

/** 把槽锚点钉到原生矩形（幂等）；只写本面需要的布局属性，不改原版其它样式。 */
function pinComposerSeat(node, rect, interactive) {
	if (!applyComposerSeatPin(node, rect, interactive)) return false;
	settleComposerSeatPin(node, rect);
	return true;
}

/** 钉住真实第三方子项 / dock 根：保留原节点事件，可实际交互，并打可见标记供 CSS 放行。 */
function pinComposerSeatItem(node, rect, attr) {
	if (!applyComposerSeatPin(node, rect, true)) return false;
	try {
		if (typeof node.setAttribute === 'function') node.setAttribute(attr, '');
		if (attr === 'data-dshm-composer-seat-item') node.setAttribute('data-dshm-composer-seat-item', '');
	} catch (error) { /* 节点已脱离 */ }
	settleComposerSeatPin(node, rect);
	return true;
}

/** 撤销钉住并恢复节点原内联样式（回退到"由 #root 隐藏"的默认态）。 */
function unpinComposerSeat(node) {
	const style = node !== null && node !== undefined ? node.style : null;
	let saved = null;
	try {
		saved = node !== null && node !== undefined && node.__dshmComposerSeatStyle !== undefined
			? node.__dshmComposerSeatStyle : null;
	} catch (error) { saved = null; }
	if (style !== undefined && style !== null && typeof style.removeProperty === 'function') {
		for (const key of COMPOSER_SEAT_PIN_PROPS) {
			try {
				const entry = saved !== null && saved !== undefined && typeof saved.get === 'function' ? saved.get(key) : null;
				if (entry !== null && entry !== undefined && typeof entry.value === 'string' && entry.value.length > 0
					&& typeof style.setProperty === 'function') {
					style.setProperty(key, entry.value, entry.priority || '');
				} else {
					style.removeProperty(key);
				}
			} catch (error) { /* 节点已失效 */ }
		}
	}
	// 回收祖先裁剪：与节点内联样式恢复同拍完成，避免祖先长时间停留在临时 overflow:visible。
	composerSeatRestoreClip(node);
	try {
		if (node !== null && node !== undefined && node.__dshmComposerSeatStyle !== undefined) delete node.__dshmComposerSeatStyle;
	} catch (error) { /* 冻结节点 */ }
	try {
		if (node !== null && node !== undefined && typeof node.removeAttribute === 'function') {
			node.removeAttribute('data-dshm-composer-seat-item');
			node.removeAttribute('data-dshm-composer-dock-root');
			node.removeAttribute('data-dshm-composer-dock-show');
			node.removeAttribute('data-dshm-composer-dock-hide');
		}
	} catch (error) { /* 节点已失效 */ }
}

/**
 * 一次现读：逐槽定位 + 会话隔离 + 接管/内容判定 + 矩形钉住。
 * 第三方真实子项按 [data-slot-item] 归属隔离；官方 / 空 / 隐藏 / 跨会话项不钉不露出；
 * DOM 为空时收回旧钉住（不让出空间）。pinned 记录 seat → 节点数组，卸载时逐个撤销。
 */
function scanComposerSeats(sessionId, rects, previous) {
	const seats = [];
	const pinned = new Map();
	const addPinned = (seat, node) => {
		const list = pinned.get(seat);
		if (list === undefined) pinned.set(seat, [node]);
		else if (!list.includes(node)) list.push(node);
	};
	let anyReady = false;
	let firstError = '';
	for (const def of COMPOSER_SEAT_DEFS) {
		const entry = { id: def.seat, ready: false, error: '', width: 0, height: 0, module: '' };
		if (sessionId.length === 0 && def.hero !== true) {
			entry.error = 'composer-seats-missing-session';
		} else {
			const owned = composerSeatOwnedNodes(def, sessionId);
			if (owned.length === 0) {
				entry.error = 'composer-seat-missing';
			} else if (owned.length > 1) {
				entry.error = 'composer-seat-ambiguous';
			} else {
				const node = owned[0];
				const moduleName = composerSeatModule(node);
				entry.module = moduleName;
				const usable = heroOptionsUsableContent(node);
				// 所有槽都只承载第三方真实贡献：整段接管槽只认根 data-plugin；
				// 其余子槽允许根 stock + 任一嵌套 [data-slot]/[data-slot-item] 的第三方内容。
				const takeoverSlot = def.takeover === true || def.externalOnly === true;
				const external = takeoverSlot
					? composerSeatExternal(moduleName)
					: composerSeatExternalContribution(node);
				let ready = usable > 0 && external;
				if (!ready) {
					entry.error = usable > 0 ? 'composer-seat-native-fallback' : 'composer-seat-empty';
				} else {
					const rect = composerSeatRectOf(rects, def.seat);
					// 浮层 / 内联槽没有独立矩形：内容随原版自身布局（portal / 编辑器内联）出现。
					if (rect !== null) {
						const rootExternal = composerSeatExternal(moduleName) && usable > 0;
						if (rootExternal || takeoverSlot) {
							if (pinComposerSeat(node, rect, false)) {
								entry.width = Math.round(rect.width);
								entry.height = Math.round(rect.height);
								addPinned(def.seat, node);
							} else {
								ready = false;
								entry.error = 'composer-seat-unpinnable';
							}
						} else {
							// stock 根 + 第三方子项：只钉真实第三方 [data-slot-item]，官方 / 空 / 隐藏 / 跨会话项保持隐藏。
							const items = composerSeatExternalItems(node);
							let pinnedItems = 0;
							for (const item of items) {
								if (pinComposerSeatItem(item, rect, 'data-dshm-composer-seat-item')) {
									addPinned(def.seat, item);
									pinnedItems += 1;
								}
							}
							if (pinnedItems === 0 && items.length > 0 && pinComposerSeat(node, rect, false)) {
								// 夹具 / 无独立样式的子项：退回钉住根节点，几何一致。
								addPinned(def.seat, node);
								pinnedItems = 1;
							}
							if (pinnedItems > 0) {
								entry.width = Math.round(rect.width);
								entry.height = Math.round(rect.height);
								if (items.length > 0) entry.module = composerSeatModule(items[0]);
							} else {
								ready = false;
								entry.error = 'composer-seat-unpinnable';
							}
						}
					} else if (def.inline !== true) {
						ready = false;
						entry.error = 'composer-seat-rect-missing';
					}
					entry.ready = ready;
					if (ready) anyReady = true;
				}
			}
		}
		if (!entry.ready && entry.error.length > 0 && firstError.length === 0) firstError = entry.error;
		seats.push(entry);
	}
	// 整卡接管优先：composer 链接管时它已包含 bar，bar 槽不再单独钉住（否则同一份控件叠两遍）。
	const composerSeat = seats.find((seat) => seat.id === 'conversation.composer');
	const barSeat = seats.find((seat) => seat.id === 'conversation.composer.bar');
	if (composerSeat !== undefined && barSeat !== undefined && composerSeat.ready === true && barSeat.ready === true) {
		barSeat.ready = false;
		barSeat.error = 'composer-seat-superseded';
		const barNodes = pinned.get('conversation.composer.bar');
		if (barNodes !== undefined) {
			pinned.delete('conversation.composer.bar');
			for (const barNode of barNodes) unpinComposerSeat(barNode);
		}
		anyReady = true;
	}
	// 摘掉上一拍钉住、这一拍不再钉的节点（换会话 / 槽位消失 / 判定回退）。
	if (previous !== null && previous !== undefined) {
		for (const [seat, oldNodes] of previous) {
			const nextNodes = pinned.get(seat) ?? [];
			for (const oldNode of oldNodes) {
				if (!nextNodes.includes(oldNode)) unpinComposerSeat(oldNode);
			}
		}
	}
	return {
		seats,
		ready: anyReady,
		error: anyReady ? '' : (firstError.length > 0 ? firstError : 'composer-seats-empty'),
		pinned
	};
}

/** 清除 dock 上一次打的显隐标记（换项 / 失活 / 卸载）。 */
function clearComposerDockMarks(state) {
	if (state === null || state === undefined || !Array.isArray(state.dockMarked)) return;
	for (const node of state.dockMarked) {
		try {
			if (typeof node.removeAttribute === 'function') {
				node.removeAttribute('data-dshm-composer-dock-root');
				node.removeAttribute('data-dshm-composer-dock-show');
				node.removeAttribute('data-dshm-composer-dock-hide');
			}
		} catch (error) { /* 节点已脱离 */ }
	}
	state.dockMarked = [];
}

/**
 * 独立 composer dock（槽 id conversation.composer.dock）：只把第三方可见 [data-slot-item]
 * 从其官方片段里隔离出来，把真实 dock 槽根钉到原生预留矩形；官方 / 空 / 隐藏 / 跨会话项
 * 打隐藏标记。整卡 / bar 接管时 dock 随整卡渲染，独立座让位（不双绘）。
 */
function scanComposerDockSeat(sessionId, rects, takeover) {
	const entry = { id: COMPOSER_DOCK_SEAT, ready: false, error: '', width: 0, height: 0, module: '', node: null, show: [], hide: [] };
	if (sessionId.length === 0) { entry.error = 'composer-seats-missing-session'; return entry; }
	if (takeover) { entry.error = 'composer-seat-superseded'; return entry; }
	const owned = composerSeatOwnedNodes({ seat: COMPOSER_DOCK_SEAT, hero: false }, sessionId);
	if (owned.length === 0) { entry.error = 'composer-seat-missing'; return entry; }
	if (owned.length > 1) { entry.error = 'composer-seat-ambiguous'; return entry; }
	const node = owned[0];
	entry.module = composerSeatModule(node);
	const externalItems = composerSeatExternalItems(node);
	if (externalItems.length === 0) {
		entry.error = heroOptionsUsableContent(node) > 0 ? 'composer-seat-native-fallback' : 'composer-seat-empty';
		return entry;
	}
	const rect = composerSeatRectOf(rects, COMPOSER_DOCK_SEAT);
	if (rect === null) { entry.error = 'composer-seat-rect-missing'; return entry; }
	if (!applyComposerSeatPin(node, rect, true)) {
		entry.error = 'composer-seat-unpinnable';
		return entry;
	}
	try {
		if (typeof node.setAttribute === 'function') node.setAttribute('data-dshm-composer-dock-root', '');
	} catch (error) { /* 节点已脱离 */ }
	// 只处理槽根自己的直接 [data-slot-item] 子项：官方 / 空 / 隐藏 / 跨会话项隐藏；
	// 第三方组件内部嵌套的列表槽项（非直接子项）绝不打隐藏标记，避免劫持插件内容。
	const all = composerSeatDirectItems(node);
	try {
		for (const item of externalItems) {
			if (typeof item.setAttribute === 'function') item.setAttribute('data-dshm-composer-dock-show', '');
			entry.show.push(item);
		}
		for (const item of all) {
			if (externalItems.includes(item)) continue;
			if (typeof item.setAttribute === 'function') item.setAttribute('data-dshm-composer-dock-hide', '');
			entry.hide.push(item);
		}
	} catch (error) { /* 节点已脱离 */ }
	// 展示 / 隐藏标记与钉住样式全部落定后，再实测实际视口矩形和祖先缩放做有限误差修正。
	settleComposerSeatPin(node, rect);
	entry.ready = true;
	entry.width = Math.round(rect.width);
	entry.height = Math.round(rect.height);
	entry.node = node;
	return entry;
}

/** 快照：`seats` 为逐槽状态，原生据此精确隐藏对应原生控件（未就绪即回退原生）。 */
function composerSeatsSnapshot(state) {
	const rects = (() => {
		try { return globalThis[COMPOSER_SEATS_RECTS_GLOBAL]; } catch (error) { return null; }
	})();
	const scan = scanComposerSeats(state.sessionId, rects, state.pinned);
	const takeover = scan.seats.some((seat) => (seat.id === 'conversation.composer' || seat.id === 'conversation.composer.bar') && seat.ready === true);
	clearComposerDockMarks(state);
	const dock = scanComposerDockSeat(state.sessionId, rects, takeover);
	if (dock.ready) {
		const list = scan.pinned.get(COMPOSER_DOCK_SEAT);
		if (list === undefined) scan.pinned.set(COMPOSER_DOCK_SEAT, [dock.node]);
		else if (!list.includes(dock.node)) list.push(dock.node);
		state.dockMarked = [dock.node].concat(dock.show, dock.hide);
		scan.seats.push({ id: dock.id, ready: true, error: '', width: dock.width, height: dock.height, module: dock.module });
	}
	// 上一拍钉住的 dock 节点若本拍失活，scan 的 previous 清理不在 dock 集合里：显式补摘。
	const oldDockNodes = state.pinnedDockNodes ?? [];
	const nowDockNodes = dock.ready ? [dock.node] : [];
	for (const oldNode of oldDockNodes) {
		if (!nowDockNodes.includes(oldNode)) unpinComposerSeat(oldNode);
	}
	state.pinnedDockNodes = nowDockNodes;
	state.pinned = scan.pinned;
	const ready = scan.ready || dock.ready;
	return {
		mode: MODE_COMPOSER_SEATS,
		sessionId: state.sessionId,
		ready,
		seats: scan.seats,
		dock: { id: dock.id, ready: dock.ready, error: dock.error, width: dock.width, height: dock.height, module: dock.module },
		error: ready ? '' : (scan.error.length > 0 ? scan.error : (dock.error.length > 0 ? dock.error : 'composer-seats-empty'))
	};
}

/**
 * 槽锚点是否来自真实的第三方注册：渲染器把注册项的模块 id 写在 `data-plugin`。
 * 空串 = 库存 / 未注册；本插件自己的模块不算第三方。
 */
function externalSlotAnchorCount(selector) {
	if (typeof document === 'undefined' || document === null) return 0;
	let anchors = [];
	try {
		anchors = document.querySelectorAll(selector);
	} catch (error) {
		return 0;
	}
	let count = 0;
	for (const anchor of anchors) {
		const moduleId = attrText(anchor, 'data-plugin');
		if (moduleId.length > 0 && moduleId !== PKG) count += 1;
	}
	return count;
}

/** 清掉本页曾经挂上的可见属性（只处理我们写的那一个）。 */
function clearVisibleAttribute(node, name) {
	if (node === null || node === undefined) return;
	try {
		if (node.hasAttribute !== undefined && node.hasAttribute(name)) node.removeAttribute(name);
	} catch (error) { /* 节点已脱离文档 */ }
}

/**
 * 扫描审批卡：注册 + 会话 + 请求键 + 卡根逐项对账。
 * @returns `{status, node, registered, expired, error}`；`node` 仅在 ready / expired 时是卡根。
 */
function scanApprovalCard(pending, sessionId, callId) {
	if (typeof sessionId !== 'string' || sessionId.length === 0) {
		return { status: 'missing-session', node: null, registered: false, expired: false, error: 'approval-missing-session' };
	}
	if (typeof document === 'undefined' || document === null) {
		return { status: 'missing', node: null, registered: false, expired: false, error: 'approval-missing' };
	}
	const registered = externalSlotAnchorCount(APPROVAL_DETAIL_ANCHOR_SELECTOR) > 0;
	if (!registered) {
		return { status: 'unregistered', node: null, registered: false, expired: false, error: 'approval-unregistered' };
	}
	if (pending === null || pending === undefined || pending.key.length === 0) {
		return { status: 'expired', node: null, registered: true, expired: true, error: 'approval-expired' };
	}
	if (typeof callId === 'string' && callId.length > 0 && pending.callId.length > 0 && callId !== pending.callId) {
		return { status: 'mismatch', node: null, registered: true, expired: true, error: 'approval-target-mismatch' };
	}
	let cards = [];
	try {
		cards = document.querySelectorAll(APPROVAL_CARD_SELECTOR);
	} catch (error) {
		return { status: 'missing', node: null, registered: true, expired: false, error: 'approval-missing' };
	}
	if (cards.length === 0) {
		return { status: 'missing', node: null, registered: true, expired: true, error: 'approval-missing' };
	}
	if (cards.length > 1) {
		return { status: 'ambiguous', node: null, registered: true, expired: true, error: 'approval-ambiguous' };
	}
	const card = cards[0];
	if (attrText(card, 'data-approval-key') !== pending.key) {
		return { status: 'mismatch', node: null, registered: true, expired: true, error: 'approval-target-mismatch' };
	}
	const expired = pending.answerable === false || pending.closed === true || attrText(card, 'aria-busy') === 'true';
	return {
		status: expired ? 'expired' : 'ready', node: card, registered: true, expired,
		error: expired ? 'approval-expired' : ''
	};
}

/**
 * 扫描计划评审动作条：动作条容器取自渲染器锚点的父元素（锚点自身 `display:contents`）。
 */
function scanPlanReviewActions(pending, sessionId, callId) {
	if (typeof sessionId !== 'string' || sessionId.length === 0) {
		return { status: 'missing-session', node: null, registered: false, expired: false, error: 'plan-review-missing-session' };
	}
	if (typeof document === 'undefined' || document === null) {
		return { status: 'missing', node: null, registered: false, expired: false, error: 'plan-review-missing' };
	}
	// 槽根自身的 `data-plugin` 可能是声明者（含 stock），所以根与每个 item 锚点都要看。
	const registered = externalSlotAnchorCount(PLAN_ACTIONS_ANCHOR_SELECTOR) > 0 ||
		externalSlotAnchorCount(PLAN_ACTIONS_ITEM_SELECTOR) > 0;
	if (!registered) {
		return { status: 'unregistered', node: null, registered: false, expired: false, error: 'plan-review-unregistered' };
	}
	if (pending === null || pending === undefined || pending.key.length === 0) {
		return { status: 'expired', node: null, registered: true, expired: true, error: 'plan-review-expired' };
	}
	if (typeof callId === 'string' && callId.length > 0 && pending.callId.length > 0 && callId !== pending.callId) {
		return { status: 'mismatch', node: null, registered: true, expired: true, error: 'plan-review-target-mismatch' };
	}
	let roots = [];
	try {
		roots = document.querySelectorAll(PLAN_REVIEW_ROOT_SELECTOR);
	} catch (error) {
		return { status: 'missing', node: null, registered: true, expired: false, error: 'plan-review-missing' };
	}
	if (roots.length === 0) {
		return { status: 'missing', node: null, registered: true, expired: true, error: 'plan-review-missing' };
	}
	if (roots.length > 1) {
		return { status: 'ambiguous', node: null, registered: true, expired: true, error: 'plan-review-ambiguous' };
	}
	const root = roots[0];
	if (attrText(root, 'data-plan-review-key') !== pending.key) {
		return { status: 'mismatch', node: null, registered: true, expired: true, error: 'plan-review-target-mismatch' };
	}
	// 槽根是 `display:contents`，真正的动作条容器是它的父元素（PlanReviewPanel 的 `.previewActions`）。
	const container = root.parentElement !== null ? root.parentElement : root;
	const expired = pending.closed === true;
	return {
		status: expired ? 'expired' : 'ready', node: container, registered: true, expired,
		error: expired ? 'plan-review-expired' : ''
	};
}

/** 审批 / 计划评审共用快照：R25-5 缓存未失效时零 DOM 查询 / 零几何读取，失效时现扫。 */
function approvalSurfaceSnapshot(state) {
	if (typeof state.refresh === 'function') state.refresh();
	const scan = state.scan;
	let height = state.height;
	if (!Number.isFinite(height) || height < 0) height = 0;
	return {
		mode: state.mode,
		sessionId: state.sessionId,
		requestKey: state.requestKey,
		callId: state.callId,
		registered: scan.registered === true,
		// 过期但卡仍在屏时也算"可见"：页面已把整卡切到不可点击，原生按同一请求占位。
		ready: scan.node !== null && scan.node !== undefined && (scan.status === 'ready' || scan.expired),
		expired: scan.expired === true,
		error: scan.error,
		contentHeight: height,
		closeRequested: false
	};
}

/**
 * 审批 / 计划评审载体入口。
 * @param ctx - 客户端根上下文。
 * @param mode - `approval-card` 或 `plan-review-actions`。
 */
function applyApprovalSurfaceMode(ctx, mode) {
	activeMode = mode;
	const planReview = mode === MODE_PLAN_REVIEW_ACTIONS;
	const sessionId = readSessionId();
	const state = {
		ctx,
		mode,
		planReview,
		sessionId,
		requestKey: readRequestKey(),
		callId: readCallId(),
		visibleNode: null,
		last: '',
		scan: { status: 'missing', node: null, registered: false, expired: false, error: '' },
		height: 0,
		pendingSig: null,
		scanReady: false,
		dirty: true,
		refresh: null
	};
	const bridge = {
		mode,
		sessionId,
		requestKey: state.requestKey,
		callId: state.callId,
		snapshot() { return approvalSurfaceSnapshot(state); }
	};

	ctx.effect(() => {
		const root = typeof document !== 'undefined' && document !== null ? document.documentElement : null;
		if (root !== null) root.setAttribute(MODE_ATTR, mode);
		globalThis[SURFACE_GLOBAL] = bridge;

		let cssTag = null;
		if (typeof document !== 'undefined' && document !== null && document.head) {
			cssTag = document.createElement('style');
			cssTag.dataset.plugin = PKG;
			cssTag.dataset.pluginCss = CSS_TAG + '/' + mode;
			cssTag.textContent = planReview ? PLAN_ACTIONS_CSS : APPROVAL_CSS;
			document.head.appendChild(cssTag);
		}

		const visibleAttr = planReview ? PLAN_ACTIONS_VISIBLE_ATTR : APPROVAL_VISIBLE_ATTR;
		const expiredAttr = planReview ? PLAN_ACTIONS_EXPIRED_ATTR : APPROVAL_EXPIRED_ATTR;
		const pendingNow = () => (planReview
			? readPendingPlanReview(ctx, state.sessionId) : readPendingApproval(ctx, state.sessionId));
		const pendingSignature = (pending) => (pending === null || pending === undefined ? '' :
			String(pending.key || '') + '|' + String(pending.callId || '') + '|' +
			String(pending.answerable) + '|' + String(pending.closed));
		const setAttrIfChanged = (node, name, value) => {
			try {
				if (value === null) {
					if (typeof node.hasAttribute === 'function' ? node.hasAttribute(name) : node.getAttribute(name) !== null) {
						node.removeAttribute(name);
					}
					return;
				}
				if (typeof node.getAttribute === 'function' && node.getAttribute(name) === value) return;
				if (typeof node.setAttribute === 'function') node.setAttribute(name, value);
			} catch (error) { /* 节点已脱离文档 */ }
		};
		const syncVisible = () => {
			const scan = state.scan;
			const next = scan.node !== null && scan.node !== undefined ? scan.node : null;
			if (state.visibleNode !== next) {
				clearVisibleAttribute(state.visibleNode, visibleAttr);
				clearVisibleAttribute(state.visibleNode, expiredAttr);
				state.visibleNode = next;
			}
			if (state.visibleNode !== null) {
				setAttrIfChanged(state.visibleNode, visibleAttr, '');
				setAttrIfChanged(state.visibleNode, expiredAttr, scan.expired ? 'true' : null);
			}
		};
		let resizeObserver = null;
		let resizedNode = null;
		const syncResizeWatch = () => {
			if (typeof ResizeObserver !== 'function') return;
			const node = state.scan.node !== null && state.scan.node !== undefined ? state.scan.node : null;
			if (node === resizedNode) return;
			if (resizeObserver === null) {
				try {
					resizeObserver = new ResizeObserver(() => { state.dirty = true; schedulePublish(); });
				} catch (error) { resizeObserver = null; return; }
			}
			try { resizeObserver.disconnect(); } catch (error) { /* ignore */ }
			if (node !== null) {
				try { resizeObserver.observe(node); } catch (error) { /* detached */ }
			}
			resizedNode = node;
		};
		const refresh = () => {
			const pending = pendingNow();
			const sig = pendingSignature(pending);
			const node = state.scan.node;
			const connected = node === null || node === undefined || node.isConnected !== false;
			if (!state.dirty && state.scanReady && sig === state.pendingSig && connected) return false;
			state.dirty = false;
			state.pendingSig = sig;
			state.scanReady = true;
			const scan = planReview
				? scanPlanReviewActions(pending, state.sessionId, state.callId)
				: scanApprovalCard(pending, state.sessionId, state.callId);
			let height = 0;
			if (scan.node !== null && scan.node !== undefined) {
				try {
					const rect = scan.node.getBoundingClientRect();
					height = Math.ceil(rect.height);
					if (!Number.isFinite(height) || height < 0) height = 0;
				} catch (error) { height = 0; }
			}
			state.scan = scan;
			state.height = height;
			syncVisible();
			syncResizeWatch();
			return true;
		};
		state.refresh = refresh;
		const publish = () => {
			state.dirty = true;
			refresh();
			const scan = state.scan;
			const signature = scan.status + ':' + (scan.expired ? 'expired' : 'live') + ':' +
				(scan.node !== null && scan.node !== undefined ? 'shown' : 'blank');
			if (signature !== state.last) {
				state.last = signature;
				notify();
			}
		};
		let scheduledRaf = -1;
		let scheduledTimer = -1;
		const cancelScheduled = () => {
			if (scheduledRaf !== -1) {
				try { if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(scheduledRaf); } catch (error) { /* ignore */ }
				scheduledRaf = -1;
			}
			if (scheduledTimer !== -1) { clearTimeout(scheduledTimer); scheduledTimer = -1; }
		};
		const schedulePublish = () => {
			if (scheduledRaf !== -1 || scheduledTimer !== -1) return;
			if (typeof requestAnimationFrame === 'function') {
				try {
					scheduledRaf = requestAnimationFrame(() => { scheduledRaf = -1; publish(); });
					return;
				} catch (error) { scheduledRaf = -1; }
			}
			scheduledTimer = setTimeout(() => { scheduledTimer = -1; publish(); }, 80);
		};

		let observer = null;
		try {
			if (typeof MutationObserver === 'function'
				&& typeof document !== 'undefined' && document !== null && document.body) {
				// R25-5：观察器只标脏 + rAF 合并，不再每条 mutation 同步全量扫描 / 重写可见属性。
				observer = new MutationObserver(() => { state.dirty = true; schedulePublish(); });
				observer.observe(document.body, {
					childList: true,
					subtree: true,
					attributes: true,
					attributeFilter: ['data-approval-key', 'aria-busy', 'data-plan-review-key', 'data-plugin']
				});
			}
		} catch (error) { /* 没有观察器：退回 ArkUI 侧轮询快照 */ }

		const onViewportChange = () => { state.dirty = true; schedulePublish(); };
		if (typeof window !== 'undefined' && window !== null && typeof window.addEventListener === 'function') {
			try { window.addEventListener('resize', onViewportChange); } catch (error) { /* ignore */ }
		}

		let offPending = () => {};
		try {
			const observable = ctx.uiSession !== undefined && ctx.uiSession !== null ? ctx.uiSession.pendingInteractions : undefined;
			if (observable !== null && observable !== undefined && typeof observable.subscribe === 'function') {
				offPending = observable.subscribe(publish);
			}
		} catch (error) { /* 订阅失败：下面首帧同步兜底 */ }

		publish();

		return () => {
			cancelScheduled();
			if (observer !== null) {
				try { observer.disconnect(); } catch (error) { /* 已断开 */ }
				observer = null;
			}
			if (resizeObserver !== null) {
				try { resizeObserver.disconnect(); } catch (error) { /* ignore */ }
				resizeObserver = null;
			}
			if (typeof window !== 'undefined' && window !== null && typeof window.removeEventListener === 'function') {
				try { window.removeEventListener('resize', onViewportChange); } catch (error) { /* ignore */ }
			}
			try { offPending(); } catch (error) { /* 退订缺失 */ }
			clearVisibleAttribute(state.visibleNode, visibleAttr);
			state.visibleNode = null;
			state.refresh = null;
			if (globalThis[SURFACE_GLOBAL] === bridge) delete globalThis[SURFACE_GLOBAL];
			if (root !== null) root.removeAttribute(MODE_ATTR);
			if (cssTag !== null && cssTag.parentNode) cssTag.parentNode.removeChild(cssTag);
		};
	}, PKG + ': native approval surface entry');
}

/**
 * composer-seats 模式入口。只按注入会话打开一次原版会话；锚点由 stock 槽运行时给出，
 * 本面不注册槽位、不复制 DOM、不改草稿或正文。观察器保留到卸载，热启 / 换会话后自行恢复。
 * @param ctx - 客户端根上下文。
 */
function applyComposerSeatsMode(ctx) {
	activeMode = MODE_COMPOSER_SEATS;
	const sessionId = readSessionId();
	const state = {
		sessionId,
		opened: false,
		error: sessionId.length > 0 ? '' : 'composer-seats-missing-session',
		pinned: new Map(),
		dockMarked: [],
		pinnedDockNodes: []
	};
	const bridge = {
		mode: MODE_COMPOSER_SEATS,
		sessionId,
		snapshot() { return composerSeatsSnapshot(state); }
	};

	ctx.effect(() => {
		const root = typeof document !== 'undefined' && document !== null ? document.documentElement : null;
		if (root !== null) root.setAttribute(MODE_ATTR, MODE_COMPOSER_SEATS);
		globalThis[SURFACE_GLOBAL] = bridge;

		let cssTag = null;
		if (typeof document !== 'undefined' && document !== null && document.head) {
			cssTag = document.createElement('style');
			cssTag.dataset.plugin = PKG;
			cssTag.dataset.pluginCss = CSS_TAG + '/composer-seats';
			cssTag.textContent = COMPOSER_SEATS_CSS;
			document.head.appendChild(cssTag);
		}

		let bindTimer = -1;
		let observer = null;
		const deadline = Date.now() + BIND_TIMEOUT_MS;
		const stopBind = () => {
			if (bindTimer !== -1) { clearTimeout(bindTimer); bindTimer = -1; }
		};
		// 会话打开一次即停；成功与否都不再重开（未就绪由逐槽 error 表达）。
		const bind = () => {
			bindTimer = -1;
			if (state.sessionId.length === 0) return;
			if (!state.opened) {
				state.opened = openSessionOnce(state.sessionId) === true;
				if (state.opened && state.error === 'composer-seats-session-not-ready') state.error = '';
			}
			const rects = (() => {
				try { return globalThis[COMPOSER_SEATS_RECTS_GLOBAL]; } catch (error) { return null; }
			})();
			const scan = scanComposerSeats(state.sessionId, rects, state.pinned);
			state.pinned = scan.pinned;
			if (scan.ready || state.opened || Date.now() >= deadline) return;
			bindTimer = setTimeout(bind, OVERLAY_TICK_MS);
		};
		try {
			if (typeof MutationObserver === 'function'
				&& typeof document !== 'undefined' && document !== null && document.body) {
				observer = new MutationObserver(() => {
					// 槽锚点 / data-plugin / 会话归属变化 ⇒ 只唤醒原生轮询；钉住与判定只在 snapshot 里做，
					// 避免观察器用旧矩形改写页面（那会与原生当前几何打架）。
					notify();
				});
				observer.observe(document.body, {
					childList: true,
					subtree: true,
					attributes: true,
					attributeFilter: [COMPOSER_SEAT_SLOT_ATTR, COMPOSER_SEAT_PLUGIN_ATTR, COMPOSER_SEAT_SESSION_ATTR, COMPOSER_SEAT_ITEM_ATTR]
				});
			}
		} catch (error) { /* 没有观察器：快照轮询仍然现读 */ }

		bind();

		return () => {
			stopBind();
			if (observer !== null) {
				try { observer.disconnect(); } catch (error) { /* 已断开 */ }
				observer = null;
			}
			clearComposerDockMarks(state);
			for (const nodes of state.pinned.values()) {
				for (const node of nodes) unpinComposerSeat(node);
			}
			state.pinned = new Map();
			state.pinnedDockNodes = [];
			if (globalThis[SURFACE_GLOBAL] === bridge) delete globalThis[SURFACE_GLOBAL];
			if (root !== null) root.removeAttribute(MODE_ATTR);
			if (cssTag !== null && cssTag.parentNode) cssTag.parentNode.removeChild(cssTag);
			if (globalThis[COMPOSER_SEATS_RECTS_GLOBAL] !== undefined) delete globalThis[COMPOSER_SEATS_RECTS_GLOBAL];
			state.sessionId = '';
			state.opened = false;
			state.error = '';
		};
	}, PKG + ': native composer seats entry');
}

/**
 * hero-frame：`conversation.hero.frame` HOC 的**隔离承载面**。
 *
 * 这一槽没有自己的 DOM 标记：HOC 只是把整段滚动正文裹起来，装饰画在包裹层自己身上
 * （背景 / 边框 / 层叠光感）。于是这里不注册槽位、不复制 React 树，而是：
 *
 *   1. 只按注入目标定位唯一 `[data-conversation-content]`：有会话必须逐字相等；
 *      无会话（新会话首屏）只认**唯一**、无 session、`data-content-phase=hero` 的正文，
 *      0 / 多个一律不猜——新会话无目标时绝不跨会话命中；
 *   2. 只在注册台账里找到**第三方** `conversation.hero.frame` 层时才报告贡献；
 *      官方层 / 自家层 / 读不到台账都按无贡献回退原生，绝不把官方壳再画一遍；
 *   3. 命中后把该正文根钉到原生正文几何，并用 CSS **只露出包裹层自己**：
 *      `#root` 整体收起，正文根与其全部包裹/装饰子节点放行，官方滚动正文
 *      `[data-conversation-scroll]` 整棵子树隐藏——原生会话正文保持原样，互不遮挡；
 *   4. 快照严格 `{mode, sessionId, ready, error}`；未注册 / 未定位 / 没有真实包裹层
 *      都不 ready，宿主整层透明且不接命中。无 mode 的原版 WebUI 逐字节不变。
 */
const MODE_HERO_FRAME = 'hero-frame';
const HERO_FRAME_CONTENT_SELECTOR = '[data-conversation-content]';
const HERO_FRAME_SESSION_ATTR = 'data-conversation-session';
const HERO_FRAME_PHASE_ATTR = 'data-content-phase';
const HERO_FRAME_SCROLL_SELECTOR = '[data-conversation-scroll]';
const HERO_FRAME_SCROLL_ATTR = 'data-conversation-scroll';
const HERO_FRAME_RECT_GLOBAL = '__DSHM_NATIVE_HERO_FRAME_RECT__';
const HERO_FRAME_SCOPE = 'html[data-dshm-native-plugin-surface="' + MODE_HERO_FRAME + '"]';
const HERO_FRAME_CSS = [
	HERO_FRAME_SCOPE + '{background:transparent!important}',
	HERO_FRAME_SCOPE + ' body{background:transparent!important}',
	// 只藏应用外壳；body 级 portal 与主题 token 保留自己的绑定。
	HERO_FRAME_SCOPE + ' #root{visibility:hidden!important}',
	// 正文根（HOC 的父容器）放行：位置 / 尺寸由 pinHeroFrame 按原生几何内联钉住。
	HERO_FRAME_SCOPE + ' ' + HERO_FRAME_CONTENT_SELECTOR +
		'{visibility:visible!important;background:transparent!important;overflow:visible!important;' +
		'pointer-events:none!important;z-index:85!important}',
	// 正文根里的包裹层与第三方装饰全部放行：HOC 自己决定画在哪、画多大。
	HERO_FRAME_SCOPE + ' ' + HERO_FRAME_CONTENT_SELECTOR + ' *{visibility:visible!important}',
	// 官方滚动正文整棵子树隐藏：正文、composer、视图页都由原生保持，不被网页重画。
	HERO_FRAME_SCOPE + ' ' + HERO_FRAME_CONTENT_SELECTOR + ' ' + HERO_FRAME_SCROLL_SELECTOR + ','
		+ HERO_FRAME_SCOPE + ' ' + HERO_FRAME_CONTENT_SELECTOR + ' ' + HERO_FRAME_SCROLL_SELECTOR + ' *'
		+ '{visibility:hidden!important}'
].join('');

/** 台账里一条注册的包名（module 优先，其次 registrant / options 上的同名字段）。 */
function heroFrameEntryModule(entry) {
	if (entry === null || typeof entry !== 'object') return '';
	const direct = entry.module;
	if (typeof direct === 'string' && direct.length > 0) return direct;
	const registrant = entry.registrant;
	if (typeof registrant === 'string' && registrant.length > 0) return registrant;
	const options = entry.options;
	if (options !== null && typeof options === 'object') {
		const nested = options.module;
		if (typeof nested === 'string' && nested.length > 0) return nested;
		const nestedRegistrant = options.registrant;
		if (typeof nestedRegistrant === 'string' && nestedRegistrant.length > 0) return nestedRegistrant;
	}
	return '';
}

/**
 * 第三方 `conversation.hero.frame` 是否真的注册：只读 `ctx.slots` 台账，
 * 不注册、不改台账、不读 DOM。`@deepseek-ai/*` 与自身包名都不算第三方。
 */
function heroFrameContributionProbe() {
	const ledger = slotLedger;
	if (ledger === null || typeof ledger !== 'object' || typeof ledger.entriesOfSlot !== 'function') return false;
	let rows = [];
	try { rows = ledger.entriesOfSlot('conversation.hero.frame'); } catch (error) { rows = []; }
	if (!Array.isArray(rows) || rows.length === 0) {
		try { rows = typeof ledger.entries === 'function' ? ledger.entries('conversation.hero.frame') : []; } catch (error) { rows = []; }
	}
	if (!Array.isArray(rows)) return false;
	for (const entry of rows) {
		const moduleName = heroFrameEntryModule(entry);
		if (moduleName.length === 0 || moduleName === PKG || moduleName.startsWith('@deepseek-ai/')) continue;
		return true;
	}
	return false;
}

/** 注入的原生正文矩形；缺 / 越界时退回当前视口（WebView 本身已按正文区铺满）。 */
function heroFrameRect() {
	let raw = null;
	try { raw = globalThis[HERO_FRAME_RECT_GLOBAL]; } catch (error) { raw = null; }
	if (isRecord(raw)) {
		const x = raw.x;
		const y = raw.y;
		const width = raw.width;
		const height = raw.height;
		if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(width) && Number.isFinite(height) &&
			width > 0 && height > 0 && width <= 8192 && height <= 8192 && Math.abs(x) <= 16384 && Math.abs(y) <= 16384) {
			return { x, y, width, height };
		}
	}
	const width = Number(globalThis.innerWidth);
	const height = Number(globalThis.innerHeight);
	if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
	return { x: 0, y: 0, width, height };
}

/** 本次注入目标下的正文根；空会话只认唯一 phase=hero 的无会话正文。 */
function heroFrameOwnedRoots(sessionId) {
	if (typeof document === 'undefined' || document === null) return [];
	let list = [];
	try { list = document.querySelectorAll(HERO_FRAME_CONTENT_SELECTOR); } catch (error) { return []; }
	const roots = [];
	for (const root of list) {
		if (root === null || root === undefined || typeof root.getAttribute !== 'function') continue;
		const value = root.getAttribute(HERO_FRAME_SESSION_ATTR);
		if (sessionId.length > 0) {
			if (value === sessionId) roots.push(root);
			continue;
		}
		if (typeof value === 'string' && value.length > 0) continue;
		if (root.getAttribute(HERO_FRAME_PHASE_ATTR) !== 'hero') continue;
		roots.push(root);
	}
	return roots;
}

/** 正文根里唯一的官方滚动正文；0 / 多都不定位。 */
function heroFrameScrollOf(root) {
	let list = [];
	try { list = root.querySelectorAll(HERO_FRAME_SCROLL_SELECTOR); } catch (error) { return { scroll: null, error: 'hero-frame-scroll-missing' }; }
	if (list.length === 0) return { scroll: null, error: 'hero-frame-scroll-missing' };
	if (list.length > 1) return { scroll: null, error: 'hero-frame-scroll-ambiguous' };
	return { scroll: list[0], error: '' };
}

/**
 * 包裹层是否真的存在：scroll 的祖先是正文根（至少一层），或正文根里另有
 * 可用的非 scroll 子节点（HOC 用片段返回装饰）。两者皆无 ⇒ 注册了但没有真实包裹内容。
 */
function heroFrameHasWrapping(root, scroll) {
	let node = scroll !== null && scroll !== undefined ? scroll.parentElement : null;
	let steps = 0;
	while (node !== null && node !== undefined && node !== root && steps < 64) {
		steps++;
		node = node.parentElement;
	}
	if (steps > 0 && node === root) return true;
	let children = [];
	try { children = Array.isArray(root.children) ? root.children : []; } catch (error) { children = []; }
	for (const child of children) {
		if (child === scroll) continue;
		if (heroOptionsUsableContent(child)) return true;
	}
	return false;
}

/** 把正文根钉到原生正文几何（幂等）；只写本面需要的布局属性。 */
function pinHeroFrame(root, rect) {
	const style = root !== null && root !== undefined ? root.style : null;
	if (style === undefined || style === null || typeof style.setProperty !== 'function') return false;
	const px = (value) => Math.round(value) + 'px';
	try {
		style.setProperty('position', 'fixed', 'important');
		style.setProperty('left', px(rect.x), 'important');
		style.setProperty('top', px(rect.y), 'important');
		style.setProperty('width', px(rect.width), 'important');
		style.setProperty('height', px(rect.height), 'important');
		style.setProperty('margin', '0', 'important');
		style.setProperty('transform', 'none', 'important');
		style.setProperty('box-sizing', 'border-box', 'important');
		style.setProperty('overflow', 'visible', 'important');
		style.setProperty('max-width', 'none', 'important');
		style.setProperty('max-height', 'none', 'important');
		style.setProperty('background', 'transparent', 'important');
		style.setProperty('visibility', 'visible', 'important');
		style.setProperty('pointer-events', 'none', 'important');
	} catch (error) {
		return false;
	}
	return true;
}

/** 撤销钉住（回退到"由 #root 隐藏"的默认态）。 */
function unpinHeroFrame(root) {
	const style = root !== null && root !== undefined ? root.style : null;
	if (style === undefined || style === null || typeof style.removeProperty !== 'function') return;
	for (const key of ['position', 'left', 'top', 'width', 'height', 'margin', 'transform', 'box-sizing',
		'overflow', 'max-width', 'max-height', 'background', 'visibility', 'pointer-events']) {
		try { style.removeProperty(key); } catch (error) { /* 节点已失效 */ }
	}
}

/**
 * 一次现读：第三方注册 + 唯一目标正文 + 唯一滚动正文 + 真实包裹层 + 几何钉住。
 * R25-5：同一正文根 + 同一几何时不重复写 14 条内联样式（原实现每拍写一次强制样式重算）。
 * @param state - `{sessionId, pinned, pinSignature}`。
 * @returns `{ready, error}`；未就绪时摘掉上一拍钉住的正文根。
 */
function scanHeroFrame(state) {
	const dropPin = () => {
		if (state.pinned !== null) { unpinHeroFrame(state.pinned); state.pinned = null; }
		state.pinSignature = '';
	};
	if (!heroFrameContributionProbe()) {
		dropPin();
		return { ready: false, error: 'hero-frame-native-fallback' };
	}
	const roots = heroFrameOwnedRoots(state.sessionId);
	if (roots.length === 0) {
		dropPin();
		return { ready: false, error: 'hero-frame-missing' };
	}
	if (roots.length > 1) {
		dropPin();
		return { ready: false, error: 'hero-frame-ambiguous' };
	}
	const root = roots[0];
	const scroll = heroFrameScrollOf(root);
	if (scroll.error.length > 0) {
		dropPin();
		return { ready: false, error: scroll.error };
	}
	if (!heroFrameHasWrapping(root, scroll.scroll)) {
		dropPin();
		return { ready: false, error: 'hero-frame-empty-decoration' };
	}
	const rect = heroFrameRect();
	if (rect === null) {
		dropPin();
		return { ready: false, error: 'hero-frame-unpinnable' };
	}
	const signature = Math.round(rect.x) + ',' + Math.round(rect.y) + ',' + Math.round(rect.width) + ',' + Math.round(rect.height);
	if (state.pinned === root && state.pinSignature === signature) {
		return { ready: true, error: '' };
	}
	if (!pinHeroFrame(root, rect)) {
		dropPin();
		return { ready: false, error: 'hero-frame-unpinnable' };
	}
	if (state.pinned !== root && state.pinned !== null) unpinHeroFrame(state.pinned);
	state.pinned = root;
	state.pinSignature = signature;
	return { ready: true, error: '' };
}

/** hero-frame 快照：严格 `{mode, sessionId, ready, error}`（每次现读真实 DOM / 台账）。 */
function heroFrameSnapshot(state) {
	const scan = scanHeroFrame(state);
	return {
		mode: MODE_HERO_FRAME,
		sessionId: state.sessionId,
		ready: scan.ready,
		error: scan.ready ? '' : scan.error
	};
}

/**
 * hero-frame 模式入口：不打开会话、不注册槽位、不复制 DOM。
 * 只按注入会话（或唯一 hero 锚点）隔离第三方 HOC 包裹层；官方正文由原生保持。
 * @param ctx - 客户端根上下文。
 */
function applyHeroFrameMode(ctx) {
	activeMode = MODE_HERO_FRAME;
	const state = { sessionId: readSessionId(), pinned: null, pinSignature: '' };
	const bridge = {
		mode: MODE_HERO_FRAME,
		sessionId: state.sessionId,
		snapshot() { return heroFrameSnapshot(state); }
	};

	ctx.effect(() => {
		const root = typeof document !== 'undefined' && document !== null ? document.documentElement : null;
		if (root !== null) root.setAttribute(MODE_ATTR, MODE_HERO_FRAME);
		globalThis[SURFACE_GLOBAL] = bridge;

		let cssTag = null;
		if (typeof document !== 'undefined' && document !== null && document.head) {
			cssTag = document.createElement('style');
			cssTag.dataset.plugin = PKG;
			cssTag.dataset.pluginCss = CSS_TAG + '/hero-frame';
			cssTag.textContent = HERO_FRAME_CSS;
			document.head.appendChild(cssTag);
		}

		return () => {
			if (state.pinned !== null) { unpinHeroFrame(state.pinned); state.pinned = null; }
			if (globalThis[SURFACE_GLOBAL] === bridge) delete globalThis[SURFACE_GLOBAL];
			if (root !== null) root.removeAttribute(MODE_ATTR);
			if (cssTag !== null && cssTag.parentNode) cssTag.parentNode.removeChild(cssTag);
			state.sessionId = '';
		};
	}, PKG + ': native hero frame entry');
}

/**
 * Forge 评审页载体：真实注册 + `main` key 双闸门，选中原版评审主面板后只露出评审页根。
 */
function evaluateForgeReview(state) {
	const registered = liveEntries(state.ctx, FORGE_REVIEW_SLOT).length > 0;
	let ready = false;
	let error = '';
	if (!registered) {
		error = 'forge-review-unregistered';
	} else if (!readMainKeys(state.ctx).has(FORGE_REVIEW_PANEL)) {
		error = 'forge-review-panel-missing';
	} else {
		if (!state.selected) {
			state.selected = selectMainPanel(state.ctx, FORGE_REVIEW_PANEL) === true;
		}
		let page = null;
		try {
			page = typeof document !== 'undefined' && document !== null
				? document.querySelector(FORGE_REVIEW_PAGE_SELECTOR) : null;
		} catch (error) { page = null; }
		ready = page !== null;
		error = ready ? '' : 'forge-review-not-visible';
	}
	state.registered = registered;
	state.ready = ready;
	state.error = error;
	return {
		mode: MODE_FORGE_REVIEW,
		sessionId: state.sessionId,
		registered: state.registered,
		ready: state.ready,
		expired: false,
		error: state.error,
		closeRequested: false
	};
}

function applyForgeReviewMode(ctx) {
	activeMode = MODE_FORGE_REVIEW;
	const sessionId = readSessionId();
	const state = { ctx, sessionId, registered: false, ready: false, error: '', selected: false, last: '' };
	const bridge = {
		mode: MODE_FORGE_REVIEW,
		sessionId,
		snapshot() { return evaluateForgeReview(state); }
	};

	ctx.effect(() => {
		const root = typeof document !== 'undefined' && document !== null ? document.documentElement : null;
		if (root !== null) root.setAttribute(MODE_ATTR, MODE_FORGE_REVIEW);
		globalThis[SURFACE_GLOBAL] = bridge;

		let cssTag = null;
		if (typeof document !== 'undefined' && document !== null && document.head) {
			cssTag = document.createElement('style');
			cssTag.dataset.plugin = PKG;
			cssTag.dataset.pluginCss = CSS_TAG + '/forge-review';
			cssTag.textContent = FORGE_REVIEW_CSS;
			document.head.appendChild(cssTag);
		}

		const publish = () => {
			const snapshot = evaluateForgeReview(state);
			const signature = snapshot.registered + ':' + snapshot.ready + ':' + snapshot.error;
			if (signature !== state.last) {
				state.last = signature;
				notify();
			}
		};

		let offMain = () => {};
		try {
			if (ctx.slots && typeof ctx.slots.subscribe === 'function') {
				offMain = ctx.slots.subscribe(MAIN_SLOT, () => {
					state.selected = false;
					publish();
				});
			}
		} catch (error) { /* 订阅失败：轮询兜底 */ }

		publish();

		return () => {
			try { offMain(); } catch (error) { /* 退订缺失 */ }
			if (globalThis[SURFACE_GLOBAL] === bridge) delete globalThis[SURFACE_GLOBAL];
			if (root !== null) root.removeAttribute(MODE_ATTR);
			if (cssTag !== null && cssTag.parentNode) cssTag.parentNode.removeChild(cssTag);
			state.sessionId = '';
			state.selected = false;
			state.ready = false;
		};
	}, PKG + ': native forge review entry');
}

/**
 * 插件入口（浏览器半边）。
 *
 * **只有显式模式**才做任何事：原生在 document start 写入
 * `globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__`：
 *   · `"settings"`    → 原生设置页正文（注册专用 main 面板）；
 *   · `"right-dock"`  → 原生右坞页签（不换页，只显示上游 `rightbar`），
 *                       另读 `__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__`；
 *   · `"main-panel"`  → 原生内容区里的**原版插件 main 面板**（不注册槽位，只选中上游的），
 *                       另读 `__DSHM_NATIVE_PLUGIN_SURFACE_PANEL_ID__`（空 ⇒ 目录第一条）；
 *   · `"session-header"` → 原生会话头弹窗（不换页，只显示上游真实会话头工具条），
 *                       读 `__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__`。
 *   · `"session-panel"`  → 原生会话面板面（不换页、不重画）：按精确注入会话点开一次
 *                       stock `ChatAside` 里的真实 SessionPanel，读
 *                       `__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__`；收起仍走 stock，
 *                       快照只有 `{sessionId, ready, closeRequested, error}`。
 *   · `"shell-overlay"`  → 原生 ROOT WebUI 浮层（不注册槽位、不画自己的节点），只用 stock
 *                       `ctx.contextMenus.open({kind:'sessionHeader', ...})` 让真实菜单上屏，
 *                       读 `__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__`（可选读
 *                       `__DSHM_NATIVE_PLUGIN_SURFACE_POINT__ = {x,y}`）。
 *   · `"native-menu"`    → ArkUI 菜单投影（不 open Web 菜单，只 resolve 后压平）；
 *   · `"command-menu"`   → 浏览器伴随命令菜单（候选 + popupSelect 选项走原版控制器），
 *                       读 `__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__`。
 *   · `"sidebar-more"`   → 浏览器伴随侧栏「更多」菜单：点开 pack 标记的真实 stock
 *                       PanelMoreMenu，隐藏其余页面，只上报 `browse-plugins` /
 *                       `create-plugin`（后者带原版草稿）；会话可空。
 *   · `"right-guide-more"` → 右侧 GuideMoreMenu：复用同一套 sidebar-more 生命周期，
 *                       先绑定**非空**注入会话并打开真实 `guide` 页签，再点开 pack 标记的
 *                       真实 GuideMoreMenu；同样只上报那两个精确动作。
 *   · `"conversation-views"` → 原生会话视图页：只显示**同一注入会话**里真实注册的
 *                       插件会话视图（内置聊天排除），读
 *                       `__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__`；视图事实由 pack 编译钩子
 *                       `__DSHM_NATIVE_CONVERSATION_VIEWS__` 实时登记。
 *   · `"sidebar-session-details"` → 侧栏详情 companion（未选中会话的原始侧栏上下文）：
 *                       读 `__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__`，只读唯一
 *                       `data-dshm-native-sidebar-session-details=<sessionId>` 钉住的
 *                       原版 section；**不打开会话**，快照由 ArkUI 轮询。
 *   · `"sidebar-session-row"` → 侧栏行内投影 companion：同一个精确会话，只读唯一
 *                       `data-dshm-native-sidebar-session-row=<sessionId>` 钉住的行内骨架
 *                       （`leading / trailing / hover` 三个内联扩展），宿主是挂在侧栏右侧、
 *                       与目标行同高的原版卡片；**不打开会话**，快照由 ArkUI 轮询。
 *   · `"sidebar-footer"` → 侧栏页脚 companion：只读唯一 `data-dshm-native-sidebar-footer`
 *                       钉住的原版 `sidebar.footer.action` 槽位（pack 补丁给 stock
 *                       `.footerActions` 打的属性），并把槽位 `wide` 强制为真。
 *                       **不打开会话**，快照是 `{ready, error, contentHeight}`，高度由 ArkUI 轮询。
 *   · `"composer-seats"` → composer / input / hero 族原版原位面：按注入会话在 stock
 *                       `[data-slot="<槽>"]` 锚点里逐槽定位并钉到原生注入的矩形表，
 *                       composer / composer.bar 只有**根锚点外部插件接管**才露出，其余子槽也只在
 *                       根或嵌套 data-slot / data-slot-item 出现**第三方真实内容**时露出；
 *                       未注册 / 官方 stock 内容由原生控件继续承载，快照逐项回报。
 * 其它情况（含桌面网页）立即 return —— 零注册、零副作用。
 *
 * @param ctx - 客户端根上下文。
 */
function apply(ctx) {
	const mode = readMode();
	// 槽台账只读引用：hero-frame 的第三方 HOC 没有 DOM 标记，只能从注册台账确认贡献。
	slotLedger = ctx !== null && typeof ctx === 'object' && ctx.slots !== null && typeof ctx.slots === 'object'
		? ctx.slots : null;
	if (mode === MODE_SETTINGS_DOMAIN_REGISTRY) {
		applySettingsDomainRegistryMode(ctx);
		return;
	}
	if (mode === MODE_SETTINGS_DOMAIN) {
		applySettingsDomainMode(ctx);
		return;
	}
	if (mode === MODE_SETTINGS || mode === MODE_GENERAL_EXTENSIONS) {
		applySettingsMode(ctx, mode);
		return;
	}
	if (mode === MODE_FILE_ACTIONS) {
		applyFileActionsMode(ctx);
		return;
	}
	if (mode === MODE_FILE_VIEWER) {
		applyFileViewerMode(ctx);
		return;
	}
	if (mode === MODE_RIGHT_DOCK) {
		applyRightDockMode(ctx);
		return;
	}
	if (mode === MODE_MAIN_PANEL) {
		applyMainPanelMode(ctx);
		return;
	}
	if (mode === MODE_SESSION_HEADER) {
		applySessionHeaderMode(ctx);
		return;
	}
	if (mode === MODE_CONVERSATION_HEADER || mode === MODE_CONVERSATION_BODY) {
		applyConversationRegionMode(ctx, mode);
		return;
	}
	if (mode === MODE_SESSION_PANEL) {
		applySessionPanelMode(ctx);
		return;
	}
	if (mode === MODE_SHELL_OVERLAY) {
		applyShellOverlayMode(ctx);
		return;
	}
	if (mode === MODE_NATIVE_MENU) {
		applyNativeMenuMode(ctx);
		return;
	}
	if (mode === MODE_COMMAND_MENU) {
		applyCommandMenuMode(ctx);
		return;
	}
	if (mode === MODE_INPUT_TRIGGER_MENU) {
		applyInputTriggerMenuMode(ctx);
		return;
	}
	if (mode === MODE_SIDEBAR_MORE) {
		applySidebarMoreMode(ctx);
		return;
	}
	if (mode === MODE_RIGHT_GUIDE_MORE) {
		applyRightGuideMoreMode(ctx);
		return;
	}
	if (mode === MODE_ASSISTANT_ACTIONS) {
		applyAssistantActionsMode(ctx);
		return;
	}
	if (mode === MODE_ACTION_CARD) {
		applyAssistantActionsMode(ctx, MODE_ACTION_CARD);
		return;
	}
	if (mode === MODE_ASSISTANT_RENDER) {
		applyAssistantActionsMode(ctx, MODE_ASSISTANT_RENDER);
		return;
	}
	if (mode === MODE_USER_BEFORE) {
		applyAssistantActionsMode(ctx, MODE_USER_BEFORE);
		return;
	}
	if (userSlotSurfaceForMode(mode) !== null) {
		applyAssistantActionsMode(ctx, mode);
		return;
	}
	if (mode === MODE_CONVERSATION_NODE || mode === MODE_COMMAND_VIEW ||
		mode === MODE_TOOL_NODE || mode === MODE_TRAJECTORY_NODE || mode === MODE_NODE_LANE) {
		applyAssistantActionsMode(ctx, mode);
		return;
	}
	if (mode === MODE_PLUGIN_CONFIG) {
		applyPluginConfigMode(ctx);
		return;
	}
	if (mode === MODE_PLUGIN_MANAGER_SLOT) {
		applyPluginManagerSlotMode(ctx);
		return;
	}
	if (mode === MODE_HERO_OPTIONS) {
		applyHeroOptionsMode(ctx);
		return;
	}
	if (mode === MODE_COMPOSER_DOCK) {
		applyComposerDockMode(ctx);
		return;
	}
	if (mode === MODE_INPUT_OVERLAY) {
		applyInputOverlayMode(ctx);
		return;
	}
	if (mode === MODE_SIDEBAR_SESSION_DETAILS) {
		applySidebarSessionDetailsMode(ctx);
		return;
	}
	if (mode === MODE_SIDEBAR_SESSION_ROW) {
		applySidebarSessionRowMode(ctx);
		return;
	}
	if (mode === MODE_SIDEBAR_FOOTER) {
		applySidebarFooterMode(ctx);
		return;
	}
	if (mode === MODE_COMPOSER_SEATS) {
		applyComposerSeatsMode(ctx);
		return;
	}
	if (mode === MODE_SHELL_SLOTS) {
		applyShellSlotsProbeMode(ctx);
		return;
	}
	if (MODE_SHELL_LEADING === mode) {
		applyShellSlotMode(ctx, MODE_SHELL_LEADING);
		return;
	}
	if (MODE_SHELL_BOTTOM === mode) {
		applyShellSlotMode(ctx, MODE_SHELL_BOTTOM);
		return;
	}
	if (MODE_SHELL_QUOTA_NOTICE === mode) {
		applyShellSlotMode(ctx, MODE_SHELL_QUOTA_NOTICE);
		return;
	}
	if (MODE_ROOT_SLOT === mode) {
		applyShellSlotMode(ctx, MODE_ROOT_SLOT);
		return;
	}
	if (MODE_WORKSPACE_PICKER_DIRECTORY_FLOW === mode) {
		applyShellSlotMode(ctx, MODE_WORKSPACE_PICKER_DIRECTORY_FLOW);
		return;
	}
	if (MODE_WORKSPACE_TOAST === mode) {
		applyShellSlotMode(ctx, MODE_WORKSPACE_TOAST);
		return;
	}
	if (MODE_CONTEXT_MENU_BUTTON === mode) {
		applyShellSlotMode(ctx, MODE_CONTEXT_MENU_BUTTON);
		return;
	}
	if (MODE_WORKSPACE_PICKER === mode) {
		applyShellSlotMode(ctx, MODE_WORKSPACE_PICKER);
		return;
	}
	if (MODE_WORKSPACE_TOAST_CONTENT === mode) {
		applyShellSlotMode(ctx, MODE_WORKSPACE_TOAST_CONTENT);
		return;
	}
	if (mode === MODE_SIDEBAR_SLOT) {
		applySidebarSlotMode(ctx);
		return;
	}
	if (mode === MODE_HERO_FRAME) {
		applyHeroFrameMode(ctx);
		return;
	}
	if (mode === MODE_CONVERSATION_VIEWS) {
		applyConversationViewsMode(ctx);
		return;
	}
	if (mode === MODE_APPROVAL_CARD) {
		applyApprovalSurfaceMode(ctx, MODE_APPROVAL_CARD);
		return;
	}
	if (mode === MODE_PLAN_REVIEW_ACTIONS) {
		applyApprovalSurfaceMode(ctx, MODE_PLAN_REVIEW_ACTIONS);
		return;
	}
	if (mode === MODE_FORGE_REVIEW) {
		applyForgeReviewMode(ctx);
	}
}

/** 声明依赖的客户端服务（由 dsh 的 client 加载器注入）。 */
const inject = ['slots', 'layout', 'locale', 'sidebarRight', 'sidebarRightTabs', 'uiSession'];

		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});
