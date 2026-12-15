#!/usr/bin/env node
/**
 * 门禁：WebUI 官方槽位契约（对齐随包 WebUI 的注册接口）。
 *
 * 【解决什么】ArkUI 工作台要承接第三方插件，前提是"WebUI 有哪些槽位、每个槽位在原生这边
 * 怎么处理"有一份可核对的口径。只靠文档会漂：核心升级会新增/改名字槽位，而原生侧不会自己
 * 报错——插件界面就这么静默丢了。这里把清单固化成契约文件，并逐项要求分类：
 *
 *   · `native`：由某个既有插件面模式在原生区域里承载（`mode` 必须同时存在于宿主插件面
 *     `lib/client.js` 与 ArkUI 侧的模式常量里，否则就是"契约指了一个不存在的面"）；
 *     父槽已经转正、子槽只是挂在它里面被一起渲染的，可以写 `via: <父槽 id>`——门禁要求
 *     父槽也在契约里、也是 `native`、且两边 `mode` 一致，"借父槽白拿 native"这条路直接堵死；
 *   · `webui-fallback`：原生没有对应区域，插件 UI 仍在**原版 WebUI 壳**里原样渲染（必须写
 *     清楚为什么只能回退）；
 *   · `host-only`：没有可见 UI，只有 Host 行为（必须写清楚靠什么承接）。
 *
 * 【怎么查】默认只读契约自洽 + 与核心树对账（`dist/core/work` 里有解包核心时）。
 *   `--write`  以核心树为准重扫，保留已有人工分类；新槽位落成 `unclassified`（门禁判红，
 *              逼着分类，不给"默认通过"）。
 *   `--self-test` 变异体：篡改 mode / 删槽位 / 缺说明 / 核心多一个未登记的槽位 / `via`
 *              指向未转正或不存在 / 置未分类，七类都必须判红。
 *
 * 退出码：0 通过（或仅缺核心树时跳过对账）；1 判定失败；3 前置文件缺失。
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  coreVersionOf,
  findCoreTrees,
  scanCoreTree, scanSlotDeclarations
} from './lib/webui-slot-surface.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CONTRACT = join(ROOT, 'tools', 'lib', 'webui-slot-contract.json');
const HOST_CLIENT = join(ROOT, 'hostcore', 'plugins', 'dshm-native-plugin-surface', 'lib', 'client.js');
const SURFACE = join(ROOT, 'entry', 'src', 'main', 'ets', 'desktop', 'DesktopNativePluginSurface.ets');
const SETTINGS_SLOT = join(ROOT, 'entry', 'src', 'main', 'ets', 'desktop', 'DesktopSettingsDomainSlot.ets');

/**
 * settings-domain 的真实 Web 注入（本轮）：这块面一页一槽，模式字面量靠文档开始脚本写进页面。
 *
 * 为什么单独立一条：契约里 `mode` 只是台账口径，真正上屏靠 `DesktopSettingsDomainSlot.ets` 把
 * `__DSHM_NATIVE_PLUGIN_SURFACE_MODE__` 注进页面。常量一旦在槽位文件里另存一份，改一处、漏一处
 * 就会让注入值停在旧字面量上——契约照样是绿的，槽位却永远不上屏（真实挂载丢失）。所以这里要求
 * 注入复用 `DesktopNativePluginSurface` 的共享常量，并禁止本地重复声明。
 */
const SETTINGS_DOMAIN_MODE = 'settings-domain';
const MODE_INJECTION_MARKER = '__DSHM_NATIVE_PLUGIN_SURFACE_MODE__';
/** 真实注入形态：文档开始脚本里必须有一句把模式写进页面（注释里的同名字样不算）。 */
const MODE_INJECTION_ASSIGN = /'globalThis\.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__='/;
const SHARED_SETTINGS_MODE_CONST = 'DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS_DOMAIN';
const LOCAL_SETTINGS_MODE_DECL = /export\s+const\s+DESKTOP_SETTINGS_DOMAIN_MODE\s*:\s*string\s*=/;

/**
 * 纯校验：settings-domain 的 native 行必须有真实 Web 注入，且注入值来自共享常量。
 * @param {object} contract - 已解析契约。
 * @param {string} slotSource - DesktopSettingsDomainSlot.ets 源码；空串 = 读不到。
 * @returns {string[]} 错误串数组。
 */
export function validateSettingsDomainMount(contract, slotSource) {
  const rows = [...(contract?.slots ?? []), ...(contract?.factories ?? [])]
    .filter((row) => row?.surface === 'native' && row.mode === SETTINGS_DOMAIN_MODE);
  if (rows.length === 0) { return []; }
  const source = typeof slotSource === 'string' ? slotSource : '';
  if (source.trim().length === 0) {
    return ['settings-domain 有 native 行，但读不到 DesktopSettingsDomainSlot.ets（真实挂载点文件缺失）'];
  }
  const errors = [];
  if (!MODE_INJECTION_ASSIGN.test(source)) {
    errors.push('DesktopSettingsDomainSlot.ets 没把 ' + MODE_INJECTION_MARKER +
      ' 注进页面：真实 Web 面拿不到模式，settings-domain 槽位全部不上屏（真实挂载丢失）');
  }
  if (!source.includes(SHARED_SETTINGS_MODE_CONST)) {
    errors.push('DesktopSettingsDomainSlot.ets 的模式注入没有复用 DesktopNativePluginSurface 的 ' +
      SHARED_SETTINGS_MODE_CONST + '（字面量会与契约/宿主分叉）');
  }
  if (LOCAL_SETTINGS_MODE_DECL.test(source)) {
    errors.push('DesktopSettingsDomainSlot.ets 又声明了本地 DESKTOP_SETTINGS_DOMAIN_MODE：' +
      'settings-domain 模式常量必须单源（共享常量）');
  }
  return errors;
}

const SURFACES = ['native', 'webui-fallback', 'host-only', 'unclassified'];

/**
 * 正文节点族（wave4）：这些 mode 的 native 行必须双登记宿主锚点——`anchor` 同时引用
 * 宿主 client.js 选座面与 ArkUI 挂载点，缺一即判红，避免"只挂了 mode、另一侧没有落点"。
 */
const NODE_FAMILY_MODES = new Set(['conversation-node', 'command-view', 'tool-node', 'trajectory-node',
  'user-images', 'user-content', 'user-text', 'user-text-node', 'user-actions', 'node-lane']);

/**
 * 正文 node-lane 族（wave6 校正）：`command-view` / `tool-node` 是宿主 `CHAT_NODE_SEAT_KINDS` 的
 * 座位 kind，不是 ArkUI 侧的挂载模式。真正承载这些槽的是 `node-lane`——宿主 client.js:13179 起把
 * command-view / tool-node / node-lane 同归 `applyAssistantActionsMode`，DesktopConversationPane
 * 以 `DESKTOP_NATIVE_PLUGIN_MODE_NODE_LANE` 回送 rects。台账把座位 kind 当成模式、或把 cordis
 * 视图退回 main-panel 定向，都判定为漂移直接判红。
 */
const NODE_LANE_MODE = 'node-lane';
const NODE_LANE_SLOTS = new Set([
  'conversation.chat.commandview', 'tool.call.toolview', 'tool.call.images', 'tool.view.cordis',
  'conversation.chat.user.before'
]);
/** 子槽 `via` 必须指向同模式父槽：两者都在工具卡 seat 子树内。 */
const NODE_LANE_PARENT = new Map([
  ['tool.call.images', 'tool.call.toolview'],
  ['tool.view.cordis', 'tool.call.toolview']
]);

/**
 * 无 via 的真实渲染点（2026-12-15 结构复核）：这四条槽曾借用 conversation.chat.node /
 * conversation.composer 的 via，但源码结构并不构成“父槽带着子槽一起渲染”：
 * · flow 是 ChatView 列容器（chat.node 的父容器），text-interaction 是与 flow 同列同级的兄弟；
 * · markdown.fence 声明父槽是 conversation.view 的 hoc，运行时经 MarkdownDelegate 落在
 *   assistant-step 的 conversation.chat.node 子树内，不能写成 node 的直接子槽；
 * · composer.dock 直接父级是 stock InputBar（composer.bar）的 .dock 行，但改为独立
 *   composer-seats 投影（composerDockHeight + takeComposerSeatRect），不随 composer 整卡，也不能 via bar。
 * 因此四条都必须保持无 via，且 anchor 必须写明真实列祖先 / 兄弟 / 消息内渲染点 / 独立 dock 链路。
 */
const NO_VIA_RENDER_SLOTS = new Map([
  ['conversation.chat.selection-actions', {
    mode: 'conversation-body',
    anchorTokens: ['client.js', 'chatFlowGapTarget', 'SELECTION_ACTIONS_SLOT', 'DesktopConversationRegionSurface.ets', 'regionBody']
  }],
  ['conversation.chat.flow', {
    mode: 'assistant-render',
    anchorTokens: ['client.js', 'CHAT_BODY_SLOT_ANCHORS', 'scope: column', 'DesktopNativePluginSurface.ets', 'CHAT_BODY_SLOT_MOUNTS']
  }],
  ['conversation.chat.text-interaction', {
    mode: 'assistant-render',
    anchorTokens: ['client.js', 'CHAT_BODY_SLOT_ANCHORS', 'scope: column', '[data-text-interaction-surface]', 'DesktopNativePluginSurface.ets']
  }],
  ['conversation.chat.markdown.fence', {
    mode: 'assistant-render',
    anchorTokens: ['client.js', 'CHAT_BODY_SLOT_ANCHORS', 'scope: message', 'DesktopNativePluginSurface.ets', 'CHAT_BODY_SLOT_MOUNTS']
  }],
  ['conversation.composer.dock', {
    mode: 'composer-seats',
    anchorTokens: ['client.js', 'composerDockHeight', 'DesktopNativePluginSurface.ets', 'onComposerDockHeight', 'DesktopConversationPane.ets', 'takeComposerSeatRect']
  }]
]);

/**
 * 家族默认分类：只写**已有原生面且有证据**的家族。
 * 新核心带来的槽位若命中这里就按家族落，否则 `unclassified` 交给下一轮人工判断。
 * 第三列是原生模式，第四列是要写进契约的理由（为什么算原生 / 已知边界）。
 */
