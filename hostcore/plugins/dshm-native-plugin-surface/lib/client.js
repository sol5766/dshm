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
 * 设置面的可见状态。原生拿到的 `snapshot()` 就是它的结构化投影。
 * `catalog` 只存 `{id,label}`（原生只认这两个字段）。
 */
const state = {
	ready: false,
	selected: '',
	closeRequested: false,
	catalog: []
};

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
	tagged: null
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

/**
 * 从槽位台账现读 ArkUI 插件设置页的分区目录。
 *
 * 采用 `entriesOfSlot` 的生效项，保留第三方分区的注册顺序、order 和当前标签。
 * 随包分区由 ArkUI 设置页承接。无法读取生效项时返回空目录。
 *
 * @param ctx - 客户端根上下文。
 * @returns `[{id, label}]`（原生契约字段，不含 order）。
 */
function readCatalog(ctx) {
	let entries = [];
	try {
		entries = ctx.slots.entriesOfSlot(SECTION_SLOT);
	} catch (error) {
		return [];
	}
	if (!Array.isArray(entries)) return [];
	const rows = [];
	const seen = new Set();
	for (const entry of entries) {
		const options = entry !== null && entry !== undefined ? entry.options : undefined;
		const id = options !== undefined && typeof options.id === 'string' ? options.id : '';
		if (id.length === 0 || seen.has(id)) continue;
		// 同 id 先锁定生效项，避免把被遮蔽的第三方分区带回。
		seen.add(id);
		if (!isExternalWebModule(entry.module)) continue;
		const order = options !== undefined && typeof options.order === 'number' ? options.order : 0;
		rows.push({ id, order, label: resolveLabel(entry) });
	}
	rows.sort((left, right) => left.order - right.order);
	return rows.map((row) => ({ id: row.id, label: row.label }));
}

