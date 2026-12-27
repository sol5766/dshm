#!/usr/bin/env node
// 第 9 轮插件 P1/P2 follow-up（G-01..G-15，不含 PF-17）+ 插件视觉/深色收口门禁。
// 用法：node tools/check-plugin-followup-5.mjs [--self-test]
// 只读；不运行构建/设备。自检注入反例确认每条断言可判红。
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
const has = (text, needle) => text.includes(needle);
const hasAll = (text, needles) => needles.every((n) => text.includes(n));

function stringMap(lang, file) {
  const j = JSON.parse(read(`entry/src/main/resources/${lang}/element/${file}`));
  const map = {};
  for (const row of j.string) map[row.name] = row.value;
  return map;
}

function colorMap(lang) {
  const j = JSON.parse(read(`entry/src/main/resources/${lang}/element/color.json`));
  const map = {};
  for (const row of j.color) map[row.name] = row.value;
  return map;
}

function placeholders(text) {
  return [...String(text).matchAll(/%(\d+\$)?s/g)].map((m) => m[0]).sort().join(',');
}

const FAILURE_FILE = 'desktop_plugin_install_failure.json';
const FAILURE_KEYS = [
  'network', 'network_all', 'network_host', 'not_found', 'no_matching_version', 'disk_full',
  'permission', 'build_blocked', 'build_blocked_manual', 'integrity', 'timeout', 'pnpm_missing',
  'generic', 'enabling', 'platform', 'not_bundle', 'already_installed', 'invalid_spec',
  'unknown_plugin', 'ambiguous_install', 'unexpected_package', 'operation_error', 'registry_separator'
].map((k) => 'desktop_plugin_install_failure_' + k);

export function loadSources() {
  const src = (name) => read(`entry/src/main/ets/desktop/${name}.ets`);
  return {
    install: src('DesktopPluginInstall'),
    installDialog: src('DesktopPluginInstallDialog'),
    pane: src('DesktopPluginsPane'),
    maintenance: src('DesktopPluginMaintenance'),
    maintenanceDialog: src('DesktopPluginMaintenanceDialog'),
    marketDetail: src('DesktopPluginMarketDetail'),
    bundleComponents: src('DesktopPluginBundleComponents'),
    factRow: src('DesktopMarketFactRow'),
    settings: src('DesktopPluginSettings'),
    failureBase: stringMap('base', FAILURE_FILE),
    failureEn: stringMap('en_US', FAILURE_FILE),
    discoverBase: stringMap('base', 'desktop_plugin_discover.json'),
    discoverEn: stringMap('en_US', 'desktop_plugin_discover.json'),
    authorityBase: stringMap('base', 'desktop_plugin_authority.json'),
    authorityEn: stringMap('en_US', 'desktop_plugin_authority.json'),
    marketBase: stringMap('base', 'desktop_plugin_market_detail.json'),
    marketEn: stringMap('en_US', 'desktop_plugin_market_detail.json'),
    colorBase: colorMap('base'),
    colorDark: colorMap('dark'),
    semanticGate: read('tools/check-ui-semantic-tokens.mjs')
  };
}

