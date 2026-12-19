#!/usr/bin/env node
/**
 * R59-2 门禁（R54-3 审计 R2-05）：DesktopTimelineSettings 根外卡对齐 WebUI。
 *
 * 受检文件（仅这 1 个）：
 *   entry/src/main/ets/desktop/DesktopTimelineSettings.ets
 *
 * WebUI 真源：`@deepseek-ai/dsh-timeline/src/client/timeline.css`
 *   :281 `.timeline-settings{container-type:inline-size;height:auto;overflow:visible;padding:0 0 24px}`
 *   :284 `.timeline-settings h2{font-size:16px;font-weight:500;margin:0}`
 *   :285 `.timeline-settings h3{font-size:14px;font-weight:500;margin:0 0 12px}`
 *   :286 `.timeline-settings-section{padding-block:20px;border-top:0.5px solid var(--dsw-alias-border-l1)}`
 *   :287 `.timeline-settings-section>h2{margin-block-end:16px}`
 *   :282 `.timeline-page-header{margin-block:0 16px}`
 *
 * 标签：
 *   [ROOT]     根容器不得再有实色外卡：无 `.padding(16)`、无 `.borderRadius(...)`、无
 *               `workspace_panel` 底/任何 backgroundColor；根 key/宽度保留。
 *   [PADDING]  根 padding 0 0 24（top/right 0、bottom 24、left 0）；section 顶 padding 20、
 *               首段 header 下 16（space10+margin6）、其余段间上 20（space10+margin10）、
 *               h2 下 16（space10+margin6）、h3 下 12（space10+margin2）。
 *   [H2]       header h2 与 4 个 section h2 均 16/500（Fs.TITLE_S + FontWeight.Medium）；
 *              不得回退 Fs.TITLE_M(18)。
 *   [H3]       提示词编辑区 h3 14/500（Fs.SECONDARY + lineHeight22 + Medium）。
 *   [SECTION]  4 段均有 0.5 desktop_hairline_l1 top 分隔线（general / taskTracking / reports /
 *               taskPrompt），且 taskPrompt 为独立 section。
 *   [FIELDS]   R51 F18 控件对齐不回退：选择钮×2 h34/r12/l1/bg-base/pad8；提醒输入 w88/h34/r12/
 *               l1/bg-base/pad 7 8；提示词 TextArea×2 r12/l1/bg-base/pad16；周期数字输入
 *               r12/l1/bg-base；Toggle 材质保留 1 处。
 *   [FUNC]     异步读写/校验/保存可用条件/冲突/播报链路不回退（load/save/discard/SETTINGS_*）。
 *   [REGRESS]  控件/行高/状态/焦点/a11y/关键 key 旧回归不回退。
 *
 * 用法：
 *   node tools/check-ui-timeline-root-r59.mjs
 *   node tools/check-ui-timeline-root-r59.mjs --self-test
 *
 * 退出码：0 通过；1 基线判定失败；2 前置缺失；3 自检臂失败。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILE = 'entry/src/main/ets/desktop/DesktopTimelineSettings.ets';

const ROOT_CLOSE = ".key('desktopTimelineSettings').width('100%').padding({ top: 0, right: 0, bottom: 24, left: 0 })\n      .alignItems(HorizontalAlign.Start)";
const SECTION_BORDER = ".border({ width: { top: 0.5 }, color: $r('app.color.desktop_hairline_l1') })";
const SECTION_GENERAL = "Text($r('app.string.desktop_timeline_general')).fontSize(Fs.TITLE_S).fontWeight(FontWeight.Medium).width('100%').padding({ top: 20 }).margin({ top: 6, bottom: 6 }).border({ width: { top: 0.5 }, color: $r('app.color.desktop_hairline_l1') })";
const SECTION_TRACKING = "Text($r('app.string.desktop_timeline_task_tracking')).fontSize(Fs.TITLE_S).fontWeight(FontWeight.Medium).width('100%').padding({ top: 20 }).margin({ top: 10, bottom: 6 }).border({ width: { top: 0.5 }, color: $r('app.color.desktop_hairline_l1') })";
const SECTION_REPORTS = "Text($r('app.string.desktop_timeline_reports')).fontSize(Fs.TITLE_S).fontWeight(FontWeight.Medium).width('100%').padding({ top: 20 }).margin({ top: 10, bottom: 6 }).border({ width: { top: 0.5 }, color: $r('app.color.desktop_hairline_l1') })";
const SECTION_TASK_ROW_END = "}.width('100%').padding({ top: 20 }).margin({ top: 10, bottom: 6 }).border({ width: { top: 0.5 }, color: $r('app.color.desktop_hairline_l1') })";
const TL_SELECT = ".height(34).padding({ left: 8, right: 8 }).borderRadius(Radius.M)\n            .backgroundColor($r('app.color.workspace_canvas'))\n            .border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })";
const TL_REMINDER = ".width(88).height(34).key('desktopTimelineReminder').enabled(this.canEdit())";
const TL_REMINDER_STYLE = ".fontSize(Fs.COMPACT).padding({ top: 7, bottom: 7, left: 8, right: 8 })\n            .borderRadius(Radius.M).backgroundColor($r('app.color.workspace_canvas'))\n            .border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })";
const TL_TEXTAREA = ".fontSize(Fs.COMPACT).padding(16).borderRadius(Radius.M)\n      .backgroundColor($r('app.color.workspace_canvas'))\n      .border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })";
const TL_PERIOD_INPUT = ".fontSize(Fs.COMPACT).padding({ left: 4, right: 4 }).borderRadius(Radius.M)\n        .backgroundColor($r('app.color.workspace_canvas'))\n        .border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })";

function load() {
  const abs = join(ROOT, FILE);
  if (!existsSync(abs)) throw new Error(`缺少受检文件：${FILE}`);
  return { timeline: readFileSync(abs, 'utf8').replace(/\r\n/g, '\n') };
}

function count(text, needle) {
  if (!needle) return 0;
  let n = 0;
  let at = text.indexOf(needle);
  while (at >= 0) {
    n += 1;
    at = text.indexOf(needle, at + needle.length);
  }
  return n;
}

function replaceOnce(text, needle, replacement, label) {
  const at = text.indexOf(needle);
  if (at < 0) throw new Error(`self-test 锚点未命中（${label}）：${needle.slice(0, 90)}`);
  if (text.indexOf(needle, at + needle.length) >= 0) {
    throw new Error(`self-test 锚点不唯一（${label}）：${needle.slice(0, 90)}`);
  }
  return text.slice(0, at) + replacement + text.slice(at + needle.length);
}

function lineOf(text, needle) {
  const at = text.indexOf(needle);
  if (at < 0) return '';
  const from = text.lastIndexOf('\n', at) + 1;
  const to = text.indexOf('\n', at);
  return text.slice(from, to < 0 ? text.length : to);
}

export function judge(data) {
  const timeline = String(data?.timeline ?? '');
  const fails = [];
  const need = (area, ok, msg) => { if (!ok) fails.push(`[${area}] ${msg}`); };

  // ── ROOT：无实色外卡 / 无圆角 / 无 workspace_panel ─────────────────────────────────────────
  const rootAt = timeline.indexOf('build() {');
  const rootCloseAt = timeline.indexOf(".key('desktopTimelineSettings')");
  need('ROOT', rootAt >= 0 && rootCloseAt > rootAt, '找不到根 build()/desktopTimelineSettings 闭合行');
  const rootTail = timeline.slice(Math.max(0, rootCloseAt));
  const rootLine = lineOf(timeline, ".key('desktopTimelineSettings')");
  need('ROOT', rootLine.includes(".key('desktopTimelineSettings').width('100%')"),
    '根容器应保留 desktopTimelineSettings key 与 width 100%');
  need('ROOT', !rootTail.includes('.borderRadius('), '根外卡不得再有 borderRadius（对齐 .timeline-settings 无外卡）');
  need('ROOT', !rootTail.includes('.backgroundColor('), '根外卡不得再有 backgroundColor 实色底');
  need('ROOT', !rootTail.includes('workspace_panel'), '根外卡不得再引用 workspace_panel');
  need('ROOT', !rootTail.includes('.padding(16)'), '根外卡不得再保留 padding(16)');
  need('ROOT', count(timeline, 'workspace_panel') === 0, '整个 Timeline 设置文件不得残留 workspace_panel');

  // ── PADDING：根 padding 0 0 24 + section 间距 ─────────────────────────────────────────────
  need('PADDING', rootLine.includes(".key('desktopTimelineSettings').width('100%').padding({ top: 0, right: 0, bottom: 24, left: 0 })"),
    '根 padding 应为 0 0 24（top/right 0、bottom 24、left 0，对齐 timeline.css:281）');
  need('PADDING', count(timeline, '.padding({ top: 20 })') === 4,
    '4 个 section（general/taskTracking/reports/taskPrompt）均应 padding-top 20（padding-block:20px）');
  need('PADDING', count(timeline, '.margin({ top: 6, bottom: 6 })') === 1,
    '首段 h2 应在 header 下 16（Column space10 + margin-top 6）');
  need('PADDING', count(timeline, '.margin({ top: 10, bottom: 6 })') === 3,
    '其余 3 段 h2 应距上一段内容 20（Column space10 + margin-top 10）且 h2 下 16（space10 + margin-bottom 6）');
  need('PADDING', timeline.includes(".width('100%').margin({ bottom: 2 })") &&
    timeline.includes('lineHeight(22).fontWeight(FontWeight.Medium).layoutWeight(1)'),
  '提示词 h3 下应 12（space10 + margin-bottom 2）');

  // ── H2：16/500（Fs.TITLE_S = 16, Medium = 500）────────────────────────────────────────────
  need('H2', timeline.includes("Text($r('app.string.desktop_timeline_settings')).fontSize(Fs.TITLE_S).fontWeight(FontWeight.Medium)"),
    'Timeline 设置 header h2 应为 16/500（Fs.TITLE_S + Medium）');
  need('H2', !timeline.includes('Fs.TITLE_M'), '不得残留 Fs.TITLE_M(18) 旧标题字号');
  const h2Needles = [
    ["desktop_timeline_general", '通用'],
    ["desktop_timeline_task_tracking", '任务进度管理'],
    ["desktop_timeline_reports", '进度报告'],
    ["desktop_timeline_task_prompt", '任务提示词'],
  ];
  for (const [key, label] of h2Needles) {
    const re = new RegExp(`Text\\(\\$r\\('app\\.string\\.${key}'\\)\\)\\.fontSize\\(Fs\\.TITLE_S\\)\\.fontWeight\\(FontWeight\\.Medium\\)`);
    need('H2', re.test(timeline), `${label} section h2 应为 16/500（Fs.TITLE_S + Medium）`);
  }

  // ── H3：14/500（Fs.SECONDARY = 14, Medium = 500）──────────────────────────────────────────
  need('H3', /Text\(this\.level < 0 \? \$r\('app\.string\.desktop_timeline_global_prompt'\) : \$r\('app\.string\.desktop_timeline_level_prompt'\)\)\s*\n\s*\.fontSize\(Fs\.SECONDARY\)\.lineHeight\(22\)\.fontWeight\(FontWeight\.Medium\)/.test(timeline),
    '提示词编辑区 h3 应为 14/500（Fs.SECONDARY + Medium + lineHeight22）');

  // ── SECTION：4 段 0.5 desktop_hairline_l1 top 分隔 ───────────────────────────────────────
  need('SECTION', count(timeline, SECTION_BORDER) === 4,
    '4 个 section 均应 0.5 desktop_hairline_l1 top 分隔线（timeline.css:286 border-top）');
  need('SECTION', timeline.includes(SECTION_GENERAL), 'general section 顶分隔/20 padding/16 间距不匹配');
  need('SECTION', timeline.includes(SECTION_TRACKING), 'taskTracking section 顶分隔/20 padding/间距不匹配');
  need('SECTION', timeline.includes(SECTION_REPORTS), 'reports section 顶分隔/20 padding/间距不匹配');
  need('SECTION', timeline.includes(SECTION_TASK_ROW_END), 'taskPrompt 应为独立 section（顶分隔/20 padding/间距）');

  // ── FIELDS：R51 F18 控件对齐不回退 ───────────────────────────────────────────────────────
  need('FIELDS', count(timeline, TL_SELECT) >= 2,
    '语言/小数选择钮应保持 h34 + 左右 pad8 + r12 + bg-base + 0.5 border-l1（2 处）');
  need('FIELDS', timeline.includes(TL_REMINDER) && timeline.includes(TL_REMINDER_STYLE),
    '提醒次数输入应保持 w88/h34/r12/l1/bg-base/pad 7 8');
  need('FIELDS', count(timeline, TL_TEXTAREA) === 2,
    '两个提示词 TextArea 应保持 r12/l1/bg-base/padding16');
  need('FIELDS', timeline.includes(TL_PERIOD_INPUT),
    '周期数字输入应保持 r12/l1/bg-base（左右 pad4）');
  need('FIELDS', count(timeline, 'systemMaterial(controlMaterial())') === 1,
    '仅 Toggle 保留 systemMaterial，选择钮不得回退材质');

  // ── FUNC：异步读写 / 校验 / 冲突 / 播报链路 ───────────────────────────────────────────────
  need('FUNC', timeline.includes('private async load(): Promise<void>') &&
    timeline.includes('this.host?.call(SETTINGS_DESCRIBE_ENDPOINT)') &&
    timeline.includes('private async save(): Promise<void>') &&
    timeline.includes('host.call(SETTINGS_MUTATE_ENDPOINT, { \'ns\': DESKTOP_TIMELINE_NS,') &&
    timeline.includes("'expectedRevision': document.revision, 'ops': desktopPluginPathOps(changes, DESKTOP_TIMELINE_NS) })") &&
    timeline.includes('private discard(): void {'),
  'Timeline 设置异步 describe/mutate/discard 读写链路回退');
  need('FUNC', timeline.includes('private saveEnabled(): boolean {\n    return this.canEdit() && this.dirty() && this.valid() && !this.conflict;\n  }') &&
    timeline.includes('private canEdit(): boolean { return this.document !== undefined && this.writable && !this.reading && !this.saving; }') &&
    timeline.includes('private valid(): boolean {') && timeline.includes('private dirty(): boolean {'),
  'Timeline 保存可用条件/可编辑/校验/脏检查回退');
  need('FUNC', timeline.includes("new accessibility.EventInfo('announceForAccessibilityNotInterrupt'") &&
    timeline.includes('this.announce(message);') &&
    timeline.includes('@State @Watch(\'feedbackChanged\') private conflict: boolean = false;'),
  'Timeline 错误/冲突/保存态动态播报链路回退');

  // ── REGRESS：控件/行高/状态/焦点/a11y/关键 key 旧回归 ───────────────────────────────────
  need('REGRESS', count(timeline, 'focusBox(desktopFocusBox())') >= 12 && count(timeline, 'focusOnTouch(false)') >= 12,
    '12 个按钮焦点环/焦点不随触摸回退');
  const keys = [
    'desktopTimelineSave', 'desktopTimelineDiscard', 'desktopTimelineAddPeriod',
    'desktopTimelineSelectGlobal', 'desktopTimelineResetSummaryPrompt', 'desktopTimelineResetTaskPrompt',
    'desktopTimelineSetting-', 'desktopTimelineLanguage', 'desktopTimelineDecimals',
    'desktopTimelineReminder', 'desktopTimelineSummaryPrompt', 'desktopTimelineTaskPrompt',
    'desktopTimelinePeriod-', 'desktopTimelinePeriodUnit-', 'desktopTimelineSelectLevel-',
    'desktopTimelineRemovePeriod-',
  ];
  for (const key of keys) need('REGRESS', timeline.includes(key), `关键 key 丢失：${key}`);
  need('REGRESS', count(timeline, ".height(112).width('100%')") === 2 &&
    timeline.includes('maxLength(TIMELINE_PROMPT_LIMIT)'),
  '两个提示词 TextArea 高度 112/宽度 100%/长度限制回退');
  need('REGRESS', timeline.includes(".key('desktopTimelineSave').enabled(this.saveEnabled())\n            .height(36)") &&
    timeline.includes(".key('desktopTimelineDiscard').enabled(!this.saving && !this.reading)\n            .height(36)"),
  '保存/放弃按钮可用态或 h36 回退');
  need('REGRESS', timeline.includes(".accessibilityText($r('app.string.desktop_timeline_task_prompt'))") &&
    timeline.includes(".accessibilityText($r('app.string.desktop_timeline_reminder'))") &&
    timeline.includes(".accessibilityDescription($r('app.string.desktop_timeline_language'))") &&
    timeline.includes(".accessibilityDescription($r('app.string.desktop_timeline_decimals'))"),
  '提醒/提示词/语言/小数可访问名回退');
  need('REGRESS', timeline.includes('private languageOptions(): DesktopSettingsChoiceItem[]') &&
    timeline.includes('private decimalOptions(): DesktopSettingsChoiceItem[]') &&
    timeline.includes('private onPeriodText(id: number, text: string): void') &&
    timeline.includes('private addPeriod(): void') && timeline.includes('private removePeriod(id: number): void') &&
    timeline.includes('private changeUnit(id: number, hour: boolean): void'),
  '语言/小数选项与周期增删改链路回退');
  need('REGRESS', timeline.includes(".width('100%').constraintSize({ minHeight: 52 }).padding({ left: 12, right: 12 }).borderRadius(Radius.M)") &&
    timeline.includes('width: 1.5, style: BorderStyle.Dashed,') &&
    timeline.includes('this.hoveredAddPeriod = hovered && this.canEdit() && this.canAddPeriod();'),
  'add-level 按钮全宽 minHeight52 / 1.5 dashed / 受控 hover 回退');
  need('REGRESS', timeline.includes("if (this.reading) { LoadingProgress().width(22).height(22).color($r('sys.color.font_tertiary')) }") &&
    timeline.includes("if (this.conflict) {") && timeline.includes("key('desktopTimelineConflict')") &&
    timeline.includes("key('desktopTimelineSaved')") && timeline.includes("if (!this.writable) { Text($r('app.string.desktop_timeline_readonly')).fontSize(Fs.COMPACT) }"),
  'reading/conflict/saved/readonly 状态分支回退');

  return fails;
}

function selfTest(data) {
  const arms = [
    {
      name: 'ROOT 恢复实色外卡（padding16/r12/workspace_panel）',
      expect: /\[ROOT\]/,
      mutate: (d) => ({ timeline: replaceOnce(d.timeline, ROOT_CLOSE,
        ".key('desktopTimelineSettings').width('100%').padding(16).borderRadius(Radius.M)\n      .backgroundColor($r('app.color.workspace_panel')).alignItems(HorizontalAlign.Start)",
        'root card') }),
    },
    {
      name: 'PADDING 根 padding 回退 16',
      expect: /\[PADDING\]/,
      mutate: (d) => ({ timeline: replaceOnce(d.timeline, ROOT_CLOSE,
        ".key('desktopTimelineSettings').width('100%').padding(16)\n      .alignItems(HorizontalAlign.Start)",
        'root padding') }),
    },
    {
      name: 'ROOT 根圆角回退 r12',
      expect: /\[ROOT\]/,
      mutate: (d) => ({ timeline: replaceOnce(d.timeline, ROOT_CLOSE,
        ".key('desktopTimelineSettings').width('100%').padding({ top: 0, right: 0, bottom: 24, left: 0 }).borderRadius(Radius.M)\n      .alignItems(HorizontalAlign.Start)",
        'root radius') }),
    },
    {
      name: 'ROOT 根底色回退 workspace_panel',
      expect: /\[ROOT\]/,
      mutate: (d) => ({ timeline: replaceOnce(d.timeline, ROOT_CLOSE,
        ".key('desktopTimelineSettings').width('100%').padding({ top: 0, right: 0, bottom: 24, left: 0 })\n      .backgroundColor($r('app.color.workspace_panel')).alignItems(HorizontalAlign.Start)",
        'root bg') }),
    },
    {
      name: 'H2 header 回退 18（Fs.TITLE_M）',
      expect: /\[H2\]/,
      mutate: (d) => ({ timeline: replaceOnce(d.timeline,
        "Text($r('app.string.desktop_timeline_settings')).fontSize(Fs.TITLE_S).fontWeight(FontWeight.Medium)",
        "Text($r('app.string.desktop_timeline_settings')).fontSize(Fs.TITLE_M).fontWeight(FontWeight.Medium)",
        'header h2') }),
    },
    {
      name: 'H2 general section 回退 14',
      expect: /\[H2\]/,
      mutate: (d) => ({ timeline: replaceOnce(d.timeline,
        "Text($r('app.string.desktop_timeline_general')).fontSize(Fs.TITLE_S)",
        "Text($r('app.string.desktop_timeline_general')).fontSize(Fs.SECONDARY)",
        'general h2') }),
    },
    {
      name: 'H2 taskPrompt section 回退 14',
      expect: /\[H2\]/,
      mutate: (d) => ({ timeline: replaceOnce(d.timeline,
        "Text($r('app.string.desktop_timeline_task_prompt')).fontSize(Fs.TITLE_S)",
        "Text($r('app.string.desktop_timeline_task_prompt')).fontSize(Fs.SECONDARY)",
        'task h2') }),
    },
    {
      name: 'H3 提示词标题回退 13',
      expect: /\[H3\]/,
      mutate: (d) => ({ timeline: replaceOnce(d.timeline,
        '.fontSize(Fs.SECONDARY).lineHeight(22).fontWeight(FontWeight.Medium).layoutWeight(1)',
        '.fontSize(Fs.COMPACT).lineHeight(22).fontWeight(FontWeight.Medium).layoutWeight(1)',
        'prompt h3') }),
    },
    {
      name: 'SECTION general 分隔线被删',
      expect: /\[SECTION\]/,
      mutate: (d) => ({ timeline: replaceOnce(d.timeline, SECTION_GENERAL,
        SECTION_GENERAL.replace(SECTION_BORDER, ''), 'general border') }),
    },
    {
      name: 'SECTION 分隔线颜色回退 l2',
      expect: /\[SECTION\]/,
      mutate: (d) => ({ timeline: replaceOnce(d.timeline, SECTION_GENERAL,
        SECTION_GENERAL.replace('desktop_hairline_l1', 'desktop_hairline_l2'), 'section l2') }),
    },
    {
      name: 'SECTION padding-top 回退 12',
      expect: /\[SECTION\]/,
      mutate: (d) => ({ timeline: replaceOnce(d.timeline, SECTION_TRACKING,
        SECTION_TRACKING.replace('.padding({ top: 20 })', '.padding({ top: 12 })'), 'section pad') }),
    },
    {
      name: 'SECTION taskPrompt 独立段被删',
      expect: /\[SECTION\]/,
      mutate: (d) => ({ timeline: replaceOnce(d.timeline, SECTION_TASK_ROW_END,
        "}.width('100%').margin({ bottom: 6 })", 'task section') }),
    },
    {
      name: 'FIELDS 选择钮圆角回退 Radius.S',
      expect: /\[FIELDS\]/,
      mutate: (d) => ({ timeline: d.timeline.split('.height(34).padding({ left: 8, right: 8 }).borderRadius(Radius.M)')
        .join('.height(34).padding({ left: 8, right: 8 }).borderRadius(Radius.S)') }),
    },
    {
      name: 'FIELDS TextArea padding16 丢失',
      expect: /\[FIELDS\]/,
      mutate: (d) => ({ timeline: d.timeline.split('.fontSize(Fs.COMPACT).padding(16).borderRadius(Radius.M)')
        .join('.fontSize(Fs.COMPACT).borderRadius(Radius.M)') }),
    },
    {
      name: 'FIELDS Toggle systemMaterial 被删',
      expect: /\[FIELDS\]/,
      mutate: (d) => ({ timeline: replaceOnce(d.timeline, '.systemMaterial(controlMaterial())', '', 'toggle material') }),
    },
    {
      name: 'FUNC saveEnabled 条件被简化',
      expect: /\[FUNC\]/,
      mutate: (d) => ({ timeline: replaceOnce(d.timeline,
        'return this.canEdit() && this.dirty() && this.valid() && !this.conflict;',
        'return true;', 'save enabled') }),
    },
    {
      name: 'FUNC 动态播报被删',
      expect: /\[FUNC\]/,
      mutate: (d) => ({ timeline: replaceOnce(d.timeline, 'this.announce(message);', '', 'announce call') }),
    },
    {
      name: 'REGRESS 提示词 TextArea 高度回退 96',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ timeline: d.timeline.split(".height(112).width('100%')")
        .join(".height(96).width('100%')") }),
    },
    {
      name: 'REGRESS 保存 key 被改',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ timeline: replaceOnce(d.timeline, "'desktopTimelineSave'", "'desktopTimelineSaveX'", 'save key') }),
    },
    {
      name: 'REGRESS 焦点环全被删',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ timeline: d.timeline.replace(/\.focusBox\(desktopFocusBox\(\)\)/g, '') }),
    },
    {
      name: 'REGRESS 任务提示词读屏名被删',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ timeline: replaceOnce(d.timeline,
        ".accessibilityText($r('app.string.desktop_timeline_task_prompt'))", '', 'task a11y') }),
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
    const changed = mutated.timeline !== data.timeline;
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
    console.error(`FAIL R59-2 Timeline 根对齐：${fails.length} 条违规`);
    process.exit(1);
  }
  if (process.argv.includes('--self-test')) {
    process.exit(selfTest(data));
  }
  console.log('PASS R59-2 Timeline 根对齐：无外卡/r12/workspace_panel、padding 0 0 24、h2 16/500、h3 14/500、4 段 0.5 l1 分隔 + 控件/功能回归');
}