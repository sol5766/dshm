import { webview } from '@kit.ArkWeb';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { KeyCode } from '@kit.InputKit';
import { url } from '@kit.ArkTS';
import { emitter } from '@kit.BasicServicesKit';
import { getArray, getBoolean, getNumber, getRecord, getString, isStringArray, toStringArray, parseJson } from 'connection';
import { INPUT_OVERLAY_PROXY_METHODS } from 'dshcompat';
import type { InputOverlayProxy } from 'dshcompat';
import { installScopedWebDownloadDelegate, openExternalUrl } from 'platform';
import { desktopWorkspaceSkinStorageSignalScript, DESKTOP_WORKSPACE_SKIN_STORAGE_EVENT,
  DESKTOP_WORKSPACE_SKIN_STORAGE_SIGNAL_PREFIX } from './DesktopWorkspaceSkinScript';
import { DesktopShortcutRow, desktopShortcutLabels } from './DesktopShortcuts';
import { Fs, Radius } from 'appstate';
import { DESKTOP_ELEVATION_PANEL_OFFSET_Y, DESKTOP_HAIRLINE_BORDER, DESKTOP_MENU_BLUR,
  DESKTOP_RADIUS_LG, DESKTOP_RADIUS_XL } from './DesktopSurfaceTokens';

/**
 * 原生设置里的「原始插件接口」宿主（DesktopNativePluginSurface）。
 *
 * 背景：随包 WebUI 的插件仍带自己的设置页。此前桌面设置面板只能显示原生重写的
 * 插件卡片；原版页面（例如 bundle 自带的 settings 分区）没有入口。这里补一个
 * **设置轨道上的显式分区**：轨道项由 IndexContent 注册，分区正文由本组件承担——
 * 原生底座（标题 / 分区选择器 / 失败与重试）加上与宿主同源的沙箱 ArkWeb。
 *
 * 约定（与 WebUI 伴生侧 `hostcore/plugins/dshm-native-plugin-surface` 一致）：
 *   · 文档开始就把 `globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__` 写成 `"settings"`，
 *     页面据此切成"被原生设置的宿主"形态；
 *   · 页面暴露 `window.__DSHM_NATIVE_PLUGIN_SURFACE__`：
 *       snapshot(): { ready: boolean, sections: [{ id, label }], selected: string, closeRequested: boolean,
 *                     dockTabMenuId?: string }
 *       select(id: string): boolean
 *   · 原生侧只在**挂载且文档就绪**时轮询 `snapshot()`；`select()` 也只在同源文档上执行。
 *   · command-menu 额外读 `attachmentRequested` + `sessionId`：只有用户在**原版命令菜单**里
 *     显式选中 `/file`、原版文件选择器绑定已被调用（先于原生系统选择器打开）时页面才置真，
 *     且会话必须等于注入值；原生只在本组件挂载周期内消费一次，随即交给宿主走原生附件管线，
 *     不向 ArkWeb 传任何文件数据。
 *   · 同一形态还读 `commandDraftKind` / `commandDraftText` / `commandDraftContinue`：原版要求把
 *     纯文本草稿写回输入端时给出（claim 名精确、文本按原始长度 ≤4096、空串即删除选区），
 *     原生同样只消费一次交回宿主；文档开始另写 `__DSHM_NATIVE_PLUGIN_COMMAND_LEADING__`
 *     （boolean），表示输入区是否由原生承接。
 *   · sidebar-more 额外读 `sidebarAction` / `sidebarPrompt` + `sessionId`：原版伴生侧挂载的是
 *     **真原版侧栏「更多」弹出菜单**，只在用户选中 `browse-plugins` / `create-plugin` 时上报；
 *     `create-plugin` 可附带原版本地化纯文本草稿（≤4096 字符），原生同样只消费一次，
 *     不在这里伪造任何原生菜单行。
 *   · right-dock 额外读 `dockTabMenuId`：页面自己报告的**当前活跃 Web 页签** id；原生标题行
 *     只在右坞 / 已就绪 / id 非空时显示「当前页签菜单」，点击经同源 `runJavaScript` 调页面
 *     `openTabMenu(注入会话, 该页签 id)`，仍由原版 WebView 当前活跃页签承接，不新增任何桥。
 *
 * 安全边界：本组件**不注册任何 JavaScript 代理**、不开放文件 / 数据库 / 定位能力；
 * 主帧只允许与启动地址同源，外源主帧导航一律拒绝（`onLoadIntercept` 返回 true 即取消）。
 */

/** 该分区在设置轨道上的 id（IndexContent 注册、SettingsPane 取文案 / 图标）。 */
export const DESKTOP_NATIVE_PLUGIN_SECTION: string = 'settings.native-plugin-interfaces';

/** 内嵌页的显式宿主形态：设置分区、右侧坞面板、主区插件面板、会话视图、会话头部与工作台浮层。 */
export const DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS: string = 'settings';
export const DESKTOP_NATIVE_PLUGIN_MODE_RIGHT_DOCK: string = 'right-dock';
export const DESKTOP_NATIVE_PLUGIN_MODE_FILE_VIEWER: string = 'file-viewer';
export const DESKTOP_NATIVE_PLUGIN_MODE_FILE_ACTIONS: string = 'file-actions';
/** 主区插件面板：插件独立注册的 WebUI 主面板，嵌在原生工作台的内容区。 */
export const DESKTOP_NATIVE_PLUGIN_MODE_MAIN_PANEL: string = 'main-panel';
/**
 * 插件配置：把**某一个 bundle 的原版配置界面**（`plugins.bundle.config` + 该包注册的
 * `settings.section`）挂进原生插件详情。页面驱动 stock 插件管理器进该包详情，只露出
 * `[data-plugin-config]` 区块；目标包名由 `pluginConfigBundle` 注入，缺失即报错不猜。
 */
export const DESKTOP_NATIVE_PLUGIN_MODE_PLUGIN_CONFIG: string = 'plugin-config';
/**
 * 会话视图：当前会话的原版会话视图页，与 `main-panel` 共用同一套原生外壳
 * （标题 / 分区选择器 / 原生返回 / 失败与重试），正文按页面 `snapshot()` 的
 * `sections` 由既有 `select(id)` 切换。会话归属必须**非空**且精确注入。
 */
export const DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_VIEWS: string = 'conversation-views';
/**
 * 会话头部浮层：原生会话头部「插件工具」按需打开的**原版会话工具**页，
 * 锚在会话正文之上、原生会话本身不动（见 DesktopConversationPane 的浮层）。
 */
export const DESKTOP_NATIVE_PLUGIN_MODE_SESSION_HEADER: string = 'session-header';
/**
 * 工作台全局浮层：原生工作台之上、按需打开的**原版插件全局菜单**。
 *
 * 与 `session-header` 的区别：浮层盖住**整个工作台视口**（由 DesktopWorkspace 顶层 Stack 承担），
 * 页面自己铺透明底，原生只垫一层与页面共面的 ArkWeb（`backgroundColor(Color.Transparent)`，
 * 同 PetWeb 的既有做法），就绪态**不画**原生标题 / 分区 chips；加载与失败是一块有界、可关闭的卡片。
 * 会话归属沿用 `session-header` 的注入（精确会话 id），页面据此判断"当前本地会话的全局菜单"。
 */
export const DESKTOP_NATIVE_PLUGIN_MODE_SHELL_OVERLAY: string = 'shell-overlay';
/**
 * 工作台级「原生菜单」：同一份同源透明 ArkWeb 继续提供原版插件菜单模型（`menuItems`），
 * 但菜单本身由原生 ArkUI 控件绘制；页面只保留选择之后的原版提示 / 弹窗。
 *
 * 与 `shell-overlay` 的差别：`shell-overlay` 把原版 React 菜单整页画出来；本形态把
 * `menuOpen` / `menuItems` 渲染成原生行，原版菜单仍可通过原生兜底控件
 * （`onShowOriginalMenu`）退回 `shell-overlay`。归属会话的注入与 `shell-overlay` 相同。
 */
export const DESKTOP_NATIVE_PLUGIN_MODE_NATIVE_MENU: string = 'native-menu';
/**
 * 原版客户端斜杠命令的按需投影：同一份同源透明 ArkWeb 读取原版命令控制器快照
 * （`menuOpen` / `menuItems` / `ready` / `closeRequested`），菜单行仍由原生 ArkUI 绘制，
 * 选择通过既有 `select(id)` 回到原版控制器。**不**显示「显示原版菜单」兜底，避免
 * 把命令面板退回无关的会话头部菜单。
 */
export const DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_MENU: string = 'command-menu';
/** Generic structured input-trigger candidates from the stock session controller. */
export const DESKTOP_NATIVE_PLUGIN_MODE_INPUT_TRIGGER: string = 'input-trigger-menu';
/**
 * 侧栏「更多」浮层：原版伴生侧在侧栏行 / 工作区的「更多」上挂载**真原版弹出菜单**，
 * 这里只承担一块同源透明 ArkWeb 与一次性动作交接。
 *
 * 与 `shell-overlay` 同一套外壳：整页透明、无原生标题 / 分区 chips，加载与失败是一块
 * 有界可关闭卡片；会话归属沿用精确注入（可为空串，表示不绑定具体本地会话）。页面只允许
 * 上报 `browse-plugins` / `create-plugin` 两个精确动作，原生不绘制任何“侧栏菜单”行。
 */
export const DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_MORE: string = 'sidebar-more';
/**
 * 右侧「更多」浮层：与 `sidebar-more` 共用同一套外壳与 `onSidebarAction` 交接，
 * 差别只在会话归属——右侧按当前会话定位，注入与上报都必须是同一段**非空**会话；
 * 左侧（`sidebar-more`）仍允许真实的空串表示不绑定具体本地会话。
 */
export const DESKTOP_NATIVE_PLUGIN_MODE_RIGHT_GUIDE_MORE: string = 'right-guide-more';
/**
 * 原版助手消息插件面：某条助手消息的操作区在**原版**客户端里的按需浮层。
 *
 * 与其它工作台浮层共用同一份透明 ArkWeb、轮询与可见性判定；差别只在信任目标：
 * 宿主把 `{ messageId, turn, seq }` 序列化后经既有 `menuTarget` 传入，文档开始只写
 * `__DSHM_NATIVE_PLUGIN_ASSISTANT_TARGET__` 与精确会话 id，**不**写菜单目标、不注册任何新桥。
 * 页面 `snapshot()` 必须同时给出 `ready:true`、同一会话、`selected === messageId` 才算
 * "可见真实原版操作内容"；目标不符时隐藏 ArkWeb 并等超时，避免把其它消息的操作画出来。
 */
export const DESKTOP_NATIVE_PLUGIN_MODE_ASSISTANT_ACTIONS: string = 'assistant-actions';
/**
 * 原版助手消息里的单张操作卡片：与 `assistant-actions` 共用同一套透明宿主、目标校验、
 * 就绪 / 失败判定与交接；目标在 `{ messageId, turn, seq }` 之外再带一个已校验的 `cardId`，
 * 文档开始额外写 `__DSHM_NATIVE_PLUGIN_ACTION_CARD_ID__`。注入的助手目标仍只保留三个字段。
 */
export const DESKTOP_NATIVE_PLUGIN_MODE_ACTION_CARD: string = 'action-card';
/**
 * 原版助手消息**整段渲染**：与 `assistant-actions` 共用同一份透明宿主、精确目标
 * （仍只有 `{ messageId, turn, seq }`，**不**要求 `cardId`）、就绪 / 失败判定与交接；
 * 差别只在页面渲染整条原版助手回复正文，而不只是操作区。目标与会话必须逐字一致才露出，
 * 关闭即回到下面的原生会话，不另开第二份 ArkWeb。
 */
export const DESKTOP_NATIVE_PLUGIN_MODE_ASSISTANT_RENDER: string = 'assistant-render';
/**
 * 用户消息插件扩展面：与 `assistant-render` 共用同一份透明宿主、精确目标
 * （仍只有 `{ messageId, turn, seq }`）、就绪 / 失败判定与关闭路径；差别只在
 * 标题与空态文案——这里表达的是“这条消息的插件扩展”，由原生悬停动作「插件扩展」打开。
 * 目标与会话必须逐字一致才露出，错误统一落通用失败卡，不复用助手操作面的过期文案。
 */
export const DESKTOP_NATIVE_PLUGIN_MODE_USER_BEFORE: string = 'user-before';
/**
 * 正文节点族（wave4）：assistant-step 选座面的多 kind 泛化，每族一个独立挂载点。
 *
 * 与 assistant-render 同一份透明宿主 / 精确会话闸门；差别在选座按 `data-chat-flow-kind`
 * 分派到本族挂载点，节点 id 与族槽名随快照带出。四族互不影响：
 * · `conversation-node`  —— assistant-step 族；
 * · `command-view`       —— command 命令节点族；
 * · `tool-node`          —— tool-call 工具调用族；
 * · `trajectory-node`    —— trajectory 轨迹族。
 */
export const DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_NODE: string = 'conversation-node';
export const DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_VIEW: string = 'command-view';
export const DESKTOP_NATIVE_PLUGIN_MODE_TOOL_NODE: string = 'tool-node';
export const DESKTOP_NATIVE_PLUGIN_MODE_TRAJECTORY_NODE: string = 'trajectory-node';
/**
 * 原版新会话选项浮层：新会话 hero 页上的原版选项区，按需嵌在透明 ArkWeb 里。
 *
 * 与 `assistant-actions` 共用同一套透明宿主、有界状态卡、就绪后原生关闭钮（56vp 安全区）
 * 与失败卡；差别只在信任目标——没有消息目标，只注入精确会话 id，页面 `snapshot()` 必须
 * 给出同一会话，且只能以 `hero-options-empty` 表示"没有可用选项"。会话不符时隐藏 Web。
 */
export const DESKTOP_NATIVE_PLUGIN_MODE_HERO_OPTIONS: string = 'hero-options';
/**
 * 侧栏会话插件详情：任意**尚存活**（非空白 / 未归档）侧栏行上的原版插件详情浮层。
 *
 * 与 `hero-options` 同 kind：同一份同源透明 ArkWeb、轮询、`bodyReady` 精确会话闸门、
 * 原生空态 / 关闭钮（56vp 避开系统标题按钮）与失败卡；差别只在空态标记
 * `sidebar-session-details-empty` 与文案。注入的会话由宿主（DesktopWorkspace）保证指向
 * 一条尚存的侧栏行；这里不新开 RPC、不改草稿、不打开会话。
 */
export const DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_SESSION_DETAILS: string = 'sidebar-session-details';
/**
 * 侧栏行内投影：某一条**尚存活**侧栏行上的原版内联扩展（leading / trailing / hover）。
 *
 * 与 `sidebar-session-details` 共用同源透明 ArkWeb 与精确会话闸门，差别只有两点：
 * 宿主是一条 32vp 高的行内透明条（无标题、无关闭钮、无加载 / 失败卡），且**不参与命中**——
 * 指针继续落在原生行上，投影只做只读呈现。注入会话由宿主保证指向一条尚存的侧栏行。
 */
export const DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_SESSION_ROW: string = 'sidebar-session-row';
/**
 * 侧栏页脚投影：账号行之上、与侧栏同宽的一条原版 `sidebar.footer.action` 槽位。
 *
 * 与 `sidebar-session-row` 同 kind：同一份同源透明 ArkWeb、轮询与就地露出的裁剪纪律。
 * 差别是**没有会话绑定**（页脚与当前会话无关）、高度由内容决定（快照给 `contentHeight`），
 * 且宿主宽度取侧栏实际宽度而不是整窗。块内没有第三方内容时高度为 0，宿主整块不出现。
 */
export const DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_FOOTER: string = 'sidebar-footer';
/**
 * 原版会话面板：宿主在**嵌入小窗**里挂载当前会话的原版面板页。
 *
 * 与 `hero-options` / `sidebar-session-details` 同 kind：同一份同源透明 ArkWeb、轮询、
 * `bodyReady` 精确会话闸门，以及就绪后的原生关闭钮（沿用 56vp 安全区，小窗没有窗口标题
 * 覆盖也可用）。差别只在信任目标——快照是 `{ sessionId, ready, closeRequested, error }`，
 * 只有会话与注入值逐字一致时才允许露出正文、才接受关闭；不符时隐藏正文并等超时，
 * 绝不把别的会话的面板画出来，也不据此关闭本会话的小窗。
 */
export const DESKTOP_NATIVE_PLUGIN_MODE_SESSION_PANEL: string = 'session-panel';
/**
 * 原版会话输入区扩展（composer dock）：会话输入框旁按需打开的原版输入区扩展页。
 *
 * 与 `hero-options` / `sidebar-session-details` 同 kind：同一份同源透明 ArkWeb、轮询、
 * 精确会话闸门与就绪后的原生关闭钮（56vp 安全区）。快照是
 * `{ sessionId, ready, error }`，只以 `composer-dock-empty` 表示"此会话暂无输入区扩展"；
 * 会话与注入值不符时隐藏正文并等超时，绝不把别的会话的输入区扩展画出来。
 */
export const DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_DOCK: string = 'composer-dock';
/** 原版 conversation.input.overlay 全窗透明承载。 */
export const DESKTOP_NATIVE_PLUGIN_MODE_INPUT_OVERLAY: string = 'input-overlay';
/**
 * 通用扩展设置页：沿用 `settings` 的同源沙箱 ArkWeb 与主区外壳（标题 / 返回 / 失败重试），
 * 但目录与侧栏重复文本不画，空目录只落到一句简单本地化空文案。
 */
export const DESKTOP_NATIVE_PLUGIN_MODE_GENERAL_EXTENSIONS: string = 'general-extensions';

/** sidebar-more 允许的两个精确动作；其余字符串一律视为未知动作丢弃。 */
export const DESKTOP_NATIVE_PLUGIN_SIDEBAR_ACTION_BROWSE: string = 'browse-plugins';
export const DESKTOP_NATIVE_PLUGIN_SIDEBAR_ACTION_CREATE: string = 'create-plugin';

const STATE_UNAVAILABLE: string = 'unavailable';
const STATE_LOADING: string = 'loading';
const STATE_READY: string = 'ready';
const STATE_FAILED: string = 'failed';

/** 一个上限：分区清单来自页面，异常页面不能让我们建出无限行。 */
const MAX_SECTIONS: number = 64;
/** 菜单行上限：菜单模型同样来自页面，超量一律截断而不是无限建行。 */
const MAX_MENU_ITEMS: number = 128;
const MAX_TOAST_ACTION_REGIONS: number = 8;
/** assistant-step 正文站注册清单上限：白名单本身只有两条，这里兜底异常页面的超长清单。 */
const MAX_CHAT_BODY_SLOTS: number = 16;
/** 与宿主 client.js 的 assistant-step 子槽白名单同口径；页面上报的槽名不在此列一律丢弃。 */
const CHAT_BODY_SLOT_WHITELIST: string[] = [
  'conversation.chat.reasoning.body',
  'conversation.chat.message.images'
];
/** 多 kind 选座规范 kind（wave4）；页面上报的 kind 不在此列一律丢弃。 */
const SEAT_KINDS: string[] = [
  'assistant-step', 'command-view', 'tool-node', 'user-node', 'trajectory-node'
];
/** 多 kind 族槽名白名单（wave4）；与宿主 client.js 的 CHAT_NODE_SEAT_SLOTS 同口径。 */
const SEAT_SLOT_WHITELIST: string[] = [
  'conversation.chat.node',
  'conversation.chat.commandview',
  'tool.call.toolview',
  'tool.call.images',
  'conversation.chat.user.images',
  'conversation.chat.user.content',
  'conversation.user.text.node',
  'conversation.user.text',
  'conversation.trajectory.images'
];
/** 多 kind 选座节点清单上限：异常页面不能让清单无限增长。 */
const MAX_SEAT_NODES: number = 64;
/** 分区按钮文案的字符上限：页面给的 label 只作为按钮文字，超长一律截断。 */
const MAX_SECTION_LABEL_CHARS: number = 64;
/** 侧栏「创建插件」草稿的字符上限：超长视为畸形动作，不交给宿主。 */
const MAX_SIDEBAR_PROMPT_CHARS: number = 4096;
/** 命令菜单草稿 claim 名的字符上限：它只是"这次写回"的精确命名，超长即畸形请求。 */
const MAX_COMMAND_DRAFT_KIND_CHARS: number = 64;
/** 就绪文档的轮询周期：页面内点击与原生点击都会改 selected，需要跟手。 */
const POLL_MS: number = 900;
/** 文档已加载但桥一直不就绪的容忍上限：超时落到失败卡，给出重试。 */
const BRIDGE_TIMEOUT_MS: number = 12000;
/** 插件清单变化后的重载防抖：装机 / 启停会连发多条事件，抖动期内只重载一次。 */
const PLUGIN_RELOAD_DEBOUNCE_MS: number = 600;
/** generalInline 内容高度上限：测量值按严格整数、0..上限归一化，异常页面不能把设置轨道撑爆。 */
const MAX_INLINE_CONTENT_HEIGHT: number = 20000;
/** generalInline 探测期保留的最小有效视口（vp）：高度为 0 时 ArkWeb 无法保持 controller 存活。 */
const INLINE_PROBE_HEIGHT: number = 1;
/**
 * 行内投影卡的测量期探测高度（vp）。0 高会把页面布局压成一条缝，量出来的内容高度没有意义；
 * 先给一块 48vp 的透明条，拿到页面实测值后再收成真实高度。
 */
const ROW_PROJECTION_PROBE_HEIGHT: number = 48;
/** 行内投影卡的高度上限（vp）：第三方内容再高也不能盖住大半侧栏。 */
const MAX_ROW_PROJECTION_HEIGHT: number = 420;
/**
 * 侧栏页脚投影的测量期探测高度（vp）与上限。页脚块本身通常只有一到两张卡高，
 * 上限留 320vp（多张卡 + 弹层占位都不至于撑爆侧栏）。
 */
const SIDEBAR_FOOTER_PROBE_HEIGHT: number = 32;
const MAX_SIDEBAR_FOOTER_HEIGHT: number = 320;

/** 插件设置页的分区快照；`sections` 的顺序即页面给出的顺序。 */
export interface DesktopNativePluginSection {
  id: string;
  label: string;
}

/**
 * 原版插件菜单的一行（扁平表，靠 `parentId` 表达层级）。
 * 原生按已知图标键选择本地资源，文本使用统一的菜单标签校验。
 */
export interface DesktopNativePluginMenuItem {
  id: string;
  parentId: string;
  label: string;
  /** 页面可选的原版键帽提示（stock keys 由空格连接）；空串表示原版没有键提示。 */
  shortcutLabel: string;
  /** 页面给出的原生命令 id（如 `session.new`）；只用于按原生 binding 精确匹配显示，空串表示无对应命令。 */
  commandId: string;
  /** 页面可选的行说明（如原版命令描述）；空串表示没有。 */
  detail: string;
  disabled: boolean;
  checked: boolean;
  /** 页面标记的危险动作：原生行沿用既有的危险色，不另造视觉。 */
  danger: boolean;
  separatorBefore: boolean;
  hasChildren: boolean;
  iconKey: string;
}

interface DesktopNativeToastActionRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

class DesktopNativePluginInputOverlayBridge implements InputOverlayProxy {
  private captureHandler: (() => string) | undefined = undefined;
  private insertHandler: ((snapshot: string, text: string) => boolean) | undefined = undefined;
  private captureRightHandler: (() => string) | undefined = undefined;
  private submitRightHandler: ((snapshot: string, text: string) => boolean) | undefined = undefined;

  bind(capture: () => string, insert: (snapshot: string, text: string) => boolean,
    captureRight: () => string, submitRight: (snapshot: string, text: string) => boolean): void {
    this.captureHandler = capture;
    this.insertHandler = insert;
    this.captureRightHandler = captureRight;
    this.submitRightHandler = submitRight;
  }

  captureInputOverlay(): string {
    if (this.captureHandler === undefined) { return ''; }
    return this.captureHandler();
  }

  insertInputOverlayText(snapshot: string, text: string): boolean {
    if (this.insertHandler === undefined) { return false; }
    return this.insertHandler(snapshot, text);
  }

  captureInputRightAction(): string {
    if (this.captureRightHandler === undefined) { return ''; }
    return this.captureRightHandler();
  }

  submitInputRightAction(snapshot: string, text: string): boolean {
    if (this.submitRightHandler === undefined) { return false; }
    return this.submitRightHandler(snapshot, text);
  }
}

export interface DesktopNativeOverlayRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 多 kind 选座节点（wave4）：规范 kind + 节点 id + 族槽名。 */
export interface DesktopNativePluginSeatNode {
  kind: string;
  nodeKey: string;
  slot: string;
}

/** 族槽注册条目（wave4）：规范 kind + 槽名。 */
export interface DesktopNativePluginSeatSlot {
  kind: string;
  name: string;
}

function parseInputOverlayRegions(root: Object): DesktopNativeOverlayRect[] {
  const controls: Object[] = getArray(root, 'controls') ?? [];
  const portals: Object[] = getArray(root, 'portals') ?? [];
  // 右侧输入槽（`conversation.input.right`）的控件矩形必须并进同一份命中表：
  // 只有列在这里的矩形才会进 `responseRegion`，否则原生输入区上那一段点不到页面控件。
  const right: Object | undefined = getRecord(root, 'right');
  const rightControls: Object[] = right === undefined ? [] : (getArray(right, 'controls') ?? []);
  const rows: Object[] = controls.concat(portals, rightControls);
  const regions: DesktopNativeOverlayRect[] = [];
  for (let index = 0; index < rows.length && regions.length < 32; index++) {
    const rect: Object | undefined = getRecord(rows[index], 'rect');
    if (rect === undefined) { continue; }
    const x: number | undefined = getNumber(rect, 'x');
    const y: number | undefined = getNumber(rect, 'y');
    const width: number | undefined = getNumber(rect, 'width');
    const height: number | undefined = getNumber(rect, 'height');
    if (x === undefined || y === undefined || width === undefined || height === undefined ||
      !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(width) || !Number.isFinite(height) ||
      width <= 0 || height <= 0 || width > 4096 || height > 4096 || Math.abs(x) > 16384 || Math.abs(y) > 16384) {
      continue;
    }
    regions.push({ x: x, y: y, width: width, height: height });
  }
  return regions;
}

/**
 * 右侧输入槽内容的固有尺寸（CSS px ≈ vp）：只接受有限值 0..4096，缺失 / 非法一律 0。
 * 0 表示页面没有右槽内容，原生不预留任何空间 —— 输入区外观与没有该插槽时逐像素一致。
 */
/**
 * 侧槽（右 / 左）内容的固有尺寸。缺失 / 非有限 / 越界一律 0（原生据此不预留空间）。
 * @param root - 页面 snapshot 的根对象。
 * @param side - `right` / `left`。
 * @param key - `width` / `height`。
 */
function parseInputOverlaySideSize(root: Object, side: string, key: string): number {
  const record: Object | undefined = getRecord(root, side);
  const value: number = getNumber(record, key) ?? 0;
  if (!Number.isFinite(value) || value <= 0 || value > 4096) { return 0; }
  return value;
}

/** `snapshot()` 的归一化结果（字段缺失时一律按"未就绪"处理）。 */
export interface DesktopNativePluginSnapshot {
  ready: boolean;
  sections: DesktopNativePluginSection[];
  selected: string;
  closeRequested: boolean;
  /** 原版菜单是否打开；false 时不画原生行，只保留「原版菜单」兜底控件。 */
  menuOpen: boolean;
  /** 扁平原版菜单模型，顺序即页面给出的顺序。 */
  menuItems: DesktopNativePluginMenuItem[];
  /** 页面浮层（提示 / 弹窗）是否可见：原生形态只在这时露出透明 ArkWeb。 */
  overlayVisible: boolean;
  /** 页面浮层是否要接管输入；非模态提示为 false，输入仍交给原生控件。 */
  overlayInteractive: boolean;
  overlayActionRegions: DesktopNativeToastActionRegion[];
  /** 页面给出的失败原因（如 `menu-empty`）；空串表示没有额外原因。 */
  error: string;
  /** 命令菜单里用户显式选中了原版 `/file` 且原版文件选择器绑定已调用（先于原生系统选择器打开）；仅 command-menu 消费。 */
  attachmentRequested: boolean;
  /**
   * 命令菜单里原版要求把草稿写回输入端的一次性请求：`kind` 是页面给出的**精确 claim 名**
   * （非空、无空白 / 斜杠 / 控制字符），空串表示没有草稿请求；`text` 是原版纯文本草稿
   * （按原始长度 ≤4096，不做截断，允许空串表示删除选区）；`commandDraftContinue` 表示
   * 原版是否要求输入继续。仅 command-menu 消费。
   */
  commandDraftKind: string;
  commandDraftText: string;
  commandDraftContinue: boolean;
  /** 页面报告的会话归属；命令菜单的 `/file`、草稿写回与侧栏「更多」动作都要求与注入值完全一致。 */
  sessionId: string;
  /** 侧栏「更多」的精确动作（`browse-plugins` / `create-plugin`）；空串表示没有有效请求。 */
  sidebarAction: string;
  /** 侧栏「更多」创建动作附带的原版本地化纯文本草稿；其它动作恒为空串。 */
  sidebarPrompt: string;
  /**
   * 右侧坞页面当前**活跃 Web 页签**的真实 id（页面自己算出的同一份）。
   * 空串表示页面没有活跃页签 / 未给出：原生据此隐藏「当前页签菜单」按钮，
   * 绝不拿别处的 tabId 顶替（原则见 `openDockTabMenu`）。
   */
  dockTabMenuId: string;
  /**
   * generalInline 测量的原版通用内容自然高度（CSS px ≈ vp）。
   * 只在 general-extensions + generalInline + ready + 命中测量标记时非零；
   * 其它模式 / 未就绪 / 空态恒为 0（严格整数，0..MAX_INLINE_CONTENT_HEIGHT）。
   */
  contentHeight: number;
  inputTriggerRevision: number;
  inputTriggerInsertText: string;
  inputTriggerInsertStart: number;
  inputTriggerInsertEnd: number;
  inputOverlayRegions: DesktopNativeOverlayRect[];
  /** 右侧输入槽内容的固有宽 / 高（0 = 页面没有右槽内容，原生不预留空间）。 */
  inputOverlayRightWidth: number;
  inputOverlayRightHeight: number;
  /** 左侧输入槽内容的固有宽 / 高（与右槽同口径）。 */
  inputOverlayLeftWidth: number;
  inputOverlayLeftHeight: number;
  /**
   * assistant-render：本次会话正文站（assistant-step seat）白名单正文槽里，
   * 当前有插件注册的槽位数量（0 = 无注册，入口不按回复内容启发式点亮）。
   */
  chatBodySlotCount: number;
  /** 上面计数对应的槽位 id 清单（按页面白名单顺序）；仅 assistant-render 消费。 */
  chatBodySlotNames: string[];
  /** 多 kind 选座节点清单（wave4）：每条带规范 kind、节点 id 与族槽名；未读数为空数组。 */
  seatNodes: DesktopNativePluginSeatNode[];
  /** 多 kind 族槽注册清单（wave4）：每条带规范 kind 与槽名；未读数为空数组。 */
  seatSlotNames: DesktopNativePluginSeatSlot[];
}

export function emptyDesktopNativePluginSnapshot(): DesktopNativePluginSnapshot {
  return { ready: false, sections: [], selected: '', closeRequested: false,
    menuOpen: false, menuItems: [], overlayVisible: false, overlayInteractive: false, overlayActionRegions: [], error: '',
    attachmentRequested: false, commandDraftKind: '', commandDraftText: '', commandDraftContinue: false,
    sessionId: '', sidebarAction: '', sidebarPrompt: '',
    dockTabMenuId: '', contentHeight: 0, inputTriggerRevision: -1,
    inputTriggerInsertText: '', inputTriggerInsertStart: -1, inputTriggerInsertEnd: -1, inputOverlayRegions: [],
    inputOverlayRightWidth: 0, inputOverlayRightHeight: 0,
    inputOverlayLeftWidth: 0, inputOverlayLeftHeight: 0,
    chatBodySlotCount: 0, chatBodySlotNames: [], seatNodes: [], seatSlotNames: [] };
}

