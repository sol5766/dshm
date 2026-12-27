#!/usr/bin/env node
// 第 12 轮插件复核 finding（R12-3 P1-1..P3-11）落地门禁。
// 用法：node tools/check-plugin-followup-7.mjs [--self-test]
// 只读；不运行构建/设备。自检注入反例确认每条断言可判红。
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');

function stringMap(lang, file) {
  const j = JSON.parse(read(`entry/src/main/resources/${lang}/element/${file}`));
  const map = {};
  for (const row of j.string) map[row.name] = row.value;
  return map;
}

function allStrings(lang) {
  // 插件分散在 string.json 与 desktop_plugin_*.json；这里读取本任务涉及的全部文件。
  const files = ['string.json', 'desktop_plugin_list.json', 'desktop_plugin_runtime_rows.json',
    'desktop_plugin_settings.json', 'desktop_plugin_followup_r12.json'];
  const map = {};
  for (const file of files) {
    for (const row of JSON.parse(read(`entry/src/main/resources/${lang}/element/${file}`)).string) {
      map[row.name] = row.value;
    }
  }
  return map;
}

function placeholders(text) {
  return [...String(text).matchAll(/%(\d+\$)?s|%d/g)].map((m) => m[0]).sort().join(',');
}

const CJK = /[\u3400-\u9fff]/;
const R12_FILE = 'desktop_plugin_followup_r12.json';

export function loadSources() {
  const src = (name) => read(`entry/src/main/ets/desktop/${name}.ets`);
  return {
    entrySwitch: src('DesktopPluginEntrySwitch'),
    bundleComponents: src('DesktopPluginBundleComponents'),
    pane: src('DesktopPluginsPane'),
    settings: src('DesktopPluginSettings'),
    maintenance: src('DesktopPluginMaintenance'),
    maintenanceDialog: src('DesktopPluginMaintenanceDialog'),
    cordisControl: src('DesktopCordisControl'),
    cordisCard: src('DesktopCordisCardView'),
    base: allStrings('base'),
    en: allStrings('en_US'),
    r12Base: stringMap('base', R12_FILE),
    r12En: stringMap('en_US', R12_FILE)
  };
}

