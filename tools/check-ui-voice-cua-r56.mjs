#!/usr/bin/env node
/**
 * R56-2 门禁（R2-06 / R2-09 / R2-10 / R2-11 / R2-12）：Voice Preparation 卡壳与间距、
 * CUA 字级/notice 间距/outline 钮描边、Voice 选择器列宽（minmax(120,280) + ≤480 单列）对齐 WebUI。
 *
 * 受检源码（仅这 3 个 .ets）：
 *   entry/src/main/ets/desktop/DesktopVoiceSettingsPreparation.ets
 *   entry/src/main/ets/desktop/DesktopVoiceSettings.ets
 *   entry/src/main/ets/desktop/DesktopCuaPermissionSettings.ets
 * 受检资源（只读存在性）：
 *   entry/src/main/resources/{base,dark}/element/color.json（desktop_hairline_l1 / desktop_hairline_l3）
 *   entry/src/main/resources/{base,dark}/element/desktop_surface_tokens.json（desktop_surface_label_secondary）
 *
 * 标签：
 *   [R2-06-PREP]  Voice Preparation `VoiceInput.module.css:12` `.preparation`：Column gap10、卡
 *                 pad14 / r10(token-exempt) / 0.5 border-l1；去 workspace_border + 1px 壳。
 *   [R2-06-REG]   Preparation 内部行/文字/状态/控件/key/焦点/a11y 不回退。
 *   [R2-09-TYPE]  CUA `PermissionPanel.module.css:54-55`：h3 14/20/500（Fs.SECONDARY + lineHeight20 +
 *                 Medium，两处）、h4 13/500 label-secondary（Fs.COMPACT + Medium + desktop_surface_label_secondary）；
 *                 去 Fs.TITLE_S。
 *   [R2-10-NOTICE] CUA Problem/notice Row space 12→8（`.notice` gap8）；padding16 / 分隔线 l4 保留。
 *   [R2-12-OUTLINE] CUA outline 钮描边 workspace_border→desktop_hairline_l3；sm h28/r8（重试/撤销/重试审批）
 *                 与 md h32/r12（已设置/已授权 outline）规格；保留事件/禁用/focus/a11y。
 *   [R2-11-VOICE] Voice Selector 列宽 `VoiceInput.module.css:34` minmax(120,280)（宽）/ :56-57 ≤480
 *                 单列 minmax(0,1fr) gap6（窄）；保留 R51 r6/透明/0.5 l1/pad10 与控件状态。
 *   [R51-VOICE-CARD] Voice 外层卡 pad16/r10/透明/0.5 l1/内部 space12（R51 F17）不回退。
 *   [CUA-CARD]    CUA 两卡 r16/layer2/l4、根 space32、panel space12、行 minHeight80/分隔线（R51 F08/F09）不回退。
 *   [TOKEN]       l1 / l3 / label-secondary 令牌在亮/暗资源中均存在。
 *
 * 用法：
 *   node tools/check-ui-voice-cua-r56.mjs
 *   node tools/check-ui-voice-cua-r56.mjs --self-test
 *
 * 退出码：0 通过；1 基线判定失败；2 前置缺失；3 自检臂失败。
 * 不登记 gates.yml（本轮任务约定）。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  prep: 'entry/src/main/ets/desktop/DesktopVoiceSettingsPreparation.ets',
  voice: 'entry/src/main/ets/desktop/DesktopVoiceSettings.ets',
  cua: 'entry/src/main/ets/desktop/DesktopCuaPermissionSettings.ets',
  baseColor: 'entry/src/main/resources/base/element/color.json',
  darkColor: 'entry/src/main/resources/dark/element/color.json',
  baseSurface: 'entry/src/main/resources/base/element/desktop_surface_tokens.json',
  darkSurface: 'entry/src/main/resources/dark/element/desktop_surface_tokens.json',
};

function load() {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) {
    const abs = join(ROOT, rel);
    if (!existsSync(abs)) throw new Error(`缺少受检文件：${rel}`);
    out[key] = readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
  }
  return out;
}

function sliceBetween(text, start, ends) {
  const at = text.indexOf(start);
  if (at < 0) return '';
  let to = text.length;
  for (const end of ends) {
    const next = text.indexOf(end, at + start.length);
    if (next >= 0 && next < to) to = next;
  }
  return text.slice(at, to);
}

function count(text, needle) {
  let n = 0;
  let at = 0;
  while (true) {
    const i = text.indexOf(needle, at);
    if (i < 0) return n;
    n += 1;
    at = i + needle.length;
  }
}

function replaceOnce(text, needle, replacement, label) {
  const at = text.indexOf(needle);
  if (at < 0) throw new Error(`self-test 锚点未命中（${label}）：${needle.slice(0, 90)}`);
  if (text.indexOf(needle, at + needle.length) >= 0) {
    throw new Error(`self-test 锚点不唯一（${label}）：${needle.slice(0, 90)}`);
  }
  return text.slice(0, at) + replacement + text.slice(at + needle.length);
}

function replaceInRegion(text, start, end, needle, replacement, label) {
  const a = text.indexOf(start);
  const b = a < 0 ? -1 : text.indexOf(end, a + start.length);
  if (a < 0 || b < 0) throw new Error(`self-test 区域未命中（${label}）：${start.slice(0, 80)}`);
  const region = text.slice(a, b);
  const at = region.indexOf(needle);
  if (at < 0) throw new Error(`self-test 锚点未命中（${label}）：${needle.slice(0, 90)}`);
  if (region.indexOf(needle, at + needle.length) >= 0) {
    throw new Error(`self-test 锚点不唯一（${label}）：${needle.slice(0, 90)}`);
  }
  return text.slice(0, a) + region.slice(0, at) + replacement + region.slice(at + needle.length) + text.slice(b);
}

const PREP_BUILD = 'build() {\n    // R56 R2-06';
const CUA_PROBLEM_START = 'private Problem(label: ResourceStr, divider: boolean) {';
const CUA_PROBLEM_END = '\n  @Builder\n  private Configuration(';
const CUA_CONFIG_START = 'private Configuration(defaultPreset: boolean) {';
const CUA_CONFIG_END = '\n  @Builder\n  private MacDescription(';
const CUA_MAC_START = 'private MacPermission(permission: DesktopCuaPrivilege) {';
const CUA_MAC_END = '\n  @Builder\n  private StatusOnly(';
const CUA_APP_START = 'private Application(row: DesktopCuaGrant, allowed: boolean, isLast: boolean) {';
const CUA_APP_END = '\n  private applicationList(';
const CUA_GROUP_START = 'private ApplicationGroup(allowed: boolean, divider: boolean) {';
const CUA_GROUP_END = '\n  @Builder\n  private EmptyState(';
const CUA_AUTH_START = 'private Authorizations() {';
const CUA_AUTH_END = '\n  @Builder\n  private Application(row';
const CUA_APPS_START = 'private Applications() {';
const CUA_APPS_END = '\n  build() {';
const VOICE_BTN_START = 'private SelectorButton(label: Resource';
const VOICE_BTN_END = '\n  @Builder\n  private Selector(label: Resource';
const VOICE_SEL_START = 'private Selector(label: Resource';
const VOICE_SEL_END = '\n  build() {';
const VOICE_BUILD_START = '\n  build() {\n    Column({ space: 12 }) {';

function hasName(text, name) {
  return new RegExp(`"name"\\s*:\\s*"${name}"`).test(text);
}

export function judge(data) {
  const prep = String(data?.prep ?? '');
  const voice = String(data?.voice ?? '');
  const cua = String(data?.cua ?? '');
  const fails = [];
  const need = (tag, ok, msg) => { if (!ok) fails.push(`[${tag}] ${msg}`); };

  // ── R2-06：Voice Preparation 卡壳 / 间距 ────────────────────────────────
  const prepBuild = sliceBetween(prep, PREP_BUILD, []);
  need('R2-06-PREP', prepBuild.length > 0, '找不到 Preparation build()');
  need('R2-06-PREP', prep.includes('Column({ space: 10 }) {') && !prep.includes('Column({ space: 7 }) {'),
    'Preparation Column 必须 space10（VoiceInput.module.css:12 `.preparation` gap10），不得残留 space7');
  need('R2-06-PREP', prepBuild.includes(".padding(14).borderRadius(10) // token-exempt:"),
    'Preparation 卡壳必须 padding14 + r10（token-exempt 注明，`.preparation` padding14/radius10）');
  need('R2-06-PREP', prepBuild.includes(".border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })"),
    'Preparation 卡壳描边必须 0.5 desktop_hairline_l1（`.preparation` 0.5 border-l1）');
  need('R2-06-PREP', !prep.includes('workspace_border') && !prepBuild.includes('.padding(12).borderRadius(Radius.M)'),
    'Preparation 不得残留旧 1px workspace_border / pad12 / Radius.M(12) 卡壳');
  need('R2-06-PREP', !prepBuild.includes('.padding(12).borderRadius(Radius.M)'),
    'Preparation 不得残留旧 pad12 / Radius.M(12) 卡壳');

  // ── R2-06：Preparation 内部行 / 文字 / 状态 / 控件回归 ───────────────────
  need('R2-06-REG', prepBuild.includes("Text(this.provider?.name ?? '').fontSize(Fs.SECONDARY).fontWeight(FontWeight.Medium)") &&
    prepBuild.includes('this.Estimates(this.provider)') && prepBuild.includes('this.SourcePicker()') &&
    prepBuild.includes('this.DownloadDetails()') && prepBuild.includes('if (this.showSteps) { this.Steps() }'),
    'Preparation 内部行/估算/来源/下载明细/步骤区被改动');
  need('R2-06-REG', prep.includes("Row({ space: 8 }) {\n        Text(this.summary())") &&
    prep.includes("Text(stepLabel(step.kind, this.provider?.name ?? '')).fontSize(Fs.COMPACT).layoutWeight(1)") &&
    prep.includes("Text(stepStatus(step.status)).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))") &&
    prep.includes(".fontSize(Fs.COMPACT).fontColor($r('app.color.desktop_state_error_primary'))"),
    'Preparation 汇总行/步骤行/失败文本样式回退');
  need('R2-06-REG', count(prep, 'focusBox(desktopFocusBox()).focusOnTouch(false)') >= 4 &&
    prep.includes("key('desktopVoicePreparationSteps-' + (this.provider?.id ?? ''))") &&
    prep.includes("key('desktopVoicePrepare-' + (this.provider?.id ?? ''))") &&
    prep.includes("key('desktopVoiceCancelPreparation-' + (this.provider?.id ?? ''))") &&
    prep.includes('.accessibilitySelected(this.showSteps)') &&
    prep.includes('announceForAccessibilityNotInterrupt') &&
    prep.includes('.enabled(this.connected && !this.working)'),
    'Preparation 焦点环/关键 key/a11y 播报/禁用态回退');

  // ── R2-09：CUA h3 / h4 字级与字色 ────────────────────────────────────────
  const cuaAuth = sliceBetween(cua, CUA_AUTH_START, [CUA_AUTH_END]);
  const cuaApps = sliceBetween(cua, CUA_APPS_START, [CUA_APPS_END]);
  const cuaGroup = sliceBetween(cua, CUA_GROUP_START, [CUA_GROUP_END]);
  need('R2-09-TYPE', cuaAuth.includes("Text($r('app.string.desktop_cua_perm_title')).fontSize(Fs.SECONDARY).lineHeight(20).fontWeight(FontWeight.Medium)") &&
    cuaApps.includes("Text($r('app.string.desktop_cua_perm_applications_title')).fontSize(Fs.SECONDARY).lineHeight(20).fontWeight(FontWeight.Medium)"),
    'CUA 两处 panel h3 必须 14/20/500（Fs.SECONDARY + lineHeight20 + Medium，PermissionPanel.module.css:54）');
  need('R2-09-TYPE', !cua.includes('Fs.TITLE_S'),
    'CUA 不得残留旧 h3 Fs.TITLE_S(16)');
  need('R2-09-TYPE', cuaGroup.includes("Text(allowed ? $r('app.string.desktop_cua_perm_allowed_apps') : $r('app.string.desktop_cua_perm_blocked_apps'))\n        .fontSize(Fs.COMPACT).fontWeight(FontWeight.Medium).fontColor($r('app.color.desktop_surface_label_secondary'))"),
    'CUA group h4 必须 13/500 label-secondary（Fs.COMPACT + Medium + desktop_surface_label_secondary，PermissionPanel.module.css:55）');
  need('R2-09-TYPE', !cuaGroup.includes('.fontSize(Fs.SECONDARY)'),
    'CUA h4 不得残留旧 Fs.SECONDARY(14)');

  // ── R2-10：CUA Problem / notice Row 间距 ─────────────────────────────────
  const cuaProblem = sliceBetween(cua, CUA_PROBLEM_START, [CUA_PROBLEM_END]);
  need('R2-10-NOTICE', cuaProblem.length > 0, '找不到 CUA Problem 构建器');
  need('R2-10-NOTICE', cuaProblem.includes('Row({ space: 8 }) {') && !cuaProblem.includes('Row({ space: 12 }) {'),
    'CUA Problem/notice Row space 必须 12→8（PermissionPanel.module.css:61 `.notice` gap8）');
  need('R2-10-NOTICE', cuaProblem.includes(".width('100%').padding(16)") &&
    cuaProblem.includes(".border({ width: { top: divider ? 0.5 : 0 }, color: $r('app.color.desktop_hairline_l4') })") &&
    cuaProblem.includes("Text(label).fontSize(Fs.COMPACT).fontColor($r('app.color.desktop_state_error_primary')).layoutWeight(1)"),
    'CUA Problem padding16 / l4 分隔线 / 错误色文本回退');

  // ── R2-12：CUA outline 钮描边 / 规格 ─────────────────────────────────────
  const smOutline = ".height(28).backgroundColor(Color.Transparent).border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })";
  const cuaCfg = sliceBetween(cua, CUA_CONFIG_START, [CUA_CONFIG_END]);
  const cuaMac = sliceBetween(cua, CUA_MAC_START, [CUA_MAC_END]);
  const cuaApp = sliceBetween(cua, CUA_APP_START, [CUA_APP_END]);
  need('R2-12-OUTLINE', count(cua, smOutline) >= 2 && cuaProblem.includes(smOutline) && cuaApp.includes(smOutline),
    'CUA 重试 / 撤销 / 重试审批 outline 钮必须 sm h28 + 0.5 desktop_hairline_l3');
  need('R2-12-OUTLINE', cuaProblem.includes('.borderRadius(Radius.S)') && cuaApp.includes('.borderRadius(Radius.S)'),
    'CUA sm outline 钮圆角必须 r8（Radius.S）');
  need('R2-12-OUTLINE', cuaCfg.includes(".border({ width: this.configured(defaultPreset) ? 0.5 : 0, color: $r('app.color.desktop_hairline_l3') })") &&
    cuaCfg.includes('.height(32).constraintSize({ minWidth: 168 })') && cuaCfg.includes('.borderRadius(Radius.M)'),
    'CUA 已设置态 outline 钮必须 md h32/r12 + 0.5 desktop_hairline_l3');
  need('R2-12-OUTLINE', cuaMac.includes(".border({ width: this.grant(permission) === false ? 0 : 0.5, color: $r('app.color.desktop_hairline_l3') })") &&
    cuaMac.includes(".height(32).constraintSize({ minWidth: 168 })") && cuaMac.includes('.borderRadius(Radius.M)'),
    'CUA 已授权/未知 outline 钮必须 md h32/r12 + 0.5 desktop_hairline_l3');
  need('R2-12-OUTLINE', !cua.includes('workspace_border'),
    'CUA 不得残留旧 workspace_border 描边');
  need('R2-12-OUTLINE', count(cua, 'desktop_hairline_l3') >= 4,
    'CUA 四处 outline 钮描边应统一 desktop_hairline_l3');

  // ── R2-12：CUA 事件 / 禁用 / focus / a11y 回归 ───────────────────────────
  need('R2-12-OUTLINE', cuaProblem.includes('.focusBox(desktopFocusBox()).focusOnTouch(false)') &&
    cuaProblem.includes('.enabled(!this.busy()).onClick((): void => { this.model?.refresh(); }).hoverEffect(HoverEffect.Auto)') &&
    cuaProblem.includes("Text($r('app.string.desktop_cua_perm_retry')).fontSize(Fs.COMPACT)"),
    'CUA Problem 重试钮 focus/禁用/事件回退');
  need('R2-12-OUTLINE', cuaCfg.includes(".key(defaultPreset ? 'desktopCuaDefaultPtc' : 'desktopCuaPersistentPtc')") &&
    cuaCfg.includes('.accessibilityDescription(this.statusDescription(defaultPreset))') &&
    cuaCfg.includes('.enabled(!this.busy() && !this.configured(defaultPreset) &&') &&
    cuaCfg.includes('.onClick((): void => { this.configure(defaultPreset); }).hoverEffect(HoverEffect.Auto)'),
    'CUA 已设置钮 key/状态描述/禁用/点击回退');
  need('R2-12-OUTLINE', cuaMac.includes(".key('desktopCuaPermission-' + permission)") &&
    cuaMac.includes(".accessibilityDescription(this.grant(permission) === false ? $r('app.string.desktop_cua_perm_request') :") &&
    cuaMac.includes('.enabled(!this.busy()).onClick((): void => { this.changePermission(permission); }).hoverEffect(HoverEffect.Auto)'),
    'CUA 系统权限钮 key/无障碍描述/禁用/点击回退');
  need('R2-12-OUTLINE', cuaApp.includes(".key((allowed ? 'desktopCuaRevoke-' : 'desktopCuaRetryApproval-') + row.id)") &&
    cuaApp.includes('.enabled(!this.busy() && (!allowed || this.view.applications?.persistentAvailable === true))') &&
    cuaApp.includes('.onClick((): void => { this.changeApplication(row.id, allowed); }).hoverEffect(HoverEffect.Auto)'),
    'CUA 应用撤销/重试审批钮 key/禁用/点击回退');
  need('R2-12-OUTLINE', count(cua, 'focusBox(desktopFocusBox())') >= 4 && count(cua, 'focusOnTouch(false)') >= 4 &&
    cua.includes('announceForAccessibilityNotInterrupt') && cua.includes('private statusDescription(defaultPreset: boolean): Resource'),
    'CUA 焦点环×4 / 错误播报 / 状态描述回退');

  // ── R2-11：Voice Selector 列宽 minmax(120,280) + ≤480 单列 ───────────────
  const voiceBtn = sliceBetween(voice, VOICE_BTN_START, [VOICE_BTN_END]);
  const voiceSel = sliceBetween(voice, VOICE_SEL_START, [VOICE_SEL_END]);
  const voiceBuild = sliceBetween(voice, VOICE_BUILD_START, []);
  need('R2-11-VOICE', voice.includes('@State private viewWidth: number = 0;') &&
    voice.includes('private singleColumn(): boolean {') &&
    voice.includes('return this.viewWidth > 0 && this.viewWidth <= 480;'),
    'Voice 必须记录 viewWidth 并在 ≤480 单列断点切换（VoiceInput.module.css:56-57）');
  need('R2-11-VOICE', voiceBuild.includes('.onAreaChange((_: Area, next: Area): void => {') &&
    voiceBuild.includes('if (Number.isFinite(width) && width > 0 && width !== this.viewWidth) { this.viewWidth = width; }'),
    'Voice 根容器 width 观测（onAreaChange → viewWidth）回退');
  need('R2-11-VOICE', voiceBtn.includes('.width(narrow ? \'100%\' : \'auto\')') &&
    voiceBtn.includes('.constraintSize(narrow ? { minWidth: 0, maxWidth: \'100%\' } : { minWidth: 120, maxWidth: 280 })'),
    'Voice Selector 列宽必须 minmax(120,280)（宽）与 minmax(0,1fr)（≤480 窄）');
  need('R2-11-VOICE', !voice.includes('maxWidth: 250') && !voice.includes('.constraintSize({ maxWidth: 250 })'),
    'Voice Selector 不得残留旧 maxWidth250');
  need('R2-11-VOICE', voiceSel.includes('if (this.singleColumn()) {') &&
    voiceSel.includes("Column({ space: 6 }) {\n        Text(label).fontSize(Fs.SECONDARY).fontColor($r('sys.color.font_primary'))") &&
    voiceSel.includes("Row({ space: 12 }) {\n        Text(label).fontSize(Fs.SECONDARY).fontColor($r('sys.color.font_primary')).width(100)"),
    'Voice Selector 宽屏 label 100px + gap12 / 窄屏单列 gap6 结构回退');
  need('R2-11-VOICE', voice.includes('Row({ space: 8 }) {') && voice.includes('.layoutWeight(1)') &&
    voice.includes(".textOverflow({ overflow: TextOverflow.Ellipsis })"),
    'Voice Selector 值文本单行省略/窄屏与箭头对齐回退');
  need('R2-11-VOICE', voiceBtn.includes('}.key(key).height(34).padding({ left: 10, right: 10 }).borderRadius(6) // token-exempt:') &&
    voiceBtn.includes('.backgroundColor(Color.Transparent)\n        .border({ width: 0.5, color: $r(\'app.color.desktop_hairline_l1\') })') &&
    voiceBtn.includes('.focusBox(desktopFocusBox()).focusOnTouch(false)') &&
    voiceBtn.includes('.accessibilityDescription(label)') &&
    voiceBtn.includes('.enabled(this.connected && !this.saving && choices.length > 0)') &&
    voiceBtn.includes('.opacity(this.connected && !this.saving && choices.length > 0 ? 1 : 0.5)') &&
    voiceBtn.includes('.bindMenu(desktopSettingsChoiceMenu(choices), desktopMenuOptions(Placement.BottomLeft)).hoverEffect(HoverEffect.Auto)') &&
    !voice.includes('controlMaterial'),
    'Voice Selector R51 r6/透明/0.5 l1/pad10 或控件状态/焦点/a11y 回退');

  // ── R51：Voice 外层卡（不回退） ──────────────────────────────────────────
  need('R51-VOICE-CARD', voice.includes('Column({ space: 12 }) {') && !voice.includes('Column({ space: 10 }) {') &&
    voice.includes('.padding(16).borderRadius(10) // token-exempt:') &&
    voice.includes(".backgroundColor(Color.Transparent)\n      .border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })") &&
    !voice.includes(".backgroundColor($r('app.color.workspace_panel'))") && !voice.includes('controlMaterial'),
    'Voice 外层卡 R51 F17（pad16/r10/透明/0.5 l1/内部 space12）回退');

  // ── R51：CUA 卡壳 / 行 / 分隔线（不回退） ─────────────────────────────────
  need('CUA-CARD', cua.includes('Column({ space: 32 }) {') && count(cua, 'Column({ space: 12 }) {') >= 2 &&
    count(cua, ".backgroundColor($r('app.color.desktop_surface_layer2'))") >= 2 &&
    count(cua, ".border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })") >= 2 &&
    count(cua, '.borderRadius(Radius.L)') >= 2 && count(cua, '.constraintSize({ minHeight: 80 })') >= 3 &&
    count(cua, 'width: { top:') >= 5 && !cua.includes('ButtonStyleMode.EMPHASIZED') && !cua.includes('Divider().color('),
    'CUA R51 F08/F09（r16/layer2/l4/根32/panel12/行80/分隔线/无 EMPHASIZED）回退');

  // ── 令牌存在性 ───────────────────────────────────────────────────────────
  for (const [label, key] of [['亮色 color.json', 'baseColor'], ['暗色 color.json', 'darkColor']]) {
    const text = String(data?.[key] ?? '');
    need('TOKEN', hasName(text, 'desktop_hairline_l1'), `${label} 缺少 desktop_hairline_l1`);
    need('TOKEN', hasName(text, 'desktop_hairline_l3'), `${label} 缺少 desktop_hairline_l3`);
  }
  for (const [label, key] of [['亮色 desktop_surface_tokens.json', 'baseSurface'], ['暗色 desktop_surface_tokens.json', 'darkSurface']]) {
    need('TOKEN', hasName(String(data?.[key] ?? ''), 'desktop_surface_label_secondary'),
      `${label} 缺少 desktop_surface_label_secondary`);
  }

  return fails;
}

export function selfTest(data) {
  const arms = [
    {
      name: 'R2-06 Preparation Column 回退 space7',
      expect: /\[R2-06-PREP\]/,
      mutate: (d) => ({ prep: replaceOnce(d.prep, 'Column({ space: 10 }) {', 'Column({ space: 7 }) {', 'prep space') }),
    },
    {
      name: 'R2-06 Preparation 卡壳回退 pad12/r12',
      expect: /\[R2-06-PREP\]/,
      mutate: (d) => ({ prep: replaceOnce(d.prep, '.padding(14).borderRadius(10) // token-exempt:', '.padding(12).borderRadius(Radius.M) // token-exempt:', 'prep pad') }),
    },
    {
      name: 'R2-06 Preparation 描边回退 l4',
      expect: /\[R2-06-PREP\]/,
      mutate: (d) => ({ prep: replaceInRegion(d.prep, PREP_BUILD, '  }\n}', "desktop_hairline_l1", "desktop_hairline_l4", 'prep border') }),
    },
    {
      name: 'R2-06 Preparation 卡壳回退 workspace_border',
      expect: /\[R2-06-PREP\]/,
      mutate: (d) => ({ prep: replaceInRegion(d.prep, PREP_BUILD, '  }\n}', ".border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })", ".border({ width: 1, color: $r('app.color.workspace_border') })", 'prep legacy border') }),
    },
    {
      name: 'R2-06 Preparation 内部汇总行被删',
      expect: /\[R2-06-REG\]/,
      mutate: (d) => ({ prep: replaceOnce(d.prep, 'this.DownloadDetails()', '// details removed', 'prep details') }),
    },
    {
      name: 'R2-06 Preparation 取消钮 key 回退',
      expect: /\[R2-06-REG\]/,
      mutate: (d) => ({ prep: replaceOnce(d.prep, "key('desktopVoiceCancelPreparation-' + (this.provider?.id ?? ''))", "key('desktopVoiceCancel-' + (this.provider?.id ?? ''))", 'prep cancel key') }),
    },
    {
      name: 'R2-09 CUA h3 回退 Fs.TITLE_S',
      expect: /\[R2-09-TYPE\]/,
      mutate: (d) => ({ cua: replaceInRegion(d.cua, CUA_AUTH_START, CUA_AUTH_END, 'Fs.SECONDARY).lineHeight(20)', 'Fs.TITLE_S)', 'h3 title') }),
    },
    {
      name: 'R2-09 CUA h3 lineHeight 被改',
      expect: /\[R2-09-TYPE\]/,
      mutate: (d) => ({ cua: replaceInRegion(d.cua, CUA_APPS_START, CUA_APPS_END, '.lineHeight(20)', '.lineHeight(22)', 'h3 apps lineHeight') }),
    },
    {
      name: 'R2-09 CUA h4 回退 Fs.SECONDARY/primary',
      expect: /\[R2-09-TYPE\]/,
      mutate: (d) => ({ cua: replaceInRegion(d.cua, CUA_GROUP_START, CUA_GROUP_END, '.fontSize(Fs.COMPACT).fontWeight(FontWeight.Medium).fontColor($r(\'app.color.desktop_surface_label_secondary\'))', '.fontSize(Fs.SECONDARY).fontWeight(FontWeight.Medium)', 'h4 style') }),
    },
    {
      name: 'R2-10 CUA Problem 回退 space12',
      expect: /\[R2-10-NOTICE\]/,
      mutate: (d) => ({ cua: replaceInRegion(d.cua, CUA_PROBLEM_START, CUA_PROBLEM_END, 'Row({ space: 8 }) {', 'Row({ space: 12 }) {', 'notice gap') }),
    },
    {
      name: 'R2-12 CUA Problem 重试钮回退 workspace_border',
      expect: /\[R2-12-OUTLINE\]/,
      mutate: (d) => ({ cua: replaceInRegion(d.cua, CUA_PROBLEM_START, CUA_PROBLEM_END, ".border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })", ".border({ width: 0.5, color: $r('app.color.workspace_border') })", 'problem outline') }),
    },
    {
      name: 'R2-12 CUA 已设置 outline 钮回退 workspace_border',
      expect: /\[R2-12-OUTLINE\]/,
      mutate: (d) => ({ cua: replaceInRegion(d.cua, CUA_CONFIG_START, CUA_CONFIG_END, ".border({ width: this.configured(defaultPreset) ? 0.5 : 0, color: $r('app.color.desktop_hairline_l3') })", ".border({ width: this.configured(defaultPreset) ? 0.5 : 0, color: $r('app.color.workspace_border') })", 'config outline') }),
    },
    {
      name: 'R2-12 CUA 系统权限 outline 钮回退 workspace_border',
      expect: /\[R2-12-OUTLINE\]/,
      mutate: (d) => ({ cua: replaceInRegion(d.cua, CUA_MAC_START, CUA_MAC_END, ".border({ width: this.grant(permission) === false ? 0 : 0.5, color: $r('app.color.desktop_hairline_l3') })", ".border({ width: this.grant(permission) === false ? 0 : 0.5, color: $r('app.color.workspace_border') })", 'mac outline') }),
    },
    {
      name: 'R2-12 CUA 撤销/重试审批钮圆角回退 md',
      expect: /\[R2-12-OUTLINE\]/,
      mutate: (d) => ({ cua: replaceInRegion(d.cua, CUA_APP_START, CUA_APP_END, '.borderRadius(Radius.S)', '.borderRadius(Radius.M)', 'app radius') }),
    },
    {
      name: 'R2-12 CUA 应用钮点击回调被架空',
      expect: /\[R2-12-OUTLINE\]/,
      mutate: (d) => ({ cua: replaceInRegion(d.cua, CUA_APP_START, CUA_APP_END, 'this.changeApplication(row.id, allowed);', '', 'app click') }),
    },
    {
      name: 'R2-11 Voice Selector 回退 maxWidth250',
      expect: /\[R2-11-VOICE\]/,
      mutate: (d) => ({ voice: replaceInRegion(d.voice, VOICE_BTN_START, VOICE_BTN_END, ".width(narrow ? '100%' : 'auto')\n        .constraintSize(narrow ? { minWidth: 0, maxWidth: '100%' } : { minWidth: 120, maxWidth: 280 })", '.constraintSize({ maxWidth: 250 })', 'selector width') }),
    },
    {
      name: 'R2-11 Voice 单列断点被去掉',
      expect: /\[R2-11-VOICE\]/,
      mutate: (d) => ({ voice: replaceOnce(d.voice, 'return this.viewWidth > 0 && this.viewWidth <= 480;', 'return false;', 'single column') }),
    },
    {
      name: 'R2-11 Voice 宽屏 label 收回 layoutWeight',
      expect: /\[R2-11-VOICE\]/,
      mutate: (d) => ({ voice: replaceInRegion(d.voice, VOICE_SEL_START, VOICE_SEL_END, "fontColor($r('sys.color.font_primary')).width(100)", "fontColor($r('sys.color.font_primary')).layoutWeight(1)", 'wide label') }),
    },
    {
      name: 'R2-11 Voice Selector 圆角回退 Radius.S',
      expect: /\[R2-11-VOICE\]/,
      mutate: (d) => ({ voice: replaceInRegion(d.voice, VOICE_BTN_START, VOICE_BTN_END, '.borderRadius(6) // token-exempt:', '.borderRadius(Radius.S)', 'selector radius') }),
    },
    {
      name: 'R2-11 Voice onAreaChange 观测被删',
      expect: /\[R2-11-VOICE\]/,
      mutate: (d) => ({ voice: replaceOnce(d.voice, 'if (Number.isFinite(width) && width > 0 && width !== this.viewWidth) { this.viewWidth = width; }', '', 'area change') }),
    },
    {
      name: 'R51 Voice 外层卡回退 pad14',
      expect: /\[R51-VOICE-CARD\]/,
      mutate: (d) => ({ voice: replaceOnce(d.voice, '.padding(16).borderRadius(10) // token-exempt:', '.padding(14).borderRadius(10) // token-exempt:', 'outer card') }),
    },
    {
      name: 'CUA-CARD 行高被改（minHeight 80→60）',
      expect: /\[CUA-CARD\]/,
      mutate: (d) => ({ cua: replaceInRegion(d.cua, CUA_CONFIG_START, CUA_CONFIG_END, '.constraintSize({ minHeight: 80 })', '.constraintSize({ minHeight: 60 })', 'min height') }),
    },
    {
      name: 'TOKEN 暗色缺少 desktop_hairline_l3',
      expect: /\[TOKEN\]/,
      mutate: (d) => ({ darkColor: replaceOnce(d.darkColor, '"desktop_hairline_l3"', '"desktop_hairline_l3x"', 'dark l3') }),
    },
    {
      name: 'TOKEN 亮色缺少 desktop_hairline_l1',
      expect: /\[TOKEN\]/,
      mutate: (d) => ({ baseColor: replaceOnce(d.baseColor, '"desktop_hairline_l1"', '"desktop_hairline_l1x"', 'base l1') }),
    },
    {
      name: 'TOKEN 暗色缺少 desktop_surface_label_secondary',
      expect: /\[TOKEN\]/,
      mutate: (d) => ({ darkSurface: replaceOnce(d.darkSurface, '"desktop_surface_label_secondary"', '"desktop_surface_label_secondaryx"', 'dark secondary') }),
    },
  ];

  let bad = 0;
  for (const arm of arms) {
    let mutated;
    try {
      mutated = { ...data, ...arm.mutate(data) };
    } catch (e) {
      console.log(`  FAIL 自检：${arm.name}（${e.message}）`);
      bad += 1;
      continue;
    }
    const changed = Object.keys(mutated).some((k) => mutated[k] !== data[k]);
    const fails = judge(mutated);
    const red = changed && fails.length > 0 && fails.some((f) => arm.expect.test(f));
    console.log(`  ${red ? 'PASS' : 'FAIL'} 自检：${arm.name}`);
    if (!red) {
      bad += 1;
      if (!changed) console.log('    变异臂未命中源码锚点（anchor drift）');
      else if (fails.length === 0) console.log('    变异体竟然全绿');
      else console.log('    标签不符预期：' + fails.join(' | '));
    }
  }
  console.log(`自检：${arms.length - bad}/${arms.length} 条变异臂判红`);
  return bad > 0 ? 3 : 0;
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  let data;
  try {
    data = load();
  } catch (e) {
    console.error(`✗ ${e.message}`);
    process.exit(2);
  }
  const fails = judge(data);
  if (fails.length > 0) {
    for (const fail of fails) console.error('FAIL ' + fail);
    console.error(`FAIL R56-2 Voice/CUA UI 对齐：${fails.length} 条违规`);
    process.exit(1);
  }
  if (process.argv.includes('--self-test')) {
    process.exit(selfTest(data));
  }
  console.log('PASS R56-2 Voice Preparation 卡壳/R2-09 字级/R2-10 notice/R2-11 列宽/R2-12 outline + 旧回归');
}