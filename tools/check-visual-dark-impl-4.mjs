// 第 9 轮任务 9 门禁：需新增/调整 token 的时间轴混色、旧错误色与日程主按钮视觉/暗色收口。
// 只读取源码与资源，不修改任何文件；--self-test 对关键锚点做变异并确认判红。
//
// 覆盖：
//   - color.json base/dark：workspace_status_error 取 state-error-primary；时间轴 3%/6%/30%/8%/22%/70%
//     混色令牌亮暗精确值；desktop_action_fill 在 R10-1 收口为 primary 黑/白（亮 #0F1115 / 暗 #F9FAFB），
//     DesktopPluginAddMenu 消费者前景改 desktop_surface_label_primary_foreground。
//   - DesktopTimelinePane.ets：done 点 70% 混色令牌、优先级 8% 圆角底与 P0–P3 字色、
//     报告行 6% 等级底 + 30% 等级描边（保留 R9-2 几何/focusBox/id）。
//   - DesktopTimelineOverview.ets：概览卡 3% 状态底（retired Tag 保持无底）。
//   - DesktopTimelineProgressBar.ets：blocked 22% 条纹第一色 + bg-base 第二色。
//   - DesktopSchedulePane.ets：主按钮黑/白填充 + 反色前景 + hover，保留沉浸材质创建。
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ETS = 'entry/src/main/ets/desktop/';
const FILES = {
  pane: ETS + 'DesktopTimelinePane.ets',
  overview: ETS + 'DesktopTimelineOverview.ets',
  progress: ETS + 'DesktopTimelineProgressBar.ets',
  schedule: ETS + 'DesktopSchedulePane.ets',
  pluginAdd: ETS + 'DesktopPluginAddMenu.ets',
  base: 'entry/src/main/resources/base/element/color.json',
  dark: 'entry/src/main/resources/dark/element/color.json',
};

// 亮 / 暗精确值（color-mix in srgb 与 CSS 真源逐项换算，见 report.md）。
const TOKENS = [
  ['workspace_status_error', '#EC1313', '#F25A5A'],
  ['desktop_timeline_done_status', '#1C8F48', '#62D58D'],
  ['desktop_timeline_blocked_stripe', '#DCDDDE', '#3E3F41'],
  ['desktop_timeline_overview_active_background', '#F9FBFE', '#18191E'],
  ['desktop_timeline_overview_done_background', '#F8FDFA', '#151A19'],
  ['desktop_timeline_overview_blocked_background', '#FFFCF8', '#1C1917'],
  ['desktop_timeline_overview_neutral_background', '#FAFAFB', '#1B1B1D'],
  ['desktop_timeline_report_level0_background', '#F4F9FF', '#181D25'],
  ['desktop_timeline_report_level1_background', '#F2FCF5', '#16201B'],
  ['desktop_timeline_report_level2_background', '#F7F3FE', '#1E1C25'],
  ['desktop_timeline_report_level3_background', '#FEF9F0', '#221D16'],
  ['desktop_timeline_report_level4_background', '#FEF1F1', '#22191B'],
  ['desktop_timeline_report_level0_border', '#544787E3', '#5762A0F9'],
  ['desktop_timeline_report_level1_border', '#541FB456', '#573DCC71'],
  ['desktop_timeline_report_level2_border', '#547235D9', '#57B299FB'],
  ['desktop_timeline_report_level3_border', '#54E0910A', '#57F6AA28'],
  ['desktop_timeline_report_level4_border', '#54D81111', '#57F46E6E'],
  ['desktop_timeline_priority_error_background', '#14EC1313', '#14F25A5A'],
  ['desktop_timeline_priority_warn_background', '#14F59E0B', '#14F59E0B'],
  ['desktop_timeline_priority_business_background', '#144176E6', '#147AAAFF'],
  ['desktop_timeline_priority_secondary_background', '#1461666B', '#14CFD3D6'],
];

function read(rel) {
  const abs = join(ROOT, rel);
  return existsSync(abs) ? readFileSync(abs, 'utf8').replace(/\r\n/g, '\n') : '';
}
function load() {
  const texts = {};
  for (const key of Object.keys(FILES)) texts[key] = read(FILES[key]);
  return texts;
}
function colorMap(text, problems, label) {
  const map = new Map();
  if (!text) { problems.push(`✗ 缺少资源文件 ${label}`); return map; }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    problems.push(`✗ ${label} 不是合法 JSON：${err.message}`);
    return map;
  }
  for (const row of parsed?.color ?? []) {
    if (row && typeof row.name === 'string' && typeof row.value === 'string') {
      if (map.has(row.name)) problems.push(`✗ ${label} 中 ${row.name} 重复定义`);
      map.set(row.name, row.value.toUpperCase());
    }
  }
  return map;
}

