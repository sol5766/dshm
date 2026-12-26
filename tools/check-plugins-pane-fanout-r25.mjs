#!/usr/bin/env node
/**
 * 门禁 R25-6（PluginsPane 原版 WebView 扇出 / 按需挂载收敛）：
 *
 * 1. 零第三方贡献（hasThirdPartyBundles() === false）时 Pane 内不得有任何可达的
 *    `DesktopPluginManagerSlot` 整页调用点：
 *      · 列表页控制卡 `plugins.item.control`（旧实现无条件挂，空槽驻留 45s）；
 *      · 市场页 `plugins.tab discover`（旧实现无条件整页接管，原生 Discover 只在探测期出现）；
 *      · Worktree 行配置 `plugins.row.config`（旧实现无条件整页）；
 *      · 按需第三方 ConfigRowDetail `plugins.row.config`（BundleDetail 的非 Worktree 行配置分支，
 *        仅在 componentDetail / 非 worktreeVisited / detailName 与 activeConfigRowId 非空时调用，
 *        且槽位自身以 hasThirdPartyBundles() && activeConfigRowTarget().length > 0 收紧）；
 *      · 其余 item / bundle 探针与真实贡献槽继续沿用 R23-1 的 hasThirdPartyBundles 收紧。
 * 2. 隐藏区不保活：Worktree 组件配置只在 `componentDetail === true` 时挂载；旧实现返回概览后
 *    仍把整棵子树留在树上（`visibility(None)`），行配置 WebView 与概览探针 / 贡献槽叠加。
 * 3. 探针只用于尚未知贡献：item / bundle 合并探针在确认有贡献后卸载（`!itemHasContribution` /
 *    `!bundleHasContribution`），真实贡献槽只在确认后挂载（空 / 零贡献不建整页）。
 * 4. 详情切换卸载旧 target：openSettingsDetail / openBundle 推进贡献 epoch 并清空 scope；
 *    item 详情 ForEach 以 scope 为键，旧 target 子树整棵销毁（不共享页面 → 不串数据）。
 * 5. 所有槽位调用透传 `pluginEpoch: this.slotPluginEpoch`（目录变化可重新武装 / 重探）。
 *
 * 不改现有 gate / gates.yml；用法：node tools/check-plugins-pane-fanout-r25.mjs [--self-test]
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  pane: 'entry/src/main/ets/desktop/DesktopPluginsPane.ets',
  slot: 'entry/src/main/ets/desktop/DesktopPluginManagerSlot.ets',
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

/** 取 needle 之后第一个 `{` 对应的完整花括号块（内部文本，不含最外层花括号）。 */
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

