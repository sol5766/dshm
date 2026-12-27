#!/usr/bin/env node
// 第 14 轮插件全面收口（R13 plugin / visual / a11y / dark / localization 适用项）门禁。
// 用法：node tools/check-plugin-followup-r14.mjs [--self-test]
// 只读；不运行构建/设备。自检注入反例确认每条断言可判红。
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
const CJK = /[\u3400-\u9fff]/;
const R14_FILE = 'desktop_plugin_followup_r14.json';

function stringMap(lang, file) {
  const j = JSON.parse(read(`entry/src/main/resources/${lang}/element/${file}`));
  const map = {};
  for (const row of j.string) map[row.name] = row.value;
  return map;
}

function allPluginStrings(lang) {
  const dir = `entry/src/main/resources/${lang}/element`;
  const map = {};
  for (const file of ['string.json', ...readdirSync(join(ROOT, dir)).filter((n) => /^desktop_(plugin|market|web)_.*\.json$/.test(n))]) {
    let j;
    try { j = JSON.parse(read(`${dir}/${file}`)); } catch (error) { continue; }
    if (!j || !Array.isArray(j.string)) continue;
    for (const row of j.string) map[row.name] = row.value;
  }
  return map;
}

function placeholders(text) {
  return [...String(text).matchAll(/%(\d+\$)?s|%d/g)].map((m) => m[0]).sort().join(',');
}

export function loadSources() {
  const src = (name) => read(`entry/src/main/ets/desktop/${name}.ets`);
  return {
    entrySwitch: src('DesktopPluginEntrySwitch'),
    bundleComponents: src('DesktopPluginBundleComponents'),
    pane: src('DesktopPluginsPane'),
    settings: src('DesktopPluginSettings'),
    maintenance: src('DesktopPluginMaintenance'),
    maintenanceDialog: src('DesktopPluginMaintenanceDialog'),
    installDialog: src('DesktopPluginInstallDialog'),
    marketConfirm: src('DesktopMarketInstallConfirm'),
    marketDetail: src('DesktopPluginMarketDetail'),
    cordisControl: src('DesktopCordisControl'),
    cordisCard: src('DesktopCordisCardView'),
    surfaceTokens: src('DesktopSurfaceTokens'),
    base: allPluginStrings('base'),
    en: allPluginStrings('en_US'),
    r14Base: stringMap('base', R14_FILE),
    r14En: stringMap('en_US', R14_FILE)
  };
}

