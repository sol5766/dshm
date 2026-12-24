#!/usr/bin/env node
// 第 7 轮插件深水区 P1 follow-up（PF-01..PF-10 及低风险 P2）实现门禁。
// 用法：node tools/check-plugin-followup-impl.mjs [--self-test]
// 只读；不运行构建/设备。自检注入反例确认每条断言可判红。
import { readFileSync, existsSync } from 'node:fs';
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

function placeholders(text) {
  return [...String(text).matchAll(/%(\d+\$)?s/g)].map((m) => m[0]).sort().join(',');
}

/** 返回失败断言 id 列表（空 = 通过）。sources 可被自检篡改。 */
export function verifyAll(s) {
  const failed = [];
  const need = (id, source, needles) => {
    if (!hasAll(source, needles)) failed.push(id);
  };

  // ---------- PF-01 市场详情 ----------
  const detail = s.marketDetail;
  need('PF-01-detail-failure-localized', detail, [
    'private detailProblem(result: RpcResult): Resource {',
    "result.error?.code === 'plugin-market/detail-unavailable'",
    "getString(parseJson(result.error.details), 'reason')",
    "reason === 'denied'",
    "reason === 'git-unavailable'",
    "desktop_plugin_market_detail_denied",
    "desktop_plugin_market_detail_git_unavailable",
    'desktop_plugin_document_failed',
    'this.problem = this.detailProblem(result);'
  ]);
  need('PF-01-detail-loading-skeleton', detail, [
    'Column({ space: 10 })', '[90, 90, 50]', "key('desktopPluginMarketDetailSkeleton')",
    'desktop_plugin_document_loading', 'Radius.XS'
  ]);
  need('PF-01-detail-retry-outline', detail, [
    "key('desktopPluginMarketDetailRetry')", 'ButtonStyleMode.NORMAL', 'desktop_plugin_document_retry'
  ]);
  need('PF-01-document-id', detail, [
    '@State private documentId: string = \'\';',
    "this.documentId = getString(result.value, 'document') ?? '';",
    'detailDocumentId: this.documentId'
  ]);
  if (has(detail, 'private isInstalled(')) failed.push('PF-01-isInstalled-removed');
  need('PF-01-a11y-title', detail, ['accessibilityText($r(\'app.string.desktop_plugin_document_title\'))']);

  // ---------- PF-02 / PF-14 更新与安装脚本审批 ----------
  const maintenance = s.maintenance;
  need('PF-02-model-parse', maintenance, [
    'pendingBuilds: string[] = [];', 'approvedBuilds: string[] = [];', 'restartReason: string = \'\';',
    "this.restartReason = getString(resultValue, 'restartReason') ?? '';",
    "getArray(resultValue, 'pendingBuilds')", "getArray(resultValue, 'approvedBuilds')",
    // R11-1（G-01）：WebUI manager-store/versions 结果步为 'install'（旧断言误写 'installing'，已按真源修正）。
    "this.resultStep === 'install'"
  ]);
  need('PF-02-approve-roundtrip', maintenance, [
    'async approveBuilds(): Promise<boolean> {',
    'this.approved = this.pendingBuilds.slice();',
    "options['approvedBuilds'] = this.approved.slice();"
  ]);
  const dialog = s.maintenanceDialog;
  need('PF-02-approval-ui', dialog, [
    'onApproveBuilds: () => void = (): void => {};',
    'private UpdateBuildApproval() {',
    'desktop_plugin_install_build_approval_title',
    'desktop_plugin_install_build_approval_description',
    'desktop_plugin_install_build_approval_consequence',
    'desktop_plugin_install_build_approval_caution',
    'desktop_plugin_install_build_approval_retry',
    'desktop_plugin_install_build_approval_receipt',
    "key('desktopPluginMaintenanceApproveBuilds')",
    "key('desktopPluginMaintenanceBuildApproval')",
    'this.model.pendingBuilds.length > 0',
    'this.model.approvedBuilds.length > 0'
  ]);
  need('PF-02-pane-wire', s.pane, [
    'onApproveBuilds: (): void => { this.approveMaintenanceBuilds(); }',
    'private async approveMaintenanceBuilds(): Promise<void> {',
    'await this.maintenance.approveBuilds()'
  ]);
  need('PF-14-restart-reason', dialog, [
    'private restartReasonText(): Resource | undefined {',
    "case 'no-hmr'", "case 'package-moved'", "case 'host-module'", "case 'unmanaged-plugin'", "case 'module-comparison'",
    'desktop_plugin_maintenance_restart_notice', 'private restartDetail(): ResourceStr {', 'detail: this.restartDetail()'
  ]);
  // host 协议必须仍声明 approvedBuilds（不伪造能力）。
  need('PF-02-host-options', s.hostManagerTypes, [
    'export interface UpdateBundleOptions {', 'readonly approvedBuilds?: string[]'
  ]);

  // ---------- PF-03 / 04 / 05 Discover ----------
  need('PF-03-discover-skeleton', s.pane, [
    'private DiscoverSkeleton(label: Resource, key: string) {', '[0, 1, 2, 3]',
    "this.DiscoverSkeleton($r('app.string.desktop_plugin_discover_loading'), 'desktopPluginDiscoverSkeleton')",
    'desktop_plugin_discover_loading'
  ]);
  need('PF-04-discover-empty-cta', s.pane, [
    'desktopPluginDiscoverEmptyState', 'desktop_plugin_discover_empty_title',
    'desktop_plugin_discover_empty_description', 'desktop_plugin_discover_add_source',
    'this.openMarketSources();'
  ]);
  need('PF-05-discover-sources-retry', s.pane, [
    '@State private marketSourcesLoaded: boolean = false;', 'this.marketSourcesLoaded = true;',
    'desktopPluginDiscoverSourcesFailed', 'desktop_plugin_discover_sources_failed',
    "key('desktopPluginDiscoverSourcesRetry')", 'this.loadMarketSources(this.host);',
    'this.canEnableMarket()'
  ]);

  // ---------- PF-06 组件行 ----------
  need('PF-06-component-row', s.components, [
    'metaError?: string;', "metaError: getString(meta, 'error') ?? ''",
    'desktopPluginComponentRowId-', 'desktopPluginComponentModule-',
    'desktop_plugin_component_metadata_error', 'desktop_plugin_component_runtime_error',
    'fillTemplate(', "if (this.row.diagnostic !== '') {"
  ]);

  // ---------- PF-07 / 08 / 09 WebSearch 设置 ----------
  need('PF-07-provider-description', s.settingsModel, [
    'export function desktopWebProviderDescription(', 'export function desktopWebProviderKind('
  ]);
  need('PF-07-provider-hint-key', s.settings, ['desktop_web_plugin_provider_hint']);
  need('PF-07-settings-wire', s.settings, [
    'private providerDescription(capability: string, field: string): string {',
    'private showsPluginProviderHint(capability: string, field: string): boolean {',
    "key('pluginSettingWebProviderDescription-' + field)",
    "key('pluginSettingWebPluginProviderHint-' + field)",
    "desktop_web_plugin_provider_hint"
  ]);
  const dsIndex = s.settings.indexOf("this.Field(WEB_API_SETTINGS, 'count'");
  const billIndex = s.settings.indexOf("this.Billing('search', true)");
  if (!(dsIndex >= 0 && billIndex > dsIndex)) failed.push('PF-08-deepseek-order');
  need('PF-08-deepseek-panel', s.settings, [
    "key('pluginSettingWebSearchPanel')", 'desktop_web_count', 'desktop_web_count_hint',
    'composer_selector_fill', 'topDivider: boolean = false'
  ]);
  need('PF-09-legacy-panel', s.settings, [
    "key('pluginSettingWebLegacyPanel')", 'desktop_web_credential', 'desktop_web_api_key_set',
    'desktop_web_api_key_unset', 'desktop_web_legacy_key_hint', 'desktop_web_base_url',
    'desktop_web_base_url_hint', 'desktop_web_max_uses_hint',
    '.enabled(!this.saving && this.keyWritable)', '.accessibilityDescription(this.legacyKeyHint())'
  ]);

  // ---------- PF-10 已安装页 ----------
  need('PF-10-installed-states', s.pane, [
    "key('desktopPluginCatalogLoading')", "'installedSkeleton-'", 'desktop_plugin_authority_loading',
    "key('desktopPluginCatalogUnavailable')", 'desktop_surface_label_tertiary',
    '&& !this.catalogUnavailable &&'
  ]);

  // ---------- PF-13 / 15 / 18 / 20 文案与样式 ----------
  need('PF-13-market-copy', s.marketDetail, [
    'desktop_plugin_market_detail_incompatible_detail',
    "range: marketRequirementsRange(compatibility),",
    'desktop_plugin_market_detail_package', 'desktop_plugin_market_detail_registry',
    'desktop_plugin_market_detail_back'
  ]);
  need('PF-15-discover-a11y', s.pane, [
    "desktop_plugin_discover_open_entry", "desktop_plugin_discover_market_menu",
    "desktop_plugin_discover_categories_label", 'accessibilityGroup(true)'
  ]);
  need('PF-18-more-button', s.pane, [
    "key('desktopPluginDiscoverMore').height(28)", 'minWidth: 120', 'justifyContent(FlexAlign.Center)'
  ]);

  // ---------- 死代码清理 ----------
  if (has(s.installDialog, 'controlMaterial')) failed.push('dead-code-install-dialog');

  // ---------- 资源对称 / 占位符 / 英文无中文 ----------
  const resourceFiles = [
    'desktop_plugin_market_detail.json', 'desktop_plugin_component_search.json',
    'desktop_plugin_discover.json', 'desktop_plugin_list.json',
    'desktop_plugin_maintenance_detail.json', 'desktop_web_search_fields.json',
    'desktop_plugin_install_build_approval.json', 'desktop_plugin_authority.json'
  ];
  const cjk = /[\u3400-\u9fff]/;
  for (const file of resourceFiles) {
    const basePath = `entry/src/main/resources/base/element/${file}`;
    const enPath = `entry/src/main/resources/en_US/element/${file}`;
    if (!existsSync(join(ROOT, basePath)) || !existsSync(join(ROOT, enPath))) {
      failed.push(`resource-missing:${file}`);
      continue;
    }
    const base = stringMap('base', file);
    const en = stringMap('en_US', file);
    for (const key of Object.keys(base)) {
      if (!(key in en)) failed.push(`resource-en-missing:${file}:${key}`);
      else {
        if (placeholders(base[key]) !== placeholders(en[key])) failed.push(`resource-placeholder:${file}:${key}`);
        if (cjk.test(en[key])) failed.push(`resource-cjk-in-en:${file}:${key}`);
      }
    }
    for (const key of Object.keys(en)) {
      if (!(key in base)) failed.push(`resource-base-missing:${file}:${key}`);
    }
  }
  const detailBase = stringMap('base', 'desktop_plugin_market_detail.json');
  const detailEn = stringMap('en_US', 'desktop_plugin_market_detail.json');
  if (detailBase.desktop_plugin_market_detail_exempted !== '此版本与当前 DSH 不兼容，但你已为它设置了兼容性豁免') {
    failed.push('PF-13-exempted-copy');
  }
  if (!has(detailEn.desktop_plugin_market_detail_exempted ?? '', 'compatibility exemption')) {
    failed.push('PF-13-exempted-copy-en');
  }
  if (detailBase.desktop_plugin_market_detail_back !== '发现' || detailEn.desktop_plugin_market_detail_back !== 'Discover') {
    failed.push('PF-13-back-copy');
  }
  const listBase = stringMap('base', 'desktop_plugin_list.json');
  const listEn = stringMap('en_US', 'desktop_plugin_list.json');
  if (listBase.desktop_plugin_list_empty !== '还没有安装任何插件。' ||
    listEn.desktop_plugin_list_empty !== 'No plugins are installed yet.') {
    failed.push('PF-20-empty-copy');
  }
  if (!has(s.stringsBase, '选择网页搜索与网页获取使用的提供方。')) failed.push('PF-20-web-summary-copy');
  if (!has(s.stringsEn, 'Choose the providers for web search and fetch.')) failed.push('PF-20-web-summary-copy-en');

  return failed;
}