const FAMILIES = [
  [/^plugins\.item\.control$/, 'native', 'plugin-manager-slot', '复用插件管理器原版 ItemCard 与 ItemDetail，由实际注册键和可见控件共同决定投影，原生配置页仍保留。'],
  [/^directory\.browser$/, 'native', 'composer-seats',
    'dshm-directory-flow 在三个原版工作区入口按宿主能力转交目录工厂，原生空态由 composer-seats 承载。', 'conversation.hero.workspace.directoryFlow'],
  [/^directory\.browser\.native$/, 'native', 'composer-seats',
    '原版 NativeDirectoryFlow 获准使用 directoryPicker/pick 后调用同源系统选择器。原生侧核对用户操作、文档和工作区授权，创建工作区仍由原调用方完成。', 'directory.browser'],
  [/^directory\.browser\.dialog$/, 'native', 'hero-options',
    '启用执行主机且已选择目标时，ExecHostOption 在空态选项内按目标注入 listDirectory，关闭只取消该主机的请求。', 'conversation.hero.options'],
  [/^forge\.review\.detail$/, 'native', 'right-dock',
    'Forge 评审功能启用且获准读取时，ReviewTabBody 按地址和页签传入详情，forge-review 主面板的 ReviewPage 也使用同一工厂。', 'sidebar.right.pane.tab'],
  [/^conversation\.session\.panel\.activity\.icon$/, 'native', 'session-header',
    '收起面板时由 SessionPanelToggle 的会话活动岛按活动 id 渲染原版图标，保留 showOnIsland 与运行状态过滤', 'conversation.session.header.utilities'],
  [/^conversation\.session\.panel\.activity\.item\.(actions|content|details|status)$/, 'native', 'session-panel',
    'ChatAside 挂载 SessionPanel，按当前会话订阅 sessionPanelActivities，由 ActivityItemRow 按 activityId 分发原版行、展开内容及悬停卡片', 'conversation.chat.aside'],
  [/^deliverables\.file\.actions$/, 'native', 'assistant-actions',
    '交付面尾部（DeliverablesTail）注册在 turnTail 槽里，经轮次尾部同卡进入原生', 'conversation.chat.turnTail'],
  [/^deliverables\.review\.file\.actions$/, 'native', 'right-dock',
    '变更评审页签（ReviewTab）注册在 sidebar.right.pane.tab 里，随该页签在右坞里渲染', 'sidebar.right.pane.tab'],
  [/^forge\.change-request\.card\.actions$/, 'native', 'session-panel',
    'Forge 变更请求卡片是会话面板 change-requests 分区的 children，随该分区渲染', 'conversation.session.panel.section'],
  [/^forge\.(changes\.(toolbar|file\.menu)|diff\.(line\.annotation|comment\.actions))$/, 'native', 'right-dock',
    'Forge 变更页签挂在自己注册的 sidebar.right.pane.tab 下，随右坞页签渲染', 'sidebar.right.pane.tab'],
  [/^forge\.review\.conversation$/, 'native', 'forge-review',
    '评审页是 main 面板 key `forge-review`；载体只在 `forge.review.conversation` 有真实注册且 main 有该 key 时选中它，只露出原版评审页根'],
  [/^conversation\.chat\.aside$/, 'native', 'session-panel',
    '旁栏与会话面板是同一个原版 SessionPanel 的两个挂载点：原生按会话面板呈现，浮层位置不复刻'],
  [/^settings\.general\.(item|group)/, 'native', 'general-extensions',
    '通用设置里由插件追加的子项，原生设置面板按原版条目投影'],
  [/^settings\.section$/, 'native', 'settings',
    '插件面设置模式把原版分区块列成目录；原生设置侧栏仍是固定 15 项'],
  [/^settings\.section\.view$/, 'native', 'settings',
    '插件面设置模式用 renderFactorySlot 渲染原版分区正文'],
  [/^conversation\.input\.(right|overlay)$/, 'native', 'input-overlay',
    '输入浮层在同一份 input-overlay 页面里挂原版槽（右槽另把实测宽度回传原生）'],
  [/^(conversation\.composer(\.bar)?|conversation\.input\.(activity|attachments|model|model\.label|model\.options|model\.pane|permission|placeholder|plan)|conversation\.hero\.(agentPreset|brand\.mark|workspace|workspace\.directoryFlow))$/,
    'native', 'composer-seats',
    'composer / input / hero 族按精确会话在 stock [data-slot] 锚点定位并钉到原生控件几何；所有槽只有第三方真实贡献（根外部模块或根 stock + 子 data-slot/data-slot-item 外部内容）才露出，未注册逐槽回退原生'],
  [/^conversation\.composer\.dock$/, 'native', 'composer-seats',
    'dock 实际父级是 stock InputBar（conversation.composer.bar）的 .dock 行，但按独立 composer-seats 项投影（不写 via）：输入浮层 snapshot 上报 composerDockHeight 0..240vp（仅精确会话且存在可见第三方贡献时 >0，超高在上限内滚动），触发既有 composerSeatContribution 探测；宿主解析并回调 onComposerDockHeight，原生输入卡让位并 takeComposerSeatRect 精确命中，整卡或 bar 接管时不双绘'],
  [/^conversation\.hero\.frame$/, 'native', 'hero-frame',
    'HOC 包裹层由 hero-frame 独立隔离面承载：按精确会话（或唯一 hero 锚点）隐藏官方滚动正文、露出第三方包裹层装饰，官方正文保持原生'],
  [/^conversation\.input\.dock$/, 'native', 'composer-dock',
    '输入卡 dock 槽由原生输入区按原版控件投影'],
  [/^conversation\.session\.header\.utilities$/, 'native', 'session-header',
    '会话标题栏工具条按需打开原版 utilities 槽'],
  [/^conversation\.header(\.leading)?$/, 'native', 'conversation-header',
    '会话头整域回退面：第三方注册时原版整条头（标题 / 工具 / 角标）挂进原生同一位置，无注册时原生标题行兜底'],
  [/^conversation\.session\.header(\.(actions|corner|lineage|views\.actions))?$/, 'native', 'conversation-header',
    '会话标题行整段与它的动作 / 角标 / 血缘 / 视图更多段都由同一条原版标题行回退面承载'],
  [/^conversation\.(session|content)$/, 'native', 'conversation-body',
    '会话正文整域回退面：第三方注册时原版正文按原位挂进标题区与输入区之间，无注册时原生正文兜底'],
  [/^main\.conversation$/, 'native', 'conversation-body',
    '会话主面板整页由同一个正文回退面在原位正文区承载（不盖原生头与输入区）'],
  [/^conversation\.view$/, 'native', 'conversation-views',
    '会话视图切换器渲染原版 conversation.view 注册项'],
  [/^conversation\.session\.panel\.details$/, 'native', 'session-panel',
    '会话面板模式确认第三方分区真实注册后，放行 PanelDetails 的 HoverCard body portal（data-session-panel-details）', 'conversation.session.panel.section'],
  [/^conversation\.session\.panel\.fold$/, 'native', 'session-panel',
    '会话面板模式在第三方分区真实注册后，放行 PanelFold 的真实折叠行（data-session-panel-row=fold）', 'conversation.session.panel.section'],
  [/^conversation\.session\.panel\.(section|indicator|environment\.row)/, 'native', 'session-panel',
    '会话面板分区、指示器与环境行由会话面板模式承载'],
  [/^(sidebar\.right\.pane\.tab|rightbar|sidebar\.right\.tab\.(guide|menu\.item))/, 'native', 'right-dock',
    '右坞按 kind 选中原版页签；窄窗/宽窗读数与第三方页签样本见覆盖矩阵'],
  [/^sidebar\.right\.tab\.document/, 'native', 'file-viewer',
    '文件查看器模式渲染原版文档页签及其动作'],
  [/^sidebar\.right\.tab\.files\.actions$/, 'native', 'file-actions',
    '文件动作菜单由原生动作面按原版注册项投影'],
  [/^sidebar\.panellist\.actions$/, 'native', 'sidebar-more',
    '侧栏「更多」打开原版入口菜单，使用真实 sidebar.panellist.actions 槽'],
  // 侧栏槽位族（2026-12-14）：15 项仍为 webui-fallback 的侧栏槽位统一转原生槽位面。
  // 判据是宿主 client.js 的第三方真实注册检测 + 原版 renderSlot 渲染，ArkUI 侧按语义位置挂载。
  [/^sidebar$/, 'native', 'sidebar-slot',
    '整条侧栏容器槽：原生侧栏按 `sidebar` 槽的真实第三方注册渲染原版扩展，0 注册不占位'],
  [/^sidebar\.brand\.(mark|name)$/, 'native', 'sidebar-slot',
    '品牌行内的原版扩展槽：原生侧栏品牌行按真实注册渲染，未注册不遮挡品牌'],
  [/^sidebar\.(toggle\.badge|settings|session\.action)$/, 'native', 'sidebar-slot',
    '侧栏徽标 / 设置 / 会话动作的原版扩展槽：按真实注册投影到侧栏语义位置'],
  [/^sidebar\.panellist\.trailing$/, 'native', 'sidebar-slot',
    '面板清单尾部扩展：原生在面板清单尾部挂原版槽，未注册时 0 高度'],
  [/^sidebar\.panel\.(icon|trailing)$/, 'native', 'sidebar-slot',
    '面板行图标 / 尾部工厂由 SidebarRoot.tsx:87/94 的 PanelRow 在面板清单内 renderFactorySlot，父槽是 sidebar', 'sidebar'],
  [/^sidebar\.workspaces(\.directoryFlow|\.session\.row\.action)?$/, 'native', 'sidebar-slot',
    '工作区容器 / 目录流 / 行动作槽：原生在侧栏工作区段渲染原版注册内容'],
  [/^sidebar\.files\.(navigator|navigator\.toggle)$/, 'native', 'right-dock',
    '文件导航 / 开关工厂在 sidebar.right.pane.tab 页签正文原位渲染（FilesBody.tsx:72、PreviewFrame.tsx:29/34）', 'sidebar.right.pane.tab'],
  [/^sidebar\.files\.tree$/, 'native', 'right-dock',
    '文件树工厂在导航工厂内部原位渲染（FileNavigator.tsx:414/421），经 sidebar.files.navigator 落到右坞页签', 'sidebar.files.navigator'],
  [/^sidebar\.footer\.action$/, 'native', 'sidebar-footer',
    '侧栏页脚动作卡由 footer 模式投影成账号行上方的原生卡（宽高由原生回传），页面只露出该槽'],
  [/^sidebar\.workspaces\.session\.menu\.item$/, 'native', 'sidebar-more',
    '会话行菜单项由原生菜单按原版注册项压平'],
  [/^contextMenu\.content$/, 'native', 'native-menu',
    '上下文菜单按原版 resolve/select 压平成原生菜单项'],
  [/^plugins\.tab$/, 'native', 'plugin-manager-slot',
    '原生市场页内嵌 stock `discover` 页签正文；按 role=tab 的 id / aria-controls 精确选座，只露出对应 tabpanel'],
  [/^plugins\.item$/, 'native', 'plugin-manager-slot',
    '原生官方插件详情正文内嵌 stock page 区块；目标精确到 item:<id>，列表卡概要仍走原生'],
  [/^plugins\.row\.config$/, 'native', 'plugin-manager-slot',
    '原生组件配置页内嵌 stock row 详情 `[data-slot="plugins.row.config"]` 出口'],
  [/^plugins\.bundle\.config$/, 'native', 'plugin-config',
    '原生插件详情「原版配置」入口进入 stock 包详情的配置区块（既有插件面模式）'],
  [/^plugins\.detail\.(actions|badge|section)$/, 'native', 'plugin-manager-slot',
    '原生官方插件 / 包详情页头与正文后内嵌 stock 贡献节点，按核心 `[data-slot]` 出口精确切出，bundle 混排也不带 stock 控件'],
  [/^plugins\.add\.actions$/, 'native', 'plugin-manager-slot',
    '原生添加插件弹层内嵌 stock 添加菜单首个自有项之后的贡献项'],
  [/^plugins\.bundle\.activation$/, 'native', 'plugin-manager-slot',
    '原生插件列表页顶部内嵌 stock 启用引导的 `[data-slot]` 出口；目标钉到 bundle:<包名>，未注册或已关闭时 0 高不占位'],
  [/^contextMenu\.icon$/, 'native', 'shell-overlay',
    '原版菜单兜底回退 shell-overlay 时整段挂入原版菜单 portal，图标槽随菜单项渲染；native-menu 投影只保留 iconKey', 'shell.overlay'],
  [/^shell\.overlay$/, 'native', 'shell-overlay',
    '整壳浮层用原版 contextMenus.open 上屏，正文 CSS 收起'],
  [/^sidebar\.session\.row\./, 'native', 'sidebar-session-row',
    '会话行内三槽按行内投影卡承接（悬停/焦点/行菜单）'],
  [/^conversation\.chat\.assistant-actions$/, 'native', 'assistant-actions',
    '消息操作条按原版注册项投影为原生按钮'],
  [/^conversation\.chat\.turnTail$/, 'native', 'assistant-actions',
    '轮次尾部扩展与消息动作同卡：原版 TurnTailNodeView 的根本来就装这两段，只投影动作会丢 turnTail'],
  [/^sidebar\.chat\.conversation$/, 'native', 'right-dock',
    '子智能体的侧栏会话页签挂在 sidebar.right.pane.tab 下，随该页签在右坞里渲染', 'sidebar.right.pane.tab'],
  [/^conversation\.approval\.card$/, 'native', 'approval-card',
    '审批卡工厂由 approval-card 载体承载：仅当 detail 子槽有第三方真实注册时，按同一请求把原版卡嵌进原生审批位；未注册保留原生自绘卡'],
  [/^conversation\.approval\.detail$/, 'native', 'approval-card',
    '审批详情随原版审批卡一起承载；请求键 / callId / 会话三重绑定，过期整卡不可点击', 'conversation.approval.card'],
  [/^conversation\.plan-review\.actions$/, 'native', 'plan-review-actions',
    '计划评审动作条由 plan-review-actions 载体承接：只露出真实注册的原版 renderSlot 输出，未注册保留原生动作'],
  [/^conversation\.chat\.node$/, 'native', 'assistant-render',
    '正文节点渲染扩展按节点投影；逐槽未单独核验'],
  [/^conversation\.chat\.selection-actions$/, 'native', 'conversation-body',
    '由原版 quote 在目标会话的真实消息列内挂载选区动作，保留 readText、clearSelection 和 dismiss。'],
  [/^conversation\.chat\.(flow|text-interaction)$/, 'native', 'assistant-render',
    'assistant-render 承载 ChatView 列级槽：flow 是 conversation.chat.node 的父容器，text-interaction 与 flow 同列同级（均在 conversation.view#chat 列容器内，apply.ts:243-268）；宿主只按第三方真实注册以 column scope 在已验证消息根的 [data-chat-flow] 列祖先打标，空注册不遮挡，不写 via'],
  [/^conversation\.chat\.markdown\.fence$/, 'native', 'assistant-render',
    '代码围栏声明父槽为 conversation.view 的 hoc（apply.ts:265），但 ChatView 的 renderCode 经 MarkdownDelegateProvider 在 assistant-step 的 AssistantMarkdown / MarkdownFenceSeat 内执行，运行时位于 conversation.chat.node 子树；宿主按第三方真实注册以 message scope 在已验证消息根内打标，官方 math/diff 不计入第三方信号，不写 via'],
  [/^conversation\.(chat\.reasoning\.content|images\.content)$/, 'native', 'assistant-render',
    'Factory 槽由 assistant-render 原版整段渲染覆盖；宿主按 factory 定义来源剔除官方默认实现，只认第三方定义并在唯一原版锚点打标', 'conversation.chat.node'],
  [/^conversation\.chat\.(reasoning\.body|message\.images)$/, 'native', 'assistant-render',
    'assistant-step 注册树声明的正文子槽，随 conversation.chat.node 整段渲染', 'conversation.chat.node'],
  [/^conversation\.chat\.commandview$/, 'native', 'node-lane',
    '命令节点族在会话正文原位承载：command-view 只是宿主座位 kind，ArkUI 侧真实挂载模式是 node-lane（DesktopConversationPane 的透明正文宿主回送 rects），未注册 / 无矩形不遮挡'],
  [/^tool\.call\.toolview$/, 'native', 'node-lane',
    '工具调用节点族与命令族共用同一条 node-lane 挂载（tool-node 是座位 kind），按 data-chat-flow-kind=tool-call 选座并回送矩形，未注册 / 无矩形不遮挡'],
  [/^tool\.call\.images$/, 'native', 'node-lane',
    '工具调用图片子槽随同模式父槽 tool.call.toolview 在 node-lane 原位承载（tool.call.images 注册计入工具卡 seat）', 'tool.call.toolview'],
  [/^tool\.view\.cordis$/, 'native', 'node-lane',
    'cordis 工具结果视图由 CordisRunRow.tsx:121 在工具卡行内渲染，属工具卡 seat 子树，随 tool.call.toolview 在 node-lane 原位承载；main-panel 定向与源码不符', 'tool.call.toolview'],
  [/^conversation\.trajectory\.images$/, 'native', 'trajectory-node',
    'trajectory 视图族：会话面板挂透明宿主（插件优先）+ 原生 DesktopTrajectoryPane 兜底，宿主切到原版轨迹视图并对轨迹行做可重入 seat 标记'],
  [/^conversation\.chat\.user-actions$/, 'native', 'user-actions',
    '原版用户操作行中复制按钮后的独立扩展槽。'],
  [/^conversation\.chat\.user\.before$/, 'native', 'node-lane',
    '真实用户消息上方的前置链由共享 node-lane 原位渲染，按会话、权威消息标识、轮次、序号和可见布局核对。无获选内容时不占位。'],
  [/^conversation\.chat\.user\.images$/, 'native', 'user-images',
    '用户消息图片槽在 user-images 模式只把真实图片附件交给原版 renderSlot；宿主按本槽第三方注册决定是否点亮，未注册不遮挡原生气泡'],
  [/^conversation\.chat\.user\.content$/, 'native', 'user-content',
    '用户消息内容栈在 user-content 模式调原版 renderFactorySlot 整段渲染；宿主按本槽第三方注册决定是否点亮'],
  [/^conversation\.user\.text\.node$/, 'native', 'user-text-node',
    '用户文本节点槽由原版 conversation.user.text 工厂内的真实分派渲染，user-text-node 模式按本槽第三方注册决定是否点亮'],
  [/^conversation\.user\.text$/, 'native', 'user-text',
    '用户文本工厂槽在 user-text 模式由原版 renderFactorySlot 渲染，保留原版解析与节点分派'],
  [/^conversation\.hero\.options$/, 'native', 'hero-options',
    '空态选项由原生空态面板渲染原版 hero.options'],
  [/^(main|sidebar\.panellist)$/, 'native', 'main-panel',
    '主区面板按 ctx.slots.entries(main) 与 sidebar.panellist 的同名 id/key 选中'],
  /*
   * 整壳槽位原生面（2026-12-14 转正）：这些槽此前共用"整壳布局/品牌位"回退理由，
   * 但原版 AppFrame / QuotaNoticeHost / WorkspacePicker / Toast 都给了稳定落点，
   * 原生侧也各起了独立模式并挂到对应位置——台账不得再写 webui-fallback。
   * 判据是"台账里有第三方真实注册 + 原版槽位上屏"双成立，未注册时宿主保持透明。
   */
  [/^shell\.leading$/, 'native', 'shell-leading',
    '整壳 leading 座按原版 [data-shell-leading] 落点投影，未注册不遮挡'],
  [/^devtools\.bottom\.tab$/, 'native', 'shell-slots',
    '同窗探针复用官方已连接的 Inspector 启动器和原版面板，用户手动选择第三方页签。'],
  [/^shell\.bottom$/, 'native', 'shell-bottom',
    '整壳底栏按原版 [data-shell-bottom] 落点投影，未注册不遮挡'],
  [/^shell\.quota-notice$/, 'native', 'shell-quota-notice',
    '原版额度提示链按 [data-shell-overlay] 里的 toast/status 锚点投影，未注册不遮挡'],
  [/^root$/, 'native', 'root-slot',
    '渲染树根槽按原版 #root 落点投影；只在第三方遮蔽 AppFrame 时露出'],
  [/^workspace\.picker\.directoryFlow$/, 'native', 'workspace-picker-directory-flow',
    '工作区选择器目录流洞按原版 dialog/listbox 锚点投影，未注册不遮挡'],
  [/^workspace\.toast$/, 'native', 'workspace-toast',
    '工作区 keyed toast 按原版 role=alert toast 锚点投影，未注册不遮挡'],
  [/^contextMenu\.button$/, 'native', 'context-menu-button',
    '工厂菜单按钮按原版 [data-context-menu-trigger] 落点投影，未注册不遮挡'],
  [/^workspace\.picker$/, 'native', 'workspace-picker',
    '工作区选择器工厂按原版 listbox/menu 锚点投影，未注册不遮挡'],
  [/^workspace\.toast\.content$/, 'native', 'workspace-toast-content',
    '工作区 toast 内容工厂按原版 toast 锚点投影，未注册不遮挡']
];

