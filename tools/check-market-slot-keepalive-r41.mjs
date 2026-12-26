// R41-2：插件市场 discover 槽在 PluginsPane 生命周期内保活（R40-3 #10 可选 S1）。
// 用法：node tools/check-market-slot-keepalive-r41.mjs [--self-test]
//
// 判据（任一项不成立即红）：
//   1. 旧离开市场即卸载：保活宿主条件只含「进入过市场 && 存在第三方」，不得掺入 tab / 详情活跃态；
//      主 Scroll 在 Pane 生命周期内保持挂载（进入二级详情只隐藏），宿主不随页签 / 子页卸载。
//   2. 旧每次占位替换：首次进入市场后，切到列表 / 运行 / 设置 / 二级详情再切回市场，
//      slot 不重建、WebView 不重挂、整页初始化与原生占位替换各只发生 1 次（切回 4 次场景）。
//   3. 旧零第三方误挂：零第三方不挂保活宿主（0 WebView / 0 轮询），市场仍即时走原生 Discover；
//      有第三方且已进入市场时，市场分支不再重复挂第二份 StockDiscover。
//   4. 旧隐藏不停表：隐藏时宿主 Visibility.None + 隐藏探针 + 停放闸（poolParked / hiddenProbeSurface），
//      Slot 暂停超时表并在可见时重新武装；隐藏期轮询 0、超时表 0；不写 enabled(false) 冻结 ArkWeb；
//      mounted() 不得掺 slotVisible（否则隐藏会卸载 WebView）；隐藏时原生兜底不渲染。
//   5. 旧焦点回退：隐藏态摘 Tab 序（Surface hiddenProbeSurface → focusable(false) / tabIndex(-1)）、
//      读屏（no-hide-descendants）与命中（HitTestMode.None）。
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  pane: 'entry/src/main/ets/desktop/DesktopPluginsPane.ets',
  slot: 'entry/src/main/ets/desktop/DesktopPluginManagerSlot.ets',
  surface: 'entry/src/main/ets/desktop/DesktopNativePluginSurface.ets'
};

