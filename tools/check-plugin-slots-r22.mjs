#!/usr/bin/env node
/**
 * 门禁 R22-3（插件槽位 pluginEpoch / 空探针锁死 / 刷新播报过密）：
 *
 * 1. pluginEpoch 贯通：
 *    · `DesktopPluginManagerSlot` 接受并监听 `pluginEpoch`，槽位/探针随清单变化作废旧高度 /
 *      失败结论并透传给 `DesktopNativePluginSurface.pluginEpoch`；
 *    · `DesktopPluginsPane` 在目录签名（启用/安装/版本/可用性）变化时推进 `slotPluginEpoch`
 *      并作废 item/bundle 探针结论与 epoch（旧迟到回报 reject、探针重探），所有槽位调用点都传
 *      `pluginEpoch: this.slotPluginEpoch`；
 *    · `DesktopNativePluginSurface` 保留既有防抖重载并补：槽位面加载途中清单变化 → 就绪后整轮重载。
 * 2. 探针空 / 加载态不锁死：
 *    · `applyManagerSlotSnapshot` 对探针的 empty / pending / detail-missing 软处理，不回调失败；
 *    · 宿主快照脚本按 `[data-plugin-loading]` / inert 把加载期空结果折算为 pending（不改 client.js）；
 *    · `acceptFailure` 对 probeOnly 软态只回报无贡献、不落 error 不收面；非探针真实失败仍退兜底。
 * 3. 刷新播报节流：
 *    · 扫描进度四分位节流（8 个插件不再 0/N..N/N 逐条排队），保留最终成功/失败/总数与结果播报；
 *    · “正在读取插件…”只在用户手动刷新时播报一次，自动目录刷新不播。
 *    · R289 允许第三条受控一次性只读目录槽（managerTabsOnly + probeOnly、空 target、1vp 非焦点、
 *      读取态 / 超时 / token 单次门控）；item / bundle 两条原有探针与 probeOnly 精确计数不放宽。
 * 4. 保留 R20 探针退出焦点/读屏树 + 确认后卸载、R18 `.id`、R21-2 暗色 / 焦点环。
 *
 * 用法：node tools/check-plugin-slots-r22.mjs [--self-test]
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  slot: 'entry/src/main/ets/desktop/DesktopPluginManagerSlot.ets',
  surface: 'entry/src/main/ets/desktop/DesktopNativePluginSurface.ets',
  pane: 'entry/src/main/ets/desktop/DesktopPluginsPane.ets',
};

function slice(text, start, ends) {
  const from = text.indexOf(start);
  if (from < 0) return undefined;
  let to = text.length;
  for (const end of ends) {
    const at = text.indexOf(end, from + start.length);
    if (at >= 0 && at < to) to = at;
  }
  return text.slice(from, to);
}

function countOf(text, needle) {
  if (!needle) return 0;
  return text.split(needle).length - 1;
}

/** 纯判定：t = { slot, surface, pane }（可传变异文本）。 */
export function judge(t) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push(msg); };
  const slot = (t.slot ?? '').replace(/\r\n/g, '\n');
  const surface = (t.surface ?? '').replace(/\r\n/g, '\n');
  const pane = (t.pane ?? '').replace(/\r\n/g, '\n');
  need(slot.length > 0, '✗ 缺少 DesktopPluginManagerSlot.ets');
  need(surface.length > 0, '✗ 缺少 DesktopNativePluginSurface.ets');
  need(pane.length > 0, '✗ 缺少 DesktopPluginsPane.ets');

  // ── 1. pluginEpoch 贯通 ──────────────────────────────────────────────────
  {
    need(slot.includes("@Prop @Watch('pluginEpochChanged') pluginEpoch: number = 0;"),
      '✗ slot：缺少 pluginEpoch 属性 / watch（旧实现槽位不随清单刷新）');
    const body = slice(slot, 'private surfaceBody() {', ['/** 量到内容后']);
    need(body !== undefined, '✗ slot：找不到 surfaceBody()');
    if (body !== undefined) {
      need(body.includes('pluginEpoch: this.pluginEpoch,'),
        '✗ slot：surfaceBody 未把 pluginEpoch 透传给 DesktopNativePluginSurface');
    }
    const epochHandler = slice(slot, 'private pluginEpochChanged(): void {', ['/** 上一次已上报的探针结论']);
    need(epochHandler !== undefined, '✗ slot：缺少 pluginEpochChanged()');
    if (epochHandler !== undefined) {
      for (const anchor of ['this.clearTimeout();', 'this.slotHeight = 0;', "this.error = '';",
        'this.reportContribution(false);', 'this.armTimeout();']) {
        need(epochHandler.includes(anchor), `✗ slot：pluginEpochChanged 未作废旧轮状态（缺 ${anchor}）`);
      }
    }

    need(pane.includes('@State private slotPluginEpoch: number = 0;'),
      '✗ pane：缺少 slotPluginEpoch 状态（旧实现插件启停/升级后槽位不重载）');
    need(pane.includes('private syncSlotPluginEpoch(): void {'),
      '✗ pane：缺少 syncSlotPluginEpoch()（目录签名变化未推进槽位代号）');
    const sync = slice(pane, 'private syncSlotPluginEpoch(): void {', ['private showingMore()']);
    need(sync !== undefined, '✗ pane：找不到 syncSlotPluginEpoch 方法体');
    if (sync !== undefined) {
      need(sync.includes('next !== this.slotCatalogSignature'), '✗ pane：未按目录签名变化判定推进');
      need(sync.includes('this.slotPluginEpoch += 1;'), '✗ pane：目录变化未推进 slotPluginEpoch');
      need(sync.includes('this.invalidateContributionProbes();'), '✗ pane：目录变化未作废探针结论');
    }
    need(pane.includes('this.syncSlotPluginEpoch();'),
      '✗ pane：acceptCatalog 未调用 syncSlotPluginEpoch（新清单落盘后槽位不刷新）');
    const acceptCatalog = slice(pane, 'private acceptCatalog(', ['private async loadMarketSources(']);
    need(acceptCatalog !== undefined && acceptCatalog.includes('this.syncSlotPluginEpoch();'),
      '✗ pane：acceptCatalog 未在插件清单替换后同步槽位代号');
    const invalidate = slice(pane, 'private invalidateContributionProbes(): void {', ['private syncSlotPluginEpoch()']);
    need(invalidate !== undefined, '✗ pane：缺少 invalidateContributionProbes()');
    if (invalidate !== undefined) {
      for (const anchor of ["this.itemContributionScope = '';", 'this.itemContributionEpoch += 1;',
        "this.bundleContributionScope = '';", 'this.bundleContributionEpoch += 1;']) {
        need(invalidate.includes(anchor), `✗ pane：invalidateContributionProbes 未作废旧探针结论（缺 ${anchor}）`);
      }
    }
    const slotCalls = countOf(pane, 'DesktopPluginManagerSlot({');
    const epochPassed = countOf(pane, 'pluginEpoch: this.slotPluginEpoch');
    need(slotCalls > 0 && epochPassed === slotCalls,
      `✗ pane：所有槽位调用点都要透传 pluginEpoch（实际 ${epochPassed}/${slotCalls}）`);

    need(surface.includes('private managerSlotReloadPending: boolean = false;'),
      '✗ surface：缺少槽位面加载期 epoch 待重载标记');
    const surfEpoch = slice(surface, 'private pluginEpochChanged(): void {', ['private menuTargetChanged()']);
    need(surfEpoch !== undefined, '✗ surface：缺少 pluginEpochChanged()');
    if (surfEpoch !== undefined) {
      need(surfEpoch.includes('if (this.alive && this.managerSlotMode() && !this.readyDoc) {') &&
        surfEpoch.includes('this.managerSlotReloadPending = true;'),
        '✗ surface：槽位面加载途中清单变化未登记就绪后重载');
      need(surfEpoch.includes('if (!this.alive || !this.readyDoc) { return; }\n    if (this.pluginReloadTimer !== -1)'),
        '✗ surface：既有防抖重载门控回退');
    }
    const activate = slice(surface, 'private activateSurfaceDocument(initial: string = \'\'): void {', ['this.cancelSurfaceHandshake();']);
    need(activate !== undefined && activate.includes('if (this.managerSlotMode() && this.managerSlotReloadPending) {') &&
      activate.includes('this.restart();'),
      '✗ surface：activateSurfaceDocument 未在就绪时按新清单重启旧文档');
  }

  // ── 2. 探针 empty / loading 不锁死，真实失败不吞 ─────────────────────────
  {
    const apply = slice(surface, 'private applyManagerSlotSnapshot(snapshot: DesktopNativePluginSnapshot): void {',
      ['private fileActionsMode(): boolean {']);
    need(apply !== undefined, '✗ surface：找不到 applyManagerSlotSnapshot()');
    if (apply !== undefined) {
      need(apply.includes('const softProbe: boolean = this.managerSlotProbe &&') &&
        apply.includes("reason === 'plugin-manager-slot-empty'") &&
        apply.includes("reason === 'plugin-manager-slot-detail-missing'"),
        '✗ surface：探针的 empty / detail-missing 未按软态处理（旧实现回调失败卸载探针后锁死）');
      need(apply.includes("reason.indexOf('plugin-manager-slot-') === 0 && !softProbe &&\n        reason !== 'plugin-manager-slot-pending'"),
        '✗ surface：软态仍会走 onManagerSlotFailure（真实失败与软态未区分）');
      need(apply.includes("reason !== 'plugin-manager-slot-empty'") &&
        apply.includes("!(this.managerSlotProbe && reason === 'plugin-manager-slot-detail-missing')"),
        '✗ surface：ready 分支探针 detail-missing 未软处理');
    }
    need(surface.includes("querySelector('[data-plugin-loading]')") &&
      surface.includes("loadingPanel = managerPanels[0].querySelector('[data-plugin-loading]') ||") &&
      surface.includes("managerPanels[0].closest('[inert]') ||"),
      '✗ surface：宿主快照脚本缺少 [data-plugin-loading] / inert 的加载期 pending 守卫');
    need(surface.includes("value.error = 'plugin-manager-slot-pending';"),
      '✗ surface：加载期空结果未折算为 pending');

    const acceptFailure = slice(slot, 'private acceptFailure(reason: string): void {', ['/** 探测期先显示原生兜底']);
    need(acceptFailure !== undefined, '✗ slot：缺少 acceptFailure()');
    if (acceptFailure !== undefined) {
      need(acceptFailure.includes('const softProbe: boolean = this.probeOnly &&') &&
        acceptFailure.includes("reason === 'plugin-manager-slot-empty'") &&
        acceptFailure.includes("reason === 'plugin-manager-slot-pending'") &&
        acceptFailure.includes("reason === 'plugin-manager-slot-detail-missing'"),
        '✗ slot：probeOnly 的 empty / pending / detail-missing 未按软态处理');
      need(acceptFailure.includes('if (softProbe) {') && acceptFailure.includes('return;'),
        '✗ slot：软态未提前返回（旧实现置 error 后 mounted=false 卸载探针锁死）');
      need(acceptFailure.includes("(reason === 'plugin-manager-slot-empty' && !this.fallbackOnEmpty)"),
        '✗ slot：非探针空态兜底 / 真实失败判定被削弱');
      need(acceptFailure.includes("this.error !== reason") && acceptFailure.includes('this.error = reason;'),
        '✗ slot：真实失败不再落 error');
    }
    need(slot.includes('const PLUGIN_MANAGER_SLOT_TIMEOUT_MS: number = 45000;') &&
      slot.includes("this.error = 'plugin-manager-slot-timeout';"),
      '✗ slot：探针 / 槽位的超时有界兜底丢失');

    // R20 去重 / a11y 不得回退
    need(pane.includes('if (!this.itemHasContribution(request.scope)) {'),
      '✗ pane：item 探针确认有贡献后仍常驻（R20 去重回退）');
    need(pane.includes('if (!this.bundleHasContribution(request.scope)) {'),
      '✗ pane：bundle 合并探针确认后不卸载（R20 去重回退）');
    need(countOf(pane, 'probeOnly: true') === 3,
      `✗ pane：probeOnly 探针应恰为 item / bundle 两条 + 一次性只读目录槽一条（实际 ${countOf(pane, 'probeOnly: true')} 处）`);
    const itemProbe = slice(pane, 'private BasicSettingsDetail() {', ['private bundleComponentState(']);
    const bundleProbe = slice(pane, 'private BundleContributionProbe() {', ['@Builder\n  private BundleOverview() {']);
    need(itemProbe !== undefined && countOf(itemProbe, 'probeOnly: true') === 1 &&
      bundleProbe !== undefined && countOf(bundleProbe, 'probeOnly: true') === 1,
      '✗ pane：item / bundle 两条原有合并探针的 probeOnly 数量必须各自恰为 1');
    const directoryRead = slice(pane, 'private ManagerTabDirectoryRead() {', ['  private PluginPageNavigation() {']);
    need(directoryRead !== undefined, '✗ pane：缺少 R289 一次性只读目录槽 ManagerTabDirectoryRead()');
    if (directoryRead !== undefined) {
      need(countOf(directoryRead, 'DesktopPluginManagerSlot({') === 1 &&
        countOf(directoryRead, 'probeOnly: true') === 1 && countOf(directoryRead, 'managerTabsOnly: true') === 1,
        '✗ pane：一次性只读目录槽必须恰有一条 managerTabsOnly + probeOnly 槽位');
      need(directoryRead.includes('if (this.managerTabReadActive && this.active && this.hasThirdPartyBundles() && this.canManageCatalog()) {'),
        '✗ pane：一次性只读目录槽必须由 managerTabReadActive / active / hasThirdPartyBundles / canManageCatalog 门控');
      need(directoryRead.includes('slot: DESKTOP_PLUGIN_MANAGER_SLOT_TAB,') &&
        directoryRead.includes("target: '',") && directoryRead.includes('optional: true,') &&
        directoryRead.includes('slotEnabled: this.hasThirdPartyBundles() && this.canManageCatalog() && this.surfaceUrl.length > 0,') &&
        directoryRead.includes('slotVisible: this.active && this.managerTabReadActive && this.pluginPageTabsVisible(),') &&
        directoryRead.includes('onManagerTabs: this.managerTabsReadSink()'),
        '✗ pane：一次性只读目录槽丢失空 target / 复合门控 / 可见性 / 带 token 回调锚点');
      need(directoryRead.includes('.width(1).height(1).hitTestBehavior(HitTestMode.None)') &&
        directoryRead.includes(".accessibilityLevel('no-hide-descendants').focusable(false)"),
        '✗ pane：一次性只读目录槽必须是 1vp / 不拦截命中 / 退出读屏与焦点树');
    }
    need(countOf(pane, 'this.ManagerTabDirectoryRead()') === 1 && countOf(pane, 'managerTabsOnly: true') === 1,
      '✗ pane：一次性只读目录槽必须唯一挂载且 managerTabsOnly 只出现一次');
    need(/const MANAGER_TAB_READ_TIMEOUT_MS: number = [1-9]\d*;/.test(pane),
      '✗ pane：一次性只读目录槽缺少有界超时常量 MANAGER_TAB_READ_TIMEOUT_MS');
    const readStop = slice(pane, 'private stopManagerTabRead(): void {', ['private startManagerTabRead(): void {']);
    need(readStop !== undefined && readStop.includes('clearTimeout(this.managerTabReadTimer);') &&
      readStop.includes('this.managerTabReadToken += 1;') && readStop.includes('this.managerTabReadActive = false;'),
      '✗ pane：stopManagerTabRead 未清超时 / 推进 token / 卸载一次性目录槽');
    const readStart = slice(pane, 'private startManagerTabRead(): void {', ['private maybeStartManagerTabRead(): void {']);
    need(readStart !== undefined && readStart.includes('const token = this.managerTabReadToken;') &&
      readStart.includes('this.managerTabReadTimer = setTimeout(') &&
      readStart.includes('if (!this.managerTabReadActive || token !== this.managerTabReadToken) { return; }') &&
      readStart.includes('this.managerTabReadActive = false;') && readStart.includes('}, MANAGER_TAB_READ_TIMEOUT_MS);'),
      '✗ pane：一次性只读目录槽超时未卸载并作废迟到 token');
    const readSink = slice(pane, 'private managerTabsReadSink():', ['/** 当前页是否已有真实 manager 槽可顺带上提目录']);
    need(readSink !== undefined && readSink.includes('const token = this.managerTabReadToken;') &&
      readSink.includes('this.acceptManagerTabs(tabs, host, epoch, session, token);'),
      '✗ pane：managerTabsReadSink 未捕获并透传一次性读取 token');
    need(pane.includes('if (readToken !== 0 && (!this.managerTabReadActive || readToken !== this.managerTabReadToken)) { return; }'),
      '✗ pane：acceptManagerTabs 未校验一次性读取 token（迟到目录会被误采纳）');
    need(pane.includes('if (this.managerTabReadKey === key) { return; }'),
      '✗ pane：一次性只读目录槽缺少同 session+epoch 不重复触发门控（会退化为常驻探针）');
    need(countOf(pane, ".accessibilityLevel('no-hide-descendants').focusable(false)") >= 2,
      '✗ pane：1vp 探针包装缺少退出读屏 / 焦点树标记（R20 回退）');
    need(surface.includes(".accessibilityLevel(this.managerSlotProbe ? 'no-hide-descendants' : 'auto')"),
      '✗ surface：根容器对探针隐藏无障碍子树门控回退');
    need(surface.includes('return !this.managerSlotProbe && this.bodyReady && this.managerSlotHeight > 0 ? HitTestMode.Default : HitTestMode.None;'),
      '✗ surface：webHitTest 探针排除回退');
  }

  // ── 3. 刷新播报节流 / 关键结果与 a11y 保留 ────────────────────────────────
  {
    need(pane.includes('private versionScanProgressDue(completed: number, total: number): boolean {'),
      '✗ pane：缺少扫描进度节流函数（旧实现 0/N..N/N 逐条播报）');
    const due = slice(pane, 'private versionScanProgressDue(completed: number, total: number): boolean {',
      ['/** WebUI `PluginManagerPage.tsx:1841` role=status']);
    need(due !== undefined, '✗ pane：找不到 versionScanProgressDue 方法体');
    if (due !== undefined) {
      need(due.includes('total < 4') && due.includes('Math.floor((completed * 4) / total)') &&
        due.includes('this.versionScanProgressBucket = bucket;'),
        '✗ pane：进度节流未按四分位合并（旧实现每个 completed 都播报）');
    }
    const handler = slice(pane, 'private versionScanStateChanged(): void {', ['private catalogBusyChanged(): void {']);
    need(handler !== undefined, '✗ pane：缺少 versionScanStateChanged()');
    if (handler !== undefined) {
      need(handler.includes('if (!this.versionScanProgressDue(state.completed, state.total)) { return; }'),
        '✗ pane：扫描进度未走节流判定（旧实现逐条入队）');
      need(handler.includes('if (state.scanning) {') && handler.includes("this.announce('version-scan-progress',"),
        '✗ pane：扫描进度播报丢失');
      need(handler.includes("$r('app.string.desktop_plugin_updates_progress')") &&
        handler.includes('[String(state.completed), String(state.total)]'),
        '✗ pane：扫描进度播报缺少 completed / total');
      need(handler.includes('if (!state.finished) { return; }'), '✗ pane：未完成状态也会播报结果');
      need(handler.includes('state.available > 0') &&
        handler.includes("$r('app.string.desktop_plugin_updates_available')") &&
        handler.includes("this.announce('version-scan-result',"),
        '✗ pane：最终结果“有 N 个可更新”丢失');
      need(handler.includes('state.refused > 0') && handler.includes('desktop_plugin_updates_failed'),
        '✗ pane：最终结果“部分检查失败”丢失');
      need(handler.includes('desktop_plugin_updates_current'), '✗ pane：最终结果“全部最新”丢失');
    }
    const busy = slice(pane, 'private catalogBusyChanged(): void {', ['private resourceText(']);
    need(busy !== undefined, '✗ pane：缺少 catalogBusyChanged()');
    if (busy !== undefined) {
      need(busy.includes('if (!this.catalogBusy || !this.announceRefreshLoading) { return; }'),
        '✗ pane：读取目录播报未限手动刷新（旧实现自动刷新也逐次播报）');
    }
    const refresh = slice(pane, 'private async refreshInstalledPlugins(): Promise<void> {', ['private onBundleList(): boolean {']);
    need(refresh !== undefined, '✗ pane：缺少 refreshInstalledPlugins()');
    if (refresh !== undefined) {
      need(refresh.includes('if (!this.catalogBusy && this.host !== undefined) {') &&
        refresh.includes("this.announce('catalog-busy', this.resourceText($r('app.string.desktop_plugin_loading_plugins')));"),
        '✗ pane：手动刷新缺少单次“正在读取插件…”播报');
    }
    const announce = slice(pane, 'private announce(key: string, message: string): void {', ['private announceResource(']);
    need(announce !== undefined, '✗ pane：缺少 announce()');
    if (announce !== undefined) {
      need(announce.includes("new accessibility.EventInfo('announceForAccessibilityNotInterrupt',") &&
        announce.includes('event.textAnnouncedForAccessibility = text;') &&
        announce.includes('accessibility.sendAccessibilityEvent(event)'),
        '✗ pane：announce 无障碍事件实现回退');
    }
    need(pane.includes("@State @Watch('versionScanStateChanged') private versionScanState:") ||
      /@State\s+@Watch\('versionScanStateChanged'\)\s+private versionScanState\s*:/.test(pane),
      '✗ pane：versionScanState 缺少 changed 监听');
  }

  // ── 4. R18 .id / R21-2 暗色 + 焦点环保留 ─────────────────────────────────
  {
    need(pane.includes('.id(DESKTOP_PLUGIN_SHOW_MORE_ID)'), '✗ pane：R18 显式 .id 锚点回退');
    need(pane.includes('.id(SETTINGS_BACK_ID)'), '✗ pane：R18 设置详情返回 .id 锚点回退');
    const retry = slice(slot, "Button($r('app.string.desktop_plugin_manager_slot_retry')", ['onClick((): void => { this.retry(); })']);
    need(retry !== undefined && retry.includes("$r('app.color.desktop_state_business_primary')") &&
      retry.includes('.focusBox(desktopFocusBox()).focusOnTouch(false)'),
      '✗ slot：失败卡重试钮 R21-2 暗色前景 / 焦点环回退');
  }

  return problems;
}