/**
 * 工厂父域表（2026-12-14 侧栏五工厂校准）：每条写明"原版里是谁 renderFactorySlot"，
 * 以及承载它的父槽属于哪个域（mode）。台账要同时满足 mode 与 via——只写 via 会借到别的域，
 * 只写 mode 又证明不了"跟哪个父槽一起渲染"。evidence 指到真实调用点，改分类必须能对回源码。
 */
const FACTORY_PARENT = new Map([
  ['directory.browser', { mode: 'composer-seats', via: 'conversation.hero.workspace.directoryFlow',
    evidence: 'dshm-directory-flow 在三个原版工作区入口按宿主能力转交目录工厂，原生空态由 composer-seats 承载。' }],
  ['directory.browser.native', { mode: 'composer-seats', via: 'directory.browser',
    evidence: '原版 NativeDirectoryFlow 获准使用 directoryPicker/pick 后调用同源系统选择器。原生侧核对用户操作、文档和工作区授权，创建工作区仍由原调用方完成。' }],
  ['directory.browser.dialog', { mode: 'hero-options', via: 'conversation.hero.options',
    evidence: '启用执行主机且已选择目标时，ExecHostOption 在空态选项内按目标注入 listDirectory，关闭只取消该主机的请求。' }],
  ['forge.review.detail', { mode: 'right-dock', via: 'sidebar.right.pane.tab',
    evidence: 'Forge 评审功能启用且获准读取时，ReviewTabBody 按地址和页签传入详情，forge-review 主面板的 ReviewPage 也使用同一工厂。' }],
  ['sidebar.files.navigator', { mode: 'right-dock', via: 'sidebar.right.pane.tab',
    evidence: 'FilesBody.tsx:72 / PreviewFrame.tsx:29 在 sidebar.right.pane.tab 正文里 renderFactorySlot' }],
  ['sidebar.files.navigator.toggle', { mode: 'right-dock', via: 'sidebar.right.pane.tab',
    evidence: 'PreviewFrame.tsx:34 的 NavigatorToggleSeat 挂在页签头，FilesBody 整页态不画开关' }],
  ['sidebar.files.tree', { mode: 'right-dock', via: 'sidebar.files.navigator',
    evidence: 'FileNavigator.tsx:414/421 在导航工厂内部 renderFactorySlot' }],
  ['sidebar.panel.icon', { mode: 'sidebar-slot', via: 'sidebar',
    evidence: 'SidebarRoot.tsx:87 的 PanelRow 在面板清单 nav 内 renderFactorySlot' }],
  ['sidebar.panel.trailing', { mode: 'sidebar-slot', via: 'sidebar',
    evidence: 'SidebarRoot.tsx:94 的 PanelRow 行尾 renderFactorySlot' }]
]);

