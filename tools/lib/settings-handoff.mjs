import { createHash } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const settingsHandoffFile = 'node_modules/@deepseek-ai/dsh-client-ui-settings-general/lib/client.js';
// Both reviewed builds use one sidebar.settings owner, its shared shellInstance,
// openSection(d,id) setting activeId/open, and one navigation and disposal anchor.
// rc.2 adds ChannelResultToast without changing that ownership or onboarding selection.
const upstreamHashes = new Set([
  '31205a19e649d54e1ad72b9d36f3c43eee3b4383876bd293f106963fc5cc78ab', // alpha.3
  '823a8616fdc04fb54e25078749967e2e73c0597911ca71eb8ce7b3fe895f3f65', // rc.2
  'afb63b125e136bdba40356e7c833b3158fb0b6f4f034d3a0835527f390e6ecc6', // rc.4
]);
const marker = 'DSHM_SETTINGS_HANDOFF';
const hook = '__DSHM_OPEN_WORKSPACE_SETTINGS__';
const nav = '"aria-current":row.id===active?`true`:void 0,';
const lifecycle = '},SettingsRoot);return()=>{disposeCommand();disposeSlot()}}));';
const changes = [
  [nav, nav + '"data-dsh-settings-section":row.id,'],
  [lifecycle, `},SettingsRoot);
      /* ${marker} */
      let settingsOwnerActive = true;
      const openWorkspaceSettings = (sectionId) => {
        if (!settingsOwnerActive || window !== window.top || globalThis.${hook} !== openWorkspaceSettings ||
            typeof sectionId !== "string" || sectionId.length === 0 ||
            !ctx.slots.entries("settings.section").some(entry => entry.options.id === sectionId)) return false;
        shellInstance.actions.openSection(sectionId);
        return true;
      };
      if (window === window.top) globalThis.${hook} = openWorkspaceSettings;
      return () => {
        settingsOwnerActive = false;
        if (globalThis.${hook} === openWorkspaceSettings) delete globalThis.${hook};
        disposeCommand();
        disposeSlot();
      }}));`],
];

function replaceOne(source, before, after) {
  if (source.split(before).length !== 2) throw new Error('Review WebUI settings handoff anchor: ' + before.slice(0, 80));
  return source.replace(before, () => after);
}

export function settingsHandoffSource(source, enabled = true) {
  let original = source;
  if (source.includes(marker)) {
    /*
     * 【幂等：标记在就跳过】同一份文件还会被 settings-no-doc 补丁改（pack-core 里本步骤在它之前，
     * 但失败重跑时树里两个补丁都在）。此时"反推回 stock 再验哈希"必然对不上，会把重跑卡死。
     * 标记存在即视为已打；**若将来改 changes 的补丁体，要先删 dist/core/work 让树回到 stock**。
     */
    return source;
  }
  if (!upstreamHashes.has(createHash('sha256').update(original).digest('hex'))) {
    throw new Error('Review upstream WebUI settings handoff sources');
  }
  if (!enabled) return original;
  return changes.reduce((text, [before, after]) => replaceOne(text, before, after), original);
}

/*
 * 原生嵌入的十六种载体（settings 设置分区 / right-dock 右坞页签 / main-panel 原版 main 面板 /
 * session-header 会话头弹窗 / session-panel 会话面板面 / shell-overlay ROOT 浮层 /
 * native-menu ArkUI 菜单投影 / command-menu 浏览器伴随命令菜单 / sidebar-more 侧栏行 More
 * 菜单 / right-guide-more 右栏 guide More 菜单 / conversation-views 会话视图面 /
 * assistant-actions 助手动作面 / hero-options 空白会话 hero 选项面 /
 * sidebar-session-details 侧栏详情面 / composer-dock 输入框坞面 / action-card 动作卡面）都不该在这块 WebView 里起 onboarding：它属于桌面工作区
 * 的首启引导，不是插件正文的一部分。模式字符串与
 * `hostcore/plugins/dshm-native-plugin-surface/lib/client.js` 的 MODE_* 一一对应。
 */