function codeOnly(text) {
  return (text ?? '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

function sliceFrom(text, start, ends) {
  const at = text.indexOf(start);
  if (at < 0) return undefined;
  let to = text.length;
  for (const end of ends ?? []) {
    const hit = text.indexOf(end, at + start.length);
    if (hit >= 0 && hit < to) to = hit;
  }
  return text.slice(at, to);
}

function methodByRegex(text, signature) {
  const at = text.indexOf(signature);
  if (at < 0) return undefined;
  const rest = text.slice(at);
  const close = rest.search(/\n  \}/);
  return close < 0 ? rest : rest.slice(0, close + 4);
}

/**
 * 切回场景模型（4 次进入市场：首进 → 列表 → 市场 → 设置 → 市场 → 列表内二级详情 → 市场 → 离开 Pane）。
 * 旧实现（persistent=false）每次离开市场即卸载，切回重新挂整页 / 重新占位；
 * 新实现（persistent=true）只在首次进入时挂载并占位 1 次，切页签 / 进详情只隐藏停表，离开 Pane 释放。
 */
export function simulateSwitch(model, hasThirdParty = true) {
  const events = [
    { tab: 'bundles' },
    { tab: 'market' },
    { tab: 'bundles' },
    { tab: 'market' },
    { tab: 'settings' },
    { tab: 'market' },
    { tab: 'bundles', detail: true },
    { tab: 'market' },
    { tab: 'bundles' },
    { tab: 'bundles', paneAlive: false }
  ];
  let visited = false;
  let mounted = false;
  let loaded = false;
  let slotMounts = 0;
  let pageInits = 0;
  let placeholderReplaces = 0;
  let visiblePolls = 0;
  let hiddenPolls = 0;
  let hiddenTimeoutArmed = 0;
  let releases = 0;
  for (const ev of events) {
    const paneAlive = ev.paneAlive !== false;
    const marketActive = paneAlive && ev.tab === 'market' && !ev.detail;
    if (paneAlive && ev.tab === 'market') visited = true;
    const thirdPresent = hasThirdParty || model.mountsZeroThirdParty === true;
    let shouldMount = false;
    if (paneAlive && thirdPresent) {
      if (model.persistent) shouldMount = model.lazy === false ? true : visited;
      else shouldMount = marketActive;
    }
    if (shouldMount && !mounted) {
      mounted = true;
      loaded = false;
      slotMounts++;
      pageInits++;
      if (marketActive) placeholderReplaces++;
    } else if (!shouldMount && mounted) {
      mounted = false;
      loaded = false;
      releases++;
    }
    if (mounted) {
      if (marketActive) {
        visiblePolls++;
        loaded = true;
      } else {
        if (!model.stopsWhenHidden) hiddenPolls++;
        if (!model.pausesTimeout) hiddenTimeoutArmed++;
      }
    }
  }
  return {
    slotMounts, pageInits, placeholderReplaces, visiblePolls,
    hiddenPolls, hiddenTimeoutArmed, releases, loaded
  };
}

/** 纯判定：t = { pane, slot, surface }（可传变异文本）。 */
export function judge(t) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push(msg); };
  const pane = (t.pane ?? '').replace(/\r\n/g, '\n');
  const slot = (t.slot ?? '').replace(/\r\n/g, '\n');
  const surface = (t.surface ?? '').replace(/\r\n/g, '\n');
  need(pane.length > 0, '✗ 缺少 DesktopPluginsPane.ets');
  need(slot.length > 0, '✗ 缺少 DesktopPluginManagerSlot.ets');
  need(surface.length > 0, '✗ 缺少 DesktopNativePluginSurface.ets');
  if (problems.length > 0) return problems;

  const stock = sliceFrom(pane, 'private StockDiscover() {', ['private MarketSlotHost() {', '@Builder\n  private MarketSlotHost() {']);
  const host = sliceFrom(pane, 'private MarketSlotHost() {', ['@Builder\n  private Discover() {']);
  const keepAlive = methodByRegex(pane, 'private marketSlotKeepAlive(): boolean {');
  const discoverActive = methodByRegex(pane, 'private marketDiscoverActive(): boolean {');
  const showMarket = sliceFrom(pane, 'private showMarket(', ['private selectMarketSource(']);
  const pageScroll = sliceFrom(pane, 'Scroll(this.pageScroller) {', ['.visibility(this.detailName ? Visibility.None : Visibility.Visible)']);
  const pageScrollFull = pageScroll === undefined ? undefined : pageScroll + '.visibility(this.detailName ? Visibility.None : Visibility.Visible)';
  const mounted = sliceFrom(slot, 'private mountConditionsMet(): boolean {', ['private acceptHeight(']);
  const surfaceBody = sliceFrom(slot, 'private surfaceBody() {', ['/** 量到内容后']);
  const slotTimeout = sliceFrom(slot, 'private armTimeout(): void {', ['/** 探针是否已确认']);
  const slotVisibleChanged = methodByRegex(slot, 'private slotVisibleChanged(): void {');
  const unavailable = sliceFrom(slot, 'private unavailable() {', ['@Builder\n  private surfaceBody() {']);
  const probeFallback = sliceFrom(slot, 'if (this.showsProbeFallback()) {', ['} else {\n          this.slotSurface()']);
  const slotBuildProbe = sliceFrom(slot, '} else if (this.probeOnly) {', ['} else if (this.optional) {']);
  const marketBranch = sliceFrom(pane, "if (this.tab === 'market') {", ["} else if (this.tab === 'bundles') {"]);

  // ── 1. 首次进入市场后才挂保活宿主（有第三方）；零第三方不挂 ───────────────────
  need(pane.includes('@State private marketSlotVisited: boolean = false;'),
    '✗ pane：缺少 marketSlotVisited 生命周期状态（首进市场后保活）');
  need((pane.match(/this\.marketSlotVisited = true;/g) || []).length === 1 && showMarket !== undefined &&
    showMarket.includes('this.marketSlotVisited = true;'),
    '✗ pane：showMarket() 未在首次进入市场时标记 marketSlotVisited（切回市场无法挂载 / 或无谓重建）');
  need(keepAlive !== undefined && keepAlive.includes('this.marketSlotVisited') &&
    keepAlive.includes('this.hasThirdPartyBundles()'),
    '✗ pane：marketSlotKeepAlive() 未按「进入过市场 && hasThirdPartyBundles()」门控（旧零第三方误挂 WebView）');
  need(keepAlive !== undefined && !/this\.tab|marketDiscoverActive|this\.detailName|showingMore|this\.active/.test(keepAlive),
    '✗ pane：marketSlotKeepAlive() 掺入页签 / 活跃态 → 旧离开市场即卸载（每次切回重建占位）');
  need(discoverActive !== undefined && discoverActive.includes('this.active') &&
    discoverActive.includes("this.tab === 'market'") && discoverActive.includes('this.detailName.length === 0') &&
    discoverActive.includes('this.marketDetail === undefined') && discoverActive.includes('this.showingMore()') &&
    discoverActive.includes('this.settingsDetail.length > 0') && discoverActive.includes('this.canManageCatalog()'),
    '✗ pane：marketDiscoverActive() 未覆盖 活跃 / 页签 / 详情 / 设置详情 / 市场详情 / 更多页 全部口径');
  need(host !== undefined && host.includes('this.StockDiscover()'),
    '✗ pane：MarketSlotHost() 未承载 StockDiscover()');
  need(host !== undefined && codeOnly(host).includes('.visibility(this.marketDiscoverActive() ? Visibility.Visible : Visibility.None)'),
    '✗ pane：MarketSlotHost() 隐藏态未用 Visibility.None（不占位）');
  need(host !== undefined && codeOnly(host).includes('.hitTestBehavior(this.marketDiscoverActive() ? HitTestMode.Default : HitTestMode.None)') &&
    codeOnly(host).includes(".accessibilityLevel(this.marketDiscoverActive() ? 'auto' : 'no-hide-descendants')"),
    '✗ pane：MarketSlotHost() 隐藏态未摘命中 / 读屏（旧焦点 / 读屏回退）');
  need(host !== undefined && !codeOnly(host).includes('.enabled('),
    '✗ pane：MarketSlotHost() 使用了 enabled(...) 隐藏（旧 enabled(false) 会冻结 ArkWeb）');
  need(host !== undefined && !codeOnly(host).includes('.key('),
    '✗ pane：MarketSlotHost() 带 key（隐藏 / 恢复会重建 WebView → 旧每次占位替换）');
  need(pane.includes('if (this.marketSlotKeepAlive()) {\n            this.MarketSlotHost()\n          }'),
    '✗ pane：保活宿主未按 marketSlotKeepAlive 条件挂载（旧离开市场即卸载 / 旧每次切回占位替换）');
  need(pageScrollFull !== undefined &&
    pageScrollFull.includes('if (this.marketSlotKeepAlive()) {\n            this.MarketSlotHost()\n          }') &&
    pageScrollFull.includes('if (!this.detailName) {') &&
    pageScrollFull.indexOf('this.MarketSlotHost()') < pageScrollFull.indexOf('if (!this.detailName) {'),
    '✗ pane：保活宿主未位于主 Scroll 内 detailName 分支之外（进入二级详情会卸载 → 旧每次占位替换）');
  need(/\.visibility\(this\.detailName \? Visibility\.None : Visibility\.Visible\)/.test(pane) &&
    pageScrollFull !== undefined && pageScrollFull.includes('if (!this.detailName) {'),
    '✗ pane：主 Scroll 未在进入二级详情时保持挂载（只隐藏）→ 详情往返重建市场槽');
  need(!/}\s*else\s*\{\s*Scroll\(this\.pageScroller\)/.test(pane),
    '✗ pane：主 Scroll 仍挂在 detailName 的 else 分支（进入详情即卸载保活宿主）');
  need((pane.match(/this\.StockDiscover\(\)/g) || []).length === 2,
    '✗ pane：StockDiscover() 必须只有保活宿主 + 零第三方 / 未保活内联两处调用（旧重复挂第二份 discover）');
  need(marketBranch !== undefined &&
    marketBranch.includes('if (!this.marketSlotKeepAlive()) {\n                  this.StockDiscover()\n                }'),
    '✗ pane：市场页签分支未在保活时让位给保活宿主（旧重复挂第二份 discover）');
  need(stock !== undefined && stock.includes('if (this.hasThirdPartyBundles()) {') &&
    stock.includes('slot: DESKTOP_PLUGIN_MANAGER_SLOT_TAB,') &&
    stock.includes('fallbackWhileProbing: true') &&
    stock.includes('} else {\n        this.Discover()\n      }'),
    '✗ pane：StockDiscover 零第三方原生 Discover 分支回退');
  need(stock !== undefined && stock.includes('slotVisible: this.marketDiscoverActive()'),
    '✗ pane：StockDiscover 槽位未透传 slotVisible（隐藏态无法停表 / 摘焦点读屏）');

  // ── 2. Slot 隐藏不停表 / 不卸载 / 摘焦点读屏 / 恢复 ────────────────────────
  need(slot.includes("@Prop @Watch('slotVisibleChanged') slotVisible: boolean = true;"),
    '✗ slot：缺少 slotVisible 属性 / watch');
  need(surfaceBody !== undefined && surfaceBody.includes('hiddenProbeSurface: !this.slotVisible,') &&
    surfaceBody.includes('poolParked: !this.slotVisible,'),
    '✗ slot：surfaceBody 未透传 hiddenProbeSurface / poolParked = !slotVisible（旧隐藏不停表 / 旧焦点回退）');
  need(surfaceBody !== undefined && !codeOnly(surfaceBody).includes('.enabled(') &&
    !slot.includes('.enabled(this.slotVisible'),
    '✗ slot：槽位用 enabled(...) 实现隐藏（旧 enabled(false) 冻结 ArkWeb）');
  need(mounted !== undefined && !mounted.includes('slotVisible'),
    '✗ slot：挂载条件（mountConditionsMet / mounted）掺入 slotVisible（旧隐藏即卸载 WebView，不能保活）');
  need(slotTimeout !== undefined && slotTimeout.includes('!this.slotVisible') &&
    (slotTimeout.match(/!this\.slotVisible/g) || []).length >= 2,
    '✗ slot：armTimeout 守卫 / 超时回调未检查 slotVisible（旧隐藏仍走超时表 → 停放期误超时落兜底）');
  need(slotVisibleChanged !== undefined && slotVisibleChanged.includes('if (!this.slotVisible) {') &&
    slotVisibleChanged.includes('this.clearTimeout();') && slotVisibleChanged.includes('this.armTimeout();'),
    '✗ slot：slotVisibleChanged 隐藏未清超时表 / 可见未重新武装（旧隐藏不停表）');
  need(unavailable !== undefined && unavailable.includes('if (this.slotVisible) {') &&
    unavailable.includes('this.fallbackContent()') && probeFallback !== undefined &&
    probeFallback.includes('if (this.slotVisible) {') && probeFallback.includes('this.fallbackContent()'),
    '✗ slot：隐藏时仍渲染原生兜底（隐藏子树残留可聚焦 / 可读屏控件）');
  need(slotBuildProbe !== undefined && slotBuildProbe.includes('if (this.mounted()) { this.probeSurface() }'),
    '✗ slot：探针 1vp 挂载条件回退');

  // ── 3. Surface 既有隐藏探针 / 停放闸口径（只依赖，不改 Surface） ────────────────
  const webHit = sliceFrom(surface, 'private webHitTest(): HitTestMode {', ['private webAccessible(): boolean {']);
  const webAcc = sliceFrom(surface, 'private webAccessible(): boolean {', ['private webFocusable(): boolean {']);
  const webFocus = sliceFrom(surface, 'private webFocusable(): boolean {', ['private toastOverlayOnly(): boolean {']);
  const poolWatch = sliceFrom(surface, 'private poolParkChanged(): void {', ['private withdrawShell(): void {']);
  need(webHit !== undefined && webHit.includes('if (this.hiddenProbeSurface) { return HitTestMode.None; }'),
    '✗ surface：hiddenProbeSurface 未摘命中（旧焦点 / 命中回退）');
  need(webAcc !== undefined && webAcc.includes('if (this.hiddenProbeSurface) { return false; }'),
    '✗ surface：hiddenProbeSurface 未摘读屏（旧读屏回退）');
  need(webFocus !== undefined && webFocus.includes('if (this.hiddenProbeSurface) { return false; }'),
    '✗ surface：hiddenProbeSurface 未摘 Tab 序（旧焦点回退）');
  need(surface.includes('@Prop @Watch(\'poolParkChanged\') poolParked: boolean = false;') &&
    surface.includes('if (this.poolParked) { return false; }'),
    '✗ surface：poolParked 停放闸缺失（隐藏停表通道失效）');
  need(poolWatch !== undefined && poolWatch.includes('if (this.poolParked) {') &&
    poolWatch.includes('this.stop();'),
    '✗ surface：poolParkChanged 未在停放时 stop()（旧隐藏不停表）');

  // ── 4. 切回场景 / 隐藏停表模型：旧 4 次重建占位 vs 新 1 次 + 隐藏 0 轮询 / 0 超时表 ──
  const persistent = host !== undefined &&
    /if \(this\.marketSlotKeepAlive\(\)\) \{\n            this\.MarketSlotHost\(\)\n          \}/.test(pane) &&
    keepAlive !== undefined && !/marketDiscoverActive|this\.tab/.test(keepAlive) &&
    mounted !== undefined && !mounted.includes('slotVisible') &&
    !/if \(this\.marketSlotKeepAlive\(\) &&/.test(pane);
  const lazy = pane.includes('@State private marketSlotVisited: boolean = false;');
  const stopsWhenHidden = surfaceBody !== undefined &&
    surfaceBody.includes('hiddenProbeSurface: !this.slotVisible,') &&
    surfaceBody.includes('poolParked: !this.slotVisible,') &&
    host !== undefined && codeOnly(host).includes('Visibility.None') &&
    !/\.enabled\(/.test(codeOnly(host));
  const pausesTimeout = slotTimeout !== undefined &&
    (slotTimeout.match(/!this\.slotVisible/g) || []).length >= 2 &&
    slotVisibleChanged !== undefined && slotVisibleChanged.includes('this.clearTimeout();') &&
    slotVisibleChanged.includes('this.armTimeout();');
  const focusStripped = surfaceBody !== undefined &&
    surfaceBody.includes('hiddenProbeSurface: !this.slotVisible,') &&
    webFocus !== undefined && webFocus.includes('if (this.hiddenProbeSurface) { return false; }') &&
    host !== undefined && codeOnly(host).includes("'no-hide-descendants'") &&
    codeOnly(host).includes('HitTestMode.None');
  const mountsZeroThirdParty = keepAlive === undefined || !keepAlive.includes('this.hasThirdPartyBundles()');

  if (!persistent) {
    problems.push('✗ 保活不成立：宿主仍随页签 / 详情卸载或重建（旧每次切回占位替换）');
  }
  if (!focusStripped) {
    problems.push('✗ 隐藏焦点 / 读屏 / 命中未摘除（旧焦点回退）');
  }
  const model = { persistent, lazy, stopsWhenHidden, pausesTimeout, mountsZeroThirdParty };
  const next = simulateSwitch(model, true);
  const zero = simulateSwitch(model, false);
  if (next.slotMounts !== 1 || next.pageInits !== 1 || next.placeholderReplaces !== 1) {
    problems.push(`✗ 切回 4 次仍重建 / 占位替换：slot 挂载 ${next.slotMounts} / 整页 ${next.pageInits} / 占位替换 ${next.placeholderReplaces}（应 1 / 1 / 1）`);
  }
  if (next.hiddenPolls !== 0) {
    problems.push(`✗ 隐藏期仍轮询：${next.hiddenPolls} 次（应 0）`);
  }
  if (next.hiddenTimeoutArmed !== 0) {
    problems.push(`✗ 隐藏期超时表仍计时：${next.hiddenTimeoutArmed} 次（应 0）`);
  }
  if (next.visiblePolls < 4) {
    problems.push(`✗ 回到市场未恢复轮询：${next.visiblePolls} 次（应 ≥ 4）`);
  }
  if (zero.slotMounts !== 0 || zero.pageInits !== 0 || zero.visiblePolls !== 0 || zero.hiddenPolls !== 0) {
    problems.push(`✗ 零第三方仍挂 WebView / 轮询：slot 挂载 ${zero.slotMounts} / 整页 ${zero.pageInits} / 轮询 ${zero.visiblePolls + zero.hiddenPolls}（应 0）`);
  }
  return problems;
}

function readAll() {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) {
    out[key] = readFileSync(join(ROOT, rel), 'utf8');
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
      surface: files.surface.replace(/\r\n/g, '\n')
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

    // 1) 旧离开市场即卸载（保活条件掺入活跃态 / 宿主按活跃态卸载）
    const oldLeaveUnmount = clone();
    oldLeaveUnmount.pane = rep(oldLeaveUnmount.pane,
      'return this.marketSlotVisited && this.hasThirdPartyBundles();',
      'return this.marketSlotVisited && this.hasThirdPartyBundles() && this.tab === \'market\';');
    expectFail('旧离开市场即卸载：保活条件掺入 tab', oldLeaveUnmount);

    const oldHostActiveGate = clone();
    oldHostActiveGate.pane = rep(oldHostActiveGate.pane,
      'if (this.marketSlotKeepAlive()) {\n            this.MarketSlotHost()\n          }',
      'if (this.marketSlotKeepAlive() && this.marketDiscoverActive()) {\n            this.MarketSlotHost()\n          }');
    expectFail('旧离开市场即卸载：宿主按活跃态挂载', oldHostActiveGate);

    const oldDetailUnmount = clone();
    oldDetailUnmount.pane = rep(oldDetailUnmount.pane,
      'if (this.marketSlotKeepAlive()) {\n            this.MarketSlotHost()\n          }',
      'if (this.marketSlotKeepAlive() && !this.detailName) {\n            this.MarketSlotHost()\n          }');
    expectFail('旧进入详情即卸载保活宿主', oldDetailUnmount);

    // 2) 旧每次切回占位替换（宿主带 key / 主 Scroll 仍在 detail else 分支）
    const oldKeyRemount = clone();
    oldKeyRemount.pane = rep(oldKeyRemount.pane,
      '.width(\'100%\')\n    .visibility(this.marketDiscoverActive() ? Visibility.Visible : Visibility.None)',
      '.width(\'100%\').key(this.tab)\n    .visibility(this.marketDiscoverActive() ? Visibility.Visible : Visibility.None)');
    expectFail('旧每次切回占位替换：宿主带随页签变化的 key', oldKeyRemount);

    const oldElseScroll = clone();
    oldElseScroll.pane = oldElseScroll.pane.replace('      Scroll(this.pageScroller) {',
      '      } else {\n        Scroll(this.pageScroller) {');
    expectFail('旧进入详情卸载主 Scroll：else 分支回归', oldElseScroll);

    const oldUnmountOnHide = clone();
    oldUnmountOnHide.slot = rep(oldUnmountOnHide.slot,
      'this.launchUrl.length > 0 && this.error.length === 0;',
      'this.launchUrl.length > 0 && this.error.length === 0 && this.slotVisible;');
    expectFail('旧隐藏即卸载 WebView：挂载条件掺 slotVisible', oldUnmountOnHide);

    // 3) 旧零第三方误挂
    const oldZeroMount = clone();
    oldZeroMount.pane = rep(oldZeroMount.pane,
      'return this.marketSlotVisited && this.hasThirdPartyBundles();',
      'return this.marketSlotVisited;');
    expectFail('旧零第三方误挂保活 WebView', oldZeroMount);

    const oldDuplicateDiscover = clone();
    oldDuplicateDiscover.pane = rep(oldDuplicateDiscover.pane,
      'if (!this.marketSlotKeepAlive()) {\n                  this.StockDiscover()\n                }',
      'this.StockDiscover()');
    expectFail('旧重复挂第二份 discover', oldDuplicateDiscover);

    const oldNoVisitedMark = clone();
    oldNoVisitedMark.pane = rep(oldNoVisitedMark.pane,
      'this.marketSlotVisited = true;\n    this.tab = \'market\';',
      'this.tab = \'market\';');
    expectFail('旧未在进入市场时标记 visited（有第三方也不挂保活）', oldNoVisitedMark);

    // 4) 旧隐藏不停表
    const oldNoPark = clone();
    oldNoPark.slot = rep(oldNoPark.slot, 'poolParked: !this.slotVisible,', 'poolParked: false,');
    expectFail('旧隐藏不停表：poolParked 未随隐藏置真', oldNoPark);

    const oldTimeoutRuns = clone();
    oldTimeoutRuns.slot = rep(oldTimeoutRuns.slot,
      'if (!this.slotEnabled || !this.slotVisible || this.launchUrl.length === 0 ||',
      'if (!this.slotEnabled || this.launchUrl.length === 0 ||');
    if (oldTimeoutRuns.slot === clone().slot) failures.push('变异体未生效：armTimeout 守卫漏 slotVisible 替换目标未命中');
    expectFail('旧隐藏超时表仍计时：armTimeout 守卫漏 slotVisible', oldTimeoutRuns);

    const oldVisibleNoClear = clone();
    oldVisibleNoClear.slot = rep(oldVisibleNoClear.slot,
      '  private slotVisibleChanged(): void {\n    if (!this.slotVisible) {\n      this.slotWasHidden = true;\n      this.clearTimeout();\n      return;\n    }',
      '  private slotVisibleChanged(): void {\n    if (!this.slotVisible) {\n      this.slotWasHidden = true;\n      return;\n    }');
    expectFail('旧隐藏不停表：slotVisibleChanged 未清超时表', oldVisibleNoClear);

    const oldEnabledFreeze = clone();
    oldEnabledFreeze.pane = rep(oldEnabledFreeze.pane,
      '.accessibilityLevel(this.marketDiscoverActive() ? \'auto\' : \'no-hide-descendants\')',
      '.enabled(this.marketDiscoverActive())\n    .accessibilityLevel(this.marketDiscoverActive() ? \'auto\' : \'no-hide-descendants\')');
    expectFail('旧 enabled(false) 冻结 ArkWeb', oldEnabledFreeze);

    // 5) 旧焦点回退
    const oldNoProbeHide = clone();
    oldNoProbeHide.slot = rep(oldNoProbeHide.slot,
      'hiddenProbeSurface: !this.slotVisible,', 'hiddenProbeSurface: false,');
    expectFail('旧焦点 / 读屏 / 命中回退：hiddenProbeSurface 未随隐藏置真', oldNoProbeHide);

    const oldA11yNoHide = clone();
    oldA11yNoHide.pane = rep(oldA11yNoHide.pane,
      '.accessibilityLevel(this.marketDiscoverActive() ? \'auto\' : \'no-hide-descendants\')',
      '.accessibilityLevel(\'auto\')');
    expectFail('旧隐藏子树未退出读屏：宿主 no-hide-descendants 丢失', oldA11yNoHide);

    const oldFallbackLeft = clone();
    oldFallbackLeft.slot = rep(oldFallbackLeft.slot,
      '      if (this.slotVisible) {\n        this.fallbackContent()\n      }',
      '      this.fallbackContent()');
    expectFail('旧隐藏仍渲染原生兜底（可聚焦残留）', oldFallbackLeft);

    const oldProbeFallbackLeft = clone();
    oldProbeFallbackLeft.slot = rep(oldProbeFallbackLeft.slot,
      '            if (this.slotVisible) {\n              this.fallbackContent()\n            }',
      '            this.fallbackContent()');
    expectFail('旧探测期隐藏仍渲染原生兜底（可聚焦残留）', oldProbeFallbackLeft);

    if (failures.length > 0) {
      console.error(`❌ 自检失败 ${failures.length} 项`);
      process.exit(1);
    }
    console.log(`自检通过：${mutationCount} 个旧实现 / 回退变异体全部判红（离开市场卸载 / 切回占位替换 / 零第三方误挂 / 隐藏不停表 / 焦点读屏回退 / enabled 冻结）`);
    return;
  }

  if (errors.length > 0) {
    for (const error of errors) console.log('  ' + error);
    console.error(`❌ 市场 discover 槽保活（R41-2）${errors.length} 项不成立`);
    process.exit(1);
  }
  const oldModel = { persistent: false, lazy: true, stopsWhenHidden: true, pausesTimeout: true };
  const newModel = { persistent: true, lazy: true, stopsWhenHidden: true, pausesTimeout: true };
  const oldM = simulateSwitch(oldModel, true);
  const newM = simulateSwitch(newModel, true);
  const zeroM = simulateSwitch(newModel, false);
  console.log(`✅ 插件市场 discover 槽在 PluginsPane 生命周期内保活（R41-2 / S1）：宿主持久挂载 + 隐藏停表摘焦点 + 零第三方 0 挂载`);
  console.log(`   切回 4 次对照：旧 slot 挂载 ${oldM.slotMounts} / 整页 ${oldM.pageInits} / 占位替换 ${oldM.placeholderReplaces} → 新 ${newM.slotMounts} / ${newM.pageInits} / ${newM.placeholderReplaces}；隐藏期轮询 ${newM.hiddenPolls}、超时表 ${newM.hiddenTimeoutArmed}；零第三方挂载 ${zeroM.slotMounts} / 轮询 ${zeroM.visiblePolls + zeroM.hiddenPolls}`);
}

if (process.argv[1] !== undefined && process.argv[1].endsWith('check-market-slot-keepalive-r41.mjs')) { main(); }