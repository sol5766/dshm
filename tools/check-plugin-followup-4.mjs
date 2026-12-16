#!/usr/bin/env node
// 第 8 轮插件 detail-file 桥接与 P2 收口门禁（PF-12/16/19 + 警示面 D7-01）。
// 用法：node tools/check-plugin-followup-4.mjs [--self-test]
// 只读；不运行构建/设备。自检注入反例确认每条断言可判红。
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
const has = (text, needle) => text.includes(needle);
const hasAll = (text, needles) => needles.every((n) => text.includes(n));
const count = (text, needle) => text.split(needle).length - 1;

function stringMap(lang, file) {
  const j = JSON.parse(read(`entry/src/main/resources/${lang}/element/${file}`));
  const map = {};
  for (const row of j.string) map[row.name] = row.value;
  return map;
}

function placeholders(text) {
  return [...String(text).matchAll(/%(\d+\$)?s/g)].map((m) => m[0]).sort().join(',');
}

const NEW_STRINGS = {
  desktop_plugin_failed_enable: 1,
  desktop_plugin_failed_disable: 1,
  desktop_plugin_failed_uninstall: 1,
  desktop_plugin_failed_row_enable: 1,
  desktop_plugin_failed_row_disable: 1,
  desktop_plugin_install_refused_title: 0,
  desktop_plugin_install_unknown_description: 0
};