/**
 * 宿主形态归一化：只放行显式取值，其余（含空串 / 未知值）一律按设置分区处理。
 *
 * 【为什么不让未知值透传】模式字符串会在文档开始写进页面全局，页面据此切形态；
 * 透传任意字符串等于把"宿主长什么样"交给外部输入。
 */
export function desktopNativePluginSurfaceMode(value: string): string {
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_FILE_ACTIONS) {
    return DESKTOP_NATIVE_PLUGIN_MODE_FILE_ACTIONS;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_FILE_VIEWER) {
    return DESKTOP_NATIVE_PLUGIN_MODE_FILE_VIEWER;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_RIGHT_DOCK) {
    return DESKTOP_NATIVE_PLUGIN_MODE_RIGHT_DOCK;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_MAIN_PANEL) {
    return DESKTOP_NATIVE_PLUGIN_MODE_MAIN_PANEL;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_PLUGIN_CONFIG) {
    return DESKTOP_NATIVE_PLUGIN_MODE_PLUGIN_CONFIG;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_VIEWS) {
    return DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_VIEWS;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_SESSION_HEADER) {
    return DESKTOP_NATIVE_PLUGIN_MODE_SESSION_HEADER;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_SHELL_OVERLAY) {
    return DESKTOP_NATIVE_PLUGIN_MODE_SHELL_OVERLAY;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_NATIVE_MENU) {
    return DESKTOP_NATIVE_PLUGIN_MODE_NATIVE_MENU;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_MENU) {
    return DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_MENU;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_INPUT_TRIGGER) {
    return DESKTOP_NATIVE_PLUGIN_MODE_INPUT_TRIGGER;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_INPUT_OVERLAY) {
    return DESKTOP_NATIVE_PLUGIN_MODE_INPUT_OVERLAY;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_MORE) {
    return DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_MORE;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_RIGHT_GUIDE_MORE) {
    return DESKTOP_NATIVE_PLUGIN_MODE_RIGHT_GUIDE_MORE;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_ASSISTANT_ACTIONS) {
    return DESKTOP_NATIVE_PLUGIN_MODE_ASSISTANT_ACTIONS;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_ACTION_CARD) {
    return DESKTOP_NATIVE_PLUGIN_MODE_ACTION_CARD;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_ASSISTANT_RENDER) {
    return DESKTOP_NATIVE_PLUGIN_MODE_ASSISTANT_RENDER;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_USER_BEFORE) {
    return DESKTOP_NATIVE_PLUGIN_MODE_USER_BEFORE;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_NODE) {
    return DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_NODE;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_VIEW) {
    return DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_VIEW;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_TOOL_NODE) {
    return DESKTOP_NATIVE_PLUGIN_MODE_TOOL_NODE;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_TRAJECTORY_NODE) {
    return DESKTOP_NATIVE_PLUGIN_MODE_TRAJECTORY_NODE;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_HERO_OPTIONS) {
    return DESKTOP_NATIVE_PLUGIN_MODE_HERO_OPTIONS;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_SESSION_DETAILS) {
    return DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_SESSION_DETAILS;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_SESSION_ROW) {
    return DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_SESSION_ROW;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_FOOTER) {
    return DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_FOOTER;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_SESSION_PANEL) {
    return DESKTOP_NATIVE_PLUGIN_MODE_SESSION_PANEL;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_DOCK) {
    return DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_DOCK;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_GENERAL_EXTENSIONS) {
    return DESKTOP_NATIVE_PLUGIN_MODE_GENERAL_EXTENSIONS;
  }
  return DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS;
}

/**
 * 页面给出的分区名 → 可安全显示的按钮文案。
 *
 * 【为什么必须净化】label 是页面（含第三方插件）可控的字符串，会直接进原生外壳。
 * 这里去掉控制字符、合并首尾空白并截断长度，空则退回 id；**标题栏本身**不用它，
 * 只用原生常量（见标题资源），避免页面伪造原生标题。
 */
export function safeDesktopNativePluginLabel(label: string, fallback: string): string {
  let out: string = '';
  for (let i = 0; i < label.length && out.length < MAX_SECTION_LABEL_CHARS; i++) {
    const code: number = label.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      continue;
    }
    out += label.charAt(i);
  }
  const trimmed: string = out.trim();
  return trimmed.length > 0 ? trimmed : fallback;
}

/**
 * 原版侧栏「创建插件」草稿 → 纯文本。
 *
 * 保留页面给的原始本地化文本与换行 / 制表符，只去掉其它控制字符；不做 trim、不补文案，
 * 长度上限由解析处判定（超限的请求整体作废，而不是悄悄截断成另一句草稿）。
 */
function sidebarPromptText(value: string): string {
  let out: string = '';
  for (let i = 0; i < value.length; i++) {
    const code: number = value.charCodeAt(i);
    if (code === 0x09 || code === 0x0a || code === 0x0d) {
      out += value.charAt(i);
      continue;
    }
    if (code < 0x20 || code === 0x7f) {
      continue;
    }
    out += value.charAt(i);
  }
  return out;
}

/**
 * 命令菜单草稿的 claim 名 → 可用值。
 *
 * 只放行**精确 claim**：非空、不含空白 / 斜杠 / 控制字符、长度有界；其余一律归为空串
 * （等于"没有草稿请求"）。不把可疑名字交给宿主去解释。
 */
function commandDraftClaim(value: string): string {
  if (value.length === 0 || value.length > MAX_COMMAND_DRAFT_KIND_CHARS) {
    return '';
  }
  for (let i = 0; i < value.length; i++) {
    const code: number = value.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f) {
      return '';
    }
    const ch: string = value.charAt(i);
    if (ch === '/' || ch === '\\') {
      return '';
    }
  }
  return value;
}

/**
 * 启动地址 → 可加载的目标地址。只接受不带凭据的 http(s)。
 *
 * 与 `DesktopLocaleProvider.resolveTarget()` 同一套规则：宿主启动链接里带 token，
 * 但**不允许**出现内嵌用户名 / 密码；其它 scheme（file/data/…）一律拒绝。
 */
export function desktopNativePluginTarget(launchUrl: string): string {
  const raw: string = launchUrl.trim();
  if (raw.length === 0 || raw.length > 16384) {
    return '';
  }
  try {
    const parsed = url.URL.parseURL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    if (!parsed.hostname || parsed.username || parsed.password) {
      return '';
    }
    return parsed.href;
  } catch (_) {
    return '';
  }
}

/** 启动地址 → origin（用于同源判定与页面脚本闸门）。 */
export function desktopNativePluginOrigin(launchUrl: string): string {
  const target: string = desktopNativePluginTarget(launchUrl);
  if (target.length === 0) {
    return '';
  }
  try {
    return url.URL.parseURL(target).origin;
  } catch (_) {
    return '';
  }
}

/**
 * 插件面 `window.open` / `target="_blank"` 的落点：交给系统外开桥（`openExternalUrl`）。
 *
 * 约定：只认 `http(s)`，其余协议（`about:` / `javascript:` / `data:` / `file:` / 空串）一律丢弃；
 * 超长地址同样丢弃。宿主不建 ArkWeb 子窗，所以这里**没有**"新页面"语义——这一步只把
 * 用户点到的外链交给系统，和原版 WebUI 里"新标签页打开外链"的效果对齐。
 * @param href - 新窗口目标地址（来自 `OnWindowNewEvent.targetUrl`）。
 */
function desktopSurfaceOpenExternal(href: string): void {
  const value: string = typeof href === 'string' ? href.trim() : '';
  if (value.length === 0 || value.length > 2048) { return; }
  const lower: string = value.toLowerCase();
  if (!lower.startsWith('http://') && !lower.startsWith('https://')) { return; }
  openExternalUrl(value).catch((): void => {});
}

/** 菜单目标字段上限：目标来自原生行，仍按外部输入对待。 */
const MAX_MENU_TARGET_ID_CHARS: number = 512;
const MAX_MENU_TARGET_PATH_CHARS: number = 8192;
const MAX_MENU_TARGET_TITLE_CHARS: number = 1024;

function menuTargetId(value: string, max: number): string {
  const trimmed: string = value.trim();
  if (trimmed.length === 0 || trimmed.length > max) {
    return '';
  }
  for (let i = 0; i < trimmed.length; i++) {
    const code: number = trimmed.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      return '';
    }
  }
  return trimmed;
}

function menuTargetPath(value: string): string {
  if (value.length === 0 || value.length > MAX_MENU_TARGET_PATH_CHARS) {
    return '';
  }
  for (let i = 0; i < value.length; i++) {
    const code: number = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      return '';
    }
  }
  return value;
}

function menuTargetTitle(value: string): string {
  let out: string = '';
  for (let i = 0; i < value.length && out.length < MAX_MENU_TARGET_TITLE_CHARS; i++) {
    const code: number = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      continue;
    }
    out += value.charAt(i);
  }
  return out;
}

/**
 * 原生菜单目标 → 可注入文档开始的信任 JSON。
 *
 * 只放行三种精确形状（多余 / 缺失字段一律拒绝）：
 *   sessionHeader: { sessionId }
 *   session:       { sessionId, displayTitle }
 *   workspace:     { workspaceId, path, displayTitle }
 * 页面拿到的 `__DSHM_NATIVE_PLUGIN_MENU_TARGET__` 始终是 `{ kind, value }`，
 * 其中 value 由本函数按已知字段重建，绝不把原始文本直接拼进脚本。
 */
export function desktopNativePluginMenuTargetJson(raw: string): string {
  const text: string = raw.trim();
  if (text.length === 0 || text.length > 32768) {
    return '';
  }
  const root: Object | undefined = parseJson(text);
  if (root === undefined) {
    return '';
  }
  const kind: string = getString(root, 'kind') ?? '';
  const value: Object | undefined = getRecord(root, 'value');
  if (value === undefined) {
    return '';
  }
  const keys: string[] = Object.keys(value);
  if (kind === 'sessionHeader') {
    const rawId = getString(value, 'sessionId');
    const sessionId: string = rawId === undefined ? '' : menuTargetId(rawId, MAX_MENU_TARGET_ID_CHARS);
    if (keys.length !== 1 || sessionId.length === 0) {
      return '';
    }
    return '{"kind":"sessionHeader","value":{"sessionId":' + JSON.stringify(sessionId) + '}}';
  }
  if (kind === 'session') {
    const rawId = getString(value, 'sessionId');
    const rawTitle = getString(value, 'displayTitle');
    const sessionId: string = rawId === undefined ? '' : menuTargetId(rawId, MAX_MENU_TARGET_ID_CHARS);
    if (keys.length !== 2 || sessionId.length === 0 || rawTitle === undefined) {
      return '';
    }
    return '{"kind":"session","value":{"sessionId":' + JSON.stringify(sessionId) +
      ',"displayTitle":' + JSON.stringify(menuTargetTitle(rawTitle)) + '}}';
  }
  if (kind === 'workspace') {
    const rawId = getString(value, 'workspaceId');
    const rawPath = getString(value, 'path');
    const rawTitle = getString(value, 'displayTitle');
    const workspaceId: string = rawId === undefined ? '' : menuTargetId(rawId, MAX_MENU_TARGET_ID_CHARS);
    const path: string = rawPath === undefined ? '' : menuTargetPath(rawPath);
    if (keys.length !== 3 || workspaceId.length === 0 || path.length === 0 || rawTitle === undefined) {
      return '';
    }
    return '{"kind":"workspace","value":{"workspaceId":' + JSON.stringify(workspaceId) +
      ',"path":' + JSON.stringify(path) + ',"displayTitle":' +
      JSON.stringify(menuTargetTitle(rawTitle)) + '}}';
  }
  return '';
}

/** 助手消息插件面的信任目标：只保留页面定位所需的最小字段。 */
interface DesktopNativePluginAssistantTarget {
  messageId: string;
  turn: number;
  seq: number;
  /** action-card 的单卡 id；assistant-actions 恒为空串（注入目标仍只写前三个字段）。 */
  cardId: string;
}

/** 轮次 / 序号只接受非负安全整数：超出 JS 精确整数范围的值无法与页面逐字对上。 */
function isAssistantTargetIndex(value: number): boolean {
  return value >= 0 && value <= 9007199254740991 && Math.floor(value) === value;
}

function assistantTargetText(target: DesktopNativePluginAssistantTarget): string {
  return '{"messageId":' + JSON.stringify(target.messageId) + ',"turn":' +
    target.turn.toString() + ',"seq":' + target.seq.toString() + '}';
}

/** action-card 的完整目标：在前三个字段之后追加已校验的 `cardId`。 */
function assistantTargetCardText(target: DesktopNativePluginAssistantTarget): string {
  return '{"messageId":' + JSON.stringify(target.messageId) + ',"turn":' +
    target.turn.toString() + ',"seq":' + target.seq.toString() +
    ',"cardId":' + JSON.stringify(target.cardId) + '}';
}

/**
 * 助手消息定位 → 可经既有 `menuTarget` 传给宿主的序列化目标。
 *
 * 形如 `{ messageId, turn, seq }`（action-card 额外带 `cardId`）；字符串沿用菜单目标的
 * 净化与长度上限，turn / seq 必须是**非负安全整数**。任何一项不合法都返回空串
 * （调用方不打开浮层），绝不把未经验证的值拼进文档开始脚本。
 */
export function desktopNativePluginAssistantTargetJson(messageId: string, turn: number,
  seq: number, cardId?: string): string {
  const id: string = menuTargetId(messageId, MAX_MENU_TARGET_ID_CHARS);
  if (id.length === 0 || !isAssistantTargetIndex(turn) || !isAssistantTargetIndex(seq)) {
    return '';
  }
  if (cardId === undefined) {
    const plain: DesktopNativePluginAssistantTarget = { messageId: id, turn: turn, seq: seq, cardId: '' };
    return assistantTargetText(plain);
  }
  const card: string = menuTargetId(cardId, MAX_MENU_TARGET_ID_CHARS);
  if (card.length === 0) {
    return '';
  }
  const target: DesktopNativePluginAssistantTarget = { messageId: id, turn: turn, seq: seq, cardId: card };
  return assistantTargetCardText(target);
}

/**
 * 宿主收到的 `menuTarget` → 已校验目标。
 * assistant-actions 只放行三个精确字段；action-card 只放行四个（含非空 `cardId`）。
 * 多余 / 缺失一律拒绝。
 */
function parseDesktopNativePluginAssistantTarget(raw: string,
  withCard: boolean = false): DesktopNativePluginAssistantTarget | undefined {
  const text: string = raw.trim();
  if (text.length === 0 || text.length > 2048) {
    return undefined;
  }
  const root: Object | undefined = parseJson(text);
  if (root === undefined || Object.keys(root).length !== (withCard ? 4 : 3)) {
    return undefined;
  }
  const rawId = getString(root, 'messageId');
  const turn = getNumber(root, 'turn');
  const seq = getNumber(root, 'seq');
  if (rawId === undefined || turn === undefined || seq === undefined) {
    return undefined;
  }
  const messageId: string = menuTargetId(rawId, MAX_MENU_TARGET_ID_CHARS);
  if (messageId.length === 0 || !isAssistantTargetIndex(turn) || !isAssistantTargetIndex(seq)) {
    return undefined;
  }
  if (!withCard) {
    const plain: DesktopNativePluginAssistantTarget = {
      messageId: messageId, turn: turn, seq: seq, cardId: ''
    };
    return plain;
  }
  const rawCard = getString(root, 'cardId');
  const cardId: string = rawCard === undefined ? '' : menuTargetId(rawCard, MAX_MENU_TARGET_ID_CHARS);
  if (cardId.length === 0) {
    return undefined;
  }
  const target: DesktopNativePluginAssistantTarget = {
    messageId: messageId, turn: turn, seq: seq, cardId: cardId
  };
  return target;
}


/** 两份分区清单是否相同（内容与顺序都一致）。 */
export function sameDesktopNativePluginSections(left: DesktopNativePluginSection[],
  right: DesktopNativePluginSection[]): boolean {
  if (left.length !== right.length) {
    return false;
  }
  for (let i = 0; i < left.length; i++) {
    if (left[i].id !== right[i].id || left[i].label !== right[i].label) {
      return false;
    }
  }
  return true;
}

/** 两份正文槽名清单是否相同（逐字段、含顺序）。相同就不再上提一次回调。 */
export function sameDesktopNativePluginSlotNames(left: string[], right: string[]): boolean {
  if (left.length !== right.length) {
    return false;
  }
  for (let i = 0; i < left.length; i++) {
    if (left[i] !== right[i]) {
      return false;
    }
  }
  return true;
}

/** 两份菜单模型是否相同（逐字段、含顺序）。相同就不再整体替换 @State。 */
export function sameDesktopNativePluginMenuItems(left: DesktopNativePluginMenuItem[],
  right: DesktopNativePluginMenuItem[]): boolean {
  if (left.length !== right.length) {
    return false;
  }
  for (let i = 0; i < left.length; i++) {
    const a: DesktopNativePluginMenuItem = left[i];
    const b: DesktopNativePluginMenuItem = right[i];
    if (a.id !== b.id || a.commandId !== b.commandId || a.parentId !== b.parentId || a.label !== b.label ||
      a.shortcutLabel !== b.shortcutLabel || a.detail !== b.detail ||
      a.disabled !== b.disabled || a.checked !== b.checked || a.danger !== b.danger ||
      a.separatorBefore !== b.separatorBefore || a.hasChildren !== b.hasChildren ||
      a.iconKey !== b.iconKey) {
      return false;
    }
  }
  return true;
}

/**
 * 解析 `snapshot()` 的返回文本。
 *
 * 页面可能返回一个对象、也可能被序列化成字符串（不同页面实现）；两种都按 JSON 读。
 * 形状不认识时返回"未就绪"，**绝不**抛异常——探针不能让设置页跟着崩。
 */
function parseToastActionRegions(root: Object): DesktopNativeToastActionRegion[] {
  const entries = getArray(root, 'overlayActionRegions') ?? [];
  const regions: DesktopNativeToastActionRegion[] = [];
  for (let i = 0; i < entries.length && i < MAX_TOAST_ACTION_REGIONS; i++) {
    const region = entries[i];
    const x: number = getNumber(region, 'x') ?? -1;
    const y: number = getNumber(region, 'y') ?? -1;
    const width: number = getNumber(region, 'width') ?? -1;
    const height: number = getNumber(region, 'height') ?? -1;
    if (x >= 0 && y >= 0 && width > 0 && height > 0 && x + width <= 1.000001 && y + height <= 1.000001) {
      regions.push({ x: x, y: y, width: width, height: height });
    }
  }
  return regions;
}

function sameToastActionRegions(left: DesktopNativeToastActionRegion[], right: DesktopNativeToastActionRegion[]): boolean {
  return left.length === right.length && left.every((region: DesktopNativeToastActionRegion, i: number): boolean =>
    region.x === right[i].x && region.y === right[i].y &&
    region.width === right[i].width && region.height === right[i].height);
}

export function parseDesktopNativePluginSnapshot(text: string): DesktopNativePluginSnapshot {
  const parsed: Object | undefined = parseJson(text);
  const root: Object | undefined = typeof parsed === 'string' ? parseJson(parsed) : parsed;
  if (root === undefined) {
    return emptyDesktopNativePluginSnapshot();
  }
  const ready: boolean = getBoolean(root, 'ready') ?? false;
  const selected: string = getString(root, 'selected') ?? '';
  const closeRequested: boolean = getBoolean(root, 'closeRequested') ?? false;
  const menuOpen: boolean = getBoolean(root, 'menuOpen') ?? false;
  const overlayVisible: boolean = getBoolean(root, 'overlayVisible') ?? false;
  const overlayInteractive: boolean = getBoolean(root, 'overlayInteractive') ?? false;
  const error: string = getString(root, 'error') ?? '';
  const attachmentRequested: boolean = getBoolean(root, 'attachmentRequested') ?? false;
  // 会话必须由页面显式给出字符串（sidebar-more 允许真实的空串）：脚本对缺失 / 非字符串写 null，
  // 因此这里不带默认值，把"没报会话"与"报了空会话"区分开；超长值同样不再放行。
  const rawSession = getString(root, 'sessionId');
  const sessionValid: boolean = rawSession !== undefined && rawSession.length <= MAX_MENU_TARGET_ID_CHARS;
  const sessionId: string = sessionValid && rawSession !== undefined ? rawSession : '';
  const rawSidebarAction: string = getString(root, 'sidebarAction') ?? '';
  let sidebarAction: string = '';
  let sidebarPrompt: string = '';
  if (sessionValid && rawSidebarAction === DESKTOP_NATIVE_PLUGIN_SIDEBAR_ACTION_BROWSE) {
    // browse 不携带草稿：页面给的原始 sidebarPrompt 必须存在且恰好为空串。
    const rawPrompt = getString(root, 'sidebarPrompt');
    if (rawPrompt !== undefined && rawPrompt.length === 0) {
      sidebarAction = DESKTOP_NATIVE_PLUGIN_SIDEBAR_ACTION_BROWSE;
    }
  } else if (sessionValid && rawSidebarAction === DESKTOP_NATIVE_PLUGIN_SIDEBAR_ACTION_CREATE) {
    const rawPrompt = getString(root, 'sidebarPrompt');
    // create 的草稿按**原始长度**限 4096（超长不截断），净化后还必须非空白。
    if (rawPrompt !== undefined && rawPrompt.length <= MAX_SIDEBAR_PROMPT_CHARS) {
      const draft: string = sidebarPromptText(rawPrompt);
      if (draft.trim().length > 0) {
        sidebarAction = DESKTOP_NATIVE_PLUGIN_SIDEBAR_ACTION_CREATE;
        sidebarPrompt = draft;
      }
    }
  }
  // 命令菜单的草稿写回请求：kind 只认**精确**的 `claim` / `text`，其它一律当作没有请求。
  // - claim：text 是 claim 名，必须经 commandDraftClaim 净化后非空（无空白 / 斜杠 / 控制字符）；
  //   这是同步动作，continue 恒为 false，不保留菜单。
  // - text：text 是草稿本体，按**原始长度**限 4096（超长整条作废、绝不截断），空串合法
  //   （表示删除选区），且不得含控制字符；continue 来自页面原值。
  let commandDraftKind: string = '';
  let commandDraftText: string = '';
  let commandDraftContinue: boolean = false;
  const rawCommandDraftKind: string = getString(root, 'commandDraftKind') ?? '';
  if (rawCommandDraftKind === 'claim') {
    const rawClaim: string = commandDraftClaim(getString(root, 'commandDraftText') ?? '');
    if (rawClaim.length > 0) {
      commandDraftKind = rawCommandDraftKind;
      commandDraftText = rawClaim;
    }
  } else if (rawCommandDraftKind === 'text') {
    const rawCommandDraftText = getString(root, 'commandDraftText');
    if (rawCommandDraftText !== undefined && rawCommandDraftText.length <= MAX_SIDEBAR_PROMPT_CHARS &&
      sidebarPromptText(rawCommandDraftText) === rawCommandDraftText) {
      commandDraftKind = rawCommandDraftKind;
      commandDraftText = rawCommandDraftText;
      commandDraftContinue = getBoolean(root, 'commandDraftContinue') ?? false;
    }
  }
  // 页签菜单 id 是页面自己算出的"当前活跃页签"；按外部输入净化：缺失 / 空串 / 控制字符 /
  // 超长一律归为空串，原生按钮因此不出现，而不是拿一个可疑值去点原版菜单。
  const rawDockTabMenuId: string = getString(root, 'dockTabMenuId') ?? '';
  const dockTabMenuId: string = menuTargetId(rawDockTabMenuId, MAX_MENU_TARGET_ID_CHARS);
  // generalInline 的内容高度：只接受严格整数且落在 0..上限内；小数 / 负数 / 超界 / 缺失一律归 0。
  const rawContentHeight = getNumber(root, 'contentHeight');
  const contentHeight: number = rawContentHeight !== undefined && Number.isSafeInteger(rawContentHeight) &&
    rawContentHeight >= 0 && rawContentHeight <= MAX_INLINE_CONTENT_HEIGHT ? rawContentHeight : 0;
  const rawInputTriggerRevision: number = getNumber(root, 'revision') ?? -1;
  const inputTriggerRevision: number = Number.isSafeInteger(rawInputTriggerRevision) && rawInputTriggerRevision >= 0 ?
    rawInputTriggerRevision : -1;
  const inputTriggerInsertText: string = getString(root, 'insertText') ?? '';
  const rawInputTriggerInsertStart: number = getNumber(root, 'insertStart') ?? -1;
  const rawInputTriggerInsertEnd: number = getNumber(root, 'insertEnd') ?? -1;
  const inputTriggerInsertStart: number = Number.isSafeInteger(rawInputTriggerInsertStart) &&
    rawInputTriggerInsertStart >= 0 ? rawInputTriggerInsertStart : -1;
  const inputTriggerInsertEnd: number = Number.isSafeInteger(rawInputTriggerInsertEnd) &&
    rawInputTriggerInsertEnd >= inputTriggerInsertStart ? rawInputTriggerInsertEnd : -1;
  // 正文站注册信号：槽名只放行白名单，计数由过滤后的清单现算（页面报的计数不能单独放大信号）。
  const chatBodySlotNames: string[] = [];
  const rawChatBodyNames: Object[] = getArray(root, 'chatBodySlotNames') ?? [];
  const rawChatBodyNameList: string[] = isStringArray(rawChatBodyNames) ? toStringArray(rawChatBodyNames) : [];
  for (let i = 0; i < rawChatBodyNameList.length && chatBodySlotNames.length < MAX_CHAT_BODY_SLOTS; i++) {
    const name: string = rawChatBodyNameList[i];
    const whitelisted: boolean = CHAT_BODY_SLOT_WHITELIST.some((entry: string): boolean => entry === name);
    const duplicate: boolean = chatBodySlotNames.some((entry: string): boolean => entry === name);
    if (whitelisted && !duplicate) {
      chatBodySlotNames.push(name);
    }
  }
  const chatBodySlotCount: number = chatBodySlotNames.length;
  // 多 kind 选座节点（wave4）：kind / 槽名双白名单过滤，节点 id 原样透传；畸形条目丢弃。
  const seatNodes: DesktopNativePluginSeatNode[] = [];
  const rawSeatNodes: Object[] = getArray(root, 'seatNodes') ?? [];
  for (let i = 0; i < rawSeatNodes.length && seatNodes.length < MAX_SEAT_NODES; i++) {
    const row: Object = rawSeatNodes[i];
    const kind: string = getString(row, 'kind') ?? '';
    const seatSlot: string = getString(row, 'slot') ?? '';
    const kindOk: boolean = SEAT_KINDS.some((entry: string): boolean => entry === kind);
    const slotOk: boolean = SEAT_SLOT_WHITELIST.some((entry: string): boolean => entry === seatSlot);
    if (!kindOk || !slotOk) { continue; }
    seatNodes.push({ kind: kind, nodeKey: getString(row, 'nodeKey') ?? '', slot: seatSlot });
  }
  const seatSlotNames: DesktopNativePluginSeatSlot[] = [];
  const rawSeatSlots: Object[] = getArray(root, 'seatSlotNames') ?? [];
  for (let i = 0; i < rawSeatSlots.length && seatSlotNames.length < MAX_CHAT_BODY_SLOTS; i++) {
    const row: Object = rawSeatSlots[i];
    const kind: string = getString(row, 'kind') ?? '';
    const name: string = getString(row, 'name') ?? '';
    const kindOk: boolean = SEAT_KINDS.some((entry: string): boolean => entry === kind);
    const nameOk: boolean = SEAT_SLOT_WHITELIST.some((entry: string): boolean => entry === name);
    if (!kindOk || !nameOk) { continue; }
    const duplicate: boolean = seatSlotNames.some((entry: DesktopNativePluginSeatSlot): boolean =>
      entry.kind === kind && entry.name === name);
    if (!duplicate) { seatSlotNames.push({ kind: kind, name: name }); }
  }
  const rows: Object[] = getArray(root, 'sections') ?? [];
  const sections: DesktopNativePluginSection[] = [];
  for (let i = 0; i < rows.length && sections.length < MAX_SECTIONS; i++) {
    const id: string = getString(rows[i], 'id') ?? '';
    if (id.length === 0) {
      continue;
    }
    if (sections.some((row: DesktopNativePluginSection): boolean => row.id === id)) {
      continue;
    }
    const section: DesktopNativePluginSection = { id: id, label: getString(rows[i], 'label') ?? '' };
    sections.push(section);
  }
  const menuRows: Object[] = getArray(root, 'menuItems') ?? [];
  const menuItems: DesktopNativePluginMenuItem[] = [];
  for (let i = 0; i < menuRows.length && menuItems.length < MAX_MENU_ITEMS; i++) {
    const id: string = getString(menuRows[i], 'id') ?? '';
    if (id.length === 0) {
      continue;
    }
    if (menuItems.some((item: DesktopNativePluginMenuItem): boolean => item.id === id)) {
      continue;
    }
    let parentId: string = getString(menuRows[i], 'parentId') ?? '';
    if (parentId.length > 256) {
      parentId = parentId.substring(0, 256);
    }
    const item: DesktopNativePluginMenuItem = {
      id: id,
      parentId: parentId,
      label: safeDesktopNativePluginLabel(getString(menuRows[i], 'label') ?? '', ''),
      commandId: safeDesktopNativePluginLabel(getString(menuRows[i], 'commandId') ?? '', ''),
      shortcutLabel: safeDesktopNativePluginLabel(getString(menuRows[i], 'shortcutLabel') ?? '', ''),
      detail: safeDesktopNativePluginLabel(getString(menuRows[i], 'detail') ?? '', ''),
      disabled: getBoolean(menuRows[i], 'disabled') ?? false,
      checked: getBoolean(menuRows[i], 'checked') ?? false,
      danger: getBoolean(menuRows[i], 'danger') ?? false,
      separatorBefore: getBoolean(menuRows[i], 'separatorBefore') ?? false,
      hasChildren: getBoolean(menuRows[i], 'hasChildren') ?? false,
      iconKey: safeDesktopNativePluginLabel(getString(menuRows[i], 'iconKey') ?? '', '')
    };
    menuItems.push(item);
  }
  return { ready: ready, sections: sections, selected: selected, closeRequested: closeRequested,
    menuOpen: menuOpen, menuItems: menuItems, overlayVisible: overlayVisible,
    overlayInteractive: overlayInteractive, overlayActionRegions: parseToastActionRegions(root), error: error,
    attachmentRequested: attachmentRequested, commandDraftKind: commandDraftKind,
    commandDraftText: commandDraftText, commandDraftContinue: commandDraftContinue,
    sessionId: sessionId, sidebarAction: sidebarAction, sidebarPrompt: sidebarPrompt,
    dockTabMenuId: dockTabMenuId, contentHeight: contentHeight,
    inputTriggerRevision: inputTriggerRevision, inputTriggerInsertText: inputTriggerInsertText,
    inputTriggerInsertStart: inputTriggerInsertStart, inputTriggerInsertEnd: inputTriggerInsertEnd,
    inputOverlayRegions: parseInputOverlayRegions(root),
    inputOverlayRightWidth: parseInputOverlaySideSize(root, 'right', 'width'),
    inputOverlayRightHeight: parseInputOverlaySideSize(root, 'right', 'height'),
    inputOverlayLeftWidth: parseInputOverlaySideSize(root, 'left', 'width'),
    inputOverlayLeftHeight: parseInputOverlaySideSize(root, 'left', 'height'),
    chatBodySlotCount: chatBodySlotCount,
    chatBodySlotNames: chatBodySlotNames,
    seatNodes: seatNodes,
    seatSlotNames: seatSlotNames };
}