/** 目录是否等价（id+label；原生只关心这两个字段，避免无意义的 notify）。 */
function sameCatalog(left, right) {
	if (left.length !== right.length) return false;
	for (let index = 0; index < left.length; index += 1) {
		if (left[index].id !== right[index].id || left[index].label !== right[index].label) return false;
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
 * 静默放弃：正文不挂载，`snapshot().ready` 保持 false，原生据此可判定"这次没起来"。
 * @param ctx - 客户端根上下文。
 */
function ensurePanel(ctx) {
	try {
		const layout = ctx.layout;
		if (layout !== null && layout !== undefined && typeof layout.selectPanel === 'function') {
			layout.selectPanel(MAIN_KEY);
		}
	} catch (error) {
		/* 见上：不阻断，ready 保持 false */
	}
}

/**
 * 原生读取的状态快照（每次现造普通对象，JSON 友好；不要让原生持有内部引用）。
 * 设置模式：`{ready, sections:[{id,label}], selected, closeRequested}`。
 * @returns 快照对象。
 */
function snapshot() {
	return {
		mode: activeMode,
		ready: state.ready === true,
		error: state.ready && activeMode === MODE_GENERAL_EXTENSIONS
			&& globalThis[GENERAL_EXTENSIONS_GLOBAL]?.groupIds().length === 0 ? 'general-extensions-empty' : '',
		sections: state.catalog.map((row) => ({ id: row.id, label: row.label })),
		selected: state.selected,
		closeRequested: state.closeRequested === true
	};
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
		snapshot,
		select(id) {
			const target = typeof id === 'string' ? id : '';
			if (target.length === 0) return false;
			// 插件可能在目录显示后卸载或让出同名分区。
			syncCatalog(ctx);
			if (!state.catalog.some((row) => row.id === target)) return false;
			if (state.selected !== target) state.selected = target;
			if (state.closeRequested === true) state.closeRequested = false;
			ensurePanel(ctx);
			notify();
			return true;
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
		error: dock.error
	};
}

/**
 * 右坞桥。`select(kind)`：
 *   · 空串 / 不在 in-force 目录 ⇒ `false`；
 *   · 命中 ⇒ 记选中、发起 `openTabIn`，返回 `true`（面板是否真上屏由 `ready` 表达）。
 * @param ctx - 客户端根上下文。
 */
function makeDockBridge(ctx) {
	return {
		snapshot: () => dockSnapshot(ctx),
		openTabMenu: (sessionId, tabId) => openOriginalDockTabMenu(ctx, sessionId, tabId),
		select(id) {
			const target = typeof id === 'string' ? id : '';
			if (target.length === 0) return false;
			if (!dock.tabs.some((row) => row.id === target)) return false;
			if (dock.selected !== target) dock.selected = target;
			openDockTab(ctx, target);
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
 * 会话正文站注册信号：统计 assistant-step seat 白名单槽里当前有插件注册的条目。
 * 只认台账真实读数（`entriesOfSlot` / `entries`）；读不到一律返回空清单，不造假信号，
 * 也不把「回复含 Markdown 围栏」这类内容启发式当成有注册者。
 * @param ctx - 客户端根上下文。
 * @returns 白名单内当前有注册条目的槽位名清单（按白名单顺序，永不为 null）。
 */
function readRegisteredChatBodySlots(ctx) {
	const registered = [];
	for (const name of ASSISTANT_RENDER_CHAT_BODY_SLOTS) {
		const entries = liveEntries(ctx, name);
		if (entries !== null && entries !== undefined && entries.length > 0) registered.push(name);
	}
	return registered;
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
 * 判据只有两条，**没有包名白名单**：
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
	const rows = [];
	const seen = new Set();
	for (const entry of liveEntries(ctx, PANEL_LIST_SLOT)) {
		const options = entry !== null && entry !== undefined ? entry.options : undefined;
		const id = options !== undefined && typeof options.id === 'string' ? options.id : '';
		if (id.length === 0 || seen.has(id)) continue;
		if (RESERVED_MAIN_KEYS.has(id) || !mainKeys.has(id)) continue;
		seen.add(id);
		const order = options !== undefined && typeof options.order === 'number' ? options.order : 0;
		const label = resolveLabel(entry);
		const moduleId = entry !== null && entry !== undefined && typeof entry.module === 'string' ? entry.module : '';
		rows.push({ id, order, label: label.length > 0 ? label : id, module: moduleId });
	}
	rows.sort((left, right) => left.order - right.order);
	const wantModule = panel.cordis.length > 0 ? CORDIS_MODULE_PREFIX + panel.cordis : '';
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
 * 伴生快照：严格只有 `{sessionId, ready, closeRequested, error}` 四项（每次现读真实 DOM）。
 * `ready` 只认同 id 真 panel + 本页 tag；正常收起后 `error` 保持空串。
 */
function sessionPanelSnapshot(state) {
	refreshSessionPanel(state);
	return {
		sessionId: state.sessionId,
		ready: state.ready === true,
		closeRequested: state.closeRequested === true,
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

function projectMenuItems(views, catalog) {
	const shortcuts = new Map();
	for (const entry of Array.isArray(catalog) ? catalog : []) {
		if (!isRecord(entry) || typeof entry.id !== 'string' || entry.id.length === 0) continue;
		if (shortcuts.has(entry.id)) continue;
		const label = shortcutKeysLabel(entry.keys);
		if (label.length > 0) shortcuts.set(entry.id, label);
	}
	const rows = [];
	const walk = (list, parentId) => {
		for (const view of list) {
			if (view === null || view === undefined) continue;
			const id = typeof view.id === 'string' ? view.id : '';
			if (id.length === 0) continue;
			const commandId = typeof view.commandId === 'string' ? view.commandId : '';
			const icon = view.icon;
			const children = Array.isArray(view.children) ? view.children : [];
			rows.push({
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
			});
			if (children.length > 0) walk(children, id);
		}
	};
	walk(Array.isArray(views) ? views : [], '');
	return rows;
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
			|| a.iconKey !== b.iconKey || a.shortcutLabel !== b.shortcutLabel) return false;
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
		menuItems: menu.items.map((row) => ({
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
		})),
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
				const selected = thirdPartyOnly ? actions.filter((view) => isExternalWebModule(view?.[owner])) : actions;
				rows = projectMenuItems(selected, readShortcutCatalog(ctx));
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
		const group = option.group;
		const name = isRecord(group) && typeof group.name === 'string' ? group.name : '';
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

/**
 * 原版 popup 已经 ready 且没有可显示选项。此时不能当成 loading（会超时自关），
 * 而是原版真实的空态：有本地化 `searchLabels.empty` 就投影成禁用状态行，
 * 没有则保持 ready 但零行，让原生沿用既有的命令菜单空态文案。
 * @param popupState - `popup.state` 快照。
 * @returns 是否为"已就绪但无选项"。
 */
function commandOptionsEmpty(popupState) {
	return isRecord(popupState)
		&& popupState.status === 'ready'
		&& orderCommandOptions(popupState.options).length === 0;
}

/** 原版本地化的空态文案（`searchLabels.empty`）；缺省返回空串（不伪造文案）。 */
function commandEmptyLabel(popupState) {
	const labels = isRecord(popupState) && isRecord(popupState.searchLabels)
		? popupState.searchLabels : null;
	return labels !== null && typeof labels.empty === 'string' ? labels.empty : '';
}

/** popupSelect 选项 ⇒ 原生扁平行；`opt:<filteredIndex>` 可直接交给原版 `select`。 */
function commandOptionRows(popupState) {
	const ordered = orderCommandOptions(popupState.options);
	const ready = popupState.status === 'ready'
		&& (typeof popupState.search !== 'string' || popupState.search.length === 0);
	const rows = [];
	let prior = null;
	for (let index = 0; index < ordered.length; index += 1) {
		const option = ordered[index];
		const group = option.group;
		const name = isRecord(group) && typeof group.name === 'string' ? group.name : '';
		rows.push({
			id: 'opt:' + String(index),
			index,
			label: typeof option.label === 'string' ? option.label : '',
			detail: typeof option.detail === 'string' ? option.detail : '',
			disabled: ready !== true,
			checked: option.active === true,
			danger: false,
			separatorBefore: index > 0 && name !== prior,
			hasChildren: false,
			iconKey: ''
		});
		prior = name;
	}
	if (ordered.length === 0 && popupState.status === 'ready') {
		const label = commandEmptyLabel(popupState);
		if (label.length > 0) {
			// 真实的空态也是一行：禁用 ⇒ 原生不会把它交给原版 select。
			rows.push({
				id: 'popup:empty',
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

/** command-menu 快照：沿用 surface 形状，`menuItems` 字段与 native-menu 一致。 */
function commandMenuSnapshot() {
	// 选中之后原版效果的可见性只能从 DOM 现读；原生只在本面存活期间轮询，
	// 所以借同一次 snapshot 对齐，不另起定时器（原生停止轮询即自然停止）。
	if (commandMenu.picked === true && commandMenu.closeRequested !== true) {
		refreshCommandMenu(activeCommandController, activeCommandPopup);
	}
	return {
		mode: MODE_COMMAND_MENU,
		ready: commandMenu.ready === true,
		sections: [],
		selected: commandMenu.selected,
		closeRequested: commandMenu.closeRequested === true,
		sessionId: commandMenu.sessionId,
		// 只报"原版 /file 的授权 pick 里钩子被真正调用过一次"；不含文件、路径或权限。
		attachmentRequested: commandMenu.attachmentRequested === true,
		commandDraftKind: commandMenu.commandDraftKind,
		commandDraftText: commandMenu.commandDraftText,
		commandDraftContinue: commandMenu.commandDraftContinue,
		stage: commandMenu.stage,
		menuOpen: commandMenu.menuOpen === true,
		overlayVisible: commandMenu.overlayVisible === true,
		overlayInteractive: commandMenu.overlayInteractive === true,
		menuItems: commandMenu.items.map((row) => ({
			id: row.id,
			parentId: '',
			label: row.label,
			detail: row.detail,
			disabled: row.disabled,
			checked: row.checked,
			separatorBefore: row.separatorBefore,
			hasChildren: false,
			iconKey: row.iconKey,
			danger: row.danger
		})),
		confirming: commandMenu.stage === 'confirm',
		confirmTitle: commandMenu.confirmTitle,
		confirmDescription: commandMenu.confirmDescription,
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

	subscribe("slash/input-begin-command", handleClaim);
	subscribe("slash/input-insert-text", handleText);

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
	// 授权 pick 之前就开宽限：原版可能先关菜单、再过几帧才上屏 modal / toast。
	commandMenu.effectUntil = Date.now() + MENU_SELECT_GRACE_MS;
	notify();
	const filePick = row.name === 'file';
	if (filePick) filePickArmed = true;
	commandDraftArmed = !filePick;
	commandDraftRowName = row.name;
	const offDraft = installCommandDraftPickHooks(activeCommandDraftScope);
	try {
		controller.pick(row.source, row.index);
	} catch (error) {
		commandMenu.selected = '';
		commandMenu.picked = false;
		commandMenu.selecting = false;
		commandMenu.commandDraftKind = '';
		commandMenu.commandDraftText = '';
		commandMenu.commandDraftContinue = false;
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
	if (commandMenu.commandDraftKind.length > 0) {
		commandMenu.closeRequested = true;
		notify();
	}
	refreshCommandMenu(controller, activeCommandPopup);
	return true;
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
	if (typeof popupState.search === 'string' && popupState.search.length > 0) return false;
	if (!target.startsWith('opt:')) return false;
	const index = Number(target.slice(4));
	const ordered = orderCommandOptions(popupState.options);
	if (!Number.isInteger(index) || index < 0 || index >= ordered.length) return false;

	commandMenu.selected = target;
	commandMenu.selecting = true;
	notify();
	try {
		// 原版 select() 自己维护 submitting / confirming / error / close；
		// 这里只观察状态，不 await 到 UI 结束，也不提前写 closeRequested。
		void Promise.resolve(popup.select(index)).catch(() => {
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
	return {
		snapshot: commandMenuSnapshot,
		select(id) {
			return selectCommandRow(id);
		}
	};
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

		const start = () => {
			tickTimer = -1;
			if (stopped || sidebarMore.closeRequested === true) return;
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

/** 本模式对原生暴露的快照：沿用统一字段，另带 sessionId / viewId 便于原生核对。 */
function conversationViewsSnapshot() {
	// 原生轮询即视为一次现读：视图正文被换掉/隐藏时 ready 会立刻转 false。
	if (conversationViews.registered === true) refreshConversationViews(false);
	return {
		mode: MODE_CONVERSATION_VIEWS,
		ready: conversationViews.ready,
		sections: conversationViews.tabs.map((row) => ({ id: row.id, label: row.label })),
		selected: conversationViews.selected,
		closeRequested: false,
		sessionId: conversationViews.sessionId,
		viewId: conversationViews.selected,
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
	filePickArmed = false;

	installStyles();
	const bridge = makeCommandMenuBridge();

	ctx.effect(() => {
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
			commandMenu.overlayVisible = false;
			commandMenu.overlayInteractive = false;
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

const CSS = [
	'.dshmNativeSurface_root{position:fixed;inset:0;z-index:80;box-sizing:border-box;display:flex;flex-direction:column;min-width:0;min-height:0;overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;background:var(--dsw-alias-bg-base,#f5f6f8);color:var(--dsw-alias-label-primary,#1f2328);font-family:var(--dsw-font-family)}',
	'.dshmNativeSurface_root>*{flex:none;min-width:0}',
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
	// 原版 modal / toast 都是 body 上的真实 portal：它们出现时仍必须是可交互的一层。
	moreSurfaceRule(' [role="dialog"][aria-modal="true"]') + ',' + moreSurfaceRule(' [role="dialog"][aria-modal="true"] *') + '{visibility:visible!important}',
	moreSurfaceRule(' [role="alert"][style*="--dsh-toast-hold"]') + ',' + moreSurfaceRule(' [role="alert"][style*="--dsh-toast-hold"] *') + '{visibility:visible!important}'
].join('');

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
			if (general !== null) {
				if (globalThis[GENERAL_EXTENSIONS_GLOBAL] === general.api) delete globalThis[GENERAL_EXTENSIONS_GLOBAL];
				general.dispose();
			}
			if (globalThis[SURFACE_GLOBAL] === bridge) delete globalThis[SURFACE_GLOBAL];
			if (root !== null) root.removeAttribute(MODE_ATTR);
			// 卸载后不要把状态留给下一次：ready 必须重新由挂载置真
			state.ready = false;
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
		ensurePanel(ctx);
		return () => { dispose(); };
	}), PKG + ': native surface main panel');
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

function readFileActionRow() {
	const value = globalThis.__DSHM_NATIVE_PLUGIN_FILE_ACTION_TARGET__;
	const sessionId = readSessionId();
	const absolute = path => typeof path === 'string' && path.length <= 4096
		&& /^(?:\/|[A-Za-z]:[\\/])/.test(path) && !/[\u0000-\u001f\u007f]/.test(path);
	if (!isRecord(value) || sessionId.length === 0 || !absolute(value.path) || typeof value.isDir !== 'boolean'
		|| (value.root !== '' && value.root !== undefined && !absolute(value.root))) return null;
	return { path: value.path, root: value.root || undefined, sessionId, isDir: value.isDir };
}

function fileActionApplies(action, row) {
	if (!action || typeof action.id !== 'string' || action.id.length === 0 || typeof action.run !== 'function'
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
		let phase = 'loading';
		let failure = '';
		let settledAt = 0;
		let seenEffect = false;
		let effectGoneAt = 0;
		const deadline = Date.now() + 10000;
		const adopted = () => row !== null && ctx.sidebarRight?.mounted.getSnapshot() === row.sessionId
			&& dockActions(ctx, row.sessionId) !== undefined;

		const fill = () => {
			items = service.getFileActions().filter(action => fileActionApplies(action, row))
				.map(action => ({ id: action.id, label: fileActionLabel(action) }));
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
				const selected = phase === 'running' || phase === 'settled' || phase === 'failed';
				const effect = selected ? readOriginalOverlay() : { visible: false, modal: false };
				if (effect.visible) { seenEffect = true; effectGoneAt = 0; }
				else if (seenEffect && effectGoneAt === 0) effectGoneAt = Date.now();
				if (phase === 'settled' && !effect.visible
					&& (seenEffect ? Date.now() - effectGoneAt >= CLOSE_GRACE_MS : Date.now() - settledAt >= MENU_SELECT_GRACE_MS)) phase = 'done';
				if (phase !== 'loading' && opened && row !== null
					&& ctx.sidebarRight?.mounted.getSnapshot() !== row.sessionId) phase = 'done';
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
				phase = 'running';
				try {
					Promise.resolve(action.run({ ...row, fail })).then(settle, error => {
						fail(error?.message);
						settle();
					});
				} catch (error) {
					fail(error?.message);
					settle();
				}
				return true;
			}
		};
		globalThis[SURFACE_GLOBAL] = bridge;

		return () => {
			alive = false;
			if (globalThis[SURFACE_GLOBAL] === bridge) delete globalThis[SURFACE_GLOBAL];
			if (root.getAttribute(MODE_ATTR) === MODE_FILE_ACTIONS) root.removeAttribute(MODE_ATTR);
			style.remove();
		};
	}, PKG + ': native original file action menu');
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
	const bridge = makeDockBridge(ctx);

	ctx.effect(() => {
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
			const present = dock.bound === true && panelPresent(dock.sessionId);
			if (dock.ready !== present) {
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

		const bind = () => {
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
				if (openDockTab(ctx, dock.selected)) settle();
				else dock.error = 'tab-open-failed';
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
					syncDock(ctx);
					// 注册表变化（插件 `sync()` 重注册、接管者更替）不自动换页签：
					// 原生只按 snapshot 里的目录重选，避免把用户的 kind 抢走。
					refreshReady();
				});
			}
		} catch (error) { /* 订阅失败：下面这次同步兜底 */ }
		let offLocale = () => {};
		try {
			// title 可能是 locale thunk（选项取自注册表定义，解析时机同设置模式）。
			if (ctx.locale && typeof ctx.locale.subscribe === 'function') {
				offLocale = ctx.locale.subscribe(() => { syncDock(ctx); });
			}
		} catch (error) { /* 同上 */ }

		syncDock(ctx);
		bind();

		return () => {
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
function pluginConfigDetail(bundle) {
	if (typeof document === 'undefined' || document === null) return null;
	let details = [];
	try { details = Array.from(document.querySelectorAll('[data-plugin-detail]')); } catch (error) { return null; }
	for (let i = 0; i < details.length; i++) {
		if (details[i].getAttribute('data-plugin-detail') === bundle) return details[i];
	}
	// 兼容 item / row 详情：它们的 `data-plugin-detail` 是 id，只能靠详情里的包名文字认。
	for (let i = 0; i < details.length; i++) {
		const name = details[i].querySelector('[data-plugin-name]');
		if (name === null || typeof name.textContent !== 'string') continue;
		if (name.textContent.trim() === bundle) return details[i];
	}
	return null;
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
		const detail = pluginConfigDetail(state.bundle);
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

function applyPluginConfigMode(ctx) {
	activeMode = MODE_PLUGIN_CONFIG;
	const bundle = pluginConfigBundle();
	const state = { bundle, opened: false, ready: false, error: bundle.length > 0 ? 'plugin-config-package-missing' : 'plugin-config-bundle-missing' };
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
		const stopRetry = () => { if (retryTimer !== -1) { clearTimeout(retryTimer); retryTimer = -1; } };
		const step = () => {
			retryTimer = -1;
			if (scanPluginConfig(state)) notify();
			if (state.ready || retryLeft <= 0) return;
			retryLeft -= 1;
			retryTimer = setTimeout(step, PLUGIN_CONFIG_RETRY_MS);
		};
		let observer = null;
		try {
			if (typeof MutationObserver === 'function' && document !== null && document.body) {
				observer = new MutationObserver(() => { if (scanPluginConfig(state)) notify(); });
				observer.observe(document.body, { childList: true, subtree: true });
			}
		} catch (error) { /* 观察器失败：有界重试仍然会收敛 */ }
		if (scanPluginConfig(state)) notify();
		retryTimer = setTimeout(step, PLUGIN_CONFIG_RETRY_MS);
		return () => {
			stopRetry();
			if (observer !== null) { try { observer.disconnect(); } catch (error) { /* already disconnected */ } }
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
const ASSISTANT_RENDER_ROOT_ATTR = 'data-dshm-native-assistant-render';
const ASSISTANT_RENDER_VISIBLE_ATTR = 'data-dshm-native-assistant-render-visible';
const ASSISTANT_RENDER_ROOT_SELECTOR = '[' + ASSISTANT_RENDER_ROOT_ATTR + ']';
const ASSISTANT_RENDER_VISIBLE_SELECTOR = '[' + ASSISTANT_RENDER_VISIBLE_ATTR + ']';
// assistant-step 单 kind 选座器：旧 assistant-render 路径仍只认这一类 seat，保持唯一性守卫。
const ASSISTANT_RENDER_SEAT_SELECTOR = '[data-chat-flow-kind="assistant-step"]';
// assistant-step 注册树声明的正文子槽（核心 register-node-renderers.ts 的 assistant-step
// children）：注册信号只统计这些真正落在助手消息 seat 内的槽位；视图级 / 独立节点 kind 不纳入。
const ASSISTANT_RENDER_CHAT_BODY_SLOTS = [
	'conversation.chat.reasoning.body',
	'conversation.chat.message.images'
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
const CHAT_NODE_SEAT_SLOTS = {
	'assistant-step': ASSISTANT_RENDER_CHAT_BODY_SLOTS,
	'command-view': ['conversation.chat.commandview'],
	'tool-node': ['tool.call.toolview', 'tool.call.images'],
	'user-node': ['conversation.chat.user.images', 'conversation.chat.user.content',
		'conversation.user.text.node', 'conversation.user.text'],
	'trajectory-node': ['conversation.trajectory.images']
};
/** 快照带出的 seat 节点上限：异常页面不能让清单无限增长。 */
const MAX_SEAT_NODES = 64;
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
	+ '{width:min(900px,calc(100vw - 32px))!important;max-width:calc(100vw - 32px)!important;max-height:calc(100vh - 32px)!important;overflow:auto!important}';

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

// 节点族（conversation-node / command-view / tool-node / trajectory-node）：复用助手卡
// 基底 CSS，只把模式名换成本族 mode；可见性门由快照 bodyReady 承担，CSS 不直接命中原始 seat。
function nodeFamilySurfaceCss(mode) {
	return ASSISTANT_ACTIONS_CSS.split(MODE_ASSISTANT_ACTIONS).join(mode);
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
	if (list.length === 0) return fail('assistant-actions-missing');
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
	return { status: 'ready', children: count, marker };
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
function scanChatNodeSeats() {
	if (typeof document === 'undefined' || document === null) return [];
	const nodes = [];
	for (const entry of CHAT_NODE_SEAT_KINDS) {
		let list = [];
		try {
			list = document.querySelectorAll(chatNodeSeatSelector(entry));
		} catch (error) {
			continue;
		}
		for (let i = 0; i < list.length && nodes.length < MAX_SEAT_NODES; i++) {
			nodes.push({ kind: entry.kind, nodeKey: readSeatNodeKey(list[i]), slot: entry.slot });
		}
	}
	return nodes;
}

/** 按 mode 找选座注册表条目；不属于节点族返回 null。 */
function chatNodeSeatEntryForMode(mode) {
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
function scanConversationNodeSeat(target, mode) {
	const fail = (status) => ({ status, children: 0, marker: null });
	if (target === null || typeof document === 'undefined' || document === null) {
		return fail('assistant-actions-missing');
	}
	const entry = chatNodeSeatEntryForMode(mode);
	if (entry === null) return fail('assistant-actions-missing');
	let list = [];
	try {
		list = document.querySelectorAll(chatNodeSeatSelector(entry));
	} catch (error) {
		return fail('assistant-actions-missing');
	}
	if (list.length === 0) return { status: 'assistant-actions-empty', children: 0, marker: null };
	return { status: 'ready', children: list.length, marker: list[0] };
}

/** 各 kind 族白名单槽的当前注册清单：返回 `[{ kind, name }]`；读数缺失即空，不臆造。 */
function readRegisteredSeatSlots(ctx) {
	const out = [];
	for (const entry of CHAT_NODE_SEAT_KINDS) {
		const names = CHAT_NODE_SEAT_SLOTS[entry.kind] ?? [];
		for (const name of names) {
			const entries = liveEntries(ctx, name);
			if (entries !== null && entries !== undefined && entries.length > 0) {
				out.push({ kind: entry.kind, name });
			}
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
	const scan = state.mode === MODE_ACTION_CARD
		? scanActionCard(state.target)
		: (state.mode === MODE_ASSISTANT_RENDER
			? scanAssistantRender(state.target)
			: (state.mode === MODE_USER_BEFORE ? scanUserBefore(state.target)
				: (chatNodeSeatEntryForMode(state.mode) !== null
					? scanConversationNodeSeat(state.target, state.mode)
					: scanAssistantActions(state.target))));
	state.toastOwner = syncAssistantActionsToastOwner(
		state.toastOwner,
		scan.status === 'ready' && scan.marker !== undefined ? scan.marker : null
	);
	// scan 的 ready/empty/missing 只作为本次快照结论，不写回 state.error；
	// 非 ready 时优先保留上游明确上报的 terminal error。
	const error = scan.status === 'ready'
		? ''
		: (state.error.length > 0 ? state.error : scan.status);
	const target = state.target;
	const chatBodySlotNames = Array.isArray(state.chatBodySlots) ? state.chatBodySlots : [];
	// 多 kind 选座清单：seat 节点现扫（带 kind + 节点 id + 族槽名），族槽注册名随台账读数。
	const seatNodes = scanChatNodeSeats();
	const seatSlotNames = Array.isArray(state.seatSlotNames) ? state.seatSlotNames : [];
	const seatKindCounts = {};
	for (const node of seatNodes) {
		seatKindCounts[node.kind] = (seatKindCounts[node.kind] ?? 0) + 1;
	}
	return {
		mode: state.mode,
		ready: scan.status === 'ready',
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
				: (chatNodeSeatEntryForMode(mode) !== null ? mode : MODE_ASSISTANT_ACTIONS)));
	activeMode = effective;
	const sessionId = readSessionId();
	const target = effective === MODE_ACTION_CARD
		? readActionCardTarget(sessionId)
		: readAssistantActionsTarget(globalThis[ASSISTANT_ACTIONS_TARGET_GLOBAL], sessionId);
	const state = {
		mode: effective,
		target,
		toastOwner: null,
		error: target !== null ? '' : 'assistant-actions-target-invalid',
		// assistant-step seat 白名单槽的当前注册清单；effect 内现读并随台账订阅刷新。
		chatBodySlots: [],
		// 多 kind 族槽注册清单（[{ kind, name }]）；同 chatBodySlots 口径现读 + 订阅刷新。
		seatSlotNames: []
	};
	const bridge = {
		mode: effective,
		sessionId: target !== null ? target.sessionId : '',
		selected: target !== null ? target.messageId : '',
		snapshot() { return assistantActionsSnapshot(state); }
	};

	ctx.effect(() => {
		const root = typeof document !== 'undefined' && document !== null ? document.documentElement : null;
		if (root !== null) root.setAttribute(MODE_ATTR, effective);
		globalThis[SURFACE_GLOBAL] = bridge;

		// 注册驱动的正文入口：首帧现读白名单注册清单，之后随台账订阅刷新；读数缺失即空，不臆造。
		const refreshChatBodySlots = () => { state.chatBodySlots = readRegisteredChatBodySlots(ctx); };
		refreshChatBodySlots();
		const offChatBodySubs = ASSISTANT_RENDER_CHAT_BODY_SLOTS.map((name) => {
			try {
				if (typeof ctx.slots.subscribe !== 'function') return () => {};
				const off = ctx.slots.subscribe(name, refreshChatBodySlots);
				return typeof off === 'function' ? off : () => {};
			} catch (error) { return () => {}; }
		});

		// 多 kind 族槽注册清单：同口径首帧现读 + 订阅刷新；族名归并去重后逐条退订。
		const refreshSeatSlots = () => { state.seatSlotNames = readRegisteredSeatSlots(ctx); };
		refreshSeatSlots();
		const subscribedSeatSlots = [...new Set(Object.values(CHAT_NODE_SEAT_SLOTS).flat())];
		const offSeatSlotSubs = subscribedSeatSlots.map((name) => {
			try {
				if (typeof ctx.slots.subscribe !== 'function') return () => {};
				const off = ctx.slots.subscribe(name, refreshSeatSlots);
				return typeof off === 'function' ? off : () => {};
			} catch (error) { return () => {}; }
		});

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
						: (chatNodeSeatEntryForMode(effective) !== null
							? nodeFamilySurfaceCss(effective)
							: ASSISTANT_ACTIONS_CSS)));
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
		const syncAssistantRenderMarker = () => {
			const scan = scanAssistantRender(state.target);
			visibleRender = syncAssistantRenderVisible(visibleRender, scan.status === 'ready' ? scan.marker : null);
		};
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
		let visibleUserBefore = null;
		const syncUserBeforeMarker = () => {
			const scan = scanUserBefore(state.target);
			visibleUserBefore = syncUserBeforeVisible(visibleUserBefore, scan.status === 'ready' ? scan.marker : null);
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

		bind();
		assistantActionsSnapshot(state);

		return () => {
			stopBind();
			for (const off of offChatBodySubs) { try { off(); } catch (error) { /* 退订缺失 */ } }
			for (const off of offSeatSlotSubs) { try { off(); } catch (error) { /* 退订缺失 */ } }
			if (cardObserver !== null) cardObserver.disconnect();
			if (renderObserver !== null) renderObserver.disconnect();
			if (userBeforeObserver !== null) userBeforeObserver.disconnect();
			if (effective === MODE_ACTION_CARD) visibleCard = syncActionCardVisible(visibleCard, null);
			if (effective === MODE_ASSISTANT_RENDER) visibleRender = syncAssistantRenderVisible(visibleRender, null);
			if (effective === MODE_USER_BEFORE) visibleUserBefore = syncUserBeforeVisible(visibleUserBefore, null);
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
const INPUT_OVERLAY_CSS = [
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
	// 右槽容器：与浮层卡片同一套露出纪律（容器不吃事件、真实控件吃事件）。
	// 隐藏态由 web 侧内联 !important 覆盖（行内优先），这里只保证“上屏即可见”。
	INPUT_OVERLAY_SCOPE + ' [' + INPUT_RIGHT_ATTR + ']{visibility:visible!important;box-sizing:border-box!important;pointer-events:none!important}',
	// 万一容器被塞进被隐藏的正文内容里，至少别把宿主装饰/透明度传染给真实控件。
	INPUT_OVERLAY_SCOPE + ' [' + INPUT_RIGHT_ATTR + '],'
		+ INPUT_OVERLAY_SCOPE + ' [' + INPUT_RIGHT_CONTENT_ATTR + ']{opacity:1!important;filter:none!important;background:none!important;border:0!important;box-shadow:none!important}',
	INPUT_OVERLAY_SCOPE + ' [' + INPUT_RIGHT_ATTR + '] button,'
		+ INPUT_OVERLAY_SCOPE + ' [' + INPUT_RIGHT_ATTR + '] a,'
		+ INPUT_OVERLAY_SCOPE + ' [' + INPUT_RIGHT_ATTR + '] input,'
		+ INPUT_OVERLAY_SCOPE + ' [' + INPUT_RIGHT_ATTR + '] select,'
		+ INPUT_OVERLAY_SCOPE + ' [' + INPUT_RIGHT_ATTR + '] textarea,'
		+ INPUT_OVERLAY_SCOPE + ' [' + INPUT_RIGHT_ATTR + '] [role="button"],'
		+ INPUT_OVERLAY_SCOPE + ' [' + INPUT_RIGHT_ATTR + '] [tabindex]:not([tabindex="-1"]){pointer-events:auto!important}',
	// 左槽容器：与右槽同一套露出纪律（容器不吃事件、真实控件吃事件）。
	INPUT_OVERLAY_SCOPE + ' [' + INPUT_LEFT_ATTR + ']{visibility:visible!important;box-sizing:border-box!important;pointer-events:none!important}',
	INPUT_OVERLAY_SCOPE + ' [' + INPUT_LEFT_ATTR + '],'
		+ INPUT_OVERLAY_SCOPE + ' [' + INPUT_LEFT_CONTENT_ATTR + ']{opacity:1!important;filter:none!important;background:none!important;border:0!important;box-shadow:none!important}',
	INPUT_OVERLAY_SCOPE + ' [' + INPUT_LEFT_ATTR + '] button,'
		+ INPUT_OVERLAY_SCOPE + ' [' + INPUT_LEFT_ATTR + '] a,'
		+ INPUT_OVERLAY_SCOPE + ' [' + INPUT_LEFT_ATTR + '] input,'
		+ INPUT_OVERLAY_SCOPE + ' [' + INPUT_LEFT_ATTR + '] select,'
		+ INPUT_OVERLAY_SCOPE + ' [' + INPUT_LEFT_ATTR + '] textarea,'
		+ INPUT_OVERLAY_SCOPE + ' [' + INPUT_LEFT_ATTR + '] [role="button"],'
		+ INPUT_OVERLAY_SCOPE + ' [' + INPUT_LEFT_ATTR + '] [tabindex]:not([tabindex="-1"]){pointer-events:auto!important}'
].join('');

function inputOverlaySnapshot(state) {
	const bridge = globalThis[INPUT_OVERLAY_CLIENT_GLOBAL];
	if (bridge !== null && typeof bridge === 'object' && bridge.sessionId === state.sessionId
		&& typeof bridge.snapshot === 'function') {
		try {
			const value = bridge.snapshot();
			if (value !== null && typeof value === 'object' && value.sessionId === state.sessionId) return value;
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
		left: { width: 0, height: 0, controls: [] }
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
		submitInputRightAction(captureJson, text) {
			const api = globalThis[INPUT_OVERLAY_GLOBAL];
			return api !== null && typeof api === 'object' && typeof api.submitInputRightAction === 'function'
				? api.submitInputRightAction(captureJson, text) === true : false;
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
			cssTag.textContent = INPUT_OVERLAY_CSS;
			document.head.appendChild(cssTag);
		}

		// 右槽里的内联编辑器（原版插件的铅笔 → 输入框）只靠 focus 活着：它一失焦就把内容提交回去。
		// ArkWeb 拿到平台焦点时会把 DOM 焦点退回 body，而 ArkUI 恰好是在**点击之后**才把焦点交给
		// ArkWeb，于是“点铅笔 → 输入框上屏 → 立刻被判成点了别处”必然发生。
		// 只有“刚点过右槽、紧接着这一下失焦”才算宿主造成的假失焦：拦下它、并把焦点还给原控件。
		// 点页面别处、点原生输入框都是用户真的要离开，照旧让插件提交。
		let rightFocusTarget = null;
		let rightFocusTimer = -1;
		let rightFocusDeadline = 0;
		let rightWindowBlurred = false;
		let rightPointerAt = 0;
		const stopRightFocusTimer = () => {
			if (rightFocusTimer !== -1) { clearTimeout(rightFocusTimer); rightFocusTimer = -1; }
		};
		// 宿主侧的焦点交接会来回好几次（点击 → 平台焦点 → 键盘），所以按“直到焦点真的回来”重试，
		// 而不是试一两次就放弃：编辑框已经上屏却没人持有焦点，是唯一不可接受的状态。
		const restoreRightFocus = () => {
			rightFocusTimer = -1;
			const target = rightFocusTarget;
			if (target === null) return;
			if (target.isConnected !== true) { rightFocusTarget = null; return; }
			if (document.activeElement === target) { rightFocusTarget = null; return; }
			if (Date.now() > rightFocusDeadline) { rightFocusTarget = null; return; }
			try {
				target.focus({ preventScroll: true });
			} catch (error) { /* 焦点回不去也不致命：内容仍停在上一次提交前的样子 */ }
			rightFocusTimer = setTimeout(restoreRightFocus, INPUT_RIGHT_FOCUS_RETRY_MS);
		};
		const noteRightPointer = (event) => {
			const target = event.target;
			const inside = target !== null && typeof target === 'object' && typeof target.closest === 'function'
				&& target.closest('[' + INPUT_RIGHT_ATTR + ']') !== null;
			rightPointerAt = inside ? Date.now() : 0;
		};
		const keepRightFocus = (event) => {
			if (!rightWindowBlurred) return;
			if (Date.now() - rightPointerAt > INPUT_RIGHT_BEND_WINDOW_MS) return;
			const target = event.target;
			if (target === null || typeof target !== 'object' || typeof target.closest !== 'function') return;
			if (target.closest('[' + INPUT_RIGHT_ATTR + ']') === null) return;
			rightFocusTarget = target;
			rightFocusDeadline = Date.now() + INPUT_RIGHT_FOCUS_RETRY_WINDOW_MS;
			event.stopImmediatePropagation();
			stopRightFocusTimer();
			rightFocusTimer = setTimeout(restoreRightFocus, 0);
		};
		const noteRightWindowBlur = () => { rightWindowBlurred = true; };
		const noteRightWindowFocus = () => {
			rightWindowBlurred = false;
			if (rightFocusTarget === null) return;
			rightFocusDeadline = Date.now() + INPUT_RIGHT_FOCUS_RETRY_WINDOW_MS;
			stopRightFocusTimer();
			rightFocusTimer = setTimeout(restoreRightFocus, 0);
		};
		document.addEventListener('pointerdown', noteRightPointer, true);
		document.addEventListener('focusout', keepRightFocus, true);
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
			window.removeEventListener('blur', noteRightWindowBlur, true);
			window.removeEventListener('focus', noteRightWindowFocus, true);
			stopRightFocusTimer();
			rightFocusTarget = null;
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
		+ SIDEBAR_SESSION_DETAILS_SCOPE + ' [role="alert"][style*="--dsh-toast-hold"]{visibility:visible!important;z-index:100!important}'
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
	const state = { sessionId: readSessionId() };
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

		return () => {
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
// 与侧栏详情同一条纪律（只隐藏、不卸载、放行真实 portal），差别只在目标骨架：
// 行内投影要的是**一条 32vp 高、贴左上角**的透明条，不是居中的详情卡。
// 原生只按行几何给出一块 32vp 高的宿主，因此这里不做任何最小宽度 / 居中 / 阴影。
const SIDEBAR_SESSION_ROW_CSS = [
	SIDEBAR_SESSION_ROW_SCOPE + '{background:transparent!important}',
	SIDEBAR_SESSION_ROW_SCOPE + ' body{visibility:hidden!important;background:transparent!important}',
	SIDEBAR_SESSION_ROW_SCOPE + ' [' + SIDEBAR_SESSION_ROW_ATTR + ']{position:fixed!important;left:0!important;top:0!important;right:0!important;bottom:auto!important;margin:0!important;z-index:85!important;width:auto!important;height:auto!important;min-width:0!important;min-height:0!important;max-width:none!important;max-height:none!important;display:flex;flex-direction:column;align-items:flex-start;gap:4px;overflow:hidden;box-sizing:border-box;padding:6px 8px;background:transparent!important;border:0!important;box-shadow:none!important;visibility:visible!important}',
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
	if (heroOptionsUsableContent(marker) <= 0) {
		return { ready: false, error: 'sidebar-session-row-empty' };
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
	const state = { sessionId: readSessionId() };
	const bridge = {
		mode: MODE_SIDEBAR_SESSION_ROW,
		sessionId: state.sessionId,
		snapshot() { return sidebarSessionRowSnapshot(state); }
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

		return () => {
			if (globalThis[SURFACE_GLOBAL] === bridge) delete globalThis[SURFACE_GLOBAL];
			if (root !== null) root.removeAttribute(MODE_ATTR);
			if (cssTag !== null && cssTag.parentNode) cssTag.parentNode.removeChild(cssTag);
			state.sessionId = '';
		};
	}, PKG + ': native sidebar session row entry');
}

const MODE_SIDEBAR_FOOTER = 'sidebar-footer';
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
	SIDEBAR_FOOTER_SCOPE + ' [data-shell-overlay]{visibility:hidden!important}'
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
	const bridge = {
		mode: MODE_SIDEBAR_FOOTER,
		snapshot() { return sidebarFooterSnapshot(); }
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

		return () => {
			if (globalThis[SURFACE_GLOBAL] === bridge) delete globalThis[SURFACE_GLOBAL];
			if (root !== null) root.removeAttribute(MODE_ATTR);
			if (cssTag !== null && cssTag.parentNode) cssTag.parentNode.removeChild(cssTag);
		};
	}, PKG + ': native sidebar footer entry');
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
 * 其它情况（含桌面网页）立即 return —— 零注册、零副作用。
 *
 * @param ctx - 客户端根上下文。
 */
function apply(ctx) {
	const mode = readMode();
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
	if (mode === MODE_CONVERSATION_NODE || mode === MODE_COMMAND_VIEW ||
		mode === MODE_TOOL_NODE || mode === MODE_TRAJECTORY_NODE) {
		applyAssistantActionsMode(ctx, mode);
		return;
	}
	if (mode === MODE_PLUGIN_CONFIG) {
		applyPluginConfigMode(ctx);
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
	if (mode === MODE_CONVERSATION_VIEWS) {
		applyConversationViewsMode(ctx);
	}
}

/** 声明依赖的客户端服务（由 dsh 的 client 加载器注入）。 */
const inject = ['slots', 'layout', 'locale', 'sidebarRight', 'sidebarRightTabs'];

		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});