const onboardingHook = 'onboardingActive=useSessions(state=>{';
const settingsOnlyGuard = '/* DSHM_EMBED_SKIP_ONBOARDING */if(globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__==="settings")return false;';
// 上一轮（v11，十一种载体，含 assistant-actions）：整段替换成十五种载体版本，不叠第二条 guard。
const embeddedModesV11 = '["settings","right-dock","main-panel","session-header","shell-overlay","native-menu","command-menu","sidebar-more","right-guide-more","conversation-views","assistant-actions"]';
// 更早一轮（v10，十种载体，含 conversation-views）：只用于把尚未含 assistant-actions 的树一步迁到 v15。
const embeddedModesV10 = '["settings","right-dock","main-panel","session-header","shell-overlay","native-menu","command-menu","sidebar-more","right-guide-more","conversation-views"]';
// 更早一轮（v9，九种载体）：只用于把尚未含 conversation-views 的树一步迁到 v15。
const embeddedModesV9 = '["settings","right-dock","main-panel","session-header","shell-overlay","native-menu","command-menu","sidebar-more","right-guide-more"]';
// 更早（v8，八种载体）：只用于把更早的树一步迁到 v15。
const embeddedModesV8 = '["settings","right-dock","main-panel","session-header","shell-overlay","native-menu","command-menu","sidebar-more"]';
// 上一轮（v12，十二种载体，含 hero-options）：整段替换成十五种载体版本，不叠第二条 guard。
const embeddedModesV12 = '["settings","right-dock","main-panel","session-header","shell-overlay","native-menu","command-menu","sidebar-more","right-guide-more","conversation-views","assistant-actions","hero-options"]';
// 上一轮（v13，十三种载体，含 sidebar-session-details）：只用于把尚未含 session-panel 的树一步迁到 v15。
const embeddedModesV13 = '["settings","right-dock","main-panel","session-header","shell-overlay","native-menu","command-menu","sidebar-more","right-guide-more","conversation-views","assistant-actions","hero-options","sidebar-session-details"]';
// 上一轮（v14，十四种载体，含 session-panel）：整段替换成十五种载体版本，不叠第二条 guard。
const embeddedModesV14 = '["settings","right-dock","main-panel","session-header","session-panel","shell-overlay","native-menu","command-menu","sidebar-more","right-guide-more","conversation-views","assistant-actions","hero-options","sidebar-session-details"]';
// 上一轮（v15，十五种载体，含 composer-dock）：整段替换成十六种载体版本，不叠第二条 guard。
const embeddedModesV15 = '["settings","right-dock","main-panel","session-header","session-panel","shell-overlay","native-menu","command-menu","sidebar-more","right-guide-more","conversation-views","assistant-actions","hero-options","sidebar-session-details","composer-dock"]';
// 上一轮（v16，十六种载体，含 action-card）：整段替换成十七种载体版本，不叠第二条 guard。
const embeddedModesV16 = '["settings","right-dock","main-panel","session-header","session-panel","shell-overlay","native-menu","command-menu","sidebar-more","right-guide-more","conversation-views","assistant-actions","hero-options","sidebar-session-details","composer-dock","action-card"]';
const embeddedModesV17 = '["settings","right-dock","main-panel","session-header","session-panel","shell-overlay","native-menu","command-menu","sidebar-more","right-guide-more","conversation-views","assistant-actions","hero-options","sidebar-session-details","composer-dock","action-card","general-extensions"]';
// 上一轮（v18，十八种载体，含 assistant-render）：整段替换成十九种载体版本，不叠第二条 guard。
const embeddedModesV18 = '["settings","right-dock","main-panel","session-header","session-panel","shell-overlay","native-menu","command-menu","sidebar-more","right-guide-more","conversation-views","assistant-actions","hero-options","sidebar-session-details","composer-dock","action-card","general-extensions","assistant-render"]';
// workspace-skin 是 ArkTS 专用的只读皮肤素材面，同样不该在嵌入 WebView 里起 onboarding。
const embeddedModes = '["settings","right-dock","main-panel","session-header","session-panel","shell-overlay","native-menu","command-menu","sidebar-more","right-guide-more","conversation-views","assistant-actions","hero-options","sidebar-session-details","composer-dock","action-card","general-extensions","assistant-render","workspace-skin","conversation-header","conversation-body"]';
// 上一轮（v19，二十三种载体，含 conversation-approval / plan-review-actions）：这两个模式
// 已按领域分工移除；只在补丁重跑时整段迁回当前列表，绝不叠第二条 guard。
const embeddedModesPreviousConversation = '["settings","right-dock","main-panel","session-header","session-panel","shell-overlay","native-menu","command-menu","sidebar-more","right-guide-more","conversation-views","assistant-actions","hero-options","sidebar-session-details","composer-dock","action-card","general-extensions","assistant-render","workspace-skin","conversation-header","conversation-body","conversation-approval","plan-review-actions"]';
const onboardingGuard = '/* DSHM_EMBED_SKIP_ONBOARDING */if(' + embeddedModes + '.includes(globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__))return false;';