@Component
export struct DesktopNativePluginSurface {
  /** 宿主启动链接（**已认证**，由 DesktopWorkspace 经设置面板传入）。 */
  @Prop @Watch('launchChanged') launchUrl: string = '';
  /** 宿主形态：`settings`（设置分区）或 `right-dock`（右侧坞）。 */
  @Prop @Watch('modeChanged') mode: string = DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS;
  /** Only the explicit original-plugin settings surface opts into the regular WebUI storage profile. */
  @Prop shareOriginalWebStorage: boolean = false;
  /**
   * 设置模式：直达的原版分区 id（第三方 `settings.section`）。
   *
   * 空串 = 由页面自己选第一条。只在 `mode=settings`、该 id 已出现在页面目录里时生效；
   * 页面还没报目录时先记着，等目录到达那一拍再下发，不抢在页面注册之前。
   */
  @Prop @Watch('presetSectionChanged') presetSection: string = '';
  /**
   * 设置模式：页面给出的原版分区目录（`{id,label}`）。
   *
   * 宿主持久化后镜像进设置导航；只有外部模块贡献的分区才会出现在这里
   * （页面的 `readCatalog` 已按 `isExternalWebModule` 过滤）。
   */
  onSections: (sections: DesktopNativePluginSection[]) => void =
    (_sections: DesktopNativePluginSection[]): void => {};
  /** 右侧坞形态归属的原生会话；由宿主按**当前**会话传入，切会话即重载，不沿用旧值。 */
  @Prop @Watch('sessionChanged') sessionId: string = '';
  /**
   * 工作台上下文菜单目标（仅 `native-menu` / `shell-overlay` 注入）。
   * 形如 `{"kind":"session","value":{...}}`，由宿主在点击那一刻锁定；每次变化重载文档。
   */
  @Prop @Watch('menuTargetChanged') menuTarget: string = '';
  /**
   * 命令菜单的输入区引导位（仅 command-menu）：document start 以 boolean 写成
   * `globalThis.__DSHM_NATIVE_PLUGIN_COMMAND_LEADING__`，页面据此决定输入区是否由原生承接。
   * 其余宿主形态不写这个全局；默认 true。
   */
  @Prop @Watch('commandLeadingChanged') commandLeading: boolean = true;
  /** Native composer state supplied only by the per-session input-trigger projection. */
  @Prop @Watch('inputTriggerChanged') inputTriggerDraft: string = '';
  @Prop @Watch('inputTriggerChanged') inputTriggerCaret: number = -1;
  @Prop @Watch('inputTriggerChanged') inputTriggerRevision: number = -1;
  @Prop @Watch('inputTriggerChanged') inputTriggerPick: string = '';
  @Prop @Watch('inputOverlayAnchorChanged') inputOverlayAnchor: string = '';
  /**
   * 右侧输入槽（`conversation.input.right`）的预留区矩形，与 `inputOverlayAnchor` 同构。
   * 空串 = 原生没有预留位：页面据此把右槽内容收回（推 `null`），内容不落在工具栏外。
   */
  @Prop @Watch('inputOverlayRightAnchorChanged') inputOverlayRightAnchor: string = '';
  /**
   * 左侧输入槽（`conversation.input.left`）的预留区矩形，与右槽同构。
   * 空串 = 原生没有预留位：页面据此把左槽内容收回（推 `null`）。
   */
  @Prop @Watch('inputOverlayLeftAnchorChanged') inputOverlayLeftAnchor: string = '';
  @Prop @Watch('inputOverlayStateChanged') inputOverlayState: string = '';
  @Prop @Watch('inputOverlayDismissRequestChanged') inputOverlayDismissRequest: string = '';
  /**
   * 第三方菜单独占（仅 native-menu）：document start 以 boolean 写成
   * `globalThis.__DSHM_NATIVE_PLUGIN_THIRD_PARTY_MENU__`，仅当本形态且本开关为 true 时为 true，
   * 其余形态 / 取值恒为 false。置真时页面报告的 `menu-empty` 不再自动退回 `shell-overlay`，
   * 保持原生菜单旧模式，空表按既有"已就绪但无行"的本地表现承接；真实的
   * `menu-custom-content` 仍照旧回退。其它模式完全忽略本开关。
   */
  @Prop @Watch('thirdPartyMenuOnlyChanged') thirdPartyMenuOnly: boolean = false;
  /** 页面请求关闭（closeRequested）时调用；由宿主决定退回哪个分区。 */
  onClose: () => void = (): void => {};
  /** 原生菜单里的兜底控件：请求宿主退回 `shell-overlay`（原版 React 菜单）。 */
  onShowOriginalMenu: () => void = (): void => {};
  /**
   * 命令菜单里的原版 `/file` 已调用原版文件选择器绑定（此时原生系统选择器尚未打开）：
   * 宿主据此关闭临时浮层并走**既有原生附件管线**。
   * 参数是本组件注入并已校验一致的精确会话 id；不携带任何文件数据。
   */
  onPickOriginalAttachment: (sessionId: string) => void = (_sessionId: string): void => {};
  /**
   * 命令菜单里原版要求把草稿写回输入端（仅 command-menu 调用）：
   * `kind` 是页面给出的精确 claim 名，`text` 是已净化、按原始长度 ≤4096 的原版纯文本
   * （空串 = 删除选区），`keepOpen` 表示原版是否要求保留菜单 / 输入继续。
   * `sessionId` 已与注入值逐字校验一致；与 `/file` 一样在挂载周期内只消费一次，不重放。
   */
  onOriginalCommandDraft: (sessionId: string, kind: string, text: string, keepOpen: boolean) => void =
    (_sessionId: string, _kind: string, _text: string, _keepOpen: boolean): void => {};
  onInputTriggerRows: (sessionId: string, revision: number, rows: DesktopNativePluginMenuItem[]) => void =
    (_sessionId: string, _revision: number, _rows: DesktopNativePluginMenuItem[]): void => {};
  onInputTriggerInsert: (sessionId: string, revision: number, start: number, end: number, text: string) => void =
    (_sessionId: string, _revision: number, _start: number, _end: number, _text: string): void => {};
  onInputOverlayCapture: () => string = (): string => '';
  onInputOverlayInsert: (snapshot: string, text: string) => boolean = (_snapshot: string, _text: string): boolean => false;
  /**
   * 页面报告的右侧输入槽内容宽度（0 = 无内容）。父级据此在原生输入工具栏里预留 / 收回空间；
   * 只在值真的变化时上报，避免每拍读数都触发一次原生布局。
   */
  onInputOverlayRightSize: (width: number) => void = (_width: number): void => {};
  /** 页面报告的左侧输入槽内容宽度（0 = 无内容），与右槽同一口径。 */
  onInputOverlayLeftSize: (width: number) => void = (_width: number): void => {};
  /** 右侧插件控件的一次性动作令牌；空串 = 拒绝（父级守卫不满足时不得提交）。 */
  onInputRightCapture: () => string = (): string => '';
  /** 消费令牌并走宿主既有冻结发送链；返回 false 表示未发送（页面不得重试同一次动作）。 */
  onInputRightSubmit: (snapshot: string, text: string) => boolean =
    (_snapshot: string, _text: string): boolean => false;
  /**
   * 侧栏 / 右侧「更多」里的精确动作（仅 sidebar-more / right-guide-more 调用）：
   * `browse-plugins` 的 prompt 恒为空串；`create-plugin` 附带原版本地化纯文本草稿（≤4096）。
   * sessionId 是页面上报且已与注入值逐字校验一致的会话；sidebar-more 可为空串，
   * right-guide-more 恒为非空精确会话。不携带任何其它页面数据。
   */
  onSidebarAction: (action: string, prompt: string, sessionId: string) => void =
    (_action: string, _prompt: string, _sessionId: string): void => {};
  @Prop compact: boolean = false;
  /**
   * 主区承载 **cordis 插件自定义客户端页**时的定向键（仅 `main-panel` 形态读）。
   *
   * 非空 ⇒ 页面只认这个插件客户端半包（模块 id `dyn/<pluginId>`）注册的 main 面板；
   * 该半包还没载入时页面报 `cordis-panel-pending`，本组件保持加载态并续期，
   * 等槽位订阅把它自己救回来。绝不退成"目录第一条"——那是别的插件的面板。
   */
  @Prop @Watch('cordisChanged') cordisPlugin: string = '';
  /**
   * 插件配置面（`plugin-config`）的目标包名。空串 = 没有目标：页面直接报
   * `plugin-config-bundle-missing`，绝不退到"某个包"的配置。变化即重载一次。
   */
  @Prop @Watch('pluginConfigChanged') pluginConfigBundle: string = '';
  /**
   * 插件清单变化代号（宿主在 `onPluginManagerChanged` 时自增）。
   *
   * 原版页面的模块与槽位注册在文档加载时就固定了：插件被停用 / 启用 / 升级后，已挂载的
   * 原版面不会自己换，会继续显示旧 DOM。这里在代号变化后**防抖重载一次**，让停用真正生效、
   * 启用真正回来。只在页面已就绪时重载，装机过程里的连续事件不会把面刷成白屏。
   */
  @Prop @Watch('pluginEpochChanged') pluginEpoch: number = 0;
  /**
   * 行内投影卡的悬停回执：指针进了 / 离开了这张卡。宿主据此把目标行留一小段宽容期，
   * 否则指针从行挪到卡上会先丢行悬停、卡当场自己消失（点不到卡里的插件控件）。
   * 其它模式不回调。
   */
  onRowProjectionHover: (hovered: boolean) => void = (_hovered: boolean): void => {};
  /**
   * file-actions 的原生行内模式：不画原生独立菜单浮层与加载 / 失败卡，整层透明且不参与命中，
   * 只保留原版 Web 的 Toast / Modal 及其既有命中区域 / 生命周期。其它模式完全忽略本开关。
   */
  @Prop actionMenuInline: boolean = false;
  /**
   * 行内模式的父级一次性动作：必须与页面当前 rows 里的**可用叶子** id 精确匹配，
   * 再经由同一 `choose` 回传页面；同一文档世代只消费一次。
   */
  @Prop @Watch('inlineMenuActionChanged') inlineMenuAction: string = '';
  /** 行内模式：原版行模型的交接（尚未选择时，含清空）。 */
  onInlineMenuRows: (rows: DesktopNativePluginMenuItem[]) => void =
    (_rows: DesktopNativePluginMenuItem[]): void => {};
  /** 行内模式失败（陈旧 id / 选择被拒 / 抛错 / `file-action:*`）：调用后即关闭。 */
  onInlineMenuFailure: (message: string) => void = (_message: string): void => {};
  onInlineMenuLegacy: () => void = (): void => {};
  /**
   * 通用设置原位内嵌（仅 general-extensions）：不画原生选择器 / 空态 / 加载态，透明底，
   * 高度跟随原版通用内容的自然高度；空 / 未就绪高度 0。其它模式完全忽略本开关。
   */
  @Prop @Watch('generalInlineChanged') generalInline: boolean = false;
  @Prop nativeShortcutRows: DesktopShortcutRow[] = [];

  @State private surfaceState: string = STATE_UNAVAILABLE;
  @State private sections: DesktopNativePluginSection[] = [];
  /** 已经下发过的 `presetSection`：同一拍只发一次，文档重载时清空。 */
  private presetSectionSent: string = '';
  @State private selected: string = '';
  /**
   * 右侧坞页面报告的**当前活跃 Web 页签** id；只在受验证的同源快照里同步，
   * 重启 / 失败即清空，保证按钮显示的就是最近一次可信快照里的那一个页签。
   */
  @State private dockTabMenuId: string = '';
  /** 页面是否已经给出**可用**快照（ready=true）。未就绪时不显示"没有分区"的结论。 */
  @State private catalogReady: boolean = false;
  /** 主区 cordis 定向：目标插件的客户端半包还没注册面板（页面自会重扫，等到即可）。 */
  @State private cordisPending: boolean = false;
  /**
   * 会话视图正文是否真的可用：快照 ready=true **且**归属精确注入的会话。
   * Web 的透明度 / 可访问性 / 命中测试 / 键盘焦点都以它为准——伴生侧禁用后页面会露出
   * 原版普通聊天，此时不能再让它可见、可点或可聚焦。
   */
  @State private bodyReady: boolean = false;
  /** 助手消息操作页的可显示原生空态（页面报告 `assistant-actions-empty`）。 */
  @State private assistantEmpty: boolean = false;
  /** 助手消息操作已过期 / 目标失配：失败卡必须同时给出重试与关闭。 */
  @State private assistantStale: boolean = false;
  /** 会话级选项浮层的可显示原生空态（页面针对精确会话报告 `hero-options-empty` / `sidebar-session-details-empty`）。 */
  @State private optionsEmpty: boolean = false;
  /** 通用扩展页的原生空态（页面 ready 且报告 `general-extensions-empty`）。 */
  @State private generalExtensionsEmpty: boolean = false;
  /** 插件配置面：目标包详情已在屏但没有配置区块（可显示结论，不是失败）。 */
  @State private pluginConfigEmpty: boolean = false;
  /**
   * generalInline 的原版通用内容自然高度（vp，严格整数）。0 = 未就绪 / 空态 / 无测量标记：
   * 外层与 ArkWeb 都收成 0，只有探测期给 1vp 让 controller 保持存活。
   */
  @State private generalInlineHeight: number = 0;
  /**
   * 行内投影卡的自然高度（vp，严格整数）。0 = 未就绪 / 无内容：宿主只保留一块不可见的
   * 测量条，不占位；页面给出实测高度后才按真实高度撑开投影卡。
   */
  @State private rowProjectionHeight: number = 0;
  /** 行内投影最近一次的页面结论（只用于"结论变化才打一行日志"）。 */
  private rowProjectionLastError: string = '';
  /**
   * 侧栏页脚投影的自然高度（vp，严格整数）。0 = 未就绪 / 槽位没有第三方内容：
   * 宿主收成探测条（透明、不接命中），有内容后按实测高度撑开。
   */
  @State private sidebarFooterHeight: number = 0;
  private sidebarFooterLastError: string = '';
  /** 页脚高度变化回调：宿主据此在账号行之上让位（0 表示不需要让位）。 */
  onFooterHeight: (height: number) => void = (height: number): void => {};
  /** assistant-render 正文槽注册计数（0 = 无注册）；只在快照结果变化时上提一次。 */
  @State private chatBodySlotCount: number = 0;
  private chatBodySlotNames: string[] = [];
  /** 多 kind 选座节点清单（wave4）：随快照现读，会话不符时清空；条目带 kind / 节点 id / 族槽名。 */
  @State private seatNodes: DesktopNativePluginSeatNode[] = [];
  /** 多 kind 族槽注册清单（wave4）：随快照现读，会话不符时清空。 */
  private seatSlotNames: DesktopNativePluginSeatSlot[] = [];
  /** 正文槽注册清单变化回调：count 为白名单内有注册的槽数，names 为对应槽名；0 / 空 = 无注册。 */
  onChatBodySlots: (count: number, names: string[]) => void =
    (_count: number, _names: string[]): void => {};
  /**
   * 页脚投影的目标宽度（vp）：宿主页是按宽档布局的（窄档侧栏会退成抽屉、页脚块被移出屏），
   * 所以 Web 视口保持整窗宽，再由页面把这个宽度钉到页脚块上，命中区也只留这一条。
   */
  @Prop sidebarFooterWidth: number = 0;
  /** 本次浮层锁定的助手消息（文档开始注入与快照比对都用这一份）。 */
  private assistantTargetId: string = '';
  private assistantTargetJson: string = '';
  private fileTargetPath: string = '';
  private fileTargetJson: string = '';
  private fileActionJson: string = '';
  /** action-card 的已校验单卡 id；其它模式恒为空串。 */
  private actionCardId: string = '';
  /** 选择被页面拒绝时的提示；加载失败另有整块失败卡。 */
  @State private notice: string = '';
  /** 原版菜单模型（native-menu 形态）：是否打开、扁平行、浮层可见 / 可交互。 */
  @State private menuOpen: boolean = false;
  @State private menuItems: DesktopNativePluginMenuItem[] = [];
  @State private overlayVisible: boolean = false;
  @State private overlayInteractive: boolean = false;
  @State private overlayActionRegions: DesktopNativeToastActionRegion[] = [];
  @State private inputOverlayRegions: DesktopNativeOverlayRect[] = [];
  /** 原生菜单当前浏览的父级路径（空 = 顶层）；子菜单按 parentId 取。 */
  @State private menuPath: string[] = [];
  /** 原生菜单的焦点 / 悬停行，用于高亮与键盘导航。 */
  @State private menuFocus: string = '';
  @State private menuHover: string = '';
  /** 页面给出 `menu-empty` 时只自动退回原版菜单一次，避免重启循环。 */
  private originalFallbackOnce: boolean = false;
  private shellUrl: string = 'about:blank';
  /**
   * 最近一次把 `shellUrl` 置为 `about:blank` 的成因（诊断用；空串 = 正常导航）。
   * `onPageBegin` 对 `about:blank` 只做早退、不改状态：没有这个成因，日志里
   * 「页面空注册」与「宿主拒绝加载」会混成同一段静默，冷启排障只能靠猜。
   */
  private blankReason: string = '';
  /** 空注册诊断：同一份文档只在首次 `ready` 且零分区时打一行。 */
  private emptyRegistrationLogged: boolean = false;
  private controllerAttached: boolean = false;

  private readonly controller: webview.WebviewController = new webview.WebviewController();
  private readonly inputOverlayBridge: DesktopNativePluginInputOverlayBridge =
    new DesktopNativePluginInputOverlayBridge();
  /** 本 Web 的下载委托：Scoped 安装后留引用，避免被回收。 */
  private downloadDelegate: webview.WebDownloadDelegate | undefined = undefined;
  private alive: boolean = false;
  private hostVisible: boolean = true;
  /** 整轮重启（换宿主 / 换地址 / 重试）的世代号。 */
  private revision: number = 0;
  /** 每份主文档的世代号：旧文档的异步读数在此作废。 */
  private documentEpoch: number = 0;
  private origin: string = '';
  private readyDoc: boolean = false;
  private busy: boolean = false;
  private timer: number = -1;
  private closedOnce: boolean = false;
  /** 原版 `/file` 交接在本组件挂载周期内只允许一次（含重启文档）。 */
  private attachmentRequestConsumed: boolean = false;
  /** 侧栏「更多」动作在本组件挂载周期内只允许一次（含重启文档）。 */
  private sidebarActionConsumed: boolean = false;
  /** 命令菜单草稿写回在本组件挂载周期内只允许一次（含重启文档）。 */
  private commandDraftConsumed: boolean = false;
  private inputTriggerTrackRevision: number = -1;
  private inputTriggerUpdateBusy: boolean = false;
  private inputTriggerPickSent: string = '';
  private inputTriggerPickRevision: number = -1;
  private inputTriggerInsertConsumed: number = -1;
  private inputTriggerLastError: string = '';
  private inputOverlayCaptureToken: string = '';
  private inputOverlayCaptureRevision: number = -1;
  private inputOverlayCaptureEpoch: number = -1;
  private inputOverlayCaptureStateGeneration: number = -1;
  /** 右侧输入槽动作令牌与签发时状态：与覆盖层捕获同构，一次性、签发状态下才可提交。 */
  private inputOverlayRightCaptureToken: string = '';
  private inputOverlayRightCaptureRevision: number = -1;
  private inputOverlayRightCaptureEpoch: number = -1;
  private inputOverlayRightCaptureStateGeneration: number = -1;
  /** 最近一次上报给父级的右槽宽度（只报变化值）。 */
  private inputOverlayRightWidth: number = 0;
  /** 最近一次上报给父级的左槽宽度（只报变化值）。 */
  private inputOverlayLeftWidth: number = 0;
  private inputOverlayDismissHandledSerial: number = 0;
  private inputOverlayStateGeneration: number = 0;
  private inputOverlayStateAppliedGeneration: number = -1;
  private inputOverlayStateAppliedEpoch: number = -1;
  private inputOverlayStateRetryDeadline: number = 0;
  private inputOverlayStateSending: boolean = false;
  private inputOverlayRecoveryScope: string = '';
  private inputOverlayRecoveryUsed: boolean = false;
  private inputOverlayReadyOnce: boolean = false;
  private inputOverlayRecoveryPending: boolean = false;
  private inputOverlayRecoveryTimer: number = -1;
  private inputOverlayTimeoutWhileHidden: boolean = false;
  /** file-actions 行内模式：同一文档世代只应用一次父级动作。 */
  private inlineMenuActionConsumed: boolean = false;
  private inlineMenuLegacyConsumed: boolean = false;
  /** 最近一次交接给父级的原版行（仅用于变化比较）。 */
  private inlineMenuRowsEmitted: DesktopNativePluginMenuItem[] = [];
  private bridgeDeadline: number = 0;
  private pluginReloadTimer: number = -1;

  aboutToAppear(): void {
    this.alive = true;
    this.inputOverlayBridge.bind((): string => this.captureInputOverlayFromProxy(),
      (snapshot: string, text: string): boolean => this.insertInputOverlayTextFromProxy(snapshot, text),
      (): string => this.captureInputRightActionFromProxy(),
      (snapshot: string, text: string): boolean => this.submitInputRightActionFromProxy(snapshot, text));
    // 挂载周期 = 一次交接额度；文档重启（模式 / 会话变化）不重置。
    this.attachmentRequestConsumed = false;
    this.sidebarActionConsumed = false;
    this.commandDraftConsumed = false;
    this.restart();
  }

  aboutToDisappear(): void {
    this.alive = false;
    this.controllerAttached = false;
    this.downloadDelegate = undefined;
    this.cancelInputOverlayRecovery(true);
    this.stop();
    if (this.pluginReloadTimer !== -1) {
      clearTimeout(this.pluginReloadTimer);
      this.pluginReloadTimer = -1;
    }
    // 双世代同时作废：此刻可能还有一次 runJavaScript 在飞。
    this.documentEpoch++;
    this.revision++;
    this.busy = false;
  }

  private launchChanged(): void {
    this.restart();
  }

  private modeChanged(): void {
    this.restart();
  }

  private sessionChanged(): void {
    this.restart();
  }

  /** 换 cordis 目标插件 = 换一页：整轮作废重载，别拿上一个插件的面板继续显示。 */
  private cordisChanged(): void {
    this.restart();
  }

  /** 目标包变了：配置面必须换一个包重新进详情，直接重载一次最稳。 */
  private pluginConfigChanged(): void {
    this.restart();
  }

  /** 插件清单变了：就绪后防抖重载一次，停用 / 启用 / 升级才会在原版面里真正生效。 */
  private pluginEpochChanged(): void {
    hilog.info(0x0D5A, 'DshPluginEpoch', 'watch epoch=%{public}d ready=%{public}s alive=%{public}s',
      this.pluginEpoch, String(this.readyDoc), String(this.alive));
    if (!this.alive || !this.readyDoc) { return; }
    if (this.pluginReloadTimer !== -1) { clearTimeout(this.pluginReloadTimer); }
    this.pluginReloadTimer = setTimeout((): void => {
      this.pluginReloadTimer = -1;
      if (!this.alive || !this.readyDoc) { return; }
      hilog.info(0x0D5A, 'DshPluginEpoch', 'reload mode=%{public}s epoch=%{public}d', this.mode, this.pluginEpoch);
      this.restart();
    }, PLUGIN_RELOAD_DEBOUNCE_MS);
  }

  private menuTargetChanged(): void {
    this.restart();
  }

  private commandLeadingChanged(): void {
    this.restart();
  }

  private inputTriggerChanged(): void {
    this.inputTriggerTrackRevision = -1;
    this.inputTriggerLastError = '';
    if (this.alive && this.readyDoc && this.inputTriggerMode()) { this.sendInputTriggerUpdate(); }
  }

  private proxyInputOverlayCallerAllowed(): boolean {
    const currentUrl: string = this.controller.getUrl();
    if (!this.alive || !this.controllerAttached || !this.readyDoc || !this.inputOverlayMode() ||
      !this.bodyReady || !this.acceptDocument(currentUrl)) { return false; }
    try {
      const caller: string = this.controller.getLastJavascriptProxyCallingFrameUrl();
      if (caller.length === 0 || caller !== currentUrl || url.URL.parseURL(caller).origin !== this.origin) { return false; }
      return true;
    } catch (_) {
      return false;
    }
  }

  private captureInputOverlayFromProxy(): string {
    if (!this.proxyInputOverlayCallerAllowed()) { return ''; }
    const token: string = this.onInputOverlayCapture();
    if (token.length === 0 || token.length > 8192) { return ''; }
    this.inputOverlayCaptureToken = token;
    this.inputOverlayCaptureRevision = this.revision;
    this.inputOverlayCaptureEpoch = this.documentEpoch;
    this.inputOverlayCaptureStateGeneration = this.inputOverlayStateGeneration;
    return token;
  }

  private insertInputOverlayTextFromProxy(snapshot: string, text: string): boolean {
    if (snapshot.length === 0 || snapshot !== this.inputOverlayCaptureToken || text.length > 4096 ||
      this.inputOverlayCaptureRevision !== this.revision || this.inputOverlayCaptureEpoch !== this.documentEpoch ||
      this.inputOverlayCaptureStateGeneration !== this.inputOverlayStateGeneration ||
      !this.proxyInputOverlayCallerAllowed()) {
      this.inputOverlayCaptureToken = '';
      return false;
    }
    this.inputOverlayCaptureToken = '';
    return this.onInputOverlayInsert(snapshot, text);
  }

  private captureInputRightActionFromProxy(): string {
    if (!this.proxyInputOverlayCallerAllowed()) { return ''; }
    const token: string = this.onInputRightCapture();
    if (token.length === 0 || token.length > 8192) { return ''; }
    this.inputOverlayRightCaptureToken = token;
    this.inputOverlayRightCaptureRevision = this.revision;
    this.inputOverlayRightCaptureEpoch = this.documentEpoch;
    this.inputOverlayRightCaptureStateGeneration = this.inputOverlayStateGeneration;
    return token;
  }

  private submitInputRightActionFromProxy(snapshot: string, text: string): boolean {
    if (snapshot.length === 0 || snapshot !== this.inputOverlayRightCaptureToken || text.length > 4096 ||
      this.inputOverlayRightCaptureRevision !== this.revision || this.inputOverlayRightCaptureEpoch !== this.documentEpoch ||
      this.inputOverlayRightCaptureStateGeneration !== this.inputOverlayStateGeneration ||
      !this.proxyInputOverlayCallerAllowed()) {
      this.inputOverlayRightCaptureToken = '';
      return false;
    }
    // 一次性：先作废再回调，回调失败也不会留下可重放的令牌。
    this.inputOverlayRightCaptureToken = '';
    return this.onInputRightSubmit(snapshot, text);
  }

  /** 只把变化过的右槽宽度交给父级；0 = 父级收回原生预留位。 */
  private publishInputOverlayRightWidth(width: number): void {
    if (width === this.inputOverlayRightWidth) { return; }
    this.inputOverlayRightWidth = width;
    this.onInputOverlayRightSize(width);
  }

  /** 只把变化过的左槽宽度交给父级；0 = 父级收回原生预留位。 */
  private publishInputOverlayLeftWidth(width: number): void {
    if (width === this.inputOverlayLeftWidth) { return; }
    this.inputOverlayLeftWidth = width;
    this.onInputOverlayLeftSize(width);
  }

  private inputOverlayAnchorChanged(): void {
    if (!this.alive || !this.readyDoc || !this.inputOverlayMode() || this.inputOverlayAnchor.length === 0) { return; }
    const run: number = this.revision;
    const epoch: number = this.documentEpoch;
    const script: string = `(function(){try{if(window!==window.top||window.location.origin!==${JSON.stringify(this.origin)})return false;` +
      `var api=globalThis.__DSHM_NATIVE_PLUGIN_SURFACE__;return !!api&&api.mode==="input-overlay"&&` +
      `typeof api.setAnchor==="function"&&api.setAnchor(${this.inputOverlayAnchor})}catch(err){return false}})()`;
    this.controller.runJavaScript(script).then((_result: string): void => {
      if (!this.current(run, epoch)) { return; }
    }).catch((): void => {});
  }

  /**
   * 侧槽预留区（右 / 左共用）：守卫与输入卡锚点完全一致（顶层文档 + 同源 + 精确 URL +
   * 本形态 + 本会话），只把矩形推给页面。空串 / 坏 JSON 推 `null`：页面据此收回该槽内容，
   * 原生工具栏同时撤掉预留位，外观回到没有该插槽时的样子。
   * @param anchorJson - 父级算出的设备像素矩形（空串 = 不预留）。
   * @param method - 页面侧桥方法名（`setInputRightAnchor` / `setInputLeftAnchor`）。
   */
  private pushInputOverlaySideAnchor(anchorJson: string, method: string): void {
    if (!this.alive || !this.readyDoc || !this.inputOverlayMode()) { return; }
    let documentUrl: string = '';
    try { documentUrl = this.controller.getUrl(); } catch (_) { return; }
    if (!this.acceptDocument(documentUrl)) { return; }
    const rect: Object | undefined = parseJson(anchorJson);
    const x: number = getNumber(rect, 'x') ?? Number.NaN;
    const y: number = getNumber(rect, 'y') ?? Number.NaN;
    const width: number = getNumber(rect, 'width') ?? 0;
    const height: number = getNumber(rect, 'height') ?? 0;
    const valid: boolean = anchorJson.length <= 8192 && Number.isFinite(x) && Number.isFinite(y) &&
      Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0 &&
      Math.abs(x) <= 16384 && Math.abs(y) <= 16384;
    const payload: string = valid ? anchorJson : 'null';
    const run: number = this.revision;
    const epoch: number = this.documentEpoch;
    const script: string = `(function(){try{if(window!==window.top||window.location.origin!==${JSON.stringify(this.origin)}||` +
      `window.location.href!==${JSON.stringify(documentUrl)})return false;` +
      `var api=globalThis.__DSHM_NATIVE_PLUGIN_SURFACE__;return !!api&&api.mode==="input-overlay"&&` +
      `api.sessionId===${JSON.stringify(this.sessionId)}&&` +
      `typeof api.${method}==="function"&&api.${method}(${payload})}catch(err){return false}})()`;
    this.controller.runJavaScript(script).then((_result: string): void => {
      if (!this.current(run, epoch)) { return; }
    }).catch((): void => {});
  }

  /** 右槽预留区（`conversation.input.right`）。 */
  private inputOverlayRightAnchorChanged(): void {
    this.pushInputOverlaySideAnchor(this.inputOverlayRightAnchor, 'setInputRightAnchor');
  }

  /** 左槽预留区（`conversation.input.left`）。 */
  private inputOverlayLeftAnchorChanged(): void {
    this.pushInputOverlaySideAnchor(this.inputOverlayLeftAnchor, 'setInputLeftAnchor');
  }

  private inputOverlayStateChanged(): void {
    if (!this.inputOverlayMode() || this.inputOverlayState.length === 0) { return; }
    this.inputOverlayStateGeneration++;
    this.inputOverlayStateRetryDeadline = this.readyDoc ? Date.now() + this.navigationTimeout() : 0;
    this.inputOverlayCaptureToken = '';
    this.inputOverlayRightCaptureToken = '';
    this.sendInputOverlayStateIfNeeded();
  }

