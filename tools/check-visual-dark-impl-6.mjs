// 第 11 轮任务 3 门禁：非插件/非无障碍独占文件的视觉 + 深色收口（R10-2 / R10-5）。
// 只读取源码与资源，不修改任何文件；--self-test 对关键锚点做变异并确认判红。
//
// 覆盖：
//   - color.json 亮暗：D10-02 删除 5 个无调用旧色键；新增 8 枚令牌精确值（报告行 hover 12% 五档、
//     timeline-line 50% 混色、success/warn 次色）且 base/dark 键集一致。
//   - sidebar_toggle.svg：亮 #353638 / 暗档 #EBEEF2（D10-01）。
//   - DesktopTimelinePane：报告行顺序（圆点→摘要→时长→chevron）、hover 12% 等级底覆盖层、
//     任务行 Tag 药丸/叶片环与对勾/行高 52 gap 6/连接线/缩进 23、子报告 details 折叠。
//   - DesktopTimelineProgressBar：blocked 固定 3px/6px 节距（stripeStops + 实测宽度）。
//   - DesktopTimelineOverview：标题行顶对齐 + % 前 1px。
//   - DesktopSchedulePane：未选页签 label-tertiary（R9-9 回归修正）、筛选页签 hover 底。
//   - DesktopAddModelProvider：分段钮 hover/禁用 0.4/160ms；DesktopModelProviderRemoval：三钮禁用 0.4。
//   - D10-05/06 SettingsPane、D10-09 spinner、D10-10 VoiceInput、D10-11 MarkdownImage、D10-13(部分)
//     WorkspaceSession spinner、D10-14 JobOutputText、D10-16 DelimitedPreview、FeedbackDialog 分类 chip。
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const D = 'entry/src/main/ets/desktop/';
const V = 'entry/src/main/ets/view/';
const FILES = {
  baseColor: 'entry/src/main/resources/base/element/color.json',
  darkColor: 'entry/src/main/resources/dark/element/color.json',
  baseToggle: 'entry/src/main/resources/base/media/sidebar_toggle.svg',
  darkToggle: 'entry/src/main/resources/dark/media/sidebar_toggle.svg',
  timeline: D + 'DesktopTimelinePane.ets',
  progress: D + 'DesktopTimelineProgressBar.ets',
  overview: D + 'DesktopTimelineOverview.ets',
  schedule: D + 'DesktopSchedulePane.ets',
  addProvider: V + 'DesktopAddModelProvider.ets',
  removal: V + 'DesktopModelProviderRemoval.ets',
  settings: V + 'SettingsPane.ets',
  sessionLog: D + 'DesktopSessionLogDialog.ets',
  dockChat: D + 'DesktopDockChatPane.ets',
  imagePreview: D + 'DesktopImageFilePreview.ets',
  workflow: D + 'DesktopWorkflowPane.ets',
  voice: D + 'DesktopVoiceInput.ets',
  markdownImage: D + 'DesktopMarkdownImage.ets',
  feedback: D + 'DesktopFeedbackDialog.ets',
  delimited: D + 'DesktopDelimitedPreview.ets',
  jobOutput: D + 'DesktopJobOutputText.ets',
  wsSearch: D + 'DesktopWorkspaceSearch.ets',
  workspace: 'entry/src/main/ets/pages/DesktopWorkspace.ets',
};

const REMOVED = ['desktop_error_background', 'desktop_approval_warning_background',
  'desktop_approval_warning_ink', 'desktop_approval_warning_border', 'desktop_terminal_agent_fill'];