/** 返回失败断言 id 列表（空 = 通过）。sources 可被自检篡改。 */
export function verifyAll(s) {
  const failed = [];
  const expect = (id, cond) => { if (!cond) failed.push(id); };
  const has = (text, needle) => text.includes(needle);
  const count = (text, needle) => text.split(needle).length - 1;

  // ---------- R13-PL-01 组件行开关始终显示 / 禁用 / 锁定原因 ----------
  expect('PL01-entry-switch',
    has(s.bundleComponents, 'showToggle: boolean;') &&
    has(s.bundleComponents, 'if (this.row.showToggle) {') &&
    has(s.bundleComponents, 'private toggleAllowed(): boolean {') &&
    has(s.bundleComponents, "return this.row.toggle && this.row.component.entryId !== '' && this.row.lockedReason === '';") &&
    has(s.bundleComponents, 'private toggleControlId(): string {') &&
    has(s.bundleComponents, "if (this.toggleAllowed()) { return 'desktopPluginEntryToggle-' + this.row.component.entryId; }") &&
    has(s.bundleComponents, "return 'desktopPluginEntryToggleDisabled-' + this.row.component.rowId;") &&
    has(s.bundleComponents, 'entryId: this.row.component.entryId,') &&
    has(s.bundleComponents, 'title: this.row.component.title,') &&
    has(s.bundleComponents, 'controlId: this.toggleControlId(),') &&
    has(s.bundleComponents, 'hostEnabled: this.row.enabled,') &&
    has(s.bundleComponents, 'togglable: this.toggleAllowed(),') &&
    has(s.bundleComponents, 'busy: this.busy,\n            lockedReason: this.row.lockedReason,') &&
    has(s.bundleComponents, 'lockedReason: this.row.lockedReason,') &&
    has(s.bundleComponents, 'this.toggleAllowed() ? this.onToggle(id, enabled) : Promise.resolve(undefined)') &&
    has(s.pane, 'const ambiguous = entryId.length > 0 &&') &&
    has(s.pane, '((entryCounts.get(entryId) ?? 0) > 1 || (liveCounts.get(entryId) ?? 0) > 1);') &&
    has(s.pane, "const readOnly = live !== undefined && (live.readOnly || live.readOnlyReason !== '');") &&
    has(s.pane, 'showToggle: bundle.enabled,') &&
    has(s.pane, 'toggle: bundle.enabled && !ambiguous && !readOnly && entryId.length > 0 &&') &&
    has(s.pane, 'live !== undefined && live.toggle === true,') &&
    has(s.pane, 'lockedReason: readOnly && live !== undefined ?') &&
    has(s.pane, "this.marketText(this.bundleReadOnlyLabel(live.readOnlyReason)) : '' };") &&
    has(s.entrySwitch, "if (this.inFlight || this.busy || this.lockedReason !== '' || !this.togglable || enabled === this.hostEnabled) {") &&
    has(s.entrySwitch, ".enabled(this.togglable && this.lockedReason === '')") &&
    has(s.entrySwitch, ".opacity(this.busy || this.inFlight || !this.togglable || this.lockedReason !== '' ? 0.5 : 1)") &&
    !has(s.entrySwitch, '.opacity(this.busy || this.inFlight ? 0.5 : 1)') &&
    !has(s.entrySwitch, '.opacity(this.busy || this.inFlight ? 0.6 : 1)') &&
    has(s.entrySwitch, '.width(36).height(20)') &&
    has(s.entrySwitch, '.switchStyle(desktopGeneralSwitchStyle(this.checked))') &&
    has(s.entrySwitch, '.focusBox(desktopGeneralSwitchFocusBox()).focusOnTouch(false)') &&
    !has(s.entrySwitch, '.focusBox(desktopFocusBox())') &&
    !has(s.entrySwitch, '.enabled(this.togglable && !this.busy)'));

  // ---------- R13-PL-02 维护 operation-error 回退 ----------
  expect('PL02-operation-error',
    has(s.maintenance, 'problemDiagnostic: string = \'\';') &&
    has(s.maintenance, 'this.problemDiagnostic = diagnostic;') &&
    has(s.maintenanceDialog, 'private fillResource(res: Resource, value: string): string {') &&
    has(s.maintenanceDialog, 'this.fillResource($r(\'app.string.desktop_plugin_reason_unsupported_platform_list\'), joined)') &&
    has(s.maintenanceDialog, 'return this.model.problemDiagnostic || this.localizedResource($r(\'app.string.desktop_plugin_reason_operation_error\'));') &&
    has(s.maintenanceDialog, "if (this.model.problemHasError && (code === '' || code === 'operation-error')) {") &&
    has(s.maintenanceDialog, "return this.model.problemDiagnostic || $r('app.string.desktop_plugin_reason_operation_error');") &&
    has(s.pane, 'private managementReason(code: string, diagnostic: string, platforms: string[]): ResourceStr {') &&
    has(s.pane, 'this.managementReason(code, this.maintenance.problemDiagnostic, this.maintenance.problemPlatforms)'));

  // ---------- R13-PL-03 restartReason 丢失 ----------
  expect('PL03-restart-reason',
    has(s.pane, "const restartReason = getString(value, 'restartReason') ?? '';") &&
    has(s.pane, 'this.status = this.restartStatusText(restartReason);') &&
    has(s.pane, 'private restartReasonLabel(reason: string): Resource | undefined {') &&
    has(s.pane, "case 'no-hmr': return $r('app.string.desktop_plugin_maintenance_restart_reason_no_hmr');") &&
    has(s.pane, "case 'module-comparison': return $r('app.string.desktop_plugin_maintenance_restart_reason_module_comparison');") &&
    has(s.pane, "resources.getStringSync($r('app.string.desktop_plugin_maintenance_restart_notice').id)") &&
    has(s.pane, 'this.restartStatusText(this.maintenance.restartReason)') &&
    has(s.base.desktop_plugin_maintenance_restart_notice, '%1$s') &&
    has(s.pane, "const reasonText = label !== undefined ? resources.getStringSync(label.id) : '';") &&
    !has(s.pane, "$r('app.string.desktop_plugin_maintenance_restart')"));

  // ---------- R13-PL-04 Cordis 运行中版本注记 ----------
  expect('PL04-cordis-running-version',
    has(s.cordisControl, "$r('app.string.desktop_cordis_running_version',") &&
    s.r14Base.desktop_cordis_running_version === '运行中: %1$s · %2$s' &&
    s.r14En.desktop_cordis_running_version === 'Running: %1$s · %2$s');

  // ---------- R13-PL-05 Shell 数值校验 / agent-loop 文案 ----------
  expect('PL05-settings-number-validation',
    has(s.settings, 'const value = text === \'\' ? undefined : Number(text);') &&
    has(s.settings, 'return text !== \'\' && !Number.isFinite(value) ? undefined :') &&
    has(s.settings, 'return $r(\'app.string.desktop_plugin_settings_invalid_agent_loop\');') &&
    has(s.settings, 'InputType.NUMBER_DECIMAL : (number ? InputType.Number : InputType.Normal))') &&
    has(s.settings, 'private canSaveScope(namespaces: string[]): boolean {') &&
    has(s.settings, 'private canSaveSubagent(): boolean {') &&
    has(s.settings, 'private canSaveWorktree(): boolean {') &&
    has(s.settings, '.enabled(this.canSaveScope(namespaces)).opacity(this.canSaveScope(namespaces) ? 1 : 0.4)') &&
    has(s.settings, '.enabled(this.canSaveSubagent()).opacity(this.canSaveSubagent() ? 1 : 0.4)') &&
    has(s.settings, '.enabled(this.canSaveWorktree()).opacity(this.canSaveWorktree() ? 1 : 0.4)'));

  // ---------- R13-PL-07 incompatible 原因粘连 ----------
  expect('PL07-sentence-join',
    has(s.pane, 'private joinSentences(left: string, right: string): string {') &&
    has(s.pane, "return left + (left.endsWith('.') ? ' ' : '') + right;") &&
    has(s.pane, 'return this.joinSentences(this.marketText($r(\'app.string.desktop_plugin_reason_incompatible_unnamed\')),') &&
    has(s.pane, 'private fillMarketTemplate(value: Resource, arg: string): string {') &&
    has(s.pane, "this.fillMarketTemplate($r('app.string.desktop_plugin_reason_unsupported_platform_list'), joined)"));

  // ---------- R13-PL-08 Worktree 文案 / 不可用占位 ----------
  expect('PL08-worktree-copy',
    has(s.settings, "Text($r('app.string.desktop_worktree_retain_title_r14')).fontSize(Fs.SECONDARY).lineHeight(22).layoutWeight(1)") &&
    has(s.settings, "Text($r('app.string.desktop_worktree_retain_description_r14')).fontSize(Fs.COMPACT).lineHeight(18) // token-exempt: WebUI forge settings description 12/18") &&
    has(s.settings, ".accessibilityText($r('app.string.desktop_worktree_retain_title_r14'))") &&
    has(s.settings, "Text(key === 'worktree' ? $r('app.string.desktop_worktree_read_only_r14') :") &&
    has(s.settings, 'private WorktreeUnavailableCard() {') &&
    has(s.settings, "Text($r('app.string.desktop_worktree_unavailable_r14'))") &&
    has(s.settings, 'else if (this.scope === WORKTREE_SETTINGS) { this.WorktreeUnavailableCard() }'));

  // ---------- R13 V-04 设置保存按钮（md 主按钮） ----------
  expect('V04-save-buttons',
    count(s.settings, '.height(32).padding({ left: 14, right: 14, top: 5, bottom: 5 }).borderRadius(Radius.M)') >= 3 &&
    count(s.settings, '.fontSize(Fs.COMPACT).fontColor($r(\'app.color.desktop_surface_layer3\'))') >= 3 &&
    count(s.settings, '.backgroundColor($r(\'app.color.desktop_surface_label_primary\'))') >= 3 &&
    count(s.settings, '.focusBox(desktopFocusBox()).focusOnTouch(false)') >= 3 &&
    has(s.settings, '.hoverEffect(HoverEffect.None)'));

  // ---------- R13 V-06 MarketInstallConfirm 按钮 ----------
  expect('V06-install-confirm-buttons',
    has(s.marketConfirm, '@State private hoverFooter: string = \'\';') &&
    has(s.marketConfirm, ".backgroundColor(this.hoverFooter === 'cancel' ? $r('app.color.desktop_surface_hover') : Color.Transparent)") &&
    has(s.marketConfirm, '.border({ width: 0.5, radius: Radius.M, color: $r(\'app.color.desktop_hairline_l3\') })') &&
    has(s.marketConfirm, ".backgroundColor(this.hoverFooter === 'confirm' ? $r('app.color.desktop_approval_primary_hover') :") &&
    has(s.marketConfirm, '.key(\'desktopMarketInstallConfirmCancel\').onClick(this.onCancel)') &&
    has(s.marketConfirm, '.key(\'desktopMarketInstallConfirmApply\').defaultFocus(true).onClick(this.onConfirm)'));

  // ---------- R13 a11y #7 安装向导根 DIALOG 角色与动态标题 ----------
  expect('A11Y-dialog-role-title',
    has(s.installDialog, ".accessibilityRole(AccessibilityRoleType.ALERT_DIALOG).accessibilityText(this.dialogTitle())") &&
    has(s.installDialog, 'private dialogTitle(): Resource {') &&
    has(s.installDialog, "if (this.wizardPhase()) { return this.phaseTitle(); }") &&
    has(s.installDialog, "$r('app.string.desktop_plugin_install_github_timeout_title')") &&
    has(s.installDialog, "$r('app.string.desktop_plugin_install_refused_title')") &&
    has(s.installDialog, "$r('app.string.desktop_plugin_install_confirm_title')") &&
    has(s.installDialog, 'private dialogEscape(event: KeyEvent): boolean {') &&
    has(s.installDialog, '.defaultFocus(true)'));

  // ---------- R13 a11y #8 安装弹窗错误播报 + 输入框描述 ----------
  expect('A11Y-alert-announce',
    count(s.installDialog, '.accessibilityRole(AccessibilityRoleType.ALERT)') === 0 &&
    has(s.installDialog, ".accessibilityDescription(this.inputProblemDescription())") &&
    has(s.installDialog, 'return this.installer.hasProblem() ? this.safeText(this.inputProblemText()) : \'\';') &&
    has(s.installDialog, "this.announceOnAppear(this.inputProblemText());") &&
    has(s.installDialog, "this.announce($r('app.string.desktop_plugin_registry_invalid'));") &&
    has(s.installDialog, 'this.announce(this.bundleMessage());') &&
    has(s.installDialog, "this.announce($r('app.string.desktop_plugin_install_catalog_stale'));") &&
    has(s.installDialog, 'this.announce(this.problemText());') &&
    has(s.installDialog, 'this.announce(this.failureRawDiagnostic());') &&
    has(s.installDialog, "new accessibility.EventInfo('announceForAccessibilityNotInterrupt',") &&
    has(s.installDialog, 'event.textAnnouncedForAccessibility = text;') &&
    has(s.installDialog, 'private fillTemplate(res: Resource, value: string): string {') &&
    has(s.installDialog, "return this.fillTemplate($r('app.string.desktop_plugin_install_problem_not_bundle'), raw);"));

  // ---------- R13 a11y #5/#10 隐藏设置页不可聚焦 + 动态错误播报 ----------
  expect('A11Y-hidden-settings-tab',
    has(s.pane, 'Column() {\n                  DesktopPluginSettings({ host: this.host, localePreference: this.localePreference,') &&
    has(s.pane, ".visibility(this.tab === 'settings' ? Visibility.Visible : Visibility.None)") &&
    has(s.pane, ".enabled(this.tab === 'settings')") &&
    has(s.pane, ".accessibilityLevel(this.tab === 'settings' ? 'auto' : 'no-hide-descendants')") &&
    has(s.pane, '.enabled(this.componentDetail)') &&
    has(s.pane, ".accessibilityLevel(this.componentDetail ? 'auto' : 'no-hide-descendants')"));
  expect('A11Y-plugin-announcements',
    has(s.pane, "new accessibility.EventInfo('announceForAccessibilityNotInterrupt',") &&
    has(s.pane, 'private sourceFailureChanged(): void {') &&
    has(s.pane, 'private marketListErrorChanged(): void {') &&
    has(s.pane, 'private catalogErrorChanged(): void {') &&
    has(s.settings, "new accessibility.EventInfo('announceForAccessibilityNotInterrupt',") &&
    has(s.settings, "@State @Watch('webFailureChanged') private webFailure: boolean = false;") &&
    has(s.settings, "@State @Watch('providerFailureChanged') private providerFailure: boolean = false;") &&
    has(s.settings, 'private problemChanged(): void {') &&
    has(s.cordisControl, "new accessibility.EventInfo('announceForAccessibilityNotInterrupt',") &&
    has(s.cordisControl, "@State @Watch('rowsChanged') private rows: DesktopCordisRow[] = [];") &&
    has(s.cordisControl, "@State @Watch('problemChanged') private problem: string = '';") &&
    has(s.cordisControl, "@State @Watch('errorsChanged') private errors: Map<string, ResourceStr> = new Map();") &&
    has(s.cordisCard, "@State @Watch('runProblemChanged') private runProblem: string = '';") &&
    has(s.cordisCard, "new accessibility.EventInfo('announceForAccessibilityNotInterrupt',"));

  // ---------- R13 a11y #13/#16 Cordis TAB_BAR 分组与开关禁用掉焦 ----------
  expect('A11Y-cordis-tabs-roving',
    count(s.cordisCard, '.accessibilityRole(AccessibilityRoleType.TAB_BAR)') === 1 &&
    has(s.cordisCard, "Row({ space: 3 }) {\n      Button('Client', { buttonStyle: ButtonStyleMode.TEXTUAL }).height(28).fontSize(Fs.CAPTION)") &&
    has(s.cordisCard, "code === KeyCode.KEYCODE_DPAD_RIGHT || code === KeyCode.KEYCODE_DPAD_DOWN") &&
    has(s.cordisCard, 'KeyCode.KEYCODE_MOVE_HOME') &&
    has(s.cordisCard, 'KeyCode.KEYCODE_MOVE_END') &&
    has(s.entrySwitch, '.enabled(this.togglable && this.lockedReason === \'\')') &&
    !has(s.entrySwitch, '.enabled(this.togglable && !this.busy)'));

  // ---------- R13D-08 插件详情返回钮 ghost ----------
  expect('D08-detail-back-ghost',
    has(s.pane, '.fontColor($r(\'sys.color.font_tertiary\')).backgroundColor(Color.Transparent)'));

  // ---------- R13 regression R-01 InstallDialog lineHeight(18) ----------
  expect('R01-install-lineheight',
    has(s.installDialog, 'Text(this.registryOptionHost(registry)).fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: .registryHint 12/18') &&
    has(s.installDialog, "Text($r('app.string.desktop_plugin_install_github_guide_hint')).fontSize(Fs.CAPTION).lineHeight(18)") &&
    has(s.installDialog, "Text(this.installer.source).key('desktopPluginInstallSource').width('100%').fontSize(Fs.CAPTION)\n          .lineHeight(DESKTOP_TYPE_BADGE_LINE)") &&
    has(s.surfaceTokens, 'export const DESKTOP_TYPE_BADGE_LINE: number = 18;'));

  // ---------- R13 LOC-16 市场详情非中文日期本地化 ----------
  expect('LOC16-market-date',
    has(s.marketDetail, 'const language = this.language();') &&
    has(s.marketDetail, 'const formatter = new Intl.DateTimeFormat(language, long ?') &&
    has(s.marketDetail, "{ year: 'numeric', month: 'long', day: 'numeric' } :") &&
    has(s.marketDetail, "{ year: 'numeric', month: 'short', day: 'numeric' });") &&
    has(s.marketDetail, 'return formatter.format(date);'));

  // ---------- R14 资源键完备性 / 占位符 / 英文无中文 ----------
  const keys = Object.keys(s.r14Base).sort();
  expect('RES-r14-parity',
    JSON.stringify(keys) === JSON.stringify(Object.keys(s.r14En).sort()) &&
    ['desktop_worktree_retain_title_r14', 'desktop_worktree_retain_description_r14', 'desktop_worktree_read_only_r14',
      'desktop_worktree_unavailable_r14', 'desktop_plugin_settings_invalid_agent_loop',
      'desktop_cordis_running_version'].every((k) => keys.includes(k)));
  expect('RES-r14-values',
    s.r14Base.desktop_plugin_settings_invalid_agent_loop === '请输入不小于 1 的整数。' &&
    s.r14En.desktop_plugin_settings_invalid_agent_loop === 'Enter a whole number of 1 or more.' &&
    s.r14Base.desktop_worktree_retain_title_r14 === '归档时不删除工作树' &&
    s.r14En.desktop_worktree_retain_title_r14 === 'Keep worktrees when archiving');
  expect('RES-r14-placeholders',
    keys.every((k) => placeholders(s.r14Base[k]) === placeholders(s.r14En[k])));
  expect('RES-r14-en-no-cjk',
    Object.keys(s.r14En).every((k) => typeof s.r14En[k] === 'string' && s.r14En[k].length > 0 && !CJK.test(s.r14En[k])));

  return failed;
}

