#!/usr/bin/env node
/**
 * R51-9 门禁：官方插件设置页卡片 / 圆角 / 描边 / 间距对齐（R50-2 F08/F09/F10/F17/F18）。
 *
 * 受检文件（仅这 4 个）：
 *   cua      entry/src/main/ets/desktop/DesktopCuaPermissionSettings.ets（F08/F09）
 *   cot      entry/src/main/ets/desktop/DesktopCotTranslationSettings.ets（F10）
 *   voice    entry/src/main/ets/desktop/DesktopVoiceSettings.ets（F17）
 *   timeline entry/src/main/ets/desktop/DesktopTimelineSettings.ets（F18）
 *
 * 标签：
 *   [CUA-CARD]     两卡 Radius.L(16) + desktop_surface_layer2 + 0.5 desktop_hairline_l4；根 space32；
 *                  Authorizations/Applications 外层 space12；去掉旧 r8/workspace_border/padding16 卡壳。
 *   [CUA-ROWS]     权限/系统行 padding16 + minHeight80（border-box，无 60/52/38 旧值）；卡内直接子块
 *                  0.5 hairline_l4 top 分隔（含 problem/emptyState/group）；ApplicationGroup gap4 +
 *                  padding16；应用行 padding 12 0 且末项 bottom0；旧 allowed/blocked Divider 移除。
 *   [COT-FIELDS]   Provider/TargetLanguage h32 + Radius.M(12) + 0.5 desktop_hairline_l4 +
 *                  workspace_canvas(bg-base) + 左右 padding8；Provider 去 systemMaterial/旧 workspace_border。
 *   [VOICE-CARD]   Selector r6（token-exempt 注明）+ 0.5 border-l1 + 透明底 + 左右 padding10 + 去
 *                  systemMaterial；外层卡 padding16 + r10（token-exempt）+ 透明底 + 0.5 border-l1；
 *                  内部 Column space12。
 *   [TIMELINE-FIELDS] 语言/小数选择钮 h34/r12/l1/bg-base/padding8 去 systemMaterial（Toggle 材质保留）；
 *                  提醒输入 w88/h34/r12/l1/bg-base/padding 7 8；两 TextArea h112/r12/l1/bg-base/padding16；
 *                  周期数字输入 r12/l1/bg-base；R59-2 起根外卡对齐 WebUI：无 borderRadius/backgroundColor/
 *                  workspace_panel，根 padding 0 0 24（详细 h2/h3/section 断言见 check-ui-timeline-root-r59）。
 *   [REGRESS]      旧功能/焦点/可访问性/错误播报/关键 key 不被本轮样式修改删掉。
 *
 * 只读源码断言 + `--self-test` 逐条变异臂必须判红。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  cua: 'entry/src/main/ets/desktop/DesktopCuaPermissionSettings.ets',
  cot: 'entry/src/main/ets/desktop/DesktopCotTranslationSettings.ets',
  voice: 'entry/src/main/ets/desktop/DesktopVoiceSettings.ets',
  timeline: 'entry/src/main/ets/desktop/DesktopTimelineSettings.ets',
};

function read(rel) {
  const abs = join(ROOT, rel);
  if (!existsSync(abs)) throw new Error(`缺少受检文件：${rel}`);
  return readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
}

function load() {
  const out = {};
  for (const [k, rel] of Object.entries(FILES)) out[k] = read(rel);
  return out;
}

function replaceOnce(text, needle, replacement) {
  const i = text.indexOf(needle);
  if (i < 0) throw new Error(`self-test 锚点未命中：${needle.slice(0, 90)}`);
  return text.slice(0, i) + replacement + text.slice(i + needle.length);
}

function count(text, needle) {
  let n = 0;
  let at = 0;
  for (;;) {
    const i = text.indexOf(needle, at);
    if (i < 0) return n;
    n += 1;
    at = i + needle.length;
  }
}

export function judge(d) {
  const fails = [];
  const need = (tag, cond, msg) => { if (!cond) fails.push(`[${tag}] ${msg}`); };
  const cua = d.cua;
  const cot = d.cot;
  const voice = d.voice;
  const timeline = d.timeline;

  // ── F08 CUA 卡片壳与间距 ────────────────────────────────────────────────
  const cuaL4Card = ".border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })";
  const cuaCardFill = ".backgroundColor($r('app.color.desktop_surface_layer2'))";
  need('CUA-CARD', cua.includes('Column({ space: 32 }) {'), 'CUA 根 panels 应为 Column({ space: 32 })（.panels gap32）');
  need('CUA-CARD', count(cua, 'Column({ space: 12 }) {') >= 2,
    'Authorizations/Applications 外层应为 Column({ space: 12 })（.panel gap12）');
  need('CUA-CARD', count(cua, cuaCardFill) >= 2, '两张卡必须使用 desktop_surface_layer2（settings-card-fill）');
  need('CUA-CARD', count(cua, cuaL4Card) >= 2, '两张卡必须使用 0.5 desktop_hairline_l4（settings-card-stroke）');
  need('CUA-CARD', count(cua, '.borderRadius(Radius.L)') >= 2, '两张卡圆角必须为 Radius.L(16)');
  need('CUA-CARD', !cua.includes(".padding(16).borderRadius(Radius.S)"), 'CUA 卡片旧 padding16/r8 壳必须移除');
  need('CUA-CARD', !cua.includes("Column({ space: 18 }) {"), 'CUA 根 space18 旧值必须移除');
  need('CUA-CARD', !cua.includes("Column({ space: 10 }) {"), 'CUA panel space10 旧值必须移除');
  need('CUA-CARD', !cua.includes(".border({ width: 0.5, color: $r('app.color.workspace_border') })\n      }") &&
    !cua.includes(".padding(16).borderRadius(Radius.S)"), 'CUA 卡片不得残留旧 workspace_border 壳');

  // ── F09 CUA 行高 / 分隔线 / 组间距 / apps li ────────────────────────────
  need('CUA-ROWS', count(cua, '.constraintSize({ minHeight: 80 })') >= 3,
    'Configuration / MacPermission / StatusOnly 行必须 minHeight80（3 处）');
  need('CUA-ROWS', !cua.includes('minHeight: 60') && !cua.includes('minHeight: 52') && !cua.includes('minHeight: 38'),
    'CUA 不得残留旧 minHeight 60/52/38');
  need('CUA-ROWS', count(cua, '.padding(16)') >= 5,
    'CUA 卡内直接子项（Configuration/Mac/Status/Problem/group/emptyState）必须 padding16');
  need('CUA-ROWS', count(cua, 'width: { top:') >= 5,
    'CUA 卡内直接子块之间必须有 0.5 hairline_l4 top 分隔（含条件首项不画）');
  need('CUA-ROWS', cua.includes('private ApplicationGroup(allowed: boolean, divider: boolean) {\n    Column({ space: 4 }) {'),
    'ApplicationGroup 必须 gap4（.group gap4）');
  need('CUA-ROWS', count(cua, ".border({ width: { top: divider ? 0.5 : 0 }, color: $r('app.color.desktop_hairline_l4') })") >= 3,
    'Problem / ApplicationGroup / EmptyState 必须按直接子块位置画 0.5 top 分隔线');
  need('CUA-ROWS', cua.includes('.padding({ top: 12, bottom: isLast ? 0 : 12 }).key('),
    '应用行必须 padding 12 0 且末项 bottom0（.apps li / :last-child）');
  need('CUA-ROWS', !cua.includes('Divider().color('), 'allowed/blocked 旧 Divider 必须由子块 top 分隔线取代');
  need('CUA-ROWS', cua.includes('private EmptyState(divider: boolean)') &&
    cua.includes('this.EmptyState(this.view.applicationsError !== \'\' || this.view.iconsError !== \'\')'),
    'emptyState 必须走 padding16 子块与分隔线');
  need('CUA-ROWS', cua.includes('private Problem(label: ResourceStr, divider: boolean)') &&
    cua.includes("this.Problem($r('app.string.desktop_cua_perm_applications_failed', this.view.applicationsError), false)") &&
    cua.includes("this.Problem($r('app.string.desktop_cua_perm_icons_failed', this.view.iconsError), this.view.applicationsError !== '')"),
    'Problem 首项不画分隔线、次项按前项存在与否画分隔线');
  need('CUA-ROWS', count(cua, 'desktop_hairline_l4') >= 8, 'CUA 行/子块分隔线统一走 desktop_hairline_l4');

  // ── F10 CoT 翻译字段 ────────────────────────────────────────────────────
  need('COT-FIELDS', cot.includes(".key('desktopCotTranslationProvider').width('100%').height(32).borderRadius(Radius.M)"),
    'CoT Provider 选择钮必须 h32 + Radius.M(12)');
  need('COT-FIELDS', cot.includes(".backgroundColor($r('app.color.workspace_canvas'))\n          .border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })\n          .padding({ left: 8, right: 8 })"),
    'CoT Provider 必须 bg-base(workspace_canvas) + 0.5 border-l4 + 左右 padding8');
  need('COT-FIELDS', cot.includes(".key('desktopCotTranslationLanguage').width('100%').height(32)") &&
    cot.includes(".fontSize(Fs.COMPACT).borderRadius(Radius.M).border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })\n          .backgroundColor($r('app.color.workspace_canvas')).padding({ left: 8, right: 8 })"),
    'CoT TargetLanguage 输入必须 h32 + r12 + 0.5 border-l4 + bg-base + 左右 padding8');
  need('COT-FIELDS', !cot.includes('controlMaterial') && !cot.includes('.systemMaterial('),
    'CoT 字段必须移除 systemMaterial 覆盖（并清理 controlMaterial 导入）');
  need('COT-FIELDS', !cot.includes('workspace_border') && !cot.includes('Radius.S'),
    'CoT 不得残留旧 workspace_border / Radius.S 字段样式');

  // ── F17 Voice 选择器 / 卡 / 间距 ───────────────────────────────────────
  need('VOICE-CARD', voice.includes("}.key(key).height(34).padding({ left: 10, right: 10 }).borderRadius(6) // token-exempt:"),
    'Voice Selector 必须 r6（token-exempt 注明）+ 左右 padding10');
  need('VOICE-CARD', voice.includes('.backgroundColor(Color.Transparent)\n        .border({ width: 0.5, color: $r(\'app.color.desktop_hairline_l1\') })'),
    'Voice Selector 必须透明底 + 0.5 desktop_hairline_l1');
  // R56 R2-11：Voice Selector 列宽对齐 VoiceInput.module.css:34 `minmax(120px, 280px)`，:56-57 ≤480 单列 `minmax(0,1fr)`。
  need('VOICE-CARD', voice.includes(".width(narrow ? '100%' : 'auto')") &&
    voice.includes(".constraintSize(narrow ? { minWidth: 0, maxWidth: '100%' } : { minWidth: 120, maxWidth: 280 })") &&
    !voice.includes('.constraintSize({ maxWidth: 250 })') && !voice.includes('controlMaterial'),
    'Voice Selector 列宽 minmax(120,280) + ≤480 单列，去 maxWidth250/systemMaterial/controlMaterial');
  need('VOICE-CARD', voice.includes('@State private viewWidth: number = 0;') &&
    voice.includes('return this.viewWidth > 0 && this.viewWidth <= 480;') &&
    voice.includes(".onAreaChange((_: Area, next: Area): void => {") &&
    voice.includes('borderRadius(Radius.S)') === false,
    'Voice Selector ≤480 单列断点 + onAreaChange 观测 + 不得残留 Radius.S（r8）');
  need('VOICE-CARD', voice.includes('.padding(16).borderRadius(10) // token-exempt:'),
    'Voice 外层卡必须 padding16 + r10（token-exempt 注明）');
  need('VOICE-CARD', voice.includes(".backgroundColor(Color.Transparent)\n      .border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })"),
    'Voice 外层卡必须透明底 + 0.5 desktop_hairline_l1（去 workspace_panel）');
  need('VOICE-CARD', voice.includes('Column({ space: 12 }) {') && !voice.includes('Column({ space: 10 }) {'),
    'Voice 内部 Column 必须 space12（.preferences gap12）');
  need('VOICE-CARD', !voice.includes('.padding(14)') && !voice.includes(".backgroundColor($r('app.color.workspace_panel'))"),
    'Voice 外层卡不得残留 pad14 / workspace_panel');

  // ── F18 Timeline 选择器 / 输入 / 卡片 ──────────────────────────────────
  const tlSelect = ".height(34).padding({ left: 8, right: 8 }).borderRadius(Radius.M)\n            .backgroundColor($r('app.color.workspace_canvas'))\n            .border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })";
  need('TIMELINE-FIELDS', count(timeline, tlSelect) >= 2,
    '语言/小数选择钮必须 h34 + 左右 padding8 + r12 + bg-base + 0.5 border-l1（2 处）');
  need('TIMELINE-FIELDS', !timeline.includes('.height(34).padding({ left: 12, right: 12 }).borderRadius(Radius.S)'),
    'Timeline 选择钮旧 r8/padding12 必须移除');
  need('TIMELINE-FIELDS', count(timeline, 'systemMaterial(controlMaterial())') === 1,
    'Timeline 仅 Toggle 保留 systemMaterial，选择钮必须去除');
  need('TIMELINE-FIELDS', timeline.includes(".width(88).height(34).key('desktopTimelineReminder').enabled(this.canEdit())") &&
    timeline.includes(".fontSize(Fs.COMPACT).padding({ top: 7, bottom: 7, left: 8, right: 8 })\n            .borderRadius(Radius.M).backgroundColor($r('app.color.workspace_canvas'))\n            .border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })"),
    '提醒次数输入必须 w88/h34/r12/l1/bg-base/padding 7 8');
  need('TIMELINE-FIELDS', count(timeline, ".fontSize(Fs.COMPACT).padding(16).borderRadius(Radius.M)\n      .backgroundColor($r('app.color.workspace_canvas'))\n      .border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })") === 2,
    '两个提示词 TextArea 必须 r12/l1/bg-base/padding16（并保留 h112）');
  need('TIMELINE-FIELDS', count(timeline, ".height(112).width('100%')") === 2,
    '两个 TextArea 保留原生 h112 宽度 100%');
  need('TIMELINE-FIELDS', timeline.includes(".fontSize(Fs.COMPACT).padding({ left: 4, right: 4 }).borderRadius(Radius.M)\n        .backgroundColor($r('app.color.workspace_canvas'))\n        .border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })"),
    '周期数字输入必须 r12/l1/bg-base（padding 左右4）');
  const timelineBuildAt = timeline.indexOf('build() {');
  const timelineRootAt = timeline.indexOf(".key('desktopTimelineSettings')");
  const timelineRootTail = timelineRootAt > timelineBuildAt ? timeline.slice(timelineRootAt) : '';
  need('TIMELINE-FIELDS', timeline.includes(".key('desktopTimelineSettings').width('100%').padding({ top: 0, right: 0, bottom: 24, left: 0 })\n      .alignItems(HorizontalAlign.Start)"),
    'Timeline 根外卡按 R59-2 对齐 WebUI：无外卡、根 padding 0 0 24');
  need('TIMELINE-FIELDS', timelineRootTail.length > 0 && !timelineRootTail.includes('.borderRadius(') &&
    !timelineRootTail.includes('.backgroundColor(') && !timelineRootTail.includes('workspace_panel') &&
    !timelineRootTail.includes('.padding(16)'),
    'Timeline 根容器不得残留 borderRadius / backgroundColor / workspace_panel / padding16 旧外卡');
  need('TIMELINE-FIELDS', count(timeline, ".backgroundColor($r('app.color.workspace_canvas'))") >= 6,
    'Timeline 选择钮×2 + 提醒输入 + 周期输入 + TextArea×2 必须统一 bg-base');

  // ── 旧回归：焦点 / 可访问性 / 错误播报 / 关键 key 保留 ──────────────────
  need('REGRESS', !cua.includes('ButtonStyleMode.EMPHASIZED') &&
    count(cua, 'focusBox(desktopFocusBox())') >= 4 && count(cua, 'focusOnTouch(false)') >= 4 &&
    cua.includes("import { desktopFocusBox } from './DesktopFocus';") &&
    cua.includes("key('desktopCuaPermission-' + permission)") &&
    cua.includes('private statusDescription(defaultPreset: boolean): Resource') &&
    cua.includes('announceForAccessibilityNotInterrupt') &&
    cua.includes("this.announceKey('provider:' + view.providerError") &&
    cua.includes("desktop_state_error_primary"),
    'CUA 焦点环×4 / 普通按钮 / 状态描述 / 错误播报 / 关键 key 回退');
  need('REGRESS', cot.includes("key('desktopCotTranslationSave')") &&
    cot.includes(".height(32).padding({ left: 14, right: 14, top: 5, bottom: 5 }).borderRadius(Radius.M)") &&
    cot.includes("key('desktopCotTranslationRetry')") &&
    count(cot, 'focusBox(desktopFocusBox()).focusOnTouch(false)') >= 4 &&
    cot.includes('@Watch(\'feedbackChanged\')') &&
    cot.includes('desktopCotTranslationInvalidLanguage') &&
    cot.includes('desktopCotTranslationProvider') && cot.includes('desktopCotTranslationLanguage'),
    'CoT 保存/重试/字段 key / 焦点环 / @Watch 播报 / 语言错误关联回退');
  need('REGRESS', count(voice, 'focusBox(desktopFocusBox())') >= 2 &&
    voice.includes('.accessibilityDescription(label)') &&
    voice.includes('desktopVoiceCatalogRetry') &&
    voice.includes("'desktopVoiceProvider')") && voice.includes("'desktopVoiceLanguage')") &&
    voice.includes("Text(this.configurationProblem).key('desktopVoiceConfigureError').fontSize(Fs.COMPACT)\n            .fontColor($r('sys.color.font_primary'))") &&
    voice.includes("LoadingProgress().width(18).height(18).color($r('sys.color.font_tertiary'))") &&
    voice.includes('announceForAccessibilityNotInterrupt'),
    'Voice 焦点环/字段名/关键 key/错误文案语义色/加载 spinner/动态播报回退');
  need('REGRESS', count(timeline, 'focusBox(desktopFocusBox())') >= 12 &&
    timeline.includes("key('desktopTimelineSave')") && timeline.includes("key('desktopTimelineDiscard')") &&
    timeline.includes("key('desktopTimelineAddPeriod')") &&
    timeline.includes("key('desktopTimelineSelectGlobal')") &&
    timeline.includes("key('desktopTimelineResetSummaryPrompt')") &&
    timeline.includes("key('desktopTimelineResetTaskPrompt')") &&
    /\.key\('desktopTimelineResetSummaryPrompt'\)[\s\S]{0,360}?\.accessibilityDescription\(this\.level < 0 \? \$r\('app\.string\.desktop_timeline_global_prompt'\) :\s*\n?\s*\$r\('app\.string\.desktop_timeline_level_prompt'\)\)/.test(timeline) &&
    /\.key\('desktopTimelineResetTaskPrompt'\)[\s\S]{0,300}?\.accessibilityDescription\(\$r\('app\.string\.desktop_timeline_task_prompt'\)\)/.test(timeline) &&
    timeline.includes("key('desktopTimelineSetting-' + field)") &&
    timeline.includes("if (this.reading) { LoadingProgress().width(22).height(22).color($r('sys.color.font_tertiary')) }") &&
    /TextInput\(\{ text: String\(this\.value\('reminderIterations'\)\) \}\)[\s\S]{0,260}?\.accessibilityText\(\$r\('app\.string\.desktop_timeline_reminder'\)\)/.test(timeline) &&
    /TextArea\(\{ text: this\.selectedPrompt\(\)[\s\S]{0,520}?\.accessibilityText\(this\.level < 0 \? \$r\('app\.string\.desktop_timeline_global_prompt'\) :\s*\n?\s*\$r\('app\.string\.desktop_timeline_level_prompt'\)\)/.test(timeline) &&
    /TextArea\(\{ text: String\(this\.value\('taskPrompt'\)\) \}\)[\s\S]{0,420}?\.accessibilityText\(\$r\('app\.string\.desktop_timeline_task_prompt'\)\)/.test(timeline) &&
    /private feedbackChanged\(\): void \{[\s\S]{0,520}?if \(key === this\.lastFeedback\) \{ return; \}[\s\S]{0,120}?this\.announce\(message\)/.test(timeline),
    'Timeline 12 焦点环/保存·放弃·添加·重置/开关 key/可访问名/播报回退');

  return fails;
}

function selfTest(data) {
  const baseFails = judge(data);
  if (baseFails.length > 0) {
    for (const f of baseFails) console.log('  FAIL 基线：' + f);
    return 3;
  }
  const arms = [
    { name: 'CUA 根 panels gap 回退 18', expect: /\[CUA-CARD\]/,
      mutate: (d) => ({ ...d, cua: replaceOnce(d.cua, 'Column({ space: 32 }) {', 'Column({ space: 18 }) {') }) },
    { name: 'CUA panel 外层 gap 回退 10', expect: /\[CUA-CARD\]/,
      mutate: (d) => ({ ...d, cua: replaceOnce(d.cua, 'private Authorizations() {\n    Column({ space: 12 }) {', 'private Authorizations() {\n    Column({ space: 10 }) {') }) },
    { name: 'CUA 卡片圆角回退 Radius.S', expect: /\[CUA-CARD\]/,
      mutate: (d) => ({ ...d, cua: replaceOnce(d.cua, "}.width('100%').alignItems(HorizontalAlign.Start).borderRadius(Radius.L)", "}.width('100%').alignItems(HorizontalAlign.Start).borderRadius(Radius.S)") }) },
    { name: 'CUA 卡片填充回退 workspace_panel', expect: /\[CUA-CARD\]/,
      mutate: (d) => ({ ...d, cua: replaceOnce(d.cua, ".backgroundColor($r('app.color.desktop_surface_layer2'))", ".backgroundColor($r('app.color.workspace_panel'))") }) },
    { name: 'CUA 卡片描边回退 workspace_border', expect: /\[CUA-CARD\]/,
      mutate: (d) => ({ ...d, cua: d.cua.replace("}.width('100%').alignItems(HorizontalAlign.Start).borderRadius(Radius.L)\n        .backgroundColor($r('app.color.desktop_surface_layer2'))\n        .border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })", "}.width('100%').alignItems(HorizontalAlign.Start).padding(16).borderRadius(Radius.S)\n        .border({ width: 0.5, color: $r('app.color.workspace_border') })") }) },
    { name: 'CUA 权限行 minHeight 回退 60', expect: /\[CUA-ROWS\]/,
      mutate: (d) => ({ ...d, cua: replaceOnce(d.cua, '.padding(16).constraintSize({ minHeight: 80 })', '.padding(16).constraintSize({ minHeight: 60 })') }) },
    { name: 'CUA 系统行 minHeight 回退 52', expect: /\[CUA-ROWS\]/,
      mutate: (d) => ({ ...d, cua: replaceOnce(d.cua, 'private StatusOnly(title: Resource, key: string, state: Resource, detail?: Resource) {\n    Row({ space: 12 }) {\n      Column({ space: 4 }) {\n        Text(title).fontSize(Fs.SECONDARY).fontWeight(FontWeight.Medium)\n        if (detail !== undefined) { this.BodyText(detail); }\n      }.layoutWeight(1).alignItems(HorizontalAlign.Start)\n      this.BodyText(state)\n    }.width(\'100%\').constraintSize({ minHeight: 80 }).padding(16)', 'private StatusOnly(title: Resource, key: string, state: Resource, detail?: Resource) {\n    Row({ space: 12 }) {\n      Column({ space: 4 }) {\n        Text(title).fontSize(Fs.SECONDARY).fontWeight(FontWeight.Medium)\n        if (detail !== undefined) { this.BodyText(detail); }\n      }.layoutWeight(1).alignItems(HorizontalAlign.Start)\n      this.BodyText(state)\n    }.width(\'100%\').constraintSize({ minHeight: 52 }).padding(16)') }) },
    { name: 'CUA 应用组 gap 回退 8', expect: /\[CUA-ROWS\]/,
      mutate: (d) => ({ ...d, cua: replaceOnce(d.cua, 'private ApplicationGroup(allowed: boolean, divider: boolean) {\n    Column({ space: 4 }) {', 'private ApplicationGroup(allowed: boolean, divider: boolean) {\n    Column({ space: 8 }) {') }) },
    { name: 'CUA 应用行 padding 回退', expect: /\[CUA-ROWS\]/,
      mutate: (d) => ({ ...d, cua: replaceOnce(d.cua, '.padding({ top: 12, bottom: isLast ? 0 : 12 })', '.constraintSize({ minHeight: 38 })') }) },
    { name: 'CUA 卡内 top 分隔线回退', expect: /\[CUA-ROWS\]/,
      mutate: (d) => ({ ...d, cua: d.cua.split("{ width: { top: divider ? 0.5 : 0 }").join('{ width: { top: 0 }') }) },
    { name: 'CoT Provider 圆角回退 Radius.S', expect: /\[COT-FIELDS\]/,
      mutate: (d) => ({ ...d, cot: replaceOnce(d.cot, ".key('desktopCotTranslationProvider').width('100%').height(32).borderRadius(Radius.M)", ".key('desktopCotTranslationProvider').width('100%').height(32).borderRadius(Radius.S)") }) },
    { name: 'CoT Provider 描边回退 l4→workspace_border', expect: /\[COT-FIELDS\]/,
      mutate: (d) => ({ ...d, cot: replaceOnce(d.cot, ".border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })\n          .padding({ left: 8, right: 8 })", ".border({ width: 0.5, color: $r('app.color.workspace_border') })\n          .padding({ left: 8, right: 8 })") }) },
    { name: 'CoT 输入背景回退缺失', expect: /\[COT-FIELDS\]/,
      mutate: (d) => ({ ...d, cot: replaceOnce(d.cot, ".backgroundColor($r('app.color.workspace_canvas')).padding({ left: 8, right: 8 })", '.padding({ left: 8, right: 8 })') }) },
    { name: 'CoT Provider systemMaterial 回归', expect: /\[COT-FIELDS\]/,
      mutate: (d) => ({ ...d, cot: replaceOnce(d.cot, '.focusBox(desktopFocusBox()).focusOnTouch(false)\n          .accessibilityText($r(\'app.string.desktop_cot_translation_provider\'))', '.systemMaterial(controlMaterial())\n          .focusBox(desktopFocusBox()).focusOnTouch(false)\n          .accessibilityText($r(\'app.string.desktop_cot_translation_provider\'))') }) },
    { name: 'Voice Selector 圆角回退 r8', expect: /\[VOICE-CARD\]/,
      mutate: (d) => ({ ...d, voice: replaceOnce(d.voice, '.borderRadius(6) // token-exempt:', '.borderRadius(Radius.S) // token-exempt:') }) },
    { name: 'Voice Selector 描边回退 l1→l4', expect: /\[VOICE-CARD\]/,
      mutate: (d) => ({ ...d, voice: replaceOnce(d.voice, "        .backgroundColor(Color.Transparent)\n        .border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })", "        .backgroundColor(Color.Transparent)\n        .border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })") }) },
    { name: 'Voice 外层卡 padding/r10 回退 14/12', expect: /\[VOICE-CARD\]/,
      mutate: (d) => ({ ...d, voice: replaceOnce(d.voice, '.padding(16).borderRadius(10) // token-exempt:', '.padding(14).borderRadius(Radius.M) // token-exempt:') }) },
    { name: 'Voice 外层卡底回退 workspace_panel', expect: /\[VOICE-CARD\]/,
      mutate: (d) => ({ ...d, voice: replaceOnce(d.voice, "      .backgroundColor(Color.Transparent)\n      .border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })", "      .backgroundColor($r('app.color.workspace_panel'))\n      .border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })") }) },
    { name: 'Voice Column gap 回退 10', expect: /\[VOICE-CARD\]/,
      mutate: (d) => ({ ...d, voice: replaceOnce(d.voice, 'Column({ space: 12 }) {', 'Column({ space: 10 }) {') }) },
    { name: 'Voice Selector 列宽回退 maxWidth250', expect: /\[VOICE-CARD\]/,
      mutate: (d) => ({ ...d, voice: replaceOnce(d.voice, ".constraintSize(narrow ? { minWidth: 0, maxWidth: '100%' } : { minWidth: 120, maxWidth: 280 })", '.constraintSize({ maxWidth: 250 })') }) },
    { name: 'Voice ≤480 单列断点被删', expect: /\[VOICE-CARD\]/,
      mutate: (d) => ({ ...d, voice: replaceOnce(d.voice, 'return this.viewWidth > 0 && this.viewWidth <= 480;', 'return false;') }) },
    { name: 'Timeline 选择钮圆角回退 Radius.S', expect: /\[TIMELINE-FIELDS\]/,
      mutate: (d) => ({ ...d, timeline: replaceOnce(d.timeline, '.height(34).padding({ left: 8, right: 8 }).borderRadius(Radius.M)', '.height(34).padding({ left: 8, right: 8 }).borderRadius(Radius.S)') }) },
    { name: 'Timeline 选择钮 systemMaterial 回归', expect: /\[TIMELINE-FIELDS\]/,
      mutate: (d) => ({ ...d, timeline: replaceOnce(d.timeline, ".border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })\n            .bindMenu(desktopSettingsChoiceMenu(this.languageOptions())", ".border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })\n            .systemMaterial(controlMaterial())\n            .bindMenu(desktopSettingsChoiceMenu(this.languageOptions())") }) },
    { name: 'Timeline 提醒输入宽高回退 112/36', expect: /\[TIMELINE-FIELDS\]/,
      mutate: (d) => ({ ...d, timeline: replaceOnce(d.timeline, "TextInput({ text: String(this.value('reminderIterations')) }).type(InputType.Number)\n            .width(88).height(34).key('desktopTimelineReminder')", "TextInput({ text: String(this.value('reminderIterations')) }).type(InputType.Number)\n            .width(112).height(36).key('desktopTimelineReminder')") }) },
    { name: 'Timeline TextArea 缺 padding16', expect: /\[TIMELINE-FIELDS\]/,
      mutate: (d) => ({ ...d, timeline: replaceOnce(d.timeline, '.fontSize(Fs.COMPACT).padding(16).borderRadius(Radius.M)', '.fontSize(Fs.COMPACT).borderRadius(Radius.M)') }) },
    { name: 'Timeline TextArea 缺 l1 描边', expect: /\[TIMELINE-FIELDS\]/,
      mutate: (d) => ({ ...d, timeline: replaceOnce(d.timeline, "      .backgroundColor($r('app.color.workspace_canvas'))\n      .border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })\n      .onChange((text: string): void => { if (text !== this.selectedPrompt())", "      .backgroundColor($r('app.color.workspace_canvas'))\n      .onChange((text: string): void => { if (text !== this.selectedPrompt())") }) },
    { name: 'Timeline 根外卡回归旧实色卡', expect: /\[TIMELINE-FIELDS\]/,
      mutate: (d) => ({ ...d, timeline: replaceOnce(d.timeline, ".key('desktopTimelineSettings').width('100%').padding({ top: 0, right: 0, bottom: 24, left: 0 })\n      .alignItems(HorizontalAlign.Start)", ".key('desktopTimelineSettings').width('100%').padding(16).borderRadius(Radius.M)\n      .backgroundColor($r('app.color.workspace_panel')).alignItems(HorizontalAlign.Start)") }) },
    { name: 'Timeline 根 padding 回退 16', expect: /\[TIMELINE-FIELDS\]/,
      mutate: (d) => ({ ...d, timeline: replaceOnce(d.timeline, ".key('desktopTimelineSettings').width('100%').padding({ top: 0, right: 0, bottom: 24, left: 0 })", ".key('desktopTimelineSettings').width('100%').padding(16)") }) },
    { name: '回归：CUA 焦点环被删', expect: /\[REGRESS\]/,
      mutate: (d) => ({ ...d, cua: d.cua.replace('.focusBox(desktopFocusBox()).focusOnTouch(false)', '').replace('.focusBox(desktopFocusBox()).focusOnTouch(false)', '').replace('.focusBox(desktopFocusBox()).focusOnTouch(false)', '').replace('.focusBox(desktopFocusBox()).focusOnTouch(false)', '') }) },
    { name: '回归：CoT 保存钮焦点环/保存 key 被删', expect: /\[REGRESS\]/,
      mutate: (d) => ({ ...d, cot: replaceOnce(d.cot, "key('desktopCotTranslationSave')", "key('desktopCotTranslationSaveX')") }) },
    { name: '回归：Voice 错误文案语义色回退', expect: /\[REGRESS\]/,
      mutate: (d) => ({ ...d, voice: replaceOnce(d.voice, "Text(this.configurationProblem).key('desktopVoiceConfigureError').fontSize(Fs.COMPACT)\n            .fontColor($r('sys.color.font_primary'))", "Text(this.configurationProblem).key('desktopVoiceConfigureError').fontSize(Fs.COMPACT)\n            .fontColor($r('app.color.workspace_status_error'))") }) },
    { name: '回归：Timeline 重置钮读屏描述被删', expect: /\[REGRESS\]/,
      mutate: (d) => ({ ...d, timeline: replaceOnce(d.timeline, "        .accessibilityDescription($r('app.string.desktop_timeline_task_prompt'))\n", '') }) },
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

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const data = load();
  const fails = judge(data);
  if (process.argv.includes('--self-test')) {
    if (fails.length > 0) {
      for (const fail of fails) console.error('FAIL ' + fail);
      console.error(`BASELINE FAIL ui-plugin-settings-r51：${fails.length} 条`);
      process.exitCode = 1;
    } else {
      process.exitCode = selfTest(data);
    }
  } else if (fails.length > 0) {
    for (const fail of fails) console.error('FAIL ' + fail);
    console.error(`FAIL ui-plugin-settings-r51：${fails.length} 条`);
    process.exitCode = 1;
  } else {
    console.log('PASS R51-9 官方插件设置页 UI 对齐（CUA 卡 r16/layer2/l4 + 行 80/分隔线/组4/apps padding；CoT 字段 r12/l4/bg-base；Voice r6/r10 透明卡/space12；Timeline 选择器·输入·TextArea r12/l1/bg-base；R59-2 根外卡移除/padding 0 0 24）');
  }
}