/**
 * 沿 via 往上游解析父域：工厂可以挂工厂，但链路不许成环，且必须最终落到一个真实槽位
 * （父域由槽租下，不能停在工厂）。返回 { terminal } 或 { reason }。
 */
function resolveParentDomain(row, nativeIndex, slotIds, mode) {
  const seen = new Set([row.id]);
  let cursor = row.via;
  for (let hop = 0; hop < 8; hop++) {
    if (typeof cursor !== 'string' || cursor.length === 0) { return { reason: 'via 链是空的' }; }
    if (seen.has(cursor)) { return { reason: `via 链在 ${cursor} 上成环` }; }
    seen.add(cursor);
    const parent = nativeIndex.get(cursor);
    if (parent === undefined) { return { reason: `via 链在 ${cursor} 处断开（不在契约里）` }; }
    if (parent.surface !== 'native') { return { reason: `via 链经 ${cursor} 时该父槽还没转正` }; }
    if (parent.mode !== mode) { return { reason: `via 链经 ${cursor} 时跨域（${String(parent.mode)} ≠ ${mode}）` }; }
    if (slotIds.has(cursor)) { return { terminal: cursor }; }
    cursor = parent.via;
  }
  return { reason: 'via 链 8 跳还没落到任何真实槽位' };
}

const FALLBACK_NOTE = '原生工作台没有对应区域；切到原版 WebUI 壳（同一 Host）即原样渲染';

/**
 * 回退项的**逐条理由**：命中就先于通用文案使用。
 * 每条都要说清"为什么原生这边确实没有原样承载面"，避免 100 多条回退共用一句空话。
 */
const FALLBACK_NOTES = [
  [/^directory\.browser\.web$/, '原生工作台优先使用系统选择器，端侧未启用 browse 广告。仅由明确声明 browse 的原版 WebUI 调用此工厂。'],
  [/^(plugins\.)/,
    '属于 main 面板里的原版插件页面；这些 key 在宿主保留集里，原生用自己的页面，只能经原版 WebUI 查看'],
  [/^settings\./,
    '原生设置面板是 ArkUI 自绘（固定 15 分区），原版设置页的 chrome 与分区正文不原样承载'],
  [/^(conversation\.user\.text\.node|conversation\.chat\.user\.images|conversation\.chat\.user\.content|conversation\.user\.text)$/,
    '用户节点被 USER_BEFORE_HOOK 整段替换：hook 只投影 before 链，user-node seat 子节点未保留；待 hook 扩展投影 seat children'],
  [/^conversation\.chat\.(flow|markdown\.fence|text-interaction)$/,
    'assistant-render 按 column / message scope 锚定原版列级祖先、列级兄弟或消息内围栏渲染点；这些槽不是独立 seat，回退壳不另挂'],
  [/^conversation\.input\.(attachments|left|model|model\.label|model\.options|model\.pane|permission|plan|placeholder|activity)$/,
    '原生输入区是 RichEditor 自绘（含模型选择、附件、权限与计划控件），原版这些输入子槽不在原生链上'],
  [/^(shell\.quota-notice|workspace\.toast)$/,
    '原生有自己的额度提示与 toast 呈现，原版 overlay toast 不原样复用'],
  [/^(shell\.(leading|bottom)|sidebar|sidebar\.brand\.(mark|name)|conversation\.header|conversation\.header\.leading|conversation\.session)$/,
    '属于整壳布局/品牌位，原生壳是 ArkUI 自绘，原版这些位置不原样承载']
];

/** 从宿主插件面与 ArkUI 侧各取一遍模式常量，返回交集。 */
export function readModes() {
  const host = readFileSync(HOST_CLIENT, 'utf8');
  const surface = readFileSync(SURFACE, 'utf8');
  const hostModes = new Set();
  for (const hit of host.matchAll(/const MODE_[A-Z0-9_]+\s*=\s*'([^']+)'/g)) { hostModes.add(hit[1]); }
  const surfaceModes = new Set();
  for (const hit of surface.matchAll(/export const DESKTOP_NATIVE_PLUGIN_MODE_[A-Z0-9_]+:\s*string\s*=\s*'([^']+)'/g)) {
    surfaceModes.add(hit[1]);
  }
  return { hostModes, surfaceModes };
}

function classify(id) {
  for (const [pattern, surface, mode, note, via] of FAMILIES) {
    if (pattern.test(id)) {
      const out = { surface, mode, note };
      if (via !== undefined) { out.via = via; }
      return out;
    }
  }
  for (const [pattern, note] of FALLBACK_NOTES) {
    if (pattern.test(id)) { return { surface: 'webui-fallback', note }; }
  }
  return { surface: 'webui-fallback', note: FALLBACK_NOTE };
}

/** 纯校验：契约自洽 + 与核心扫描结果对账。返回错误串数组。 */
export function validateContract(contract, coreScan, modes) {
  const errors = [];
  if (contract === null || typeof contract !== 'object') { return ['契约不是对象']; }
  if (contract.schema !== 1) { errors.push(`schema 必须是 1，实际 ${String(contract.schema)}`); }
  const groups = [
    ['slots', contract.slots],
    ['factories', contract.factories]
  ];
  // 父槽索引：`via` 声明"我由哪个已转正的槽承载"，父子必须同模式且父已 native。
  const nativeIndex = new Map();
  for (const [, rows] of groups) {
    for (const row of Array.isArray(rows) ? rows : []) {
      if (typeof row?.id === 'string') { nativeIndex.set(row.id, row); }
    }
  }
  for (const [name, rows] of groups) {
    if (!Array.isArray(rows)) { errors.push(`${name} 不是数组`); continue; }
    const seen = new Set();
    for (const row of rows) {
      const id = typeof row?.id === 'string' ? row.id : '';
      if (id.length === 0) { errors.push(`${name} 里有条目缺 id`); continue; }
      if (seen.has(id)) { errors.push(`${name} 里 ${id} 重复`); }
      seen.add(id);
      if (!SURFACES.includes(row.surface)) {
        errors.push(`${name} ${id} 的 surface 非法：${String(row.surface)}`);
        continue;
      }
      if (row.surface === 'unclassified') {
        errors.push(`${name} ${id} 还没分类（unclassified）`);
        continue;
      }
      if (row.surface === 'native') {
        if (id.startsWith('conversation.session.panel.activity.')) {
          const owner = classify(id);
          if (row.mode !== owner.mode || row.via !== owner.via || row.kind !== 'keyed' ||
              row.scope !== 'session' || row.owner !== 'dsh-client-ui-session-panel') {
            errors.push(id + ' 必须由对应的会话头或会话面板原版组件按活动 id 分发');
          }
        }
        const mode = typeof row.mode === 'string' ? row.mode : '';
        if (mode.length === 0) { errors.push(`${name} ${id} 标了 native 却没写 mode`); }
        else if (!modes.hostModes.has(mode)) { errors.push(`${name} ${id} 的 mode ${mode} 不在宿主插件面模式里`); }
        else if (!modes.surfaceModes.has(mode)) { errors.push(`${name} ${id} 的 mode ${mode} 不在 ArkUI 插件面模式里`); }
        if (id === 'devtools.bottom.tab' && (mode !== 'shell-slots' || row.kind !== 'list' ||
          row.scope !== 'root' || row.owner !== 'dsh-experimental-inspector' || row.via !== undefined ||
          !row.anchor?.includes('inspectorShell') || !row.anchor?.includes('consumeInspector'))) {
          errors.push('devtools.bottom.tab 只能由已授权同页的原版 Inspector 在 shell-slots 中分发');
        }
        if (NODE_FAMILY_MODES.has(mode)) {
          const anchor = typeof row.anchor === 'string' ? row.anchor.trim() : '';
          if (anchor.length < 8) {
            errors.push(`${name} ${id} 的 mode ${mode} 属于节点族，缺宿主锚点 anchor（mode + host anchor 双登记）`);
          } else if (!anchor.includes('client.js') || !anchor.includes('DesktopNativePluginSurface.ets')) {
            errors.push(`${name} ${id} 的 anchor 必须同时引用宿主 client.js 与 ArkUI 挂载点文件（双登记）`);
          }
        }
        if (NODE_LANE_SLOTS.has(id)) {
          if (mode !== NODE_LANE_MODE) {
            errors.push(`${name} ${id} 的挂载模式必须是 ${NODE_LANE_MODE}，实际 ` +
              `${mode.length === 0 ? '（空）' : mode}（command-view / tool-node 是座位 kind，main-panel 不是工具卡内的落点）`);
          }
          const laneAnchor = typeof row.anchor === 'string' ? row.anchor : '';
          if (!laneAnchor.includes(NODE_LANE_MODE)) {
            errors.push(`${name} ${id} 的 anchor 必须写明 node-lane 挂载（模式名不能只写在契约里）`);
          }
          if (!laneAnchor.includes('DesktopConversationPane.ets')) {
            errors.push(`${name} ${id} 的 anchor 必须写明 node-lane 挂载点 DesktopConversationPane.ets（宿主 rects 唯一来源）`);
          }
          const laneParent = NODE_LANE_PARENT.get(id);
          if (laneParent !== undefined && row.via !== laneParent) {
            errors.push(`${name} ${id} 的 via 必须是同模式父槽 ${laneParent}，实际 ${String(row.via)}`);
          }
        }
        const pinned = NO_VIA_RENDER_SLOTS.get(id);
        if (pinned !== undefined) {
          if (mode !== pinned.mode) {
            errors.push(`${name} ${id} 的承载模式必须是 ${pinned.mode}，实际 ${mode.length === 0 ? '（空）' : mode}`);
          }
          if (row.via !== undefined) {
            errors.push(`${name} ${id} 的渲染结构不支持 via（实际写了 ${String(row.via)}）：必须保持独立，禁止借父槽白拿 native`);
          }
          const pinnedAnchor = typeof row.anchor === 'string' ? row.anchor : '';
          for (const token of pinned.anchorTokens) {
            if (!pinnedAnchor.includes(token)) {
              errors.push(`${name} ${id} 的 anchor 缺少真实渲染点证据「${token}」（列祖先 / 列级兄弟 / 消息内渲染点 / 独立 dock 链路必须写清）`);
            }
          }
        }
        if (row.via !== undefined) {
          const via = typeof row.via === 'string' ? row.via : '';
          const owner = nativeIndex.get(via);
          if (via.length === 0) { errors.push(`${name} ${id} 的 via 是空的`); }
          else if (via === id) { errors.push(`${name} ${id} 的 via 指向自己`); }
          else if (owner === undefined) {
            errors.push(`${name} ${id} 的 via ${via} 不在契约里（父槽必须先登记）`);
          } else if (owner.surface !== 'native') {
            errors.push(`${name} ${id} 的 via ${via} 还不是 native（父槽没转正就不能拿它当承载）`);
          } else if (owner.mode !== mode) {
            errors.push(`${name} ${id} 的 mode ${mode} 与 via ${via} 的 ${String(owner.mode)} 不一致`);
          }
        }
      } else if (typeof row.note !== 'string' || row.note.trim().length < 6) {
        errors.push(`${name} ${id} 标了 ${row.surface} 却没写清楚理由（note）`);
      }
      /*
       * 台账漂移闸：家族表（FAMILIES）判"已有原生承载面"的槽，台账不许再写 webui-fallback。
       * 2026-12-14 发现 `sidebar.footer.action` 就是这种形态：footer 模式两侧都实现、真机样本也在，
       * 台账却还写着"整壳布局不承载"。只靠人工复核会反复漂，这里让"表与台账不一致"直接判红。
       */
      if (row.surface === 'webui-fallback') {
        const verdict = classify(id);
        if (verdict.surface === 'native') {
          errors.push(`${name} ${id} 家族表判为原生（mode ${String(verdict.mode)}），台账却写 webui-fallback`);
        }
      }
    }
  }
  /*
   * 父域闸：工厂的 via 不能只是"随手指一个同模式的行"。沿 via 往上游走必须一路同域、
   * 不成环，并最终落到一个真实槽位——父域只有槽能租下，停在工厂或成环都是假 via。
   */
  const slotIds = new Set((contract.slots ?? []).map((row) => row?.id).filter((id) => typeof id === 'string'));
  const factoryIndex = new Map((contract.factories ?? []).map((row) => [row?.id, row]));
  const browser = factoryIndex.get('directory.browser.web');
  if (browser?.surface !== 'webui-fallback' || browser.mode !== undefined || browser.via !== undefined) {
    errors.push('directory.browser.web 只对声明 browse 的 WebUI 开放，端侧不可借用 native 的权限或挂载点');
  }
  for (const row of Array.isArray(contract.factories) ? contract.factories : []) {
    if (row?.surface !== 'native' || row.via === undefined) { continue; }
    const verdict = resolveParentDomain(row, nativeIndex, slotIds, row.mode);
    if (verdict.terminal === undefined) {
      errors.push(`工厂 ${row.id} 的父域不成立：${verdict.reason}`);
    }
  }
  // 已核对的工厂：父槽与父域按原版调用点逐条锁死（mode + via 双项，且不许靠删条目躲闸）。
  for (const [id, expected] of FACTORY_PARENT) {
    const row = factoryIndex.get(id);
    if (row === undefined) { errors.push(`父域表里的工厂 ${id} 不在契约里（不能删条目绕开）`); continue; }
    if (row.surface !== 'native') {
      errors.push(`工厂 ${id} 必须按父域 ${expected.mode} 原生承载，实际 ${String(row.surface)}`);
      continue;
    }
    if (row.mode !== expected.mode) {
      errors.push(`工厂 ${id} 的父域必须是 ${expected.mode}（${expected.evidence}），实际 ${String(row.mode)}`);
    }
    if (row.via !== expected.via) {
      errors.push(`工厂 ${id} 的父槽必须是 ${expected.via}（${expected.evidence}），实际 ${String(row.via)}`);
    }
  }
  if (coreScan !== null && coreScan !== undefined) {
    for (const [name, rows, scanned] of [
      ['slots', contract.slots, coreScan.slots],
      ['factories', contract.factories, coreScan.factories]
    ]) {
      const have = new Set((rows ?? []).map((row) => row?.id));
      const core = new Set((scanned ?? []).map((row) => row.id));
      if (name === 'slots') {
        const declared = new Map(scanned.map(row => [row.id, row]));
        for (const row of rows ?? []) {
          const scope = declared.get(row?.id)?.scope;
          if (scope && scope !== row.scope) errors.push(row.id + ' scope 与核心声明不符，期望 ' + scope);
        }
      }
      for (const id of core) { if (!have.has(id)) { errors.push(`核心有 ${name} ${id}，契约里没有（跑 --write）`); } }
      for (const id of have) { if (!core.has(id)) { errors.push(`契约有 ${name} ${id}，当前核心里没有（跑 --write）`); } }
    }
  }
  return errors;
}