const BUILDER_RE = /@Builder\s+private\s+(\w+)\s*\([^)]*\)\s*\{/g;

/** 某个源码下标所属的 `@Builder` 方法名（找不到返回空串）。 */
function builderAt(text, index) {
  BUILDER_RE.lastIndex = 0;
  let name = '';
  let match;
  while ((match = BUILDER_RE.exec(text)) !== null) {
    if (match.index < index) name = match[1];
    else break;
  }
  return name;
}

function slotIndexes(text) {
  const out = [];
  let at = 0;
  while ((at = text.indexOf('DesktopPluginManagerSlot({', at)) >= 0) {
    out.push(at);
    at += 26;
  }
  return out;
}

/**
 * R25 嵌套认可：ItemContributionBadges 移入 ItemOfficialHead 标题行后，仅当
 *   · this.ItemOfficialHead(scope) 全文件唯一，且该调用位于 itemHasContribution(scope) 确认分支；
 *   · this.ItemContributionBadges(scope) 全文件唯一调用，且位于 ItemOfficialHead 方法体内
 *     的 `if (this.itemSlotAllows(scope, DETAIL_MASK_BADGE))` 块；
 *   · ItemContributionBadges 自身槽位也由同一 DETAIL_MASK_BADGE 门控包裹
 * 才视为与其余三个真实槽同样落在确认分支内；否则仍判未门控。
 */
function itemBadgesNested(pane, detail, itemBranch) {
  if (detail === undefined || itemBranch === undefined) return false;
  if (countOf(pane, 'this.ItemOfficialHead(scope)') !== 1) return false;
  if (!itemBranch.includes('this.ItemOfficialHead(scope)')) return false;
  if (countOf(pane, 'this.ItemContributionBadges(scope)') !== 1) return false;
  const head = slice(pane, 'private ItemOfficialHead(scope: string) {', ['private BasicSettingsDetail() {']);
  const masked = head === undefined ? undefined : blockFrom(head, 'if (this.itemSlotAllows(scope, DETAIL_MASK_BADGE)) {');
  if (masked === undefined || !masked.includes('this.ItemContributionBadges(scope)')) return false;
  const badge = blockFrom(pane, 'private ItemContributionBadges(scope: string) {');
  const own = badge === undefined ? undefined : blockFrom(badge, 'if (this.itemSlotAllows(scope, DETAIL_MASK_BADGE)) {');
  return own !== undefined && own.includes('DesktopPluginManagerSlot({');
}

const ITEM_REAL_BUILDERS = [
  'ItemContributionActions',
  'ItemOfficialBody',
  'ItemContributionBadges',
  'ItemContributionSections',
];
const BUNDLE_REAL_BUILDERS = [
  'BundleContributionActions',
  'BundleContributionBadges',
  'BundleContributionSections',
];

/**
 * 零第三方静态扇出模型：返回所有「hasThirdPartyBundles() === false 时仍可能挂载」的
 * DesktopPluginManagerSlot 调用点（`Builder@Lnn`）。空数组 = 零第三方整页 0。
 */
export function ungatedSlots(paneText) {
  const pane = (paneText ?? '').replace(/\r\n/g, '\n');
  const out = [];
  const stock = slice(pane, 'private StockDiscover() {', ['private Discover() {']);
  const worktree = slice(pane, 'private WorktreeDetail() {', ['private BundleDetail() {']);
  const bundleDetail = slice(pane, 'private BundleDetail() {', ['private bundleDescription(']);
  const detail = slice(pane, 'private BasicSettingsDetail() {', ['private bundleComponentState(']);
  const bundleProbe = slice(pane, 'private BundleContributionProbe() {', ['@Builder\n  private BundleOverview() {']);
  const controlGate = /if \(this\.hasThirdPartyBundles\(\)\) \{\s*if \(this\.active && this\.tab === 'bundles' && this\.canManageCatalog\(\) && this\.catalogLoaded &&\s*desktopPluginTextEmpty\(this\.catalogError\)\) \{\s*DesktopPluginManagerSlot\(\{\s*slot: DESKTOP_PLUGIN_MANAGER_SLOT_CONTROL,/.test(pane);
  const helper = slice(pane, 'private thirdPartySlotEnabled(): boolean {', ['private itemHasContribution']);
  const helperOk = helper !== undefined && helper.includes('return this.hasThirdPartyBundles();');
  const itemBranch = detail === undefined ? undefined : blockFrom(detail, 'if (this.itemHasContribution(scope)) {');
  for (const index of slotIndexes(pane)) {
    const builder = builderAt(pane, index);
    let gated = false;
    if (builder === 'InstalledBundleGroups') {
      const outerAt = pane.lastIndexOf('if (this.hasThirdPartyBundles()) {', index);
      const outer = outerAt >= 0 ? blockFrom(pane.slice(outerAt), 'if (this.hasThirdPartyBundles()) {') : undefined;
      gated = controlGate && outer !== undefined && outer.includes('slot: DESKTOP_PLUGIN_MANAGER_SLOT_CONTROL');
    } else if (builder === 'StockDiscover') {
      const gateBlock = stock === undefined ? undefined : blockFrom(stock, 'if (this.hasThirdPartyBundles()) {');
      gated = gateBlock !== undefined && gateBlock.includes('DesktopPluginManagerSlot({');
    } else if (builder === 'WorktreeDetail') {
      gated = (worktree !== undefined && worktree.includes('slotEnabled: this.thirdPartySlotEnabled(),') && helperOk) ||
        (worktree !== undefined && worktree.includes('if (this.hasThirdPartyBundles()) {') &&
          (blockFrom(worktree, 'if (this.hasThirdPartyBundles()) {') ?? '').includes('DesktopPluginManagerSlot({'));
    } else if (builder === 'BundleActivationSlot') {
      const fn = blockFrom(pane, 'private BundleActivationSlot() {');
      const inner = fn === undefined ? undefined : blockFrom(fn, 'if (this.slotActivationBundle.length > 0 && this.hasThirdPartyBundles()) {');
      gated = inner !== undefined && inner.includes('DesktopPluginManagerSlot({');
    } else if (BUNDLE_REAL_BUILDERS.includes(builder)) {
      const fn = blockFrom(pane, 'private ' + builder + '(bundle: string) {');
      const inner = fn === undefined ? undefined : blockFrom(fn, 'if (this.bundleHasContribution(bundle)) {');
      gated = inner !== undefined && inner.includes('DesktopPluginManagerSlot({') &&
        inner.includes('slotEnabled: this.hasThirdPartyBundles(),');
    } else if (ITEM_REAL_BUILDERS.includes(builder)) {
      gated = itemBranch !== undefined && (itemBranch.includes('this.' + builder + '(scope)') ||
        (builder === 'ItemContributionBadges' && itemBadgesNested(pane, detail, itemBranch)));
    } else if (builder === 'BasicSettingsDetail') {
      const probeInner = detail === undefined ? undefined : blockFrom(detail, 'if (!this.itemHasContribution(request.scope)) {');
      gated = probeInner !== undefined && probeInner.includes('DesktopPluginManagerSlot({') &&
        probeInner.includes('slotEnabled: this.hasThirdPartyBundles(),') &&
        probeInner.includes('probeOnly: true');
    } else if (builder === 'BundleContributionProbe') {
      const probeInner = bundleProbe === undefined ? undefined : blockFrom(bundleProbe, 'if (!this.bundleHasContribution(request.scope)) {');
      gated = probeInner !== undefined && probeInner.includes('DesktopPluginManagerSlot({') &&
        probeInner.includes('slotEnabled: this.hasThirdPartyBundles(),') &&
        probeInner.includes('probeOnly: true');
    } else if (builder === 'ContributedManagerTab') {
      const fn = blockFrom(pane, 'private ContributedManagerTab() {');
      const inner = fn === undefined ? undefined : blockFrom(fn,
        'if (this.hasThirdPartyBundles() && this.canManageCatalog() && this.managerTabTarget.length > 0) {');
      gated = inner !== undefined && inner.includes('DesktopPluginManagerSlot({') &&
        inner.includes('slot: DESKTOP_PLUGIN_MANAGER_SLOT_TAB,') &&
        inner.includes('target: this.managerTabTarget,') &&
        inner.includes('slotEnabled: this.hasThirdPartyBundles() && this.canManageCatalog(),') &&
        inner.includes('onManagerTabs: this.managerTabsSink()');
    } else if (builder === 'ManagerTabDirectoryRead') {
      // R286 动态目录的受控一次性只读槽：仅在 active/有第三方/可管理且读取态为真时短暂挂载。
      const fn = blockFrom(pane, 'private ManagerTabDirectoryRead() {');
      const inner = fn === undefined ? undefined : blockFrom(fn,
        'if (this.managerTabReadActive && this.active && this.hasThirdPartyBundles() && this.canManageCatalog()) {');
      gated = inner !== undefined && inner.includes('DesktopPluginManagerSlot({') &&
        inner.includes('slot: DESKTOP_PLUGIN_MANAGER_SLOT_TAB,') &&
        inner.includes("target: '',") &&
        inner.includes('slotEnabled: this.hasThirdPartyBundles() && this.canManageCatalog() && this.surfaceUrl.length > 0,') &&
        inner.includes('managerTabsOnly: true,') &&
        inner.includes('probeOnly: true,') &&
        inner.includes('optional: true,') &&
        inner.includes('onManagerTabs: this.managerTabsReadSink()');
    } else if (builder === 'ConfigRowDetail') {
      const fn = blockFrom(pane, 'private ConfigRowDetail() {');
      const callGuard = bundleDetail !== undefined &&
        /else if \(this\.componentDetail && !this\.worktreeVisited && this\.detailName\.length > 0 &&\s*this\.activeConfigRowId\.length > 0\) \{\s*this\.ConfigRowDetail\(\)\s*\}/.test(bundleDetail) &&
        countOf(pane, 'this.ConfigRowDetail()') === 1;
      const slotCall = fn === undefined ? undefined : blockFrom(fn, 'DesktopPluginManagerSlot({');
      gated = callGuard && fn !== undefined &&
        countOf(fn, 'DesktopPluginManagerSlot({') === 1 &&
        slotCall !== undefined &&
        slotCall.includes('slot: DESKTOP_PLUGIN_MANAGER_SLOT_ROW_CONFIG,') &&
        slotCall.includes('target: this.activeConfigRowTarget(),') &&
        slotCall.includes('slotEnabled: this.hasThirdPartyBundles() && this.activeConfigRowTarget().length > 0,');
    }
    if (!gated) {
      const line = pane.slice(0, index).split('\n').length;
      out.push(`${builder || '<unknown>'}@L${line}`);
    }
  }
  return out;
}

/** 纯判定：t = { pane, slot }（可传变异文本）。 */
export function judge(t) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push(msg); };
  const pane = (t.pane ?? '').replace(/\r\n/g, '\n');
  const slot = (t.slot ?? '').replace(/\r\n/g, '\n');
  need(pane.length > 0, '✗ 缺少 DesktopPluginsPane.ets');
  need(slot.length > 0, '✗ 缺少 DesktopPluginManagerSlot.ets');
  if (pane.length === 0) return problems;

  // ── 0. 槽位语义：slotEnabled / optional / probeOnly 为假时不渲染 surfaceBody ──────
  {
    const mountConditions = slice(slot, 'private mountConditionsMet(): boolean {', ['private acceptHeight(']);
    need(mountConditions !== undefined && mountConditions.includes('this.slotEnabled &&') &&
      mountConditions.includes('this.mountConditionsMet()'),
      '✗ slot：挂载条件未按 slotEnabled 收起或 mounted() 未委托 mountConditionsMet（零第三方仍会创建整页 WebView）');
    const unavailable = slice(slot, 'private unavailable() {', ['@Builder\n  private surfaceBody() {']);
    need(unavailable !== undefined && unavailable.includes('if (this.fallbackProvided) {') &&
      unavailable.includes('this.fallbackContent()'),
      '✗ slot：slotEnabled=false 时未直接渲染原生 fallbackContent');
    need(countOf(slot, 'DesktopNativePluginSurface({') === 1,
      '✗ slot：必须只有一条 DesktopNativePluginSurface（不得另建预检 WebView）');
  }

  // ── 1. 公共锚点 ────────────────────────────────────────────────────────────
  const slotIndexesList = slotIndexes(pane);
  const slotCalls = slotIndexesList.length;
  need(slotCalls > 0, '✗ pane：找不到任何 DesktopPluginManagerSlot 调用点');
  need(countOf(pane, 'pluginEpoch: this.slotPluginEpoch') === slotCalls,
    `✗ pane：所有槽位调用点都要透传 pluginEpoch（实际 ${countOf(pane, 'pluginEpoch: this.slotPluginEpoch')}/${slotCalls}）`);

  const stock = slice(pane, 'private StockDiscover() {', ['private Discover() {']);
  const worktree = slice(pane, 'private WorktreeDetail() {', ['private BundleDetail() {']);
  const bundleDetail = slice(pane, 'private BundleDetail() {', ['private bundleDescription(']);
  const detail = slice(pane, 'private BasicSettingsDetail() {', ['private bundleComponentState(']);
  const bundleProbe = slice(pane, 'private BundleContributionProbe() {', ['@Builder\n  private BundleOverview() {']);
  const openBundle = slice(pane, 'private openBundle(', ['private activateOnEnter(']);
  const openSettings = slice(pane, 'private openSettingsDetail(', ['private backFromSettingsDetail(']);
  need(stock !== undefined, '✗ pane：找不到 StockDiscover()');
  need(worktree !== undefined, '✗ pane：找不到 WorktreeDetail()');
  need(bundleDetail !== undefined, '✗ pane：找不到 BundleDetail()');
  need(detail !== undefined, '✗ pane：找不到 BasicSettingsDetail()');
  need(bundleProbe !== undefined, '✗ pane：找不到 BundleContributionProbe()');

  // ── 2. 列表控制卡：零第三方不建整页（外层 hasThirdPartyBundles 门控 + R24 原语义） ──
  const controlGateRe = new RegExp(
    "if \\(this\\.hasThirdPartyBundles\\(\\)\\) \\{\\s*" +
    "if \\(this\\.active && this\\.tab === 'bundles' && this\\.canManageCatalog\\(\\) && this\\.catalogLoaded &&\\s*" +
    "desktopPluginTextEmpty\\(this\\.catalogError\\)\\) \\{\\s*" +
    'DesktopPluginManagerSlot\\(\\{\\s*' +
    'slot: DESKTOP_PLUGIN_MANAGER_SLOT_CONTROL,');
  const controlGate = controlGateRe.test(pane);
  need(controlGate,
    '✗ pane：列表控制卡槽位必须在 `if (this.hasThirdPartyBundles())` 内挂载（旧实现零第三方仍常驻整页 45s）');
  const controlCall = (pane.match(
    /DesktopPluginManagerSlot\(\{\s*slot: DESKTOP_PLUGIN_MANAGER_SLOT_CONTROL,[^}]*\}/) ?? [''])[0];
  need(controlCall.includes("target: 'cards'") && controlCall.includes('slotEnabled: !this.busy') &&
    controlCall.includes('optional: true') && controlCall.includes('fallbackOnEmpty: false'),
    '✗ pane：控制卡槽位丢失 R24 语义（cards / slotEnabled:!busy / optional / fallbackOnEmpty:false）');

  // ── 3. 市场页：零第三方直接原生 Discover（不建 manager-slot） ───────────────────
  {
    const gateBlock = stock === undefined ? undefined : blockFrom(stock, 'if (this.hasThirdPartyBundles()) {');
    const elseBlock = stock === undefined ? undefined : blockFrom(stock, '} else {');
    const stockSlotOk = gateBlock !== undefined && gateBlock.includes('DesktopPluginManagerSlot({') &&
      gateBlock.includes('slot: DESKTOP_PLUGIN_MANAGER_SLOT_TAB') &&
      gateBlock.includes("target: 'discover'") &&
      gateBlock.includes('fallbackProvided: true') &&
      gateBlock.includes('fallbackOnEmpty: true') &&
      gateBlock.includes('fallbackWhileProbing: true');
    const stockElseOk = elseBlock !== undefined && elseBlock.includes('this.Discover()') &&
      !elseBlock.includes('DesktopPluginManagerSlot');
    need(stock !== undefined && stock.includes('if (this.hasThirdPartyBundles()) {'),
      '✗ pane：StockDiscover 零第三方未直接走原生 Discover（旧实现无条件整页接管市场页）');
    need(stockSlotOk, '✗ pane：StockDiscover 的 plugins.tab 槽位锚点 / 探测期原生兜底回退');
    need(stockElseOk, '✗ pane：StockDiscover 的 else 分支必须只渲染原生 Discover()（不得挂整页）');
    need(stock !== undefined && countOf(stock, 'DesktopPluginManagerSlot({') === 1,
      '✗ pane：StockDiscover 同时出现多条整页挂载');
  }

  // ── 4. Worktree 行配置：零第三方不建整页（helper 与 R23-1 同口径） ──────────────
  const helper = slice(pane, 'private thirdPartySlotEnabled(): boolean {', ['private itemHasContribution']);
  const helperOk = helper !== undefined && helper.includes('return this.hasThirdPartyBundles();');
  {
    const rowConfigGated = worktree !== undefined &&
      ((worktree.includes('slotEnabled: this.thirdPartySlotEnabled(),') && helperOk) ||
        (worktree.includes('if (this.hasThirdPartyBundles()) {') &&
          (blockFrom(worktree, 'if (this.hasThirdPartyBundles()) {') ?? '').includes('DesktopPluginManagerSlot({')));
    need(rowConfigGated,
      '✗ pane：Worktree 行配置槽位必须按 hasThirdPartyBundles 口径收起（旧实现每次进组件详情都起整页）');
    need(worktree !== undefined && worktree.includes('slot: DESKTOP_PLUGIN_MANAGER_SLOT_ROW_CONFIG') &&
      worktree.includes("target: DESKTOP_FORGE_BUNDLE + '#' + WORKTREE_SETTINGS") &&
      worktree.includes('fallbackProvided: true') && worktree.includes('fallbackOnEmpty: true') &&
      worktree.includes('fallbackWhileProbing: true') && worktree.includes('pluginEpoch: this.slotPluginEpoch'),
      '✗ pane：Worktree 行配置槽位锚点 / 原生兜底 / epoch 回退');
  }

  // ── 5. 隐藏区不保活：WorktreeDetail 只在 componentDetail 时挂载 ─────────────────
  {
    const callGuardOk = bundleDetail !== undefined &&
      bundleDetail.includes('if (!this.componentDetail) { this.BundleOverview() }') &&
      bundleDetail.includes('if (this.componentDetail && this.worktreeVisited && this.detailName === DESKTOP_FORGE_BUNDLE) {') &&
      bundleDetail.includes('this.WorktreeDetail()');
    need(callGuardOk,
      '✗ pane：WorktreeDetail 只能在 componentDetail 为真时挂载（旧实现隐藏态仍保活行配置整页）');
    need(bundleDetail.includes('else if (this.componentDetail && !this.worktreeVisited && this.detailName.length > 0 &&') &&
      /else if \(this\.componentDetail && !this\.worktreeVisited && this\.detailName\.length > 0 &&\s*this\.activeConfigRowId\.length > 0\) \{\s*this\.ConfigRowDetail\(\)\s*\}/.test(bundleDetail) &&
      countOf(pane, 'this.ConfigRowDetail()') === 1,
      '✗ pane：ConfigRowDetail 只能在 BundleDetail 非 Worktree 的可用行配置分支中调用');
    const configRowBlock = blockFrom(pane, 'private ConfigRowDetail() {');
    need(configRowBlock !== undefined && countOf(configRowBlock, 'DesktopPluginManagerSlot({') === 1 &&
      configRowBlock.includes('slot: DESKTOP_PLUGIN_MANAGER_SLOT_ROW_CONFIG,') &&
      configRowBlock.includes('target: this.activeConfigRowTarget(),') &&
      configRowBlock.includes('slotEnabled: this.hasThirdPartyBundles() && this.activeConfigRowTarget().length > 0,'),
      '✗ pane：ConfigRowDetail 必须只含一个带可用性复合门控的 plugins.row.config 槽位');
    need(!/if \(this\.worktreeVisited && this\.detailName === DESKTOP_FORGE_BUNDLE\)/.test(pane),
      '✗ pane：存在不带 componentDetail 条件的 WorktreeDetail 挂载（隐藏保活整页回退）');
    need(worktree !== undefined && worktree.includes('.visibility(this.componentDetail ? Visibility.Visible : Visibility.None)') &&
      worktree.includes('.enabled(this.componentDetail)'),
      '✗ pane：WorktreeDetail 隐藏焦点 / 读屏清理语义（R13 a11y）回退');
  }

  // ── 6. 探针仅用于尚未知贡献；确认后卸载；真实槽只在确认后挂载 ──────────────────
  {
    need(countOf(pane, 'probeOnly: true') === 3,
      `✗ pane：probeOnly 探针应为 item / bundle 两条 + 一次性只读目录槽一条（实际 ${countOf(pane, 'probeOnly: true')} 处）`);
    const directoryReadBlock = blockFrom(pane, 'private ManagerTabDirectoryRead() {');
    need(directoryReadBlock !== undefined && directoryReadBlock.includes('managerTabsOnly: true,') &&
      directoryReadBlock.includes("target: '',") && directoryReadBlock.includes('probeOnly: true,') &&
      directoryReadBlock.includes('optional: true,') &&
      directoryReadBlock.includes('if (this.managerTabReadActive && this.active && this.hasThirdPartyBundles() && this.canManageCatalog()) {'),
      '✗ pane：一次性只读目录槽必须由 managerTabReadActive / hasThirdPartyBundles 门控且保持 tabsOnly 空 target');
    need(pane.includes('if (!this.itemHasContribution(request.scope)) {'),
      '✗ pane：item 合并探针确认有贡献后仍常驻（真实槽 + 探针重复整页）');
    need(pane.includes('if (!this.bundleHasContribution(request.scope)) {'),
      '✗ pane：bundle 合并探针确认有贡献后仍常驻（真实槽 + 探针重复整页）');
    need(countOf(pane, 'slotEnabled: this.hasThirdPartyBundles(),') === 5,
      `✗ pane：R23-1 的五处 hasThirdPartyBundles 槽位门控丢失或漂移（bundle 三贡献位 + item/bundle 探针；实际 ${countOf(pane, 'slotEnabled: this.hasThirdPartyBundles(),')}）`);
    need(countOf(pane, 'slotEnabled: this.hasThirdPartyBundles() && this.activeConfigRowTarget().length > 0,') === 1,
      `✗ pane：ConfigRowDetail 的 hasThirdPartyBundles + activeConfigRowTarget 复合可用性门控丢失或漂移（实际 ${countOf(pane, 'slotEnabled: this.hasThirdPartyBundles() && this.activeConfigRowTarget().length > 0,')}）`);
    const itemProbeBlock = detail === undefined ? undefined : blockFrom(detail, 'if (!this.itemHasContribution(request.scope)) {');
    need(itemProbeBlock !== undefined && itemProbeBlock.includes('DesktopPluginManagerSlot({') &&
      itemProbeBlock.includes('probeOnly: true') &&
      itemProbeBlock.includes('slotEnabled: this.hasThirdPartyBundles(),') &&
      itemProbeBlock.includes("target: 'item:' + request.scope") &&
      itemProbeBlock.includes('onContributionProbe:'),
      '✗ pane：item 探针块锚点 / probeOnly / hasThirdPartyBundles / target / 回报回调回退');
    const bundleProbeBlock = bundleProbe === undefined ? undefined : blockFrom(bundleProbe, 'if (!this.bundleHasContribution(request.scope)) {');
    need(bundleProbeBlock !== undefined && bundleProbeBlock.includes('DesktopPluginManagerSlot({') &&
      bundleProbeBlock.includes('probeOnly: true') &&
      bundleProbeBlock.includes('slotEnabled: this.hasThirdPartyBundles(),') &&
      bundleProbeBlock.includes("target: 'bundle:' + request.scope") &&
      bundleProbeBlock.includes('onContributionProbe:'),
      '✗ pane：bundle 探针块锚点 / probeOnly / hasThirdPartyBundles / target / 回报回调回退');

    // item 有贡献布局：四个真实槽只在确认分支内；探针分支写在 ForEach 里按条件卸载。
    const itemBranch = detail === undefined ? undefined : blockFrom(detail, 'if (this.itemHasContribution(scope)) {');
    const itemBadgesNestedOk = itemBadgesNested(pane, detail, itemBranch);
    const itemRealMounted = ITEM_REAL_BUILDERS.filter((name) =>
      itemBranch !== undefined && (itemBranch.includes('this.' + name + '(scope)') ||
        (name === 'ItemContributionBadges' && itemBadgesNestedOk)));
    need(itemBranch !== undefined && itemRealMounted.length === ITEM_REAL_BUILDERS.length,
      `✗ pane：item 四个真实贡献槽必须在 itemHasContribution(scope) 分支内（实际 ${itemRealMounted.length}/4；旧实现无条件 4 面扇出）`);
    for (const name of ITEM_REAL_BUILDERS) {
      need(countOf(pane, 'this.' + name + '(scope)') === 1,
        `✗ pane：${name} 调用点必须唯一（不得在确认分支外另挂整页）`);
    }
    need(detail !== undefined && detail.includes('ForEach([this.settingsDetail],') &&
      detail.includes('(scope: string): string => scope)'),
      '✗ pane：item 详情 ForEach 键必须是 scope（切换瞬间销毁旧 target 子树）');

    // bundle 三真实槽：每个都在 bundleHasContribution 分支内。
    const bundleBlocked = BUNDLE_REAL_BUILDERS.filter((name) => {
      const fn = blockFrom(pane, 'private ' + name + '(bundle: string) {');
      if (fn === undefined) return false;
      const inner = blockFrom(fn, 'if (this.bundleHasContribution(bundle)) {');
      return inner !== undefined && inner.includes('DesktopPluginManagerSlot({') &&
        inner.includes('slotEnabled: this.hasThirdPartyBundles(),');
    });
    need(countOf(pane, 'if (this.bundleHasContribution(bundle)) {') >= 3 && bundleBlocked.length === BUNDLE_REAL_BUILDERS.length,
      `✗ pane：bundle 三处真实贡献槽必须在 bundleHasContribution 确认后挂载（实际 ${bundleBlocked.length}/3；旧实现空贡献仍挂 3 面）`);
    for (const name of BUNDLE_REAL_BUILDERS) {
      const fn = blockFrom(pane, 'private ' + name + '(bundle: string) {');
      need(fn !== undefined && fn.includes("target: 'bundle:' + bundle") &&
        fn.includes('pluginEpoch: this.slotPluginEpoch') && fn.includes('optional: true'),
        `✗ pane：${name} 的 bundle:<包名> 目标 / epoch / optional 锚点回退`);
    }
  }

  // ── 7. 详情切换卸载旧 target（epoch / scope 复位；不跨 target 复用页面） ─────────
  {
    need(openSettings !== undefined && openSettings.includes('this.itemContributionScope = \'\';') &&
      openSettings.includes('this.itemContributionEpoch += 1;'),
      '✗ pane：openSettingsDetail 未清空 item 贡献结论 / 推进 epoch（旧 target 槽位不卸载）');
    need(openBundle !== undefined &&
      openBundle.includes('this.itemContributionScope = \'\';') &&
      openBundle.includes('this.itemContributionEpoch += 1;') &&
      openBundle.includes('this.bundleContributionScope = \'\';') &&
      openBundle.includes('this.bundleContributionEpoch += 1;') &&
      openBundle.includes('this.componentDetail = false;') &&
      openBundle.includes('this.worktreeVisited = false;'),
      '✗ pane：openBundle 未复位贡献结论 / 推进 epoch / 复位 componentDetail（切换详情旧整页不卸载）');
    // 每个真实槽的 target 必须由自身参数拼出（同一页面按 mode/target 隔离，不串数据）。
    need(pane.includes("target: 'item:' + scope") && pane.includes("target: 'bundle:' + bundle"),
      '✗ pane：item / bundle 真实槽 target 未按作用域参数隔离');
  }

  // ── 8. 零第三方静态扇出模型：每个 DesktopPluginManagerSlot 调用点都要被门控 ──────
  {
    const bypass = ungatedSlots(pane);
    need(bypass.length === 0,
      `✗ pane：以下整页调用点在零第三方 / 未知贡献时仍可挂载：${bypass.join(', ')}`);
  }

  return problems;
}

/** 静态扇出摘要（正常模式打印；供报告 / 人工核对）。 */
export function summarize(pane) {
  const text = (pane ?? '').replace(/\r\n/g, '\n');
  const detail = slice(text, 'private BasicSettingsDetail() {', ['private bundleComponentState(']) ?? '';
  const itemBranch = blockFrom(detail, 'if (this.itemHasContribution(scope)) {') ?? '';
  const stock = slice(text, 'private StockDiscover() {', ['private Discover() {']) ?? '';
  const stockGate = blockFrom(stock, 'if (this.hasThirdPartyBundles()) {') ?? '';
  const stockElse = blockFrom(stock, '} else {') ?? '';
  return {
    slotCalls: slotIndexes(text).length,
    zeroBypassCallSites: ungatedSlots(text),
    zeroThirdPartyMaxPages: ungatedSlots(text).length,
    itemConfirmedSimultaneous: ITEM_REAL_BUILDERS.filter((name) => itemBranch.includes('this.' + name + '(scope)') ||
      (name === 'ItemContributionBadges' && itemBadgesNested(text, detail, itemBranch))).length,
    bundleConfirmedSimultaneous: BUNDLE_REAL_BUILDERS.filter((name) => {
      const fn = blockFrom(text, 'private ' + name + '(bundle: string) {');
      const inner = fn === undefined ? undefined : blockFrom(fn, 'if (this.bundleHasContribution(bundle)) {');
      return inner !== undefined && inner.includes('DesktopPluginManagerSlot({');
    }).length,
    marketSlotWhenThirdPartyOnly: stockGate.includes('DesktopPluginManagerSlot({') && stockElse.trim() === 'this.Discover()',
    hiddenWorktreeKeepAlive: /if \(this\.worktreeVisited && this\.detailName === DESKTOP_FORGE_BUNDLE\)/.test(text) ? 1 : 0,
  };
}

function readAll() {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) {
    const full = join(ROOT, rel);
    if (!existsSync(full)) throw new Error('缺少前置文件：' + full);
    out[key] = readFileSync(full, 'utf8');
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
      pane: files.pane.replace(/\r\n/g, '\n'),
      slot: files.slot.replace(/\r\n/g, '\n'),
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

    // 旧实现 1：控制卡槽位无条件挂（零第三方进列表即整页 + 45s 空驻留）
    const oldControl = clone();
    oldControl.pane = rep(oldControl.pane,
      "if (this.hasThirdPartyBundles()) {\n        if (this.active && this.tab === 'bundles' && this.canManageCatalog() && this.catalogLoaded &&",
      "if (this.active && this.tab === 'bundles' && this.canManageCatalog() && this.catalogLoaded &&");
    expectFail('旧实现：控制卡槽位无 hasThirdPartyBundles 门控（零第三方仍挂整页）', oldControl);

    // 旧实现 2：市场页无条件整页接管
    const oldStock = clone();
    oldStock.pane = rep(oldStock.pane,
      "if (this.hasThirdPartyBundles()) {\n        DesktopPluginManagerSlot({\n          slot: DESKTOP_PLUGIN_MANAGER_SLOT_TAB,",
      "if (true) {\n        DesktopPluginManagerSlot({\n          slot: DESKTOP_PLUGIN_MANAGER_SLOT_TAB,");
    expectFail('旧实现：StockDiscover 无条件整页接管市场（零第三方）', oldStock);

    const oldStockElse = clone();
    oldStockElse.pane = rep(oldStockElse.pane,
      "      } else {\n        this.Discover()\n      }\n    }.width('100%')",
      "      }\n    }.width('100%')");
    expectFail('旧实现：StockDiscover 缺 else 原生 Discover 分支', oldStockElse);

    // 旧实现 3：Worktree 行配置无条件整页
    const oldWorktree = clone();
    oldWorktree.pane = rep(oldWorktree.pane, 'slotEnabled: this.thirdPartySlotEnabled(),', 'slotEnabled: true,');
    expectFail('旧实现：Worktree 行配置无条件整页（零第三方）', oldWorktree);

    // 旧实现 4：隐藏的 WorktreeDetail 仍保活整页（返回概览后与探针 / 真实槽叠加）
    const oldHidden = clone();
    oldHidden.pane = rep(oldHidden.pane,
      'if (this.componentDetail && this.worktreeVisited && this.detailName === DESKTOP_FORGE_BUNDLE) {',
      'if (this.worktreeVisited && this.detailName === DESKTOP_FORGE_BUNDLE) {');
    expectFail('旧实现：WorktreeDetail 隐藏态仍保活整页（旧隐藏仍挂）', oldHidden);

    // 新分支：ConfigRowDetail 去掉可用性条件（调用分支 / 槽位复合门控）都要判红。
    const configRowBranchUngated = clone();
    configRowBranchUngated.pane = rep(configRowBranchUngated.pane,
      'else if (this.componentDetail && !this.worktreeVisited && this.detailName.length > 0 &&\n        this.activeConfigRowId.length > 0) {',
      'else if (this.componentDetail && !this.worktreeVisited && this.detailName.length > 0) {');
    expectFail('新分支：ConfigRowDetail 调用分支去掉 activeConfigRowId 可用性条件', configRowBranchUngated);

    const configRowSlotUngated = clone();
    configRowSlotUngated.pane = rep(configRowSlotUngated.pane,
      'slotEnabled: this.hasThirdPartyBundles() && this.activeConfigRowTarget().length > 0,',
      'slotEnabled: this.hasThirdPartyBundles(),');
    expectFail('新分支：ConfigRowDetail 槽位去掉 activeConfigRowTarget 可用性条件', configRowSlotUngated);

    // 旧实现 5：探针在确认贡献后仍不卸载（真实槽 + 探针重复整页）
    const itemProbeKept = clone();
    itemProbeKept.pane = rep(itemProbeKept.pane, 'if (!this.itemHasContribution(request.scope)) {', 'if (true) {');
    expectFail('旧实现：item 探针确认有贡献后仍常驻（真实槽 + 探针重复整页）', itemProbeKept);

    const bundleProbeKept = clone();
    bundleProbeKept.pane = rep(bundleProbeKept.pane, 'if (!this.bundleHasContribution(request.scope)) {', 'if (true) {');
    expectFail('旧实现：bundle 探针确认有贡献后仍常驻（真实槽 + 探针重复整页）', bundleProbeKept);

    // 旧实现 6：空 / 零贡献仍挂真实槽（bundle 三面 + item 四面同时扇出）
    const emptyBundle = clone();
    emptyBundle.pane = rep(emptyBundle.pane, 'if (this.bundleHasContribution(bundle)) {', 'if (true) {');
    expectFail('旧实现：bundle 空贡献仍挂 3 条真实槽', emptyBundle);

    const emptyItem = clone();
    emptyItem.pane = rep(emptyItem.pane, 'if (this.itemHasContribution(scope)) {', 'if (true) {');
    expectFail('旧实现：item 空贡献仍挂 4 面整页扇出（旧多面同时挂载）', emptyItem);

    // 嵌套认可不得放宽：徽标移入 ItemOfficialHead 后，缺掩码 / 重复调用 / 页头不在确认分支都要判红。
    const badgeUngated = clone();
    badgeUngated.pane = rep(badgeUngated.pane,
      "      if (this.itemSlotAllows(scope, DETAIL_MASK_BADGE)) {\n        Row() {\n          this.ItemContributionBadges(scope)\n        }.layoutWeight(1)\n      }",
      "      Row() {\n        this.ItemContributionBadges(scope)\n      }.layoutWeight(1)");
    expectFail('嵌套徽标：ItemOfficialHead 内徽标调用缺 DETAIL_MASK_BADGE 门控', badgeUngated);

    const badgeDuplicated = clone();
    badgeDuplicated.pane = rep(badgeDuplicated.pane,
      "            this.ItemOfficialHead(scope)\n            this.ItemOfficialBody(scope)",
      "            this.ItemOfficialHead(scope)\n            this.ItemContributionBadges(scope)\n            this.ItemOfficialBody(scope)");
    expectFail('嵌套徽标：ItemContributionBadges 在 ItemOfficialHead 外重复调用', badgeDuplicated);

    const badgeHeadOutside = clone();
    badgeHeadOutside.pane = rep(badgeHeadOutside.pane,
      "            this.ItemOfficialHead(scope)\n            this.ItemOfficialBody(scope)",
      "            this.ItemOfficialBody(scope)");
    expectFail('嵌套徽标：ItemOfficialHead 调用不在 itemHasContribution(scope) 分支内', badgeHeadOutside);

    // R286 动态目录：贡献页正文槽去掉零第三方/目标门控，或一次性目录槽去掉读取态门控（变常驻探针）
    const contributedUngated = clone();
    contributedUngated.pane = rep(contributedUngated.pane,
      'if (this.hasThirdPartyBundles() && this.canManageCatalog() && this.managerTabTarget.length > 0) {',
      'if (true) {');
    expectFail('R286：ContributedManagerTab 去掉 hasThirdPartyBundles / target 门控', contributedUngated);

    const directoryReadPermanent = clone();
    directoryReadPermanent.pane = rep(directoryReadPermanent.pane,
      'if (this.managerTabReadActive && this.active && this.hasThirdPartyBundles() && this.canManageCatalog()) {',
      'if (this.hasThirdPartyBundles() && this.canManageCatalog()) {');
    expectFail('R286：一次性目录槽去掉 managerTabReadActive 门控（零第三方仍常驻）', directoryReadPermanent);

    // 旧实现 7：切换 item 详情不复位旧贡献结论（旧 target 槽位不卸载）
    const staleItem = clone();
    staleItem.pane = rep(staleItem.pane, "this.itemContributionScope = '';\n    this.itemContributionEpoch += 1;", '');
    expectFail('旧实现：openSettingsDetail 未清空旧 target / 推进 epoch', staleItem);

    const staleBundle = clone();
    staleBundle.pane = rep(staleBundle.pane,
      "this.bundleContributionScope = '';\n    this.bundleContributionEpoch += 1;", '');
    expectFail('旧实现：openBundle 未清空旧 bundle target / 推进 epoch', staleBundle);

    if (failures.length > 0) {
      console.error(`❌ 自检失败 ${failures.length} 项`);
      process.exit(1);
    }
    console.log(`自检通过：${mutationCount} 个变异体全部判红（旧控制卡无条件 / 旧市场整页 / 旧 Worktree 无条件 / 旧隐藏保活 / 旧探针重复 / 旧空贡献多面 / 旧切换不卸载）`);
    return;
  }

  if (errors.length > 0) {
    for (const error of errors) console.log('  ' + error);
    console.error(`❌ PluginsPane 整页扇出 / 按需挂载（R25-6）${errors.length} 项不成立`);
    process.exit(1);
  }
  const s = summarize(files.pane);
  console.log(`✅ PluginsPane 整页扇出收敛（R25-6）：${s.slotCalls} 个槽位调用点全部门控；` +
    `零第三方整页 ${s.zeroThirdPartyMaxPages}；隐藏 Worktree 保活 ${s.hiddenWorktreeKeepAlive}；` +
    `确认后同时存活 item ${s.itemConfirmedSimultaneous} / bundle ${s.bundleConfirmedSimultaneous}（探针已卸载）；` +
    `市场仅第三方时整页 ${s.marketSlotWhenThirdPartyOnly ? 1 : 0}`);
}

if (process.argv[1] !== undefined && process.argv[1].endsWith('check-plugins-pane-fanout-r25.mjs')) { main(); }