  private sendInputOverlayStateIfNeeded(): void {
    if (!this.alive || !this.controllerAttached || !this.readyDoc || !this.inputOverlayMode() ||
      this.inputOverlayState.length === 0 || this.inputOverlayStateSending ||
      (this.inputOverlayStateRetryDeadline > 0 && Date.now() >= this.inputOverlayStateRetryDeadline &&
        (this.inputOverlayStateAppliedGeneration !== this.inputOverlayStateGeneration ||
          this.inputOverlayStateAppliedEpoch !== this.documentEpoch)) ||
      (this.inputOverlayStateAppliedGeneration === this.inputOverlayStateGeneration &&
        this.inputOverlayStateAppliedEpoch === this.documentEpoch)) { return; }
    const state: Object | undefined = parseJson(this.inputOverlayState);
    if (getString(state, 'sessionId') !== this.sessionId || this.sessionId.length === 0) { return; }
    let documentUrl: string = '';
    try { documentUrl = this.controller.getUrl(); } catch (_) { return; }
    if (!this.acceptDocument(documentUrl)) { return; }
    const run: number = this.revision;
    const epoch: number = this.documentEpoch;
    const generation: number = this.inputOverlayStateGeneration;
    const exactUrl: string = JSON.stringify(documentUrl);
    this.inputOverlayStateSending = true;
    const script: string = `(function(){try{if(window!==window.top||window.location.origin!==${JSON.stringify(this.origin)}||` +
      `window.location.href!==${exactUrl})return false;` +
      `var api=globalThis.__DSHM_NATIVE_PLUGIN_SURFACE__;return !!api&&api.mode==="input-overlay"&&` +
      `api.sessionId===${JSON.stringify(this.sessionId)}&&` +
      `typeof api.setInputState==="function"&&api.setInputState(${this.inputOverlayState})}catch(err){return false}})()`;
    this.controller.runJavaScript(script).then((_result: string): void => {
      this.inputOverlayStateSending = false;
      if (!this.current(run, epoch)) { return; }
      if (generation === this.inputOverlayStateGeneration && _result === 'true') {
        this.inputOverlayStateAppliedGeneration = generation;
        this.inputOverlayStateAppliedEpoch = epoch;
      }
    }).catch((): void => {
      this.inputOverlayStateSending = false;
    });
  }

  private inputOverlayDismissRequestChanged(): void {
    const request: Object | undefined = parseJson(this.inputOverlayDismissRequest);
    const serial: number = getNumber(request, 'serial') ?? -1;
    const x: number = getNumber(request, 'x') ?? -1;
    const y: number = getNumber(request, 'y') ?? -1;
    if (!this.alive || !this.readyDoc || !this.inputOverlayMode() || !this.bodyReady ||
      !Number.isSafeInteger(serial) || serial <= this.inputOverlayDismissHandledSerial ||
      !Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 ||
      !this.acceptDocument(this.controller.getUrl())) { return; }
    this.inputOverlayDismissHandledSerial = serial;
    const run: number = this.revision;
    const epoch: number = this.documentEpoch;
    const session: string = JSON.stringify(this.sessionId);
    const script: string = `(function(){try{if(window!==window.top||window.location.origin!==${JSON.stringify(this.origin)})return false;` +
      `var api=globalThis.__DSHM_NATIVE_PLUGIN_SURFACE__;return !!api&&api.mode==="input-overlay"&&` +
      `api.sessionId===${session}&&typeof api.dismissIfOutside==="function"&&api.dismissIfOutside(${x},${y})===true` +
      `}catch(err){return false}})()`;
    this.controller.runJavaScript(script).then((_result: string): void => {
      if (!this.current(run, epoch)) { return; }
    }).catch((): void => {});
  }

  private thirdPartyMenuOnlyChanged(): void {
    this.restart();
  }

  private generalInlineChanged(): void {
    this.restart();
  }

  /**
   * file-actions 行内模式的一次性动作：只匹配**当前 rows** 里未禁用、无子级（叶子）且 id
   * 精确相等的行；同一文档世代只消费一次。陈旧 id / 未就绪 / 选择被拒 / 抛错都走同一
   * `failInlineMenu` 关闭路径，避免父级弹层隐式卡住。
   */
  private inlineMenuActionChanged(): void {
    if (!this.inlineActionMenuMode() || this.inlineMenuActionConsumed) {
      return;
    }
    const action: string = this.inlineMenuAction.trim();
    if (action.length === 0) {
      return;
    }
    if (!this.alive || !this.readyDoc || this.surfaceState !== STATE_READY ||
      this.origin.length === 0 || this.origin !== desktopNativePluginOrigin(this.launchUrl)) {
      this.failInlineMenu(this.text($r('app.string.desktop_native_plugin_surface_select_failed')));
      return;
    }
    let currentDocument: boolean = false;
    try {
      currentDocument = this.acceptDocument(this.controller.getUrl());
    } catch (_) {
      // 文档刚断开时 getUrl 可能同步抛错；按陈旧选择的安全失败路径收敛。
      currentDocument = false;
    }
    if (!currentDocument) {
      this.failInlineMenu(this.text($r('app.string.desktop_native_plugin_surface_select_failed')));
      return;
    }
    if (!this.menuItems.some((item: DesktopNativePluginMenuItem): boolean =>
      item.id === action && !item.disabled && !item.hasChildren)) {
      this.failInlineMenu(this.text($r('app.string.desktop_native_plugin_surface_select_failed')));
      return;
    }
    this.inlineMenuActionConsumed = true;
    this.choose(action, (message: string): void => { this.failInlineMenu(message); });
  }

  private restart(): void {
    this.refreshInputOverlayRecoveryScope();
    this.cancelInputOverlayRecovery(false);
    this.stop();
    this.documentEpoch++;
    this.revision++;
    this.busy = false;
    this.readyDoc = false;
    this.closedOnce = false;
    this.catalogReady = false;
    this.emptyRegistrationLogged = false;
    this.cordisPending = false;
    this.bodyReady = false;
    this.assistantEmpty = false;
    this.assistantStale = false;
    this.optionsEmpty = false;
    this.generalExtensionsEmpty = false;
    this.pluginConfigEmpty = false;
    this.generalInlineHeight = 0;
    // 行内投影同样整轮作废：换行 / 换会话时先收回上一行量到的高度与命中矩形，
    // 避免用旧表把点击导到新内容上。
    this.rowProjectionHeight = 0;
    this.rowProjectionLastError = '';
    // 页脚投影同理：换宿主 / 重载时先收回上一轮的高度与命中，避免拿旧高度占位。
    this.sidebarFooterHeight = 0;
    this.sidebarFooterLastError = '';
    this.onFooterHeight(0);
    // 正文槽注册清单同理：换宿主 / 重载时先收回上一轮的计数与槽名，避免旧会话注册项残留。
    this.chatBodySlotCount = 0;
    this.chatBodySlotNames = [];
    this.onChatBodySlots(0, []);
    this.inputOverlayRegions = [];
    this.assistantTargetId = '';
    this.assistantTargetJson = '';
    this.fileTargetPath = '';
    this.fileTargetJson = '';
    this.fileActionJson = '';
    this.actionCardId = '';
    this.inlineMenuActionConsumed = false;
    this.inlineMenuRowsEmitted = [];
    this.bridgeDeadline = 0;
    this.sections = [];
    this.presetSectionSent = '';
    this.selected = '';
    this.dockTabMenuId = '';
    this.notice = '';
    this.menuOpen = false;
    this.menuItems = [];
    this.overlayVisible = false;
    this.overlayInteractive = false;
    this.overlayActionRegions = [];
    this.menuPath = [];
    this.menuFocus = '';
    this.menuHover = '';
    this.originalFallbackOnce = false;
    // 重启即整轮作废：侧槽动作令牌不能跨文档重放，预留宽度归零，父级收回原生空位。
    this.inputOverlayRightCaptureToken = '';
    this.publishInputOverlayRightWidth(0);
    this.publishInputOverlayLeftWidth(0);
    if (!this.alive) {
      this.origin = '';
      this.blankReason = 'surface-host-inactive';
      this.surfaceState = STATE_UNAVAILABLE;
      return;
    }
    if (this.fileActionsMode()) {
      const file = parseJson(this.menuTarget);
      const path: string = getString(file, 'path') ?? '';
      const root: string = getString(file, 'root') ?? '';
      const directory = getBoolean(file, 'isDir');
      const absolute = /^(?:\/|[a-zA-Z]:[\\/])/;
      const controls = /[\u0000-\u001f\u007f]/;
      if (this.sessionId.trim().length === 0 || path.length > 4096 || !absolute.test(path) ||
        controls.test(path) || root.length > 4096 || (root.length > 0 && (!absolute.test(root) || controls.test(root))) ||
        directory === undefined) {
        this.fail();
        return;
      }
      const target: Record<string, Object> = { 'path': path, 'root': root, 'isDir': directory };
      this.fileTargetPath = path;
      this.fileActionJson = JSON.stringify(target);
    }
    if (this.fileViewerMode()) {
      const file = parseJson(this.menuTarget);
      const path: string = getString(file, 'path') ?? '';
      const name: string = getString(file, 'name') ?? '';
      const line: number = getNumber(file, 'line') ?? 0;
      if (this.sessionId.trim().length === 0 || path.trim().length === 0 || path.length > 4096 ||
        name.length > 1024 || /[\u0000-\u001f\u007f]/.test(path) || !Number.isSafeInteger(line) || line < 0) {
        this.fail();
        return;
      }
      const target: Record<string, Object> = { 'path': path, 'name': name, 'line': line };
      this.fileTargetPath = path;
      this.fileTargetJson = JSON.stringify(target);
    }
    // 会话视图必须绑定一段真实会话：空会话不注入、不加载，直接给出不可用态。
    if (this.conversationViewsMode() && this.sessionId.trim().length === 0) {
      this.origin = '';
      this.shellUrl = 'about:blank';
      this.blankReason = 'conversation-views-missing-session';
      this.controllerAttached = false;
      this.surfaceState = STATE_UNAVAILABLE;
      return;
    }
    // 助手消息操作面必须同时具备精确会话与合法目标；缺一项就不加载页面。
    // 这不是"空态"：目标过界 / 畸形属于安全拒绝，落失败卡并保留重试与关闭。
    if (this.assistantActionsMode()) {
      const assistantTarget: DesktopNativePluginAssistantTarget | undefined =
        parseDesktopNativePluginAssistantTarget(this.menuTarget, this.actionCardMode());
      if (this.sessionId.trim().length === 0 || assistantTarget === undefined) {
        this.origin = '';
        this.shellUrl = 'about:blank';
        this.blankReason = 'assistant-target-invalid';
        this.controllerAttached = false;
        this.surfaceState = STATE_FAILED;
        return;
      }
      this.assistantTargetId = assistantTarget.messageId;
      // 注入给页面的助手目标仍只有三个字段；单卡 id 走独立全局。
      this.assistantTargetJson = assistantTargetText(assistantTarget);
      this.actionCardId = assistantTarget.cardId;
    }
    // 会话级选项浮层 / 会话面板 / 行内投影只信任**精确会话**：没有会话就不注入、不加载，落失败卡并可重试。
    if ((this.optionsOverlayMode() || this.sessionPanelMode() || this.inputTriggerMode() ||
      this.rowProjectionMode()) && this.sessionId.trim().length === 0) {
      this.origin = '';
      this.shellUrl = 'about:blank';
      this.blankReason = 'session-mode-missing-session';
      this.controllerAttached = false;
      this.surfaceState = STATE_FAILED;
      return;
    }
    const target: string = desktopNativePluginTarget(this.launchUrl);
    const origin: string = desktopNativePluginOrigin(this.launchUrl);
    if (target.length === 0 || origin.length === 0) {
      this.origin = '';
      this.shellUrl = 'about:blank';
      this.blankReason = 'launch-url-invalid';
      this.controllerAttached = false;
      this.surfaceState = STATE_UNAVAILABLE;
      return;
    }
    this.origin = origin;
    this.surfaceState = STATE_LOADING;
    this.shellUrl = target;
    this.loadSurface();
  }

  /** 宿主形态是否属于"整页宿主"（右侧坞 / 主区插件面板 / 会话视图 / 会话头部浮层 / 工作台浮层）：这类页面的首帧比设置分区慢。 */
  private pageHost(): boolean {
    const mode: string = desktopNativePluginSurfaceMode(this.mode);
    return mode === DESKTOP_NATIVE_PLUGIN_MODE_RIGHT_DOCK || mode === DESKTOP_NATIVE_PLUGIN_MODE_MAIN_PANEL ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_FILE_VIEWER ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_VIEWS ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_SESSION_HEADER || mode === DESKTOP_NATIVE_PLUGIN_MODE_SHELL_OVERLAY ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_NATIVE_MENU || mode === DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_MENU ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_INPUT_TRIGGER || this.inputOverlayMode() ||
      this.pluginConfigMode() ||
      this.assistantActionsMode() || this.optionsOverlayMode() || this.sidebarMoreMode() ||
      this.sessionPanelMode();
  }

  /** 原版助手消息插件面（含单卡 / 整段渲染 / 正文节点族）：透明整页浮层，正文只在目标与会话都精确对上时露出。 */
  private assistantActionsMode(): boolean {
    const mode: string = desktopNativePluginSurfaceMode(this.mode);
    return mode === DESKTOP_NATIVE_PLUGIN_MODE_ASSISTANT_ACTIONS ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_ACTION_CARD ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_ASSISTANT_RENDER ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_BEFORE ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_NODE ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_VIEW ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_TOOL_NODE ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_TRAJECTORY_NODE;
  }

  /** 正文节点族（wave4）：command-view / tool-node / trajectory-node / conversation-node 四族挂载点分派。 */
  private conversationNodeMode(): boolean {
    return this.assistantActionsMode() && (
      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_NODE ||
      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_VIEW ||
      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_TOOL_NODE ||
      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_TRAJECTORY_NODE);
  }

  /** 原版助手消息里的单张操作卡片：与 assistant-actions 同壳，只多一个已校验卡 id。 */
  private actionCardMode(): boolean {
    return desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_ACTION_CARD;
  }

  /** 原版新会话选项：透明整页浮层，正文只在精确会话对上时露出。 */
  private heroOptionsMode(): boolean {
    return desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_HERO_OPTIONS;
  }

  /** 侧栏会话插件详情：与 hero-options 同 kind 的会话级透明浮层。 */
  private sidebarSessionDetailsMode(): boolean {
    return desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_SESSION_DETAILS;
  }

  /** 侧栏行内投影：同 kind 的会话级透明宿主，但只是一条 32vp 高、只读、不拦命中的行内条。 */
  private rowProjectionMode(): boolean {
    return desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_SESSION_ROW;
  }

  /** 侧栏页脚投影：账号行之上、与侧栏同宽的原版页脚槽位（无会话绑定，高度由内容决定）。 */
  private sidebarFooterMode(): boolean {
    return desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_FOOTER;
  }

  /** 原版会话输入区扩展：与 hero-options 同 kind 的会话级透明浮层。 */
  private composerDockMode(): boolean {
    return desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_DOCK;
  }

  /** 通用扩展设置页：沿用 settings 的同源 ArkWeb 与主区外壳，只换标题 / 返回与空态。 */
  private generalExtensionsMode(): boolean {
    return desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_GENERAL_EXTENSIONS;
  }

  /** generalInline 只在通用扩展页生效；其它模式保持原外壳（选择器 / 空态 / 加载态）。 */
  private inlineMode(): boolean {
    return this.generalInline && this.generalExtensionsMode();
  }

  /** generalInline 只有正文高度已测出且外壳就绪时才可见 / 可命中 / 可聚焦；其余按 1vp 探测层处理。 */
  private inlineInteractive(): boolean {
    return this.inlineMode() && this.generalInlineHeight > 0 && this.surfaceState === STATE_READY;
  }

  /** inline 的外层与 ArkWeb 高度：有测量值用测量值；未就绪 / 空态保留 1vp 探测（不可见、不命中）。 */
  private inlineLayoutHeight(): number {
    return this.generalInlineHeight > 0 ? this.generalInlineHeight : INLINE_PROBE_HEIGHT;
  }

  /** 会话级选项浮层（新会话选项 / 侧栏会话插件详情 / 输入区扩展）：共用同一套外壳与正文闸门。 */
  private optionsOverlayMode(): boolean {
    return this.heroOptionsMode() || this.sidebarSessionDetailsMode() || this.composerDockMode();
  }

  /** 原版会话面板：嵌入小窗里的当前会话面板，正文与关闭都只认同一个精确会话。 */
  private sessionPanelMode(): boolean {
    return desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_SESSION_PANEL;
  }

  /** 快照是否属于注入的精确会话；会话面板的正文与关闭都只认这一份。 */
  private sessionPanelExact(snapshot: DesktopNativePluginSnapshot): boolean {
    return this.sessionId.trim().length > 0 && snapshot.sessionId === this.sessionId;
  }

  /** 会话视图：与主区插件面板同一套外壳，只承载当前会话的原版视图。 */
  private conversationViewsMode(): boolean {
    return desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_VIEWS;
  }

  /** 侧栏 / 右侧「更多」浮层：原版弹出菜单由页面自己画，原生只垫透明底与加载 / 失败卡。 */
  private sidebarMoreMode(): boolean {
    const mode: string = desktopNativePluginSurfaceMode(this.mode);
    return mode === DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_MORE ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_RIGHT_GUIDE_MORE;
  }

  /** 工作台全局浮层：透明底、无原生标题 / 分区 chips，加载与失败走有界可关闭卡片。 */
  private shellOverlayMode(): boolean {
    return desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_SHELL_OVERLAY;
  }

  /** 工作台原生菜单：同一块透明 ArkWeb 只给快照 / 原版提示，菜单行由原生控件绘制。 */
  private nativeMenuMode(): boolean {
    return desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_NATIVE_MENU;
  }

  /** 原版斜杠命令投影：与原生菜单共用行渲染，但**不**带「显示原版菜单」兜底。 */
  private commandMenuMode(): boolean {
    return desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_MENU || this.fileActionsMode();
  }

  private inputTriggerMode(): boolean {
    return desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_INPUT_TRIGGER;
  }

  private inputOverlayMode(): boolean {
    return desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_INPUT_OVERLAY;
  }

  /** 插件配置面：只承接**一个**目标包的原版配置区块。 */
  private pluginConfigMode(): boolean {
    return desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_PLUGIN_CONFIG;
  }

  private fileActionsMode(): boolean {
    return desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_FILE_ACTIONS;
  }

  /** 行内动作菜单仅用于 file-actions 与第三方独占 native-menu。 */
  private inlineActionMenuMode(): boolean {
    return this.actionMenuInline && (this.fileActionsMode() || (this.nativeMenuMode() && this.thirdPartyMenuOnly));
  }

  /** 工作台浮层共用"无原生标题、透明底、失败卡"的外壳。 */
  private overlayMode(): boolean {
    return this.shellOverlayMode() || this.nativeMenuMode() || this.commandMenuMode() ||
      this.inputTriggerMode() || this.inputOverlayMode() ||
      this.assistantActionsMode() || this.optionsOverlayMode() || this.sidebarMoreMode() || this.fileViewerMode() ||
      this.sessionPanelMode() || this.rowProjectionMode() || this.sidebarFooterMode();
  }

  private fileViewerMode(): boolean {
    return desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_FILE_VIEWER;
  }

  private navigationTimeout(): number {
    return this.pageHost() ? 20000 : 15000;
  }

  private refreshInputOverlayRecoveryScope(): void {
    const origin: string = desktopNativePluginOrigin(this.launchUrl);
    const scope: string = this.inputOverlayMode() && origin.length > 0 && this.sessionId.length > 0 ?
      JSON.stringify([origin, this.sessionId]) : '';
    if (scope === this.inputOverlayRecoveryScope) { return; }
    this.cancelInputOverlayRecovery(true);
    this.inputOverlayRecoveryScope = scope;
    this.inputOverlayRecoveryUsed = false;
    this.inputOverlayReadyOnce = false;
    this.inputOverlayTimeoutWhileHidden = false;
  }

  private deferInputOverlayTimeoutWhileHidden(): boolean {
    if (!this.inputOverlayMode() || this.hostVisible) { return false; }
    this.inputOverlayTimeoutWhileHidden = true;
    return true;
  }

  /** Return true only when a missing document was handled by bounded recovery/failure. */
  private resumeInputOverlayAfterVisibility(): boolean {
    if (!this.inputOverlayMode() || !this.inputOverlayTimeoutWhileHidden) { return false; }
    let docAccepted: boolean = false;
    try { docAccepted = this.acceptDocument(this.controller.getUrl()); } catch (_) {}
    if (this.readyDoc && docAccepted) {
      this.inputOverlayTimeoutWhileHidden = false;
      return false;
    }
    this.inputOverlayTimeoutWhileHidden = false;
    if (!this.recoverInputOverlayTimeout()) { this.fail(); }
    return true;
  }

  private cancelInputOverlayRecovery(clearPending: boolean): void {
    if (this.inputOverlayRecoveryTimer !== -1) {
      clearTimeout(this.inputOverlayRecoveryTimer);
      this.inputOverlayRecoveryTimer = -1;
    }
    if (clearPending) { this.inputOverlayRecoveryPending = false; }
  }

  private schedulePendingInputOverlayRecovery(): void {
    if (!this.inputOverlayRecoveryPending || this.inputOverlayRecoveryTimer !== -1 || !this.alive ||
      !this.hostVisible || this.controllerAttached === false || !this.inputOverlayMode() ||
      this.inputOverlayReadyOnce || this.inputOverlayRecoveryUsed) { return; }
    const scope: string = this.inputOverlayRecoveryScope;
    if (scope.length === 0) { this.inputOverlayRecoveryPending = false; return; }
    this.inputOverlayRecoveryTimer = setTimeout((): void => {
      this.inputOverlayRecoveryTimer = -1;
      this.refreshInputOverlayRecoveryScope();
      if (!this.inputOverlayRecoveryPending || !this.alive || !this.controllerAttached || !this.hostVisible ||
        !this.inputOverlayMode() || this.inputOverlayReadyOnce || this.inputOverlayRecoveryUsed ||
        scope !== this.inputOverlayRecoveryScope || this.sessionId.length === 0 ||
        desktopNativePluginOrigin(this.launchUrl).length === 0) { return; }
      this.inputOverlayRecoveryPending = false;
      this.inputOverlayRecoveryUsed = true;
      this.restart();
    }, 350);
  }

  private recoverInputOverlayTimeout(): boolean {
    this.refreshInputOverlayRecoveryScope();
    const state: Object | undefined = parseJson(this.inputOverlayState);
    const stateSessionMatch: boolean = this.sessionId.length > 0 && getString(state, 'sessionId') === this.sessionId;
    const validHost: boolean = this.origin.length > 0 && this.origin === desktopNativePluginOrigin(this.launchUrl);
    const allowed: boolean = this.inputOverlayMode() && this.alive && this.controllerAttached && this.hostVisible &&
      !this.inputOverlayReadyOnce && !this.inputOverlayRecoveryUsed && !this.inputOverlayRecoveryPending &&
      this.sessionId.length > 0 && validHost && stateSessionMatch;
    if (!allowed) { return false; }
    this.inputOverlayRecoveryPending = true;
    this.stop();
    this.documentEpoch++;
    this.revision++;
    this.busy = false;
    this.readyDoc = false;
    this.bodyReady = false;
    this.inputOverlayRegions = [];
    this.inputOverlayCaptureToken = '';
    this.inputOverlayRightCaptureToken = '';
    this.inputOverlayStateAppliedGeneration = -1;
    this.inputOverlayStateAppliedEpoch = -1;
    this.inputOverlayStateSending = false;
    this.bridgeDeadline = 0;
    this.surfaceState = STATE_LOADING;
    // 输入区超时恢复会先卸掉旧文档：这次 about:blank 是主动卸页，不是失败。
    this.blankReason = 'input-overlay-recovery-unload';
    try { this.controller.loadUrl('about:blank'); } catch (_) {}
    this.schedulePendingInputOverlayRecovery();
    return true;
  }

  private loadSurface(): void {
    if (!this.alive || !this.controllerAttached || this.surfaceState === STATE_UNAVAILABLE) { return; }
    const revision = this.revision;
    // Wait for the Web node to apply its document-start attributes before navigation.
    setTimeout((): void => {
      if (!this.alive || !this.controllerAttached || revision !== this.revision) { return; }
      try {
        this.controller.loadUrl(this.shellUrl);
      } catch (_) {
        this.fail();
      }
    }, 50);
    setTimeout((): void => {
      if (this.alive && revision === this.revision && this.surfaceState === STATE_LOADING) {
        if (this.deferInputOverlayTimeoutWhileHidden()) { return; }
        if (this.recoverInputOverlayTimeout()) { return; }
        hilog.warn(0x0D5A, 'DshNativePlugin', 'Embedded plugin settings did not become ready');
        this.fail();
      }
    }, this.navigationTimeout());
  }

  /** 主文档只认「与启动地址同源、且不是空页 / srcdoc」。 */
  private acceptDocument(href: string): boolean {
    if (this.origin.length === 0 || href.length === 0 || href === 'about:blank' || href === 'about:srcdoc') {
      return false;
    }
    try {
      return url.URL.parseURL(href).origin === this.origin;
    } catch (_) {
      return false;
    }
  }

  /** 导航闸门：**外源主帧**一律拒绝；子帧保持页面自己的需要。 */
  private intercept(event: OnLoadInterceptEvent): boolean {
    const href: string = event.data.getRequestUrl();
    if (href === 'about:blank' || href === 'about:srcdoc') {
      return false;
    }
    if (!event.data.isMainFrame()) {
      return false;
    }
    if (this.origin.length === 0) {
      return true;
    }
    try {
      return url.URL.parseURL(href).origin !== this.origin;
    } catch (_) {
      return true;
    }
  }

  /**
   * 文档开始注入：
   *   1) 模式写成字符串（settings / right-dock / main-panel / conversation-views / session-header /
   *      shell-overlay / native-menu / command-menu / sidebar-more / assistant-actions / action-card /
   *      hero-options / sidebar-session-details / sidebar-session-row / session-panel / composer-dock）；
   *   2) 会话归属形态（右侧坞、主区会话视图、会话头部浮层、各工作台浮层、侧栏 / 右侧「更多」、新会话选项、
   *      输入区扩展）额外写入**精确**会话 id，sidebar-more 允许写入空串；
   *      conversation-views / right-guide-more / hero-options / sidebar-session-details / session-panel /
   *      composer-dock 要求非空（宿主保证），页面用它对上当前本地会话；
   *   3) 两个工作台浮层再写入可信的 `__DSHM_NATIVE_PLUGIN_MENU_TARGET__ = { kind, value }`：
   *      侧栏会话 / 工作区行菜单在点击那一刻锁定目标，原生菜单与 shell-overlay 兜底读到同一份；
   *   4) 助手消息操作面额外写 `__DSHM_NATIVE_PLUGIN_ASSISTANT_TARGET__ = { messageId, turn, seq }`，
   *      与精确会话一起供页面确认"当前可见的是这条消息的原版操作"；其余模式不写这个全局。
   *   5) 命令菜单额外写 `__DSHM_NATIVE_PLUGIN_COMMAND_LEADING__`（boolean），表示输入区是否由原生承接；
   *      其它模式不写这个全局。
   *   6) 只对顶层文档生效，跨源文档 / 子帧不注入任何东西。
   */
  private startScripts(): Array<ScriptItem> {
    const mode: string = JSON.stringify(desktopNativePluginSurfaceMode(this.mode));
    const session: string = JSON.stringify(this.sessionId);
    const hostMode: string = desktopNativePluginSurfaceMode(this.mode);
    const sessionAssignment: string = hostMode === DESKTOP_NATIVE_PLUGIN_MODE_RIGHT_DOCK ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_FILE_VIEWER || hostMode === DESKTOP_NATIVE_PLUGIN_MODE_FILE_ACTIONS ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_VIEWS ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_SESSION_HEADER ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_SHELL_OVERLAY ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_NATIVE_MENU ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_MENU ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_INPUT_TRIGGER ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_MORE ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_RIGHT_GUIDE_MORE ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_ASSISTANT_ACTIONS ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_ACTION_CARD ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_ASSISTANT_RENDER ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_USER_BEFORE ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_NODE ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_VIEW ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_TOOL_NODE ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_TRAJECTORY_NODE ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_HERO_OPTIONS ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_SESSION_DETAILS ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_SESSION_ROW ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_SESSION_PANEL ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_DOCK ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_INPUT_OVERLAY ?
      `globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__ = ${session};` : '';
    const menuTarget: string = hostMode === DESKTOP_NATIVE_PLUGIN_MODE_SHELL_OVERLAY ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_NATIVE_MENU ?
      desktopNativePluginMenuTargetJson(this.menuTarget) : '';
    const targetAssignment: string = menuTarget.length > 0 ?
      `globalThis.__DSHM_NATIVE_PLUGIN_MENU_TARGET__ = ${menuTarget};` : '';
    // 主区承载 cordis 自定义客户端页时的定向键：只在该形态且插件 id 非空时写入，
    // 页面按客户端半包的模块 id（`dyn/<pluginId>`）精确匹配，不退化到目录第一条。
    const cordisAssignment: string = hostMode === DESKTOP_NATIVE_PLUGIN_MODE_MAIN_PANEL &&
      this.cordisPlugin.trim().length > 0 ?
      `globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_CORDIS_PLUGIN__ = ${JSON.stringify(this.cordisPlugin)};` : '';
    // 助手消息操作面（含单卡）只写自己的目标对象；其它模式（含菜单）不会拿到这个全局。
    const assistantTarget: string = hostMode === DESKTOP_NATIVE_PLUGIN_MODE_ASSISTANT_ACTIONS ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_ACTION_CARD ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_ASSISTANT_RENDER ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_USER_BEFORE ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_NODE ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_VIEW ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_TOOL_NODE ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_TRAJECTORY_NODE ?
      this.assistantTargetJson : '';
    const assistantTargetAssignment: string = assistantTarget.length > 0 ?
      `globalThis.__DSHM_NATIVE_PLUGIN_ASSISTANT_TARGET__ = ${assistantTarget};` : '';
    // 单卡 id 单独注入，且只在 action-card 且已通过校验时出现。
    const actionCardId: string = hostMode === DESKTOP_NATIVE_PLUGIN_MODE_ACTION_CARD &&
      this.actionCardId.length > 0 ?
      `globalThis.__DSHM_NATIVE_PLUGIN_ACTION_CARD_ID__ = ${JSON.stringify(this.actionCardId)};` : '';
    // 第三方菜单独占位只属于 native-menu：仅该形态且开关为真时写 true，其余一律 false。
    const thirdPartyMenu: string = 'globalThis.__DSHM_NATIVE_PLUGIN_THIRD_PARTY_MENU__ = ' +
      (hostMode === DESKTOP_NATIVE_PLUGIN_MODE_NATIVE_MENU && this.thirdPartyMenuOnly ? 'true' : 'false') + ';';
    // 输入区引导位只属于命令菜单；其它模式既不写 true 也不写 false。
    const commandLeading: string = hostMode === DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_MENU ?
      `globalThis.__DSHM_NATIVE_PLUGIN_COMMAND_LEADING__ = ${this.commandLeading ? 'true' : 'false'};` : '';
    const overlayHostOrigin: string = JSON.stringify(this.origin);
    const inputOverlayAnchor: string = hostMode === DESKTOP_NATIVE_PLUGIN_MODE_INPUT_OVERLAY && this.inputOverlayAnchor.length > 0 ?
      `if(window.location.origin===${overlayHostOrigin})globalThis.__DSHM_NATIVE_PLUGIN_INPUT_OVERLAY_ANCHOR__ = ${this.inputOverlayAnchor};` : '';
    const inputOverlayState: string = hostMode === DESKTOP_NATIVE_PLUGIN_MODE_INPUT_OVERLAY && this.inputOverlayState.length > 0 ?
      `if(window.location.origin===${overlayHostOrigin})globalThis.__DSHM_NATIVE_PLUGIN_INPUT_OVERLAY_STATE__ = ${this.inputOverlayState};` : '';
    const fileTarget: string = this.fileViewerMode() && this.fileTargetJson.length > 0 ?
      `globalThis.__DSHM_NATIVE_PLUGIN_FILE_TARGET__ = ${this.fileTargetJson};` : '';
    const fileAction: string = this.fileActionsMode() && this.fileActionJson.length > 0 ?
      `globalThis.__DSHM_NATIVE_PLUGIN_FILE_ACTION_TARGET__ = ${this.fileActionJson};` : '';
    const storageSignal: string = this.shareOriginalWebStorage && hostMode === DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS
      ? desktopWorkspaceSkinStorageSignalScript(this.origin, String(this.revision)) : '';
    // 插件配置面：只在该形态且包名非空时把目标包写给页面；页面缺目标报错、不猜。
    const pluginConfigAssignment: string = hostMode === DESKTOP_NATIVE_PLUGIN_MODE_PLUGIN_CONFIG &&
      this.pluginConfigBundle.trim().length > 0 ?
      `globalThis.__DSHM_NATIVE_PLUGIN_CONFIG_BUNDLE__ = ${JSON.stringify(this.pluginConfigBundle.trim())};` : '';
    // 设置模式：宿主指定的原版分区 id（第三方 `settings.section`）。
    // 文档开始就写给页面，页面在首次渲染前就能选中它，不会"先落第一条再被切"。
    const settingsSectionAssignment: string = hostMode === DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS &&
      this.presetSection.trim().length > 0 ?
      `globalThis.__DSHM_NATIVE_PLUGIN_SETTINGS_SECTION__ = ${JSON.stringify(this.presetSection.trim())};` : '';
    // 页脚投影：把原生侧栏这一条的宽度（vp，等于页面 CSS px）写给页面，由页面钉到页脚块上。
    // 宿主页仍按整窗宽布局（窄档侧栏会退成抽屉、页脚块被移出屏），只有这一条的宽度跟着侧栏走。
    const sidebarWidthAssignment: string = hostMode === DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_FOOTER &&
      this.sidebarFooterWidth > 0 ?
      `globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SIDEBAR_WIDTH__ = ${Math.round(this.sidebarFooterWidth)};` : '';
    const script: string = `if (window === window.top) { try {
      globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = ${mode};
      ${thirdPartyMenu}
      ${sessionAssignment}
      ${targetAssignment}
      ${assistantTargetAssignment}
      ${actionCardId}
      ${commandLeading}
      ${cordisAssignment}
      ${pluginConfigAssignment}
      ${settingsSectionAssignment}
      ${sidebarWidthAssignment}
      ${inputOverlayAnchor}
      ${inputOverlayState}
      ${fileTarget}
      ${fileAction}
    } catch (err) {} }`;
    const item: ScriptItem = { script: script + '\n' + storageSignal, scriptRules: ['*'] };
    return [item];
  }