function readAll() {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) {
    const path = join(ROOT, rel);
    if (!existsSync(path)) throw new Error('缺少前置文件：' + path);
    out[key] = readFileSync(path, 'utf8');
  }
  return out;
}

function main() {
  let files;
  try { files = readAll(); } catch (error) { console.error('❌ ' + error.message); process.exit(3); }
  const errors = judge(files);

  if (process.argv.includes('--self-test')) {
    const failures = [];
    let mutationCount = 0;
    if (errors.length > 0) failures.push(...errors);
    const clone = () => ({
      slot: files.slot.replace(/\r\n/g, '\n'),
      surface: files.surface.replace(/\r\n/g, '\n'),
      pane: files.pane.replace(/\r\n/g, '\n'),
    });
    const rep = (value, from, to) => value.split(from).join(to);
    const expectFail = (name, mutated) => {
      mutationCount++;
      const found = judge(mutated);
      if (found.length === 0) {
        failures.push(name);
        console.log(`  FAIL  变异体未被判红：${name}`);
      } else {
        console.log(`  ok    判红：${name} → ${found[0]}`);
      }
    };

    // 旧无 epoch：不传 / 不监听 / 目录变化不推进 / 不重探 / 加载期不重载
    const noSlotProp = clone();
    noSlotProp.slot = rep(noSlotProp.slot, "@Prop @Watch('pluginEpochChanged') pluginEpoch: number = 0;", '');
    expectFail('旧无 epoch：槽位不接受 pluginEpoch', noSlotProp);

    const noSlotPass = clone();
    noSlotPass.slot = noSlotPass.slot.replace('pluginEpoch: this.pluginEpoch,', '');
    expectFail('旧无 epoch：槽位未透传给 Surface', noSlotPass);

    const noSlotReset = clone();
    noSlotReset.slot = noSlotReset.slot.replace(
      `  private pluginEpochChanged(): void {
    this.clearTimeout();
    this.slotHeight = 0;
    this.error = '';
    this.epoch += 1;
    this.reportedMask = 0;
    this.reportContribution(false);
    this.armTimeout();
  }`,
      `  private pluginEpochChanged(): void {
    this.epoch += 1;
  }`);
    expectFail('旧无 epoch：清单变化不作废旧高度 / 探针结论', noSlotReset);

    const noPaneEpoch = clone();
    noPaneEpoch.pane = rep(noPaneEpoch.pane, '@State private slotPluginEpoch: number = 0;', '');
    expectFail('旧无 epoch：Pane 缺 slotPluginEpoch', noPaneEpoch);

    const noBump = clone();
    noBump.pane = rep(noBump.pane, 'this.slotPluginEpoch += 1;', '');
    expectFail('旧无 epoch：目录变化不推进槽位代号', noBump);

    const noInvalidate = clone();
    noInvalidate.pane = noInvalidate.pane.replace(
      '      this.slotPluginEpoch += 1;\n      this.invalidateManagerTabEpoch();\n      this.invalidateContributionProbes();',
      '      this.slotPluginEpoch += 1;\n      this.invalidateManagerTabEpoch();');
    expectFail('旧无 epoch：目录变化不作废探针结论', noInvalidate);

    const oneCallMissing = clone();
    oneCallMissing.pane = oneCallMissing.pane.replace('pluginEpoch: this.slotPluginEpoch,', '');
    expectFail('旧无 epoch：有槽位调用点未传 pluginEpoch', oneCallMissing);

    const noPendingReload = clone();
    noPendingReload.surface = rep(noPendingReload.surface, 'this.managerSlotReloadPending = true;', '');
    expectFail('旧无 epoch：加载途中清单变化不就绪后重载', noPendingReload);

    const noActivateRestart = clone();
    noActivateRestart.surface = noActivateRestart.surface.replace(
      'if (this.managerSlotMode() && this.managerSlotReloadPending) {', 'if (false) {');
    expectFail('旧无 epoch：activateSurfaceDocument 不重启旧文档', noActivateRestart);

    // 旧空探针锁死：empty 走 acceptFailure / 落 error / 缺 loading 守卫
    const oldSurfaceLock = clone();
    oldSurfaceLock.surface = rep(oldSurfaceLock.surface, 'const softProbe: boolean = this.managerSlotProbe &&', 'const softProbe: boolean = false &&');
    expectFail('旧空探针：Surface 把 empty / detail-missing 当失败回调', oldSurfaceLock);

    const oldSlotLock = clone();
    oldSlotLock.slot = rep(oldSlotLock.slot, 'const softProbe: boolean = this.probeOnly &&', 'const softProbe: boolean = false &&');
    expectFail('旧空探针：acceptFailure 置 error 卸载探针锁死', oldSlotLock);

    const noLoadingGuard = clone();
    noLoadingGuard.surface = noLoadingGuard.surface.replace(
      "loadingPanel = managerPanels[0].querySelector('[data-plugin-loading]') ||\n" +
      "                managerPanels[0].closest('[inert]') ||",
      'loadingPanel = null;');
    expectFail('旧空探针：加载期空结果不折算 pending（缺 [data-plugin-loading] 守卫）', noLoadingGuard);

    const noLoadingAttr = clone();
    noLoadingAttr.surface = noLoadingAttr.surface.replace(
      "managerPanels[0].querySelector('[data-plugin-loading]') ||", '');
    expectFail('旧空探针：加载期守卫缺 [data-plugin-loading]', noLoadingAttr);

    const noInertAttr = clone();
    noInertAttr.surface = noInertAttr.surface.replace(
      "managerPanels[0].closest('[inert]') ||", '');
    expectFail('旧空探针：加载期守卫缺 inert', noInertAttr);

    // 旧播报过密：进度逐条 / 自动刷新也播 loading / 结果丢失
    const denseProgress = clone();
    denseProgress.pane = rep(denseProgress.pane,
      'if (!this.versionScanProgressDue(state.completed, state.total)) { return; }', '');
    expectFail('旧播报过密：扫描进度未节流（0/N..N/N 逐条入队）', denseProgress);

    const busyUngated = clone();
    busyUngated.pane = busyUngated.pane.replace(
      'if (!this.catalogBusy || !this.announceRefreshLoading) { return; }', 'if (!this.catalogBusy) { return; }');
    expectFail('旧播报过密：自动目录刷新也播“正在读取插件…”', busyUngated);

    const noManualLoading = clone();
    noManualLoading.pane = noManualLoading.pane.replace(
      "if (!this.catalogBusy && this.host !== undefined) {\n      this.announceRefreshLoading = true;\n      this.announce('catalog-busy', this.resourceText($r('app.string.desktop_plugin_loading_plugins')));",
      'if (false) {');
    expectFail('旧播报：手动刷新缺少 loading 播报', noManualLoading);

    const noResult = clone();
    noResult.pane = rep(noResult.pane, "'app.string.desktop_plugin_updates_available'", "'app.string.desktop_plugin_updates_current'");
    expectFail('旧播报：最终结果“有 N 个可更新”丢失', noResult);

    const noA11yEvent = clone();
    noA11yEvent.pane = rep(noA11yEvent.pane, "new accessibility.EventInfo('announceForAccessibilityNotInterrupt',",
      "new accessibility.EventInfo('announceForAccessibility',");
    expectFail('a11y 回退：announce 未用 announceForAccessibilityNotInterrupt', noA11yEvent);

    // R20 / R21 回退
    const dedupLost = clone();
    dedupLost.pane = rep(dedupLost.pane, 'if (!this.itemHasContribution(request.scope)) {', 'if (true) {');
    expectFail('R20 回退：item 探针确认后不卸载', dedupLost);

    const probeTree = clone();
    probeTree.pane = rep(probeTree.pane, ".accessibilityLevel('no-hide-descendants').focusable(false)", '');
    expectFail('R20 回退：1vp 探针留在读屏 / 焦点树', probeTree);

    // R289：第三条只读目录槽约束逐项变异，不得靠放宽计数 / 缺字段过关
    const dirNoTabsOnly = clone();
    dirNoTabsOnly.pane = rep(dirNoTabsOnly.pane, 'managerTabsOnly: true,', 'managerTabsOnly: false,');
    expectFail('R289：一次性只读目录槽缺少 managerTabsOnly', dirNoTabsOnly);

    const dirNoProbeOnly = clone();
    dirNoProbeOnly.pane = rep(dirNoProbeOnly.pane, '          managerTabsOnly: true,\n          probeOnly: true,',
      '          managerTabsOnly: true,\n          probeOnly: false,');
    expectFail('R289：一次性只读目录槽缺少 probeOnly', dirNoProbeOnly);

    const dirNonEmptyTarget = clone();
    dirNonEmptyTarget.pane = dirNonEmptyTarget.pane.replace("          target: '',\n          launchUrl: this.surfaceUrl,",
      "          target: 'market',\n          launchUrl: this.surfaceUrl,");
    expectFail('R289：一次性只读目录槽不是空 target', dirNonEmptyTarget);

    const dirUngated = clone();
    dirUngated.pane = rep(dirUngated.pane,
      'if (this.managerTabReadActive && this.active && this.hasThirdPartyBundles() && this.canManageCatalog()) {',
      'if (this.hasThirdPartyBundles() && this.canManageCatalog()) {');
    expectFail('R289：一次性只读目录槽去掉 managerTabReadActive 单次门控', dirUngated);

    const dirNoTimeout = clone();
    dirNoTimeout.pane = rep(dirNoTimeout.pane, '}, MANAGER_TAB_READ_TIMEOUT_MS);', '}, 0);');
    expectFail('R289：一次性只读目录槽缺少超时卸载', dirNoTimeout);

    const dirNoToken = clone();
    dirNoToken.pane = rep(dirNoToken.pane,
      'if (readToken !== 0 && (!this.managerTabReadActive || readToken !== this.managerTabReadToken)) { return; }\n    ', '');
    expectFail('R289：一次性只读目录槽缺少 token 校验', dirNoToken);

    const dirExtraProbe = clone();
    dirExtraProbe.pane = dirExtraProbe.pane.replace('            probeOnly: true,\n            fallbackOnEmpty: true,',
      '            probeOnly: true,\n            probeOnly: true,\n            fallbackOnEmpty: true,');
    expectFail('R289：新增额外 probeOnly 探针超出精确计数', dirExtraProbe);

    const darkLost = clone();
    darkLost.slot = rep(darkLost.slot, "desktop_state_business_primary", 'sys.color.brand');
    expectFail('R21-2 回退：重试钮回退系统蓝', darkLost);

    const idLost = clone();
    idLost.pane = rep(idLost.pane, '.id(DESKTOP_PLUGIN_SHOW_MORE_ID)', '');
    expectFail('R18 回退：显式 .id 锚点丢失', idLost);

    if (failures.length > 0) {
      console.error(`❌ 自检失败 ${failures.length} 项`);
      process.exit(1);
    }
    console.log(`自检通过：${mutationCount} 个变异体全部判红（旧无 epoch / 旧空探针锁死 / 旧播报过密 / R20·R21 回退）`);
    return;
  }

  if (errors.length > 0) {
    for (const error of errors) console.log('  ' + error);
    console.error(`❌ 插件槽位 epoch / 空探针 / 播报 ${errors.length} 项不成立`);
    process.exit(1);
  }
  console.log('✅ 插件槽位 pluginEpoch 贯通 + 空/加载探针不锁死 + 刷新播报节流（R18/R20/R21 保留）均通过');
}

if (process.argv[1] !== undefined && process.argv[1].endsWith('check-plugin-slots-r22.mjs')) { main(); }