/** 以核心扫描为准重建契约，保留已有人工分类。 */
function rebuild(contract, coreScan) {
  const keep = new Map();
  for (const row of [...(contract.slots ?? []), ...(contract.factories ?? [])]) {
    if (typeof row?.id === 'string') { keep.set(row.id, row); }
  }
  const merge = (rows) => rows.map((row) => {
    const previous = keep.get(row.id);
    if (previous !== undefined && SURFACES.includes(previous.surface) && previous.surface !== 'unclassified') {
      const out = { id: row.id, kind: row.kind ?? '', scope: row.scope ?? '', owner: row.owner ?? '',
        surface: previous.surface };
      if (previous.mode !== undefined) { out.mode = previous.mode; }
      if (previous.via !== undefined) { out.via = previous.via; }
      if (previous.anchor !== undefined) { out.anchor = previous.anchor; }
      if (previous.note !== undefined) { out.note = previous.note; }
      return out;
    }
    const guess = classify(row.id);
    const out = { id: row.id, kind: row.kind ?? '', scope: row.scope ?? '', owner: row.owner ?? '',
      surface: guess.surface };
    if (guess.mode !== undefined) { out.mode = guess.mode; }
    if (guess.via !== undefined) { out.via = guess.via; }
    if (guess.note !== undefined) { out.note = guess.note; }
    return out;
  });
  const slots = merge(coreScan.slots);
  const factories = (coreScan.factories ?? []).map((row) => {
    const previous = keep.get(row.id);
    const base = { id: row.id, owner: row.owner ?? '' };
    if (previous !== undefined && SURFACES.includes(previous.surface) && previous.surface !== 'unclassified') {
      const out = { ...base, surface: previous.surface };
      if (previous.mode !== undefined) { out.mode = previous.mode; }
      if (previous.via !== undefined) { out.via = previous.via; }
      if (previous.anchor !== undefined) { out.anchor = previous.anchor; }
      if (previous.note !== undefined) { out.note = previous.note; }
      return out;
    }
    const guess = classify(row.id);
    const out = { ...base, surface: guess.surface };
    if (guess.mode !== undefined) { out.mode = guess.mode; }
    if (guess.via !== undefined) { out.via = guess.via; }
    if (guess.note !== undefined) { out.note = guess.note; }
    return out;
  });
  return {
    schema: 1,
    core: coreVersionOf(coreScan.root),
    generatedBy: 'tools/lib/webui-slot-surface.mjs',
    surfaces: {
      native: '由既有插件面模式在 ArkUI 原生区域里承载；mode 必须同时存在于宿主插件面与 ArkUI 侧',
      'webui-fallback': '原生没有对应区域，插件 UI 在切出的原版 WebUI 壳里原样渲染',
      'host-only': '没有可见 UI，只有 Host 行为；note 写清由谁承接',
      unclassified: '尚未分类；门禁判红，必须人工定性后才能通过',
      via: '可选：声明该槽由哪个已转正的父槽一起渲染；父槽必须也是 native 且 mode 相同'
    },
    slots,
    factories
  };
}

function loadCore() {
  const trees = findCoreTrees(ROOT);
  if (trees.length === 0) { return null; }
  return scanCoreTree(trees[trees.length - 1]);
}

function summarize(contract) {
  const tally = new Map();
  for (const row of [...(contract.slots ?? []), ...(contract.factories ?? [])]) {
    const key = row.surface === 'native' ? `native:${row.mode}` : String(row.surface);
    tally.set(key, (tally.get(key) ?? 0) + 1);
  }
  return [...tally.entries()].sort((left, right) => right[1] - left[1])
    .map(([key, count]) => `${key}=${count}`).join(' ');
}