function selfTest() {
  const problems = [];
  const base = loadSources();
  const baseline = verifyAll(base);
  if (baseline.length) problems.push('真实工作树不通过：' + baseline.join(','));
  const clone = () => {
    const copy = { ...base };
    for (const key of ['base', 'en', 'r14Base', 'r14En']) copy[key] = { ...base[key] };
    return copy;
  };
  const rep = (s, key, from, to) => { s[key] = s[key].replace(from, to); };
  const mutations = [
    ['PL01-entry-switch', (s) => rep(s, 'entrySwitch', '.enabled(this.togglable && this.lockedReason === \'\')', '.enabled(this.togglable)')],
    ['PL01-entry-switch', (s) => rep(s, 'entrySwitch', ".opacity(this.busy || this.inFlight || !this.togglable || this.lockedReason !== '' ? 0.5 : 1)", '.opacity(1)')],
    ['PL01-entry-switch', (s) => rep(s, 'entrySwitch', ".opacity(this.busy || this.inFlight || !this.togglable || this.lockedReason !== '' ? 0.5 : 1)", '.opacity(this.busy || this.inFlight ? 0.6 : 1)')],
    ['PL01-entry-switch', (s) => rep(s, 'entrySwitch', ".opacity(this.busy || this.inFlight || !this.togglable || this.lockedReason !== '' ? 0.5 : 1)", '.opacity(this.busy || this.inFlight ? 0.5 : 1)')],
    ['PL01-entry-switch', (s) => rep(s, 'entrySwitch', ".opacity(this.busy || this.inFlight || !this.togglable || this.lockedReason !== '' ? 0.5 : 1)", ".opacity(this.busy || this.inFlight || !this.togglable ? 0.5 : 1)")],
    ['PL01-entry-switch', (s) => rep(s, 'entrySwitch', ".opacity(this.busy || this.inFlight || !this.togglable || this.lockedReason !== '' ? 0.5 : 1)", ".opacity(this.busy || this.inFlight || this.lockedReason !== '' ? 0.5 : 1)")],
    ['PL01-entry-switch', (s) => rep(s, 'entrySwitch', ".opacity(this.busy || this.inFlight || !this.togglable || this.lockedReason !== '' ? 0.5 : 1)", ".opacity(this.busy || this.inFlight || !this.togglable || this.lockedReason !== '' ? 1 : 0.5)")],
    ['PL01-entry-switch', (s) => rep(s, 'entrySwitch', '.focusBox(desktopGeneralSwitchFocusBox()).focusOnTouch(false)', '.focusBox(desktopFocusBox()).focusOnTouch(false)')],
    ['PL01-entry-switch', (s) => rep(s, 'entrySwitch', '.focusBox(desktopGeneralSwitchFocusBox()).focusOnTouch(false)', '.focusBox(desktopGeneralSwitchFocusBox())')],
    ['PL01-entry-switch', (s) => rep(s, 'entrySwitch', '.focusBox(desktopGeneralSwitchFocusBox()).focusOnTouch(false)', '.focusOnTouch(false)')],
    ['PL01-entry-switch', (s) => rep(s, 'entrySwitch', '.width(36).height(20)', '.width(40).height(22)')],
    ['PL01-entry-switch', (s) => rep(s, 'entrySwitch', '.switchStyle(desktopGeneralSwitchStyle(this.checked))', '')],
    ['PL01-entry-switch', (s) => rep(s, 'pane', 'showToggle: bundle.enabled,', "showToggle: bundle.enabled && entryId.length > 0 && live !== undefined,")],
    ['PL01-entry-switch', (s) => rep(s, 'pane', '!ambiguous && ', '')],
    ['PL01-entry-switch', (s) => rep(s, 'pane', '!ambiguous && !readOnly && ', '!ambiguous && ')],
    ['PL01-entry-switch', (s) => rep(s, 'pane', 'lockedReason: readOnly && live !== undefined ?', "lockedReason: live !== undefined && live.readOnlyReason !== '' ?")],
    ['PL01-entry-switch', (s) => rep(s, 'pane', "this.marketText(this.bundleReadOnlyLabel(live.readOnlyReason)) : '' };", "'' : '' };")],
    ['PL01-entry-switch', (s) => rep(s, 'bundleComponents', "return this.row.toggle && this.row.component.entryId !== '' && this.row.lockedReason === '';", 'return this.row.toggle;')],
    ['PL01-entry-switch', (s) => rep(s, 'bundleComponents', 'controlId: this.toggleControlId(),', "controlId: 'desktopPluginEntryToggle-' + this.row.component.entryId,")],
    ['PL01-entry-switch', (s) => rep(s, 'bundleComponents', "return 'desktopPluginEntryToggleDisabled-' + this.row.component.rowId;", "return 'desktopPluginEntryToggle-' + this.row.component.entryId;")],
    ['PL01-entry-switch', (s) => rep(s, 'bundleComponents', 'togglable: this.toggleAllowed(),', 'togglable: this.row.toggle,')],
    ['PL01-entry-switch', (s) => rep(s, 'bundleComponents', 'this.toggleAllowed() ? this.onToggle(id, enabled) : Promise.resolve(undefined)', 'this.onToggle(id, enabled)')],
    ['PL01-entry-switch', (s) => rep(s, 'bundleComponents', 'busy: this.busy,', 'busy: false,')],
    ['PL01-entry-switch', (s) => rep(s, 'bundleComponents', 'hostEnabled: this.row.enabled,', 'hostEnabled: false,')],
    ['PL02-operation-error', (s) => rep(s, 'maintenance', 'this.problemDiagnostic = diagnostic;', '')],
    ['PL02-operation-error', (s) => rep(s, 'maintenanceDialog', "return this.model.problemDiagnostic || $r('app.string.desktop_plugin_reason_operation_error');", "return $r('app.string.desktop_plugin_reason_operation_error');")],
    ['PL03-restart-reason', (s) => rep(s, 'pane', "const restartReason = getString(value, 'restartReason') ?? '';", "const restartReason = '';")],
    ['PL04-cordis-running-version', (s) => { s.r14En.desktop_cordis_running_version = 'Running: %1$s'; }],
    ['PL05-settings-number-validation', (s) => rep(s, 'settings', 'return text !== \'\' && !Number.isFinite(value) ? undefined :', 'return text !== \'\' && isNaN(value) ? undefined :')],
    ['PL07-sentence-join', (s) => rep(s, 'pane', "return left + (left.endsWith('.') ? ' ' : '') + right;", 'return left + right;')],
    ['PL08-worktree-copy', (s) => rep(s, 'settings', "Text($r('app.string.desktop_worktree_unavailable_r14'))", "Text('')")],
    ['V04-save-buttons', (s) => rep(s, 'settings', '.height(32).padding({ left: 14, right: 14, top: 5, bottom: 5 }).borderRadius(Radius.M)', '.height(30).borderRadius(Radius.M)')],
    ['V06-install-confirm-buttons', (s) => rep(s, 'marketConfirm', "this.hoverFooter === 'confirm' ? $r('app.color.desktop_approval_primary_hover') :", "false ? $r('app.color.desktop_approval_primary_hover') :")],
    ['V06-install-confirm-buttons', (s) => rep(s, 'marketConfirm', '.border({ width: 0.5, radius: Radius.M, color:', '.border({ width: 0.5, color:')],
    ['A11Y-dialog-role-title', (s) => rep(s, 'installDialog', '.accessibilityRole(AccessibilityRoleType.ALERT_DIALOG).accessibilityText(this.dialogTitle())', '')],
    ['A11Y-alert-announce', (s) => rep(s, 'installDialog', ".accessibilityDescription(this.inputProblemDescription())", '')],
    ['A11Y-hidden-settings-tab', (s) => rep(s, 'pane', ".enabled(this.tab === 'settings')", '')],
    ['A11Y-plugin-announcements', (s) => rep(s, 'cordisCard', "@State @Watch('runProblemChanged') private runProblem: string = '';", "@State private runProblem: string = '';")],
    ['A11Y-cordis-tabs-roving', (s) => { s.cordisCard += '\n.accessibilityRole(AccessibilityRoleType.TAB_BAR)'; }],
    ['D08-detail-back-ghost', (s) => { s.pane = s.pane.replaceAll(".fontColor($r('sys.color.font_tertiary')).backgroundColor(Color.Transparent)", ''); }],
    ['R01-install-lineheight', (s) => rep(s, 'installDialog', '.lineHeight(DESKTOP_TYPE_BADGE_LINE).textAlign(TextAlign.Center)', '.lineHeight(DESKTOP_TYPE_SMALL_LINE).textAlign(TextAlign.Center)')],
    ['R01-install-lineheight', (s) => rep(s, 'surfaceTokens', 'export const DESKTOP_TYPE_BADGE_LINE: number = 18;', 'export const DESKTOP_TYPE_BADGE_LINE: number = 20;')],
    ['LOC16-market-date', (s) => rep(s, 'marketDetail', 'const formatter = new Intl.DateTimeFormat(language, long ?', 'const formatter = undefined ?')],
    ['RES-r14-parity', (s) => { delete s.r14En.desktop_cordis_running_version; }],
    ['RES-r14-values', (s) => { s.r14Base.desktop_worktree_retain_title_r14 = '归档时删除工作树'; }],
    ['RES-r14-placeholders', (s) => { s.r14En.desktop_cordis_running_version = 'Running: %1$s'; }],
    ['RES-r14-en-no-cjk', (s) => { s.r14En.desktop_worktree_unavailable_r14 = '工作树设置不可用。'; }]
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
      console.error('❌ 插件 follow-up R14 门禁自检失败：\n' + problems.map((p) => '  - ' + p).join('\n'));
      process.exit(1);
    }
    console.log('✅ 插件 follow-up R14 门禁自检通过：全部断言反例均可判红，真实工作树通过。');
    return;
  }
  const failures = verifyAll(loadSources());
  if (failures.length) {
    console.error(`❌ 插件 follow-up R14 门禁失败（${failures.length} 项）：\n` + failures.map((f) => '  ✗ ' + f).join('\n'));
    process.exit(1);
  }
  console.log('✅ 插件 follow-up R14 门禁通过：R13 插件/视觉/a11y/深色/本地化收口。');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();