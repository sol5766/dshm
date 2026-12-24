#!/usr/bin/env node
/**
 * 门禁 R20-A（插件槽位探针无障碍 / 探测 WebView 卸载去重 / 刷新钮播报）：
 *
 * 1. `probeOnly` 1vp 探针只用于量高，量到高度后也不得留在 Tab / 读屏树：
 *    · DesktopNativePluginSurface：`managerSlotMode()` 下 `managerSlotProbe` 的
 *      webHitTest / webAccessible / webFocusable 恒为关闭，根容器 `no-hide-descendants`；
 *    · DesktopPluginsPane：两条 1vp 探针包装容器带 `accessibilityLevel('no-hide-descendants')`
 *      + `focusable(false)`；外层只包探针，不阻断真实贡献槽位。
 * 2. WebView 去重（确认后卸载探针）：
 *    · item 详情探针确认后卸载（`if (!this.itemHasContribution(request.scope))`），无第三方不挂；
 *    · bundle 详情改为单条合并探针（`BundleContributionProbe`），确认后卸载探针，
 *      三处真实贡献位（actions / badge / section）只在 `bundleHasContribution` 后挂载；
 *    · 切换/关闭详情时 epoch 自增，迟到回报作废。
 * 3. 刷新钮读屏：
 *    · 扫描进度 / 最终结果通过既有 `announceForAccessibilityNotInterrupt` 单次播报；
 *    · 空闲态 accessibilityText 与 accessibilityDescription 不得重复读“刷新”；
 *    · R17 几何 / 描边 / 白字 / 图标 colorFilter / focusBox / disabled 保留。
 *
 * 用法：node tools/check-plugin-probe-r20.mjs [--self-test]
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  pane: 'entry/src/main/ets/desktop/DesktopPluginsPane.ets',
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

/** 纯判定：t = { pane, surface }（可传变异文本）。 */
export function judge(t) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push(msg); };
  const pane = (t.pane ?? '').replace(/\r\n/g, '\n');
  const surface = (t.surface ?? '').replace(/\r\n/g, '\n');
  need(pane.length > 0, '✗ 缺少 DesktopPluginsPane.ets');
  need(surface.length > 0, '✗ 缺少 DesktopNativePluginSurface.ets');

  // ── 1. probeOnly 探针不进 Tab / 读屏树 ───────────────────────────────────
  {
    const hit = slice(surface, 'private webHitTest(): HitTestMode {', ['private webAccessible(): boolean {']);
    need(hit !== undefined, '✗ surface：找不到 webHitTest()');
    if (hit !== undefined) {
      need(hit.includes('if (this.managerSlotMode()) { return !this.managerSlotProbe && this.bodyReady && this.managerSlotHeight > 0 ? HitTestMode.Default : HitTestMode.None; }'),
        '✗ surface：probeOnly 探针面量高后仍接管命中（webHitTest 未排除 managerSlotProbe）');
    }
    for (const [sig, end, label] of [
      ['private webAccessible(): boolean {', ['/**\n   * ArkWeb 是否允许被键盘聚焦', 'private webFocusable(): boolean {'], 'webAccessible'],
      ['private webFocusable(): boolean {', ['private focusInputOverlayPageOnPress(): void {'], 'webFocusable'],
    ]) {
      const body = slice(surface, sig, end);
      need(body !== undefined, '✗ surface：找不到 ' + label + '()');
      if (body !== undefined) {
        need(body.includes('if (this.managerSlotMode()) { return !this.managerSlotProbe && this.bodyReady && this.managerSlotHeight > 0; }'),
          `✗ surface：${label}() 未对 probeOnly 探针恒关（旧实现量高后仍可读屏/聚焦）`);
      }
    }
    const webChain = slice(surface, 'private pageWeb() {', ['private menuIcon(key: string)']);
    need(webChain !== undefined, '✗ surface：找不到 pageWeb()');
    if (webChain !== undefined) {
      need(webChain.includes('.focusable(this.webFocusable())'),
        '✗ surface：pageWeb 丢失 .focusable(this.webFocusable())');
      need(webChain.includes(".accessibilityLevel(this.webAccessible() ? 'auto' : 'no-hide-descendants')"),
        '✗ surface：pageWeb 丢失 accessibilityLevel 门控');
    }
    const root = surface.slice(surface.lastIndexOf('  build() {'));
    need(root.length > 0, '✗ surface：找不到 build()');
    if (root.length > 0) {
      need(root.includes(".accessibilityLevel(this.managerSlotProbe ? 'no-hide-descendants' : 'auto')"),
        '✗ surface：根容器未对 probeOnly 隐藏整棵无障碍子树（旧探针仍可读屏）');
    }
    const hiddenProbeWrappers = countOf(pane,
      ".width(1).height(1).position({ x: 0, y: 0 }).hitTestBehavior(HitTestMode.None)\n            // R20-A：1vp 探针只用于测量，不得留在 Tab / 读屏树；外层只包探针，不阻断真实槽位。\n            .accessibilityLevel('no-hide-descendants').focusable(false)") +
      countOf(pane,
        ".width(1).height(1).position({ x: 0, y: 0 }).hitTestBehavior(HitTestMode.None)\n          .accessibilityLevel('no-hide-descendants').focusable(false)");
    need(hiddenProbeWrappers >= 2,
      `✗ pane：1vp 探针包装缺少 no-hide-descendants + focusable(false)（仅 ${hiddenProbeWrappers}/2 处；旧探针会留在 Tab/读屏树）`);
    need(countOf(pane, ".accessibilityLevel('no-hide-descendants').focusable(false)") >= 2,
      '✗ pane：探针容器 a11y 隐藏 / 不可聚焦标记不足 2 处');
  }

  // ── 2. WebView 去重：确认后卸载探针，不并行挂 3 条可选槽探测 ───────────────
  {
    const basic = slice(pane, 'private BasicSettingsDetail() {', ['private bundleComponentState(']);
    need(basic !== undefined, '✗ pane：找不到 BasicSettingsDetail()');
    if (basic !== undefined) {
      need(basic.includes('if (!this.itemHasContribution(request.scope)) {'),
        '✗ pane：item 详情探针确认有贡献后仍常驻（缺少 !itemHasContribution 卸载条件；旧实现 5 条 WebView）');
      need(countOf(basic, 'probeOnly: true') === 1,
        '✗ pane：BasicSettingsDetail 的 probeOnly 探针数量异常');
      need(basic.includes('slotEnabled: this.hasThirdPartyBundles(),\n              slotVisible: this.itemDetailVisible(request.scope),\n              optional: true,\n              probeOnly: true,'),
        '✗ pane：item 探针未按 hasThirdPartyBundles 收起 / 未按当前 scope 可见性接线（无第三方包仍挂隐藏 WebView）');
      need(basic.includes('slotVisible: this.itemDetailVisible(request.scope),'),
        '✗ pane：item 探针 slotVisible 未按当前请求 scope 接线');
      need(basic.includes('this.acceptItemContribution(request.scope, request.epoch, occupied)'),
        '✗ pane：item 探针回调丢失原始 scope/epoch');
    }
    const probe = slice(pane, 'private BundleContributionProbe() {', ['@Builder\n  private BundleOverview() {']);
    need(probe !== undefined, '✗ pane：缺少 bundle 详情合并探针 BundleContributionProbe()（旧实现三处可选槽并行探测）');
    if (probe !== undefined) {
      need(probe.includes('if (!this.bundleHasContribution(request.scope)) {'),
        '✗ pane：bundle 合并探针确认后不卸载（缺少 !bundleHasContribution 条件）');
      need(probe.includes('probeOnly: true'),
        '✗ pane：bundle 合并探针必须是 probeOnly');
      need(probe.includes("target: 'bundle:' + request.scope"),
        '✗ pane：bundle 合并探针目标未钉到 bundle:<包名>');
      need(probe.includes('slotEnabled: this.hasThirdPartyBundles(),'),
        '✗ pane：bundle 合并探针未按 hasThirdPartyBundles 收起');
      need(probe.includes('slotVisible: this.bundleDetailVisible(request.scope),'),
        '✗ pane：bundle 合并探针 slotVisible 未按当前请求 scope 接线');
      need(probe.includes('this.acceptBundleContribution(request.scope, request.epoch, occupied)'),
        '✗ pane：bundle 合并探针回调丢失原始 scope/epoch');
      need(probe.includes("accessibilityLevel('no-hide-descendants').focusable(false)"),
        '✗ pane：bundle 合并探针容器未隐藏无障碍 / 不可聚焦');
    }
    for (const call of ['this.BundleContributionActions(this.detailName)',
      'this.BundleContributionBadges(this.detailName)', 'this.BundleContributionSections(this.detailName)']) {
      need(pane.includes(call), '✗ pane：bundle 详情丢失真实贡献位调用 ' + call);
    }
    need(pane.includes('this.BundleContributionProbe()'), '✗ pane：BundleOverview 未挂合并探针');
    const gatedSlots = countOf(pane, 'if (this.bundleHasContribution(bundle)) {');
    need(gatedSlots >= 3,
      `✗ pane：bundle 三处贡献位必须在确认后才挂载（实际 ${gatedSlots}/3 处；旧实现装第三方包即并行挂 3 条探测 WebView）`);
    const acceptBundle = slice(pane, 'private acceptBundleContribution(', ['private showingMore()']);
    need(acceptBundle !== undefined, '✗ pane：缺少 acceptBundleContribution');
    if (acceptBundle !== undefined) {
      need(acceptBundle.includes('bundle !== this.detailName') && acceptBundle.includes('epoch !== this.bundleContributionEpoch'),
        '✗ pane：bundle 贡献回报未校验当前包 / epoch（迟到报告会被误采纳）');
    }
    need(countOf(pane, 'this.bundleContributionEpoch += 1;') >= 2,
      '✗ pane：切换 / 关闭 bundle 详情时未推进 bundleContributionEpoch');
    need(countOf(pane, 'this.itemContributionEpoch += 1;') >= 4,
      '✗ pane：切换 item / bundle 详情时未推进 itemContributionEpoch');
    need(countOf(pane, 'probeOnly: true') === 2,
      `✗ pane：probeOnly 探针应仅剩 item / bundle 两条合并探针（实际 ${countOf(pane, 'probeOnly: true')} 处）`);
    need(countOf(pane, 'slotEnabled: this.hasThirdPartyBundles()') >= 5,
      `✗ pane：item/bundle 探针与三处 bundle 贡献位都应按 hasThirdPartyBundles 收起（实际 ${countOf(pane, 'slotEnabled: this.hasThirdPartyBundles()')}/5）`);
  }

  // ── 3. 刷新钮：进度 / 结果播报 + 空闲不重复读“刷新” + R17 保留 ──────────────
  {
    need(pane.includes("@State @Watch('versionScanStateChanged') private versionScanState:") ||
      /@State\s+@Watch\('versionScanStateChanged'\)\s+private versionScanState\s*:/.test(pane),
      '✗ pane：versionScanState 缺少 changed 监听（旧无播报）');
    const handler = slice(pane, 'private versionScanStateChanged(): void {', ['private catalogBusyChanged(): void {']);
    need(handler !== undefined, '✗ pane：缺少 versionScanStateChanged() 播报处理');
    if (handler !== undefined) {
      need(handler.includes('if (state.scanning) {') && handler.includes("this.announce('version-scan-progress',"),
        '✗ pane：扫描进度未通过 announce 播报');
      need(handler.includes("$r('app.string.desktop_plugin_updates_progress')") &&
        handler.includes('[String(state.completed), String(state.total)]'),
        '✗ pane：扫描进度播报缺少 completed / total 数');
      need(handler.includes('if (!state.finished) { return; }'),
        '✗ pane：扫描结果在未完成 / 空状态时也会播报');
      need(handler.includes('state.available > 0') &&
        handler.includes("$r('app.string.desktop_plugin_updates_available')") &&
        handler.includes("this.announce('version-scan-result',"),
        '✗ pane：扫描结果“有 N 个可更新”未播报');
      need(handler.includes('state.refused > 0') && handler.includes("desktop_plugin_updates_failed"),
        '✗ pane：扫描结果“部分检查失败”未播报');
      need(handler.includes("desktop_plugin_updates_current"),
        '✗ pane：扫描结果“全部最新”未播报');
    }
    const announce = slice(pane, 'private announce(key: string, message: string): void {', ['private announceResource(']);
    need(announce !== undefined, '✗ pane：缺少 announce() 单次播报实现');
    if (announce !== undefined) {
      need(announce.includes("new accessibility.EventInfo('announceForAccessibilityNotInterrupt',") &&
        announce.includes('event.textAnnouncedForAccessibility = text;') &&
        announce.includes('accessibility.sendAccessibilityEvent(event)'),
        '✗ pane：announce 未用 announceForAccessibilityNotInterrupt 单次播报');
    }
    const header = slice(pane, 'private PageHeader() {', ['private detailBarTitle(): string {']);
    need(header !== undefined, '✗ pane：找不到 PageHeader()');
    if (header !== undefined) {
      need(header.includes(".accessibilityText(this.versionScanState.scanning ?\n          this.refreshDescription() : $r('app.string.desktop_plugin_updates_refresh'))"),
        '✗ pane：刷新钮 accessibilityText 门控被改动');
      need(header.includes(".accessibilityDescription(this.catalogBusy && !this.versionScanState.scanning ?\n          this.resourceText(this.refreshDescription()) : '')"),
        '✗ pane：刷新钮空闲态仍带描述（旧实现标签与描述都读“刷新”，读屏重复）');
      need(header.includes(".key('desktopPluginRefresh').height(32).padding({ left: 12, right: 12 }).borderRadius(Radius.M)"),
        '✗ pane：刷新钮 R17 几何（h32 / pad 12 / r12）回退');
      need(header.includes(".border({ width: 0.5, radius: Radius.M, color: $r('app.color.desktop_hairline_l3') })"),
        '✗ pane：刷新钮 R17 描边（0.5 / r12 / hairline-l3）回退');
      need(header.includes(".fontColor($r('sys.color.font_primary'))"),
        '✗ pane：刷新钮 R17 显式 label-primary 前景回退');
      need(header.includes("dsh_browser_refresh_outline") &&
        header.includes(".colorFilter($r('sys.color.font_primary'))"),
        '✗ pane：刷新图标 R17 colorFilter 回退');
      need(header.includes(".focusBox(desktopFocusBox()).focusOnTouch(false)") &&
        header.includes(".enabled(this.refreshEnabled())") &&
        header.includes(".opacity(this.refreshEnabled() ? 1 : 0.4)"),
        '✗ pane：刷新钮 focusBox / disabled 0.4 回退');
      need(header.includes("key('desktopPluginRefreshProgress')"),
        '✗ pane：刷新进度文本 key 丢失（既有门禁锚点）');
    }
    const desc = slice(pane, 'private refreshDescription(): Resource {', ['private async refreshInstalledPlugins()']);
    need(desc !== undefined, '✗ pane：缺少 refreshDescription()');
    if (desc !== undefined) {
      need(!desc.includes('desktop_plugin_updates_refresh'),
        '✗ pane：refreshDescription() 空闲态仍返回“刷新”（与 accessibilityText 重复朗读）');
      need(desc.includes('desktop_plugin_updates_progress'),
        '✗ pane：refreshDescription() 未保留扫描进度文案');
    }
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
    const clone = () => ({ ...files });
    const rep = (value, from, to) => value.split(from).join(to);

    // 旧 probe：量高后仍可读屏 / 聚焦 / 命中
    const oldAccessible = clone();
    oldAccessible.surface = oldAccessible.surface.replace(
      'if (this.managerSlotMode()) { return !this.managerSlotProbe && this.bodyReady && this.managerSlotHeight > 0; }\n    if (this.shellSlotMode()) { return this.bodyReady; }\n    if (this.nodeLaneMode())',
      'if (this.managerSlotMode()) { return this.bodyReady && this.managerSlotHeight > 0; }\n    if (this.shellSlotMode()) { return this.bodyReady; }\n    if (this.nodeLaneMode())');
    expectFail('旧 probe：webAccessible 量高后仍暴露读屏', oldAccessible);

    const oldFocusable = clone();
    oldFocusable.surface = oldFocusable.surface.replace(
      'if (this.managerSlotMode()) { return !this.managerSlotProbe && this.bodyReady && this.managerSlotHeight > 0; }\n    if (this.shellSlotMode()) { return this.bodyReady; }\n    // 原位通道',
      'if (this.managerSlotMode()) { return this.bodyReady && this.managerSlotHeight > 0; }\n    if (this.shellSlotMode()) { return this.bodyReady; }\n    // 原位通道');
    expectFail('旧 probe：webFocusable 量高后仍可聚焦', oldFocusable);

    const oldHit = clone();
    oldHit.surface = oldHit.surface.replace(
      'return !this.managerSlotProbe && this.bodyReady && this.managerSlotHeight > 0 ? HitTestMode.Default : HitTestMode.None;',
      'return this.bodyReady && this.managerSlotHeight > 0 ? HitTestMode.Default : HitTestMode.None;');
    expectFail('旧 probe：webHitTest 量高后仍接管命中', oldHit);

    const noRootHide = clone();
    noRootHide.surface = noRootHide.surface.replace(
      ".accessibilityLevel(this.managerSlotProbe ? 'no-hide-descendants' : 'auto')", ".accessibilityLevel('auto')");
    expectFail('旧 probe：根容器未隐藏探针无障碍子树', noRootHide);

    const noWrapperHide = clone();
    noWrapperHide.pane = rep(noWrapperHide.pane, ".accessibilityLevel('no-hide-descendants').focusable(false)", '');
    expectFail('旧 probe：1vp 探针包装容器仍留 Tab / 读屏树', noWrapperHide);

    // 旧 WebView：探针常驻 / bundle 三槽并行
    const probeStays = clone();
    probeStays.pane = rep(probeStays.pane, 'if (!this.itemHasContribution(request.scope)) {', 'if (true) {');
    expectFail('旧 WebView：item 探针确认后不卸载', probeStays);

    const bundleProbeStays = clone();
    bundleProbeStays.pane = rep(bundleProbeStays.pane, 'if (!this.bundleHasContribution(request.scope)) {', 'if (true) {');
    expectFail('旧 WebView：bundle 合并探针确认后不卸载', bundleProbeStays);

    const bundleSlotsGated = clone();
    bundleSlotsGated.pane = rep(bundleSlotsGated.pane, 'if (this.bundleHasContribution(bundle)) {', 'if (true) {');
    expectFail('旧 WebView：bundle 三处可选槽在确认前并行挂探测 WebView', bundleSlotsGated);

    const noBundleProbe = clone();
    noBundleProbe.pane = rep(noBundleProbe.pane, 'this.BundleContributionProbe()', '');
    expectFail('旧 WebView：bundle 详情缺少合并探针', noBundleProbe);

    const noThirdPartyGate = clone();
    noThirdPartyGate.pane = rep(noThirdPartyGate.pane, 'slotEnabled: this.hasThirdPartyBundles(),', '');
    expectFail('旧 WebView：没有第三方包仍挂隐藏探针', noThirdPartyGate);

    const itemProbeNoGate = clone();
    itemProbeNoGate.pane = itemProbeNoGate.pane.replace(
      'slotEnabled: this.hasThirdPartyBundles(),\n              slotVisible: this.itemDetailVisible(request.scope),\n              optional: true,\n              probeOnly: true,',
      'slotVisible: this.itemDetailVisible(request.scope),\n              optional: true,\n              probeOnly: true,');
    expectFail('旧 WebView：item 探针未按第三方包收起', itemProbeNoGate);

    const itemProbeNoVisible = clone();
    itemProbeNoVisible.pane = itemProbeNoVisible.pane.replace(
      '              slotVisible: this.itemDetailVisible(request.scope),\n', '');
    expectFail('item 探针缺少当前 scope 可见性接线', itemProbeNoVisible);

    const itemProbeWrongScope = clone();
    itemProbeWrongScope.pane = itemProbeWrongScope.pane.replace(
      'slotVisible: this.itemDetailVisible(request.scope),',
      'slotVisible: this.itemDetailVisible(this.settingsDetail),');
    expectFail('item 探针可见性未钉到请求 scope', itemProbeWrongScope);

    const bundleProbeNoVisible = clone();
    bundleProbeNoVisible.pane = bundleProbeNoVisible.pane.replace(
      '            slotVisible: this.bundleDetailVisible(request.scope),\n', '');
    expectFail('bundle 探针缺少当前 scope 可见性接线', bundleProbeNoVisible);

    const bundleProbeWrongScope = clone();
    bundleProbeWrongScope.pane = bundleProbeWrongScope.pane.replace(
      'slotVisible: this.bundleDetailVisible(request.scope),',
      'slotVisible: this.bundleDetailVisible(this.detailName),');
    expectFail('bundle 探针可见性未钉到请求 scope', bundleProbeWrongScope);

    // 旧无播报 / 重复
    const noWatch = clone();
    noWatch.pane = noWatch.pane.replace("@State @Watch('versionScanStateChanged') private versionScanState:", '@State private versionScanState:');
    expectFail('旧无播报：versionScanState 缺 changed 监听', noWatch);

    const noProgress = clone();
    noProgress.pane = rep(noProgress.pane, "this.announce('version-scan-progress',", "void (");
    expectFail('旧无播报：扫描进度未 announce', noProgress);

    const noResult = clone();
    noResult.pane = rep(noResult.pane, "this.announce('version-scan-result',", "void (");
    expectFail('旧无播报：扫描结果未 announce', noResult);

    const duplicateIdle = clone();
    duplicateIdle.pane = duplicateIdle.pane.replace(
      ".accessibilityDescription(this.catalogBusy && !this.versionScanState.scanning ?\n          this.resourceText(this.refreshDescription()) : '')",
      '.accessibilityDescription(this.refreshDescription())');
    expectFail('旧重复：空闲态标签与描述都读“刷新”', duplicateIdle);

    const oldRefreshDesc = clone();
    oldRefreshDesc.pane = oldRefreshDesc.pane.replace(
      "    return $r('app.string.desktop_plugin_loading_plugins');\n  }",
      "    return this.catalogBusy ? $r('app.string.desktop_plugin_loading_plugins') :\n      $r('app.string.desktop_plugin_updates_refresh');\n  }");
    expectFail('旧重复：refreshDescription 空闲态返回“刷新”', oldRefreshDesc);

    const r17Regression = clone();
    r17Regression.pane = r17Regression.pane.replace(".key('desktopPluginRefresh').height(32)", ".key('desktopPluginRefresh').height(28)");
    expectFail('R17 回退：刷新钮 h32 丢失', r17Regression);

    if (failures.length > 0) {
      console.error(`❌ 自检失败 ${failures.length} 项`);
      process.exit(1);
    }
    console.log(`自检通过：${mutationCount} 个变异体全部判红（旧 probe / 旧 WebView / 旧无播报 / 旧重复 / R17 回退）`);
    return;
  }

  if (errors.length > 0) {
    for (const error of errors) console.log('  ' + error);
    console.error(`❌ 插件探针 / WebView 去重 / 刷新播报 ${errors.length} 项不成立`);
    process.exit(1);
  }
  console.log('✅ 插件探针无障碍隐藏 + 确认后卸载探针（item / bundle 合并探针）+ 刷新钮进度/结果播报与空闲不重复 均通过');
}

if (process.argv[1] !== undefined && process.argv[1].endsWith('check-plugin-probe-r20.mjs')) { main(); }