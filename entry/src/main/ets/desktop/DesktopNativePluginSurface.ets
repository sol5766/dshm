import { webview } from '@kit.ArkWeb';
import { http } from '@kit.NetworkKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { KeyCode } from '@kit.InputKit';
import { url, util } from '@kit.ArkTS';
import { emitter } from '@kit.BasicServicesKit';
import { getArray, getBoolean, getField, getNumber, getRecord, getString, isRecord, isStringArray, toStringArray, parseJson } from 'connection';
import { INPUT_OVERLAY_PROXY_METHODS, INPUT_RIGHT_PAYLOAD_MAX_CHARS,
  INPUT_RIGHT_PAYLOAD_MAX_ATTACHMENTS, INPUT_RIGHT_PAYLOAD_MAX_REFERENCES } from 'dshcompat';
import type { InputOverlayProxy } from 'dshcompat';
import { HostStore, installScopedWebDownloadDelegate, openExternalUrl } from 'platform';
import { desktopWorkspaceSkinStorageSignalScript, DESKTOP_WORKSPACE_SKIN_STORAGE_EVENT,
  DESKTOP_WORKSPACE_SKIN_STORAGE_SIGNAL_PREFIX } from './DesktopWorkspaceSkinScript';
import { DesktopShortcutRow, desktopShortcutLabels } from './DesktopShortcuts';
import { Fs, Lh, Radius } from 'appstate';
import { desktopFocusBox } from './DesktopFocus';
import { DESKTOP_ELEVATION_PANEL_OFFSET_Y, DESKTOP_ELEVATION_PANEL_RADIUS, DESKTOP_HAIRLINE_BORDER,
  DESKTOP_MENU_BLUR, DESKTOP_RADIUS_LG, DESKTOP_RADIUS_XL } from './DesktopSurfaceTokens';
import { DESKTOP_SUBMENU_SIDE_RIGHT, DESKTOP_SUBMENU_SIDE_INLINE, DESKTOP_SUBMENU_VIEWPORT_EDGE,
  DesktopSubmenuPlacement, DesktopSubmenuRect, placeDesktopSubmenu } from './DesktopSubmenuLayout';
import { desktopLauncherIcon, desktopLauncherIconKey } from './DesktopLauncherIcons';
import { DesktopPluginArtwork, desktopPluginArtworkKey } from './DesktopPluginArtwork';
import { DESKTOP_SETTINGS_LITE_AUTH_DEADLINE_MS, DESKTOP_SETTINGS_LITE_TIMEOUT_MS,
  DESKTOP_SETTINGS_LITE_TIMING_BUDGET, desktopSettingsLiteAuthCookieUrl,
  desktopSettingsLiteAuthExchangeUrl, desktopSettingsLiteEnabled, desktopSettingsLocaleRouteUrl, desktopSettingsLiteReason,
  desktopSettingsLiteSessionCookie, desktopSettingsLiteTarget, desktopSettingsLiteTimingLine,
  desktopSettingsLiteTimingStage } from './DesktopSettingsLite';
import { CompatMirrorSurface } from './CompatMirrorSurface';
import { compatIdleTree } from './CompatUiProtocol';
import type { CompatAction, CompatTree } from './CompatUiProtocol';
import {
  DESKTOP_COMPAT_MAX_PUSH_CHARS,
  DESKTOP_COMPAT_MAX_SCRIPT_RESULT_CHARS,
  DESKTOP_COMPAT_PUSH_METHODS,
  DESKTOP_COMPAT_SHADOW_ENABLED,
  DesktopCompatEnvelope,
  desktopCompatActionScript,
  desktopCompatEnvelopeCheck,
  desktopCompatStateScript,
  desktopCompatSubscribeScript,
  desktopCompatUnsubscribeScript,
  desktopCompatWireAction
} from './DesktopCompatRuntimeCoordinator';
import {
  DESKTOP_FILE_ROW_MAX_PAYLOAD_BYTES,
  DESKTOP_FILE_ROW_MAX_REQUEST_BYTES,
  DesktopFileRowEnvelopeCheck,
  DesktopFileRowInvokeCheck,
  DesktopFileRowModalState,
  DesktopFileRowRequestCheck,
  desktopFileRowEnvelopeCheck,
  desktopFileRowInvokeCheck,
  desktopFileRowReadyEnvelope,
  desktopFileRowRequestCheck
} from './DesktopFileRowActionProtocol';

// R265：把纯协议边界与强类型签名一并导出给后续整合方（不新增桥方法、不改 dshcompat）。
export {
  DESKTOP_FILE_ROW_ENVELOPE_KIND,
  DESKTOP_FILE_ROW_HOST_GLOBAL,
  DESKTOP_FILE_ROW_MAX_ID_CHARS,
  DESKTOP_FILE_ROW_MAX_PAYLOAD_BYTES,
  DESKTOP_FILE_ROW_MAX_REQUEST_BYTES,
  DESKTOP_FILE_ROW_MAX_ROWS,
  DESKTOP_FILE_ROW_MAX_ROW_BYTES,
  DesktopFileRowEnvelopeCheck,
  DesktopFileRowInvokeCheck,
  DesktopFileRowInvokePayload,
  DesktopFileRowModalState,
  DesktopFileRowRequestCheck,
  DesktopFileRowRequestPayload,
  desktopFileRowEnvelopeCheck,
  desktopFileRowInvokeCheck,
  desktopFileRowReadyEnvelope,
  desktopFileRowRequestCheck,
  desktopFileRowUtf8Bytes
} from './DesktopFileRowActionProtocol';

/** R59-1：lite 会话 cookie 原生换取（同源根路径 `GET /?token=`）的连接 / 读取上限，与硬超时同源。 */
const LITE_AUTH_TIMEOUT_MS: number = DESKTOP_SETTINGS_LITE_AUTH_DEADLINE_MS;
/** R58-1：token 换取响应正文上限（正常仅 303 空体；防止异常响应拉大内存）。 */
const LITE_AUTH_BODY_LIMIT: number = 4096;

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
/**
 * R36：`presetSection` 的首分区哨兵。插件接口 WebUI 支默认传它而不是具体首分区 id：
 * 宿主侧目录可能尚未到达，等到页面目录到达（onSections → reportSettingsSections）后
 * 再按当前目录解析到首分区并下发 `api.select`，不锁死某个 id、也不沿用上次插件分区选择。
 */
export const DESKTOP_PLUGIN_SETTINGS_FIRST_SECTION: string = '@first';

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
 * 插件管理器槽位：把 stock 插件页里 `plugins.*` 槽位的**原版贡献区块**按精确目标
 * （页签 id / 官方插件 id / `<包名>#<行 id>`）单独露出，供原生在对应位置内嵌。
 *
 * 页面拿 `__DSHM_NATIVE_PLUGIN_MANAGER_SLOT__ = { slot, target }`：
 *   · 先选中 stock `plugins` 主面板，再按槽位语义导航（页签 / 包详情 / 行详情 / 添加菜单）；
 *   · 只给命中区块及其祖先链打可见标记，其余正文隐藏；
 *   · `snapshot().contentHeight` 是贡献区块的自然高度；不可精确隔离时报错串，
 *     由原生退到调用方给的原生兜底（不伪造"没有贡献"）。
 */
export const DESKTOP_NATIVE_PLUGIN_MODE_MANAGER_SLOT: string = 'plugin-manager-slot';
/** R196-P0.1：添加菜单槽位 id（与 DesktopPluginManagerSlot 常量同值，避免循环引用）。 */
const MANAGER_SLOT_ADD_ACTIONS: string = 'plugins.add.actions';
/** R453：Web 持焦导航键后读取 DOM 边界归还标识的延迟（等本次 keydown 在 DOM 内完成判定）。 */
const MANAGER_SLOT_ADD_MENU_READ_DELAY_MS: number = 20;
/** R289：`plugins.tab` 目录只读协议的上限与保留 id（宿主 client.js 同口径）。 */
const MANAGER_SLOT_TAB: string = 'plugins.tab';
const MAX_MANAGER_TABS: number = 32;
const MAX_MANAGER_TAB_ID_CHARS: number = 256;
const MAX_MANAGER_TAB_LABEL_CHARS: number = 120;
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
 * 用户消息**图片**子槽面：与 `user-before` 共用同一份透明宿主、精确目标 `{messageId,turn,seq}`
 * 与状态回报；页面侧在 `UserMessageNodeView` 里只把真实图片附件交给原版
 * `conversation.chat.user.images`，宿主侧按该槽的第三方注册决定是否点亮。
 * 未注册时页面报 `user-slot-unregistered`，原生直接关闭浮层、保留原生气泡。
 */
export const DESKTOP_NATIVE_PLUGIN_MODE_USER_IMAGES: string = 'user-images';
/** 用户消息**内容栈**子槽面：由原版 `conversation.chat.user.content` 工厂整段渲染。 */
export const DESKTOP_NATIVE_PLUGIN_MODE_USER_CONTENT: string = 'user-content';
/** 用户消息**文本工厂**子槽面：由原版 `conversation.user.text` 工厂渲染并保留其节点分派。 */
export const DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT: string = 'user-text';
/** 用户消息**文本节点**子槽面：同文本工厂渲染，宿主按 `conversation.user.text.node` 注册判面。 */
export const DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT_NODE: string = 'user-text-node';
export const DESKTOP_NATIVE_PLUGIN_MODE_USER_ACTIONS: string = 'user-actions';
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
 * 命令 / 工具两族的**共用原位通道**（wave6）：一条透明 ArkWeb 同时承载两族的已核验 seat。
 *
 * 与 wave5 的两块独立宿主相比：正文里只多这一份页面（不是两份），没有注册时整条通道不建、
 * 也不显示；seats 的位置**不再**由页面收成顶部浮卡，而是按宿主实测的逐节点矩形
 * （`nodeGeometry`，真实节点 key + `onAreaChange`）在原位固定，宿主的 `responseRegion`
 * 也收敛到这些矩形——只有匹配区域接收交互，其余点击照常落到原生正文。
 */
export const DESKTOP_NATIVE_PLUGIN_MODE_NODE_LANE: string = 'node-lane';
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
 * 整壳槽位原生面（本轮九个）：每个槽各自一块同源透明 ArkWeb，宿主按对应
 * 原生位置挂载。页面只在台账里读到**第三方真实注册**时把该槽的原版 DOM 标记出来
 * 并报告实测尺寸；未注册 / 未上屏一律 `ready=false`，ArkWeb 保持透明、不参与命中，
 * 不遮挡任何原生内容。九个模式互不替代，也不回退到原版整页。
 */
export const DESKTOP_NATIVE_PLUGIN_MODE_SHELL_LEADING: string = 'shell-leading';
export const DESKTOP_NATIVE_PLUGIN_MODE_SHELL_BOTTOM: string = 'shell-bottom';
export const DESKTOP_NATIVE_PLUGIN_MODE_SHELL_QUOTA_NOTICE: string = 'shell-quota-notice';
export const DESKTOP_NATIVE_PLUGIN_MODE_ROOT_SLOT: string = 'root-slot';
export const DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_PICKER_DIRECTORY_FLOW: string = 'workspace-picker-directory-flow';
export const DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_TOAST: string = 'workspace-toast';
export const DESKTOP_NATIVE_PLUGIN_MODE_CONTEXT_MENU_BUTTON: string = 'context-menu-button';
export const DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_PICKER: string = 'workspace-picker';
export const DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_TOAST_CONTENT: string = 'workspace-toast-content';
/**
 * 整壳槽位注册聚合探针：一张 1×1 的隐藏宿主页，只汇总九个槽里**第三方真实注册**的模式名。
 *
 * 原生据此决定挂哪几块槽位宿主；九个槽未注册时不再各起一份完整 ArkWeb，避免资源开销。
 * 探针自身不露出任何内容、不接命中，快照沿用 `sections` 承载「模式名」清单。
 */
export const DESKTOP_NATIVE_PLUGIN_MODE_SHELL_SLOTS: string = 'shell-slots';
/**
 * 侧栏槽位投影：把原生负责的 `sidebar.*` 槽位从 webui-fallback 提升为原生承载。
 *
 * 与页脚投影同 kind：同一份同源透明 ArkWeb、按内容实测高度撑开、0 高度不占位。
 * 差别是**带一个槽位 id**（`presetSidebarSlotId`）：页面不注册任何 main 面板、不改原版
 * 选中态，只把原版 renderer 在侧栏真实位置打出的 `[data-slot="<id>"]` 锚点裁出来；
 * id 不在白名单里时页面只保留空桥，本面保持 0 高度。
 */
export const DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_SLOT: string = 'sidebar-slot';

/**
 * 本插件负责转正的侧栏槽位白名单（与宿主 client.js 的 SIDEBAR_SLOT_OWNERS 逐字一致）。
 *
 * 只收**真实 SlotMap 槽位**：原版核心把 `sidebar.files.*` / `sidebar.panel.icon` /
 * `sidebar.panel.trailing` 声明为 `SlotFactoryMap` 的 Factory 定义（`registerFactory`），
 * 不是可注册槽位；第三方能注册的是它们声明出来的子槽位（`sidebar.panellist` /
 * `sidebar.panellist.trailing`）。`sidebar` 本身也不在这里：它被 ui-sidebar 自己占用，
 * 再投影一份等于把整个侧栏塞进侧栏。
 */
const DESKTOP_SIDEBAR_SLOT_IDS: string[] = [
  // 根 `sidebar` 槽：与 client.js 的 SIDEBAR_SLOT_OWNERS 首项逐字一致。只有第三方**整体接管
  // 整列侧栏**时才命中；命中后宿主在最外层 Stack 里挂这一份根投影，实际就绪才替代原生侧栏，
  // 未就绪 / 失败一律保持原生侧栏，不拦截任何原生内容。
  'sidebar',
  'sidebar.brand.mark',
  'sidebar.brand.name',
  'sidebar.toggle.badge',
  'sidebar.panellist',
  'sidebar.panellist.trailing',
  'sidebar.panellist.actions',
  'sidebar.session.action',
  'sidebar.workspaces',
  'sidebar.workspaces.directoryFlow',
  'sidebar.workspaces.session.row.action',
  'sidebar.settings',
  'sidebar.footer.action',
  'sidebar.session.row.leading',
  'sidebar.session.row.trailing',
  'sidebar.session.row.hover',
  // 面板行工厂槽：原版侧栏每个面板行都调一次 `renderFactorySlot`，只能按原生注入的
  // 真实面板 id 锁行投影（见 `desktopSidebarPanelId`），不能整列当成一个锚点。
  'sidebar.panel.icon',
  'sidebar.panel.trailing'
];

/**
 * 面板行工厂槽：与 client.js 的 `SIDEBAR_PANEL_ROW_FACTORY_IDS` 逐字一致。
 * 这两个名字在原版核心是 `SlotFactoryMap` 定义（不是可注册槽位），页面上每个面板行
 * 都有一份同名包装，**必须**带真实面板 id 才能取到唯一锚点。
 */
export function desktopSidebarPanelFactorySlot(value: string): boolean {
  const slotId: string = desktopSidebarSlotId(value);
  return slotId === 'sidebar.panel.icon' || slotId === 'sidebar.panel.trailing';
}

/** 原生注入的面板 id 裁剪：非法字符 / 超长 / 误把槽名当面板 id 一律空串。 */
export function desktopSidebarPanelId(value: string): string {
  const trimmed: string = typeof value === 'string' ? value.trim() : '';
  if (trimmed.length === 0 || trimmed.length > 96) {
    return '';
  }
  for (let i = 0; i < trimmed.length; i++) {
    const code: number = trimmed.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      return '';
    }
  }
  return trimmed.indexOf('sidebar.') === 0 ? '' : trimmed;
}

/**
 * 逐会话行槽位：这些 id 的锚点在原版页面上**每行一个**（会话行 `data-row-key="session:<id>"`），
 * 必须带真实 sessionId 才能定位；不带绑定时任何调用点都拿不到唯一锚点。
 */
const DESKTOP_SIDEBAR_SESSION_SLOT_IDS: string[] = [
  'sidebar.workspaces.session.row.action',
  'sidebar.session.row.leading',
  'sidebar.session.row.trailing',
  'sidebar.session.row.hover'
];

/** 该槽位是否必须按真实会话行绑定（白名单外的 id 一律 false）。 */
export function desktopSidebarSessionSlot(value: string): boolean {
  const slotId: string = desktopSidebarSlotId(value);
  return slotId.length > 0 && DESKTOP_SIDEBAR_SESSION_SLOT_IDS.includes(slotId);
}

/** 会话行槽位绑定的 sessionId 裁剪：只收可打印、定长以内的 id，其余返回空串。 */
export function desktopNativePluginSidebarSession(value: string): string {
  const trimmed: string = typeof value === 'string' ? value.trim() : '';
  if (trimmed.length === 0 || trimmed.length > 128) {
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

/** 预检清单（与页面 `sidebarSlotHit()` 的允许集合同源）。 */
export function desktopSidebarSlotIds(): string[] {
  return DESKTOP_SIDEBAR_SLOT_IDS.slice();
}

/** 校验并裁剪侧栏槽位 id；不在白名单里的值返回空串（页面据此不注册面板）。 */
export function desktopSidebarSlotId(value: string): string {
  const trimmed: string = typeof value === 'string' ? value.trim() : '';
  if (trimmed.length === 0 || trimmed.length > 96) {
    return '';
  }
  for (let i = 0; i < trimmed.length; i++) {
    const code: number = trimmed.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      return '';
    }
  }
  return DESKTOP_SIDEBAR_SLOT_IDS.includes(trimmed) ? trimmed : '';
}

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
/** composer / input / hero 族原版原位面：逐槽钉到原生控件几何，未就绪槽回退原生。 */
export const DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_SEATS: string = 'composer-seats';
/**
 * 会话整域回退面（第五轮）：把**真实原版**的整段区域搬进原生对应位置。
 *
 * 与 `session-header` 的区别：那一个只露一段工具条、由原生按需打开浮层；这两个是
 * 常驻区域本身（会话头 / 会话正文），命中后由原生在**同一位置**挂一块同源 ArkWeb，
 * 页面只让命中的槽位子树可见并固定到该区域的真实几何。审批卡 / 计划评审动作条不在
 * 本域接通，由对应领域组负责，这里不留同名模式预留。
 *
 * 命中条件是槽位包装的 `data-plugin` 属于第三方；仍是 stock 注册时页面报
 * `region-native-fallback`，原生继续画自己的 UI —— 这就是"无插件原生兜底"。
 * 顶层替换只发生在**确有第三方注册**的那一段，其余区域保持原生。
 */
export const DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_HEADER: string = 'conversation-header';
export const DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_BODY: string = 'conversation-body';
/**
 * 设置域单槽宿主（settings-domain）：17 个设置 / 连接器槽位的统一 ArkUI 挂载模式。
 * 组件实现见 `DesktopSettingsDomainSlot.ets`；这里登记模式常量，契约门禁按它两侧对账。
 * 该常量是 settings-domain 的**唯一真源**：`DesktopSettingsDomainSlot.ets` 直接 import 它做
 * `__DSHM_NATIVE_PLUGIN_SURFACE_MODE__` 注入，本文件不得反过来 import 槽位组件（无循环）。
 */
export const DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS_DOMAIN: string = 'settings-domain';
/**
 * 原版审批卡（`conversation.approval.card` 工厂 + `conversation.approval.detail` 子槽）。
 *
 * 原生审批卡仍是自绘主面；只有第三方真实注册了 detail 子槽时，本形态才把**同一请求**
 * 的原版卡按实测高度嵌进原生审批位，并与注入的 `requestKey` / `callId` / 会话逐字绑定。
 * 请求结束、目标不符或卡片忙时页面报告 `expired`，整卡不可点击；未注册时返回
 * `approval-unregistered`，宿主保留原生自绘卡，不遮挡、不空白。
 */
export const DESKTOP_NATIVE_PLUGIN_MODE_APPROVAL_CARD: string = 'approval-card';
/**
 * 原版计划评审动作条（`conversation.plan-review.actions` 列表槽）。
 *
 * 只显示原版 `PlanReviewPanel` 里真实注册的第三方动作，与原生计划评审卡同请求绑定；
 * 未注册时报告 `plan-review-unregistered`，宿主保留原生「讨论 / 批准」动作。
 */
export const DESKTOP_NATIVE_PLUGIN_MODE_PLAN_REVIEW_ACTIONS: string = 'plan-review-actions';
/**
 * 原版 Forge 评审页（`forge.review.conversation` 所在主面板 `forge-review`）。
 *
 * 仅在该槽有真实注册、且 `main` 里有 `forge-review` key 时，选中原版评审主面板并只露出
 * `[data-forge-review-page]`；不换整页 WebUI、不重画评审内容。
 */
export const DESKTOP_NATIVE_PLUGIN_MODE_FORGE_REVIEW: string = 'forge-review';
/**
 * 会话正文 HOC 包裹层：`conversation.hero.frame` 的隔离承载面。
 *
 * 该槽没有自己的 DOM 标记，HOC 只把整段滚动正文裹起来、把装饰画在包裹层上。原生只在
 * **第三方**层真实注册时按注入会话（或唯一 hero 锚点）隔离出这块包裹内容，官方滚动正文
 * 仍由原生绘制；未注册 / 官方层 / 无真实包裹时整层透明且不接命中。
 */
export const DESKTOP_NATIVE_PLUGIN_MODE_HERO_FRAME: string = 'hero-frame';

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
/** assistant-render 正文站注册清单上限：白名单 7 条，这里兜底异常页面的超长清单。 */
const MAX_CHAT_BODY_SLOTS: number = 16;
/** 与宿主 client.js 的 assistant-render 正文槽白名单同口径；页面上报的槽名不在此列一律丢弃。 */
const CHAT_BODY_SLOT_WHITELIST: string[] = [
  'conversation.chat.reasoning.body',
  'conversation.chat.message.images',
  'conversation.chat.flow',
  'conversation.chat.markdown.fence',
  'conversation.chat.text-interaction',
  'conversation.chat.reasoning.content',
  'conversation.images.content'
];
/**
 * 正文子槽的原生承载位：都经 `assistant-render` 的原版整段渲染面在同一位置承载。
 * `conversation.chat.flow / text-interaction` 是列级锚点（原版消息列的同一块正文），
 * 其余是 seat 子树内的正文渲染点；原生不另起 WebView，也不重画节点。
 *
 * 该表就是“缺位置必须新建”的显式登记：快照里的槽名只有当它能解析到一个原生承载位时才保留，
 * 未知槽名（旧页面 / 异常页面）在解析阶段丢弃。
 */
const CHAT_BODY_SLOT_MOUNTS: string[] = [
  DESKTOP_NATIVE_PLUGIN_MODE_ASSISTANT_RENDER,
  DESKTOP_NATIVE_PLUGIN_MODE_ASSISTANT_RENDER,
  DESKTOP_NATIVE_PLUGIN_MODE_ASSISTANT_RENDER,
  DESKTOP_NATIVE_PLUGIN_MODE_ASSISTANT_RENDER,
  DESKTOP_NATIVE_PLUGIN_MODE_ASSISTANT_RENDER,
  DESKTOP_NATIVE_PLUGIN_MODE_ASSISTANT_RENDER,
  DESKTOP_NATIVE_PLUGIN_MODE_ASSISTANT_RENDER
];

/**
 * 解析一个正文槽的原生承载位（空串 = 没有原生位置，快照必须丢弃）。
 * @param name - 页面上报的槽位 id。
 * @returns 承载 mode（当前统一为 assistant-render），未登记返回空串。
 */
function desktopNativePluginChatBodySlotMount(name: string): string {
  const index: number = CHAT_BODY_SLOT_WHITELIST.indexOf(name);
  if (index < 0 || index >= CHAT_BODY_SLOT_MOUNTS.length) { return ''; }
  return CHAT_BODY_SLOT_MOUNTS[index];
}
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
  'tool.view.cordis',
  'conversation.chat.user.images',
  'conversation.chat.user.content',
  'conversation.chat.user-actions',
  'conversation.chat.user.before',
  'conversation.user.text.node',
  'conversation.user.text',
  'conversation.trajectory.images'
];
/** 多 kind 选座节点清单上限：异常页面不能让清单无限增长。 */
const MAX_SEAT_NODES: number = 64;
/**
 * composer-seats 的槽 id 白名单：页面只按这些 id 报逐槽状态，别名 / 伪造 id 一律丢弃，
 * 原生也只用这份白名单决定隐藏哪个原生控件。
 */
const COMPOSER_SEAT_IDS: string[] = [
  'conversation.composer',
  'conversation.composer.bar',
  'conversation.composer.dock',
  'conversation.input.model',
  'conversation.input.permission',
  'conversation.input.plan',
  'conversation.input.attachments',
  'conversation.input.activity',
  'conversation.input.placeholder',
  'conversation.hero.workspace',
  'conversation.hero.agentPreset',
  'conversation.hero.brand.mark'
];
/** composer-seats 矩形表的最大槽数与单边尺寸（与宿主校验同口径）。 */
const MAX_COMPOSER_SEATS: number = 32;
const MAX_COMPOSER_SEAT_EDGE: number = 4096;
/** 输入浮层同页上报的 composer dock 高度上限（vp）：超过一律收敛，负值 / 非法归 0。 */
const MAX_COMPOSER_DOCK_HEIGHT: number = 240;
/** 分区按钮文案的字符上限：页面给的 label 只作为按钮文字，超长一律截断。 */
const MAX_SECTION_LABEL_CHARS: number = 64;
/** 侧栏「创建插件」草稿的字符上限：超长视为畸形动作，不交给宿主。 */
const MAX_SIDEBAR_PROMPT_CHARS: number = 4096;
/** R262：file-actions 原版图标数据 URI 前缀（仅 SVG base64，不接受外链或任意 HTML）。 */
const FILE_ACTION_ICON_DATA_PREFIX: string = 'data:image/svg+xml;base64,';
/** R262：file-actions 图标数据 URI 整串（含前缀）字符上限 12 KiB，超限整条不接收。 */
const MAX_FILE_ACTION_ICON_DATA_CHARS: number = 12 * 1024;
/** command-menu 快照的受控阶段；只有 candidate 候选行可携带插件 SVG，其余阶段不泄漏图标。 */
const DESKTOP_COMMAND_MENU_STAGE_CANDIDATE: string = 'candidate';
const DESKTOP_COMMAND_MENU_STAGE_OPTIONS: string = 'options';
const DESKTOP_COMMAND_MENU_STAGE_CONFIRM: string = 'confirm';
/** 命令菜单草稿 claim 名的字符上限：它只是"这次写回"的精确命名，超长即畸形请求。 */
const MAX_COMMAND_DRAFT_KIND_CHARS: number = 64;
/** 命令菜单 consume 草稿携带的规范命令名长度上限。 */
const MAX_COMMAND_CONSUME_NAME_CHARS: number = 128;
/** 命令菜单搜索查询与占位文案的字符上限（与伴生侧 COMMAND_SEARCH_MAX 同口径）。 */
const MAX_COMMAND_SEARCH_CHARS: number = 256;
/** R156 命令搜索 activeRowId 字符上限（仅用于桥快照行 id 透传）。 */
const MAX_COMMAND_SEARCH_ACTIVE_ROW_CHARS: number = 512;
/** 就绪文档的轮询周期：页面内点击与原生点击都会改 selected，需要跟手。 */
const POLL_MS: number = 900;
/** R23-2：槽位 / 设置测量面快照稳定后的退避轮询周期（ms），仍保留低频心跳刷新真实槽位。 */
const POLL_IDLE_MS: number = 4000;
/** R23-2：连续多少次快照完全一致后才进入低频心跳（900ms × 3 ≈ 2.7s）。 */
const POLL_STABLE_ROUNDS: number = 3;
/**
 * R142：node-lane 页面撤销几何时的固定 console 唤醒标记。
 * 仅是不可信提示：不携带动作 / 数据 / 授权，只允许触发一次既有受保护轮询再核实。
 */
const NODE_LANE_INVALIDATED_MARKER: string = 'DSHM_NODE_LANE_INVALIDATED_V1';
/**
 * R25-3：设置分区切换 / 原生选择成功后的即时补拍节拍（ms）。
 * 下一帧先拍一次（同页 select 已完成，新分区与实测高度当拍上屏），
 * 隔一小拍再确认一次异步提交后的高度；稳定后直接回 POLL_IDLE_MS 稳态心跳。
 */
const POLL_SWITCH_FRAME_MS: number = 16;
const POLL_CONFIRM_MS: number = 140;
/**
 * R55-6：compat 镜像覆盖期停表 watchdog 的单次校验下限（ms，≥10s）。
 * 进入覆盖期只排一次 setTimeout 校验（不轮询、无每帧 timer）；健康即结束，
 * 覆盖退出 / 退订 / 销毁 / 重载时清理；异常（掉线 / 状态失配 / 漏推）整面回退可见 C。
 */
const COMPAT_COVER_WATCHDOG_MS: number = 15000;
/** 文档已加载但桥一直不就绪的容忍上限：超时落到失败卡，给出重试。 */
const BRIDGE_TIMEOUT_MS: number = 12000;
/** 插件清单变化后的重载防抖：装机 / 启停会连发多条事件，抖动期内只重载一次。 */
const PLUGIN_RELOAD_DEBOUNCE_MS: number = 600;
/** generalInline 内容高度上限：测量值按严格整数、0..上限归一化，异常页面不能把设置轨道撑爆。 */
const MAX_INLINE_CONTENT_HEIGHT: number = 20000;
/** 插件管理器槽位贡献区块的高度上限（vp）：单块贡献不能撑爆详情 / 菜单。 */
const MAX_MANAGER_SLOT_HEIGHT: number = 4000;
/** 槽位贡献测量期的探测高度（vp）：0 高会让 ArkWeb 失去有效视口。 */
const MANAGER_SLOT_PROBE_HEIGHT: number = 1;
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
/** 审批 / 计划评审原版正文的实测高度上限（vp）；异常页面不能把原生审批位撑爆。 */
const MAX_APPROVAL_CONTENT_HEIGHT: number = 20000;
/**
 * 侧栏槽位投影的探测高度（vp）与上限。品牌 / 面板页签等槽位通常只有一行高，
 * 文件树 / 工作区槽位可能更高；上限 640vp（约侧栏可视区），不让第三方内容盖住主区。
 */
const SIDEBAR_SLOT_PROBE_HEIGHT: number = 32;
const MAX_SIDEBAR_SLOT_HEIGHT: number = 640;

/** 插件设置页的分区快照；`sections` 的顺序即页面给出的顺序。 */
export interface DesktopNativePluginSection {
  id: string;
  label: string;
  before?: string;
}

/** command-menu 搜索框快照：仅在原版 popup 可搜索时非 null；query / placeholder 均有界。 */
export interface DesktopNativePluginCommandSearch {
  query: string;
  placeholder: string;
  /** R156：当前高亮行 id；空串表示无高亮，缺字段表示旧桥不支持 moveSearch。 */
  activeRowId?: string;
  /** R161：新桥支持 hover 调用 highlightSearch 同步原版 active；缺字段为旧桥。 */
  highlightSupported?: boolean;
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
  /**
   * R262/R713：file-actions 与 command-menu 行透传的 Host 已着色 SVG 数据 URI（base64，整串 ≤ 12 KiB）。
   * 只做前缀 / 字符集 / 长度校验；真正净化由 DesktopPluginArtwork / desktopPluginSvg 负责，其余模式省略。
   */
  iconData?: string;
  /** 可选的内置菜单锚点：目标前 / 后插入；沿用分区锚点的安全 ID 边界，缺省表示无锚点。 */
  beforeBuiltinId?: string;
  afterBuiltinId?: string;
  /** 可选页脚标记；缺省为否。 */
  afterContent?: boolean;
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
  private submitRightHandler: ((snapshot: string, text: string, payloadJson?: string) => boolean)
    | undefined = undefined;
  private preeditHandler: ((active: boolean) => boolean) | undefined = undefined;

  bind(capture: () => string, insert: (snapshot: string, text: string) => boolean,
    captureRight: () => string,
    submitRight: (snapshot: string, text: string, payloadJson?: string) => boolean,
    preedit: (active: boolean) => boolean = (): boolean => false): void {
    this.captureHandler = capture;
    this.insertHandler = insert;
    this.captureRightHandler = captureRight;
    this.submitRightHandler = submitRight;
    this.preeditHandler = preedit;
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

  submitInputRightAction(snapshot: string, text: string, payloadJson?: string): boolean {
    if (this.submitRightHandler === undefined) { return false; }
    return this.submitRightHandler(snapshot, text, payloadJson);
  }

  /** 合成预编辑拒发测试桥；仅影响输入区右侧动作守卫。 */
  setInputRightPreedit(active: boolean): boolean {
    if (this.preeditHandler === undefined) { return false; }
    return this.preeditHandler(active);
  }

  // ── R52-1：通用兼容影子推送入口（同一 javaScriptProxy 对象上的新增方法） ──────────
  private compatPushHandler: ((raw: string) => void) | undefined = undefined;

  bindCompatPush(handler: (raw: string) => void): void {
    this.compatPushHandler = handler;
  }

  /** 页面 compat 运行时的 sink 入口：只转发字符串，长度/JSON/信封校验在宿主侧完成。 */
  compatPush(json: string): void {
    if (this.compatPushHandler === undefined) { return; }
    if (typeof json !== 'string' || json.length === 0) { return; }
    this.compatPushHandler(json);
  }
}

/** 添加菜单贡献区把键盘边界交还原生时使用的目标：全局首行 / 原生末个可用行 / 退回进入前所在原生行。 */
export const DESKTOP_MANAGER_SLOT_HANDOFF_FIRST: number = 1;
export const DESKTOP_MANAGER_SLOT_HANDOFF_LAST: number = 2;
export const DESKTOP_MANAGER_SLOT_HANDOFF_RESTORE: number = 3;

/**
 * R453：原生添加菜单与第三方贡献区之间的双向焦点桥。
 *   · focus(step)：原生行到边界 → 贡献区首项（step > 0）/ 末项（step < 0）；
 *   · handoff(edge)：Web 持焦时 DOM 判定到边界（或进入失败）→ 归还原生行（FIRST / LAST / RESTORE）。
 * 两侧处理器各自按实例 owner 绑定 / 解绑，旧实例卸载不得清掉新实例已绑定的处理器。
 */
export class DesktopManagerSlotFocusBridge {
  private focusOwner: Object | undefined = undefined;
  private focusHandler: ((step: number) => boolean) | undefined = undefined;
  private handoffOwner: Object | undefined = undefined;
  private handoffHandler: ((edge: number) => boolean) | undefined = undefined;

  bind(owner: Object, handler: (step: number) => boolean): void {
    this.focusOwner = owner;
    this.focusHandler = handler;
  }

  /** 只解绑当前实例自己的处理器：旧实例卸载不得清掉新实例已绑定的处理器。 */
  unbind(owner: Object): void {
    if (this.focusOwner !== owner) { return; }
    this.focusOwner = undefined;
    this.focusHandler = undefined;
  }

  focus(step: number): boolean {
    if (this.focusHandler === undefined) { return false; }
    return this.focusHandler(step);
  }

  /** 原生菜单侧绑定边界归还处理器（与展示面侧的 focus 处理器互不覆盖）。 */
  bindHandoff(owner: Object, handler: (edge: number) => boolean): void {
    this.handoffOwner = owner;
    this.handoffHandler = handler;
  }

  unbindHandoff(owner: Object): void {
    if (this.handoffOwner !== owner) { return; }
    this.handoffOwner = undefined;
    this.handoffHandler = undefined;
  }

  handoff(edge: number): boolean {
    if (this.handoffHandler === undefined) { return false; }
    return this.handoffHandler(edge);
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

/**
 * 一个已定位正文节点的矩形（wave6）：真实节点 key + 相对正文 Stack 的 vp 坐标。
 * key 与页面 seat 的 `data-chat-node-key` / `data-chat-flow-key` 逐字比对，
 * 只有会话与 key 双匹配的 seat 才会在宿主 `responseRegion` 内被放到这个矩形上。
 */
export interface DesktopNativeNodeSeatRect {
  key: string;
  x: number;
  y: number;
  width: number;
  height: number;
  turn?: number;
  seq?: number;
  maxWidth?: number;
  measureOnly?: boolean;
  /** 行内滚动裁剪：相对完整 seat 顶/底裁掉的非负 vp 像素（仅 9:tool-call / 7:command）。 */
  clipTop?: number;
  clipBottom?: number;
}

export interface DesktopNativeBeforeSize {
  key: string;
  turn: number;
  seq: number;
  width: number;
  height: number;
}

/** 仅发送经过原生校验的实测矩形。空数组表示撤回全部节点。 */
interface DesktopNativeNodeLanePayload {
  sessionId: string;
  mode: string;
  rects: DesktopNativeNodeSeatRect[];
}

/**
 * 页面**实际锚定**的一条 seat（wave6 命中凭据）：宿主只认这里列出的精确键与坐标。
 * 页面每拍现报"这一拍真的把哪个 key 摆在哪个矩形上"，未注册 / 空 / 过期一律不在表里。
 */
export interface DesktopNativeNodeAnchor {
  key: string;
  turn?: number;
  seq?: number;
  x: number;
  y: number;
  width: number;
  height: number;
  /** 插件内容自然高度（vp），只用于下一轮布局，不参与当前命中校验。 */
  contentHeight?: number;
}

/** 输入浮层命中表逐项相等：仅在矩形真的变化时才写入 @State，避免每拍轮询都重设 responseRegion。 */
function sameDesktopNativeOverlayRegions(left: DesktopNativeOverlayRect[], right: DesktopNativeOverlayRect[]): boolean {
  if (left.length !== right.length) { return false; }
  for (let index = 0; index < left.length; index++) {
    if (left[index].x !== right[index].x || left[index].y !== right[index].y ||
      left[index].width !== right[index].width || left[index].height !== right[index].height) {
      return false;
    }
  }
  return true;
}

let desktopSurfacePageFocusSequence: number = 0;

/** 每个插件面 ArkWeb 实例一个稳定的焦点 ID：requestFocus 只按该 ID 找到自己的承载页。 */
function nextDesktopSurfacePageFocusId(): string {
  desktopSurfacePageFocusSequence += 1;
  return 'desktopNativePluginSurfacePageFocus-' + desktopSurfacePageFocusSequence.toString();
}

function parseInputOverlayRegions(root: Object): DesktopNativeOverlayRect[] {
  // 单份命中表至多保留 32 个精确矩形；每组最多扫描 256 项、每组最多收 32 个有效项，
  // 异常页面给出超长数组时也不会无限扫描。
  const maxRegions: number = 32;
  const maxScanPerGroup: number = 256;
  const maxPerGroup: number = 32;
  const controls: Object[] = getArray(root, 'controls') ?? [];
  const portals: Object[] = getArray(root, 'portals') ?? [];
  // 右侧输入槽（`conversation.input.right`）的控件矩形必须并进同一份命中表：
  // 只有列在这里的矩形才会进 `responseRegion`，否则原生输入区上那一段点不到页面控件。
  const right: Object | undefined = getRecord(root, 'right');
  const rightControls: Object[] = right === undefined ? [] : (getArray(right, 'controls') ?? []);
  // 左侧输入槽（`conversation.input.left`）同理：只进白名单形状的精确矩形。
  const left: Object | undefined = getRecord(root, 'left');
  const leftControls: Object[] = left === undefined ? [] : (getArray(left, 'controls') ?? []);
  // 保持既有顺序（controls → portals → right → left）：小量场景输出顺序不变，
  // 满载时再按组公平分配，避免靠前的整批控件把左右侧槽全部挤掉。
  const groups: Object[][] = [controls, portals, rightControls, leftControls];
  const groupRects: DesktopNativeOverlayRect[][] = [];
  const seen: DesktopNativeOverlayRect[] = [];
  let total: number = 0;
  for (let groupIndex = 0; groupIndex < groups.length; groupIndex++) {
    const source: Object[] = groups[groupIndex];
    const collected: DesktopNativeOverlayRect[] = [];
    const scanLimit: number = source.length < maxScanPerGroup ? source.length : maxScanPerGroup;
    for (let index = 0; index < scanLimit && collected.length < maxPerGroup; index++) {
      const rect: Object | undefined = getRecord(source[index], 'rect');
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
      // 只按完全相同的坐标去重，不看 id（真机上存在同名铅笔控件），也不做任何外接矩形合并。
      let duplicate: boolean = false;
      for (let seenIndex = 0; seenIndex < seen.length; seenIndex++) {
        const prior: DesktopNativeOverlayRect = seen[seenIndex];
        if (prior.x === x && prior.y === y && prior.width === width && prior.height === height) {
          duplicate = true;
          break;
        }
      }
      if (duplicate) { continue; }
      const normalized: DesktopNativeOverlayRect = { x: x, y: y, width: width, height: height };
      seen.push(normalized);
      collected.push(normalized);
      total++;
    }
    groupRects.push(collected);
  }
  const regions: DesktopNativeOverlayRect[] = [];
  if (total <= maxRegions) {
    for (let groupIndex = 0; groupIndex < groupRects.length; groupIndex++) {
      const list: DesktopNativeOverlayRect[] = groupRects[groupIndex];
      for (let index = 0; index < list.length && regions.length < maxRegions; index++) {
        regions.push(list[index]);
      }
    }
    return regions;
  }
  // 满载：按「最小已分配量」逐轮给有真实有效项的组分配，天然保证每个非空组至少 1 个，
  // 小需求组先被满足，剩余名额再均衡分给大组；同轮余数按既有组顺序优先。
  const allocated: number[] = [0, 0, 0, 0];
  let remaining: number = maxRegions;
  while (remaining > 0) {
    let lowest: number = -1;
    for (let groupIndex = 0; groupIndex < groupRects.length; groupIndex++) {
      if (allocated[groupIndex] >= groupRects[groupIndex].length) { continue; }
      if (lowest < 0 || allocated[groupIndex] < lowest) { lowest = allocated[groupIndex]; }
    }
    if (lowest < 0) { break; }
    let progressed: boolean = false;
    for (let groupIndex = 0; groupIndex < groupRects.length && remaining > 0; groupIndex++) {
      if (allocated[groupIndex] >= groupRects[groupIndex].length || allocated[groupIndex] !== lowest) {
        continue;
      }
      allocated[groupIndex]++;
      remaining--;
      progressed = true;
    }
    if (!progressed) { break; }
  }
  for (let groupIndex = 0; groupIndex < groupRects.length; groupIndex++) {
    const list: DesktopNativeOverlayRect[] = groupRects[groupIndex];
    for (let index = 0; index < allocated[groupIndex] && index < list.length && regions.length < maxRegions; index++) {
      regions.push(list[index]);
    }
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

/** R260：right-dock 面发给宿主原生页签菜单的只读面委托（对象身份即凭证）；换面 / 失效即撤销，旧对象 open 恒失败。 */
export interface DesktopDockTabMenuDelegate {
  readonly sessionId: string;
  readonly host: string;
  /** `documentEpoch:revision:dockTabMenuId`。 */
  readonly key: string;
  readonly open: () => boolean;
}

/** R289：`plugins.tab` 已注册贡献页签的投影（只读目录，不用于拼接 DOM 选择器）。 */
export interface DesktopNativePluginManagerTab {
  id: string;
  label: string;
}

/** `snapshot()` 的归一化结果（字段缺失时一律按"未就绪"处理）。 */
export interface DesktopNativePluginSnapshot {
  ready: boolean;
  /** R289：管理页贡献页签目录；缺失 / 非法项一律归一化为空或过滤，旧快照为 []。 */
  managerTabs: DesktopNativePluginManagerTab[];
  /** R289：本次 managerTabs 是否来自已声明槽位的当前成功读取；仅 true 时空目录可用于确认撤销。 */
  managerTabsReady: boolean;
  sections: DesktopNativePluginSection[];
  selected: string;
  closeRequested: boolean;
  /**
   * 会话面板模式下两个官方 Component Factory 的真实产物是否已在**同一会话**的真面板上屏：
   * · `details` —— `conversation.session.panel.details`（PanelDetails，HoverCard body portal）；
   * · `fold`    —— `conversation.session.panel.fold`（PanelFold 的真实折叠行）。
   * 页面只在第三方分区真的注册、且 factory 自己写出稳定属性后才置真；原生据此记录
   * 这两个工厂在会话面板位置的挂载事实（不重画、不跳原版整页）。
   */
  details: boolean;
  fold: boolean;
  /** 原版菜单是否打开；false 时不画原生行，只保留「原版菜单」兜底控件。 */
  menuOpen: boolean;
  /** 命令菜单实际阶段（仅 command-menu 快照投影：candidate/options/confirm；其余形态恒为空串）。 */
  stage: string;
  /** 扁平原版菜单模型，顺序即页面给出的顺序。 */
  menuItems: DesktopNativePluginMenuItem[];
  /** 命令菜单的原版 popup 搜索状态；null 表示当前不可搜索 / 不显示搜索框。仅 command-menu 消费。 */
  commandSearch: DesktopNativePluginCommandSearch | null;
  /** 页面浮层（提示 / 弹窗）是否可见：原生形态只在这时露出透明 ArkWeb。 */
  overlayVisible: boolean;
  /** 页面浮层是否要接管输入；非模态提示为 false，输入仍交给原生控件。 */
  overlayInteractive: boolean;
  /** 原版 file-row 动作完成后页面给出的按次关闭请求；仅 conversation-node + file-row opt-in 快照携带。 */
  overlayCloseRequested: boolean;
  /** 当前已 adopt 且 file-row 服务就绪的只读握手信号；仅 opt-in conversation-node 快照可携带。 */
  fileRowReady: boolean;
  overlayActionRegions: DesktopNativeToastActionRegion[];
  /** 页面给出的失败原因（如 `menu-empty`）；空串表示没有额外原因。 */
  error: string;
  /** 助手/动作卡扫描结论原样回传（`ready / assistant-actions-missing / -ambiguous / -target-mismatch / -empty`）；非助手族为空串。 */
  status: string;
  /** 动作卡/操作面扫描命中的后代节点数；非助手族为 0。 */
  children: number;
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
  /**
   * R26-2：`plugin-manager-slot` 探针页在**同一次 DOM 读取**里给出的逐出口贡献掩码
   * （bit0 = `plugins.item`，bit1 = `plugins.detail.actions`，bit2 = `plugins.detail.badge`，
   * bit3 = `plugins.detail.section`）。0 = 非探针 / 未确认贡献 / 旧页面未回传；宿主只在
   * 探针已确认有贡献（contentHeight > 0）时消费，0 按「未知」保守放行全部旧槽位。
   */
  contributionMask: number;
  managerConfigRows: string;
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
   * 输入浮层同页上报的 composer dock 高度（vp，0..240）：只在精确会话、已就绪且
   * 存在可见第三方贡献时 > 0；其它形态 / 非法读数恒为 0，由宿主收回预留空间。
   */
  composerDockHeight: number;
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
  /** composer-seats：逐槽原版承载状态（id 白名单过滤后原样透传）；未读数为空数组。 */
  composerSeats: DesktopNativeSeatSnapshot[];
  userSlotWidth: number;
  userSlotHeight: number;
  userActionHeld: boolean;
  /** 审批 / 计划评审：页面绑定的待处理请求键（每次现读；空串 = 没有可绑定请求）。 */
  requestKey: string;
  /** 审批：请求关联的工具调用 id（空串 = 请求未携带）。 */
  callId: string;
  /** 审批 / 计划评审 / Forge 评审：目标槽是否有真实的第三方注册。 */
  registered: boolean;
  /** 审批 / 计划评审：请求已关闭 / 已被替换 / 页面忙 ⇒ 原版卡可见但不可点击。 */
  expired: boolean;
  /**
   * 侧栏槽位预检：当前**确有第三方注册**的侧栏槽位 id（只由常驻设置自举面带回）。
   * 原生只给这份清单里的槽位挂投影 ArkWeb；清单为空时侧栏一个 WebView 都不起。
   */
  sidebarSlots: string[];
  /**
   * 面板行清单（与 `sidebarSlots` 同一份设置快照带回）：宿主据此**逐行**挂真实图标 / 尾部
   * 投影。行由这份列表提供，出现时不再叠加 `sidebar.panellist` 总投影，避免两块重叠。
   */
  sidebarPanelSlots: DesktopNativeSidebarPanelSlot[];
  /**
   * 设置自举预检：`forge.review.conversation` 有真实注册且 `main` 里有 `forge-review` key。
   * 宿主据此决定会话标题菜单是否露出 Forge 评审入口；未注册时入口不出现。
   */
  forgeReview: boolean;
  /**
   * R27-1：设置原版面顺带回报的域注册表摘要（白名单槽 + 项数 + key）；其它形态 / 旧页面为空。
   * `domainRegistryAvailable` 只在页面明确带回 `ready=true` 的注册表快照时为真。
   */
  domainRegistry: DesktopNativeDomainRegistrySlot[];
  domainRegistryAvailable: boolean;
  /** composer-seats 探测：同一份输入浮层快照现读，是否存在第三方真实槽贡献。 */
  composerSeatContribution: boolean;
  /**
   * 原位通道（node-lane）本拍**实际锚定**的 seat：精确节点 key + 页面写下的坐标。
   * 只有同时命中宿主自己那份矩形、同一会话、同一几何版本时才会进命中区；
   * 空数组 = 没有可放行的区域（未注册 / 未锚定 / 过期 / 滚动后旧坐标）。
   */
  nodeAnchors: DesktopNativeNodeAnchor[];
  nodeBeforeSizes: DesktopNativeBeforeSize[];
  /** 上面这份锚定清单所属的会话（空串 = 页面没有可认的会话）。 */
  nodeAnchorSessionId: string;
  /** 页面实际应用的几何载荷版本（空串 = 页面用的不是宿主推的那一份）。 */
  nodeGeometryVersion: string;
  /** hero-frame 探测：同一份输入浮层快照现读，是否有第三方 HOC 注册了正文包裹层。 */
  heroFrameContribution: boolean;
}

/** 侧栏面板行：`panelId` 是唯一身份，`icon` / `trailing` 表示该行两个工厂槽是否真有第三方。 */
export interface DesktopNativeSidebarPanelSlot {
  panelId: string;
  icon: boolean;
  trailing: boolean;
  label: string;
}

/**
 * R27-1：设置域注册表摘要（只读槽 id / 项数 / key；不含内容与用户数据）。
 * 与 `DesktopSettingsDomainRegistration` 结构等价，单独声明避免本组件反向 import 设置槽文件造成循环。
 */
export interface DesktopNativeDomainRegistrySlot {
  slot: string;
  count: number;
  keys: string[];
}

/** 设置域真实存在的 17 槽白名单副本（与 DesktopSettingsDomainSlot 的 DOMAIN_SLOT_IDS 保持逐项一致）。 */
export const DESKTOP_DOMAIN_REGISTRY_SLOT_IDS: string[] = [
  'settings.header', 'settings.close', 'settings.action', 'settings.notice',
  'settings.launcher', 'settings.launcher.notifications', 'settings.trigger',
  'settings.onboarding', 'settings.section.icon',
  'settings.models.sign-in', 'settings.models.provider-card', 'settings.models.footer',
  'settings.remoteConnection.content', 'settings.remoteConnection.extensions',
  'connectors.actions', 'connectors.custom', 'connector.account'
];
const DOMAIN_REGISTRY_MAX_SLOTS: number = 17;
const DOMAIN_REGISTRY_MAX_KEYS: number = 64;
const DOMAIN_REGISTRY_MAX_KEY_CHARS: number = 256;
const DOMAIN_REGISTRY_MAX_COUNT: number = 1024;

/**
 * R29-1：SURF 权威快照（一次 consume 内采齐的净化快照）。
 * 既有 onSections / onSidebarSlots / ... 对内部旧值去重，A/P 是新建隐藏实例时初值为空也未必触发；
 * 刷新轮改用本结构作为"这一拍真实看到了什么"的权威供数。`domainRegistry === null` 表示这次快照
 * 没有宣告域注册表就绪（或模式不是设置），轮次因此不完整、不写缓存。
 */
export interface DesktopSurfaceProbeReport {
  fullSettings?: boolean;
  /** 'settings' | 'shell-slots' */
  mode: string;
  sections: DesktopNativePluginSection[];
  sidebarSlots: string[];
  sidebarPanelSlots: DesktopNativeSidebarPanelSlot[];
  forgeReview: boolean;
  domainRegistry: DesktopNativeDomainRegistrySlot[] | null;
}

/** composer-seats 单槽读数：ready=false 即该槽回退原生控件（其余槽不受影响）。 */
export interface DesktopNativeSeatSnapshot {
  id: string;
  ready: boolean;
  error: string;
  width: number;
  height: number;
  module: string;
}

export function emptyDesktopNativePluginSnapshot(): DesktopNativePluginSnapshot {
  return { ready: false, sections: [], selected: '', closeRequested: false,
    managerTabs: [], managerTabsReady: false,
    details: false, fold: false,
    menuOpen: false, stage: '', menuItems: [], commandSearch: null, overlayVisible: false, overlayInteractive: false,
    overlayCloseRequested: false, fileRowReady: false, overlayActionRegions: [], error: '',
    status: '', children: 0,
    attachmentRequested: false, commandDraftKind: '', commandDraftText: '', commandDraftContinue: false,
    sessionId: '', sidebarAction: '', sidebarPrompt: '',
    dockTabMenuId: '', contentHeight: 0, contributionMask: 0, inputTriggerRevision: -1,
    managerConfigRows: '',
    inputTriggerInsertText: '', inputTriggerInsertStart: -1, inputTriggerInsertEnd: -1, inputOverlayRegions: [],
    inputOverlayRightWidth: 0, inputOverlayRightHeight: 0,
    inputOverlayLeftWidth: 0, inputOverlayLeftHeight: 0, composerDockHeight: 0,
    chatBodySlotCount: 0, chatBodySlotNames: [], seatNodes: [], seatSlotNames: [], composerSeats: [],
    requestKey: '', callId: '', registered: false, expired: false, sidebarSlots: [],
    sidebarPanelSlots: [], forgeReview: false,
    domainRegistry: [], domainRegistryAvailable: false,
    composerSeatContribution: false, heroFrameContribution: false,
    userSlotWidth: 0, userSlotHeight: 0, userActionHeld: false,
    nodeAnchors: [], nodeBeforeSizes: [], nodeAnchorSessionId: '', nodeGeometryVersion: '' };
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
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_SEATS) {
    return DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_SEATS;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_MANAGER_SLOT) {
    return DESKTOP_NATIVE_PLUGIN_MODE_MANAGER_SLOT;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_HERO_FRAME) {
    return DESKTOP_NATIVE_PLUGIN_MODE_HERO_FRAME;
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
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_USER_IMAGES) {
    return DESKTOP_NATIVE_PLUGIN_MODE_USER_IMAGES;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_USER_CONTENT) {
    return DESKTOP_NATIVE_PLUGIN_MODE_USER_CONTENT;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT) {
    return DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_USER_ACTIONS) { return DESKTOP_NATIVE_PLUGIN_MODE_USER_ACTIONS; }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT_NODE) {
    return DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT_NODE;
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
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_NODE_LANE) {
    return DESKTOP_NATIVE_PLUGIN_MODE_NODE_LANE;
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
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_SLOT) {
    return DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_SLOT;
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
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_SHELL_LEADING) {
    return DESKTOP_NATIVE_PLUGIN_MODE_SHELL_LEADING;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_SHELL_BOTTOM) {
    return DESKTOP_NATIVE_PLUGIN_MODE_SHELL_BOTTOM;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_SHELL_QUOTA_NOTICE) {
    return DESKTOP_NATIVE_PLUGIN_MODE_SHELL_QUOTA_NOTICE;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_ROOT_SLOT) {
    return DESKTOP_NATIVE_PLUGIN_MODE_ROOT_SLOT;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_PICKER_DIRECTORY_FLOW) {
    return DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_PICKER_DIRECTORY_FLOW;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_TOAST) {
    return DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_TOAST;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_CONTEXT_MENU_BUTTON) {
    return DESKTOP_NATIVE_PLUGIN_MODE_CONTEXT_MENU_BUTTON;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_PICKER) {
    return DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_PICKER;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_TOAST_CONTENT) {
    return DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_TOAST_CONTENT;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_SHELL_SLOTS) {
    return DESKTOP_NATIVE_PLUGIN_MODE_SHELL_SLOTS;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_HEADER) {
    return DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_HEADER;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_BODY) {
    return DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_BODY;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_APPROVAL_CARD) {
    return DESKTOP_NATIVE_PLUGIN_MODE_APPROVAL_CARD;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_PLAN_REVIEW_ACTIONS) {
    return DESKTOP_NATIVE_PLUGIN_MODE_PLAN_REVIEW_ACTIONS;
  }
  if (value === DESKTOP_NATIVE_PLUGIN_MODE_FORGE_REVIEW) {
    return DESKTOP_NATIVE_PLUGIN_MODE_FORGE_REVIEW;
  }
  return DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS;
}

/**
 * 是否是会话整域回退面（宿主与 ArkUI 两侧共用同一份判定）。
 * @param value - 宿主形态字符串。
 * @returns 命中两个整域形态之一时为 true。
 */
export function desktopNativeConversationRegionMode(value: string): boolean {
  return value === DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_HEADER ||
    value === DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_BODY;
}

/**
 * R262：file-actions 图标数据 URI 的线格式校验。
 * 只检查整串长度 / 固定前缀 / base64 字符集与载荷长度 4 的倍数，不解码、不检查 SVG 内容
 * （真正的 SVG 净化由既有 DesktopPluginArtwork / desktopPluginSvg 负责）。
 * 先限长再用同一有界正则校验；缺失、超长、非 SVG base64 或畸形填充一律返回空串。
 */
function fileActionIconData(value: string | undefined): string {
  if (value === undefined || value.length <= FILE_ACTION_ICON_DATA_PREFIX.length ||
    value.length > MAX_FILE_ACTION_ICON_DATA_CHARS || !value.startsWith(FILE_ACTION_ICON_DATA_PREFIX)) {
    return '';
  }
  const payload: string = value.slice(FILE_ACTION_ICON_DATA_PREFIX.length);
  if (payload.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(payload)) {
    return '';
  }
  return value;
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

/** R289：`plugins.tab` 动态 id 的禁用字符（空白 / 控制 / 零宽 / 双向控制），宿主同口径。 */
function managerTabIdCharForbidden(code: number): boolean {
  if (code <= 0x20 || code === 0x7f || code === 0xa0 || code === 0x1680) { return true; }
  if (code >= 0x2000 && code <= 0x200a) { return true; }
  if (code === 0x2028 || code === 0x2029 || code === 0x202f || code === 0x205f || code === 0x3000) { return true; }
  if (code >= 0x200b && code <= 0x200f) { return true; }
  if (code >= 0x202a && code <= 0x202e) { return true; }
  if (code >= 0x2060 && code <= 0x206f) { return true; }
  return code === 0xfeff;
}

function managerTabLabelCharSkipped(code: number): boolean {
  if (code < 0x20 || code === 0x7f) { return true; }
  if (code >= 0x200b && code <= 0x200f) { return true; }
  if (code >= 0x202a && code <= 0x202e) { return true; }
  if (code >= 0x2060 && code <= 0x206f) { return true; }
  return code === 0xfeff;
}

/** 动态页签 id 归一化：空 / 超长 / 含禁用字符 / 保留 id 一律拒绝；不按包名形态限制。 */
export function managerTabId(raw: string): string {
  if (raw.length === 0 || raw.length > MAX_MANAGER_TAB_ID_CHARS || raw.trim() !== raw) { return ''; }
  for (let i = 0; i < raw.length; i++) {
    if (managerTabIdCharForbidden(raw.charCodeAt(i))) { return ''; }
  }
  // 只有内置 installed 不可注册为贡献；market/settings/bundles/entries 等词由 UI 页签命名空间隔离，允许作为动态 id。
  if (raw === 'installed') { return ''; }
  return raw;
}

/** 页签标题净化：去控制 / 零宽 / 双向控制字符，trim 后限长；空则退回 id。 */
function managerTabLabel(raw: string, fallback: string): string {
  let out: string = '';
  for (let i = 0; i < raw.length && out.length < MAX_MANAGER_TAB_LABEL_CHARS; i++) {
    if (managerTabLabelCharSkipped(raw.charCodeAt(i))) { continue; }
    out += raw.charAt(i);
  }
  const trimmed: string = out.trim();
  return trimmed.length > 0 ? trimmed : fallback;
}

function parseDesktopNativePluginManagerTabs(root: Object): DesktopNativePluginManagerTab[] {
  const tabs: DesktopNativePluginManagerTab[] = [];
  const rows: Object[] = getArray(root, 'managerTabs') ?? [];
  for (let i = 0; i < rows.length && tabs.length < MAX_MANAGER_TABS; i++) {
    const row: Object = rows[i];
    const id: string = managerTabId(getString(row, 'id') ?? '');
    if (id.length === 0 || tabs.some((entry: DesktopNativePluginManagerTab): boolean => entry.id === id)) { continue; }
    tabs.push({ id: id, label: managerTabLabel(getString(row, 'label') ?? '', id) });
  }
  return tabs;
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
/**
 * 命令菜单 consume 草稿的规范命令名：小写 ASCII 开头，后跟小写字母 / 数字 / `_` / `-`，
 * 长度 1..128；不合法一律归为空串（等于没有草稿请求）。
 */
function commandConsumeName(value: string): string {
  if (value.length === 0 || value.length > MAX_COMMAND_CONSUME_NAME_CHARS) {
    return '';
  }
  const first: number = value.charCodeAt(0);
  if (first < 0x61 || first > 0x7a) {
    return '';
  }
  for (let i = 1; i < value.length; i++) {
    const code: number = value.charCodeAt(i);
    const lower: boolean = code >= 0x61 && code <= 0x7a;
    const digit: boolean = code >= 0x30 && code <= 0x39;
    if (!lower && !digit && code !== 0x5f && code !== 0x2d) {
      return '';
    }
  }
  return value;
}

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

/** 同源只说明页面和目标一致，还要核对 EntryAbility 对本机 Host 的发布。 */
export function desktopLocalDirectoryHost(launchUrl: string): boolean {
  const origin: string = AppStorage.get<string>('dshSystemDirectoryHostOrigin') ?? '';
  return HostStore.isLocalOrigin(origin) && launchUrl === AppStorage.get<string>('dshHostLaunchUrl') &&
    desktopNativePluginOrigin(launchUrl) === origin;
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
    if (left[i].id !== right[i].id || left[i].label !== right[i].label || left[i].before !== right[i].before) {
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
      a.iconKey !== b.iconKey ||
      (a.iconData ?? '') !== (b.iconData ?? '') ||
      a.beforeBuiltinId !== b.beforeBuiltinId || a.afterBuiltinId !== b.afterBuiltinId ||
      a.afterContent !== b.afterContent) {
      return false;
    }
  }
  return true;
}

/**
 * 解析 command-menu 的搜索快照：缺失 / 非对象 / 字段缺失 / 超过 256 字符一律视为 null（不显示搜索框）。
 * 文本不进入脚本拼接；仅作为原生 TextInput 的当前值与占位文案。
 */
function parseCommandSearch(root: Object): DesktopNativePluginCommandSearch | null {
  const record: Object | undefined = getRecord(root, 'commandSearch');
  if (record === undefined) { return null; }
  const query: string | undefined = getString(record, 'query');
  const placeholder: string | undefined = getString(record, 'placeholder');
  if (query === undefined || placeholder === undefined ||
    query.length > MAX_COMMAND_SEARCH_CHARS || placeholder.length > MAX_COMMAND_SEARCH_CHARS) {
    return null;
  }
  const activeRowId: string | undefined = getString(record, 'activeRowId');
  const highlightSupported: boolean = getBoolean(record, 'highlightSupported') === true;
  if (activeRowId !== undefined && activeRowId.length <= MAX_COMMAND_SEARCH_ACTIVE_ROW_CHARS) {
    if (highlightSupported) {
      return { query: query, placeholder: placeholder, activeRowId: activeRowId, highlightSupported: true };
    }
    return { query: query, placeholder: placeholder, activeRowId: activeRowId };
  }
  if (highlightSupported) {
    return { query: query, placeholder: placeholder, highlightSupported: true };
  }
  return { query: query, placeholder: placeholder };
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

/**
 * 解析原生实测的节点几何（wave6）。
 *
 * 双匹配在宿主侧完成：`sessionId` 必须与本组件注入的会话逐字相等、`mode` 必须与本形态相同；
 * 单条矩形还要过 key 长度、尺寸为正、坐标有界的检查。任何一条坏值只丢该条，不放大成失败。
 * @param text - 几何载荷（空串 / 坏 JSON / 会话或形态不符一律返回空数组）。
 * @param sessionId - 本组件注入的精确会话。
 * @param mode - 本组件生效形态（已归一化）。
 * @returns 可用于 `responseRegion` 的矩形清单；空数组 = 没有可定位节点。
 */
export function parseDesktopNativeNodeGeometry(text: string, sessionId: string,
  mode: string): DesktopNativeNodeSeatRect[] {
  const rects: DesktopNativeNodeSeatRect[] = [];
  if (text.length === 0 || text.length > 32768 || sessionId.trim().length === 0) { return rects; }
  const root: Object | undefined = parseJson(text);
  if (root === undefined) { return rects; }
  if ((getString(root, 'sessionId') ?? '') !== sessionId || (getString(root, 'mode') ?? '') !== mode) {
    return rects;
  }
  const rows: Object[] = getArray(root, 'rects') ?? [];
  if (rows.length > 32) { return rects; }
  for (let i = 0; i < rows.length; i++) {
    const row: Object = rows[i];
    const key: string = getString(row, 'key') ?? '';
    const x: number = getNumber(row, 'x') ?? Number.NaN;
    const y: number = getNumber(row, 'y') ?? Number.NaN;
    const width: number = getNumber(row, 'width') ?? 0;
    const height: number = getNumber(row, 'height') ?? 0;
    if (key.length === 0 || key.length > 512) { continue; }
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(width) || !Number.isFinite(height)) { continue; }
    if (Math.abs(x) > 32768 || Math.abs(y) > 32768) { continue; }
    if (!(width > 0) || !(height > 0) || width > 32768 || height > 32768) { continue; }
    const rawClipTop: Object | undefined = getField(row, 'clipTop');
    const rawClipBottom: Object | undefined = getField(row, 'clipBottom');
    const hasClip: boolean = rawClipTop !== undefined || rawClipBottom !== undefined;
    const clipAllowed: boolean = key.startsWith('9:tool-call') || key.startsWith('7:command');
    if (hasClip && !clipAllowed) { continue; }
    let clipTop: number = 0;
    let clipBottom: number = 0;
    let clipSum: number = 0;
    if (hasClip) {
      if (rawClipTop !== undefined) {
        const parsedTop: number = getNumber(row, 'clipTop') ?? Number.NaN;
        if (!Number.isFinite(parsedTop) || parsedTop < 0) { continue; }
        clipTop = parsedTop;
      }
      if (rawClipBottom !== undefined) {
        const parsedBottom: number = getNumber(row, 'clipBottom') ?? Number.NaN;
        if (!Number.isFinite(parsedBottom) || parsedBottom < 0) { continue; }
        clipBottom = parsedBottom;
      }
      clipSum = clipTop + clipBottom;
      if (!Number.isFinite(clipSum) || clipSum >= height) { continue; }
    }
    if (key.startsWith('13:input-message')) {
      const turn = getNumber(row, 'turn') ?? -1;
      const seq = getNumber(row, 'seq') ?? -1;
      const measure = getBoolean(row, 'measureOnly');
      const maxWidth = getNumber(row, 'maxWidth') ?? 0;
      if (key.length <= 16 || !Number.isSafeInteger(turn) || turn < 0 || !Number.isSafeInteger(seq) || seq < 0 ||
        measure === undefined || !Number.isSafeInteger(maxWidth) || maxWidth <= 0 || maxWidth > 900 ||
        !Number.isSafeInteger(width) || width > maxWidth || !Number.isSafeInteger(height) || height > 720 ||
        (measure && (width !== maxWidth || height !== 1))) { continue; }
      rects.push({ key: key, x: x, y: y, width: width, height: height, turn: turn, seq: seq,
        maxWidth: maxWidth, measureOnly: measure });
    } else if (clipSum > 0) {
      rects.push({ key: key, x: x, y: y, width: width, height: height,
        clipTop: clipTop, clipBottom: clipBottom });
    } else {
      rects.push({ key: key, x: x, y: y, width: width, height: height });
    }
  }
  return rects;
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
  // 会话面板两个官方工厂的挂载事实：缺失/非布尔一律 false（不把"没报"当成"已挂载"）。
  const sessionPanelDetails: boolean = getBoolean(root, 'details') ?? false;
  const sessionPanelFold: boolean = getBoolean(root, 'fold') ?? false;
  const menuOpen: boolean = getBoolean(root, 'menuOpen') ?? false;
  const rawStage: string = getString(root, 'stage') ?? '';
  const stage: string = rawStage === DESKTOP_COMMAND_MENU_STAGE_CANDIDATE ||
    rawStage === DESKTOP_COMMAND_MENU_STAGE_OPTIONS || rawStage === DESKTOP_COMMAND_MENU_STAGE_CONFIRM ?
    rawStage : '';
  const overlayVisible: boolean = getBoolean(root, 'overlayVisible') ?? false;
  const overlayInteractive: boolean = getBoolean(root, 'overlayInteractive') ?? false;
  const overlayCloseRequested: boolean = getBoolean(root, 'overlayCloseRequested') ?? false;
  const fileRowReady: boolean = getBoolean(root, 'fileRowReady') ?? false;
  const error: string = getString(root, 'error') ?? '';
  const status: string = getString(root, 'status') ?? '';
  const children: number = getNumber(root, 'children') ?? 0;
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
  } else if (rawCommandDraftKind === 'consume') {
    const consumeName: string = commandConsumeName(getString(root, 'commandDraftText') ?? '');
    const consumeContinue: boolean = getBoolean(root, 'commandDraftContinue') ?? false;
    if (consumeName.length > 0 && !consumeContinue && closeRequested && !menuOpen &&
      !overlayVisible && !overlayInteractive && error.length === 0 && !attachmentRequested) {
      commandDraftKind = rawCommandDraftKind;
      commandDraftText = consumeName;
      commandDraftContinue = false;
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
  // R26-2：探针逐出口贡献掩码（0..15）。缺失 / 越界 / 非整数一律归 0（未知），宿主按旧行为保守处理。
  const rawContributionMask: number | undefined = getNumber(root, 'contributionMask');
  const contributionMask: number = rawContributionMask !== undefined && Number.isSafeInteger(rawContributionMask) &&
    rawContributionMask > 0 && rawContributionMask <= 15 ? rawContributionMask : 0;
  const rawManagerConfigRows: string = getString(root, 'managerConfigRows') ?? '';
  const managerConfigRows: string = rawManagerConfigRows.length <= 8192 ? rawManagerConfigRows : '';
  const rawManagerTabs: Object[] | undefined = getArray(root, 'managerTabs');
  const managerTabs: DesktopNativePluginManagerTab[] = parseDesktopNativePluginManagerTabs(root);
  const managerTabsReady: boolean = rawManagerTabs !== undefined && getBoolean(root, 'managerTabsReady') === true;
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
  // composer dock 高度（vp）：只认有限正数，超上限收敛到 240；缺失 / 负数 / 非有限一律 0。
  const rawComposerDockHeight = getNumber(root, 'composerDockHeight');
  let composerDockHeight: number = 0;
  if (rawComposerDockHeight !== undefined && Number.isFinite(rawComposerDockHeight) && rawComposerDockHeight > 0) {
    composerDockHeight = rawComposerDockHeight >= MAX_COMPOSER_DOCK_HEIGHT ?
      MAX_COMPOSER_DOCK_HEIGHT : rawComposerDockHeight;
  }
  // 正文站注册信号：槽名只放行有原生承载位的条目，计数由过滤后的清单现算（页面报的计数
  // 不能单独放大信号）。`desktopNativePluginChatBodySlotMount` 也把“缺位置必须新建”的
  // 登记变成显式校验：没有承载位的槽名在这里丢弃，绝不静默混入原生入口。
  const chatBodySlotNames: string[] = [];
  const rawChatBodyNames: Object[] = getArray(root, 'chatBodySlotNames') ?? [];
  const rawChatBodyNameList: string[] = isStringArray(rawChatBodyNames) ? toStringArray(rawChatBodyNames) : [];
  for (let i = 0; i < rawChatBodyNameList.length && chatBodySlotNames.length < MAX_CHAT_BODY_SLOTS; i++) {
    const name: string = rawChatBodyNameList[i];
    const mount: string = desktopNativePluginChatBodySlotMount(name);
    const duplicate: boolean = chatBodySlotNames.some((entry: string): boolean => entry === name);
    if (mount.length > 0 && !duplicate) {
      chatBodySlotNames.push(name);
    }
  }
  const chatBodySlotCount: number = chatBodySlotNames.length;
  // composer-seats：槽 id 只放行白名单，ready=false 的条目也保留（原生据此逐槽回退）。
  const composerSeats: DesktopNativeSeatSnapshot[] = [];
  const rawComposerSeats: Object[] = getArray(root, 'seats') ?? [];
  for (let i = 0; i < rawComposerSeats.length && composerSeats.length < MAX_COMPOSER_SEATS; i++) {
    const row: Object = rawComposerSeats[i];
    const id: string = getString(row, 'id') ?? '';
    if (id.length === 0 || !COMPOSER_SEAT_IDS.some((entry: string): boolean => entry === id)) { continue; }
    if (composerSeats.some((entry: DesktopNativeSeatSnapshot): boolean => entry.id === id)) { continue; }
    const width: number = getNumber(row, 'width') ?? 0;
    const height: number = getNumber(row, 'height') ?? 0;
    composerSeats.push({
      id: id,
      ready: getBoolean(row, 'ready') ?? false,
      error: getString(row, 'error') ?? '',
      width: width > 0 && width <= MAX_COMPOSER_SEAT_EDGE ? width : 0,
      height: height > 0 && height <= MAX_COMPOSER_SEAT_EDGE ? height : 0,
      module: getString(row, 'module') ?? ''
    });
  }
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
    if ((kind === 'command-view') !== (name === 'conversation.chat.commandview') ||
      (kind === 'tool-node') !== (name === 'tool.call.toolview' || name === 'tool.call.images' ||
        name === 'tool.view.cordis')) { continue; }
    const duplicate: boolean = seatSlotNames.some((entry: DesktopNativePluginSeatSlot): boolean =>
      entry.kind === kind && entry.name === name);
    if (!duplicate) { seatSlotNames.push({ kind: kind, name: name }); }
  }
  // 原位通道命中凭据：逐条只放行 key + 有限正尺寸的矩形；会话 / 版本按原始字符串透传，
  // 是否可用由组件按"注入会话 + 最后一次推出去的版本"再判一次（这里不做猜测性放行）。
  const nodeAnchors: DesktopNativeNodeAnchor[] = [];
  const rawAnchors: Object[] = getArray(root, 'nodeAnchors') ?? [];
  for (let i = 0; i < rawAnchors.length && nodeAnchors.length < 32; i++) {
    const row: Object = rawAnchors[i];
    const key: string = getString(row, 'key') ?? '';
    const ax: number = getNumber(row, 'x') ?? Number.NaN;
    const ay: number = getNumber(row, 'y') ?? Number.NaN;
    const aw: number = getNumber(row, 'width') ?? 0;
    const ah: number = getNumber(row, 'height') ?? 0;
    if (key.length === 0 || key.length > 512) { continue; }
    if (!Number.isFinite(ax) || !Number.isFinite(ay) || !Number.isFinite(aw) || !Number.isFinite(ah)) { continue; }
    if (Math.abs(ax) > 32768 || Math.abs(ay) > 32768) { continue; }
    if (!(aw > 0) || !(ah > 0) || aw > 32768 || ah > 32768) { continue; }
    const anchor: DesktopNativeNodeAnchor = { key: key, x: ax, y: ay, width: aw, height: ah };
    if (key.startsWith('13:input-message')) {
      const turn = getNumber(row, 'turn') ?? -1;
      const seq = getNumber(row, 'seq') ?? -1;
      if (key.length <= 16 || !Number.isSafeInteger(turn) || turn < 0 || !Number.isSafeInteger(seq) || seq < 0) { continue; }
      anchor.turn = turn;
      anchor.seq = seq;
    }
    const natural: number = getNumber(row, 'contentHeight') ?? 0;
    if (Number.isFinite(natural) && natural > 0) { anchor.contentHeight = Math.min(720, Math.ceil(natural)); }
    nodeAnchors.push(anchor);
  }
  const nodeBeforeSizes: DesktopNativeBeforeSize[] = [];
  const rawBefore: Object[] = getArray(root, 'nodeBeforeSizes') ?? [];
  for (let index = 0; rawBefore.length <= 32 && index < rawBefore.length; index++) {
    const row = rawBefore[index];
    const key = getString(row, 'key') ?? '';
    const turn = getNumber(row, 'turn') ?? -1;
    const seq = getNumber(row, 'seq') ?? -1;
    const width = getNumber(row, 'width') ?? 0;
    const height = getNumber(row, 'height') ?? 0;
    if (!key.startsWith('13:input-message') || key.length <= 16 || key.length > 512 ||
      !Number.isSafeInteger(turn) || turn < 0 || !Number.isSafeInteger(seq) || seq < 0 ||
      !Number.isSafeInteger(width) || width <= 0 || width > 900 ||
      !Number.isSafeInteger(height) || height <= 0 || height > 720) { continue; }
    if (nodeBeforeSizes.some((item: DesktopNativeBeforeSize): boolean => item.key === key)) {
      nodeBeforeSizes.length = 0;
      break;
    }
    nodeBeforeSizes.push({ key: key, turn: turn, seq: seq, width: width, height: height });
  }
  const slotWidth: number = getNumber(root, 'userSlotWidth') ?? 0;
  const slotHeight: number = getNumber(root, 'userSlotHeight') ?? 0;
  const measuredUserSlot: boolean = ready && getBoolean(root, 'registered') === true && error.length === 0 &&
    Number.isFinite(slotWidth) && slotWidth > 0 && Number.isFinite(slotHeight) && slotHeight > 0;
  const rawAnchorSession: string = getString(root, 'nodeAnchorSessionId') ?? '';
  const nodeAnchorSessionId: string = rawAnchorSession.length <= MAX_MENU_TARGET_ID_CHARS ? rawAnchorSession : '';
  const rawGeometryVersion: string = getString(root, 'nodeGeometryVersion') ?? '';
  const nodeGeometryVersion: string = rawGeometryVersion.length <= 64 ? rawGeometryVersion : '';
  const rows: Object[] = getArray(root, 'sections') ?? [];
  const sections: DesktopNativePluginSection[] = [];
  const sectionIds = new Set<string>();
  for (let i = 0; i < rows.length && sections.length < MAX_SECTIONS; i++) {
    const id: string = getString(rows[i], 'id') ?? '';
    if (id.length === 0) {
      continue;
    }
    if (sectionIds.has(id)) { continue; }
    sectionIds.add(id);
    const section: DesktopNativePluginSection = { id: id, label: getString(rows[i], 'label') ?? '' };
    const before = getString(rows[i], 'before');
    if (before !== undefined && /^[a-z][a-z-]{0,47}$/.test(before)) { section.before = before; }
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
    const iconData: string = fileActionIconData(getString(menuRows[i], 'iconData'));
    if (iconData.length > 0) {
      item.iconData = iconData;
    }
    const beforeBuiltinId = getString(menuRows[i], 'beforeBuiltinId');
    if (beforeBuiltinId !== undefined && /^[a-z][a-z0-9./-]{0,47}$/.test(beforeBuiltinId)) {
      item.beforeBuiltinId = beforeBuiltinId;
    }
    const afterBuiltinId = getString(menuRows[i], 'afterBuiltinId');
    if (afterBuiltinId !== undefined && /^[a-z][a-z0-9./-]{0,47}$/.test(afterBuiltinId)) {
      item.afterBuiltinId = afterBuiltinId;
    }
    if (getBoolean(menuRows[i], 'afterContent') === true) {
      item.afterContent = true;
    }
    menuItems.push(item);
  }
  // 审批 / 计划评审的请求绑定字段：与菜单目标同口径净化（去控制字符、有界），空串即无绑定。
  const requestKey: string = menuTargetId(getString(root, 'requestKey') ?? '', MAX_MENU_TARGET_ID_CHARS);
  const callId: string = menuTargetId(getString(root, 'callId') ?? '', MAX_MENU_TARGET_ID_CHARS);
  const registered: boolean = getBoolean(root, 'registered') ?? false;
  const expired: boolean = getBoolean(root, 'expired') ?? false;
  const sidebarSlots: string[] = [];
  const rawSidebarSlots: Object[] = getArray(root, 'sidebarSlots') ?? [];
  const rawSidebarSlotList: string[] = isStringArray(rawSidebarSlots) ? toStringArray(rawSidebarSlots) : [];
  for (let i = 0; i < rawSidebarSlotList.length && sidebarSlots.length < DESKTOP_SIDEBAR_SLOT_IDS.length; i++) {
    const slotId: string = desktopSidebarSlotId(rawSidebarSlotList[i]);
    if (slotId.length === 0) { continue; }
    if (sidebarSlots.some((row: string): boolean => row === slotId)) { continue; }
    sidebarSlots.push(slotId);
  }
  // 面板行清单：面板 id 按既有裁剪函数净化（非法 / 槽名冒充一律丢弃），label 走同一套净化。
  const sidebarPanelSlots: DesktopNativeSidebarPanelSlot[] = [];
  const rawPanelSlots: Object[] = getArray(root, 'sidebarPanelSlots') ?? [];
  for (let i = 0; i < rawPanelSlots.length && sidebarPanelSlots.length < 32; i++) {
    const panelRow: Object = rawPanelSlots[i];
    const panelId: string = desktopSidebarPanelId(getString(panelRow, 'panelId') ?? '');
    if (panelId.length === 0) { continue; }
    if (sidebarPanelSlots.some((entry: DesktopNativeSidebarPanelSlot): boolean => entry.panelId === panelId)) {
      continue;
    }
    sidebarPanelSlots.push({ panelId: panelId,
      icon: getBoolean(panelRow, 'icon') ?? false,
      trailing: getBoolean(panelRow, 'trailing') ?? false,
      label: safeDesktopNativePluginLabel(getString(panelRow, 'label') ?? '', '') });
  }
  // R27-1：设置原版面顺带回报的域注册表摘要：只放行 17 槽白名单 + 有界整数 + 有界 key 清单。
  const domainRegistryAvailable: boolean = getBoolean(root, 'domainRegistryAvailable') ?? false;
  const domainRegistry: DesktopNativeDomainRegistrySlot[] = [];
  const rawDomainSlots: Object[] = domainRegistryAvailable ? (getArray(root, 'domainRegistry') ?? []) : [];
  const domainWhitelist: string[] = ['settings.header', 'settings.close', 'settings.action', 'settings.notice',
    'settings.launcher', 'settings.launcher.notifications', 'settings.trigger', 'settings.onboarding',
    'settings.section.icon', 'settings.models.sign-in', 'settings.models.provider-card',
    'settings.models.footer', 'settings.remoteConnection.content', 'settings.remoteConnection.extensions',
    'connectors.actions', 'connectors.custom', 'connector.account'];
  for (let i = 0; i < rawDomainSlots.length && domainRegistry.length < 17; i++) {
    const row: Object = rawDomainSlots[i];
    const slot: string = getString(row, 'slot') ?? '';
    if (slot.length === 0 || domainWhitelist.indexOf(slot) < 0) { continue; }
    if (domainRegistry.some((entry: DesktopNativeDomainRegistrySlot): boolean => entry.slot === slot)) { continue; }
    const rawCount = getNumber(row, 'count');
    const count: number = rawCount !== undefined && Number.isSafeInteger(rawCount) && rawCount >= 0 &&
      rawCount <= 1024 ? rawCount : 0;
    const keys: string[] = [];
    const rawKeys: Object[] = getArray(row, 'keys') ?? [];
    const rawKeyList: string[] = isStringArray(rawKeys) ? toStringArray(rawKeys) : [];
    for (let k = 0; k < rawKeyList.length && keys.length < 64; k++) {
      const key: string = rawKeyList[k];
      if (key.length === 0 || key.length > 256) { continue; }
      if (keys.indexOf(key) >= 0) { continue; }
      keys.push(key);
    }
    domainRegistry.push({ slot: slot, count: count, keys: keys });
  }
  const forgeReview: boolean = getBoolean(root, 'forgeReview') ?? false;
  const commandSearch: DesktopNativePluginCommandSearch | null = parseCommandSearch(root);
  return { ready: ready, sections: sections, selected: selected, closeRequested: closeRequested,
    details: sessionPanelDetails, fold: sessionPanelFold,
    menuOpen: menuOpen, stage: stage, menuItems: menuItems, commandSearch: commandSearch, overlayVisible: overlayVisible,
    overlayInteractive: overlayInteractive, overlayCloseRequested: overlayCloseRequested,
    fileRowReady: fileRowReady,
    overlayActionRegions: parseToastActionRegions(root), error: error,
    status: status, children: children,
    attachmentRequested: attachmentRequested, commandDraftKind: commandDraftKind,
    commandDraftText: commandDraftText, commandDraftContinue: commandDraftContinue,
    sessionId: sessionId, sidebarAction: sidebarAction, sidebarPrompt: sidebarPrompt,
    dockTabMenuId: dockTabMenuId, contentHeight: contentHeight, contributionMask: contributionMask,
    managerConfigRows: managerConfigRows,
    managerTabs: managerTabs,
    managerTabsReady: managerTabsReady,
    inputTriggerRevision: inputTriggerRevision, inputTriggerInsertText: inputTriggerInsertText,
    inputTriggerInsertStart: inputTriggerInsertStart, inputTriggerInsertEnd: inputTriggerInsertEnd,
    inputOverlayRegions: parseInputOverlayRegions(root),
    inputOverlayRightWidth: parseInputOverlaySideSize(root, 'right', 'width'),
    inputOverlayRightHeight: parseInputOverlaySideSize(root, 'right', 'height'),
    inputOverlayLeftWidth: parseInputOverlaySideSize(root, 'left', 'width'),
    inputOverlayLeftHeight: parseInputOverlaySideSize(root, 'left', 'height'),
    composerDockHeight: composerDockHeight,
    chatBodySlotCount: chatBodySlotCount,
    chatBodySlotNames: chatBodySlotNames,
    seatNodes: seatNodes,
    seatSlotNames: seatSlotNames,
    nodeAnchors: nodeAnchors,
    nodeBeforeSizes: nodeBeforeSizes,
    nodeAnchorSessionId: nodeAnchorSessionId,
    nodeGeometryVersion: nodeGeometryVersion,
    composerSeats: composerSeats,
    userSlotWidth: measuredUserSlot ? Math.min(900, Math.ceil(slotWidth)) : 0,
    userSlotHeight: measuredUserSlot ? Math.min(720, Math.ceil(slotHeight)) : 0,
    userActionHeld: measuredUserSlot && getBoolean(root, 'userActionHeld') === true,
    requestKey: requestKey, callId: callId, registered: registered, expired: expired,
    sidebarSlots: sidebarSlots, sidebarPanelSlots: sidebarPanelSlots, forgeReview: forgeReview,
    domainRegistry: domainRegistry, domainRegistryAvailable: domainRegistryAvailable,
    composerSeatContribution: getBoolean(root, 'composerSeatContribution') ?? false,
    heroFrameContribution: getBoolean(root, 'heroFrameContribution') ?? false };
}

/**
 * R27-1：共享设置探针 sink。设置宿主登记一份只读接收器；共享设置原版面（C，`sharedSettingsProbe=true`）
 * 把本来由独立目录自举面 / 独立域预检面带回的同一份快照字段直接交给宿主，避免首开同时冷启 3 份整页。
 * 仅当宿主链接逐字等于登记宿主当前链接时才转发；旧页面 / 未登记 / 未开启共享模式的挂载点完全不经过这里。
 */
export interface DesktopSettingsSharedProbeSink {
  hostUrl: () => string;
  onSections: (rows: DesktopNativePluginSection[]) => void;
  onSidebarSlots: (ids: string[]) => void;
  onSidebarPanelSlots: (panels: DesktopNativeSidebarPanelSlot[]) => void;
  onForgeReview: (registered: boolean) => void;
  onPresence: (hostUrl: string, active: boolean) => void;
  /** R29-1：共享设置面（C）的权威快照（刷新轮在设置已开时由在场 C 供数）。 */
  onProbeSnapshot: (report: DesktopSurfaceProbeReport) => void;
}
let desktopSettingsSharedProbeSink: DesktopSettingsSharedProbeSink | undefined = undefined;

export function registerDesktopSettingsSharedProbeSink(sink: DesktopSettingsSharedProbeSink): void {
  desktopSettingsSharedProbeSink = sink;
}

export function unregisterDesktopSettingsSharedProbeSink(sink: DesktopSettingsSharedProbeSink): void {
  if (desktopSettingsSharedProbeSink === sink) { desktopSettingsSharedProbeSink = undefined; }
}

function desktopSettingsSharedSink(hostUrl: string): DesktopSettingsSharedProbeSink | undefined {
  const sink: DesktopSettingsSharedProbeSink | undefined = desktopSettingsSharedProbeSink;
  if (sink === undefined || hostUrl.length === 0 || sink.hostUrl() !== hostUrl) { return undefined; }
  return sink;
}

export function reportDesktopSettingsSharedSections(hostUrl: string,
  rows: DesktopNativePluginSection[]): void {
  const sink: DesktopSettingsSharedProbeSink | undefined = desktopSettingsSharedSink(hostUrl);
  if (sink !== undefined) { sink.onSections(rows); }
}

export function reportDesktopSettingsSharedSidebarSlots(hostUrl: string, ids: string[]): void {
  const sink: DesktopSettingsSharedProbeSink | undefined = desktopSettingsSharedSink(hostUrl);
  if (sink !== undefined) { sink.onSidebarSlots(ids); }
}

export function reportDesktopSettingsSharedSidebarPanelSlots(hostUrl: string,
  panels: DesktopNativeSidebarPanelSlot[]): void {
  const sink: DesktopSettingsSharedProbeSink | undefined = desktopSettingsSharedSink(hostUrl);
  if (sink !== undefined) { sink.onSidebarPanelSlots(panels); }
}

export function reportDesktopSettingsSharedForgeReview(hostUrl: string, registered: boolean): void {
  const sink: DesktopSettingsSharedProbeSink | undefined = desktopSettingsSharedSink(hostUrl);
  if (sink !== undefined) { sink.onForgeReview(registered); }
}

export function reportDesktopSettingsSharedPresence(hostUrl: string, active: boolean): void {
  const sink: DesktopSettingsSharedProbeSink | undefined = desktopSettingsSharedProbeSink;
  if (sink !== undefined && hostUrl.length > 0) { sink.onPresence(hostUrl, active); }
}

/** R29-1：共享设置面（C）权威快照转发（同 hostUrl 逐字匹配守卫；未登记 / 宿主不符丢弃）。 */
export function reportDesktopSettingsSharedProbeSnapshot(hostUrl: string,
  report: DesktopSurfaceProbeReport): void {
  const sink: DesktopSettingsSharedProbeSink | undefined = desktopSettingsSharedSink(hostUrl);
  if (sink !== undefined) { sink.onProbeSnapshot(report); }
}

interface CompatEditPending {
  seq: number;
  run: number;
  epoch: number;
  token: number;
  generation: number;
  surfaceId: string;
  nodeId: string;
  reject: () => void;
}

@Component
export struct DesktopNativePluginSurface {
  /** 宿主启动链接（**已认证**，由 DesktopWorkspace 经设置面板传入）。 */
  @Prop @Watch('launchChanged') launchUrl: string = '';
  /**
   * R51-4：设置轻量入口地址（同源 `/__dshm/settings-lite`，由 SettingsPane 经
   * `desktopSettingsLiteUrl(desktopPluginSurfaceUrl)` 计算；特征开关默认开 → 同源 lite 地址，
   * 显式关闭 → 空串）。
   * 非空且满足同源/路径校验时，本次设置 C 首载优先走 lite 图；超时 / 401 / 404 /
   * FAILED / 协议不兼容时在同一实例内回退原 `launchUrl`（`liteSettingsExhausted` 置真，
   * 不建第二 C、不循环重试）。空串 = 行为与 R50 完全一致。
   */
  @Prop @Watch('liteSettingsChanged') liteSettingsUrl: string = '';
  /** R51-4：lite 首屏就绪期限（毫秒）；≤0 时用默认 8000。 */
  @Prop liteSettingsTimeoutMs: number = DESKTOP_SETTINGS_LITE_TIMEOUT_MS;
  /** R51-4：lite 回退通知（原因已净化：timeout / http-401 / http-404 / network / failed / protocol-*）。 */
  onSettingsNavigationWait?: (waiting: boolean) => void;
  onLiteSettingsFallback: (reason: string) => void = (_reason: string): void => {};
  /**
   * R52-1：通用兼容影子承载（M2 单 surface 原型；特征开关默认开启）。
   * 缺省值（空串 / 0 / 空闲树 / false）时与 R51 完全一致：不订阅、不发兼容脚本、
   * 不改变 C 的可见性 / 焦点 / 命中 / 读屏。仅当 SettingsPane 在显式开关开启且
   * compatible/ready/可见/未停放时下发 surfaceId + 世代，本组件才在同一 C 文档内订阅。
   */
  @Prop @Watch('compatShadowChanged') compatShadowSurfaceId: string = '';
  @Prop @Watch('compatShadowChanged') compatShadowGeneration: number = 0;
  @Prop @Watch('compatShadowTreeChanged') compatShadowTree: CompatTree = compatIdleTree();
  @Prop @Watch('compatShadowMirrorChanged') compatShadowMirror: boolean = false;
  /** 页面经单一代理 `compatPush` 进入的推送（已限长 + 信封浅校验）；宿主协调器做深度校验。 */
  onCompatPush: (raw: string) => void = (_raw: string): void => {};
  /** 影子订阅被拒 / 页面侧 unsupported / 协议异常 / 镜像主动回退：宿主据此整面回退 WebView。 */
  onCompatShadowFallback: (reason: string) => void = (_reason: string): void => {};
  /** 宿主形态：`settings`（设置分区）或 `right-dock`（右侧坞）。 */
  @Prop @Watch('modeChanged') mode: string = DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS;
  /** Only the explicit original-plugin settings surface opts into the regular WebUI storage profile. */
  @Prop shareOriginalWebStorage: boolean = false;
  /**
   * R24：隐藏探针面（1vp 自举目录面）。页面照常加载 / 轮询 / 回报，但永不进 Tab 序、
   * 指针命中或无障碍树（ArkWeb 默认可聚焦；禁用 enabled 会冻结加载，故不改 enabled）。
   */
  @Prop hiddenProbeSurface: boolean = false;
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
  /** 整壳槽位聚合探针的回报：`id` 是槽位模式名，只列第三方真实注册的模式。 */
  onShellSlots: (slots: DesktopNativePluginSection[]) => void =
    (_slots: DesktopNativePluginSection[]): void => {};
  onShellBottomHeight: (height: number) => void = (_height: number): void => {};
  @Prop inspectorProfile: string = 'isolated';
  inspectorEligible: () => boolean = (): boolean => false;
  onInspectorSurface: (available: boolean, height: number) => void =
    (_available: boolean, _height: number): void => {};
  private inspectorWidth: number = 0;
  private inspectorViewport: number = 0;
  private inspectorReported: boolean = false;
  @Prop @Watch('shellPauseChanged') shellBarPaused: boolean = false;
  @State private shellControls: DesktopNativeOverlayRect[] = [];
  private shellMeasured: number = 0;
  private shellExpiry: number = -1;
  private shellGeneration: number = 0;
  /**
   * 侧栏槽位预检结果（只有常驻设置自举面会带回）。
   * 宿主据此只给命中的槽位挂投影 ArkWeb；空清单 = 侧栏不创建任何 WebView。
   */
  onSidebarSlots: (slots: string[]) => void = (_slots: string[]): void => {};
  /**
   * 侧栏面板行清单（同一份设置快照）：宿主据此逐行挂 `sidebar.panel.icon` /
   * `sidebar.panel.trailing` 的真实投影。清单为空 = 没有面板行贡献，退回既有 panellist 总投影。
   */
  onSidebarPanelSlots: (panels: DesktopNativeSidebarPanelSlot[]) => void =
    (_panels: DesktopNativeSidebarPanelSlot[]): void => {};
  /**
   * 选座族槽名（`seatSlotNames` 的真实 name 清单）随精确会话上提：只报 name，不带 kind，
   * 供另一组按名字挂载。会话不符 / 未就绪时调用点先传空清单。
   */
  onSeatSlotNames: (session: string, names: string[]) => void =
    (_session: string, _names: string[]): void => {};
  /**
   * Forge 评审入口预检（只有常驻设置自举面会带回）：`forge.review.conversation`
   * 有真实注册且 `main` 有 `forge-review` key。宿主据此决定会话标题菜单是否露出入口；
   * false 时入口不出现，也不创建任何评审页 ArkWeb。
   */
  onForgeReview: (registered: boolean) => void = (_registered: boolean): void => {};
  /**
   * R27-1：是否作为「共享设置原版面」承担目录 / 侧栏槽 / Forge / 域注册表预检。
   * 只有设置壳的常驻原版面传 true；目录自举面与插件接口支保持 false，行为不变。
   */
  @Prop sharedSettingsProbe: boolean = false;
  /** R27-1：共享设置面按需立即补拍（插件启停 / 目录刷新时递增；不重载整页）。 */
  @Prop @Watch('sharedProbeRefreshChanged') sharedProbeRefresh: number = 0;
  /**
   * R27-1：共享设置面被隐藏时仍允许快照轮询（面板可见且共享面承担预检时由宿主置真）。
   * 隐藏 / 零第三方 / 预热被撤销时为 false，轮询立即停表，保持 R25-3 隐藏不轮询。
   */
  @Prop @Watch('hiddenPollChanged') hiddenPollActive: boolean = false;
  /**
   * R28-1：工作台级设置保活池停放（设置面板关闭后隐藏保活）。
   * 停放期间立即停止快照轮询 / 即时补拍定时器（`canMeasureDocument` 直接返回 false 且 @Watch 调 `stop()`），
   * 但不销毁暖实例、不碰文档状态、不改 `enabled`；恢复由宿主重新置假并按既有闸门续跑。
   */
  @Prop @Watch('poolParkChanged') poolParked: boolean = false;
  /** R27-1：共享设置面回报域注册表摘要（只读槽 id / 项数 / key）。 */
  onDomainRegistry: (rows: DesktopNativeDomainRegistrySlot[], available: boolean) => void =
    (_rows: DesktopNativeDomainRegistrySlot[], _available: boolean): void => {};
  /**
   * R33：嵌入原生设置壳（SettingsPane）时的宿主形态。
   * 原生 212 导航轨 / 设置 header 已承担分区导航与标题，本组件不再画自带的
   * selectorRow（原始插件设置标题 + 重新载入 + 分区 chips），避免重复 chrome；
   * 其它宿主保持默认 false，渲染路径不变。只影响 build() 的 chrome 分支。
   */
  @Prop embeddedSettingsHost: boolean = false;
  /**
   * R35-1：嵌入设置壳恢复能力开关（只影响 notice 回执展示与 reloadToken 响应；
   * 不参与 selectorRow / 加载 / 轮询 / 快照 / 读屏）。默认 false，其它宿主路径不变。
   */
  @Prop embeddedRecoveryHost: boolean = false;
  /** R35-1：宿主「重新载入」请求令牌；递增即触发 reload()。默认 0（挂载不重载）。 */
  @Prop @Watch('reloadTokenChanged') reloadToken: number = 0;
  /** R29-1：SURF 权威快照（刷新轮供数；不替代既有去重回调，只增一条只读通道）。 */
  onProbeSnapshot: (report: DesktopSurfaceProbeReport) => void =
    (_report: DesktopSurfaceProbeReport): void => {};
  /** 右侧坞形态归属的原生会话；由宿主按**当前**会话传入，切会话即重载，不沿用旧值。 */
  @Prop @Watch('sessionChanged') sessionId: string = '';
  /**
   * 工作台上下文菜单目标（仅 `native-menu` / `shell-overlay` 注入）。
   * 形如 `{"kind":"session","value":{...}}`，由宿主在点击那一刻锁定；每次变化重载文档。
   */
  @Prop @Watch('menuTargetChanged') menuTarget: string = '';
  @Prop @Watch('userBeforeDismissChanged') userBeforeDismissRequest: number = 0;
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
   * 正文节点族原位几何（wave6，仅 node-lane / 节点族消费）：
   * `{ sessionId, mode, rects: [{ key, x, y, width, height }] }`。
   *
   * 矩形由宿主按**真实节点 key + onAreaChange**实测，相对承载正文的 Stack（vp = CSS px）。
   * 文档校验通过后由宿主按 lane 版本经 `pushNodeGeometryOnDocument` / `pushNodeGeometry` 推送，之后每次滚动 / 复用 /
   * 可见性变化整份重推；空串表示没有可定位节点 —— 页面不显示任何 seat，宿主也不接命中。
   */
  @Prop @Watch('nodeGeometryChanged') nodeGeometry: string = '';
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
  /** 命令选择器仅由键盘（Esc / Shift+Tab）关闭时调用；宿主借此只回焦仍匹配的开启者，未绑定回退 onClose。 */
  onCommandKeyboardDismiss?: () => void;
  /** 原生菜单里的兜底控件：请求宿主退回 `shell-overlay`（原版 React 菜单）。 */
  onShowOriginalMenu: () => void = (): void => {};
  /** 只向当前工作区调用方交付用户选择结果，由调用方创建工作区。 */
  onPickWorkspaceDirectory?: () => Promise<string>;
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
  onInputRightSubmit: (snapshot: string, text: string, payloadJson?: string) => boolean =
    (_snapshot: string, _text: string, _payloadJson?: string): boolean => false;
  /** 合成预编辑态测试桥（仅 QA 合成事件验证；正常输入法路径仍由 previewText 守卫）。 */
  onInputRightPreedit: (active: boolean) => boolean = (_active: boolean): boolean => false;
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
  @Prop @Watch('panelTargetChanged') requestedPanelId: string = '';
  onMainPanelSelected: (id: string) => void = (_id: string): void => {};
  /**
   * 插件配置面（`plugin-config`）的目标包名。空串 = 没有目标：页面直接报
   * `plugin-config-bundle-missing`，绝不退到"某个包"的配置。变化即重载一次。
   */
  @Prop @Watch('pluginConfigChanged') pluginConfigBundle: string = '';
  /**
   * 插件管理器槽位形态（`plugin-manager-slot`）的目标槽位 id。
   * 只在该形态下读取；空串 / 非法值 ⇒ 页面报错，原生退兜底。
   */
  @Prop @Watch('managerSlotRequestChanged') managerSlot: string = '';
  /** 目标键（页签 id / `item:<id>` / `<包名>#<行 id>` / `bundle:<包名>` / `add`）。 */
  @Prop @Watch('managerSlotRequestChanged') managerSlotTarget: string = '';
  /**
   * 探针口径：true = 页面按**当前详情四个贡献槽合并**判定（actions / badge / section / item），
   * 而不是只看请求里那一个槽。仅在 `probeOnly` 探针面打开，展示面保持单槽精确切出。
   */
  @Prop @Watch('managerSlotRequestChanged') managerSlotProbe: boolean = false;
  /**
   * R289：只读页签目录请求。仅 `managerSlot === 'plugins.tab'` 且 target 为空时生效；
   * 不点任何页签、不选择插件主面板，只经既有快照回 `managerTabs`。
   */
  @Prop @Watch('managerSlotRequestChanged') managerSlotTabsOnly: boolean = false;
  /** 贡献区块实测高度（0 = 未就绪 / 不可隔离，宿主据此退兜底或保留探测条）。 */
  onManagerSlotHeight: (height: number) => void = (_height: number): void => {};
  /** R289：已注册贡献页签目录（仅变化时回调，且不依赖面板 ready）。 */
  onManagerTabs: (tabs: DesktopNativePluginManagerTab[]) => void = (_tabs: DesktopNativePluginManagerTab[]): void => {};
  /**
   * R26-2：探针页回传的逐出口贡献掩码（仅 `managerSlotProbe === true` 且量到贡献时回调）。
   * 在 `onManagerSlotHeight(>0)` **之前**回调，宿主可一次渲染就只挂实际有贡献的槽位。
   */
  onManagerSlotMask: (mask: number) => void = (_mask: number): void => {};
  onManagerConfigRows: (rows: string) => void = (_rows: string): void => {};
  /** 页面明确报出的不可隔离原因（只在该形态下回调）。 */
  onManagerSlotFailure: (reason: string) => void = (_reason: string): void => {};
  /**
   * R196-P0.1：`plugins.add.actions` 贡献 / 外层菜单明确关闭（快照 `closeRequested`）时回调；
   * 同一挂载轮只消费一次。宿主据此关闭外层弹层并把焦点还给触发器。
   */
  onManagerSlotClose: () => void = (): void => {};
  /** R445：可选焦点桥；仅 `plugin-manager-slot` 非探针展示面在挂载时绑定。 */
  focusBridge?: DesktopManagerSlotFocusBridge = undefined;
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
   * 行内投影卡的高度上限（vp，仅 rowProjectionMode）：默认 420；宿主可按可用空间收紧。
   * 合法值按整数归一化并限制在 1..MAX_ROW_PROJECTION_HEIGHT，至少保留 1vp，避免预检条被限幅抹成 0。
   * 变化时立刻按同一份实测自然高度重算限幅并回传，不等下一拍轮询。
   */
  @Prop @Watch('rowProjectionMaxHeightChanged') rowProjectionMaxHeight: number = 420;
  /**
   * 行内投影卡的高度回执（仅 rowProjectionMode）：带**已验证**的目标会话 id 与限幅后的高度。
   * 高度 0 = 该目标已清空 / 失败 / 重载 / 销毁，宿主据此重置原目标；相同（会话, 高度）只回调一次。
   */
  onRowProjectionHeight: (sessionId: string, height: number) => void =
    (_sessionId: string, _height: number): void => {};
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
  /**
   * R205 P1.1：命令菜单模式下把既有快照候选行回传给面板加号菜单（隐藏读取面）。
   * 只复用已校验快照与既有 `select` 桥，不新增桥方法；原始命令浮层路径不受影响。
   */
  @Prop commandMenuRowsReport: boolean = false;
  /** 行内模式：原版行模型的交接（尚未选择时，含清空）。 */
  onInlineMenuRows: (rows: DesktopNativePluginMenuItem[]) => void =
    (_rows: DesktopNativePluginMenuItem[]): void => {};
  /** 行内模式失败（陈旧 id / 选择被拒 / 抛错 / `file-action:*`）：调用后即关闭。 */
  onInlineMenuFailure: (message: string) => void = (_message: string): void => {};
  onInlineMenuLegacy: () => void = (): void => {};
  /** R260：右坞「原版页签菜单」委托发布（live=true）/ 按对象身份撤销（live=false）。 */
  onDockTabMenuDelegate: (delegate: DesktopDockTabMenuDelegate, live: boolean) => void =
    (_delegate: DesktopDockTabMenuDelegate, _live: boolean): void => {};
  /**
   * 通用设置原位内嵌（仅 general-extensions）：不画原生选择器 / 空态 / 加载态，透明底，
   * 高度跟随原版通用内容的自然高度；空 / 未就绪高度 0。其它模式完全忽略本开关。
   */
  @Prop @Watch('generalInlineChanged') generalInline: boolean = false;
  @Prop nativeShortcutRows: DesktopShortcutRow[] = [];

  /**
   * R265 candidate：可信 Native file-row 协议传输（仅 `conversation-node` 模式消费）。
   *
   * 显式 opt-in：只有上游把 `nativeFileRowHost` 置 true 时才在文档开始注入
   * `globalThis.__DSHM_NATIVE_FILE_ROW_HOST__ = true;`，并在同一既有 `javaScriptProxy`
   * 的方法清单中加入 `compatPush`；其它模式 / opt-in=false 时文档脚本、代理方法清单与
   * 既有 settings / 业务桥逐字不变。开关在挂载期间可切换，变化时按新配置重载当前文档。
   *
   * 请求通道（宿主 → Native → 页面 bridge，独立 prop，一次性消费）：
   *   · `fileRowRequest`：对应页面 `fileRowRequest(json)` 的
   *     `{ kind: 'lease' | 'cancel', leaseId, sessionId, root, path, isDir }`；
   *   · `fileRowInvoke`：对应页面 `fileRowInvoke(json)` 的 `{ leaseId, requestId, actionId }`。
   *   每次赋值变化（且与上次已消费值不同）只在当前文档就绪、同源、同会话、同世代时
   *   经既有 WebView `runJavaScript` 派发一次；未就绪时仅暂存到当前文档就绪，重启 / 换页 /
   *   换会话 / 卸载即丢弃，宿主需重新赋值。校验失败或超出 payload 上限的值直接丢弃。
   *
   * 回调通道（页面 → 既有 compatPush → Native → 宿主，独立回调）：
   *   · `onFileRowEvent`：只转发当前文档、精确会话、白名单重建后的
   *     `dshm-file-row-v1` 信封（ready / rows / result）；行内 idle `iconData` 与可选
   *     `hoverIconData` 均按同一 SVG base64 白名单和 12 KiB 单行上限透传，`fixed` 行只保留
   *     idle 字段；同模式下 settings 消息一律拒绝，settings 模式也不会把本信封交给该回调；
   *   · `onFileRowModalState`：上报原版 Modal 可见 / 可交互状态及一次性的
   *     `overlayCloseRequested` 关闭事件（用 `closeRequestSerial` 单调序号与普通 false 区分；
   *     供后续映射到既有 overlay，本候选不新建任何 UI），只在状态变化或新关闭事件时回调；
   *     换会话 / 换页 / 重启 / 卸载 / opt-out 归零。
   *
   * 生命周期：请求 prop 在挂载前或首次文档就绪前赋值会被暂存；`restart` / `onPageBegin` /
   * `aboutToDisappear` 会清空待派发请求并把原版 Modal 状态归零。复用同一 WebView 与同一
   * `javaScriptProxy`，不新增代理、不新增轮询/定时器、不改变任何 WebView 安全设置。
   */
  @Prop @Watch('nativeFileRowHostChanged') nativeFileRowHost: boolean = false;
  /** 宿主 → 页面的 `fileRowRequest(json)` 请求正文；每次变化只消费一次。 */
  @Prop @Watch('fileRowRequestChanged') fileRowRequest: string = '';
  /** 宿主 → 页面的 `fileRowInvoke(json)` 请求正文；每次变化只消费一次。 */
  @Prop @Watch('fileRowInvokeChanged') fileRowInvoke: string = '';
  /** 页面经既有 compatPush 上报的已校验 file-row 信封（白名单重建后的规范 JSON）。 */
  onFileRowEvent: (raw: string) => void = (_raw: string): void => {};
  /** 原版 Modal 状态（供后续映射到既有 overlay；本候选只报告，不新建 UI）。 */
  onFileRowModalState: (state: DesktopFileRowModalState) => void =
    (_state: DesktopFileRowModalState): void => {};

  private fileRowPendingRequest: string = '';
  private fileRowPendingInvoke: string = '';
  @State private fileRowModalVisible: boolean = false;
  @State private fileRowModalInteractive: boolean = false;
  /** 上一次页面快照的 overlayCloseRequested 原始电平，用于按次上升沿去重。 */
  private fileRowModalCloseRaw: boolean = false;
  /** 每次新关闭请求单调 +1；普通 false 状态保留当前序号，避免与按次关闭事件混淆。 */
  private fileRowModalCloseSerial: number = 0;
  /** 最近一次已向父层上报 file-row ready 的 documentEpoch；同世代 push/snapshot 去重，换世代自动重新武装。 */
  private fileRowReadyEpoch: number = -1;
  /** 当前已校验并已派发给页面的 lease；取消 / 新 lease / 换页 / 卸载清空。 */
  private fileRowLeaseId: string = '';
  /** 当前 invoke 在发往 JS 前记录的已核验 leaseId / requestId；仅用于接纳同一调用的 overlay 事件。 */
  private fileRowInvokeLeaseId: string = '';
  private fileRowInvokeRequestId: string = '';
  /** 记录当前 invoke 时的 documentEpoch，拒绝旧文档代次的迟到 overlay push。 */
  private fileRowInvokeEpoch: number = -1;
  /** 当前 invoke 已收到权威 overlay push；此后不再让旧 snapshot fallback 覆盖新状态。 */
  private fileRowOverlayEventSeen: boolean = false;

  @State private surfaceState: string = STATE_UNAVAILABLE;
  @State private sections: DesktopNativePluginSection[] = [];
  /** 已经下发过的 `presetSection`：同一拍只发一次，文档重载时清空。 */
  private presetSectionSent: string = '';
  private presetSectionSerial: number = 0;
  @State private selected: string = '';
  /** R21-2：设置分区导航格（`SettingsRoot .navCell:hover`）自绘 hover 的归属 id；离开即清空。 */
  @State private sectionHover: string = '';
  /**
   * 右侧坞页面报告的**当前活跃 Web 页签** id；只在受验证的同源快照里同步，
   * 重启 / 失败即清空，保证按钮显示的就是最近一次可信快照里的那一个页签。
   */
  @State private dockTabMenuId: string = '';
  /** R260：当前已发布的「原版页签菜单」面委托（对象身份；撤销即置空）。 */
  private dockTabMenuDelegate: DesktopDockTabMenuDelegate | undefined = undefined;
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
  /**
   * action-card 壳页桥已回包（只要收到过一次快照即可）：此时页面已注入 body 隐藏 CSS，
   * 可让 ArkWeb 上屏以解除后台页定时器冻结（会话列表加载 / openSession 重试依赖定时器）；
   * 卡片是否放行仍只由 bodyReady 与页面精确可见属性决定，命中测试在 bodyReady 前保持 None。
   */
  @State private actionCardBridgeSeen: boolean = false;
  /**
   * 会话面板两个官方工厂当前在屏的组合（`details` / `fold`）。
   * 只在组合变化时打一行诊断，证明原生在会话面板位置真的消费了页面上报的工厂挂载事实。
   */
  private sessionPanelFactoryState: string = '';
  /** 助手消息操作页的可显示原生空态（页面报告 `assistant-actions-empty`）。 */
  @State private assistantEmpty: boolean = false;
  /** 助手消息操作已过期 / 目标失配：失败卡必须同时给出重试与关闭。 */
  @State private assistantStale: boolean = false;
  /** 助手/动作卡非就绪快照诊断的去重键（mode|session|target|status|error|selected），变化才打一行。 */
  private assistantSnapshotDiagKey: string = '';
  /** 会话级选项浮层的可显示原生空态（页面针对精确会话报告 `hero-options-empty` / `sidebar-session-details-empty`）。 */
  @State private optionsEmpty: boolean = false;
  /** 通用扩展页的原生空态（页面 ready 且报告 `general-extensions-empty`）。 */
  @State private generalExtensionsEmpty: boolean = false;
  /** 插件配置面：目标包详情已在屏但没有配置区块（可显示结论，不是失败）。 */
  @State private pluginConfigEmpty: boolean = false;
  /**
   * 插件管理器槽位贡献的自然高度（vp，严格整数）。0 = 未就绪 / 不可隔离：
   * 宿主收成 1vp 探测条或直接退原生兜底，不拿旧高度占位。
   */
  @State private managerSlotHeight: number = 0;
  /** 槽位形态最近一次页面结论（只在变化时回调宿主）。 */
  private managerSlotLastError: string = '';
  /** R26-2：最近一次回传的探针贡献掩码（只在变化时回调宿主；0 = 当前无有效掩码）。 */
  private managerSlotMaskLast: number = 0;
  /** R196-P0.1：外层菜单关闭请求是否已消费（同一挂载轮只回调一次，旧 epoch 重复请求不重放）。 */
  private managerSlotCloseFired: boolean = false;
  private managerConfigRowsLast: string = '';
  /** R289：最近一次上提的目录指纹（只在目录内容变化时回调）。 */
  private managerTabsLast: string = '';
  /** 最近确认配置行清单的 bundle 目标；`''` 未确认与 `'[]'` 已确认空列表分开，只清同目标旧入口。 */
  private managerConfigRowsTarget: string = '';
  /** 槽位面加载途中插件清单又变了：文档就绪后按新清单整轮重载一次（防旧注册留屏）。 */
  private managerSlotReloadPending: boolean = false;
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
  /** 行内投影最近一次已验证的页面实测自然高度（限幅前；0 = 空 / 未就绪 / 失败）。 */
  private rowProjectionMeasuredHeight: number = 0;
  /** 上一次回传宿主的目标会话与高度：用于变化去重与归零时带回已验证的原目标。 */
  private rowProjectionReportedSession: string = '';
  private rowProjectionReportedHeight: number = 0;
  /** 限幅在测量脚本在飞时再次变化：等本次单飞结束后立刻补跑一拍，不新增轮询也不并发调用。 */
  private rowProjectionRefreshPending: boolean = false;
  /**
   * 侧栏页脚投影的自然高度（vp，严格整数）。0 = 未就绪 / 槽位没有第三方内容：
   * 宿主收成探测条（透明、不接命中），有内容后按实测高度撑开。
   */
  @State private sidebarFooterHeight: number = 0;
  private sidebarFooterLastError: string = '';
  /** 页脚高度变化回调：宿主据此在账号行之上让位（0 表示不需要让位）。 */
  onFooterHeight: (height: number) => void = (height: number): void => {};
  /**
   * 侧栏槽位投影的自然高度（vp，严格整数）。0 = 未就绪 / 该槽位没有第三方注册：
   * 宿主收成探测条（透明、不接命中），有注册后按实测高度撑开。
   */
  @State private sidebarSlotHeight: number = 0;
  private sidebarSlotLastError: string = '';
  /** 上一次上报的侧栏槽位命中清单：内容不变就不重复回调宿主。 */
  private sidebarSlotsReported: string[] = [];
  /** 上一次上报的面板行清单序列化值：内容不变就不重复回调宿主。 */
  private sidebarPanelSlotsReported: string = '';
  /** 上一次上报的选座族槽名（会话 + 名字清单）：内容不变就不重复回调。 */
  private seatSlotNamesReported: string = '';
  /** 上一次上报的 Forge 评审入口预检（-1 = 还没报过）：首份快照必须上报，避免新宿主沿用旧 true。 */
  private forgeReviewReported: number = -1;
  /** R27-1：上一次上报的域注册表摘要（序列化值）与可用性；同值不重复回调。 */
  private domainRegistryReported: string = '';
  private domainRegistryAvailableReported: number = -1;
  /** 槽位高度变化回调：宿主据此在侧栏语义位置让位（0 表示不占位）。 */
  onSlotHeight: (height: number) => void = (height: number): void => {};
  /** assistant-render 正文槽注册计数（0 = 无注册）；只在快照结果变化时上提一次。 */
  @State private chatBodySlotCount: number = 0;
  private chatBodySlotNames: string[] = [];
  /** composer-seats 上一拍逐槽读数的序列化值：与本次相同就不重复回调宿主。 */
  private composerSeatIds: string = '';
  /** composer-seats 当前精确就绪的槽 id（换行分隔）+ 对应的精确命中矩形（白名单 + ready 双过滤）。 */
  private composerSeatReadyIds: string = '';
  @State private composerSeatHitRects: DesktopNativeOverlayRect[] = [];
  /** 输入浮层 dock 高度最近一次上报（会话 + 高度）：去重与卸载 / 换会话清理用。 */
  private composerDockReportedSession: string = '';
  private composerDockReportedHeight: number = 0;
  /** composer-seats 探测的上一拍值：避免每拍都触发父级挂载判定。 */
  private composerSeatProbeValue: boolean = false;
  /** hero-frame 探测的上一拍值：避免每拍都触发父级挂载判定。 */
  private heroFrameProbeValue: boolean = false;
  /** 已注入页面的矩形表快照：同值不重复 runJavaScript；文档重载时由 restart 清空。 */
  private composerSeatRectsInjected: string = '';
  /** 几何注入提交轮次：仅同轮且当前 revision/epoch 的失败回执可清去重，旧回执不影响新提交。 */
  private composerSeatRectsInjectionToken: number = 0;
  /** 命中区解析缓存键：按可用性 / 会话 / readyIds / 有界原文去重，超限或失活即清空。 */
  private composerSeatHitRectsKey: string = '';
  private composerSeatHitRectsSession: string = '';
  private composerSeatHitRectsReadyIds: string = '';
  /** 多 kind 选座节点清单（wave4）：随快照现读，会话不符时清空；条目带 kind / 节点 id / 族槽名。 */
  @State private seatNodes: DesktopNativePluginSeatNode[] = [];
  /** 原生测量和页面回执只用于对账。仅最终命中矩形需要触发界面更新。 */
  private nodeRects: DesktopNativeNodeSeatRect[] = [];
  /**
   * 真正的命中区（wave6 修复）：宿主矩形 ∩ 页面本拍实际锚定（同 key、同坐标），
   * 并且锚定会话 = 注入会话、锚定版本 = 宿主最后一次推出去的版本。
   * 空数组 ⇒ 整层不露出、不接命中、不进 a11y / Tab 序 —— 过期 / 未注册 / 空 / 滚动后旧坐标
   * 一律没有资格拦截指针。
   */
  @State private nodeHitRects: DesktopNativeNodeSeatRect[] = [];
  private nodeProjectionHeights: number[] = [];
  private nodeProjectionPending: boolean = false;
  isNodeProjectionCurrent: (session: string, geometry: string, hits: DesktopNativeNodeSeatRect[]) => boolean =
    (_session: string, _geometry: string, _hits: DesktopNativeNodeSeatRect[]): boolean => false;
  onNodeProjection: (session: string, keys: string[], geometry: string, heights: number[], settled: boolean) => void =
    (_session: string, _keys: string[], _geometry: string, _heights: number[], _settled: boolean): void => {};
  /** 页面上一拍回报的实际锚定（含会话与版本），仅用于对账，不上屏。 */
  private nodeAnchors: DesktopNativeNodeAnchor[] = [];
  onNodeBeforeSizes: (session: string, geometry: string, rows: DesktopNativeBeforeSize[]) => void =
    (_session: string, _geometry: string, _rows: DesktopNativeBeforeSize[]): void => {};
  private beforeReceiptTimer: number = -1;
  private beforeReceiptSerial: number = 0;
  /** 页面回报的锚定归属：会话必须逐字相等，版本必须等于宿主最后推出去的那一份。 */
  private nodeAnchorSession: string = '';
  private nodeAnchorVersion: string = '';
  /** 上次真正推给页面的几何载荷（去重：内容没变不重复 runJavaScript）。 */
  private nodeGeometryPushed: string = '';
  /** 几何版本：每次真正推出去的载荷都换一个序号，旧锚定因此自动失去命中资格。 */
  private nodeGeometrySerial: number = 0;
  private nodeGeometryPushedVersion: string = '';
  private nodeGeometryInFlight: string = '';
  private nodeGeometryQueued: boolean = false;
  /** 上次上报给宿主的族槽 kind 清单（只用于变化比较，不上屏）。 */
  private nodeSlotKinds: string[] = [];
  /** 本份文档是否已上提过一次注册结论（空清单也要上提一次，否则宿主永远不知道"没注册"）。 */
  private nodeSlotsPublished: boolean = false;
  /** 多 kind 族槽注册清单（wave4）：随快照现读，会话不符时清空。 */
  private seatSlotNames: DesktopNativePluginSeatSlot[] = [];
  /** 正文槽注册清单变化回调：count 为白名单内有注册的槽数，names 为对应槽名；0 / 空 = 无注册。 */
  onChatBodySlots: (count: number, names: string[]) => void =
    (_count: number, _names: string[]): void => {};
  /**
   * 节点族正文就绪回调（wave5）：ready = 该族已有可展示的原版 seat；seats = 快照带出的
   * 族 seat 数。宿主据此把"插件面接管命中"与"原生自绘面继续兜底"分开——
   * 未就绪时透明宿主不拦指针，原生轨迹表 / 正文照常可点。
   */
  onNodeBody: (ready: boolean, seats: number) => void =
    (_ready: boolean, _seats: number): void => {};
  /**
   * 族槽注册上报（wave6）：页面台账读数里**真实注册**的节点族 kind（命令 / 工具 / 轨迹 …）。
   * 宿主用它做「无插件不建 / 不显示」的判断——这是页面现读的真实注册信号，
   * 不是宿主按会话或 URL 猜的。只在清单变化时回调一次，避免每拍重绘。
   */
  onNodeSlots: (kinds: string[]) => void = (_kinds: string[]): void => {};
  /** 上一次上报过的节点族正文状态；只在取值变化时回调一次。 */
  private nodeBodyReady: boolean = false;
  private nodeBodySeats: number = 0;
  /**
   * 页脚投影的目标宽度（vp）：宿主页是按宽档布局的（窄档侧栏会退成抽屉、页脚块被移出屏），
   * 所以 Web 视口保持整窗宽，再由页面把这个宽度钉到页脚块上，命中区也只留这一条。
   */
  @Prop sidebarFooterWidth: number = 0;
  /**
   * composer-seats 的逐槽原生矩形表（JSON：`{ "<槽id>": {x,y,width,height} }`，viewport CSS px）。
   * 只在该模式、且 JSON 通过对象校验时注入页面；空串表示没有可钉的槽，页面逐槽回退。
   */
  @Prop @Watch('composerSeatRectsChanged') composerSeatRects: string = '';
  /** composer-seats 逐槽读数回调（换行分隔的 ready 槽 id，空串 = 全部回退原生控件）。 */
  onComposerSeats: (sessionId: string, readySeatIds: string) => void =
    (_sessionId: string, _readySeatIds: string): void => {};
  /**
   * 输入浮层同页快照里的 composer dock 高度（vp，0..240）：仅 input-overlay 快照读数回调，
   * 精确会话且第三方 dock 可见时 > 0；会话不符 / 未就绪 / 卸载时归零收回原生空间。
   */
  onComposerDockHeight: (session: string, height: number) => void =
    (_session: string, _height: number): void => {};
  /**
   * 审批 / 计划评审的精确请求键：文档开始注入，页面按同一把 key 与待处理交互对账；
   * 变化即重载一次，避免旧请求的原版卡被接到新请求上。
   */
  @Prop @Watch('approvalBindingChanged') pluginRequestKey: string = '';
  /** 审批请求关联的工具调用 id；只参与页面侧逐字绑定，不做任何 DOM 查询键。 */
  @Prop pluginCallId: string = '';
  /**
   * 审批 / 计划评审正文的实测高度（vp，0 = 未注册 / 未就绪 / 过期仍占位）。
   * 宿主据此给原版卡让出空间；原生自绘卡在未就绪时继续承担。
   */
  @State private approvalContentHeight: number = 0;
  onPluginContentHeight: (height: number) => void = (_height: number): void => {};
  /** 审批 / 计划评审的绑定结论：ready / expired / registered，供父级决定是否隐藏原生自绘面。 */
  onPluginBinding: (ready: boolean, expired: boolean, registered: boolean) => void =
    (_ready: boolean, _expired: boolean, _registered: boolean): void => {};
  /** 审批 / 计划评审当前是否已过期（可见但不可点击）；只影响命中 / 焦点，不销毁页面。 */
  @State private approvalExpired: boolean = false;
  /**
   * 侧栏槽位投影的目标槽位 id（`sidebar.*`）。只在 sidebar-slot 形态使用：
   * 空串 / 不在白名单 ⇒ 页面不注册面板、本面 0 高度，绝不猜一个默认槽位。
   */
  @Prop @Watch('sidebarSlotChanged') presetSidebarSlotId: string = '';
  /**
   * 逐会话行槽位的真实会话绑定（`sidebar.workspaces.session.row.action` 等 row 槽位）。
   *
   * 【为什么必须有】那四个 row 槽位由 ui-workspace 在**每一行**注册一份
   * `[data-slot]` 锚点 ⇒ 全页有 N 个同名锚点，页面无法判断该露哪一个，只会报
   * `sidebar-slot-ambiguous`。真实身份只能由宿主给：这里写下**本行那个真实 sessionId**，
   * 页面只在会话行锚点内取槽位；对不上就报未就绪，绝不退回"随便挑一个锚点"
   * （那会把别的会话的归档 / 置顶动作画到本行）。空串 = 面板级槽位，不按会话绑定。
   */
  @Prop presetSidebarSlotSessionId: string = '';
  /**
   * 面板行工厂槽要投影的**真实面板 id**（仅 `sidebar.panel.icon` / `sidebar.panel.trailing` 用）。
   *
   * 原版在每个面板行里都渲染一份同名工厂包装（官方面板行也有），只按槽名扫描必然歧义。
   * 这里写下的面板 id 在文档开始交给页面 `__DSHM_NATIVE_PLUGIN_SURFACE_SLOT_PANEL__`，
   * 页面先按 `sidebar.panellist` 台账取该面板的真实标签、再只在那**一行**里取包装；
   * 空串 = 非面板行工厂槽，页面据此报 `sidebar-slot-panel-unknown` 而不是随便挑一行。
   */
  @Prop presetSidebarSlotPanelId: string = '';
  /** 输入浮层同页探测到的第三方槽贡献；原生只在为真时另起 composer-seats 全页面。 */
  onComposerSeatProbe: (contribution: boolean) => void = (_contribution: boolean): void => {};
  /** 输入浮层同页探测到的第三方 hero.frame HOC 贡献；原生只在为真时另起 hero-frame 承载面。 */
  onHeroFrameProbe: (contribution: boolean) => void = (_contribution: boolean): void => {};
  /** 本次浮层锁定的助手消息（文档开始注入与快照比对都用这一份）。 */
  private userSlotReportedWidth: number = 0;
  private userSlotReportedHeight: number = 0;
  onUserSlotSize: (session: string, mode: string, messageId: string, width: number, height: number) => void =
    (_session: string, _mode: string, _messageId: string, _width: number, _height: number): void => {};
  onUserActionHold?: (session: string, messageId: string, held: boolean) => void;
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
  /** command-menu 快照的实际阶段；只有 candidate + commandId 非空的候选行可显示插件回退 / iconData。 */
  @State private commandMenuStage: string = '';
  @State private menuItems: DesktopNativePluginMenuItem[] = [];
  /** command-menu 快照给的搜索状态：null 隐藏搜索框；非 null 时显示原生搜索输入。 */
  @State private commandSearch: DesktopNativePluginCommandSearch | null = null;
  @State private commandSearchText: string = '';
  @State private commandSearchPlaceholder: string = '';
  /** R156：快照投影的当前高亮行（仅新桥提供 activeRowId 时有效）。 */
  @State private commandSearchActiveRowId: string = '';
  private commandSearchMoveSupported: boolean = false;
  private commandSearchMovePending: boolean = false;
  private commandSearchMoveAcked: boolean = false;
  private commandSearchMoveRequestSerial: number = 0;
  /** R161：新桥 highlightSearch 能力（缺字段 = 旧桥，保留旧行为）。 */
  private commandSearchHighlightSupported: boolean = false;
  /** R161：当前 hover 同步目标行（pending 时唯一显示的悬停行，确认或清空后归位）。 */
  @State private commandSearchHoverRowId: string = '';
  private commandSearchHoverSentRowId: string = '';
  /** R161：在途 hover 请求的目标行；poll 正向 ack 后用于区分已发目标与排队最新目标。 */
  private commandSearchHoverRequestRowId: string = '';
  private commandSearchComposing: boolean = false;
  private commandSearchFocused: boolean = false;
  /** R160：本次搜索挂载的初始聚焦世代；失效 / 重排时递增，旧回调不得再落焦。 */
  private commandSearchInitialFocusGeneration: number = 0;
  /** R160：初始搜索聚焦仍待落实；期间既有行 / Close 兜底不得抢焦。 */
  private commandSearchInitialFocusPending: boolean = false;
  private commandSearchPendingQuery: string | undefined = undefined;
  private commandSearchPendingAcked: boolean = false;
  private commandSearchRequestSerial: number = 0;
  private readonly menuScroller: Scroller = new Scroller();
  @State private overlayVisible: boolean = false;
  @State private overlayInteractive: boolean = false;
  @State private overlayActionRegions: DesktopNativeToastActionRegion[] = [];
  @State private inputOverlayRegions: DesktopNativeOverlayRect[] = [];
  /** 原生菜单当前浏览的父级路径（空 = 顶层）；子菜单按 parentId 取。 */
  @State private menuPath: string[] = [];
  /** 原生菜单的焦点 / 悬停行，用于高亮与键盘导航。 */
  @State private menuFocus: string = '';
  @State private menuHover: string = '';
  /** 子菜单侧向落位所需的浮层视口尺寸与每层卡片实测高度（未测到前退回内联钻取）。 */
  @State private menuViewportWidth: number = 0;
  @State private menuViewportHeight: number = 0;
  @State private menuLevelHeights: number[] = [];
  /** 指针悬停展开子菜单的定时器与目标行；触摸输入只认点按，不触发悬停展开。 */
  private menuHoverTimer: number = -1;
  private menuHoverPendingId: string = '';
  private menuPointerTouch: boolean = false;
  /** 每级子菜单保留自己的父行偏移（vp），深层打开时祖先卡片保持原位。 */
  private menuSubmenuRowOffsets: number[] = [];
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
  /** 本组件 ArkWeb 的焦点 ID 与最近一次平台焦点状态：输入浮层按下时据此提前接管平台焦点。 */
  private readonly pageWebFocusId: string = nextDesktopSurfacePageFocusId();
  private pageWebFocused: boolean = false;
  /** R445：原生边界按键待交接方向（0 无 / 1 首项 / -1 末项）与作废世代。 */
  private managerSlotPendingFocusStep: number = 0;
  private managerSlotFocusSerial: number = 0;
  /** R453：添加菜单 Web 持焦按键世代（每次受限导航键递增；异步边界读数只认最新世代）。 */
  private managerSlotAddMenuKeySerial: number = 0;
  /** R453：边界归还读数定时器；新键 / 失焦 / 换文档 / 卸载即撤销。 */
  private managerSlotAddMenuReadTimer: number = -1;
  /** R453：已安装 DOM 按键桥的文档世代（-1 = 尚未安装 / 安装失败待重试）。 */
  private managerSlotAddMenuBridgeEpoch: number = -1;
  /** 整轮重启（换宿主 / 换地址 / 重试）的世代号。 */
  private revision: number = 0;
  /** 每份主文档的世代号：旧文档的异步读数在此作废。 */
  private documentEpoch: number = 0;
  private readonly folderKey: string = util.generateRandomUUID(true);
  private directoryPress: number = 0;
  private directoryPressEpoch: number = -1;
  private directoryPressRevision: number = -1;
  private origin: string = '';
  private readyDoc: boolean = false;
  private busy: boolean = false;
  private timer: number = -1;
  /** R23-2：稳态槽位面的低频轮询开关（可见性恢复 / 快照变化 / 重启立即回到 POLL_MS）。 */
  private pollIdleMode: boolean = false;
  private pollStableRounds: number = 0;
  private lastPollText: string = '';
  /** R25-3：切换 / 选择后的下一帧即时补拍单飞定时器、世代号与忙时合并标记。 */
  private refreshTimer: number = -1;
  private refreshGeneration: number = 0;
  private refreshPending: boolean = false;
  /** R142/R143：node-lane 页面撤销几何的 console 唤醒：忙时合并、按不可变命中表引用 + 几何序号去重并限频到 POLL_MS。 */
  private nodeInvalidatedPending: boolean = false;
  private nodeInvalidatedPendingRevision: number = -1;
  private nodeInvalidatedPendingEpoch: number = -1;
  private nodeInvalidatedPendingSerial: number = -1;
  private nodeInvalidatedPendingHits: DesktopNativeNodeSeatRect[] | undefined = undefined;
  private nodeInvalidatedLastAt: number = 0;
  private nodeInvalidatedLastSerial: number = -1;
  private nodeInvalidatedLastHits: DesktopNativeNodeSeatRect[] | undefined = undefined;
  private closedOnce: boolean = false;
  private userBeforePending: boolean = false;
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
  private inputOverlayStateSendAttempt: number = 0;
  private inputOverlayStateSendingRevision: number = -1;
  private inputOverlayStateSendingEpoch: number = -1;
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
  private surfaceHandshakeTimer: number = -1;
  private surfaceHandshakeSerial: number = 0;
  private surfaceHandshakeDeadline: number = 0;
  private settingsStorageEpoch: number = -1;
  private pluginReloadTimer: number = -1;
  /** R51-4：当前这轮加载是否正在尝试 lite 入口（成功确认 / 回退 / 重启即复位）。 */
  private liteSettingsAttempt: boolean = false;
  /** R51-4：本 launchUrl 轮次已回退过原地址（置真后不再试 lite，杜绝双加载循环）。 */
  private liteSettingsExhausted: boolean = false;
  /** R51-4：lite 首屏就绪期限定时器（-1 = 未武装）。 */
  private liteSettingsTimer: number = -1;
  private settingsWaitTimer: number = -1;
  private settingsWaiting: boolean = false;
  /**
   * R57-1：设置常驻 C 在通用/外观页预挂时，宿主父容器是 `Visibility.None`（Web 不渲染，
   * `loadUrl` 后的 page.begin/http/error 回调都不会触发）。这一轮先保留 lite 目标但不武装
   * 期限、不导航；等 `onVisibleAreaChange` 真正可见后再以可见时刻为 t=0 重新武装并加载。
   */
  private liteSettingsDeferred: boolean = false;
  /**
   * R58-1：lite 入口首次导航前的会话 cookie 预置状态。
   * `liteAuthPending === true` 时 loadSurface 暂不导航（等原生换取并写入同源 cookie）；
   * `liteAuthFailure` 非空（枚举）时直接走既有回退原地址；`liteAuthSerial` 让 restart 后的迟到结果作废。
   */
  private liteAuthPending: boolean = false;
  private liteAuthFailure: string = '';
  private liteAuthSerial: number = 0;
  /**
   * R59-1：cookie 预置硬超时定时器（-1 = 未武装）。到时无论 `http.request` 是否返回都作废本轮
   * 并回退原完整页；restart / 确认 ready / 失败收尾 / 销毁时统一清理。
   */
  private liteAuthTimer: number = -1;
  /** R59-1：在途原生 http 请求句柄（硬超时 / restart / 销毁时主动 destroy，避免悬挂连接）。 */
  private liteAuthRequest: http.HttpRequest | undefined = undefined;
  /** R51-4：最近一次回退原因（已净化，只用于避免重复上报与排障日志）。 */
  private liteSettingsFallbackLogged: string = '';
  /**
   * R56-4：lite 首开时序诊断（独立有界预算 48 行 / 单组件；只含阶段、相对起点毫秒、与上一阶段差值、
   * 枚举与计数；不含 URL / 路径 / 页面文案 / token）。不新增任何定时器、轮询或第二 WebView。
   */
  private liteTimingBudget: number = DESKTOP_SETTINGS_LITE_TIMING_BUDGET;
  private liteTimingSession: boolean = false;
  private liteTimingStartedAt: number = 0;
  private liteTimingLastAt: number = 0;
  private liteTimingCount: number = 0;
  private liteTimingPageBegin: boolean = false;
  private liteTimingPageEnd: boolean = false;
  private liteTimingSnapLogged: boolean = false;
  private liteTimingSnapReady: boolean = false;
  private liteTimingSnapError: boolean = false;
  private liteTimingViaAccept: boolean = false;
  private liteTimingProbeCount: number = 0;
  private liteTimingPollCount: number = 0;
  private liteTimingProbeLogKey: string = '';
  private liteTimingPollBlockLogged: boolean = false;
  private liteTimingPollErrorLogged: boolean = false;
  private liteTimingHandshakeDeadlineLogged: boolean = false;
  /**
   * R52-1：兼容影子订阅状态（默认全空/假；开关 false 时永不置真，也不发任何 compat 脚本）。
   *
   * R53-3（P0 空白页根因）：`compatSubscribed` 参与 `compatShadowCovering()` 的渲染判定
   * （`webOpacity()/webHitTest()/webAccessible()/build()` 的镜像挂载 `if`），**必须**是
   * 被 ArkUI 追踪的 `@State`。否则首帧覆盖判定在 `if (!this.compatSubscribed || ...)`
   * 短路，`@Prop compatShadowMirror / compatShadowTree` 根本没被读取，挂载 `if` 元素不会
   * 订阅这两个 `@Prop`；之后订阅成功、mirror=true / 树 ready 时镜像分支永不重建
   * （日志 `covering=1` 但原生 Stack 从未上屏，C 又因别处状态刷新被 opacity(0) 摘掉 → 空白）。
   */
  @State private compatSubscribed: boolean = false;
  private compatSubscribeSurfaceId: string = '';
  private compatSubscribeGeneration: number = 0;
  private compatSubscribeToken: number = 0;
  private compatEditTicket: number | undefined = 0;
  private compatEditReceipts: Map<number, CompatEditPending> | undefined =
    new Map<number, CompatEditPending>();
  private compatMirrorActionCount: number = 0;
  private compatInboundRejects: number = 0;
  /** R55-6：覆盖期停表状态（compatShadowCovering()=true 期间停 C 快照轮询，镜像刷新由 compat tree/patch 驱动）。 */
  private compatCoverPaused: boolean = false;
  /** R55-6：覆盖期 watchdog 单次校验定时器（-1 = 未武装）。 */
  private compatCoverWatchdogTimer: number = -1;
  /** R55-6：覆盖期单次有界补拍探针（宿主显式刷新 / 选择成功时单飞一拍；不是持续轮询）。 */
  private compatCoverProbeActive: boolean = false;
  private compatCoverProbePending: boolean = false;
  /** R53-1：有界诊断预算（单组件 ≤160 行；只输出枚举 / 计数 / 稳定 id，绝不含文案 / 用户数据 / 整树）。 */
  private compatDiagBudget: number = 160;
  private compatWaitKey: string = '';
  /** R53-3：镜像实际渲染行数诊断去重键（`enabled|status|rows|firstKind`）。 */
  private compatMirrorRenderKey: string = '';
  /** R54-1：动作链路专用有界预算（与通用 160 行预算分离，避免推送繁忙时动作诊断被饿死）。 */
  private compatActionDiagBudget: number = 96;

  aboutToAppear(): void {
    this.alive = true;
    if (this.focusBridge !== undefined && this.managerSlotMode() && !this.managerSlotProbe) {
      this.focusBridge.bind(this, (step: number): boolean => this.focusManagerSlotContribution(step));
    }
    this.inputOverlayBridge.bind((): string => this.captureInputOverlayFromProxy(),
      (snapshot: string, text: string): boolean => this.insertInputOverlayTextFromProxy(snapshot, text),
      (): string => this.captureInputRightActionFromProxy(),
      (snapshot: string, text: string, payloadJson?: string): boolean =>
        this.submitInputRightActionFromProxy(snapshot, text, payloadJson),
      (active: boolean): boolean => this.onInputRightPreedit(active));
    this.inputOverlayBridge.bindCompatPush((raw: string): void => this.compatPushFromProxy(raw));
    // R53-2：加载相位诊断（仅设置模式且宿主已下发影子 surfaceId 时生效；只含枚举 / 计数）。
    this.compatShadowLoadDiag?.('appear');
    // 挂载周期 = 一次交接额度；文档重启（模式 / 会话变化）不重置。
    this.attachmentRequestConsumed = false;
    this.sidebarActionConsumed = false;
    this.commandDraftConsumed = false;
    this.restart();
    // 首帧可能已带着父级算好的几何（挂载与几何在同一拍内完成）：restart 会先清空，这里补解析一次。
    this.nodeRects = parseDesktopNativeNodeGeometry(this.nodeGeometry, this.sessionId,
      desktopNativePluginSurfaceMode(this.mode));
    // 锚定清单此刻必为空：命中区只能是空的，等页面首拍回报后才放开。
    this.refreshNodeHitRects();
    // R265：挂载首帧可能已带非空请求 prop；restart 刚清空状态，这里补排队，等当前文档就绪后再派发。
    this.fileRowRequestChanged();
    this.fileRowInvokeChanged();
  }

  aboutToDisappear(): void {
    this.clearFileRowForDocumentChange?.(true);
    this.resetCommandMenuSearchLocal();
    this.cancelSurfaceHandshake();
    this.clearLiteSettingsDeadline();
    this.cancelMenuHoverOpen();
    // R59-1：销毁时撤销 cookie 预置硬超时并取消在途请求，避免迟到回调触碰已销毁组件。
    this.clearLiteAuthDeadline();
    this.abortLiteAuthRequest();
    this.liteAuthSerial++;
    this.liteAuthPending = false;
    if (this.userSlotMode()) { this.reportUserSlotSize(0, 0); }
    if (this.nodeLaneMode()) { this.setNodeHitRects([], true); }
    // 销毁前把已上报的原目标高度归零，宿主不留悬空的投影定位。
    this.resetRowProjectionHeight();
    this.withdrawMeasuredSlots();
    // R52-1：可选调用兼容离线 harness 桩对象（真实组件内恒存在；开关关闭时空操作）。
    this.releaseCompatShadow?.();
    this.resetCompatCoverState?.();
    this.compatEditReceipts?.clear();
    // R445：按实例解绑焦点桥（不误清后挂载的新 owner），并作废尚未执行的待交接焦点。
    if (this.focusBridge !== undefined) { this.focusBridge.unbind(this); }
    this.managerSlotPendingFocusStep = 0;
    this.managerSlotFocusSerial += 1;
    this.resetManagerSlotAddMenuKeyState();
    this.alive = false;
    this.controllerAttached = false;
    this.downloadDelegate = undefined;
    this.cancelInputOverlayRecovery(true);
    this.stop();
    this.pollIdleMode = false;
    this.pollStableRounds = 0;
    this.lastPollText = '';
    if (this.pluginReloadTimer !== -1) {
      clearTimeout(this.pluginReloadTimer);
      this.pluginReloadTimer = -1;
    }
    this.sectionHover = '';
    // 双世代同时作废：此刻可能还有一次 runJavaScript 在飞。
    this.documentEpoch++;
    this.revision++;
    // R260：卸载即撤销「原版页签菜单」委托并通知宿主按身份清空。
    this.syncDockTabMenuDelegate();
    this.revokeComposerProjection();
    this.busy = false;
  }

  // ───────────────────────────── R52-1：兼容影子承载（默认开启） ─────────────────────────────

  /**
   * 单一 `javaScriptProxy` 在非 overlay 模式下的方法清单：
   * 特征开关关闭（默认）时恒为空表（与 R51 完全一致）；开关开启且处于设置模式时只注入
   * `compatPush`，与 overlay 模式四项输入浮层方法互斥，不新增第二份代理。
   */
  private settingsCompatProxyMethods(): string[] {
    if (!DESKTOP_COMPAT_SHADOW_ENABLED) { return []; }
    if (this.mode !== DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS) { return []; }
    return DESKTOP_COMPAT_PUSH_METHODS;
  }

  // ───────────────────────────── R265 candidate：可信 Native file-row 协议传输 ─────────────────────────────

  /** 只有 conversation-node 且上游显式 opt-in 才打开 file-row 通道；settings / 其它模式恒 false。 */
  private fileRowHostEnabled(): boolean {
    return this.nativeFileRowHost === true &&
      desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_NODE;
  }

  /**
   * 单一既有 `javaScriptProxy` 的方法清单：
   *   · 输入浮层模式沿用既有四项，保持互斥；
   *   · file-row opt-in 时只加 `compatPush`（不新增第二份代理、不新增代理方法）；
   *   · 其余模式逐字退回既有 settingsCompatProxyMethods（settings 行为不变）。
   */
  private surfaceProxyMethods(): string[] {
    if (this.inputOverlayMode()) { return INPUT_OVERLAY_PROXY_METHODS; }
    if (this.fileRowHostEnabled()) { return DESKTOP_COMPAT_PUSH_METHODS; }
    return this.settingsCompatProxyMethods?.() ?? [];
  }

  /** 当前文档 / 源 / 会话 / opt-in 的总闸：页面 bridge 派发与 compatPush 回包共用。 */
  private fileRowDocumentGateOk(): boolean {
    if (!this.fileRowHostEnabled()) { return false; }
    if (!this.alive || !this.readyDoc || !this.controllerAttached) { return false; }
    if (this.sessionId.trim().length === 0) { return false; }
    if (this.origin.length === 0 || this.origin !== desktopNativePluginOrigin(this.launchUrl)) { return false; }
    try {
      if (!this.acceptDocument(this.controller.getUrl())) { return false; }
    } catch (_) {
      return false;
    }
    return true;
  }

  /**
   * 出站请求要求同一已校验文档 / 会话在当前代次完成 file-row ready latch；
   * 不依赖 conversation-node 正文 bodyReady（普通 Better Sidebar 插件不注册正文槽，
   * bodyReady 可为 false，独立 fileRowReady 才是该通道的就绪判据）。
   */
  private fileRowOutboundGateOk(): boolean {
    if (!this.fileRowDocumentGateOk()) { return false; }
    if (this.fileRowReadyEpoch !== this.documentEpoch) { return false; }
    return this.current(this.revision, this.documentEpoch);
  }

  /** opt-in 开关变化：仅已挂载时按新配置重载当前文档（文档开始注入 / 代理方法清单同步收敛）。 */
  private nativeFileRowHostChanged(): void {
    if (!this.alive) { return; }
    this.clearFileRowForDocumentChange?.(true);
    this.restart();
  }

  /** 宿主更新 fileRowRequest prop：暂存并在当前文档就绪时一次性派发；空串撤销待派发值。 */
  private fileRowRequestChanged(): void {
    if (!this.alive) { return; }
    const value: string = typeof this.fileRowRequest === 'string' ? this.fileRowRequest : '';
    if (!this.fileRowHostEnabled() || value.length === 0) {
      this.fileRowPendingRequest = '';
      return;
    }
    if (this.fileRowPendingRequest === value) { return; }
    this.fileRowPendingRequest = value;
    this.flushFileRowPending();
  }

  /** 宿主更新 fileRowInvoke prop：与 fileRowRequest 同口径，独立一次性消费。 */
  private fileRowInvokeChanged(): void {
    if (!this.alive) { return; }
    const value: string = typeof this.fileRowInvoke === 'string' ? this.fileRowInvoke : '';
    if (!this.fileRowHostEnabled() || value.length === 0) {
      this.fileRowPendingInvoke = '';
      return;
    }
    if (this.fileRowPendingInvoke === value) { return; }
    this.fileRowPendingInvoke = value;
    this.flushFileRowPending();
  }

  /** 只在既有快照就绪拍 / 请求 prop 变化时消费待派发请求；不新增任何轮询。 */
  private flushFileRowPending(): void {
    if (!this.alive) { return; }
    if (!this.fileRowHostEnabled()) {
      this.fileRowPendingRequest = '';
      this.fileRowPendingInvoke = '';
      return;
    }
    if (!this.fileRowOutboundGateOk()) { return; }
    if (this.fileRowPendingRequest.length > 0) {
      const raw: string = this.fileRowPendingRequest;
      this.fileRowPendingRequest = '';
      this.dispatchFileRowRequest(raw);
    }
    if (this.fileRowPendingInvoke.length > 0) {
      const raw: string = this.fileRowPendingInvoke;
      this.fileRowPendingInvoke = '';
      this.dispatchFileRowInvoke(raw);
    }
  }

  private dispatchFileRowRequest(raw: string): void {
    if (!this.fileRowOutboundGateOk()) { return; }
    if (raw.length === 0 || raw.length > DESKTOP_FILE_ROW_MAX_REQUEST_BYTES) { return; }
    const check: DesktopFileRowRequestCheck = desktopFileRowRequestCheck(raw, this.sessionId);
    if (!check.ok || check.raw.length === 0) { return; }
    if (check.kind === 'lease') {
      // 新 lease 立即作废旧 invoke 跟踪与 Modal，拒绝上一调用的迟到事件。
      this.resetFileRowInvocationState?.(true);
      this.fileRowLeaseId = check.leaseId;
    } else if (this.fileRowLeaseId.length === 0 || this.fileRowLeaseId === check.leaseId) {
      // 取消仅清理匹配当前 lease 的跟踪与 Modal，避免迟到 cancel 抢占新 lease。
      this.resetFileRowInvocationState?.(true);
    }
    this.runFileRowBridgeScript('fileRowRequest', check.raw);
  }

  private dispatchFileRowInvoke(raw: string): void {
    if (!this.fileRowOutboundGateOk()) { return; }
    if (raw.length === 0 || raw.length > DESKTOP_FILE_ROW_MAX_REQUEST_BYTES) { return; }
    const check: DesktopFileRowInvokeCheck = desktopFileRowInvokeCheck(raw);
    if (!check.ok || check.raw.length === 0) { return; }
    // 只允许对当前已校验 lease 发起 invoke，并在发往 JS 前记录本次已核验 lease / request。
    if (this.fileRowLeaseId.length === 0 || check.leaseId !== this.fileRowLeaseId) { return; }
    this.fileRowInvokeLeaseId = check.leaseId;
    this.fileRowInvokeRequestId = check.requestId;
    this.fileRowInvokeEpoch = this.documentEpoch;
    this.fileRowOverlayEventSeen = false;
    this.runFileRowBridgeScript('fileRowInvoke', check.raw);
  }

  /**
   * 经既有 WebView / 既有页面 bridge 派发一条请求：
   * 顶层帧 + 同源 + 页面模式 + opt-in 全局 + api.mode / api.sessionId 逐字一致 + 方法存在，
   * 全部满足才调用；payload 只传白名单重建后的规范 JSON 字符串。
   */
  private runFileRowBridgeScript(method: string, payloadJson: string): void {
    if (!this.fileRowOutboundGateOk()) { return; }
    const methodName: string = method === 'fileRowInvoke' ? 'fileRowInvoke' : 'fileRowRequest';
    const run: number = this.revision;
    const epoch: number = this.documentEpoch;
    const origin: string = JSON.stringify(this.origin);
    const mode: string = JSON.stringify(DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_NODE);
    const session: string = JSON.stringify(this.sessionId);
    const payload: string = JSON.stringify(payloadJson);
    const script: string = `(function(){try{if(window!==window.top)return '0';` +
      `if(location.origin!==${origin})return '0';` +
      `if(globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__!==${mode})return '0';` +
      `if(globalThis.__DSHM_NATIVE_FILE_ROW_HOST__!==true)return '0';` +
      `var api=globalThis.__DSHM_NATIVE_PLUGIN_SURFACE__;` +
      `if(!api||api.mode!==${mode}||typeof api.sessionId!=='string'||api.sessionId!==${session})return '0';` +
      `if(typeof api.${methodName}!=='function')return '0';` +
      `api.${methodName}(${payload});return '1';}catch(e){return '0';}})()`;
    try {
      this.controller.runJavaScript(script).then((_result: string): void => {
        // 只认同一文档世代；迟到回执不影响新文档 / 新会话。
        if (!this.current(run, epoch)) { return; }
      }).catch((): void => {});
    } catch (_) {
      // 页面已卸载 / 控制器不可用：静默丢弃，等宿主按生命周期重新下发。
    }
  }

  /**
   * file-row 握手：有效 push ready 或当前已校验快照 fileRowReady 任一到达即向父层报一次
   * 可验证规范 ready；以 documentEpoch 去重，同代重复到包不再上报，换页 / 重启自动重新武装。
   */
  private reportFileRowReadyOnce(rawReady: string): void {
    if (!this.fileRowDocumentGateOk()) { return; }
    if (this.fileRowReadyEpoch === this.documentEpoch) { return; }
    const session: string = this.sessionId;
    const ready: DesktopFileRowEnvelopeCheck = rawReady.length > 0 ?
      desktopFileRowEnvelopeCheck(rawReady, session) : desktopFileRowReadyEnvelope(session);
    if (!ready.ok || ready.event !== 'ready' || ready.raw.length === 0) { return; }
    if (!this.fileRowDocumentGateOk()) { return; }
    this.fileRowReadyEpoch = this.documentEpoch;
    try {
      this.onFileRowEvent(ready.raw);
    } catch (_) {
      // 宿主回调异常不反向影响快照消费 / 既有业务桥。
    }
    // ready latch 后立即消费暂存请求；不依赖正文快照 ready / bodyReady，也不新增轮询。
    this.flushFileRowPending?.();
  }

  /** 内置 conversation-node 快照（同文档 / 精确会话 / opt-in）里的 fileRowReady 握手入口。 */
  private reportFileRowReadyFromSnapshot(fileRowReady: boolean): void {
    if (fileRowReady !== true) { return; }
    if (!this.fileRowDocumentGateOk()) { return; }
    this.reportFileRowReadyOnce('');
  }

  /**
   * 页面经同一既有代理 `compatPush` 进入：本模式只接 file-row 信封。
   * 先过 mode / opt-in / alive / 文档 / 源 / 会话闸门，再做 payload / rows 校验；
   * 同模式下的 settings 信封因 kind 不匹配被 pure validator 拒绝，绝不转给 settings 协调器。
   */
  private fileRowCompatPushFromProxy(raw: string): void {
    if (!this.fileRowDocumentGateOk()) { return; }
    if (typeof raw !== 'string' || raw.length === 0 || raw.length > DESKTOP_FILE_ROW_MAX_PAYLOAD_BYTES) { return; }
    const check: DesktopFileRowEnvelopeCheck = desktopFileRowEnvelopeCheck(raw, this.sessionId);
    if (!check.ok || check.raw.length === 0) { return; }
    if (!this.fileRowDocumentGateOk()) { return; }
    if (check.event === 'overlay') {
      this.acceptFileRowOverlayEvent(check);
      return;
    }
    if (check.event === 'ready') {
      this.reportFileRowReadyOnce(check.raw);
      return;
    }
    try {
      this.onFileRowEvent(check.raw);
    } catch (_) {
      // 宿主回调异常不反向影响页面桥 / 既有业务桥。
    }
  }

  /**
   * 只接纳当前已校验 lease 的当前 invoke 同一 request 的 overlay push；
   * 不同 lease / request、取消或新调用后的迟到事件全部拒绝（stale / 异步抢占）。
   */
  private acceptFileRowOverlayEvent(check: DesktopFileRowEnvelopeCheck): void {
    if (!this.fileRowDocumentGateOk()) { return; }
    if (this.fileRowInvokeEpoch !== this.documentEpoch) { return; }
    if (check.leaseId.length === 0 || check.requestId.length === 0) { return; }
    if (this.fileRowLeaseId.length === 0 || check.leaseId !== this.fileRowLeaseId) { return; }
    if (check.leaseId !== this.fileRowInvokeLeaseId || check.requestId !== this.fileRowInvokeRequestId) { return; }
    this.fileRowOverlayEventSeen = true;
    this.reportFileRowModalState(check.overlayVisible, check.overlayInteractive, check.overlayCloseRequested);
  }

  /**
   * 旧 snapshot 只作当前已核验 invoke 的 fallback：必须同已校验文档 / 会话 / opt-in，
   * 且尚未收到该 invoke 的权威 overlay push；避免过期 false/true 覆盖新事件。
   */
  private fileRowSnapshotModalFallbackOk(): boolean {
    if (!this.fileRowDocumentGateOk()) { return false; }
    if (this.fileRowInvokeEpoch !== this.documentEpoch) { return false; }
    if (this.fileRowOverlayEventSeen) { return false; }
    if (this.fileRowLeaseId.length === 0 || this.fileRowInvokeLeaseId.length === 0 ||
      this.fileRowInvokeRequestId.length === 0) { return false; }
    return this.fileRowLeaseId === this.fileRowInvokeLeaseId;
  }

  /**
   * R265：只有仍绑定同一已校验文档 / 会话 / opt-in、当前 invoke 代次与当前 lease 的
   * verified Modal 状态才允许驱动 ArkWeb 可见性；取消 / 新 lease / 换页 / 卸载立即失效。
   */
  private fileRowModalTrusted(): boolean {
    if (this.fileRowDocumentGateOk() !== true) { return false; }
    if (this.fileRowInvokeEpoch !== this.documentEpoch) { return false; }
    if (this.fileRowLeaseId.length === 0 || this.fileRowLeaseId !== this.fileRowInvokeLeaseId) { return false; }
    return this.fileRowInvokeRequestId.length > 0;
  }

  /** 文件行动作 opt-in 的 Web 可见性：仅可信 verified Modal 可见；纯 toast 可见仍不接管命中。 */
  private fileRowWebModalVisible(): boolean {
    return this.fileRowModalVisible === true && this.fileRowModalTrusted();
  }

  /** 文件行动作 opt-in 的 Web 交互态：必须 visible && interactive && 非隐藏探针面。 */
  private fileRowWebModalInteractive(): boolean {
    return this.fileRowWebModalVisible() && this.fileRowModalInteractive === true && !this.hiddenProbeSurface;
  }

  /**
   * 上报原版 Modal 可见 / 可交互状态与一次性的 overlayCloseRequested 关闭事件
   * （只在变化或上升沿时回调；本候选不创建任何 UI）。
   * `closeRequested=true` 只在按次事件回调出现；普通状态变更的 closeRequested 恒 false，
   * 且 closeRequestSerial 仅在上升沿递增，供 UI 与普通 false 区分。
   */
  private reportFileRowModalState(visible: boolean, interactive: boolean, closeRequested: boolean): void {
    if (!this.fileRowHostEnabled()) { return; }
    const nextVisible: boolean = visible === true;
    const nextInteractive: boolean = nextVisible && interactive === true;
    const rawClose: boolean = closeRequested === true;
    const closeEdge: boolean = rawClose && !this.fileRowModalCloseRaw;
    this.fileRowModalCloseRaw = rawClose;
    const stateChanged: boolean = nextVisible !== this.fileRowModalVisible ||
      nextInteractive !== this.fileRowModalInteractive;
    if (!stateChanged && !closeEdge) { return; }
    this.fileRowModalVisible = nextVisible;
    this.fileRowModalInteractive = nextInteractive;
    if (closeEdge) { this.fileRowModalCloseSerial += 1; }
    const state: DesktopFileRowModalState = {
      visible: nextVisible,
      interactive: nextInteractive,
      closeRequested: closeEdge,
      closeRequestSerial: this.fileRowModalCloseSerial
    };
    try {
      this.onFileRowModalState(state);
    } catch (_) {
      // 宿主回调异常不影响快照消费 / 既有业务桥。
    }
  }

  /** 清空当前已校验 lease / invoke 跟踪与 Modal（取消、新 lease、换页、卸载、opt-out、会话不符）。 */
  private resetFileRowInvocationState(reportModal: boolean): void {
    this.fileRowLeaseId = '';
    this.fileRowInvokeLeaseId = '';
    this.fileRowInvokeRequestId = '';
    this.fileRowInvokeEpoch = -1;
    this.fileRowOverlayEventSeen = false;
    this.fileRowModalCloseRaw = false;
    const wasVisible: boolean = this.fileRowModalVisible;
    const wasInteractive: boolean = this.fileRowModalInteractive;
    this.fileRowModalVisible = false;
    this.fileRowModalInteractive = false;
    if (reportModal && (wasVisible || wasInteractive)) {
      const state: DesktopFileRowModalState = {
        visible: false,
        interactive: false,
        closeRequested: false,
        closeRequestSerial: this.fileRowModalCloseSerial
      };
      try {
        this.onFileRowModalState(state);
      } catch (_) {
        // 卸载期宿主已撤销回调时静默。
      }
    }
  }

  /** 文档重启 / 换页 / 卸载 / opt-out：清空待派发请求、lease/invoke 跟踪并归零原版 Modal 上报。 */
  private clearFileRowForDocumentChange(reportModal: boolean): void {
    this.fileRowPendingRequest = '';
    this.fileRowPendingInvoke = '';
    this.fileRowReadyEpoch = -1;
    this.resetFileRowInvocationState(reportModal);
  }

  private compatShadowChanged(): void {
    if (!DESKTOP_COMPAT_SHADOW_ENABLED) { return; }
    // R53-2（P0）：@Prop @Watch 在首次 updateStateVars 同步期可早于 aboutToAppear 触发（alive 仍为 false）。
    // 未挂载前 compat 路径必须与开关关闭时逐字等价：不写订阅状态、不打日志、不触碰控制器。
    if (!this.alive) { return; }
    this.syncCompatShadowSubscription();
    this.syncCompatCoverPolling?.('generation');
  }

  /** R53-1：有界诊断单行输出（tag DshCompatShadow；限长 220；预算耗尽即静默）。 */
  private compatShadowDiag(line: string): void {
    if (this.compatDiagBudget <= 0) { return; }
    this.compatDiagBudget -= 1;
    const raw: string = typeof line === 'string' ? line : '';
    let clipped: string = '';
    for (let i = 0; i < raw.length && clipped.length < 220; i++) {
      const code: number = raw.charCodeAt(i);
      clipped += code >= 32 && code < 127 ? raw.charAt(i) : '_';
    }
    hilog.info(0x0D5A, 'DshCompatShadow', '%{public}s', clipped);
  }

  /**
   * R53-2：加载相位有界诊断（仅特征开关开 + 设置模式 + 宿主已下发影子 surfaceId）。
   * 只输出阶段名 / 枚举 / 布尔 / 计数；不含 URL、路径、token、页面文案。
   */
  private compatShadowLoadDiag(line: string): void {
    if (!DESKTOP_COMPAT_SHADOW_ENABLED) { return; }
    if (this.mode !== DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS || this.compatShadowSurfaceId.length === 0) { return; }
    this.compatShadowDiag(`surface.load.${typeof line === 'string' ? line : ''}`);
  }

  /**
   * R54-1：动作链路专用有界诊断（独立预算 96 行 / 限长 220 / 仅 ASCII 可打印字符）。
   * 不与通用 `compatShadowDiag` 共享预算，保证即便页面上报密集也能看到点击是否到达与回执结果。
   */
  private compatActionDiag(line: string): void {
    if (!DESKTOP_COMPAT_SHADOW_ENABLED) { return; }
    if (this.compatActionDiagBudget <= 0) { return; }
    this.compatActionDiagBudget -= 1;
    const raw: string = typeof line === 'string' ? line : '';
    let clipped: string = '';
    for (let i = 0; i < raw.length && clipped.length < 220; i++) {
      const code: number = raw.charCodeAt(i);
      clipped += code >= 32 && code < 127 ? raw.charAt(i) : '_';
    }
    hilog.info(0x0D5A, 'DshCompatShadow', '%{public}s', clipped);
  }

  /** R54-1：镜像子组件动作出口诊断（只含阶段 / 动作类型枚举 / 短节点 id / seq / 原因枚举）。 */
  private compatMirrorActionDiag(stage: string, type: string, nodeId: string, seq: number, reason: string): void {
    if (!DESKTOP_COMPAT_SHADOW_ENABLED) { return; }
    const stageTag: string = this.compatDiagTag(stage);
    const typeTag: string = this.compatDiagTag(type);
    const nodeTag: string = nodeId.length > 0 ? this.compatDiagTag(nodeId) : '-';
    const reasonTag: string = reason.length > 0 ? this.compatDiagTag(reason) : '-';
    this.compatActionDiag(`mirror.action.${stageTag.length > 0 ? stageTag : 'unknown'}` +
      ` type=${typeTag.length > 0 ? typeTag : '-'} node=${nodeTag} seq=${seq}` +
      ` reason=${reasonTag.length > 0 ? reasonTag : '-'}`);
  }

  /** R53-1：诊断枚举净化（只留 [a-z0-9._:/-]，限长 48）。 */
  private compatDiagTag(raw: string): string {
    const input: string = typeof raw === 'string' ? raw : '';
    let out: string = '';
    for (let i = 0; i < input.length && out.length < 48; i++) {
      const ch: string = input.charAt(i);
      const code: number = input.charCodeAt(i);
      const alnum: boolean = (code >= 48 && code <= 57) || (code >= 97 && code <= 122) || (code >= 65 && code <= 90);
      const punct: boolean = ch === '.' || ch === '_' || ch === ':' || ch === '/' || ch === '-';
      out += alnum || punct ? ch : '_';
    }
    return out;
  }

  /**
   * R53-3：`CompatMirrorSurface` 实际挂载后的有界渲染诊断（由子组件 aboutToAppear / @Watch
   * 同步树后经 `onCompatMirrorRender` 回调、在真实挂载生命周期内上报）：证明镜像组件确实建立、
   * 以及它当前准备绘制的行数与首行类别；只含布尔 / 枚举 / 计数，绝不输出节点文案。
   */
  private compatMirrorRenderChanged(rows: number, firstKind: string, status: string, enabled: boolean): void {
    if (!DESKTOP_COMPAT_SHADOW_ENABLED) { return; }
    const rowCount: number = rows > 0 ? rows : 0;
    const kindTag: string = firstKind.length > 0 ? (this.compatDiagTag?.(firstKind) || firstKind.slice(0, 24)) : '-';
    const statusTag: string = this.compatDiagTag?.(status) || status.slice(0, 24);
    const key: string = `${enabled ? 1 : 0}|${statusTag}|${rowCount}|${kindTag}`;
    if (key === this.compatMirrorRenderKey) { return; }
    this.compatMirrorRenderKey = key;
    this.compatShadowDiag?.(`mirror.render enabled=${enabled ? 1 : 0} status=${statusTag}` +
      ` rows=${rowCount} first=${kindTag} covering=${this.compatShadowCovering() ? 1 : 0}`);
  }

  /** R55-6：兼容树 @Prop 每次 tree/patch 更新都收敛一次覆盖态（覆盖期停表 / 退出恢复）。 */
  private compatShadowTreeChanged(): void {
    if (!DESKTOP_COMPAT_SHADOW_ENABLED) { return; }
    if (!this.alive) { return; }
    this.syncCompatCoverPolling?.('tree');
  }

  /** R53-1：C 可见性切换（镜像接管 / 回退）单行诊断。 */
  private compatShadowMirrorChanged(): void {
    if (!DESKTOP_COMPAT_SHADOW_ENABLED) { return; }
    // R53-2：未挂载 / 清退后的 @Prop 同步不进入 compat 路径（与开关关闭时等价）。
    if (!this.alive) { return; }
    this.compatShadowDiag(`surface.cover mirror=${this.compatShadowMirror ? 1 : 0}` +
      ` covering=${this.compatShadowCovering() ? 1 : 0}` +
      ` sid=${this.compatDiagTag(this.compatShadowSurfaceId.length > 0 ? this.compatShadowSurfaceId : '-')}` +
      ` gen=${this.compatShadowGeneration} treeStatus=${this.compatShadowTree.status}`);
    this.syncCompatCoverPolling?.('mirror');
  }

  // ───────────────────────────── R55-6：覆盖期 C 快照轮询降载（停表 / 恢复 / watchdog） ─────────────────────────────

  /** R55-6：覆盖 / 暂停 / 恢复 / 探针 / watchdog 有界诊断（只含枚举与布尔，绝不含页面数据）。 */
  private compatCoverDiag(event: string, reason: string): void {
    if (!DESKTOP_COMPAT_SHADOW_ENABLED) { return; }
    const eventTag: string = this.compatDiagTag?.(event) || 'unknown';
    const reasonTag: string = reason.length > 0 ? (this.compatDiagTag?.(reason) || '-') : '-';
    this.compatShadowDiag?.(`cover.${eventTag} reason=${reasonTag}` +
      ` covering=${this.compatShadowCovering() ? 1 : 0}` +
      ` paused=${this.compatCoverPaused ? 1 : 0}` +
      ` polling=${this.timer >= 0 ? 1 : 0} idle=${this.pollIdleMode ? 1 : 0}`);
  }

  /**
   * R55-6：compat 镜像覆盖期停表 / 退出恢复的唯一收敛点（只由 compat / 宿主显式状态变化调用，绝不自行轮询）。
   *  - 覆盖（`compatShadowCovering()=true`）：停 C 快照轮询（清 interval 与即时补拍），武装一次性有界 watchdog；
   *    镜像刷新此后只由 hostcore compat tree/patch 推送驱动，C 保持温热文档供回退首拍。
   *  - 未覆盖（fallback / 关闭 / 退订 / 换分区 / reload / 暖池停放等）：清 watchdog 与探针；
   *    仅在仍可测量（非暖池停放 / 非隐藏停表）时立即恢复 R23-2 轮询并补拍一拍。
   */
  private syncCompatCoverPolling(reason: string): void {
    if (!DESKTOP_COMPAT_SHADOW_ENABLED) { return; }
    if (!this.alive) { return; }
    const covering: boolean = this.compatShadowCovering();
    if (covering) {
      if (this.compatCoverPaused) { return; }
      this.compatCoverPaused = true;
      this.compatCoverProbeActive = false;
      this.compatCoverProbePending = false;
      this.stop();
      this.compatCoverDiag?.('pause', reason);
      this.armCompatCoverWatchdog();
      return;
    }
    if (!this.compatCoverPaused) { return; }
    this.compatCoverPaused = false;
    this.clearCompatCoverWatchdog();
    this.compatCoverProbeActive = false;
    this.compatCoverProbePending = false;
    this.compatCoverDiag?.('resume', reason);
    if (!this.readyDoc || !this.controllerAttached) { return; }
    if (!this.canMeasureDocument()) { return; }
    this.pollIdleMode = false;
    this.pollStableRounds = 0;
    this.lastPollText = '';
    this.startPolling();
    this.poll().catch((): void => {});
  }

  /** R55-6：清空覆盖停表状态与 watchdog（组件销毁 / 退订 / 重载 / 失败 / 暖池停放入口调用）。 */
  private resetCompatCoverState(): void {
    this.clearCompatCoverWatchdog();
    this.compatCoverPaused = false;
    this.compatCoverProbeActive = false;
    this.compatCoverProbePending = false;
  }

  /** R55-6：覆盖期一次性有界 watchdog（单次 setTimeout，≥10s；不是持续轮询）。 */
  private armCompatCoverWatchdog(): void {
    this.clearCompatCoverWatchdog();
    if (!DESKTOP_COMPAT_SHADOW_ENABLED) { return; }
    const run: number = this.revision;
    const epoch: number = this.documentEpoch;
    this.compatCoverWatchdogTimer = setTimeout((): void => {
      this.compatCoverWatchdogTimer = -1;
      this.compatCoverWatchdogCheck(run, epoch).catch((): void => {});
    }, COMPAT_COVER_WATCHDOG_MS);
  }

  private clearCompatCoverWatchdog(): void {
    if (this.compatCoverWatchdogTimer !== undefined && this.compatCoverWatchdogTimer >= 0) {
      clearTimeout(this.compatCoverWatchdogTimer);
      this.compatCoverWatchdogTimer = -1;
    }
  }

  /**
   * R55-6：watchdog 到点只做一次轻量状态校验（`api.compatState()`，不读 DOM、不序列化树）：
   * 状态掉线 / 世代失配 / hostcore 已停或未 ready，或页面 rev 领先当前镜像树（漏推漂移）→ 整面回退 C；
   * 健康则结束本次校验（不重排、不新增持续轮询）。
   */
  private async compatCoverWatchdogCheck(run: number, epoch: number): Promise<void> {
    if (!this.alive || !this.current(run, epoch)) { return; }
    if (!this.compatShadowCovering()) { return; }
    if (!this.compatShadowReadyToSubscribe() || !this.controllerAttached || this.origin.length === 0) { return; }
    let raw: string = '';
    try {
      raw = await this.controller.runJavaScript(desktopCompatStateScript(this.origin));
    } catch (_) {
      if (this.alive && this.current(run, epoch) && this.compatShadowCovering()) {
        this.compatCoverDiag?.('watchdog', 'state-reject');
        this.compatSurfaceFallback('cover-watchdog-reject');
      }
      return;
    }
    if (!this.alive || !this.current(run, epoch) || !this.compatShadowCovering()) { return; }
    if (typeof raw !== 'string' || raw.length === 0 || raw.length > DESKTOP_COMPAT_MAX_SCRIPT_RESULT_CHARS) {
      this.compatCoverDiag?.('watchdog', 'state-empty');
      this.compatSurfaceFallback('cover-watchdog-empty');
      return;
    }
    const firstObj: Object | undefined = parseJson(raw);
    const parsed: Object | undefined = typeof firstObj === 'string' ? parseJson(firstObj as string) : firstObj;
    if (parsed === undefined || !isRecord(parsed)) {
      this.compatCoverDiag?.('watchdog', 'state-bad');
      this.compatSurfaceFallback('cover-watchdog-bad');
      return;
    }
    const enabled: boolean = getBoolean(parsed, 'enabled') === true;
    const statusRaw: string = getString(parsed, 'status') ?? '';
    const stateSurface: string = getString(parsed, 'surfaceId') ?? '';
    const stateGeneration: number = getNumber(parsed, 'generation') ?? 0;
    const stateRev: number = getNumber(parsed, 'rev') ?? -1;
    if (!enabled || statusRaw !== 'ready' || stateSurface !== this.compatShadowSurfaceId ||
      stateGeneration !== this.compatShadowGeneration) {
      this.compatCoverDiag?.('watchdog', 'state-lost');
      this.compatSurfaceFallback('cover-watchdog-state');
      return;
    }
    if (stateRev > this.compatShadowTree.seq) {
      this.compatCoverDiag?.('watchdog', 'stale-push');
      this.compatSurfaceFallback('cover-watchdog-stale');
      return;
    }
    this.compatCoverDiag?.('watchdog', 'ok');
  }

  /**
   * R55-6：覆盖期单次有界补拍（宿主显式刷新目录 / 域注册表 / 预检或选择成功时）：
   * 只读一拍 snapshotScript 同步主窗口可见状态，不重排 interval、不改变停表状态；忙时合并一次。
   */
  private pollCoveredOnce(reason: string): void {
    if (!this.alive || !this.readyDoc || !this.controllerAttached) { return; }
    if (this.compatShadowCovering?.() !== true) { return; }
    if (this.busy) {
      this.compatCoverProbePending = true;
      return;
    }
    this.compatCoverProbeActive = true;
    this.compatCoverDiag?.('probe', reason);
    this.poll().catch((): void => {});
  }

  /** 仅开关开启 + 设置模式 + 文档真正就绪 + 宿主下发了 surfaceId/世代时才订阅。 */
  private compatShadowReadyToSubscribe(): boolean {
    if (!DESKTOP_COMPAT_SHADOW_ENABLED) { return false; }
    if (this.mode !== DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS) { return false; }
    if (!this.alive || !this.readyDoc || !this.controllerAttached) { return false; }
    if (this.surfaceState !== STATE_READY) { return false; }
    if (this.origin.length === 0) { return false; }
    if (this.compatShadowSurfaceId.length === 0 || this.compatShadowGeneration <= 0) { return false; }
    return true;
  }

  /** 收敛兼容订阅：换分区 / 换世代 / 退场 / 未就绪 → 先退订；条件满足 → 单飞订阅。 */
  private syncCompatShadowSubscription(): void {
    if (!DESKTOP_COMPAT_SHADOW_ENABLED) { return; }
    // R53-2：未挂载前（@Watch 早于 aboutToAppear / 已清退）compat 订阅收敛完全 no-op。
    if (!this.alive) { return; }
    if (!this.compatShadowReadyToSubscribe()) {
      const waitKey: string = `${this.mode}|${this.alive ? 1 : 0}|${this.readyDoc ? 1 : 0}|` +
        `${this.controllerAttached ? 1 : 0}|${this.surfaceState}|${this.origin.length > 0 ? 1 : 0}|` +
        `${this.compatShadowSurfaceId}|${this.compatShadowGeneration}`;
      if (this.compatWaitKey !== waitKey) {
        this.compatWaitKey = waitKey;
        this.compatShadowDiag?.(`surface.subscribe.wait sid=${(this.compatDiagTag?.(this.compatShadowSurfaceId) || this.compatShadowSurfaceId.slice(0, 48))}` +
          ` gen=${this.compatShadowGeneration} mode=${(this.compatDiagTag?.(this.mode) || this.mode.slice(0, 24))}` +
          ` alive=${this.alive ? 1 : 0} readyDoc=${this.readyDoc ? 1 : 0} ctl=${this.controllerAttached ? 1 : 0}` +
          ` state=${this.surfaceState} originOk=${this.origin.length > 0 ? 1 : 0} flag=1`);
      }
      this.releaseCompatShadow();
      this.syncCompatCoverPolling?.('release');
      return;
    }
    const surfaceId: string = this.compatShadowSurfaceId;
    const generation: number = this.compatShadowGeneration;
    if (this.compatSubscribed && this.compatSubscribeSurfaceId === surfaceId &&
      this.compatSubscribeGeneration === generation) { return; }
    this.releaseCompatShadow();
    this.syncCompatCoverPolling?.('resubscribe');
    this.compatSubscribed = true;
    this.compatSubscribeSurfaceId = surfaceId;
    this.compatSubscribeGeneration = generation;
    this.compatSubscribeToken += 1;
    const token: number = this.compatSubscribeToken;
    const run: number = this.revision;
    const epoch: number = this.documentEpoch;
    const script: string = desktopCompatSubscribeScript(this.origin, surfaceId, generation);
    this.compatShadowDiag?.(`surface.subscribe.run sid=${(this.compatDiagTag?.(surfaceId) || surfaceId.slice(0, 48))}` +
      ` gen=${generation} scriptLen=${script.length}`);
    this.controller.runJavaScript(script).then((result: string): void => {
      if (token !== this.compatSubscribeToken || !this.current(run, epoch)) { return; }
      if (typeof result !== 'string' || result.length === 0 || result.length > DESKTOP_COMPAT_MAX_SCRIPT_RESULT_CHARS) {
        this.compatShadowDiag?.(`surface.subscribe.empty len=${typeof result === 'string' ? result.length : -1}`);
        this.compatSurfaceFallback('subscribe-empty');
        return;
      }
      // R53-1：ArkWeb runJavaScript 可能把 JSON 字符串再包一层引号（与 snapshot 解析同口径）：
      // 先解一层，若仍是字符串（字符串回执 / 二次编码 JSON）再解一层，标记串同样先归一。
      const first: Object | undefined = parseJson(result);
      const marker: string = typeof first === 'string' ? (first as string) : result;
      if (marker === 'no-api' || marker === 'origin' || marker === 'no-meta' || marker === 'error') {
        this.compatShadowDiag?.(`surface.subscribe.marker marker=${marker}`);
        this.compatSurfaceFallback(`subscribe-${marker}`);
        return;
      }
      const parsed: Object | undefined = typeof first === 'string' ? parseJson(first as string) : first;
      if (parsed === undefined || !isRecord(parsed)) {
        this.compatShadowDiag?.(`surface.subscribe.bad-meta shape=${typeof first === 'string' ? 'json-string' : 'not-record'}` +
          ` len=${result.length}`);
        this.compatSurfaceFallback('subscribe-bad-meta');
        return;
      }
      const status: string = getString(parsed, 'status') ?? '';
      const reasonRaw: string = getString(parsed, 'reason') ?? '';
      const reason: string = (this.compatDiagTag?.(reasonRaw) || reasonRaw.slice(0, 48));
      const rev: number = getNumber(parsed, 'rev') ?? 0;
      const seq: number = getNumber(parsed, 'seq') ?? 0;
      const nodeCount: number = getNumber(parsed, 'nodeCount') ?? 0;
      const pushCount: number = getNumber(parsed, 'pushCount') ?? 0;
      this.compatShadowDiag?.(`surface.subscribe.meta status=${(this.compatDiagTag?.(status) || status.slice(0, 24))}` +
        ` reason=${reason.length > 0 ? reason : '-'} enabled=${getBoolean(parsed, 'enabled') === true ? 1 : 0}` +
        ` pushAvailable=${getBoolean(parsed, 'pushAvailable') === true ? 1 : 0}` +
        ` rev=${rev} seq=${seq} treeCount=${nodeCount} pushCount=${pushCount} len=${result.length}`);
      if (status !== 'ready' && status !== 'loading') {
        this.compatSurfaceFallback(`subscribe:${status.length > 0 ? status : 'unknown'}` +
          (reason.length > 0 ? `:${reason}` : ''));
      }
    }).catch((): void => {
      if (token !== this.compatSubscribeToken || !this.current(run, epoch)) { return; }
      this.compatShadowDiag?.('surface.subscribe.rejected');
      this.compatSurfaceFallback('subscribe-rejected');
    });
  }

  /** 退订 + 断开页面侧观察器（停表规则由 hostcore compatUnsubscribe 实现；此处只发一次脚本）。 */
  private releaseCompatShadow(): void {
    if (!DESKTOP_COMPAT_SHADOW_ENABLED) { return; }
    this.compatSubscribeToken += 1;
    this.compatEditReceipts?.clear();
    if (!this.compatSubscribed) { return; }
    this.compatShadowDiag?.(`surface.unsubscribe sid=${(this.compatDiagTag?.(this.compatSubscribeSurfaceId) || '-')}` +
      ` gen=${this.compatSubscribeGeneration}`);
    this.compatSubscribed = false;
    this.compatSubscribeSurfaceId = '';
    this.compatSubscribeGeneration = 0;
    this.clearCompatCoverWatchdog?.();
    if (!this.alive || !this.readyDoc || !this.controllerAttached || this.origin.length === 0) { return; }
    try {
      const script: string = desktopCompatUnsubscribeScript(this.origin);
      this.controller.runJavaScript(script).then((): void => {}).catch((): void => {});
    } catch (_) {
      // 退订失败不阻塞关闭 / 重启 / 换分区路径。
    }
  }

  /** 页面经单一代理 `compatPush` 进入：限长 + 信封浅校验后只转发宿主协调器。 */
  private compatPushFromProxy(raw: string): void {
    // R265：file-row opt-in（仅 conversation-node）独占本模式；settings 消息在此分支被拒绝。
    if (this.fileRowHostEnabled()) {
      this.fileRowCompatPushFromProxy(raw);
      return;
    }
    if (!DESKTOP_COMPAT_SHADOW_ENABLED) { return; }
    if (!this.alive || !this.compatSubscribed || this.mode !== DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS) {
      this.compatShadowDiag?.(`surface.push.drop code=unsubscribed len=${typeof raw === 'string' ? raw.length : -1}`);
      return;
    }
    if (typeof raw !== 'string' || raw.length === 0 || raw.length > DESKTOP_COMPAT_MAX_PUSH_CHARS) {
      this.compatInboundRejects += 1;
      this.compatShadowDiag?.(`surface.push.reject code=push-limit len=${typeof raw === 'string' ? raw.length : -1}`);
      this.compatSurfaceFallback('push-limit');
      return;
    }
    const env: DesktopCompatEnvelope = desktopCompatEnvelopeCheck(raw);
    if (!env.ok) {
      this.compatInboundRejects += 1;
      this.compatShadowDiag?.(`surface.push.reject code=${(this.compatDiagTag?.(env.code) || env.code.slice(0, 32))} len=${raw.length}`);
      this.compatSurfaceFallback(`push-${env.code}`);
      return;
    }
    if (env.surfaceId !== this.compatSubscribeSurfaceId ||
      env.generation !== this.compatSubscribeGeneration) {
      // 旧世代 / 旧分区的迟到推送：丢弃，不改当前镜像。
      this.compatInboundRejects += 1;
      this.compatShadowDiag?.(`surface.push.drop code=stale-envelope type=${env.type} gen=${env.generation}` +
        `/${this.compatSubscribeGeneration} rev=${env.rev}`);
      return;
    }
    // R53-1：有界推送摘要（type/status/rev/seq/node 数/fallbackReason 限长；不输出任何节点文案 / 值 / 整树）。
    const body: Object | undefined = parseJson(raw);
    let status: string = '-';
    let why: string = '-';
    let nodeCount: number = 0;
    if (body !== undefined && isRecord(body)) {
      const statusRaw: string = getString(body, 'status') ?? '';
      status = statusRaw.length > 0 ? ((this.compatDiagTag?.(statusRaw) || statusRaw.slice(0, 24))) : '-';
      const whyRaw: string = getString(body, 'fallbackReason') ?? '';
      why = whyRaw.length > 0 ? ((this.compatDiagTag?.(whyRaw) || whyRaw.slice(0, 48))) : '-';
      const nodes: Object[] | undefined = getArray(body, 'nodes');
      const upserts: Object[] | undefined = getArray(body, 'upserts');
      if (nodes !== undefined) { nodeCount = nodes.length; }
      else if (upserts !== undefined) { nodeCount = upserts.length; }
    }
    this.compatShadowDiag?.(`surface.push type=${env.type} status=${status} rev=${env.rev} seq=${env.seq}` +
      ` nodes=${nodeCount} reason=${why} len=${raw.length}`);
    if (env.type === 'ack') {
      const ackAcceptedRaw: boolean | undefined = body !== undefined && isRecord(body) ?
        getBoolean(body, 'accepted') : undefined;
      const ackAccepted: boolean = ackAcceptedRaw === true;
      const ackErrorRaw: string = body !== undefined && isRecord(body) ? (getString(body, 'error') ?? '') : '';
      this.compatShadowDiag?.(`surface.push.ack accepted=${ackAccepted ? 1 : 0} seq=${env.seq} rev=${env.rev}` +
        ` err=${ackErrorRaw.length > 0 ? (this.compatDiagTag?.(ackErrorRaw) || '-') : '-'}`);
      if (body !== undefined && isRecord(body)) {
        const editTicket: number = getNumber(body, 'editTicket') ?? 0;
        if (Number.isSafeInteger(editTicket) && editTicket > 0) {
          // 仅真实布尔 accepted 可结算票据：明确 true，或明确 false 且 error 为 value-replaced；缺失/畸形 accepted 不结算也不拒绝。
          const settleAllowed: boolean = ackAcceptedRaw === true ||
            (ackAcceptedRaw === false && ackErrorRaw === 'value-replaced');
          if (settleAllowed) {
            this.compatEditSettlePush(editTicket, env.seq, env.surfaceId, env.generation,
              this.revision, this.documentEpoch, this.compatSubscribeToken,
              this.alive && this.compatSubscribed && this.current(this.revision, this.documentEpoch),
              ackAccepted);
          }
        }
      }
    }
    this.onCompatPush(raw);
  }

  private compatSurfaceFallback(reason: string): void {
    if (!DESKTOP_COMPAT_SHADOW_ENABLED) { return; }
    const why: string = typeof reason === 'string' ? reason.slice(0, 96) : '';
    let clipped: string = '';
    for (let i = 0; i < why.length && clipped.length < 96; i++) {
      const code: number = why.charCodeAt(i);
      clipped += code >= 32 && code < 127 ? why.charAt(i) : '_';
    }
    this.compatShadowDiag?.(`surface.fallback reason=${clipped.length > 0 ? clipped : '-'}`);
    this.onCompatShadowFallback(reason);
  }

  /** 为带 reject 的实际 edit 值分配单调 ticket 并提前登记；超限或字段不符返回 0。 */
  private compatEditRegister(action: CompatAction, reject: (() => void) | undefined,
    run: number, epoch: number, token: number, generation: number, surfaceId: string): number {
    if (reject === undefined || action.type !== 'edit' || action.value === undefined) { return 0; }
    if (!Number.isSafeInteger(action.seq) || action.seq < 0 ||
      !Number.isSafeInteger(run) || !Number.isSafeInteger(epoch) ||
      !Number.isSafeInteger(token) || token <= 0 ||
      !Number.isSafeInteger(generation) || generation <= 0 || surfaceId.length === 0) {
      return 0;
    }
    let pendingMap: Map<number, CompatEditPending> | undefined = this.compatEditReceipts;
    if (pendingMap === undefined) {
      pendingMap = new Map<number, CompatEditPending>();
      this.compatEditReceipts = pendingMap;
    }
    const receipts: Map<number, CompatEditPending> = pendingMap;
    const nodeId: string = action.nodeId;
    receipts.forEach((pending: CompatEditPending, key: number): void => {
      if (pending.run === run && pending.epoch === epoch && pending.token === token &&
        pending.generation === generation && pending.surfaceId === surfaceId && pending.nodeId === nodeId) {
        receipts.delete(key);
      }
    });
    if (receipts.size >= 32) { return 0; }
    let ticket: number = this.compatEditTicket === undefined ? 1 : this.compatEditTicket + 1;
    if (ticket <= 0 || ticket > 9007199254740991) { ticket = 1; }
    while (receipts.has(ticket)) {
      ticket += 1;
      if (ticket > 9007199254740991) { ticket = 1; }
    }
    this.compatEditTicket = ticket;
    const pending: CompatEditPending = {
      seq: action.seq,
      run: run,
      epoch: epoch,
      token: token,
      generation: generation,
      surfaceId: surfaceId,
      nodeId: nodeId,
      reject: reject
    };
    receipts.set(ticket, pending);
    return ticket;
  }

  /** 移除已结算 / 已失效的登记（不触发 reject）。 */
  private compatEditRemove(ticket: number): void {
    const pendingMap: Map<number, CompatEditPending> | undefined = this.compatEditReceipts;
    if (pendingMap === undefined || !Number.isSafeInteger(ticket) || ticket <= 0) { return; }
    pendingMap.delete(ticket);
  }

  /** 登记过的 reject 最多触发一次并移除登记（已由 push 结算时不再重复）。 */
  private compatEditReject(ticket: number): void {
    const pendingMap: Map<number, CompatEditPending> | undefined = this.compatEditReceipts;
    if (pendingMap === undefined || !Number.isSafeInteger(ticket) || ticket <= 0) { return; }
    const pending: CompatEditPending | undefined = pendingMap.get(ticket);
    if (pending === undefined) { return; }
    pendingMap.delete(ticket);
    pending.reject();
  }

  /** 仅按 ticket + seq + 文档 + 订阅 token + generation 匹配一次异步 ack；成功不动输入。 */
  private compatEditSettlePush(ticket: number, seq: number, surfaceId: string, generation: number,
    run: number, epoch: number, token: number, documentCurrent: boolean, accepted: boolean): void {
    const pendingMap: Map<number, CompatEditPending> | undefined = this.compatEditReceipts;
    if (pendingMap === undefined || !documentCurrent || !Number.isSafeInteger(ticket) || ticket <= 0) {
      return;
    }
    const pending: CompatEditPending | undefined = pendingMap.get(ticket);
    if (pending === undefined) { return; }
    if (pending.seq !== seq || pending.surfaceId !== surfaceId ||
      pending.generation !== generation || pending.run !== run || pending.epoch !== epoch ||
      pending.token !== token) {
      return;
    }
    pendingMap.delete(ticket);
    if (!accepted) { pending.reject(); }
  }

  /** 镜像动作 → 既有兼容桥（hostcore dispatchAction wire JSON）→ 同一 C 文档内执行。 */
  private compatMirrorAction(action: CompatAction, reject?: () => void): void {
    if (!DESKTOP_COMPAT_SHADOW_ENABLED) { return; }
    const typeTag0: string = this.compatDiagTag(action.type);
    const nodeTag0: string = action.nodeId.length > 0 ? this.compatDiagTag(action.nodeId) : '-';
    const typeTag: string = typeTag0.length > 0 ? typeTag0 : '-';
    const nodeTag: string = nodeTag0.length > 0 ? nodeTag0 : '-';
    const seqTag: number = Number.isInteger(action.seq) ? action.seq : 0;
    this.compatActionDiag(`surface.action.recv type=${typeTag} node=${nodeTag} seq=${seqTag}`);
    if (!this.compatSubscribed || !this.alive || !this.readyDoc || !this.controllerAttached) {
      const why: string = !this.compatSubscribed ? 'not-subscribed' :
        (!this.alive ? 'not-alive' : (!this.readyDoc ? 'doc-not-ready' : 'controller-detached'));
      reject?.();
      this.compatActionDiag(`surface.action.drop type=${typeTag} node=${nodeTag} seq=${seqTag} reason=${why}`);
      return;
    }
    if (this.origin.length === 0 || this.mode !== DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS) {
      reject?.();
      this.compatActionDiag(`surface.action.drop type=${typeTag} node=${nodeTag} seq=${seqTag} reason=origin-mode`);
      return;
    }
    if (action.surfaceId !== this.compatSubscribeSurfaceId ||
      action.surfaceId !== this.compatShadowSurfaceId || this.compatSubscribeGeneration !== this.compatShadowGeneration) {
      reject?.();
      this.compatActionDiag(`surface.action.drop type=${typeTag} node=${nodeTag} seq=${seqTag}` +
        ` reason=surface-mismatch sid=${this.compatDiagTag(action.surfaceId)}` +
        ` sub=${this.compatDiagTag(this.compatSubscribeSurfaceId)}`);
      return;
    }
    if (action.type === 'openOriginal') {
      this.compatActionDiag(`surface.action.fallback type=${typeTag} node=${nodeTag} seq=${seqTag} reason=open-original`);
      this.compatSurfaceFallback('open-original');
      return;
    }
    const wire: string = desktopCompatWireAction(action, this.compatShadowSurfaceId);
    if (wire.length === 0) {
      reject?.();
      this.compatActionDiag(`surface.action.drop type=${typeTag} node=${nodeTag} seq=${seqTag} reason=wire-empty`);
      this.compatSurfaceFallback('action-invalid');
      return;
    }
    this.compatMirrorActionCount += 1;
    const run: number = this.revision;
    const epoch: number = this.documentEpoch;
    // 同一个 WebView 内切换分区不一定更换文档。即使切回同名目标，旧订阅的回执也不能影响新表单。
    const actionToken: number = this.compatSubscribeToken;
    const generation: number = this.compatSubscribeGeneration;
    const surfaceId: string = action.surfaceId;
    const editTicket: number = this.compatEditRegister(action, reject, run, epoch, actionToken,
      generation, surfaceId);
    if (editTicket > 0 && reject !== undefined) {
      reject = (): void => { this.compatEditReject(editTicket); };
    }
    const actionCurrent = (): boolean => {
      const current: boolean = this.current(run, epoch) && this.compatSubscribed &&
        this.compatSubscribeToken === actionToken && this.compatSubscribeSurfaceId === surfaceId &&
        this.compatShadowSurfaceId === surfaceId && this.compatSubscribeGeneration === generation &&
        this.compatShadowGeneration === generation;
      if (!current) { this.compatEditRemove(editTicket); }
      return current;
    };
    const phaseTag: string = action.type === 'edit' ?
      (action.focus === true ? 'focus' : (action.blur === true ? 'blur' :
        (action.commit === false ? 'input' : 'commit'))) : '-';
    this.compatActionDiag(`surface.action.send type=${typeTag} node=${nodeTag} seq=${seqTag}` +
      ` phase=${phaseTag} wireLen=${wire.length}`);
    try {
      const script: string = desktopCompatActionScript(this.origin, wire, editTicket);
      this.controller.runJavaScript(script).then((result: string): void => {
        if (!actionCurrent()) {
          this.compatActionDiag(`surface.action.result type=${typeTag} node=${nodeTag} seq=${seqTag}` +
            ` accepted=0 reason=stale-doc`);
          return;
        }
        if (typeof result !== 'string' || result.length === 0 ||
          result.length > DESKTOP_COMPAT_MAX_SCRIPT_RESULT_CHARS) {
          this.compatActionDiag(`surface.action.result type=${typeTag} node=${nodeTag} seq=${seqTag}` +
            ` accepted=0 reason=empty len=${typeof result === 'string' ? result.length : -1}`);
          reject?.();
          this.compatSurfaceFallback('action-empty');
          return;
        }
        // R53-1：与订阅回执同口径——兼容 ArkWeb 再包一层引号的 JSON 字符串。
        const first: Object | undefined = parseJson(result);
        const marker: string = typeof first === 'string' ? (first as string) : result;
        const parsed: Object | undefined = typeof first === 'string' ? parseJson(first as string) : first;
        if (parsed === undefined || !isRecord(parsed)) {
          if (marker === 'origin' || marker === 'no-api' || marker === 'bad-return' || marker === 'error') {
            this.compatActionDiag(`surface.action.result type=${typeTag} node=${nodeTag} seq=${seqTag}` +
              ` accepted=0 reason=marker-${this.compatDiagTag(marker)}`);
            reject?.();
            this.compatSurfaceFallback(`action-${this.compatDiagTag(marker)}`);
            return;
          }
          this.compatActionDiag(`surface.action.result type=${typeTag} node=${nodeTag} seq=${seqTag}` +
            ` accepted=0 reason=bad-meta shape=${typeof first === 'string' ? 'json-string' : 'not-record'} len=${result.length}`);
          reject?.();
          this.compatSurfaceFallback('action-bad-meta');
          return;
        }
        const okRaw: boolean | undefined = getBoolean(parsed, 'ok');
        const acceptedRaw: boolean | undefined = getBoolean(parsed, 'accepted');
        const seqRaw: number | undefined = getNumber(parsed, 'seq');
        const seq: number = seqRaw ?? -1;
        if (okRaw === undefined || acceptedRaw === undefined || seqRaw === undefined ||
          okRaw !== acceptedRaw || seq < 0 ||
          !Number.isSafeInteger(seq) || !Number.isSafeInteger(seqTag) || seq !== seqTag) {
          this.compatActionDiag(`surface.action.result type=${typeTag} node=${nodeTag} seq=${seqTag}` +
            ` accepted=0 reason=bad-ack`);
          reject?.();
          this.compatSurfaceFallback('action-bad-ack');
          return;
        }
        const ok: boolean = okRaw === true;
        const accepted: boolean = acceptedRaw === true;
        const deferred: boolean = getBoolean(parsed, 'deferred') === true;
        const reason: string = getString(parsed, 'reason') ?? '';
        const reasonTag: string = reason.length > 0 ? (this.compatDiagTag(reason) || '-') : '-';
        this.compatActionDiag(`surface.action.result type=${typeTag} node=${nodeTag} seq=${seq}` +
          ` ok=${ok ? 1 : 0} accepted=${accepted ? 1 : 0} reason=${reasonTag} len=${result.length}`);
        if (!accepted || !ok || seq !== seqTag) { reject?.(); }
        if (!deferred) { this.compatEditRemove(editTicket); }
        if (!accepted) {
          // R54-1：hostcore 协议/环境类拒绝（节点失配、动作不支持、origin 变化等）→ 整面回退 C 可见；
          // 普通业务拒绝（disabled / stale-node 等）撤销对应提交的等待态。
          // 单选组件会先更新原生选中态；原版拒绝时交还权威页面，避免留下假选中。
          if (action.type === 'change' || reason === 'origin-changed' || reason === 'invalid-node' ||
            reason === 'invalid-action' ||
            reason === 'unsupported-action' || reason === 'unsupported-node' || reason === 'action-kind-mismatch') {
            this.compatActionDiag(`surface.action.fallback type=${typeTag} node=${nodeTag} seq=${seq}` +
              ` reason=${reasonTag}`);
            this.compatSurfaceFallback(`action-${reasonTag}`);
          }
        }
      }).catch((): void => {
        if (!actionCurrent()) { return; }
        this.compatActionDiag(`surface.action.result type=${typeTag} node=${nodeTag} seq=${seqTag}` +
          ` accepted=0 reason=transport`);
        reject?.();
        this.compatSurfaceFallback('action-rejected');
      });
    } catch (_) {
      if (!actionCurrent()) { return; }
      this.compatActionDiag(`surface.action.result type=${typeTag} node=${nodeTag} seq=${seqTag}` +
        ` accepted=0 reason=throw`);
      reject?.();
      this.compatSurfaceFallback('action-throw');
    }
  }

  /** 镜像是否真正接管画面：开关 + 设置模式 + 已订阅 + 宿主回传的当前世代 ready 树。 */
  private compatShadowCovering(): boolean {
    if (!DESKTOP_COMPAT_SHADOW_ENABLED) { return false; }
    if (this.mode !== DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS) { return false; }
    if (!this.compatSubscribed || !this.compatShadowMirror) { return false; }
    if (this.compatShadowSurfaceId.length === 0) { return false; }
    if (this.compatShadowTree.surfaceId !== this.compatShadowSurfaceId) { return false; }
    if (this.compatShadowTree.generation !== this.compatShadowGeneration) { return false; }
    if (this.compatShadowTree.status !== 'ready' || this.compatShadowTree.nodes.length === 0) { return false; }
    return true;
  }

  private launchChanged(): void {
    // R51-4：换设置宿主地址 = 新轮次，允许重新尝试 lite。
    this.liteSettingsExhausted = false;
    this.liteSettingsFallbackLogged = '';
    this.restart();
  }

  /** R51-4：lite 地址变化（开关 / 登录后地址到达）时允许重新尝试；空串自然不参与。 */
  private liteSettingsChanged(): void {
    this.liteSettingsExhausted = false;
    this.liteSettingsFallbackLogged = '';
  }

  private modeChanged(): void {
    this.restart();
  }

  /** 换槽位 = 换一页：不拿上一个槽位的内容继续显示。 */
  private sidebarSlotChanged(): void {
    this.restart();
  }

  private sessionChanged(): void {
    this.restart();
  }

  /**
   * 宿主收紧 / 放宽可用高度（仅行内投影）：
   * 1) 按最近一次已验证的实测自然高度立刻重算原生限幅并回传；
   * 2) 立刻用最新限幅补跑一次现有单飞测量脚本，刷新页面骨架的 max-height / 滚动并回填实测，
   *    不重载页面、不新增轮询；若已有脚本在飞则登记待补跑，结束后串行补一拍，避免并发冲突。
   */
  private rowProjectionMaxHeightChanged(): void {
    if (!this.rowProjectionMode()) { return; }
    if (this.rowProjectionMeasuredHeight > 0) {
      const next: number = this.rowProjectionClampedHeight(this.rowProjectionMeasuredHeight);
      if (this.rowProjectionHeight !== next) { this.rowProjectionHeight = next; }
      this.publishRowProjectionHeight(next > 0 ? this.sessionId : '', next);
      this.bodyReady = next > 0;
    }
    this.refreshRowProjectionLimit();
  }

  /** 立即刷新现有页面的行限幅与滚动：复用 poll 单飞通道，在飞时只记待补跑。 */
  private refreshRowProjectionLimit(): void {
    if (!this.alive || !this.readyDoc || !this.controllerAttached || !this.rowProjectionMode()) { return; }
    if (this.busy) {
      this.rowProjectionRefreshPending = true;
      return;
    }
    this.poll().catch((): void => {});
  }

  // An explicit sidebar request must be present before the panel catalog settles.
  // A selection already confirmed by the current document does not need a second navigation.
  private panelTargetChanged(): void {
    if (this.mode !== DESKTOP_NATIVE_PLUGIN_MODE_MAIN_PANEL) { return; }
    if (this.readyDoc && this.requestedPanelId && this.selected === this.requestedPanelId) { return; }
    this.restart();
  }

  private mainPanelAssignment(hostMode: string): string {
    if (hostMode !== DESKTOP_NATIVE_PLUGIN_MODE_MAIN_PANEL || this.cordisPlugin.trim().length > 0) { return ''; }
    const id = desktopSidebarPanelId(this.requestedPanelId);
    if (!id || id !== this.requestedPanelId) { return ''; }
    return `globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_PANEL_ID__ = ${JSON.stringify(id)};`;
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
    // 槽位面还在加载：当前文档可能是旧清单渲染的，登记待重载，就绪后立刻整轮重来一次。
    if (this.alive && this.managerSlotMode() && !this.readyDoc) {
      this.managerSlotReloadPending = true;
    }
    // 首次握手期间插件清单变化，旧文档的回执和后到的 pageEnd 都不能激活旧注册。
    if (this.alive && !this.readyDoc && this.controllerAttached &&
      (this.userSlotMode() || this.mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_BEFORE) &&
      this.surfaceState === STATE_LOADING) {
      this.restart();
      return;
    }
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

  /** 审批 / 计划评审的请求键变了（新请求 / 旧请求被替换）：整页重载，不复用旧绑定。 */
  private approvalBindingChanged(): void {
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

  private submitInputRightActionFromProxy(snapshot: string, text: string, payloadJson?: string): boolean {
    if (snapshot.length === 0 || snapshot !== this.inputOverlayRightCaptureToken || text.length > 4096 ||
      this.inputOverlayRightCaptureRevision !== this.revision || this.inputOverlayRightCaptureEpoch !== this.documentEpoch ||
      this.inputOverlayRightCaptureStateGeneration !== this.inputOverlayStateGeneration ||
      !this.proxyInputOverlayCallerAllowed()) {
      this.inputOverlayRightCaptureToken = '';
      return false;
    }
    if (!this.rightSubmitPayloadValid(payloadJson)) {
      this.inputOverlayRightCaptureToken = '';
      return false;
    }
    // 一次性：先作废再回调，回调失败也不会留下可重放的令牌。
    this.inputOverlayRightCaptureToken = '';
    return this.onInputRightSubmit(snapshot, text, payloadJson);
  }

  /**
   * 右槽整包载荷外形校验：空载荷（未传第三参）成立；JSON 必须是对象，附件/引用条数、字段
   * 类型与取值都在界内。畸形、超限或字段类型不符一律返回 false，绝不放宽到 `any` 读取。
   */
  private rightSubmitPayloadValid(payloadJson?: string): boolean {
    if (payloadJson === undefined || payloadJson.length === 0) { return true; }
    if (payloadJson.length > INPUT_RIGHT_PAYLOAD_MAX_CHARS) { return false; }
    const root: Object | undefined = parseJson(payloadJson);
    if (root === undefined) { return false; }
    const attachments: Object[] = getArray(root, 'attachments') ?? [];
    if (attachments.length > INPUT_RIGHT_PAYLOAD_MAX_ATTACHMENTS) { return false; }
    for (let i = 0; i < attachments.length; i++) {
      const item: Object | undefined = attachments[i];
      if (!isRecord(item)) { return false; }
      const receiptId: string | undefined = getString(item, 'receiptId');
      const name: string | undefined = getString(item, 'name');
      const bytes: number | undefined = getNumber(item, 'bytes');
      const mediaType: string | undefined = getString(item, 'mediaType');
      if (receiptId === undefined || receiptId.trim().length === 0 || receiptId.length > 4096 ||
        name === undefined || name.trim().length === 0 || name.length > 4096 ||
        bytes === undefined || !Number.isFinite(bytes) || bytes < 0 ||
        mediaType === undefined || mediaType.trim().length === 0 || mediaType.length > 256) {
        return false;
      }
    }
    const references: Object[] = getArray(root, 'references') ?? [];
    if (references.length > INPUT_RIGHT_PAYLOAD_MAX_REFERENCES) { return false; }
    for (let i = 0; i < references.length; i++) {
      const item: Object | undefined = references[i];
      if (!isRecord(item)) { return false; }
      const start: number | undefined = getNumber(item, 'start');
      const end: number | undefined = getNumber(item, 'end');
      const kind: string | undefined = getString(item, 'kind');
      const label: string | undefined = getString(item, 'label');
      if (start === undefined || end === undefined || !Number.isFinite(start) || !Number.isFinite(end) ||
        !Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start ||
        kind === undefined || kind.trim().length === 0 ||
        label === undefined || label.trim().length === 0 || label.length > 4096) {
        return false;
      }
    }
    return true;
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

  /** composer-seats 矩形注入串：仅该模式、JSON 是非空对象且长度有界时成立。 */
  private composerSeatsAssignment(hostMode: string): string {
    if (hostMode !== DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_SEATS) { return ''; }
    const raw: string = this.composerSeatRects;
    const trimmed: string = raw.trim();
    if (trimmed.length < 2 || trimmed.length > 8192 || !trimmed.startsWith('{') || !trimmed.endsWith('}')) {
      return '';
    }
    try {
      JSON.parse(trimmed);
    } catch (_) {
      return '';
    }
    return `globalThis.__DSHM_NATIVE_COMPOSER_SEAT_RECTS__ = ${trimmed};`;
  }

  /** 矩形表更新：只在该模式、文档就绪且同源时重写页面全局；快照轮询自然读到新矩形。 */
  private composerSeatRectsChanged(): void {
    if (!this.alive || this.mode !== DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_SEATS) {
      if (this.composerSeatHitRects.length === 0 && this.composerSeatHitRectsKey.length === 0 &&
        this.composerSeatHitRectsSession.length === 0 && this.composerSeatHitRectsReadyIds.length === 0) {
        return;
      }
      this.refreshComposerSeatHitRects();
      return;
    }
    this.refreshComposerSeatHitRects();
    if (!this.readyDoc) { return; }
    const raw: string = this.composerSeatRects;
    const oversized: boolean = raw.length > 8192;
    if (!oversized && raw.length > 0 && raw === this.composerSeatRectsInjected) { return; }
    const assignment: string = oversized ? '' : this.composerSeatsAssignment(this.mode);
    const clear: boolean = assignment.length === 0;
    const dedupKey: string = clear ? '{}' : raw;
    if (dedupKey === this.composerSeatRectsInjected) { return; }
    const payload: string = clear ? 'globalThis.__DSHM_NATIVE_COMPOSER_SEAT_RECTS__ = {};' : assignment;
    this.composerSeatRectsInjectionToken++;
    const token: number = this.composerSeatRectsInjectionToken;
    this.composerSeatRectsInjected = dedupKey;
    const run: number = this.revision;
    const epoch: number = this.documentEpoch;
    const script: string = `(function(){try{if(window!==window.top||window.location.origin!==${JSON.stringify(this.origin)})return false;`
      + `${payload}return true}catch(err){return false}})()`;
    const clearFailedSubmission = (): void => {
      if (!this.current(run, epoch) || token !== this.composerSeatRectsInjectionToken) { return; }
      if (this.composerSeatRectsInjected === dedupKey) { this.composerSeatRectsInjected = ''; }
    };
    try {
      this.controller.runJavaScript(script).then((result: string): void => {
        if (result !== 'true') { clearFailedSubmission(); }
      }).catch((_error: Error): void => {
        clearFailedSubmission();
      });
    } catch (_error) {
      clearFailedSubmission();
    }
  }

  /**
   * composer-seats 探测上提：只把变化后的布尔值交给父级；false 表示不必另起全页 WebView。
   */
  private publishComposerSeatProbe(contribution: boolean): void {
    const next: boolean = contribution === true;
    if (next === this.composerSeatProbeValue) { return; }
    this.composerSeatProbeValue = next;
    this.onComposerSeatProbe(next);
  }

  /**
   * hero-frame 探测上提：只把变化后的布尔值交给父级；false 表示不必另起
   * hero-frame 全页面。只在输入浮层模式下消费，避免其它形态误触发。
   */
  private publishHeroFrameProbe(contribution: boolean): void {
    if (!this.inputOverlayMode()) { return; }
    const next: boolean = contribution === true;
    if (next === this.heroFrameProbeValue) { return; }
    this.heroFrameProbeValue = next;
    this.onHeroFrameProbe(next);
  }

  /**
   * composer-seats 逐槽读数上提：只在精确会话且清单变化时回调一次；
   * 空会话 / 跨会话一律回报空清单，原生据此全部回退自己的控件。
   */
  private publishComposerSeats(snapshot: DesktopNativePluginSnapshot): void {
    if (desktopNativePluginSurfaceMode(this.mode) !== DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_SEATS) { return; }
    const exact: boolean = this.sessionId.trim().length > 0 && snapshot.sessionId === this.sessionId &&
      snapshot.ready;
    const seats: DesktopNativeSeatSnapshot[] = exact ? snapshot.composerSeats : [];
    let ids: string = '';
    for (const seat of seats) {
      if (seat.ready) { ids += (ids.length > 0 ? '\n' : '') + seat.id; }
    }
    this.composerSeatReadyIds = ids;
    if (ids !== this.composerSeatIds) {
      this.composerSeatIds = ids;
      this.onComposerSeats(exact ? this.sessionId : '', ids);
    }
    this.refreshComposerSeatHitRects();
  }

  /**
   * composer-seats 的实际命中区：只认白名单槽 + 当前精确会话 ready + 原生实测矩形。
   * 任一条件不成立都不进表；空表 ⇒ 透明且不接命中，绝不吞原生输入事件。
   */
  private refreshComposerSeatHitRects(): void {
    const bounded: boolean = this.composerSeatRects.length >= 2 && this.composerSeatRects.length <= 8192;
    const active: boolean = this.alive && desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_SEATS &&
      this.sessionId.trim().length > 0 && this.composerSeatReadyIds.length > 0 && bounded;
    if (!active) {
      this.composerSeatHitRectsKey = '';
      this.composerSeatHitRectsSession = '';
      this.composerSeatHitRectsReadyIds = '';
      if (this.composerSeatHitRects.length > 0) { this.composerSeatHitRects = []; }
      return;
    }
    if (this.composerSeatRects === this.composerSeatHitRectsKey &&
      this.sessionId === this.composerSeatHitRectsSession &&
      this.composerSeatReadyIds === this.composerSeatHitRectsReadyIds) {
      return;
    }
    const next: DesktopNativeOverlayRect[] = [];
    const root: Object | undefined = parseJson(this.composerSeatRects);
    const ready: string[] = this.composerSeatReadyIds.split('\n');
    if (root !== undefined) {
      for (const id of COMPOSER_SEAT_IDS) {
        if (!ready.some((entry: string): boolean => entry === id)) { continue; }
        const rect: Object | undefined = getRecord(root, id);
        if (rect === undefined) { continue; }
        const x: number = getNumber(rect, 'x') ?? Number.NaN;
        const y: number = getNumber(rect, 'y') ?? Number.NaN;
        const width: number = getNumber(rect, 'width') ?? 0;
        const height: number = getNumber(rect, 'height') ?? 0;
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(width) || !Number.isFinite(height) ||
          width <= 0 || height <= 0 || width > MAX_COMPOSER_SEAT_EDGE || height > MAX_COMPOSER_SEAT_EDGE ||
          Math.abs(x) > 16384 || Math.abs(y) > 16384) {
          continue;
        }
        next.push({ x: x, y: y, width: width, height: height });
      }
    }
    this.composerSeatHitRectsKey = this.composerSeatRects;
    this.composerSeatHitRectsSession = this.sessionId;
    this.composerSeatHitRectsReadyIds = this.composerSeatReadyIds;
    const same: boolean = next.length === this.composerSeatHitRects.length &&
      next.every((rect: DesktopNativeOverlayRect, index: number): boolean => {
        const old: DesktopNativeOverlayRect = this.composerSeatHitRects[index];
        return old.x === rect.x && old.y === rect.y && old.width === rect.width && old.height === rect.height;
      });
    if (!same) { this.composerSeatHitRects = next; }
  }

  /** composer dock 高度上报：只允许 input-overlay 快照读数；变化才回调。 */
  private publishComposerDockHeight(session: string, height: number): void {
    const valid: boolean = session.length > 0 && Number.isFinite(height) && height > 0;
    const nextSession: string = valid ? session : '';
    const nextHeight: number = valid ? Math.min(MAX_COMPOSER_DOCK_HEIGHT, height) : 0;
    if (nextSession === this.composerDockReportedSession && nextHeight === this.composerDockReportedHeight) {
      return;
    }
    this.composerDockReportedSession = nextSession;
    this.composerDockReportedHeight = nextHeight;
    this.onComposerDockHeight(nextSession, nextHeight);
  }

  /** 换会话 / 卸载 / 重载：无条件收回已上报的 dock 预留空间。 */
  private resetComposerDockHeight(): void {
    if (this.composerDockReportedSession.length === 0 && this.composerDockReportedHeight === 0) { return; }
    this.composerDockReportedSession = '';
    this.composerDockReportedHeight = 0;
    this.onComposerDockHeight('', 0);
  }

  /**
   * 统一撤销 composer 投影：只在该投影对应的模式里清空逐槽 ready / 命中 / 注入去重，
   * 并向宿主显式发布空结论；其它模式不触碰这些状态。
   * · composer-seats：清空 readyIds / hitRects / seatIds / 去重串并补发空 ready，
   *   宿主原生输入控件立刻恢复；去重串清空后页面重开首拍仍会重新下发几何。
   * · input-overlay：收回已上报的 dock 高度，并把第三方槽探测复位为 false。
   */
  private revokeComposerProjection(): void {
    this.inputOverlayAnchorLatestOps?.clear();
    this.inputOverlayAnchorPendingRetries?.clear();
    const seatsMode: boolean = desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_SEATS;
    if (seatsMode) {
      this.composerSeatRectsInjectionToken++;
      this.composerSeatRectsInjected = '';
      this.composerSeatIds = '';
      this.composerSeatReadyIds = '';
      this.composerSeatHitRectsKey = '';
      this.composerSeatHitRectsSession = '';
      this.composerSeatHitRectsReadyIds = '';
      this.composerSeatHitRects = [];
      this.onComposerSeats('', '');
    }
    const overlayMode: boolean = this.inputOverlayMode();
    if (overlayMode) {
      this.resetComposerDockHeight();
      this.publishComposerSeatProbe(false);
    }
  }

  private inputOverlayAnchorChanged(): void {
    this.pushInputOverlaySideAnchor(this.inputOverlayAnchor, 'setAnchor');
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
    this.sendInputOverlayAnchor(anchorJson, method, 0);
  }

  private sendInputOverlayAnchor(anchorJson: string, method: string, retriesUsed: number): void {
    if (method !== 'setAnchor' && method !== 'setInputRightAnchor' && method !== 'setInputLeftAnchor') { return; }
    this.inputOverlayAnchorPendingRetries.delete(method);
    const serial: number = ++this.inputOverlayAnchorOpSequence;
    this.inputOverlayAnchorLatestOps.set(method, serial);
    if (!this.alive || !this.readyDoc || !this.inputOverlayMode()) { return; }
    const session: string = this.sessionId;
    if (session.trim().length === 0) { return; }
    let documentUrl: string = '';
    try { documentUrl = this.controller.getUrl(); } catch (_) { return; }
    if (!this.acceptDocument(documentUrl)) { return; }
    const payload: string = this.inputOverlayAnchorPayload(anchorJson);
    if (payload === 'null' && method === 'setAnchor') { return; }
    const run: number = this.revision;
    const epoch: number = this.documentEpoch;
    const script: string = this.inputOverlayAnchorScript(documentUrl, method, payload);
    try {
      this.controller.runJavaScript(script).then((result: string): void => {
        if (result !== 'true') {
          this.noteInputOverlayAnchorFailure(method, serial, run, epoch, session, retriesUsed);
        }
      }).catch((): void => {
        this.noteInputOverlayAnchorFailure(method, serial, run, epoch, session, retriesUsed);
      });
    } catch (_) {
      this.noteInputOverlayAnchorFailure(method, serial, run, epoch, session, retriesUsed);
    }
  }

  private inputOverlayAnchorPayload(anchorJson: string): string {
    if (anchorJson.length > 0 && anchorJson.length <= 8192) {
      const rect: Object | undefined = parseJson(anchorJson);
      const x: number = getNumber(rect, 'x') ?? Number.NaN;
      const y: number = getNumber(rect, 'y') ?? Number.NaN;
      const width: number = getNumber(rect, 'width') ?? Number.NaN;
      const height: number = getNumber(rect, 'height') ?? Number.NaN;
      if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(width) && Number.isFinite(height) &&
        Math.abs(x) <= 16384 && Math.abs(y) <= 16384 &&
        width > 0 && width <= 16384 && height > 0 && height <= 16384) {
        const normalized: DesktopNativeOverlayRect = { x: x, y: y, width: width, height: height };
        return JSON.stringify(normalized);
      }
    }
    return 'null';
  }

  private inputOverlayAnchorOpSequence: number = 0;
  private inputOverlayAnchorLatestOps: Map<string, number> = new Map<string, number>();
  private inputOverlayAnchorPendingRetries: Map<string, number> = new Map<string, number>();

  private inputOverlayAnchorScript(documentUrl: string, method: string, payload: string): string {
    let call: string = '';
    if (method === 'setAnchor' || method === 'setInputRightAnchor' || method === 'setInputLeftAnchor') {
      const invoke: string = `api.${method}`;
      call = payload === 'null'
        ? `if(typeof ${invoke}!=="function")return false;${invoke}(null);return true;`
        : `return typeof ${invoke}==="function"&&${invoke}(${payload})===true;`;
    }
    return `(function(){try{if(window!==window.top||window.location.origin!==${JSON.stringify(this.origin)}||` +
      `window.location.href!==${JSON.stringify(documentUrl)})return false;` +
      `var api=globalThis.__DSHM_NATIVE_PLUGIN_SURFACE__;` +
      `if(!api||api.mode!=="input-overlay"||!(api.sessionId===${JSON.stringify(this.sessionId)}))return false;` +
      call + `}catch(err){return false}})()`;
  }

  private noteInputOverlayAnchorFailure(method: string, serial: number, run: number, epoch: number,
    session: string, retriesUsed: number): void {
    if (!this.current(run, epoch) || this.sessionId !== session ||
      this.inputOverlayAnchorLatestOps.get(method) !== serial) { return; }
    if (retriesUsed < 2) {
      this.inputOverlayAnchorPendingRetries.set(method, retriesUsed);
    }
  }

  private retryInputOverlayAnchors(): void {
    if (!this.alive || !this.readyDoc || !this.inputOverlayMode()) { return; }
    if (this.inputOverlayAnchorPendingRetries.size === 0) { return; }
    const methods: string[] = ['setAnchor', 'setInputRightAnchor', 'setInputLeftAnchor'];
    for (let i = 0; i < methods.length; i++) {
      const method: string = methods[i];
      const pending: number | undefined = this.inputOverlayAnchorPendingRetries.get(method);
      if (pending === undefined) { continue; }
      if (pending >= 2) {
        this.inputOverlayAnchorPendingRetries.delete(method);
        continue;
      }
      let currentAnchor: string = this.inputOverlayLeftAnchor;
      if (method === 'setAnchor') {
        currentAnchor = this.inputOverlayAnchor;
      } else if (method === 'setInputRightAnchor') {
        currentAnchor = this.inputOverlayRightAnchor;
      }
      this.sendInputOverlayAnchor(currentAnchor, method, pending + 1);
    }
  }

  /** 新文档落地后强制推一次几何：去重标记属于上一份文档，必须重置。 */
  private pushNodeGeometryOnDocument(): void {
    if (!this.nodeLaneMode()) { return; }
    this.nodeRects = parseDesktopNativeNodeGeometry(this.nodeGeometry, this.sessionId,
      desktopNativePluginSurfaceMode(this.mode));
    this.nodeGeometryPushed = '';
    this.nodeGeometryInFlight = '';
    this.nodeGeometryQueued = false;
    this.pushNodeGeometry();
  }

  /** 右槽预留区（`conversation.input.right`）。 */
  private inputOverlayRightAnchorChanged(): void {
    this.pushInputOverlaySideAnchor(this.inputOverlayRightAnchor, 'setInputRightAnchor');
  }

  /**
   * 原位几何变化：先按**会话 + 形态双匹配**解析，再更新命中矩形并推给页面。
   *
   * 空串不是"坏载荷"：宿主在没有可定位节点（滚出屏 / 未注册 / 会话切换）时推空，
   * 页面据此收回所有 seat，`responseRegion` 也归零 —— 空态不占位、不挡正文。
   */
  /**
   * 重算命中区：只保留"宿主当前矩形"与"页面本拍锚定"逐条重合的部分。
   *
   * 三道闸门缺一不可：① 锚定归属会话逐字等于注入会话；② 锚定版本等于宿主最后推出去的版本；
   * ③ 单条的 key 相同且四个坐标（≤0.5vp 舍入误差）一致。任何一条不满足都不放行 —— 因而
   * 未注册 / 空载荷 / 过期载荷 / 滚动后的旧坐标都不会形成任何命中矩形。
   */
  private refreshNodeHitRects(): void {
    if (!this.nodeHitSessionExact() || this.nodeAnchorVersion.length === 0 ||
      this.nodeAnchorVersion !== this.nodeGeometryPushedVersion) {
      this.setNodeHitRects([], this.nodeAnchorVersion.length === 0 || !this.nodeHitSessionExact());
      return;
    }
    if (!this.bodyReady || this.nodeGeometry.length === 0 || this.nodeGeometry !== this.nodeGeometryPushed) {
      this.setNodeHitRects([], true);
      return;
    }
    const hits: DesktopNativeNodeSeatRect[] = [];
    const heights: number[] = [];
    for (let i = 0; i < this.nodeRects.length && hits.length < 32; i++) {
      const rect: DesktopNativeNodeSeatRect = this.nodeRects[i];
      for (let j = 0; j < this.nodeAnchors.length; j++) {
        const anchor: DesktopNativeNodeAnchor = this.nodeAnchors[j];
        if (anchor.key !== rect.key) { continue; }
        if (rect.key.startsWith('13:input-message') && (rect.measureOnly !== false ||
          anchor.turn !== rect.turn || anchor.seq !== rect.seq)) { continue; }
        if (Math.abs(anchor.x - rect.x) > 0.5 || Math.abs(anchor.y - rect.y) > 0.5 ||
          Math.abs(anchor.width - rect.width) > 0.5 || Math.abs(anchor.height - rect.height) > 0.5) { continue; }
        hits.push(rect);
        const natural: number = anchor.contentHeight ?? 0;
        heights.push(Number.isFinite(natural) && natural > 0 ? Math.min(720, Math.ceil(natural)) : 0);
        break;
      }
    }
    this.setNodeHitRects(hits, true, heights);
  }

  /** 命中与原生让位使用同一份实测结果。等待下一版几何时只恢复原生，不反复折叠行高。 */
  private setNodeHitRects(hits: DesktopNativeNodeSeatRect[], settled: boolean, heights: number[] = []): void {
    let same: boolean = hits.length === this.nodeHitRects.length;
    for (let i = 0; same && i < hits.length; i++) {
      const old: DesktopNativeNodeSeatRect = this.nodeHitRects[i];
      const next: DesktopNativeNodeSeatRect = hits[i];
      same = next.key === old.key && next.x === old.x && next.y === old.y &&
        next.width === old.width && next.height === old.height &&
        (next.clipTop ?? 0) === (old.clipTop ?? 0) &&
        (next.clipBottom ?? 0) === (old.clipBottom ?? 0);
    }
    // 相同命中也要确认父层仍已让位。布局更新或被拒的旧回执可能只清掉了父层。
    if (same && (!settled || !this.nodeProjectionPending) &&
      heights.every((height: number, i: number): boolean => height === this.nodeProjectionHeights[i]) &&
      (hits.length === 0 || this.isNodeProjectionCurrent(this.sessionId, this.nodeGeometry, hits))) { return; }
    const keys: string[] = hits.map((rect: DesktopNativeNodeSeatRect): string => rect.key);
    this.onNodeProjection(this.sessionId, keys, this.nodeGeometry, heights, settled);
    if (hits.length > 0 && !this.isNodeProjectionCurrent(this.sessionId, this.nodeGeometry, hits)) {
      // 宿主已切换几何或回收了节点。不能单方面展示 Web 并让它接收点击。
      this.onNodeProjection(this.sessionId, [], this.nodeGeometry, [], false);
      if (this.nodeHitRects.length > 0) {
        this.nodeHitRects = [];
        this.releaseNodeInvalidatedHits();
      }
      this.nodeProjectionPending = true;
      this.nodeProjectionHeights = [];
      return;
    }
    if (!same) {
      this.nodeHitRects = hits;
      this.releaseNodeInvalidatedHits();
    }
    this.nodeProjectionPending = !settled;
    this.nodeProjectionHeights = heights;
  }

  /** 锚定清单是否属于本组件注入的精确会话（空会话一律不算匹配）。 */
  private nodeHitSessionExact(): boolean {
    return this.sessionId.trim().length > 0 && this.nodeAnchorSession === this.sessionId;
  }

  /** 滚动时保留已确认的自然高度，文档中断后收回空白与过期命中。 */
  private publishNodeBeforeSizes(sizes: DesktopNativeBeforeSize[]): void {
    const serial = ++this.beforeReceiptSerial;
    if (this.beforeReceiptTimer >= 0) {
      clearTimeout(this.beforeReceiptTimer);
      this.beforeReceiptTimer = -1;
    }
    this.onNodeBeforeSizes(this.sessionId, this.nodeGeometry, sizes);
    if (sizes.length === 0) { return; }
    this.beforeReceiptTimer = setTimeout((): void => {
      if (serial !== this.beforeReceiptSerial) { return; }
      this.publishNodeBeforeSizes([]);
      this.nodeAnchors = this.nodeAnchors.filter((row: DesktopNativeNodeAnchor): boolean =>
        !row.key.startsWith('13:input-message'));
      this.refreshNodeHitRects();
    }, POLL_MS * 3);
  }

  private nodeGeometryChanged(): void {
    if (!this.nodeLaneMode() || (this.nodeGeometry === this.nodeGeometryPushed && !this.nodeGeometryQueued)) {
      return;
    }
    this.nodeRects = parseDesktopNativeNodeGeometry(this.nodeGeometry, this.sessionId,
      desktopNativePluginSurfaceMode(this.mode));
    this.nodeAnchorVersion = '';
    this.setNodeHitRects([], this.nodeRects.length === 0);
    this.pushNodeGeometry();
  }

  /** 只向当前顶层文档发送原生解析过的几何，不把原始 JSON 当脚本拼接。 */
  private nodeGeometryScript(documentUrl: string, version: string): string {
    const payload: DesktopNativeNodeLanePayload = {
      sessionId: this.sessionId, mode: DESKTOP_NATIVE_PLUGIN_MODE_NODE_LANE, rects: this.nodeRects
    };
    return `(function () {
      try {
        if (window !== window.top || window.location.origin !== ${JSON.stringify(this.origin)} ||
            window.location.href !== ${JSON.stringify(documentUrl)}) return "";
        var api = globalThis.__DSHM_NATIVE_PLUGIN_SURFACE__;
        var payload = ${JSON.stringify(payload)};
        var version = ${JSON.stringify(version)};
        if (!api || api.mode !== payload.mode || api.sessionId !== payload.sessionId ||
            typeof api.setNodeGeometryAndSnapshot !== "function") return "";
        var v = api.setNodeGeometryAndSnapshot(payload, version);
        if (!v || v.mode !== payload.mode || v.sessionId !== payload.sessionId ||
            v.nodeAnchorSessionId !== payload.sessionId || v.nodeGeometryVersion !== version ||
            typeof v.ready !== "boolean" || typeof v.error !== "string" ||
            !Array.isArray(v.seatSlotNames) || v.seatSlotNames.length > ${MAX_CHAT_BODY_SLOTS} ||
            !Array.isArray(v.nodeAnchors) || v.nodeAnchors.length > 32) return "";
        var names = [];
        for (var slot of v.seatSlotNames) {
          if (!slot || typeof slot.kind !== "string" || typeof slot.name !== "string" ||
              slot.kind.length > 64 || slot.name.length > 128) return "";
          if (slot.kind === "command-view" || slot.kind === "tool-node" ||
              (slot.kind === "user-node" && slot.name === "conversation.chat.user.before")) {
            names.push({kind: slot.kind, name: slot.name});
          }
        }
        var ready = v.ready && !v.error && names.length > 0 && v.nodeAnchors.length > 0;
        var anchors = [];
        if (ready) {
          for (var r of v.nodeAnchors) {
            if (!r || typeof r.key !== "string" || !r.key || r.key.length > 512 ||
                !Number.isFinite(r.x) || !Number.isFinite(r.y) || !Number.isFinite(r.width) ||
                !Number.isFinite(r.height) || r.width <= 0 || r.height <= 0 ||
                Math.abs(r.x) > 32768 || Math.abs(r.y) > 32768 || r.width > 32768 || r.height > 32768) return "";
            anchors.push({key: r.key, x: r.x, y: r.y, width: r.width, height: r.height, turn: r.turn, seq: r.seq,
              contentHeight: Number.isFinite(r.contentHeight) && r.contentHeight > 0 ? r.contentHeight : undefined});
          }
        }
        return JSON.stringify({mode: payload.mode, sessionId: payload.sessionId, ready: ready,
          error: ready ? "" : "assistant-actions-empty", seatSlotNames: names, nodeAnchors: anchors,
          nodeBeforeSizes: (!v.error || v.error === "assistant-actions-empty") &&
            Array.isArray(v.nodeBeforeSizes) && v.nodeBeforeSizes.length <= 32 ? v.nodeBeforeSizes.map(r =>
              ({key:r.key,turn:r.turn,seq:r.seq,width:r.width,height:r.height})) : [],
          nodeAnchorSessionId: payload.sessionId, nodeGeometryVersion: version});
      } catch (_) { return ""; }
    })()`;
  }

  /** 滚动时只保留一份在途请求，期间有变化则完成后直接取最新的实测矩形。 */
  private pushNodeGeometry(): void {
    if (!this.alive || !this.hostVisible || !this.readyDoc || !this.nodeLaneMode()) { return; }
    if (this.nodeGeometryInFlight.length > 0) {
      this.nodeGeometryQueued = true;
      return;
    }
    let documentUrl: string = '';
    try { documentUrl = this.controller.getUrl(); } catch (_) { documentUrl = ''; }
    if (!this.acceptDocument(documentUrl) || this.sessionId.trim().length === 0 ||
      this.sessionId.length > MAX_MENU_TARGET_ID_CHARS) {
      this.setNodeHitRects([], true);
      return;
    }
    this.nodeGeometrySerial++;
    const version: string = 'lane-' + String(this.nodeGeometrySerial);
    this.nodeGeometryInFlight = version;
    this.nodeGeometryQueued = false;
    this.nodeGeometryPushed = this.nodeGeometry;
    this.nodeGeometryPushedVersion = version;
    this.nodeAnchorVersion = '';
    this.setNodeHitRects([], this.nodeRects.length === 0);
    this.sendNodeGeometry(this.revision, this.documentEpoch, documentUrl, version).catch((): void => {});
  }

  private async sendNodeGeometry(run: number, epoch: number, documentUrl: string, version: string): Promise<void> {
    let accepted: boolean = false;
    try {
      const text: string = await this.controller.runJavaScript(this.nodeGeometryScript(documentUrl, version));
      if (!this.current(run, epoch) || this.nodeGeometryInFlight !== version || this.nodeGeometryQueued ||
        this.nodeGeometryPushedVersion !== version || this.nodeGeometryPushed !== this.nodeGeometry ||
        !this.readyDoc || !this.hostVisible || !this.nodeLaneMode() || !this.acceptDocument(documentUrl) ||
        this.controller.getUrl() !== documentUrl || text.length === 0 || text.length > 65536 ||
        text === '""' || text === 'null') { return; }
      // 与常规轮询共用注册白名单、会话/版本和逐矩形校验，绝不直接采用页面返回的命中区。
      this.consume(text);
      accepted = this.nodeAnchorSession === this.sessionId && this.nodeAnchorVersion === version;
    } catch (_) {
      // 页面尚未注册桥、文档已切换或回执异常，保持原生可用，由常规轮询恢复。
    } finally {
      if (this.current(run, epoch) && this.nodeGeometryInFlight === version) {
        this.nodeGeometryInFlight = '';
        if (this.nodeGeometryQueued && this.readyDoc && this.hostVisible) {
          this.pushNodeGeometry();
        } else if (!accepted) {
          this.nodeGeometryPushed = '';
          this.nodeGeometryPushedVersion = '';
          this.nodeAnchorVersion = '';
          this.setNodeHitRects([], true);
        }
        if (this.nodeInvalidatedPending === true) { this.flushNodeInvalidatedPoll(); }
      }
    }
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
      this.inputOverlayState.length === 0 ||
      (this.inputOverlayStateSending && this.inputOverlayStateSendingRevision === this.revision &&
        this.inputOverlayStateSendingEpoch === this.documentEpoch) ||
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
    this.inputOverlayStateSendAttempt++;
    const attempt: number = this.inputOverlayStateSendAttempt;
    this.inputOverlayStateSending = true;
    this.inputOverlayStateSendingRevision = run;
    this.inputOverlayStateSendingEpoch = epoch;
    const script: string = `(function(){try{if(window!==window.top||window.location.origin!==${JSON.stringify(this.origin)}||` +
      `window.location.href!==${exactUrl})return false;` +
      `var api=globalThis.__DSHM_NATIVE_PLUGIN_SURFACE__;return !!api&&api.mode==="input-overlay"&&` +
      `api.sessionId===${JSON.stringify(this.sessionId)}&&` +
      `typeof api.setInputState==="function"&&api.setInputState(${this.inputOverlayState})}catch(err){return false}})()`;
    try {
      this.controller.runJavaScript(script).then((_result: string): void => {
        this.releaseInputOverlayStateSend(attempt);
        if (!this.current(run, epoch)) { return; }
        if (generation === this.inputOverlayStateGeneration && _result === 'true') {
          this.inputOverlayStateAppliedGeneration = generation;
          this.inputOverlayStateAppliedEpoch = epoch;
        }
      }).catch((): void => {
        this.releaseInputOverlayStateSend(attempt);
      });
    } catch (_) {
      this.releaseInputOverlayStateSend(attempt);
    }
  }

  private releaseInputOverlayStateSend(attempt: number): void {
    if (this.inputOverlayStateSendAttempt !== attempt) { return; }
    this.inputOverlayStateSending = false;
    this.inputOverlayStateSendingRevision = -1;
    this.inputOverlayStateSendingEpoch = -1;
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
    const actionMode: boolean = this.inlineActionMenuMode() ||
      (this.commandMenuSurfaceMode() && this.commandMenuRowsReport);
    if (!actionMode || this.inlineMenuActionConsumed) {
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
    // R265：换文档即清空待派发 file-row 请求，并把原版 Modal 上报归零（不跨世代重放旧请求）。
    this.clearFileRowForDocumentChange?.(true);
    this.resetCommandMenuSearchLocal();
    this.cancelMenuHoverOpen();
    // R51-4：每轮重启先撤销 lite 期限与「正在尝试」标记；`liteSettingsExhausted` 保留
    // （回退后的重启直接走原地址，不循环；换 launchUrl / lite 地址变化才复位）。
    this.clearLiteSettingsDeadline();
    this.liteSettingsAttempt = false;
    this.liteSettingsDeferred = false;
    this.liteTimingSession = false;
    // R58-1：作废上一轮在途 cookie 预置（restart / 回退 / 超时后迟到结果不得再触碰本轮）。
    this.liteAuthSerial++;
    this.liteAuthPending = false;
    this.liteAuthFailure = '';
    // R59-1：同时清掉硬超时定时器并取消在途 http 请求，杜绝 pending 永久挂起/资源泄漏。
    this.clearLiteAuthDeadline();
    this.abortLiteAuthRequest();
    if (this.beforeReceiptTimer >= 0) { this.publishNodeBeforeSizes([]); }
    this.userBeforePending = false;
    this.withdrawShell();
    this.cancelSurfaceHandshake();
    this.refreshInputOverlayRecoveryScope();
    this.cancelInputOverlayRecovery(false);
    this.releaseCompatShadow?.();
    this.resetCompatCoverState?.();
    this.stop();
    this.pollIdleMode = false;
    this.pollStableRounds = 0;
    this.lastPollText = '';
    this.resetNodeInvalidatedState();
    this.documentEpoch++;
    this.revision++;
    this.revokeComposerProjection();
    this.publishHeroFrameProbe(false);
    this.busy = false;
    this.readyDoc = false;
    this.closedOnce = false;
    this.catalogReady = false;
    this.emptyRegistrationLogged = false;
    this.cordisPending = false;
    this.bodyReady = false;
    this.actionCardBridgeSeen = false;
    this.assistantEmpty = false;
    this.assistantStale = false;
    this.optionsEmpty = false;
    this.generalExtensionsEmpty = false;
    this.pluginConfigEmpty = false;
    this.generalInlineHeight = 0;
    // 插件管理器槽位同样整轮作废：换槽位 / 重载时先收回上一块贡献的高度，
    // 避免拿旧高度占位到新的目标上。
    this.managerSlotHeight = 0;
    this.managerSlotLastError = '';
    this.managerSlotReloadPending = false;
    this.managerSlotMaskLast = 0;
    this.managerConfigRowsLast = '';
    this.managerTabsLast = '';
    this.managerConfigRowsTarget = '';
    this.resetManagerSlotAddMenuKeyState();
    this.onManagerSlotHeight(0);
    // 行内投影同样整轮作废：换行 / 换会话时先收回上一行量到的高度与命中矩形，
    // 避免用旧表把点击导到新内容上；同时把原目标高度归零交回宿主重置 y。
    this.resetRowProjectionHeight();
    // 页脚投影同理：换宿主 / 重载时先收回上一轮的高度与命中，避免拿旧高度占位。
    this.sidebarFooterHeight = 0;
    this.sidebarFooterLastError = '';
    this.onFooterHeight(0);
    // 槽位投影同理：换槽位 / 重载先收回上一轮高度，避免旧槽位的内容把新槽位撑高。
    this.sidebarSlotHeight = 0;
    this.sidebarSlotLastError = '';
    this.onSlotHeight(0);
    // Forge 入口预检同理：换宿主后首份快照必须重新上报，不能沿用上一份宿主的 true。
    this.forgeReviewReported = -1;
    // R27-1：域注册表摘要同理：换宿主 / 重载后首份快照必须重新上报。
    this.domainRegistryReported = '';
    this.domainRegistryAvailableReported = -1;
    // 正文槽注册清单同理：换宿主 / 重载时先收回上一轮的计数与槽名，避免旧会话注册项残留。
    this.chatBodySlotCount = 0;
    this.chatBodySlotNames = [];
    this.onChatBodySlots(0, []);
    // 节点族正文同理：换宿主 / 换会话先收回就绪态，原生自绘面立刻恢复兜底。
    this.nodeBodyReady = false;
    this.nodeBodySeats = 0;
    this.onNodeBody(false, 0);
    // 原位几何同理：整轮作废后不能再拿上一份矩形做命中，页面也在重载后重新收载荷。
    this.nodeRects = [];
    this.nodeGeometryInFlight = '';
    this.nodeGeometryQueued = false;
    this.nodeGeometryPushed = '';
    // 新文档 / 新会话：所有命中凭据一起作废，等页面重新锚定并回报后才有区域可放行。
    if (this.nodeHitRects.length > 0 || this.nodeProjectionPending) { this.setNodeHitRects([], true); }
    this.nodeAnchors = [];
    this.nodeAnchorSession = '';
    this.nodeAnchorVersion = '';
    this.nodeGeometryPushedVersion = '';
    // 注册信号同理：换宿主 / 换会话先收回本地结论，**不**回调空清单 ——
    // 空清单一律代表"页面确认两族都没注册"，加载中的空不算结论。
    this.nodeSlotKinds = [];
    this.nodeSlotsPublished = false;
    this.seatSlotNamesReported = '';
    this.inputOverlayRegions = [];
    if (this.userSlotMode()) { this.reportUserSlotSize(0, 0); }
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
    this.sectionHover = '';
    this.presetSectionSent = '';
    this.selected = '';
    this.dockTabMenuId = '';
    // R260：重启即作废已签发的「原版页签菜单」委托（旧回调不能在新文档上打开原版菜单）。
    this.syncDockTabMenuDelegate();
    this.notice = '';
    this.menuOpen = false;
    this.commandMenuStage = '';
    this.menuItems = [];
    this.overlayVisible = false;
    this.overlayInteractive = false;
    this.overlayActionRegions = [];
    this.menuPath = [];
    this.menuFocus = '';
    this.menuHover = '';
    this.cancelMenuHoverOpen();
    this.menuLevelHeights = [];
    this.menuSubmenuRowOffsets = [];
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
    // 节点族只绑会话（族内 seat 可并列多条），目标校验换成"会话非空"这一条。
    if (this.conversationNodeMode() && this.sessionId.trim().length === 0) {
      this.origin = '';
      this.shellUrl = 'about:blank';
      this.blankReason = 'node-family-missing-session';
      this.controllerAttached = false;
      this.surfaceState = STATE_FAILED;
      return;
    }
    if (this.assistantActionsMode() && !this.conversationNodeMode()) {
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
    if (((this.optionsOverlayMode() || this.sessionPanelMode() || this.inputTriggerMode() ||
      this.rowProjectionMode()) && this.sessionId.trim().length === 0) ||
      ((this.approvalSurfaceMode() || this.forgeReviewMode()) && this.sessionId.trim().length === 0)) {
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
    // R51-4：设置常驻 C（同源共享存储）在特征开关开启且未回退过时优先走 lite 入口；
    // 其余模式 / 地址为空 / 非同源 / 已回退 → 原地址，行为与 R50 一致。
    const liteTarget: string = this.liteSettingsTarget();
    if (liteTarget.length > 0) {
      this.liteSettingsAttempt = true;
      this.shellUrl = liteTarget;
      this.armLiteSettingsDeadline(this.revision, liteTarget);
    } else {
      this.shellUrl = target;
    }
    // R59-1：先置 attempt/shellUrl 并武装 8s 期限，再启动 cookie 预置；预置内部只登记状态并投递
    // 异步任务（不在 restart 同步栈里做任何原生 cookie/http 调用），即使预置永不返回也不会卡死重启。
    this.startLiteSettingsAuth(this.revision, liteTarget);
    this.compatShadowLoadDiag?.(`restart lite=${liteTarget.length > 0 ? 1 : 0} exhausted=${this.liteSettingsExhausted ? 1 : 0}` +
      ` rev=${this.revision} state=${this.surfaceState} originOk=1`);
    hilog.info(0x0D5A, 'DshPluginDiag', 'surface.restart mode=%{public}s rev=%{public}d state=%{public}s shellLen=%{public}d sessionLen=%{public}d targetLen=%{public}d cardLen=%{public}d',
      this.mode, this.revision, this.surfaceState, this.shellUrl.length, this.sessionId.length,
      this.assistantTargetId.length, this.actionCardId.length);
    this.loadSurface();
  }

  /** R51-4：本次加载可用的 lite 目标（同源、设置模式、共享原存储、未回退过）；否则空串。 */
  private liteSettingsTarget(): string {
    if (this.mode !== DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS || !this.shareOriginalWebStorage) { return ''; }
    if (this.liteSettingsExhausted || this.liteSettingsUrl.length === 0) { return ''; }
    return desktopSettingsLiteTarget(this.liteSettingsUrl, this.launchUrl);
  }

  /** R56-4：lite 时序诊断门（特征开关开 + 设置模式 + 共享存储 + 本次尝试会话内；只用于有界日志）。 */
  private liteTimingGateOpen(): boolean {
    if (!desktopSettingsLiteEnabled()) { return false; }
    if (this.mode !== DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS || !this.shareOriginalWebStorage) { return false; }
    return this.alive && this.liteTimingSession;
  }

  /** R56-4：有界脱敏时序单行（tag DshLiteTiming；`surface.lite.<stage> t=<ms> d=<ms> ...`）。 */
  private liteTimingDiag(stage: string, fields: string): void {
    if (!this.liteTimingGateOpen() || this.liteTimingBudget <= 0) { return; }
    this.liteTimingBudget -= 1;
    const now: number = Date.now();
    const started: number = this.liteTimingStartedAt > 0 ? this.liteTimingStartedAt : now;
    const offset: number = now >= started ? now - started : 0;
    const delta: number = this.liteTimingLastAt > 0 && now >= this.liteTimingLastAt ?
      now - this.liteTimingLastAt : 0;
    this.liteTimingLastAt = now;
    this.liteTimingCount += 1;
    const line: string = desktopSettingsLiteTimingLine(stage, offset, delta,
      `rev=${this.revision} n=${this.liteTimingCount} ` + (typeof fields === 'string' ? fields : ''));
    hilog.info(0x0D5A, 'DshLiteTiming', 'surface.lite.%{public}s', line);
  }

  /** R56-4：本次 lite 尝试开始（t=0 基准点复位计数器；预算按组件实例共享，不重置）。 */
  private liteTimingBegin(revision: number, timeoutMs: number): void {
    this.liteTimingSession = true;
    this.liteTimingStartedAt = Date.now();
    this.liteTimingLastAt = this.liteTimingStartedAt;
    this.liteTimingCount = 0;
    this.liteTimingPageBegin = false;
    this.liteTimingPageEnd = false;
    this.liteTimingSnapLogged = false;
    this.liteTimingSnapReady = false;
    this.liteTimingSnapError = false;
    this.liteTimingViaAccept = false;
    this.liteTimingProbeCount = 0;
    this.liteTimingPollCount = 0;
    this.liteTimingProbeLogKey = '';
    this.liteTimingPollBlockLogged = false;
    this.liteTimingPollErrorLogged = false;
    this.liteTimingHandshakeDeadlineLogged = false;
    this.liteTimingDiag('arm', `att=${this.controllerAttached ? 1 : 0}` +
      ` vis=${this.hostVisible ? 1 : 0} hpoll=${this.hiddenPollActive ? 1 : 0}` +
      ` pool=${this.poolParked ? 1 : 0} can=${this.canMeasureDocument() ? 1 : 0} to=${timeoutMs}`);
  }

  /** R56-4：轮询/测量被闸门挡住的枚举原因（只输出枚举，不含任何页面或地址数据）。 */
  private liteTimingBlockTag(): string {
    if (this.poolParked) { return 'pool'; }
    if (this.shellBarPaused && (this.shellBarMode() || this.mode === 'shell-slots')) { return 'shell'; }
    if (this.compatShadowCovering?.() === true) { return 'cover'; }
    if (!this.hostVisible && !this.inlineMode()) { return 'hidden'; }
    return 'other';
  }

  /** R56-4：提前握手探针计数 + 首次/状态变化时的一行结果（ready/err/sec 只记布尔，不记内容）。 */
  private liteTimingProbeNote(seen: boolean, ready: boolean, hasError: boolean, sections: boolean,
    accepted: boolean): void {
    if (!this.liteSettingsAttempt || !this.liteTimingGateOpen()) { return; }
    const key: string = `${seen ? 1 : 0}${ready ? 1 : 0}${hasError ? 1 : 0}${sections ? 1 : 0}` +
      `${accepted ? 1 : 0}`;
    const first: boolean = this.liteTimingProbeLogKey.length === 0;
    if (!first && key === this.liteTimingProbeLogKey) { return; }
    this.liteTimingProbeLogKey = key;
    this.liteTimingDiag('probe', `n=${this.liteTimingProbeCount} seen=${seen ? 1 : 0}` +
      ` ready=${ready ? 1 : 0} err=${hasError ? 1 : 0} sec=${sections ? 1 : 0} ok=${accepted ? 1 : 0}` +
      ` vis=${this.hostVisible ? 1 : 0} hpoll=${this.hiddenPollActive ? 1 : 0}`);
  }

  /** R56-4：首拍快照结果（来自提前握手 accept 或常规 poll；只记布尔与计数）。 */
  private liteTimingSnapNote(ready: boolean, hasError: boolean, sections: boolean): void {
    if (!this.liteSettingsAttempt || !this.liteTimingGateOpen() || this.liteTimingSnapLogged) { return; }
    this.liteTimingSnapLogged = true;
    this.liteTimingSnapReady = ready;
    this.liteTimingSnapError = hasError;
    this.liteTimingDiag('snap', `via=${this.liteTimingViaAccept ? 'accept' : 'poll'}` +
      ` ready=${ready ? 1 : 0} err=${hasError ? 1 : 0} sec=${sections ? 1 : 0}` +
      ` vis=${this.hostVisible ? 1 : 0} hpoll=${this.hiddenPollActive ? 1 : 0}` +
      ` probes=${this.liteTimingProbeCount} polls=${this.liteTimingPollCount}`);
  }

  /** R56-4：超时 / 回退 / 就绪总结字段（枚举与计数；长度由时序行净化收敛）。 */
  private liteTimingSummaryFields(): string {
    return `att=${this.controllerAttached ? 1 : 0} vis=${this.hostVisible ? 1 : 0}` +
      ` hpoll=${this.hiddenPollActive ? 1 : 0} pool=${this.poolParked ? 1 : 0}` +
      ` pb=${this.liteTimingPageBegin ? 1 : 0} pe=${this.liteTimingPageEnd ? 1 : 0}` +
      ` ap=${this.readyDoc ? 1 : 0} snap=${this.liteTimingSnapLogged ? 1 : 0}` +
      ` sready=${this.liteTimingSnapReady ? 1 : 0} serr=${this.liteTimingSnapError ? 1 : 0}` +
      ` can=${this.canMeasureDocument() ? 1 : 0} sb=${this.liteTimingBlockTag()}` +
      ` probes=${this.liteTimingProbeCount} polls=${this.liteTimingPollCount}`;
  }

  /** R51-4：武装 lite 首屏期限；期限内未由快照确认就绪即回退原地址。 */
  private armLiteSettingsDeadline(revision: number, liteTarget: string): void {
    // R57-1：父容器 Visibility.None 时 ArkWeb 不渲染，loadUrl 不会产生任何页面回调；
    // 这轮只登记延后，等真正可见后从「可见时刻」重新起算 8s，避免预挂阶段白耗期限。
    if (this.hiddenProbeSurface) {
      this.liteSettingsDeferred = true;
      return;
    }
    this.liteSettingsDeferred = false;
    this.clearLiteSettingsDeadline();
    const timeoutMs: number = this.liteSettingsTimeoutMs > 0 ?
      this.liteSettingsTimeoutMs : DESKTOP_SETTINGS_LITE_TIMEOUT_MS;
    this.liteTimingBegin(revision, timeoutMs);
    this.liteSettingsTimer = setTimeout((): void => {
      this.liteSettingsTimer = -1;
      if (!this.alive || revision !== this.revision || !this.liteSettingsAttempt) { return; }
      if (this.shellUrl !== liteTarget) { return; }
      hilog.warn(0x0D5A, 'DshNativePlugin', 'settings lite entry timeout revision=%{public}d', revision);
      this.compatShadowLoadDiag?.(`lite-timeout rev=${revision}`);
      this.liteTimingDiag('timeout', `to=${timeoutMs} ` + this.liteTimingSummaryFields());
      this.tryLiteSettingsFallback('timeout');
    }, timeoutMs);
  }

  /**
   * R57-1：设置 C 从 `Visibility.None` 变为真正可见后，ArkWeb 才开始渲染并接受页面导航。
   * 以此刻为 t=0 重新武装默认期限并走既有单 Web 加载；仍保留超时回退原地址的安全路径。
   */
  private resumeDeferredLiteSettings(): void {
    if (!this.liteSettingsDeferred || !this.alive || this.hiddenProbeSurface) { return; }
    if (!this.liteSettingsAttempt || this.shellUrl.length === 0) { return; }
    this.liteSettingsDeferred = false;
    this.armLiteSettingsDeadline(this.revision, this.shellUrl);
    this.loadSurface();
  }

  /** R51-4：撤销 lite 期限定时器（重启 / 确认就绪 / 回退 / 销毁时统一调用）。 */
  private clearLiteSettingsDeadline(): void {
    if (this.settingsWaitTimer >= 0) {
      clearTimeout(this.settingsWaitTimer);
      this.settingsWaitTimer = -1;
    }
    if (this.settingsWaiting) {
      this.settingsWaiting = false;
      this.onSettingsNavigationWait?.(false);
    }
    if (this.liteSettingsTimer >= 0) {
      clearTimeout(this.liteSettingsTimer);
      this.liteSettingsTimer = -1;
    }
  }

  /**
   * R58-1：lite 入口首次导航前预置同源会话 cookie。
   * R59-1：只做纯计算 + 登记状态 + 装载硬超时，再把真正的 cookie/http 调用投递到下一个宏任务；
   * restart 同步栈内绝不做原生 cookie/http 调用，避免任何同步阻塞拖住 restart/8s 期限/loadSurface。
   */
  private startLiteSettingsAuth(revision: number, liteTarget: string): void {
    if (liteTarget.length === 0) { return; }
    const exchangeUrl: string = desktopSettingsLiteAuthExchangeUrl(this.launchUrl, liteTarget);
    const cookieUrl: string = desktopSettingsLiteAuthCookieUrl(this.launchUrl, liteTarget);
    if (exchangeUrl.length === 0 || cookieUrl.length === 0) {
      this.clearLiteAuthDeadline();
      this.abortLiteAuthRequest();
      this.liteAuthPending = false;
      this.liteAuthFailure = 'token';
      this.noteLiteAuth('token', 0);
      return;
    }
    this.clearLiteAuthDeadline();
    this.abortLiteAuthRequest();
    this.liteAuthPending = true;
    this.liteAuthFailure = '';
    const serial: number = this.liteAuthSerial;
    this.noteLiteAuth('start', 0);
    // R59-1 硬超时：与 http.request 是否返回无关，到点作废本批并回退原完整页。
    this.liteAuthTimer = setTimeout((): void => {
      this.liteAuthTimer = -1;
      this.onLiteSettingsAuthDeadline(serial, revision, liteTarget);
    }, DESKTOP_SETTINGS_LITE_AUTH_DEADLINE_MS);
    // R59-1：不在 restart 同步栈里执行 cookie 读取 / http.createHttp / request.request。
    setTimeout((): void => {
      if (!this.liteAuthCurrent(serial, revision)) { return; }
      try {
        this.seedLiteSettingsAuth(serial, revision, exchangeUrl, cookieUrl, liteTarget).catch((): void => {
          this.onLiteSettingsAuthError(serial, revision, liteTarget);
        });
      } catch (_) {
        this.onLiteSettingsAuthError(serial, revision, liteTarget);
      }
    }, 0);
  }

  /** R59-1：撤销 cookie 预置硬超时定时器（重启 / 收尾 / 销毁时统一调用）。 */
  private clearLiteAuthDeadline(): void {
    if (this.liteAuthTimer >= 0) {
      clearTimeout(this.liteAuthTimer);
      this.liteAuthTimer = -1;
    }
  }

  /** R59-1：取消在途原生 http 请求（硬超时 / restart / 销毁时调用；幂等）。 */
  private abortLiteAuthRequest(): void {
    const request: http.HttpRequest | undefined = this.liteAuthRequest;
    this.liteAuthRequest = undefined;
    if (request !== undefined) {
      try { request.destroy(); } catch (_) {}
    }
  }

  /** R59-1：预置硬超时到点：无论请求是否返回都立刻作废本批并按 auth-timeout 回退原完整页。 */
  private onLiteSettingsAuthDeadline(serial: number, revision: number, liteTarget: string): void {
    if (!this.liteAuthCurrent(serial, revision)) { return; }
    if (this.liteAuthPending !== true) { return; }
    this.noteLiteAuth('timeout', 0);
    this.abortLiteAuthRequest();
    this.finishLiteSettingsAuth(serial, revision, liteTarget, false, 'timeout');
  }

  /** R59-1：预置任务意外抛错/被拒时的收尾（与 network 失败同一路径，世代不符即丢弃）。 */
  private onLiteSettingsAuthError(serial: number, revision: number, liteTarget: string): void {
    if (!this.liteAuthCurrent(serial, revision)) { return; }
    if (this.liteAuthPending !== true) { return; }
    this.noteLiteAuth('error', 0);
    this.finishLiteSettingsAuth(serial, revision, liteTarget, false, 'network');
  }

  /** R58-1：cookie 预置批次是否仍属于当前这一轮（restart / 回退 / 超时 / 销毁后立即作废）。 */
  private liteAuthCurrent(serial: number, revision: number): boolean {
    return this.alive && this.liteSettingsAttempt && this.liteAuthPending === true &&
      serial === this.liteAuthSerial && revision === this.revision && this.shellUrl.length > 0;
  }

  /** R58-1：固定枚举 + 数值状态码诊断（绝不输出 token / cookie / URL / 请求头）。 */
  private noteLiteAuth(outcome: string, status: number): void {
    const stage: string = desktopSettingsLiteReason(outcome);
    const code: number = status >= 100 && status <= 999 ? status : 0;
    hilog.info(0x0D5A, 'DshLiteAuth',
      'settings lite auth stage=%{public}s status=%{public}d revision=%{public}d',
      stage.length > 0 ? stage : 'unknown', code, this.revision);
  }

  /**
   * R58-1：原生同源换取会话 cookie 并写入 ArkWeb（`maxRedirects: 0` 不跟随 303，避免拉完整页）。
   * R59-1：由 startLiteSettingsAuth 经 setTimeout 投递，执行在独立宏任务；阶段日志 start → await →
   * return/error → ready/exchange/cookie/... → fallback 全部只走 noteLiteAuth 净化枚举。
   */
  private async seedLiteSettingsAuth(serial: number, revision: number, exchangeUrl: string,
    cookieUrl: string, liteTarget: string): Promise<void> {
    if (!this.liteAuthCurrent(serial, revision)) { return; }
    const request: http.HttpRequest = http.createHttp();
    this.liteAuthRequest = request;
    let outcome: string = 'network';
    let status: number = 0;
    try {
      this.noteLiteAuth('await', 0);
      const header: Record<string, string> = { 'accept': 'text/html' };
      try {
        if (webview.WebCookieManager.isCookieAllowed()) {
          // R59-1：既有同源 cookie 用异步 fetchCookie 读取，避免在 UI 线程做同步原生 cookie 调用；
          // 读取期间同样受 2500ms 硬超时约束，超时后此 await 的迟到结果由 liteAuthCurrent 作废。
          const stored: string = await webview.WebCookieManager.fetchCookie(cookieUrl);
          if (!this.liteAuthCurrent(serial, revision)) { return; }
          if (typeof stored === 'string' && stored.length > 0 && stored.length <= 8192) {
            header['cookie'] = stored;
          }
        }
      } catch (_) {
        // ArkWeb 尚无同源 cookie：以空 Cookie 换取（宿主会新建一份浏览器登录会话）。
      }
      if (!this.liteAuthCurrent(serial, revision)) { return; }
      const options: http.HttpRequestOptions = {
        method: http.RequestMethod.GET,
        header: header,
        connectTimeout: LITE_AUTH_TIMEOUT_MS,
        readTimeout: LITE_AUTH_TIMEOUT_MS,
        expectDataType: http.HttpDataType.STRING,
        usingCache: false,
        maxRedirects: 0
      };
      options.maxLimit = LITE_AUTH_BODY_LIMIT;
      // ArkWeb may already share an authenticated session. NetStack can reject a
      // no-follow 303 with 2300047, so verify an existing session without exchanging it.
      const probeUrl: string = desktopSettingsLocaleRouteUrl(cookieUrl);
      const storedCookie: string = header['cookie'] ?? '';
      if (probeUrl.length > 0 && storedCookie.indexOf('dsh-auth-') >= 0) {
        this.noteLiteAuth('probe', 0);
        options.method = http.RequestMethod.HEAD;
        const probe: http.HttpResponse = await request.request(probeUrl, options);
        if (!this.liteAuthCurrent(serial, revision)) { return; }
        status = probe.responseCode;
        outcome = status === 200 ? 'ready' : 'verify';
        this.noteLiteAuth('return', status);
      } else {
        // NetStack may reject the promise at the redirect limit even though the
        // origin replied. Capture the first response and never follow Location.
        let intercepted: http.HttpResponse | undefined = undefined;
        const stopRedirect: http.HttpInterceptor = {
          interceptorType: http.InterceptorType.REDIRECTION,
          interceptorHandle: async (_context: http.HttpRequestContext, reply: http.HttpResponse): Promise<boolean> => {
            if (this.liteAuthCurrent(serial, revision) && intercepted === undefined) {
              intercepted = reply;
              this.noteLiteAuth('intercept', 0);
            }
            return false;
          }
        };
        const chain = new http.HttpInterceptorChain();
        if (!chain.addChain([stopRedirect]) || !chain.apply(request)) {
          throw new Error('lite-interceptor-unavailable');
        }
        this.noteLiteAuth('exchange-start', 0);
        let direct: http.HttpResponse | undefined = undefined;
        try {
          direct = await request.request(exchangeUrl, options);
        } catch (_) {
          if (!intercepted) { throw new Error('lite-request-failed'); }
        }
        const response: http.HttpResponse | undefined = intercepted ?? direct;
        if (!response) { throw new Error('lite-response-missing'); }
        if (!this.liteAuthCurrent(serial, revision)) { return; }
        status = response.responseCode as number;
        this.noteLiteAuth('return', status);
        if (status !== 303) {
          outcome = 'exchange';
        } else {
          const cookies: string = typeof response.cookies === 'string' ? response.cookies as string : '';
          const cookie: string = desktopSettingsLiteSessionCookie(response.header, cookies, cookieUrl);
          if (cookie.length === 0) {
            outcome = 'cookie';
          } else if (!webview.WebCookieManager.isCookieAllowed()) {
            outcome = 'cookie-blocked';
          } else {
            try {
              webview.WebCookieManager.configCookieSync(cookieUrl, cookie, false, true);
              const stored: string = webview.WebCookieManager.fetchCookieSync(cookieUrl, false);
              outcome = typeof stored === 'string' && stored.indexOf('dsh-auth-') >= 0 ? 'ready' : 'verify';
            } catch (_) {
              outcome = 'write';
            }
          }
        }
      }
    } catch (_) {
      outcome = 'network';
      if (this.liteAuthCurrent(serial, revision)) { this.noteLiteAuth('error', status); }
    } finally {
      try { request.destroy(); } catch (_) {}
      if (this.liteAuthRequest === request) { this.liteAuthRequest = undefined; }
    }
    if (!this.liteAuthCurrent(serial, revision)) { return; }
    this.noteLiteAuth(outcome, status);
    this.finishLiteSettingsAuth(serial, revision, liteTarget, outcome === 'ready', outcome);
  }

  /** R58-1：cookie 预置收尾：成功则重新进入既有 loadSurface；失败则按既有 lite 回退路径回原完整页。 */
  private finishLiteSettingsAuth(serial: number, revision: number, liteTarget: string,
    ok: boolean, reason: string): void {
    if (!this.liteAuthCurrent(serial, revision)) { return; }
    this.clearLiteAuthDeadline();
    this.abortLiteAuthRequest();
    this.liteAuthPending = false;
    if (ok) {
      this.liteAuthFailure = '';
      if (!this.liteSettingsDeferred) { this.loadSurface(); }
      return;
    }
    const clean: string = desktopSettingsLiteReason(reason);
    this.liteAuthFailure = clean.length > 0 ? clean : 'failed';
    if (!this.liteSettingsDeferred) {
      this.noteLiteAuth('fallback', 0);
      this.tryLiteSettingsFallback('auth-' + this.liteAuthFailure);
    }
  }

  /** R51-4：lite 快照确认就绪（settings + ready + 无 error）：停止期限，后续行为同完整页。 */
  private confirmLiteSettingsReady(): void {
    if (!this.liteSettingsAttempt) { return; }
    this.liteSettingsAttempt = false;
    this.liteSettingsDeferred = false;
    this.clearLiteSettingsDeadline();
    hilog.info(0x0D5A, 'DshNativePlugin', 'settings lite entry ready revision=%{public}d', this.revision);
    this.compatShadowLoadDiag?.(`lite-ready rev=${this.revision}`);
    this.liteTimingDiag('ready', this.liteTimingSummaryFields());
  }

  /**
   * R51-4：lite 失败回退原 `launchUrl`（同一 C 实例 restart 重新 load）。
   * 只有当前轮正在尝试 lite 且未回退过才生效；置真 exhausted 后本轮不再试 lite。
   * @param reason 内部原因码（timeout / http-<code> / network / render-exit / failed / protocol-<code>）。
   * @returns 已接管回退（调用方不得再落失败卡）为 true。
   */
  private tryLiteSettingsFallback(reason: string): boolean {
    if (!this.liteSettingsAttempt || this.liteSettingsExhausted) { return false; }
    this.liteSettingsExhausted = true;
    this.liteSettingsAttempt = false;
    this.liteSettingsDeferred = false;
    this.clearLiteSettingsDeadline();
    const clean: string = desktopSettingsLiteReason('lite-' + reason);
    if (clean !== this.liteSettingsFallbackLogged) {
      this.liteSettingsFallbackLogged = clean;
      hilog.warn(0x0D5A, 'DshNativePlugin', 'settings lite fallback reason=%{public}s revision=%{public}d',
        clean, this.revision);
      this.compatShadowLoadDiag?.(`lite-fallback reason=${(this.compatDiagTag?.(clean) || '-')} rev=${this.revision}`);
      this.liteTimingDiag('fallback', `why=${desktopSettingsLiteTimingStage(clean)} ` +
        this.liteTimingSummaryFields());
      try { this.onLiteSettingsFallback(clean); } catch (_) {}
    }
    this.restart();
    return true;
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
      this.pluginConfigMode() || this.approvalSurfaceMode() || this.forgeReviewMode() ||
      this.assistantActionsMode() || this.optionsOverlayMode() || this.sidebarMoreMode() ||
      this.sidebarSlotMode() || this.sessionPanelMode() || this.shellSlotMode() || this.shellSlotProbeMode() ||
      this.nodeLaneMode();
  }

  /** 原版助手消息插件面（含单卡 / 整段渲染 / 正文节点族）：透明整页浮层，正文只在目标与会话都精确对上时露出。 */
  private assistantActionsMode(): boolean {
    const mode: string = desktopNativePluginSurfaceMode(this.mode);
    return mode === DESKTOP_NATIVE_PLUGIN_MODE_ASSISTANT_ACTIONS ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_ACTION_CARD ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_ASSISTANT_RENDER ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_BEFORE ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_IMAGES ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_CONTENT ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_ACTIONS ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT_NODE ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_NODE ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_VIEW ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_TOOL_NODE ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_NODE_LANE ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_TRAJECTORY_NODE;
  }

  /** 正文节点族（wave4 + wave6 原位通道）：command-view / tool-node / trajectory-node / conversation-node / node-lane 挂载点分派。 */
  private conversationNodeMode(): boolean {
    return this.assistantActionsMode() && (
      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_NODE ||
      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_VIEW ||
      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_TOOL_NODE ||
      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_NODE_LANE ||
      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_TRAJECTORY_NODE);
  }

  /** 命令 / 工具共用原位通道（wave6）：只有这一形态按逐节点矩形做范围命中。 */
  private nodeLaneMode(): boolean {
    return desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_NODE_LANE;
  }

  /** 原版助手消息里的单张操作卡片：与 assistant-actions 同壳，只多一个已校验卡 id。 */
  private actionCardMode(): boolean {
    return desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_ACTION_CARD;
  }

  /**
   * 用户消息子槽面（user-actions / user-images / user-content / user-text / user-text-node）：
   * 与 user-before 同壳、同精确目标，差别只在页面投影的子槽。五个模式都必须
   * 有第三方真实注册才允许点亮——页面报 `user-slot-unregistered` 时原生立即隐藏
   * 正文并停在就绪态，原生气泡保持可见、不被加载卡或空态卡遮挡。
   */
  private userSlotMode(): boolean {
    const mode: string = desktopNativePluginSurfaceMode(this.mode);
    return mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_IMAGES ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_CONTENT ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_ACTIONS ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT_NODE;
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

  /**
   * 整壳槽位原生面：九个模式共用同一套透明宿主判定（无原生标题 / 选择器 /
   * 加载与失败卡），差别的只有宿主挂载位置与页面侧要投影的槽位。
   */
  private shellSlotMode(): boolean {
    const mode: string = desktopNativePluginSurfaceMode(this.mode);
    return mode === DESKTOP_NATIVE_PLUGIN_MODE_SHELL_LEADING ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_SHELL_BOTTOM ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_SHELL_QUOTA_NOTICE ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_ROOT_SLOT ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_PICKER_DIRECTORY_FLOW ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_TOAST ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_CONTEXT_MENU_BUTTON ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_PICKER ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_TOAST_CONTENT;
  }

  private shellBarMode(): boolean {
    return this.mode === DESKTOP_NATIVE_PLUGIN_MODE_SHELL_BOTTOM ||
      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_SHELL_LEADING;
  }

  private shareShellBarStorage(): boolean {
    return this.shellBarMode() && this.shareOriginalWebStorage &&
      this.getUIContext().getSharedLocalStorage()?.get<boolean>('dshStartupMainWindow') === true &&
      this.origin.length > 0 && this.origin === desktopNativePluginOrigin(this.launchUrl) &&
      desktopLocalDirectoryHost(this.launchUrl);
  }

  private inspectorDocument(): boolean {
    return this.mode === DESKTOP_NATIVE_PLUGIN_MODE_SHELL_SLOTS &&
      (this.inspectorProfile === 'preflight' || this.inspectorProfile === 'inspector') &&
      this.inspectorEligible() &&
      this.getUIContext().getSharedLocalStorage()?.get<boolean>('dshStartupMainWindow') === true &&
      this.origin.length > 0 && this.origin === desktopNativePluginOrigin(this.launchUrl) &&
      desktopLocalDirectoryHost(this.launchUrl);
  }

  private shareInspectorStorage(): boolean {
    return this.inspectorProfile === 'inspector' && this.inspectorDocument();
  }

  private inspectorInteractive(): boolean {
    return this.bodyReady && !this.shellBarPaused && this.shellControls.length > 0 && this.shareInspectorStorage();
  }

  private withdrawInspector(): void {
    if (this.shellControls.length > 0) { this.shellControls = []; }
    if (this.inspectorReported) {
      this.inspectorReported = false;
      this.onInspectorSurface(false, 0);
    }
  }

  /** 只接受本次完整视口里的原版启动按钮、已弹出的菜单和用户手动打开的面板。 */
  private inspectorRegions(row: Object, width: number, height: number, panel: number): DesktopNativeOverlayRect[] {
    const result: DesktopNativeOverlayRect[] = [];
    const kinds = new Set<string>();
    const controls = getArray(row, 'controls') ?? [];
    if (controls.length > 3) { return []; }
    for (const item of controls) {
      const kind = getString(item, 'kind') ?? '';
      const rect = getRecord(item, 'rect');
      const x = getNumber(rect, 'x') ?? -1;
      const y = getNumber(rect, 'y') ?? -1;
      const w = getNumber(rect, 'width') ?? 0;
      const h = getNumber(rect, 'height') ?? 0;
      if (kinds.has(kind) || !Number.isFinite(x + y + w + h) || x < 0 || y < 0 ||
        w <= 0 || h <= 0 || x + w > width || y + h > height) { return []; }
      if (kind === 'launcher') {
        if (Math.abs(width - x - 50) > 2 || Math.abs(height - y - 50) > 2 ||
          Math.abs(w - 34) > 2 || Math.abs(h - 34) > 2) { return []; }
      } else if (kind === 'menu') {
        if (w > 768 || x + w < width - 72 || h >= height) { return []; }
      } else if (kind === 'panel') {
        if (panel <= 0 || Math.abs(y - (height - panel)) > 2 || Math.abs(h - panel) > 2) { return []; }
      } else { return []; }
      kinds.add(kind);
      result.push({ x: x, y: y, width: w, height: h });
    }
    if (panel > 0 && !kinds.has('panel')) { return []; }
    return result;
  }

  private consumeInspector(text: string): void {
    const parsed: Object | undefined = text.length <= 16384 ? parseJson(text) : undefined;
    const row: Object | undefined = typeof parsed === 'string' ? parseJson(parsed) : parsed;
    if (!row || !this.inspectorDocument() || getString(row, 'mode') !== this.mode ||
      getBoolean(row, 'inspectorAvailable') !== true ||
      this.sections.some((item: DesktopNativePluginSection): boolean => item.id === DESKTOP_NATIVE_PLUGIN_MODE_SHELL_BOTTOM)) {
      this.withdrawInspector();
      return;
    }
    this.inspectorReported = true;
    const w = getNumber(row, 'viewportWidth') ?? 0;
    const h = getNumber(row, 'viewportHeight') ?? 0;
    const open = getBoolean(row, 'inspectorOpen') === true;
    const panel = getNumber(row, 'height') ?? 0;
    const valid = this.shareInspectorStorage() && !this.shellBarPaused &&
      w > 1 && h > 1 && Math.abs(w - this.inspectorWidth) <= 1 && Math.abs(h - this.inspectorViewport) <= 1 &&
      (open ? getBoolean(row, 'inspectorManual') === true &&
        panel >= Math.floor(h * 0.2) && panel <= Math.ceil(h * 0.8) : panel === 0);
    const controls: DesktopNativeOverlayRect[] = valid ? this.inspectorRegions(row, w, h, panel) : [];
    if (!sameDesktopNativeOverlayRegions(this.shellControls, controls)) { this.shellControls = controls; }
    this.onInspectorSurface(true, controls.length > 0 ? panel : 0);
  }

  private shellPauseChanged(): void {
    if (!this.shellBarMode() && this.mode !== 'shell-slots') { return; }
    // Keep the mounted owner and layout reservation. Never restore the prior
    // hit map: only the next same-document measurement can make it live.
    if (this.shellControls.length > 0) { this.shellControls = []; }
    if (this.shellBarPaused && this.pageWebFocused && this.controllerAttached && this.origin) {
      const script = `if (window === window.top && location.origin === ${JSON.stringify(this.origin)} &&
        document.activeElement?.closest('[data-dshm-native-shell-slot="${this.mode}"]')) document.activeElement.blur();`;
      this.controller.runJavaScript(script).catch((): void => {});
    }
    // R25-3：壳槽 / 壳槽聚合探针被插件壳浮层遮挡时停止 snapshotScript；解除遮挡立即一拍恢复。
    if (this.alive === true && this.readyDoc === true) {
      this.pollIdleMode = false;
      this.pollStableRounds = 0;
      this.lastPollText = '';
      if (this.shellBarPaused || !this.canMeasureDocument()) {
        this.stop();
      } else {
        this.startPolling();
        this.poll().catch((): void => {});
      }
    }
  }

  /** R27-1：共享设置面的隐藏轮询开关变化（宿主按面板可见性 / 预热撤销置真或置假）。 */
  private hiddenPollChanged(): void {
    if (!this.alive || !this.readyDoc) { return; }
    if (!this.hiddenPollActive || !this.canMeasureDocument()) {
      this.stop();
      return;
    }
    this.pollIdleMode = false;
    this.pollStableRounds = 0;
    this.lastPollText = '';
    this.startPolling();
    this.poll().catch((): void => {});
  }

  /** R27-1：共享设置面收到即时补拍信号（插件清单 / 目录 / 预检失败 / 插件启停后的追拍）。 */
  private sharedProbeRefreshChanged(): void {
    if (!this.alive || !this.readyDoc || this.mode !== DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS) { return; }
    if (!this.controllerAttached) { return; }
    if (!this.canMeasureDocument()) {
      // R55-6：覆盖期停表但宿主显式刷新（目录 / 域注册表 / 预检）不丢：允许单次有界补拍。
      if (this.compatShadowCovering?.() === true) { this.pollCoveredOnce?.('probe-refresh'); }
      return;
    }
    this.refreshSurfaceNow();
  }

  /** R28-1：工作台保活池停放 / 恢复。停放只停表（stop），不销毁暖实例、不卸载文档。 */
  private poolParkChanged(): void {
    this.releaseCompatShadow?.();
    this.resetCompatCoverState?.();
    if (this.poolParked) {
      this.stop();
      return;
    }
    if (!this.alive || !this.readyDoc) { return; }
    if (!this.canMeasureDocument()) { return; }
    this.pollIdleMode = false;
    this.pollStableRounds = 0;
    this.lastPollText = '';
    this.syncCompatShadowSubscription?.();
    this.startPolling();
    this.poll().catch((): void => {});
  }

  private withdrawShell(): void {
    if (this.mode !== 'shell-leading' && this.mode !== 'shell-bottom' && this.mode !== 'shell-slots' &&
      !(this.shellExpiry >= 0)) { return; }
    this.shellGeneration++;
    if (this.shellExpiry >= 0) { clearTimeout(this.shellExpiry); this.shellExpiry = -1; }
    if (this.mode === 'shell-slots') { this.withdrawInspector(); }
    if (this.shellControls.length > 0) { this.shellControls = []; }
    if (this.shellMeasured > 0) { this.shellMeasured = 0; this.onShellBottomHeight(0); }
    if (this.shellBarMode()) { this.bodyReady = false; }
    if (this.shellSlotProbeMode() && this.sections.length > 0) {
      this.sections = [];
      this.onShellSlots([]);
    }
  }

  private renewShell(): void {
    if (this.shellExpiry >= 0) { clearTimeout(this.shellExpiry); }
    const generation = ++this.shellGeneration;
    this.shellExpiry = setTimeout((): void => {
      if (this.shellGeneration === generation) { this.withdrawShell(); }
    }, POLL_MS * 3);
  }

  private consumeShellBar(text: string): void {
    const parsed: Object | undefined = text.length <= 16384 ? parseJson(text) : undefined;
    const row: Object | undefined = typeof parsed === 'string' ? parseJson(parsed) : parsed;
    const bottom: boolean = this.mode === DESKTOP_NATIVE_PLUGIN_MODE_SHELL_BOTTOM;
    const height: number = getNumber(row, 'height') ?? 0;
    const vw: number = getNumber(row, 'viewportWidth') ?? 0;
    const vh: number = getNumber(row, 'viewportHeight') ?? 0;
    if (row === undefined || getString(row, 'mode') !== this.mode ||
      getString(row, 'slot') !== (bottom ? 'shell.bottom' : 'shell.leading') ||
      getBoolean(row, 'ready') !== true || getNumber(row, 'registered') !== 1 ||
      !Number.isFinite(vw) || !Number.isFinite(vh) || !Number.isFinite(height) ||
      vw <= 0 || vh <= 0 || vw > 16384 || vh > 16384 || height <= 0 || height > vh) {
      this.withdrawShell();
      return;
    }
    const controls: DesktopNativeOverlayRect[] = this.shellBarPaused ? [] :
      parseInputOverlayRegions(row).filter((rect: DesktopNativeOverlayRect): boolean =>
      rect.x >= 0 && rect.y >= (bottom ? vh - height : 0) && rect.x + rect.width <= vw &&
      rect.y + rect.height <= vh);
    if (!sameDesktopNativeOverlayRegions(this.shellControls, controls)) { this.shellControls = controls; }
    if (bottom && this.shellMeasured !== height && (!this.shellBarPaused || this.shellMeasured === 0)) {
      this.shellMeasured = height;
      this.onShellBottomHeight(height);
    }
    if (this.bodyReady !== true) { this.bodyReady = true; }
    if (this.surfaceState !== STATE_READY) { this.surfaceState = STATE_READY; }
    this.renewShell();
  }

  /**
   * 整壳槽位注册聚合探针：一块隐藏宿主页，只把「九个槽里第三方真实注册」的模式名
   * 交给父级；不投影任何 DOM、不画原生 chrome。
   */
  private shellSlotProbeMode(): boolean {
    return desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_SHELL_SLOTS;
  }

  /** 原版审批卡（工厂 + detail 子槽）。 */
  private approvalCardMode(): boolean {
    return desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_APPROVAL_CARD;
  }

  /** 原版计划评审动作条。 */
  private planReviewActionsMode(): boolean {
    return desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_PLAN_REVIEW_ACTIONS;
  }

  /** 审批 / 计划评审共用同一套"按请求精确绑定 + 实测高度"载体。 */
  private approvalSurfaceMode(): boolean {
    return this.approvalCardMode() || this.planReviewActionsMode();
  }

  /** 原版 Forge 评审页。 */
  private forgeReviewMode(): boolean {
    return desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_FORGE_REVIEW;
  }

  /** 侧栏槽位投影：按 `presetSidebarSlotId` 渲染一个 `sidebar.*` 槽位（无会话绑定）。 */
  private sidebarSlotMode(): boolean {
    return desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_SLOT;
  }

  /** 原版会话输入区扩展：与 hero-options 同 kind 的会话级透明浮层。 */
  private composerDockMode(): boolean {
    return desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_DOCK;
  }

  /** hero-frame：会话正文 HOC 包裹层的隔离承载面（只画第三方包裹装饰，官方正文留原生）。 */
  private heroFrameMode(): boolean {
    return desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_HERO_FRAME;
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

  /** 插件管理器槽位形态：只对一个 `plugins.*` 贡献区块做精确内嵌。 */
  private managerCardsMode(): boolean {
    return this.mode === DESKTOP_NATIVE_PLUGIN_MODE_MANAGER_SLOT && this.managerSlot === 'plugins.item.control' &&
      this.managerSlotTarget === 'cards' && this.managerSlotProbe === false;
  }

  private managerSlotMode(): boolean {
    return desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_MANAGER_SLOT;
  }

  /**
   * 行内投影 / 槽位内嵌的 ArkWeb 是否可交互。
   *
   * 只在失败态禁用：`enabled(false)` 会把这条 ArkWeb 的文档加载与脚本执行一起冻住，
   * 卡页于是永远量不到内容（2026-12-12 真机：恒 about:blank / 高度恒为探测值）。
   * 未就绪时的可点性由 `hitTestBehavior` 与 `opacity` 控制，不靠禁用组件。
   */
  private surfaceWebEnabled(): boolean {
    return !(this.rowProjectionMode() || this.managerSlotMode()) || this.surfaceState !== STATE_FAILED;
  }

  /** 槽位请求变化：整轮重载，旧高度与旧结论一律作废。 */
  private managerSlotRequestChanged(): void {
    this.managerSlotHeight = 0;
    this.managerSlotLastError = '';
    this.managerSlotMaskLast = 0;
    this.managerSlotCloseFired = false;
    this.resetManagerSlotAddMenuKeyState();
    this.managerConfigRowsLast = '';
    this.managerTabsLast = '';
    this.managerConfigRowsTarget = '';
    this.onManagerSlotHeight(0);
    this.revision++;
    this.restart();
  }

  /** 槽位贡献高度：有测量值用测量值，否则保留 1vp 探测条。 */
  private managerSlotLayoutHeight(): number {
    return this.managerSlotHeight > 0 ? this.managerSlotHeight : MANAGER_SLOT_PROBE_HEIGHT;
  }

  /**
   * 槽位快照：ready 且 contentHeight > 0 ⇒ 撑开到实测高度；
   * ready 但 0 高 ⇒ 普通空态（无贡献），收成探测条；
   * 页面给出 `plugin-manager-slot-*` 结论 ⇒ 回调宿主退兜底；
   * 未 ready 且无结论 ⇒ 继续等（桥超时由既有失败卡兜底，宿主另有本地超时）。
   * R23-13：探针的 empty 同样回调宿主（宿主经有界宽限静默收起并卸载 1vp 探针 WebView，
   * 不是失败态）；pending / detail-missing 仍是加载中软态，不回调失败，继续等页面结论。
   */
  /** R289：唯一允许读取并上提页签目录的管理槽：plugins.tab 目录/展示，以及既有 CONTROL/cards 搭车槽。 */
  private managerSlotTabLedgerReadable(): boolean {
    if (this.mode !== 'plugin-manager-slot') { return false; }
    const slot: string = this.managerSlot.trim();
    const target: string = this.managerSlotTarget.trim();
    if (slot === 'plugins.tab') {
      if (this.managerSlotTabsOnly === true) { return target.length === 0; }
      return target.length > 0 && this.managerSlotProbe !== true;
    }
    return slot === 'plugins.item.control' && target === 'cards' &&
      this.managerSlotTabsOnly !== true && this.managerSlotProbe !== true;
  }

  private applyManagerSlotSnapshot(snapshot: DesktopNativePluginSnapshot): void {
    // R289：目录只允许 plugins.tab（目录 / 展示）与既有 CONTROL/cards 搭车槽读取并上提。
    // 仅本次读取已确认（managerTabsReady）才生效：未就绪 / 异常帧不发回调、不清旧目录。
    // 首帧确认空目录也必须上提一次 []（上层可能仍保留旧目录，新 Surface 自身无历史）；
    // '' 表示尚未读取，'[]' 是已清空签名，后续相同结果按签名去重。
    if (this.managerSlotTabLedgerReadable()) {
      const tabs = snapshot.managerTabs;
      if (snapshot.managerTabsReady === true) {
        const managerTabsSignature: string = JSON.stringify(tabs);
        if (managerTabsSignature !== this.managerTabsLast) {
          this.managerTabsLast = managerTabsSignature;
          if (this.onManagerTabs) { this.onManagerTabs(tabs); }
        }
      }
    } else if (typeof this.managerTabsLast === 'string' && this.managerTabsLast.length > 0) {
      this.managerTabsLast = '';
    }
    // R196-P0.1：只认 `plugins.add.actions` 这一轮的明确关闭请求；同一挂载轮消费一次，
    // 旧 epoch / 重复 closeRequested / 空槽 / 失败都不再重放。
    if (snapshot.closeRequested && this.managerSlot === MANAGER_SLOT_ADD_ACTIONS &&
      !this.managerSlotCloseFired) {
      this.managerSlotCloseFired = true;
      this.onManagerSlotClose();
    }
    const incomingManagerConfigRows: string | undefined = snapshot.managerConfigRows;
    if (this.managerSlotProbe && this.managerSlotTarget.startsWith('bundle:')) {
      const configRowsTarget: string = this.managerSlotTarget;
      if (incomingManagerConfigRows !== undefined && incomingManagerConfigRows.length > 0 &&
        incomingManagerConfigRows.length <= 8192) {
        // `'[]'` 是已确认的空行清单；只有未确认（`''`）才进入下面的旧入口清空分支。
        this.managerConfigRowsTarget = configRowsTarget;
        if (incomingManagerConfigRows !== this.managerConfigRowsLast) {
          this.managerConfigRowsLast = incomingManagerConfigRows;
          this.onManagerConfigRows(incomingManagerConfigRows);
        }
      } else if (incomingManagerConfigRows !== undefined && incomingManagerConfigRows.length === 0 &&
        this.managerConfigRowsTarget === configRowsTarget && this.managerConfigRowsLast !== '[]') {
        // 同目标此前已确认详情与行，随后详情消失（脚本回未确认 `''`）：清空旧入口。
        this.managerConfigRowsLast = '[]';
        this.onManagerConfigRows('[]');
      }
    }
    if (!snapshot.ready) {
      this.managerSlotMaskLast = 0;
      if (this.managerSlotHeight !== 0) {
        this.managerSlotHeight = 0;
        this.onManagerSlotHeight(0);
      }
      this.bodyReady = false;
      // ready=false 也带着页面的明确结论：只在**不可隔离 / 失败**回退，pending / empty 与
      // 探针的 detail-missing（页面仍在加载 / React 尚未挂出详情）都是软态继续等，
      // 否则空探针会被宿主按失败卸载后永久锁死，稍后才注册 / 渲染的贡献再也探不到。
      const reason: string = snapshot.error;
      const softProbe: boolean = this.managerSlotProbe &&
        (reason === 'plugin-manager-slot-empty' || reason === 'plugin-manager-slot-pending' ||
          reason === 'plugin-manager-slot-detail-missing');
      if (reason.indexOf('plugin-manager-slot-') === 0 && !softProbe &&
        reason !== 'plugin-manager-slot-pending' && reason !== this.managerSlotLastError) {
        this.managerSlotLastError = reason;
        this.onManagerSlotFailure(reason);
      }
      // R23-13：探针确认 empty（快照脚本已把加载中的空折算回 pending，见
      // [data-dshm-client-syncing="true"] 守卫）也要通知宿主：宿主按有界宽限静默收起探针并卸载
      // 1vp WebView，不落 error 也不锁死（pluginEpoch / 请求变化可重探）；pending / detail-missing
      // 仍保持软态，仅在已上报 empty 后转回时补报一次 pending 撤销空态倒计时。
      if (this.managerSlotProbe && reason === 'plugin-manager-slot-empty' &&
        reason !== this.managerSlotLastError) {
        this.managerSlotLastError = reason;
        this.onManagerSlotFailure(reason);
      }
      // 探针已上报 empty 后页面转回加载态（pending / detail-missing）：仅一次按 pending 通知宿主，
      // 供 Slot 撤销空态收起倒计时；初始 / 重复 pending 不回调，后续 empty 允许重新上报。
      if (this.managerSlotProbe &&
        (reason === 'plugin-manager-slot-pending' || reason === 'plugin-manager-slot-detail-missing') &&
        this.managerSlotLastError === 'plugin-manager-slot-empty') {
        this.managerSlotLastError = 'plugin-manager-slot-pending';
        this.onManagerSlotFailure('plugin-manager-slot-pending');
      }
      return;
    }
    if (this.surfaceState !== STATE_READY) { this.surfaceState = STATE_READY; }
    if (snapshot.contentHeight > 0) {
      const next: number = snapshot.contentHeight < MAX_MANAGER_SLOT_HEIGHT ?
        snapshot.contentHeight : MAX_MANAGER_SLOT_HEIGHT;
      // R26-2：探针的逐出口贡献掩码先于高度回调上提，宿主同一轮就只挂真实有贡献的槽位，
      // 不会先按旧口径把 4/3 个整页全部扇出再收缩。掩码 0（旧页面 / 未解析）不回调 → 宿主保守全放。
      if (this.managerSlotProbe && snapshot.contributionMask > 0 &&
        snapshot.contributionMask !== this.managerSlotMaskLast) {
        this.managerSlotMaskLast = snapshot.contributionMask;
        if (this.onManagerSlotMask) { this.onManagerSlotMask(snapshot.contributionMask); }
      }
      if (this.managerSlotHeight !== next) {
        this.managerSlotHeight = next;
        this.onManagerSlotHeight(next);
      }
      if (this.bodyReady !== true) { this.bodyReady = true; }
      // R453：添加菜单贡献区真实可见后安装 DOM 捕获期按键桥（幂等，每文档一次）。
      this.ensureManagerSlotAddMenuKeyBridge();
      // 有真实高度即恢复：之后若再次 empty 仍需重新通知宿主（去重只针对连续同一结论）。
      if (this.managerSlotLastError.length > 0) { this.managerSlotLastError = ''; }
      return;
    }
    if (this.bodyReady !== false) { this.bodyReady = false; }
    this.managerSlotMaskLast = 0;
    if (this.managerSlotHeight !== 0) {
      this.managerSlotHeight = 0;
      this.onManagerSlotHeight(0);
    }
    const reason: string = snapshot.error;
    if (reason.length > 0 && reason !== 'plugin-manager-slot-empty' &&
      !(this.managerSlotProbe && reason === 'plugin-manager-slot-detail-missing') &&
      reason !== this.managerSlotLastError) {
      this.managerSlotLastError = reason;
      this.onManagerSlotFailure(reason);
    }
    // R23-13：ready 分支探针 empty（防御：正常页面空态 ready=false）同样通知宿主收起。
    if (this.managerSlotProbe && reason === 'plugin-manager-slot-empty' &&
      reason !== this.managerSlotLastError) {
      this.managerSlotLastError = reason;
      this.onManagerSlotFailure(reason);
    }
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
      desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_SEATS ||
      this.assistantActionsMode() || this.optionsOverlayMode() || this.sidebarMoreMode() || this.fileViewerMode() ||
      this.sessionPanelMode() || this.rowProjectionMode() || this.sidebarFooterMode() ||
      this.approvalSurfaceMode() || this.sidebarSlotMode() || this.shellSlotMode() ||
      this.shellSlotProbeMode();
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
    this.inputOverlayAnchorLatestOps?.clear();
    this.inputOverlayAnchorPendingRetries?.clear();
    this.composerSeatRectsInjected = '';
    this.composerSeatIds = '';
    this.busy = false;
    this.readyDoc = false;
    this.bodyReady = false;
    this.inputOverlayRegions = [];
    this.inputOverlayCaptureToken = '';
    this.inputOverlayRightCaptureToken = '';
    this.inputOverlayStateAppliedGeneration = -1;
    this.inputOverlayStateAppliedEpoch = -1;
    this.inputOverlayStateSending = false;
    this.inputOverlayStateSendingRevision = -1;
    this.inputOverlayStateSendingEpoch = -1;
    this.bridgeDeadline = 0;
    this.surfaceState = STATE_LOADING;
    // 输入区超时恢复会先卸掉旧文档：这次 about:blank 是主动卸页，不是失败。
    this.blankReason = 'input-overlay-recovery-unload';
    try { this.controller.loadUrl('about:blank'); } catch (_) {}
    this.schedulePendingInputOverlayRecovery();
    return true;
  }

  private loadSurface(): void {
    if (!this.alive || !this.controllerAttached || this.surfaceState === STATE_UNAVAILABLE) {
      hilog.info(0x0D5A, 'DshPluginDiag', 'surface.skip mode=%{public}s reason=unavailable alive=%{public}d ctl=%{public}d state=%{public}s',
        this.mode, this.alive ? 1 : 0, this.controllerAttached ? 1 : 0, this.surfaceState);
      return;
    }
    // R57-1：Visibility.None 预挂期间的 lite 先不 loadUrl（ArkWeb 不渲染，导航会被吞）；
    // 可见后由 resumeDeferredLiteSettings() 重新武装期限再进这里。
    if (this.liteSettingsDeferred) { return; }
    // R58-1：cookie 预置在途先不导航；完成后由 finishLiteSettingsAuth 重新进入这里。
    if (this.liteSettingsAttempt && this.liteAuthPending === true) { return; }
    // R58-1：预置失败（无 token / 非同源 / 换取或写入失败）→ 直接走既有 lite 回退原完整页。
    if (this.liteSettingsAttempt && typeof this.liteAuthFailure === 'string' && this.liteAuthFailure.length > 0) {
      this.tryLiteSettingsFallback('auth-' + this.liteAuthFailure);
      return;
    }
    const revision = this.revision;
    this.compatShadowLoadDiag?.(`start lite=${this.liteSettingsAttempt ? 1 : 0} rev=${revision}` +
      ` state=${this.surfaceState} shellLen=${this.shellUrl.length}`);
    if (this.liteSettingsAttempt && this.liteTimingSession) {
      this.liteTimingDiag('start', `vis=${this.hostVisible ? 1 : 0}` +
        ` hpoll=${this.hiddenPollActive ? 1 : 0} pool=${this.poolParked ? 1 : 0}` +
        ` att=${this.controllerAttached ? 1 : 0}`);
    }
    // Wait for the Web node to apply its document-start attributes before navigation.
    setTimeout((): void => {
      if (!this.alive || !this.controllerAttached || revision !== this.revision) {
        hilog.info(0x0D5A, 'DshPluginDiag', 'surface.url.abort mode=%{public}s alive=%{public}d ctl=%{public}d rev=%{public}d nowRev=%{public}d',
          this.mode, this.alive ? 1 : 0, this.controllerAttached ? 1 : 0, revision, this.revision);
        return;
      }
      try {
        if (this.shellBarMode() && this.shareOriginalWebStorage && !this.shareShellBarStorage()) {
          this.fail();
          return;
        }
        if (this.inspectorProfile === 'inspector' && !this.shareInspectorStorage()) { this.fail(); return; }
        this.compatShadowLoadDiag?.(`url lite=${this.liteSettingsAttempt ? 1 : 0} rev=${revision}` +
          ` shellLen=${this.shellUrl.length} originOk=${this.origin.length > 0 ? 1 : 0}`);
        hilog.info(0x0D5A, 'DshPluginDiag', 'surface.url mode=%{public}s rev=%{public}d shellLen=%{public}d originOk=%{public}d',
          this.mode, revision, this.shellUrl.length, this.origin.length > 0 ? 1 : 0);
        if (this.liteSettingsAttempt && this.liteTimingSession) {
          this.liteTimingDiag('url', `vis=${this.hostVisible ? 1 : 0}` +
            ` hpoll=${this.hiddenPollActive ? 1 : 0}`);
        }
        this.controller.loadUrl(this.shellUrl);
        if (this.liteSettingsAttempt && this.onSettingsNavigationWait !== undefined) {
          this.watchSettingsNavigation(revision, this.documentEpoch);
        }
      } catch (_) {
        this.compatShadowLoadDiag?.('url-throw');
        hilog.warn(0x0D5A, 'DshPluginDiag', 'surface.url.throw mode=%{public}s rev=%{public}d', this.mode, revision);
        if (this.liteSettingsAttempt && this.liteTimingSession) {
          this.liteTimingDiag('url.throw', `vis=${this.hostVisible ? 1 : 0}`);
        }
        this.fail();
      }
    }, 50);
    setTimeout((): void => {
      if (this.alive && revision === this.revision && this.surfaceState === STATE_LOADING) {
        if (this.deferInputOverlayTimeoutWhileHidden()) { return; }
        if (this.recoverInputOverlayTimeout()) { return; }
        this.compatShadowLoadDiag?.(`timeout rev=${revision} lite=${this.liteSettingsAttempt ? 1 : 0}` +
          ` state=${this.surfaceState} readyDoc=${this.readyDoc ? 1 : 0} attach=${this.controllerAttached ? 1 : 0}`);
        if (this.liteSettingsAttempt && this.liteTimingSession) {
          this.liteTimingDiag('nav.timeout', this.liteTimingSummaryFields());
        }
        hilog.warn(0x0D5A, 'DshNativePlugin', 'Embedded plugin settings did not become ready');
        this.fail();
      }
    }, this.navigationTimeout());
  }

  // 在主文档尚未开始时给用户打开的页面让出加载资源。正常加载不重建其他槽位。
  private watchSettingsNavigation(revision: number, epoch: number): void {
    if (this.settingsWaitTimer >= 0 || this.settingsWaiting) { return; }
    this.settingsWaitTimer = setTimeout((): void => {
      this.settingsWaitTimer = -1;
      if (!this.alive || !this.liteSettingsAttempt || this.revision !== revision || this.documentEpoch !== epoch ||
        this.readyDoc || this.hiddenProbeSurface || this.poolParked || !this.hostVisible) { return; }
      this.settingsWaiting = true;
      this.compatShadowLoadDiag?.('navigation-wait');
      this.onSettingsNavigationWait?.(true);
    }, 2000);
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
    if (this.shellBarMode() && this.shareOriginalWebStorage && !this.shareShellBarStorage()) { return true; }
    if (this.inspectorProfile === 'inspector' && !this.shareInspectorStorage()) { return true; }
    if (this.origin.length === 0) {
      return true;
    }
    try {
      return url.URL.parseURL(href).origin !== this.origin;
    } catch (_) {
      return true;
    }
  }

  /** 一次前台激活只允许当前窗口和文档请求一次目录。 */
  private recordDirectoryPress(): void {
    if (!this.directoryOwner() || !this.hostVisible || !this.canOpenFileSelector()) { return; }
    this.directoryPress = Date.now();
    this.directoryPressEpoch = this.documentEpoch;
    this.directoryPressRevision = this.revision;
  }

  private directoryOwner(): boolean {
    return this.onPickWorkspaceDirectory !== undefined &&
      desktopLocalDirectoryHost(this.launchUrl) &&
      (this.mode === DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_SEATS ||
       this.mode === DESKTOP_NATIVE_PLUGIN_MODE_MAIN_PANEL ||
       (this.mode === DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_SLOT &&
        this.presetSidebarSlotId === 'sidebar.workspaces'));
  }

  private directoryScript(): string {
    const origin: string = desktopNativePluginOrigin(this.launchUrl);
    if (!this.directoryOwner() || !origin) { return ''; }
    return `(() => {
      if (window !== window.top || location.origin !== ${JSON.stringify(origin)} ||
          globalThis.__DSH_DIRECTORY_PICKER__ !== undefined) return;
      const key = ${JSON.stringify(this.folderKey)};
      let current;
      const notify = console.info.bind(console);
      const reply = (proof, ticket, path, failed) => {
        if (proof !== key) return;
        if (!current || current.ticket !== ticket) return;
        const owner = current;
        current = undefined;
        clearTimeout(owner.timer);
        if (failed) owner.reject(new Error(${JSON.stringify(this.text($r('app.string.desktop_experiment_action_failed')))}));
        else owner.resolve(path || null);
      };
      const pick = () => new Promise((resolve, reject) => {
        if (current || !navigator.userActivation?.isActive || document.visibilityState !== 'visible') {
          resolve(null);
          return;
        }
        const ticket = Array.from(crypto.getRandomValues(new Uint8Array(16)),
          b => b.toString(16).padStart(2, '0')).join('');
        current = { ticket, resolve, reject, claimed: false,
          timer: setTimeout(() => reply(key, ticket, '', true), 120000) };
        notify('DSHM_WORKSPACE_DIRECTORY_REQUEST');
      });
      const claim = proof => {
        if (proof !== key) return '';
        if (!current || current.claimed) return '';
        current.claimed = true;
        return current.ticket;
      };
      Object.defineProperty(globalThis, '__DSH_DIRECTORY_PICKER__', { value: Object.freeze({ pick }) });
      Object.defineProperty(globalThis, '__DSHM_FOLDER_OWNER__', { value: Object.freeze({ claim, reply }) });
    })();`;
  }

  /** R143：node-lane 撤销唤醒共用的活动 / 文档 / 会话闸门；不扩权、不携带数据。 */
  private nodeLaneInvalidatedCanPoll(): boolean {
    if (!this.alive || !this.readyDoc || !this.controllerAttached || !this.hostVisible ||
      !this.nodeLaneMode() || this.nodeHitRects.length === 0 || !this.nodeHitSessionExact() ||
      !this.canMeasureDocument()) {
      return false;
    }
    let documentUrl: string = '';
    try { documentUrl = this.controller.getUrl(); } catch (_) { return false; }
    return this.acceptDocument(documentUrl);
  }

  private clearNodeInvalidatedPending(): void {
    this.nodeInvalidatedPending = false;
    this.nodeInvalidatedPendingRevision = -1;
    this.nodeInvalidatedPendingEpoch = -1;
    this.nodeInvalidatedPendingSerial = -1;
    this.nodeInvalidatedPendingHits = undefined;
  }

  /** 命中表实际变化后旧唤醒立即失效，避免拿旧几何再补拍并释放旧引用。 */
  private releaseNodeInvalidatedHits(): void {
    if (this.nodeInvalidatedPending) { this.clearNodeInvalidatedPending(); }
    this.nodeInvalidatedLastSerial = -1;
    this.nodeInvalidatedLastHits = undefined;
  }

  private resetNodeInvalidatedState(): void {
    this.clearNodeInvalidatedPending();
    this.nodeInvalidatedLastAt = 0;
    this.nodeInvalidatedLastSerial = -1;
    this.nodeInvalidatedLastHits = undefined;
  }

  /** 忙时合并的唤醒在既有 poll 收尾后补一次；旧几何或旧文档已变化则直接作废。 */
  private flushNodeInvalidatedPoll(): void {
    if (!this.nodeInvalidatedPending) { return; }
    if (!this.current(this.nodeInvalidatedPendingRevision, this.nodeInvalidatedPendingEpoch)) {
      this.clearNodeInvalidatedPending();
      return;
    }
    if (this.busy || this.nodeGeometryInFlight.length > 0) { return; }
    if (this.nodeGeometrySerial !== this.nodeInvalidatedPendingSerial ||
      this.nodeHitRects !== this.nodeInvalidatedPendingHits || !this.nodeLaneInvalidatedCanPoll()) {
      this.clearNodeInvalidatedPending();
      return;
    }
    this.clearNodeInvalidatedPending();
    this.poll().catch((): void => {});
  }

  private nodeLaneInvalidatedSignal(event?: OnConsoleEvent): boolean {
    if (!event || event.message.getMessage() !== NODE_LANE_INVALIDATED_MARKER) { return false; }
    if (!this.nodeLaneInvalidatedCanPoll()) { return true; }
    const now: number = Date.now();
    if (now - this.nodeInvalidatedLastAt < POLL_MS) { return true; }
    const serial: number = this.nodeGeometrySerial;
    const hits: DesktopNativeNodeSeatRect[] = this.nodeHitRects;
    if (serial === this.nodeInvalidatedLastSerial && hits === this.nodeInvalidatedLastHits) { return true; }
    this.nodeInvalidatedLastAt = now;
    this.nodeInvalidatedLastSerial = serial;
    this.nodeInvalidatedLastHits = hits;
    if (this.busy || this.nodeGeometryInFlight.length > 0) {
      this.nodeInvalidatedPending = true;
      this.nodeInvalidatedPendingRevision = this.revision;
      this.nodeInvalidatedPendingEpoch = this.documentEpoch;
      this.nodeInvalidatedPendingSerial = serial;
      this.nodeInvalidatedPendingHits = hits;
      return true;
    }
    this.clearNodeInvalidatedPending();
    this.poll().catch((): void => {});
    return true;
  }

  private directorySignal(event?: OnConsoleEvent): boolean {
    if (!event || event.message.getMessage() !== 'DSHM_WORKSPACE_DIRECTORY_REQUEST' ||
      !this.directoryOwner() || !this.canOpenFileSelector()) { return false; }
    // 控制台消息只唤醒当前文档的检查，不接收目录路径和授权结果。
    const elapsed: number = Date.now() - this.directoryPress;
    const enabled: boolean = this.hostVisible && elapsed >= 0 && elapsed < 3000 &&
      this.current(this.directoryPressRevision, this.directoryPressEpoch);
    this.directoryPress = 0;
    this.resolveDirectory(this.revision, this.documentEpoch, enabled).catch((): void => {});
    return true;
  }

  private async resolveDirectory(run: number, epoch: number, enabled: boolean): Promise<void> {
    const request = this.onPickWorkspaceDirectory;
    if (!request) { return; }
    const origin: string = JSON.stringify(this.origin);
    const key: string = JSON.stringify(this.folderKey);
    const raw: string = await this.controller.runJavaScript(
      `location.origin === ${origin} ? globalThis.__DSHM_FOLDER_OWNER__?.claim(${key}) : ''`);
    const ticket: string = /^"[0-9a-f]{32}"$/.test(raw) ? raw.slice(1, -1) : raw;
    if (!/^[0-9a-f]{32}$/.test(ticket) || !this.current(run, epoch) ||
      !this.directoryOwner() || !this.canOpenFileSelector()) { return; }
    let path: string = '';
    let failed: boolean = false;
    try {
      if (enabled && this.hostVisible) { path = await request(); }
    } catch (_) {
      failed = true;
    }
    if (!this.current(run, epoch) || !this.directoryOwner() || !this.canOpenFileSelector()) { return; }
    if (!this.hostVisible) { path = ''; }
    await this.controller.runJavaScript(
      `if (location.origin === ${origin}) globalThis.__DSHM_FOLDER_OWNER__?.reply(${key}, ${JSON.stringify(ticket)}, ${JSON.stringify(path)}, ${failed});`);
  }

  /** 只观察本弹层的真实按键。插件先处理，编辑器、菜单和对话框保留本次 Esc。 */
  private userBeforeGuardScript(): string {
    if (this.mode !== DESKTOP_NATIVE_PLUGIN_MODE_USER_BEFORE || !this.origin) { return ''; }
    return `(function () {
      if (window !== window.top || location.origin !== ${JSON.stringify(this.origin)} ||
          globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ !== 'user-before') return;
      const key = '__DSHM_USER_BEFORE_DISMISS__';
      if (globalThis[key]) return;
      const blocked = () => {
        const el = document.activeElement;
        if (el && (el.isContentEditable || el.closest('input,textarea,select,iframe,[role="textbox"],[role="combobox"],[aria-expanded="true"]'))) return true;
        const layers = document.querySelectorAll('dialog[open],[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],[aria-modal="true"],[data-menu-material]');
        return Array.from(layers).some(layer => !layer.closest('[hidden],[aria-hidden="true"]') &&
          layer.getClientRects().length > 0 && getComputedStyle(layer).visibility !== 'hidden');
      };
      let keyTime = -Infinity;
      let passed = false;
      let current;
      const capture = e => {
        if (!e.isTrusted || (e.key !== 'Escape' && e.key !== 'BrowserBack')) return;
        keyTime = performance.now();
        passed = false;
        current = null;
        if (e.repeat || e.isComposing || e.ctrlKey || e.altKey || e.shiftKey || e.metaKey || blocked()) return;
        current = e;
        setTimeout(() => {
          if (current !== e) return;
          current = null;
          passed = passed && !e.defaultPrevented && !blocked();
        }, 0);
      };
      const bubble = e => {
        if (current === e) passed = true;
      };
      globalThis[key] = () => !blocked() && (performance.now() - keyTime > 500 || passed);
      window.addEventListener('keydown', capture, true);
      window.addEventListener('keydown', bubble);
      window.addEventListener('pagehide', () => {
        current = null;
        window.removeEventListener('keydown', capture, true);
        window.removeEventListener('keydown', bubble);
        delete globalThis[key];
      }, { once: true });
    })();`;
  }

  private userBeforeDismissChanged(): void {
    if (this.mode !== DESKTOP_NATIVE_PLUGIN_MODE_USER_BEFORE || !this.alive || this.closedOnce ||
      this.userBeforePending || !this.hostVisible) { return; }
    if (!this.readyDoc || !this.bodyReady) {
      this.closedOnce = true;
      this.onClose();
      return;
    }
    this.userBeforePending = true;
    const run = this.revision;
    const epoch = this.documentEpoch;
    const expiry = Date.now() + 400;
    // 预输入回调不能同步消费按键。等本次事件冒泡及插件默认处理完成再读同一文档。
    setTimeout((): void => {
      if (Date.now() >= expiry) {
        if (this.current(run, epoch)) { this.userBeforePending = false; }
        return;
      }
      this.finishUserBeforeDismiss(run, epoch).catch((): void => {});
    }, 48);
  }

  private async finishUserBeforeDismiss(run: number, epoch: number): Promise<void> {
    try {
      if (!this.current(run, epoch) || this.closedOnce || !this.readyDoc || !this.bodyReady ||
        !this.controllerAttached || this.mode !== DESKTOP_NATIVE_PLUGIN_MODE_USER_BEFORE) { return; }
      const href = this.controller.getUrl();
      const session = this.sessionId;
      const target = this.assistantTargetJson;
      if (!this.acceptDocument(href) || !session || !target) { return; }
      const script = `(function () {
        if (window !== window.top || location.origin !== ${JSON.stringify(this.origin)} ||
            location.href !== ${JSON.stringify(href)} || globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ !== 'user-before') return false;
        const api = globalThis.__DSHM_NATIVE_PLUGIN_SURFACE__;
        const expected = JSON.parse(${JSON.stringify(target)});
        const active = globalThis.__DSHM_NATIVE_PLUGIN_ASSISTANT_TARGET__;
        return !!api && !!active && api.mode === 'user-before' && api.sessionId === ${JSON.stringify(session)} &&
          api.sessionId === globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__ &&
          api.selected === expected.messageId && active.messageId === expected.messageId &&
          active.turn === expected.turn && active.seq === expected.seq &&
          globalThis.__DSHM_USER_BEFORE_DISMISS__?.() === true;
      })()`;
      const result = await this.controller.runJavaScript(script);
      if (result !== 'true' || !this.current(run, epoch) || this.closedOnce || !this.hostVisible ||
        !this.readyDoc || !this.bodyReady || this.mode !== DESKTOP_NATIVE_PLUGIN_MODE_USER_BEFORE ||
        this.sessionId !== session || this.assistantTargetJson !== target ||
        !this.acceptDocument(href) || this.controller.getUrl() !== href) { return; }
      this.closedOnce = true;
      this.onClose();
    } finally {
      if (this.current(run, epoch)) { this.userBeforePending = false; }
    }
  }

  /**
   * 文档开始注入：
   *   1) 模式写成字符串（settings / right-dock / main-panel / conversation-views / session-header /
   *      shell-overlay / native-menu / command-menu / sidebar-more / assistant-actions / action-card /
   *      hero-options / sidebar-session-details / sidebar-session-row / session-panel / composer-dock /
   *      composer-seats）；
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
    // 行内投影卡面的前景色交接：只在此形态注入，严格 #RRGGBB 或空串（失效时页面走根主题）。
    const rowForegroundRaw: string = this.rowProjectionMode() ? this.resolveRowProjectionForeground() : '';
    const rowForeground: string = /^#[0-9A-F]{6}$/.test(rowForegroundRaw) ? rowForegroundRaw : '';
    const rowForegroundAssignment: string = this.rowProjectionMode() ?
      `\n      globalThis.__DSHM_NATIVE_ROW_FOREGROUND__ = ${JSON.stringify(rowForeground)};` : '';
    // R265：只有 conversation-node + 上游显式 opt-in 才向页面宣告 file-row 宿主能力。
    const fileRowHostAssignment: string = this.fileRowHostEnabled?.() === true ?
      '\n      globalThis.__DSHM_NATIVE_FILE_ROW_HOST__ = true;' : '';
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
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_USER_IMAGES ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_USER_CONTENT ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_USER_ACTIONS ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT_NODE ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_NODE ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_VIEW ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_TOOL_NODE ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_NODE_LANE ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_TRAJECTORY_NODE ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_HERO_OPTIONS ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_SESSION_DETAILS ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_SESSION_ROW ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_SESSION_PANEL ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_DOCK ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_SEATS ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_INPUT_OVERLAY ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_APPROVAL_CARD ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_PLAN_REVIEW_ACTIONS ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_FORGE_REVIEW ?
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
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_USER_IMAGES ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_USER_CONTENT ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_USER_ACTIONS ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT_NODE ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_NODE ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_VIEW ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_TOOL_NODE ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_NODE_LANE ||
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
    const inputOverlayAnchorValue: string = hostMode === DESKTOP_NATIVE_PLUGIN_MODE_INPUT_OVERLAY &&
      this.sessionId.trim().length > 0 ? this.inputOverlayAnchorPayload(this.inputOverlayAnchor) : 'null';
    const inputOverlayAnchor: string = inputOverlayAnchorValue !== 'null' ?
      `if(window.location.origin===${overlayHostOrigin})globalThis.__DSHM_NATIVE_PLUGIN_INPUT_OVERLAY_ANCHOR__ = ${inputOverlayAnchorValue};` : '';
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
    // 插件管理器槽位：槽位 id 与目标键成对写入；任一缺失时不写，页面据此报错退兜底。
    const managerSlot: string = this.managerSlot.trim();
    const managerSlotTarget: string = this.managerSlotTarget.trim();
    const managerTabsOnlyRequest: boolean = hostMode === DESKTOP_NATIVE_PLUGIN_MODE_MANAGER_SLOT &&
      managerSlot === MANAGER_SLOT_TAB && this.managerSlotTabsOnly === true && managerSlotTarget.length === 0;
    const managerSlotAssignment: string = hostMode === DESKTOP_NATIVE_PLUGIN_MODE_MANAGER_SLOT &&
      managerSlot.length > 0 && (managerSlotTarget.length > 0 || managerTabsOnlyRequest) ?
      `globalThis.__DSHM_NATIVE_PLUGIN_MANAGER_SLOT__ = { slot: ${JSON.stringify(managerSlot)}, target: ` +
        `${JSON.stringify(managerSlotTarget)}, probe: ${this.managerSlotProbe && !managerTabsOnlyRequest ? 'true' : 'false'}, ` +
        `tabsOnly: ${managerTabsOnlyRequest ? 'true' : 'false'} };` : '';
    // 设置模式：宿主指定的原版分区 id（第三方 `settings.section`）。
    // 文档开始就写给页面，页面在首次渲染前就能选中它，不会"先落第一条再被切"。
    // R36：`@first` 哨兵不能写进页面全局——目录尚未到达，等 onSections 到达后再由 applyPresetSection 解析下发。
    const settingsPresetSection: string = this.presetSection.trim();
    const settingsSectionAssignment: string = hostMode === DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS &&
      settingsPresetSection.length > 0 && settingsPresetSection !== DESKTOP_PLUGIN_SETTINGS_FIRST_SECTION ?
      `globalThis.__DSHM_NATIVE_PLUGIN_SETTINGS_SECTION__ = ${JSON.stringify(settingsPresetSection)};` : '';
    // 页脚 / 侧栏槽位投影：把原生侧栏这一条的宽度（vp，等于页面 CSS px）写给页面，
    // 由页面钉到页脚块 / 槽位锚点上。宿主页仍按整窗宽布局（窄档侧栏会退成抽屉、
    // 目标块被移出屏），只有这一条的宽度跟着侧栏走。
    const sidebarWidthAssignment: string =
      (hostMode === DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_FOOTER ||
        hostMode === DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_SLOT) && this.sidebarFooterWidth > 0 ?
      `globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SIDEBAR_WIDTH__ = ${Math.round(this.sidebarFooterWidth)};` : '';
    // composer-seats：原生控件几何（viewport CSS px）写给页面；页面把对应槽锚点钉到这些矩形上。
    const composerSeatsAssignment: string = this.composerSeatsAssignment(hostMode);
    // 审批 / 计划评审的请求绑定：只在这两种形态注入，页面按同一把 key 与待处理交互对账。
    const requestKeyAssignment: string = (hostMode === DESKTOP_NATIVE_PLUGIN_MODE_APPROVAL_CARD ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_PLAN_REVIEW_ACTIONS) && this.pluginRequestKey.trim().length > 0 ?
      `globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_REQUEST_KEY__ = ${JSON.stringify(this.pluginRequestKey.trim())};` : '';
    const callIdAssignment: string = (hostMode === DESKTOP_NATIVE_PLUGIN_MODE_APPROVAL_CARD ||
      hostMode === DESKTOP_NATIVE_PLUGIN_MODE_PLAN_REVIEW_ACTIONS) && this.pluginCallId.trim().length > 0 ?
      `globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_CALL_ID__ = ${JSON.stringify(this.pluginCallId.trim())};` : '';
    // 侧栏槽位投影：把已校验的白名单槽位 id 写给页面；空串不写，页面据此不初始化投影。
    const sidebarSlotId: string = hostMode === DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_SLOT ?
      desktopSidebarSlotId(this.presetSidebarSlotId) : '';
    const sidebarSlotAssignment: string = sidebarSlotId.length > 0 ?
      `globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SLOT_ID__ = ${JSON.stringify(sidebarSlotId)};` : '';
    // 逐会话行槽位的真实会话绑定：只在"槽位 id 命中 row 槽位 + 会话 id 合法"时注入，
    // 页面据此把锚点限定在该会话行内（不注入 = 面板级槽位，行为与现在逐字一致）。
    const sidebarSlotSession: string = hostMode === DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_SLOT &&
      desktopSidebarSessionSlot(sidebarSlotId) ? desktopNativePluginSidebarSession(this.presetSidebarSlotSessionId) : '';
    const sidebarSlotSessionAssignment: string = sidebarSlotSession.length > 0 ?
      `globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SLOT_SESSION__ = ${JSON.stringify(sidebarSlotSession)};` : '';
    // 面板行工厂槽的真实面板 id：只在这两个工厂槽 + id 合法时注入。页面先按台账取该面板
    // 的真实标签，再只在那**一行**的面板按钮里取工厂包装；不注入就报 panel-unknown，
    // 绝不在整列里挑一个同名的官方面板行（那会把别人的图标画到本行）。
    const sidebarSlotPanel: string = hostMode === DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_SLOT &&
      desktopSidebarPanelFactorySlot(sidebarSlotId) ? desktopSidebarPanelId(this.presetSidebarSlotPanelId) : '';
    const sidebarSlotPanelAssignment: string = sidebarSlotPanel.length > 0 ?
      `globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SLOT_PANEL__ = ${JSON.stringify(sidebarSlotPanel)};` : '';
    const script: string = `if (window === window.top) { try {
      globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = ${mode};${rowForegroundAssignment}${fileRowHostAssignment}
      ${hostMode === 'shell-slots' && this.inspectorDocument() ?
        'if (location.origin === ' + JSON.stringify(this.origin) + ') globalThis.__DSHM_NATIVE_SHELL_INSPECTOR_ELIGIBLE__ = true;' : ''}
      ${this.directoryScript()}
      ${thirdPartyMenu}
      ${sessionAssignment}
      ${targetAssignment}
      ${assistantTargetAssignment}
      ${actionCardId}
      ${commandLeading}
      ${cordisAssignment}
      ${this.requestedPanelId ? this.mainPanelAssignment(hostMode) : ''}
      ${pluginConfigAssignment}
      ${managerSlotAssignment}
      ${sidebarSlotPanelAssignment}
      ${settingsSectionAssignment}
      ${sidebarWidthAssignment}
      ${composerSeatsAssignment}
      ${requestKeyAssignment}
      ${callIdAssignment}
      ${sidebarSlotAssignment}
      ${sidebarSlotSessionAssignment}
      ${inputOverlayAnchor}
      ${inputOverlayState}
      ${fileTarget}
      ${fileAction}
    } catch (err) {} }`;
    const item: ScriptItem = { script: script + '\n' + storageSignal + '\n' + this.userBeforeGuardScript(),
      scriptRules: ['*'] };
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
    if (this.mode === 'shell-bottom' || this.mode === 'shell-leading' || this.mode === 'shell-slots') {
      return `(() => {
        if (window !== window.top || location.origin !== ${JSON.stringify(this.origin)}) return '{}';
        const api = globalThis.__DSHM_NATIVE_PLUGIN_SURFACE__;
        if (api?.mode !== ${JSON.stringify(this.mode)} || typeof api.snapshot !== 'function') return '{}';
        const snap = api.snapshot();
        if (snap?.mode !== api.mode || snap.ready !== true) return '{}';
        if (api.mode === 'shell-slots') {
          const eligible = globalThis.__DSHM_NATIVE_SHELL_INSPECTOR_ELIGIBLE__ === true && snap.inspectorAvailable === true;
          return JSON.stringify({ready:true, mode:api.mode, sections:snap.sections?.slice(0,9),
            inspectorAvailable:eligible, inspectorOpen:eligible && snap.inspectorOpen === true,
            inspectorManual:eligible && snap.inspectorManual === true,
            viewportWidth:snap.viewportWidth,viewportHeight:snap.viewportHeight,height:snap.height,
            controls:eligible && Array.isArray(snap.controls) && snap.controls.length <= 3 ?
              snap.controls.map(r => ({kind:r.kind,rect:{x:r.rect.x,y:r.rect.y,width:r.rect.width,height:r.rect.height}})) : []});
        }
        return JSON.stringify({mode:snap.mode,slot:snap.slot,ready:true,registered:snap.registered,
          viewportWidth:snap.viewportWidth,viewportHeight:snap.viewportHeight,height:snap.height,
          controls:snap.controls?.slice(0,32)});
      })()`;
    }
    const earlySettings: boolean = this.mode === DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS && this.readyDoc === false;
    const manager: boolean = this.mode === DESKTOP_NATIVE_PLUGIN_MODE_MANAGER_SLOT;
    const managerTabsOnlyRequest: boolean = manager && this.managerSlotTabsOnly === true &&
      this.managerSlot.trim() === 'plugins.tab' && this.managerSlotTarget.trim().length === 0;
    const nodeMode: string = this.conversationNodeMode() ? this.mode : '';
    const panelMode: boolean = this.mode === DESKTOP_NATIVE_PLUGIN_MODE_SESSION_PANEL;
    const sidebarMode: boolean = this.mode === DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS ||
      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_GENERAL_EXTENSIONS;
    const userMode: string = this.userSlotMode() || this.mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_BEFORE ?
      this.mode : '';
    const expectedSession: string = nodeMode.length > 0 || panelMode || userMode.length > 0 ? this.sessionId : '';
    const origin: string = JSON.stringify(this.origin);
    const requireFileViewer: string = this.fileViewerMode() ? 'true' : 'false';
    const requireFileActions: string = this.fileActionsMode() ? 'true' : 'false';
    // R713：file-actions 全行透传图标；command-menu 只允许实际 candidate 阶段的 commandId 候选行透传，
    // popup 选项 / 审核确认 / 重试行在桥接层即剥离，不把 command 图标带到其它行；其它模式不生成此字段。
    // 网页与 ArkTS 解析使用同一有界 base64 正则（先限长），再要求载荷长度为 4 的倍数。
    const commandMenuSurface: boolean = this.commandMenuSurfaceMode();
    const iconDataGate: string = this.fileActionsMode() ? '' : (commandMenuSurface ?
      'value.mode === ' + JSON.stringify(DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_MENU) +
      ' && value.stage === ' + JSON.stringify(DESKTOP_COMMAND_MENU_STAGE_CANDIDATE) + ' &&\n' +
      '              typeof entry.commandId === "string" && entry.commandId.length > 0 &&\n' +
      '              ' : '');
    const fileActionIconDataAssign: string = (this.fileActionsMode() || commandMenuSurface) ?
      `var rawIconData = entry.iconData;
          if (${iconDataGate}typeof rawIconData === "string" && rawIconData.length > ${FILE_ACTION_ICON_DATA_PREFIX.length} &&
              rawIconData.length <= ${MAX_FILE_ACTION_ICON_DATA_CHARS} &&
              rawIconData.indexOf(${JSON.stringify(FILE_ACTION_ICON_DATA_PREFIX)}) === 0 &&
              (rawIconData.length - ${FILE_ACTION_ICON_DATA_PREFIX.length}) % 4 === 0 &&
              /^[A-Za-z0-9+/]+={0,2}$/.test(rawIconData.slice(${FILE_ACTION_ICON_DATA_PREFIX.length}))) {
            preparedMenuItem.iconData = rawIconData;
          }` : '';
    const commandStageAllowed: string = 'value.stage === ' +
      JSON.stringify(DESKTOP_COMMAND_MENU_STAGE_CANDIDATE) + ' || value.stage === ' +
      JSON.stringify(DESKTOP_COMMAND_MENU_STAGE_OPTIONS) + ' || value.stage === ' +
      JSON.stringify(DESKTOP_COMMAND_MENU_STAGE_CONFIRM);
    const commandStageField: string = commandMenuSurface ?
      '          stage: value.mode === ' + JSON.stringify(DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_MENU) +
      ' && (' + commandStageAllowed + ') ? value.stage : "",\n' : '';
    const requireInputOverlay: string = this.inputOverlayMode() ? 'true' : 'false';
    const requireApproval: string = this.approvalSurfaceMode() ? 'true' : 'false';
    const requireForge: string = this.forgeReviewMode() ? 'true' : 'false';
    const measureApproval: string = this.approvalSurfaceMode() ? 'true' : 'false';
    // generalInline 才测量原版通用内容的自然高度；其它模式脚本逐字保持原样。
    const measureInline: string = this.inlineMode() ? 'true' : 'false';
    // 行内投影卡同样要实测：页面给出骨架的自然高度，原生据此决定卡高。
    const measureRow: string = this.rowProjectionMode() ? 'true' : 'false';
    // R265：仅 file-row opt-in 的 conversation-node 快照探测原版 Modal（只读 DOM 查询，不新建 UI）；
    // 其它模式脚本逐字保持原样。
    const fileRowModalProbe: boolean = this.fileRowHostEnabled?.() === true;
    // 同源/顶层/精确 mode/session 的只读判据与 modal 探针并行，只在 opt-in 快照里透传 fileRowReady。
    const fileRowReadyField: string = fileRowModalProbe ?
      '          fileRowReady: window === window.top && location.origin === ' + origin + ' &&\n' +
      '            typeof value.fileRowReady === "boolean" && value.fileRowReady === true &&\n' +
      '            api.mode === ' + JSON.stringify(DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_NODE) + ' &&\n' +
      '            value.mode === ' + JSON.stringify(DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_NODE) + ' &&\n' +
      '            typeof api.sessionId === "string" && api.sessionId === expectedSession &&\n' +
      '            typeof value.sessionId === "string" && value.sessionId === expectedSession &&\n' +
      '            expectedSession.length > 0 && expectedSession.length <= ' + MAX_MENU_TARGET_ID_CHARS + ',\n' : '';
    const fileRowModalProbeScript: string = fileRowModalProbe ?
      '\n        var fileRowModalVisible = false;\n' +
      '        try { fileRowModalVisible = document.querySelector(' +
      JSON.stringify('[role="dialog"][aria-modal="true"]') + ') !== null; } catch (e) { fileRowModalVisible = false; }' : '';
    // 行内投影限幅（vp）：非法值退回 420，至少保留 1vp 让预检条能出现；与 rowProjectionMaxLimit 同口径。
    const rowMaxRaw: number = this.rowProjectionMaxHeight;
    const rowMaxWhole: number = Number.isFinite(rowMaxRaw) ? Math.floor(rowMaxRaw) : 420;
    const rowMaxLimit: number = rowMaxWhole < 1 ? 1 : (rowMaxWhole < 420 ? rowMaxWhole : 420);
    // 页脚投影同一套：内容自然高度由页面实测，原生据此决定宿主高度（0 = 槽位没有内容）。
    const measureFooter: string = this.sidebarFooterMode() ? 'true' : 'false';
    // 侧栏槽位投影同一套：原版槽位内容自然高度由页面实测，原生据此决定宿主高度。
    const measureSlot: string = this.sidebarSlotMode() ? 'true' : 'false';
    const slotId: string = this.sidebarSlotMode() ? desktopSidebarSlotId(this.presetSidebarSlotId) : '';
    // 工厂槽的真实包装属性是 `data-slot-factory`（`data-slot` 对它们永远为空），
    // 面板行工厂还必须先按注入的面板 id 锁到唯一一行，量到的才是**本行**的高度。
    const slotSelector: string = slotId.length === 0 ? '' :
      (desktopSidebarPanelFactorySlot(slotId)
        ? '[data-slot-factory="' + slotId + '"]' : '[data-slot="' + slotId + '"]');
    const empty: string = JSON.stringify({ ready: false, sections: [], selected: "", closeRequested: false,
      menuOpen: false, stage: "", menuItems: [], overlayVisible: false, overlayInteractive: false,
      overlayCloseRequested: false, error: "",
      attachmentRequested: false, commandDraftKind: "", commandDraftText: "", commandDraftContinue: false,
      sessionId: "", sidebarAction: "", sidebarPrompt: "",
      dockTabMenuId: "", contentHeight: 0, revision: -1, insertText: "", insertStart: -1, insertEnd: -1,
      chatBodySlotCount: 0, chatBodySlotNames: [], sidebarSlots: [], composerSeatContribution: false,
      composerDockHeight: 0, heroFrameContribution: false });
    return `(function () {
      try {
        if (window.location.origin !== ${origin}) {
          return ${JSON.stringify(empty)};
        }
        // 原生调用方已按槽位校验目标格式；页面的注入请求及本次快照必须同时与它相符。
        var manager = ${manager};
        if (manager) {
          var slotRequest = globalThis.__DSHM_NATIVE_PLUGIN_MANAGER_SLOT__;
          var requestSlot = ${JSON.stringify(manager ? this.managerSlot : '')};
          var requestTarget = ${JSON.stringify(manager ? this.managerSlotTarget : '')};
          var requestProbe = ${manager && this.managerSlotProbe === true && !managerTabsOnlyRequest};
          var requestTabsOnly = ${manager && this.managerSlotTabsOnly === true ? 'true' : 'false'};
          if (window !== window.top || globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ !== 'plugin-manager-slot' ||
              !slotRequest || !requestSlot ||
              (requestTabsOnly ? (requestSlot !== 'plugins.tab' || requestTarget.length !== 0)
                : (requestTarget.length === 0 || requestTarget.length > 256)) ||
              slotRequest.slot !== requestSlot || slotRequest.target !== requestTarget || slotRequest.probe !== requestProbe ||
              (slotRequest.tabsOnly === true) !== requestTabsOnly ||
              (requestSlot === 'plugins.item.control' && (requestTarget !== 'cards' || requestProbe || requestTabsOnly))) {
            return ${JSON.stringify(empty)};
          }
        }
        var earlyUser = ${this.readyDoc === false && userMode.length > 0};
        if (earlyUser && (window !== window.top ||
            globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ !== ${JSON.stringify(userMode)})) return ${JSON.stringify(empty)};
        var earlySettings = ${earlySettings};
        if (earlySettings && (window !== window.top ||
            globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ !== "settings")) return ${JSON.stringify(empty)};
        var api = globalThis.__DSHM_NATIVE_PLUGIN_SURFACE__;
        if (!api || (earlySettings && api.mode !== "settings") || typeof api.snapshot !== "function" ||
            (manager && api.mode !== 'plugin-manager-slot') ||
            (earlyUser && api.mode !== ${JSON.stringify(userMode)}) ||
            (${requireFileViewer} && api.mode !== "file-viewer") ||
            (${this.inputTriggerMode() ? 'true' : 'false'} && api.mode !== "input-trigger-menu") ||
            (${requireInputOverlay} && api.mode !== "input-overlay") ||
            (${measureFooter} && api.mode !== "sidebar-footer") ||
            (${requireApproval} && api.mode !== "approval-card" && api.mode !== "plan-review-actions") ||
            (${requireForge} && api.mode !== "forge-review") ||
            (${measureSlot} && api.mode !== "sidebar-slot") ||
            (${requireFileActions} && api.mode !== "file-actions")) {
          return ${JSON.stringify(empty)};
        }
        var value = api.snapshot();
        if (!value || typeof value !== "object" || (earlySettings &&
            (value.mode !== "settings" || value.ready !== true || value.error || value.closeRequested ||
             !Array.isArray(value.sections) || value.sections.length === 0))) {
          return ${JSON.stringify(empty)};
        }
        if (manager && (value.mode !== 'plugin-manager-slot' || value.slot !== requestSlot ||
            value.target !== requestTarget || value.probe !== requestProbe ||
            (value.tabsOnly === true) !== requestTabsOnly)) return ${JSON.stringify(empty)};
        if (manager && value.mode === 'plugin-manager-slot' && value.ready !== true &&
            (value.error === '' || value.error === 'plugin-manager-slot-pending' ||
             value.error === 'plugin-manager-slot-empty' || value.error === 'plugin-manager-slot-detail-missing')) {
          // 原版插件管理面板仍在加载（真实骨架屏 [data-plugin-loading] / inert / 探针同步标记，不按文案判断）：
          // 加载期的空 / 缺详情只是临时态，按 pending 继续等待，不改宿主静态件也不误判为空；
          // 仅真实探针认同步标记，且只限上述非硬错误。
          var loadingPanel = null;
          try {
            var managerPanels = document.querySelectorAll('[data-global-panel] [data-slot="main"][data-plugin="@deepseek-ai/dsh-client-ui-plugin-manager"] > [data-plugin-panel]');
            if (managerPanels.length === 1) {
              loadingPanel = managerPanels[0].querySelector('[data-plugin-loading]') ||
                managerPanels[0].closest('[inert]') ||
                (requestProbe && managerPanels[0].querySelector('[data-dshm-client-syncing="true"]'));
            }
          } catch (managerLoadingError) { loadingPanel = null; }
          if (loadingPanel) {
            value.ready = false;
            value.error = 'plugin-manager-slot-pending';
            value.contentHeight = 0;
          }
        }
        // 注册探针没有 assistant-step 内容时 ready 仍为 false。只按桥模式和精确会话转发注册。
        var nodeMode = ${JSON.stringify(nodeMode)};
        var expectedSession = ${JSON.stringify(expectedSession)};
        var exactSession = expectedSession.length > 0 && expectedSession.length <= ${MAX_MENU_TARGET_ID_CHARS} &&
          value.sessionId === expectedSession;
        if (nodeMode && (!exactSession || api.mode !== nodeMode || value.mode !== nodeMode ||
            api.sessionId !== expectedSession)) return ${JSON.stringify(empty)};
        var userMode = ${JSON.stringify(userMode)};
        var userWidth = 0, userHeight = 0, userActionHeld = false;
        if (userMode) {
          var target = JSON.parse(${JSON.stringify(this.assistantTargetJson)});
          if (!exactSession || api.mode !== userMode || value.mode !== userMode || api.sessionId !== expectedSession ||
              !target.messageId || api.selected !== target.messageId || value.messageId !== target.messageId ||
              value.selected !== target.messageId || value.turn !== target.turn || value.seq !== target.seq) {
            return ${JSON.stringify(empty)};
          }
          if (value.ready === true && value.registered === true && !value.error &&
              Number.isFinite(value.userSlotWidth) && value.userSlotWidth > 0 &&
              Number.isFinite(value.userSlotHeight) && value.userSlotHeight > 0) {
            userWidth = Math.min(900, Math.ceil(value.userSlotWidth));
            userHeight = Math.min(720, Math.ceil(value.userSlotHeight));
            if (userMode === 'user-actions' && typeof document !== 'undefined' && document.querySelector) {
              var userActionRow = document.querySelector('[data-dshm-native-user-slot-visible]');
              if (userActionRow && userActionRow.getAttribute('data-dshm-native-user-slot-visible') === target.messageId &&
                  userActionRow.getAttribute('data-dshm-native-plugin-session') === expectedSession) {
                userActionHeld = !!userActionRow.querySelector('[data-action-ongoing]') ||
                  (document.hasFocus() && userActionRow.contains(document.activeElement));
              }
            }
          }
        }
        var laneBound = nodeMode === 'node-lane' &&
          value.nodeAnchorSessionId === expectedSession && typeof value.nodeGeometryVersion === 'string' &&
          value.nodeGeometryVersion.length > 0 && value.nodeGeometryVersion.length <= 64;
        var anchored = laneBound && value.ready === true;
        var measured = laneBound && (!value.error || value.error === 'assistant-actions-empty') &&
          Array.isArray(value.nodeBeforeSizes) && value.nodeBeforeSizes.length <= 32;
        var panel = ${panelMode} && exactSession && globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ === 'session-panel';
        var sidebar = ${sidebarMode} && value.mode === ${JSON.stringify(this.mode)};
        var list = Array.isArray(value.sections) ? value.sections : [];
        var sections = [];
        for (var i = 0; i < list.length && sections.length < ${MAX_SECTIONS}; i++) {
          var row = list[i];
          if (!row || typeof row !== "object") { continue; }
          var id = typeof row.id === "string" ? row.id : "";
          if (!id) { continue; }
          sections.push({ id: id, label: typeof row.label === "string" ? row.label : "",
            before: value.mode === 'settings' && typeof row.before === 'string' && row.before.length <= 48 ?
              row.before : undefined });
        }
        var domainRegistry = null;
        var domainRegistryMode = ${this.mode === DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS ? 'true' : 'false'};
        if (sidebar && domainRegistryMode && value.domainRegistry && typeof value.domainRegistry === "object" &&
            value.domainRegistry.ready === true && Array.isArray(value.domainRegistry.slots)) {
          domainRegistry = [];
          for (var d = 0; d < value.domainRegistry.slots.length && d < 17; d++) {
            var ds = value.domainRegistry.slots[d];
            if (!ds || typeof ds !== "object" || typeof ds.slot !== "string" || ds.slot.length === 0 ||
                ds.slot.length > 64 || ds.slot === "connector.account") continue;
            if (domainRegistry.some(r => r.slot === ds.slot)) continue;
            if (!Array.isArray(ds.keys) || ds.keys.length > 64) continue;
            var dkeys = [];
            for (var k = 0; k < ds.keys.length; k++) {
              if (typeof ds.keys[k] === "string" && ds.keys[k].length > 0 &&
                  ds.keys[k].length <= 256) {
                dkeys.push(ds.keys[k]);
              }
            }
            var dcount = typeof ds.count === "number" && isFinite(ds.count) && ds.count >= 0 ?
              Math.min(1024, Math.floor(ds.count)) : 0;
            domainRegistry.push({ slot: ds.slot, count: dcount, keys: dkeys });
          }
        }
        var menuList = Array.isArray(value.menuItems) ? value.menuItems : [];
        var menuItems = [];
        for (var j = 0; j < menuList.length && menuItems.length < ${MAX_MENU_ITEMS}; j++) {
          var entry = menuList[j];
          if (!entry || typeof entry !== "object") { continue; }
          var itemId = typeof entry.id === "string" ? entry.id : "";
          if (!itemId) { continue; }
          var preparedMenuItem = {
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
            iconKey: typeof entry.iconKey === "string" ? entry.iconKey : "",
            beforeBuiltinId: typeof entry.beforeBuiltinId === "string" &&
              /^[a-z][a-z0-9./-]{0,47}$/.test(entry.beforeBuiltinId) ? entry.beforeBuiltinId : undefined,
            afterBuiltinId: typeof entry.afterBuiltinId === "string" &&
              /^[a-z][a-z0-9./-]{0,47}$/.test(entry.afterBuiltinId) ? entry.afterBuiltinId : undefined,
            afterContent: entry.afterContent === true ? true : undefined
          };
          ${fileActionIconDataAssign}
          menuItems.push(preparedMenuItem);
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
        if (manager && value.ready === true && !value.error && !value.closeRequested &&
            Number.isSafeInteger(value.contentHeight) && value.contentHeight > 0 &&
            value.contentHeight <= ${MAX_MANAGER_SLOT_HEIGHT}) {
          contentHeight = value.contentHeight;
        }
        // R26-2：探针逐出口贡献掩码。与页面 client.js 的 pluginManagerSlotProbeElements 同一 DOM 口径
        // （[data-slot] 出口 + [data-slot-item] 内容判定），但分别记录四个出口 → bit0 item / bit1 actions /
        // bit2 badge / bit3 section，让宿主只挂真正有贡献的真实槽位（空槽不再各起一份整页 WebView）。
        // 只读 DOM，不改页面；任何不确定（详情根缺失 / 异常 / 算出 0 但有高度）都回 15 保守放行旧行为。
        var managerConfigRows = '';
        // 同一轮快照只扫描一次 bundle 详情根：配置行清单与贡献掩码共用这一份 DOM 查询。
        var probeDetailKey = manager && requestProbe && requestTarget.indexOf('bundle:') === 0 ?
          requestTarget.slice(7) : '';
        var probeBundleDetail = null;
        var probeBundleDetailMatches = 0;
        if (probeDetailKey.length > 0) {
          try {
            var probeBundleDetails = document.querySelectorAll('[data-plugin-detail]');
            for (var pb = 0; pb < probeBundleDetails.length; pb++) {
              if (probeBundleDetails[pb].getAttribute('data-plugin-detail') === probeDetailKey) {
                if (probeBundleDetail === null) probeBundleDetail = probeBundleDetails[pb];
                probeBundleDetailMatches++;
              }
            }
          } catch (bundleDetailError) {
            probeBundleDetail = null;
            probeBundleDetailMatches = 0;
          }
        }
        (function () {
          try {
            if (!manager || !requestProbe || requestTarget.indexOf('bundle:') !== 0) return;
            var detail = probeBundleDetail;
            if (!detail || probeBundleDetailMatches !== 1) return;
            var containers = detail.querySelectorAll('[data-plugin-rows]');
            if (containers.length !== 1) return;
            var rows = containers[0].querySelectorAll('li[data-dshm-plugin-row-id]');
            if (rows.length > 128) return;
            var idPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
            var ids = [];
            var idCounts = Object.create(null);
            for (var j = 0; j < rows.length; j++) {
              var firstId = rows[j].getAttribute('data-dshm-plugin-row-id');
              if (!firstId || !idPattern.test(firstId)) continue;
              if (idCounts[firstId] === undefined) {
                idCounts[firstId] = 1;
              } else {
                idCounts[firstId] = idCounts[firstId] + 1;
              }
            }
            for (var m = 0; m < rows.length; m++) {
              var row = rows[m];
              var rowId = row.getAttribute('data-dshm-plugin-row-id');
              if (!rowId || !idPattern.test(rowId)) continue;
              if (idCounts[rowId] !== 1) continue;
              var buttons = row.querySelectorAll(':scope > div > div > button[type="button"][aria-label]');
              if (buttons.length !== 1) continue;
              var button = buttons[0];
              if (button.tagName !== 'BUTTON' || button.disabled || button.hasAttribute('disabled') || button.getAttribute('aria-disabled') === 'true') continue;
              var ariaLabel = button.getAttribute('aria-label') || '';
              if (ariaLabel.trim().length === 0) continue;
              var openToken = false;
              for (var k = 0; k < button.classList.length; k++) {
                var token = button.classList[k];
                if (typeof token === 'string' && token.endsWith('_rowOpen')) openToken = true;
              }
              if (!openToken) continue;
              if (button.closest('[hidden],[inert],[aria-hidden="true"]')) continue;
              ids.push(rowId);
            }
            var text = JSON.stringify(ids);
            if (text.length > 8192) return;
            managerConfigRows = text;
          } catch (e) {
            managerConfigRows = '';
          }
        })();
        var contributionMask = 0;
        if (manager && requestProbe && contentHeight > 0) {
          try {
            var probeDetail = null;
            if (requestTarget.indexOf('item:') === 0) {
              probeDetail = document.querySelector('[data-plugin-item-detail="' + requestTarget.slice(5) + '"]');
            } else if (requestTarget.indexOf('row:') === 0 && requestTarget.indexOf('#') > 4) {
              var probeRowTarget = requestTarget.slice(4);
              var probeRowDetails = document.querySelectorAll('[data-plugin-row-detail]');
              var probeRowMatch = null;
              var probeRowMatches = 0;
              for (var pr = 0; pr < probeRowDetails.length; pr++) {
                if (probeRowDetails[pr].getAttribute('data-plugin-row-detail') === probeRowTarget) {
                  probeRowMatch = probeRowDetails[pr];
                  probeRowMatches++;
                }
              }
              if (probeRowMatches === 1) probeDetail = probeRowMatch;
            } else if (requestTarget.indexOf('bundle:') === 0) {
              if (probeBundleDetailMatches === 1) probeDetail = probeBundleDetail;
            }
            if (!probeDetail) {
              contributionMask = 15;
            } else {
              var probeIgnored = function (node) {
                if (!node) return true;
                var tag = typeof node.tagName === 'string' ? node.tagName.toUpperCase() : '';
                if (tag === 'STYLE' || tag === 'SCRIPT' || tag === 'TEMPLATE') return true;
                try {
                  if (node.hidden === true) return true;
                  if (typeof node.getAttribute === 'function' &&
                    (node.getAttribute('hidden') !== null || node.getAttribute('data-slot') !== null ||
                     node.getAttribute('data-slot-item') !== null)) return true;
                } catch (ignoredError) {}
                return false;
              };
              var probeHasContent = function (node) {
                if (!node) return false;
                var text = typeof node.textContent === 'string' ? node.textContent : '';
                if (text.trim().length > 0) return true;
                var elements = [];
                try {
                  elements = typeof node.querySelectorAll === 'function' ? node.querySelectorAll('*') :
                    (node.children ? node.children : []);
                } catch (contentError) { elements = node.children ? node.children : []; }
                for (var ei = 0; ei < elements.length; ei++) {
                  if (!probeIgnored(elements[ei])) return true;
                }
                return false;
              };
              var probeOutlet = function (root, slotName) {
                if (!root) return null;
                try { return root.querySelector('[data-slot="' + slotName + '"]'); } catch (outletError) { return null; }
              };
              var probeOutletItems = function (outlet) {
                if (!outlet) return [];
                var items = [];
                try { items = Array.prototype.slice.call(outlet.querySelectorAll('[data-slot-item]')); } catch (itemsError) { items = []; }
                var resolved = [];
                if (items.length > 0) {
                  for (var ii = 0; ii < items.length; ii++) {
                    var item = items[ii];
                    if (!probeHasContent(item)) continue;
                    var itemChildren = item.children ? item.children : [];
                    if (itemChildren.length === 0) { resolved.push(item); continue; }
                    for (var ci = 0; ci < itemChildren.length; ci++) resolved.push(itemChildren[ci]);
                  }
                  return resolved;
                }
                var direct = outlet.children ? outlet.children : [];
                for (var di = 0; di < direct.length; di++) {
                  if (probeHasContent(direct[di])) resolved.push(direct[di]);
                }
                return resolved;
              };
              var probeConfig = probeDetail.querySelector('[data-plugin-config]');
              var probeIsBundle = requestTarget.indexOf('bundle:') === 0;
              var probeIsRow = requestTarget.indexOf('row:') === 0;
              var probeSlots = [probeIsRow ? 'plugins.row.config' : 'plugins.item',
                'plugins.detail.actions', 'plugins.detail.badge', 'plugins.detail.section'];
              var probeRoots = [probeConfig, probeDetail, probeDetail, probeDetail];
              var probeBits = [1, 2, 4, 8];
              for (var ps = 0; ps < probeSlots.length; ps++) {
                var outlet = probeOutlet(probeRoots[ps], probeSlots[ps]);
                if (probeIsRow || probeIsBundle) {
                  // row 与 bundle 同口径：四个出口只认真实内容，缺出口 / 空出口不置位。
                  if (outlet !== null && probeOutletItems(outlet).length > 0) contributionMask |= probeBits[ps];
                  continue;
                }
                // item 的官方正文槽在 [data-plugin-config] 存在时会整段呈现该配置容器（locate 的
                // 既有退化），只要详情已确认就保留这一份；actions / badge / section 出口缺失时
                // 仍可能量到内容，按「未知」保守置位。
                if (probeBits[ps] === 1) { contributionMask |= 1; continue; }
                if (outlet !== null) {
                  if (probeOutletItems(outlet).length > 0) contributionMask |= probeBits[ps];
                } else {
                  contributionMask |= probeBits[ps];
                }
              }
            }
          } catch (probeMaskError) {
            contributionMask = 15;
          }
          if (typeof contributionMask !== 'number' || !isFinite(contributionMask) ||
            Math.floor(contributionMask) !== contributionMask || contributionMask <= 0 || contributionMask > 15) {
            contributionMask = 15;
          }
        }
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
            var rowLimit = ${rowMaxLimit};
            var rowScrollApplied = rowMarker.getAttribute('data-dshm-native-row-scroll') === 'true';
            var rowRectHeight = rowMarker.getBoundingClientRect().height;
            var rowScrollHeight = rowMarker.scrollHeight;
            var rowHeight = Math.ceil(Math.max(rowRectHeight,
              typeof rowScrollHeight === 'number' && isFinite(rowScrollHeight) ? rowScrollHeight : 0));
            if (isFinite(rowHeight) && rowHeight > 0) {
              contentHeight = Math.min(rowHeight, ${MAX_INLINE_CONTENT_HEIGHT});
            }
            // 超出上限时把骨架自身切成可滚视口（原本 fixed + overflow:hidden 会把多出的内容直接裁掉）；
            // 未超出时撤回内联样式，保留原版原位形态；每拍按当前限幅值幂等校正。
            try {
              if (rowHeight > rowLimit) {
                if (!rowScrollApplied) { rowMarker.setAttribute('data-dshm-native-row-scroll', 'true'); }
                rowMarker.style.setProperty('max-height', rowLimit + 'px', 'important');
                rowMarker.style.setProperty('overflow-y', 'auto', 'important');
                rowMarker.style.setProperty('overflow-x', 'hidden', 'important');
              } else if (rowScrollApplied) {
                rowMarker.removeAttribute('data-dshm-native-row-scroll');
                rowMarker.style.removeProperty('max-height');
                rowMarker.style.removeProperty('overflow-y');
                rowMarker.style.removeProperty('overflow-x');
              }
            } catch (_) {}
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
        if (${measureApproval} && value.ready === true) {
          // 只量我们已经验证并露出的那一个容器；页面还没挂可见属性时按同一口径回退到
          // 原版卡根 / 动作条父容器，读数仍然是"这一份请求"的正文。
          var approvalMarker = document.querySelector('[data-dshm-native-approval-visible]') ||
            document.querySelector('[data-dshm-native-plan-review-actions-visible]');
          if (!approvalMarker) {
            if (value.mode === "approval-card") {
              approvalMarker = document.querySelector('[data-approval-key]');
            } else if (value.mode === "plan-review-actions") {
              var actionAnchor = document.querySelector('[data-slot="conversation.plan-review.actions"]');
              approvalMarker = actionAnchor && actionAnchor.parentElement ? actionAnchor.parentElement : null;
            }
          }
          if (approvalMarker) {
            var approvalRect = approvalMarker.getBoundingClientRect();
            var approvalHeight = Math.ceil(approvalRect.height);
            if (isFinite(approvalHeight) && approvalHeight > 0) {
              contentHeight = Math.min(approvalHeight, ${MAX_INLINE_CONTENT_HEIGHT});
            }
          }
        }
        if (${measureSlot} && value.ready === true && ${JSON.stringify(slotSelector)}.length > 0) {
          // 原版 renderer 的真实锚点：[data-slot="<slotId>"]。内容 / props / 上下文
          // 全由原版在侧栏实际位置渲染，这里只量它的自然高度。
          var slotMarker = document.querySelector(${JSON.stringify(slotSelector)});
          if (slotMarker) {
            var slotRect = slotMarker.getBoundingClientRect();
            var slotHeight = Math.ceil(slotRect.height);
            if (isFinite(slotHeight) && slotHeight > 0) {
              contentHeight = Math.min(slotHeight, ${MAX_INLINE_CONTENT_HEIGHT});
            }
          }
        }
        var sidebarSlotList = Array.isArray(value.sidebarSlots) ? value.sidebarSlots : [];
        var sidebarSlots = [];
        for (var k = 0; k < sidebarSlotList.length && sidebarSlots.length < ${DESKTOP_SIDEBAR_SLOT_IDS.length}; k++) {
          var sidebarSlot = sidebarSlotList[k];
          if (typeof sidebarSlot === "string" && sidebarSlot.length > 0 && sidebarSlots.indexOf(sidebarSlot) < 0) {
            sidebarSlots.push(sidebarSlot);
          }
        }${fileRowModalProbeScript}
        var managerTabsProjection = (function () {
          if (!manager || requestProbe || !(requestSlot === "plugins.tab" ||
              (requestSlot === "plugins.item.control" && requestTarget === "cards")) ||
              value.managerTabsReady !== true || !Array.isArray(value.managerTabs)) {
            return { tabs: [], ready: false };
          }
          var rows = value.managerTabs;
          var tabsOut = [];
          var seenIds = [];
          var reservedIds = ["installed"];
          for (var ti = 0; ti < rows.length && tabsOut.length < ${MAX_MANAGER_TABS}; ti++) {
            var row = rows[ti];
            if (!row || typeof row !== "object" || typeof row.id !== "string") continue;
            var tabId = row.id;
            if (tabId.length === 0 || tabId.length > ${MAX_MANAGER_TAB_ID_CHARS} || tabId.trim() !== tabId) continue;
            var badId = false;
            for (var ci = 0; ci < tabId.length; ci++) {
              var idCode = tabId.charCodeAt(ci);
              if (idCode <= 0x20 || idCode === 0x7f || idCode === 0xa0 || idCode === 0x1680 ||
                  (idCode >= 0x2000 && idCode <= 0x200a) ||
                  idCode === 0x2028 || idCode === 0x2029 || idCode === 0x202f || idCode === 0x205f || idCode === 0x3000 ||
                  (idCode >= 0x200b && idCode <= 0x200f) || (idCode >= 0x202a && idCode <= 0x202e) ||
                  (idCode >= 0x2060 && idCode <= 0x206f) || idCode === 0xfeff) { badId = true; break; }
            }
            if (badId || reservedIds.indexOf(tabId) >= 0 || seenIds.indexOf(tabId) >= 0) continue;
            seenIds.push(tabId);
            var rawLabel = typeof row.label === "string" ? row.label : "";
            var cleanLabel = "";
            for (var li = 0; li < rawLabel.length && cleanLabel.length < ${MAX_MANAGER_TAB_LABEL_CHARS}; li++) {
              var labelCode = rawLabel.charCodeAt(li);
              if (labelCode < 0x20 || labelCode === 0x7f || (labelCode >= 0x200b && labelCode <= 0x200f) ||
                  (labelCode >= 0x202a && labelCode <= 0x202e) || (labelCode >= 0x2060 && labelCode <= 0x206f) ||
                  labelCode === 0xfeff) continue;
              cleanLabel += rawLabel.charAt(li);
            }
            cleanLabel = cleanLabel.trim();
            if (cleanLabel.length === 0) cleanLabel = tabId;
            tabsOut.push({ id: tabId, label: cleanLabel });
          }
          return { tabs: tabsOut, ready: true };
        })();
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
${commandStageField}          menuItems: menuItems,
          overlayVisible: value.overlayVisible === true${fileRowModalProbe ? ' || fileRowModalVisible' : ''},
          overlayInteractive: value.overlayInteractive === true${fileRowModalProbe ? ' || fileRowModalVisible' : ''},
${fileRowReadyField}${fileRowModalProbe ? '          overlayCloseRequested: value.overlayCloseRequested === true,\n' : ''}          overlayActionRegions: overlayActionRegions,
          error: typeof value.error === "string" ? value.error : "",
          status: typeof value.status === "string" ? value.status : "",
          children: Number.isSafeInteger(value.children) ? value.children : 0,
          attachmentRequested: value.attachmentRequested === true,
          commandDraftKind: typeof value.commandDraftKind === "string" ? value.commandDraftKind : "",
          commandDraftText: typeof value.commandDraftText === "string" ? value.commandDraftText : null,
          commandDraftContinue: value.commandDraftContinue === true,
          commandSearch: value.commandSearch && typeof value.commandSearch === "object" &&
            typeof value.commandSearch.query === "string" && typeof value.commandSearch.placeholder === "string" &&
            value.commandSearch.query.length <= ${MAX_COMMAND_SEARCH_CHARS} &&
            value.commandSearch.placeholder.length <= ${MAX_COMMAND_SEARCH_CHARS}
            ? { query: value.commandSearch.query, placeholder: value.commandSearch.placeholder,
                highlightSupported: value.commandSearch.highlightSupported === true ? true : undefined,
                activeRowId: (typeof value.commandSearch.activeRowId === "string" &&
                  value.commandSearch.activeRowId.length <= ${MAX_COMMAND_SEARCH_ACTIVE_ROW_CHARS})
                  ? value.commandSearch.activeRowId : undefined } : null,
          sessionId: typeof value.sessionId === "string" ? value.sessionId : null,
          sidebarAction: typeof value.sidebarAction === "string" ? value.sidebarAction : "",
          sidebarPrompt: typeof value.sidebarPrompt === "string" ? value.sidebarPrompt : "",
          dockTabMenuId: typeof value.dockTabMenuId === "string" ? value.dockTabMenuId : "",
          contentHeight: contentHeight,
          contributionMask: contributionMask,
          managerConfigRows: managerConfigRows,
          managerTabs: managerTabsProjection.tabs,
          managerTabsReady: managerTabsProjection.ready,
          revision: Number.isSafeInteger(value.revision) ? value.revision : -1,
          insertText: typeof value.insertText === "string" ? value.insertText : "",
          insertStart: Number.isSafeInteger(value.insertStart) ? value.insertStart : -1,
          insertEnd: Number.isSafeInteger(value.insertEnd) ? value.insertEnd : -1,
          chatBodySlotNames: Array.isArray(value.chatBodySlotNames)
            ? value.chatBodySlotNames.slice(0, ${MAX_CHAT_BODY_SLOTS}).filter((n) => typeof n === "string") : [],
          userSlotWidth: userWidth, userSlotHeight: userHeight, userActionHeld: userActionHeld,
          seatNodes: nodeMode && Array.isArray(value.seatNodes) ? value.seatNodes.slice(0, ${MAX_SEAT_NODES})
            .filter(r => r && typeof r.kind === "string" && r.kind.length <= 64 &&
              typeof r.slot === "string" && r.slot.length <= 128 && typeof r.nodeKey === "string" && r.nodeKey.length <= 512)
            .map(r => ({kind: r.kind, slot: r.slot, nodeKey: r.nodeKey})) : [],
          seatSlotNames: nodeMode && Array.isArray(value.seatSlotNames) ? value.seatSlotNames.slice(0, ${MAX_CHAT_BODY_SLOTS})
            .filter(r => r && typeof r.kind === "string" && r.kind.length <= 64 && typeof r.name === "string" && r.name.length <= 128)
            .map(r => ({kind: r.kind, name: r.name})) : [],
          nodeAnchors: anchored && Array.isArray(value.nodeAnchors) ? value.nodeAnchors.slice(0, 32)
            .filter(r => r && typeof r.key === "string" && r.key.length > 0 && r.key.length <= 512 &&
              Number.isFinite(r.x) && Number.isFinite(r.y) && Number.isFinite(r.width) && Number.isFinite(r.height) &&
              r.width > 0 && r.height > 0)
            .map(r => ({key: r.key, x: r.x, y: r.y, width: r.width, height: r.height, turn: r.turn, seq: r.seq,
              contentHeight: Number.isFinite(r.contentHeight) && r.contentHeight > 0 ? r.contentHeight : undefined})) : [],
          nodeBeforeSizes: measured ? value.nodeBeforeSizes.map(r =>
            ({ key:r.key, turn:r.turn, seq:r.seq, width:r.width, height:r.height })) : [],
          nodeAnchorSessionId: anchored || measured ? expectedSession : "",
          nodeGeometryVersion: anchored || measured ? value.nodeGeometryVersion : "",
          details: panel && value.details === true,
          fold: panel && value.fold === true,
          sidebarPanelSlots: sidebar && Array.isArray(value.sidebarPanelSlots) ? value.sidebarPanelSlots.slice(0, 32)
            .filter(r => r && typeof r.panelId === "string" && r.panelId.length <= 96 &&
              typeof r.label === "string" && r.label.length > 0 && r.label.length <= ${MAX_SECTION_LABEL_CHARS} &&
              r.panelId === r.panelId.trim() && (r.icon === true || r.trailing === true ||
                r.panelId === 'dshm-device-control' || r.panelId === 'dshm-floating-ball'))
            .map(r => ({panelId: r.panelId, icon: r.icon === true, trailing: r.trailing === true, label: r.label})) : [],
          requestKey: typeof value.requestKey === "string" ? value.requestKey : "",
          callId: typeof value.callId === "string" ? value.callId : "",
          registered: value.registered === true,
          expired: value.expired === true,
          sidebarSlots: sidebarSlots,
          forgeReview: value.forgeReview === true,
          domainRegistryAvailable: domainRegistry !== null,
          domainRegistry: domainRegistry === null ? [] : domainRegistry,
          seats: (${desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_SEATS ? 'true' : 'false'}) && Array.isArray(value.seats)
            ? value.seats.slice(0, ${MAX_COMPOSER_SEATS}).filter((entry) => !!entry && typeof entry === "object") : [],
          composerSeatContribution: value.composerSeatContribution === true,
          composerDockHeight: (${requireInputOverlay} && typeof value.composerDockHeight === "number" &&
            isFinite(value.composerDockHeight) && value.composerDockHeight > 0)
            ? Math.min(${MAX_COMPOSER_DOCK_HEIGHT}, value.composerDockHeight) : 0,
          heroFrameContribution: value.heroFrameContribution === true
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

  /** 同源节点文档也要提前握手，避免子资源失败时永远等不到 pageEnd。 */
  private earlySurfaceMode(): boolean {
    return this.mode === DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS || this.managerCardsMode() ||
      ((this.mode === 'node-lane' || this.mode === 'conversation-node') && this.sessionId.trim().length > 0) ||
      ((this.userSlotMode() || this.mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_BEFORE) &&
        this.sessionId.trim().length > 0 && this.assistantTargetId.length > 0 &&
        this.assistantTargetJson.length > 0);
  }

  private beginSurfaceHandshake(href: string): void {
    if (!this.earlySurfaceMode() || !this.alive || !this.controllerAttached ||
      this.readyDoc || this.surfaceState !== STATE_LOADING || !this.acceptDocument(href)) { return; }
    const run: number = this.revision;
    const epoch: number = this.documentEpoch;
    const serial: number = this.surfaceHandshakeSerial;
    this.surfaceHandshakeDeadline = Date.now() + this.navigationTimeout();
    this.surfaceHandshakeTimer = setTimeout((): void => {
      this.probeSurfaceBridge(run, epoch, serial).catch((): void => {});
    }, 120);
  }

  private cancelSurfaceHandshake(): void {
    this.surfaceHandshakeSerial++;
    if (this.surfaceHandshakeTimer >= 0) { clearTimeout(this.surfaceHandshakeTimer); }
    this.surfaceHandshakeTimer = -1;
    this.surfaceHandshakeDeadline = 0;
  }

  private async probeSurfaceBridge(run: number, epoch: number, serial: number): Promise<void> {
    if (!this.current(run, epoch) || serial !== this.surfaceHandshakeSerial || this.readyDoc ||
      !this.controllerAttached || !this.earlySurfaceMode() || this.surfaceState !== STATE_LOADING) { return; }
    this.surfaceHandshakeTimer = -1;
    if (Date.now() >= this.surfaceHandshakeDeadline) {
      if (this.liteSettingsAttempt && this.liteTimingSession && !this.liteTimingHandshakeDeadlineLogged) {
        this.liteTimingHandshakeDeadlineLogged = true;
        this.liteTimingDiag('probe.deadline', this.liteTimingSummaryFields());
      }
      return;
    }
    if (this.liteSettingsAttempt && this.liteTimingSession) { this.liteTimingProbeCount += 1; }
    const mode: string = this.mode;
    const settings: boolean = mode === DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS;
    const cards: boolean = this.managerCardsMode();
    const node: boolean = mode === 'node-lane' || mode === 'conversation-node';
    const preset: string = this.resolvedPresetSection();
    const session: string = this.sessionId;
    const message: string = this.assistantTargetId;
    const target: string = this.assistantTargetJson;
    const menu: string = this.menuTarget;
    const plugins: number = this.pluginEpoch;
    let accepted: string = '';
    let probeSeen: boolean = false;
    let probeReady: boolean = false;
    let probeError: boolean = false;
    let probeSections: boolean = false;
    try {
      const href: string = this.controller.getUrl();
      if (this.acceptDocument(href) && (settings || node || this.canMeasureDocument())) {
        const script: string = `window === window.top && window.location.href === ${JSON.stringify(href)} ? ` +
          `(${this.snapshotScript()}) : ""`;
        const text: string = await this.controller.runJavaScript(script);
        if (!this.current(run, epoch) || serial !== this.surfaceHandshakeSerial || this.readyDoc) { return; }
        const snapshot: DesktopNativePluginSnapshot = parseDesktopNativePluginSnapshot(text);
        probeSeen = true;
        probeReady = snapshot.ready === true;
        probeError = snapshot.error.length > 0;
        probeSections = snapshot.sections.length > 0;
        const sameDocument: boolean = this.controller.getUrl() === href && this.acceptDocument(href);
        // R51-4：lite 页在握手阶段报 ready+error ⇒ 协议不兼容，不等超时直接回退原地址。
        if (settings && sameDocument && this.liteSettingsAttempt && snapshot.ready && snapshot.error.length > 0) {
          if (this.tryLiteSettingsFallback('protocol-' + snapshot.error)) { return; }
        }
        if (node && sameDocument && ((snapshot.ready && !snapshot.error) ||
          (!snapshot.ready && snapshot.error === 'assistant-actions-empty')) &&
          session === this.sessionId && snapshot.sessionId === session && !snapshot.closeRequested &&
          plugins === this.pluginEpoch && mode === this.mode && snapshot.seatSlotNames.length > 0) {
          // 同一文档、同一会话的注册读数已足以启动几何往返。首次测量前绝不据此让位或给命中。
          accepted = text;
        } else if (!node && sameDocument && preset === this.resolvedPresetSection() &&
          !snapshot.closeRequested && ((snapshot.ready && !snapshot.error) ||
            (mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_BEFORE && !snapshot.ready &&
              snapshot.error === 'assistant-actions-empty'))) {
          if (settings) {
            if (snapshot.sections.length > 0 &&
              (!preset || snapshot.sections.some((row: DesktopNativePluginSection): boolean => row.id === preset))) {
              accepted = text;
            }
          } else if (cards) {
            // 保持真实详情及确认弹窗的原始高度；空卡和未匹配的请求不占用原生行。
            if (this.managerCardsMode() && this.canMeasureDocument() && plugins === this.pluginEpoch &&
              snapshot.contentHeight > 0 && snapshot.contentHeight <= MAX_MANAGER_SLOT_HEIGHT) {
              accepted = text;
            }
          } else if (this.canMeasureDocument() && session === this.sessionId && message === this.assistantTargetId &&
            target === this.assistantTargetJson && menu === this.menuTarget && plugins === this.pluginEpoch &&
            snapshot.sessionId === session && snapshot.selected === message &&
            (mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_BEFORE ||
              (snapshot.registered && snapshot.userSlotWidth > 0 && snapshot.userSlotHeight > 0))) {
            // before 链只在精确目标已挂载时报告空态。继续轮询以接收迟到的内容。
            // 其他五个原位子槽仍必须有真实注册和正尺寸。
            accepted = text;
          }
        }
      }
    } catch (_) {
      // 桥尚未安装或正在导航。只在当前文档下重试，不延长 loadSurface 的导航期限。
    }
    if (this.liteSettingsAttempt && this.liteTimingSession && this.current(run, epoch) &&
      serial === this.surfaceHandshakeSerial && !this.readyDoc &&
      this.controllerAttached && mode === this.mode && this.earlySurfaceMode() &&
      this.surfaceState === STATE_LOADING) {
      this.liteTimingProbeNote(probeSeen, probeReady, probeError, probeSections, accepted.length > 0);
    }
    if (!this.current(run, epoch) || serial !== this.surfaceHandshakeSerial || this.readyDoc ||
      !this.controllerAttached || mode !== this.mode || !this.earlySurfaceMode() ||
      this.surfaceState !== STATE_LOADING || Date.now() >= this.surfaceHandshakeDeadline) { return; }
    if (accepted.length > 0) {
      this.activateSurfaceDocument(accepted);
      return;
    }
    this.surfaceHandshakeTimer = setTimeout((): void => {
      this.probeSurfaceBridge(run, epoch, serial).catch((): void => {});
    }, 400);
  }

  /** 提前握手和正常 pageEnd 共用初始化。迟到的 pageEnd 只保留存储失效通知。 */
  private activateSurfaceDocument(initial: string = ''): void {
    if (!this.alive || this.readyDoc) { return; }
    // 槽位面加载途中插件清单变化：不接收旧清单文档，直接按新清单重载（见 pluginEpochChanged）。
    if (this.managerSlotMode() && this.managerSlotReloadPending) {
      this.managerSlotReloadPending = false;
      this.restart();
      return;
    }
    this.cancelSurfaceHandshake();
    this.readyDoc = true;
    this.bridgeDeadline = Date.now() + (this.pageHost() ?
      this.navigationTimeout() : BRIDGE_TIMEOUT_MS);
    this.inputOverlayStateRetryDeadline = this.inputOverlayMode() ? this.bridgeDeadline : 0;
    this.installScopedDownloadDelegate();
    this.inputOverlayAnchorChanged();
    this.inputOverlayRightAnchorChanged();
    this.inputOverlayLeftAnchorChanged();
    this.sendInputOverlayStateIfNeeded();
    this.pushNodeGeometryOnDocument();
    if (this.inputTriggerMode()) { this.sendInputTriggerUpdate(); }
    this.compatShadowLoadDiag?.(`doc.accept rev=${this.revision} state=${this.surfaceState}` +
      ` ctl=${this.controllerAttached ? 1 : 0} initial=${initial.length > 0 ? 1 : 0}` +
      ` sidOk=${this.compatShadowSurfaceId.length > 0 ? 1 : 0} gen=${this.compatShadowGeneration}`);
    if (this.liteSettingsAttempt && this.liteTimingSession) {
      this.liteTimingDiag('doc.accept', `init=${initial.length > 0 ? 1 : 0}` +
        ` vis=${this.hostVisible ? 1 : 0} hpoll=${this.hiddenPollActive ? 1 : 0}` +
        ` can=${this.canMeasureDocument() ? 1 : 0} sb=${this.liteTimingBlockTag()}` +
        ` att=${this.controllerAttached ? 1 : 0}`);
    }
    this.syncCompatShadowSubscription?.();
    this.startPolling();
    if (initial.length > 0) {
      this.liteTimingViaAccept = this.liteSettingsAttempt && this.liteTimingSession;
      this.consume(initial);
      this.liteTimingViaAccept = false;
    } else { this.poll().catch((): void => {}); }
  }

  private stop(): void {
    if (this.timer >= 0) {
      clearInterval(this.timer);
      this.timer = -1;
    }
    // R25-3：隐藏 / 重启 / 遮挡时连同即时补拍定时器一起撤销，迟到的回调按世代号作废。
    if (this.refreshTimer !== undefined && this.refreshTimer >= 0) {
      if (this.refreshTimer !== -1) { clearTimeout(this.refreshTimer); }
      this.refreshTimer = -1;
    }
    if (this.refreshPending !== undefined) { this.refreshPending = false; }
    if (this.refreshGeneration !== undefined) { this.refreshGeneration++; }
    this.clearNodeInvalidatedPending();
  }

  private canMeasureDocument(): boolean {
    // R28-1：工作台保活池停放（隐藏保活）立即停表：轮询 / 补拍 / 续拍一律不排，暖实例保持存活。
    if (this.poolParked) { return false; }
    // R25-3：被插件壳浮层遮挡（暂停）的壳槽面停止 snapshotScript；解除遮挡立即补拍恢复。
    if (this.shellBarPaused && (this.shellBarMode() || this.mode === 'shell-slots')) { return false; }
    // R55-6：compat 原生镜像覆盖期停 C 快照轮询（镜像刷新由 compat tree/patch 推送驱动，C 保持温热回退层）；
    // 非覆盖 / 暖池停放 / 隐藏停表判据保持原样。
    if (this.compatShadowCovering?.() === true) {
      return false;
    }
    if (this.hostVisible || this.inlineMode()) { return true; }
    // R27-1：共享设置原版面被隐藏预热 / 离屏但仍承担目录与域预检（面板可见、未被撤销）时允许轮询；
    // 面板隐藏 / 零第三方 / 预热撤销时宿主置 hiddenPollActive=false，轮询随即回到停止状态。
    if (this.mode === DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS && this.hiddenPollActive && this.controllerAttached) {
      return true;
    }
    if (this.managerCardsMode() && !this.bodyReady && this.controllerAttached) { return true; }
    // 父操作行只在屏内且展开时挂载此面。首次回传尺寸前透明的 1vp 探针
    // 可能收到不可见回调；此时停止读数会让操作行一直等不到撑开所需的尺寸。
    return this.mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_ACTIONS && !this.bodyReady &&
      this.controllerAttached && this.sessionId.length > 0 && this.assistantTargetId.length > 0;
  }

  /** 只在挂载、文档就绪且需要测量时排表。 */
  private startPolling(): void {
    this.stop();
    if (!this.alive || !this.canMeasureDocument() || !this.readyDoc) {
      return;
    }
    // R23-2：槽位 / 设置测量面快照稳定后退避到低频心跳；内容变化或可见性恢复立即回 900ms。
    const delay: number = this.pollIdleMode === true ? POLL_IDLE_MS : POLL_MS;
    this.timer = setInterval((): void => {
      this.poll().then((): void => {
        if (!this.alive || this.timer < 0) { return; }
        // 任何路径改变稳态（含直接 poll / 预选复位）都在下一拍按当前目标周期重排定时器。
        const currentDelay: number = this.pollIdleMode === true ? POLL_IDLE_MS : POLL_MS;
        if (currentDelay !== delay) { this.startPolling(); }
      }).catch((): void => {});
    }, delay);
  }

  /**
   * R25-3：设置分区切换 / 原生选择成功后的即时补拍（同页 select，零重载、不重建 Web）。
   * 下一帧先拍一次，新分区内容与实测高度当拍上屏；隔 POLL_CONFIRM_MS 再确认一拍
   * 覆盖 React 异步提交后的高度；若期间快照稳定，直接进 POLL_IDLE_MS 稳态心跳，
   * 不再回到 3×POLL_MS 的无条件长轮；内容仍在变则交回既有 900ms 节拍继续跟到稳定。
   */
  private refreshSurfaceNow(): void {
    if (!this.alive || !this.readyDoc || !this.controllerAttached || !this.canMeasureDocument()) {
      // R55-6：覆盖期停表时选择成功 / 切分区的即时补拍降级为单次有界探针（不恢复 interval）。
      if (this.alive && this.readyDoc && this.controllerAttached && this.compatShadowCovering?.() === true) {
        this.pollCoveredOnce?.('refresh');
      }
      return;
    }
    if (this.refreshTimer >= 0) { clearTimeout(this.refreshTimer); }
    this.refreshTimer = -1;
    this.pollIdleMode = false;
    this.pollStableRounds = 0;
    this.lastPollText = '';
    if (this.timer >= 0) { this.startPolling(); }
    this.refreshGeneration++;
    const generation: number = this.refreshGeneration;
    this.refreshTimer = setTimeout((): void => {
      this.refreshTimer = -1;
      if (generation !== this.refreshGeneration || !this.alive || !this.readyDoc ||
        !this.controllerAttached || !this.canMeasureDocument()) { return; }
      if (this.busy) { this.refreshPending = true; return; }
      this.poll().then((): void => {
        if (generation !== this.refreshGeneration || !this.alive || !this.readyDoc ||
          !this.controllerAttached || !this.canMeasureDocument()) { return; }
        this.refreshTimer = setTimeout((): void => {
          this.refreshTimer = -1;
          if (generation !== this.refreshGeneration || !this.alive || !this.readyDoc ||
            !this.controllerAttached || !this.canMeasureDocument()) { return; }
          if (this.busy) { this.refreshPending = true; return; }
          this.poll().then((): void => {
            if (generation !== this.refreshGeneration || !this.alive || !this.readyDoc) { return; }
            if (this.pollStableRounds >= 1 && this.pollIdleMode !== true) {
              this.pollStableRounds = POLL_STABLE_ROUNDS;
              this.pollIdleMode = true;
            }
            if (this.timer >= 0 && this.pollIdleMode === true) { this.startPolling(); }
          }).catch((): void => {});
        }, POLL_CONFIRM_MS);
      }).catch((): void => {});
    }, POLL_SWITCH_FRAME_MS);
  }

  /**
   * 常规轮询单飞。即时几何回执独立调度，优先于较早发出的轮询。
   * 双世代在 await 前后各比一次；任何一条不成立都丢弃这次结果。
   */
  private async poll(): Promise<void> {
    // R55-6：覆盖期停表只放行显式单次探针（pollCoveredOnce）；常规轮询仍受 canMeasureDocument 约束。
    const coverProbe: boolean = this.compatCoverProbeActive === true;
    if (coverProbe) { this.compatCoverProbeActive = false; }
    const coverProbeAllowed: boolean = coverProbe && this.compatShadowCovering?.() === true;
    if (!this.alive || (!this.canMeasureDocument() && !coverProbeAllowed) || !this.readyDoc) {
      if (this.liteSettingsAttempt && this.liteTimingSession && this.alive && this.readyDoc &&
        !this.canMeasureDocument() && !coverProbeAllowed && !this.liteTimingPollBlockLogged) {
        this.liteTimingPollBlockLogged = true;
        this.liteTimingDiag('poll.blocked', `why=${this.liteTimingBlockTag()}` +
          ` vis=${this.hostVisible ? 1 : 0} hpoll=${this.hiddenPollActive ? 1 : 0}` +
          ` pool=${this.poolParked ? 1 : 0} att=${this.controllerAttached ? 1 : 0}` +
          ` cover=${this.compatShadowCovering?.() === true ? 1 : 0}`);
      }
      return;
    }
    if (this.busy) {
      if (coverProbeAllowed) { this.compatCoverProbePending = true; }
      return;
    }
    const run: number = this.revision;
    const epoch: number = this.documentEpoch;
    // 即时回执已携带真实锚点。不要让较早发出的常规快照覆盖较新的滚动结果。
    if (this.nodeGeometryInFlight) { return; }
    if (this.liteSettingsAttempt && this.liteTimingSession) {
      this.liteTimingPollCount += 1;
      if (this.liteTimingPollCount === 1) {
        this.liteTimingDiag('poll.first', `vis=${this.hostVisible ? 1 : 0}` +
          ` hpoll=${this.hiddenPollActive ? 1 : 0} att=${this.controllerAttached ? 1 : 0}` +
          ` state=${this.surfaceState}`);
      }
    }
    const geometrySerial: number = this.nodeGeometrySerial;
    const shellGeneration: number = this.shellGeneration;
    this.busy = true;
    try {
      if (!this.acceptDocument(this.controller.getUrl())) {
        if (this.shellSlotProbeMode() || this.shellSlotMode()) { this.withdrawShell(); }
        if (this.nodeLaneMode()) { this.setNodeHitRects([], true); }
        return;
      }
      const moveAck: number = this.commandSearchMoveAcked ? this.commandSearchMoveRequestSerial : 0;
      const text: string = await this.controller.runJavaScript(this.snapshotScript());
      if (!this.current(run, epoch) || geometrySerial !== this.nodeGeometrySerial) {
        return;
      }
      if (this.shellSlotProbeMode() || this.shellSlotMode()) {
        if (shellGeneration !== this.shellGeneration) { return; }
        if (!this.acceptDocument(this.controller.getUrl()) ||
          this.origin !== desktopNativePluginOrigin(this.launchUrl)) { this.withdrawShell(); return; }
      }
      this.consume(text, moveAck);
      // R25-3：任意可见 surface 在快照连续 POLL_STABLE_ROUNDS 拍一致后退避到 POLL_IDLE_MS；
      // 白名单（设置 / 槽位 / 扩展）保持原判据，shell-slots / shell-* / input-overlay /
      // conversation-node 等同样按稳定性退避（空态稳定也降频），任何变化立即回到 POLL_MS。
      const steadySurface: boolean = (this.mode === 'plugin-manager-slot' || this.mode === 'settings' ||
        this.mode === 'general-extensions' || this.mode === 'sidebar-slot' ||
        this.mode === 'sidebar-footer') && this.surfaceState === STATE_READY &&
        (this.mode === 'settings' || this.mode === 'general-extensions' || this.bodyReady === true);
      const idleEligible: boolean = steadySurface || this.surfaceState !== STATE_FAILED;
      if (idleEligible) {
        const sample: string = text.replace(/"revision":-?\d+/g, '"revision":0');
        if (this.lastPollText !== sample) {
          this.lastPollText = sample;
          this.pollStableRounds = 0;
          this.pollIdleMode = false;
        } else if (this.pollStableRounds < POLL_STABLE_ROUNDS) {
          this.pollStableRounds++;
          if (this.pollStableRounds >= POLL_STABLE_ROUNDS) { this.pollIdleMode = true; }
        }
      } else {
        this.lastPollText = '';
        this.pollStableRounds = 0;
        this.pollIdleMode = false;
      }
      if (this.surfaceState === STATE_LOADING && Date.now() >= this.bridgeDeadline) {
        if (this.deferInputOverlayTimeoutWhileHidden()) { return; }
        if (this.recoverInputOverlayTimeout()) { return; }
        this.fail();
      }
    } catch (_) {
      if (this.liteSettingsAttempt && this.liteTimingSession && !this.liteTimingPollErrorLogged) {
        this.liteTimingPollErrorLogged = true;
        this.liteTimingDiag('poll.err', `state=${this.surfaceState}` +
          ` vis=${this.hostVisible ? 1 : 0} hpoll=${this.hiddenPollActive ? 1 : 0}`);
      }
      if (geometrySerial !== this.nodeGeometrySerial) { return; }
      if (this.current(run, epoch) && (this.shellSlotProbeMode() || this.shellSlotMode())) { this.withdrawShell(); }
      if (this.current(run, epoch) && this.nodeLaneMode()) {
        this.nodeAnchors = [];
        this.refreshNodeHitRects();
      }
      // 探针失败不改页面状态：多半是 api 还没挂上，下一拍再读。
      // 但"一直读不到"要有上限：超过桥接期限就落到失败卡，给出重试入口。
      if (this.current(run, epoch) && this.surfaceState === STATE_LOADING && Date.now() >= this.bridgeDeadline) {
        if (this.deferInputOverlayTimeoutWhileHidden()) { return; }
        if (this.recoverInputOverlayTimeout()) { return; }
        this.fail();
      }
    } finally {
      this.busy = false;
      if (this.rowProjectionRefreshPending) {
        this.rowProjectionRefreshPending = false;
        if (this.alive && this.rowProjectionMode()) { this.poll().catch((): void => {}); }
      }
      // R25-3：忙时到来的即时补拍合并到这里补一次，不并发 runJavaScript、不丢刷新。
      if (this.refreshPending === true) {
        this.refreshPending = false;
        if (this.alive && this.readyDoc && this.canMeasureDocument()) { this.poll().catch((): void => {}); }
      }
      // R55-6：覆盖期忙时合并的单次有界探针（只补一拍；覆盖已退出则交给恢复后的常规轮询）。
      if (this.compatCoverProbePending === true) {
        this.compatCoverProbePending = false;
        if (this.alive && this.readyDoc && this.controllerAttached &&
          this.compatShadowCovering?.() === true) {
          this.compatCoverProbeActive = true;
          this.poll().catch((): void => {});
        }
      }
      // R142：忙时合并的 node-lane console 唤醒：复用既有 poll 单飞与全部闸门；旧文档回调不代拍新文档。
      if (this.current(run, epoch) && this.nodeInvalidatedPending === true) { this.flushNodeInvalidatedPoll(); }
    }
  }

  private consume(text: string, moveAck: number = 0): void {
    const snapshot: DesktopNativePluginSnapshot = parseDesktopNativePluginSnapshot(text);
    if (this.liteSettingsAttempt && this.liteTimingSession) {
      this.liteTimingSnapNote(snapshot.ready === true, snapshot.error.length > 0,
        snapshot.sections.length > 0);
    }
    // 首拍补齐：文档开始注入时矩形表可能还没测出来（页面首帧早于原生布局），
    // 这里按"值有变化才注入"补一次；失败不影响快照，下一次测量变化还会重试。
    this.composerSeatRectsChanged();
    this.publishChatBodySlots(snapshot);
    this.publishComposerSeats(snapshot);
    /*
     * 整壳槽位：页面只报 `{ ready, width, height, registered }` 与失败原因；
     * 未注册 / 未上屏 / 量不到尺寸都保持 `bodyReady=false`，ArkWeb 因此透明且不接命中，
     * 不影响下面的原生骨架；就绪后按该槽的原版尺寸露出，不做任何原生重画。
     */
    if (this.shellSlotProbeMode()) {
      // 聚合探针只有一份 readonly 清单：模式名由页面按台账现读，原生只负责转发。
      if (!snapshot.ready) { this.withdrawShell(); return; }
      if (this.surfaceState !== STATE_READY) { this.surfaceState = STATE_READY; }
      if (this.bodyReady !== true) { this.bodyReady = true; }
      this.renewShell();
      if (!sameDesktopNativePluginSections(this.sections, snapshot.sections)) {
        this.sections = snapshot.sections;
        this.onShellSlots(this.sections);
      }
      if (this.onProbeSnapshot !== undefined) { this.reportSurfaceProbeSnapshot(this.shellSurfaceProbeReport(snapshot)); }
      this.consumeInspector(text);
      return;
    }
    if (this.shellSlotMode()) {
      if (this.shellBarMode()) {
        if (this.surfaceState !== STATE_READY) { this.surfaceState = STATE_READY; }
        this.consumeShellBar(text);
        return;
      }
      if (this.bodyReady !== (snapshot.ready === true)) { this.bodyReady = snapshot.ready === true; }
      if (this.bodyReady && this.surfaceState !== STATE_READY) { this.surfaceState = STATE_READY; }
      return;
    }
    // 侧栏预检只认设置载体（真正的常驻自举面 / 设置分区）；其它载体的空数组不能把命中清单清掉。
    const surfaceMode: string = desktopNativePluginSurfaceMode(this.mode);
    if (surfaceMode === DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS ||
      surfaceMode === DESKTOP_NATIVE_PLUGIN_MODE_GENERAL_EXTENSIONS) {
      this.reportSidebarSlots(snapshot.sidebarSlots);
      this.reportSidebarPanelSlots(snapshot.sidebarPanelSlots);
      if (surfaceMode === DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS) {
        // R51-4：lite 页协议校验——ready 且无 error 才算就绪（停止期限）；ready 却带 error
        // 视为协议不兼容，立即回退原地址（同一 C，不再等待超时）。
        if (this.liteSettingsAttempt) {
          if (snapshot.ready && snapshot.error.length > 0) {
            if (this.tryLiteSettingsFallback('protocol-' + snapshot.error)) { return; }
          } else if (snapshot.ready && snapshot.error.length === 0) {
            this.confirmLiteSettingsReady();
          }
        }
        this.reportForgeReview(snapshot.forgeReview);
        if (this.sharedSettingsProbe === true && snapshot.ready) { this.reportDomainRegistry(snapshot); }
        // R29-1：设置模式就绪快照 → 工作台刷新轮权威供数（先走完既有回调，再发快照）。
        if (snapshot.ready && this.onProbeSnapshot !== undefined) {
          this.reportSurfaceProbeSnapshot(this.settingsSurfaceProbeReport(snapshot));
        }
      }
    }
    // Keep the initial bridge deadline for delayed registrations. Once shown, an unloaded
    // official panel must relinquish its document, including after a same-key owner change.
    if (this.mode === DESKTOP_NATIVE_PLUGIN_MODE_MAIN_PANEL && !this.cordisPlugin &&
      (this.requestedPanelId === 'dshm-device-control' || this.requestedPanelId === 'dshm-floating-ball') &&
      (!snapshot.ready || snapshot.selected !== this.requestedPanelId)) {
      if (this.surfaceState === STATE_READY && snapshot.error === 'panel-not-ready') { this.fail(); }
      return;
    }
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
      if (snapshotSessionMatch) { this.retryInputOverlayAnchors(); }
      // 探测不依赖输入浮层是否 ready（没有 overlay 控件也完全可能有模型 / 权限槽贡献）。
      this.publishComposerSeatProbe(snapshotSessionMatch && snapshot.composerSeatContribution);
      this.publishHeroFrameProbe(snapshotSessionMatch && snapshot.heroFrameContribution);
      const exact: boolean = snapshotSessionMatch && snapshot.ready &&
        snapshot.error.length === 0;
      // dock 高度只来自本形态快照，且必须会话精确 / ready / 无错误；否则立刻归零收回空间。
      this.publishComposerDockHeight(exact ? this.sessionId : '', exact ? snapshot.composerDockHeight : 0);
      if (exact) {
        this.inputOverlayReadyOnce = true;
        this.inputOverlayTimeoutWhileHidden = false;
        this.cancelInputOverlayRecovery(true);
      }
      if (this.bodyReady !== exact) { this.bodyReady = exact; }
      const nextInputOverlayRegions: DesktopNativeOverlayRect[] = exact ? snapshot.inputOverlayRegions : [];
      if (!sameDesktopNativeOverlayRegions(this.inputOverlayRegions, nextInputOverlayRegions)) {
        this.inputOverlayRegions = nextInputOverlayRegions;
      }
      // 侧槽宽度同一份快照里读：未就绪 / 会话不符时报 0，父级立刻收回原生预留位。
      this.publishInputOverlayRightWidth(exact ? snapshot.inputOverlayRightWidth : 0);
      this.publishInputOverlayLeftWidth(exact ? snapshot.inputOverlayLeftWidth : 0);
      const nextInputOverlayState: string = exact ? STATE_READY : STATE_LOADING;
      if (this.surfaceState !== nextInputOverlayState) { this.surfaceState = nextInputOverlayState; }
      if (!exact) {
        this.inputOverlayCaptureToken = '';
        this.inputOverlayRightCaptureToken = '';
      }
      return;
    }
    /*
     * 原位通道（node-lane）：页面 `snapshot()` 必须同时给出同一会话、同一几何版本的
     * 实际锚定清单；本组件再逐条与自己的矩形对账（`refreshNodeHitRects`）。
     * 因此"页面还没锚定 / 锚定过期 / 会话不符 / 版本被新一轮滚动顶掉"都收敛成空命中区，
     * 绝不再用 `nodeRects.length > 0` 单独决定要不要拦截。
     */
    if (this.nodeLaneMode()) {
      const exactLaneSession: boolean = this.sessionId.trim().length > 0 && snapshot.sessionId === this.sessionId;
      const anchorAccepted: boolean = exactLaneSession && snapshot.nodeAnchorSessionId === this.sessionId &&
        (!snapshot.ready || !snapshot.error);
      this.nodeAnchorSession = anchorAccepted ? snapshot.nodeAnchorSessionId : '';
      this.nodeAnchorVersion = anchorAccepted ? snapshot.nodeGeometryVersion : '';
      const command: boolean = snapshot.seatSlotNames.some((slot: DesktopNativePluginSeatSlot): boolean =>
        slot.kind === 'command-view');
      const tool: boolean = snapshot.seatSlotNames.some((slot: DesktopNativePluginSeatSlot): boolean =>
        slot.kind === 'tool-node');
      const before = snapshot.seatSlotNames.some((slot: DesktopNativePluginSeatSlot): boolean =>
        slot.kind === 'user-node' && slot.name === 'conversation.chat.user.before');
      const measured = before && anchorAccepted && this.nodeAnchorVersion.length > 0 &&
        this.nodeAnchorVersion === this.nodeGeometryPushedVersion && this.nodeGeometry === this.nodeGeometryPushed;
      const sizes: DesktopNativeBeforeSize[] = measured ? snapshot.nodeBeforeSizes : [];
      if (this.nodeRects.some((rect: DesktopNativeNodeSeatRect): boolean => rect.measureOnly !== undefined) &&
        (measured || !anchorAccepted || !before)) {
        this.publishNodeBeforeSizes(sizes);
      }
      this.nodeAnchors = anchorAccepted && snapshot.ready ?
        snapshot.nodeAnchors.filter((anchor: DesktopNativeNodeAnchor): boolean =>
          (command && anchor.key.startsWith('7:command')) || (tool && anchor.key.startsWith('9:tool-call')) ||
          sizes.some((row: DesktopNativeBeforeSize): boolean => row.key === anchor.key && row.turn === anchor.turn &&
            row.seq === anchor.seq && row.width === anchor.width && row.height === anchor.height)) : [];
      // 页面加载完成时桥或会话根可能尚未就绪。推送未获确认时下一拍重试，静止行不必等滚动。
      if (exactLaneSession && this.nodeGeometryPushed !== this.nodeGeometry) { this.pushNodeGeometry(); }
      const laneBodyReady: boolean = exactLaneSession && snapshot.ready && !snapshot.error;
      if (this.bodyReady !== laneBodyReady) { this.bodyReady = laneBodyReady; }
      if (exactLaneSession && this.surfaceState !== STATE_READY) { this.surfaceState = STATE_READY; }
      this.refreshNodeHitRects();
      return;
    }
    // composer-seats：逐槽状态已在 publishComposerSeats 上提；空注册（0 ready 槽）是正常结论，
    // 保持就绪外壳并让 Web 层透明，绝不落失败卡；只有会话不符才继续等桥接期限。
    if (desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_SEATS) {
      const exactSeatSession: boolean = this.sessionId.trim().length > 0 && snapshot.sessionId === this.sessionId;
      if (this.bodyReady !== (exactSeatSession && snapshot.ready)) { this.bodyReady = exactSeatSession && snapshot.ready; }
      if (exactSeatSession && this.surfaceState !== STATE_READY) { this.surfaceState = STATE_READY; }
      return;
    }
    // hero-frame：空会话（新会话首屏）允许 sessionId 为空，但页面必须同时给出唯一
    // hero 锚点与第三方 HOC 贡献才会 ready；其它会话要求逐字相等。未就绪保持就绪外壳、
    // 整层透明且不接命中，绝不落失败卡、也不遮挡原生正文。
    if (desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_HERO_FRAME) {
      const exactFrameSession: boolean = snapshot.sessionId === this.sessionId;
      if (this.bodyReady !== (exactFrameSession && snapshot.ready)) { this.bodyReady = exactFrameSession && snapshot.ready; }
      if (exactFrameSession && this.surfaceState !== STATE_READY) { this.surfaceState = STATE_READY; }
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
        if (this.surfaceState !== STATE_LOADING) { this.surfaceState = STATE_LOADING; }
        return;
      }
      if (snapshot.error === 'plugin-config-bundle-missing') {
        this.pluginConfigEmpty = false;
        this.bodyReady = false;
        this.surfaceState = STATE_FAILED;
        return;
      }
      // `plugin-config-empty`：详情在屏但该包没有注册任何配置区块（原版 `configured=false`）。
      const nextPluginConfigEmpty: boolean = snapshot.error === 'plugin-config-empty';
      if (this.pluginConfigEmpty !== nextPluginConfigEmpty) {
        this.pluginConfigEmpty = snapshot.error === 'plugin-config-empty';
      }
      if (this.bodyReady !== (snapshot.ready && !this.pluginConfigEmpty)) {
        this.bodyReady = snapshot.ready && !this.pluginConfigEmpty;
      }
      if (this.surfaceState !== STATE_READY) { this.surfaceState = STATE_READY; }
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
      if (snapshot.ready && this.surfaceState !== STATE_READY) { this.surfaceState = STATE_READY; }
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
    /*
     * 审批 / 计划评审：会话、请求键、真实注册三者同时成立才露出原版面。
     * · 请求过期时仍然保留原版卡（页面把整卡切成不可点击），但不再接管命中；
     * · 未注册时高度归 0，父级继续画原生自绘审批卡 / 计划评审动作，不遮挡、不空白。
     */
    if (this.approvalSurfaceMode()) {
      const exactSession: boolean = this.sessionId.trim().length > 0 && snapshot.sessionId === this.sessionId;
      // 请求绑定以 callId 为准：页面内部再用待处理交互的 key 对上原版卡根（更严格）。
      const exactRequest: boolean = this.pluginCallId.length === 0 || snapshot.callId === this.pluginCallId;
      const registered: boolean = snapshot.registered;
      const expired: boolean = snapshot.expired || snapshot.error === 'approval-expired' ||
        snapshot.error === 'approval-target-mismatch' || snapshot.error === 'plan-review-expired' ||
        snapshot.error === 'plan-review-target-mismatch';
      const measured: number = exactSession && exactRequest && registered && snapshot.ready ? snapshot.contentHeight : 0;
      const next: number = measured > 0 ? Math.min(measured, MAX_APPROVAL_CONTENT_HEIGHT) : 0;
      if (this.approvalContentHeight !== next) {
        this.approvalContentHeight = next;
        this.onPluginContentHeight(next);
      }
      if (this.approvalExpired !== expired) { this.approvalExpired = expired; }
      this.bodyReady = exactSession && exactRequest && registered && next > 0;
      this.onPluginBinding(this.bodyReady, expired, registered);
      if (this.bodyReady) { this.surfaceState = STATE_READY; }
      return;
    }
    /* Forge 评审页：注册 / main key 双闸门，页面没上屏就保持加载，交给有界超时兜底。 */
    if (this.forgeReviewMode()) {
      const exactSession: boolean = this.sessionId.trim().length > 0 && snapshot.sessionId === this.sessionId;
      const ready: boolean = exactSession && snapshot.registered && snapshot.ready;
      if (this.bodyReady !== ready) { this.bodyReady = ready; }
      if (ready) {
        if (this.surfaceState !== STATE_READY) { this.surfaceState = STATE_READY; }
      } else if (snapshot.registered) {
        if (this.surfaceState !== STATE_LOADING) { this.surfaceState = STATE_LOADING; }
      } else {
        if (this.surfaceState !== STATE_FAILED) { this.surfaceState = STATE_FAILED; }
      }
      return;
    }
    // 行内投影只认精确会话：会话不符 / 未就绪 / 出错 / 既没量到高度 ⇒ 隐藏整条，不画卡片、不落失败态。
    if (this.rowProjectionMode()) {
      const exact: boolean = this.sessionId.trim().length > 0 && snapshot.sessionId === this.sessionId;
      const measured: number = exact && snapshot.ready && snapshot.error.length === 0 ?
        snapshot.contentHeight : 0;
      this.rowProjectionMeasuredHeight = measured > 0 && Number.isFinite(measured) ? Math.ceil(measured) : 0;
      // 限幅以 rowProjectionMaxHeight 为准（1..MAX_ROW_PROJECTION_HEIGHT），实测超出时高度封顶，
      // 页面侧同一限幅把骨架切成可滚视口；空 / 未就绪 / 出错一律归 0，不保留旧高度。
      const next: number = this.rowProjectionClampedHeight(this.rowProjectionMeasuredHeight);
      if (this.rowProjectionHeight !== next) { this.rowProjectionHeight = next; }
      this.publishRowProjectionHeight(next > 0 ? this.sessionId : '', next);
      if (this.bodyReady !== (next > 0)) { this.bodyReady = next > 0; }
      // 这条链路过不去时 DOM 侧看不出差别（骨架缺失 / 骨架空都让 a11y 树只剩两个节点），
      // 只在结论变化时打一行，留着以后定位 missing / empty / mismatch。
      if (snapshot.error !== this.rowProjectionLastError) {
        this.rowProjectionLastError = snapshot.error;
        hilog.debug(0x0D5A, 'DshNativePlugin', 'row projection state=%{public}s err=%{public}s',
          this.bodyReady ? 'ready' : 'idle', snapshot.error);
      }
      if (this.bodyReady && this.surfaceState !== STATE_READY) { this.surfaceState = STATE_READY; }
      return;
    }
    // 侧栏槽位投影：与页脚同一条纪律，但没有会话闸门；槽位没有第三方注册 ⇒ 0 高度。
    if (this.sidebarSlotMode()) {
      const measured: number = snapshot.ready ? snapshot.contentHeight : 0;
      const next: number = measured > 0 ?
        (measured < MAX_SIDEBAR_SLOT_HEIGHT ? measured : MAX_SIDEBAR_SLOT_HEIGHT) : 0;
      if (this.sidebarSlotHeight !== next) {
        this.sidebarSlotHeight = next;
        this.onSlotHeight(next);
      }
      if (this.bodyReady !== (next > 0)) { this.bodyReady = next > 0; }
      if (snapshot.error !== this.sidebarSlotLastError) {
        this.sidebarSlotLastError = snapshot.error;
        hilog.debug(0x0D5A, 'DshNativePlugin', 'sidebar slot state=%{public}s err=%{public}s h=%{public}d',
          this.bodyReady ? 'ready' : 'idle', snapshot.error, next);
      }
      if (this.bodyReady && this.surfaceState !== STATE_READY) { this.surfaceState = STATE_READY; }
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
      if (this.bodyReady !== (next > 0)) { this.bodyReady = next > 0; }
      if (snapshot.error !== this.sidebarFooterLastError) {
        this.sidebarFooterLastError = snapshot.error;
        hilog.debug(0x0D5A, 'DshNativePlugin', 'sidebar footer state=%{public}s err=%{public}s h=%{public}d',
          this.bodyReady ? 'ready' : 'idle', snapshot.error, next);
      }
      if (this.bodyReady && this.surfaceState !== STATE_READY) { this.surfaceState = STATE_READY; }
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
    if (moveAck > 0 && moveAck === this.commandSearchMoveRequestSerial &&
      this.commandSearchMoveAcked && this.commandMenuMode() &&
      this.sessionId.length > 0 && snapshot.sessionId === this.sessionId &&
      snapshot.commandSearch !== null && this.commandMenuSearchSynced()) {
      this.commandSearchMovePending = false;
      this.commandSearchMoveAcked = false;
      const sentId: string = this.commandSearchHoverSentRowId;
      this.commandSearchHoverSentRowId = '';
      const requestedHoverRowId: string = this.commandSearchHoverRequestRowId;
      this.commandSearchHoverRequestRowId = '';
      const hoveredRowId: string = this.commandSearchHoverRowId;
      if (hoveredRowId.length === 0 || hoveredRowId === this.commandSearchActiveRowId ||
        hoveredRowId === requestedHoverRowId || hoveredRowId === sentId) {
        this.commandSearchHoverRowId = '';
      } else if (!this.commandSearchFocused || snapshot.closeRequested) {
        this.commandSearchHoverRowId = '';
      } else if (!this.sendCommandSearchMoveToBridge(0, hoveredRowId)) {
        this.commandSearchHoverRowId = '';
      }
    }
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
      if (desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_ACTION_CARD && !this.actionCardBridgeSeen) {
        this.actionCardBridgeSeen = true;
      }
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
    if (this.managerSlotMode()) {
      this.applyManagerSlotSnapshot(snapshot);
      return;
    }
    // 通用扩展页只把 `general-extensions-empty` 当可显示结论：ready 时用简单本地化空文案，
    // 其余 ready 仍走通用就绪；未就绪继续隐藏，交给超时兜底。
    if (this.generalExtensionsMode()) {
      if (this.inlineMode()) {
        this.applyGeneralInlineSnapshot(snapshot);
        return;
      }
      const nextGeneralEmpty: boolean = snapshot.ready && snapshot.error === 'general-extensions-empty';
      if (this.generalExtensionsEmpty !== nextGeneralEmpty) {
        this.generalExtensionsEmpty = nextGeneralEmpty;
      }
      if (this.generalExtensionsEmpty) {
        if (this.bodyReady !== false) { this.bodyReady = false; }
        if (this.surfaceState !== STATE_READY) { this.surfaceState = STATE_READY; }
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
      if (this.mode === DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS) { this.releaseCompatShadow?.(); }
      if (this.mode === DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS) { this.syncCompatCoverPolling?.('snapshot-not-ready'); }
      // 第三方菜单独占：空表是第三方菜单的正常结论，**不**退回 `shell-overlay`；
      // 保持原生菜单旧模式，按既有"已就绪但无行"的本地表现承接。
      if (this.nativeMenuMode() && snapshot.error === 'menu-empty' && this.thirdPartyMenuOnly) {
        if (this.catalogReady !== true) { this.catalogReady = true; }
        if (this.surfaceState !== STATE_READY) { this.surfaceState = STATE_READY; }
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
    if (this.catalogReady !== true) { this.catalogReady = true; }
    const closeFocusNeededBefore: boolean = this.commandCloseFocusNeeded();
    this.compatShadowLoadDiag?.(`doc.ready rev=${this.revision} lite=${this.liteSettingsAttempt ? 1 : 0}` +
      ` prevState=${this.surfaceState} originOk=${this.origin.length > 0 ? 1 : 0}`);
    if (this.surfaceState !== STATE_READY) { this.surfaceState = STATE_READY; }
    // R260：进入 READY 后立即把 right-dock 的「原版页签菜单」委托交给宿主（仅 right-dock 生效）。
    this.syncDockTabMenuDelegate();
    this.syncCompatShadowSubscription?.();
    if (this.cordisPending) { this.cordisPending = false; }
    // 命令卡片在 ready 之前画不出来：首份 ready 快照才是卡片真正可交互的时刻。
    // 若此时没有任何可用行（如原版 /model 空态），把焦点交给原生 Close，物理 Esc 才有落点。
    if (!closeFocusNeededBefore && this.commandCloseFocusNeeded()) {
      this.scheduleMenuFocus();
    }
    if (!sameDesktopNativePluginSections(this.sections, snapshot.sections)) {
      this.sections = snapshot.sections;
      this.sectionHover = '';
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
    if (this.commandMenuSurfaceMode() && this.commandMenuRowsReport && !this.inlineMenuActionConsumed) {
      this.emitInlineMenuRows(this.commandCandidateRows(snapshot.menuItems));
    }
    // R205 P1.1：贡献行发起的命令菜单浮层在挂载时就带上一次性行 id；若 Watch 早于就绪态，
    // 这里在首份 ready 快照落定后补一次 attempt，复用既有 choose/select 通道。
    if (this.commandMenuSurfaceMode() && this.commandMenuRowsReport && !this.inlineMenuActionConsumed &&
      this.inlineMenuAction.trim().length > 0) {
      this.inlineMenuActionChanged();
    }
  }

  /**
   * R29-1：设置模式权威快照（数组浅拷贝；只含净化后的白名单字段，不含窗口 / 凭据 / 用户数据）。
   * `domainRegistry: null` = 页面这次没有宣告域注册表就绪（轮次不完整、不写缓存）。
   */
  private settingsSurfaceProbeReport(snapshot: DesktopNativePluginSnapshot): DesktopSurfaceProbeReport {
    const rows: DesktopNativeDomainRegistrySlot[] = [];
    if (snapshot.domainRegistryAvailable) {
      for (let i = 0; i < snapshot.domainRegistry.length; i++) {
        const row: DesktopNativeDomainRegistrySlot = snapshot.domainRegistry[i];
        rows.push({ slot: row.slot, count: row.count, keys: row.keys.slice() });
      }
    }
    return {
      mode: DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS,
      // Confirmed lite pages clear liteSettingsAttempt too. Check the actual document target.
      fullSettings: snapshot.ready && !snapshot.error && this.shellUrl.length > 0 &&
        this.shellUrl === desktopNativePluginTarget(this.launchUrl),
      sections: snapshot.sections.slice(),
      sidebarSlots: snapshot.sidebarSlots.slice(),
      sidebarPanelSlots: snapshot.sidebarPanelSlots.slice(),
      forgeReview: snapshot.forgeReview,
      domainRegistry: snapshot.domainRegistryAvailable ? rows : null
    };
  }

  /** R29-1：整壳槽聚合探针权威快照（只含九个模式名清单；无域 / 侧栏 / 面板贡献）。 */
  private shellSurfaceProbeReport(snapshot: DesktopNativePluginSnapshot): DesktopSurfaceProbeReport {
    return {
      mode: DESKTOP_NATIVE_PLUGIN_MODE_SHELL_SLOTS,
      sections: snapshot.sections.slice(),
      sidebarSlots: [],
      sidebarPanelSlots: [],
      forgeReview: false,
      domainRegistry: null
    };
  }

  /** R29-1：权威快照只增一条只读通道；在场共享设置面（C）经桥接再转发给工作台。 */
  private reportSurfaceProbeSnapshot(report: DesktopSurfaceProbeReport): void {
    this.onProbeSnapshot(report);
    if (report.mode === DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS && this.sharedSettingsProbe === true) {
      reportDesktopSettingsSharedProbeSnapshot(this.launchUrl, report);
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
    if (this.sharedSettingsProbe === true) {
      reportDesktopSettingsSharedSections(this.launchUrl, this.sections.slice());
    }
    this.applyPresetSection();
  }

  private presetSectionChanged(): void {
    this.presetSectionSent = '';
    this.applyPresetSection();
  }

  /** R35-1：宿主「重新载入」令牌变化时重跑整轮加载（仅嵌入恢复 chrome 打开时生效）。 */
  private reloadTokenChanged(): void {
    if (!this.embeddedRecoveryHost) { return; }
    if (this.reloadToken <= 0) { return; }
    this.reload();
  }

  /**
   * 侧栏槽位命中清单只在内容变化时上提一次。
   * 预检来自常驻设置自举面；空清单同样有效（插件停用后宿主据此撤掉所有槽位投影）。
   */
  private reportSidebarSlots(slots: string[]): void {
    if (sameDesktopNativePluginSlotNames(this.sidebarSlotsReported, slots)) { return; }
    this.sidebarSlotsReported = slots.slice();
    this.onSidebarSlots(slots.slice());
    if (this.sharedSettingsProbe === true) {
      reportDesktopSettingsSharedSidebarSlots(this.launchUrl, slots.slice());
    }
  }

  /**
   * 面板行清单只在内容变化时上提一次（只由常驻设置自举面带回）。
   * 空清单同样有效：插件停用后宿主据此撤掉逐行投影，回到原生行。
   */
  private reportSidebarPanelSlots(panels: DesktopNativeSidebarPanelSlot[]): void {
    const parts: string[] = [];
    for (let i = 0; i < panels.length; i++) {
      parts.push(panels[i].panelId + '\u0001' + (panels[i].icon ? '1' : '0') +
        (panels[i].trailing ? '1' : '0') + '\u0001' + panels[i].label);
    }
    const key: string = parts.join('\u0002');
    if (this.sidebarPanelSlotsReported === key) { return; }
    this.sidebarPanelSlotsReported = key;
    const next: DesktopNativeSidebarPanelSlot[] = [];
    for (let i = 0; i < panels.length; i++) {
      next.push({ panelId: panels[i].panelId, icon: panels[i].icon,
        trailing: panels[i].trailing, label: panels[i].label });
    }
    this.onSidebarPanelSlots(next);
    if (this.sharedSettingsProbe === true) {
      reportDesktopSettingsSharedSidebarPanelSlots(this.launchUrl, next.slice());
    }
  }

  /**
   * 选座族槽名上报：真实 `seatSlotNames` 的 name 清单 + 注入的精确会话。
   * 与 kind 清单分开上提，供另一组按名字挂载；内容不变不重复回调。
   */
  private publishSeatSlotNames(names: string[]): void {
    const session: string = this.sessionId.trim();
    const key: string = session + '\u0001' + names.join('\u0002');
    if (this.seatSlotNamesReported === key) { return; }
    this.seatSlotNamesReported = key;
    this.onSeatSlotNames(session, names.slice());
  }

  /**
   * Forge 评审入口预检只由常驻设置自举面上报；结论变化才回调一次。
   * 宿主据此在会话标题菜单里露出 / 收起 Forge 入口，未注册时不能先露后藏。
   */
  private reportForgeReview(registered: boolean): void {
    const next: number = registered ? 1 : 0;
    if (this.forgeReviewReported === next) { return; }
    this.forgeReviewReported = next;
    this.onForgeReview(registered);
    if (this.sharedSettingsProbe === true) {
      reportDesktopSettingsSharedForgeReview(this.launchUrl, registered);
    }
  }

  /**
   * R27-1：把设置原版面快照里的域注册表摘要上报给设置宿主（同值去重）。
   * 只转发快照里已经按白名单解析过的槽摘要；旧页面没有该字段时 available=false，宿主据此放行独立预检兜底。
   */
  private reportDomainRegistry(snapshot: DesktopNativePluginSnapshot): void {
    const available: boolean = snapshot.domainRegistryAvailable === true;
    const availableKey: number = available ? 1 : 0;
    const parts: string[] = [];
    if (available) {
      for (let i = 0; i < snapshot.domainRegistry.length; i++) {
        const row: DesktopNativeDomainRegistrySlot = snapshot.domainRegistry[i];
        parts.push(row.slot + '\u0001' + row.count + '\u0001' + row.keys.join('\u0002'));
      }
    }
    const key: string = parts.join('\u0003');
    if (this.domainRegistryAvailableReported === availableKey && this.domainRegistryReported === key) { return; }
    this.domainRegistryAvailableReported = availableKey;
    this.domainRegistryReported = key;
    const rows: DesktopNativeDomainRegistrySlot[] = [];
    if (available) {
      for (let i = 0; i < snapshot.domainRegistry.length; i++) {
        const row: DesktopNativeDomainRegistrySlot = snapshot.domainRegistry[i];
        rows.push({ slot: row.slot, count: row.count, keys: row.keys.slice() });
      }
    }
    this.onDomainRegistry(rows, available);
  }

  /**
   * 设置模式：把选择落到宿主指定的原版分区。
   *
   * 用同源 `runJavaScript` 调页面自己的 `select(id)`（与右侧坞页签、命令菜单同一套桥），
   * 不点 DOM、不合成事件。页面目录里还没有这个 id 时什么都不发——等目录到达那一拍再来。
   */
  /**
   * R36：把 `presetSection` 解析成实际要下发的分区 id。
   * `@first` 哨兵按当前目录解析到首分区；目录尚未到达返回空串（等待下一次 onSections 重试）。
   */
  private resolvedPresetSection(): string {
    const raw: string = this.presetSection.trim();
    if (raw === DESKTOP_PLUGIN_SETTINGS_FIRST_SECTION) {
      return this.sections.length > 0 ? this.sections[0].id : '';
    }
    return raw;
  }

  private applyPresetSection(): void {
    const target: string = this.resolvedPresetSection();
    if (this.mode !== DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS || target.length === 0 || target === this.presetSectionSent) {
      return;
    }
    if (!this.alive || !this.readyDoc || !this.controllerAttached || this.sections.length === 0) { return; }
    if (!this.sections.some((row: DesktopNativePluginSection): boolean => row.id === target)) { return; }
    const run: number = this.revision;
    const epoch: number = this.documentEpoch;
    this.presetSectionSent = target;
    // 同一文档内可连续切换 A → B → A，仅核对目标名无法区分两次 A 的回执。
    const serial: number = ++this.presetSectionSerial;
    const selectionCurrent = (): boolean => this.current(run, epoch) && this.presetSectionSerial === serial &&
      this.presetSectionSent === target && this.resolvedPresetSection() === target;
    const script = `(function(){try{if(window.location.origin!==${JSON.stringify(this.origin)})return false;` +
      `var api=globalThis.__DSHM_NATIVE_PLUGIN_SURFACE__;if(!api||api.mode!=="settings"||` +
      `typeof api.select!=="function")return false;return api.select(${JSON.stringify(target)})===true}` +
      `catch(err){return false}})()`;
    this.controller.runJavaScript(script).then((result: string): void => {
      if (!selectionCurrent()) { return; }
      if (result === 'true') {
        if (this.notice && this.notice === this.text($r('app.string.desktop_native_plugin_surface_select_failed'))) {
          this.notice = '';
        }
        // R25-3：预选成功下一帧立即补拍一次快照（同页 select、零重载），新分区内容与高度当拍上屏；
        // 随后只做一小拍确认即回 POLL_IDLE_MS 稳态心跳，不再等下一拍定时器 / 不回到无条件长轮。
        this.pollIdleMode = false;
        this.pollStableRounds = 0;
        this.lastPollText = '';
        try {
          this.refreshSurfaceNow();
        } catch (_) {
          // 测试夹具只投影本方法本身：缺少即时刷新依赖时保持原有下一拍语义。
        }
        return;
      }
      // 页面明确拒绝（分区刚好被卸载）：放开标记，下次目录变化再对一次；回执不能无声。
      this.presetSectionSent = '';
      if (typeof this.text === 'function') {
        this.notice = this.text($r('app.string.desktop_native_plugin_surface_select_failed'));
      }
    }).catch((): void => {
      if (!selectionCurrent()) { return; }
      this.presetSectionSent = '';
      if (typeof this.text === 'function') {
        this.notice = this.text($r('app.string.desktop_native_plugin_surface_select_failed'));
      }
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
    if (snapshot.ready && this.surfaceState !== STATE_READY) {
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

  /**
   * 节点族正文就绪上报（wave5）：只在 (ready, seats) 变化时回调一次，避免每拍重绘宿主。
   * 会话不符 / 未就绪 / 空态都由调用点先归一成 false，不把别的会话的 seat 当成这族的正文。
   */
  private publishNodeBody(ready: boolean, seats: number): void {
    if (this.nodeBodyReady === ready && this.nodeBodySeats === seats) { return; }
    this.nodeBodyReady = ready;
    this.nodeBodySeats = seats;
    this.onNodeBody(ready, seats);
  }

  /**
   * 真实注册信号上提（wave6）：只把白名单内的 kind 按稳定顺序报一次。
   * 未就绪 / 会话不符时调用点先给空清单，宿主据此撤掉原位通道（而不是留一块空 Web）。
   */
  private publishNodeSlots(): void {
    const kinds: string[] = [];
    for (let i = 0; i < this.seatSlotNames.length; i++) {
      const kind: string = this.seatSlotNames[i].kind;
      if (SEAT_KINDS.some((entry: string): boolean => entry === kind) && !kinds.some((e: string): boolean => e === kind)) {
        kinds.push(kind);
      }
    }
    // 每份文档至少上提一次（空清单也是结论：两族都没注册 ⇒ 宿主撤通道），之后只在变化时上提。
    if (!this.nodeSlotsPublished || !sameDesktopNativePluginSlotNames(this.nodeSlotKinds, kinds)) {
      this.nodeSlotsPublished = true;
      this.nodeSlotKinds = kinds;
      this.onNodeSlots(kinds.slice());
    }
    // 同一拍把真实 name 清单连同精确会话独立上提（另一组按名字挂载，不看 kind）。
    const names: string[] = [];
    for (let i = 0; i < this.seatSlotNames.length; i++) {
      const name: string = this.seatSlotNames[i].name;
      if (name.length > 0 && !names.some((entry: string): boolean => entry === name)) { names.push(name); }
    }
    this.publishSeatSlotNames(names);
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
      if (this.catalogReady !== true) { this.catalogReady = true; }
      if (this.surfaceState === STATE_LOADING) {
        this.surfaceState = STATE_READY;
      }
    }
    if (this.bodyReady !== (exact && snapshot.ready)) { this.bodyReady = exact && snapshot.ready; }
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
  private reportUserSlotSize(width: number, height: number): void {
    if (this.userSlotReportedWidth === width && this.userSlotReportedHeight === height) { return; }
    this.userSlotReportedWidth = width;
    this.userSlotReportedHeight = height;
    this.onUserSlotSize(this.sessionId, this.mode, this.assistantTargetId, width, height);
  }

  private applyAssistantActionsSnapshot(snapshot: DesktopNativePluginSnapshot): void {
    const exactSession: boolean = this.sessionId.trim().length > 0 && snapshot.sessionId === this.sessionId;
    // R246：助手操作面 / 动作卡 / 助手渲染非就绪诊断（内联，避免独立方法未被宿主投影装配）。
    // 只在三族模式、结论键变化时打一行：桥侧扫描 status / 命中数 / 错误 / 匹配位，便于离线区分
    // 「桥未挂上」与「桥已回但扫描未命中」（missing / ambiguous / target-mismatch / empty）。
    if (this.mode === DESKTOP_NATIVE_PLUGIN_MODE_ASSISTANT_ACTIONS ||
      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_ACTION_CARD ||
      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_ASSISTANT_RENDER) {
      if (!snapshot.ready) {
        const exactTarget: boolean = this.assistantTargetId.length > 0 &&
          snapshot.selected === this.assistantTargetId;
        const selected: string = snapshot.selected.length > 12 ? snapshot.selected.slice(0, 12) : snapshot.selected;
        const diagKey: string = `${this.mode}|${snapshot.sessionId}|${snapshot.selected}|${snapshot.status}|${snapshot.error}|${exactSession ? 1 : 0}|${exactTarget ? 1 : 0}`;
        if (diagKey !== this.assistantSnapshotDiagKey) {
          this.assistantSnapshotDiagKey = diagKey;
          hilog.info(0x0D5A, 'DshPluginDiag', 'surface.snapshot mode=%{public}s ready=0 sess=%{public}d target=%{public}d status=%{public}s err=%{public}s children=%{public}d selected=%{public}s',
            this.mode, exactSession ? 1 : 0, exactTarget ? 1 : 0, snapshot.status, snapshot.error,
            snapshot.children, selected);
        }
      }
    }
    // 只有当前消息的已渲染内容才能占据原生气泡。等待页面时保持透明，失效后释放原位空间。
    if (this.userSlotMode()) {
      const owned: boolean = exactSession && this.assistantTargetId.length > 0 &&
        snapshot.selected === this.assistantTargetId;
      const visible: boolean = owned && snapshot.ready && snapshot.registered && snapshot.error.length === 0 &&
        snapshot.userSlotWidth > 0 && snapshot.userSlotHeight > 0;
      const wasVisible: boolean = this.bodyReady;
      this.bodyReady = visible;
      this.reportUserSlotSize(visible ? snapshot.userSlotWidth : 0, visible ? snapshot.userSlotHeight : 0);
      if (this.mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_ACTIONS) {
        this.onUserActionHold?.(this.sessionId, this.assistantTargetId, visible && snapshot.userActionHeld);
      }
      if (visible) { this.surfaceState = STATE_READY; }
      else if (wasVisible || (owned && (snapshot.error === 'user-slot-unregistered' ||
        snapshot.error === 'assistant-actions-stale' || snapshot.error === 'assistant-actions-history-failed'))) {
        this.onClose();
      }
      return;
    }
    // 节点族（wave4）：按族挂载到独立挂载点，不绑定单条消息目标；闸门只认精确会话。
    // 快照带的 seatNodes / seatSlotNames 随精确会话现读，会话不符一律清空，不带旧会话清单。
    if (this.conversationNodeMode()) {
      if (!exactSession) {
        // R265：会话不符时清空 lease/invoke 跟踪并归零原版 Modal 上报（仅 file-row opt-in 生效，其余模式 no-op）。
        this.resetFileRowInvocationState?.(true);
        this.reportFileRowModalState?.(false, false, false);
        if (this.bodyReady !== false) { this.bodyReady = false; }
        if (this.seatNodes.length > 0) { this.seatNodes = []; }
        if (this.seatSlotNames.length > 0) { this.seatSlotNames = []; }
        // 会话不符同样是结论：名字清单必须清空，不能把上一段会话的槽名留给另一组。
        this.publishSeatSlotNames([]);
        this.publishNodeBody(false, 0);
        return;
      }
      // R265：旧 snapshot 仅作为当前已核验 invoke 的 fallback；权威 overlay push 已到则忽略过期快照。
      if (this.fileRowSnapshotModalFallbackOk?.() === true) {
        this.reportFileRowModalState?.(snapshot.overlayVisible, snapshot.overlayInteractive,
          snapshot.overlayCloseRequested);
      }
      // R265：同页已验证快照的 fileRowReady 可补上早期错过的 push ready；按 documentEpoch 只报一次。
      this.reportFileRowReadyFromSnapshot?.(snapshot.fileRowReady === true);
      // R25-3：快照逐拍解析出新数组；内容一致不重写 @State，避免每拍触发整面重绘。
      let seatNodesSame: boolean = this.seatNodes.length === snapshot.seatNodes.length;
      for (let i = 0; seatNodesSame && i < snapshot.seatNodes.length; i++) {
        const a: DesktopNativePluginSeatNode = this.seatNodes[i];
        const b: DesktopNativePluginSeatNode = snapshot.seatNodes[i];
        seatNodesSame = a.kind === b.kind && a.nodeKey === b.nodeKey && a.slot === b.slot;
      }
      if (!seatNodesSame) { this.seatNodes = snapshot.seatNodes; }
      let seatSlotsSame: boolean = this.seatSlotNames.length === snapshot.seatSlotNames.length;
      for (let i = 0; seatSlotsSame && i < snapshot.seatSlotNames.length; i++) {
        const a: DesktopNativePluginSeatSlot = this.seatSlotNames[i];
        const b: DesktopNativePluginSeatSlot = snapshot.seatSlotNames[i];
        seatSlotsSame = a.kind === b.kind && a.name === b.name;
      }
      if (!seatSlotsSame) { this.seatSlotNames = snapshot.seatSlotNames; }
      // 真实注册信号先上提：宿主据此决定原位通道是否该存在（无注册即撤掉，不留空 Web）。
      this.publishNodeSlots();
      if (snapshot.error === 'assistant-actions-empty') {
        if (this.assistantEmpty !== false) { this.assistantEmpty = false; }
        if (this.assistantStale !== false) { this.assistantStale = false; }
        if (this.bodyReady !== false) { this.bodyReady = false; }
        this.publishNodeBody(false, 0);
        if (this.surfaceState !== STATE_READY) { this.surfaceState = STATE_READY; }
        return;
      }
      if (!snapshot.ready) {
        if (this.bodyReady !== false) { this.bodyReady = false; }
        if (this.assistantEmpty !== false) { this.assistantEmpty = false; }
        this.publishNodeBody(false, snapshot.seatNodes.length);
        return;
      }
      if (this.assistantEmpty !== false) { this.assistantEmpty = false; }
      if (this.assistantStale !== false) { this.assistantStale = false; }
      if (this.bodyReady !== true) { this.bodyReady = true; }
      this.publishNodeBody(true, snapshot.seatNodes.length);
      if (this.surfaceState !== STATE_READY) { this.surfaceState = STATE_READY; }
      // R265：当前会话首个就绪拍（或后续就绪拍）消费暂存的 file-row 请求；不新增轮询。
      this.flushFileRowPending?.();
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
    // 两个官方工厂（PanelDetails / PanelFold）在**实际会话面板位置**的挂载事实：
    // 页面只在第三方分区真实注册后才上报，这里按组合变化留诊断，不参与布局/交互改写，
    // 原有 ready / closeRequested 语义逐字不变（68 项既有原生面不降级）。
    const factoryState: string = (snapshot.details ? 'details,' : '') + (snapshot.fold ? 'fold' : '');
    if (factoryState !== this.sessionPanelFactoryState) {
      this.sessionPanelFactoryState = factoryState;
      hilog.debug(0x0D5A, 'DshNativePlugin', 'session panel factories=%{public}s ready=%{public}s',
        factoryState.length > 0 ? factoryState : 'none', snapshot.ready ? 'true' : 'false');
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
      if (this.generalExtensionsEmpty !== false) { this.generalExtensionsEmpty = false; }
      if (this.bodyReady !== false) { this.bodyReady = false; }
      if (this.generalInlineHeight !== 0) {
        this.generalInlineHeight = 0;
      }
      return;
    }
    if (this.surfaceState !== STATE_READY) { this.surfaceState = STATE_READY; }
    if (snapshot.error === 'general-extensions-empty') {
      if (this.generalExtensionsEmpty !== true) { this.generalExtensionsEmpty = true; }
      if (this.bodyReady !== false) { this.bodyReady = false; }
      if (this.generalInlineHeight !== 0) {
        this.generalInlineHeight = 0;
      }
      return;
    }
    if (this.generalExtensionsEmpty !== false) { this.generalExtensionsEmpty = false; }
    if (this.catalogReady !== true) { this.catalogReady = true; }
    if (this.bodyReady !== true) { this.bodyReady = true; }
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
    const nextStage: string = this.commandMenuSurfaceMode() ? snapshot.stage : '';
    if (this.commandMenuStage !== nextStage) {
      this.commandMenuStage = nextStage;
    }
    const nextMenuItems: DesktopNativePluginMenuItem[] = this.overlayMenuItems(snapshot);
    if (!sameDesktopNativePluginMenuItems(this.menuItems, nextMenuItems)) {
      this.menuItems = nextMenuItems;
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
      this.menuLevelHeights = [];
      this.menuSubmenuRowOffsets = [];
      this.cancelMenuHoverOpen();
      this.menuPointerTouch = false;
      this.scheduleMenuFocus();
    } else if (!nowVisible && this.menuPath.length > 0) {
      this.menuPath = [];
      this.menuFocus = '';
      this.menuHover = '';
      this.menuLevelHeights = [];
      this.menuSubmenuRowOffsets = [];
      this.cancelMenuHoverOpen();
    }
    this.applyCommandSearchSnapshot(snapshot);
    if (snapshot.closeRequested) {
      this.cancelCommandSearchInitialFocus();
      this.commandSearchHoverRowId = '';
      this.commandSearchHoverRequestRowId = '';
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
    if (snapshot.commandDraftKind === 'consume' &&
      desktopNativePluginSurfaceMode(this.mode) !== DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_MENU) {
      return;
    }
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
    this.commandDraftConsumed = true;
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
    // R260：活跃页签变化即撤销旧委托并按最新快照重签（未就绪 / 会话不符时清空）。
    this.syncDockTabMenuDelegate();
  }

  /** 「当前页签菜单」是否出现：仅右侧坞、已就绪，且快照给过非空的活跃页签 id。 */
  private dockTabMenuVisible(): boolean {
    return desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_RIGHT_DOCK &&
      this.surfaceState === STATE_READY && this.dockTabMenuId.length > 0;
  }

  /** R260：同上委托发布的 sync 入口；仅 right-dock 面真的 ready 且报告非空 dockTabMenuId 才发布，
   *  会话 / host / 面代次变化或失效即撤销旧对象。 */
  private syncDockTabMenuDelegate(): void {
    const ready: boolean = this.alive && this.readyDoc && this.controllerAttached &&
      desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_RIGHT_DOCK &&
      this.surfaceState === STATE_READY && this.dockTabMenuId.length > 0 &&
      this.sessionId.length > 0 && this.launchUrl.length > 0 && this.origin.length > 0 &&
      this.origin === desktopNativePluginOrigin(this.launchUrl);
    const key: string = this.documentEpoch + ':' + this.revision + ':' + this.dockTabMenuId;
    const current: DesktopDockTabMenuDelegate | undefined = this.dockTabMenuDelegate;
    if (ready && current !== undefined && current.sessionId === this.sessionId &&
      current.host === this.launchUrl && current.key === key) {
      return;
    }
    if (current !== undefined) {
      this.dockTabMenuDelegate = undefined;
      this.onDockTabMenuDelegate(current, false);
    }
    if (!ready) { return; }
    const issued: DesktopDockTabMenuDelegate = {
      sessionId: this.sessionId,
      host: this.launchUrl,
      key: key,
      open: (): boolean => this.openDockTabMenuFromMenu(issued)
    };
    this.dockTabMenuDelegate = issued;
    this.onDockTabMenuDelegate(issued, true);
  }

  /** R260：面委托 open 闭包；复核当前对象 / 会话 / host / epoch / 真实 dockTabMenuId 后复用既有 open 守卫与桥。 */
  private openDockTabMenuFromMenu(issued: DesktopDockTabMenuDelegate | undefined): boolean {
    if (issued === undefined || this.dockTabMenuDelegate !== issued || this.sessionId.length === 0 ||
      this.sessionId !== issued.sessionId || this.launchUrl !== issued.host ||
      this.dockTabMenuId.length === 0 ||
      this.documentEpoch + ':' + this.revision + ':' + this.dockTabMenuId !== issued.key) {
      return false;
    }
    return this.openDockTabMenu();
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
   * 右侧坞标题行的「当前页签菜单」/ 原生右坞页签菜单的「原版页签菜单」：把最近一次受验证快照里的
   * 活跃页签 id 交回原版页面，由页面自己的 `openTabMenu` 打开原版菜单；这里只转发，不重算 id、不加代理。
   * R260：返回是否已转发（失败 / 未就绪时 false）。
   */
  private openDockTabMenu(): boolean {
    if (!this.alive || !this.readyDoc || !this.dockTabMenuVisible() || this.dockTabMenuId.length === 0) {
      return false;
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
    return true;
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

  /** 搜索框只在 command-menu 展示、且快照明确给出非 null 的 commandSearch 时出现。 */
  private commandMenuSearchVisible(): boolean {
    return this.commandMenuMode() && !this.fileActionsMode() && this.commandSearch !== null;
  }

  /** 搜索框存在时，本地输入、待写查询与已确认快照必须一致，才允许执行菜单行。 */
  private commandMenuSearchSynced(): boolean {
    if (!this.commandMenuSearchVisible()) { return true; }
    if (this.commandSearchComposing || this.commandSearchPendingQuery !== undefined) { return false; }
    return this.commandSearch !== null && this.commandSearchText === this.commandSearch.query;
  }

  /**
   * 原生搜索框输入：用户清空时按普通查询外发；IME 组字期间保留现状态、不回写旧快照也不外发。
   * 非组字时把输入限制在 256 字符内，记录待回显值并调用伴生侧 command-menu bridge.setSearch。
   */
  private onCommandMenuSearchChange(value: string, preview?: PreviewText): void {
    if (this.commandSearch === null || !this.commandMenuSearchVisible()) { return; }
    const composing: string = preview !== undefined ? preview.value : '';
    if (composing.length > 0) {
      this.commandSearchComposing = true;
      return;
    }
    this.commandSearchComposing = false;
    const next: string = value.length > MAX_COMMAND_SEARCH_CHARS ?
      value.substring(0, MAX_COMMAND_SEARCH_CHARS) : value;
    if (next === this.commandSearchText && this.commandSearchPendingQuery === undefined) { return; }
    this.commandSearchText = next;
    if (!this.sendCommandSearchToBridge(next)) {
      this.commandSearchPendingQuery = undefined;
      this.commandSearchPendingAcked = false;
    }
  }

  /** 调用桥前的现有闸门：当前 WebView 已挂、文档就绪且仍是本形态的本机同源文档，返回当前精确 URL。 */
  private commandSearchDocumentUrl(): string {
    if (!this.alive || !this.readyDoc || !this.controllerAttached || !this.commandMenuMode() ||
      this.fileActionsMode() || this.surfaceState === STATE_UNAVAILABLE || this.surfaceState === STATE_FAILED) {
      return '';
    }
    try {
      const documentUrl: string = this.controller.getUrl();
      return this.acceptDocument(documentUrl) ? documentUrl : '';
    } catch (_) {
      return '';
    }
  }

  /**
   * 查询经 JSON.stringify 注入。桥本身没有 api.mode：以文档 start 注入的 mode 与
   * api.snapshot() 返回的实际 mode 双重校验；另加顶层文档、精确 URL 守卫。会话归属由 JS 桥保障。
   */
  private commandSearchScript(query: string, documentUrl: string, sessionId: string): string {
    const origin: string = JSON.stringify(this.origin);
    const href: string = JSON.stringify(documentUrl);
    const mode: string = JSON.stringify(DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_MENU);
    const session: string = JSON.stringify(sessionId);
    return `(function () {
      try {
        if (window !== window.top || window.location.origin !== ${origin} ||
            window.location.href !== ${href}) { return false; }
        if (globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ !== ${mode}) { return false; }
        var api = globalThis.__DSHM_NATIVE_PLUGIN_SURFACE__;
        if (!api || typeof api.snapshot !== "function" || typeof api.setSearch !== "function") { return false; }
        var snap = api.snapshot();
        if (!snap || snap.mode !== ${mode} || snap.sessionId !== ${session}) { return false; }
        return api.setSearch(${JSON.stringify(query)}) === true;
      } catch (err) {
        return false;
      }
    })()`;
  }

  /**
   * R156：命令搜索方向键桥脚本。与 setSearch 同一套主 frame / 精确 URL / 会话 / mode 防串，
   * 只调原版 popup.move 的入口 moveSearch；R161 方向 0 仅供内部 hover 调 highlightSearch，绝不执行命令。
   */
  private commandSearchMoveScript(direction: number, query: string, anchorRowId: string,
    documentUrl: string, sessionId: string): string {
    const origin: string = JSON.stringify(this.origin);
    const href: string = JSON.stringify(documentUrl);
    const mode: string = JSON.stringify(DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_MENU);
    const session: string = JSON.stringify(sessionId);
    const apiMethod: string = direction === 0 ? 'highlightSearch' : 'moveSearch';
    const apiArgs: string = direction === 0 ?
      `${JSON.stringify(query)}, ${JSON.stringify(anchorRowId)}` :
      `${direction === 1 ? '1' : '-1'}, ${JSON.stringify(query)}, ${JSON.stringify(anchorRowId)}`;
    return `(function () {
      try {
        if (window !== window.top || window.location.origin !== ${origin} ||
            window.location.href !== ${href}) { return false; }
        if (globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ !== ${mode}) { return false; }
        var api = globalThis.__DSHM_NATIVE_PLUGIN_SURFACE__;
        if (!api || typeof api.snapshot !== "function" || typeof api.${apiMethod} !== "function") { return false; }
        var snap = api.snapshot();
        if (!snap || snap.mode !== ${mode} || snap.sessionId !== ${session}) { return false; }
        return api.${apiMethod}(${apiArgs}) === true;
      } catch (err) {
        return false;
      }
    })()`;
  }

  /** R156：向新桥发一次方向移动（R161 方向 0 仅内部 hover 同步）；成功只触发既有刷新链回读 activeRowId，焦点留在搜索框。 */
  private sendCommandSearchMoveToBridge(direction: number, anchorRowId: string): boolean {
    if (!this.commandMenuSearchVisible() || !this.commandMenuSearchSynced() ||
      this.commandSearch === null || this.commandSearchComposing ||
      this.commandSearchPendingQuery !== undefined || this.commandSearchMovePending ||
      (direction !== 1 && direction !== -1 && direction !== 0) || anchorRowId.length === 0 ||
      anchorRowId.length > MAX_COMMAND_SEARCH_ACTIVE_ROW_CHARS) {
      return false;
    }
    if (direction === 0) {
      if (!this.commandSearchHighlightSupported || !anchorRowId.startsWith('opt:')) { return false; }
      const currentRows: DesktopNativePluginMenuItem[] = this.currentMenuItems();
      let available: boolean = false;
      for (let i = 0; i < currentRows.length; i++) {
        if (currentRows[i].id === anchorRowId && !currentRows[i].disabled) {
          available = true;
          break;
        }
      }
      if (!available) { return false; }
    }
    const query: string = this.commandSearch.query;
    const sessionId: string = this.sessionId;
    const documentUrl: string = this.commandSearchDocumentUrl();
    if (query.length > MAX_COMMAND_SEARCH_CHARS || documentUrl.length === 0) { return false; }
    const run: number = this.revision;
    const epoch: number = this.documentEpoch;
    const request: number = ++this.commandSearchMoveRequestSerial;
    if (direction !== 0 && this.commandSearchHoverRowId.length > 0) { this.commandSearchHoverRowId = ''; }
    this.commandSearchHoverRequestRowId = direction === 0 ? anchorRowId : '';
    this.commandSearchHoverSentRowId = direction === 0 ? anchorRowId : '';
    this.commandSearchMovePending = true;
    this.commandSearchMoveAcked = false;
    this.controller.runJavaScript(
      this.commandSearchMoveScript(direction, query, anchorRowId, documentUrl, sessionId))
      .then((result: string): void => {
        if (!this.current(run, epoch) || request !== this.commandSearchMoveRequestSerial) { return; }
        if (result !== 'true') {
          this.commandSearchMovePending = false;
          this.commandSearchMoveAcked = false;
          this.commandSearchHoverRowId = '';
          this.commandSearchHoverRequestRowId = '';
          return;
        }
        this.commandSearchMoveAcked = true;
        if (this.commandMenuSearchVisible() && this.canMeasureDocument()) { this.refreshSurfaceNow(); }
      }).catch((): void => {
        if (this.current(run, epoch) && request === this.commandSearchMoveRequestSerial) {
          this.commandSearchMovePending = false;
          this.commandSearchMoveAcked = false;
          this.commandSearchHoverRowId = '';
          this.commandSearchHoverRequestRowId = '';
        }
      });
    return true;
  }

  /** 只有最新一次查询请求才允许清 pending；失败后由下一份权威快照恢复同步。 */
  private commandSearchRequestFailed(query: string, request: number): void {
    if (request !== this.commandSearchRequestSerial || this.commandSearchPendingQuery !== query) { return; }
    this.commandSearchPendingQuery = undefined;
    this.commandSearchPendingAcked = false;
  }

  private sendCommandSearchToBridge(query: string): boolean {
    const request: number = ++this.commandSearchRequestSerial;
    this.commandSearchPendingQuery = undefined;
    this.commandSearchPendingAcked = false;
    this.commandSearchMoveRequestSerial++;
    this.commandSearchMovePending = false;
    this.commandSearchMoveAcked = false;
    this.commandSearchHoverRowId = '';
    this.commandSearchHoverRequestRowId = '';
    const sessionId: string = this.sessionId;
    const documentUrl: string = this.commandSearchDocumentUrl();
    if (query.length > MAX_COMMAND_SEARCH_CHARS || documentUrl.length === 0) { return false; }
    const run: number = this.revision;
    const epoch: number = this.documentEpoch;
    this.commandSearchPendingQuery = query;
    this.controller.runJavaScript(this.commandSearchScript(query, documentUrl, sessionId)).then((result: string): void => {
      if (!this.current(run, epoch)) { return; }
      if (request !== this.commandSearchRequestSerial || this.commandSearchPendingQuery !== query) { return; }
      if (result !== 'true') {
        this.commandSearchRequestFailed(query, request);
        return;
      }
      this.commandSearchPendingAcked = true;
      if (this.commandMenuSearchVisible() && this.canMeasureDocument()) { this.refreshSurfaceNow(); }
    }).catch((): void => {
      if (this.current(run, epoch)) { this.commandSearchRequestFailed(query, request); }
    });
    return true;
  }

  /** 清除原生搜索框的本地状态（文档重启 / 失败 / 快照 null 共用）。 */
  private resetCommandMenuSearchLocal(): void {
    this.cancelCommandSearchInitialFocus();
    this.commandSearch = null;
    this.commandSearchText = '';
    this.commandSearchPlaceholder = '';
    this.commandSearchActiveRowId = '';
    this.commandSearchMoveSupported = false;
    this.commandSearchMovePending = false;
    this.commandSearchMoveAcked = false;
    this.commandSearchMoveRequestSerial++;
    this.commandSearchHighlightSupported = false;
    this.commandSearchHoverRowId = '';
    this.commandSearchHoverRequestRowId = '';
    this.commandSearchComposing = false;
    this.commandSearchFocused = false;
    this.commandSearchPendingQuery = undefined;
    this.commandSearchPendingAcked = false;
  }

  /** R156：同步新桥支持位与 activeRowId；只更新高亮状态，不触发 query 文本回写。 */
  private applyCommandSearchActiveState(supportsMove: boolean, supportsHighlight: boolean, activeRowId: string): void {
    const previousActive: string = this.commandSearchActiveRowId;
    const previousSupport: boolean = this.commandSearchMoveSupported;
    const previousHighlight: boolean = this.commandSearchHighlightSupported;
    if (this.commandSearchMoveSupported !== supportsMove) {
      this.commandSearchMoveSupported = supportsMove;
    }
    if (this.commandSearchHighlightSupported !== supportsHighlight) {
      this.commandSearchHighlightSupported = supportsHighlight;
    }
    const nextActive: string = supportsMove ? activeRowId : '';
    if (this.commandSearchActiveRowId !== nextActive) {
      this.commandSearchActiveRowId = nextActive;
    }
    if (!supportsMove && previousSupport) {
      this.commandSearchMoveRequestSerial++;
      this.commandSearchMovePending = false;
      this.commandSearchMoveAcked = false;
      this.commandSearchHoverRowId = '';
      this.commandSearchHoverRequestRowId = '';
    } else if (previousHighlight && !supportsHighlight) {
      this.commandSearchHoverRowId = '';
      this.commandSearchHoverRequestRowId = '';
    }
    if (previousActive !== nextActive || (!previousSupport && supportsMove && nextActive.length > 0)) {
      this.scheduleCommandActiveRowScroll();
    }
  }

  /** R156：当前搜索高亮仅在搜索框聚焦且查询已同步时投影到原生行。 */
  private commandSearchActiveRowHighlighted(item: DesktopNativePluginMenuItem): boolean {
    return this.commandSearchMoveSupported && !item.disabled && item.id.length > 0 &&
      this.commandSearchActiveRowId === item.id &&
      this.commandMenuSearchVisible() && this.commandSearchFocused && this.commandMenuSearchSynced();
  }

  /** R161：新桥搜索聚焦态行底色唯一来源为原版 active，可额外显示 pending 当前悬停但绝不同时两条。 */
  private commandMenuRowHighlighted(item: DesktopNativePluginMenuItem): boolean {
    if (this.commandSearchMoveSupported && this.commandSearchHighlightSupported &&
      this.commandMenuSearchVisible() && this.commandSearchFocused) {
      if (item.disabled || item.id.length === 0) { return false; }
      if (this.commandSearchHoverRowId.length > 0) {
        return item.id === this.commandSearchHoverRowId;
      }
      return this.commandSearchActiveRowHighlighted(item);
    }
    return !item.disabled && (this.menuHover === item.id || this.menuFocus === item.id ||
      this.commandSearchActiveRowHighlighted(item));
  }

  /** R156：Enter 只认搜索聚焦、查询同步且当前层级有效可用的 active 行。 */
  private commandSearchActiveRowItem(): DesktopNativePluginMenuItem | undefined {
    if (!this.commandSearchMoveSupported || this.commandSearchMovePending ||
      !this.commandMenuSearchVisible() || !this.commandSearchFocused || !this.commandMenuSearchSynced()) {
      return undefined;
    }
    const active: string = this.commandSearchActiveRowId;
    if (active.length === 0 || !active.startsWith('opt:')) { return undefined; }
    const rows: DesktopNativePluginMenuItem[] = this.currentMenuItems();
    for (let i = 0; i < rows.length; i++) {
      if (rows[i].id === active && !rows[i].disabled) { return rows[i]; }
    }
    return undefined;
  }

  /** R161：仅搜索聚焦且新桥支持时，opt 可用行 hover 复用 moveSearch 管线调 highlightSearch；pending 只留最后一条。 */
  private onCommandMenuRowHover(item: DesktopNativePluginMenuItem, hovered: boolean): void {
    if (!this.commandSearchMoveSupported || !this.commandSearchHighlightSupported ||
      !this.commandSearchFocused || !this.commandMenuSearchVisible() || !this.commandMenuSearchSynced()) {
      return;
    }
    if (!hovered) {
      return;
    }
    if (item.disabled || !item.id.startsWith('opt:')) {
      return;
    }
    if (this.commandSearchMovePending) {
      this.commandSearchHoverRowId = item.id;
      return;
    }
    if (item.id === this.commandSearchActiveRowId) {
      this.commandSearchHoverRowId = '';
      return;
    }
    if (this.sendCommandSearchMoveToBridge(0, item.id)) {
      this.commandSearchHoverRowId = item.id;
    } else {
      this.commandSearchHoverRowId = '';
    }
  }

  private scrollCommandActiveRowIntoView(): void {
    if (this.commandSearchActiveRowId.length === 0 || !this.commandMenuSearchVisible() ||
      !this.commandSearchFocused || !this.commandMenuSearchSynced()) { return; }
    const rows: DesktopNativePluginMenuItem[] = this.currentMenuItems();
    let matched: boolean = false;
    for (let i = 0; i < rows.length; i++) {
      if (rows[i].id === this.commandSearchActiveRowId) {
        matched = true;
        break;
      }
    }
    if (!matched) { return; }
    try {
      const ui = this.getUIContext();
      const components = ui.getComponentUtils();
      const viewport = components.getRectangleById('desktopNativePluginMenuScroll');
      const row = components.getRectangleById(this.menuRowId(this.commandSearchActiveRowId));
      if (viewport.size.height <= 0 || row.size.height <= 0) { return; }
      const viewTop: number = viewport.windowOffset.y;
      const viewBottom: number = viewTop + viewport.size.height;
      const rowTop: number = row.windowOffset.y;
      const rowBottom: number = rowTop + row.size.height;
      let delta: number = 0;
      if (rowTop < viewTop) {
        delta = rowTop - viewTop;
      } else if (rowBottom > viewBottom) {
        delta = rowBottom - viewBottom;
      } else {
        return;
      }
      const deltaVp: number = ui.px2vp(delta);
      if (Math.abs(deltaVp) < 0.5) { return; }
      this.menuScroller.scrollBy(0, deltaVp);
    } catch (_) {}
  }

  private scheduleCommandActiveRowScroll(): void {
    setTimeout((): void => {
      if (!this.alive) { return; }
      this.scrollCommandActiveRowIntoView();
    }, 0);
  }

  private cancelCommandSearchInitialFocus(): void {
    if (!this.commandSearchInitialFocusPending) { return; }
    this.commandSearchInitialFocusGeneration++;
    this.commandSearchInitialFocusPending = false;
  }

  /** R160：每次搜索挂载只排一次初始聚焦；锁定本次 revision / documentEpoch / 会话与模式。 */
  private scheduleCommandSearchInitialFocus(): void {
    const generation: number = ++this.commandSearchInitialFocusGeneration;
    const run: number = this.revision;
    const epoch: number = this.documentEpoch;
    const session: string = this.sessionId;
    const mode: string = this.mode;
    const openingMenuFocus: string = this.menuFocus;
    this.commandSearchInitialFocusPending = true;
    setTimeout((): void => {
      if (generation !== this.commandSearchInitialFocusGeneration) { return; }
      this.commandSearchInitialFocusPending = false;
      if (!this.alive || !this.hostVisible || !this.readyDoc || run !== this.revision ||
        epoch !== this.documentEpoch || session !== this.sessionId || mode !== this.mode ||
        !this.commandMenuMode() || this.fileActionsMode() || this.commandSearch === null ||
        !this.commandMenuSearchVisible() || (!this.menuOpen && this.menuItems.length === 0) ||
        (this.overlayVisible && this.overlayInteractive) ||
        this.commandSearchFocused ||
        (this.menuFocus.length > 0 && this.menuFocus !== openingMenuFocus)) {
        return;
      }
      if (!this.requestMenuFocus('desktopNativePluginCommandSearch')) {
        this.scheduleMenuFocus();
      }
    }, 80);
  }

  /**
   * 同步快照里的 commandSearch：null 隐藏并清理；组字期间不被旧快照覆盖；
   * 本地刚发出的查询等待页面回显，只有确认值或页面主动变更时才回写输入框。
   */
  private applyCommandSearchSnapshot(snapshot: DesktopNativePluginSnapshot): void {
    const wasSearchAbsent: boolean = this.commandSearch === null;
    const next: DesktopNativePluginCommandSearch | null =
      this.commandMenuMode() && !this.fileActionsMode() ? snapshot.commandSearch : null;
    if (next === null) {
      this.cancelCommandSearchInitialFocus();
      if (this.commandSearch !== null || this.commandSearchText.length > 0 ||
        this.commandSearchPlaceholder.length > 0 || this.commandSearchActiveRowId.length > 0 ||
        this.commandSearchMoveSupported || this.commandSearchHighlightSupported ||
        this.commandSearchMovePending || this.commandSearchHoverRowId.length > 0 ||
        this.commandSearchComposing ||
        this.commandSearchPendingQuery !== undefined) {
        this.resetCommandMenuSearchLocal();
      }
      return;
    }
    if (this.commandSearchComposing) { return; }
    if (this.commandSearch !== null && this.commandSearch.query !== next.query) {
      this.commandSearchHoverRowId = '';
      this.commandSearchHoverRequestRowId = '';
    }
    const supportsMove: boolean = next.activeRowId !== undefined;
    const supportsHighlight: boolean = next.highlightSupported === true;
    const nextActiveRowId: string = next.activeRowId !== undefined ? next.activeRowId : '';
    if (this.commandSearch === null || this.commandSearchPlaceholder !== next.placeholder) {
      this.commandSearchPlaceholder = next.placeholder;
      this.commandSearch = { query: next.query, placeholder: next.placeholder };
    }
    if (this.commandSearchPendingQuery !== undefined) {
      if (this.commandSearchPendingAcked && next.query === this.commandSearchPendingQuery) {
        this.commandSearchPendingQuery = undefined;
        this.commandSearchPendingAcked = false;
        this.commandSearch = { query: next.query, placeholder: next.placeholder };
        if (this.commandSearchText !== next.query) { this.commandSearchText = next.query; }
        this.applyCommandSearchActiveState(supportsMove, supportsHighlight, nextActiveRowId);
      }
      return;
    }
    if (this.commandSearch !== null &&
      (this.commandSearch.query !== next.query || this.commandSearch.placeholder !== next.placeholder)) {
      this.commandSearch = { query: next.query, placeholder: next.placeholder };
    }
    if (this.commandSearchText !== next.query) { this.commandSearchText = next.query; }
    this.applyCommandSearchActiveState(supportsMove, supportsHighlight, nextActiveRowId);
    if (wasSearchAbsent && this.commandMenuSearchVisible() && !this.overlayVisible &&
      (this.menuOpen || this.menuItems.length > 0) &&
      (this.surfaceState === STATE_READY || snapshot.ready)) {
      this.scheduleCommandSearchInitialFocus();
    }
    if (!this.menuOpen && this.menuItems.length === 0) {
      this.cancelCommandSearchInitialFocus();
    }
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
        if (this.mode === DESKTOP_NATIVE_PLUGIN_MODE_MAIN_PANEL && !this.cordisPlugin) {
          this.onMainPanelSelected(id);
        }
        // R25-3：选择成功下一帧立即补拍（同页 select、零重载），新分区 / 高度当拍上屏。
        this.pollIdleMode = false;
        this.pollStableRounds = 0;
        this.lastPollText = '';
        this.refreshSurfaceNow();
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

  // 文档失效时，原生父层也要撤回旧尺寸。否则后续空快照从 0 到 0，
  // 不会再回调，页脚会留下空白，侧栏替换槽也无法恢复原生入口。
  private withdrawMeasuredSlots(): void {
    if (this.beforeReceiptTimer >= 0) { this.publishNodeBeforeSizes([]); }
    this.withdrawShell();
    if (this.sidebarFooterHeight > 0) {
      this.sidebarFooterHeight = 0;
      this.onFooterHeight(0);
    }
    if (this.sidebarSlotHeight > 0) {
      this.sidebarSlotHeight = 0;
      this.onSlotHeight(0);
    }
    if (this.inputOverlayMode()) {
      this.inputOverlayCaptureToken = '';
      this.inputOverlayRightCaptureToken = '';
      this.inputOverlayRegions = [];
      this.publishInputOverlayRightWidth(0);
      this.publishInputOverlayLeftWidth(0);
    }
  }

  private fail(): void {
    // R53-2：失败相位诊断先于 lite 回退 / 状态清零，记录当时文档与桥状态（仅枚举 / 布尔）。
    this.compatShadowLoadDiag?.(`fail lite=${this.liteSettingsAttempt ? 1 : 0} rev=${this.revision}` +
      ` state=${this.surfaceState} readyDoc=${this.readyDoc ? 1 : 0} ctl=${this.controllerAttached ? 1 : 0}` +
      ` alive=${this.alive ? 1 : 0}`);
    // R51-4：lite 尝试期间任何 FAILED 都先回退原地址（同一 C；已回退过则为 false 继续真实失败）。
    // 判 `liteSettingsAttempt` 先行：既有离线回放 harness 不注入 lite 辅助方法时保持原 fail 行为。
    if (this.liteSettingsAttempt && this.tryLiteSettingsFallback('failed')) { return; }
    if (this.liteSettingsTimer >= 0) { this.clearLiteSettingsDeadline(); }
    this.cancelSurfaceHandshake();
    // The probe's parent must receive the withdrawal before sections is reset below.
    if (this.mode === 'shell-slots') { this.withdrawShell(); }
    if (this.nodeLaneMode()) {
      this.nodeAnchors = [];
      this.refreshNodeHitRects();
    }
    if (this.mode === DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_NODE) { this.publishSeatSlotNames([]); }
    // user-actions 的 onClose 只会收回行宽，仍需先使文档世代失效，阻止迟到的回执重新点亮。
    if (this.userSlotMode()) { this.reportUserSlotSize(0, 0); }
    this.inputOverlayTimeoutWhileHidden = false;
    this.releaseCompatShadow?.();
    this.resetCompatCoverState?.();
    // R265：文档失败即作废待派发 file-row 请求并归零原版 Modal 上报。
    this.clearFileRowForDocumentChange?.(true);
    this.stop();
    this.documentEpoch++;
    this.revision++;
    this.revokeComposerProjection();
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
    this.resetRowProjectionHeight();
    if (this.approvalContentHeight !== 0) {
      this.approvalContentHeight = 0;
      this.onPluginContentHeight(0);
    }
    this.approvalExpired = false;
    if (this.approvalSurfaceMode()) { this.onPluginBinding(false, false, false); }
    this.sections = [];
    this.sectionHover = '';
    this.pollIdleMode = false;
    this.pollStableRounds = 0;
    this.lastPollText = '';
    this.selected = '';
    this.dockTabMenuId = '';
    this.menuOpen = false;
    this.commandMenuStage = '';
    this.menuItems = [];
    this.overlayVisible = false;
    this.overlayInteractive = false;
    this.overlayActionRegions = [];
    this.menuPath = [];
    this.menuFocus = '';
    this.menuHover = '';
    this.cancelMenuHoverOpen();
    this.menuLevelHeights = [];
    this.menuSubmenuRowOffsets = [];
    this.originalFallbackOnce = false;
    this.resetCommandMenuSearchLocal();
    this.surfaceState = STATE_FAILED;
    // R260：失败即撤销并清掉已签发的「原版页签菜单」委托。
    this.syncDockTabMenuDelegate();
    this.cancelInputOverlayRecovery(true);
    this.withdrawMeasuredSlots();
    if ((this.userSlotMode() || this.fileViewerMode() || this.inlineActionMenuMode()) && !this.closedOnce) {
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

  /** 子菜单卡片宽度：与原生菜单卡片同宽（紧凑 208 / 常规 232）。 */
  private menuCardWidth(): number {
    return this.compact ? 208 : 232;
  }

  /** 指定父级下的可见行（与 currentMenuItems 同一套孤儿行口径；不改动既有投影入口）。 */
  private menuItemsForParent(parent: string): DesktopNativePluginMenuItem[] {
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

  /** 第 level 张菜单卡片（0 = 顶层，n = menuPath[n-1] 的子级）对应的父 id。 */
  private menuLevelParent(level: number): string {
    if (level <= 0 || this.menuPath.length === 0) {
      return '';
    }
    const index: number = level - 1 < this.menuPath.length ? level - 1 : this.menuPath.length - 1;
    return this.menuPath[index];
  }

  /** 第 level 张卡片渲染的行；侧向链路与内联钻取共用同一套 parentId 过滤。 */
  private menuLevelRows(level: number): DesktopNativePluginMenuItem[] {
    return this.menuItemsForParent(this.menuLevelParent(level));
  }

  private menuLevelHeight(level: number): number {
    return level >= 0 && level < this.menuLevelHeights.length ? this.menuLevelHeights[level] : 0;
  }

  private syncMenuLevelHeight(level: number, height: number): void {
    if (level < 0 || height <= 0) {
      return;
    }
    const next: number[] = this.menuLevelHeights.slice();
    while (next.length <= level) {
      next.push(0);
    }
    if (Math.abs(next[level] - height) < 0.5) {
      return;
    }
    next[level] = height;
    this.menuLevelHeights = next;
  }

  /** 顶层菜单卡片在浮层视口内的 x：沿用既有的右上角 12vp 边距。 */
  private menuRootCardX(): number {
    if (this.menuViewportWidth <= 0) {
      return 0;
    }
    const edge: number = DESKTOP_SUBMENU_VIEWPORT_EDGE;
    return Math.max(edge, this.menuViewportWidth - edge - this.menuCardWidth());
  }

  /** 逐层计算每张卡片的落位：一侧放不下时换更宽裕的一侧，两侧都窄则整条链路退回内联钻取。 */
  private menuSideCardPlacement(level: number): DesktopSubmenuPlacement {
    const cardWidth: number = this.menuCardWidth();
    let x: number = this.menuRootCardX();
    let y: number = 56;
    if (level <= 0) {
      return { inline: false, side: '', x: x, y: y };
    }
    for (let k = 1; k <= level; k++) {
      const parentRect: DesktopSubmenuRect = { x: x, y: y, width: cardWidth, height: this.menuLevelHeight(k - 1) };
      const placement: DesktopSubmenuPlacement = placeDesktopSubmenu(parentRect, this.menuViewportWidth,
        this.menuViewportHeight, cardWidth, this.menuLevelHeight(k),
        this.menuSubmenuRowOffsets[k - 1] ?? 0);
      if (placement.inline) {
        return { inline: true, side: DESKTOP_SUBMENU_SIDE_INLINE, x: x, y: y };
      }
      x = placement.x;
      y = placement.y;
    }
    return { inline: false, side: DESKTOP_SUBMENU_SIDE_RIGHT, x: x, y: y };
  }

  private menuSideCardX(level: number): number {
    return this.menuSideCardPlacement(level).x;
  }

  private menuSideCardY(level: number): number {
    return this.menuSideCardPlacement(level).y;
  }

  private menuSideLevels(): number[] {
    const levels: number[] = [];
    for (let i = 0; i <= this.menuPath.length; i++) {
      levels.push(i);
    }
    return levels;
  }

  /** 侧向子菜单是否可用：视口已测量，且链路每层都能在左侧或右侧完整放下整张卡片。 */
  private menuSideFlyoutActive(): boolean {
    if (this.menuPath.length === 0 || this.menuViewportWidth <= 0 || this.menuViewportHeight <= 0) {
      return false;
    }
    return !this.menuSideCardPlacement(this.menuPath.length).inline;
  }

  /** 行所在层级（顶层 = 0）；按 parentId 逐级回算，避免把子菜单行误当顶层。 */
  private menuLevelOfItem(item: DesktopNativePluginMenuItem): number {
    let level: number = 0;
    let current: DesktopNativePluginMenuItem | undefined = item;
    let guard: number = 0;
    while (current !== undefined && current.parentId.length > 0 && guard < this.menuItems.length) {
      const parent: DesktopNativePluginMenuItem | undefined = this.menuItemById(current.parentId);
      if (parent === undefined) {
        break;
      }
      level++;
      current = parent;
      guard++;
    }
    return level;
  }

  /** 从顶层到该父行的完整展开路径；父行本身也可从子级进入（保留祖先链）。 */
  private menuPathForItem(item: DesktopNativePluginMenuItem): string[] {
    const chain: string[] = [item.id];
    let current: DesktopNativePluginMenuItem | undefined = item;
    let guard: number = 0;
    while (current !== undefined && current.parentId.length > 0 && guard < this.menuItems.length) {
      const parent: DesktopNativePluginMenuItem | undefined = this.menuItemById(current.parentId);
      if (parent === undefined || chain.indexOf(parent.id) >= 0) {
        break;
      }
      chain.unshift(parent.id);
      current = parent;
      guard++;
    }
    return chain;
  }

  private cancelMenuHoverOpen(): void {
    if (this.menuHoverTimer !== -1) {
      clearTimeout(this.menuHoverTimer);
      this.menuHoverTimer = -1;
    }
    this.menuHoverPendingId = '';
  }

  /**
   * 记下打开子菜单的父行在父卡片内的纵向偏移：子卡片顶部对齐该行（Menu `.submenu` 的
   * row-offset 锚点），行超出视口底部时由 placeDesktopSubmenu 夹取。量不到时退回 0（卡片顶部）。
   */
  private menuRowOffset(rowId: string, parentLevel: number): number {
    try {
      const ui = this.getUIContext();
      const components = ui.getComponentUtils();
      const cardId: string = this.menuSideFlyoutActive() ?
        'desktopNativePluginMenuSide-' + parentLevel : 'desktopNativePluginMenuRoot';
      const card = components.getRectangleById(cardId);
      const row = components.getRectangleById(this.menuRowId(rowId));
      const offset: number = ui.px2vp(Number(row.windowOffset.y) - Number(card.windowOffset.y));
      return Math.max(0, offset);
    } catch (_) {
      return 0;
    }
  }

  private showMenuChildren(item: DesktopNativePluginMenuItem): void {
    const path: string[] = this.menuPathForItem(item);
    const depth: number = path.length - 1;
    const offset: number = this.menuRowOffset(item.id, Math.min(this.menuPath.length, depth));
    this.menuSubmenuRowOffsets = path.map((id: string, index: number): number => {
      if (index === depth) { return offset; }
      return this.menuPath[index] === id ? (this.menuSubmenuRowOffsets[index] ?? 0) : 0;
    });
    this.menuPath = path;
  }

  private scheduleMenuHoverOpen(id: string): void {
    if (this.menuHoverPendingId === id && this.menuHoverTimer !== -1) {
      return;
    }
    this.cancelMenuHoverOpen();
    this.menuHoverPendingId = id;
    this.menuHoverTimer = setTimeout((): void => {
      this.menuHoverTimer = -1;
      const pending: string = this.menuHoverPendingId;
      this.menuHoverPendingId = '';
      if (!this.alive || pending !== id || this.menuPointerTouch) {
        return;
      }
      const live: DesktopNativePluginMenuItem | undefined = this.menuItemById(id);
      if (live === undefined || live.disabled || !live.hasChildren) {
        return;
      }
      if (this.commandMenuSearchVisible() && this.commandSearchFocused) {
        return;
      }
      if (this.commandMenuMode() && !this.commandMenuSearchSynced()) {
        return;
      }
      this.showMenuChildren(live);
    }, 160);
  }

  /**
   * 子菜单悬停展开：仅桌面指针（鼠标 / 触控板）触发；触摸输入只认点按，
   * 避免触摸抬起后的 hover 事件误展开。搜索框聚焦时沿用既有高亮同步，不抢层层级。
   */
  private onNativeMenuRowHover(item: DesktopNativePluginMenuItem, hovered: boolean): void {
    if (!hovered) {
      if (this.menuHoverPendingId === item.id) {
        this.cancelMenuHoverOpen();
      }
      return;
    }
    if (item.disabled) {
      return;
    }
    if (this.commandMenuSearchVisible() && this.commandSearchFocused) {
      this.cancelMenuHoverOpen();
      return;
    }
    const level: number = this.menuLevelOfItem(item);
    if (item.hasChildren) {
      if (this.menuPath.length > level && this.menuPath[level] === item.id) {
        this.cancelMenuHoverOpen();
        return;
      }
      this.scheduleMenuHoverOpen(item.id);
      return;
    }
    this.cancelMenuHoverOpen();
    if (this.menuPointerTouch) {
      return;
    }
    if (this.menuPath.length > level) {
      this.menuPath = this.menuPath.slice(0, level);
      this.menuFocus = '';
    }
  }

  private noteMenuTouchDown(): void {
    this.menuPointerTouch = true;
    this.cancelMenuHoverOpen();
  }

  private noteMenuMouseEvent(event: MouseEvent): void {
    if (event.action === MouseAction.Move && (event.source === SourceType.Mouse ||
      event.sourceTool === SourceTool.MOUSE || event.sourceTool === SourceTool.TOUCHPAD)) {
      this.menuPointerTouch = false;
    }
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
    if (this.commandMenuMode() && !this.commandMenuSearchSynced()) {
      return;
    }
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
    this.cancelMenuHoverOpen();
    this.showMenuChildren(item);
    this.menuFocus = '';
    this.menuHover = '';
    this.scheduleMenuFocus();
  }

  private backMenu(): void {
    if (this.menuPath.length === 0) {
      return;
    }
    this.cancelMenuHoverOpen();
    const parentId: string = this.menuPath[this.menuPath.length - 1];
    this.menuPath = this.menuPath.slice(0, this.menuPath.length - 1);
    this.menuLevelHeights = this.menuLevelHeights.slice(0, this.menuPath.length + 1);
    this.menuFocus = '';
    this.menuHover = '';
    this.scheduleMenuFocusRow(parentId);
  }

  /** 子菜单返回后把焦点落回真正打开它的父行；父行已消失 / 禁用再退回既有首行兜底。 */
  private scheduleMenuFocusRow(rowId: string): void {
    if (this.inlineActionMenuMode()) {
      return;
    }
    setTimeout((): void => {
      if (!this.alive || (this.overlayVisible && this.overlayInteractive) ||
        (!this.menuRowsVisible() && !this.commandMenuMode())) {
        return;
      }
      if (this.commandSearchInitialFocusPending) {
        return;
      }
      if (this.commandSearchFocused && this.commandMenuSearchVisible()) {
        return;
      }
      const item: DesktopNativePluginMenuItem | undefined = this.menuItemById(rowId);
      if (item !== undefined && !item.disabled && this.requestMenuFocus(this.menuRowId(rowId))) {
        return;
      }
      this.scheduleMenuFocus();
    }, 80);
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
      if (this.commandSearchInitialFocusPending) {
        return;
      }
      if (this.commandSearchFocused && this.commandMenuSearchVisible()) {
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

  /** 命令选择器的键盘关闭请求：宿主有绑定交给宿主处理回焦，无绑定保持旧 onClose 行为。 */
  private dismissCommandByKeyboard(): void {
    if (this.commandMenuMode() && !this.fileActionsMode() && this.onCommandKeyboardDismiss !== undefined) {
      this.onCommandKeyboardDismiss();
      return;
    }
    this.onClose();
  }

  /** 命令卡片 Close 行的按键：Esc / Shift+Tab 走键盘回焦 hook，Enter / 空格保持宿主关闭。 */
  private commandCloseKey(event: KeyEvent): boolean {
    if (event.type !== KeyType.Down || event.metaKey === 1) {
      return false;
    }
    const key: number = event.keyCode;
    if (key === KeyCode.KEYCODE_ESCAPE) {
      this.dismissCommandByKeyboard();
      event.stopPropagation();
      return true;
    }
    if (key === KeyCode.KEYCODE_TAB) {
      if (event.getModifierKeyState?.(['Ctrl']) === true || event.getModifierKeyState?.(['Alt']) === true) {
        return false;
      }
      if (event.getModifierKeyState?.(['Shift']) === true) {
        this.dismissCommandByKeyboard();
        event.stopPropagation();
        return true;
      }
      return false;
    }
    if (key === KeyCode.KEYCODE_ENTER || key === KeyCode.KEYCODE_NUMPAD_ENTER ||
      key === KeyCode.KEYCODE_SPACE) {
      this.onClose();
      event.stopPropagation();
      return true;
    }
    return false;
  }

  /** R156：新桥 ArrowUp/Down 只调 moveSearch 并保持搜索框焦点；空结果 / 未同步 / 请求在途不发桥调用。 */
  private commandSearchArrowKey(key: number, event: KeyEvent): boolean {
    const direction: number = key === KeyCode.KEYCODE_DPAD_DOWN ? 1 : -1;
    const rows: DesktopNativePluginMenuItem[] = this.currentMenuItems();
    let anchorRowId: string = '';
    let firstOptRowId: string = '';
    for (let i = 0; i < rows.length; i++) {
      const row: DesktopNativePluginMenuItem = rows[i];
      if (row.disabled || row.id.length === 0 || !row.id.startsWith('opt:')) { continue; }
      if (firstOptRowId.length === 0) { firstOptRowId = row.id; }
      if (row.id === this.commandSearchActiveRowId) {
        anchorRowId = row.id;
        break;
      }
    }
    if (anchorRowId.length === 0) { anchorRowId = firstOptRowId; }
    if (anchorRowId.length === 0 || this.commandSearchMovePending) {
      event.stopPropagation();
      return true;
    }
    if (!this.sendCommandSearchMoveToBridge(direction, anchorRowId)) { return false; }
    event.stopPropagation();
    return true;
  }

  /**
   * 搜索框物理键：非组字 Esc 关闭；↑↓ 新桥走 moveSearch、旧桥回退 R155 行焦点；
   * 普通 Tab 与 Enter 一样接受当前 active，Shift+Tab 等同 Esc。
   * 空结果 / 未同步 / 移动在途时不确认旧行：未同步时放行，移动在途时只消费按键。
   */
  private commandSearchKey(event: KeyEvent): boolean {
    if (this.commandSearchComposing || event.type !== KeyType.Down) {
      return false;
    }
    const key: number = event.keyCode;
    if (key === KeyCode.KEYCODE_ESCAPE) {
      this.dismissCommandByKeyboard();
      event.stopPropagation();
      return true;
    }
    if (key === KeyCode.KEYCODE_DPAD_DOWN || key === KeyCode.KEYCODE_DPAD_UP) {
      if (!this.commandMenuSearchSynced()) {
        return false;
      }
      if (this.commandSearchMoveSupported) {
        return this.commandSearchArrowKey(key, event);
      }
      // R155 旧桥回退：没有 activeRowId 时仍把焦点交给首个/末个可用原生行。
      const rows: DesktopNativePluginMenuItem[] = this.currentMenuItems();
      let targetId: string = '';
      if (key === KeyCode.KEYCODE_DPAD_DOWN) {
        for (let i = 0; i < rows.length; i++) {
          if (!rows[i].disabled && rows[i].id.length > 0) {
            targetId = this.menuRowId(rows[i].id);
            break;
          }
        }
      } else {
        for (let i = rows.length - 1; i >= 0; i--) {
          if (!rows[i].disabled && rows[i].id.length > 0) {
            targetId = this.menuRowId(rows[i].id);
            break;
          }
        }
      }
      if (targetId.length === 0 || !this.requestMenuFocus(targetId)) {
        return false;
      }
      event.stopPropagation();
      return true;
    }
    if (key === KeyCode.KEYCODE_TAB) {
      if (event.metaKey === 1 || event.getModifierKeyState?.(['Ctrl']) === true ||
        event.getModifierKeyState?.(['Alt']) === true) {
        return false;
      }
      if (event.getModifierKeyState?.(['Shift']) === true) {
        this.dismissCommandByKeyboard();
        event.stopPropagation();
        return true;
      }
    }
    if (key === KeyCode.KEYCODE_ENTER || key === KeyCode.KEYCODE_NUMPAD_ENTER ||
      key === KeyCode.KEYCODE_TAB) {
      if (!this.commandMenuSearchSynced()) {
        return false;
      }
      if (this.commandSearchMovePending) {
        event.stopPropagation();
        return true;
      }
      const activeItem: DesktopNativePluginMenuItem | undefined = this.commandSearchActiveRowItem();
      if (activeItem === undefined) {
        return false;
      }
      this.activateMenuRow(activeItem);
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
    // 行闭包可能来自上一份快照：键盘动作一律按 id 取实时行，禁用 / 子菜单标记都以最新模型为准。
    const live: DesktopNativePluginMenuItem = this.menuItemById(item.id) ?? item;
    if (key === KeyCode.KEYCODE_ENTER || key === KeyCode.KEYCODE_NUMPAD_ENTER ||
      key === KeyCode.KEYCODE_SPACE) {
      this.activateMenuRow(live);
      event.stopPropagation();
      return true;
    }
    if (key === KeyCode.KEYCODE_DPAD_RIGHT && live.hasChildren) {
      this.enterMenu(live);
      event.stopPropagation();
      return true;
    }
    if (key === KeyCode.KEYCODE_ESCAPE || key === KeyCode.KEYCODE_DPAD_LEFT) {
      const sideActive: boolean = this.menuSideFlyoutActive();
      const level: number = sideActive ? this.menuLevelOfItem(live) : this.menuPath.length;
      if (sideActive && this.menuPath.length > level) {
        // 当前卡片仍有更深子菜单（侧向链路）：只收起更深层级，焦点留在实际所在行。
        this.cancelMenuHoverOpen();
        this.menuPath = this.menuPath.slice(0, level);
        this.menuFocus = live.id;
        event.stopPropagation();
        return true;
      }
      if (this.menuPath.length > 0) {
        this.backMenu();
        event.stopPropagation();
        return true;
      }
      if (key === KeyCode.KEYCODE_ESCAPE && this.commandMenuMode() && !this.fileActionsMode()) {
        this.dismissCommandByKeyboard();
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
    const rows: DesktopNativePluginMenuItem[] = this.menuSideFlyoutActive() ?
      this.menuLevelRows(this.menuLevelOfItem(live)) : this.currentMenuItems();
    if (rows[index] === undefined || rows[index].id !== live.id || live.disabled) {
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
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_FORGE_REVIEW) {
      return $r('app.string.desktop_forge_review_title');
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
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_IMAGES) {
      return $r('app.string.desktop_native_plugin_user_images_title');
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_CONTENT) {
      return $r('app.string.desktop_native_plugin_user_content_title');
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT) {
      return $r('app.string.desktop_native_plugin_user_text_title');
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT_NODE) {
      return $r('app.string.desktop_native_plugin_user_text_node_title');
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

  /**
   * 页面级无障碍文本：user-before 原位面承载第三方插件扩展内容，必须给出内容语义标签，
   * 而不是泛化的“插件扩展”外壳标题（`headerRes()`），否则读屏只能听到一个空壳名字（FR-006）。
   * 其余模式仍沿用外壳标题。
   */
  private pageAccessibilityText(): Resource {
    if (desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_USER_BEFORE) {
      return $r('app.string.desktop_native_plugin_user_before_a11y');
    }
    return this.headerRes();
  }

  /** user-before 补一句内容描述，帮助读屏说明这一区域可能含插件的可交互控件；其余模式复用标题。 */
  private pageAccessibilityDescription(): Resource {
    if (desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_USER_BEFORE) {
      return $r('app.string.desktop_native_plugin_user_before_a11y_desc');
    }
    return this.headerRes();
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
      mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_IMAGES ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_CONTENT ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_ACTIONS ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT_NODE ||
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
      mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_IMAGES ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_CONTENT ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_ACTIONS ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT_NODE ||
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
      mode === DESKTOP_NATIVE_PLUGIN_MODE_ACTION_CARD ||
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
      mode === DESKTOP_NATIVE_PLUGIN_MODE_ACTION_CARD ||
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
        Button($r('app.string.desktop_native_plugin_shell_close'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
          .key('desktopNativePluginAssistantEmptyClose').height(32).fontSize(Fs.CAPTION)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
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
            if (this.surfaceState === STATE_FAILED || this.surfaceState === STATE_UNAVAILABLE) {
              Button($r('app.string.desktop_native_plugin_surface_retry'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
                .key('desktopNativePluginShellRetry').height(32).fontSize(Fs.CAPTION)
                .focusBox(desktopFocusBox()).focusOnTouch(false)
                .constraintSize({ minWidth: 64 }).padding({ left: 12, right: 12 }).borderRadius(Radius.S)
                .backgroundColor(Color.Transparent).border({ width: 0.5, color: $r('app.color.workspace_border') })
                .fontColor($r('sys.color.font_primary')).onClick((): void => { this.reload(); })
            }
            Button($r('app.string.desktop_native_plugin_shell_close'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
              .key('desktopNativePluginShellClose').height(32).fontSize(Fs.CAPTION)
              .focusBox(desktopFocusBox()).focusOnTouch(false)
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
      Button($r('app.string.desktop_native_plugin_shell_close'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
        .key(this.heroOptionsMode() ? 'desktopNativePluginHeroOptionsClose' :
          this.sidebarSessionDetailsMode() ? 'desktopNativePluginSidebarSessionDetailsClose' :
          this.sessionPanelMode() ? 'desktopNativePluginSessionPanelClose' :
          this.composerDockMode() ? 'desktopNativePluginComposerDockClose' :
          'desktopNativePluginAssistantClose')
        .height(32).fontSize(Fs.CAPTION).focusBox(desktopFocusBox()).focusOnTouch(false)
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
    // 整壳槽位与原位通道都没有可显示的原生状态卡：未注册 / 没有已核验矩形时就该什么都不出现，
    // 失败也保持透明。@Builder 内不允许 return 提前退出，改用条件包裹整段 UI，
    // 渲染语义与提前返回一致。
    // R265：file-row opt-in 的独立 verified Modal 可见时，不画普通空态 / 加载 / 失败状态卡遮挡它；
    // 其余模式与未显示 Modal 时的状态卡保持原样。
    if (!this.shellSlotMode() && !this.nodeLaneMode() &&
      !(this.fileRowHostEnabled?.() === true && this.fileRowWebModalVisible())) {
      if (this.overlayMode()) {
        this.shellStateCard()
        if ((this.assistantActionsMode() && !this.assistantEmpty && this.bodyReady && !this.nodeLaneMode() ||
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
          if (this.surfaceState === STATE_FAILED || this.surfaceState === STATE_UNAVAILABLE) {
            // R21-2 / R19 #6：通用 Button.md（Button.module.css:2-25）h36 / radius-md 12 / 14-22 / padding 0 14。
            // R35-1：不可用态（Alive=false / URL 无效等）同样保持可见可达的重试入口，不再只有文案。
            Button($r('app.string.desktop_native_plugin_surface_retry'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
              .key('desktopNativePluginSurfaceRetry').height(36).fontSize(Fs.SECONDARY)
              .constraintSize({ minWidth: 72 }).padding({ left: 14, right: 14 }).borderRadius(Radius.M)
              .backgroundColor(Color.Transparent).border({ width: 0.5, color: $r('app.color.workspace_border') })
              .fontColor($r('sys.color.font_primary'))
              .focusBox(desktopFocusBox()).focusOnTouch(false)
              .onClick((): void => { this.reload(); })
          }
        }.width('100%').height('100%').justifyContent(FlexAlign.Center)
      }
    }
  }

  /** 主区插件面板 / 会话视图 / 会话头部浮层都带原生返回；会话视图回到当前会话。 */
  private showsBackButton(): boolean {
    const mode: string = desktopNativePluginSurfaceMode(this.mode);
    return mode === DESKTOP_NATIVE_PLUGIN_MODE_MAIN_PANEL ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_VIEWS ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_SESSION_HEADER ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_PLUGIN_CONFIG ||
      mode === DESKTOP_NATIVE_PLUGIN_MODE_FORGE_REVIEW ||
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
        Button($r('app.string.desktop_native_plugin_surface_reload'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          .key('desktopNativePluginSurfaceReload').height(32).fontSize(Fs.CAPTION)
          .padding({ left: 8, right: 8 }).borderRadius(Radius.S)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onClick((): void => { this.reload(); })
        if (this.dockTabMenuVisible()) {
          // 右坞专属：把快照里的活跃页签交回原版页面开菜单，样式与上方 reload 保持一致。
          Button($r('app.string.desktop_native_plugin_dock_tab_menu'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
            .key('desktopNativePluginDockTabMenu').height(32).fontSize(Fs.CAPTION)
            .padding({ left: 8, right: 8 }).borderRadius(Radius.S)
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .onClick((): void => { this.openDockTabMenu(); })
        }
        if (this.showsBackButton()) {
          Button($r('app.string.desktop_native_plugin_main_close'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
            .key(this.backButtonId()).height(32).fontSize(Fs.CAPTION)
            .padding({ left: 8, right: 8 }).borderRadius(Radius.S)
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .onClick((): void => { this.onClose(); })
        }
      }.width('100%').alignItems(VerticalAlign.Center)
      if (this.pluginConfigMode() && this.pluginConfigBundle.trim().length > 0) {
        // WebUI 的配置页由详情页自己的面包屑标出"在配置哪个包"（PluginManagerPage.tsx
        // DetailTop：chevron + 包名）。覆盖层只露出 `[data-plugin-config]` 区块、不画原版头部，
        // 所以这里补一条最小壳：包名（行名由原版表单自己的标题承担）。
        Text(this.pluginConfigBundle.trim()).key('desktopPluginStockConfigBundle')
          .fontSize(Fs.MICRO).fontColor($r('sys.color.font_tertiary'))
          .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%')
      }
      if (this.sections.length > 0 && !this.generalExtensionsMode()) {
        Flex({ direction: FlexDirection.Row, wrap: FlexWrap.Wrap, justifyContent: FlexAlign.Start }) {
          ForEach(this.sections, (row: DesktopNativePluginSection): void => {
            Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
              Text(safeDesktopNativePluginLabel(row.label, row.id))
                // WebUI SettingsRoot.module.css:171-190 `.navCell`：label 14/22/400（label-primary，不随选中加粗）。
                .fontSize(Fs.SECONDARY).lineHeight(22).fontWeight(FontWeight.Normal) // token-exempt: WebUI SettingsRoot .navCell 14/22
                .fontColor($r('sys.color.font_primary'))
                .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
            }
              .key('desktopNativePluginSurfaceSection-' + row.id)
              // WebUI SettingsRoot.module.css:173-181 `.navCell`：高 40、r12、padding 9 16 9 12。
              .height(40)
              .constraintSize({ minWidth: 64, maxWidth: 220 })
              .padding({ top: 9, bottom: 9, left: 12, right: 16 }).borderRadius(Radius.M)
              // WebUI `SettingsRoot.module.css:173-200`：选中项中性灰底 + label-primary 字，不用系统 brand 蓝。
              // R21-2：`.navCell{border:none}` —— 未选中行不再画 0.5px 描边；
              // `:hover{background:interactive-bg-hover}` —— 未选中 hover 走 desktop_surface_hover 自绘 wash，
              // 关闭系统 20% 灰底（HoverEffect.None）。选中态底色优先，不被 hover 覆盖。
              .backgroundColor(this.selected === row.id ? $r('app.color.desktop_settings_nav_selected') :
                (this.sectionHover === row.id ? $r('app.color.desktop_surface_hover') : Color.Transparent))
              .hoverEffect(HoverEffect.None)
              .onHover((hovered: boolean): void => {
                if (hovered) { this.sectionHover = row.id; }
                else if (this.sectionHover === row.id) { this.sectionHover = ''; }
              })
              .focusBox(desktopFocusBox()).focusOnTouch(false)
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
    // R265：file-row opt-in conversation-node 与既有透明浮层同口径，放大同一 WebView 时露出原生底。
    if (this.fileRowHostEnabled?.() === true) {
      return Color.Transparent;
    }
    if (this.overlayMode() || this.inlineMode() || this.managerSlotMode() || this.heroFrameMode()) {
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
      this.conversationViewsMode() || this.forgeReviewMode() ?
      $r('app.color.workspace_canvas') : $r('app.color.desktop_settings_panel');
  }

  /** 原生菜单形态下页面只承载原版提示 / 弹窗：可见性完全由 overlayVisible 决定（即使 ready=false）。 */
  private webOpacity(): number {
    if (this.compatShadowCovering?.() === true) { return 0; }
    if (this.mode === 'shell-slots') { return this.inspectorInteractive() ? 1 : 0; }
    // 槽位贡献只在实测高度 > 0 时露出：未就绪 / 不可隔离保持透明，等宿主退兜底。
    if (this.managerSlotMode()) { return this.bodyReady && this.managerSlotHeight > 0 ? 1 : 0; }
    if (this.shellSlotMode()) { return this.bodyReady ? 1 : 0; }
    if (this.fileViewerMode()) { return this.bodyReady ? 1 : 0; }
    // 原位通道：页面底色本就透明，但 body 一 hidden 就没有可看内容；
    // 只有"正文就绪 + 至少一条已定位矩形"才露出，其它情况保持整层不可见。
    if (this.nodeLaneMode()) { return this.bodyReady && this.nodeHitRects.length > 0 ? 1 : 0; }
    if (this.rowProjectionMode()) { return this.bodyReady ? 1 : 0; }
    if (this.inlineMode()) { return this.inlineInteractive() ? 1 : 0; }
    if (this.nativeMenuMode() || this.commandMenuMode()) {
      return this.overlayVisible ? 1 : 0;
    }
    // 助手消息操作面只在"这条消息的目标 + 会话"都对上时露出；否则等超时。
    // 插件配置面同理：只有 stock 详情里的原版配置区块真的在屏上（ready）才露出页面。
    // action-card：桥已回包即让 ArkWeb 上屏（页面已注入 body 隐藏 CSS，不露正文），
    // 避免后台隐藏态冻结页面定时器，导致会话列表 / openSession 重试永不推进；
    // 卡片放行与命中仍由 bodyReady 闸门决定（webHitTest 在 bodyReady 前恒为 None）。
    if (desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_ACTION_CARD) {
      return this.bodyReady || this.actionCardBridgeSeen ? 1 : 0;
    }
    // R265：file-row opt-in 的独立 Modal 只信已校验文档 / lease 的 verified visible；
    // 普通 conversation-node 仍依赖正文 bodyReady，不改变 settings / composer / 其它 probe。
    if (this.fileRowHostEnabled?.() === true) {
      return this.fileRowWebModalVisible() ? 1 : 0;
    }
    if (this.inputOverlayMode() || this.assistantActionsMode() || this.optionsOverlayMode() ||
      this.sessionPanelMode() || this.pluginConfigMode()) {
      return this.bodyReady ? 1 : 0;
    }
    // composer-seats：零 ready 槽时整页透明；有任一槽就绪才让原版控件上屏。
    if (desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_SEATS) {
      return this.bodyReady ? 1 : 0;
    }
    // 审批 / 计划评审：只有绑定成立且量到高度才露出；过期仍可见（页面自己切到不可点击）。
    // hero-frame：只有第三方包裹层真的被隔离出来才露出；否则整层透明，官方正文照常。
    if (this.approvalSurfaceMode() || this.heroFrameMode()) {
      return this.bodyReady ? 1 : 0;
    }
    // 会话视图只看正文快照：禁用后页面回落到原版普通聊天，绝不能再露出这一层。
    if (this.conversationViewsMode() || this.forgeReviewMode()) {
      return this.bodyReady ? 1 : 0;
    }
    if (this.generalExtensionsMode() && this.generalExtensionsEmpty) {
      return 0;
    }
    return this.surfaceState === STATE_READY ? 1 : 0;
  }

  /** 输入默认交给原生菜单行；只有原版浮层声明可交互时才由页面接管。 */
  private webHitTest(): HitTestMode {
    if (this.compatShadowCovering?.() === true) { return HitTestMode.None; }
    if (this.mode === 'shell-slots') { return this.inspectorInteractive() ? HitTestMode.Default : HitTestMode.None; }
    // R24：隐藏探针面 / pointer-passive 整壳槽不接命中（宿主包装 hitTestBehavior(None) 的内层兜底）。
    if (this.hiddenProbeSurface) { return HitTestMode.None; }
    // R265：file-row opt-in 仅 verified visible && interactive 且非隐藏探针面时接管命中；纯 toast 仍穿透。
    if (this.fileRowHostEnabled?.() === true) {
      return this.fileRowWebModalInteractive() ? HitTestMode.Default : HitTestMode.None;
    }
    if (this.mode === DESKTOP_NATIVE_PLUGIN_MODE_SHELL_QUOTA_NOTICE ||
      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_ROOT_SLOT ||
      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_PICKER_DIRECTORY_FLOW ||
      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_TOAST ||
      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_CONTEXT_MENU_BUTTON ||
      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_PICKER ||
      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_TOAST_CONTENT) {
      return HitTestMode.None;
    }
    // 槽位贡献：只有原版区块真的量到高度才接命中，否则让位给原生兜底 / 兄弟控件。
    // R20-A：probeOnly 探针面只负责量高，任何时候都不接命中。
    if (this.managerSlotMode()) { return !this.managerSlotProbe && this.bodyReady && this.managerSlotHeight > 0 ? HitTestMode.Default : HitTestMode.None; }
    if (this.shellBarMode()) { return !this.shellBarPaused && this.bodyReady && this.shellControls.length > 0 ? HitTestMode.Default : HitTestMode.None; }
    if (this.shellSlotMode()) { return this.bodyReady ? HitTestMode.Default : HitTestMode.None; }
    // 原位通道：有已核验矩形才接管命中；矩形外的指针继续落到原生正文（滚动 / 原生行不受影响）。
    // 注意这里**不再**恒为 None：匹配区域里的插件控件必须能收到点击，由 `responseRegion` 收边。
    if (this.nodeLaneMode()) { return this.bodyReady && this.nodeHitRects.length > 0 ? HitTestMode.Default : HitTestMode.None; }
    // 行内投影：卡片浮在侧栏右侧、不盖原生行，有内容时整张卡可交互，没内容时整层不接命中。
    if (this.rowProjectionMode()) { return this.rowProjectionHitMode(); }
    // hero-frame 只画第三方包裹装饰，命中永远留给原生正文与输入区。
    if (this.heroFrameMode()) { return HitTestMode.None; }
    if (this.fileViewerMode()) { return this.bodyReady ? HitTestMode.Default : HitTestMode.None; }
    if (this.inlineMode()) { return this.inlineInteractive() ? HitTestMode.Default : HitTestMode.None; }
    if (this.nativeMenuMode() || this.commandMenuMode()) {
      return this.overlayVisible && (this.overlayInteractive || this.toastHasActionRegions()) ?
        HitTestMode.Default : HitTestMode.None;
    }
    if (this.inputOverlayMode()) {
      return this.bodyReady && this.inputOverlayRegions.length > 0 ? HitTestMode.Default : HitTestMode.None;
    }
    if (desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_SEATS) {
      return this.bodyReady && this.composerSeatHitRects.length > 0 ? HitTestMode.Default : HitTestMode.None;
    }
    if (this.assistantActionsMode() || this.optionsOverlayMode() || this.sessionPanelMode() ||
      this.pluginConfigMode()) {
      return this.bodyReady ? HitTestMode.Default : HitTestMode.None;
    }
    if (this.approvalSurfaceMode()) {
      return this.bodyReady && !this.approvalExpired ? HitTestMode.Default : HitTestMode.None;
    }
    if (this.conversationViewsMode() || this.forgeReviewMode()) {
      return this.bodyReady ? HitTestMode.Default : HitTestMode.None;
    }
    if (this.generalExtensionsMode() && this.generalExtensionsEmpty) {
      return HitTestMode.None;
    }
    return this.surfaceState === STATE_READY ? HitTestMode.Default : HitTestMode.None;
  }

  private webAccessible(): boolean {
    if (this.compatShadowCovering?.() === true) { return false; }
    if (this.mode === 'shell-slots') { return this.inspectorInteractive(); }
    // R24：隐藏探针面永不进入无障碍树（加载 / 回报链路不变）。
    if (this.hiddenProbeSurface) { return false; }
    // R265：file-row opt-in 仅 verified visible && interactive 且非隐藏探针面时进入无障碍树；纯 toast 不进入。
    if (this.fileRowHostEnabled?.() === true) {
      return this.fileRowWebModalInteractive();
    }
    if (this.shellBarPaused) { return false; }
    // R24：pointer-passive 整壳槽不进读屏；真实交互槽（shell-leading / shell-bottom）仍走 shellBar 分支。
    if (this.mode === DESKTOP_NATIVE_PLUGIN_MODE_SHELL_QUOTA_NOTICE ||
      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_ROOT_SLOT ||
      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_PICKER_DIRECTORY_FLOW ||
      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_TOAST ||
      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_CONTEXT_MENU_BUTTON ||
      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_PICKER ||
      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_TOAST_CONTENT) {
      return false;
    }
    if (this.managerSlotMode()) { return !this.managerSlotProbe && this.bodyReady && this.managerSlotHeight > 0; }
    if (this.shellSlotMode()) { return this.bodyReady; }
    if (this.nodeLaneMode()) { return this.bodyReady && this.nodeHitRects.length > 0; }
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
    if (this.approvalSurfaceMode() || this.conversationViewsMode() || this.forgeReviewMode()) {
      return this.bodyReady;
    }
    // composer-seats：没有任何 ready 槽 / 精确矩形时整页不可见，a11y 也不能再暴露空壳。
    if (desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_SEATS) {
      return this.bodyReady && this.composerSeatHitRects.length > 0;
    }
    // hero-frame 是装饰承载面：未隔离出第三方包裹层时不进 a11y 树。
    if (this.heroFrameMode()) {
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
    if (this.compatShadowCovering?.() === true) { return false; }
    if (this.mode === 'shell-slots') { return this.inspectorInteractive(); }
    // R24：隐藏探针面（1vp 自举目录面）不占 Tab 序；加载与回调不依赖焦点，保持 enabled 不变。
    if (this.hiddenProbeSurface) { return false; }
    // R265：file-row opt-in 仅 verified visible && interactive 且非隐藏探针面时允许获焦；纯 toast 不获焦。
    if (this.fileRowHostEnabled?.() === true) {
      return this.fileRowWebModalInteractive();
    }
    if (this.shellBarMode()) { return !this.shellBarPaused && this.bodyReady && this.shellControls.length > 0; }
    // R24：pointer-passive 整壳槽不进入键盘焦点（与宿主 hitTestBehavior(None) 语义一致）；
    // shell-leading / shell-bottom 在上面 shellBar 分支保持可聚焦。
    if (this.mode === DESKTOP_NATIVE_PLUGIN_MODE_SHELL_QUOTA_NOTICE ||
      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_ROOT_SLOT ||
      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_PICKER_DIRECTORY_FLOW ||
      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_TOAST ||
      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_CONTEXT_MENU_BUTTON ||
      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_PICKER ||
      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_TOAST_CONTENT) {
      return false;
    }
    if (this.managerSlotMode()) { return !this.managerSlotProbe && this.bodyReady && this.managerSlotHeight > 0; }
    if (this.shellSlotMode()) { return this.bodyReady; }
    // 原位通道：只有匹配区域接管命中时才把键盘焦点交给页面，空态不抢焦点。
    if (this.nodeLaneMode()) { return this.bodyReady && this.nodeHitRects.length > 0; }
    if (this.fileViewerMode()) { return this.bodyReady; }
    // 行内投影永远不抢键盘焦点：它挂在侧栏行上，焦点必须还能在原生行之间走。
    if (this.rowProjectionMode()) { return false; }
    // 页脚投影里有原版控件（刷新 / 充值），就绪后允许焦点进入；未就绪时不进 Tab 序。
    if (this.sidebarFooterMode()) { return this.bodyReady; }
    // composer-seats：empty registration（0 ready 槽 / 无精确矩形）不抢键盘焦点，原生输入区继续可编辑。
    if (desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_SEATS) {
      return this.bodyReady && this.composerSeatHitRects.length > 0;
    }
    // 侧栏槽位投影同理：有第三方注册且已上屏才允许焦点进入，未就绪不占 Tab 序。
    if (this.sidebarSlotMode()) { return this.bodyReady; }
    // hero-frame 只做装饰隔离，永不抢键盘焦点。
    if (this.heroFrameMode()) { return false; }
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
    if (this.approvalSurfaceMode()) {
      return this.bodyReady && !this.approvalExpired;
    }
    if (this.conversationViewsMode() || this.forgeReviewMode()) {
      return this.bodyReady;
    }
    if (this.generalExtensionsMode() && this.generalExtensionsEmpty) {
      return false;
    }
    return true;
  }

  /**
   * R265：仅 file-row opt-in 的 conversation-node 且非隐藏探针面时，沿用既有点击焦点机制；
   * settings / input-overlay / 其他 mode 保持原条件。
   */
  private fileRowFocusAllowed(): boolean {
    return this.fileRowHostEnabled?.() === true && !this.hiddenProbeSurface;
  }

  /**
   * R445：原生方向键到边界时先申请本 ArkWeb 焦点；等 onFocus 完成平台交接后再把 DOM 焦点
   * 落到可见贡献项首 / 末项，避免“只获焦到 Web 外壳、DOM 仍在 body”吞掉第一次按键。
   */
  private focusManagerSlotContribution(step: number): boolean {
    if (step === 0 || !this.alive || !this.managerSlotMode() || this.managerSlotProbe ||
      !this.webFocusable()) { return false; }
    this.ensureManagerSlotAddMenuKeyBridge();
    this.managerSlotPendingFocusStep = step > 0 ? 1 : -1;
    this.managerSlotFocusSerial += 1;
    try {
      this.getUIContext().getFocusController().requestFocus(this.pageWebFocusId);
    } catch (_) {
      this.managerSlotPendingFocusStep = 0;
      return false;
    }
    if (this.pageWebFocused) { this.consumePendingManagerSlotFocus(); }
    return true;
  }

  private consumePendingManagerSlotFocus(): void {
    if (this.managerSlotPendingFocusStep === 0 || !this.alive || !this.managerSlotMode() ||
      this.managerSlotProbe || !this.pageWebFocused || !this.webFocusable()) { return; }
    const step: number = this.managerSlotPendingFocusStep;
    const serial: number = this.managerSlotFocusSerial;
    this.managerSlotPendingFocusStep = 0;
    setTimeout((): void => { this.runManagerSlotFocusScript(step, serial); }, 0);
  }

  private runManagerSlotFocusScript(step: number, serial: number): void {
    if (!this.alive || serial !== this.managerSlotFocusSerial || !this.managerSlotMode() ||
      this.managerSlotProbe || !this.pageWebFocused || !this.webFocusable()) { return; }
    const docEpoch: number = this.documentEpoch;
    try {
      this.controller.runJavaScript(this.managerSlotFocusScript(step)).then((result: string): void => {
        // R453：DOM 里已没有可见贡献项（菜单收起 / 全被隐藏）时不把焦点晾在 Web 外壳上，退回上次原生行。
        if (this.managerSlotFocusScriptResult(result) !== 'none') { return; }
        if (!this.alive || serial !== this.managerSlotFocusSerial || docEpoch !== this.documentEpoch ||
          !this.managerSlotMode() || this.managerSlotProbe || !this.pageWebFocused ||
          !this.webFocusable() || this.focusBridge === undefined) { return; }
        this.focusBridge.handoff(DESKTOP_MANAGER_SLOT_HANDOFF_RESTORE);
      }).catch((): void => {});
    } catch (_) {
      // 页面忙 / 控制器未就绪：保持当前焦点，不改原生按键归属。
    }
  }

  /** ArkWeb runJavaScript 的布尔结果可能是 true / 'true' / '"true"'；本轮焦点脚本另以 'wait' 表示等待文档持焦。 */
  private managerSlotFocusScriptResult(result: string): string {
    const text: string = String(result).trim().replace(/^"|"$/g, '');
    if (text === 'true') { return 'ok'; }
    if (text === 'wait') { return 'wait'; }
    return 'none';
  }

  /** R453：添加菜单槽位面（非探针）且 Web 真实持焦、可聚焦时才允许把受限导航键的边界交还原生。 */
  private managerSlotAddMenuKeyArmed(): boolean {
    return this.alive && this.readyDoc && this.managerSlotMode() && !this.managerSlotProbe &&
      this.managerSlot === MANAGER_SLOT_ADD_ACTIONS && this.pageWebFocused && this.webFocusable();
  }

  /** R453：作废所有在途 Web 持焦按键读数并撤销待跑定时器（失焦 / 换文档 / 重启 / 卸载共用）。 */
  private resetManagerSlotAddMenuKeyState(): void {
    this.managerSlotAddMenuKeySerial += 1;
    if (this.managerSlotAddMenuReadTimer !== -1) {
      clearTimeout(this.managerSlotAddMenuReadTimer);
      this.managerSlotAddMenuReadTimer = -1;
    }
    this.managerSlotAddMenuBridgeEpoch = -1;
  }

  /**
   * R453：ArkWeb 持焦期间的受限预处理按键。原生不消费（返回 false，键仍由 DOM 收到），
   * 只在添加菜单槽位面记录本次按键世代，稍后读取 DOM 写入的边界归还标识：
   *   · DOM 在真实可见添加菜单内自行移动并 preventDefault → 无标识，原生什么都不做；
   *   · DOM 判定到边界写标识 → 读数回调按最新世代把焦点归还原生行。
   * 输入框 / 嵌套子菜单 / 第三方按键由 DOM 侧判定不适用，原样放行给页面自身处理。
   */
  private noteManagerSlotAddMenuNavigationKey(event: KeyEvent): void {
    if (event.type !== KeyType.Down || !this.managerSlotAddMenuKeyArmed()) { return; }
    const key: number = event.keyCode;
    if (key !== KeyCode.KEYCODE_DPAD_UP && key !== KeyCode.KEYCODE_DPAD_DOWN &&
      key !== KeyCode.KEYCODE_MOVE_HOME && key !== KeyCode.KEYCODE_MOVE_END) { return; }
    if (event.metaKey === 1 || event.getModifierKeyState?.(['Ctrl']) === true ||
      event.getModifierKeyState?.(['Alt']) === true || event.getModifierKeyState?.(['Shift']) === true) { return; }
    this.ensureManagerSlotAddMenuKeyBridge();
    const serial: number = ++this.managerSlotAddMenuKeySerial;
    const docEpoch: number = this.documentEpoch;
    const since: number = Date.now();
    if (this.managerSlotAddMenuReadTimer !== -1) {
      clearTimeout(this.managerSlotAddMenuReadTimer);
      this.managerSlotAddMenuReadTimer = -1;
    }
    let timer: number = -1;
    timer = setTimeout((): void => {
      if (this.managerSlotAddMenuReadTimer !== timer) { return; }
      this.managerSlotAddMenuReadTimer = -1;
      if (!this.alive || serial !== this.managerSlotAddMenuKeySerial || docEpoch !== this.documentEpoch ||
        !this.managerSlotAddMenuKeyArmed()) { return; }
      this.readManagerSlotAddMenuBoundary(serial, docEpoch, since).catch((): void => {});
    }, MANAGER_SLOT_ADD_MENU_READ_DELAY_MS);
    this.managerSlotAddMenuReadTimer = timer;
  }

  /** R453：读取 DOM 边界归还标识；世代 / 文档 / 持焦 / 槽位任一变化都丢弃，防异步串扰与过期回焦。 */
  private async readManagerSlotAddMenuBoundary(serial: number, docEpoch: number, since: number): Promise<void> {
    if (!this.alive || serial !== this.managerSlotAddMenuKeySerial || docEpoch !== this.documentEpoch ||
      !this.managerSlotAddMenuKeyArmed()) { return; }
    let result: string = '';
    try {
      result = await this.controller.runJavaScript(this.managerSlotAddMenuHandoffScript(since));
    } catch (_) {
      return;
    }
    if (!this.alive || serial !== this.managerSlotAddMenuKeySerial || docEpoch !== this.documentEpoch ||
      !this.managerSlotAddMenuKeyArmed()) { return; }
    const token: string = String(result).trim().replace(/^"|"$/g, '');
    if (token !== 'F' && token !== 'L') { return; }
    if (this.focusBridge === undefined) { return; }
    // 同一按键只归还一次；归还会让 Web 失焦，onBlur 再递增世代作废其余在途读数。
    this.managerSlotAddMenuKeySerial += 1;
    this.focusBridge.handoff(token === 'L' ? DESKTOP_MANAGER_SLOT_HANDOFF_LAST : DESKTOP_MANAGER_SLOT_HANDOFF_FIRST);
  }

  /** R453：幂等安装 DOM 捕获期按键桥（只装一次 / 每文档一次；不改页面任何既有监听与数据）。 */
  private ensureManagerSlotAddMenuKeyBridge(): void {
    if (!this.alive || !this.readyDoc || !this.managerSlotMode() || this.managerSlotProbe ||
      this.managerSlot !== MANAGER_SLOT_ADD_ACTIONS || this.managerSlotAddMenuBridgeEpoch === this.documentEpoch) { return; }
    const epoch: number = this.documentEpoch;
    this.managerSlotAddMenuBridgeEpoch = epoch;
    try {
      this.controller.runJavaScript(this.managerSlotAddMenuKeyBridgeScript()).then((result: string): void => {
        const ok: boolean = String(result).trim().replace(/^"|"$/g, '') === 'true';
        if (!ok && this.managerSlotAddMenuBridgeEpoch === epoch) { this.managerSlotAddMenuBridgeEpoch = -1; }
      }).catch((): void => {
        if (this.managerSlotAddMenuBridgeEpoch === epoch) { this.managerSlotAddMenuBridgeEpoch = -1; }
      });
    } catch (_) {
      if (this.managerSlotAddMenuBridgeEpoch === epoch) { this.managerSlotAddMenuBridgeEpoch = -1; }
    }
  }

  /**
   * R453：边界归还标识读取脚本。只读页面全局标记、不执行页面业务代码、不删改 DOM；
   * 时间戳过滤旧标记，序号去重保证同一界只处理一次。返回 '' / 'F'（回原生首行）/ 'L'（回原生末行）。
   */
  private managerSlotAddMenuHandoffScript(since: number): string {
    return `(function(){var m=globalThis.__DSHM_ADD_MENU_NATIVE_HANDOFF__;` +
      `if(!m||typeof m.at!=='number'||m.at<${since})return '';` +
      `var e=m.edge==='first'?'F':m.edge==='last'?'L':'';if(!e)return '';` +
      `if(m.seq===globalThis.__DSHM_ADD_MENU_NATIVE_HANDOFF_SEEN__)return '';` +
      `globalThis.__DSHM_ADD_MENU_NATIVE_HANDOFF_SEEN__=m.seq;return e})()`;
  }

  /**
   * R453：添加菜单 DOM 捕获期按键桥（runJavaScript 注入，无新增代理 / 宿主命令 / console）。
   * 优先用 window 捕获期监听（无 window 时退回 document），注销按同一 target / capture 移除。
   * 仅当：无修饰键、非输入框、焦点位于最近 [role=menu] 的 plugins.add.actions outlet 内、
   * 且是同一最近菜单与 outlet 下真实有非零布局盒且未禁用的贡献项按钮时，才接管 ArrowUp / ArrowDown / Home / End：
   *   · outlet 是 display:contents 插槽锚点时可缺自身布局盒，菜单与候选按钮必须非零大小；
   *   · 项间移动：preventDefault + stopImmediatePropagation 后聚焦目标（跳过隐藏 / 禁用 / 嵌套子菜单 / 非贡献项）；
   *   · 末项 ↓ / 首项 ↑ / 首尾 Home 等边界：只写带时间戳与序号的归还标识，由原生接管下一行；
   *   · 归还后仅在 window blur 确认文档真正移出、SEEN 匹配且原按钮仍为 activeElement 时安全 blur，一次性监听并限期清理；
   *   · 输入框、嵌套子菜单、其它按键、带修饰键组合：原样放行。
   */
  private managerSlotAddMenuKeyBridgeScript(): string {
    return `(function(){var KEY='__DSHM_ADD_MENU_CYCLE__';var doc=document;` +
      `var win=(typeof window!=='undefined'&&window&&typeof window.addEventListener==='function')?window:doc;` +
      `var old=globalThis[KEY];if(old&&old.doc===doc&&old.v===3&&old.target===win&&old.capture===true&&typeof old.fn==='function')return true;` +
      `if(old&&typeof old.dispose==='function'){try{old.dispose()}catch(_){}}` +
      `var styleOf=function(el){try{return typeof getComputedStyle==='function'?getComputedStyle(el):null}catch(_){return null}};` +
      `var boxed=function(el,allowContents){if(!el||el.nodeType!==1||el.isConnected===false||el.hidden===true)return false;` +
      `try{if(typeof el.closest==='function'&&(el.closest('[hidden]')||el.closest('[aria-hidden="true"]')))return false}catch(_){}` +
      `var s=styleOf(el);if(s&&(s.visibility==='hidden'||s.display==='none'))return false;` +
      `var contents=s?s.display==='contents':!!(el.style&&el.style.display==='contents');` +
      `if(allowContents===true&&contents===true)return true;` +
      `try{if(typeof el.getClientRects!=='function'||el.getClientRects().length===0)return false;` +
      `if(typeof el.getBoundingClientRect==='function'){var r=el.getBoundingClientRect();` +
      `if(!r||!(r.width>0)||!(r.height>0))return false}}catch(_){return false}return true};` +
      `var editable=function(el){if(!el||el.nodeType!==1)return false;var tag=el.tagName;` +
      `if(tag==='INPUT'||tag==='TEXTAREA'||tag==='SELECT')return true;if(el.isContentEditable===true)return true;` +
      `try{var ce=el.getAttribute('contenteditable');if(ce==='true'||ce==='')return true;` +
      `if(typeof el.closest==='function'&&el.closest('[role="textbox"],[role="searchbox"],[role="combobox"]'))return true}` +
      `catch(_){}return false};` +
      `var menuOf=function(el){try{return typeof el.closest==='function'?el.closest('[role="menu"]'):null}catch(_){return null}};` +
      `var outletOf=function(el){try{return typeof el.closest==='function'?el.closest('[data-slot="plugins.add.actions"]'):null}catch(_){return null}};` +
      `var nested=function(m){var p=m.parentElement;return !!(p&&typeof p.closest==='function'&&p.closest('[role="menu"]'))};` +
      `var findMenu=function(active){var m=menuOf(active);if(!m||!boxed(m,false)||nested(m))return null;` +
      `var o=outletOf(active);if(!o||menuOf(o)!==m||!boxed(o,true))return null;` +
      `try{if(typeof m.contains!=='function'||m.contains(o)!==true||typeof o.contains!=='function'||o.contains(active)!==true)return null}` +
      `catch(_){return null}return {menu:m,outlet:o}};` +
      `var candidates=function(menu,outlet){var raw=[];try{raw=outlet.querySelectorAll('button:not(:disabled)')}catch(_){raw=[]}` +
      `var out=[];for(var i=0;i<raw.length;i++){var b=raw[i];if(!b||b.isConnected===false||b.disabled===true)continue;` +
      `try{if(typeof b.getAttribute==='function'&&b.getAttribute('aria-disabled')==='true')continue}catch(_){}` +
      `if(editable(b)===true)continue;if(menuOf(b)!==menu||outletOf(b)!==outlet)continue;if(!boxed(b,false))continue;` +
      `var item=null;try{item=typeof b.closest==='function'?b.closest('[data-slot-item]'):null}catch(_){item=null}` +
      `if(!item||item.isConnected===false||menuOf(item)!==menu||outletOf(item)!==outlet)continue;out.push(b)}return out};` +
      `var pending=null,pendingTimer=-1,token=0;` +
      `var clearPending=function(){token++;if(pending){try{win.removeEventListener('blur',onWinBlur,false)}catch(_){}pending=null}` +
      `if(pendingTimer!==-1){try{clearTimeout(pendingTimer)}catch(_){}pendingTimer=-1}};` +
      `var onWinBlur=function(e){if(e&&e.target&&e.target.nodeType===1)return;` +
      `var p=pending;pending=null;if(pendingTimer!==-1){try{clearTimeout(pendingTimer)}catch(_){}pendingTimer=-1}` +
      `try{win.removeEventListener('blur',onWinBlur,false)}catch(_){}` +
      `if(!p||!p.b)return;var b=p.b;p.b=null;if(p.token!==token)return;` +
      `try{if(typeof doc.hasFocus==='function'&&doc.hasFocus()===true)return}catch(_){return}` +
      `var g=globalThis;var m=g.__DSHM_ADD_MENU_NATIVE_HANDOFF__;` +
      `if(!m||m.seq!==p.seq||g.__DSHM_ADD_MENU_NATIVE_HANDOFF_SEEN__!==p.seq)return;` +
      `if(Date.now()-p.at>1500)return;if(doc.activeElement!==b)return;` +
      `if(b.nodeType!==1||b.isConnected===false||b.tagName!=='BUTTON'||b.disabled===true)return;` +
      `try{if(typeof b.getAttribute==='function'&&b.getAttribute('aria-disabled')==='true')return}catch(_){return}` +
      `if(editable(b)===true)return;var menu=menuOf(b);if(!menu||!boxed(menu,false)||nested(menu))return;` +
      `var outlet=outletOf(b);if(!outlet||menuOf(outlet)!==menu||!boxed(outlet,true))return;` +
      `try{if(typeof menu.contains!=='function'||typeof outlet.contains!=='function'||menu.contains(outlet)!==true||outlet.contains(b)!==true)return}catch(_){return}` +
      `var item=null;try{item=typeof b.closest==='function'?b.closest('[data-slot-item]'):null}catch(_){item=null}` +
      `if(!item||item.isConnected===false||menuOf(item)!==menu||outletOf(item)!==outlet)return;` +
      `try{b.blur()}catch(_){return}};` +
      `var arm=function(b,seq,at){clearPending();if(!b||b.nodeType!==1||doc.activeElement!==b)return;` +
      `var tk=token;pending={b:b,seq:seq,at:at,token:tk};` +
      `try{win.addEventListener('blur',onWinBlur,false)}catch(_){pending=null;return}` +
      `pendingTimer=setTimeout(function(){if(pending&&pending.token===tk)clearPending()},1500)};` +
      `var stamp=function(edge,b){var g=globalThis;` +
      `var seq=(typeof g.__DSHM_ADD_MENU_HANDOFF_SEQ__==='number'?g.__DSHM_ADD_MENU_HANDOFF_SEQ__:0)+1;` +
      `var at=Date.now();` +
      `g.__DSHM_ADD_MENU_HANDOFF_SEQ__=seq;g.__DSHM_ADD_MENU_NATIVE_HANDOFF__={seq:seq,edge:edge,at:at};` +
      `arm(b,seq,at)};` +
      `var focusItem=function(b){try{b.focus({preventScroll:true})}catch(_){try{b.focus()}catch(_){return}}` +
      `if(doc.activeElement!==b)return;try{if(typeof b.scrollIntoView==='function')b.scrollIntoView({block:'nearest'})}catch(_){}};` +
      `var fn=function(e){if(!e)return;if(pending)clearPending();if(e.defaultPrevented===true)return;` +
      `if(e.isComposing===true||e.ctrlKey===true||e.altKey===true||e.metaKey===true||e.shiftKey===true)return;` +
      `var k=e.key;if(k!=='ArrowDown'&&k!=='ArrowUp'&&k!=='Home'&&k!=='End')return;` +
      `var active=doc.activeElement;if(!active||active===doc.body||active===doc.documentElement)return;` +
      `if(editable(active)===true)return;var scope=findMenu(active);if(!scope)return;` +
      `var list=candidates(scope.menu,scope.outlet);var index=list.indexOf(active);if(index<0)return;` +
      `if(k==='Home'){e.preventDefault();e.stopImmediatePropagation();stamp('first',active);return}` +
      `if(k==='End'){e.preventDefault();e.stopImmediatePropagation();var last=list.length-1;` +
      `if(last>=0&&last!==index)focusItem(list[last]);return}` +
      `var delta=k==='ArrowDown'?1:-1;var next=index+delta;` +
      `if(next<0){e.preventDefault();e.stopImmediatePropagation();stamp('last',active);return}` +
      `if(next>=list.length){e.preventDefault();e.stopImmediatePropagation();stamp('first',active);return}` +
      `e.preventDefault();e.stopImmediatePropagation();focusItem(list[next])};` +
      `try{win.addEventListener('keydown',fn,true)}catch(_){return false}` +
      `globalThis[KEY]={doc:doc,v:3,target:win,capture:true,fn:fn,dispose:function(){clearPending();try{win.removeEventListener('keydown',fn,true)}catch(_){}}};` +
      `return true})()`;
  }

  /** 只选最近 role=menu 同 outlet 内非零布局盒的真实贡献按钮（outlet 可是 display:contents 无自身布局盒）；等 ArkWeb 文档真正持焦后有界重试，用户另选或新请求到来即停手。 */
  private managerSlotFocusScript(step: number): string {
    const pick: string = step > 0 ? 'list[0]' : 'list[list.length-1]';
    return `(function(){var doc=document;` +
      `var styleOf=function(el){try{return typeof getComputedStyle==='function'?getComputedStyle(el):null}catch(_){return null}};` +
      `var boxed=function(el,allowContents){if(!el||el.nodeType!==1||el.isConnected===false||el.hidden===true)return false;` +
      `try{if(typeof el.closest==='function'&&(el.closest('[hidden]')||el.closest('[aria-hidden="true"]')))return false}catch(_){}` +
      `var s=styleOf(el);if(s&&(s.visibility==='hidden'||s.display==='none'))return false;` +
      `var contents=s?s.display==='contents':!!(el.style&&el.style.display==='contents');` +
      `if(allowContents===true&&contents===true)return true;` +
      `try{if(typeof el.getClientRects!=='function'||el.getClientRects().length===0)return false;` +
      `if(typeof el.getBoundingClientRect==='function'){var r=el.getBoundingClientRect();` +
      `if(!r||!(r.width>0)||!(r.height>0))return false}}catch(_){return false}return true};` +
      `var editable=function(el){if(!el||el.nodeType!==1)return false;var tag=el.tagName;` +
      `if(tag==='INPUT'||tag==='TEXTAREA'||tag==='SELECT')return true;if(el.isContentEditable===true)return true;` +
      `try{var ce=el.getAttribute('contenteditable');if(ce==='true'||ce==='')return true;` +
      `if(typeof el.closest==='function'&&el.closest('[role="textbox"],[role="searchbox"],[role="combobox"]'))return true}` +
      `catch(_){}return false};` +
      `var menuOf=function(el){try{return typeof el.closest==='function'?el.closest('[role="menu"]'):null}catch(_){return null}};` +
      `var outletOf=function(el){try{return typeof el.closest==='function'?el.closest('[data-slot="plugins.add.actions"]'):null}catch(_){return null}};` +
      `var nested=function(m){var p=m.parentElement;return !!(p&&typeof p.closest==='function'&&p.closest('[role="menu"]'))};` +
      `var eligible=function(b,menu,outlet){if(!b||b.isConnected===false||b.disabled===true)return false;` +
      `try{if(typeof b.getAttribute==='function'&&b.getAttribute('aria-disabled')==='true')return false}catch(_){}` +
      `if(editable(b)===true)return false;if(menuOf(b)!==menu||outletOf(b)!==outlet)return false;if(!boxed(b,false))return false;` +
      `var item=null;try{item=typeof b.closest==='function'?b.closest('[data-slot-item]'):null}catch(_){item=null}` +
      `return !!item&&item.isConnected!==false&&menuOf(item)===menu&&outletOf(item)===outlet};` +
      `var candidates=function(menu,outlet){var raw=[];try{raw=outlet.querySelectorAll('button:not(:disabled)')}catch(_){raw=[]}` +
      `var out=[];for(var i=0;i<raw.length;i++){if(eligible(raw[i],menu,outlet)===true)out.push(raw[i])}return out};` +
      `var menus=doc.querySelectorAll('[role="menu"]');var menu=null,outlet=null,list=[];` +
      `for(var i=0;i<menus.length;i++){var m=menus[i];if(!m||m.isConnected===false||!boxed(m,false)||nested(m))continue;` +
      `var os=[];try{os=m.querySelectorAll('[data-slot="plugins.add.actions"]')}catch(_){os=[]}` +
      `for(var j=0;j<os.length;j++){var o=os[j];if(!o||menuOf(o)!==m||!boxed(o,true))continue;` +
      `try{if(typeof m.contains!=='function'||m.contains(o)!==true)continue}catch(_){continue}` +
      `var c=candidates(m,o);if(c.length===0)continue;menu=m;outlet=o;list=c;break}if(menu)break}` +
      `if(!menu||!outlet||list.length===0)return false;` +
      `var target=${pick};if(typeof target.focus!=='function')return false;` +
      `var seq=(globalThis.__DSHM_MANAGER_SLOT_FOCUS_SEQ__||0)+1;globalThis.__DSHM_MANAGER_SLOT_FOCUS_SEQ__=seq;` +
      `var owner=document.activeElement,tries=0;` +
      `var valid=function(){return seq===globalThis.__DSHM_MANAGER_SLOT_FOCUS_SEQ__&&!nested(menu)&&boxed(menu,false)&&boxed(outlet,true)&&menuOf(outlet)===menu&&eligible(target,menu,outlet)};` +
      `var apply=function(){if(!valid())return false;var active=document.activeElement;` +
      `if(active!==owner&&active!==document.body&&active!==target)return false;` +
      `try{target.focus({preventScroll:true})}catch(_){try{target.focus()}catch(_){return false}}` +
      `if(document.activeElement!==target)return false;` +
      `if(typeof target.scrollIntoView==='function')target.scrollIntoView({block:'nearest'});return true};` +
      `if(typeof document.hasFocus!=='function'||document.hasFocus()===true)return apply();` +
      `var tick=function(){if(seq!==globalThis.__DSHM_MANAGER_SLOT_FOCUS_SEQ__)return false;` +
      `if(typeof document.hasFocus==='function'&&document.hasFocus()===true)return apply();` +
      `if(++tries>12)return false;if(typeof requestAnimationFrame==='function')requestAnimationFrame(tick);return false};` +
      `if(typeof requestAnimationFrame==='function'){requestAnimationFrame(tick);return 'wait'}return false})()`;
  }

  /**
   * 输入浮层指针按下即接管平台焦点：ArkUI 的获焦交接在快速点击 / 触摸 tap 时可能晚到点击之后，
   * ArkWeb 获焦又会把 DOM 焦点退回 body，插件的内联编辑输入框因此立刻失焦退出。
   * 在按下第一拍就请求本 ArkWeb 的焦点（已持有则跳过），把这次交接提前到点击之前；
   * 不拦截、不重发指针事件，也不碰插件自己的提交 / 取消语义。
   */
  private focusInputOverlayPageOnPress(): void {
    this.recordDirectoryPress();
    if (!this.alive || (!this.inputOverlayMode() && this.fileRowFocusAllowed?.() !== true) ||
      this.pageWebFocused || !this.webFocusable()) { return; }
    try {
      this.getUIContext().getFocusController().requestFocus(this.pageWebFocusId);
    } catch (_) {
      // 焦点申请失败不改命中与交互路径，页面仍可自行处理本次按下。
    }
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

  /**
   * 行内投影卡当前实际前景色：读取应用当前限定下 desktop_surface_label_primary 的 #RRGGBB。
   * getColorSync 返回 ARGB，这里只取低 24 位 RGB；资源缺失 / 读数异常 / 非法值一律回空串，
   * 页面据此退回 documentElement 自己的主题（不读取被侧栏皮肤重写的祖先前景）。
   */
  private resolveRowProjectionForeground(): string {
    try {
      const manager = this.getUIContext().getHostContext()?.resourceManager;
      if (manager === undefined) { return ''; }
      const resourceId: number = $r('app.color.desktop_surface_label_primary').id;
      if (!Number.isFinite(resourceId) || resourceId <= 0) { return ''; }
      const raw: number = manager.getColorSync(resourceId);
      if (!Number.isFinite(raw)) { return ''; }
      const rgb: number = raw & 0xFFFFFF;
      const hex: string = rgb.toString(16).toUpperCase().padStart(6, '0');
      return /^[0-9A-F]{6}$/.test(hex) ? '#' + hex : '';
    } catch (_) {
      return '';
    }
  }

  /** 行内投影卡当前有效高度上限（vp）：非法值退回默认 420，至少保留 1vp 让预检条能出现。 */
  private rowProjectionMaxLimit(): number {
    const raw: number = this.rowProjectionMaxHeight;
    if (!Number.isFinite(raw)) { return MAX_ROW_PROJECTION_HEIGHT; }
    const whole: number = Math.floor(raw);
    if (whole < 1) { return 1; }
    return whole < MAX_ROW_PROJECTION_HEIGHT ? whole : MAX_ROW_PROJECTION_HEIGHT;
  }

  /** 行内投影卡外层高度：已测高度按上限二次收边；探测期也不超过上限，最少 1vp。 */
  private rowProjectionLayoutHeight(): number {
    const limit: number = this.rowProjectionMaxLimit();
    const base: number = this.rowProjectionHeight > 0 ? this.rowProjectionHeight : ROW_PROJECTION_PROBE_HEIGHT;
    const bounded: number = base < limit ? base : limit;
    return bounded > 0 ? bounded : 1;
  }

  /** 实测自然高度 → 卡片高度：非正 / 非法归 0；正高度按上限封顶且至少 1vp。 */
  private rowProjectionClampedHeight(measured: number): number {
    if (!Number.isFinite(measured) || measured <= 0) { return 0; }
    const whole: number = Math.ceil(measured);
    const limit: number = this.rowProjectionMaxLimit();
    if (whole < 1) { return 1; }
    return whole < limit ? whole : limit;
  }

  /**
   * 行内投影高度回传（仅 rowProjectionMode 的数据入口，带已验证目标会话）。
   * · height > 0：只接受已验证的非空 sessionId，按（会话, 高度）变化去重后回调；
   * · height <= 0：带上一次已上报的原目标归零；原目标已经归零 / 从未上报则不重复回调。
   */
  private publishRowProjectionHeight(sessionId: string, height: number): void {
    if (height > 0 && sessionId.length > 0) {
      const nextHeight: number = Math.ceil(height);
      if (this.rowProjectionReportedSession === sessionId &&
        this.rowProjectionReportedHeight === nextHeight) {
        return;
      }
      this.rowProjectionReportedSession = sessionId;
      this.rowProjectionReportedHeight = nextHeight;
      this.onRowProjectionHeight(sessionId, nextHeight);
      return;
    }
    const target: string = this.rowProjectionReportedSession;
    if (target.length === 0 || this.rowProjectionReportedHeight === 0) { return; }
    this.rowProjectionReportedHeight = 0;
    this.onRowProjectionHeight(target, 0);
  }

  /** 清空行内投影高度并让宿主把原目标归零（清空 / 错误 / 失败 / 销毁 / 重载共用）。 */
  private resetRowProjectionHeight(): void {
    this.rowProjectionHeight = 0;
    this.rowProjectionMeasuredHeight = 0;
    this.rowProjectionLastError = '';
    this.publishRowProjectionHeight('', 0);
  }

  /** 空通道的内外两层容器都退出命中测试，避免根层 onHover 抢走原生消息操作条的悬停。 */
  private nodeLaneContainerHitMode(): HitTestMode {
    return this.bodyReady && this.nodeHitRects.length > 0 ? HitTestMode.Transparent : HitTestMode.None;
  }

  /** 节点命中矩形：先按行内裁剪扣掉顶/底再取整；非法几何或裁剪归零面积避免错点。 */
  private clippedNodeHitRect(rect: DesktopNativeNodeSeatRect): Rectangle {
    if (!Number.isFinite(rect.x) || !Number.isFinite(rect.y) ||
      !Number.isFinite(rect.width) || !Number.isFinite(rect.height) ||
      rect.width <= 0 || rect.height <= 0) {
      return { x: 0, y: 0, width: 0, height: 0 };
    }
    const clipTop: number = rect.clipTop === undefined ? 0 : rect.clipTop;
    const clipBottom: number = rect.clipBottom === undefined ? 0 : rect.clipBottom;
    if (!Number.isFinite(clipTop) || !Number.isFinite(clipBottom) ||
      clipTop < 0 || clipBottom < 0 || clipTop + clipBottom >= rect.height) {
      return { x: 0, y: 0, width: 0, height: 0 };
    }
    return {
      x: Math.round(rect.x), y: Math.round(rect.y + clipTop),
      width: Math.max(0, Math.round(rect.width)),
      height: Math.max(0, Math.round(rect.height - clipTop - clipBottom))
    };
  }

  private overlayResponseRegion(): Rectangle | Rectangle[] {
    if (this.shellBarMode() || this.mode === 'shell-slots') {
      if (this.shellBarPaused || !this.bodyReady || this.shellControls.length === 0) {
        return { x: 0, y: 0, width: 0, height: 0 };
      }
      return this.shellControls.map((rect: DesktopNativeOverlayRect): Rectangle => ({
        x: rect.x, y: rect.y, width: rect.width, height: rect.height
      }));
    }
    if (this.nodeLaneMode()) {
      // 原位通道：**只有**逐节点矩形接收交互，其余一律透传给正文。
      // 没有已核验矩形时给一块零面积区域，等于整层不接命中（空态不挡）。
      if (this.nodeHitRects.length === 0) {
        return { x: 0, y: 0, width: 0, height: 0 };
      }
      return this.nodeHitRects.map((rect: DesktopNativeNodeSeatRect): Rectangle =>
        this.clippedNodeHitRect(rect));
    }
    if (this.sidebarFooterMode()) {
      // 宿主页按整窗宽布局（宽档），但只有侧栏这一条属于页脚投影：其余区域一律不接命中。
      if (this.sidebarFooterHeight <= 0 || this.sidebarFooterWidth <= 0) {
        return { x: 0, y: 0, width: 0, height: 0 };
      }
      return { x: 0, y: 0, width: this.sidebarFooterWidth, height: this.sidebarFooterHeight };
    }
    if (desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_SEATS) {
      // 原位槽面：只有「当前会话 ready 槽 + 原生精确矩形」接收交互；其余位置透传原生输入。
      if (this.composerSeatHitRects.length === 0) {
        return { x: 0, y: 0, width: 0, height: 0 };
      }
      return this.composerSeatHitRects.map((rect: DesktopNativeOverlayRect): Rectangle => ({
        x: rect.x, y: rect.y, width: rect.width, height: rect.height
      }));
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
        this.shareShellBarStorage() || this.shareInspectorStorage() ||
        this.managerSlotMode() || this.approvalSurfaceMode() || this.forgeReviewMode() ||
        (this.shareOriginalWebStorage && this.mode === DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS)) })
      .key('desktopNativePluginSurfacePage')
      .id(this.pageWebFocusId)
      .onKeyPreIme((event: KeyEvent): boolean => {
        // R453：添加菜单槽位面 Web 持焦时，受限导航键不在这里消费：DOM 判定项间移动或写边界归还标识。
        this.noteManagerSlotAddMenuNavigationKey(event);
        if (event.type === KeyType.Down && (event.keyCode === KeyCode.KEYCODE_ENTER ||
          event.keyCode === KeyCode.KEYCODE_NUMPAD_ENTER || event.keyCode === KeyCode.KEYCODE_SPACE)) {
          this.recordDirectoryPress();
        }
        if (this.mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_BEFORE && event.type === KeyType.Down &&
          (event.keyCode === KeyCode.KEYCODE_ESCAPE || event.keyCode === KeyCode.KEYCODE_BACK) &&
          event.metaKey !== 1 && !event.getModifierKeyState?.(['Ctrl']) &&
          !event.getModifierKeyState?.(['Alt']) && !event.getModifierKeyState?.(['Shift'])) {
          this.userBeforeDismissChanged();
          return false;
        }
        if (!this.userSlotMode() || event.type !== KeyType.Down ||
          (event.keyCode !== KeyCode.KEYCODE_ESCAPE && event.keyCode !== KeyCode.KEYCODE_BACK)) { return false; }
        this.onClose();
        return true;
      })
      .darkMode(WebDarkMode.Auto)
      .forceDarkAccess(false)
      .accessibilityText(this.pageAccessibilityText())
      .accessibilityDescription(this.pageAccessibilityDescription())
      .width('100%').height('100%')
      .backgroundColor(this.pageBackground())
      .opacity(this.webOpacity())
      .hitTestBehavior(this.webHitTest())
      .responseRegion(this.overlayResponseRegion())
      .mouseResponseRegion(this.overlayResponseRegion())
      .onSizeChange((_old: SizeOptions, _next: SizeOptions): void => {
        if (this.shellBarMode()) { this.withdrawShell(); }
        if (this.mode === 'shell-slots') {
          this.inspectorWidth = Number(_next.width);
          this.inspectorViewport = Number(_next.height);
          this.shellGeneration++;
          if (this.shellControls.length > 0) { this.shellControls = []; }
        }
      })
      // 行内投影只在失败态关掉交互，加载期必须放行：`enabled(false)` 会连带冻结这条 ArkWeb
      // 的文档加载与脚本执行，卡就永远量不到内容（2026-12-12 真机：卡页恒 about:blank / 高度恒为探测值）。
      // 未就绪时的可点性由 `hitTestBehavior` 与 `opacity` 控制，不靠禁用组件。
      .enabled(this.surfaceWebEnabled())
      .focusable(this.webFocusable())
      .tabIndex(this.webFocusable() ? 0 : -1)
      // 页面里的内联编辑器（`conversation.input.right` 的铅笔）必须由 ArkWeb 自己持有平台焦点：
      // ArkUI 在点击之后才把焦点交给 ArkWeb，而 ArkWeb 拿到焦点会把 DOM 焦点退回 body，
      // 插件随即把这次失焦当成“点了别处”提交并退出编辑。按下时就把焦点交给 ArkWeb，
      // 页面里的 focus() 才不会被后到的焦点交接抹掉。
      .focusOnTouch(this.inputOverlayMode() || this.approvalSurfaceMode() ||
        this.mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_BEFORE)
      // 仅靠 focusOnTouch 仍可能在快速点击 / 触摸 tap 的抬起之后才完成平台焦点交接：宿主输入浮层
      // 在指针按下这一拍就显式申请焦点，让 ArkWeb 的“获焦重置 DOM 焦点”发生在点击之前。
      .onTouch((event: TouchEvent): void => {
        if (event.type === TouchType.Down) { this.focusInputOverlayPageOnPress(); }
      })
      .onMouse((event: MouseEvent): void => {
        if (event.action === MouseAction.Press) { this.focusInputOverlayPageOnPress(); }
      })
      .onFocus((): void => {
        this.pageWebFocused = true;
        this.consumePendingManagerSlotFocus();
      })
      .onBlur((): void => {
        this.pageWebFocused = false;
        this.managerSlotPendingFocusStep = 0;
        this.managerSlotFocusSerial += 1;
      })
      .accessibilityLevel(this.webAccessible() ? 'auto' : 'no-hide-descendants')
      .javaScriptAccess(true)
      .javaScriptProxy({ object: this.inputOverlayBridge, name: '__DSHM_NATIVE_PLUGIN_INPUT_OVERLAY__',
        methodList: this.surfaceProxyMethods(), controller: this.controller })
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
        this.compatShadowLoadDiag?.(`ctl rev=${this.revision} state=${this.surfaceState}` +
          ` originOk=${this.origin.length > 0 ? 1 : 0} shellLen=${this.shellUrl.length}`);
        if (this.liteSettingsAttempt && this.liteTimingSession) {
          this.liteTimingDiag('ctl', `vis=${this.hostVisible ? 1 : 0}` +
            ` hpoll=${this.hiddenPollActive ? 1 : 0} state=${this.surfaceState}`);
        }
        this.loadSurface();
      })
      .onPageBegin((event: OnPageBeginEvent): void => {
        // 回退复用同一控制器。延迟到达的旧 Lite 事件不能重置、激活或终止完整页面。
        if (this.liteSettingsExhausted && desktopSettingsLiteTarget(event.url, this.launchUrl).length > 0) { return; }
        this.userBeforePending = false;
        this.withdrawShell();
        this.cancelSurfaceHandshake();
        // 失败时会把 src 退回 about:blank；那次 begin 不能把失败卡改回"加载中"。
        // 早退本身是正确的，但要留一行成因：否则「页面空注册」与「宿主拒绝加载」
        // 在冷启日志里都只是"什么都没发生"，排障只能靠猜（S-01）。
        if (event.url === 'about:blank') {
          hilog.info(0x0D5A, 'DshPluginDiag',
            'blank document begin mode=%{public}s state=%{public}s reason=%{public}s',
            this.mode, this.surfaceState,
            this.blankReason.length > 0 ? this.blankReason : 'normal-blank');
          this.compatShadowLoadDiag?.('page.blank');
          return;
        }
        this.compatShadowLoadDiag?.(`page.begin rev=${this.revision} state=${this.surfaceState}` +
          ` originOk=${this.acceptDocument(event.url) ? 1 : 0} len=${event.url.length}`);
        if (this.liteSettingsAttempt && this.liteTimingSession) {
          this.liteTimingPageBegin = true;
          this.liteTimingDiag('page.begin', `ok=${this.acceptDocument(event.url) ? 1 : 0}` +
            ` state=${this.surfaceState} vis=${this.hostVisible ? 1 : 0}` +
            ` hpoll=${this.hiddenPollActive ? 1 : 0}`);
        }
        this.releaseCompatShadow?.();
        this.resetCompatCoverState?.();
        this.stop();
        this.documentEpoch++;
        this.resetManagerSlotAddMenuKeyState();
        this.resetNodeInvalidatedState();
        if (this.nodeLaneMode()) { this.setNodeHitRects([], true); }
        if (this.userSlotMode()) { this.reportUserSlotSize(0, 0); }
        this.revokeComposerProjection();
        this.busy = false;
        this.readyDoc = false;
        this.bodyReady = false;
        // R265：新文档开始加载即作废上一世代的 file-row 待派发请求与原版 Modal 上报。
        this.clearFileRowForDocumentChange?.(true);
        this.generalInlineHeight = 0;
        this.resetRowProjectionHeight();
        this.withdrawMeasuredSlots();
        this.approvalContentHeight = 0;
        this.approvalExpired = false;
        this.inlineMenuActionConsumed = false;
        this.inlineMenuRowsEmitted = [];
        this.surfaceState = STATE_LOADING;
        // R260：新文档开始加载即撤销旧面的「原版页签菜单」委托。
        this.syncDockTabMenuDelegate();
        this.beginSurfaceHandshake(event.url);
      })
      .onPageEnd((event: OnPageEndEvent): void => {
        if (this.liteSettingsExhausted && desktopSettingsLiteTarget(event.url, this.launchUrl).length > 0) { return; }
        if (!this.alive || !this.acceptDocument(event.url)) {
          return;
        }
        this.compatShadowLoadDiag?.(`page.end rev=${this.revision} state=${this.surfaceState}` +
          ` readyDoc=${this.readyDoc ? 1 : 0} len=${event.url.length}`);
        if (this.liteSettingsAttempt && this.liteTimingSession) {
          this.liteTimingPageEnd = true;
          this.liteTimingDiag('page.end', `state=${this.surfaceState}` +
            ` vis=${this.hostVisible ? 1 : 0} hpoll=${this.hiddenPollActive ? 1 : 0}` +
            ` can=${this.canMeasureDocument() ? 1 : 0} sb=${this.liteTimingBlockTag()}`);
        }
        if (this.shareOriginalWebStorage && this.mode === DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS &&
          this.settingsStorageEpoch !== this.documentEpoch) {
          this.settingsStorageEpoch = this.documentEpoch;
          hilog.debug(0x0D5A, 'DshNativePlugin', 'skin storage page-end invalidation revision=%{public}d', this.revision);
          emitter.emit(DESKTOP_WORKSPACE_SKIN_STORAGE_EVENT, { data: this.origin });
        }
        this.activateSurfaceDocument();
      })
      .onErrorReceive((event: OnErrorReceiveEvent): void => {
        if (this.alive && event.request.isMainFrame()) {
          if (this.liteSettingsExhausted && desktopSettingsLiteTarget(event.request.getRequestUrl(), this.launchUrl).length > 0) { return; }
          this.compatShadowLoadDiag?.(`page.err code=${event.error.getErrorCode()}` +
            ` lite=${this.liteSettingsAttempt ? 1 : 0} rev=${this.revision}` +
            ` originOk=${this.origin.length > 0 ? 1 : 0}`);
          if (this.liteSettingsAttempt && this.liteTimingSession) {
            this.liteTimingDiag('page.err', `code=${event.error.getErrorCode()}`);
          }
          // R51-4：lite 入口网络失败先回退原地址；原地址 / 其它形态照旧 fail()。
          if (this.liteSettingsAttempt && this.tryLiteSettingsFallback('network')) { return; }
          this.fail();
        }
      })
      .onHttpErrorReceive((event: OnHttpErrorReceiveEvent): void => {
        if (this.alive && event.request.isMainFrame() && event.response.getResponseCode() >= 400) {
          if (this.liteSettingsExhausted && desktopSettingsLiteTarget(event.request.getRequestUrl(), this.launchUrl).length > 0) { return; }
          this.compatShadowLoadDiag?.(`page.http code=${event.response.getResponseCode()}` +
            ` lite=${this.liteSettingsAttempt ? 1 : 0} rev=${this.revision}`);
          if (this.liteSettingsAttempt && this.liteTimingSession) {
            this.liteTimingDiag('page.http', `code=${event.response.getResponseCode()}`);
          }
          // R51-4：401/404（及其它主帧 4xx/5xx）在 lite 尝试期触发回退；原地址照旧 fail()。
          if (this.liteSettingsAttempt && this.tryLiteSettingsFallback('http-' + event.response.getResponseCode())) { return; }
          this.fail();
        }
      })
      .onRenderExited((_event: OnRenderExitedEvent): void => {
        if (this.alive) {
          this.compatShadowLoadDiag?.(`page.exit lite=${this.liteSettingsAttempt ? 1 : 0}` +
            ` rev=${this.revision} state=${this.surfaceState}`);
          if (this.liteSettingsAttempt && this.liteTimingSession) {
            this.liteTimingDiag('page.exit', `state=${this.surfaceState}`);
          }
          if (this.liteSettingsAttempt && this.tryLiteSettingsFallback('render-exit')) { return; }
          this.fail();
        }
      })
      .onLoadIntercept((event: OnLoadInterceptEvent): boolean => this.intercept(event))
      .onConsole((event?: OnConsoleEvent): boolean => this.directorySignal(event) ||
        this.storageSignalConsole(event) || this.nodeLaneInvalidatedSignal(event))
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
        // 已知内置图标键复用加号菜单的原生图标映射；未知键 / 空键仍返回 undefined（保持无图标）。
        return desktopLauncherIcon(key);
    }
  }

  private commandMenuSurfaceMode(): boolean {
    return desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_MENU;
  }

  /** 只在 command-menu 的实际 candidate 阶段认可带 commandId 的候选行；其它模式 / 阶段恒为 false。 */
  private commandCandidateRowIn(stage: string, item: DesktopNativePluginMenuItem): boolean {
    return this.commandMenuSurfaceMode() && stage === DESKTOP_COMMAND_MENU_STAGE_CANDIDATE &&
      item.commandId.length > 0;
  }

  private commandCandidateRow(item: DesktopNativePluginMenuItem): boolean {
    return this.commandCandidateRowIn(this.commandMenuStage, item);
  }

  /** command 图标只归属候选行；字符串图标键优先于组件原图，file-actions 保留原 R262 全行图标行为。 */
  private menuRowUsesIconData(item: DesktopNativePluginMenuItem): boolean {
    return item.iconData !== undefined && item.iconData.length > 0 &&
      (this.fileActionsMode() || (this.commandCandidateRow(item) && item.iconKey.length === 0));
  }

  private menuItemWithoutIconData(item: DesktopNativePluginMenuItem): DesktopNativePluginMenuItem {
    const copy: DesktopNativePluginMenuItem = {
      id: item.id, parentId: item.parentId, label: item.label, shortcutLabel: item.shortcutLabel,
      commandId: item.commandId, detail: item.detail, disabled: item.disabled, checked: item.checked,
      danger: item.danger, separatorBefore: item.separatorBefore, hasChildren: item.hasChildren,
      iconKey: item.iconKey
    };
    if (item.beforeBuiltinId !== undefined) { copy.beforeBuiltinId = item.beforeBuiltinId; }
    if (item.afterBuiltinId !== undefined) { copy.afterBuiltinId = item.afterBuiltinId; }
    if (item.afterContent !== undefined) { copy.afterContent = item.afterContent; }
    return copy;
  }

  /** 仅在 command-menu 进入原生行模型前按实际 stage / commandId 剥离非候选 iconData；其它模式原样透传。 */
  private overlayMenuItems(snapshot: DesktopNativePluginSnapshot): DesktopNativePluginMenuItem[] {
    if (!this.commandMenuSurfaceMode()) { return snapshot.menuItems; }
    let changed: boolean = false;
    const rows: DesktopNativePluginMenuItem[] = [];
    for (let i = 0; i < snapshot.menuItems.length; i++) {
      const item: DesktopNativePluginMenuItem = snapshot.menuItems[i];
      if (item.iconData !== undefined && item.iconData.length > 0 &&
        !this.commandCandidateRowIn(snapshot.stage, item)) {
        rows.push(this.menuItemWithoutIconData(item));
        changed = true;
      } else {
        rows.push(item);
      }
    }
    return changed ? rows : snapshot.menuItems;
  }

  /** 行内贡献探针只交接真正 candidate 候选行，不把 popup 选择 / 审核确认 / 重试行带给加号菜单。 */
  private commandCandidateRows(rows: DesktopNativePluginMenuItem[]): DesktopNativePluginMenuItem[] {
    const candidates: DesktopNativePluginMenuItem[] = [];
    if (!this.commandMenuSurfaceMode() || this.commandMenuStage !== DESKTOP_COMMAND_MENU_STAGE_CANDIDATE) {
      return candidates;
    }
    for (let i = 0; i < rows.length; i++) {
      if (this.commandCandidateRow(rows[i])) { candidates.push(rows[i]); }
    }
    return candidates;
  }

  /** 行键含 disabled / checked / commandId / 候选资格与原图短指纹；状态或补图变化均换键刷新。 */
  private menuRowForEachKey(item: DesktopNativePluginMenuItem): string {
    const artworkKey: string = this.menuRowUsesIconData(item) ? desktopPluginArtworkKey(item.iconData) : '';
    return item.id + ':' + item.commandId + ':' + (item.disabled ? '1' : '0') + ':' +
      (item.checked ? '1' : '0') + ':' + (this.commandCandidateRow(item) ? '1' : '0') + ':' + artworkKey;
  }

  /** 仅单色描线模板图标叠加原生菜单着色；非模板或未知键保持原色 / 无图标。 */
  private menuIconTemplate(key: string): boolean {
    switch (key) {
      case 'workspace.copy':
      case 'session-log-download.copy':
      case 'session-log-download.download':
      case 'session-log-download.feedback':
      case 'file':
      case 'goal':
      case 'plan':
      case 'feedback':
      case 'compact':
      case 'permission':
      case 'model':
      case 'export':
        return true;
      default:
        return false;
    }
  }

  /**
   * 行图标解析：command-menu 候选行的字符串图标键按原版 ReferenceIconKind（session/file/folder）映射；
   * command-menu 其它行不画字符串图标；其余模式保持 menuIcon 既有口径。
   */
  private menuRowIcon(item: DesktopNativePluginMenuItem): Resource | undefined {
    if (this.commandMenuSurfaceMode()) {
      return this.commandCandidateRow(item) ? desktopLauncherIconKey(item.iconKey) : undefined;
    }
    return this.menuIcon(item.iconKey);
  }

  /** command-menu 候选行的 ReferenceIconKind 字形按菜单色着色；其余模式沿用 menuIconTemplate。 */
  private menuRowIconTemplate(item: DesktopNativePluginMenuItem): boolean {
    if (this.commandMenuSurfaceMode()) { return this.commandCandidateRow(item); }
    return this.menuIconTemplate(item.iconKey);
  }

  /** 候选行带非空字符串图标键（含未知 ReferenceIconKind）时原版只渲染空图标格，不得回退 pinwheel。 */
  private commandCandidateStringIcon(item: DesktopNativePluginMenuItem): boolean {
    return this.commandCandidateRow(item) && item.iconKey.length > 0;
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
          // WebUI `Menu.module.css:335-338` `.check`：check 符用 label-primary，不用品牌蓝。
          Text('✓').width(14).fontSize(Fs.COMPACT).fontColor($r('app.color.desktop_surface_label_primary'))
            .accessibilityLevel('no')
        } else if (this.menuRowIcon(item) !== undefined && this.menuRowIconTemplate(item)) {
          Image(this.menuRowIcon(item)).width(14).height(14)
            .supportSvg2(true).draggable(false)
            .colorFilter($r('app.color.desktop_menu_icon')).accessibilityLevel('no')
        } else if (this.menuRowIcon(item) !== undefined) {
          Image(this.menuRowIcon(item)).width(14).height(14)
            .supportSvg2(true).draggable(false).accessibilityLevel('no')
        } else if (this.menuRowUsesIconData(item)) {
          DesktopPluginArtwork({ icon: item.iconData ?? '', artworkSize: 14, allowFallback: false,
            fallbackIcon: this.commandCandidateRow(item) ? $r('app.media.dsh_plugin_pinwheel_outline') : undefined,
            fallbackTint: $r('app.color.desktop_menu_icon') })
        } else if (this.commandCandidateStringIcon(item)) {
          Text(' ').width(14).accessibilityLevel('no')
        } else if (this.commandCandidateRow(item)) {
          Image($r('app.media.dsh_plugin_pinwheel_outline')).width(14).height(14)
            .supportSvg2(true).draggable(false)
            .colorFilter($r('app.color.desktop_menu_icon')).accessibilityLevel('no')
        } else {
          Text(' ').width(14).accessibilityLevel('no')
        }
        if (item.detail.length > 0) {
          Column({ space: 0 }) {
            Text(this.menuRowLabel(item.id, item.label))
              .width('100%').maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
              .fontSize(Fs.COMPACT).lineHeight(20).fontWeight(400)
              .fontColor(item.danger ? $r('app.color.desktop_state_error_primary') : $r('sys.color.font_primary'))
            Text(item.detail)
              .width('100%').maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
              .fontSize(Fs.MICRO).lineHeight(16).fontColor($r('sys.color.font_tertiary'))
          }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        } else {
          Text(this.menuRowLabel(item.id, item.label))
            .layoutWeight(1).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
            .fontSize(Fs.COMPACT).lineHeight(20).fontWeight(400)
            .fontColor(item.danger ? $r('app.color.desktop_state_error_primary') : $r('sys.color.font_primary'))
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
          // WebUI `MenuRow.tsx` 尾随 chevron 与勾共用 `.check`（14px、label-primary），不是菜单图标灰。
          Image($r('app.media.dsh_browser_chevron_right_outline')).width(14).height(14)
            .supportSvg2(true).draggable(false).accessibilityLevel('no')
            .colorFilter($r('app.color.desktop_surface_label_primary'))
        }
      }
      .width('100%').constraintSize({ minHeight: 34 }).alignItems(VerticalAlign.Center)
      .padding({ left: 8, right: 8, top: 6, bottom: 6 })
      .borderRadius(Radius.M)
      // hover / focus 两臂共用一档填充：WebUI `Menu.module.css:222-226` `.item:hover` 与
      // `:231-234` `.item:focus-visible` 都是 `interactive-bg-hover`；危险行另走
      // `:356-360` `.danger:hover` 的 `interactive-bg-hover-danger`
      // （令牌 `design-platform.css:243` 亮 rgba(236,19,19,0.05) / `:398` 暗 rgba(242,90,90,0.15)）。
      .backgroundColor(this.commandMenuRowHighlighted(item) ?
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
        if (!item.disabled) { this.menuHover = item.id; }
      } else if (this.menuHover === item.id) {
        this.menuHover = '';
      }
      this.onCommandMenuRowHover(item, hovered);
      this.onNativeMenuRowHover(item, hovered);
    })
    .onTouch((event: TouchEvent): void => {
      if (event.type === TouchType.Down) { this.noteMenuTouchDown(); }
    })
    .onMouse((event: MouseEvent): void => { this.noteMenuMouseEvent(event); })
    .onFocus((): void => { this.menuFocus = item.id; })
    .onBlur((): void => {
      if (this.menuFocus === item.id) { this.menuFocus = ''; }
    })
    .onClick((): void => { this.activateMenuRow(this.menuItemById(item.id) ?? item); })
    .onKeyEvent((event: KeyEvent): boolean => this.menuKey(event, item, index))
  }

  /** 父级浏览的一条返回行；只做层级回退，不向页面回传 id。 */
  @Builder
  private nativeMenuBackRow() {
    Row({ space: 6 }) {
      // WebUI SubmenuPanel 返回行的领先 chevron 走 `.check`（14px、label-primary）。
      Image($r('app.media.dsh_browser_chevron_left_outline')).width(14).height(14)
        .supportSvg2(true).draggable(false).accessibilityLevel('no')
        .colorFilter($r('app.color.desktop_surface_label_primary'))
      Text($r('app.string.desktop_native_plugin_menu_back'))
        .layoutWeight(1).maxLines(1).fontSize(Fs.COMPACT).lineHeight(20)
        .fontColor($r('sys.color.font_primary'))
    }
    .id('desktopNativePluginMenuBack')
    .width('100%').constraintSize({ minHeight: 34 }).alignItems(VerticalAlign.Center)
    .padding({ left: 8, right: 8, top: 6, bottom: 6 }).borderRadius(Radius.M)
    // R23-2：与同卡菜单行一致的自绘 hover / focus 底色（menuHover / menuFocus），补统一焦点环。
    .backgroundColor(this.menuHover === 'desktopNativePluginMenuBack' ||
      this.menuFocus === 'desktopNativePluginMenuBack' ?
      $r('app.color.desktop_surface_hover') : Color.Transparent)
    .focusable(true)
    .accessibilityText($r('app.string.desktop_native_plugin_menu_back'))
    .onHover((hovered: boolean): void => {
      if (hovered) {
        this.menuHover = 'desktopNativePluginMenuBack';
      } else if (this.menuHover === 'desktopNativePluginMenuBack') {
        this.menuHover = '';
      }
    })
    .onFocus((): void => { this.menuFocus = 'desktopNativePluginMenuBack'; })
    .onBlur((): void => {
      if (this.menuFocus === 'desktopNativePluginMenuBack') { this.menuFocus = ''; }
    })
    .focusBox(desktopFocusBox()).focusOnTouch(false)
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
    // R23-2：与同卡菜单行一致的自绘 hover / focus 底色（menuHover / menuFocus），补统一焦点环。
    .backgroundColor(this.menuHover === 'desktopNativePluginOriginalMenu' ||
      this.menuFocus === 'desktopNativePluginOriginalMenu' ?
      $r('app.color.desktop_surface_hover') : Color.Transparent)
    .focusable(true)
    .accessibilityText($r('app.string.desktop_native_plugin_original_menu'))
    .onHover((hovered: boolean): void => {
      if (hovered) {
        this.menuHover = 'desktopNativePluginOriginalMenu';
      } else if (this.menuHover === 'desktopNativePluginOriginalMenu') {
        this.menuHover = '';
      }
    })
    .onFocus((): void => { this.menuFocus = 'desktopNativePluginOriginalMenu'; })
    .onBlur((): void => {
      if (this.menuFocus === 'desktopNativePluginOriginalMenu') { this.menuFocus = ''; }
    })
    .focusBox(desktopFocusBox()).focusOnTouch(false)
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
    .onClick((): void => {
      this.onClose();
    })
    // 物理 Esc 在部分设备上先走 pre-IME，onKeyEvent 收不到；两条路径都接住。
    .onKeyPreIme((event: KeyEvent): boolean => this.commandCloseKey(event))
    .onKeyEvent((event: KeyEvent): boolean => this.commandCloseKey(event))
    .keyboardShortcut(FunctionKey.ESC, [], () => {
      // IME 组字中的 Esc 用于取消候选，不能提前关闭命令卡片。
      if (this.commandSearchComposing) { return; }
      this.dismissCommandByKeyboard();
    })
  }

  /** 命令菜单搜索框：沿用 PopupSelectView `.search` 的既有搜索样式与图标，词取快照。 */
  @Builder
  private commandMenuSearchRow() {
    Row({ space: 6 }) {
      Image($r('app.media.dsh_workspace_search_outline')).width(14).height(14).supportSvg2(true).draggable(false)
        .colorFilter($r('app.color.desktop_surface_label_tertiary')).accessibilityLevel('no')
      TextInput({ text: this.commandSearchText, placeholder: this.commandSearchPlaceholder })
        .layoutWeight(1).height(17).fontSize(Fs.CAPTION).key('desktopNativePluginCommandSearch')
        .id('desktopNativePluginCommandSearch')
        .backgroundColor(Color.Transparent).borderWidth(0).padding(0).maxLength(MAX_COMMAND_SEARCH_CHARS)
        .accessibilityText(this.commandSearchPlaceholder)
        .onChange((value: string, preview?: PreviewText): void => {
          this.onCommandMenuSearchChange(value, preview);
        })
        // Enter 只在 onKeyPreIme 统一处理：不另挂 onSubmit，避免软硬键盘双触发。
        .onKeyPreIme((event: KeyEvent): boolean => this.commandSearchKey(event))
        .onFocus((): void => {
          this.commandSearchFocused = true;
          this.scrollCommandActiveRowIntoView();
        })
        .onBlur((): void => {
          this.commandSearchComposing = false;
          this.commandSearchFocused = false;
          this.commandSearchHoverRowId = '';
        })
    }.width('100%').height(27).padding({ left: 7, right: 7, top: 5, bottom: 5 })
      .margin({ top: 2, bottom: 3 }).alignItems(VerticalAlign.Center)
  }

  /** 原生菜单卡片：层级行 + 返回行 + 原版兜底行；材质 / 圆角沿用工作台面板。 */
  @Builder
  private nativeMenuCard() {
    Column({ space: 0 }) {
      if (this.commandMenuSearchVisible()) {
        this.commandMenuSearchRow()
      }
      if (this.menuRowsVisible() && (!this.fileActionsMode() || this.menuItems.length > 0)) {
        if (this.menuPath.length > 0) {
          this.nativeMenuBackRow()
          Divider().width('100%').strokeWidth(0.5).color($r('app.color.desktop_hairline_l2'))
            .margin({ left: 8, right: 8, top: 3, bottom: 3 })
        }
        Scroll(this.menuScroller) {
          Column({ space: 0 }) {
            ForEach(this.currentMenuItems(), (item: DesktopNativePluginMenuItem, index: number): void => {
              // 行键含 id、disabled/checked、commandId、候选资格与原图短指纹：label / 快捷键在行内按 id 读回实时模型，
              // 禁用再启用、勾选变化或异步补图都会换键刷新；图标仍由 DesktopPluginArtwork 随组件生命周期解码/释放。
              this.nativeMenuRow(this.menuItemById(item.id) ?? item, index)
            }, (item: DesktopNativePluginMenuItem): string => this.menuRowForEachKey(item))
          }.width('100%')
        }
        .width('100%').constraintSize({ maxHeight: 360 })
        .id('desktopNativePluginMenuScroll')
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
    .id('desktopNativePluginMenuRoot')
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

  /**
   * 侧向子菜单卡片：行 / 材质 / 圆角 / 阴影与主卡片完全同源，仅落位改由 DesktopSubmenuLayout 计算。
   * 最深层卡片承接提示、分割线与关闭 / 原版菜单兜底行，保证这些控件全屏只有一份、焦点 id 不重复。
   */
  @Builder
  private nativeMenuSideCard(level: number) {
    Column({ space: 0 }) {
      if (level === 0 && this.commandMenuSearchVisible()) {
        this.commandMenuSearchRow()
      }
      if (this.menuRowsVisible() && (!this.fileActionsMode() || this.menuItems.length > 0)) {
        Scroll() {
          Column({ space: 0 }) {
            ForEach(this.menuLevelRows(level), (item: DesktopNativePluginMenuItem, index: number): void => {
              this.nativeMenuRow(this.menuItemById(item.id) ?? item, index)
            }, (item: DesktopNativePluginMenuItem): string => this.menuRowForEachKey(item))
          }.width('100%')
        }
        .width('100%').constraintSize({ maxHeight: 360 })
        .scrollBar(BarState.Off)
        if (level === this.menuPath.length && this.notice.length > 0) {
          Text(this.notice).width('100%').fontSize(Fs.MICRO)
            .fontColor($r('app.color.desktop_state_error_primary'))
            .padding({ left: 8, right: 8, top: 4, bottom: 4 })
        }
        if (level === this.menuPath.length) {
          Divider().width('100%').strokeWidth(0.5).color($r('app.color.desktop_hairline_l2'))
            .margin({ left: 8, right: 8, top: 3, bottom: 3 })
        }
      } else if (level === this.menuPath.length &&
        (this.commandMenuMode() || this.thirdPartyMenuOnly) && this.surfaceState === STATE_READY) {
        Text(this.fileActionsMode() && this.notice.length > 0 ? this.notice : this.emptyRes()).width('100%').fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY)
          .fontColor($r('sys.color.font_tertiary')).padding({ left: 8, right: 8, top: 8, bottom: 8 })
      }
      if (level === this.menuPath.length) {
        if (this.commandMenuMode() || (this.nativeMenuMode() && this.thirdPartyMenuOnly)) {
          this.commandMenuCloseRow()
        }
        if (!this.commandMenuMode() && !this.thirdPartyMenuOnly) {
          this.nativeMenuFallbackRow()
        }
      }
    }
    .width(this.menuCardWidth())
    .id('desktopNativePluginMenuSide-' + level)
    .padding(4)
    .backgroundColor($r('app.color.desktop_surface_menu_fill'))
    .backdropBlur(DESKTOP_MENU_BLUR)
    .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l1') })
    .borderRadius(DESKTOP_RADIUS_LG)
    .shadow({ radius: 20, offsetX: 0, offsetY: DESKTOP_ELEVATION_PANEL_OFFSET_Y,
      color: $r('app.color.desktop_surface_shadow_prominent') })
    .position({ x: this.menuSideCardX(level), y: this.menuSideCardY(level) })
    .onAreaChange((_previous: Area, area: Area): void => {
      this.syncMenuLevelHeight(level, Number(area.height));
    })
    .accessibilityDescription(this.commandMenuMode() && !this.fileActionsMode() ?
      $r('app.string.desktop_native_plugin_commands_title') : $r('app.string.desktop_native_plugin_shell_title'))
  }

  @Builder
  private nativeMenuSideCards() {
    ForEach(this.menuSideLevels(), (level: number): void => {
      this.nativeMenuSideCard(level)
    }, (level: number): string => 'desktopNativePluginMenuSide-' + level)
  }

  /** 原生菜单 / 命令投影共用浮层的可见性：两者各自沿用既有的可见性判定。 */
  private menuOverlayVisible(): boolean {
    return this.nativeMenuMode() ? this.nativeMenuVisible() : this.commandMenuVisible();
  }

  /**
   * 原生菜单 / 命令投影共用浮层：卡片外按下即关闭且不会落到下层，卡片内的原生行仍照常响应。
   * 本层绘制在原版 Web 之下，页面提示 / 弹窗可交互时继续由 webHitTest 交给页面接管。
   * 有余量时子菜单沿父卡片侧向展开；两侧都放不下时退回 nativeMenuCard 的内联钻取视图。
   */
  @Builder
  private menuOverlay() {
    if (this.menuOverlayVisible()) {
      Stack({ alignContent: Alignment.TopStart }) {
        Column()
          .width('100%').height('100%')
          .accessibilityLevel('no')
          .onClick((): void => {
            this.onClose();
          })
        if (this.menuSideFlyoutActive()) {
          this.nativeMenuSideCards()
        } else {
          Stack({ alignContent: Alignment.TopEnd }) {
            this.nativeMenuCard()
          }
          .width('100%').height('100%')
          .padding({ top: 56, right: 12, bottom: 12 })
          .hitTestBehavior(HitTestMode.Transparent)
        }
      }
      .width('100%').height('100%')
      .onAreaChange((_previous: Area, area: Area): void => {
        const width: number = Number(area.width);
        const height: number = Number(area.height);
        if (width > 0 && height > 0 && (this.menuViewportWidth !== width || this.menuViewportHeight !== height)) {
          this.menuViewportWidth = width;
          this.menuViewportHeight = height;
        }
      })
    }
  }

  /**
   * R39-3：嵌入原生设置壳（SettingsPane，唯一常驻 C）的正文内边距。
   * 随包 WebUI `SettingsRoot.module.css:259-263` `.options { padding: 0 24px 24px }` 由设置
   * 面板外壳承担；嵌入 C 直接渲染 `settings.section.view`，缺少这层包裹，所以由宿主正文
   * 容器补齐左右 24vp（紧凑态 16vp）与底部 24vp。顶部保持 0：
   * R33-4 / R34-2 实测正文标题顶已与原生分区首卡垂直对齐。非嵌入宿主返回 0，原全幅布局不变。
   * 注：嵌入宿主形态 prop 的引用数被 R33/R35 门禁锁定为 2（声明 + selectorRow 条件），
   * 这里改用同一嵌入 C 挂载点（SettingsPane 唯一宿主）随该宿主形态一并传真的
   * embeddedRecoveryHost 作为判据；其它 .ets 宿主均不传该 prop。
   */
  private embeddedBodyPadding(): Padding {
    if (!this.embeddedRecoveryHost) {
      return { left: 0, right: 0, top: 0, bottom: 0 };
    }
    const inset: number = this.compact ? 16 : 24;
    return { left: inset, right: inset, top: 0, bottom: 24 };
  }

  build() {
    Column({ space: 0 }) {
      if (!this.overlayMode() && !this.inlineMode() && !this.managerSlotMode() &&
        !this.embeddedSettingsHost) {
        this.selectorRow()
        Divider().color($r('app.color.desktop_hairline_l2'))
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
        // R52-1：通用兼容影子镜像（默认开启）。仅开关开启 + 宿主下发当前世代 ready 树时覆盖在同尺寸 C 上；
        // 此时 C 仍在原处同尺寸存活（只摘可见性/命中/焦点/读屏，不销毁、不新建第二份 WebView），
        // unsupported / error / 协议异常时 compatShadowCovering() 为假，C 立即按 R51 原样可见。
        if (this.compatShadowCovering()) {
          Stack() {
            CompatMirrorSurface({
              mirrorEnabled: true,
              tree: this.compatShadowTree,
              onCompatAction: (action: CompatAction, reject?: () => void): void => {
                this.compatMirrorAction(action, reject);
              },
              onCompatFallback: (reason: string): void => { this.compatSurfaceFallback(`mirror:${reason}`); },
              onCompatMirrorRender: (rows: number, firstKind: string, status: string, enabled: boolean): void => {
                this.compatMirrorRenderChanged(rows, firstKind, status, enabled);
              },
              onCompatActionDiag: (stage: string, type: string, nodeId: string, seq: number,
                reason: string): void => {
                this.compatMirrorActionDiag(stage, type, nodeId, seq, reason);
              }
            })
          }
          .width('100%').height('100%')
          .backgroundColor($r('app.color.desktop_surface_layer1'))
          .hitTestBehavior(HitTestMode.Default)
        }
        // 用户四子槽是"就地透明投影"：加载期不画居中卡，气泡原样可见，就绪后页面自己上屏。
        if (!this.inputOverlayMode() && !this.fileViewerMode() && !this.inlineMode() && !this.approvalSurfaceMode() &&
          !this.inlineActionMenuMode() && !this.rowProjectionMode() && !this.sidebarFooterMode() &&
          !this.sidebarSlotMode() && !this.userSlotMode() && !this.managerSlotMode() &&
          desktopNativePluginSurfaceMode(this.mode) !== DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_SEATS) { this.statusOverlay() }
        // R35-1：嵌入设置壳时不渲染自带 selectorRow，但操作/选择失败回执（notice）仍须可见。
        if (this.embeddedRecoveryHost && this.notice.length > 0) {
          Row() {
            Text(this.notice)
              .fontSize(Fs.CAPTION)
              .fontColor($r('sys.color.font_secondary'))
              .maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis })
              .width('100%')
          }
          .width('100%')
          // R39-3：左右 24/16 已由正文 Stack 的嵌入内边距提供，此处不再叠加水平内距。
          .padding({ left: 0, right: 0, top: 8, bottom: 8 })
          .backgroundColor($r('app.color.desktop_surface_menu_fill'))
          .hitTestBehavior(HitTestMode.None)
        }
      }
      .width('100%').layoutWeight(1)
      .padding(this.embeddedBodyPadding())
      .hitTestBehavior(this.rowProjectionMode() ? this.rowProjectionHitMode() :
        this.sidebarFooterMode() ? this.rowProjectionHitMode() :
        this.sidebarSlotMode() ? this.rowProjectionHitMode() :
        this.mode === 'shell-slots' ? HitTestMode.Transparent :
        this.shellBarMode() ? HitTestMode.Transparent :
        this.inputOverlayMode() ? HitTestMode.Transparent :
        desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_SEATS ? HitTestMode.Transparent :
        (this.inlineActionMenuMode() || this.toastOverlayOnly() ? HitTestMode.None :
          (this.nodeLaneMode() ? this.nodeLaneContainerHitMode() : HitTestMode.Default)))
    }
    .width('100%').height(this.rowProjectionMode() ?
      this.rowProjectionLayoutHeight() :
      this.sidebarSlotMode() ?
      (this.sidebarSlotHeight > 0 ? this.sidebarSlotHeight : SIDEBAR_SLOT_PROBE_HEIGHT) :
      this.sidebarFooterMode() ?
      (this.sidebarFooterHeight > 0 ? this.sidebarFooterHeight : SIDEBAR_FOOTER_PROBE_HEIGHT) :
      this.managerSlotMode() ? this.managerSlotLayoutHeight() :
      this.approvalSurfaceMode() ?
      (this.approvalContentHeight > 0 ? this.approvalContentHeight : INLINE_PROBE_HEIGHT) :
      this.inlineMode() ? this.inlineLayoutHeight() : '100%')
    // 行内投影卡浮在侧栏右侧。真源 `HoverCard.module.css` `.preview`：
    // `border: 0` + `border-radius: var(--dsw-radius-lg)`（`base.css:21` = 16px，取 `DESKTOP_RADIUS_LG`）
    // + `background: var(--dsw-alias-bg-layer-1)`（`design-platform.css` 浅色 = bluish-00 #FFFFFF，
    // 深色 = bluish-875 #232324，对应 `desktop_surface_layer1`）
    // + `box-shadow: var(--dsw-elevation-panel)`（`gradient-shadow-text.css` =
    // `0 0 0 0.5px var(--dsw-alias-border-l4)` + `0 3px 8px 0 #00000008` + `0 0 16px 0 #00000005`）。
    // ArkUI 单 shadow 无法叠加多层：0.5px 描边由 border 承担，颜色核对 `desktop_hairline_l4`
    // （浅色 #29000000 = rgba(0,0,0,0.16)，深色 #33FFFFFF = #fff3，与 border-l4 一致）；
    // 第一层投影取 `desktop_surface_shadow_panel`（#08000000 = #00000008）、面板半径 8 / 偏移 3；
    // 第二层 `0 0 16px 0 #00000005` 的柔光不伪造，记作平台限制。空态（bodyReady=false）
    // 整条透明，描边与阴影一并收起，不留空壳描边。
    .backgroundColor(this.rowProjectionMode() ?
      (this.bodyReady ? $r('app.color.desktop_surface_layer1') : Color.Transparent) : this.pageBackground())
    .borderRadius(this.rowProjectionMode() ? DESKTOP_RADIUS_LG : 0)
    .border({ width: this.rowProjectionMode() && this.bodyReady ? DESKTOP_HAIRLINE_BORDER : 0,
      color: $r('app.color.desktop_hairline_l4') })
    .clip(this.rowProjectionMode())
    .shadow({ radius: this.rowProjectionMode() && this.bodyReady ? DESKTOP_ELEVATION_PANEL_RADIUS : 0,
      offsetX: 0,
      offsetY: this.rowProjectionMode() && this.bodyReady ? DESKTOP_ELEVATION_PANEL_OFFSET_Y : 0,
      color: $r('app.color.desktop_surface_shadow_panel') })
    // 被动提示的容器不参与命中，ArkWeb 仍能接收按钮区域内的点击。
    // 行内投影：卡浮在侧栏右侧，有内容时整张卡可交互；指针进出卡片都回报宿主，
    // 用来把目标行留一小段宽容期（否则指针从行挪到卡上，卡会先自己收起）。
    .hitTestBehavior(this.rowProjectionMode() ? this.rowProjectionHitMode() :
      this.sidebarFooterMode() ? this.rowProjectionHitMode() :
      this.mode === 'shell-slots' ? HitTestMode.Transparent :
      this.shellBarMode() ? HitTestMode.Transparent :
      this.inputOverlayMode() ? HitTestMode.Transparent :
      desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_SEATS ? HitTestMode.Transparent :
      this.approvalSurfaceMode() ? (this.bodyReady ? HitTestMode.Default : HitTestMode.None) :
      (this.inlineActionMenuMode() || this.toastOverlayOnly() ? HitTestMode.None :
        (this.nodeLaneMode() ? this.nodeLaneContainerHitMode() :
          (this.overlayMode() && this.surfaceState !== STATE_READY ? HitTestMode.Transparent : HitTestMode.Default))))
    // R20-A：probeOnly 探针面量到高度后也不得进入无障碍 / 焦点树（1vp 探针只用于测量）。
    .accessibilityLevel(this.managerSlotProbe ? 'no-hide-descendants' : 'auto')
    .onHover((hovered: boolean): void => {
      if (this.rowProjectionMode()) { this.onRowProjectionHover(hovered); }
    })
    .onVisibleAreaChange([0.0, 1.0], (isVisible: boolean, ratio: number): void => {
      this.hostVisible = isVisible || ratio > 0;
      // R57-1：设置 C 从 Visibility.None 进入真正可见后，才启动预挂期间延后的 lite 导航。
      if (this.liteSettingsDeferred) { this.resumeDeferredLiteSettings(); }
      if (this.liteSettingsAttempt && this.liteTimingSession) {
        this.liteTimingDiag('vis', `v=${this.hostVisible ? 1 : 0} ratio=${ratio > 0 ? 1 : 0}` +
          ` hpoll=${this.hiddenPollActive ? 1 : 0} can=${this.canMeasureDocument() ? 1 : 0}` +
          ` sb=${this.liteTimingBlockTag()}`);
      }
      if (this.canMeasureDocument()) {
        // R23-2：可见性恢复立即退出低频心跳并复位稳定计数，首拍按 900ms 重新确认槽位。
        this.pollIdleMode = false;
        this.pollStableRounds = 0;
        this.lastPollText = '';
        if (this.hostVisible && this.resumeInputOverlayAfterVisibility()) { return; }
        if (this.hostVisible) { this.schedulePendingInputOverlayRecovery(); }
        this.startPolling();
        // R25-3：恢复可见立即补一拍；若上一拍仍在飞则合并到其 finally 再补，不丢刷新。
        if (this.busy === true) { this.refreshPending = true; }
        this.poll().catch((): void => {});
      } else {
        this.pollIdleMode = false;
        this.pollStableRounds = 0;
        this.lastPollText = '';
        this.cancelInputOverlayRecovery(false);
        if (this.mode === 'shell-leading' || this.mode === 'shell-bottom') { this.withdrawShell(); }
        if (this.nodeLaneMode()) {
          if (this.beforeReceiptTimer >= 0) { this.publishNodeBeforeSizes([]); }
          this.nodeGeometrySerial++;
          this.nodeGeometryPushed = '';
          this.nodeGeometryPushedVersion = '';
          this.nodeGeometryInFlight = '';
          this.nodeGeometryQueued = false;
          this.setNodeHitRects([], true);
        }
        this.stop();
      }
    })
  }
}