  /** Storage changes carry no key/value across ArkTS; the originating Host comes from this bound surface. */
  private storageSignalConsole(event?: OnConsoleEvent): boolean {
    if (event === undefined || !this.shareOriginalWebStorage ||
      this.mode !== DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS || this.origin.length === 0 ||
      event.message.getMessage() !== DESKTOP_WORKSPACE_SKIN_STORAGE_SIGNAL_PREFIX + String(this.revision)) {
      return false;
    }
    try {
      if (!this.acceptDocument(this.controller.getUrl())) { return false; }
    } catch (_) {
      return false;
    }
    hilog.debug(0x0D5A, 'DshNativePlugin', 'skin storage write signal accepted revision=%{public}d', this.revision);
    emitter.emit(DESKTOP_WORKSPACE_SKIN_STORAGE_EVENT, { data: this.origin });
    return true;
  }

  private snapshotScript(): string {
    const origin: string = JSON.stringify(this.origin);
    const requireFileViewer: string = this.fileViewerMode() ? 'true' : 'false';
    const requireFileActions: string = this.fileActionsMode() ? 'true' : 'false';
    const requireInputOverlay: string = this.inputOverlayMode() ? 'true' : 'false';
    // generalInline 才测量原版通用内容的自然高度；其它模式脚本逐字保持原样。
    const measureInline: string = this.inlineMode() ? 'true' : 'false';
    // 行内投影卡同样要实测：页面给出骨架的自然高度，原生据此决定卡高。
    const measureRow: string = this.rowProjectionMode() ? 'true' : 'false';
    // 页脚投影同一套：内容自然高度由页面实测，原生据此决定宿主高度（0 = 槽位没有内容）。
    const measureFooter: string = this.sidebarFooterMode() ? 'true' : 'false';
    const empty: string = JSON.stringify({ ready: false, sections: [], selected: "", closeRequested: false,
      menuOpen: false, menuItems: [], overlayVisible: false, overlayInteractive: false, error: "",
      attachmentRequested: false, commandDraftKind: "", commandDraftText: "", commandDraftContinue: false,
      sessionId: "", sidebarAction: "", sidebarPrompt: "",
      dockTabMenuId: "", contentHeight: 0, revision: -1, insertText: "", insertStart: -1, insertEnd: -1,
      chatBodySlotCount: 0, chatBodySlotNames: [] });
    return `(function () {
      try {
        if (window.location.origin !== ${origin}) {
          return ${JSON.stringify(empty)};
        }
        var api = globalThis.__DSHM_NATIVE_PLUGIN_SURFACE__;
        if (!api || typeof api.snapshot !== "function" || (${requireFileViewer} && api.mode !== "file-viewer") ||
            (${this.inputTriggerMode() ? 'true' : 'false'} && api.mode !== "input-trigger-menu") ||
            (${requireInputOverlay} && api.mode !== "input-overlay") ||
            (${measureFooter} && api.mode !== "sidebar-footer") ||
            (${requireFileActions} && api.mode !== "file-actions")) {
          return ${JSON.stringify(empty)};
        }
        var value = api.snapshot();
        if (!value || typeof value !== "object") {
          return ${JSON.stringify(empty)};
        }
        var list = Array.isArray(value.sections) ? value.sections : [];
        var sections = [];
        for (var i = 0; i < list.length && sections.length < ${MAX_SECTIONS}; i++) {
          var row = list[i];
          if (!row || typeof row !== "object") { continue; }
          var id = typeof row.id === "string" ? row.id : "";
          if (!id) { continue; }
          sections.push({ id: id, label: typeof row.label === "string" ? row.label : "" });
        }
        var menuList = Array.isArray(value.menuItems) ? value.menuItems : [];
        var menuItems = [];
        for (var j = 0; j < menuList.length && menuItems.length < ${MAX_MENU_ITEMS}; j++) {
          var entry = menuList[j];
          if (!entry || typeof entry !== "object") { continue; }
          var itemId = typeof entry.id === "string" ? entry.id : "";
          if (!itemId) { continue; }
          menuItems.push({
            id: itemId,
            parentId: typeof entry.parentId === "string" ? entry.parentId : "",
            label: typeof entry.label === "string" ? entry.label : "",
            commandId: typeof entry.commandId === "string" ? entry.commandId : "",
            shortcutLabel: typeof entry.shortcutLabel === "string" ? entry.shortcutLabel : "",
            detail: typeof entry.detail === "string" ? entry.detail : "",
            disabled: entry.disabled === true,
            checked: entry.checked === true,
            danger: entry.danger === true,
            separatorBefore: entry.separatorBefore === true,
            hasChildren: entry.hasChildren === true,
            iconKey: typeof entry.iconKey === "string" ? entry.iconKey : ""
          });
        }
        const overlayActionRegions = (() => {
          if (value.overlayVisible !== true || value.overlayInteractive === true ||
            !['native-menu', 'command-menu', 'file-actions'].includes(value.mode)) return [];
          const toastSelector = 'body > [role="alert"][style*="--dsh-toast-hold"]';
          const visible = (el, checkPointer) => {
            const s = getComputedStyle(el);
            if (s.display === 'none' || s.visibility === 'hidden' || s.visibility === 'collapse') return false;
            if (!(parseFloat(s.opacity) > 0)) return false;
            if (checkPointer && s.pointerEvents === 'none') return false;
            return true;
          };
          const vv = window.visualViewport;
          const ox = vv ? vv.offsetLeft : 0;
          const oy = vv ? vv.offsetTop : 0;
          const vw = vv ? vv.width : window.innerWidth;
          const vh = vv ? vv.height : window.innerHeight;
          if (!(vw > 0) || !(vh > 0) || !Number.isFinite(vw) || !Number.isFinite(vh)) return [];
          const out = [];
          for (const btn of document.querySelectorAll(toastSelector + ' button')) {
            if (out.length >= ${MAX_TOAST_ACTION_REGIONS}) break;
            if (btn.getAttribute('aria-disabled') === 'true' || btn.disabled) continue;
            const toast = btn.closest(toastSelector);
            if (!toast || !visible(toast, false) || !visible(btn, true)) continue;
            const r = btn.getBoundingClientRect();
            const left = Math.max(r.left, ox);
            const top = Math.max(r.top, oy);
            const right = Math.min(r.right, ox + vw);
            const bottom = Math.min(r.bottom, oy + vh);
            const w = right - left;
            const h = bottom - top;
            if (!(w > 0) || !(h > 0) || !Number.isFinite(w) || !Number.isFinite(h)) continue;
            out.push({ x: (left - ox) / vw, y: (top - oy) / vh, width: w / vw, height: h / vh });
          }
          return out;
        })();
        var contentHeight = 0;
        if (${measureInline} && value.ready === true && value.error !== "general-extensions-empty") {
          var generalMarker = document.querySelector('[data-dshm-native-general-content]');
          if (generalMarker) {
            // 原位模式隐藏 marker 自带的通用标题（只处理直接子 h2），再测量自然内容高度。
            for (var titleNode = generalMarker.firstElementChild; titleNode; titleNode = titleNode.nextElementSibling) {
              if (titleNode.tagName === "H2") { titleNode.style.display = "none"; }
            }
            var markerTop = generalMarker.getBoundingClientRect().top;
            var naturalHeight = generalMarker.scrollHeight;
            if (typeof naturalHeight !== "number" || !isFinite(naturalHeight)) { naturalHeight = 0; }
            for (var partNode = generalMarker.firstElementChild; partNode; partNode = partNode.nextElementSibling) {
              var partBottom = partNode.getBoundingClientRect().bottom;
              if (isFinite(partBottom) && isFinite(markerTop) && partBottom > markerTop) {
                naturalHeight = Math.max(naturalHeight, partBottom - markerTop);
              }
            }
            naturalHeight = Math.floor(naturalHeight);
            if (naturalHeight > 0) {
              contentHeight = Math.min(naturalHeight, ${MAX_INLINE_CONTENT_HEIGHT});
            }
          }
        }
        if (${measureRow} && value.ready === true) {
          var rowMarker = document.querySelector('[data-dshm-native-sidebar-session-row]');
          if (rowMarker) {
            var rowRect = rowMarker.getBoundingClientRect();
            var rowHeight = Math.ceil(rowRect.height);
            if (isFinite(rowHeight) && rowHeight > 0) {
              contentHeight = Math.min(rowHeight, ${MAX_INLINE_CONTENT_HEIGHT});
            }
          }
        }
        if (${measureFooter} && value.ready === true) {
          var footerMarker = document.querySelector('[data-dshm-native-sidebar-footer]');
          if (footerMarker) {
            var footerRect = footerMarker.getBoundingClientRect();
            var footerHeight = Math.ceil(footerRect.height);
            if (isFinite(footerHeight) && footerHeight > 0) {
              contentHeight = Math.min(footerHeight, ${MAX_INLINE_CONTENT_HEIGHT});
            }
          }
        }
        return JSON.stringify({
          ready: value.ready === true,
          controls: Array.isArray(value.controls) ? value.controls.slice(0, 32) : [],
          portals: Array.isArray(value.portals) ? value.portals.slice(0, 32) : [],
          /*
           * 输入区右侧插件槽（conversation.input.right）的实测尺寸与控件矩形。
           * 这一项必须由脚本显式透传：原生只读脚本产出的 JSON，页面自报的字段
           * 不会自己出现 —— 漏掉它，原生永远只能读到 0 宽，右槽就永远不预留位。
           */
          right: (function () {
            const right = value.right;
            if (!right || typeof right !== "object") return { width: 0, height: 0, controls: [] };
            const items = Array.isArray(right.controls) ? right.controls.slice(0, 16) : [];
            return {
              width: typeof right.width === "number" && isFinite(right.width) ? right.width : 0,
              height: typeof right.height === "number" && isFinite(right.height) ? right.height : 0,
              controls: items
            };
          })(),
          /* 输入区左侧插件槽（conversation.input.left）：与右槽同一条“必须显式透传”的纪律。 */
          left: (function () {
            const left = value.left;
            if (!left || typeof left !== "object") return { width: 0, height: 0, controls: [] };
            const items = Array.isArray(left.controls) ? left.controls.slice(0, 16) : [];
            return {
              width: typeof left.width === "number" && isFinite(left.width) ? left.width : 0,
              height: typeof left.height === "number" && isFinite(left.height) ? left.height : 0,
              controls: items
            };
          })(),
          sections: sections,
          selected: typeof value.selected === "string" ? value.selected : "",
          closeRequested: value.closeRequested === true,
          menuOpen: value.menuOpen === true,
          menuItems: menuItems,
          overlayVisible: value.overlayVisible === true,
          overlayInteractive: value.overlayInteractive === true,
          overlayActionRegions: overlayActionRegions,
          error: typeof value.error === "string" ? value.error : "",
          attachmentRequested: value.attachmentRequested === true,
          commandDraftKind: typeof value.commandDraftKind === "string" ? value.commandDraftKind : "",
          commandDraftText: typeof value.commandDraftText === "string" ? value.commandDraftText : null,
          commandDraftContinue: value.commandDraftContinue === true,
          sessionId: typeof value.sessionId === "string" ? value.sessionId : null,
          sidebarAction: typeof value.sidebarAction === "string" ? value.sidebarAction : "",
          sidebarPrompt: typeof value.sidebarPrompt === "string" ? value.sidebarPrompt : "",
          dockTabMenuId: typeof value.dockTabMenuId === "string" ? value.dockTabMenuId : "",
          contentHeight: contentHeight,
          revision: Number.isSafeInteger(value.revision) ? value.revision : -1,
          insertText: typeof value.insertText === "string" ? value.insertText : "",
          insertStart: Number.isSafeInteger(value.insertStart) ? value.insertStart : -1,
          insertEnd: Number.isSafeInteger(value.insertEnd) ? value.insertEnd : -1,
          chatBodySlotNames: Array.isArray(value.chatBodySlotNames)
            ? value.chatBodySlotNames.slice(0, ${MAX_CHAT_BODY_SLOTS}).filter((n) => typeof n === "string") : []
        });
      } catch (err) {
        return ${JSON.stringify(empty)};
      }
    })()`;
  }

  private selectScript(id: string): string {
    const origin: string = JSON.stringify(this.origin);
    const requireFileActions: string = this.fileActionsMode() ? 'true' : 'false';
    return `(function () {
      try {
        if (window.location.origin !== ${origin}) { return false; }
        var api = globalThis.__DSHM_NATIVE_PLUGIN_SURFACE__;
        if (!api || typeof api.select !== "function" || (${requireFileActions} && api.mode !== "file-actions") ||
            (${this.inputTriggerMode() ? 'true' : 'false'} && api.mode !== "input-trigger-menu")) { return false; }
        return api.select(${JSON.stringify(id)}) === true;
      } catch (err) {
        return false;
      }
    })()`;
  }

  private sendInputTriggerUpdate(): void {
    if (!this.alive || !this.readyDoc || !this.inputTriggerMode() || !this.controllerAttached ||
      this.inputTriggerUpdateBusy ||
      this.sessionId.length === 0 || this.inputTriggerRevision < 0 || this.inputTriggerDraft.length > 4096 ||
      this.inputTriggerCaret < 0 || this.inputTriggerCaret > this.inputTriggerDraft.length) { return; }
    const revision: number = this.inputTriggerRevision;
    const pick: string = this.inputTriggerPick;
    const run: number = this.revision;
    const epoch: number = this.documentEpoch;
    this.inputTriggerUpdateBusy = true;
    const script = `(function(){try{if(window.location.origin!==${JSON.stringify(this.origin)})return false;` +
      `var api=globalThis.__DSHM_NATIVE_PLUGIN_SURFACE__;if(!api||api.mode!=="input-trigger-menu"||` +
      `typeof api.track!=="function")return false;var ok=api.track(${JSON.stringify(this.inputTriggerDraft)},` +
      `${this.inputTriggerCaret},${revision});if(!ok)return false;` +
      (pick.length > 0 && (pick !== this.inputTriggerPickSent || revision !== this.inputTriggerPickRevision) ?
        `if(typeof api.select!=="function"||!api.select(${JSON.stringify(pick)}))return false;` : '') +
      `return true}catch(err){return false}})()`;
    this.controller.runJavaScript(script).then((result: string): void => {
      this.inputTriggerUpdateBusy = false;
      if (!this.current(run, epoch) || revision !== this.inputTriggerRevision || result !== 'true') { return; }
      this.inputTriggerTrackRevision = revision;
      if (pick.length > 0) { this.inputTriggerPickSent = pick; this.inputTriggerPickRevision = revision; }
      else { this.inputTriggerPickSent = ''; this.inputTriggerPickRevision = -1; }
    }).catch((): void => { this.inputTriggerUpdateBusy = false; });
  }

  private current(run: number, epoch: number): boolean {
    return this.alive && run === this.revision && epoch === this.documentEpoch;
  }

  private canOpenFileSelector(): boolean {
    if (!this.alive || !this.controllerAttached || !this.readyDoc || this.webHitTest() !== HitTestMode.Default) {
      return false;
    }
    try {
      return this.acceptDocument(this.controller.getUrl());
    } catch (_) {
      return false;
    }
  }

  /** 只给当前文档安装 Scoped 下载委托；上下文缺失时不动全局状态。 */
  private installScopedDownloadDelegate(): void {
    const context = this.getUIContext().getHostContext();
    if (context === undefined) {
      return;
    }
    const run: number = this.revision;
    const epoch: number = this.documentEpoch;
    const delegate: webview.WebDownloadDelegate | undefined = installScopedWebDownloadDelegate(
      context, this.controller, (): boolean => this.controllerAttached && this.current(run, epoch));
    if (delegate !== undefined) {
      this.downloadDelegate = delegate;
    }
  }

  private stop(): void {
    if (this.timer >= 0) {
      clearInterval(this.timer);
      this.timer = -1;
    }
  }

  /** 只在挂载 + 可见 + 文档就绪时排表；generalInline 在原生设置未选中本页时也要测量高度。 */
  private startPolling(): void {
    this.stop();
    if (!this.alive || (!this.hostVisible && !this.inlineMode()) || !this.readyDoc) {
      return;
    }
    this.timer = setInterval((): void => {
      this.poll().catch((): void => {});
    }, POLL_MS);
  }

  /**
   * 单飞读数：`busy` 保证同一时刻最多一次 runJavaScript 在飞。
   * 双世代在 await 前后各比一次；任何一条不成立都丢弃这次结果。
   */
  private async poll(): Promise<void> {
    if (!this.alive || (!this.hostVisible && !this.inlineMode()) || !this.readyDoc || this.busy) {
      return;
    }
    const run: number = this.revision;
    const epoch: number = this.documentEpoch;
    this.busy = true;
    try {
      if (!this.acceptDocument(this.controller.getUrl())) {
        return;
      }
      const text: string = await this.controller.runJavaScript(this.snapshotScript());
      if (!this.current(run, epoch)) {
        return;
      }
      this.consume(text);
      if (this.surfaceState === STATE_LOADING && Date.now() >= this.bridgeDeadline) {
        if (this.deferInputOverlayTimeoutWhileHidden()) { return; }
        if (this.recoverInputOverlayTimeout()) { return; }
        this.fail();
      }
    } catch (_) {
      // 探针失败不改页面状态：多半是 api 还没挂上，下一拍再读。
      // 但"一直读不到"要有上限：超过桥接期限就落到失败卡，给出重试入口。
      if (this.current(run, epoch) && this.surfaceState === STATE_LOADING && Date.now() >= this.bridgeDeadline) {
        if (this.deferInputOverlayTimeoutWhileHidden()) { return; }
        if (this.recoverInputOverlayTimeout()) { return; }
        this.fail();
      }
    } finally {
      this.busy = false;
    }
  }

  private consume(text: string): void {
    const snapshot: DesktopNativePluginSnapshot = parseDesktopNativePluginSnapshot(text);
    this.publishChatBodySlots(snapshot);
    // 主区 cordis 定向：目标插件的客户端半包还没注册它的面板 ⇒ 页面报这一条。
    // 页面已订阅 main / sidebar.panellist，半包载入后会自己重扫，所以这里只保持加载态、
    // 顺延桥接期限，不落失败卡，也绝不改成"随便挑一个面板"。
    if (desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_MAIN_PANEL &&
      this.cordisPlugin.trim().length > 0 && snapshot.error === 'cordis-panel-pending') {
      if (!this.cordisPending) { this.cordisPending = true; }
      this.bridgeDeadline = Date.now() + this.navigationTimeout();
      return;
    }
    if (this.inputTriggerMode()) {
      this.consumeInputTrigger(snapshot);
      return;
    }
    if (this.inputOverlayMode()) {
      this.sendInputOverlayStateIfNeeded();
      const snapshotSessionMatch: boolean = this.sessionId.length > 0 && snapshot.sessionId === this.sessionId;
      const exact: boolean = snapshotSessionMatch && snapshot.ready &&
        snapshot.error.length === 0;
      if (exact) {
        this.inputOverlayReadyOnce = true;
        this.inputOverlayTimeoutWhileHidden = false;
        this.cancelInputOverlayRecovery(true);
      }
      this.bodyReady = exact;
      this.inputOverlayRegions = exact ? snapshot.inputOverlayRegions : [];
      // 侧槽宽度同一份快照里读：未就绪 / 会话不符时报 0，父级立刻收回原生预留位。
      this.publishInputOverlayRightWidth(exact ? snapshot.inputOverlayRightWidth : 0);
      this.publishInputOverlayLeftWidth(exact ? snapshot.inputOverlayLeftWidth : 0);
      this.surfaceState = exact ? STATE_READY : STATE_LOADING;
      if (!exact) {
        this.inputOverlayCaptureToken = '';
        this.inputOverlayRightCaptureToken = '';
      }
      return;
    }
    /*
     * 插件配置面：页面要先把 stock 插件管理器点进目标包详情，包卡片 / 详情都可能晚于本页加载，
     * 所以两个 pending 原因保持加载态并顺延桥接期限；`plugin-config-empty` 是"该包没有配置项"
     * 的可显示结论，不落失败卡；其余（bundle 缺失）交给通用超时兜底。
     */
    if (this.pluginConfigMode()) {
      if (snapshot.error === 'plugin-config-detail-pending' ||
        snapshot.error === 'plugin-config-package-missing') {
        this.bridgeDeadline = Date.now() + this.navigationTimeout();
        this.surfaceState = STATE_LOADING;
        return;
      }
      if (snapshot.error === 'plugin-config-bundle-missing') {
        this.pluginConfigEmpty = false;
        this.bodyReady = false;
        this.surfaceState = STATE_FAILED;
        return;
      }
      // `plugin-config-empty`：详情在屏但该包没有注册任何配置区块（原版 `configured=false`）。
      this.pluginConfigEmpty = snapshot.error === 'plugin-config-empty';
      this.bodyReady = snapshot.ready && !this.pluginConfigEmpty;
      this.surfaceState = STATE_READY;
      return;
    }
    if (this.nativeMenuMode() && this.inlineActionMenuMode() && snapshot.sessionId !== this.sessionId) {
      return;
    }
    if (this.fileActionsMode()) {
      if (this.fileTargetPath.length === 0 || snapshot.selected !== this.fileTargetPath ||
        snapshot.sessionId !== this.sessionId) { return; }
      this.applyOverlaySnapshot(snapshot);
      if (snapshot.closeRequested) {
        if (!this.closedOnce) {
          this.closedOnce = true;
          this.onClose();
        }
        return;
      }
      if (snapshot.error.startsWith('file-action:')) {
        const failure: string = snapshot.error.slice('file-action:'.length);
        const message: string = failure === 'file-action-failed' ?
          this.text($r('app.string.desktop_native_plugin_shell_failed')) : failure.slice(0, 240);
        if (this.inlineActionMenuMode()) {
          this.failInlineMenu(message);
          return;
        }
        this.notice = message;
      }
      // 行内模式：同一份已校验（同会话 / 同路径）且 ready 的快照才把原版行交给父级；
      // 只在尚未选择时交接，行变成空表也要发（父级据此收起弹层），相同内容不重复回调。
      // 交接放在就绪态落定之后：父级可能在回调里同步回填 `inlineMenuAction`，Watch 需要看到 READY。
      const wasCloseNeeded: boolean = this.commandCloseFocusNeeded();
      if (snapshot.ready) { this.surfaceState = STATE_READY; }
      if (!wasCloseNeeded && this.commandCloseFocusNeeded()) { this.scheduleMenuFocus(); }
      if (this.inlineActionMenuMode() && snapshot.ready && !this.inlineMenuActionConsumed) {
        this.emitInlineMenuRows(snapshot.menuItems);
      }
      return;
    }
    if (this.fileViewerMode()) {
      const exact: boolean = this.fileTargetPath.length > 0 && snapshot.selected === this.fileTargetPath &&
        snapshot.sessionId === this.sessionId;
      if (exact && snapshot.error.length > 0) {
        this.fail();
        return;
      }
      this.bodyReady = exact && snapshot.ready;
      this.surfaceState = this.bodyReady ? STATE_READY : STATE_LOADING;
      return;
    }
    // 行内投影只认精确会话：会话不符 / 未就绪 / 既没量到高度 ⇒ 隐藏整条，不画卡片、不落失败态。
    if (this.rowProjectionMode()) {
      const exact: boolean = this.sessionId.trim().length > 0 && snapshot.sessionId === this.sessionId;
      const measured: number = exact && snapshot.ready ? snapshot.contentHeight : 0;
      const next: number = measured > 0 ?
        (measured < MAX_ROW_PROJECTION_HEIGHT ? measured : MAX_ROW_PROJECTION_HEIGHT) : 0;
      if (this.rowProjectionHeight !== next) { this.rowProjectionHeight = next; }
      this.bodyReady = next > 0;
      // 这条链路过不去时 DOM 侧看不出差别（骨架缺失 / 骨架空都让 a11y 树只剩两个节点），
      // 只在结论变化时打一行，留着以后定位 missing / empty / mismatch。
      if (snapshot.error !== this.rowProjectionLastError) {
        this.rowProjectionLastError = snapshot.error;
        hilog.debug(0x0D5A, 'DshNativePlugin', 'row projection state=%{public}s err=%{public}s',
          this.bodyReady ? 'ready' : 'idle', snapshot.error);
      }
      if (this.bodyReady) { this.surfaceState = STATE_READY; }
      return;
    }
    // 页脚投影：没有会话闸门，只认"槽位在、有内容、量到高度"；否则收成 0（宿主整块不出现）。
    if (this.sidebarFooterMode()) {
      const measured: number = snapshot.ready ? snapshot.contentHeight : 0;
      const next: number = measured > 0 ?
        (measured < MAX_SIDEBAR_FOOTER_HEIGHT ? measured : MAX_SIDEBAR_FOOTER_HEIGHT) : 0;
      if (this.sidebarFooterHeight !== next) {
        this.sidebarFooterHeight = next;
        this.onFooterHeight(next);
      }
      this.bodyReady = next > 0;
      if (snapshot.error !== this.sidebarFooterLastError) {
        this.sidebarFooterLastError = snapshot.error;
        hilog.debug(0x0D5A, 'DshNativePlugin', 'sidebar footer state=%{public}s err=%{public}s h=%{public}d',
          this.bodyReady ? 'ready' : 'idle', snapshot.error, next);
      }
      if (this.bodyReady) { this.surfaceState = STATE_READY; }
      return;
    }
    // 命令草稿写回要先于关窗与附件消费：页面可能在同一个快照里同时给出草稿与 closeRequested。
    // 回调是同步 void 的，关窗 / 附件仍按既定逻辑照常处理。
    this.consumeOriginalCommandDraft(snapshot);
    // 侧栏「更多」动作与原版 /file 交接都要先于自动关闭消费：页面可能在同一个快照里同时给出请求与 closeRequested。
    this.consumeSidebarAction(snapshot);
    this.consumeAttachmentRequest(snapshot);
    // 右侧坞的活跃页签 id 与提示 / 菜单一样要跟手：页面切页签时下一拍就换，不等 ready 变化。
    this.applyDockTabMenuSnapshot(snapshot);
    // 浮层 / 菜单字段即使在 ready=false 时也要跟手：原版提示换成原生输入时 ready 可能仍是 false。
    this.applyOverlaySnapshot(snapshot);
    // 全局菜单退出后会上报 ready=false 和 closeRequested=true。先释放浮层，恢复原生工作台的输入。
    // 会话面板的这段通用关闭在它自己的分支之前，必须先做 scope 判断：只有同一会话的
    // closeRequested 才生效；别的会话 / 桥未挂上时的请求既不关闭，也不 return。
    const closeAccepted: boolean = !this.sessionPanelMode() || this.sessionPanelExact(snapshot);
    if (snapshot.closeRequested && closeAccepted && (snapshot.ready || this.overlayMode())) {
      if (!this.closedOnce) {
        this.closedOnce = true;
        this.onClose();
      }
      return;
    }
    // 会话视图走独立早分支：目录、正文闸门与就绪态全由 applyConversationViewsSnapshot 判定，
    // 不再落到下面通用的 catalogReady / surfaceState / sections 更新。
    if (this.conversationViewsMode()) {
      this.applyConversationViewsSnapshot(snapshot);
      return;
    }
    if (this.assistantActionsMode()) {
      this.applyAssistantActionsSnapshot(snapshot);
      return;
    }
    if (this.optionsOverlayMode()) {
      this.applyOptionsOverlaySnapshot(snapshot);
      return;
    }
    if (this.sessionPanelMode()) {
      this.applySessionPanelSnapshot(snapshot);
      return;
    }
    // 通用扩展页只把 `general-extensions-empty` 当可显示结论：ready 时用简单本地化空文案，
    // 其余 ready 仍走通用就绪；未就绪继续隐藏，交给超时兜底。
    if (this.generalExtensionsMode()) {
      if (this.inlineMode()) {
        this.applyGeneralInlineSnapshot(snapshot);
        return;
      }
      this.generalExtensionsEmpty = snapshot.ready && snapshot.error === 'general-extensions-empty';
      if (this.generalExtensionsEmpty) {
        this.bodyReady = false;
        this.surfaceState = STATE_READY;
        return;
      }
    }
    if (this.nativeMenuMode() && this.inlineActionMenuMode() &&
      snapshot.error === 'menu-custom-content') {
      if (!this.inlineMenuLegacyConsumed) {
        this.inlineMenuLegacyConsumed = true;
        this.onInlineMenuLegacy();
      }
      return;
    }
    if (!snapshot.ready) {
      // 第三方菜单独占：空表是第三方菜单的正常结论，**不**退回 `shell-overlay`；
      // 保持原生菜单旧模式，按既有"已就绪但无行"的本地表现承接。
      if (this.nativeMenuMode() && snapshot.error === 'menu-empty' && this.thirdPartyMenuOnly) {
        this.catalogReady = true;
        this.surfaceState = STATE_READY;
        if (!sameDesktopNativePluginSections(this.sections, snapshot.sections)) {
          this.sections = snapshot.sections;
          this.reportSettingsSections();
        }
        if (this.selected !== snapshot.selected) {
          this.selected = snapshot.selected;
        }
        if (this.inlineActionMenuMode() && !this.inlineMenuActionConsumed) {
          this.emitInlineMenuRows([]);
        }
        return;
      }
      // 原版表为空（无菜单可投影）或页面自带自定义内容：自动退回 `shell-overlay`，让原版 React 菜单照常可达。
      if (this.nativeMenuMode() && (snapshot.error === 'menu-empty' || snapshot.error === 'menu-custom-content')
        && !this.originalFallbackOnce) {
        this.originalFallbackOnce = true;
        this.onShowOriginalMenu();
      }
      return;
    }
    // 空注册与「没加载出页面」是两种成因：页面 ready 但一个分区都没注册时留一行，
    // 与上面 about:blank 的成因行配对，冷启日志能一眼分开（S-01）。
    if (snapshot.ready && snapshot.sections.length === 0 && !this.emptyRegistrationLogged) {
      this.emptyRegistrationLogged = true;
      hilog.info(0x0D5A, 'DshPluginDiag', 'ready with empty registration mode=%{public}s', this.mode);
    }
    this.catalogReady = true;
    const closeFocusNeededBefore: boolean = this.commandCloseFocusNeeded();
    this.surfaceState = STATE_READY;
    if (this.cordisPending) { this.cordisPending = false; }
    // 命令卡片在 ready 之前画不出来：首份 ready 快照才是卡片真正可交互的时刻。
    // 若此时没有任何可用行（如原版 /model 空态），把焦点交给原生 Close，物理 Esc 才有落点。
    if (!closeFocusNeededBefore && this.commandCloseFocusNeeded()) {
      this.scheduleMenuFocus();
    }
    if (!sameDesktopNativePluginSections(this.sections, snapshot.sections)) {
      this.sections = snapshot.sections;
      this.reportSettingsSections();
    }
    const moved: boolean = this.selected !== snapshot.selected;
    if (moved) {
      this.selected = snapshot.selected;
      // 页面确认了新的选中 ⇒ 之前"被拒绝"的提示已过期。
      this.notice = '';
    }
    if (this.nativeMenuMode() && this.inlineActionMenuMode() && !this.inlineMenuActionConsumed) {
      this.emitInlineMenuRows(snapshot.menuItems);
    }
  }