/** 返回失败断言 id 列表（空 = 通过）。sources 可被自检篡改。 */
export function verifyAll(s) {
  const failed = [];
  const expect = (id, cond) => { if (!cond) failed.push(id); };
  const has = (text, needle) => text.includes(needle);
  const count = (text, needle) => text.split(needle).length - 1;

  // ---------- P1-1 组件/行状态文案（中文基线 + WebUI 措辞） ----------
  expect('P1-1-runtime-rows-copy',
    s.base.desktop_plugin_runtime_active === '运行中' &&
    s.base.desktop_plugin_runtime_pending === '等待依赖' &&
    s.base.desktop_plugin_runtime_loading === '加载中' &&
    s.base.desktop_plugin_runtime_unloading === '卸载中' &&
    s.base.desktop_plugin_runtime_idle === '未运行' &&
    s.en.desktop_plugin_runtime_active === 'Running' &&
    s.en.desktop_plugin_runtime_pending === 'Waiting for dependencies' &&
    s.en.desktop_plugin_runtime_loading === 'Loading' &&
    s.en.desktop_plugin_runtime_unloading === 'Unloading' &&
    s.en.desktop_plugin_runtime_idle === 'Not running' &&
    s.base.desktop_plugin_component_disabled === '已关闭' &&
    s.en.desktop_plugin_component_disabled === 'Off' &&
    s.base.desktop_plugin_component_failed === '异常' &&
    s.en.desktop_plugin_component_failed === 'Problem' &&
    has(s.entrySwitch, "case 'active': return $r('app.string.desktop_plugin_runtime_active');") &&
    has(s.entrySwitch, "case 'failed': return $r('app.string.desktop_plugin_component_failed');") &&
    has(s.entrySwitch, "if (!enabled) { return $r('app.string.desktop_plugin_component_disabled'); }"));

  // ---------- P1-2 维护弹层错误码本地化 ----------
  expect('P1-2-maintenance-code-reason',
    has(s.maintenance, 'problemPlatforms: string[] = [];') &&
    has(s.maintenance, "getArray(error, 'platforms')") &&
    has(s.maintenanceDialog, 'private codeReason(code: string): string {') &&
    has(s.maintenanceDialog, "case 'stale-approval': return this.localizedResource($r('app.string.desktop_plugin_reason_stale_approval'));") &&
    has(s.maintenanceDialog, "case 'bundle-in-use': return this.localizedResource($r('app.string.desktop_plugin_reason_bundle_in_use'));") &&
    has(s.maintenanceDialog, "if (this.model.problemHasError && code !== '' && code !== 'operation-error') {") &&
    has(s.maintenanceDialog, "if (code === 'unsupported-platform') {") &&
    has(s.maintenanceDialog, "if (code === 'incompatible-version') {") &&
    s.maintenanceDialog.indexOf('const localized = this.codeReason(code);') <
      s.maintenanceDialog.indexOf('if (this.model.problem) { return this.model.problem; }'));

  // ---------- P1-3 设置草稿生命周期 + 移除放弃按钮 ----------
  expect('P1-3-settings-draft-lifecycle',
    has(s.settings, "@Prop @Watch('tabActiveChanged') tabActive: boolean = true;") &&
    has(s.settings, 'private tabActiveChanged(): void {') &&
    has(s.settings, 'private discardAll(): void {') &&
    has(s.settings, 'this.edits = [];') &&
    has(s.settings, 'this.subagentDraft = undefined;') &&
    has(s.settings, 'this.keyDraft = \'\';') &&
    has(s.settings, 'this.discardAll();') &&
    !has(s.settings, 'pluginSettingsDiscard-') &&
    !has(s.settings, 'private discardSubagent(') &&
    !has(s.settings, 'private discardWorktree(') &&
    !has(s.settings, 'desktop_timeline_discard') &&
    has(s.pane, "tabActive: this.tab === 'settings'"));

  // ---------- P2-4 组件行状态圆点 StateDot 语义 ----------
  expect('P2-4-state-dot',
    has(s.bundleComponents, 'private dotState(): string {') &&
    has(s.bundleComponents, "if (!this.row.enabled || this.row.phase === '') { return 'idle'; }") &&
    has(s.bundleComponents, "case 'active': return 'done';") &&
    has(s.bundleComponents, "case 'failed': return 'error';") &&
    has(s.bundleComponents, "case 'unloading': return 'ongoing';") &&
    has(s.bundleComponents, 'private StateDot() {') &&
    has(s.bundleComponents, "LoadingProgress().width(14).height(14).color($r('sys.color.font_tertiary')).accessibilityLevel('no')") &&
    has(s.bundleComponents, "$r('app.color.desktop_state_success_primary') : this.rowDot === 'error' ?") &&
    has(s.bundleComponents, "$r('app.color.desktop_state_error_primary') : $r('app.color.desktop_todo_idle'))") &&
    has(s.bundleComponents, 'this.rowDot = this.dotState();') &&
    has(s.bundleComponents, 'this.StateDot()') &&
    has(s.bundleComponents, ".fontColor(this.row.phase === 'failed' ?") &&
    !has(s.bundleComponents, "Text('').width(6).height(6).borderRadius(Radius.PILL).accessibilityLevel('no')"));

  // ---------- P2-5 组件行开关 busy/锁定/读屏名 ----------
  const switchAt = s.bundleComponents.indexOf('DesktopPluginEntrySwitch({');
  const switchCall = switchAt < 0 ? '' :
    s.bundleComponents.slice(switchAt, s.bundleComponents.indexOf('})', switchAt) + 2);
  expect('P2-5-entry-switch',
    has(s.entrySwitch, '@Prop lockedReason: string = \'\';') &&
    has(s.entrySwitch, ".accessibilityText($r('app.string.desktop_plugin_component_toggle', this.title))") &&
    has(s.entrySwitch, '.accessibilityDescription(this.lockedReason)') &&
    has(s.entrySwitch, '.enabled(this.togglable && this.lockedReason === \'\')') &&
    has(s.entrySwitch, 'this.lockedReason !== \'\'') &&
    !has(s.entrySwitch, '.enabled(this.togglable && !this.busy)') &&
    // R14 起 PL01-entry-switch：不可切换与锁定同样按 WebUI `.switch:disabled` 降为 0.5（旧锚点 busy||inFlight 已失效）。
    has(s.entrySwitch, ".opacity(this.busy || this.inFlight || !this.togglable || this.lockedReason !== '' ? 0.5 : 1)") &&
    !has(s.entrySwitch, '.opacity(this.busy || this.inFlight ? 0.5 : 1)') &&
    !has(s.entrySwitch, '.opacity(this.busy || this.inFlight ? 0.6 : 1)') &&
    !has(s.entrySwitch, '.opacity(this.busy || this.inFlight || !this.togglable ? 0.5 : 1)') &&
    !has(s.entrySwitch, ".opacity(this.busy || this.inFlight || this.lockedReason !== '' ? 0.5 : 1)") &&
    !has(s.entrySwitch, 'desktop_plugin_list_toggle') &&
    has(s.bundleComponents, 'showToggle: boolean;') &&
    has(s.bundleComponents, 'if (this.row.showToggle) {') &&
    has(switchCall, 'entryId: this.row.component.entryId,') &&
    has(switchCall, 'title: this.row.component.title,') &&
    has(switchCall, 'hostEnabled: this.row.enabled,') &&
    has(switchCall, 'busy: this.busy,') &&
    has(switchCall, 'lockedReason: this.row.lockedReason,') &&
    has(s.pane, "const readOnly = live !== undefined && (live.readOnly || live.readOnlyReason !== '');") &&
    has(s.pane, 'showToggle: bundle.enabled,') &&
    has(s.pane, 'lockedReason: readOnly && live !== undefined ?') &&
    has(s.pane, "this.marketText(this.bundleReadOnlyLabel(live.readOnlyReason)) : ''"));

  // ---------- P2-6 「文件缺失」→「包不可用」 ----------
  expect('P2-6-missing-files-copy',
    s.base.desktop_plugin_list_missing_files === '包不可用' &&
    s.en.desktop_plugin_list_missing_files === 'Package unavailable');

  // ---------- P2-7 Cordis 中文状态/计数 ----------
  expect('P2-7-cordis-copy',
    s.base.desktop_cordis_pending === '待审批' &&
    s.base.desktop_cordis_client_pending === 'Client 待激活' &&
    s.base.desktop_cordis_idle === '待激活' &&
    s.base.desktop_cordis_count === '%d running' &&
    s.en.desktop_cordis_pending === 'Awaiting approval' &&
    s.en.desktop_cordis_idle === 'Ready' &&
    s.en.desktop_cordis_count === '%d running');

  // ---------- P2-8 Cordis 清单读取失败前缀 ----------
  expect('P2-8-cordis-read-failed',
    has(s.cordisControl, "Text($r('app.string.desktop_cordis_read_failed', this.problem))") &&
    !has(s.cordisControl, "Text(this.problem).fontSize(Fs.CAPTION)") &&
    s.r12Base.desktop_cordis_read_failed === '读取插件清单失败：%s' &&
    s.r12En.desktop_cordis_read_failed === 'Reading the plugin inventory failed: %s');

  // ---------- P3-9 Cordis 用途占位 ----------
  expect('P3-9-cordis-purpose',
    has(s.cordisCard, "if (isDefine && !this.card?.error) {") &&
    has(s.cordisCard, "Text(this.card?.purpose || $r('app.string.desktop_cordis_purpose_missing'))") &&
    s.r12Base.desktop_cordis_purpose_missing === '（未填写用途）' &&
    s.r12En.desktop_cordis_purpose_missing === '(no purpose given)');

  // ---------- P3-10 组件配置入口读屏名 ----------
  expect('P3-10-configure-aria',
    has(s.bundleComponents, ".accessibilityText($r('app.string.desktop_plugin_component_configure_row', this.row.component.title))") &&
    !has(s.bundleComponents, ".height(20).padding(0).borderRadius(Radius.XS).enabled(!this.busy)\n              .accessibilityText(this.row.component.title)") &&
    s.r12Base.desktop_plugin_component_configure_row === '配置 %1$s' &&
    s.r12En.desktop_plugin_component_configure_row === 'Configure %1$s');

  // ---------- P2-11 只读句下移各卡 + 移除刷新配置按钮 ----------
  expect('P2-11-settings-readonly',
    has(s.settings, 'private ReadOnlyNotice(key: string) {') &&
    has(s.settings, "this.ReadOnlyNotice('web')") &&
    has(s.settings, "this.ReadOnlyNotice('subagent')") &&
    has(s.settings, "this.ReadOnlyNotice('worktree')") &&
    has(s.settings, "this.ReadOnlyNotice('agent-loop')") &&
    has(s.settings, 'this.ReadOnlyNotice(namespace)') &&
    has(s.settings, 'if (!this.configuration.writable) {') &&
    !has(s.settings, "Button($r('app.string.desktop_plugin_settings_refresh')") &&
    !has(s.settings, 'desktop_plugin_settings_refresh') &&
    !has(s.settings, "Text(this.problem || $r('app.string.desktop_plugin_settings_read_only'))") &&
    has(s.settings, "key('pluginSettingsStatus')") &&
    s.base.desktop_plugin_settings_read_only === '本部署的设置为只读。' &&
    s.en.desktop_plugin_settings_read_only === 'Settings are read-only in this deployment.');

  // ---------- 新资源键完备性 ----------
  const r12Keys = Object.keys(s.r12Base).sort();
  expect('RES-r12-parity',
    JSON.stringify(r12Keys) === JSON.stringify(Object.keys(s.r12En).sort()) &&
    ['desktop_plugin_component_toggle', 'desktop_plugin_component_configure_row',
      'desktop_cordis_read_failed', 'desktop_cordis_purpose_missing'].every((k) => r12Keys.includes(k)));
  expect('RES-r12-placeholders',
    r12Keys.every((k) => placeholders(s.r12Base[k]) === placeholders(s.r12En[k])));
  expect('RES-r12-en-no-cjk',
    r12Keys.every((k) => typeof s.r12En[k] === 'string' && s.r12En[k].length > 0 && !CJK.test(s.r12En[k])) &&
    !CJK.test('Enable component %1$s') && CJK.test('启用组件'));

  return failed;
}

