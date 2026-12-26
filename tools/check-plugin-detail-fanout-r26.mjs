#!/usr/bin/env node
/**
 * 门禁 R26-2（插件详情 4/3 整页 WebView 扇出继续收敛）：
 *
 * 背景：R25-6 后零第三方详情整页 0，但确认有第三方贡献时 item 详情仍同时挂 4 份整页
 * （probe 卸载后 actions / item / badge / section 全挂），bundle 详情仍挂 3 份
 * （actions / badge / section 全挂）——其中空出口也要等 45s 超时才静默收起。
 *
 * 本轮的收敛口径（只改 ArkTS 侧，client.js 一字未动）：
 * 1. 探针快照同拍回传逐出口贡献掩码 contributionMask（bit0 item / bit1 actions /
 *    bit2 badge / bit3 section）：SURF 的快照脚本用与 client.js 相同的 [data-slot]
 *    出口 + [data-slot-item] 内容判定读出四个出口，只读 DOM；任何不确定 / 旧页面未回传
 *    一律回 0 → 宿主按 15 保守放行旧的全部槽位。
 * 2. 掩码先于高度回调到达（onManagerSlotMask → onManagerSlotHeight），PP 一次渲染就只挂
 *    掩码置位的真实贡献槽：空出口不再各起一份整页（item 1..4、bundle 1..3，按真实掩码）。
 * 3. 探针与真实槽互斥（确认贡献即卸载 probe），隐藏 Worktree 仍只在 componentDetail
 *    时挂载（R25-6 不保活），零第三方仍无任何可达整页（R25-7）。
 * 4. 插件启停 / 升级（pluginEpoch / catalog signature 变化）必须整轮作废掩码与 scope、
 *    推进 epoch，探针重探、真实槽重载；MS 在 request / pluginEpoch / 贡献归零时清掉
 *    掩码去重账本，同掩码贡献重新出现也能重报。
 *
 * 不改现有 gate / gates.yml；用法：node tools/check-plugin-detail-fanout-r26.mjs [--self-test]
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkManagerSlotOwnership } from './lib/qa-manager-slot-ownership.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  pane: 'entry/src/main/ets/desktop/DesktopPluginsPane.ets',
  slot: 'entry/src/main/ets/desktop/DesktopPluginManagerSlot.ets',
  surface: 'entry/src/main/ets/desktop/DesktopNativePluginSurface.ets',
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

function blockFrom(text, needle, from = 0) {
  const at = text.indexOf(needle, from);
  if (at < 0) return undefined;
  let open = at + needle.length - 1;
  if (text[open] !== '{') open = text.indexOf('{', at + needle.length);
  if (open < 0) return undefined;
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return text.slice(open + 1, i);
    }
  }
  return undefined;
}

const ITEM_REAL = [
  ['ItemContributionActions', 'DETAIL_MASK_ACTIONS'],
  ['ItemOfficialBody', 'DETAIL_MASK_ITEM'],
  ['ItemContributionBadges', 'DETAIL_MASK_BADGE'],
  ['ItemContributionSections', 'DETAIL_MASK_SECTION'],
];
const BUNDLE_REAL = [
  ['BundleContributionActions', 'DETAIL_MASK_ACTIONS'],
  ['BundleContributionBadges', 'DETAIL_MASK_BADGE'],
  ['BundleContributionSections', 'DETAIL_MASK_SECTION'],
];

function builderSlice(pane, name, ends) {
  return slice(pane, '@Builder\n  private ' + name + '(', ends);
}

/** 静态整页掩码模型：确认贡献后同时存活整页数（不含已卸载探针）。 */
export function detailPagesForMask(kind, mask) {
  const bit = kind === 'item' ? (mask & 1) + ((mask & 2) ? 1 : 0) + ((mask & 4) ? 1 : 0) + ((mask & 8) ? 1 : 0)
    : ((mask & 2) ? 1 : 0) + ((mask & 4) ? 1 : 0) + ((mask & 8) ? 1 : 0);
  return bit;
}