  /**
   * 设置模式把页面目录交给宿主：宿主据此把第三方 `settings.section` 镜像进设置导航。
   *
   * 只在本形态上报——其它载体里的 `sections` 是页签 / 视图目录，语义不同。
   * 目录变化同时是「presetSection 现在可否下发」的时机，所以这里顺带重试一次选择。
   */
  private reportSettingsSections(): void {
    if (this.mode !== DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS) { return; }
    this.onSections(this.sections);
    this.applyPresetSection();
  }

  private presetSectionChanged(): void {
    this.presetSectionSent = '';
    this.applyPresetSection();
  }

  /**
   * 设置模式：把选择落到宿主指定的原版分区。
   *
   * 用同源 `runJavaScript` 调页面自己的 `select(id)`（与右侧坞页签、命令菜单同一套桥），
   * 不点 DOM、不合成事件。页面目录里还没有这个 id 时什么都不发——等目录到达那一拍再来。
   */
  private applyPresetSection(): void {
    const target: string = this.presetSection;
    if (this.mode !== DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS || target.length === 0 || target === this.presetSectionSent) {
      return;
    }
    if (!this.alive || !this.readyDoc || !this.controllerAttached || this.sections.length === 0) { return; }
    if (!this.sections.some((row: DesktopNativePluginSection): boolean => row.id === target)) { return; }
    const run: number = this.revision;
    const epoch: number = this.documentEpoch;
    this.presetSectionSent = target;
    const script = `(function(){try{if(window.location.origin!==${JSON.stringify(this.origin)})return false;` +
      `var api=globalThis.__DSHM_NATIVE_PLUGIN_SURFACE__;if(!api||api.mode!=="settings"||` +
      `typeof api.select!=="function")return false;return api.select(${JSON.stringify(target)})===true}` +
      `catch(err){return false}})()`;
    this.controller.runJavaScript(script).then((result: string): void => {
      if (!this.current(run, epoch) || result === 'true') { return; }
      // 页面明确拒绝（分区刚好被卸载）：放开标记，下次目录变化再对一次。
      if (this.presetSectionSent === target) { this.presetSectionSent = ''; }
    }).catch((): void => {
      if (this.presetSectionSent === target) { this.presetSectionSent = ''; }
    });
  }

  private consumeInputTrigger(snapshot: DesktopNativePluginSnapshot): void {
    if (!this.alive || !this.readyDoc || snapshot.sessionId !== this.sessionId) { return; }
    if (snapshot.error === 'missing-session' || snapshot.error === 'input-trigger-session-not-ready') {
      if (this.inputTriggerLastError !== snapshot.error) {
        this.inputTriggerLastError = snapshot.error;
        hilog.error(0x0D5A, 'DshNativePlugin', 'input trigger session bind failed phase=%{public}s',
          snapshot.error);
      }
      this.onInputTriggerRows(this.sessionId, snapshot.inputTriggerRevision, []);
      return;
    }
    if (snapshot.ready) {
      this.surfaceState = STATE_READY;
    }
    if (snapshot.ready && this.inputTriggerTrackRevision !== this.inputTriggerRevision) {
      this.sendInputTriggerUpdate();
    }
    // Startup snapshots intentionally have revision -1 until the native draft is
    // tracked by the bound controller. They may trigger that track above, but
    // candidates and inserts remain exact-revision only.
    if (!snapshot.ready || snapshot.inputTriggerRevision !== this.inputTriggerRevision) { return; }
    this.inputTriggerLastError = '';
    this.onInputTriggerRows(this.sessionId, snapshot.inputTriggerRevision,
      snapshot.menuOpen ? snapshot.menuItems : []);
    if (this.inputTriggerInsertConsumed === snapshot.inputTriggerRevision ||
      snapshot.inputTriggerInsertStart < 0 || snapshot.inputTriggerInsertEnd < snapshot.inputTriggerInsertStart) { return; }
    this.inputTriggerInsertConsumed = snapshot.inputTriggerRevision;
    this.onInputTriggerInsert(this.sessionId, snapshot.inputTriggerRevision,
      snapshot.inputTriggerInsertStart, snapshot.inputTriggerInsertEnd, snapshot.inputTriggerInsertText);
  }

  /**
   * 会话视图正文快照：目录、正文闸门与会话归属一起判定。
   *
   * **会话 id 一致本身不能证明目录已出结论**：文档开始就注入了会话 id，React 注册之前
   * 的启动快照同样带着它，但 `sections` 还空、`ready` 还是 false。若据此清空目录并把外壳
   * 置成就绪，会把"尚未注册"误显示成"没有视图"，还会让启动超时失效（外壳不再停在
   * 加载态，永远等不到失败卡）。
   *
   * 因此目录只在有可信结论时才消费：`ready`、`sections` 非空，或页面明确报告
   * `conversation-views-empty`。首次结论之前保持当前选择器与加载态，交给超时兜底。
   * 一旦目录曾被确认（`catalogReady` 已为真），后续**精确会话**的快照（含之后变空、
   * 被禁用的空目录）都照常同步，选择器跟着清空而不是停在旧条目上；轮询不受影响，
   * 重新启用时下一拍即可恢复。
   *
   * 归属不符（桥尚未挂上 / 别的会话 / 外源空页）时不动目录。正文能否露出只由
   * `bodyReady = 精确会话 && ready` 决定，未就绪或不符时隐藏原版 Web 正文。
   */
  /**
   * 正文槽注册计数上提：只在读到的计数 / 清单与本地不一致时回调一次，避免每轮快照重绘宿主。
   * 会话不匹配（换会话 / 桥未归属）一律回落 0 与空清单，不把旧会话的注册项带过来；
   * 未绑定会话的形态（设置 / 目录引导）照收自身快照的 0。
   */
  private publishChatBodySlots(snapshot: DesktopNativePluginSnapshot): void {
    const sessionBound: boolean = this.sessionId.trim().length === 0 || snapshot.sessionId === this.sessionId;
    const nextCount: number = sessionBound ? snapshot.chatBodySlotCount : 0;
    const nextNames: string[] = sessionBound ? snapshot.chatBodySlotNames : [];
    if (this.chatBodySlotCount !== nextCount ||
      !sameDesktopNativePluginSlotNames(this.chatBodySlotNames, nextNames)) {
      this.chatBodySlotCount = nextCount;
      this.chatBodySlotNames = nextNames.slice();
      this.onChatBodySlots(nextCount, nextNames.slice());
    }
  }

  private applyConversationViewsSnapshot(snapshot: DesktopNativePluginSnapshot): void {
    const exact: boolean = this.sessionId.trim().length > 0 && snapshot.sessionId === this.sessionId;
    // 目录是否已有可信结论；会话 id 一致不算，启动快照同样带着注入的 id。
    const known: boolean = snapshot.ready || snapshot.sections.length > 0 ||
      snapshot.error === 'conversation-views-empty';
    if (exact && (known || this.catalogReady)) {
      if (!sameDesktopNativePluginSections(this.sections, snapshot.sections)) {
        this.sections = snapshot.sections;
      }
      if (this.selected !== snapshot.selected) {
        this.selected = snapshot.selected;
        // 选中随页面清空 ⇒ 之前"被拒绝"的提示也一并过期。
        this.notice = '';
      }
      // 目录已是页面给的已知值（含空目录）：外壳保持就绪，由轮询继续等待正文恢复。
      this.catalogReady = true;
      if (this.surfaceState === STATE_LOADING) {
        this.surfaceState = STATE_READY;
      }
    }
    this.bodyReady = exact && snapshot.ready;
  }

  /**
   * 助手消息插件面：四条互斥结论，且都要求会话与注入值逐字一致。
   *
   * · `assistant-actions-empty`：页面明确说这条消息没有原版操作 ⇒ 显示**原生空态**；
   * · `assistant-actions-stale`：页面说目标已过期 ⇒ 失败卡给出重试 / 关闭；
   * · `assistant-actions-history-failed`：历史读取是可重试失败 ⇒ 立即落普通失败卡（重试 / 关闭）；
   * · `ready && selected === messageId`：真实原版操作内容可见，ArkWeb 才接管这一层。
   *
   * 其余情况（桥未挂上 / 别的消息 / 目标不符）一律隐藏 ArkWeb，保持加载态交给超时，
   * 绝不能把"别的消息的操作"当成这条消息的插件面显示出来。
   */
  private applyAssistantActionsSnapshot(snapshot: DesktopNativePluginSnapshot): void {
    const exactSession: boolean = this.sessionId.trim().length > 0 && snapshot.sessionId === this.sessionId;
    // 节点族（wave4）：按族挂载到独立挂载点，不绑定单条消息目标；闸门只认精确会话。
    // 快照带的 seatNodes / seatSlotNames 随精确会话现读，会话不符一律清空，不带旧会话清单。
    if (this.conversationNodeMode()) {
      if (!exactSession) {
        this.bodyReady = false;
        this.seatNodes = [];
        this.seatSlotNames = [];
        return;
      }
      this.seatNodes = snapshot.seatNodes;
      this.seatSlotNames = snapshot.seatSlotNames;
      if (snapshot.error === 'assistant-actions-empty') {
        this.assistantEmpty = false;
        this.assistantStale = false;
        this.bodyReady = false;
        this.surfaceState = STATE_READY;
        return;
      }
      if (!snapshot.ready) {
        this.bodyReady = false;
        this.assistantEmpty = false;
        return;
      }
      this.assistantEmpty = false;
      this.assistantStale = false;
      this.bodyReady = true;
      this.surfaceState = STATE_READY;
      return;
    }
    const exactTarget: boolean = this.assistantTargetId.length > 0 &&
      snapshot.selected === this.assistantTargetId;
    if (exactSession && exactTarget && snapshot.error === 'assistant-actions-stale') {
      this.assistantEmpty = false;
      this.assistantStale = true;
      this.bodyReady = false;
      this.fail();
      return;
    }
    // 历史读取是可重试失败：不按"过期"处理，立即落普通失败卡（重试 / 关闭，通用文案）。
    if (exactSession && exactTarget && snapshot.error === 'assistant-actions-history-failed') {
      this.assistantEmpty = false;
      this.assistantStale = false;
      this.bodyReady = false;
      this.fail();
      return;
    }
    // 空态同样是页面针对**注入目标**给出的结论：selected 仍须是这条消息，
    // 否则宁可继续隐藏、交给超时，也不把别人的空结论画成这条消息的空态。
    if (exactSession && exactTarget && snapshot.error === 'assistant-actions-empty') {
      this.assistantEmpty = true;
      this.assistantStale = false;
      this.bodyReady = false;
      this.surfaceState = STATE_READY;
      return;
    }
    if (!snapshot.ready || !exactSession || !exactTarget) {
      this.bodyReady = false;
      this.assistantEmpty = false;
      return;
    }
    this.assistantEmpty = false;
    this.assistantStale = false;
    this.bodyReady = true;
    this.surfaceState = STATE_READY;
  }

  /**
   * 会话级选项浮层（原版新会话选项 / 侧栏会话插件详情 / 输入区扩展）：只认**精确会话**，
   * 只有同一会话能决定 ready / empty。
   *
   * · 对应模式的空态标记（`hero-options-empty` / `sidebar-session-details-empty` / `composer-dock-empty`）
   *   且会话一致 ⇒ 显示原生空态（同一块小卡，只换文案）；
   * · `ready` 且会话一致 ⇒ 原版内容可见，ArkWeb 接管这一层；
   * · 会话不符 / 桥未挂上 / 未就绪 ⇒ 隐藏 ArkWeb，保持加载态交给超时。
   *
   * 不允许别的会话用 ready 或空结论影响这一层，避免把旧会话的内容画成新会话的。
   */
  private applyOptionsOverlaySnapshot(snapshot: DesktopNativePluginSnapshot): void {
    const exactSession: boolean = this.sessionId.trim().length > 0 && snapshot.sessionId === this.sessionId;
    const emptyError: string = this.sidebarSessionDetailsMode() ?
      'sidebar-session-details-empty' : this.composerDockMode() ? 'composer-dock-empty' : 'hero-options-empty';
    if (exactSession && snapshot.error === emptyError) {
      this.optionsEmpty = true;
      this.bodyReady = false;
      this.surfaceState = STATE_READY;
      return;
    }
    if (!snapshot.ready || !exactSession) {
      this.bodyReady = false;
      this.optionsEmpty = false;
      return;
    }
    this.optionsEmpty = false;
    this.bodyReady = true;
    this.surfaceState = STATE_READY;
  }

  /**
   * 原版会话面板（嵌入小窗）：只认**精确会话**，只消费 `{ sessionId, ready, closeRequested, error }`。
   *
   * · 会话不符 / 桥未挂上 ⇒ 隐藏正文，保持加载态交给超时，不接受别的会话的结论；
   * · 同一会话且 `ready=false` 并给出 `error` ⇒ 落失败卡（重试 / 关闭），不把空页当就绪；
   * · 同一会话且 `ready=true` ⇒ 原版面板可见，ArkWeb 接管这一层。
   *
   * `closeRequested` 已在 consume 的通用关闭处按同一会话做过 scope 闸门，这里不再重复。
   */
  private applySessionPanelSnapshot(snapshot: DesktopNativePluginSnapshot): void {
    if (!this.sessionPanelExact(snapshot)) {
      this.bodyReady = false;
      return;
    }
    if (!snapshot.ready) {
      this.bodyReady = false;
      if (snapshot.error.length > 0) {
        this.fail();
      }
      return;
    }
    this.bodyReady = true;
    this.surfaceState = STATE_READY;
  }

  /**
   * generalInline 快照：只有页面 ready 才把外壳置成就绪，未 ready 保持当前加载态。
   *
   * · ready 且 `general-extensions-empty` ⇒ 就绪但高度归 0，不画空态 / 加载态，也不可操作；
   * · ready 且页面给出测量值 ⇒ 高 = 严格整数内容高度；0 表示没有测量标记，同样不占位；
   * · 未 ready（含启动快照 / 桥未挂上）⇒ 高度归 0，surfaceState 不动，继续等下一拍或超时。
   *
   * 1vp 探测与不可见 / 不命中由 inlineLayoutHeight / inlineInteractive 统一判断；
   * 失败时高度归 0，重进设置分区会重新挂载本组件。
   */
  private applyGeneralInlineSnapshot(snapshot: DesktopNativePluginSnapshot): void {
    if (!snapshot.ready) {
      this.generalExtensionsEmpty = false;
      this.bodyReady = false;
      if (this.generalInlineHeight !== 0) {
        this.generalInlineHeight = 0;
      }
      return;
    }
    this.surfaceState = STATE_READY;
    if (snapshot.error === 'general-extensions-empty') {
      this.generalExtensionsEmpty = true;
      this.bodyReady = false;
      if (this.generalInlineHeight !== 0) {
        this.generalInlineHeight = 0;
      }
      return;
    }
    this.generalExtensionsEmpty = false;
    this.catalogReady = true;
    this.bodyReady = true;
    if (this.generalInlineHeight !== snapshot.contentHeight) {
      this.generalInlineHeight = snapshot.contentHeight;
    }
  }

  /** 原生菜单 / 原版浮层的状态同步：只在实际变化时写 @State，避免每 900ms 一次全树重绘。 */
  private applyOverlaySnapshot(snapshot: DesktopNativePluginSnapshot): void {
    const wasVisible: boolean = this.menuRowsVisible();
    const wasCloseNeeded: boolean = this.commandCloseFocusNeeded();
    if (this.menuOpen !== snapshot.menuOpen) {
      this.menuOpen = snapshot.menuOpen;
    }
    if (!sameDesktopNativePluginMenuItems(this.menuItems, snapshot.menuItems)) {
      this.menuItems = snapshot.menuItems;
      this.pruneMenuPath();
    }
    if (this.overlayVisible !== snapshot.overlayVisible) {
      this.overlayVisible = snapshot.overlayVisible;
    }
    if (this.overlayInteractive !== snapshot.overlayInteractive) {
      this.overlayInteractive = snapshot.overlayInteractive;
    }
    if (!sameToastActionRegions(this.overlayActionRegions, snapshot.overlayActionRegions)) {
      this.overlayActionRegions = snapshot.overlayActionRegions;
    }
    // 页面投影可能出现得比"打开菜单"早（同步空表 / 先给模型后开弹层）：两边任一为真即算打开。
    const nowVisible: boolean = this.menuRowsVisible();
    if (nowVisible && !wasVisible) {
      this.menuPath = [];
      this.menuFocus = '';
      this.scheduleMenuFocus();
    } else if (!nowVisible && this.menuPath.length > 0) {
      this.menuPath = [];
      this.menuFocus = '';
    }
    // 已打开的命令菜单整体换成"只剩禁用行"时 menuOpen 可能仍为 true，上面的可见性没有变化；
    // 这里单独识别"可用行 → 无可用行"的切换（且菜单仍在显示），把焦点交给命令卡片上的 Close。
    if (nowVisible && !wasCloseNeeded && this.commandCloseFocusNeeded()) {
      this.scheduleMenuFocus();
    }
  }

  /**
   * 侧栏 / 右侧「更多」的一次性动作交接：只认 sidebar-more / right-guide-more、同源当前文档、
   * 与注入值完全一致的会话。right-guide-more 额外要求注入与上报都非空（左侧仍允许空串）。
   * 动作只接受 `browse-plugins` / `create-plugin`；create 的草稿必须在解析处已净化且 ≤4096。
   * 观察到请求即标记已消费（挂载周期内不再重放），校验不过只丢弃、绝不回调。
   */
  private consumeSidebarAction(snapshot: DesktopNativePluginSnapshot): void {
    if (this.sidebarActionConsumed || !this.sidebarMoreMode() || snapshot.sidebarAction.length === 0) {
      return;
    }
    this.sidebarActionConsumed = true;
    if (!this.alive || !this.readyDoc) {
      return;
    }
    const session: string = snapshot.sessionId;
    if (desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_RIGHT_GUIDE_MORE &&
      (this.sessionId.length === 0 || session.length === 0)) {
      return;
    }
    if (session !== this.sessionId) {
      return;
    }
    if (this.origin.length === 0 || this.origin !== desktopNativePluginOrigin(this.launchUrl) ||
      !this.acceptDocument(this.controller.getUrl())) {
      return;
    }
    if (snapshot.sidebarAction === DESKTOP_NATIVE_PLUGIN_SIDEBAR_ACTION_BROWSE) {
      this.onSidebarAction(DESKTOP_NATIVE_PLUGIN_SIDEBAR_ACTION_BROWSE, '', session);
      return;
    }
    if (snapshot.sidebarAction === DESKTOP_NATIVE_PLUGIN_SIDEBAR_ACTION_CREATE &&
      snapshot.sidebarPrompt.length <= MAX_SIDEBAR_PROMPT_CHARS) {
      this.onSidebarAction(DESKTOP_NATIVE_PLUGIN_SIDEBAR_ACTION_CREATE, snapshot.sidebarPrompt, session);
    }
  }

  /**
   * 命令菜单的草稿写回交接：只认 command-menu、同源已就绪文档、与注入值完全一致的会话。
   * 闸门与 `/file` 同源（alive / readyDoc / 会话逐字相等 / origin 与当前文档都同源）；
   * 观察到请求即标记已消费（挂载周期内不再重放），校验不过只丢弃、绝不回调。
   */
  private consumeOriginalCommandDraft(snapshot: DesktopNativePluginSnapshot): void {
    if (this.commandDraftConsumed || !this.commandMenuMode() || snapshot.commandDraftKind.length === 0) {
      return;
    }
    this.commandDraftConsumed = true;
    if (!this.alive || !this.readyDoc) {
      return;
    }
    const session: string = snapshot.sessionId;
    if (this.sessionId.length === 0 || session.length === 0 || session !== this.sessionId) {
      return;
    }
    if (this.origin.length === 0 || this.origin !== desktopNativePluginOrigin(this.launchUrl) ||
      !this.acceptDocument(this.controller.getUrl())) {
      return;
    }
    this.onOriginalCommandDraft(session, snapshot.commandDraftKind, snapshot.commandDraftText,
      snapshot.commandDraftContinue);
  }

  /**
   * 原版 `/file` 的一次性交接：只认 command-menu、同源已就绪文档、与注入值完全一致的会话。
   * 一旦观察到请求即标记已消费（挂载周期内不再重放），校验不过只丢弃、绝不回调。
   */
  private consumeAttachmentRequest(snapshot: DesktopNativePluginSnapshot): void {
    if (this.attachmentRequestConsumed || !this.commandMenuMode() || !snapshot.attachmentRequested) {
      return;
    }
    this.attachmentRequestConsumed = true;
    if (!this.alive || !this.readyDoc) {
      return;
    }
    const session: string = snapshot.sessionId;
    if (this.sessionId.length === 0 || session.length === 0 || session !== this.sessionId) {
      return;
    }
    if (this.origin.length === 0 || this.origin !== desktopNativePluginOrigin(this.launchUrl) ||
      !this.acceptDocument(this.controller.getUrl())) {
      return;
    }
    this.onPickOriginalAttachment(session);
  }

  /**
   * file-actions 行内模式的行交接：引用或逐字段相同即不再回调（含空表，空表只在由
   * 非空变空时发一次，让父级收起弹层）。页面行模型来自受验证的同源快照，顺序原样保留。
   */
  private emitInlineMenuRows(rows: DesktopNativePluginMenuItem[]): void {
    if (rows === this.inlineMenuRowsEmitted ||
      sameDesktopNativePluginMenuItems(this.inlineMenuRowsEmitted, rows)) {
      return;
    }
    this.inlineMenuRowsEmitted = rows;
    this.onInlineMenuRows(rows);
  }

  /**
   * file-actions 行内模式的失败出口：只通知父级并请求关闭（挂载周期内最多一次），
   * 不画任何原生失败卡、不写 `notice`，避免在行内形态里抢走原版 Toast / Modal。
   */
  private failInlineMenu(message: string): void {
    if (!this.inlineActionMenuMode() || this.closedOnce) {
      return;
    }
    this.closedOnce = true;
    this.onInlineMenuFailure(message.length > 0 ? message :
      this.text($r('app.string.desktop_native_plugin_surface_select_failed')));
    this.onClose();
  }

  /**
   * 右侧坞页签 id：**每一份受验证的同源快照**都同步一次（含 ready=false 的提示态），
   * 页面没有活跃页签时归为空串，按钮随之消失；其它宿主形态不消费这个字段。
   */
  private applyDockTabMenuSnapshot(snapshot: DesktopNativePluginSnapshot): void {
    if (desktopNativePluginSurfaceMode(this.mode) !== DESKTOP_NATIVE_PLUGIN_MODE_RIGHT_DOCK) {
      return;
    }
    const tabId: string = snapshot.ready && snapshot.sessionId === this.sessionId ? snapshot.dockTabMenuId : '';
    if (this.dockTabMenuId !== tabId) {
      this.dockTabMenuId = tabId;
    }
  }

  /** 「当前页签菜单」是否出现：仅右侧坞、已就绪，且快照给过非空的活跃页签 id。 */
  private dockTabMenuVisible(): boolean {
    return desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_RIGHT_DOCK &&
      this.surfaceState === STATE_READY && this.dockTabMenuId.length > 0;
  }

  /**
   * 页签菜单脚本：必须仍是同源**顶层**文档，且页面暴露了 `openTabMenu`。
   * 会话与页签 id 都经 JSON.stringify 注入，不拼接任何原始文本。
   */
  private openTabMenuScript(tabId: string): string {
    const origin: string = JSON.stringify(this.origin);
    return `(function () {
      try {
        if (window !== window.top) { return false; }
        if (window.location.origin !== ${origin}) { return false; }
        var api = window.top.__DSHM_NATIVE_PLUGIN_SURFACE__;
        if (!api || typeof api.openTabMenu !== "function") { return false; }
        return api.openTabMenu(${JSON.stringify(this.sessionId)}, ${JSON.stringify(tabId)}) === true;
      } catch (err) {
        return false;
      }
    })()`;
  }

  /**
   * 右侧坞标题行的「当前页签菜单」：把最近一次受验证快照里的活跃页签 id 交回原版页面，
   * 由页面自己的 `openTabMenu` 打开原版菜单；这里只转发，不重算 id、不加代理。
   */
  private openDockTabMenu(): void {
    if (!this.alive || !this.readyDoc || !this.dockTabMenuVisible() || this.dockTabMenuId.length === 0) {
      return;
    }
    const tabId: string = this.dockTabMenuId;
    const run: number = this.revision;
    const epoch: number = this.documentEpoch;
    this.controller.runJavaScript(this.openTabMenuScript(tabId)).then((result: string): void => {
      if (!this.current(run, epoch)) {
        return;
      }
      if (result === 'true') {
        this.notice = '';
      } else {
        this.notice = this.text($r('app.string.desktop_native_plugin_surface_select_failed'));
      }
    }).catch((): void => {
      if (!this.current(run, epoch)) {
        return;
      }
      this.notice = this.text($r('app.string.desktop_native_plugin_surface_select_failed'));
    });
  }

  /** 原生行是否可见：页面投影有行且没有原版浮层盖住，或页面明确说菜单打开。 */
  private menuRowsVisible(): boolean {
    if (this.menuOpen) {
      return true;
    }
    return this.menuItems.length > 0 && !this.overlayVisible;
  }

  /** 原生菜单卡片是否要出现：有行就画菜单；一行没有但页面已就绪时只保留兜底控件。 */
  private nativeMenuVisible(): boolean {
    if (this.surfaceState !== STATE_READY || this.overlayVisible) {
      return false;
    }
    return this.menuRowsVisible() || this.menuItems.length === 0;
  }

  /**
   * 命令投影只在就绪后露出原生行；原版确认弹层期间让出整页给页面。
   *
   * 选中后原版菜单先关、原版提示 / 弹窗尚未上屏的这段空窗里 `menuOpen=false`
   * 且没有任何行：此时不能再画那块只剩空态文案 + Close 的卡片，否则会闪一下
   * 原生卡并把焦点抢给 Close；让位给即将接管的原版 modal / Cancel。
   * 原版 `/model` 的"已就绪但全是禁用行"仍算打开（`menuOpen` 为真或仍有行），
   * 卡片、Close 行与 Esc 行为都保留。
   */
  private commandMenuVisible(): boolean {
    if (!this.commandMenuMode() || this.surfaceState !== STATE_READY || this.overlayVisible) {
      return false;
    }
    return this.menuOpen || this.menuItems.length > 0;
  }

  private choose(id: string, onFailure?: (message: string) => void): void {
    const failedText: string = this.text($r('app.string.desktop_native_plugin_surface_select_failed'));
    if (!this.alive || !this.readyDoc || id.length === 0 || id === this.selected) {
      if (onFailure !== undefined) {
        onFailure(failedText);
      }
      return;
    }
    const run: number = this.revision;
    const epoch: number = this.documentEpoch;
    this.controller.runJavaScript(this.selectScript(id)).then((result: string): void => {
      if (!this.current(run, epoch)) {
        return;
      }
      if (result !== 'true') {
        this.notice = failedText;
        if (onFailure !== undefined) {
          onFailure(failedText);
        }
      } else {
        this.notice = '';
        this.selected = id;
      }
    }).catch((): void => {
      if (!this.current(run, epoch)) {
        return;
      }
      this.notice = failedText;
      if (onFailure !== undefined) {
        onFailure(failedText);
      }
    });
  }

  /**
   * 重试使用控制器重新加载当前宿主。
   */
  private reload(): void {
    this.restart();
  }

  private fail(): void {
    this.inputOverlayTimeoutWhileHidden = false;
    this.stop();
    this.documentEpoch++;
    this.revision++;
    this.busy = false;
    this.readyDoc = false;
    this.origin = '';
    this.shellUrl = 'about:blank';
    this.blankReason = 'load-failed';
    this.emptyRegistrationLogged = false;
    this.catalogReady = false;
    this.bodyReady = false;
    this.assistantEmpty = false;
    this.bridgeDeadline = 0;
    this.generalExtensionsEmpty = false;
    this.generalInlineHeight = 0;
    this.sections = [];
    this.selected = '';
    this.dockTabMenuId = '';
    this.menuOpen = false;
    this.menuItems = [];
    this.overlayVisible = false;
    this.overlayInteractive = false;
    this.overlayActionRegions = [];
    this.menuPath = [];
    this.menuFocus = '';
    this.menuHover = '';
    this.originalFallbackOnce = false;
    this.surfaceState = STATE_FAILED;
    this.cancelInputOverlayRecovery(true);
    // 宿主已不可用：侧槽令牌作废、预留位收回，原生输入区不留一块点不到的空白。
    this.inputOverlayRightCaptureToken = '';
    this.publishInputOverlayRightWidth(0);
    this.publishInputOverlayLeftWidth(0);
    if ((this.fileViewerMode() || this.inlineActionMenuMode()) && !this.closedOnce) {
      this.closedOnce = true;
      this.onClose();
    }
  }

  private text(res: Resource): string {
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(res.id) ?? '';
  }

  private menuRowId(id: string): string {
    return 'desktopNativePluginMenuRow-' + id;
  }

  /**
   * 按 id 从当前 @State 菜单模型取回一行。
   * ForEach 的行键只按 id 复用，行内 label / 快捷键因此通过 id 读回**实时**模型，
   * 快照换新时能重绘而不换键、不丢键盘焦点。
   */
  private menuItemById(id: string): DesktopNativePluginMenuItem | undefined {
    for (let i = 0; i < this.menuItems.length; i++) {
      if (this.menuItems[i].id === id) {
        return this.menuItems[i];
      }
    }
    return undefined;
  }

  /** 行的实时 label（与快照解析同一套净化 / 截断边界）；id 已消失时退回调用方给的快照值。 */
  private menuRowLabel(id: string, fallbackLabel: string): string {
    const live: DesktopNativePluginMenuItem | undefined = this.menuItemById(id);
    return safeDesktopNativePluginLabel(live !== undefined ? live.label : fallbackLabel, id);
  }

  /** 行的实时键帽提示；原版没有给出时为空串，调用方据此不渲染。 */
  private menuShortcutLabel(id: string): string {
    const live: DesktopNativePluginMenuItem | undefined = this.menuItemById(id);
    if (live === undefined || !live.commandId) {
      return live?.shortcutLabel ?? '';
    }
    const native = this.nativeShortcutRows.find((row: DesktopShortcutRow): boolean => row.id === live.commandId);
    if (native === undefined) {
      return live.shortcutLabel;
    }
    return native.occupiedBy ? '' : desktopShortcutLabels(native.binding).join(' + ');
  }

