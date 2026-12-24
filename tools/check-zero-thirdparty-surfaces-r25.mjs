#!/usr/bin/env node
/*
 * R25-7 零第三方硬门禁 / 零贡献零轮询 / 非可见停脚本 门禁（2026-12-18）。
 *
 * 目标（可感性能，不是只调一个常量）：
 *   1. 工作台以宿主真实 bundle 清单（pluginManager/listBundles）判 `compatibleClientPlugins`：
 *      只有已启用、非 stock 核心 bundle（第三方已安装 / 随包官方可选或连接器）才可能贡献
 *      原版 WebUI 槽位；已知零第三方时 ShellSlotRegistryProbe / ShellSlotProjectionLayer /
 *      sidebar footer / SidebarRowProjectionLayer / PluginCatalogBootstrap 全部不挂载、不轮询。
 *   2. 会话侧同口径透传 `pluginCompatible`：conversation-header/body 整域面、conversation-node
 *      1vp 探针、透明 input-overlay、composer-seats、新会话 hero-frame、input-trigger 0×0
 *      探针全部受门禁；原生审批 / 计划审阅不依赖 WebView（插件宿主卸下后原生自绘照常）。
 *   3. 响应插件安装 / 启停：onPluginManagerChanged / onPageShow 重查清单，换宿主 r0eset，
 *      查询代数防旧响应回写，清单失败保守放行（true）绝不永久隐藏；门禁翻真时 CP / 交互面
 *      重挂，翻假时清掉逐槽结论与高度占位。
 *   4. 轮询收敛：整域面在 pageVisible=false 时停 snapshotScript，回前台补一拍；插件清单变化
 *      立即重探；连续 3 拍稳定后退避到 4s（与 NativeSurface POLL_IDLE_MS 同档），变化回快节奏。
 *   5. 安全 / 权限 / 焦点不得回退：整域只接受同源 http(s) 主帧，禁止新增 javaScriptProxy /
 *      调试 / 放行 fileAccess / mixedMode；R23/R24 的 pageActive 焦点 / Tab / 无障碍 / 隐藏语义
 *      与 input-trigger hiddenProbeSurface 保持原样；严禁 enabled(false) 冻结 ArkWeb。
 *
 * 用法：
 *   node tools/check-zero-thirdparty-surfaces-r25.mjs            # 校验当前工作树
 *   node tools/check-zero-thirdparty-surfaces-r25.mjs --self-test # 追加旧实现变异体判红
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = {
  workspace: 'entry/src/main/ets/pages/DesktopWorkspace.ets',
  pane: 'entry/src/main/ets/desktop/DesktopConversationPane.ets',
  region: 'entry/src/main/ets/desktop/DesktopConversationRegionSurface.ets',
  interaction: 'entry/src/main/ets/desktop/DesktopInteractionPane.ets'
};
const read = (key) => fs.readFileSync(path.join(root, files[key]), 'utf8');
const source = {
  workspace: read('workspace'),
  pane: read('pane'),
  region: read('region'),
  interaction: read('interaction')
};

function slice(text, startNeedle, endNeedle, label) {
  const start = text.indexOf(startNeedle);
  assert.ok(start >= 0, `找不到锚点起点：${label || startNeedle}`);
  const end = text.indexOf(endNeedle, start);
  assert.ok(end > start, `找不到锚点终点：${label || endNeedle}`);
  return text.slice(start, end);
}

function validate(input) {
  const errors = [];
  const need = (condition, message) => { if (!condition) errors.push(message); };
  const { workspace, pane, region, interaction } = input;

  // ── 1. 工作台：真实清单口径（不臆造）────────────────────────────────────────
  need(workspace.includes("@State private compatibleClientPlugins: boolean = false;"),
    'workspace：缺少 compatibleClientPlugins 门禁状态（初始待查，避免首帧抢挂原版面）');
  need(workspace.includes("data.actions.call('pluginManager/listBundles')"),
    'workspace：门禁必须读宿主真实 bundle 清单 pluginManager/listBundles');
  need(workspace.includes('desktopHostItems(result)'),
    'workspace：清单行必须经 desktopHostItems 解析，与 PP / 宿主协议一致');
  const stock = slice(workspace, 'private stockWebBundle(name: string): boolean {', '\n  }', 'stockWebBundle');
  need(stock.includes("'@deepseek-ai/dsh-base'") && stock.includes("'@deepseek-ai/dsh-web-app'"),
    'workspace：stock 核心 bundle（dsh-base / dsh-web-app）必须排除，否则零第三方永远判真');
  const from = slice(workspace, 'private compatibleClientPluginsFrom(result: RpcResult): boolean {',
    '\n  }', 'compatibleClientPluginsFrom');
  need(from.includes("getString(row, 'name')") && from.includes("getBoolean(row, 'enabled') !== true"),
    'workspace：清单判定必须要求 row.enabled === true');
  need(from.includes("(getString(row, 'availability') ?? '') === 'missing'"),
    'workspace：missing 的 bundle 不可计入（未安装到位的插件不算可贡献）');
  need(workspace.includes('result.ok ? this.compatibleClientPluginsFrom(result) : true'),
    'workspace：清单 RPC 失败必须保守放行（true），不能把未知当零第三方');
  need(workspace.includes('.catch((): void => {') &&
    slice(workspace, 'private refreshCompatibleClientPlugins(): void {', '\n  }', 'refresh').includes('this.acceptCompatibleClientPlugins(true);'),
    'workspace：清单 RPC 异常同样必须保守放行（true）');
  need(workspace.includes('generation !== this.compatibleClientPluginsGeneration || this.data !== data || this.hostUrl !== host'),
    'workspace：清单查询必须带代数 + data/host 校验，旧响应不得回写新宿主');

  // ── 2. 工作台：零第三方硬门禁（整页宿主全部不挂）────────────────────────────
  const bootstrap = slice(workspace, 'private pluginCatalogBootstrapNeeded(): boolean {', '\n  }', 'bootstrap');
  need(bootstrap.includes('if (!this.compatibleClientPlugins) { return false; }'),
    'workspace：零第三方时 PluginCatalogBootstrap（设置目录整页面）必须不挂载');
  need(bootstrap.includes('if (!this.ready || this.hostUrl.length === 0) { return false; }\n' +
    "    return this.settingsOpen || (this.pluginCatalogBootstrapArmed && !this.pluginCatalogBootstrapDone);"),
    'workspace：bootstrap 原有启动闸 / 收尾 / 设置壳常驻语义不得丢失');
  need(workspace.includes('if (this.ready && this.pageVisible && !this.settingsOpen && this.compatibleClientPlugins) {'),
    'workspace：整壳探针 / 整壳投影层必须带 compatibleClientPlugins 硬门禁（本文件应有两处）');
  need((workspace.match(/if \(this\.ready && this\.pageVisible && !this\.settingsOpen && this\.compatibleClientPlugins\) \{/g) ?? []).length === 2,
    'workspace：ShellSlotRegistryProbe 与 ShellSlotProjectionLayer 两处都要门禁');
  const footer = slice(workspace, 'private sidebarFooterVisible(): boolean {', '\n  }', 'sidebarFooterVisible');
  need(footer.includes('if (!this.compatibleClientPlugins) { return false; }'),
    'workspace：零第三方时侧栏页脚整页 ArkWeb 不得挂载');
  need(footer.includes('return this.hostUrl.length > 0 && !this.sidebarCollapsed &&'),
    'workspace：页脚原有 hostUrl / 折叠保护不得回退');
  need(workspace.includes('if (this.compatibleClientPlugins && this.rowProjectionRect(this.rowProjectionTarget()).width > 0) {'),
    'workspace：侧栏行投影整页宿主也必须受零第三方门禁');
  need(workspace.includes('if (this.sidebarFooterVisible()) {\n        this.SidebarFooterLayer()\n      }') &&
    workspace.includes('if (this.pluginCatalogBootstrapNeeded()) {\n        this.PluginCatalogBootstrap()\n      }'),
    'workspace：既有挂载调用锚点必须保留');

  // ── 3. 恢复：插件安装 / 启停 / 换宿主 / 回前台 ─────────────────────────────
  need(workspace.includes('this.rearmSidebarSlotProbe();\n        // R25-7：清单变化（安装 / 启停 / 卸载）重查零第三方硬门禁，装完插件立即恢复原版表面。\n        this.refreshCompatibleClientPlugins();'),
    'workspace：onPluginManagerChanged 必须重查门禁（插件启用 / 停用后能恢复）');
  const show = slice(workspace, 'onPageShow(): void {', '\n  }', 'onPageShow');
  need(show.includes('this.refreshCompatibleClientPlugins();'),
    'workspace：回前台补查门禁，后台期间插件变化不漏');
  const hostChanged = slice(workspace, 'private onHostChanged(): void {', '\n  }', 'onHostChanged');
  need(hostChanged.includes('this.resetCompatibleClientPlugins();'),
    'workspace：换宿主必须作废旧门禁读数，避免旧宿主结论粘到新宿主');
  const accept = slice(workspace, 'private acceptCompatibleClientPlugins(next: boolean): void {', '\n  }', 'acceptCompatible');
  need(accept.includes('this.shellSlotModes = \'\';') && accept.includes('this.sidebarSlotHits = [];') &&
    accept.includes('this.sidebarPanelSlots = [];') && accept.includes('this.releaseShellInspector(false);'),
    'workspace：门禁翻假时必须撤回旧贡献清单 / 页脚高度 / 检查器，不能留残影');
  need(workspace.includes('pluginCompatible: this.compatibleClientPlugins,') &&
    workspace.includes('pageVisible: this.pageActive && this.pageVisible,'),
    'workspace：必须把门禁与真实页面可见性透传给会话面板');

  // ── 4. 会话面：零第三方不挂 conversation 整页宿主 + 原生兜底不回退 ─────────────
  need(pane.includes("@Prop @Watch('pluginCompatibleChanged') pluginCompatible: boolean = false;"),
    'pane：缺少 pluginCompatible 门禁 prop（含 watch，翻假撤回 / 翻真恢复）');
  need(pane.includes("@Prop @Watch('composerPluginVisibilityChanged') pageVisible: boolean = true;"),
    'pane：缺少 pageVisible prop（含可见性 watch，整域探针可见性门控）');
  const trajectory = slice(pane, 'private trajectoryPluginAvailable(): boolean {', '\n  }', 'trajectory');
  need(trajectory.includes('return this.pluginCompatible && this.showTrajectory && this.sessionId.length > 0 &&') &&
    trajectory.includes("(this.snapshot?.sessionId ?? '') === this.sessionId") &&
    trajectory.includes("desktopNativePluginTarget(this.pluginLaunchUrl).length > 0"), 'pane：轨迹视图需要第三方插件和有效会话');
  const compatChanged = slice(pane, 'private pluginCompatibleChanged(): void {', '\n  }', 'pluginCompatibleChanged');
  need(compatChanged.includes('this.pluginEpochChanged();') && compatChanged.includes('this.regionHeaderReady = false;') &&
    compatChanged.includes('this.regionBodyMounted = false;') && compatChanged.includes('this.trajectoryPluginReady = false;'),
    'pane：门禁翻假必须清掉逐槽 / 整域 / 轨迹结论，交还原生');
  need(pane.includes('return this.pluginCompatible && !this.embedded && this.sessionId.length > 0 &&'),
    'pane：conversation-node 1vp 探针（userNodeProbeAvailable）必须受门禁');
  need(pane.includes('if (this.pluginCompatible && !this.embedded && !this.pluginToolsOpen && !this.transcriptScrolling && this.pluginLaunchUrl.length > 0 &&'),
    'pane：conversation-header 整域探针必须受门禁');
  need((pane.match(/pageVisible: this\.pageVisible, pluginEpoch: this\.pluginEpoch,/g) ?? []).length === 2,
    'pane：header / body 两块整域面都要接 pageVisible 与 pluginEpoch（启停立即重探）');
  need(pane.includes('if (this.inputOverlaySurfaceMounted && (!this.embedded || this.pageVisible) && this.pluginLaunchUrl.length > 0 && this.sessionId.length > 0 &&\n' +
    '        this.composerControlsVisible() && !this.pluginToolsOpen && this.pluginCompatible) {'),
    'pane：透明 input-overlay 整页宿主必须受门禁（含嵌入面可见性）');
  need(pane.includes('if (this.composerSeatSurfaceMounted && this.pluginLaunchUrl.length > 0 && this.sessionId.length > 0 &&\n' +
    '        this.composerControlsVisible() && !this.showTrajectory && (!this.embedded || this.pageVisible) && !this.pluginToolsOpen &&\n' +
    '        this.pluginCompatible) {'),
    'pane：composer-seats 整页宿主必须受门禁（含嵌入面可见性）');
  need(pane.includes('if (this.pluginCompatible && this.showsHeroFrameSurface()) {'),
    'pane：新会话 hero-frame 整页宿主必须受门禁');
  const triggerBlock = slice(pane, "if (this.palette === 'reference' && this.referenceToken !== undefined && this.sessionId.length > 0 &&",
    "if (this.palette === 'commands'", 'input-trigger block');
  need(triggerBlock.includes('this.pluginLaunchUrl.length > 0 && this.pluginCompatible) {') &&
    triggerBlock.includes('hiddenProbeSurface: true,'),
    'pane：input-trigger 0×0 探针必须受门禁，且保留 hiddenProbeSurface 隐藏读屏 / 焦点语义');
  need(pane.includes('pluginCompatible: this.pluginCompatible,'),
    'pane：必须向 DesktopInteractionPane 透传门禁');

  // ── 5. 交互面：零第三方时审批 / 计划审阅只有原生，无整页宿主 ─────────────────
  need(interaction.includes("@Prop @Watch('pluginCompatibleChanged') pluginCompatible: boolean = true;"),
    'interaction：缺少 pluginCompatible prop（含 watch）');
  const plan = slice(interaction, 'DESKTOP_NATIVE_PLUGIN_MODE_PLAN_REVIEW_ACTIONS', '\n', 'plan review mount').slice(0, 600);
  need(interaction.includes('if (this.pluginCompatible && this.pluginLaunchUrl.length > 0 && (this.request?.sessionId ?? \'\').length > 0) {'),
    'interaction：计划评审动作条整页宿主必须受门禁');
  need(interaction.includes('if (this.pluginCompatible && this.pluginLaunchUrl.length > 0 && this.request.sessionId.length > 0) {'),
    'interaction：审批卡整页宿主必须受门禁');
  need(interaction.includes('if (!this.pluginApprovalReady) {'),
    'interaction：原生审批卡兜底路径不得被门禁破坏（无插件宿主时必须走原生）');
  const iCompat = slice(interaction, 'private pluginCompatibleChanged(): void {', '\n  }', 'interactionCompatChanged');
  need(iCompat.includes('this.pluginApprovalReady = false;') && iCompat.includes('this.pluginApprovalHeight = 0;') &&
    iCompat.includes('this.pluginPlanActionsRegistered = false;') && iCompat.includes('this.pluginPlanActionsHeight = 0;'),
    'interaction：门禁翻假必须撤掉宿主高度占位并退回原生');
  void plan;

  // ── 6. 整域面：可见性停轮询 / 稳态退避 / 清单变化立即重探 ─────────────────────
  need(region.includes('const REGION_IDLE_MS: number = 4000;') && region.includes('const REGION_STABLE_ROUNDS: number = 3;'),
    'region：缺少 4s 稳态退避常量（与 NativeSurface POLL_IDLE_MS 同档）');
  need(region.includes("@Prop @Watch('onPageVisibleChanged') pageVisible: boolean = true;"),
    'region：缺少 pageVisible prop + watch（不可见停脚本 / 回前台补拍）');
  need(region.includes("@Prop @Watch('reload') pluginEpoch: number = 0;"),
    'region：缺少 pluginEpoch prop（插件启停后立即重探，不等 4s 心跳）');
  const visibleChanged = slice(region, 'private onPageVisibleChanged(): void {', '\n  }', 'onPageVisibleChanged');
  need(visibleChanged.includes('this.stopPolling();') && visibleChanged.includes('this.poll();') &&
    visibleChanged.includes('this.navigate();'),
    'region：可见性切换必须停轮询，回前台补导航 / 补拍');
  const pollBody = slice(region, 'private poll(): void {', '\n  }', 'poll');
  const guardIndex = pollBody.indexOf('if (!this.pageVisible) {');
  const scriptIndex = pollBody.indexOf('this.controller.runJavaScript(script)');
  need(guardIndex >= 0 && scriptIndex > guardIndex,
    'region：不可见时必须在 runJavaScript(snapshotScript) 之前返回（零贡献 / 不可见停脚本）');
  need(pollBody.includes('if (this.stableRounds >= REGION_STABLE_ROUNDS) {') &&
    (pollBody.match(/this\.pollTimer = setTimeout\(\(\): void => \{ this\.poll\(\); \}, REGION_IDLE_MS\);/g) ?? []).length === 2 &&
    pollBody.includes('this.pollTimer = setTimeout((): void => { this.poll(); }, this.visible ? REGION_SETTLE_MS : REGION_POLL_MS);'),
    'region：稳态退避到 4s，且变化 / 未就绪时回到既有自适应节奏');
  need(pollBody.includes("this.report(ready, ready ? snapshot.slot : '', ready ? snapshot.plugin : '');"),
    'region：必须保留既有 snapshot 上报锚点');
  need(region.includes('return this.visible && this.target.length > 0;') &&
    region.includes(".focusable(this.pageActive())") && region.includes(".tabIndex(this.pageActive() ? 0 : -1)") &&
    region.includes(".accessibilityLevel(this.pageActive() ? 'auto' : 'no-hide-descendants')"),
    'region：R23/R24 焦点 / Tab / 读屏隐藏语义不得回退');
  need(!region.includes('.enabled('),
    'region：严禁 enabled(false) 冻结 ArkWeb（R24-11 已移除 enabled 门控）');
  const reload = slice(region, 'private reload(): void {', '\n  }', 'reload');
  need(reload.includes('this.stableRounds = 0;') && reload.includes('&& this.pageVisible) {'),
    'region：重载要清稳定拍数，隐藏态不发起无意义导航');
  const pageBegin = slice(region, '.onPageBegin((_event: OnPageBeginEvent): void => {', '})', 'onPageBegin');
  need(pageBegin.includes('this.stableRounds = 0;'),
    'region：文档切换必须重置稳定拍数');

  // ── 7. 安全 / 权限：不新增代理 / 不放行跨源 / 不降低 Web 权限 ────────────────
  for (const [name, text] of Object.entries(input)) {
    for (const banned of ['javaScriptProxy(', 'setWebDebuggingAccess', 'onInterceptRequest', 'allowWindowOpenMethod(true)']) {
      need(!text.includes(banned), `${name}：不得新增 ${banned}（R25-7 不新增页面事件桥 / JS 代理）`);
    }
  }
  need(region.includes('return parsed.origin === this.origin;') && region.includes('if (!this.alive || !this.acceptDocument(event.url)) {'),
    'region：整域文档必须继续只接受同源 http(s) 主帧（不得放行跨源）');
  need(region.includes('.fileAccess(false)') && region.includes('.mixedMode(MixedMode.None)') &&
    region.includes('.databaseAccess(false)') && region.includes('.geolocationAccess(false)') &&
    region.includes('.multiWindowAccess(false)') && region.includes('incognitoMode: true') &&
    region.includes('.onPermissionRequest((event: OnPermissionRequestEvent): void => { event.request.deny(); })'),
    'region：既有 ArkWeb 权限边界（fileAccess/mixedMode/database/geo/multiWindow/incognito/权限拒绝）不得放松');

  return errors;
}

const current = validate(source);
if (current.length > 0) {
  console.error('check-zero-thirdparty-surfaces-r25 失败：');
  for (const error of current) console.error('  - ' + error);
  process.exit(1);
}
console.log('check-zero-thirdparty-surfaces-r25: 通过（零第三方不挂整页宿主 / 零贡献零轮询 / 可恢复 / 权限焦点不回退）');

if (process.argv.includes('--self-test')) {
  const expectRed = (label, mutate, pattern) => {
    const mutated = { ...source };
    const before = JSON.stringify(source);
    mutate(mutated);
    assert.notEqual(JSON.stringify(mutated), before, `self-test 变异未命中：${label}`);
    const errors = validate(mutated);
    assert.ok(errors.length > 0, `self-test 必须判红：${label}`);
    if (pattern) {
      assert.ok(errors.some((error) => pattern.test(error)), `self-test 失败原因不符：${label} -> ${errors.join(' | ')}`);
    }
  };
  const replaceOnce = (text, from, to) => {
    assert.ok(text.includes(from), `self-test 锚点缺失：${from}`);
    return text.replace(from, to);
  };

  // 旧零第三方仍挂：门禁条件被拿掉 → 判红
  expectRed('旧零第三方仍挂（整壳探针无条件挂载）', (m) => {
    m.workspace = replaceOnce(m.workspace,
      'if (this.ready && this.pageVisible && !this.settingsOpen && this.compatibleClientPlugins) {',
      'if (this.ready && this.pageVisible && !this.settingsOpen) {');
  }, /两处都要门禁|整壳探针/);
  expectRed('旧零第三方仍挂（页脚无条件挂载）', (m) => {
    m.workspace = replaceOnce(m.workspace,
      'if (!this.compatibleClientPlugins) { return false; }\n    return this.hostUrl.length > 0 && !this.sidebarCollapsed &&',
      'return this.hostUrl.length > 0 && !this.sidebarCollapsed &&');
  }, /侧栏页脚/);
  expectRed('旧零第三方仍挂（bootstrap 不再受闸）', (m) => {
    m.workspace = replaceOnce(m.workspace,
      '// R25-7：已知没有任何可贡献的原版客户端插件时，自举目录面（整页 ArkWeb）与轮询一律不启动。\n    if (!this.compatibleClientPlugins) { return false; }\n',
      '');
  }, /PluginCatalogBootstrap/);
  expectRed('旧零第三方仍挂（会话整域探针）', (m) => {
    m.pane = replaceOnce(m.pane,
      'if (this.pluginCompatible && !this.embedded && !this.pluginToolsOpen && !this.transcriptScrolling && this.pluginLaunchUrl.length > 0 &&',
      'if (!this.embedded && !this.pluginToolsOpen && !this.transcriptScrolling && this.pluginLaunchUrl.length > 0 &&');
  }, /conversation-header/);
  expectRed('无插件轨迹页不挂载透明面', (m) => {
    m.pane = replaceOnce(m.pane, 'return this.pluginCompatible && this.showTrajectory &&', 'return this.showTrajectory &&');
  }, /轨迹视图需要第三方插件/);
  expectRed('缺少 pageVisible prop 可见性门控', (m) => {
    m.pane = replaceOnce(m.pane,
      "@Prop @Watch('composerPluginVisibilityChanged') pageVisible: boolean = true;",
      '');
  }, /pageVisible prop/);
  expectRed('旧零第三方仍挂（透明 input-overlay 不受门禁）', (m) => {
    m.pane = replaceOnce(m.pane,
      'if (this.inputOverlaySurfaceMounted && (!this.embedded || this.pageVisible) && this.pluginLaunchUrl.length > 0 && this.sessionId.length > 0 &&\n' +
      '        this.composerControlsVisible() && !this.pluginToolsOpen && this.pluginCompatible) {',
      'if (this.inputOverlaySurfaceMounted && (!this.embedded || this.pageVisible) && this.pluginLaunchUrl.length > 0 && this.sessionId.length > 0 &&\n' +
      '        this.composerControlsVisible() && !this.pluginToolsOpen) {');
  }, /input-overlay/);
  expectRed('旧零第三方仍挂（composer-seats 不受门禁）', (m) => {
    m.pane = replaceOnce(m.pane,
      'if (this.composerSeatSurfaceMounted && this.pluginLaunchUrl.length > 0 && this.sessionId.length > 0 &&\n' +
      '        this.composerControlsVisible() && !this.showTrajectory && (!this.embedded || this.pageVisible) && !this.pluginToolsOpen &&\n' +
      '        this.pluginCompatible) {',
      'if (this.composerSeatSurfaceMounted && this.pluginLaunchUrl.length > 0 && this.sessionId.length > 0 &&\n' +
      '        this.composerControlsVisible() && !this.showTrajectory && (!this.embedded || this.pageVisible) && !this.pluginToolsOpen) {');
  }, /composer-seats/);
  expectRed('旧零第三方仍挂（审批宿主）', (m) => {
    m.interaction = replaceOnce(m.interaction,
      'if (this.pluginCompatible && this.pluginLaunchUrl.length > 0 && this.request.sessionId.length > 0) {',
      'if (this.pluginLaunchUrl.length > 0 && this.request.sessionId.length > 0) {');
  }, /审批卡/);

  // 旧无贡献仍轮询：拿掉可见性早退 / 拿掉稳态退避 → 判红
  expectRed('旧无贡献仍轮询（不可见仍发 snapshotScript）', (m) => {
    m.region = replaceOnce(m.region,
      '// R25-7：不可见时不发 snapshotScript；恢复可见由 onPageVisibleChanged 重新起拍。\n    if (!this.pageVisible) {\n      return;\n    }\n',
      '');
  }, /不可见/);
  expectRed('旧无贡献仍轮询（固定 1200ms 心跳不退避）', (m) => {
    m.region = replaceOnce(m.region,
      'this.pollTimer = setTimeout((): void => { this.poll(); }, REGION_IDLE_MS);',
      'this.pollTimer = setTimeout((): void => { this.poll(); }, REGION_SETTLE_MS);');
  }, /稳态退避/);
  expectRed('旧无贡献仍轮询（缺页可见性透传）', (m) => {
    m.workspace = replaceOnce(m.workspace,
      'pageVisible: this.pageActive && this.pageVisible,',
      '');
  }, /透传/);

  // 旧停用后不能恢复：拿掉重查 / watch / 占位清理 → 判红
  expectRed('旧停用后不能恢复（插件清单变化不重查）', (m) => {
    m.workspace = replaceOnce(m.workspace,
      'this.refreshCompatibleClientPlugins();\n        hilog.info(0x0D5A',
      'hilog.info(0x0D5A');
  }, /onPluginManagerChanged/);
  expectRed('旧停用后不能恢复（缺 watch）', (m) => {
    m.pane = replaceOnce(m.pane,
      "@Prop @Watch('pluginCompatibleChanged') pluginCompatible: boolean = false;",
      '@Prop pluginCompatible: boolean = false;');
  }, /pluginCompatible/);
  expectRed('旧停用后不能恢复（审批宿主高度占位不清）', (m) => {
    m.interaction = replaceOnce(m.interaction,
      'if (this.pluginApprovalHeight !== 0) { this.pluginApprovalHeight = 0; }',
      '');
  }, /占位/);
  expectRed('旧停用后不能恢复（旧贡献清单残留）', (m) => {
    m.workspace = replaceOnce(m.workspace,
      "this.compatibleClientPlugins = next;\n    // R38-1：真实第三方兼容清单为真 -> 空闲 1.2s 后 opacity(0) 预挂同一 R37 overlay。\n    if (next) { this.scheduleSettingsOverlayPrewarm(); }\n    if (next) { return; }\n    this.shellSlotModes = '';",
      'this.compatibleClientPlugins = next;\n    if (next) { this.scheduleSettingsOverlayPrewarm(); }\n    if (next) { return; }');
  }, /撤回/);

  // 旧权限回退：跨源放行 / 新增 JS 代理 → 判红
  expectRed('旧权限回退（跨源主帧放行）', (m) => {
    m.region = replaceOnce(m.region,
      'return parsed.origin === this.origin;',
      'return true;');
  }, /同源/);
  expectRed('旧权限回退（新增 JS 代理）', (m) => {
    m.workspace = m.workspace + "\n// javaScriptProxy(spy)\n";
  }, /javaScriptProxy/);
  expectRed('旧权限回退（放行 fileAccess）', (m) => {
    m.region = replaceOnce(m.region, '.fileAccess(false)', '.fileAccess(true)');
  }, /权限边界/);

  // 旧焦点回退：隐藏探针焦点 / 读屏语义被破坏 → 判红
  expectRed('旧焦点回退（pageActive 恒真）', (m) => {
    m.region = replaceOnce(m.region,
      'return this.visible && this.target.length > 0;',
      'return true;');
  }, /焦点/);
  expectRed('旧焦点回退（input-trigger 隐藏探针曝光）', (m) => {
    m.pane = replaceOnce(m.pane,
      'mode: DESKTOP_NATIVE_PLUGIN_MODE_INPUT_TRIGGER, hiddenProbeSurface: true,',
      'mode: DESKTOP_NATIVE_PLUGIN_MODE_INPUT_TRIGGER, hiddenProbeSurface: false,');
  }, /hiddenProbeSurface/);

  console.log('check-zero-thirdparty-surfaces-r25 --self-test: 通过（旧挂载 / 旧轮询 / 不恢复 / 旧权限 / 焦点回退 全部判红）');
}