/** 返回失败断言 id 列表（空 = 通过）。sources 可被自检篡改。 */
export function verifyAll(s) {
  const failed = [];
  const need = (id, source, needles) => {
    if (!hasAll(source, needles)) failed.push(id);
  };
  const expect = (id, cond) => {
    if (!cond) failed.push(id);
  };

  // ---------- G-01 安装失败分类 ----------
  need('G-01-install-fields', s.install, [
    'failureKind: string = \'\';',
    'failureFailedAt: string = \'\';',
    'failureStage: string = \'\';',
    'failureEnabled: boolean = false;',
    'failureHasError: boolean = false;',
    'failureErrorCode: string = \'\';',
    'failureReason: string = \'\';',
    'failureHost: string = \'\';',
    'failureRegistries: string[] = [];',
    'private resetFailure(): void {',
    'this.failureKind = \'\';',
    'this.failureErrorCode = \'\';',
    'this.failureRegistries = [];',
    "getString(output, 'kind') ?? ''",
    "getString(value, 'failedAt') ?? ''",
    "getString(value, 'stage') ?? ''",
    "getString(errorRecord, 'code') ?? ''",
    "getString(errorRecord, 'diagnostic') ?? ''"
  ]);
  need('G-01-failure-sentence', s.installDialog, [
    'private failureSentence(): ResourceStr | undefined {',
    "if (installer.failureKind === 'build-blocked' && installer.pendingBuilds.length === 0) {",
    'desktop_plugin_install_failure_build_blocked_manual',
    'desktop_plugin_install_failure_network_host',
    "installer.failureKind === 'network' || installer.failureKind === 'timeout'",
    'desktop_plugin_install_failure_network_all',
    'this.failureRegistryList()',
    "switch (installer.failureKind)",
    "case 'pnpm-missing': return $r('app.string.desktop_plugin_install_failure_pnpm_missing');",
    "case 'integrity': return $r('app.string.desktop_plugin_install_failure_integrity');",
    "case 'unsupported-platform': return $r('app.string.desktop_plugin_install_failure_platform');",
    "case 'unexpected-package': return $r('app.string.desktop_plugin_install_failure_unexpected_package');",
    'desktop_plugin_install_failure_operation_error',
    "installer.failureStage === 'enable' && installer.failureEnabled",
    'desktop_plugin_install_failure_enabling',
    'desktop_plugin_install_failure_registry_separator'
  ]);
  const fsIdx = s.installDialog.indexOf('private failureSentence()');
  const fsEnd = s.installDialog.indexOf('private failureRawDiagnostic()', fsIdx);
  const failureBody = fsIdx >= 0 && fsEnd > fsIdx ? s.installDialog.slice(fsIdx, fsEnd) : '';
  expect('G-01-failure-order',
    failureBody.indexOf("installer.failureKind === 'build-blocked'") >= 0 &&
    failureBody.indexOf("installer.failureKind === 'build-blocked'") < failureBody.indexOf('switch (installer.failureKind)') &&
    failureBody.indexOf("installer.failureKind === 'network' || installer.failureKind === 'timeout'") <
      failureBody.indexOf('switch (installer.failureKind)') &&
    failureBody.indexOf("installer.failureStage === 'enable'") > failureBody.indexOf('switch (installer.failureKind)'));
  need('G-01-dialog-render', s.installDialog, [
    "this.installer.phase === 'failed' && this.failureSentence() !== undefined",
    "Text(this.failureSentence()).key('desktopPluginInstallFailure')",
    "Text($r('app.string.desktop_plugin_install_failure_enabling')).key('desktopPluginInstallFailedEnabling')",
    'private failureRawDiagnostic(): string {',
    "} else if (this.failureRawDiagnostic() !== '') {",
    "Text(this.failureRawDiagnostic())",
    "desktop_state_success_primary",
    "desktop_state_warn_primary"
  ]);
  expect('G-01-strings',
    FAILURE_KEYS.every((k) => typeof s.failureBase[k] === 'string' && typeof s.failureEn[k] === 'string') &&
    FAILURE_KEYS.every((k) => s.failureBase[k].trim() !== '' && s.failureEn[k].trim() !== '') &&
    FAILURE_KEYS.every((k) => placeholders(s.failureBase[k]) === placeholders(s.failureEn[k])) &&
    FAILURE_KEYS.every((k) => !/[\u3400-\u9fff]/.test(s.failureEn[k])) &&
    FAILURE_KEYS.some((k) => /[\u3400-\u9fff]/.test(s.failureBase[k])) &&
    s.failureBase.desktop_plugin_install_failure_registry_separator === '、' &&
    s.failureEn.desktop_plugin_install_failure_registry_separator === ', ' &&
    placeholders(s.failureBase.desktop_plugin_install_failure_network_all) === '%1$s' &&
    placeholders(s.failureBase.desktop_plugin_install_failure_network_host) === '%1$s');

  // ---------- G-02 Discover 列表失败分类 ----------
  need('G-02-discover', s.pane, [
    "private marketListFailure: string = '';",
    "result.error?.code === 'plugin-market/invalid-index' ? 'invalid' : 'fetch'",
    'desktop_plugin_discover_invalid',
    'desktop_plugin_discover_failed',
    'private marketSourceErrorText(result: RpcResult, fallback: Resource): string {',
    'private writeMarketSourceError(source: string, error: string): void {',
    'this.writeMarketSourceError(source, this.marketSourceErrorText(result, $r(\'app.string.desktop_plugin_discover_failed\')))',
    'this.marketListFailure = \'changed\';',
    '.accessibilityLevel(\'yes\')'
  ]);
  expect('G-02-strings',
    s.discoverBase.desktop_plugin_discover_invalid === '此索引的格式无效' &&
    s.discoverEn.desktop_plugin_discover_invalid === 'This index is not in a valid format.' &&
    !/[\u3400-\u9fff]/.test(s.discoverEn.desktop_plugin_discover_invalid));

  // ---------- G-03 包详情文档 骨架/错误/重试/a11y ----------
  need('G-03-bundle-document', s.pane, [
    'ForEach([90, 90, 50], (width: number, index: number): void => {',
    ".width(width + '%').height(12).borderRadius(Radius.XS)",
    ".backgroundColor($r('app.color.desktop_skeleton_fill'))",
    ".key('desktopPluginBundleDocumentSkeleton')",
    ".accessibilityLevel('yes').accessibilityText($r('app.string.desktop_plugin_document_loading'))",
    "Text(this.documentFailureLabel()).key('desktopPluginBundleDocumentError')",
    ".key('desktopPluginBundleDocumentRetry').height(28).padding({ left: 10, right: 10 }).borderRadius(Radius.S)",
    "if (this.active && this.host === this.bundleDetailHost) { this.bundleDetails?.retry(); }",
    "}.width('100%').accessibilityText($r('app.string.desktop_plugin_document_title'))"
  ]);
  const docIdx = s.pane.indexOf('private BundleDocument()');
  const docEnd = s.pane.indexOf('private BundleDetailHeader(', docIdx);
  const docBody = docIdx >= 0 && docEnd > docIdx ? s.pane.slice(docIdx, docEnd) : '';
  expect('G-03-bundle-document-dot',
    has(docBody, "Text('').width(6).height(6).borderRadius(Radius.PILL).accessibilityLevel('no')") &&
    has(docBody, "$r('app.color.desktop_state_error_primary')") &&
    has(docBody, '.layoutWeight(1).accessibilityLevel(\'yes\')'));

  // ---------- G-04 组件概览条件 ----------
  need('G-04-overview', s.pane, [
    "row.id === this.detailName && row.availability !== 'missing' && !(row.hasError && row.components.length === 0)"
  ]);

  // ---------- G-05 安装成功高亮 + 滚动 ----------
  need('G-05-highlight', s.pane, [
    'const BUNDLE_HIGHLIGHT_MS: number = 2400;',
    "const PLUGIN_PAGE_SCROLL_ID: string = 'desktopPluginPageScroll';",
    '@State private highlightName: string = \'\';',
    'private consumeInstallHighlight(): void {',
    'private showBundleHighlight(name: string): void {',
    '}, BUNDLE_HIGHLIGHT_MS);',
    'private scrollToHighlightedCard(): void {',
    'components.getRectangleById(PLUGIN_PAGE_SCROLL_ID)',
    'components.getRectangleById(this.bundleCardId(this.highlightName))',
    'ui.px2vp(',
    'this.pageScroller.scrollTo({',
    '.overlay(this.HighlightRing(row.id), { align: Alignment.Center })',
    '.opacity(this.highlightFade ? 0 : 1)',
    "$r('app.color.desktop_state_business_border')",
    '.id(PLUGIN_PAGE_SCROLL_ID)',
    'this.showBundleHighlight(name);'
  ]);
  need('G-05-install-highlight', s.install, [
    'private highlightBundle: string = \'\';',
    'takeHighlight(): string {',
    'this.highlightBundle = \'\';'
  ]);

  // ---------- G-06 Catalog 刷新失败文案 ----------
  need('G-06-refresh-state', s.pane, [
    '@State private catalogRefreshFailed: boolean = false;',
    'this.catalogRefreshFailed = this.catalogLoaded;',
    'this.catalogRefreshFailed = false;',
    'this.catalogRefreshFailed ? $r(\'app.string.desktop_plugin_refresh_error\') :',
    "$r('app.string.desktop_plugin_authority_error')",
    ".layoutWeight(1).accessibilityLevel('yes')"
  ]);
  expect('G-06-strings',
    s.authorityBase.desktop_plugin_refresh_error === '刷新失败，请重试' &&
    s.authorityEn.desktop_plugin_refresh_error === 'Refresh failed. Please try again.' &&
    !/[\u3400-\u9fff]/.test(s.authorityEn.desktop_plugin_refresh_error));

  // ---------- G-07 维护回滚原因 ----------
  need('G-07-maintenance-problem', s.maintenance, [
    'problemHasError: boolean = false;',
    'problemCode: string = \'\';',
    'this.problemHasError = error !== undefined;'
  ]);
  need('G-07-restored-detail', s.maintenanceDialog, [
    'private restoredDetail(): ResourceStr {',
    'detail: this.restoredDetail() };',
    '!this.model.problemHasError || this.model.problemCode === \'\'',
    'this.model.problemCode === \'operation-error\'',
    'const reason = this.resourceString(this.failureReason());',
    "return base + (base.endsWith('.') ? ' ' : '') + reason;"
  ]);

  // ---------- G-08 维护输出截断 + 只留失败输出 ----------
  need('G-08-output', s.maintenance, [
    'const OUTPUT_LIMIT: number = 10000;',
    'private appendOutput(text: string): void {',
    'combined.slice(-OUTPUT_LIMIT)',
    'this.output = combined.slice(-OUTPUT_LIMIT);',
    'const failedOutput = targetOutput !== \'\' ? targetOutput : restoreOutput;',
    "if (failedOutput !== '') { this.appendOutput(failedOutput); }"
  ]);

  // ---------- G-09 卡片原因行 ----------
  need('G-09-card-reason', s.pane, [
    'private cardReasonVisible(row: DesktopPluginRow): boolean {',
    'return row.hasError && (notRunning || row.errorCode === \'unsupported-platform\');',
    'private cardReasonText(row: DesktopPluginRow): ResourceStr {',
    "return $r('app.string.desktop_plugin_bundle_error_reason', this.bundleErrorReason(row));",
    'private bundleErrorReason(row: DesktopPluginRow): string {',
    'if (this.cardReasonVisible(row)) {',
    'Text(this.cardReasonText(row))'
  ]);

  // ---------- G-10 WebSearch 草稿清空 ----------
  need('G-10-key-draft', s.settings, [
    'private keyDraftActive(): boolean {',
    "return this.providerKind('search', SEARCH) === 'legacy';",
    "if (this.providerKind('search', SEARCH) !== 'legacy') { this.keyDraft = ''; }",
    'namespaces.includes(WEB_SETTINGS) && this.keyDraftActive() && !!this.keyDraft.trim()',
    "const key = namespaces.includes(WEB_SETTINGS) && this.keyDraftActive() ? this.keyDraft.trim() : '';"
  ]);

  // ---------- G-11 Provider 失败锁定 ----------
  need('G-11-provider-lock', s.settings, [
    'return this.canEdit() && !this.invalidWebLimits() && !this.webFailure;',
    'if (web) { this.webFailure = failed; }',
    'if (web) { this.webFailure = false; }'
  ]);

  // ---------- G-12 registry 更新提示条件 ----------
  need('G-12-registry-update', s.pane, [
    'private hasRegistryUpdateTargets(): boolean {',
    "row.installed && row.update === 'registry'",
    'this.hasRegistryUpdateTargets()) {',
    "this.versionScanState.available > 0 ? $r('app.color.desktop_state_business_primary') :",
    "$r('app.color.desktop_state_error_primary') :",
    "$r('sys.color.font_secondary')))"
  ]);

  // ---------- G-13 市场详情 npmFileSources ----------
  need('G-13-market-npm-sources', s.marketDetail, [
    "const npmFileSources: string[] = [];",
    "const fastest = await this.host.call('pluginRegistryProbe/fastest', {}).catch((): undefined => undefined);",
    "fastest.value === 'https://registry.npmmirror.com/'",
    "npmFileSources.push('npmmirror');",
    "if (npmFileSources.length > 0) { options['npmFileSources'] = npmFileSources; }",
    "'options': options"
  ]);

  // ---------- G-14 版本列表 a11y 名 ----------
  need('G-14-versions-a11y', s.marketDetail, [
    '.accessibilityGroup(true)',
    ".accessibilityText($r('app.string.desktop_plugin_market_detail_versions_label', this.title()))"
  ]);
  expect('G-14-strings',
    s.marketBase.desktop_plugin_market_detail_versions_label === '%1$s 的版本' &&
    s.marketEn.desktop_plugin_market_detail_versions_label === 'Versions of %1$s' &&
    placeholders(s.marketBase.desktop_plugin_market_detail_versions_label) === '%1$s' &&
    placeholders(s.marketEn.desktop_plugin_market_detail_versions_label) === '%1$s' &&
    !/[\u3400-\u9fff]/.test(s.marketEn.desktop_plugin_market_detail_versions_label));

  // ---------- G-15 刷新图标 / 维护结果与回执 a11y / footer 按钮 ----------
  const refreshKey = s.pane.indexOf(".key('desktopPluginRefresh')");
  const refreshStart = refreshKey >= 0
    ? s.pane.lastIndexOf('Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {', refreshKey)
    : -1;
  const refreshEnd = refreshKey >= 0
    ? s.pane.indexOf('if (this.catalogBusy || this.versionScanState.scanning) {', refreshKey)
    : -1;
  const refreshBlock = refreshStart >= 0 && refreshEnd > refreshKey ? s.pane.slice(refreshStart, refreshEnd) : '';
  expect('G-15-pane-refresh-icon',
    has(refreshBlock, "Image($r('app.media.dsh_browser_refresh_outline')).width(13).height(13).supportSvg2(true)") &&
    has(refreshBlock, ".colorFilter($r('app.color.desktop_surface_label_primary')).draggable(false).accessibilityLevel('no')") &&
    has(refreshBlock, 'if (this.catalogBusy || this.versionScanState.scanning) {') &&
    has(refreshBlock, "LoadingProgress().width(13).height(13).color($r('app.color.desktop_surface_label_secondary'))"));
  need('G-15-maintenance-a11y', s.maintenanceDialog, [
    "Text(this.outcome().detail).key('desktopPluginMaintenanceResultDetail')",
    '.fontColor($r(\'app.color.desktop_surface_label_tertiary\')).width(\'100%\')',
    '.accessibilityGroup(true).accessibilityLevel(\'yes\')',
    ".backgroundColor($r('app.color.desktop_state_success_background'))",
    '.padding({ left: 12, right: 12, top: 8, bottom: 8 }).borderRadius(Radius.M)',
    '.accessibilityLevel(\'yes\')'
  ]);
  need('G-15-maintenance-footer', s.maintenanceDialog, [
    "Button($r('app.string.desktop_plugin_maintenance_updating'),",
    "{ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })",
    ".key('desktopPluginMaintenanceUpdating').height(36).padding({ left: 14, right: 14 }).borderRadius(Radius.M)",
    '.backgroundColor(Color.Transparent).border({ width: 0.5, color: $r(\'app.color.desktop_hairline_l3\') })',
    '.enabled(false).opacity(0.4).hoverEffect(HoverEffect.None)',
    ".key('desktopPluginMaintenanceClose').height(36).padding({ left: 14, right: 14 }).borderRadius(Radius.M)",
    '.fontColor($r(\'sys.color.font_primary\')).onClick(this.onClose)',
    '.onHover((isHover: boolean): void => { this.setHover(\'outline\', isHover); }).hoverEffect(HoverEffect.None)',
    ".key('desktopPluginMaintenanceConfirm').height(36).padding({ left: 14, right: 14 }).borderRadius(Radius.M)",
    ".backgroundColor(this.primaryFill('confirm'))",
    ".fontColor($r('app.color.desktop_surface_label_primary_foreground'))"
  ]);

  // ---------- 视觉 #5 BuildApproval 边框/标题/主按钮 ----------
  need('VIS-build-approval', s.installDialog, [
    ".key('desktopPluginInstallBuildApproval').width('100%').alignItems(HorizontalAlign.Start)",
    ".border({ width: 0.5, color: $r('app.color.desktop_state_warn_border') })",
    ".backgroundColor($r('app.color.desktop_surface_warn_tertiary'))",
    ".key('desktopPluginInstallApproveBuilds').width('100%').height(40).borderRadius(Radius.M)",
    ".backgroundColor(this.primaryFill('approveBuilds',\n          this.installer.canApproveBuilds() && !this.installer.catalogChecking))",
    ".fontColor($r('app.color.desktop_surface_label_primary_foreground'))",
    "$r('app.color.desktop_approval_primary_hover') : $r('app.color.desktop_surface_label_primary');"
  ]);
  need('VIS-build-approval-maintenance', s.maintenanceDialog, [
    ".key('desktopPluginMaintenanceBuildApproval').width('100%').alignItems(HorizontalAlign.Start)",
    ".border({ width: 0.5, color: $r('app.color.desktop_state_warn_border') })",
    ".backgroundColor($r('app.color.desktop_surface_layer3'))",
    ".key('desktopPluginMaintenanceApproveBuilds').width('100%').height(40).borderRadius(Radius.M)",
    ".backgroundColor(this.primaryFill('approve'))",
    ".fontColor($r('app.color.desktop_surface_label_primary_foreground'))"
  ]);

  // ---------- 视觉 #6 结果 detail / 回执 ----------
  need('VIS-result-detail', s.maintenanceDialog, [
    '.fontSize(12.5).lineHeight(18) // token-exempt: WebUI .versionSummarySub 12.5/18',
    ".fontWeight(FontWeight.Medium).width('100%')"
  ]);

  // ---------- 视觉 #7 footer 按钮 ----------
  need('VIS-footer-buttons', s.maintenanceDialog, [
    "{ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })",
    ".backgroundColor(Color.Transparent).border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })",
    ".key('desktopPluginMaintenanceConfirm').height(36).padding({ left: 14, right: 14 }).borderRadius(Radius.M)"
  ]);

  // ---------- 视觉 #8 组件行 ----------
  need('VIS-component-row', s.bundleComponents, [
    'Row({ space: 16 }) {',
    '.width(40).height(40).borderRadius(Radius.M)',
    ".border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })",
    '.alignContent(Alignment.Center)',
    'Column({ space: 2 }) {',
    'Text(this.row.component.title).fontSize(13.5).lineHeight(20) // token-exempt: WebUI .rowId 13.5/20',
    '.fontSize(11.5).lineHeight(16).fontColor($r(\'app.color.desktop_surface_label_tertiary\')) // token-exempt: WebUI .rowModule 11.5/16 等宽',
    ".fontFamily('monospace')",
    'Row({ space: 6 }) {',
    ".key('desktopPluginComponentState-' + this.row.component.rowId).fontSize(12.5).lineHeight(18) // token-exempt: WebUI .rowState 12.5/18",
    ".margin({ left: 56, top: 4 })",
    '.padding({ left: 2, right: 2, top: 12, bottom: 12 })',
    ".border({ width: { bottom: this.last ? 0 : 0.5 }, color: $r('app.color.desktop_hairline_l2') })"
  ]);

  // ---------- 视觉 #14 设置节标题/间距 ----------
  const provider = s.settings.slice(s.settings.indexOf('private Provider('), s.settings.indexOf('private WebCard('));
  need('VIS-settings-sections', provider, [
    'Column({ space: 6 })',
    'Row({ space: Sp.M })',
    'Text(title).fontSize(14).lineHeight(20).fontWeight(FontWeight.Medium).width(\'100%\') // token-exempt: WebUI .sectionTitle 14/20/500',
    ".margin({ bottom: 2 })",
    ".padding({ bottom: 12 }).margin({ top: sectionGap ? 32 : 0 })",
  ]);
  need('VIS-settings-sections', s.settings, [
    "this.Provider('fetch', FETCH, $r('app.string.desktop_plugin_settings_web_fetch_provider'), true)"
  ]);

  // ---------- 视觉 #15 覆写 Tag ----------
  need('VIS-overridden-tag', s.settings, [
    ".key('pluginSettingOverridden-' + field)",
    '.fontSize(11).lineHeight(17).fontWeight(FontWeight.Medium) // token-exempt: Tag 11/17/500',
    ".fontColor($r('sys.color.font_secondary')).backgroundColor($r('app.color.composer_selector_fill'))",
    ".padding({ left: 8, right: 8, top: 1, bottom: 1 }).borderRadius(Radius.PILL)"
  ]);
  need('VIS-billing-tag', s.settings, [
    ".key('pluginSettingBillingOverride-' + capability).fontSize(11).lineHeight(17) // token-exempt: Tag 11/17/500",
    '.fontColor($r(\'sys.color.font_secondary\')).padding({ left: 8, right: 8, top: 1, bottom: 1 })',
    ".backgroundColor($r('app.color.composer_selector_fill')).borderRadius(Radius.PILL)"
  ]);
  expect('VIS-overridden-tag-no-canvas',
    !s.settings.includes(".backgroundColor($r('app.color.workspace_canvas'))\n            .padding({ left: 7"));

  // ---------- 视觉 #16 / D8-10 搜索指引链接 ----------
  need('D8-10-search-guide-link', s.settings, [
    "Text($r('app.string.desktop_web_search_guide')).fontSize(Fs.CAPTION).lineHeight(18)",
    ".fontColor($r('app.color.desktop_state_business_primary'))",
    '.decoration({ type: this.searchGuideHovered ? TextDecorationType.Underline : TextDecorationType.None })',
    ".key('pluginSettingWebSearchGuide').height(18)"
  ]);
  need('VIS-market-fact-link', s.factRow, [
    '@State private linkHovered: boolean = false;',
    ".fontColor($r('app.color.desktop_state_business_primary'))",
    '.decoration({ type: this.linkHovered ? TextDecorationType.Underline : TextDecorationType.None })',
    '.onHover((hovered: boolean): void => { this.linkHovered = hovered; })',
    '.backgroundColor(Color.Transparent)',
    '.hoverEffect(HoverEffect.None)'
  ]);

  // ---------- 视觉 #18 事实行 ----------
  need('VIS-fact-row', s.factRow, [
    "@State private linkHovered: boolean = false;",
    ".fontColor($r('app.color.desktop_state_business_primary'))",
    '.onHover((hovered: boolean): void => { this.linkHovered = hovered; })'
  ]);

  // ---------- D8-09 维护来源 spec 颜色 ----------
  need('D8-09-maintenance-source', s.maintenanceDialog, [
    "Text(this.model.catalog.fromSource).key('desktopPluginMaintenanceSourceFrom')",
    "Text(this.model.catalog.targetSpec).key('desktopPluginMaintenanceSourceTo')"
  ]);
  const srcStart = s.maintenanceDialog.indexOf("Text(this.model.catalog.fromSource).key('desktopPluginMaintenanceSourceFrom')");
  const srcEnd = srcStart >= 0 ? s.maintenanceDialog.indexOf("}.key('desktopPluginMaintenanceSourceChange')", srcStart) : -1;
  const srcBlock = srcStart >= 0 && srcEnd > srcStart ? s.maintenanceDialog.slice(srcStart, srcEnd) : '';
  expect('D8-09-source-secondary',
    (srcBlock.match(/fontColor\(\$r\('sys\.color\.font_secondary'\)\)/g) || []).length === 2);
  expect('D8-09-no-brand', !s.maintenanceDialog.includes("sys.color.brand"));

  // ---------- 新颜色 token 与语义令牌门禁同步 ----------
  expect('TOKENS-values',
    s.colorBase.desktop_state_warn_border === '#66F59E0B' &&
    s.colorDark.desktop_state_warn_border === '#66F59E0B' &&
    s.colorBase.desktop_state_business_border === '#664176E6' &&
    s.colorDark.desktop_state_business_border === '#667AAAFF' &&
    s.colorBase.desktop_skeleton_fill === '#0A0A0A0A' &&
    s.colorDark.desktop_skeleton_fill === '#14FFFFFF');
  expect('TOKENS-gate-sync',
    hasAll(s.semanticGate, [
      'desktop_state_warn_border', 'desktop_state_business_border', 'desktop_skeleton_fill'
    ]));

  // ---------- 不回退：材质/焦点/弹层语义保留 ----------
  need('KEEP-dialog-semantics', s.maintenanceDialog, [
    '.accessibilityRole(AccessibilityRoleType.DIALOG)',
    '.focusable(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))'
  ]);
  return failed;
}