  /** 当前浏览层级的父 id；空串即顶层。 */
  private currentMenuParent(): string {
    return this.menuPath.length === 0 ? '' : this.menuPath[this.menuPath.length - 1];
  }

  /**
   * 当前层级的可见行：按页面给出的顺序取 `parentId` 命中的项。
   * 顶层 = `parentId` 为空 / 指向不存在的父（孤儿行不能消失）。
   */
  private currentMenuItems(): DesktopNativePluginMenuItem[] {
    const parent: string = this.currentMenuParent();
    const known: Set<string> = new Set<string>();
    for (let i = 0; i < this.menuItems.length; i++) {
      known.add(this.menuItems[i].id);
    }
    const rows: DesktopNativePluginMenuItem[] = [];
    for (let i = 0; i < this.menuItems.length; i++) {
      const item: DesktopNativePluginMenuItem = this.menuItems[i];
      const orphan: boolean = item.parentId.length === 0 || !known.has(item.parentId);
      if (parent.length === 0 ? orphan : item.parentId === parent) {
        rows.push(item);
      }
    }
    return rows;
  }

  /** 菜单模型换新后，丢掉已经消失的父级，避免停在空层级。 */
  private pruneMenuPath(): void {
    if (this.menuPath.length === 0) {
      return;
    }
    const known: Set<string> = new Set<string>();
    for (let i = 0; i < this.menuItems.length; i++) {
      known.add(this.menuItems[i].id);
    }
    let keep: number = this.menuPath.length;
    while (keep > 0 && !known.has(this.menuPath[keep - 1])) {
      keep--;
    }
    if (keep !== this.menuPath.length) {
      this.menuPath = this.menuPath.slice(0, keep);
    }
  }

  private activateMenuRow(item: DesktopNativePluginMenuItem): void {
    if (item.disabled) {
      return;
    }
    if (item.hasChildren) {
      this.enterMenu(item);
      return;
    }
    // 只对叶子行回传 id；父行只做原生层级浏览。
    this.choose(item.id);
  }

  private enterMenu(item: DesktopNativePluginMenuItem): void {
    if (item.disabled || !item.hasChildren) {
      return;
    }
    this.menuPath = this.menuPath.concat([item.id]);
    this.menuFocus = '';
    this.menuHover = '';
    this.scheduleMenuFocus();
  }

  private backMenu(): void {
    if (this.menuPath.length === 0) {
      return;
    }
    this.menuPath = this.menuPath.slice(0, this.menuPath.length - 1);
    this.menuFocus = '';
    this.menuHover = '';
    this.scheduleMenuFocus();
  }

  private requestMenuFocus(id: string): boolean {
    try {
      const focus = this.getUIContext().getFocusController();
      focus.requestFocus(id);
      // 命令投影的 ArkWeb 即使 opacity=0、hitTest=None 仍可能持有键盘目标；
      // 沿用工作台既有的显式激活，让物理键真正落到原生行 / Close 上。其它形态不改原行为。
      if (this.commandMenuMode()) {
        focus.activate(true, false);
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  /** 当前层级是否还有可聚焦的行。 */
  private currentMenuHasEnabledRow(): boolean {
    const rows: DesktopNativePluginMenuItem[] = this.currentMenuItems();
    for (let i = 0; i < rows.length; i++) {
      if (!rows[i].disabled) {
        return true;
      }
    }
    return false;
  }

  /** 命令卡片是否要把焦点交给原生 Close：卡片可见且当前层级没有可用行。 */
  private commandCloseFocusNeeded(): boolean {
    return this.commandMenuVisible() && !this.currentMenuHasEnabledRow();
  }

  /** 打开菜单 / 换层后把焦点放到第一行可用的行；原版弹窗接管输入时不抢焦点。 */
  private scheduleMenuFocus(): void {
    // 行内形态没有原生行 / Close，焦点必须留在原版 Web（Toast / Modal）一侧。
    if (this.inlineActionMenuMode()) {
      return;
    }
    setTimeout((): void => {
      if (!this.alive || (this.overlayVisible && this.overlayInteractive) ||
        (!this.menuRowsVisible() && !this.commandMenuMode())) {
        return;
      }
      const rows: DesktopNativePluginMenuItem[] = this.currentMenuItems();
      for (let i = 0; i < rows.length; i++) {
        if (!rows[i].disabled) {
          this.requestMenuFocus(this.menuRowId(rows[i].id));
          return;
        }
      }
      // 命令投影没有可用行时（例如原版 /model 的空态只剩禁用行，menuOpen 仍可能为 true），
      // 没有行能承接按键；把焦点交给原生 Close，物理返回键 / Esc 才有落点。
      if (this.commandMenuVisible()) {
        this.requestMenuFocus('desktopNativePluginCommandClose');
      }
    }, 80);
  }

  /** 命令卡片 Close 行的按键：Enter / 空格 / Esc 都请求宿主关闭。 */
  private commandCloseKey(event: KeyEvent): boolean {
    if (event.type !== KeyType.Down || event.metaKey === 1) {
      return false;
    }
    const key: number = event.keyCode;
    if (key === KeyCode.KEYCODE_ESCAPE || key === KeyCode.KEYCODE_ENTER ||
      key === KeyCode.KEYCODE_NUMPAD_ENTER || key === KeyCode.KEYCODE_SPACE) {
      this.onClose();
      event.stopPropagation();
      return true;
    }
    return false;
  }

  private menuKey(event: KeyEvent, item: DesktopNativePluginMenuItem, index: number): boolean {
    if (event.type !== KeyType.Down || event.metaKey === 1 ||
      event.getModifierKeyState?.(['Ctrl']) === true || event.getModifierKeyState?.(['Alt']) === true) {
      return false;
    }
    const key: number = event.keyCode;
    if (key === KeyCode.KEYCODE_ENTER || key === KeyCode.KEYCODE_NUMPAD_ENTER ||
      key === KeyCode.KEYCODE_SPACE) {
      this.activateMenuRow(item);
      event.stopPropagation();
      return true;
    }
    if (key === KeyCode.KEYCODE_DPAD_RIGHT && item.hasChildren) {
      this.enterMenu(item);
      event.stopPropagation();
      return true;
    }
    if (key === KeyCode.KEYCODE_ESCAPE || key === KeyCode.KEYCODE_DPAD_LEFT) {
      if (this.menuPath.length > 0) {
        this.backMenu();
        event.stopPropagation();
        return true;
      }
      // 顶层 Esc / 左键交回宿主：宿主负责销毁整个浮层。
      return false;
    }
    if (key !== KeyCode.KEYCODE_DPAD_UP && key !== KeyCode.KEYCODE_DPAD_DOWN &&
      key !== KeyCode.KEYCODE_MOVE_HOME && key !== KeyCode.KEYCODE_MOVE_END) {
      return false;
    }
    const rows: DesktopNativePluginMenuItem[] = this.currentMenuItems();
    if (rows[index] === undefined || rows[index].id !== item.id || item.disabled) {
      return false;
    }
    const enabled: number[] = [];
    for (let i = 0; i < rows.length; i++) {
      if (!rows[i].disabled) {
        enabled.push(i);
      }
    }
    if (enabled.length === 0) {
      return false;
    }
    let position: number = 0;
    for (let i = 0; i < enabled.length; i++) {
      if (enabled[i] === index) {
        position = i;
        break;
      }
    }
    let next: number = position;
    if (key === KeyCode.KEYCODE_DPAD_DOWN) {
      next = (position + 1) % enabled.length;
    } else if (key === KeyCode.KEYCODE_DPAD_UP) {
      next = (position + enabled.length - 1) % enabled.length;
    } else if (key === KeyCode.KEYCODE_MOVE_HOME) {
      next = 0;
    } else {
      next = enabled.length - 1;
    }
    if (!this.requestMenuFocus(this.menuRowId(rows[enabled[next]].id))) {
      return false;
    }
    event.stopPropagation();
    return true;
  }

  /** 兜底控件 / 返回行的键盘激活（Enter、空格）。 */
  private menuActivationKey(event: KeyEvent, run: () => void): boolean {
    if (event.type !== KeyType.Down || event.metaKey === 1) {
      return false;
    }
    const key: number = event.keyCode;
    if (key === KeyCode.KEYCODE_ENTER || key === KeyCode.KEYCODE_NUMPAD_ENTER ||
      key === KeyCode.KEYCODE_SPACE) {
      run();
      event.stopPropagation();
      return true;
    }
    return false;
  }

  /**
   * 标题栏文案：**只用原生常量**。
   *
   * 【为什么主区面板不复用页面 label】页面（尤其第三方插件）能改 label，若把它当标题，
   * 就等于允许页面伪造原生外壳的标题。分区按钮用净化后的 label，标题始终由宿主决定。
   */
  private headerRes(): Resource {
    const mode: string = desktopNativePluginSurfaceMode(this.mode);
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_RIGHT_DOCK) {
      return $r('app.string.desktop_native_plugin_dock_title');
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_MAIN_PANEL) {
      return $r('app.string.desktop_native_plugin_main_title');
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_VIEWS) {
      return $r('app.string.desktop_native_plugin_conversation_views_title');
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_SESSION_HEADER) {
      return $r('app.string.desktop_native_plugin_session_title');
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_PLUGIN_CONFIG) {
      return $r('app.string.desktop_plugin_detail_stock_config');
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_MENU) {
      return $r('app.string.desktop_native_plugin_commands_title');
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_ASSISTANT_RENDER) {
      return $r('app.string.desktop_reply_original_render');
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_BEFORE) {
      return $r('app.string.desktop_native_plugin_user_before_title');
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_ASSISTANT_ACTIONS) {
      return $r('app.string.desktop_native_plugin_assistant_actions_title');
    }
    if (this.actionCardMode()) {
      return $r('app.string.desktop_native_plugin_shell_title');
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_HERO_OPTIONS) {
      return $r('app.string.desktop_native_plugin_hero_options_title');
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_SESSION_DETAILS) {
      return $r('app.string.desktop_native_plugin_sidebar_session_details_title');
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_SESSION_PANEL) {
      return $r('app.string.desktop_native_plugin_session_panel_title');
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_DOCK) {
      return $r('app.string.desktop_native_plugin_composer_dock_title');
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_GENERAL_EXTENSIONS) {
      return $r('app.string.desktop_native_plugin_general_extensions');
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_SHELL_OVERLAY ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_NATIVE_MENU || this.sidebarMoreMode() ||
      this.conversationNodeMode()) {
      return $r('app.string.desktop_native_plugin_shell_title');
    }
    return $r('app.string.desktop_native_plugin_surface_title');
  }

  private loadingRes(): Resource {
    const mode: string = desktopNativePluginSurfaceMode(this.mode);
    if (this.cordisPending) {
      // 目标插件的客户端页还没挂上：给的是"等它自己注册"的口径，不是普通加载文案。
      return $r('app.string.desktop_cordis_client_pending');
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_MAIN_PANEL ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_VIEWS) {
      return $r('app.string.desktop_native_plugin_main_loading');
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_SESSION_HEADER) {
      return $r('app.string.desktop_native_plugin_session_loading');
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_MENU) {
      return $r('app.string.desktop_native_plugin_commands_loading');
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_ASSISTANT_ACTIONS ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_ASSISTANT_RENDER ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_BEFORE ||
      this.conversationNodeMode() ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_HERO_OPTIONS ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_SESSION_DETAILS ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_SESSION_PANEL ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_DOCK) {
      return $r('app.string.desktop_native_plugin_shell_loading');
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_SHELL_OVERLAY ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_NATIVE_MENU || this.sidebarMoreMode()) {
      return $r('app.string.desktop_native_plugin_shell_loading');
    }
    return $r('app.string.desktop_native_plugin_surface_loading');
  }

  private unavailableRes(): Resource {
    const mode: string = desktopNativePluginSurfaceMode(this.mode);
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_MAIN_PANEL ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_VIEWS) {
      return $r('app.string.desktop_native_plugin_main_unavailable');
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_SESSION_HEADER) {
      return $r('app.string.desktop_native_plugin_session_unavailable');
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_MENU) {
      return $r('app.string.desktop_native_plugin_commands_unavailable');
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_ASSISTANT_ACTIONS ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_ASSISTANT_RENDER ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_BEFORE ||
      this.conversationNodeMode() ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_HERO_OPTIONS ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_SESSION_DETAILS ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_SESSION_PANEL ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_DOCK) {
      return $r('app.string.desktop_native_plugin_shell_unavailable');
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_SHELL_OVERLAY ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_NATIVE_MENU || this.sidebarMoreMode()) {
      return $r('app.string.desktop_native_plugin_shell_unavailable');
    }
    return $r('app.string.desktop_native_plugin_surface_unavailable');
  }

  private failedRes(): Resource {
    const mode: string = desktopNativePluginSurfaceMode(this.mode);
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_MAIN_PANEL ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_VIEWS) {
      return $r('app.string.desktop_native_plugin_main_failed');
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_SESSION_HEADER) {
      return $r('app.string.desktop_native_plugin_session_failed');
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_MENU) {
      return $r('app.string.desktop_native_plugin_commands_failed');
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_BEFORE) {
      return $r('app.string.desktop_native_plugin_shell_failed');
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_ASSISTANT_ACTIONS ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_ASSISTANT_RENDER ||
      this.conversationNodeMode()) {
      return this.assistantStale ?
        $r('app.string.desktop_native_plugin_assistant_actions_stale') :
        $r('app.string.desktop_native_plugin_shell_failed');
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_HERO_OPTIONS ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_SESSION_DETAILS ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_SESSION_PANEL ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_DOCK) {
      return $r('app.string.desktop_native_plugin_shell_failed');
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_SHELL_OVERLAY ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_NATIVE_MENU || this.sidebarMoreMode()) {
      return $r('app.string.desktop_native_plugin_shell_failed');
    }
    return $r('app.string.desktop_native_plugin_surface_failed');
  }