export function judge(files, options = {}) {
  const errors = [];
  const need = (ok, msg) => { if (!ok) errors.push(msg); };
  const pane = (files.pane ?? '').replace(/\r\n/g, '\n');
  const slot = (files.slot ?? '').replace(/\r\n/g, '\n');
  const surface = (files.surface ?? '').replace(/\r\n/g, '\n');

  // ── 1. Pane：掩码常量 / 归一化 / 门控 ──────────────────────────────────────
  for (const [token, label] of [
    ['const DETAIL_MASK_ITEM: number = 1;', 'item bit0'],
    ['const DETAIL_MASK_ACTIONS: number = 2;', 'actions bit1'],
    ['const DETAIL_MASK_BADGE: number = 4;', 'badge bit2'],
    ['const DETAIL_MASK_SECTION: number = 8;', 'section bit3'],
    ['const DETAIL_MASK_ALL: number = 15;', 'ALL 保守放行'],
  ]) need(pane.includes(token), `✗ pane：缺掩码常量 ${label}`);

  const normalize = slice(pane, 'function desktopDetailContributionMask(', ['const MARKET_TOOLBAR_COMPACT_WIDTH']);
  need(normalize !== undefined &&
    normalize.includes('return DETAIL_MASK_ALL;') &&
    normalize.includes('value & DETAIL_MASK_ALL'),
    '✗ pane：desktopDetailContributionMask 未把非法 / 非正掩码归一为 15 保守放行');

  const itemAllows = slice(pane, 'private itemSlotAllows(scope: string, bit: number): boolean {', ['/**']);
  need(itemAllows !== undefined && itemAllows.includes('this.itemHasContribution(scope)') &&
    itemAllows.includes('(this.itemContributionMask & bit) !== 0'),
    '✗ pane：itemSlotAllows 没有按掩码位门控（空出口仍会挂整页）');
  const bundleAllows = slice(pane, 'private bundleSlotAllows(bundle: string, bit: number): boolean {', ['private acceptBundleContributionMask']);
  need(bundleAllows !== undefined && bundleAllows.includes('this.bundleHasContribution(bundle)') &&
    bundleAllows.includes('(this.bundleContributionMask & bit) !== 0'),
    '✗ pane：bundleSlotAllows 没有按掩码位门控（空出口仍会挂整页）');

  // item 四个真实槽仍全部存在（不能为省 WebView 删贡献），且每个都按自己的掩码位挂载。
  const itemBody = slice(pane, 'private ItemEnd(scope: string)', []) ?? pane;
  void itemBody;
  for (const [name, bit] of ITEM_REAL) {
    const body = builderSlice(pane, name, ['@Builder']);
    need(body !== undefined && body.includes('DesktopPluginManagerSlot({'),
      `✗ pane：${name} 的真实贡献槽被删除（不得为省 WebView 删贡献）`);
    if (body !== undefined) {
      need(body.includes('slotEnabled: this.itemSlotAllows(scope, ' + bit + '),') ||
        body.includes('if (this.itemSlotAllows(scope, ' + bit + ')) {'),
        `✗ pane：${name} 没有按 ${bit} 掩码位懒挂载（旧实现 4 面同时全挂）`);
      need(body.includes('pluginEpoch: this.slotPluginEpoch'),
        `✗ pane：${name} 缺 pluginEpoch（启停 / 升级后不重载）`);
    }
  }
  // 旧 4 面同时挂载：任何真实槽放到 itemHasContribution 之外或被无条件挂载都判红。
  const basic = slice(pane, 'private BasicSettingsDetail() {', ['private componentViewCacheBundle']);
  need(basic !== undefined && basic.includes('if (this.itemHasContribution(scope)) {'),
    '✗ pane：item 真实贡献槽必须只在 itemHasContribution(scope) 确认后挂载');
  for (const call of ['this.ItemContributionActions(scope)', 'this.ItemOfficialHead(scope)',
    'this.ItemOfficialBody(scope)', 'this.ItemContributionSections(scope)']) {
    need(basic !== undefined && basic.includes(call), `✗ pane：详情列缺 ${call}`);
  }
  // 徽标唯一调用在 ItemOfficialHead 内且受 DETAIL_MASK_BADGE 门控；标题具体布局由其他门禁覆盖。
  need(countOf(pane, 'this.ItemContributionBadges(scope)') === 1,
    '✗ pane：ItemContributionBadges 必须全文件唯一调用（不得在详情列与标题行重复挂载）');
  need(basic === undefined || !basic.includes('this.ItemContributionBadges(scope)'),
    '✗ pane：BasicSettingsDetail 不得再直接调用 ItemContributionBadges（已移入 ItemOfficialHead）');
  const head = slice(pane, 'private ItemOfficialHead(scope: string) {', ['\n  }']);
  const headGuard = head === undefined ? undefined : blockFrom(head, 'if (this.itemSlotAllows(scope, DETAIL_MASK_BADGE)) {');
  need(head !== undefined && headGuard !== undefined && headGuard.includes('this.ItemContributionBadges(scope)'),
    '✗ pane：ItemContributionBadges 唯一调用必须在 ItemOfficialHead 内并受 DETAIL_MASK_BADGE 保护');
  const badgeBody = builderSlice(pane, 'ItemContributionBadges', ['@Builder']);
  need(badgeBody !== undefined &&
    badgeBody.includes('if (this.itemSlotAllows(scope, DETAIL_MASK_BADGE)) {') &&
    badgeBody.includes('optional: true') &&
    badgeBody.includes('DesktopPluginManagerSlot({'),
    '✗ pane：ItemContributionBadges 自身必须保留 DETAIL_MASK_BADGE 掩码门控与 optional: true');

  // bundle 三个真实槽：外层 bundleHasContribution + 内层掩码位，且在门内仍带 slotEnabled。
  for (const [name, bit] of BUNDLE_REAL) {
    const body = builderSlice(pane, name, ['@Builder']);
    need(body !== undefined && body.includes('if (this.bundleHasContribution(bundle)) {'),
      `✗ pane：${name} 缺 bundleHasContribution 确认门控`);
    need(body !== undefined && body.includes('DesktopPluginManagerSlot({') &&
      body.includes('slotEnabled: this.hasThirdPartyBundles(),') &&
      body.includes('pluginEpoch: this.slotPluginEpoch'),
      `✗ pane：${name} 丢失 slotEnabled / pluginEpoch / 槽位调用`);
    need(body !== undefined && body.includes('if (this.bundleSlotAllows(bundle, ' + bit + ')) {'),
      `✗ pane：${name} 没有按 ${bit} 掩码位懒挂载（旧实现 3 面同时全挂）`);
    const hasContributionBlock = body === undefined ? undefined : blockFrom(body, 'if (this.bundleHasContribution(bundle)) {');
    const allowsAt = hasContributionBlock === undefined ? -1 :
      hasContributionBlock.indexOf('if (this.bundleSlotAllows(bundle, ' + bit + ')) {');
    const slotAt = hasContributionBlock === undefined ? -1 : hasContributionBlock.indexOf('DesktopPluginManagerSlot({');
    need(allowsAt >= 0 && slotAt > allowsAt,
      `✗ pane：${name} 的槽位调用没有落在掩码位门控内（空槽仍会挂）`);
  }
  need(countOf(pane, 'slotEnabled: this.hasThirdPartyBundles(),') === 5,
    '✗ pane：R23-1 的五处 hasThirdPartyBundles 槽位门控丢失或漂移（bundle 三贡献位 + item/bundle 探针）');
  const configRowSlot = 'slotEnabled: this.hasThirdPartyBundles() && this.activeConfigRowTarget().length > 0,';
  const configRowDetail = slice(pane, 'private ConfigRowDetail() {', ['@Builder']);
  need(configRowDetail !== undefined &&
    countOf(pane, configRowSlot) === 1 &&
    countOf(configRowDetail, configRowSlot) === 1,
    '✗ pane：ConfigRowDetail 行配置槽必须唯一且精确带 hasThirdPartyBundles() && activeConfigRowTarget().length > 0');
  // R289：probeOnly 只允许 item / bundle 两条原有合并探针 + 一条一次性只读目录槽，总数严密为 3。
  const r289ProbeSlices = {
    item: slice(pane, 'if (!this.itemHasContribution(request.scope)) {', ['}, (request: DesktopPluginItemProbeRequest): string => request.scope']),
    bundle: slice(pane, 'private BundleContributionProbe() {', ['@Builder\n  private BundleOverview()']),
    directory: blockFrom(pane, 'private ManagerTabDirectoryRead() {'),
  };
  need(countOf(pane, 'probeOnly: true') === 3 &&
    countOf(r289ProbeSlices.item ?? '', 'probeOnly: true') === 1 &&
    countOf(r289ProbeSlices.bundle ?? '', 'probeOnly: true') === 1 &&
    countOf(r289ProbeSlices.directory ?? '', 'probeOnly: true') === 1,
    '✗ pane：probeOnly 探针必须恰为 item / bundle 两条原有合并探针 + 一次性只读目录一条（各 1 条、共 3 条）');

  // 掩码回报：接受当前请求 scope/detailName + epoch，先存掩码再翻 scope；回退 15 保守全挂。
  const acceptItemMask = slice(pane, 'private acceptItemContributionMask(', ['/**']);
  need(acceptItemMask !== undefined && acceptItemMask.includes('scope !== this.settingsDetail') &&
    acceptItemMask.includes('epoch !== this.itemContributionEpoch') &&
    acceptItemMask.includes('this.itemMaskScope = scope;') &&
    acceptItemMask.includes('this.itemMaskEpoch = epoch;'),
    '✗ pane：item 掩码回报未校验原始 scope / epoch（切页后过期掩码会污染当前页）');
  const acceptBundleMask = slice(pane, 'private acceptBundleContributionMask(', ['private bundleProbeRequest']);
  need(acceptBundleMask !== undefined && acceptBundleMask.includes('bundle !== this.detailName') &&
    acceptBundleMask.includes('epoch !== this.bundleContributionEpoch') &&
    acceptBundleMask.includes('this.bundleMaskScope = bundle;') &&
    acceptBundleMask.includes('this.bundleMaskEpoch = epoch;'),
    '✗ pane：bundle 掩码回报未校验原始 bundle / epoch');
  const acceptItem = slice(pane, 'private acceptItemContribution(scope: string, epoch: number, occupied: boolean): void {', ['/** 只把影响槽位贡献的状态计入签名']);
  need(acceptItem !== undefined &&
    acceptItem.includes('if (this.itemMaskScope !== scope || this.itemMaskEpoch !== epoch) {') &&
    acceptItem.includes('this.itemContributionMask = DETAIL_MASK_ALL;'),
    '✗ pane：item 确认贡献时若掩码缺失未保守回退 15（旧页面 / 未回传会漏挂贡献）');
  const acceptBundle = slice(pane, 'private acceptBundleContribution(bundle: string, epoch: number, occupied: boolean): void {', ['private itemProbeRequest']);
  need(acceptBundle !== undefined &&
    acceptBundle.includes('if (this.bundleMaskScope !== bundle || this.bundleMaskEpoch !== epoch) {') &&
    acceptBundle.includes('this.bundleContributionMask = DETAIL_MASK_ALL;'),
    '✗ pane：bundle 确认贡献时若掩码缺失未保守回退 15');

  // 探针块仍是一条探针合并判定，并回传掩码；确认贡献后卸载探针（不与真实槽叠加）。
  const itemProbe = slice(pane, 'if (!this.itemHasContribution(request.scope)) {', ['}, (request: DesktopPluginItemProbeRequest): string => request.scope']);
  need(itemProbe !== undefined && itemProbe.includes('probeOnly: true') &&
    itemProbe.includes('slotEnabled: this.hasThirdPartyBundles(),') &&
    itemProbe.includes('onContributionProbe:') &&
    itemProbe.includes('onContributionMask:') &&
    itemProbe.includes('this.acceptItemContributionMask(request.scope, request.epoch, mask)'),
    '✗ pane：item 合并探针缺 probeOnly / 掩码回调 / hasThirdPartyBundles 门控');
  const bundleProbe = slice(pane, 'private BundleContributionProbe() {', ['@Builder\n  private BundleOverview()']);
  need(bundleProbe !== undefined && bundleProbe.includes('if (!this.bundleHasContribution(request.scope)) {') &&
    bundleProbe.includes('probeOnly: true') &&
    bundleProbe.includes('onContributionMask:') &&
    bundleProbe.includes('this.acceptBundleContributionMask(request.scope, request.epoch, mask)'),
    '✗ pane：bundle 合并探针缺 !bundleHasContribution / probeOnly / 掩码回调');
  need(pane.includes("request.scope + '#' + request.epoch") &&
    pane.includes("'bundle#' + request.scope + '#' + request.epoch"),
    '✗ pane：探针 ForEach 键未含请求 epoch（参数 / 目录变化后探针不重挂）');

  // R289：缺少合适搭车槽场景的一次性只读目录槽（managerTabsOnly）——单独精确校验，不并入 item / bundle 探针口径。
  const directoryRead = blockFrom(pane, 'private ManagerTabDirectoryRead() {');
  const directoryGateNeedle = 'if (this.managerTabReadActive && this.active && this.hasThirdPartyBundles() && this.canManageCatalog()) {';
  const directoryGate = directoryRead === undefined ? undefined : blockFrom(directoryRead, directoryGateNeedle);
  const directorySlot = directoryGate === undefined ? undefined : blockFrom(directoryGate, 'DesktopPluginManagerSlot({');
  need(directoryRead !== undefined && directoryGate !== undefined &&
    countOf(directoryGate, 'DesktopPluginManagerSlot({') === 1 && directorySlot !== undefined,
    '✗ pane：一次性只读目录槽必须由 managerTabReadActive && active && hasThirdPartyBundles && canManageCatalog 唯一门控挂载');
  for (const token of [
    'slot: DESKTOP_PLUGIN_MANAGER_SLOT_TAB,',
    "target: '',",
    'launchUrl: this.surfaceUrl,',
    'pluginEpoch: this.slotPluginEpoch,',
    'slotEnabled: this.hasThirdPartyBundles() && this.canManageCatalog() && this.surfaceUrl.length > 0,',
    'slotVisible: this.active && this.managerTabReadActive && this.pluginPageTabsVisible(),',
    'managerTabsOnly: true,',
    'probeOnly: true,',
    'optional: true,',
    'onManagerTabs: this.managerTabsReadSink()',
  ]) need(directorySlot !== undefined && directorySlot.includes(token),
    `✗ pane：一次性只读目录槽缺 ${token}`);
  need(directorySlot !== undefined &&
    !directorySlot.includes('onContributionProbe:') && !directorySlot.includes('onContributionMask:') &&
    !directorySlot.includes('onConfigRows:') && !directorySlot.includes('fallbackContent:'),
    '✗ pane：一次性只读目录槽不得接贡献 / 高度 / 配置行回调或原生兜底（只读目录，不得搭车扩展）');
  need(directoryRead !== undefined &&
    directoryRead.includes('Stack({ alignContent: Alignment.TopStart }) {') &&
    directoryRead.includes('}.width(1).height(1).hitTestBehavior(HitTestMode.None)') &&
    directoryRead.includes(".accessibilityLevel('no-hide-descendants').focusable(false)"),
    '✗ pane：一次性只读目录槽必须是 1vp、非焦点、不拦截命中的探针面');
  // R312：一次性只读目录槽改挂根 Column 的 overlay（TopStart），不占布局且不随无页签时隐藏的导航卸载；
  // 仍必须全文件唯一调用，且不得退回 PluginPageNavigation / 隐藏分支内。
  const pluginNavigation = blockFrom(pane, 'private PluginPageNavigation() {');
  const buildAt = pane.lastIndexOf('\n  build() {');
  const buildEnd = buildAt < 0 ? -1 : pane.indexOf('\n  }\n}', buildAt);
  const buildBody = buildAt >= 0 && buildEnd > buildAt ? pane.slice(buildAt, buildEnd) : undefined;
  const directoryOverlayNeedle = '.overlay(this.ManagerTabDirectoryRead(), { align: Alignment.TopStart })';
  const rootDirectoryOverlay = new RegExp(
    "\\.height\\('100%'\\)\\.layoutWeight\\(1\\)\\.alignItems\\(HorizontalAlign\\.Center\\)\\s*(?://[^\\n]*\\n\\s*)*" +
    '\\.overlay\\(this\\.ManagerTabDirectoryRead\\(\\), \\{ align: Alignment\\.TopStart \\}\\)');
  need(pluginNavigation !== undefined && !pluginNavigation.includes('this.ManagerTabDirectoryRead()'),
    '✗ pane：一次性只读目录槽不得挂在 PluginPageNavigation（无页签隐藏时会一起卸载）');
  need(buildBody !== undefined && countOf(pane, 'this.ManagerTabDirectoryRead()') === 1 &&
    countOf(buildBody, directoryOverlayNeedle) === 1 && rootDirectoryOverlay.test(buildBody),
    '✗ pane：一次性只读目录槽只能在根 Column 的 .overlay(this.ManagerTabDirectoryRead(), { align: Alignment.TopStart }) 唯一挂载');
  const startRead = slice(pane, 'private startManagerTabRead(): void {', ['private maybeStartManagerTabRead()']);
  need(pane.includes('const MANAGER_TAB_READ_TIMEOUT_MS: number = ') &&
    startRead !== undefined &&
    startRead.includes('this.stopManagerTabRead();') &&
    startRead.includes('const token = this.managerTabReadToken;') &&
    startRead.includes('this.managerTabReadActive = true;') &&
    startRead.includes('this.managerTabReadTimer = setTimeout((): void => {') &&
    startRead.includes('if (!this.managerTabReadActive || token !== this.managerTabReadToken) { return; }') &&
    startRead.includes('this.managerTabReadToken += 1;') &&
    startRead.includes('this.managerTabReadActive = false;') &&
    startRead.includes('}, MANAGER_TAB_READ_TIMEOUT_MS);'),
    '✗ pane：一次性只读目录缺超时 + token 校验（超时后必须卸载并作废迟到回调）');
  const stopRead = slice(pane, 'private stopManagerTabRead(): void {', ['private startManagerTabRead()']);
  need(stopRead !== undefined &&
    stopRead.includes('clearTimeout(this.managerTabReadTimer);') &&
    stopRead.includes('this.managerTabReadTimer = -1;') &&
    stopRead.includes('this.managerTabReadToken += 1;') &&
    stopRead.includes('this.managerTabReadActive = false;'),
    '✗ pane：stopManagerTabRead 未清超时 / 推进 token / 收起只读槽');
  const readSink = slice(pane, 'private managerTabsReadSink()', ['private managerTabsPiggybackActive()']);
  need(readSink !== undefined &&
    readSink.includes('const token = this.managerTabReadToken;') &&
    readSink.includes('this.acceptManagerTabs(tabs, host, epoch, session, token);'),
    '✗ pane：managerTabsReadSink 未绑定只读 token（迟到目录可污染台账）');
  const acceptTabs = slice(pane, 'private acceptManagerTabs(', ['private fallbackFromManagerTab()']);
  need(acceptTabs !== undefined &&
    acceptTabs.includes('readToken: number)') &&
    acceptTabs.includes('if (readToken !== 0 && (!this.managerTabReadActive || readToken !== this.managerTabReadToken)) { return; }') &&
    acceptTabs.includes('if (readToken !== 0) { this.stopManagerTabRead(); }'),
    '✗ pane：acceptManagerTabs 未校验只读 token / 收到目录后未收起一次性只读槽');
  const maybeRead = slice(pane, 'private maybeStartManagerTabRead(): void {', ['private managerSurfaceChanged()']);
  need(maybeRead !== undefined &&
    maybeRead.includes("if (this.tab === 'bundles') {") &&
    maybeRead.includes('if (this.managerTabsPiggybackActive()) { return; }'),
    '✗ pane：maybeStartManagerTabRead 未在 CONTROL/cards 搭车或现有槽可搭车时避免重复起只读槽');

  // ── 2. 隐藏不保活（R25-6 保持） ────────────────────────────────────────────
  const bundleDetail = slice(pane, 'private BundleDetail() {', ['private bundleDescription(']);
  need(bundleDetail !== undefined && bundleDetail.includes('if (!this.componentDetail) { this.BundleOverview() }'),
    '✗ pane：BundleOverview 只在非 componentDetail 时挂载（旧实现隐藏保活贡献整页）');
  need(bundleDetail !== undefined &&
    bundleDetail.includes('if (this.componentDetail && this.worktreeVisited && this.detailName === DESKTOP_FORGE_BUNDLE) {') &&
    bundleDetail.includes('this.WorktreeDetail()'),
    '✗ pane：WorktreeDetail 只能在 componentDetail 为真时挂载（旧隐藏仍保活整页）');
  need(!/if\s*\(this\.worktreeVisited[^)]*\)\s*\{[^}]*this\.WorktreeDetail\(\)/.test(bundleDetail ?? ''),
    '✗ pane：存在不带 componentDetail 条件的 WorktreeDetail 挂载（隐藏保活整页回退）');
  const configRowMount = bundleDetail === undefined ? null :
    /else if \(this\.componentDetail && !this\.worktreeVisited && this\.detailName\.length > 0 &&\s+this\.activeConfigRowId\.length > 0\) \{\s*this\.ConfigRowDetail\(\)\s*\}/.exec(bundleDetail);
  need(configRowMount !== null && countOf(pane, 'this.ConfigRowDetail()') === 1,
    '✗ pane：ConfigRowDetail 槽只能在 componentDetail && !worktreeVisited 且 activeConfigRowId 有值时唯一挂载');

  // ── 3. 启停 / 升级恢复：掩码与 epoch / scope 同轮作废 ─────────────────────
  const invalidate = slice(pane, 'private invalidateContributionProbes(): void {', ['private syncSlotPluginEpoch']);
  need(invalidate !== undefined &&
    invalidate.includes('this.itemContributionEpoch += 1;') &&
    invalidate.includes('this.itemContributionMask = DETAIL_MASK_ALL;') &&
    invalidate.includes("this.itemMaskScope = '';") &&
    invalidate.includes('this.itemMaskEpoch = -1;') &&
    invalidate.includes('this.bundleContributionEpoch += 1;') &&
    invalidate.includes('this.bundleContributionMask = DETAIL_MASK_ALL;') &&
    invalidate.includes("this.bundleMaskScope = '';") &&
    invalidate.includes('this.bundleMaskEpoch = -1;'),
    '✗ pane：插件清单变化未作废掩码 / scope / epoch（旧启停不恢复）');
  const sync = slice(pane, 'private syncSlotPluginEpoch(): void {', ['private showingMore()']);
  need(sync !== undefined && sync.includes('this.slotPluginEpoch += 1;') &&
    sync.includes('this.invalidateManagerTabEpoch();') &&
    sync.includes('this.invalidateContributionProbes();'),
    '✗ pane：目录签名变化未推进 slotPluginEpoch / 作废一次性目录读取与贡献探针（启停 / 升级后不刷新）');
  const closeBundle = slice(pane, 'private closeBundle(', ['private openBundle(']);
  need(closeBundle !== undefined && closeBundle.includes('this.bundleContributionMask = DETAIL_MASK_ALL;') &&
    closeBundle.includes('this.itemContributionMask = DETAIL_MASK_ALL;') &&
    closeBundle.includes('this.bundleContributionEpoch += 1;') &&
    closeBundle.includes('this.itemContributionEpoch += 1;'),
    '✗ pane：closeBundle 未清掩码 / 推进 epoch（重开详情读到旧掩码）');
  const openBundle = slice(pane, 'private openBundle(', ['private activateOnEnter(']);
  need(openBundle !== undefined && openBundle.includes('this.itemContributionMask = DETAIL_MASK_ALL;') &&
    openBundle.includes('this.bundleContributionMask = DETAIL_MASK_ALL;'),
    '✗ pane：openBundle 未清掩码');
  const openSettings = slice(pane, 'private openSettingsDetail(', ['private backFromSettingsDetail(']);
  need(openSettings !== undefined && openSettings.includes('this.itemContributionMask = DETAIL_MASK_ALL;') &&
    openSettings.includes('this.itemMaskEpoch = -1;'),
    '✗ pane：openSettingsDetail 未清 item 掩码 / epoch');
  const backSettings = slice(pane, 'private backFromSettingsDetail(', ['private itemProbeRequest']);
  const backBlock = backSettings ?? slice(pane, 'private backFromSettingsDetail(', ['private ']);
  need(backBlock !== undefined && backBlock.includes('this.itemContributionMask = DETAIL_MASK_ALL;'),
    '✗ pane：backFromSettingsDetail 未清 item 掩码');

  // ── 4. Slot：掩码回报 / 去重 / 复位 ───────────────────────────────────────
  need(slot.includes('onContributionMask: (mask: number) => void'),
    '✗ slot：缺 onContributionMask 回调声明');
  const reportMask = slice(slot, 'private reportContributionMask(mask: number): void {', ['private clearTimeout()']);
  need(reportMask !== undefined && reportMask.includes('if (!this.probeOnly) { return; }') &&
    reportMask.includes('Number.isSafeInteger(mask)') &&
    reportMask.includes('mask <= 0 || mask > 15') &&
    reportMask.includes('if (this.reportedMask === mask) { return; }') &&
    reportMask.includes('this.onContributionMask(mask);'),
    '✗ slot：reportContributionMask 缺 probeOnly 限制 / 1..15 校验 / 去重 / 回调');
  const maskWiring = blockFrom(slot, 'onManagerSlotMask: (mask: number): void => {');
  need(maskWiring !== undefined &&
    maskWiring.includes('this.slotCallbackCurrent(epoch)') &&
    maskWiring.includes('this.reportContributionMask(mask);'),
    '✗ slot：surfaceBody 未把 SURF 的 onManagerSlotMask 接到 reportContributionMask（需含 slotCallbackCurrent(epoch) 保护且仍调用 reportContributionMask）');
  const requestChanged = slice(slot, 'private requestChanged(): void {', ['private pluginEpochChanged()']);
  const epochChanged = slice(slot, 'private pluginEpochChanged(): void {', ['private reportedProbe']);
  need(requestChanged !== undefined && requestChanged.includes('this.reportedMask = 0;') &&
    requestChanged.includes('this.epoch += 1;'),
    '✗ slot：requestChanged 未清 reportedMask / 递增 epoch（同掩码重挂不重报）');
  need(epochChanged !== undefined && epochChanged.includes('this.reportedMask = 0;') &&
    epochChanged.includes('this.epoch += 1;'),
    '✗ slot：pluginEpochChanged 未清 reportedMask / 递增 epoch（启停 / 升级后不恢复重报）');
  const acceptHeight = slice(slot, 'private acceptHeight(value: number): void {', ['private acceptFailure(']);
  need(acceptHeight !== undefined && acceptHeight.includes('this.reportedMask = 0;'),
    '✗ slot：贡献归零时未清 reportedMask（同掩码重新出现不重报，父级回退 15 全挂）');

  // 仅对基线 slot 源码做管理器槽位所有权静态核验（变异体只验各自门禁）。
  if (options.baseline !== false) {
    try {
      const ownership = checkManagerSlotOwnership(slot);
      if (Array.isArray(ownership)) errors.push(...ownership);
    } catch (error) {
      errors.push('✗ slot：' + (error && error.message ? error.message : String(error)));
    }
  }

  // ── 5. SURF：探针快照回传掩码，且先于高度回调 ────────────────────────────
  need(surface.includes('contributionMask: number;'),
    '✗ surface：DesktopNativePluginSnapshot 缺 contributionMask');
  need(surface.includes('contributionMask: 0,') &&
    surface.includes("rawContributionMask > 0 && rawContributionMask <= 15 ? rawContributionMask : 0"),
    '✗ surface：快照解析 / 空快照未把 contributionMask 归一到 0..15（0 = 未知）');
  const apply = slice(surface, 'private applyManagerSlotSnapshot(snapshot: DesktopNativePluginSnapshot): void {', ['private ']);
  const maskCallAt = apply === undefined ? -1 : apply.indexOf('this.onManagerSlotMask(snapshot.contributionMask)');
  const heightCallAt = apply === undefined ? -1 : apply.indexOf('this.onManagerSlotHeight(next)');
  need(apply !== undefined && apply.includes('this.managerSlotProbe && snapshot.contributionMask > 0') &&
    maskCallAt >= 0 && heightCallAt > maskCallAt,
    '✗ surface：探针掩码未在 height 回调之前上提（会先按旧口径 4/3 面全挂再收缩）');
  need(surface.includes('onManagerSlotMask: (mask: number) => void = (_mask: number): void => {};'),
    '✗ surface：缺 onManagerSlotMask 回调声明');
  const resetReq = slice(surface, 'private managerSlotRequestChanged(): void {', ['private ']);
  const resetAll = slice(surface, 'private managerSlotReset', ['private ']);
  need((resetReq !== undefined && resetReq.includes('this.managerSlotMaskLast = 0;')) ||
    (resetAll !== undefined && resetAll.includes('this.managerSlotMaskLast = 0;')) ||
    countOf(surface, 'this.managerSlotMaskLast = 0;') >= 4,
    '✗ surface：切目标 / 复位时未清 managerSlotMaskLast（新页同掩码不回调）');

  // 探针脚本：与 client.js 同口径读四个出口，分别置 bit1..bit3；旧页面 / 不确定回 15。
  for (const token of [
    'var contributionMask = 0;',
    'if (manager && requestProbe && contentHeight > 0) {',
    "requestTarget.indexOf('item:') === 0",
    "requestTarget.indexOf('bundle:') === 0",
    "var probeIsRow = requestTarget.indexOf('row:') === 0;",
    "var probeSlots = [probeIsRow ? 'plugins.row.config' : 'plugins.item',",
    "'plugins.detail.actions', 'plugins.detail.badge', 'plugins.detail.section'];",
    'var probeBits = [1, 2, 4, 8];',
    "probeOutletItems(outlet).length > 0) contributionMask |= probeBits[ps];",
    'contributionMask = 15;',
    'contributionMask: contributionMask,',
  ]) need(surface.includes(token), `✗ surface：探针贡献掩码脚本缺 ${token}（空槽掩码读不出来）`);

  // ── 6. 静态整页数口径自洽 ────────────────────────────────────────────────
  need(detailPagesForMask('item', 1) === 1 && detailPagesForMask('item', 15) === 4 &&
    detailPagesForMask('bundle', 2) === 1 && detailPagesForMask('bundle', 14) === 3 &&
    detailPagesForMask('bundle', 4) === 1 && detailPagesForMask('item', 8) === 1,
    '✗ 掩码整页模型错误');

  return [...new Set(errors)];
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
    let count = 0;
    if (errors.length > 0) failures.push(...errors);
    const clone = () => ({
      pane: files.pane.replace(/\r\n/g, '\n'),
      slot: files.slot.replace(/\r\n/g, '\n'),
      surface: files.surface.replace(/\r\n/g, '\n'),
    });
    const rep = (value, from, to) => value.split(from).join(to);
    const expectFail = (name, mutate) => {
      count++;
      const mutated = clone();
      mutate(mutated);
      const found = judge(mutated, { baseline: false });
      if (found.length === 0) {
        failures.push(`变异体未被判红：${name}`);
        console.log(`  FAIL  变异体未被判红：${name}`);
      } else {
        console.log(`  ok    判红：${name} → ${found[0]}`);
      }
    };

    // 旧 item 4 面同时挂载：去掉 item 真实槽的掩码位门控（退回 R25 的 4 份整页全挂）
    expectFail('旧 item 4 面同时挂载：actions 槽无掩码位', (m) => {
      m.pane = rep(m.pane, 'if (this.itemSlotAllows(scope, DETAIL_MASK_ACTIONS)) {', 'if (this.itemHasContribution(scope)) {');
    });
    expectFail('旧 item 4 面同时挂载：item 槽无掩码位', (m) => {
      m.pane = rep(m.pane, 'slotEnabled: this.itemSlotAllows(scope, DETAIL_MASK_ITEM),', 'slotEnabled: this.itemHasContribution(scope),');
    });
    expectFail('旧 item 4 面同时挂载：section 槽无掩码位', (m) => {
      m.pane = rep(m.pane, 'slotEnabled: this.itemSlotAllows(scope, DETAIL_MASK_SECTION),', 'slotEnabled: this.itemHasContribution(scope),');
    });

    // 徽标唯一调用回退：重复 / 退回详情列 / 失去标题行门控 / 自身丢门控或 optional。
    const badgeEdit = (fn) => (m) => {
      const at = m.pane.indexOf('private ItemContributionBadges(scope: string) {');
      const end = m.pane.indexOf('@Builder', at);
      if (at >= 0 && end > at) m.pane = m.pane.slice(0, at) + fn(m.pane.slice(at, end)) + m.pane.slice(end);
    };
    expectFail('旧位置回退：徽标重复 / 退回详情列', (m) => {
      m.pane = rep(m.pane, 'this.ItemOfficialBody(scope)', 'this.ItemOfficialBody(scope)\n            this.ItemContributionBadges(scope)');
    });
    expectFail('旧位置回退：标题行徽标丢失 DETAIL_MASK_BADGE 门控', (m) => {
      m.pane = rep(m.pane, 'if (this.itemSlotAllows(scope, DETAIL_MASK_BADGE)) {\n        Row() {\n          this.ItemContributionBadges(scope)',
        'if (this.itemHasContribution(scope)) {\n        Row() {\n          this.ItemContributionBadges(scope)');
    });
    expectFail('旧位置回退：ItemContributionBadges 自身丢 DETAIL_MASK_BADGE 门控', badgeEdit((b) =>
      rep(b, 'if (this.itemSlotAllows(scope, DETAIL_MASK_BADGE)) {', 'if (this.itemHasContribution(scope)) {')));
    expectFail('旧位置回退：ItemContributionBadges 自身丢 optional', badgeEdit((b) => rep(b, 'optional: true', 'optional: false')));

    // 旧 bundle 3 面同时挂载 / 旧空槽仍挂
    expectFail('旧 bundle 3 面同时挂载：actions 槽无掩码位', (m) => {
      m.pane = rep(m.pane, 'if (this.bundleSlotAllows(bundle, DETAIL_MASK_ACTIONS)) {', 'if (this.bundleHasContribution(bundle)) {');
    });
    expectFail('旧空槽仍挂：bundle badge 槽掩码位被忽略', (m) => {
      m.pane = rep(m.pane, 'if (this.bundleSlotAllows(bundle, DETAIL_MASK_BADGE)) {', 'if (this.bundleHasContribution(bundle)) {');
    });
    expectFail('旧空槽仍挂：itemSlotAllows 不看掩码位', (m) => {
      m.pane = rep(m.pane, 'return this.itemHasContribution(scope) && (this.itemContributionMask & bit) !== 0;',
        'return this.itemHasContribution(scope);');
    });
    expectFail('旧空槽仍挂：bundleSlotAllows 不看掩码位', (m) => {
      m.pane = rep(m.pane, 'return this.bundleHasContribution(bundle) && (this.bundleContributionMask & bit) !== 0;',
        'return this.bundleHasContribution(bundle);');
    });
    expectFail('旧未传掩码：item 探针缺 onContributionMask 回调', (m) => {
      m.pane = m.pane.replace(/onContributionMask: \(mask: number\): void => \{\s*this\.acceptItemContributionMask\(request\.scope, request\.epoch, mask\);\s*\}/, '');
    });
    expectFail('旧未传掩码：bundle 探针缺 onContributionMask 回调', (m) => {
      m.pane = m.pane.replace(/onContributionMask: \(mask: number\): void => \{\s*this\.acceptBundleContributionMask\(request\.scope, request\.epoch, mask\);\s*\}/, '');
    });
    expectFail('旧未传掩码：SURF 未先于 height 回调上报掩码', (m) => {
      m.surface = rep(m.surface, 'if (this.onManagerSlotMask) { this.onManagerSlotMask(snapshot.contributionMask); }', '');
    });
    expectFail('旧未传掩码：探针脚本不区分出口（掩码恒 15）', (m) => {
      m.surface = rep(m.surface, 'probeOutletItems(outlet).length > 0) contributionMask |= probeBits[ps];',
        'probeOutletItems(outlet).length >= 0) contributionMask |= probeBits[ps];');
    });
    expectFail('旧探针槽位：row 探针不再读 plugins.row.config', (m) => {
      m.surface = rep(m.surface, "probeIsRow ? 'plugins.row.config' : 'plugins.item'",
        "probeIsRow ? 'plugins.item' : 'plugins.item'");
    });
    expectFail('旧探针槽位：非 row 探针不再读 plugins.item', (m) => {
      m.surface = rep(m.surface, "probeIsRow ? 'plugins.row.config' : 'plugins.item'",
        "probeIsRow ? 'plugins.row.config' : 'plugins.row.config'");
    });
    expectFail('旧空槽仍挂：snapshot 未解析 contributionMask', (m) => {
      m.surface = rep(m.surface, 'rawContributionMask > 0 && rawContributionMask <= 15 ? rawContributionMask : 0', '0');
    });

    // 旧隐藏仍保活
    expectFail('旧隐藏仍保活：概览在 componentDetail 下继续挂载', (m) => {
      m.pane = rep(m.pane, 'if (!this.componentDetail) { this.BundleOverview() }', 'this.BundleOverview()');
    });
    expectFail('旧隐藏仍保活：Worktree 不再要求 componentDetail', (m) => {
      m.pane = rep(m.pane, 'if (this.componentDetail && this.worktreeVisited && this.detailName === DESKTOP_FORGE_BUNDLE) {',
        'if (this.worktreeVisited && this.detailName === DESKTOP_FORGE_BUNDLE) {');
    });

    // 旧启停 / 升级不恢复
    expectFail('旧启停不恢复：清单变化不作废 item 掩码', (m) => {
      m.pane = rep(m.pane, '    this.itemContributionMask = DETAIL_MASK_ALL;\n    this.itemMaskScope = \'\';\n    this.itemMaskEpoch = -1;\n    this.bundleContributionScope = \'\';',
        '    this.itemMaskScope = \'\';\n    this.itemMaskEpoch = -1;\n    this.bundleContributionScope = \'\';');
    });
    expectFail('旧启停不恢复：目录签名变化不推进 slotPluginEpoch', (m) => {
      m.pane = rep(m.pane, 'this.slotPluginEpoch += 1;\n      this.invalidateManagerTabEpoch();\n      this.invalidateContributionProbes();',
        'this.invalidateManagerTabEpoch();\n      this.invalidateContributionProbes();');
    });
    expectFail('R289 目录读取不失效：目录签名变化不作废一次性目录读取', (m) => {
      m.pane = rep(m.pane, 'this.slotPluginEpoch += 1;\n      this.invalidateManagerTabEpoch();\n      this.invalidateContributionProbes();',
        'this.slotPluginEpoch += 1;\n      this.invalidateContributionProbes();');
    });
    expectFail('旧启停不恢复：真实槽缺 pluginEpoch', (m) => {
      m.pane = rep(m.pane, 'pluginEpoch: this.slotPluginEpoch,', '');
    });
    expectFail('旧启停不恢复：MS pluginEpochChanged 不递增 epoch', (m) => {
      m.slot = rep(m.slot, '  private pluginEpochChanged(): void {\n    this.clearTimeout();\n    this.slotHeight = 0;\n    this.error = \'\';\n    this.epoch += 1;\n    this.reportedMask = 0;',
        '  private pluginEpochChanged(): void {\n    this.clearTimeout();\n    this.slotHeight = 0;\n    this.error = \'\';\n    this.reportedMask = 0;');
    });
    expectFail('旧启停不恢复：MS pluginEpochChanged 不清掩码去重账本', (m) => {
      m.slot = rep(m.slot, '  private pluginEpochChanged(): void {\n    this.clearTimeout();\n    this.slotHeight = 0;\n    this.error = \'\';\n    this.epoch += 1;\n    this.reportedMask = 0;',
        '  private pluginEpochChanged(): void {\n    this.clearTimeout();\n    this.slotHeight = 0;\n    this.error = \'\';\n    this.epoch += 1;');
    });
    expectFail('旧启停不恢复：掩码回报不校验 epoch', (m) => {
      m.pane = rep(m.pane, 'epoch !== this.itemContributionEpoch) { return; }', 'false) { return; }');
    });
    expectFail('旧启停不恢复：MS 贡献归零不清 reportedMask（同掩码不再重报）', (m) => {
      m.slot = rep(m.slot, '    this.reportedMask = 0;\n    if (this.slotHeight !== 0) {', '    if (this.slotHeight !== 0) {');
    });
    expectFail('探针与真实槽叠加：探针确认后不卸载', (m) => {
      m.pane = rep(m.pane, 'if (!this.itemHasContribution(request.scope)) {', 'if (true) {');
    });
    expectFail('旧回退 15 丢失：确认贡献但缺掩码时不回退全挂', (m) => {
      m.pane = rep(m.pane, '      if (this.itemMaskScope !== scope || this.itemMaskEpoch !== epoch) {\n        this.itemContributionMask = DETAIL_MASK_ALL;\n      }\n', '');
    });

    // 绕过行配置目标：ConfigRowDetail 槽条件 / 挂载门控被削弱或重复挂载
    expectFail('绕过行配置目标：ConfigRowDetail 槽丢 activeConfigRowTarget 门控', (m) => {
      m.pane = rep(m.pane, 'slotEnabled: this.hasThirdPartyBundles() && this.activeConfigRowTarget().length > 0,',
        'slotEnabled: this.hasThirdPartyBundles(),');
    });
    expectFail('绕过行配置目标：ConfigRowDetail 槽丢 hasThirdPartyBundles 门控', (m) => {
      m.pane = rep(m.pane, 'slotEnabled: this.hasThirdPartyBundles() && this.activeConfigRowTarget().length > 0,',
        'slotEnabled: this.activeConfigRowTarget().length > 0,');
    });
    expectFail('绕过行配置目标：ConfigRowDetail 挂载丢 !worktreeVisited', (m) => {
      m.pane = rep(m.pane, '} else if (this.componentDetail && !this.worktreeVisited && this.detailName.length > 0 &&',
        '} else if (this.componentDetail && this.detailName.length > 0 &&');
    });
    expectFail('绕过行配置目标：ConfigRowDetail 挂载丢 componentDetail', (m) => {
      m.pane = rep(m.pane, '} else if (this.componentDetail && !this.worktreeVisited && this.detailName.length > 0 &&',
        '} else if (!this.worktreeVisited && this.detailName.length > 0 &&');
    });
    expectFail('绕过行配置目标：ConfigRowDetail 挂载丢 activeConfigRowId 门控', (m) => {
      m.pane = rep(m.pane, '} else if (this.componentDetail && !this.worktreeVisited && this.detailName.length > 0 &&\n        this.activeConfigRowId.length > 0) {',
        '} else if (this.componentDetail && !this.worktreeVisited && this.detailName.length > 0) {');
    });
    expectFail('绕过行配置目标：ConfigRowDetail 额外挂载', (m) => {
      m.pane = rep(m.pane, 'private BundleDetail() {', 'private BundleDetail() {\n    this.ConfigRowDetail()');
    });

    // R289：一次性只读目录槽（managerTabsOnly）不得放宽成常驻 / 有 target / 占位 / 焦点 / 缺超时 token 的探针。
    expectFail('R289 只读目录：managerTabsOnly 丢失（退回普通整页槽）', (m) => {
      m.pane = rep(m.pane, '          managerTabsOnly: true,\n          probeOnly: true,',
        '          managerTabsOnly: false,\n          probeOnly: true,');
    });
    expectFail('R289 只读目录：probeOnly 丢失（按普通 optional 槽占位）', (m) => {
      m.pane = rep(m.pane, '          managerTabsOnly: true,\n          probeOnly: true,',
        '          managerTabsOnly: true,\n          probeOnly: false,');
    });
    expectFail('R289 只读目录：target 非空（越权定位到 discover 等页签）', (m) => {
      m.pane = rep(m.pane, "          slot: DESKTOP_PLUGIN_MANAGER_SLOT_TAB,\n          target: '',",
        "          slot: DESKTOP_PLUGIN_MANAGER_SLOT_TAB,\n          target: 'discover',");
    });
    expectFail('R289 只读目录：去掉 managerTabReadActive 一次性门控（变常驻）', (m) => {
      m.pane = rep(m.pane, 'if (this.managerTabReadActive && this.active && this.hasThirdPartyBundles() && this.canManageCatalog()) {',
        'if (this.active && this.hasThirdPartyBundles() && this.canManageCatalog()) {');
    });
    expectFail('R289 只读目录：去掉 1vp 非命中包围', (m) => {
      m.pane = rep(m.pane, '}.width(1).height(1).hitTestBehavior(HitTestMode.None)',
        '}.width(100).height(100).hitTestBehavior(HitTestMode.Default)');
    });
    expectFail('R289 只读目录：去掉非焦点 / no-hide-descendants', (m) => {
      m.pane = rep(m.pane, ".accessibilityLevel('no-hide-descendants').focusable(false)", '');
    });
    expectFail('R289 只读目录：回调误用非 token sink', (m) => {
      m.pane = rep(m.pane, 'onManagerTabs: this.managerTabsReadSink()', 'onManagerTabs: this.managerTabsSink()');
    });
    expectFail('R289 只读目录：探针混入贡献回调（非只读）', (m) => {
      m.pane = rep(m.pane, '          optional: true,\n          onManagerTabs: this.managerTabsReadSink()',
        '          optional: true,\n          onContributionProbe: (occupied: boolean): void => {},\n          onManagerTabs: this.managerTabsReadSink()');
    });
    expectFail('R289 只读目录：去掉探针超时', (m) => {
      m.pane = rep(m.pane, '}, MANAGER_TAB_READ_TIMEOUT_MS);', '}, 0);');
    });
    expectFail('R289 只读目录：超时不再校验 token', (m) => {
      m.pane = rep(m.pane, 'if (!this.managerTabReadActive || token !== this.managerTabReadToken) { return; }',
        'if (!this.managerTabReadActive) { return; }');
    });
    expectFail('R289 只读目录：acceptManagerTabs 不校验只读 token', (m) => {
      m.pane = rep(m.pane, 'if (readToken !== 0 && (!this.managerTabReadActive || readToken !== this.managerTabReadToken)) { return; }', '');
    });
    expectFail('R289 只读目录：额外复制第二条 probeOnly 探针', (m) => {
      m.pane = rep(m.pane, 'private BundleOverview() {', 'private BundleOverview() {\n    // 多余探针 probeOnly: true');
    });

    // R312：一次性只读目录槽唯一挂载点必须精确是根 Column 的 overlay，多挂 / 删除 / 回旧位置 / 错位都判红。
    const overlayLine = /[ \t]*\.overlay\(this\.ManagerTabDirectoryRead\(\), \{ align: Alignment\.TopStart \}\)\n/;
    expectFail('R312 只读目录：删除根 Column overlay 调用', (m) => {
      m.pane = m.pane.replace(overlayLine, '');
    });
    expectFail('R312 只读目录：多余第二处调用（多挂）', (m) => {
      m.pane = m.pane.replace(overlayLine, (line) => line + line);
    });
    expectFail('R312 只读目录：在 PluginPageNavigation 额外多挂一处', (m) => {
      m.pane = rep(m.pane, '      this.PluginPageNavigation()\n',
        '      this.ManagerTabDirectoryRead()\n      this.PluginPageNavigation()\n');
    });
    expectFail('R312 只读目录：退回旧位置 PluginPageNavigation（隐藏导航下）', (m) => {
      m.pane = m.pane.replace(overlayLine, '');
      m.pane = rep(m.pane, '        Stack({ alignContent: Alignment.TopStart }) {\n          Row({ space: PLUGIN_PAGE_MENU_GAP }) {',
        '        Stack({ alignContent: Alignment.TopStart }) {\n          this.ManagerTabDirectoryRead()\n          Row({ space: PLUGIN_PAGE_MENU_GAP }) {');
    });
    expectFail('R312 只读目录：overlay 挂到根 Column 之前的非根节点', (m) => {
      m.pane = m.pane.replace(overlayLine, '');
      m.pane = rep(m.pane, '      this.PluginPageNavigation()\n',
        '      this.PluginPageNavigation()\n        .overlay(this.ManagerTabDirectoryRead(), { align: Alignment.TopStart })\n');
    });
    expectFail('R312 只读目录：overlay 对齐漂移非 TopStart', (m) => {
      m.pane = rep(m.pane, '.overlay(this.ManagerTabDirectoryRead(), { align: Alignment.TopStart })',
        '.overlay(this.ManagerTabDirectoryRead(), { align: Alignment.Center })');
    });

    if (failures.length > 0) {
      console.error(`\n❌ R26-2 自检失败 ${failures.length} 项：`);
      for (const f of failures) console.error('  - ' + f);
      process.exit(1);
    }
    console.log(`✅ 插件详情扇出收敛（R26-2）自检通过：${count} 个旧实现 / 回退变异体全部判红`);
    return;
  }

  if (errors.length > 0) {
    console.error('❌ 插件详情扇出收敛（R26-2）失败：');
    for (const e of errors) console.error('  ' + e);
    process.exit(1);
  }
  console.log('✅ 插件详情扇出收敛（R26-2）：探针逐出口掩码就位；旧 item 4 / bundle 3 → ' +
    'item 1..4、bundle 1..3（按真实出口掩码，空出口 0 整页）；探针确认后卸载；隐藏不保活；启停 / 升级重探重载');
}

main();