/** 返回失败断言 id 列表（空 = 通过）。sources 可被自检篡改。 */
export function verifyAll(s) {
  const failed = [];
  const need = (id, source, needles) => {
    if (!hasAll(source, needles)) failed.push(id);
  };

  // ---------- 1. 市场 detail-file 桥接 ----------
  const conn = s.connection;
  need('BRIDGE-market-route', conn, [
    "const DETAIL_FILE_PATH: string = '/api/plugin-manager/detail-file';",
    "const MARKET_DETAIL_FILE_PATH: string = '/api/plugin-market/detail-file';",
    'private async readDetailImageFile(path: string, query: string,',
    'async readMarketDetailFile(document: string, relative: string,',
    'if (!detailTokenValid(document, DETAIL_DOCUMENT_LIMIT) || !detailRelativeValid(relative)) { return undefined; }',
    "const query: string = 'document=' + encodeURIComponent(document) + '&path=' + encodeURIComponent(relative);",
    'return this.readDetailImageFile(MARKET_DETAIL_FILE_PATH, query, cancellation);'
  ]);
  need('BRIDGE-guards', conn, [
    'if (address === undefined || auth === undefined || !auth.hasCookie()) { return undefined; }',
    'if (/:\\/\\/[^/]*@/.test(url)) { return undefined; }',
    'DETAIL_FILE_TIMEOUT_MS, false, DETAIL_FILE_LIMIT, false, true, cancellation, 0, true);',
    'if (cancellation?.cancelled || this.address !== address || this.auth !== auth || !this.auth?.hasCookie()) {',
    'if (!outcome.responded || outcome.status !== 200) { return undefined; }',
    'bytes.byteLength > DETAIL_FILE_LIMIT',
    "if (!DETAIL_IMAGE_MIMES.includes(contentType)) { return undefined; }"
  ]);
  need('BRIDGE-bundle-preserved', conn, [
    'async readPluginDetailFile(bundle: string, document: string, relative: string,',
    '!detailTokenValid(bundle, DETAIL_BUNDLE_LIMIT) || !detailTokenValid(document, DETAIL_DOCUMENT_LIMIT) ||',
    '!sources.every((source: string): boolean => detailTokenValid(source, DETAIL_SOURCE_LIMIT))',
    "const query: string = 'bundle=' + encodeURIComponent(bundle) + '&document=' + encodeURIComponent(document) +",
    'return this.readDetailImageFile(DETAIL_FILE_PATH, query, cancellation);'
  ]);
  need('BRIDGE-host-actions', s.hostActions, [
    'readMarketDetailFile(document: string, relative: string,',
    'return this.connection.readMarketDetailFile(document, relative, cancellation);',
    'readPluginDetailFile(bundle: string, document: string, relative: string, sources: string[],'
  ]);
  need('BRIDGE-market-wiring', s.marketDetail, [
    "import type { DesktopPluginDetailImageLoader } from './DesktopHostActions';",
    'private readonly detailImageLoader: DesktopPluginDetailImageLoader = (destination: string,',
    'const host = this.host;',
    'const document = this.documentId;',
    'if (!this.active || host === undefined || !document) { return Promise.resolve(undefined); }',
    'return host.readMarketDetailFile(document, destination, cancellation);',
    'detailDocumentId: this.documentId,',
    'detailImageLoader: this.detailImageLoader'
  ]);
  const m = s.markdown;
  const loadCall = m.indexOf('const loader = this.detailImageLoader;');
  const loadDetail = m.indexOf('await this.loadDetailInlineImage(target, version, loader);');
  if (!(loadCall >= 0 && loadDetail > loadCall)) failed.push('BRIDGE-markdown-loader');
  need('BRIDGE-markdown-loader', m, [
    'detailImageLoader?: DesktopPluginDetailImageLoader;',
    'detailDocumentId: string = \'\';',
    '@Watch(\'onDetailDocumentChanged\') detailDocumentId',
    'this.detailImageLoader === loader',
    'this.detailDocumentId === documentId',
    'const streamingAppend = this.streaming && this.text.length >= this.lastMarkdownText.length'
  ]);

  // ---------- 2. PF-12 readOnlyReason 详情可见 ----------
  const pane = s.pane;
  need('PF-12-label-map', pane, [
    'private bundleReadOnlyLabel(reason: string): Resource {',
    "if (reason === 'management-required') { return $r('app.string.desktop_plugin_list_management_required'); }",
    "if (reason === 'unaddressable') { return $r('app.string.desktop_plugin_list_unaddressable'); }",
    "return $r('app.string.desktop_plugin_list_read_only');"
  ]);
  const headerStart = pane.indexOf('private BundleDetailHeader(');
  const headerEnd = pane.indexOf('private liveBundleComponents(', headerStart);
  const header = headerStart >= 0 && headerEnd > headerStart ? pane.slice(headerStart, headerEnd) : '';
  need('PF-12-detail-header', header, [
    'desktopPluginBundleDescription',
    'desktopPluginDetailReadOnly-',
    'bundleReadOnlyLabel(row.readOnlyReason)'
  ]);
  if (!(header.indexOf('desktopPluginBundleDescription') >= 0 &&
      header.indexOf('desktopPluginDetailReadOnly-') > header.indexOf('desktopPluginBundleDescription'))) {
    failed.push('PF-12-order');
  }
  const versionStart = pane.indexOf('private BundleVersionSection(');
  const versionEnd = versionStart >= 0 ? pane.indexOf('\n  @Builder', versionStart) : -1;
  const versionBody = versionStart >= 0 && versionEnd > versionStart ? pane.slice(versionStart, versionEnd) : '';
  if (versionBody.includes('desktopPluginDetailReadOnly-')) failed.push('PF-12-single-place');

  // ---------- 3. PF-16 失败状态行动作前缀 ----------
  need('PF-16-mutate-action', pane, [
    'private failedStatus(action: string, reason: ResourceStr): ResourceStr {',
    "if (action === 'enable') { return $r('app.string.desktop_plugin_failed_enable', text); }",
    "if (action === 'disable') { return $r('app.string.desktop_plugin_failed_disable', text); }",
    "if (action === 'uninstall') { return $r('app.string.desktop_plugin_failed_uninstall', text); }",
    "if (action === 'rowEnable') { return $r('app.string.desktop_plugin_failed_row_enable', text); }",
    "if (action === 'rowDisable') { return $r('app.string.desktop_plugin_failed_row_disable', text); }",
    'private async mutate(endpoint: string, payload: Record<string, Object>, activate: string = \'\',',
    "action: string = ''): Promise<void> {",
    'this.status = this.failedStatus(action, diagnostic);',
    ': this.failedStatus(action, problemText);'
  ]);
  need('PF-16-call-sites', pane, [
    "enabled ? 'enable' : 'disable'",
    "this.failedStatus('uninstall', this.maintenance.problem)",
    "this.failedStatus('uninstall', this.maintenance.problemFallback ?? '')",
    "this.failedStatus('uninstall', failure)"
  ]);
  if (count(pane, "enabled ? 'rowEnable' : 'rowDisable'") < 2) failed.push('PF-16-row-sites');
  const failedKeys = Object.keys(NEW_STRINGS).filter((k) => k.startsWith('desktop_plugin_failed_'));
  if (!failedKeys.every((k) => typeof s.baseMap[k] === 'string' && s.baseMap[k].includes('%1$s'))) {
    failed.push('PF-16-strings');
  }

  // ---------- 4. PF-19 安装向导 unknown / confirmed-refused ----------
  need('PF-19-refused-flag', s.install, [
    'refused(): boolean {',
    "return this.active && this.phase === 'review' && this.hasProblem();"
  ]);
  need('PF-19-dialog-review', s.installDialog, [
    'this.installer.refused() ? $r(\'app.string.desktop_plugin_install_refused_title\') :',
    '$r(\'app.string.desktop_plugin_install_confirm_title\')).key(\'desktopPluginInstallTitle\')',
    'this.installer.refused() ? $r(\'app.string.desktop_plugin_install_retry_action\') :',
    '$r(\'app.string.desktop_plugin_install_run\'),',
    '.onClick((): void => { this.installer.start(); })'
  ]);
  need('PF-19-unknown-description', s.installDialog, [
    "if (this.installer.phase === 'unknown') {",
    "Text($r('app.string.desktop_plugin_install_unknown_description')).key('desktopPluginInstallUnknownDescription')"
  ]);

  // ---------- 5. 插件警示面（D7-01） ----------
  need('WARN-surface-confirm', s.warningConfirm, [
    ".backgroundColor($r('app.color.desktop_surface_warn_tertiary'))"
  ]);
  if (has(s.warningConfirm, 'app.color.desktop_approval_warning_background')) failed.push('WARN-surface-confirm-old');
  need('WARN-surface-compat', s.compat, [
    ".backgroundColor($r('app.color.desktop_surface_warn_tertiary'))"
  ]);
  if (has(s.compat, 'app.color.desktop_approval_warning_background')) failed.push('WARN-surface-compat-old');

  // ---------- 6. 文案对称（base/en_US，无中文残留，占位符一致） ----------
  for (const [key, expectedCount] of Object.entries(NEW_STRINGS)) {
    const zh = s.baseMap[key];
    const en = s.enMap[key];
    if (typeof zh !== 'string' || zh.length === 0 || typeof en !== 'string' || en.length === 0) {
      failed.push('STRINGS-missing:' + key);
      continue;
    }
    if (placeholders(zh) !== placeholders(en)) failed.push('STRINGS-placeholder:' + key);
    if (count(placeholders(zh), '%') !== expectedCount) failed.push('STRINGS-arity:' + key);
    if (/[\u3400-\u9fff]/.test(en)) failed.push('STRINGS-cjk:' + key);
  }
  if (s.baseMap.desktop_plugin_install_refused_title !== '无法安装此插件' ||
      s.enMap.desktop_plugin_install_refused_title !== 'This plugin cannot be installed') {
    failed.push('PF-19-copy');
  }
  if (s.baseMap.desktop_plugin_failed_enable !== '启用失败：%1$s' ||
      s.enMap.desktop_plugin_failed_enable !== 'Could not enable: %1$s' ||
      s.baseMap.desktop_plugin_failed_row_enable !== '组件启用失败：%1$s' ||
      s.enMap.desktop_plugin_failed_row_enable !== 'Could not enable the component: %1$s') {
    failed.push('PF-16-copy');
  }
  if (typeof s.baseMap.desktop_plugin_install_unknown_description !== 'string' ||
      !s.baseMap.desktop_plugin_install_unknown_description.includes('检查插件列表')) {
    failed.push('PF-19-unknown-copy');
  }

  // ---------- 7. 不回退：R7 插件 UI 与资源 ----------
  need('KEEP-plugin-ui', pane, [
    'private DiscoverSkeleton(',
    "key('desktopPluginDiscoverAddSource')",
    'private MarketSourceTrustNotice()',
    "key('desktopPluginBundleDocument')",
    'DesktopPluginCompatibilityNotice({ problem: this.operationCompatibility })',
    "key('desktopPluginOperationStatus')",
    'private readonly bundleDetailImageLoader: DesktopPluginDetailImageLoader = (destination: string,'
  ]);
  need('KEEP-install-ui', s.installDialog, [
    'private BuildApproval() {',
    'desktop_plugin_install_build_approval_title',
    "key('desktopPluginInstallLogs')"
  ]);
  const resourcesOk = ['desktop_plugin_list_read_only', 'desktop_plugin_list_management_required',
    'desktop_plugin_list_unaddressable'].every((key) =>
    typeof s.listBase[key] === 'string' && typeof s.listEn[key] === 'string');
  if (!resourcesOk) failed.push('KEEP-readonly-strings');

  return failed;
}