function judge(t) {
  const problems = [];
  const need = (key, needle, label) => {
    if (!t[key].includes(needle)) problems.push(`✗ ${key}: ${label}`);
  };
  const absent = (key, needle, label) => {
    if (t[key].includes(needle)) problems.push(`✗ ${key}: ${label}`);
  };

  // ── A. 资源：新/改令牌亮暗精确值，base/dark 同名对称 ───────────────────────────
  {
    const base = colorMap(t.base, problems, FILES.base);
    const dark = colorMap(t.dark, problems, FILES.dark);
    for (const [name, b, d] of TOKENS) {
      if (base.get(name) !== b) problems.push(`✗ base ${name} 期望 ${b}，实际 ${base.get(name) ?? '缺失'}`);
      if (dark.get(name) !== d) problems.push(`✗ dark ${name} 期望 ${d}，实际 ${dark.get(name) ?? '缺失'}`);
    }
    // R10-1：desktop_action_fill 收口为 WebUI primary 黑/白（button-primary-fill：亮 #0F1115 / 暗 #F9FAFB）。
    for (const [label, map] of [['base', base], ['dark', dark]]) {
      const want = label === 'base' ? '#0F1115' : '#F9FAFB';
      if (map.get('desktop_action_fill') !== want) {
        problems.push(`✗ ${label} desktop_action_fill 应取 primary 黑/白 ${want}（R10-1 主按钮收口）`);
      }
    }
    if (!t.pluginAdd.includes("actionButtonMaterial($r('app.color.desktop_action_fill'))")) {
      problems.push('✗ pluginAdd: 插件加号按钮消费者锚点丢失');
    }
    need('pluginAdd', ".fontColor($r('app.color.desktop_surface_label_primary_foreground'))",
      '插件加号按钮文字改反色前景');
    absent('pluginAdd', 'HarmonyColor.ON_BRAND_TEXT', '插件加号按钮不得残留品牌白字');
  }

  // ── B. TimelinePane：done 点 / 优先级 8% 底 / 报告行 6% 底与 30% 描边 ───────────
  {
    need('pane', "if (status === 'done') { return $r('app.color.desktop_timeline_done_status'); }", 'done 点 70% 混色令牌');
    need('pane', "if (status === 'active') { return $r('app.color.desktop_state_business_primary'); }", 'active 点 business-primary');
    need('pane', "if (status === 'blocked') { return $r('app.color.desktop_state_warn_primary'); }", 'blocked 点 warn-primary');
    absent('pane', 'sys.color.brand', 'TimelinePane 不得残留 sys.color.brand');

    need('pane', "if (head === 'P0') { return $r('app.color.desktop_state_error_primary'); }", 'P0 字色 error-primary');
    need('pane', "if (head === 'P1') { return $r('app.color.desktop_state_warn_primary'); }", 'P1 字色 warn-primary');
    need('pane', "if (head === 'P2') { return $r('app.color.desktop_state_business_primary'); }", 'P2 字色 business-primary');
    need('pane', "return $r('app.color.desktop_surface_label_secondary');", 'P3/缺省字色 label-secondary');
    need('pane', "if (head === 'P0') { return $r('app.color.desktop_timeline_priority_error_background'); }", 'P0 8% 底');
    need('pane', "if (head === 'P1') { return $r('app.color.desktop_timeline_priority_warn_background'); }", 'P1 8% 底');
    need('pane', "if (head === 'P2') { return $r('app.color.desktop_timeline_priority_business_background'); }", 'P2 8% 底');
    need('pane', "return $r('app.color.desktop_timeline_priority_secondary_background');", 'P3/缺省 8% 底');
    need('pane', ".fontWeight(FontWeight.Medium).lineHeight(14.3) // token-exempt: WebUI .timeline-priority-badge line-height 1.3 (11*1.3)", '优先级 11*1.3 行高');
    need('pane', ".padding({ left: 5, right: 5, top: 1, bottom: 1 }).borderRadius(4) // token-exempt: WebUI .timeline-priority-badge 1px 5px / 4px",
      '优先级 p1/5 r4');
    need('pane', ".backgroundColor(this.taskPriorityBackground(task.priority))", '优先级 8% currentColor 底');
    absent('pane', '.fontColor(this.taskPriorityColor(task.priority)) }', '优先级不得回退无底色单行');

    for (let level = 1; level <= 4; level += 1) {
      need('pane', `case ${level}: return $r('app.color.desktop_timeline_report_level${level}_background');`, `报告行 level${level} 6% 底映射`);
    }
    need('pane', "default: return $r('app.color.desktop_timeline_report_level0_background');", '报告行 level0/缺省 6% 底映射');
    for (let level = 1; level <= 4; level += 1) {
      need('pane', `case ${level}: return $r('app.color.desktop_timeline_report_level${level}_border');`, `报告行 level${level} 30% 描边映射`);
    }
    need('pane', "default: return $r('app.color.desktop_timeline_report_level0_border');", '报告行 level0/缺省 30% 描边映射');
    need('pane', "this.hoveredReport === report.id ? this.levelHover(report.level) : this.levelBackground(report.level)", '报告行 6% 等级底调用（R14 R-04/P-07）');
    need('pane', ".borderWidth({ left: 3, top: 0.5, right: 0.5, bottom: 0.5 })\n      .borderColor({ left: this.levelColor(report.level), top: this.levelBorder(report.level),\n        right: this.levelBorder(report.level), bottom: this.levelBorder(report.level) })",
      '报告行左 3px 等级竖条 + 其余 0.5 30% 等级描边');
    // R9-2 几何/focusBox/id 不回退
    need('pane', ".width('100%').constraintSize({ minHeight: 38 }).padding(0).borderRadius(Radius.M).key(key).id(key)", '报告行 r12/minHeight/id 保持');
    need('pane', ".padding({ left: 10, right: 10, top: 8, bottom: 8 })", '报告行 8/10 内距保持');
    need('pane', "import { dialogMaterial } from 'platform';", 'TimelinePane dialogMaterial 保留');
  }

  // ── C. TimelineOverview：概览卡 3% 状态底 ──────────────────────────────────────
  {
    need('overview', "if (status === 'active') { return $r('app.color.desktop_timeline_overview_active_background'); }", '概览 active 3% 底');
    need('overview', "if (status === 'done') { return $r('app.color.desktop_timeline_overview_done_background'); }", '概览 done 3% 底');
    need('overview', "if (status === 'blocked') { return $r('app.color.desktop_timeline_overview_blocked_background'); }", '概览 blocked 3% 底');
    need('overview', "return $r('app.color.desktop_timeline_overview_neutral_background');", '概览 pending/paused/retired 3% 底');
    need('overview', ".backgroundColor(this.statusBackground())", '概览卡根 3% 状态底');
    // 既有 Tag（10%/12% 实底）与描边/圆角不回退
    need('overview', "if (status === 'retired') { return Color.Transparent; }", 'retired Tag 无底保持');
    need('overview', "if (status === 'blocked') { return $r('app.color.desktop_surface_warn_tint'); }", 'Tag warn 底保持');
    need('overview', ".alignItems(HorizontalAlign.Start).borderRadius(Radius.M)", '卡圆角 12 保持');
    need('overview', ".border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })", '卡描边 border-l1 保持');
  }

  // ── D. TimelineProgressBar：blocked 22% 条纹 ──────────────────────────────────
  {
    need('progress', "if (this.status === 'done') { return $r('app.color.workspace_timeline_done'); }", '非分段 done 保持');
    need('progress', "if (this.status === 'active') { return $r('app.color.desktop_state_business_primary'); }", '非分段 active 保持');
    need('progress', "if (this.status === 'blocked') { return $r('app.color.desktop_state_warn_primary'); }", '非分段 blocked 保持');
    need('progress', ".linearGradient(id === 'blocked' ? { angle: 135, repeating: true, colors: this.stripeStops() } : undefined)",
      'blocked 条纹 22% 混色第一色 + bg-base 第二色（stripeStops 固定 3px/6px）');
    need('progress', "const stripe: ResourceColor = $r('app.color.desktop_timeline_blocked_stripe');\n    const canvas: ResourceColor = $r('app.color.workspace_canvas');",
      'stripeStops 两色令牌');
    absent('progress', "const stripe: ResourceColor = $r('app.color.workspace_panel')", 'blocked 条纹不得回退 workspace_panel');
    need('progress', ".backgroundColor($r('app.color.desktop_surface_layer1'))", '轨道 bg-layer-1 保持');
    need('progress', ".border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })", '轨道描边保持');
    need('progress', "this.Segment('pending', this.parts.pending.fraction, $r('app.color.workspace_canvas'))", 'pending bg-base 保持');
  }

  // ── E. SchedulePane：主按钮黑/白填充 + 反色前景 + hover（R17 起为 WebUI `.createGroup` split 两段） ──
  {
    need('schedule', "this.createMaterial = actionButtonMaterial($r('app.color.desktop_surface_label_primary'));", '主按钮沉浸材质取黑/白填充');
    need('schedule', "this.createMoreMaterial = actionButtonMaterial($r('app.color.desktop_surface_label_primary'));", '箭头钮沉浸材质取黑/白填充');
    need('schedule', "@State private createHovered: boolean = false;", '主按钮 hover 状态');
    need('schedule', "@State private createMoreHovered: boolean = false;", '箭头钮 hover 状态');
    need('schedule', "Image($r('app.media.dsh_reference_menu_plus_inverse')).width(13).height(13).supportSvg2(true)\n            .colorFilter($r('app.color.desktop_surface_label_primary_foreground')).accessibilityLevel('no')",
      '加号图标反色前景（colorFilter 保留描边）');
    need('schedule', "Text($r('app.string.desktop_schedule_creation_new')).fontSize(Fs.COMPACT)\n            .fontColor($r('app.color.desktop_surface_label_primary_foreground'))",
      '主按钮文字反色前景');
    need('schedule', "Image($r('app.media.dsh_queue_chevron_down_outline_inverse')).width(12).height(12).supportSvg2(true)\n              .colorFilter($r('app.color.desktop_surface_label_primary_foreground'))",
      '箭头图标反色前景（colorFilter 保留描边）');
    need('schedule', ".backgroundColor(this.createHovered ? $r('app.color.desktop_approval_primary_hover')\n          : $r('app.color.desktop_surface_label_primary'))",
      '主按钮 fill/hover 黑/白');
    need('schedule', ".backgroundColor(this.createMoreHovered ? $r('app.color.desktop_approval_primary_hover')\n          : $r('app.color.desktop_surface_label_primary'))",
      '箭头钮 fill/hover 黑/白');
    need('schedule', ".onHover((hovered: boolean): void => { this.createHovered = hovered; })\n        .systemMaterial(this.createMaterial)", '主按钮 hover 与材质保留');
    need('schedule', ".onHover((hovered: boolean): void => { this.createMoreHovered = hovered; })\n        .systemMaterial(this.createMoreMaterial)", '箭头钮 hover 与材质保留');
    // WebUI `.headerAction.createPrimary`：32 高 / padding 0 12 / 左上左下 radius-md(12)、右内角 0。
    need('schedule', ".key('desktopScheduleNew').height(32).padding({ left: 12, right: 12 })\n        .borderRadius({ topLeft: Radius.M, bottomLeft: Radius.M, topRight: 0, bottomRight: 0 })",
      '主按钮几何/key（split 左段圆角 12/12/0/0）');
    // WebUI `.createMore`：32×32 / padding 0 / 左内角 0、右侧 radius-md(12)。
    need('schedule', ".key('desktopScheduleNewMore').width(32).height(32).padding(0)\n        .borderRadius({ topLeft: 0, bottomLeft: 0, topRight: Radius.M, bottomRight: Radius.M })",
      '箭头钮几何/key（split 右段 32×32、圆角 0/0/12/12）');
    // WebUI `.createMore` border-left: 0.5px color-mix(label-primary-foreground 30%, transparent)。
    need('schedule', "Row().width(0.5).height(32).backgroundColor($r('app.color.desktop_surface_label_primary_foreground'))\n            .opacity(0.3).accessibilityLevel('no')",
      'split 中间 0.5px 30% 分隔线');
    need('schedule', ".systemMaterial(this.createMaterial)\n        .enabled(!this.busy && !this.draftBusy)\n        .focusBox(desktopFocusBox()).focusOnTouch(false)", '主按钮 enabled 与焦点环保留');
    need('schedule', ".systemMaterial(this.createMoreMaterial)\n        .enabled(!this.busy && !this.draftBusy)\n        .focusBox(desktopFocusBox()).focusOnTouch(false)", '箭头钮 enabled 与焦点环保留');
    need('schedule', ".bindMenu(this.createMenuOpen, this.CreationMenu, this.createMenuOptions())\n        .onClick((): void => { this.createMenuOpen = !this.createMenuOpen; })",
      '箭头钮独立菜单命中区（开合 toggle）');
    need('schedule', ".onClick((): void => { this.openDraft($r('app.string.desktop_schedule_creation_create_prompt')); })",
      '主按钮直接新建');
    absent('schedule', 'createButtonWidth', 'SchedulePane 不得回退到整颗按钮命中区宽度分流');
    absent('schedule', 'desktop_action_fill', 'SchedulePane 不得再消费旧系统蓝 desktop_action_fill');
    absent('schedule', 'HarmonyColor.ON_BRAND_TEXT', 'SchedulePane 主按钮不得残留品牌白字');
    // R9-2 D8-19 页签不回退
    // R12-1 #8：选中底线保持 2px 圆角 Row + offset y1，不再用流布局 Divider（原会把文字顶到 13px）。
    need('schedule', "if (selected) {\n          Row().width('100%').height(2).borderRadius(2)",
      '日程页签选中底线保持');
    need('schedule', ".backgroundColor($r('app.color.desktop_state_business_primary')).offset({ y: 1 })",
      '日程页签选中底线色/外探保持');
  }

  return problems;
}