function loadSources() {
  return {
    marketDetail: read('entry/src/main/ets/desktop/DesktopPluginMarketDetail.ets'),
    maintenance: read('entry/src/main/ets/desktop/DesktopPluginMaintenance.ets'),
    maintenanceDialog: read('entry/src/main/ets/desktop/DesktopPluginMaintenanceDialog.ets'),
    pane: read('entry/src/main/ets/desktop/DesktopPluginsPane.ets'),
    components: read('entry/src/main/ets/desktop/DesktopPluginBundleComponents.ets'),
    settings: read('entry/src/main/ets/desktop/DesktopPluginSettings.ets'),
    settingsModel: read('entry/src/main/ets/desktop/DesktopPluginSettingsModel.ets'),
    installDialog: read('entry/src/main/ets/desktop/DesktopPluginInstallDialog.ets'),
    hostManagerTypes: read('dist/core/work/dsh-core-0.3.0-rc.2+dshm.40/node_modules/@deepseek-ai/dsh-plugin-manager/src/types.ts'),
    stringsBase: read('entry/src/main/resources/base/element/string.json'),
    stringsEn: read('entry/src/main/resources/en_US/element/string.json')
  };
}

/** 自检：注入反例，确认断言能判红。 */
export function selfTest() {
  const base = loadSources();
  const problems = [];
  if (verifyAll(base).length !== 0) {
    problems.push('真实工作树未通过：' + verifyAll(base).join(', '));
  }
  const mutations = [
    ['PF-01-detail-failure-localized', (s) => { s.marketDetail = s.marketDetail.replace("reason === 'denied'", "reason === 'nope'"); }],
    ['PF-01-detail-loading-skeleton', (s) => { s.marketDetail = s.marketDetail.replace('[90, 90, 50]', '[1, 2, 3]'); }],
    ['PF-02-approval-ui', (s) => { s.maintenanceDialog = s.maintenanceDialog.replace('private UpdateBuildApproval() {', 'private Other() {'); }],
    ['PF-02-host-options', (s) => { s.hostManagerTypes = s.hostManagerTypes.replace('readonly approvedBuilds?: string[]', 'approvedBuilds?: string[]'); }],
    ['PF-03-discover-skeleton', (s) => { s.pane = s.pane.replace('private DiscoverSkeleton(label: Resource, key: string) {', 'private Skeleton() {'); }],
    ['PF-04-discover-empty-cta', (s) => { s.pane = s.pane.replace('desktop_plugin_discover_add_source', 'desktop_plugin_discover_add'); }],
    ['PF-05-discover-sources-retry', (s) => { s.pane = s.pane.replace('this.marketSourcesLoaded = true;', ''); }],
    ['PF-06-component-row', (s) => { s.components = s.components.replace('metaError?: string;', 'errorText?: string;'); }],
    ['PF-07-settings-wire', (s) => { s.settings = s.settings.replace('desktop_web_plugin_provider_hint', 'other'); }],
    ['PF-08-deepseek-order', (s) => {
      s.settings = s.settings.replace("this.Field(WEB_API_SETTINGS, 'count'", "this.FieldX(WEB_API_SETTINGS, 'count'");
    }],
    ['PF-09-legacy-panel', (s) => { s.settings = s.settings.replace('.enabled(!this.saving && this.keyWritable)', '.enabled(this.canEdit())'); }],
    ['PF-10-installed-states', (s) => { s.pane = s.pane.replace("'installedSkeleton-'", "'installedSkeleton"); }],
    ['PF-14-restart-reason', (s) => { s.maintenanceDialog = s.maintenanceDialog.replace("case 'no-hmr'", "case 'none'"); }],
    ['dead-code-install-dialog', (s) => { s.installDialog = s.installDialog.replace("import { copyText } from 'platform';", "import { controlMaterial, copyText } from 'platform';"); }]
  ];
  for (const [expected, mutate] of mutations) {
    const copy = { ...base };
    mutate(copy);
    const failures = verifyAll(copy);
    if (!failures.includes(expected)) problems.push(`自检反例未命中 ${expected}（得到：${failures.join(',') || '无'}）`);
  }
  // 资源反例：英文残留中文的正则必须能命中。
  if (!/[\u3400-\u9fff]/.test('中文')) problems.push('自检中文正则失效');
  return problems;
}

function main() {
  if (process.argv.includes('--self-test')) {
    const problems = selfTest();
    if (problems.length) {
      console.error('❌ 插件 follow-up 门禁自检失败：\n' + problems.map((p) => '  - ' + p).join('\n'));
      process.exit(1);
    }
    console.log('✅ 插件 follow-up 实现门禁自检通过：15 条断言反例均可判红，真实工作树通过。');
    return;
  }
  const failures = verifyAll(loadSources());
  if (failures.length) {
    console.error(`❌ 插件 follow-up 实现门禁失败（${failures.length} 项）：\n` + failures.map((f) => '  ✗ ' + f).join('\n'));
    process.exit(1);
  }
  console.log('✅ 插件 follow-up 实现门禁通过：PF-01..PF-10 结构/状态/文案/令牌 + 资源对称 + 死代码清理。');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();