  private emptyRes(): Resource {
    const mode: string = desktopNativePluginSurfaceMode(this.mode);
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_FILE_ACTIONS) {
      return $r('app.string.desktop_native_plugin_file_actions_empty');
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_MENU) {
      return $r('app.string.desktop_native_plugin_commands_empty');
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_BEFORE) {
      return $r('app.string.desktop_native_plugin_user_before_empty');
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_ASSISTANT_ACTIONS ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_ASSISTANT_RENDER ||
      this.conversationNodeMode()) {
      return $r('app.string.desktop_native_plugin_assistant_actions_empty');
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_HERO_OPTIONS) {
      return $r('app.string.desktop_native_plugin_hero_options_empty');
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_SESSION_DETAILS) {
      return $r('app.string.desktop_native_plugin_sidebar_session_details_empty');
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_DOCK) {
      return $r('app.string.desktop_native_plugin_composer_dock_empty');
    }
    return mode === DESKTOP_NATIVE_PLUGIN_MODE_MAIN_PANEL ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_VIEWS ?
      $r('app.string.desktop_native_plugin_main_empty') : $r('app.string.desktop_native_plugin_surface_empty');
  }

  /** 助手消息没有原版可执行内容时的**原生空态**：沿用同一块沉浸外壳，只给结论与关闭。 */
  @Builder
  private assistantEmptyCard() {
    Column() {
      Column({ space: 10 }) {
        Text(this.emptyRes())
          .fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary')).textAlign(TextAlign.Center)
        Button($r('app.string.desktop_native_plugin_shell_close'), { buttonStyle: ButtonStyleMode.NORMAL })
          .key('desktopNativePluginAssistantEmptyClose').height(32).fontSize(Fs.CAPTION).focusOnTouch(false)
          .constraintSize({ minWidth: 64 }).padding({ left: 12, right: 12 }).borderRadius(Radius.S)
          .backgroundColor(Color.Transparent).border({ width: 0.5, color: $r('app.color.workspace_border') })
          .fontColor($r('sys.color.font_primary')).onClick((): void => { this.onClose(); })
      }
      .width('86%').constraintSize({ minWidth: 220, maxWidth: 320 })
      .padding({ left: 16, right: 16, top: 16, bottom: 16 }).borderRadius(DESKTOP_RADIUS_XL)
      // 空态卡与菜单同档：WebUI 的浮层材料是 --dsw-menu-surface-fill（半透明）叠
      // --dsw-menu-backdrop-filter 的模糊，描边 0.5px、阴影取 elevation-prominent 色档。
      .backgroundColor($r('app.color.desktop_surface_menu_fill'))
      .backdropBlur(DESKTOP_MENU_BLUR)
      .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })
      .shadow({ radius: 20, offsetX: 0, offsetY: DESKTOP_ELEVATION_PANEL_OFFSET_Y,
        color: $r('app.color.desktop_surface_shadow_prominent') })
      .accessibilityDescription(this.headerRes())
    }
    .width('100%').height('100%').justifyContent(FlexAlign.Center).alignItems(HorizontalAlign.Center)
    .hitTestBehavior(HitTestMode.Transparent)
  }

  /**
   * 全局浮层的加载 / 失败态：一块有界、可关闭的卡片，四周留空让原生工作台照常接收点击。
   * 卡片外层的 100% 容器用 `HitTestMode.Transparent`（子节点照常响应，不阻塞下层兄弟）。
   */
  @Builder
  private shellStateCard() {
    if (this.assistantActionsMode() && this.assistantEmpty) {
      this.assistantEmptyCard()
    } else if (this.optionsOverlayMode() && this.optionsEmpty) {
      this.assistantEmptyCard()
    } else if (this.surfaceState !== STATE_READY) {
      Column() {
        Column({ space: 10 }) {
          if (this.surfaceState === STATE_LOADING) {
            Progress({ value: 25, total: 100, type: ProgressType.Linear }).width(140)
          }
          Text(this.surfaceState === STATE_UNAVAILABLE ? this.unavailableRes() :
            this.surfaceState === STATE_FAILED ? this.failedRes() : this.loadingRes())
            .fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary')).textAlign(TextAlign.Center)
          if (this.surfaceState === STATE_UNAVAILABLE) {
            Text($r('app.string.desktop_native_plugin_surface_origin'))
              .fontSize(Fs.MICRO).fontColor($r('sys.color.font_tertiary')).textAlign(TextAlign.Center)
          }
          Row({ space: 8 }) {
            if (this.surfaceState === STATE_FAILED) {
              Button($r('app.string.desktop_native_plugin_surface_retry'), { buttonStyle: ButtonStyleMode.NORMAL })
                .key('desktopNativePluginShellRetry').height(32).fontSize(Fs.CAPTION).focusOnTouch(false)
                .constraintSize({ minWidth: 64 }).padding({ left: 12, right: 12 }).borderRadius(Radius.S)
                .backgroundColor(Color.Transparent).border({ width: 0.5, color: $r('app.color.workspace_border') })
                .fontColor($r('sys.color.font_primary')).onClick((): void => { this.reload(); })
            }
            Button($r('app.string.desktop_native_plugin_shell_close'), { buttonStyle: ButtonStyleMode.NORMAL })
              .key('desktopNativePluginShellClose').height(32).fontSize(Fs.CAPTION).focusOnTouch(false)
              .constraintSize({ minWidth: 64 }).padding({ left: 12, right: 12 }).borderRadius(Radius.S)
              .backgroundColor(Color.Transparent).border({ width: 0.5, color: $r('app.color.workspace_border') })
              .fontColor($r('sys.color.font_primary')).onClick((): void => { this.onClose(); })
          }
        }
        .width('86%').constraintSize({ minWidth: 220, maxWidth: 320 })
        .padding({ left: 16, right: 16, top: 16, bottom: 16 }).borderRadius(DESKTOP_RADIUS_XL)
        .backgroundColor($r('app.color.desktop_surface_menu_fill'))
        .backdropBlur(DESKTOP_MENU_BLUR)
        .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })
        .shadow({ radius: 20, offsetX: 0, offsetY: DESKTOP_ELEVATION_PANEL_OFFSET_Y,
          color: $r('app.color.desktop_surface_shadow_prominent') })
        .accessibilityDescription(this.headerRes())
      }
      .width('100%').height('100%').justifyContent(FlexAlign.Center).alignItems(HorizontalAlign.Center)
      .hitTestBehavior(HitTestMode.Transparent)
    }
  }

  /**
   * 助手消息操作面就绪后的原生关闭钮：就绪时 ArkWeb 已全屏接管命中，
   * 必须有一枚可见的原生按钮保证触屏也能关闭。
   *
   * 贴右上角，避开原版反馈对话框（居中 / 靠下）的区域；页面弹窗由其自行关闭，
   * 不依赖本钮。外层铺满但 `HitTestMode.Transparent`，只有按钮本身接收命中，
   * 不拦页面与下层浮动内容的其它点击。
   */
  @Builder
  private assistantCloseButton() {
    Stack({ alignContent: Alignment.TopEnd }) {
      Button($r('app.string.desktop_native_plugin_shell_close'), { buttonStyle: ButtonStyleMode.NORMAL })
        .key(this.heroOptionsMode() ? 'desktopNativePluginHeroOptionsClose' :
          this.sidebarSessionDetailsMode() ? 'desktopNativePluginSidebarSessionDetailsClose' :
          this.sessionPanelMode() ? 'desktopNativePluginSessionPanelClose' :
          this.composerDockMode() ? 'desktopNativePluginComposerDockClose' :
          'desktopNativePluginAssistantClose')
        .height(32).fontSize(Fs.CAPTION).focusOnTouch(false)
        .constraintSize({ minWidth: 64 }).padding({ left: 12, right: 12 }).borderRadius(Radius.S)
        .backgroundColor($r('app.color.workspace_panel'))
        .border({ width: 0.5, color: $r('app.color.workspace_border') })
        .fontColor($r('sys.color.font_primary'))
        .onClick((): void => { this.onClose(); })
        .margin({ top: 56, right: 12 })
    }
    .width('100%').height('100%')
    .hitTestBehavior(HitTestMode.Transparent)
  }

  @Builder
  private statusOverlay() {
    if (this.overlayMode()) {
      this.shellStateCard()
      if ((this.assistantActionsMode() && !this.assistantEmpty ||
        this.optionsOverlayMode() && !this.optionsEmpty ||
        this.sessionPanelMode()) &&
        this.surfaceState === STATE_READY) {
        this.assistantCloseButton()
      }
    } else if (this.generalExtensionsMode() && this.generalExtensionsEmpty) {
      Column() {
        Text($r('app.string.desktop_native_plugin_general_extensions_empty'))
          .fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary')).textAlign(TextAlign.Center)
          .padding({ left: 24, right: 24 })
      }.width('100%').height('100%').justifyContent(FlexAlign.Center)
      .hitTestBehavior(HitTestMode.None)
    } else if (this.pluginConfigMode() && this.pluginConfigEmpty) {
      // 目标包已定位到 stock 详情，但原版没为它渲染配置区块：给可显示结论，不当失败卡。
      Column() {
        Text($r('app.string.desktop_plugin_stock_config_empty'))
          .fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary')).textAlign(TextAlign.Center)
          .padding({ left: 24, right: 24 })
      }.width('100%').height('100%').justifyContent(FlexAlign.Center)
      .hitTestBehavior(HitTestMode.None)
    } else if (this.surfaceState === STATE_LOADING) {
      Column({ space: 10 }) {
        Progress({ value: 25, total: 100, type: ProgressType.Linear }).width(160)
        Text(this.loadingRes())
          .fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary')).textAlign(TextAlign.Center)
          .padding({ left: 24, right: 24 })
      }.width('100%').height('100%').justifyContent(FlexAlign.Center)
      .hitTestBehavior(HitTestMode.None)
    } else if (this.surfaceState === STATE_UNAVAILABLE || this.surfaceState === STATE_FAILED) {
      Column({ space: 12 }) {
        Text(this.surfaceState === STATE_UNAVAILABLE ? this.unavailableRes() : this.failedRes())
          .fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary')).textAlign(TextAlign.Center)
          .padding({ left: 24, right: 24 })
        if (this.surfaceState === STATE_UNAVAILABLE) {
          Text($r('app.string.desktop_native_plugin_surface_origin'))
            .fontSize(Fs.MICRO).fontColor($r('sys.color.font_tertiary')).textAlign(TextAlign.Center)
            .padding({ left: 24, right: 24 })
        }
        if (this.surfaceState === STATE_FAILED) {
          Button($r('app.string.desktop_native_plugin_surface_retry'), { buttonStyle: ButtonStyleMode.NORMAL })
            .key('desktopNativePluginSurfaceRetry').height(36).fontSize(Fs.COMPACT)
            .constraintSize({ minWidth: 72 }).padding({ left: 14, right: 14 }).borderRadius(10)
            .backgroundColor(Color.Transparent).border({ width: 0.5, color: $r('app.color.workspace_border') })
            .fontColor($r('sys.color.font_primary'))
            .onClick((): void => { this.reload(); })
        }
      }.width('100%').height('100%').justifyContent(FlexAlign.Center)
    }
  }

  /** 主区插件面板 / 会话视图 / 会话头部浮层都带原生返回；会话视图回到当前会话。 */
  private showsBackButton(): boolean {
    const mode: string = desktopNativePluginSurfaceMode(this.mode);
    return mode === DESKTOP_NATIVE_PLUGIN_MODE_MAIN_PANEL ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_VIEWS ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_SESSION_HEADER ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_PLUGIN_CONFIG ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_GENERAL_EXTENSIONS;
  }

  private backButtonId(): string {
    const mode: string = desktopNativePluginSurfaceMode(this.mode);
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_GENERAL_EXTENSIONS) {
      return 'desktopGeneralExtensionsClose';
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_PLUGIN_CONFIG) {
      return 'desktopPluginStockConfigClose';
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_SESSION_HEADER) {
      return 'desktopNativePluginSessionClose';
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_VIEWS) {
      return 'desktopNativePluginConversationViewsBack';
    }
    return 'desktopNativePluginMainClose';
  }

  @Builder
  private selectorRow() {
    Column({ space: 8 }) {
      Row({ space: 12 }) {
        Text(this.headerRes())
          .fontSize(Fs.SECONDARY).fontWeight(FontWeight.Medium).fontColor($r('sys.color.font_primary'))
          .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).layoutWeight(1)
        Button($r('app.string.desktop_native_plugin_surface_reload'), { buttonStyle: ButtonStyleMode.TEXTUAL })
          .key('desktopNativePluginSurfaceReload').height(32).fontSize(Fs.CAPTION)
          .padding({ left: 8, right: 8 }).borderRadius(Radius.S)
          .focusOnTouch(false)
          .onClick((): void => { this.reload(); })
        if (this.dockTabMenuVisible()) {
          // 右坞专属：把快照里的活跃页签交回原版页面开菜单，样式与上方 reload 保持一致。
          Button($r('app.string.desktop_native_plugin_dock_tab_menu'), { buttonStyle: ButtonStyleMode.TEXTUAL })
            .key('desktopNativePluginDockTabMenu').height(32).fontSize(Fs.CAPTION)
            .padding({ left: 8, right: 8 }).borderRadius(Radius.S)
            .focusOnTouch(false)
            .onClick((): void => { this.openDockTabMenu(); })
        }
        if (this.showsBackButton()) {
          Button($r('app.string.desktop_native_plugin_main_close'), { buttonStyle: ButtonStyleMode.TEXTUAL })
            .key(this.backButtonId()).height(32).fontSize(Fs.CAPTION)
            .padding({ left: 8, right: 8 }).borderRadius(Radius.S)
            .focusOnTouch(false)
            .onClick((): void => { this.onClose(); })
        }
      }.width('100%').alignItems(VerticalAlign.Center)
      if (this.sections.length > 0 && !this.generalExtensionsMode()) {
        Flex({ direction: FlexDirection.Row, wrap: FlexWrap.Wrap, justifyContent: FlexAlign.Start }) {
          ForEach(this.sections, (row: DesktopNativePluginSection): void => {
            Button(safeDesktopNativePluginLabel(row.label, row.id), { buttonStyle: ButtonStyleMode.NORMAL })
              .key('desktopNativePluginSurfaceSection-' + row.id)
              .height(32).fontSize(Fs.CAPTION).fontWeight(this.selected === row.id ? FontWeight.Medium : FontWeight.Normal)
              .constraintSize({ minWidth: 64, maxWidth: 220 })
              .padding({ left: 12, right: 12 }).borderRadius(Radius.S)
              .backgroundColor(this.selected === row.id ? $r('sys.color.brand') : Color.Transparent)
              .border({ width: this.selected === row.id ? 0 : 0.5, color: $r('app.color.workspace_border') })
              .fontColor(this.selected === row.id ? Color.White : $r('sys.color.font_primary'))
              .accessibilitySelected(this.selected === row.id)
              .accessibilityText(safeDesktopNativePluginLabel(row.label, row.id))
              .onClick((): void => { this.choose(row.id); })
          }, (row: DesktopNativePluginSection): string => row.id)
        }.width('100%')
      } else if (this.catalogReady &&
        desktopNativePluginSurfaceMode(this.mode) !== DESKTOP_NATIVE_PLUGIN_MODE_SESSION_HEADER &&
        !this.generalExtensionsMode() && !this.pluginConfigMode()) {
        // 会话工具页的可切换分区是可选项：页面 ready 而没有分区就只是"没有可切换项"，
        // 不能把一句"尚未提供分区"盖在原版工具页上（会话头部浮层因此不显示这行）。
        Text(this.emptyRes())
          .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_tertiary')).width('100%')
      }
      if (this.notice.length > 0) {
        Text(this.notice).fontSize(Fs.MICRO).fontColor($r('app.color.workspace_status_error')).width('100%')
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
    .padding({ left: this.compact ? 16 : 20, right: this.compact ? 16 : 20, top: 12, bottom: 12 })
  }

  /** 页面底色：全局浮层透明（露出原生工作台），其余形态沿用设置面板 / 主区画布底色。 */
  private pageBackground(): ResourceColor {
    if (this.overlayMode() || this.inlineMode()) {
      return Color.Transparent;
    }
    // 页脚承载面：WebUI `SidebarRoot.module.css:866-883` 的 `.footArea / .footerActions` 只有
    // 排布（`flex / width:100%`），**没有** 底色 / 描边 / 圆角 / 阴影 —— 页脚座位直接铺在侧栏面上，
    // 那层 `--dsw-specific-sidebar-fill`（`SidebarRoot.module.css:19`）由布局列绘制。
    // 原生此前给页脚铺不透明的 `desktop_settings_panel`，等于在 WebUI 里并不存在的卡上再叠一层；
    // 改透明后由父侧栏面绘制，插件页自绘底色时照常覆盖，观感与原版一致。
    if (this.sidebarFooterMode()) {
      return Color.Transparent;
    }
    return desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_MAIN_PANEL ||
      this.conversationViewsMode() ?
      $r('app.color.workspace_canvas') : $r('app.color.desktop_settings_panel');
  }

  /** 原生菜单形态下页面只承载原版提示 / 弹窗：可见性完全由 overlayVisible 决定（即使 ready=false）。 */
  private webOpacity(): number {
    if (this.fileViewerMode()) { return this.bodyReady ? 1 : 0; }
    if (this.rowProjectionMode()) { return this.bodyReady ? 1 : 0; }
    if (this.inlineMode()) { return this.inlineInteractive() ? 1 : 0; }
    if (this.nativeMenuMode() || this.commandMenuMode()) {
      return this.overlayVisible ? 1 : 0;
    }
    // 助手消息操作面只在"这条消息的目标 + 会话"都对上时露出；否则等超时。
    // 插件配置面同理：只有 stock 详情里的原版配置区块真的在屏上（ready）才露出页面。
    if (this.inputOverlayMode() || this.assistantActionsMode() || this.optionsOverlayMode() ||
      this.sessionPanelMode() || this.pluginConfigMode()) {
      return this.bodyReady ? 1 : 0;
    }
    // 会话视图只看正文快照：禁用后页面回落到原版普通聊天，绝不能再露出这一层。
    if (this.conversationViewsMode()) {
      return this.bodyReady ? 1 : 0;
    }
    if (this.generalExtensionsMode() && this.generalExtensionsEmpty) {
      return 0;
    }
    return this.surfaceState === STATE_READY ? 1 : 0;
  }

  /** 输入默认交给原生菜单行；只有原版浮层声明可交互时才由页面接管。 */
  private webHitTest(): HitTestMode {
    // 行内投影：卡片浮在侧栏右侧、不盖原生行，有内容时整张卡可交互，没内容时整层不接命中。
    if (this.rowProjectionMode()) { return this.rowProjectionHitMode(); }
    if (this.fileViewerMode()) { return this.bodyReady ? HitTestMode.Default : HitTestMode.None; }
    if (this.inlineMode()) { return this.inlineInteractive() ? HitTestMode.Default : HitTestMode.None; }
    if (this.nativeMenuMode() || this.commandMenuMode()) {
      return this.overlayVisible && (this.overlayInteractive || this.toastHasActionRegions()) ?
        HitTestMode.Default : HitTestMode.None;
    }
    if (this.inputOverlayMode()) {
      return this.bodyReady && this.inputOverlayRegions.length > 0 ? HitTestMode.Default : HitTestMode.None;
    }
    if (this.assistantActionsMode() || this.optionsOverlayMode() || this.sessionPanelMode() ||
      this.pluginConfigMode()) {
      return this.bodyReady ? HitTestMode.Default : HitTestMode.None;
    }
    if (this.conversationViewsMode()) {
      return this.bodyReady ? HitTestMode.Default : HitTestMode.None;
    }
    if (this.generalExtensionsMode() && this.generalExtensionsEmpty) {
      return HitTestMode.None;
    }
    return this.surfaceState === STATE_READY ? HitTestMode.Default : HitTestMode.None;
  }

  private webAccessible(): boolean {
    if (this.fileViewerMode()) { return this.bodyReady; }
    if (this.rowProjectionMode()) { return this.bodyReady; }
    if (this.inlineMode()) { return this.inlineInteractive(); }
    if (this.nativeMenuMode() || this.commandMenuMode()) {
      return this.overlayVisible;
    }
    if (this.inputOverlayMode() || this.assistantActionsMode() || this.optionsOverlayMode() ||
      this.sessionPanelMode() || this.pluginConfigMode()) {
      return this.bodyReady;
    }
    if (this.conversationViewsMode()) {
      return this.bodyReady;
    }
    if (this.generalExtensionsMode() && this.generalExtensionsEmpty) {
      return false;
    }
    return this.surfaceState === STATE_READY;
  }

  /**
   * ArkWeb 是否允许被键盘聚焦：opacity / hitTest 都拦不住键盘焦点。
   * 原生菜单 / 命令投影里页面默认是隐藏、非交互的，此时必须让出焦点给原生行；
   * 只有原版浮层真的接管输入时才允许页面聚焦。会话视图则只在正文快照就绪时允许聚焦，
   * 其它宿主形态保持默认可聚焦。
   */
  private webFocusable(): boolean {
    if (this.fileViewerMode()) { return this.bodyReady; }
    // 行内投影永远不抢键盘焦点：它挂在侧栏行上，焦点必须还能在原生行之间走。
    if (this.rowProjectionMode()) { return false; }
    // 页脚投影里有原版控件（刷新 / 充值），就绪后允许焦点进入；未就绪时不进 Tab 序。
    if (this.sidebarFooterMode()) { return this.bodyReady; }
    if (this.inlineMode()) { return this.inlineInteractive(); }
    if (this.nativeMenuMode() || this.commandMenuMode()) {
      return this.overlayVisible && (this.overlayInteractive || this.toastHasActionRegions());
    }
    if (this.inputOverlayMode()) {
      return this.bodyReady && this.inputOverlayRegions.length > 0;
    }
    if (this.assistantActionsMode() || this.optionsOverlayMode() || this.sessionPanelMode() ||
      this.pluginConfigMode()) {
      return this.bodyReady;
    }
    if (this.conversationViewsMode()) {
      return this.bodyReady;
    }
    if (this.generalExtensionsMode() && this.generalExtensionsEmpty) {
      return false;
    }
    return true;
  }

  /** 被动提示态：原生提示可见且未接管输入，整层不应吞掉按钮矩形以外的点击。 */
  private toastOverlayOnly(): boolean {
    return (this.nativeMenuMode() || this.commandMenuMode()) && this.overlayVisible &&
      !this.overlayInteractive;
  }

  private toastHasActionRegions(): boolean {
    return this.toastOverlayOnly() && this.overlayActionRegions.length > 0;
  }

  /**
   * 行内投影层的命中模式：卡片浮在侧栏右侧、不盖住原生行，所以有内容时整张卡可交互
   * （插件控件能点），没内容时整层不接命中。
   */
  private rowProjectionHitMode(): HitTestMode {
    return this.bodyReady ? HitTestMode.Default : HitTestMode.None;
  }

  private overlayResponseRegion(): Rectangle | Rectangle[] {
    if (this.sidebarFooterMode()) {
      // 宿主页按整窗宽布局（宽档），但只有侧栏这一条属于页脚投影：其余区域一律不接命中。
      if (this.sidebarFooterHeight <= 0 || this.sidebarFooterWidth <= 0) {
        return { x: 0, y: 0, width: 0, height: 0 };
      }
      return { x: 0, y: 0, width: this.sidebarFooterWidth, height: this.sidebarFooterHeight };
    }
    if (this.inputOverlayMode()) {
      if (this.inputOverlayRegions.length === 0) {
        // 空数组在 ArkUI 里语义不清；显式给一块零面积区域，等于整层不接命中。
        return { x: 0, y: 0, width: 0, height: 0 };
      }
      return this.inputOverlayRegions.map((region: DesktopNativeOverlayRect): Rectangle => ({
        x: region.x, y: region.y, width: region.width, height: region.height
      }));
    }
    if (!this.toastHasActionRegions()) {
      return { x: 0, y: 0, width: '100%', height: '100%' };
    }
    return this.overlayActionRegions.map((region: DesktopNativeToastActionRegion): Rectangle => ({
      x: (region.x * 100).toString() + '%',
      y: (region.y * 100).toString() + '%',
      width: (region.width * 100).toString() + '%',
      height: (region.height * 100).toString() + '%'
    }));
  }

  @Builder
  private pageWeb() {
    Web({ src: 'about:blank', controller: this.controller,
      // 行内投影和输入浮层一样**共享**主工作台的存储：投影卡是同一件应用的第二个文档，
      // 用 incognito 会丢掉「公告已读」等状态，每挂一次就再弹一次首启公告，行骨架因此拿不到。
      incognitoMode: !(this.inputOverlayMode() || this.rowProjectionMode() || this.sidebarFooterMode() ||
        (this.shareOriginalWebStorage && this.mode === DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS)) })
      .key('desktopNativePluginSurfacePage')
      .darkMode(WebDarkMode.Auto)
      .forceDarkAccess(false)
      .accessibilityText(this.headerRes())
      .width('100%').height('100%')
      .backgroundColor(this.pageBackground())
      .opacity(this.webOpacity())
      .hitTestBehavior(this.webHitTest())
      .responseRegion(this.overlayResponseRegion())
      .mouseResponseRegion(this.overlayResponseRegion())
      // 行内投影只在失败态关掉交互，加载期必须放行：`enabled(false)` 会连带冻结这条 ArkWeb
      // 的文档加载与脚本执行，卡就永远量不到内容（2026-12-12 真机：卡页恒 about:blank / 高度恒为探测值）。
      // 未就绪时的可点性由 `hitTestBehavior` 与 `opacity` 控制，不靠禁用组件。
      .enabled(this.rowProjectionMode() ? this.surfaceState !== STATE_FAILED : true)
      .focusable(this.webFocusable())
      // 页面里的内联编辑器（`conversation.input.right` 的铅笔）必须由 ArkWeb 自己持有平台焦点：
      // ArkUI 在点击之后才把焦点交给 ArkWeb，而 ArkWeb 拿到焦点会把 DOM 焦点退回 body，
      // 插件随即把这次失焦当成“点了别处”提交并退出编辑。按下时就把焦点交给 ArkWeb，
      // 页面里的 focus() 才不会被后到的焦点交接抹掉。
      .focusOnTouch(this.inputOverlayMode())
      .accessibilityLevel(this.webAccessible() ? 'auto' : 'no-hide-descendants')
      .javaScriptAccess(true)
      .javaScriptProxy({ object: this.inputOverlayBridge, name: '__DSHM_NATIVE_PLUGIN_INPUT_OVERLAY__',
        methodList: this.inputOverlayMode() ? INPUT_OVERLAY_PROXY_METHODS : [], controller: this.controller })
      .domStorageAccess(true)
      .databaseAccess(false)
      .fileAccess(false)
      .geolocationAccess(false)
      .mixedMode(MixedMode.None)
      // 插件面里的 `window.open` / `target="_blank"`：宿主没有浏览器标签页，交给系统外开桥。
      // 不建 ArkWeb 子窗——必须显式把 handler 的控制器置空，否则新窗口的渲染进程会被卡住；
      // 只有 http(s) 放行，`about:` / `javascript:` / `data:` / `file:` 一律丢弃。
      .allowWindowOpenMethod(true)
      .multiWindowAccess(true)
      .onWindowNew((event: OnWindowNewEvent): void => {
        let href: string = '';
        try { href = event.targetUrl; } catch (_) { href = ''; }
        event.handler.setWebController(null);
        desktopSurfaceOpenExternal(href);
      })
      .runJavaScriptOnDocumentStart(this.startScripts())
      .onControllerAttached((): void => {
        this.controllerAttached = true;
        this.loadSurface();
      })
      .onPageBegin((event: OnPageBeginEvent): void => {
        // 失败时会把 src 退回 about:blank；那次 begin 不能把失败卡改回"加载中"。
        // 早退本身是正确的，但要留一行成因：否则「页面空注册」与「宿主拒绝加载」
        // 在冷启日志里都只是"什么都没发生"，排障只能靠猜（S-01）。
        if (event.url === 'about:blank') {
          hilog.info(0x0D5A, 'DshPluginDiag',
            'blank document begin mode=%{public}s state=%{public}s reason=%{public}s',
            this.mode, this.surfaceState,
            this.blankReason.length > 0 ? this.blankReason : 'normal-blank');
          return;
        }
        this.stop();
        this.documentEpoch++;
        this.busy = false;
        this.readyDoc = false;
        this.bodyReady = false;
        this.generalInlineHeight = 0;
        this.inlineMenuActionConsumed = false;
        this.inlineMenuRowsEmitted = [];
        this.surfaceState = STATE_LOADING;
      })
      .onPageEnd((event: OnPageEndEvent): void => {
        if (!this.alive || !this.acceptDocument(event.url)) {
          return;
        }
        if (this.shareOriginalWebStorage && this.mode === DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS) {
          hilog.debug(0x0D5A, 'DshNativePlugin', 'skin storage page-end invalidation revision=%{public}d', this.revision);
          emitter.emit(DESKTOP_WORKSPACE_SKIN_STORAGE_EVENT, { data: this.origin });
        }
        this.readyDoc = true;
        this.bridgeDeadline = Date.now() + (this.pageHost() ?
          this.navigationTimeout() : BRIDGE_TIMEOUT_MS);
        this.inputOverlayStateRetryDeadline = this.inputOverlayMode() ? this.bridgeDeadline : 0;
        this.installScopedDownloadDelegate();
        this.inputOverlayAnchorChanged();
        this.inputOverlayRightAnchorChanged();
        this.inputOverlayLeftAnchorChanged();
        this.sendInputOverlayStateIfNeeded();
        if (this.inputTriggerMode()) { this.sendInputTriggerUpdate(); }
        this.startPolling();
        this.poll().catch((): void => {});
      })
      .onErrorReceive((event: OnErrorReceiveEvent): void => {
        if (this.alive && event.request.isMainFrame()) {
          this.fail();
        }
      })
      .onHttpErrorReceive((event: OnHttpErrorReceiveEvent): void => {
        if (this.alive && event.request.isMainFrame() && event.response.getResponseCode() >= 400) {
          this.fail();
        }
      })
      .onRenderExited((_event: OnRenderExitedEvent): void => {
        if (this.alive) {
          this.fail();
        }
      })
      .onLoadIntercept((event: OnLoadInterceptEvent): boolean => this.intercept(event))
      .onConsole((event?: OnConsoleEvent): boolean => this.storageSignalConsole(event))
      .onPermissionRequest((event: OnPermissionRequestEvent): void => { event.request.deny(); })
      .onShowFileSelector((event: OnShowFileSelectorEvent): boolean => {
        const mode: FileSelectorMode = event.fileSelector.getMode();
        if (this.canOpenFileSelector() && !event.fileSelector.isCapture() &&
          (mode === FileSelectorMode.FileOpenMode || mode === FileSelectorMode.FileOpenMultipleMode)) {
          // 交给 ArkWeb 的系统选择器处理类型过滤和用户确认。
          return false;
        }
        event.result.handleFileList([]);
        return true;
      })
      .onAlert((event: OnAlertEvent): boolean => { event.result.handleCancel(); return true; })
      .onConfirm((event: OnConfirmEvent): boolean => { event.result.handleCancel(); return true; })
      .onPrompt((event: OnPromptEvent): boolean => { event.result.handleCancel(); return true; })
  }

  private menuIcon(key: string): Resource | undefined {
    switch (key) {
      case 'workspace.copy':
      case 'session-log-download.copy':
        return $r('app.media.dsh_session_copy');
      case 'session-log-download.download':
        return $r('app.media.dsh_session_download');
      case 'session-log-download.feedback':
        return $r('app.media.dsh_feedback_paper_plane_outline');
      default:
        return undefined;
    }
  }

  /** 原生菜单行沿用 WebUI 的行距、文字度量和圆角。 */
  @Builder
  private nativeMenuRow(item: DesktopNativePluginMenuItem, index: number) {
    Column() {
      if (item.separatorBefore) {
        // WebUI `Menu.module.css:377-381` `.separator{height:0.5px;margin:3px 8px;
        // background:var(--dsw-alias-border-l2)}`；l2 亮 rgba(0,0,0,0.1) / 暗 rgba(255,255,255,0.12)。
        Divider().width('100%').strokeWidth(0.5).color($r('app.color.desktop_hairline_l2'))
          .margin({ left: 8, right: 8, top: 3, bottom: 3 })
      }
      Row({ space: 6 }) {
        if (item.checked) {
          Text('✓').width(14).fontSize(Fs.COMPACT).fontColor($r('sys.color.brand'))
            .accessibilityLevel('no')
        } else if (this.menuIcon(item.iconKey) !== undefined) {
          Image(this.menuIcon(item.iconKey)).width(14).height(14)
            .supportSvg2(true).draggable(false).accessibilityLevel('no')
        } else {
          Text(' ').width(14).accessibilityLevel('no')
        }
        if (item.detail.length > 0) {
          Column({ space: 0 }) {
            Text(this.menuRowLabel(item.id, item.label))
              .width('100%').maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
              .fontSize(Fs.COMPACT).lineHeight(20).fontWeight(400)
              .fontColor(item.danger ? $r('app.color.workspace_status_error') : $r('sys.color.font_primary'))
            Text(item.detail)
              .width('100%').maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
              .fontSize(Fs.MICRO).lineHeight(16).fontColor($r('sys.color.font_tertiary'))
          }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        } else {
          Text(this.menuRowLabel(item.id, item.label))
            .layoutWeight(1).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
            .fontSize(Fs.COMPACT).lineHeight(20).fontWeight(400)
            .fontColor(item.danger ? $r('app.color.workspace_status_error') : $r('sys.color.font_primary'))
        }
        if (this.menuShortcutLabel(item.id).length > 0) {
          // 只展示原版已有的键帽提示，不新增任何快捷键绑定；小字号、次要色、单行省略。
          Text(this.menuShortcutLabel(item.id))
            .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
            .constraintSize({ maxWidth: 96 })
            .fontSize(Fs.MICRO).lineHeight(16)
            .fontColor($r('sys.color.font_tertiary'))
            .key('desktopNativePluginMenuShortcut-' + item.id)
        }
        if (item.hasChildren) {
          Image($r('app.media.dsh_browser_chevron_right_outline')).width(14).height(14)
            .supportSvg2(true).draggable(false).accessibilityLevel('no')
        }
      }
      .width('100%').constraintSize({ minHeight: 34 }).alignItems(VerticalAlign.Center)
      .padding({ left: 8, right: 8, top: 6, bottom: 6 })
      .borderRadius(Radius.M)
      // hover / focus 两臂共用一档填充：WebUI `Menu.module.css:222-226` `.item:hover` 与
      // `:231-234` `.item:focus-visible` 都是 `interactive-bg-hover`；危险行另走
      // `:356-360` `.danger:hover` 的 `interactive-bg-hover-danger`
      // （令牌 `design-platform.css:243` 亮 rgba(236,19,19,0.05) / `:398` 暗 rgba(242,90,90,0.15)）。
      .backgroundColor(this.menuHover === item.id || this.menuFocus === item.id ?
        (item.danger ? $r('app.color.desktop_surface_hover_danger') : $r('app.color.desktop_surface_hover')) :
        Color.Transparent)
    }
    .width('100%')
    .id(this.menuRowId(item.id))
    .enabled(!item.disabled)
    .focusable(!item.disabled)
    // WebUI `Menu.module.css:278-282` `.item:disabled / [aria-disabled] { opacity: 0.4 }`；
    // 原生此前 0.45，是自定的档位。
    .opacity(item.disabled ? 0.4 : 1)
    .accessibilityText(this.menuRowLabel(item.id, item.label))
    .accessibilityDescription(item.detail)
    .accessibilitySelected(item.checked)
    .onHover((hovered: boolean): void => {
      if (hovered) {
        this.menuHover = item.id;
      } else if (this.menuHover === item.id) {
        this.menuHover = '';
      }
    })
    .onFocus((): void => { this.menuFocus = item.id; })
    .onBlur((): void => {
      if (this.menuFocus === item.id) { this.menuFocus = ''; }
    })
    .onClick((): void => { this.activateMenuRow(item); })
    .onKeyEvent((event: KeyEvent): boolean => this.menuKey(event, item, index))
  }

  /** 父级浏览的一条返回行；只做层级回退，不向页面回传 id。 */
  @Builder
  private nativeMenuBackRow() {
    Row({ space: 6 }) {
      Image($r('app.media.dsh_browser_chevron_left_outline')).width(14).height(14)
        .supportSvg2(true).draggable(false).accessibilityLevel('no')
      Text($r('app.string.desktop_native_plugin_menu_back'))
        .layoutWeight(1).maxLines(1).fontSize(Fs.COMPACT).lineHeight(20)
        .fontColor($r('sys.color.font_primary'))
    }
    .id('desktopNativePluginMenuBack')
    .width('100%').constraintSize({ minHeight: 34 }).alignItems(VerticalAlign.Center)
    .padding({ left: 8, right: 8, top: 6, bottom: 6 }).borderRadius(Radius.M)
    .focusable(true)
    .accessibilityText($r('app.string.desktop_native_plugin_menu_back'))
    .onClick((): void => { this.backMenu(); })
    .onKeyEvent((event: KeyEvent): boolean => this.menuActivationKey(event,
      (): void => { this.backMenu(); }))
  }

  /**
   * 原生菜单里的兜底控件：退回原版 React 菜单（宿主重挂 `shell-overlay`）。
   * 就绪但页面没给菜单模型时也保留这一行，保证原版菜单始终可达。
   */
  @Builder
  private nativeMenuFallbackRow() {
    Row({ space: 6 }) {
      Image($r('app.media.dsh_plugin_pinwheel_outline')).width(14).height(14)
        .supportSvg2(true).draggable(false).accessibilityLevel('no')
      Text($r('app.string.desktop_native_plugin_original_menu'))
        .layoutWeight(1).maxLines(1).fontSize(Fs.COMPACT).lineHeight(20)
        .fontColor($r('sys.color.font_primary'))
    }
    .id('desktopNativePluginOriginalMenu')
    .width('100%').constraintSize({ minHeight: 34 }).alignItems(VerticalAlign.Center)
    .padding({ left: 8, right: 8, top: 6, bottom: 6 }).borderRadius(Radius.M)
    .focusable(true)
    .accessibilityText($r('app.string.desktop_native_plugin_original_menu'))
    .onClick((): void => { this.onShowOriginalMenu(); })
    .onKeyEvent((event: KeyEvent): boolean => this.menuActivationKey(event,
      (): void => { this.onShowOriginalMenu(); }))
  }

  /**
   * 命令卡片的显式关闭行：命令投影里没有可用行时，它是唯一能承接按键的焦点锚点；
   * 点击 / Enter / 空格 / Esc 都直接请求宿主关闭。只在 command-menu 卡片里出现。
   */
  @Builder
  private commandMenuCloseRow() {
    Row({ space: 6 }) {
      Text($r('app.string.desktop_native_plugin_shell_close'))
        .layoutWeight(1).maxLines(1).fontSize(Fs.COMPACT).lineHeight(20)
        .fontColor($r('sys.color.font_primary')).textAlign(TextAlign.Center)
    }
    .id('desktopNativePluginCommandClose')
    .width('100%').constraintSize({ minHeight: 34 }).alignItems(VerticalAlign.Center)
    .padding({ left: 8, right: 8, top: 6, bottom: 6 }).borderRadius(Radius.M)
    .backgroundColor(this.menuHover === 'desktopNativePluginCommandClose' ||
      this.menuFocus === 'desktopNativePluginCommandClose' ?
      $r('app.color.desktop_surface_hover') : Color.Transparent)
    .focusable(true)
    .accessibilityText($r('app.string.desktop_native_plugin_shell_close'))
    .onHover((hovered: boolean): void => {
      if (hovered) {
        this.menuHover = 'desktopNativePluginCommandClose';
      } else if (this.menuHover === 'desktopNativePluginCommandClose') {
        this.menuHover = '';
      }
    })
    .onFocus((): void => { this.menuFocus = 'desktopNativePluginCommandClose'; })
    .onBlur((): void => {
      if (this.menuFocus === 'desktopNativePluginCommandClose') { this.menuFocus = ''; }
    })
    .onClick((): void => { this.onClose(); })
    // 物理 Esc 在部分设备上先走 pre-IME，onKeyEvent 收不到；两条路径都接住。
    .onKeyPreIme((event: KeyEvent): boolean => this.commandCloseKey(event))
    .onKeyEvent((event: KeyEvent): boolean => this.commandCloseKey(event))
    .keyboardShortcut(FunctionKey.ESC, [], () => { this.onClose(); })
  }

  /** 原生菜单卡片：层级行 + 返回行 + 原版兜底行；材质 / 圆角沿用工作台面板。 */
  @Builder
  private nativeMenuCard() {
    Column({ space: 2 }) {
      if (this.menuRowsVisible() && (!this.fileActionsMode() || this.menuItems.length > 0)) {
        if (this.menuPath.length > 0) {
          this.nativeMenuBackRow()
          Divider().width('100%').strokeWidth(0.5).color($r('app.color.desktop_hairline_l2'))
            .margin({ left: 8, right: 8, top: 3, bottom: 3 })
        }
        Scroll() {
          Column({ space: 0 }) {
            ForEach(this.currentMenuItems(), (item: DesktopNativePluginMenuItem, index: number): void => {
              // 行键仍只按 id：label / 快捷键在行内按 id 读回实时模型，换内容不换键、不丢焦点。
              this.nativeMenuRow(this.menuItemById(item.id) ?? item, index)
            }, (item: DesktopNativePluginMenuItem): string => item.id)
          }.width('100%')
        }
        .width('100%').constraintSize({ maxHeight: 360 })
        .scrollBar(BarState.Off)
        if (this.notice.length > 0) {
          Text(this.notice).width('100%').fontSize(Fs.MICRO)
            .fontColor($r('app.color.workspace_status_error'))
            .padding({ left: 8, right: 8, top: 4, bottom: 4 })
        }
        Divider().width('100%').strokeWidth(0.5).color($r('app.color.desktop_hairline_l2'))
          .margin({ left: 8, right: 8, top: 3, bottom: 3 })
      } else if ((this.commandMenuMode() || this.thirdPartyMenuOnly) && this.surfaceState === STATE_READY) {
        Text(this.fileActionsMode() && this.notice.length > 0 ? this.notice : this.emptyRes()).width('100%').fontSize(Fs.CAPTION).lineHeight(18)
          .fontColor($r('sys.color.font_tertiary')).padding({ left: 8, right: 8, top: 8, bottom: 8 })
      }
      if (this.commandMenuMode() || (this.nativeMenuMode() && this.thirdPartyMenuOnly)) {
        this.commandMenuCloseRow()
      }
      if (!this.commandMenuMode() && !this.thirdPartyMenuOnly) {
        this.nativeMenuFallbackRow()
      }
    }
    .width(this.compact ? 208 : 232)
    // WebUI 的 `.list` 是 `padding: 4px` + `border: 0.5px solid border-l1`
    // （Menu.module.css:7-11,15），外沿那圈 l4 描边由 prominent elevation 的 stroke
    // 承担——ArkUI 只能画一层描边，这里保留内沿 l1，外沿记作平台限制。
    .padding(4)
    .backgroundColor($r('app.color.desktop_surface_menu_fill'))
    .backdropBlur(DESKTOP_MENU_BLUR)
    .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l1') })
    .borderRadius(DESKTOP_RADIUS_LG)
    .shadow({ radius: 20, offsetX: 0, offsetY: DESKTOP_ELEVATION_PANEL_OFFSET_Y,
      color: $r('app.color.desktop_surface_shadow_prominent') })
    .accessibilityDescription(this.commandMenuMode() && !this.fileActionsMode() ?
      $r('app.string.desktop_native_plugin_commands_title') : $r('app.string.desktop_native_plugin_shell_title'))
  }

  /** 原生菜单 / 命令投影共用浮层的可见性：两者各自沿用既有的可见性判定。 */
  private menuOverlayVisible(): boolean {
    return this.nativeMenuMode() ? this.nativeMenuVisible() : this.commandMenuVisible();
  }

  /**
   * 原生菜单 / 命令投影共用浮层：卡片外按下即关闭且不会落到下层，卡片内的原生行仍照常响应。
   * 本层绘制在原版 Web 之下，页面提示 / 弹窗可交互时继续由 webHitTest 交给页面接管。
   */
  @Builder
  private menuOverlay() {
    if (this.menuOverlayVisible()) {
      Stack({ alignContent: Alignment.TopEnd }) {
        Column()
          .width('100%').height('100%')
          .accessibilityLevel('no')
          .onClick((): void => { this.onClose(); })
        Stack({ alignContent: Alignment.TopEnd }) {
          this.nativeMenuCard()
        }
        .width('100%').height('100%')
        .padding({ top: 56, right: 12, bottom: 12 })
        .hitTestBehavior(HitTestMode.Transparent)
      }
      .width('100%').height('100%')
    }
  }

  build() {
    Column({ space: 0 }) {
      if (!this.overlayMode() && !this.inlineMode()) {
        this.selectorRow()
        Divider().color($r('sys.color.comp_divider'))
      }
      Stack({ alignContent: Alignment.TopStart }) {
        // 原生菜单行画在透明 ArkWeb 之下；页面只在上面的 Web 层里露出提示 / 弹窗。
        // file-actions 行内形态不画这块原生独立菜单浮层，只保留页面自己的 Toast / Modal。
        if ((this.nativeMenuMode() || this.commandMenuMode()) && !this.inlineActionMenuMode()) {
          this.menuOverlay()
        }
        if (this.surfaceState !== STATE_UNAVAILABLE) {
          this.pageWeb()
        }
        if (!this.inputOverlayMode() && !this.fileViewerMode() && !this.inlineMode() &&
          !this.inlineActionMenuMode() && !this.rowProjectionMode() && !this.sidebarFooterMode()) { this.statusOverlay() }
      }
      .width('100%').layoutWeight(1)
      .hitTestBehavior(this.rowProjectionMode() ? this.rowProjectionHitMode() :
        this.sidebarFooterMode() ? this.rowProjectionHitMode() :
        this.inputOverlayMode() ? HitTestMode.Transparent :
        (this.inlineActionMenuMode() || this.toastOverlayOnly() ? HitTestMode.None : HitTestMode.Default))
    }
    .width('100%').height(this.rowProjectionMode() ?
      (this.rowProjectionHeight > 0 ? this.rowProjectionHeight : ROW_PROJECTION_PROBE_HEIGHT) :
      this.sidebarFooterMode() ?
      (this.sidebarFooterHeight > 0 ? this.sidebarFooterHeight : SIDEBAR_FOOTER_PROBE_HEIGHT) :
      this.inlineMode() ? this.inlineLayoutHeight() : '100%')
    // 行内投影卡浮在侧栏右侧。WebUI 的浮起行卡是 `HoverCard.module.css:93-105` `.preview`：
    // `border-radius: var(--dsw-radius-lg)`（16）+ `background: var(--dsw-alias-bg-layer-1)`
    // + `box-shadow: var(--dsw-elevation-panel)`（`gradient-shadow-text.css:34-35` =
    // 0.5px stroke + `0 3px 8px rgba(0,0,0,0.03)` + `0 0 16px rgba(0,0,0,0.02)`）。
    // 原生此前用不透明 `workspace_panel` + 裸 `12` 圆角 + 裸 `offsetY 4`；这里按本仓已定的
    // 卡片档落地：`desktop_surface_layer2`（≈ bg-layer-1）+ hairline l4 描边 + prominent 影色，
    // 圆角取 lg(16)。第二层柔光与 stroke 的 `0.5px` 描边在 ArkUI 单 shadow 里表达不出，
    // 描边由 border 承担，柔光记作平台限制。
    .backgroundColor(this.rowProjectionMode() ?
      (this.bodyReady ? $r('app.color.desktop_surface_layer2') : Color.Transparent) : this.pageBackground())
    .borderRadius(this.rowProjectionMode() ? DESKTOP_RADIUS_LG : 0)
    .border({ width: this.rowProjectionMode() ? DESKTOP_HAIRLINE_BORDER : 0,
      color: $r('app.color.desktop_hairline_l4') })
    .clip(this.rowProjectionMode())
    .shadow({ radius: this.rowProjectionMode() && this.bodyReady ? 16 : 0, offsetX: 0,
      offsetY: this.rowProjectionMode() && this.bodyReady ? DESKTOP_ELEVATION_PANEL_OFFSET_Y : 0,
      color: $r('app.color.desktop_surface_shadow_prominent') })
    // 被动提示的容器不参与命中，ArkWeb 仍能接收按钮区域内的点击。
    // 行内投影：卡浮在侧栏右侧，有内容时整张卡可交互；指针进出卡片都回报宿主，
    // 用来把目标行留一小段宽容期（否则指针从行挪到卡上，卡会先自己收起）。
    .hitTestBehavior(this.rowProjectionMode() ? this.rowProjectionHitMode() :
      this.sidebarFooterMode() ? this.rowProjectionHitMode() :
      this.inputOverlayMode() ? HitTestMode.Transparent :
      (this.inlineActionMenuMode() || this.toastOverlayOnly() ? HitTestMode.None :
        (this.overlayMode() && this.surfaceState !== STATE_READY ? HitTestMode.Transparent : HitTestMode.Default)))
    .onHover((hovered: boolean): void => {
      if (this.rowProjectionMode()) { this.onRowProjectionHover(hovered); }
    })
    .onVisibleAreaChange([0.0, 1.0], (isVisible: boolean, ratio: number): void => {
      this.hostVisible = isVisible || ratio > 0;
      if (this.hostVisible || this.inlineMode()) {
        if (this.hostVisible && this.resumeInputOverlayAfterVisibility()) { return; }
        if (this.hostVisible) { this.schedulePendingInputOverlayRecovery(); }
        this.startPolling();
        this.poll().catch((): void => {});
      } else {
        this.cancelInputOverlayRecovery(false);
        this.stop();
      }
    })
  }
}