const texts = load();
const problems = judge(texts);
if (problems.length) {
  for (const p of problems) console.error(p);
  process.exit(1);
}
console.log('PASS R9 视觉令牌收口（时间轴 3%/6%/30%/8%/22%/70% 混色 + workspace_status_error + 日程主按钮）');

if (process.argv.includes('--self-test')) {
  const setColor = (text, name, value) => {
    const parsed = JSON.parse(text);
    parsed.color = parsed.color.map((row) => (row.name === name ? { ...row, value } : row));
    return JSON.stringify(parsed, null, 2);
  };
  const dropColor = (text, name) => {
    const parsed = JSON.parse(text);
    parsed.color = parsed.color.filter((row) => row.name !== name);
    return JSON.stringify(parsed, null, 2);
  };
  const mutations = [
    ['base', (t) => setColor(t, 'workspace_status_error', '#B33232'), /base workspace_status_error/],
    ['dark', (t) => setColor(t, 'workspace_status_error', '#FF9794'), /dark workspace_status_error/],
    ['base', (t) => setColor(t, 'desktop_timeline_done_status', '#1C8F49'), /base desktop_timeline_done_status/],
    ['dark', (t) => setColor(t, 'desktop_timeline_done_status', '#63D58D'), /dark desktop_timeline_done_status/],
    ['base', (t) => dropColor(t, 'desktop_timeline_blocked_stripe'), /base desktop_timeline_blocked_stripe.*缺失/],
    ['dark', (t) => setColor(t, 'desktop_timeline_blocked_stripe', '#2D2D2E'), /dark desktop_timeline_blocked_stripe/],
    ['base', (t) => setColor(t, 'desktop_timeline_overview_active_background', '#FFFFFF'), /base desktop_timeline_overview_active_background/],
    ['dark', (t) => setColor(t, 'desktop_timeline_overview_neutral_background', '#151517'), /dark desktop_timeline_overview_neutral_background/],
    ['base', (t) => setColor(t, 'desktop_timeline_report_level3_background', '#FFFFFF'), /base desktop_timeline_report_level3_background/],
    ['dark', (t) => setColor(t, 'desktop_timeline_report_level2_border', '#547235D9'), /dark desktop_timeline_report_level2_border/],
    ['dark', (t) => dropColor(t, 'desktop_timeline_priority_secondary_background'), /dark desktop_timeline_priority_secondary_background.*缺失/],
    ['base', (t) => setColor(t, 'desktop_action_fill', '#E60A59F7'), /desktop_action_fill 应取 primary/],
    ['pluginAdd', (t) => t.replace("Text($r('app.string.desktop_plugin_install_add')).fontSize(Fs.COMPACT).lineHeight(20)\n              .fontColor($r('app.color.desktop_surface_label_primary_foreground'))", "Text($r('app.string.desktop_plugin_install_add')).fontSize(Fs.COMPACT).lineHeight(20)\n              .fontColor(HarmonyColor.ON_BRAND_TEXT)"), /插件加号按钮/],
    ['pane', (t) => t.replace("if (status === 'done') { return $r('app.color.desktop_timeline_done_status'); }", "if (status === 'done') { return $r('sys.color.brand'); }"), /done 点|不得残留 sys\.color\.brand/],
    ['pane', (t) => t.replace("return $r('app.color.desktop_timeline_priority_business_background');", "return $r('app.color.desktop_state_business_primary');"), /P2 8% 底/],
    ['pane', (t) => t.replace(".backgroundColor(this.taskPriorityBackground(task.priority))", ''), /优先级 8% currentColor 底/],
    ['pane', (t) => t.replace(".padding({ left: 5, right: 5, top: 1, bottom: 1 }).borderRadius(4) // token-exempt: WebUI .timeline-priority-badge 1px 5px / 4px", '.padding(0)'), /优先级 p1\/5 r4/],
    ['pane', (t) => t.replace("this.hoveredReport === report.id ? this.levelHover(report.level) : this.levelBackground(report.level)", "this.levelBackground(report.level)"), /报告行 6% 等级底/],
    ['pane', (t) => t.replace("top: this.levelBorder(report.level)", "top: $r('app.color.desktop_hairline_l1')"), /30% 等级描边|30% 等级 0\.5 描边/],
    ['pane', (t) => t.replace("if (status === 'done') { return $r('app.color.desktop_timeline_done_status'); }", "if (status === 'done') { return $r('app.color.desktop_state_success_primary'); }"), /done 点/],
    ['overview', (t) => t.replace(".backgroundColor(this.statusBackground())", ''), /概览卡根 3% 状态底/],
    ['overview', (t) => t.replace("if (status === 'retired') { return Color.Transparent; }", "if (status === 'retired') { return $r('app.color.desktop_timeline_overview_neutral_background'); }"), /retired Tag 无底/],
    ['progress', (t) => t.replace("const stripe: ResourceColor = $r('app.color.desktop_timeline_blocked_stripe');", "const stripe: ResourceColor = $r('app.color.workspace_panel');"), /blocked 条纹/],
    ['schedule', (t) => t.replace("actionButtonMaterial($r('app.color.desktop_surface_label_primary'))", "actionButtonMaterial($r('app.color.desktop_action_fill'))"), /沉浸材质/],
    ['schedule', (t) => t.replace(".fontColor($r('app.color.desktop_surface_label_primary_foreground'))", ".fontColor(HarmonyColor.ON_BRAND_TEXT)"), /反色前景|品牌白字/],
    ['schedule', (t) => t.replace(".onHover((hovered: boolean): void => { this.createHovered = hovered; })", ''), /hover 与材质/],
    ['schedule', (t) => t.replace(".enabled(!this.busy && !this.draftBusy)\n        .focusBox(desktopFocusBox()).focusOnTouch(false)", '.enabled(!this.busy && !this.draftBusy)'), /主按钮 enabled 与焦点环/],
    ['schedule', (t) => t.replace('.borderRadius({ topLeft: Radius.M, bottomLeft: Radius.M, topRight: 0, bottomRight: 0 })', '.borderRadius(Radius.M)'), /主按钮几何/],
    ['schedule', (t) => t.replace('.borderRadius({ topLeft: 0, bottomLeft: 0, topRight: Radius.M, bottomRight: Radius.M })', '.borderRadius(Radius.M)'), /箭头钮几何/],
    ['schedule', (t) => t.replace("Row().width(0.5).height(32).backgroundColor($r('app.color.desktop_surface_label_primary_foreground'))\n            .opacity(0.3).accessibilityLevel('no')", "Row().width(0.5).height(32).backgroundColor($r('app.color.desktop_surface_label_primary_foreground')).accessibilityLevel('no')"), /分隔线/],
  ];
  let missed = 0;
  for (const [key, mutate, expect] of mutations) {
    const mutated = { ...texts, [key]: mutate(texts[key]) };
    if (mutated[key] === texts[key]) {
      console.error(`✗ 自检：变异锚点未命中（${key}）`);
      missed += 1;
      continue;
    }
    if (!judge(mutated).some((p) => expect.test(p))) {
      console.error(`✗ 自检：变异体未判红（${key} ${expect}）`);
      missed += 1;
    }
  }
  if (missed > 0) process.exit(3);
  console.log(`自检通过：${mutations.length} 个变异体全部判红。`);
}