export function settingsEmbedOnboardingSource(source) {
  const embedded = onboardingHook + onboardingGuard;
  if (source.includes(embedded)) return source;
  // 已按上一轮（含 approval / plan-review 预留）打过的树：整段替换成当前列表，不叠第二条 guard。
  const withPreviousConversation = onboardingHook
    + '/* DSHM_EMBED_SKIP_ONBOARDING */if(' + embeddedModesPreviousConversation + '.includes(globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__))return false;';
  if (source.includes(withPreviousConversation)) return replaceOne(source, withPreviousConversation, embedded);
  // 已按上一轮（十八种载体，含 assistant-render）打过的树：整段替换 guard 列表，不叠第二条 guard。
  const withAssistantRender = onboardingHook
    + '/* DSHM_EMBED_SKIP_ONBOARDING */if(' + embeddedModesV18 + '.includes(globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__))return false;';
  if (source.includes(withAssistantRender)) return replaceOne(source, withAssistantRender, embedded);
  // 已按上一轮（十七种载体，含 general-extensions）打过的树：整段替换 guard 列表，不叠第二条 guard。
  const withPreviousGeneralExtensions = onboardingHook
    + '/* DSHM_EMBED_SKIP_ONBOARDING */if(' + embeddedModesV17 + '.includes(globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__))return false;';
  if (source.includes(withPreviousGeneralExtensions)) return replaceOne(source, withPreviousGeneralExtensions, embedded);
  // 已按上一轮（十六种载体，含 action-card）打过的树：只整段替换 guard 列表，不叠第二条 guard。
  const withActionCard = onboardingHook
    + '/* DSHM_EMBED_SKIP_ONBOARDING */if(' + embeddedModesV16 + '.includes(globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__))return false;';
  if (source.includes(withActionCard)) return replaceOne(source, withActionCard, embedded);
  // 已按上一轮（十五种载体，含 composer-dock）打过的树：只整段替换 guard 列表，不叠第二条 guard。
  const withComposerDock = onboardingHook
    + '/* DSHM_EMBED_SKIP_ONBOARDING */if(' + embeddedModesV15 + '.includes(globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__))return false;';
  if (source.includes(withComposerDock)) return replaceOne(source, withComposerDock, embedded);
  // 已按上一轮（十四种载体，含 session-panel）打过的树：只整段替换 guard 列表，不叠第二条 guard。
  const withSessionPanel = onboardingHook
    + '/* DSHM_EMBED_SKIP_ONBOARDING */if(' + embeddedModesV14 + '.includes(globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__))return false;';
  if (source.includes(withSessionPanel)) return replaceOne(source, withSessionPanel, embedded);
  // 已按上一轮（十三种载体，含 sidebar-session-details）打过的树：只整段替换 guard 列表。
  const withSidebarSessionDetails = onboardingHook
    + '/* DSHM_EMBED_SKIP_ONBOARDING */if(' + embeddedModesV13 + '.includes(globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__))return false;';
  if (source.includes(withSidebarSessionDetails)) return replaceOne(source, withSidebarSessionDetails, embedded);
  // 已按上一轮（十二种载体，含 hero-options）打过的树：只整段替换 guard 列表，不重复生产 anchor。
  const withHeroOptions = onboardingHook
    + '/* DSHM_EMBED_SKIP_ONBOARDING */if(' + embeddedModesV12 + '.includes(globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__))return false;';
  if (source.includes(withHeroOptions)) return replaceOne(source, withHeroOptions, embedded);
  // 已按上一轮（十一种载体，含 assistant-actions）打过的树：整段替换成十五种载体版本。
  const withAssistantActions = onboardingHook
    + '/* DSHM_EMBED_SKIP_ONBOARDING */if(' + embeddedModesV11 + '.includes(globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__))return false;';
  if (source.includes(withAssistantActions)) return replaceOne(source, withAssistantActions, embedded);
  // 已按上一轮（十种载体，含 conversation-views）打过的树：整段替换成十五种载体版本。
  const withConversationViews = onboardingHook
    + '/* DSHM_EMBED_SKIP_ONBOARDING */if(' + embeddedModesV10 + '.includes(globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__))return false;';
  if (source.includes(withConversationViews)) return replaceOne(source, withConversationViews, embedded);
  // 已按更早一轮（九种载体，含 right-guide-more）打过的树：整段替换成十五种载体版本。
  const withRightGuideMore = onboardingHook
    + '/* DSHM_EMBED_SKIP_ONBOARDING */if(' + embeddedModesV9 + '.includes(globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__))return false;';
  if (source.includes(withRightGuideMore)) return replaceOne(source, withRightGuideMore, embedded);
  // 更早的八种载体树（含 sidebar-more）：整段替换成十五种载体版本，不叠第二条 guard。
  const withSidebarMore = onboardingHook
    + '/* DSHM_EMBED_SKIP_ONBOARDING */if(' + embeddedModesV8 + '.includes(globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__))return false;';
  if (source.includes(withSidebarMore)) return replaceOne(source, withSidebarMore, embedded);
  // 已按上一轮（七种载体，含 command-menu）打过的树：整段替换成十五种载体版本，避免出现两条 guard。
  const withCommandMenu = onboardingHook
    + '/* DSHM_EMBED_SKIP_ONBOARDING */if(["settings","right-dock","main-panel","session-header","shell-overlay","native-menu","command-menu"].includes(globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__))return false;';
  if (source.includes(withCommandMenu)) return replaceOne(source, withCommandMenu, embedded);
  // 更早的六种载体版本（无 command-menu），同样整段替换。
  const previous = onboardingHook
    + '/* DSHM_EMBED_SKIP_ONBOARDING */if(["settings","right-dock","main-panel","session-header","shell-overlay","native-menu"].includes(globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__))return false;';
  if (source.includes(previous)) return replaceOne(source, previous, embedded);
  // 更早的五种载体版本，同样整段替换。
  const older = onboardingHook
    + '/* DSHM_EMBED_SKIP_ONBOARDING */if(["settings","right-dock","main-panel","session-header","shell-overlay"].includes(globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__))return false;';
  if (source.includes(older)) return replaceOne(source, older, embedded);
  const oldest = onboardingHook + settingsOnlyGuard;
  return source.includes(oldest) ? replaceOne(source, oldest, embedded) : replaceOne(source, onboardingHook, embedded);
}