function main() {
  const args = process.argv.slice(2);
  if (!existsSync(CONTRACT)) { console.error(`❌ 缺少契约文件：${CONTRACT}`); process.exit(3); }
  for (const file of [HOST_CLIENT, SURFACE]) {
    if (!existsSync(file)) { console.error(`❌ 缺少前置文件：${file}`); process.exit(3); }
  }
  const modes = readModes();
  const text = readFileSync(CONTRACT, 'utf8');
  let contract;
  try {
    contract = JSON.parse(text);
  } catch (error) {
    console.error(`❌ 契约不是合法 JSON：${error.message}`);
    process.exit(1);
  }
  const core = loadCore();
  let settingsSlotSource = '';
  try { settingsSlotSource = readFileSync(SETTINGS_SLOT, 'utf8'); } catch (error) { settingsSlotSource = ''; }

  if (args.includes('--write')) {
    if (core === null) { console.error('❌ 没有核心树可扫（dist/core/work 下缺解包核心）'); process.exit(3); }
    const next = rebuild(contract, core);
    contract = next;
    writeFileSync(CONTRACT, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
    console.log(`写入 ${CONTRACT}：全 ${next.slots.length} 槽 / ${next.factories.length} 工厂（核心 ${next.core}）`);
    console.log(`分类：${summarize(next)}`);
  }

  if (args.includes('--self-test')) {
    // 没有解包核心树时用契约自身当扫描结果：这样"少一条 / 多一条"两类变异体在 CI 里也真的会被判红，
    // 而不是因为对账被跳过就静默通过。
    const base = core ?? {
      root: 'synthetic',
      slots: contract.slots.map((row) => ({ id: row.id, kind: row.kind ?? '', scope: row.scope ?? '', owner: row.owner ?? '' })),
      factories: contract.factories.map((row) => ({ id: row.id, owner: row.owner ?? '' }))
    };
    const failures = [];
    const expectFail = (name, mutated, scan = base) => {
      const errors = validateContract(mutated, scan, modes);
      if (errors.length === 0) { failures.push(name); console.log(`  FAIL  变异体未被判红：${name}`); }
      else { console.log(`  ok    判红：${name} → ${errors[0]}`); }
    };
    const clone = () => JSON.parse(JSON.stringify(contract));
    const firstNative = contract.slots.find((row) => row.surface === 'native');

    /*
     * 全量转 native 后契约里已经没有 webui-fallback 行，自检不能再靠"捞一条现成的回退项"
     * 当靶子（find 拿到 undefined 会直接崩或漏测）。这里就地合成回退变异体：追加一条家族表
     * 不认的合成槽并同步补进扫描结果，让对账不误报，只留下被测的那一条错误。
     */
    const withSyntheticFallback = (mutate) => {
      const mutated = clone();
      const row = {
        id: 'synthetic.fallback.slot', kind: 'list', scope: '', owner: 'synthetic',
        surface: 'webui-fallback', note: FALLBACK_NOTE
      };
      mutated.slots.push(row);
      if (mutate !== undefined) { mutate(mutated, row); }
      const scan = {
        root: base.root,
        slots: [...(base.slots ?? []), { id: row.id, kind: row.kind, scope: row.scope, owner: row.owner }],
        factories: base.factories ?? []
      };
      return { mutated, scan };
    };

    const brokenMode = clone();
    brokenMode.slots.find((row) => row.id === firstNative.id).mode = 'no-such-mode';
    expectFail('native 指向不存在的模式', brokenMode);

    const dropped = clone();
    dropped.slots = dropped.slots.filter((row) => row.id !== firstNative.id);
    expectFail('契约少了一个核心槽位', dropped);

    const noNote = withSyntheticFallback((mutated, row) => { delete row.note; });
    expectFail('回退项没有写明理由', noNote.mutated, noNote.scan);

    const unclassified = clone();
    unclassified.slots[0].surface = 'unclassified';
    expectFail('槽位没分类', unclassified);

    // `via`（经父槽承载）必须指向已转正、同模式的父槽；两条都要能判红。
    const viaFallback = withSyntheticFallback((mutated, row) => {
      mutated.slots.find((entry) => entry.surface === 'native').via = row.id;
    });
    expectFail('via 指向还没转正的父槽', viaFallback.mutated, viaFallback.scan);

    const viaMissing = clone();
    viaMissing.slots.find((row) => row.surface === 'native').via = 'synthetic.no.such.slot';
    expectFail('via 指向不存在的父槽', viaMissing);

    // via 父槽虽然已转正，但两边 mode 必须一致；跨模式借父槽也要判红。
    const viaMismatch = clone();
    const mismatchRow = viaMismatch.slots.find((row) => row.id === 'shell.overlay');
    mismatchRow.via = 'contextMenu.content';
    expectFail('via 父槽模式不一致', viaMismatch);

    // 台账漂移：家族表已判原生的槽退回 webui-fallback，必须判红（2026-12-14 footer 的真实形态）。
    const footerDrift = clone();
    const footerRow = footerDrift.slots.find((row) => row.id === 'sidebar.footer.action');
    footerRow.surface = 'webui-fallback';
    delete footerRow.mode;
    footerRow.note = '属于整壳布局/品牌位，原生壳是 ArkUI 自绘，原版这些位置不原样承载';
    expectFail('家族表判原生的槽在台账里退回 webui-fallback', footerDrift);

    // 侧栏槽位族（本轮）：15 项覆盖槽与工厂，任一条退回 fallback 都必须判红。
    // 槽位与工厂各取一条做代表性变异，防止"只改了 slots、漏了 factories"。
    const sidebarSlotDrift = (slotId) => {
      const mutated = clone();
      const row = mutated.slots.find((entry) => entry.id === slotId);
      row.surface = 'webui-fallback';
      delete row.mode;
      delete row.via;
      row.note = '属于整壳布局/品牌位，原生壳是 ArkUI 自绘，原版这些位置不原样承载';
      return mutated;
    };
    expectFail('家族表判原生的 sidebar 根槽退回 webui-fallback', sidebarSlotDrift('sidebar'));
    expectFail('家族表判原生的 sidebar.brand.mark 退回 webui-fallback',
      sidebarSlotDrift('sidebar.brand.mark'));
    expectFail('家族表判原生的 sidebar.workspaces 退回 webui-fallback',
      sidebarSlotDrift('sidebar.workspaces'));
    expectFail('家族表判原生的 sidebar.files.tree 工厂退回 webui-fallback', (() => {
      const mutated = clone();
      const row = mutated.factories.find((entry) => entry.id === 'sidebar.files.tree');
      row.surface = 'webui-fallback';
      delete row.mode;
      row.note = '属于整壳布局/品牌位，原生壳是 ArkUI 自绘，原版这些位置不原样承载';
      return mutated;
    })());
    /*
     * 父域变异（2026-12-14 侧栏五工厂校准）：文件导航三工厂按原版落在右坞页签，面板行两工厂落在
     * 整条 sidebar 槽。mode / via / 链路三类都必须判红——只改分类不核对父槽，等于给"借域"开绿灯。
     */
    const parentDrift = (factoryId, mutate) => {
      const mutated = clone();
      const row = mutated.factories.find((entry) => entry.id === factoryId);
      if (row === undefined) { throw new Error(`变异体目标不在契约里：${factoryId}`); }
      mutate(row, mutated);
      return mutated;
    };
    expectFail('files.tree 父域被降级成 sidebar-slot',
      parentDrift('sidebar.files.tree', (row) => { row.mode = 'sidebar-slot'; }));
    expectFail('files.navigator 的 via 指到同域但不是父槽的页签标题槽',
      parentDrift('sidebar.files.navigator', (row) => { row.via = 'sidebar.right.pane.tab.title'; }));
    expectFail('files.navigator.toggle 丢 via（无法证明随右坞页签渲染）',
      parentDrift('sidebar.files.navigator.toggle', (row) => { delete row.via; }));
    expectFail('panel.icon 借 sidebar.panellist 的 main-panel 域',
      parentDrift('sidebar.panel.icon', (row) => { row.mode = 'main-panel'; row.via = 'sidebar.panellist'; }));
    expectFail('panel.trailing 拿 panellist.trailing 兄弟槽冒充父槽',
      parentDrift('sidebar.panel.trailing', (row) => { row.via = 'sidebar.panellist.trailing'; }));
    expectFail('panel.trailing 丢 via',
      parentDrift('sidebar.panel.trailing', (row) => { delete row.via; }));
    expectFail('panel.icon 退回 webui-fallback',
      parentDrift('sidebar.panel.icon', (row) => { row.surface = 'webui-fallback'; delete row.mode; delete row.via; }));
    expectFail('panel.trailing 退回 webui-fallback',
      parentDrift('sidebar.panel.trailing', (row) => { row.surface = 'webui-fallback'; delete row.mode; delete row.via; }));
    expectFail('files.navigator 退回 webui-fallback',
      parentDrift('sidebar.files.navigator', (row) => { row.surface = 'webui-fallback'; delete row.mode; delete row.via; }));
    expectFail('files.navigator.toggle 退回 webui-fallback',
      parentDrift('sidebar.files.navigator.toggle', (row) => { row.surface = 'webui-fallback'; delete row.mode; delete row.via; }));
    expectFail('工厂 via 链成环（两个工厂互相指）', (() => {
      const mutated = parentDrift('conversation.images.content', (row) => { row.via = 'conversation.chat.reasoning.content'; });
      mutated.factories.find((entry) => entry.id === 'conversation.chat.reasoning.content').via = 'conversation.images.content';
      return mutated;
    })());
    expectFail('工厂 via 链跨到另一个域的工厂（父域被换掉）', (() => {
      const mutated = clone();
      mutated.factories.find((entry) => entry.id === 'sidebar.files.tree').via = 'conversation.content';
      return mutated;
    })());

    // 本轮新增家族：contextMenu.icon 判 shell-overlay；退回 fallback 同样必须判红。
    const iconDrift = clone();
    const iconRow = iconDrift.slots.find((row) => row.id === 'contextMenu.icon');
    iconRow.surface = 'webui-fallback';
    delete iconRow.mode;
    delete iconRow.via;
    iconRow.note = '原生上下文菜单按原版注册项压平成菜单项，不画原版图标';
    expectFail('家族表判原生的 contextMenu.icon 退回 webui-fallback', iconDrift);

    // 本轮收口的 composer.dock：它随 composer 链在原位渲染，台账退回 fallback 必须判红。
    const composerDockDrift = clone();
    const composerDockRow = composerDockDrift.slots.find((row) => row.id === 'conversation.composer.dock');
    composerDockRow.surface = 'webui-fallback';
    delete composerDockRow.mode;
    delete composerDockRow.via;
    composerDockRow.note = '原生输入区没有承载原版 dock 行';
    expectFail('家族表判原生的 composer.dock 退回 webui-fallback', composerDockDrift);

    // 本轮两个会话面板工厂转正：家族表已判 native，台账退回 webui-fallback 必须判红。
    const factoryDrift = (factoryId) => {
      const mutated = clone();
      const row = mutated.factories.find((entry) => entry.id === factoryId);
      row.surface = 'webui-fallback';
      delete row.mode;
      delete row.via;
      row.note = '原生工作台没有对应区域；切到原版 WebUI 壳（同一 Host）即原样渲染';
      return mutated;
    };
    for (const id of ['directory.browser', 'directory.browser.native', 'directory.browser.dialog', 'forge.review.detail']) {
      expectFail(id + ' 不得退回原版壳', factoryDrift(id));
      expectFail(id + ' 不得切换调用方', parentDrift(id, row => { row.via = 'main'; }));
    }
    expectFail('系统选择器不能充当沙箱目录浏览入口', parentDrift('directory.browser.web', row => {
      row.surface = 'native';
      row.mode = 'composer-seats';
      row.via = 'directory.browser';
    }));
    expectFail('家族表判原生的 session.panel.details 退回 webui-fallback',
      factoryDrift('conversation.session.panel.details'));
    expectFail('家族表判原生的 session.panel.fold 退回 webui-fallback',
      factoryDrift('conversation.session.panel.fold'));

    // 本轮新增家族：plugins.* 槽位判 plugin-manager-slot / plugin-config；退回 fallback 必须判红。
    const pluginsDrift = (slotId) => {
      const mutated = clone();
      const row = mutated.slots.find((entry) => entry.id === slotId);
      row.surface = 'webui-fallback';
      delete row.mode;
      row.note = '属于 main 面板里的原版页面；这些 key 在宿主保留集里，只能经原版 WebUI 查看';
      return mutated;
    };
    expectFail('家族表判原生的 plugins.tab 退回 webui-fallback', pluginsDrift('plugins.tab'));
    expectFail('家族表判原生的 plugins.row.config 退回 webui-fallback', pluginsDrift('plugins.row.config'));
    expectFail('家族表判原生的 plugins.detail.section 退回 webui-fallback', pluginsDrift('plugins.detail.section'));
    // 2026-12-14：`plugins.bundle.activation` 由核心 `[data-slot]` 出口转正，退回 fallback 必须判红。
    expectFail('家族表判原生的 plugins.bundle.activation 退回 webui-fallback',
      pluginsDrift('plugins.bundle.activation'));

    // 本轮收口的 hero.frame：HOC 包裹层已有独立隔离面，退回 fallback 必须判红。
    const heroFrameDrift = clone();
    const heroFrameRow = heroFrameDrift.slots.find((row) => row.id === 'conversation.hero.frame');
    heroFrameRow.surface = 'webui-fallback';
    delete heroFrameRow.mode;
    delete heroFrameRow.via;
    heroFrameRow.note = 'HOC 包装层没有可隔离矩形，留在原版 WebUI 壳';
    expectFail('家族表判原生的 hero.frame 退回 webui-fallback', heroFrameDrift);

    // 第二轮：assistant-step 正文子槽判 assistant-render；退回 fallback 同样必须判红（两条各一）。
    const bodyDrift = (slotId) => {
      const mutated = clone();
      const row = [...mutated.slots, ...mutated.factories].find((entry) => entry.id === slotId);
      row.surface = 'webui-fallback';
      delete row.mode;
      delete row.via;
      row.note = '原生会话正文用自己的渲染器；原版正文渲染器只在整段渲染或原版 WebUI 里生效';
      return mutated;
    };
    expectFail('家族表判原生的 reasoning.body 退回 webui-fallback',
      bodyDrift('conversation.chat.reasoning.body'));
    expectFail('家族表判原生的 message.images 退回 webui-fallback',
      bodyDrift('conversation.chat.message.images'));
    // 第五轮：assistant-render 承接的列级 / Factory 正文槽，退回 fallback 同样必须判红。
    expectFail('家族表判原生的 chat.flow 退回 webui-fallback',
      bodyDrift('conversation.chat.flow'));
    expectFail('家族表判原生的 markdown.fence 退回 webui-fallback',
      bodyDrift('conversation.chat.markdown.fence'));
    expectFail('家族表判原生的 text-interaction 退回 webui-fallback',
      bodyDrift('conversation.chat.text-interaction'));
    expectFail('用户操作退回 webui-fallback', bodyDrift('conversation.chat.user-actions'));
    expectFail('选区动作退回 webui-fallback', bodyDrift('conversation.chat.selection-actions'));
    expectFail('家族表判原生的 reasoning.content 退回 webui-fallback',
      bodyDrift('conversation.chat.reasoning.content'));
    expectFail('家族表判原生的 conversation.images.content 退回 webui-fallback',
      bodyDrift('conversation.images.content'));

    /*
     * via 结构复核（2026-12-15）：flow / markdown.fence / text-interaction / composer.dock
     * 都不得再借 conversation.chat.node 或 conversation.composer 的 via。错误回退、错误 via、
     * 丢真实渲染点 anchor、以及 FAMILIES/--write 重新写出错误分类，全部必须判红。
     */
    const PIN_NO_VIA = new Map([
      ['conversation.chat.flow', 'assistant-render'],
      ['conversation.chat.markdown.fence', 'assistant-render'],
      ['conversation.chat.text-interaction', 'assistant-render'],
      ['conversation.composer.dock', 'composer-seats']
    ]);
    for (const [slotId, expectedMode] of PIN_NO_VIA) {
      const fallback = clone();
      const row = fallback.slots.find((entry) => entry.id === slotId);
      if (row === undefined) { throw new Error(`变异体目标不在契约里：${slotId}`); }
      row.surface = 'webui-fallback';
      delete row.mode;
      delete row.via;
      row.note = '原生输入区没有承载原版该槽行';
      expectFail(`复核槽 ${slotId} 退回 webui-fallback`, fallback);

      const guessed = classify(slotId);
      if (guessed.surface !== 'native' || guessed.mode !== expectedMode || guessed.via !== undefined) {
        failures.push(`FAMILIES 对 ${slotId} 的分类漂移（应为 native / ${expectedMode} / 无 via）`);
        console.log(`  FAIL  FAMILIES 对 ${slotId} 的分类漂移：${JSON.stringify(guessed)}`);
      } else {
        console.log(`  ok    家族分类：${slotId} → native / ${expectedMode} / 无 via`);
      }
    }
    for (const [slotId, wrongVia] of [
      ['conversation.chat.flow', 'conversation.chat.node'],
      ['conversation.chat.markdown.fence', 'conversation.chat.node'],
      ['conversation.chat.text-interaction', 'conversation.chat.node'],
      ['conversation.composer.dock', 'conversation.composer'],
      ['conversation.composer.dock', 'conversation.composer.bar']
    ]) {
      const mutated = clone();
      const row = mutated.slots.find((entry) => entry.id === slotId);
      if (row === undefined) { throw new Error(`变异体目标不在契约里：${slotId}`); }
      row.via = wrongVia;
      expectFail(`复核槽 ${slotId} 写回错误 via ${wrongVia}`, mutated);
    }
    for (const [slotId, badAnchor] of [
      ['conversation.chat.flow', 'hostcore/plugins/dshm-native-plugin-surface/lib/client.js:6472;entry/src/main/ets/desktop/DesktopNativePluginSurface.ets:243'],
      ['conversation.chat.markdown.fence', 'hostcore/plugins/dshm-native-plugin-surface/lib/client.js:7813 scope: column;entry/src/main/ets/desktop/DesktopNativePluginSurface.ets:499 CHAT_BODY_SLOT_MOUNTS'],
      ['conversation.chat.text-interaction', 'hostcore/plugins/dshm-native-plugin-surface/lib/client.js:6472;entry/src/main/ets/desktop/DesktopNativePluginSurface.ets:243'],
      ['conversation.composer.dock', 'hostcore/plugins/dshm-native-plugin-surface/lib/client.js:8398;entry/src/main/ets/desktop/DesktopConversationPane.ets:6463']
    ]) {
      const mutated = clone();
      const row = mutated.slots.find((entry) => entry.id === slotId);
      if (row === undefined) { throw new Error(`变异体目标不在契约里：${slotId}`); }
      row.anchor = badAnchor;
      expectFail(`复核槽 ${slotId} 的 anchor 丢失真实列祖先/兄弟/消息内/独立 dock 证据`, mutated);
    }
    const rewritten = rebuild(contract, base);
    for (const [slotId, expectedMode] of PIN_NO_VIA) {
      const row = [...rewritten.slots, ...rewritten.factories].find((entry) => entry.id === slotId);
      if (row === undefined || row.surface !== 'native' || row.mode !== expectedMode || row.via !== undefined) {
        failures.push(`--write 重建 ${slotId} 时写回错误分类或 via`);
        console.log(`  FAIL  --write 重建 ${slotId} 漂移：${JSON.stringify(row)}`);
      } else {
        console.log(`  ok    --write 重建保持：${slotId} → native / ${expectedMode} / 无 via`);
      }
    }

    /*
     * 整域回退面（第五轮）：会话头 / 会话正文两族已判原生。退回 webui-fallback 必须判红，
     * 四条各覆盖一层：整条头、标题行子段、正文主面板、正文工厂。
     */
    const regionDrift = (slotId) => {
      const mutated = clone();
      const row = mutated.slots.find((entry) => entry.id === slotId);
      row.surface = 'webui-fallback';
      delete row.mode;
      delete row.via;
      row.note = '属于整壳布局/品牌位，原生壳是 ArkUI 自绘，原版这些位置不原样承载';
      return mutated;
    };
    const compact = scanSlotDeclarations("interface SlotMap { 'compact': { kind: 'list'; scope: 'session'; owner: { scope: 'root' } } }");
    if (compact.slots[0]?.scope !== 'session') failures.push('单行槽位声明没有保留第一层 scope');
    for (const row of contract.slots.filter(row => row.id.startsWith('conversation.session.panel.activity.'))) {
      expectFail(row.id + ' 退回 webui-fallback', regionDrift(row.id));
      const bad = clone();
      bad.slots.find(item => item.id === row.id).via = 'conversation.session.panel.section';
      expectFail(row.id + ' 不能借另一分区登记', bad);
    }
    expectFail('家族表判原生的 conversation.header 退回 webui-fallback',
      regionDrift('conversation.header'));
    expectFail('家族表判原生的 conversation.session.header.actions 退回 webui-fallback',
      regionDrift('conversation.session.header.actions'));
    expectFail('家族表判原生的 main.conversation 退回 webui-fallback',
      regionDrift('main.conversation'));

    const contentFactoryDrift = clone();
    const contentFactoryRow = contentFactoryDrift.factories.find((row) => row.id === 'conversation.content');
    contentFactoryRow.surface = 'webui-fallback';
    delete contentFactoryRow.mode;
    delete contentFactoryRow.via;
    contentFactoryRow.note = '原生工作台没有对应区域；切到原版 WebUI 壳（同一 Host）即原样渲染';
    expectFail('家族表判原生的 conversation.content 工厂退回 webui-fallback', contentFactoryDrift);

    // 本轮转正：审批卡 / 审批详情 / 计划评审动作 / Forge 评审页，退回 fallback 必须判红。
    const surfaceDrift = (slotId) => {
      const mutated = clone();
      const row = mutated.slots.find((entry) => entry.id === slotId) ??
        mutated.factories.find((entry) => entry.id === slotId);
      row.surface = 'webui-fallback';
      delete row.mode;
      delete row.via;
      row.note = '原生没有承载面；切到原版 WebUI 壳（同一 Host）即原样渲染';
      return mutated;
    };
    expectFail('家族表判原生的 conversation.approval.card 退回 webui-fallback',
      surfaceDrift('conversation.approval.card'));
    expectFail('家族表判原生的 conversation.approval.detail 退回 webui-fallback',
      surfaceDrift('conversation.approval.detail'));
    expectFail('家族表判原生的 conversation.plan-review.actions 退回 webui-fallback',
      surfaceDrift('conversation.plan-review.actions'));
    expectFail('家族表判原生的 forge.review.conversation 退回 webui-fallback',
      surfaceDrift('forge.review.conversation'));

    // 节点族双登记（wave4）：缺 anchor / 只登记一侧 / 退回 fallback 三类都必须判红。
    const nodeDrift = (slotId) => {
      const mutated = clone();
      const row = [...mutated.slots, ...mutated.factories].find((entry) => entry.id === slotId);
      if (row === undefined) { throw new Error(`变异体目标不在契约里：${slotId}`); }
      row.surface = 'webui-fallback';
      delete row.mode;
      delete row.via;
      delete row.anchor;
      row.note = '原生会话正文用自己的渲染器；原版节点渲染器只在整段渲染或原版 WebUI 里生效';
      return mutated;
    };
    const noAnchor = clone();
    delete noAnchor.slots.find((entry) => entry.id === 'conversation.trajectory.images').anchor;
    expectFail('节点族 native 行缺宿主锚点 anchor', noAnchor);

    const halfAnchor = clone();
    halfAnchor.slots.find((entry) => entry.id === 'conversation.trajectory.images').anchor =
      'hostcore/plugins/dshm-native-plugin-surface/lib/client.js:7335';
    expectFail('anchor 只登记宿主侧、缺 ArkUI 挂载点', halfAnchor);

    expectFail('家族表判原生的 trajectory.images 退回 webui-fallback', nodeDrift('conversation.trajectory.images'));

    /*
     * 整壳槽位（2026-12-14 转正）：九个槽都必须能判红"台账退回 webui-fallback"。
     * 这批此前共用同一句整壳布局回退理由，正是最容易再漂回去的一组。
     */
    const shellDrift = (slotId) => {
      const mutated = clone();
      const row = [...mutated.slots, ...mutated.factories]
        .find((entry) => entry.id === slotId);
      row.surface = 'webui-fallback';
      delete row.mode;
      delete row.via;
      row.note = '整壳布局/品牌位由原生壳自绘，原版这些位置不原样承载';
      return mutated;
    };
    for (const slotId of ['shell.leading', 'shell.bottom', 'shell.quota-notice', 'root',
      'workspace.picker.directoryFlow', 'workspace.toast', 'contextMenu.button',
      'workspace.picker', 'workspace.toast.content']) {
      expectFail(`家族表判原生的 ${slotId} 退回 webui-fallback`, shellDrift(slotId));
    }

    // 整壳槽位 native 行缺 mode 同样必须判红（不能只凭"写了 native"就放行）。
    expectFail('原版 Inspector 不能退回未接线状态', shellDrift('devtools.bottom.tab'));
    for (const changes of [{ mode: 'shell-bottom' }, { scope: 'session' }, { kind: 'single' },
      { owner: 'other' }, { via: 'shell.bottom' }, { anchor: '' }]) {
      const other = clone();
      Object.assign(other.slots.find(row => row.id === 'devtools.bottom.tab'), changes);
      expectFail('Inspector 页签约束 ' + JSON.stringify(changes), other);
    }
    const shellNoMode = clone();
    delete shellNoMode.slots.find((entry) => entry.id === 'shell.bottom').mode;
    expectFail('整壳槽位 native 行缺 mode', shellNoMode);

    const shellFactoryNoMode = clone();
    delete shellFactoryNoMode.factories.find((entry) => entry.id === 'workspace.picker').mode;
    expectFail('整壳工厂槽 native 行缺 mode', shellFactoryNoMode);

    // 用户节点子槽族（本轮）：四槽逐一判 native；退回 fallback 必须判红。
    expectFail('家族表判原生的 user.images 退回 webui-fallback', nodeDrift('conversation.chat.user.images'));
    expectFail('家族表判原生的 user.content 退回 webui-fallback', nodeDrift('conversation.chat.user.content'));
    expectFail('家族表判原生的 user.text.node 退回 webui-fallback', nodeDrift('conversation.user.text.node'));
    expectFail('家族表判原生的 user.text 退回 webui-fallback', nodeDrift('conversation.user.text'));
    const userSlotNoAnchor = clone();
    delete userSlotNoAnchor.factories.find((entry) => entry.id === 'conversation.user.text').anchor;
    expectFail('用户子槽 native 工厂行缺宿主锚点 anchor', userSlotNoAnchor);
    const userSlotModeGone = clone();
    userSlotModeGone.slots.find((entry) => entry.id === 'conversation.chat.user.images').mode = 'user-slot-missing';
    expectFail('用户子槽 native 行指向不存在的模式', userSlotModeGone);

    // 四模式逐项变异：双登记缺任一侧、mode 缺失都必须判红（UI 侧的锚点与模式都不能漂）。
    const USER_SLOT_IDS = [
      'conversation.chat.user.images', 'conversation.chat.user.content',
      'conversation.user.text.node', 'conversation.user.text'
    ];
    for (const userSlotId of USER_SLOT_IDS) {
      const halfUserAnchor = clone();
      const halfUserRow = [...halfUserAnchor.slots, ...halfUserAnchor.factories]
        .find((entry) => entry.id === userSlotId);
      if (halfUserRow === undefined) { throw new Error(`变异体目标不在契约里：${userSlotId}`); }
      halfUserRow.anchor = 'hostcore/plugins/dshm-native-plugin-surface/lib/client.js:6558';
      expectFail(`用户子槽 ${userSlotId} 的 anchor 只登记宿主侧、缺 ArkUI 挂载点`, halfUserAnchor);

      const missingUserMode = clone();
      const missingModeRow = [...missingUserMode.slots, ...missingUserMode.factories]
        .find((entry) => entry.id === userSlotId);
      if (missingModeRow === undefined) { throw new Error(`变异体目标不在契约里：${userSlotId}`); }
      delete missingModeRow.mode;
      expectFail(`用户子槽 ${userSlotId} 缺 mode（无法按模式点亮）`, missingUserMode);
    }

    // wave5+：命令 / 工具族已接会话正文原位宿主并转 native；若把 mode 删掉、
    // 或把台账退回 webui-fallback、或 cordis 定向退回回退，都必须判红。
    const commandNoMode = clone();
    delete commandNoMode.slots.find((entry) => entry.id === 'conversation.chat.commandview').mode;
    expectFail('命令族标 native 却缺 mode', commandNoMode);

    // 命令 / 工具两个节点族都是逐节点几何交互面：台账退回 fallback 必须判红。
    expectFail('家族表判原生的 commandview 退回 webui-fallback',
      nodeDrift('conversation.chat.commandview'));
    expectFail('家族表判原生的 tool.call.toolview 退回 webui-fallback',
      nodeDrift('tool.call.toolview'));

    const cordisDrift = clone();
    const cordisRow = cordisDrift.slots.find((entry) => entry.id === 'tool.view.cordis');
    cordisRow.surface = 'webui-fallback';
    delete cordisRow.mode;
    cordisRow.note = 'cordis 工具结果视图的原版渲染只在整段 WebUI 里生效';
    expectFail('家族表判原生的 tool.view.cordis 退回 webui-fallback', cordisDrift);

    /*
     * node-lane 校正（wave6）：这些槽的真实挂载模式是 node-lane，座位 kind（command-view / tool-node）
     * 与 main-panel 定向都只是历史登记。逐槽五个方向都要判红：模式写成座位 kind、缺 mode、
     * 丢同模式父槽 via、anchor 不写 node-lane、anchor 不写 DesktopConversationPane 挂载点。
     */
    const laneRow = (target, slotId) => {
      const row = [...target.slots, ...target.factories].find((entry) => entry.id === slotId);
      if (row === undefined) { throw new Error(`变异体目标不在契约里：${slotId}`); }
      return row;
    };
    const NODE_LANE_IDS = [
      ['conversation.chat.user.before', 'user-before'],
      ['conversation.chat.commandview', 'command-view'],
      ['tool.call.toolview', 'tool-node'],
      ['tool.call.images', 'tool-node'],
      ['tool.view.cordis', 'tool-node']
    ];
    for (const [slotId, seatKind] of NODE_LANE_IDS) {
      const backToSeatKind = clone();
      laneRow(backToSeatKind, slotId).mode = seatKind;
      expectFail(`node-lane 槽 ${slotId} 把座位 kind ${seatKind} 当成挂载模式`, backToSeatKind);

      const laneNoMode = clone();
      delete laneRow(laneNoMode, slotId).mode;
      expectFail(`node-lane 槽 ${slotId} 缺挂载模式`, laneNoMode);

      // 只有子槽（tool.call.images / tool.view.cordis）才声明 via；父槽本就没有 via，不能拿删除当变异体。
      if (NODE_LANE_PARENT.has(slotId)) {
        const laneNoVia = clone();
        delete laneRow(laneNoVia, slotId).via;
        expectFail(`node-lane 子槽 ${slotId} 丢了同模式父槽 via`, laneNoVia);
      }

      const laneAnchorNoPane = clone();
      laneRow(laneAnchorNoPane, slotId).anchor =
        'hostcore/plugins/dshm-native-plugin-surface/lib/client.js:7772 / entry/src/main/ets/desktop/DesktopNativePluginSurface.ets:198';
      expectFail(`node-lane 槽 ${slotId} 的 anchor 没写 DesktopConversationPane 挂载点`, laneAnchorNoPane);

      const laneAnchorNoLane = clone();
      laneRow(laneAnchorNoLane, slotId).anchor =
        'hostcore/plugins/dshm-native-plugin-surface/lib/client.js:7772 / entry/src/main/ets/desktop/DesktopConversationPane.ets:6510';
      expectFail(`node-lane 槽 ${slotId} 的 anchor 没写 node-lane 模式名`, laneAnchorNoLane);

      expectFail(`node-lane 槽 ${slotId} 退回 webui-fallback`, nodeDrift(slotId));
    }

    const cordisMainPanel = clone();
    laneRow(cordisMainPanel, 'tool.view.cordis').mode = 'main-panel';
    expectFail('tool.view.cordis 退回 main-panel 定向', cordisMainPanel);

    /*
     * settings-domain 真实挂载（本轮）：契约 native 只证明台账，注入丢了页面照样停在原生兜底。
     * 三条变异体必须判红：注入整行消失（真实挂载丢失）、注入改回本地字面量、本地再声明重复常量。
     */
    const settingsSlot = (() => {
      try { return readFileSync(SETTINGS_SLOT, 'utf8'); } catch (error) { return ''; }
    })();
    const expectMountFail = (name, source) => {
      const errors = validateSettingsDomainMount(contract, source);
      if (errors.length === 0) { failures.push(name); console.log(`  FAIL  变异体未被判红：${name}`); }
      else { console.log(`  ok    判红：${name} → ${errors[0]}`); }
    };
    if (settingsSlot.length > 0) {
      expectMountFail('settings-domain 真实 Web 注入丢失（模式不再写进页面）',
        settingsSlot.split('\n').filter((line) => !MODE_INJECTION_ASSIGN.test(line)).join('\n'));
      expectMountFail('settings-domain 注入不再复用共享模式常量',
        settingsSlot.split(SHARED_SETTINGS_MODE_CONST).join(MODE_INJECTION_MARKER + '_stale_literal'));
      expectMountFail('settings-domain 重新声明本地重复模式常量',
        settingsSlot + "\nexport const DESKTOP_SETTINGS_DOMAIN_MODE: string = 'settings-domain';\n");
    } else {
      console.log('  skip  settings-domain 注入变异体（读不到 DesktopSettingsDomainSlot.ets）');
    }

    const extraCore = {
      root: base.root,
      slots: [...(base.slots ?? []), { id: 'synthetic.new.slot', kind: 'list', scope: '', owner: 'synthetic' }],
      factories: base.factories ?? []
    };
    expectFail('核心多出一个未登记的槽位', clone(), extraCore);

    if (failures.length > 0) {
      console.error(`❌ 自检失败 ${failures.length} 项`);
      process.exit(1);
    }
    console.log(`自检通过：${failures.length === 0 ? '全部' : failures.length} 类变异体判红`);
  }

  const errors = validateContract(contract, core, modes);
  errors.push(...validateSettingsDomainMount(contract, settingsSlotSource));
  if (errors.length > 0) {
    for (const error of errors.slice(0, 40)) { console.log(`  FAIL  ${error}`); }
    if (errors.length > 40) { console.log(`  … 还有 ${errors.length - 40} 条`); }
    console.error(`❌ WebUI 槽位契约 ${errors.length} 项不成立（核心 ${core === null ? '未扫' : coreVersionOf(core.root)}）`);
    process.exit(1);
  }
  const nativeCount = [...contract.slots, ...contract.factories].filter((row) => row.surface === 'native').length;
  console.log(`✅ 槽位契约：全 ${contract.slots.length} 槽 + ${contract.factories.length} 工厂，` +
    `原生 ${nativeCount} 项，核心对账 ${core === null ? '跳过（无核心树）' : '通过（' + coreVersionOf(core.root) + '）'}`);
  console.log(`   分类：${summarize(contract)}`);
}

if (process.argv[1] !== undefined && process.argv[1].endsWith('check-webui-slot-contract.mjs')) { main(); }