// 亮 / 暗精确值（WebUI timeline.css:349 / :150 / ansi.ts:50 真源；color-mix 重算）。
const TOKENS = [
  ['desktop_timeline_report_level0_hover', '#EAF2FE', '#1C2432'],
  ['desktop_timeline_report_level1_hover', '#E4F8EC', '#172A20'],
  ['desktop_timeline_report_level2_hover', '#EFE7FD', '#272332'],
  ['desktop_timeline_report_level3_hover', '#FEF3E2', '#302516'],
  ['desktop_timeline_report_level4_hover', '#FDE3E3', '#301D1D'],
  ['desktop_timeline_line', '#855D6267', '#87D2D5D8'],
  ['desktop_state_success_secondary', '#4ED17E', '#4ED17E'],
  ['desktop_state_warn_secondary', '#F7AD31', '#F7AD31'],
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
function count(text, needle) {
  let n = 0;
  let at = 0;
  while ((at = text.indexOf(needle, at)) !== -1) { n += 1; at += needle.length; }
  return n;
}
function section(text, start, end) {
  const a = text.indexOf(start);
  if (a < 0) return '';
  const b = end ? text.indexOf(end, a + start.length) : -1;
  return b < 0 ? text.slice(a) : text.slice(a, b);
}

function judge(t) {
  const problems = [];
  const need = (key, needle, label) => {
    if (!t[key].includes(needle)) problems.push(`✗ ${key}: ${label}`);
  };
  const absent = (key, needle, label) => {
    if (t[key].includes(needle)) problems.push(`✗ ${key}: ${label}`);
  };
  const exact = (key, needle, expected, label) => {
    const got = count(t[key], needle);
    if (got !== expected) problems.push(`✗ ${key}: ${label}（出现 ${got} 次，应 ${expected} 次）`);
  };

  // ── A. 资源令牌 ────────────────────────────────────────────────────────────
  {
    const base = colorMap(t.baseColor, problems, FILES.baseColor);
    const dark = colorMap(t.darkColor, problems, FILES.darkColor);
    for (const key of REMOVED) {
      if (base.has(key)) problems.push(`✗ base color.json 仍残留无调用旧键 ${key}（D10-02）`);
      if (dark.has(key)) problems.push(`✗ dark color.json 仍残留无调用旧键 ${key}（D10-02）`);
    }
    for (const [name, light, night] of TOKENS) {
      if (!base.has(name)) problems.push(`✗ base ${name} 缺失`);
      else if (base.get(name) !== light.toUpperCase()) problems.push(`✗ base ${name}=${base.get(name)}，应为 ${light}`);
      if (!dark.has(name)) problems.push(`✗ dark ${name} 缺失`);
      else if (dark.get(name) !== night.toUpperCase()) problems.push(`✗ dark ${name}=${dark.get(name)}，应为 ${night}`);
    }
    if (base.size > 0 && dark.size > 0) {
      for (const name of base.keys()) if (!dark.has(name)) problems.push(`✗ dark 缺少与 base 同名的键 ${name}`);
      for (const name of dark.keys()) if (!base.has(name)) problems.push(`✗ base 缺少与 dark 同名的键 ${name}`);
    }
    for (const [key, expected] of [['baseToggle', '#353638'], ['darkToggle', '#EBEEF2']]) {
      if (!t[key]) { problems.push(`✗ 缺少 ${FILES[key]}`); continue; }
      if (count(t[key], `fill="${expected}"`) !== 2) {
        problems.push(`✗ ${key}: sidebar_toggle.svg 应有 2 个 fill="${expected}"（D10-01）`);
      }
    }
  }

  // ── B. TimelinePane：报告行 / 标签 / 任务树 / 子报告 ─────────────────────────
  {
    const body = section(t.timeline, 'private ReportLinkBody(', 'private ReportRow(');
    if (!body) problems.push('✗ timeline: 找不到 ReportLinkBody（锚点漂移？）');
    else {
      const dot = body.indexOf('Circle({ width: 6, height: 6 }).fill(this.levelColor(report.level))');
      const copy = body.indexOf('Text(report.progress[0] || $r(\'app.string.desktop_timeline_report_label\')).layoutWeight(1)');
      const dur = body.indexOf('Text(desktopTimelineDuration(report.end - report.start))');
      const chev = body.indexOf('Image($r(\'app.media.dsh_browser_chevron_right_outline\')).width(14).height(14)');
      if (!(dot >= 0 && copy > dot && dur > copy && chev > dur)) {
        problems.push('✗ timeline: 报告行顺序应为 圆点 → 摘要(layoutWeight 1) → 时长 → chevron（R10-2 #1）');
      }
      if (body.includes('this.time(report.end)')) problems.push('✗ timeline: 报告行时间不应再显示结束时刻');
      if (!body.includes('.onHover((hovered: boolean): void => {\n        if (hovered) { this.hoveredReport = report.id; }')) {
        problems.push('✗ timeline: 报告行缺 hover 状态接线（R10-2 #16）');
      }
      if (!body.includes('.hoverEffect(HoverEffect.None)')) problems.push('✗ timeline: 报告行 hover 应为 HoverEffect.None');
    }
    need('timeline', "this.hoveredReport === report.id ? this.levelHover(report.level) : this.levelBackground(report.level)", '报告行 hover 12% 等级底（R14 R-04/P-07：按钮自身换底）');
    need('timeline', 'private levelHover(level: number): Resource {', 'levelHover helper');
    for (const n of [0, 1, 2, 3, 4]) {
      need('timeline', `$r('app.color.desktop_timeline_report_level${n}_hover')`, `level${n} hover 令牌`);
    }
    absent('timeline', 'reportRowHeight', '不得残留共享 reportRowHeight 状态（R14 R-04/P-07）');
    absent('timeline', 'this.reportRowHeight = Number(area.height);', '报告行不得逐行 onAreaChange（R14 R-04/P-07）');
    // 任务行状态 Tag 药丸
    need('timeline', 'private taskStatusInk(status: string): Resource {', '任务行状态字色 helper');
    need('timeline', 'private taskStatusFill(status: string): ResourceColor {', '任务行状态底色 helper');
    need('timeline', "Text(desktopTimelineStatus(task.status)).fontSize(11).lineHeight(16)", '任务行 Tag 11/16');
    need('timeline', ".padding({ left: 6, right: 6 }).borderRadius(Radius.PILL)", '任务行 Tag 0 6 内距 + 999 药丸');
    need('timeline', "if (tone === 'warning') { return $r('app.color.desktop_surface_warn_tint'); }", 'Tag warning 12% warn');
    need('timeline', "return $r('app.color.composer_selector_fill');", 'Tag neutral bg-module-platform');
    // 叶片标记
    need('timeline', "Image($r('app.media.dsh_dock_check')).width(14).height(14).supportSvg2(true)", 'done 对勾 14');
    need('timeline', ".border({ width: 1, color: this.taskDotColor(task.status) })", '叶子空心环 1px 描边');
    need('timeline', "task.status === 'active' ? this.taskDotColor(task.status) : Color.Transparent", '仅 active 实心');
    need('timeline', "Image($r('app.media.dsh_browser_chevron_right_outline')).width(14).height(14).supportSvg2(true)", 'disclosure chevron 14');
    exact('timeline', '.width(20).height(28)', 2, 'disclosure/leaf 20×28');
    // 行高/间距/连接线
    need('timeline', 'Row({ space: 6 }) {\n        if (task.children > 0) {', '任务行 gap 6');
    need('timeline', '.constraintSize({ minHeight: 52 })', '任务行 minHeight 52');
    need('timeline', "$r('app.color.desktop_timeline_line')", '任务树连接线令牌');
    need('timeline', 'private taskIndentLevel(depth: number): number {', '任务树缩进 helper');
    need('timeline', 'DESKTOP_TL_TREE_CONTENT_BASE + this.taskIndentLevel(task.depth) * DESKTOP_TL_TREE_STEP', '每级 24.5px 缩进（4 + 24.5*depth，R14 V-01）');
    need('timeline', 'x: DESKTOP_TL_TREE_BRANCH_BASE + (this.taskIndentLevel(task.depth) - 1) * DESKTOP_TL_TREE_STEP, y: 26', '12px 横杈 top:26（12.5 + 24.5*(depth-1)，R14 V-01）');
    need('timeline', 'for (let index = 0; index < level; index++) { guides.push(index); }', '竖线仅嵌套层级 k=1..depth（R14 V-01）');
    need('timeline', "this.hoveredTask === task.id ? $r('app.color.desktop_surface_layer1') : Color.Transparent", '任务行 hover bg-layer-1');
    // 子报告 details
    need('timeline', ".key('desktopTimelineChildReportsToggle').constraintSize({ minHeight: 30 })", '子报告折叠摘要 h30');
    need('timeline', 'this.subReportsOpen = !this.subReportsOpen;', '子报告折叠状态切换');
    need('timeline', 'if (this.subReportsOpen) {', '子报告列表受折叠态控制');
    need('timeline', ".margin({ top: 16 }).padding({ top: 10 })\n            .border({ width: { top: 0.5 }, color: $r('app.color.desktop_hairline_l1') })", '子报告容器上分隔');
    need('timeline', 'List({ space: 8, scroller: this.scroll }) {', '报告详情正文 List 8px gap');
    need('timeline', "LazyForEach(this.reportListSource, (id: string): void => {\n                    ListItem() {\n                      if (this.report(id) !== undefined) { this.ReportRow(this.report(id)!, 'desktopTimelineReportChild-' + id) }\n                    }.width('100%')\n                  }, (id: string): string => this.reportRowKey(id))", '子报告列表 LazyForEach + 稳定 key');
    need('timeline', "@State private subReportsOpen: boolean = false;", '子报告默认折叠（R12-1 #2）');
  }

  // ── C. ProgressBar / Overview / Schedule / AddProvider / Removal ────────────
  {
    need('progress', ".linearGradient(id === 'blocked' ? { angle: 135, repeating: true, colors: this.stripeStops() } : undefined)", 'blocked 条带走 stripeStops');
    need('progress', "const length = Math.max(1, (this.stripeWidth + this.thickness) * Math.SQRT1_2);", '节距换算按渐变线长');
    need('progress', 'const half = Math.min(0.5, 3 / length);\n    const full = Math.min(1, 6 / length);', '固定 3px/6px');
    need('progress', "return [[stripe, 0], [stripe, half], [canvas, half], [canvas, full]];", 'stripeStops 返回');
    need('progress', "@State private stripeWidth: number = 0;", 'blocked 段实测宽度状态');
    absent('progress', '], 0.04],', '不得残留比例 stop 0.04');
    absent('progress', '], 0.08]', '不得残留比例 stop 0.08');

    need('overview', '.width(\'100%\').alignItems(VerticalAlign.Top).margin({ bottom: 16 })', '标题行顶对齐');
    need('overview', "Span('\\u200A').fontSize(16).accessibilityLevel('no') // 1px 间距（timeline.css:91）", '% 前 1px 间距');

    need('schedule', ".fontColor(selected ? $r('app.color.desktop_state_business_primary') : $r('sys.color.font_tertiary'))", '未选详情页签 label-tertiary');
    need('schedule', ".backgroundColor(this.filter === item || this.filterHover === item ?\n              $r('app.color.desktop_surface_hover') : Color.Transparent)", '筛选页签选中底 surface_hover');
    absent('schedule', 'sys.color.comp_background_tertiary', '不得残留系统 tertiary 底');

    need('addProvider', 'this.hoveredMode === key && this.modeEnabled(mode)', '分段钮 hover 字色');
    need('addProvider', '.opacity(this.modeEnabled(mode) ? 1 : 0.4)', '分段钮禁用 0.4');
    need('addProvider', '.animation({ duration: 160, curve: Curve.Ease })', '分段选中 160ms 过渡');
    need('addProvider', '}).hoverEffect(HoverEffect.None)', '分段钮关闭系统 hover');
    exact('removal', '.opacity(this.busy ? 0.4 : 1)', 2, '删除弹层 close/cancel 禁用 0.4');
    need('removal', '.opacity(!this.busy && host !== undefined ? 1 : 0.4)', '删除弹层 confirm 禁用 0.4');
  }

  // ── D. 深色残留收口（SettingsPane / spinner / VoiceInput / MarkdownImage / JobOutputText 等）──
  {
    need('settings', ".fontColor(this.section === key ? $r('sys.color.font_primary') : $r('sys.color.font_secondary'))", '页签选中 label-primary');
    need('settings', "$r('app.color.desktop_settings_nav_selected')", '页签选中底 nav_selected');
    absent('settings', 'HarmonyColor.ON_BRAND_TEXT', 'SettingsPane 不得残留 ON_BRAND_TEXT');
    absent('settings', 'sys.color.brand', 'SettingsPane 不得残留 sys.color.brand');
    need('settings', ".backgroundColor(this.useNativePluginFields() ? $r('app.color.desktop_surface_layer1') : Color.Transparent)", '分段指示块 bg-layer-1');
    need('settings', '.backgroundColor($r(\'app.color.desktop_surface_hover\'))', '分段轨道 interactive-bg-hover');

    for (const key of ['sessionLog', 'dockChat', 'imagePreview', 'workflow']) {
      absent(key, 'sys.color.brand', `${key} 转圈不得再用系统品牌蓝（D10-09）`);
      need(key, "$r('sys.color.font_tertiary')", `${key} 转圈 label-tertiary`);
    }
    absent('voice', 'sys.color.brand', 'VoiceInput 波形不得再用品牌蓝（D10-10）');
    need('voice', ".borderRadius(1).backgroundColor($r('sys.color.font_secondary'))", 'VoiceInput 波形 label-secondary');
    exact('markdownImage', "$r('app.color.desktop_state_business_primary')", 3, 'MarkdownImage 三处 link 色（D10-11）');
    absent('markdownImage', 'sys.color.brand', 'MarkdownImage 不得残留品牌蓝');
    need('feedback', ".backgroundColor(this.category === option.id ? $r('app.color.desktop_action_fill') :", '反馈分类选中底 action_fill');
    need('feedback', "$r('app.color.desktop_surface_label_primary_foreground') : $r('sys.color.font_primary'))", '反馈分类选中字反色前景');
    absent('feedback', 'sys.color.brand', 'FeedbackDialog 不得残留品牌蓝');
    need('delimited', ".border({ width: { right: this.pinnedColumns.length > 0 ? 0.5 : 0 }, color: $r('app.color.workspace_border') })", '表格固定列分隔走 workspace_border（D10-16）');
    need('delimited', ".border({ width: { bottom: 0.5 }, color: $r('app.color.workspace_border') })", '表格固定行分隔走 workspace_border（D10-16）');
    absent('delimited', "'#b5b5b5'", 'DelimitedPreview 不得残留 #b5b5b5');
    need('jobOutput', "case 'var(--dsw-alias-state-business-primary)': return $r('app.color.desktop_state_business_primary');", 'JobOutputText business 令牌');
    need('jobOutput', "case 'var(--dsw-alias-state-warn-secondary)': return $r('app.color.desktop_state_warn_secondary');", 'JobOutputText warn 次色令牌');
    need('jobOutput', "case 'var(--dsw-alias-state-success-secondary)': return $r('app.color.desktop_state_success_secondary');", 'JobOutputText success 次色令牌');
    need('jobOutput', "case 'var(--dsw-static-blue-400)': return '#60A5FA';", 'static-blue-400 设计平台原值');
    need('jobOutput', "case 'var(--dsw-static-blue-500)': return '#3B82F6';", 'static-blue-500 设计平台原值');
    need('jobOutput', "case 'var(--dsw-static-blue-600)': return '#2563EB';", 'static-blue-600 设计平台原值');
    absent('jobOutput', 'sys.color.brand', 'JobOutputText 不得残留品牌蓝');
    absent('jobOutput', 'sys.color.warning', 'JobOutputText 不得残留 sys.color.warning');
    need('wsSearch', "LoadingProgress().width(14).height(14).color($r('app.color.desktop_surface_label_tertiary'))", 'WorkspaceSearch 运行中转圈 label-tertiary');
    need('wsSearch', "return this.marker() === 'unread' ? $r('app.color.desktop_state_success_primary') :\n      $r('app.color.desktop_surface_label_tertiary');", 'WorkspaceSearch unread 标记 success_primary / tertiary');
    absent('wsSearch', 'sys.color.', 'WorkspaceSearch 不得残留 sys.color 系统色');
    need('wsSearch', "$r('app.color.desktop_state_error_primary')", 'WorkspaceSearch failed 标记 error_primary 保持');
    need('workspace', "LoadingProgress().width(13).height(13).color($r('sys.color.font_tertiary')).key('desktopSessionRunning-' + session.id)", '侧栏运行中会话转圈 label-tertiary');
  }

  return problems;
}

const texts = load();
const problems = judge(texts);
if (problems.length) {
  for (const p of problems) console.error(p);
  process.exit(1);
}
console.log('PASS R11-3 非插件视觉/深色收口（Timeline 报告行/任务树/子报告 + 条纹节距 + Schedule + AddProvider/Removal + D10 令牌/媒体）');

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
  const addColor = (text, name, value) => {
    const parsed = JSON.parse(text);
    parsed.color = [...parsed.color, { name, value }];
    return JSON.stringify(parsed, null, 2);
  };
  const mutations = [
    ['baseColor', (t) => addColor(t, 'desktop_error_background', '#1AB33232'), /base color\.json 仍残留无调用旧键 desktop_error_background/],
    ['darkColor', (t) => addColor(t, 'desktop_terminal_agent_fill', '#1A7397F7'), /dark color\.json 仍残留无调用旧键 desktop_terminal_agent_fill/],
    ['baseColor', (t) => dropColor(t, 'desktop_timeline_report_level0_hover'), /base desktop_timeline_report_level0_hover 缺失/],
    ['darkColor', (t) => setColor(t, 'desktop_timeline_report_level4_hover', '#301D1E'), /dark desktop_timeline_report_level4_hover/],
    ['baseColor', (t) => setColor(t, 'desktop_timeline_line', '#855D6268'), /base desktop_timeline_line/],
    ['darkColor', (t) => setColor(t, 'desktop_timeline_line', '#87D2D5D9'), /dark desktop_timeline_line/],
    ['baseColor', (t) => setColor(t, 'desktop_state_success_secondary', '#22C55E'), /base desktop_state_success_secondary/],
    ['darkColor', (t) => setColor(t, 'desktop_state_warn_secondary', '#F59E0B'), /dark desktop_state_warn_secondary/],
    ['baseColor', (t) => dropColor(t, 'desktop_timeline_line'), /dark 缺少与 base 同名的键|base desktop_timeline_line/],
    ['baseToggle', (t) => t.replace(/fill="#353638" fill-rule="evenodd"/, 'fill-rule="evenodd"'), /baseToggle: sidebar_toggle\.svg/],
    ['darkToggle', (t) => t.replace(/fill="#EBEEF2" d=/g, 'd='), /darkToggle: sidebar_toggle\.svg/],
    ['timeline', (t) => t.replace("Text(desktopTimelineDuration(report.end - report.start)).fontSize(DESKTOP_TL_REPORT_TIME_FONT)", "Text(this.time(report.end)).fontSize(DESKTOP_TL_REPORT_TIME_FONT)"), /报告行顺序|时间不应再显示/],
    ['timeline', (t) => t.replace("if (hovered) { this.hoveredReport = report.id; }", "if (hovered) { this.hoveredReport = ''; }"), /报告行缺 hover 状态接线/],
    ['timeline', (t) => t.replace("case 1: return $r('app.color.desktop_timeline_report_level1_hover');", "case 1: return $r('app.color.desktop_timeline_report_level1_background');"), /level1 hover 令牌/],
    ['timeline', (t) => t.replace("Text(desktopTimelineStatus(task.status)).fontSize(11).lineHeight(16)", "Text(desktopTimelineStatus(task.status)).fontSize(Fs.MICRO)"), /任务行 Tag 11\/16/],
    ['timeline', (t) => t.replace("if (tone === 'warning') { return $r('app.color.desktop_surface_warn_tint'); }", "if (tone === 'warning') { return $r('app.color.workspace_canvas'); }"), /Tag warning 12% warn/],
    ['timeline', (t) => t.replace("Image($r('app.media.dsh_dock_check')).width(14).height(14).supportSvg2(true)", "Image($r('app.media.dsh_dock_check')).width(12).height(12).supportSvg2(true)"), /done 对勾 14/],
    ['timeline', (t) => t.replace('Row({ space: 6 }) {\n        if (task.children > 0) {', 'Row({ space: 5 }) {\n        if (task.children > 0) {'), /任务行 gap 6/],
    ['timeline', (t) => t.replace('.constraintSize({ minHeight: 52 })', '.constraintSize({ minHeight: 38 })'), /任务行 minHeight 52/],
    ['timeline', (t) => t.replace('DESKTOP_TL_TREE_CONTENT_BASE + this.taskIndentLevel(task.depth) * DESKTOP_TL_TREE_STEP', 'this.taskIndentLevel(task.depth) * 10'), /每级 24.5px 缩进/],
    ['timeline', (t) => t.replace("this.hoveredTask === task.id ? $r('app.color.desktop_surface_layer1') : Color.Transparent", "Color.Transparent"), /任务行 hover bg-layer-1/],
    ['timeline', (t) => t.replace('this.subReportsOpen = !this.subReportsOpen;', 'this.subReportsOpen = true;'), /子报告折叠状态切换/],
    ['timeline', (t) => t.replace('DESKTOP_TL_TREE_CONTENT_BASE + this.taskIndentLevel(task.depth) * DESKTOP_TL_TREE_STEP', '8 + this.taskIndentLevel(task.depth) * 23'), /每级 24.5px 缩进/],
    ['timeline', (t) => t.replace('x: DESKTOP_TL_TREE_BRANCH_BASE + (this.taskIndentLevel(task.depth) - 1) * DESKTOP_TL_TREE_STEP, y: 26', 'x: DESKTOP_TL_TREE_BRANCH_BASE + this.taskIndentLevel(task.depth) * DESKTOP_TL_TREE_STEP, y: 26'), /12px 横杈 top:26/],
    ['timeline', (t) => t.replace('for (let index = 0; index < level; index++) { guides.push(index); }', 'for (let index = 0; index <= level; index++) { guides.push(index); }'), /竖线仅嵌套层级/],
    ['timeline', (t) => t.replace('this.hoveredReport === report.id ? this.levelHover(report.level) : this.levelBackground(report.level)', 'this.levelBackground(report.level)'), /报告行 hover 12% 等级底/],
    ['timeline', (t) => t.replace('@State private hoveredDetailBack: boolean = false;', '@State private hoveredDetailBack: boolean = false;\n  @State private reportRowHeight: number = 0;'), /不得残留共享 reportRowHeight/],
    ['timeline', (t) => t.replace("@State private subReportsOpen: boolean = false;", "@State private subReportsOpen: boolean = true;"), /子报告默认折叠/],
    ['timeline', (t) => t.replace("LazyForEach(this.reportListSource, (id: string): void => {\n                    ListItem() {\n                      if (this.report(id) !== undefined) { this.ReportRow(this.report(id)!, 'desktopTimelineReportChild-' + id) }\n                    }.width('100%')\n                  }, (id: string): string => this.reportRowKey(id))", 'ForEach(report.children'), /子报告列表 LazyForEach/],
    ['progress', (t) => t.replace('const half = Math.min(0.5, 3 / length);', 'const half = 0.04;'), /固定 3px\/6px/],
    ['progress', (t) => t.replace('return [[stripe, 0], [stripe, half], [canvas, half], [canvas, full]];', 'return [[stripe, 0], [stripe, 0.04], [canvas, 0.04], [canvas, 0.08]];'), /stripeStops 返回|不得残留比例 stop/],
    ['progress', (t) => t.replace('colors: this.stripeStops()', 'colors: []'), /blocked 条带走 stripeStops/],
    ['overview', (t) => t.replace(".width('100%').alignItems(VerticalAlign.Top).margin({ bottom: 16 })", ".width('100%').margin({ bottom: 16 })"), /标题行顶对齐/],
    ['overview', (t) => t.replace("Span('\\u200A').fontSize(16).accessibilityLevel('no') // 1px 间距（timeline.css:91）\n          ", ''), /% 前 1px 间距/],
    ['schedule', (t) => t.replace(".fontColor(selected ? $r('app.color.desktop_state_business_primary') : $r('sys.color.font_tertiary'))", ".fontColor(selected ? $r('app.color.desktop_state_business_primary') : $r('sys.color.font_secondary'))"), /未选详情页签 label-tertiary/],
    ['schedule', (t) => t.replace(".backgroundColor(this.filter === item || this.filterHover === item ?\n              $r('app.color.desktop_surface_hover') : Color.Transparent)", ".backgroundColor(this.filter === item ? $r('sys.color.comp_background_tertiary') : Color.Transparent)"), /筛选页签选中底|不得残留系统 tertiary 底/],
    ['addProvider', (t) => t.replace('this.hoveredMode === key && this.modeEnabled(mode)', 'false'), /分段钮 hover 字色/],
    ['addProvider', (t) => t.replace('.opacity(this.modeEnabled(mode) ? 1 : 0.4)', ''), /分段钮禁用 0\.4/],
    ['addProvider', (t) => t.replace('.animation({ duration: 160, curve: Curve.Ease })', ''), /分段选中 160ms 过渡/],
    ['removal', (t) => t.replace('.opacity(this.busy ? 0.4 : 1)', '', 1), /删除弹层 close\/cancel 禁用 0\.4/],
    ['removal', (t) => t.replace('.opacity(!this.busy && host !== undefined ? 1 : 0.4)', ''), /删除弹层 confirm 禁用 0\.4/],
    ['settings', (t) => t.replace("$r('app.color.desktop_settings_nav_selected')", "$r('sys.color.brand')"), /页签选中底 nav_selected|不得残留 sys\.color\.brand/],
    ['settings', (t) => t.replace("$r('app.color.desktop_surface_layer1') : Color.Transparent)", "Color.Transparent : Color.Transparent)"), /分段指示块 bg-layer-1/],
    ['sessionLog', (t) => t.replace("$r('sys.color.font_tertiary')", "$r('sys.color.brand')"), /sessionLog 转圈不得再用系统品牌蓝|sessionLog 转圈 label-tertiary/],
    ['voice', (t) => t.replace(".borderRadius(1).backgroundColor($r('sys.color.font_secondary'))", ".borderRadius(1).backgroundColor($r('sys.color.brand'))"), /VoiceInput 波形/],
    ['markdownImage', (t) => t.replace("$r('app.color.desktop_state_business_primary')", "$r('sys.color.brand')"), /MarkdownImage 三处 link 色|不得残留品牌蓝/],
    ['feedback', (t) => t.replace(".backgroundColor(this.category === option.id ? $r('app.color.desktop_action_fill') :", ".backgroundColor(this.category === option.id ? $r('sys.color.brand') :"), /反馈分类选中底|不得残留品牌蓝/],
    ['delimited', (t) => t.replace(".border({ width: { bottom: 0.5 }, color: $r('app.color.workspace_border') })", ".border({ width: { bottom: 0.5 }, color: '#b5b5b5' })"), /表格固定列\/行分隔|不得残留 #b5b5b5/],
    ['jobOutput', (t) => t.replace("case 'var(--dsw-alias-state-business-primary)': return $r('app.color.desktop_state_business_primary');", "case 'var(--dsw-alias-state-business-primary)': return $r('sys.color.brand');"), /JobOutputText business 令牌|不得残留品牌蓝/],
    ['jobOutput', (t) => t.replace("case 'var(--dsw-alias-state-warn-secondary)': return $r('app.color.desktop_state_warn_secondary');", "case 'var(--dsw-alias-state-warn-secondary)': return $r('sys.color.warning');"), /JobOutputText warn 次色令牌|不得残留 sys\.color\.warning/],
    ['jobOutput', (t) => t.replace("return '#60A5FA';", "return '#6C85FF';"), /static-blue-400 设计平台原值/],
    ['wsSearch', (t) => t.replace("$r('app.color.desktop_state_success_primary') :", "$r('sys.color.brand') :"), /WorkspaceSearch unread 标记|不得残留 sys\.color/],
    ['workspace', (t) => t.replace("LoadingProgress().width(13).height(13).color($r('sys.color.font_tertiary')).key('desktopSessionRunning-' + session.id)", "LoadingProgress().width(13).height(13).color($r('sys.color.brand')).key('desktopSessionRunning-' + session.id)"), /侧栏运行中会话转圈 label-tertiary/],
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