export function patchSettingsHandoff(stage) {
  const file = join(stage, settingsHandoffFile);
  const current = readFileSync(file, 'utf8');
  const next = settingsEmbedOnboardingSource(settingsHandoffSource(current));
  if (current === next) return;
  const pending = file + '.dshm-' + process.pid + '.tmp';
  writeFileSync(pending, next);
  renameSync(pending, file);
}

/*
 * 【2026-12-10】原生会话头弹窗（mode `session-header`）显示的是上游**真实**会话头工具条：
 * 编译产物 `dsh-client-ui-conversation/lib/client.js` 里 `ConversationSessionHeader` 的
 * `className:…headerUtilities,children:[renderSlot('conversation.session.header.utilities',{}),…]`
 * 那一行。这里只做**一处**窄锚点插入，给这个 owner 加稳定属性
 * `data-dshm-session-header-utilities`，**值就是会话 id**（`sessionId` 是该函数的入参，
 * 同一行紧邻的 contextMenu target 已在用），所以端侧的 ready 判定天然带会话范围：
 * 旧会话残留的头不可能点亮新会话的 ready。
 *
 * 纪律：这条不钉整文件哈希（600 KB+ 编译产物换版必红、且与本轮无关），改用"锚点全文件
 * 唯一 + 关键符号在场"，命中数不是 1 就**直接抛**（上游升级立刻暴露，绝不静默放过）。
 */