function selfTest() {
  const base = loadSources();
  const problems = [];
  if (verifyAll(base).length) {
    problems.push('真实工作树应通过，但失败：' + verifyAll(base).join(','));
    return problems;
  }
  const mutations = [
    ['G-01-install-fields', (s) => { s.install = s.install.replace("failureKind: string = '';", ''); }],
    ['G-01-failure-sentence', (s) => { s.installDialog = s.installDialog.replace('desktop_plugin_install_failure_pnpm_missing', 'wrong_key'); }],
    ['G-01-failure-order', (s) => {
      const start = s.installDialog.indexOf('private failureSentence()');
      const end = s.installDialog.indexOf('private failureRawDiagnostic()', start);
      const body = s.installDialog.slice(start, end);
      s.installDialog = s.installDialog.slice(0, start) +
        body.replace("if (installer.failureKind === 'build-blocked' && installer.pendingBuilds.length === 0) {",
          "if (installer.failureKind === 'x' && 1 === 2) {") + s.installDialog.slice(end);
    }],
    ['G-01-dialog-render', (s) => { s.installDialog = s.installDialog.replace("Text(this.failureSentence()).key('desktopPluginInstallFailure')", ''); }],
    ['G-01-strings', (s) => { s.failureEn.desktop_plugin_install_failure_network = '网络错误'; }],
    ['G-02-discover', (s) => { s.pane = s.pane.replace("result.error?.code === 'plugin-market/invalid-index' ? 'invalid' : 'fetch'", "'fetch'"); }],
    ['G-02-strings', (s) => { s.discoverEn.desktop_plugin_discover_invalid = '此索引的格式无效'; }],
    ['G-03-bundle-document', (s) => { s.pane = s.pane.replace('ForEach([90, 90, 50]', 'ForEach([90, 90]'); }],
    ['G-03-bundle-document-dot', (s) => {
      const start = s.pane.indexOf('private BundleDocument()');
      const end = s.pane.indexOf('private BundleDetailHeader(', start);
      const body = s.pane.slice(start, end).replace("Text('').width(6).height(6).borderRadius(Radius.PILL).accessibilityLevel('no')", 'Text(\'\')');
      s.pane = s.pane.slice(0, start) + body + s.pane.slice(end);
    }],
    ['G-04-overview', (s) => { s.pane = s.pane.replace("&& !(row.hasError && row.components.length === 0)", ''); }],
    ['G-05-highlight', (s) => { s.pane = s.pane.replace('const BUNDLE_HIGHLIGHT_MS: number = 2400;', 'const BUNDLE_HIGHLIGHT_MS: number = 0;'); }],
    ['G-05-install-highlight', (s) => { s.install = s.install.replace("private highlightBundle: string = '';", ''); }],
    ['G-06-refresh-state', (s) => { s.pane = s.pane.replace('@State private catalogRefreshFailed: boolean = false;', ''); }],
    ['G-06-strings', (s) => { s.authorityEn.desktop_plugin_refresh_error = '刷新失败'; }],
    ['G-07-maintenance-problem', (s) => { s.maintenance = s.maintenance.replace('problemHasError: boolean = false;', ''); }],
    ['G-07-restored-detail', (s) => { s.maintenanceDialog = s.maintenanceDialog.replace('private restoredDetail(): ResourceStr {', 'private restoredDetail(): string {'); }],
    ['G-08-output', (s) => { s.maintenance = s.maintenance.replace('const OUTPUT_LIMIT: number = 10000;', 'const OUTPUT_LIMIT: number = 0;'); }],
    ['G-09-card-reason', (s) => { s.pane = s.pane.replace("row.errorCode === 'unsupported-platform'", 'false'); }],
    ['G-10-key-draft', (s) => { s.settings = s.settings.replace("if (this.providerKind('search', SEARCH) !== 'legacy') { this.keyDraft = ''; }", ''); }],
    ['G-11-provider-lock', (s) => { s.settings = s.settings.replace('&& !this.webFailure;', ';'); }],
    ['G-12-registry-update', (s) => { s.pane = s.pane.replace("row.installed && row.update === 'registry'", "row.installed && row.update === 'git'"); }],
    ['G-13-market-npm-sources', (s) => { s.marketDetail = s.marketDetail.replace("npmFileSources.push('npmmirror');", ''); }],
    ['G-14-versions-a11y', (s) => { s.marketDetail = s.marketDetail.replace(".accessibilityText($r('app.string.desktop_plugin_market_detail_versions_label', this.title()))", ''); }],
    ['G-14-strings', (s) => { s.marketEn.desktop_plugin_market_detail_versions_label = 'Versions'; }],
    ['G-15-pane-refresh-icon', (s) => {
      s.pane = s.pane.replace(
        "Image($r('app.media.dsh_browser_refresh_outline')).width(13).height(13).supportSvg2(true)\n                    .colorFilter($r('app.color.desktop_surface_label_primary'))",
        "Image($r('app.media.dsh_browser_refresh_outline')).width(16).height(16).supportSvg2(true)\n                    .colorFilter($r('app.color.desktop_surface_label_secondary'))");
    }],
    ['G-15-pane-refresh-icon', (s) => {
      s.pane = s.pane.replace(
        "LoadingProgress().width(13).height(13).color($r('app.color.desktop_surface_label_secondary'))",
        "LoadingProgress().width(13).height(13).color($r('app.color.desktop_surface_label_primary'))");
    }],
    ['G-15-maintenance-a11y', (s) => { s.maintenanceDialog = s.maintenanceDialog.replace(".accessibilityGroup(true).accessibilityLevel('yes')", ''); }],
    ['G-15-maintenance-footer', (s) => { s.maintenanceDialog = s.maintenanceDialog.replace(".key('desktopPluginMaintenanceConfirm').height(36)", ".key('desktopPluginMaintenanceConfirm').height(32)"); }],
    ['VIS-build-approval', (s) => { s.installDialog = s.installDialog.replace(".border({ width: 0.5, color: $r('app.color.desktop_state_warn_border') })", ".border({ width: 0.5, color: $r('sys.color.font_secondary') })"); }],
    ['VIS-build-approval', (s) => { s.installDialog = s.installDialog.replace("this.primaryFill('approveBuilds',\n          this.installer.canApproveBuilds() && !this.installer.catalogChecking))", "$r('app.color.desktop_state_error_primary'))"); }],
    ['VIS-build-approval', (s) => { s.installDialog = s.installDialog.replace("$r('app.color.desktop_approval_primary_hover') : $r('app.color.desktop_surface_label_primary');", "$r('app.color.desktop_state_error_primary') : $r('app.color.desktop_surface_label_primary');"); }],
    ['VIS-build-approval-maintenance', (s) => { s.maintenanceDialog = s.maintenanceDialog.replace(".backgroundColor($r('app.color.desktop_surface_layer3'))", ''); }],
    ['VIS-result-detail', (s) => { s.maintenanceDialog = s.maintenanceDialog.replace('fontSize(12.5).lineHeight(18) // token-exempt: WebUI .versionSummarySub 12.5/18', 'fontSize(Fs.CAPTION)'); }],
    ['VIS-footer-buttons', (s) => { s.maintenanceDialog = s.maintenanceDialog.replaceAll('.backgroundColor(Color.Transparent).border({ width: 0.5, color: $r(\'app.color.desktop_hairline_l3\') })', ''); }],
    ['VIS-component-row', (s) => { s.bundleComponents = s.bundleComponents.replace('Row({ space: 16 }) {', 'Row({ space: 8 }) {'); }],
    ['VIS-settings-sections', s => { s.settings = s.settings.replaceAll('.margin({ bottom: 2 })', '.margin({ bottom: 0 })'); }],
    ['VIS-settings-sections', s => { s.settings = s.settings.replace('sectionGap ? 32 : 0', 'sectionGap ? 20 : 0'); }],
    ['VIS-settings-sections', (s) => { s.settings = s.settings.replace("this.Provider('fetch', FETCH, $r('app.string.desktop_plugin_settings_web_fetch_provider'), true)", "this.Provider('fetch', FETCH, $r('app.string.desktop_plugin_settings_web_fetch_provider'))"); }],
    ['VIS-overridden-tag', (s) => { s.settings = s.settings.replace('.fontSize(11).lineHeight(17).fontWeight(FontWeight.Medium) // token-exempt: Tag 11/17/500', '.fontSize(Fs.CAPTION)'); }],
    ['VIS-billing-tag', (s) => { s.settings = s.settings.replace("backgroundColor($r('app.color.composer_selector_fill')).borderRadius(Radius.PILL)", "backgroundColor($r('app.color.workspace_canvas')).borderRadius(Radius.PILL)"); }],
    ['VIS-overridden-tag-no-canvas', (s) => {
      s.settings = s.settings.replace(".fontColor($r('sys.color.font_secondary')).backgroundColor($r('app.color.composer_selector_fill'))\n            .padding({ left: 8, right: 8, top: 1, bottom: 1 }).borderRadius(Radius.PILL)",
        ".fontColor($r('sys.color.font_secondary')).backgroundColor($r('app.color.workspace_canvas'))\n            .padding({ left: 7, right: 7, top: 3, bottom: 3 }).borderRadius(Radius.PILL)");
    }],
    ['D8-10-search-guide-link', (s) => { s.settings = s.settings.replace(".fontColor($r('app.color.desktop_state_business_primary'))", ".fontColor($r('sys.color.brand'))"); }],
    ['D8-10-search-guide-link', (s) => { s.settings = s.settings.replace("Text($r('app.string.desktop_web_search_guide')).fontSize(Fs.CAPTION).lineHeight(18)", "Text($r('app.string.desktop_web_search_guide')).fontSize(Fs.COMPACT).lineHeight(22)"); }],
    ['D8-10-search-guide-link', (s) => { s.settings = s.settings.replace(".key('pluginSettingWebSearchGuide').height(18)", ".key('pluginSettingWebSearchGuide').height(22)"); }],
    ['VIS-market-fact-link', (s) => { s.factRow = s.factRow.replace(".fontColor($r('app.color.desktop_state_business_primary'))", ".fontColor($r('sys.color.font_emphasize'))"); }],
    ['VIS-fact-row', (s) => { s.factRow = s.factRow.replace('@State private linkHovered: boolean = false;', ''); }],
    ['D8-09-source-secondary', (s) => { s.maintenanceDialog = s.maintenanceDialog.replaceAll("fontColor($r('sys.color.font_secondary')).copyOption", "fontColor($r('sys.color.font_primary')).copyOption"); }],
    ['D8-09-maintenance-source', (s) => { s.maintenanceDialog = s.maintenanceDialog.replace('desktopPluginMaintenanceSourceTo', 'other'); }],
    ['D8-09-no-brand', (s) => { s.maintenanceDialog += "\n// $r('sys.color.brand')"; }],
    ['TOKENS-values', (s) => { s.colorDark.desktop_skeleton_fill = '#00000000'; }],
    ['TOKENS-gate-sync', (s) => { s.semanticGate = s.semanticGate.replace(/desktop_skeleton_fill/g, 'other'); }],
    ['KEEP-dialog-semantics', (s) => { s.maintenanceDialog = s.maintenanceDialog.replace('.accessibilityRole(AccessibilityRoleType.DIALOG)', ''); }]
  ];
  for (const [expected, mutate] of mutations) {
    const copy = { ...base,
      failureBase: { ...base.failureBase }, failureEn: { ...base.failureEn },
      discoverBase: { ...base.discoverBase }, discoverEn: { ...base.discoverEn },
      authorityBase: { ...base.authorityBase }, authorityEn: { ...base.authorityEn },
      marketBase: { ...base.marketBase }, marketEn: { ...base.marketEn },
      colorBase: { ...base.colorBase }, colorDark: { ...base.colorDark } };
    mutate(copy);
    const failures = verifyAll(copy);
    if (!failures.includes(expected)) problems.push(`自检反例未命中 ${expected}（得到：${failures.join(',') || '无'}）`);
  }
  if (!/[\u3400-\u9fff]/.test('中文')) problems.push('自检中文正则失效');
  return problems;
}

function main() {
  if (process.argv.includes('--self-test')) {
    const problems = selfTest();
    if (problems.length) {
      console.error('❌ 插件 follow-up 5 门禁自检失败：\n' + problems.map((p) => '  - ' + p).join('\n'));
      process.exit(1);
    }
    console.log('✅ 插件 follow-up 5 门禁自检通过：全部断言反例均可判红，真实工作树通过。');
    return;
  }
  const failures = verifyAll(loadSources());
  if (failures.length) {
    console.error(`❌ 插件 follow-up 5 门禁失败（${failures.length} 项）：\n` + failures.map((f) => '  ✗ ' + f).join('\n'));
    process.exit(1);
  }
  console.log('✅ 插件 follow-up 5 门禁通过：G-01..G-15 / 插件视觉 #5-8·#14-18 / D8-09·D8-10 / 新令牌。');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();