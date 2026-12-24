#!/usr/bin/env node
// R16 插件残留门禁（R15 plugin/a11y/dark/localization/performance/regression 修复）。
// 用法：node tools/check-plugin-followup-r16.mjs [--self-test]
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DESKTOP = 'entry/src/main/ets/desktop/';
const read = (rel) => readFileSync(resolve(root, rel), 'utf8');
const has = (text, needle) => text.includes(needle);
const count = (text, needle) => text.split(needle).length - 1;
const cjk = /[\u4e00-\u9fff]/;

function loadStrings(rel) {
  const map = {};
  if (!existsSync(resolve(root, rel))) return map;
  const data = JSON.parse(read(rel));
  for (const item of data.string ?? []) map[item.name] = item.value;
  return map;
}

function loadSources() {
  const s = {
    pane: read(DESKTOP + 'DesktopPluginsPane.ets'),
    settings: read(DESKTOP + 'DesktopPluginSettings.ets'),
    runtime: read(DESKTOP + 'DesktopCordisRuntime.ets'),
    control: read(DESKTOP + 'DesktopCordisControl.ets'),
    components: read(DESKTOP + 'DesktopPluginBundleComponents.ets'),
    install: read(DESKTOP + 'DesktopPluginInstallDialog.ets'),
    model: read(DESKTOP + 'DesktopPluginSettingsModel.ets'),
    surface: read(DESKTOP + 'DesktopNativePluginSurface.ets'),
    r16Base: loadStrings('entry/src/main/resources/base/element/desktop_plugin_followup_r16.json'),
    r16En: loadStrings('entry/src/main/resources/en_US/element/desktop_plugin_followup_r16.json'),
    wss: read('tools/check-web-search-settings.mjs'),
    rowsBaseRaw: read('entry/src/main/resources/base/element/desktop_plugin_runtime_rows.json'),
    rowsEnRaw: read('entry/src/main/resources/en_US/element/desktop_plugin_runtime_rows.json'),
    r16BaseRaw: read('entry/src/main/resources/base/element/desktop_plugin_followup_r16.json'),
    r16EnRaw: read('entry/src/main/resources/en_US/element/desktop_plugin_followup_r16.json')
  };
  return s;
}