export const sessionHeaderUtilitiesFile = 'node_modules/@deepseek-ai/dsh-client-ui-conversation/lib/client.js';

const sessionHeaderMarker = '/* DSHM_SESSION_HEADER_UTILITIES */';
const sessionHeaderAttr = '"data-dshm-session-header-utilities":sessionId,';

/**
 * 锚点：`.headerUtilities` owner 的 props 开头 + 紧随其后的真实工具条槽位渲染。
 * 两段都必须在场 ⇒ 不会误命中别处的 `.headerUtilities`（CSS module 表、样式类串）。
 */
export const sessionHeaderUtilitiesAnchor =
  'className:ConversationRoot_module_css_default.headerUtilities,children:[renderSlot(`conversation.session.header.utilities`,{}),';

/** 会话 id 绑定的在场证明（`ConversationSessionHeader` 之外也有，但足以证明该符号未被改名）。 */
const sessionIdBinding = '"data-conversation-session":sessionId';

/**
 * 给会话头工具条 owner 打会话范围属性（幂等：标记在就跳过）。
 * @param source - 编译产物体内文本。
 * @param enabled - 关掉时仍做锚点校验（fail loudly），但不改文本。
 * @returns 打补丁后的文本。
 */
export function sessionHeaderUtilitiesSource(source, enabled = true) {
  if (source.includes(sessionHeaderMarker)) return source;
  if (!source.includes(sessionIdBinding)) {
    throw new Error('Review upstream WebUI conversation session header sources (sessionId binding missing)');
  }
  if (source.split(sessionHeaderUtilitiesAnchor).length !== 2) {
    throw new Error('Review WebUI session header utilities anchor: ' + sessionHeaderUtilitiesAnchor.slice(0, 90));
  }
  if (!enabled) return source;
  return source.replace(sessionHeaderUtilitiesAnchor, () =>
    'className:ConversationRoot_module_css_default.headerUtilities,'
    + sessionHeaderMarker + sessionHeaderAttr
    + 'children:[renderSlot(`conversation.session.header.utilities`,{}),');
}

/** 把会话头工具条补丁落到 stage 树上。 */
export function patchSessionHeaderUtilities(stage) {
  const file = join(stage, sessionHeaderUtilitiesFile);
  const current = readFileSync(file, 'utf8');
  const next = sessionHeaderUtilitiesSource(current);
  if (current === next) return;
  const pending = file + '.dshm-' + process.pid + '.tmp';
  writeFileSync(pending, next);
  renameSync(pending, file);
}

/*
 * 【2026-12-10 会话头右侧栏】真实浏览器验收（720px，原版 Better Sidebar 0.33.0）：它的按钮只
 * 会 toggle `aria-pressed`，底部工作台永远不出现。原因是 stock `ui-sidebar-right` 在 <768px 时
 * **即使收起**也发 `data-sidebar-right-panel="fullscreen"`，而 Better Sidebar 的原版 CSS 见到
 * 任何 fullscreen 标记就 intentional 隐藏底部工作台。
 *
 * 这里只改**宿主标记的取值**，不碰任何插件：仅在显式 `session-header` 嵌入 且 `expanded` 为假
 * 时把标记降成 `push`；真正展开仍发 `fullscreen`；普通 WebUI（无 mode）逐字节不变。
 * 窄锚点 = 该属性取值表达式 + 紧随其后的 `data-sidebar-right-open`，全文件必须恰好命中一次。
 */
export const sidebarRightPanelFile = 'node_modules/@deepseek-ai/dsh-client-ui-sidebar-right/lib/client.js';

const sessionHeaderPanelMarker = '/* DSHM_SESSION_HEADER_COLLAPSED_PANEL */';
const sessionHeaderPanelAnchor = '"data-sidebar-right-panel":fullscreen?`fullscreen`:`push`,"data-sidebar-right-open":expanded||void 0,';

/**
 * 收起态下把 fullscreen 标记降级为 push（幂等：标记在就跳过；锚点数不是 1 即抛）。
 * @param source - `ui-sidebar-right/lib/client.js` 文本。
 * @param enabled - 关掉时仍校验锚点，但不改文本。
 */