function selfTest() {
  const problems = [];
  const base = loadSources();
  const baseline = verifyAll(base);
  if (baseline.length) problems.push('真实工作树不通过：' + baseline.join(','));

  const clone = () => {
    const copy = { ...base };
    for (const key of ['base', 'en', 'r12Base', 'r12En']) copy[key] = { ...base[key] };
    return copy;
  };
  const mutations = [
    ['P1-1-runtime-rows-copy', (s) => { s.base.desktop_plugin_runtime_active = 'Running'; }],
    ['P1-1-runtime-rows-copy', (s) => { s.base.desktop_plugin_component_disabled = '未启用'; }],
    ['P1-2-maintenance-code-reason', (s) => { s.maintenanceDialog = s.maintenanceDialog.replace(
      "if (this.model.problemHasError && code !== '' && code !== 'operation-error') {", "if (false) {"); }],
    ['P1-2-maintenance-code-reason', (s) => { s.maintenance = s.maintenance.replace('problemPlatforms: string[] = [];', ''); }],
    ['P1-3-settings-draft-lifecycle', (s) => { s.settings = s.settings.replace(
      'this.edits = [];', 'this.edits = this.edits;'); }],
    ['P1-3-settings-draft-lifecycle', (s) => { s.settings += "\n// pluginSettingsDiscard-subagent"; }],
    ['P1-3-settings-draft-lifecycle', (s) => { s.pane = s.pane.replace("tabActive: this.tab === 'settings'", ''); }],
    ['P2-4-state-dot', (s) => { s.bundleComponents = s.bundleComponents.replace(
      "case 'active': return 'done';", "case 'active': return 'idle';"); }],
    ['P2-4-state-dot', (s) => { s.bundleComponents = s.bundleComponents.replace('this.StateDot()', "Text('x')"); }],
    ['P2-5-entry-switch', (s) => { s.entrySwitch = s.entrySwitch.replace('.enabled(this.togglable && this.lockedReason === \'\')', '.enabled(this.togglable)'); }],
    ['P2-5-entry-switch', (s) => { s.entrySwitch = s.entrySwitch.replace(
      ".opacity(this.busy || this.inFlight || !this.togglable || this.lockedReason !== '' ? 0.5 : 1)", '.opacity(1)'); }],
    ['P2-5-entry-switch', (s) => { s.entrySwitch = s.entrySwitch.replace(
      ".opacity(this.busy || this.inFlight || !this.togglable || this.lockedReason !== '' ? 0.5 : 1)", '.opacity(this.busy || this.inFlight ? 0.5 : 1)'); }],
    ['P2-5-entry-switch', (s) => { s.entrySwitch = s.entrySwitch.replace(
      ".opacity(this.busy || this.inFlight || !this.togglable || this.lockedReason !== '' ? 0.5 : 1)", '.opacity(this.busy || this.inFlight || !this.togglable ? 0.5 : 1)'); }],
    ['P2-5-entry-switch', (s) => { s.entrySwitch = s.entrySwitch.replace(
      ".opacity(this.busy || this.inFlight || !this.togglable || this.lockedReason !== '' ? 0.5 : 1)", ".opacity(this.busy || this.inFlight || this.lockedReason !== '' ? 0.5 : 1)"); }],
    ['P2-5-entry-switch', (s) => { s.entrySwitch = s.entrySwitch.replace(
      ".opacity(this.busy || this.inFlight || !this.togglable || this.lockedReason !== '' ? 0.5 : 1)", ".opacity(this.busy || this.inFlight || !this.togglable || this.lockedReason !== '' ? 1 : 0.5)"); }],
    ['P2-5-entry-switch', (s) => { s.bundleComponents = s.bundleComponents.replace('showToggle: boolean;', ''); }],
    ['P2-5-entry-switch', (s) => { s.bundleComponents = s.bundleComponents.replace(
      'entryId: this.row.component.entryId,', ''); }],
    ['P2-5-entry-switch', (s) => { s.bundleComponents = s.bundleComponents.replace(
      'hostEnabled: this.row.enabled,', 'hostEnabled: false,'); }],
    ['P2-5-entry-switch', (s) => { s.bundleComponents = s.bundleComponents.replaceAll(
      'busy: this.busy,', 'busy: false,'); }],
    ['P2-5-entry-switch', (s) => { s.pane = s.pane.replace(
      'showToggle: bundle.enabled,', "showToggle: bundle.enabled && component.entryId !== '' && live !== undefined,"); }],
    ['P2-5-entry-switch', (s) => { s.pane = s.pane.replace(
      "const readOnly = live !== undefined && (live.readOnly || live.readOnlyReason !== '');",
      "const readOnly = live !== undefined && live.readOnlyReason !== '';"); }],
    ['P2-5-entry-switch', (s) => { s.pane = s.pane.replace(
      'lockedReason: readOnly && live !== undefined ?', "lockedReason: live !== undefined && live.readOnlyReason !== '' ?"); }],
    ['P2-5-entry-switch', (s) => { s.pane = s.pane.replace(
      "this.marketText(this.bundleReadOnlyLabel(live.readOnlyReason)) : ''", "''"); }],
    ['P2-5-entry-switch', (s) => { s.entrySwitch = s.entrySwitch.replace(
      "desktop_plugin_component_toggle", "desktop_plugin_list_toggle"); }],
    ['P2-6-missing-files-copy', (s) => { s.base.desktop_plugin_list_missing_files = '文件缺失'; }],
    ['P2-7-cordis-copy', (s) => { s.base.desktop_cordis_count = '%d 个运行中'; }],
    ['P2-8-cordis-read-failed', (s) => { s.cordisControl = s.cordisControl.replace(
      "Text($r('app.string.desktop_cordis_read_failed', this.problem))", 'Text(this.problem)'); }],
    ['P3-9-cordis-purpose', (s) => { s.cordisCard = s.cordisCard.replace(
      "if (isDefine && !this.card?.error) {", "if (isDefine && !this.card?.error && this.card?.purpose) {"); }],
    ['P3-10-configure-aria', (s) => { s.bundleComponents = s.bundleComponents.replace(
      "desktop_plugin_component_configure_row", "desktop_plugin_component_configure"); }],
    ['P2-11-settings-readonly', (s) => { s.settings = s.settings.replace(
      "this.ReadOnlyNotice('web')", ''); }],
    ['P2-11-settings-readonly', (s) => { s.settings += "\n// desktop_plugin_settings_refresh"; }],
    ['RES-r12-parity', (s) => { delete s.r12En.desktop_cordis_purpose_missing; }],
    ['RES-r12-placeholders', (s) => { s.r12En.desktop_plugin_component_toggle = 'Enable component'; }],
    ['RES-r12-en-no-cjk', (s) => { s.r12En.desktop_cordis_purpose_missing = '（未填写用途）'; }]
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

function main() {
  if (process.argv.includes('--self-test')) {
    const problems = selfTest();
    if (problems.length) {
      console.error('❌ 插件 follow-up 7 门禁自检失败：\n' + problems.map((p) => '  - ' + p).join('\n'));
      process.exit(1);
    }
    console.log('✅ 插件 follow-up 7 门禁自检通过：全部断言反例均可判红，真实工作树通过。');
    return;
  }
  const failures = verifyAll(loadSources());
  if (failures.length) {
    console.error(`❌ 插件 follow-up 7 门禁失败（${failures.length} 项）：\n` + failures.map((f) => '  ✗ ' + f).join('\n'));
    process.exit(1);
  }
  console.log('✅ 插件 follow-up 7 门禁通过：R12-3 文案 / 错误码 / 草稿生命周期 / 状态圆点 / 开关 / Cordis。');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();