function verifyAll(s) {
  const fails = [];
  const need = (id, ok) => { if (!ok) fails.push(id); };
  const block = (text, startMarker, endMarker) => {
    const start = text.indexOf(startMarker);
    if (start < 0) return '';
    const end = text.indexOf(endMarker, start + startMarker.length);
    return end < 0 ? text.slice(start) : text.slice(start, end);
  };

  // F-01 裸 code：mutate/confirmRemoval 走类型化码表
  const manage = block(s.pane, 'private managementReason(', 'private errorPlatforms(');
  const codes = ['management-required', 'unaddressable', 'unknown-plugin', 'invalid-spec', 'already-installed',
    'ambiguous-install', 'not-bundle', 'not-removable', 'stop-profile', 'bundle-in-use', 'stale-approval',
    'unexpected-package'];
  need('R16-F01-codes', manage.length > 0 && codes.every((code) =>
    has(manage, `case '${code}': return $r('app.string.desktop_plugin_reason_` + code.replaceAll('-', '_') + "');")));
  need('R16-F01-platform', has(manage, "if (code === 'unsupported-platform') {") &&
    has(manage, "if (code === 'incompatible-version') {") &&
    has(manage, "diagnostic !== '' ? diagnostic : $r('app.string.desktop_plugin_reason_operation_error')"));
  need('R16-F01-mutate', has(s.pane, 'const reason = this.managementReason(errorCode, diagnostic, platforms);') &&
    has(s.pane, 'this.status = this.failedStatus(action, reason);') &&
    !has(s.pane, 'this.failedStatus(action, problemText)'));
  need('R16-F01-remove', has(s.pane, "const code = this.maintenance.problemCode === 'operation-error' ? '' : this.maintenance.problemCode;") &&
    has(s.pane, 'this.managementReason(code, this.maintenance.problemDiagnostic, this.maintenance.problemPlatforms)'));

  // F-02 overridden / cancelled 成功向通知（带插件名）且不激活
  need('R16-F02-res', typeof s.r16Base.desktop_plugin_host_overridden_named === 'string' &&
    s.r16Base.desktop_plugin_host_overridden_named.includes('%1$s') &&
    typeof s.r16En.desktop_plugin_host_overridden_named === 'string' &&
    typeof s.r16Base.desktop_plugin_host_cancelled_notice === 'string' &&
    typeof s.r16En.desktop_plugin_host_cancelled_notice === 'string');
  need('R16-F02-pane', has(s.pane, 'this.status = $r(\'app.string.desktop_plugin_host_cancelled_notice\');') &&
    has(s.pane, "this.fillMarketTemplate($r('app.string.desktop_plugin_host_overridden_named'), payloadName)") &&
    has(s.pane, 'if (activate && result.ok && !cancelled && !overridden && !restarting && !failedApplication) {'));

  // F-03 restartReason 缺失回退
  need('R16-F03-restart', has(s.pane, 'this.status = this.restartStatusText(restartReason);') &&
    has(s.pane, "const reasonText = label !== undefined ? resources.getStringSync(label.id) : '';") &&
    !has(s.pane, "$r('app.string.desktop_plugin_maintenance_restart')") &&
    !has(s.pane, "restartReason !== '' ? this.restartStatusText"));

  // F-04 设置读写失败本地化（Resource 态）
  need('R16-F04-settings', has(s.settings, "@State @Watch('problemChanged') private problem: ResourceStr = '';") &&
    has(s.settings, "import { desktopPluginHostProblem } from './DesktopPluginHostText';") &&
    !has(s.settings, 'desktopHostProblem(') &&
    has(s.settings, 'const failure = desktopPluginHostProblem(result);') &&
    has(s.settings, 'this.problem = failure.text !== \'\' ? failure.text :') &&
    has(s.settings, "problem = $r('app.string.desktop_plugin_settings_save_failed');") &&
    has(s.settings, 'private problemText(): string {') && has(s.settings, 'private problemEmpty(): boolean {'));
  need('R16-F04-res', typeof s.r16Base.desktop_plugin_settings_save_failed === 'string' &&
    typeof s.r16En.desktop_plugin_settings_save_failed === 'string' &&
    !cjk.test(s.r16En.desktop_plugin_settings_save_failed));

  // F-05 CordisRuntime 本地化，控制层 ResourceStr
  const codeOnly = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  need('R16-F05-runtime', !cjk.test(codeOnly(s.runtime)) &&
    has(s.runtime, "return $r('app.string.desktop_cordis_operation_failed');") &&
    has(s.runtime, "const message = result.error?.message || getString(result.value, 'message') || '';") &&
    !has(s.runtime, "getString(result.value, 'reason') ||"));
  need('R16-F05-control', has(s.control, "private errors: Map<string, ResourceStr> = new Map();") &&
    has(s.control, 'private errorText(value: ResourceStr): string {') &&
    has(s.control, 'error = $r(\'app.string.desktop_cordis_failed\');'));
  need('R16-F05-res', typeof s.r16Base.desktop_cordis_operation_failed === 'string' &&
    typeof s.r16En.desktop_cordis_operation_failed === 'string' && !cjk.test(s.r16En.desktop_cordis_operation_failed));

  // F-06 Worktree 行内 fallback 丢弃草稿
  need('R16-F06-worktree', has(s.pane, 'scope: WORKTREE_SETTINGS, localePreference: this.localePreference,\n            tabActive: this.componentDetail })') &&
    has(s.settings, 'if (!this.tabActive) {\n      this.discardAll();\n    } else if (this.active) {'));

  // F-09 / P-20 组件行与视图缓存
  need('R16-F09-pane-cache', has(s.pane, 'private componentViewCacheBundle?: DesktopPluginRow;') &&
    has(s.pane, 'const configAllowed = this.bundleConfigRowAllowed(bundle);') &&
    has(s.pane, 'if (this.componentViewCacheBundle === bundle && this.componentViewCacheDetail === this.detailName &&') &&
    has(s.pane, 'this.componentViewCacheActive === this.active && this.componentViewCacheBundles === this.bundles &&') &&
    has(s.pane, 'this.componentViewCachePlugins === this.plugins &&') &&
    has(s.pane, 'this.componentViewCacheOptional === this.optionalNamespaces &&') &&
    has(s.pane, 'this.componentViewCacheConfigRows === this.bundleConfigRows &&') &&
    has(s.pane, 'this.componentViewCacheConfigAllowed === configAllowed) {') &&
    has(s.pane, 'this.componentViewCacheDetail = this.detailName;') &&
    has(s.pane, 'this.componentViewCacheActive = this.active;') &&
    has(s.pane, 'this.componentViewCacheBundles = this.bundles;') &&
    has(s.pane, 'this.componentViewCachePlugins = this.plugins;') &&
    has(s.pane, 'this.componentViewCacheOptional = this.optionalNamespaces;') &&
    has(s.pane, 'this.componentViewCacheConfigRows = this.bundleConfigRows;') &&
    has(s.pane, 'this.componentViewCacheConfigAllowed = configAllowed;') &&
    has(s.pane, 'this.componentViewCache = rows;') && has(s.pane, 'return this.componentViewCache;'));
  need('R16-F09-row-cache', has(s.components, "@Prop @Watch('rowChanged') row: DesktopPluginComponentView = emptyComponentView();") &&
    has(s.components, 'private rowChanged(): void {') &&
    has(s.components, 'this.rowDot = this.dotState();') &&
    has(s.components, 'this.rowStatus = desktopPluginEntryStatus(this.row.enabled, this.row.phase);') &&
    has(s.components, 'Text(this.rowStatus)') && has(s.components, "if (this.rowDot === 'ongoing') {"));

  // F-10 资源末尾换行 + check-web-search-settings 未注册门禁夹具
  need('R16-F10-newline', s.rowsBaseRaw.endsWith('\n') && s.rowsEnRaw.endsWith('\n') &&
    s.r16BaseRaw.endsWith('\n') && s.r16EnRaw.endsWith('\n'));
  need('R16-F10-wss', has(s.wss, "{ name: 'keyDraftActive', params: '' },") &&
    has(s.wss, "providerKind() { return 'legacy' },") &&
    has(s.wss, "this.problem = failed ? '' : this.localized($r('app.string.desktop_timeline_saved'));"));

  // A11Y F5 InstallDialog 全部按钮共享焦点环
  const installButtons = (s.install.match(/(^|[^A-Za-z])Button\(/g) ?? []).length;
  need('R16-A11Y-F5-focus', installButtons >= 23 &&
    count(s.install, '.focusBox(desktopFocusBox())') >= installButtons &&
    count(s.install, '.focusOnTouch(false)') >= installButtons &&
    has(s.install, "import { desktopFocusBox } from './DesktopFocus';"));

  // A11Y F6 错误播报重置 / 同节点换文案重建
  need('R16-A11Y-F6-announce', has(s.install, 'private errorKey(prefix: string, value: ResourceStr): string {') &&
    has(s.install, 'private resetAnnounced(value: ResourceStr): void {') &&
    has(s.install, ".key(this.errorKey('desktopPluginInstallInputError', this.inputProblemText()))") &&
    has(s.install, ".key(this.errorKey('desktopPluginInstallProblem', this.bundleMessage()))") &&
    count(s.install, '.onDisAppear((): void => { this.resetAnnounced(') >= 5 &&
    has(s.install, 'this.installer.problemFallback = undefined;\n      this.lastAnnounced = \'\';'));

  // A11Y F11 非活动 tab 异步失败切回重放
  need('R16-A11Y-F11-replay', has(s.settings, 'this.replayFeedback();\n      this.load();') &&
    has(s.settings, 'private replayFeedback(): void {\n    this.problemChanged();\n    this.webFailureChanged();\n    this.providerFailureChanged();\n  }') &&
    has(s.settings, 'this.announce(\'plugin-settings-status\', this.problemText());'));

  // DARK D15-07 NativePluginSurface 发丝线
  need('R16-DARK-hairline', has(s.surface, "Divider().color($r('app.color.desktop_hairline_l2'))"));

  // 回归 lineHeight（DesktopPluginSettings 工作树说明句）
  need('R16-REG-lineheight', has(s.settings,
    "Text($r('app.string.desktop_worktree_retain_description_r14')).fontSize(Fs.COMPACT).lineHeight(18) // token-exempt: WebUI forge settings description 12/18"));

  // LOC15-07 设置模型 / CordisRuntime 去中文（CordisRuntime 已由 R16-F05-runtime 覆盖）
  need('R16-LOC-model', !has(s.model, "'已保存但当前不可用'") && has(s.model, "title: '##unavailable'"));

  // 共享资源：r16 base/en 键一一对应、en 无中文、占位符一致
  need('R16-RES-parity', JSON.stringify(Object.keys(s.r16Base).sort()) === JSON.stringify(Object.keys(s.r16En).sort()) &&
    Object.keys(s.r16Base).length >= 4);
  need('R16-RES-en-no-cjk', Object.values(s.r16En).every((v) => !cjk.test(v)));
  need('R16-RES-placeholders', Object.keys(s.r16Base).every((k) =>
    ((s.r16Base[k] ?? '').match(/%\d+\$s/g) ?? []).join(',') === ((s.r16En[k] ?? '').match(/%\d+\$s/g) ?? []).join(',')));

  return fails;
}

function selfTest() {
  const problems = [];
  const base = loadSources();
  const baseline = verifyAll(base);
  if (baseline.length) problems.push('真实工作树不通过：' + baseline.join(','));
  const clone = () => {
    const copy = { ...base };
    for (const k of Object.keys(copy)) {
      if (copy[k] && typeof copy[k] === 'object') copy[k] = { ...copy[k] };
    }
    return copy;
  };
  const rep = (s, key, from, to) => { s[key] = s[key].replace(from, to); };
  const mutations = [
    ['R16-F01-codes', (s) => rep(s, 'pane', "case 'bundle-in-use': return $r('app.string.desktop_plugin_reason_bundle_in_use');", '')],
    ['R16-F01-remove', (s) => rep(s, 'pane', 'this.managementReason(code, this.maintenance.problemDiagnostic, this.maintenance.problemPlatforms)', 'this.maintenance.problemDiagnostic')],
    ['R16-F02-pane', (s) => rep(s, 'pane', '!cancelled && !overridden && ', '')],
    ['R16-F02-res', (s) => { delete s.r16En.desktop_plugin_host_overridden_named; }],
    ['R16-F03-restart', (s) => rep(s, 'pane', 'this.status = this.restartStatusText(restartReason);', "this.status = $r('app.string.desktop_plugin_maintenance_restart');")],
    ['R16-F04-settings', (s) => rep(s, 'settings', "problem = $r('app.string.desktop_plugin_settings_save_failed');", 'problem = desktopHostProblem(result);')],
    ['R16-F05-runtime', (s) => rep(s, 'runtime', "$r('app.string.desktop_cordis_operation_failed')", "'操作未完成，请刷新后重试'")],
    ['R16-F05-res', (s) => { s.r16En.desktop_cordis_operation_failed = '操作未完成'; }],
    ['R16-F06-worktree', (s) => rep(s, 'pane', 'scope: WORKTREE_SETTINGS, localePreference: this.localePreference,\n            tabActive: this.componentDetail })', 'scope: WORKTREE_SETTINGS, localePreference: this.localePreference })')],
    ['R16-F09-pane-cache', (s) => rep(s, 'pane', 'return this.componentViewCache;', '')],
    ['R16-F09-pane-cache', (s) => rep(s, 'pane', 'this.componentViewCacheConfigRows === this.bundleConfigRows &&', 'true &&')],
    ['R16-F09-pane-cache', (s) => rep(s, 'pane', 'this.componentViewCacheConfigAllowed === configAllowed) {', 'true) {')],
    ['R16-F09-pane-cache', (s) => rep(s, 'pane', 'this.componentViewCacheActive = this.active;', '')],
    ['R16-F09-pane-cache', (s) => rep(s, 'pane', 'this.componentViewCacheDetail === this.detailName &&', '')],
    ['R16-F09-row-cache', (s) => rep(s, 'components', 'Text(this.rowStatus)', 'Text(this.rowStatus + \'\')')],
    ['R16-F10-newline', (s) => { s.rowsEnRaw = s.rowsEnRaw.trimEnd(); }],
    ['R16-F10-wss', (s) => rep(s, 'wss', "{ name: 'keyDraftActive', params: '' },", '')],
    ['R16-A11Y-F5-focus', (s) => rep(s, 'install', '.focusBox(desktopFocusBox()).focusOnTouch(false)', '.focusOnTouch(false)')],
    ['R16-A11Y-F6-announce', (s) => rep(s, 'install', ".key(this.errorKey('desktopPluginInstallInputError', this.inputProblemText()))", ".key('desktopPluginInstallInputError')")],
    ['R16-A11Y-F11-replay', (s) => rep(s, 'settings', 'this.replayFeedback();\n      this.load();', 'this.load();')],
    ['R16-DARK-hairline', (s) => rep(s, 'surface', "Divider().color($r('app.color.desktop_hairline_l2'))", "Divider().color($r('sys.color.comp_divider'))")],
    ['R16-REG-lineheight', (s) => rep(s, 'settings', "Text($r('app.string.desktop_worktree_retain_description_r14')).fontSize(Fs.COMPACT).lineHeight(18) // token-exempt: WebUI forge settings description 12/18", "Text($r('app.string.desktop_worktree_retain_description_r14')).fontSize(Fs.COMPACT)")],
    ['R16-LOC-model', (s) => rep(s, 'model', "title: '##unavailable'", "title: '已保存但当前不可用'")],
    ['R16-RES-en-no-cjk', (s) => { s.r16En.desktop_plugin_host_cancelled_notice = '已取消'; }],
    ['R16-RES-placeholders', (s) => { s.r16En.desktop_plugin_host_overridden_named = 'no placeholder'; }]
  ];
  for (const [expected, mutate] of mutations) {
    const copy = clone();
    mutate(copy);
    const failures = verifyAll(copy);
    if (!failures.includes(expected)) {
      problems.push(`自检反例未命中 ${expected}（得到：${failures.join(',') || '无'}）`);
    }
  }
  return problems;
}

if (process.argv.includes('--self-test')) {
  const problems = selfTest();
  if (problems.length) {
    console.error('❌ 插件 follow-up R16 门禁自检失败：\n' + problems.map((p) => '  - ' + p).join('\n'));
    process.exit(1);
  }
  console.log('✅ 插件 follow-up R16 门禁自检通过：全部断言反例均可判红，真实工作树通过。');
  process.exit(0);
}
const failures = verifyAll(loadSources());
if (failures.length) {
  console.error(`❌ 插件 follow-up R16 门禁失败（${failures.length} 项）：\n` + failures.map((f) => '  ✗ ' + f).join('\n'));
  process.exit(1);
}
console.log('✅ 插件 follow-up R16 门禁通过：F-01..F-10 / a11y F5/F6/F11 / D15-07 / LOC15-07 / P-20。');