export function sessionHeaderCollapsedPanelSource(source, enabled = true) {
  if (source.includes(sessionHeaderPanelMarker)) return source;
  if (source.split(sessionHeaderPanelAnchor).length !== 2) {
    throw new Error('Review WebUI sidebar right panel marker anchor: ' + sessionHeaderPanelAnchor.slice(0, 90));
  }
  if (!enabled) return source;
  return source.replace(sessionHeaderPanelAnchor, () =>
    '"data-sidebar-right-panel":fullscreen&&(expanded||globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__!==`session-header`)?`fullscreen`:`push`,'
    + sessionHeaderPanelMarker
    + '"data-sidebar-right-open":expanded||void 0,');
}

/** 把收起态宿主标记补丁落到 stage 树上。 */
export function patchSessionHeaderCollapsedPanel(stage) {
  const file = join(stage, sidebarRightPanelFile);
  const current = readFileSync(file, 'utf8');
  const next = sessionHeaderCollapsedPanelSource(current);
  if (current === next) return;
  const pending = file + '.dshm-' + process.pid + '.tmp';
  writeFileSync(pending, next);
  renameSync(pending, file);
}

/*
 * 【2026-12-13 侧栏页脚】stock `.footerActions` 是 `sidebar.footer.action` 的挂载点，但 CSS module
 * 类名带哈希，原生侧选不中，插件自己也不给稳定标识。这里给块加一个稳定属性供
 * `sidebar-footer` companion 定位；同时**只在该模式下**把槽位 `wide` 强制为真 ——
 * 原生侧栏一直是展开态，页脚块宽度由原生给，窄档只会画一个无文本图标（见
 * `@kt11/dsh-deepseek-balance` 的 `RailButton` 分支）。普通 WebUI（无 mode）逐字节不变。
 */
export const sidebarFooterFile = 'node_modules/@deepseek-ai/dsh-client-ui-sidebar/lib/client.js';

const sidebarFooterMarker = '/* DSHM_SIDEBAR_FOOTER */';
const sidebarFooterAnchor =
  'className:SidebarRoot_module_css_default.footerActions,children:renderSlot(`sidebar.footer.action`,{wide})';
const sidebarFooterLegacyAttr = '/* DSHM_SIDEBAR_FOOTER_ATTR */"data-dshm-native-sidebar-footer":"",';
const sidebarFooterBody = () =>
  'className:SidebarRoot_module_css_default.footerActions,'
  + sidebarFooterMarker
  + '"data-dshm-native-sidebar-footer":"",'
  + 'children:renderSlot(`sidebar.footer.action`,'
  + '{wide:wide||globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__===`sidebar-footer`})';

/**
 * 给侧栏页脚动作块打稳定属性（幂等：新标记在就跳过）。
 * 兼容上一轮试做留下的两种旧形态（属性插在 `{` 之后 / 只有属性没有 wide 强制）：
 * 先把旧属性片段整体摘掉再重打，避免同一属性出现两次。
 * @param source - 编译产物体内文本。
 * @param enabled - 关掉时仍做锚点校验（fail loudly），但不改文本。
 * @returns 打补丁后的文本。
 */
export function sidebarFooterSource(source, enabled = true) {
  const legacyCount = source.split(sidebarFooterLegacyAttr).length - 1;
  const base = legacyCount > 0 ? source.split(sidebarFooterLegacyAttr).join('') : source;
  if (base.includes(sidebarFooterMarker)) {
    if (!enabled) return source;
    return base;
  }
  if (base.split(sidebarFooterAnchor).length !== 2) {
    throw new Error('Review WebUI sidebar footer anchor: ' + sidebarFooterAnchor.slice(0, 90));
  }
  if (!enabled) return source;
  return base.replace(sidebarFooterAnchor, () => sidebarFooterBody());
}

/** 把侧栏页脚补丁落到 stage 树上。 */
export function patchSidebarFooter(stage) {
  const file = join(stage, sidebarFooterFile);
  const current = readFileSync(file, 'utf8');
  const next = sidebarFooterSource(current);
  if (current === next) return;
  const pending = file + '.dshm-' + process.pid + '.tmp';
  writeFileSync(pending, next);
  renameSync(pending, file);
}