function loadSources() {
  return {
    connection: read('connection/src/main/ets/protocol/Connection.ets'),
    hostActions: read('entry/src/main/ets/desktop/DesktopHostActions.ets'),
    marketDetail: read('entry/src/main/ets/desktop/DesktopPluginMarketDetail.ets'),
    markdown: read('entry/src/main/ets/view/MarkdownRenderer.ets'),
    pane: read('entry/src/main/ets/desktop/DesktopPluginsPane.ets'),
    install: read('entry/src/main/ets/desktop/DesktopPluginInstall.ets'),
    installDialog: read('entry/src/main/ets/desktop/DesktopPluginInstallDialog.ets'),
    warningConfirm: read('entry/src/main/ets/desktop/DesktopMarketInstallConfirm.ets'),
    compat: read('entry/src/main/ets/desktop/DesktopPluginCompatibility.ets'),
    baseMap: stringMap('base', 'string.json'),
    enMap: stringMap('en_US', 'string.json'),
    listBase: stringMap('base', 'desktop_plugin_list.json'),
    listEn: stringMap('en_US', 'desktop_plugin_list.json')
  };
}

/** 自检：注入反例，确认断言能判红。 */
export function selfTest() {
  const base = loadSources();
  const problems = [];
  const real = verifyAll(base);
  if (real.length !== 0) problems.push('真实工作树未通过：' + real.join(', '));
  const mutations = [
    ['BRIDGE-market-route', (s) => { s.connection = s.connection.replace('/api/plugin-market/detail-file', '/api/plugin-market/wrong'); }],
    ['BRIDGE-guards', (s) => { s.connection = s.connection.replace('if (/:\\/\\/[^/]*@/.test(url)) { return undefined; }', ''); }],
    ['BRIDGE-bundle-preserved', (s) => { s.connection = s.connection.replace('!detailTokenValid(bundle, DETAIL_BUNDLE_LIMIT)', 'false'); }],
    ['BRIDGE-host-actions', (s) => { s.hostActions = s.hostActions.replace('return this.connection.readMarketDetailFile(document, relative, cancellation);', 'return undefined;'); }],
    ['BRIDGE-market-wiring', (s) => { s.marketDetail = s.marketDetail.replace('detailImageLoader: this.detailImageLoader', 'detailImageLoader: undefined'); }],
    ['BRIDGE-markdown-loader', (s) => { s.markdown = s.markdown.replace('const loader = this.detailImageLoader;', 'const loader = undefined;'); }],
    ['PF-12-label-map', (s) => { s.pane = s.pane.replace("reason === 'management-required'", "reason === 'none'"); }],
    ['PF-12-detail-header', (s) => { s.pane = s.pane.replace('desktopPluginDetailReadOnly-', 'desktopPluginHiddenReadOnly-'); }],
    ['PF-12-order', (s) => {
      const start = s.pane.indexOf('private BundleDetailHeader(');
      const end = s.pane.indexOf('private liveBundleComponents(', start);
      let block = s.pane.slice(start, end).replace(/desktopPluginBundleDescription/g, 'RemovedDescriptionToken');
      block = block.replace("key('desktopPluginDetailReadOnly-' + row.id)",
        "key('desktopPluginDetailReadOnly-' + row.id).accessibilityText('desktopPluginBundleDescription')");
      s.pane = s.pane.slice(0, start) + block + s.pane.slice(end);
    }],
    ['PF-12-single-place', (s) => { s.pane = s.pane.replace('private BundleVersionSection(row: DesktopPluginRow) {', "private BundleVersionSection(row: DesktopPluginRow) {\n    if (row.readOnly) { Text(this.bundleReadOnlyLabel(row.readOnlyReason)).key('desktopPluginDetailReadOnly-' + row.id) }"); }],
    ['PF-16-mutate-action', (s) => { s.pane = s.pane.replace("if (action === 'enable')", "if (action === 'enabled')"); }],
    ['PF-16-call-sites', (s) => { s.pane = s.pane.replace("this.failedStatus('uninstall', this.maintenance.problem)", 'this.maintenance.problem'); }],
    ['PF-16-row-sites', (s) => { s.pane = s.pane.replace(/enabled \? 'rowEnable' : 'rowDisable'/g, "enabled ? 'enable' : 'disable'"); }],
    ['PF-16-strings', (s) => { delete s.baseMap.desktop_plugin_failed_row_enable; }],
    ['PF-19-refused-flag', (s) => { s.install = s.install.replace("return this.active && this.phase === 'review' && this.hasProblem();", 'return false;'); }],
    ['PF-19-dialog-review', (s) => { s.installDialog = s.installDialog.replace('this.installer.refused() ? $r(\'app.string.desktop_plugin_install_refused_title\') :', '$r(\'app.string.desktop_plugin_install_confirm_title\') + '); }],
    ['PF-19-unknown-description', (s) => { s.installDialog = s.installDialog.replace('desktopPluginInstallUnknownDescription', 'desktopPluginUnknown'); }],
    ['WARN-surface-confirm', (s) => { s.warningConfirm = s.warningConfirm.replace('desktop_surface_warn_tertiary', 'other_fill'); }],
    ['WARN-surface-compat', (s) => { s.compat = s.compat.replace(/desktop_surface_warn_tertiary/g, 'other_fill'); }],
    ['STRINGS-cjk:desktop_plugin_failed_enable', (s) => { s.enMap.desktop_plugin_failed_enable = 'Could not enable: 启用'; }],
    ['STRINGS-placeholder:desktop_plugin_failed_enable', (s) => { s.enMap.desktop_plugin_failed_enable = 'Could not enable'; }],
    ['PF-19-copy', (s) => { s.enMap.desktop_plugin_install_refused_title = 'No'; }],
    ['PF-16-copy', (s) => { s.baseMap.desktop_plugin_failed_enable = '失败：%1$s'; }],
    ['PF-19-unknown-copy', (s) => { s.baseMap.desktop_plugin_install_unknown_description = '未知'; }],
    ['KEEP-plugin-ui', (s) => { s.pane = s.pane.replace('DesktopPluginCompatibilityNotice({ problem: this.operationCompatibility })', ''); }],
    ['KEEP-install-ui', (s) => { s.installDialog = s.installDialog.replace('private BuildApproval() {', 'private Other() {'); }],
    ['KEEP-readonly-strings', (s) => { delete s.listEn.desktop_plugin_list_unaddressable; }]
  ];
  for (const [expected, mutate] of mutations) {
    const copy = { ...base, baseMap: { ...base.baseMap }, enMap: { ...base.enMap },
      listBase: { ...base.listBase }, listEn: { ...base.listEn } };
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
      console.error('❌ 插件 follow-up 4 门禁自检失败：\n' + problems.map((p) => '  - ' + p).join('\n'));
      process.exit(1);
    }
    console.log('✅ 插件 follow-up 4 门禁自检通过：全部断言反例均可判红，真实工作树通过。');
    return;
  }
  const failures = verifyAll(loadSources());
  if (failures.length) {
    console.error(`❌ 插件 follow-up 4 门禁失败（${failures.length} 项）：\n` + failures.map((f) => '  ✗ ' + f).join('\n'));
    process.exit(1);
  }
  console.log('✅ 插件 follow-up 4 门禁通过：市场 detail-file 桥接、PF-12/16/19、警示面与文案对称。');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();