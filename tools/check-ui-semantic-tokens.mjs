#!/usr/bin/env node
// 共享语义令牌门禁（2026-12-16 任务 M）：
// 钉住三枚对齐 WebUI 的共享语义令牌在 base/dark 两档的取值，缺项/错值/重复定义判红。
// 真源：随包 WebUI design-platform.css
//   - state-business-primary：:280（亮 deepseek-500）/ :435（暗 deepseek-400）
//   - label-primary-dimmed：:259（亮 neutral-bluish-950）/ :414（暗 neutral-bluish-100）
//   - label-primary-foreground：:260（亮 neutral-bluish-00）/ :415（暗 neutral-bluish-1000）
//   - state-error-background（错误提示底色）：Browser.module.css:218-224
//     `.failure background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 8%, transparent)`，
//     由 design-platform.css:291/:446 state-error-primary 推导（亮 red-600 8% / 暗 red-400 8%）。
//   - state-error-secondary：design-platform.css:292/:447 指向 static-red-400（:79/:165 rgb(242,90,90) = #F25A5A，亮暗同值）。
//     消费点：dsh-client-ui-primitives/src/client/ansi.ts:50（ANSI 255,85,85）/ DesktopJobOutputText.ets outputColor。
//   - state-warn-primary：design-platform.css:298/:453 指向 static-amber-500（:7/:93 rgb(245,158,11) = #F59E0B，亮暗同值）。
//     消费点：StateDot.module.css:21-23 warning 态 / CordisRunRow、Tag、DiscoverSection 等图标、圆点、边框强调。
//   - state-warn-label：design-platform.css:297/:452 指向 static-amber-600（:8/:94 rgb(221,134,41) = #DD8629，亮暗同值）。
//     消费点：CordisRunRow 状态文本、ScheduleCatalogAction.metadataOverdue、PluginManagerPage 文案警告等文本警告。
//   - label-deep-diving：design-platform.css:254（亮 deepseek-500 70% + blue-950）/ :409（暗 deepseek-450 55% + neutral-bluish-400）。
//     消费点：ChatView.module.css:258-265 运行态文字与鲸鱼图标；原生令牌 desktop_chat_running_label。
// 消费参考：Button.module.css:36-39 `.primary` color: var(--dsw-alias-label-primary-foreground)。
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RESOURCE_FILES = {
  baseColor: 'entry/src/main/resources/base/element/color.json',
  darkColor: 'entry/src/main/resources/dark/element/color.json',
  baseSurface: 'entry/src/main/resources/base/element/desktop_surface_tokens.json',
  darkSurface: 'entry/src/main/resources/dark/element/desktop_surface_tokens.json',
  jobOutputText: 'entry/src/main/ets/desktop/DesktopJobOutputText.ets',
};
const JOB_OLD = 'workspace_status_error';
const JOB_STALE_COMMENT = '仓库暂无对应令牌';
const EXPECTED = [
  ['desktop_state_business_primary', '#4176E6', '#7AAAFF',
    'design-platform.css:280,435 state-business-primary（亮 deepseek-500 rgb(65,118,230) / 暗 deepseek-400 rgb(122,170,255)）'],
  ['desktop_surface_label_primary_dimmed', '#151517', '#EBEEF2',
    'design-platform.css:259,414 label-primary-dimmed（亮 neutral-bluish-950 rgb(21,21,23) / 暗 neutral-bluish-100 rgb(235,238,242)）'],
  ['desktop_surface_label_primary_foreground', '#FFFFFF', '#0F1115',
    'design-platform.css:260,415 label-primary-foreground（亮 neutral-bluish-00 rgb(255,255,255) / 暗 neutral-bluish-1000 rgb(15,17,21)）'],
  ['desktop_state_error_background', '#14EC1313', '#14F25A5A',
    'Browser.module.css:218-224 .failure 底色 = color-mix(state-error-primary 8%, transparent)（亮 red-600 #EC1313 8% / 暗 red-400 #F25A5A 8%）'],
  ['desktop_state_error_secondary', '#F25A5A', '#F25A5A',
    'design-platform.css:292,447 state-error-secondary = static-red-400（:79,:165 rgb(242,90,90) = #F25A5A，亮暗同值；ansi.ts:50）'],
  ['desktop_state_success_primary', '#22C55E', '#22C55E',
    'design-platform.css:294,449 state-success-primary = static-green-500（:36,:122 rgb(34,197,94) = #22C55E，亮暗同值；StateDot.module.css:17-19 done 态）'],
  ['desktop_state_warn_primary', '#F59E0B', '#F59E0B',
    'design-platform.css:298,453 state-warn-primary = static-amber-500（:7,:93 rgb(245,158,11) = #F59E0B，亮暗同值；StateDot.module.css:21-23 warning 态）'],
  ['desktop_state_warn_label', '#DD8629', '#DD8629',
    'design-platform.css:297,452 state-warn-label = static-amber-600（:8,:94 rgb(221,134,41) = #DD8629，亮暗同值；CordisRunRow.module.css:73 等文本警告）'],
  ['desktop_state_business_background', '#1A4176E6', '#1A7AAAFF',
    'Tag.module.css:38-41 / PluginManagerPage.module.css:2023-2026 versionGlyph info：state-business-primary 10% tint（亮 deepseek-500 rgb(65,118,230) 10% = #1A4176E6 / 暗 deepseek-400 rgb(122,170,255) 10% = #1A7AAAFF）'],
  ['desktop_state_success_background', '#1A22C55E', '#1A22C55E',
    'Tag.module.css:32-35 / PluginManagerPage.module.css:2028-2031 versionGlyph success：state-success-primary 10% tint = static-green-500 rgb(34,197,94) 10% = #1A22C55E（亮暗同值）'],
  ['appearance_selected_fill', '#EBEEF2', '#43454A',
    'design-platform.css:191,346 appearance-selected-fill → button-ghost-active-fill（亮 neutral-bluish-100 rgb(235,238,242) = #EBEEF2 / 暗 neutral-bluish-750 rgb(67,69,74) = #43454A；AppearanceRow.module.css:57-60 主题卡选中底）'],
  ['appearance_selected_border', '#61666B', '#979DA6',
    'design-platform.css:192,347 appearance-selected-border（亮 neutral-bluish-700 rgb(97,102,107) = #61666B / 暗 neutral-bluish-500 rgb(151,157,166) = #979DA6；AppearanceRow.module.css:57-60 主题卡选中 0.5px 描边）'],
  ['appearance_stepper_chip', '#BFFFFFFF', '#BF232324',
    'FontSizeRow.module.css:125 箭头 chip 底 bg-layer-1 75%：亮 #FFFFFF 75%（alpha BF）/ 暗 design-platform.css:237 neutral-bluish-875 rgb(35,35,36) #232324 75%（alpha BF）'],
  ['desktop_chat_running_label', '#345EBA', '#7D9ADE',
    'design-platform.css:254,409 label-deep-diving：亮 color-mix(deepseek-500 rgb(65,118,230) 70%, blue-950 rgb(23,37,84)) = #345EBA / 暗 color-mix(deepseek-450 rgb(86,134,254) 55%, neutral-bluish-400 rgb(173,178,184)) = #7D9ADE；ChatView.module.css:258-265 运行态文字与静态鲸鱼 currentColor'],
  ['desktop_chat_running_shimmer', '#243D80', '#8ABCFE',
    'design-platform.css:255,410 label-deep-diving-shimmer：亮 color-mix(deepseek-500 rgb(65,118,230) 30%, blue-950 rgb(23,37,84)) = #243D80 / 暗 color-mix(blue-300 rgb(147,197,253) 65%, deepseek-400 rgb(122,170,255)) = #8ABCFE；ChatView.module.css:263-264 + TextShimmer.module.css:34-77 运行态扫光遮罩色'],
  // 差异视图（2026-12-17 第 6 轮视觉 follow-up B，任务 14）：
  // 亮暗取 design-platform.css file-diff-*（rgb(230,244,231) 等）；计数等同 state-success-primary / state-error-primary
  // （ReviewTab.module.css `.count.added` / `.count.deleted`），旧值 #197237/#B33232/#74CE8C/#FF9794 已偏离真源。
  ['desktop_diff_added', '#E6F4E7', '#1F3124',
    'design-platform.css file-diff-added-bg（亮 rgb(230,244,231) = #E6F4E7 / 暗 rgb(31,49,36) = #1F3124；FileDiff.module.css:24 .add）'],
  ['desktop_diff_deleted', '#FCE6E2', '#3C1F1B',
    'design-platform.css file-diff-deleted-bg（亮 rgb(252,230,226) = #FCE6E2 / 暗 rgb(60,31,27) = #3C1F1B；FileDiff.module.css:25 .del）'],
  ['desktop_diff_added_gutter', '#EDF7ED', '#132016',
    'design-platform.css file-diff-added-gutter（亮 rgb(237,247,237) = #EDF7ED / 暗 rgb(19,32,22) = #132016；FileDiff.module.css:26 .add .number）'],
  ['desktop_diff_deleted_gutter', '#FDECE9', '#28130E',
    'design-platform.css file-diff-deleted-gutter（亮 rgb(253,236,233) = #FDECE9 / 暗 rgb(40,19,14) = #28130E；FileDiff.module.css:26 .del .number）'],
  ['desktop_diff_added_marker', '#01A241', '#41C977',
    'design-platform.css file-diff-added-marker（亮 rgb(1,162,65) = #01A241 / 暗 rgb(65,201,119) = #41C977；FileDiff.module.css:27-28 3px inset + sign）'],
  ['desktop_diff_deleted_marker', '#BA2723', '#FA423E',
    'design-platform.css file-diff-deleted-marker（亮 rgb(186,39,35) = #BA2723 / 暗 rgb(250,66,62) = #FA423E；FileDiff.module.css:27-28 3px inset + sign）'],
  ['desktop_diff_add_count', '#22C55E', '#22C55E',
    'ReviewTab.module.css `.count.added` = state-success-primary = static-green-500 rgb(34,197,94) = #22C55E（亮暗同值）'],
  ['desktop_diff_delete_count', '#EC1313', '#F25A5A',
    'ReviewTab.module.css `.count.deleted` = state-error-primary（亮 red-600 rgb(236,19,19) = #EC1313 / 暗 red-400 rgb(242,90,90) = #F25A5A）'],
  // 第 8 轮任务 2（时间轴层级色，非插件/非 Workspace/ConversationPane）：
  // timeline.css:44,46-50 层级色 --timeline-level：0 chart-messages、1 success、2 done、3 warn、4 error。
  ['desktop_state_done_primary', '#7C3AED', '#A78BFA',
    'design-platform.css:290,445 state-done-primary（亮 static-violet-600 rgb(124,58,237) = #7C3AED / 暗 static-violet-400 rgb(167,139,250) = #A78BFA；timeline.css:48 层级 2）'],
  ['desktop_chart_messages', '#4D93F8', '#4D93F8',
    'design-platform.css:226,381 chart-messages = static-blue-450（:13,:99 rgb(77,147,248) = #4D93F8，亮暗同值；timeline.css:44,46 层级 0 与缺省）'],
  // 第 9 轮任务 1（插件 follow-up 视觉/深色）：
  // PluginManagerPage.module.css:1418-1426 .approval 边框 color-mix(state-warn-primary 40%, transparent) = #66F59E0B（亮暗同值）。
  ['desktop_state_warn_border', '#66F59E0B', '#66F59E0B',
    'PluginManagerPage.module.css:1423 .approval border 0.5px color-mix(state-warn-primary #F59E0B 40%, transparent) = #66F59E0B（亮暗同值）'],
  // PluginManagerPage.module.css:407-420 .card[data-plugin-highlight] 2px ring color-mix(business-primary 40%, transparent)。
  ['desktop_state_business_border', '#664176E6', '#667AAAFF',
    'PluginManagerPage.module.css:414,425 高亮环 color-mix(state-business-primary 40%, transparent)（亮 #4176E6 40% = #664176E6 / 暗 #7AAAFF 40% = #667AAAFF）'],
  // DetailDocument.module.css:23-63 / DiscoverSection.module.css 骨架 = --dsw-alias-bg-skeleton：亮 rgba(0,0,0,.04) / 暗 rgba(255,255,255,.08)。
  ['desktop_skeleton_fill', '#0A0A0A0A', '#14FFFFFF',
    'design-platform.css bg-skeleton：亮 rgba(0,0,0,.04) = #0A0A0A0A / 暗 rgba(255,255,255,.08) = #14FFFFFF；DetailDocument/Discover 骨架条'],
  // 第 9 轮任务 9（时间轴混色/主按钮/旧错误色令牌收口）：
  // design-platform.css:291,446 state-error-primary（亮 red-600 #EC1313 / 暗 red-400 #F25A5A），
  // 旧 workspace_status_error 令牌值偏离真源，改为语义错误色以对齐全部既有调用点。
  ['workspace_status_error', '#EC1313', '#F25A5A',
    'design-platform.css:291,446 state-error-primary（亮 red-600 rgb(236,19,19) = #EC1313 / 暗 red-400 rgb(242,90,90) = #F25A5A）；timeline.css:69 / VoiceInput.module.css:16 错误色'],
  // timeline.css:27 color-mix(state-success-primary 70%, label-primary)：
  // 亮 70% #22C55E + 30% #0F1115 = #1C8F48 / 暗 70% #22C55E + 30% #F9FAFB = #62D58D。
  ['desktop_timeline_done_status', '#1C8F48', '#62D58D',
    'timeline.css:27 [data-status=done] color-mix(state-success-primary #22C55E 70%, label-primary #0F1115/#F9FAFB) = #1C8F48/#62D58D'],
  // timeline.css:99 blocked 条纹 color-mix(label-secondary 22%, bg-base)：
  // 亮 22% #61666B + 78% #FFFFFF = #DCDDDE / 暗 22% #CFD3D6 + 78% #151517 = #3E3F41。
  ['desktop_timeline_blocked_stripe', '#DCDDDE', '#3E3F41',
    'timeline.css:99 repeating-linear-gradient blocked color-mix(label-secondary #61666B/#CFD3D6 22%, bg-base #FFFFFF/#151517) = #DCDDDE/#3E3F41'],
  // timeline.css:88 .timeline-overview background color-mix(var(--timeline-status) 3%, bg-base)。
  ['desktop_timeline_overview_active_background', '#F9FBFE', '#18191E',
    'timeline.css:88 overview 3% state-business-primary(#4176E6/#7AAAFF) + 97% bg-base(#FFFFFF/#151517) = #F9FBFE/#18191E'],
  ['desktop_timeline_overview_done_background', '#F8FDFA', '#151A19',
    'timeline.css:88 overview 3% state-success-primary(#22C55E) + 97% bg-base(#FFFFFF/#151517) = #F8FDFA/#151A19'],
  ['desktop_timeline_overview_blocked_background', '#FFFCF8', '#1C1917',
    'timeline.css:88 overview 3% state-warn-primary(#F59E0B) + 97% bg-base(#FFFFFF/#151517) = #FFFCF8/#1C1917'],
  ['desktop_timeline_overview_neutral_background', '#FAFAFB', '#1B1B1D',
    'timeline.css:88 overview 3% label-secondary(#61666B/#CFD3D6) + 97% bg-base(#FFFFFF/#151517) = #FAFAFB/#1B1B1D'],
  // timeline.css:266-269 .timeline-report-link：6% 等级底 / 30% 等级描边（与 border-l1 混色）。
  ['desktop_timeline_report_level0_background', '#F4F9FF', '#181D25',
    'timeline.css:266 report-link 6% chart-messages(#4D93F8) + 94% bg-base = #F4F9FF/#181D25'],
  ['desktop_timeline_report_level1_background', '#F2FCF5', '#16201B',
    'timeline.css:266 report-link 6% state-success-primary(#22C55E) + 94% bg-base = #F2FCF5/#16201B'],
  ['desktop_timeline_report_level2_background', '#F7F3FE', '#1E1C25',
    'timeline.css:266 report-link 6% state-done-primary(#7C3AED/#A78BFA) + 94% bg-base = #F7F3FE/#1E1C25'],
  ['desktop_timeline_report_level3_background', '#FEF9F0', '#221D16',
    'timeline.css:266 report-link 6% state-warn-primary(#F59E0B) + 94% bg-base = #FEF9F0/#221D16'],
  ['desktop_timeline_report_level4_background', '#FEF1F1', '#22191B',
    'timeline.css:266 report-link 6% state-error-primary(#EC1313/#F25A5A) + 94% bg-base = #FEF1F1/#22191B'],
  ['desktop_timeline_report_level0_border', '#544787E3', '#5762A0F9',
    'timeline.css:267 report-link border 30% chart-messages(#4D93F8) + 70% border-l1(rgba(0,0,0,.04)/rgba(255,255,255,.06)) = #544787E3/#5762A0F9'],
  ['desktop_timeline_report_level1_border', '#541FB456', '#573DCC71',
    'timeline.css:267 report-link border 30% state-success-primary(#22C55E) + 70% border-l1 = #541FB456/#573DCC71'],
  ['desktop_timeline_report_level2_border', '#547235D9', '#57B299FB',
    'timeline.css:267 report-link border 30% state-done-primary(#7C3AED/#A78BFA) + 70% border-l1 = #547235D9/#57B299FB'],
  ['desktop_timeline_report_level3_border', '#54E0910A', '#57F6AA28',
    'timeline.css:267 report-link border 30% state-warn-primary(#F59E0B) + 70% border-l1 = #54E0910A/#57F6AA28'],
  ['desktop_timeline_report_level4_border', '#54D81111', '#57F46E6E',
    'timeline.css:267 report-link border 30% state-error-primary(#EC1313/#F25A5A) + 70% border-l1 = #54D81111/#57F46E6E'],
  // R11-3：timeline.css:349 `.timeline-report-link:hover` = color-mix(等级色 12%, bg-base)。
  ['desktop_timeline_report_level0_hover', '#EAF2FE', '#1C2432',
    'timeline.css:349 report-link hover 12% chart-messages(#4D93F8) + 88% bg-base(#FFFFFF/#151517) = #EAF2FE/#1C2432'],
  ['desktop_timeline_report_level1_hover', '#E4F8EC', '#172A20',
    'timeline.css:349 report-link hover 12% state-success-primary(#22C55E) + 88% bg-base = #E4F8EC/#172A20'],
  ['desktop_timeline_report_level2_hover', '#EFE7FD', '#272332',
    'timeline.css:349 report-link hover 12% state-done-primary(#7C3AED/#A78BFA) + 88% bg-base = #EFE7FD/#272332'],
  ['desktop_timeline_report_level3_hover', '#FEF3E2', '#302516',
    'timeline.css:349 report-link hover 12% state-warn-primary(#F59E0B) + 88% bg-base = #FEF3E2/#302516'],
  ['desktop_timeline_report_level4_hover', '#FDE3E3', '#301D1D',
    'timeline.css:349 report-link hover 12% state-error-primary(#EC1313/#F25A5A) + 88% bg-base = #FDE3E3/#301D1D'],
  // R11-3：timeline.css:150 连接线 --timeline-line = color-mix(label-secondary 50%, border-l1)。
  ['desktop_timeline_line', '#855D6267', '#87D2D5D8',
    'timeline.css:150 timeline-line 50% label-secondary(#61666B/#CFD3D6) + 50% border-l1(rgba(0,0,0,.04)/rgba(255,255,255,.06)) = #855D6267/#87D2D5D8'],
  // R11-3（D10-14）：ansi.ts:50 success 255,85,85→#4ED17E（bright green）、warn 255,215,0→#F7AD31（亮暗一致）。
  ['desktop_state_success_secondary', '#4ED17E', '#4ED17E',
    'ansi.ts:50 ANSI bright-green = rgb(78,209,126) = #4ED17E（JobOutputText 输出次色）'],
  ['desktop_state_warn_secondary', '#F7AD31', '#F7AD31',
    'ansi.ts:50 ANSI amber/yellow 次级警示 = #F7AD31（JobOutputText 输出次色）'],
  // timeline.css:127-133 .timeline-priority-badge background color-mix(currentColor 8%, transparent)。
  ['desktop_timeline_priority_error_background', '#14EC1313', '#14F25A5A',
    'timeline.css:131 priority P0 8% state-error-primary(#EC1313/#F25A5A) = #14EC1313/#14F25A5A'],
  ['desktop_timeline_priority_warn_background', '#14F59E0B', '#14F59E0B',
    'timeline.css:131 priority P1 8% state-warn-primary(#F59E0B) = #14F59E0B（亮暗同值）'],
  ['desktop_timeline_priority_business_background', '#144176E6', '#147AAAFF',
    'timeline.css:131 priority P2 8% state-business-primary(#4176E6/#7AAAFF) = #144176E6/#147AAAFF'],
  ['desktop_timeline_priority_secondary_background', '#1461666B', '#14CFD3D6',
    'timeline.css:131 priority P3 8% label-secondary(#61666B/#CFD3D6) = #1461666B/#14CFD3D6'],
];

function read(rel) {
  const abs = join(ROOT, rel);
  return existsSync(abs) ? readFileSync(abs, 'utf8') : '';
}

// 返回 name -> 取值（大写）；同一档内同名键出现多次记为重复定义。
function colorMap(text, problems, label) {
  const map = new Map();
  if (!text) {
    problems.push(`✗ 缺少颜色资源文件：${label}`);
    return map;
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    problems.push(`✗ ${label} 不是合法 JSON：${err.message}`);
    return map;
  }
  for (const row of parsed?.color ?? []) {
    if (row && typeof row.name === 'string' && typeof row.value === 'string') {
      if (map.has(row.name)) {
        problems.push(`✗ ${label} 中 ${row.name} 重复定义`);
      }
      map.set(row.name, row.value.toUpperCase());
    }
  }
  return map;
}

function judge(texts) {
  const problems = [];
  const base = colorMap(texts.baseColor, problems, RESOURCE_FILES.baseColor);
  const dark = colorMap(texts.darkColor, problems, RESOURCE_FILES.darkColor);
  const baseSurface = colorMap(texts.baseSurface, problems, RESOURCE_FILES.baseSurface);
  const darkSurface = colorMap(texts.darkSurface, problems, RESOURCE_FILES.darkSurface);

  // 两套资源文件在同一档里合并可见；逐文件查重之外，再查跨文件同名冲突。
  const tiers = [
    ['base', base, baseSurface],
    ['dark', dark, darkSurface],
  ];
  for (const [tier, colors, surface] of tiers) {
    for (const [name, baseValue, darkValue, source] of EXPECTED) {
      const want = tier === 'base' ? baseValue : darkValue;
      const inColor = colors.get(name);
      const inSurface = surface.get(name);
      if (inColor !== undefined && inSurface !== undefined) {
        problems.push(`✗ ${tier} ${name} 同时在 color.json 与 desktop_surface_tokens.json 定义（须唯一）`);
      }
      const actual = inColor ?? inSurface;
      if (actual !== want) {
        problems.push(`✗ ${tier} ${name} 期望 ${want}，实际 ${actual ?? '缺失'}（${source}）`);
      }
    }
  }

  // DesktopJobOutputText：state-error-primary / state-error-secondary 映射到新令牌，且不得回退旧色或保留过时注释。
  const job = texts.jobOutputText;
  if (!job) {
    problems.push(`✗ 缺少文件：${RESOURCE_FILES.jobOutputText}`);
  } else {
    const primary = "case 'var(--dsw-alias-state-error-primary)': return $r('app.color.desktop_state_error_primary');";
    const secondary = "case 'var(--dsw-alias-state-error-secondary)': return $r('app.color.desktop_state_error_secondary');";
    if (!job.includes(primary)) {
      problems.push("✗ DesktopJobOutputText 的 state-error-primary 未映射到 app.color.desktop_state_error_primary");
    }
    if (!job.includes(secondary)) {
      problems.push("✗ DesktopJobOutputText 的 state-error-secondary 未映射到 app.color.desktop_state_error_secondary");
    }
    if (job.includes(JOB_OLD)) {
      problems.push(`✗ DesktopJobOutputText 仍引用旧令牌 ${JOB_OLD}`);
    }
    if (job.includes(JOB_STALE_COMMENT)) {
      problems.push('✗ DesktopJobOutputText 残留“仓库暂无对应令牌”的过时注释');
    }
    const occurrences = (job.match(/app\.color\.desktop_state_error_secondary/g) ?? []).length;
    if (occurrences !== 1) {
      problems.push(`✗ DesktopJobOutputText 引用 desktop_state_error_secondary 次数 ${occurrences} !== 1`);
    }
    const warnPrimary = "case 'var(--dsw-alias-state-warn-primary)': return $r('app.color.desktop_state_warn_primary');";
    // R11-3（D10-14）：warn-secondary 已授权新增 desktop_state_warn_secondary（#F7AD31，亮暗一致），
    // 与 success-secondary / business-primary 同族；不再沿用 sys.color.warning。
    const warnSecondary = "case 'var(--dsw-alias-state-warn-secondary)': return $r('app.color.desktop_state_warn_secondary');";
    if (!job.includes(warnPrimary)) {
      problems.push('✗ DesktopJobOutputText 的 state-warn-primary 未映射到 app.color.desktop_state_warn_primary');
    }
    if (!job.includes(warnSecondary)) {
      problems.push('✗ DesktopJobOutputText 的 state-warn-secondary 未映射到 app.color.desktop_state_warn_secondary');
    }
    // R11-3（D10-14）：business → desktop_state_business_primary（不再回退系统品牌蓝），static-blue 用设计平台原值。
    if (!job.includes("case 'var(--dsw-alias-state-business-primary)': return $r('app.color.desktop_state_business_primary');")) {
      problems.push('✗ DesktopJobOutputText 的 state-business-primary 未映射到 app.color.desktop_state_business_primary');
    }
    for (const [token, value] of [['success-primary', 'desktop_state_success_primary'],
      ['success-secondary', 'desktop_state_success_secondary'], ['warn-secondary', 'desktop_state_warn_secondary']]) {
      if (!job.includes(`case 'var(--dsw-alias-state-${token})': return $r('app.color.${value}');`)) {
        problems.push(`✗ DesktopJobOutputText 的 state-${token} 未映射到 app.color.${value}`);
      }
    }
    for (const stale of ["'#6C85FF'", "'#4D6BFE'", "'#3156E9'"]) {
      if (job.includes(stale)) { problems.push(`✗ DesktopJobOutputText 仍用旧静态蓝 ${stale}（design-platform.css static-blue = #60A5FA/#3B82F6/#2563EB）`); }
    }
  }
  return problems;
}

function load() {
  const out = {};
  for (const [key, rel] of Object.entries(RESOURCE_FILES)) out[key] = read(rel);
  return out;
}

function setColor(jsonText, name, value) {
  const parsed = JSON.parse(jsonText);
  parsed.color = parsed.color.map((row) => (row.name === name ? { ...row, value } : row));
  return JSON.stringify(parsed, null, 2);
}

function dropColor(jsonText, name) {
  const parsed = JSON.parse(jsonText);
  parsed.color = parsed.color.filter((row) => row.name !== name);
  return JSON.stringify(parsed, null, 2);
}

function addColor(jsonText, name, value) {
  const parsed = JSON.parse(jsonText);
  parsed.color = [...parsed.color, { name, value }];
  return JSON.stringify(parsed, null, 2);
}

const texts = load();
const problems = judge(texts);
if (problems.length) {
  for (const p of problems) console.error(p);
  process.exit(1);
}
console.log('PASS state-business-primary / label-primary-dimmed / label-primary-foreground / state-error-background / state-error-secondary / state-success-primary / state-warn-primary / state-warn-label 令牌值与 base/dark 对称，DesktopJobOutputText 映射已更新');

if (process.argv.includes('--self-test')) {
  const mutations = [
    // 错值：两套资源文件、两档都覆盖
    ['baseColor', (t) => setColor(t, 'desktop_state_business_primary', '#4176E7'), /base desktop_state_business_primary/],
    ['darkColor', (t) => setColor(t, 'desktop_state_business_primary', '#7AAAFC'), /dark desktop_state_business_primary/],
    ['baseSurface', (t) => setColor(t, 'desktop_surface_label_primary_dimmed', '#151518'), /base desktop_surface_label_primary_dimmed/],
    ['darkSurface', (t) => setColor(t, 'desktop_surface_label_primary_dimmed', '#EBEEF3'), /dark desktop_surface_label_primary_dimmed/],
    ['baseSurface', (t) => setColor(t, 'desktop_surface_label_primary_foreground', '#FEFEFE'), /base desktop_surface_label_primary_foreground/],
    ['darkSurface', (t) => setColor(t, 'desktop_surface_label_primary_foreground', '#0F1116'), /dark desktop_surface_label_primary_foreground/],
    // 缺项：base/dark 各一
    ['baseColor', (t) => dropColor(t, 'desktop_state_business_primary'), /base desktop_state_business_primary.*缺失/],
    ['darkSurface', (t) => dropColor(t, 'desktop_surface_label_primary_dimmed'), /dark desktop_surface_label_primary_dimmed.*缺失/],
    ['baseSurface', (t) => dropColor(t, 'desktop_surface_label_primary_foreground'), /base desktop_surface_label_primary_foreground.*缺失/],
    ['darkColor', (t) => dropColor(t, 'desktop_state_business_primary'), /dark desktop_state_business_primary.*缺失/],
    // 重复定义：同文件与跨文件
    ['baseSurface', (t) => addColor(t, 'desktop_surface_label_primary_dimmed', '#151517'), /重复定义/],
    ['darkSurface', (t) => addColor(t, 'desktop_state_business_primary', '#7AAAFF'), /dark desktop_state_business_primary 同时在/],
    // error-background：错值、缺项、跨文件重复
    ['baseColor', (t) => setColor(t, 'desktop_state_error_background', '#1AEC1313'), /base desktop_state_error_background/],
    ['darkColor', (t) => setColor(t, 'desktop_state_error_background', '#1AF25A5A'), /dark desktop_state_error_background/],
    ['baseColor', (t) => dropColor(t, 'desktop_state_error_background'), /base desktop_state_error_background.*缺失/],
    ['darkColor', (t) => dropColor(t, 'desktop_state_error_background'), /dark desktop_state_error_background.*缺失/],
    ['baseSurface', (t) => addColor(t, 'desktop_state_error_background', '#14EC1313'), /base desktop_state_error_background 同时在/],
    // error-secondary：错值、缺项、跨文件重复
    ['baseColor', (t) => setColor(t, 'desktop_state_error_secondary', '#F25A5B'), /base desktop_state_error_secondary/],
    ['darkColor', (t) => setColor(t, 'desktop_state_error_secondary', '#F25A5B'), /dark desktop_state_error_secondary/],
    ['baseColor', (t) => dropColor(t, 'desktop_state_error_secondary'), /base desktop_state_error_secondary.*缺失/],
    ['darkColor', (t) => dropColor(t, 'desktop_state_error_secondary'), /dark desktop_state_error_secondary.*缺失/],
    ['baseSurface', (t) => addColor(t, 'desktop_state_error_secondary', '#F25A5A'), /base desktop_state_error_secondary 同时在/],
    // success-primary：错值、缺项、跨文件重复
    ['baseColor', (t) => setColor(t, 'desktop_state_success_primary', '#22C55F'), /base desktop_state_success_primary/],
    ['darkColor', (t) => setColor(t, 'desktop_state_success_primary', '#22C55F'), /dark desktop_state_success_primary/],
    ['baseColor', (t) => dropColor(t, 'desktop_state_success_primary'), /base desktop_state_success_primary.*缺失/],
    ['darkColor', (t) => dropColor(t, 'desktop_state_success_primary'), /dark desktop_state_success_primary.*缺失/],
    ['baseSurface', (t) => addColor(t, 'desktop_state_success_primary', '#22C55E'), /base desktop_state_success_primary 同时在/],
    // DesktopJobOutputText：次色回退旧色、映射到主色、主色缺失、残留过时注释、缺少文件
    ['jobOutputText', (t) => t.replace("case 'var(--dsw-alias-state-error-secondary)': return $r('app.color.desktop_state_error_secondary');", "case 'var(--dsw-alias-state-error-secondary)': return $r('app.color.workspace_status_error');"), /未映射到 app\.color\.desktop_state_error_secondary|仍引用旧令牌/],
    ['jobOutputText', (t) => t.replace("case 'var(--dsw-alias-state-error-secondary)': return $r('app.color.desktop_state_error_secondary');", "case 'var(--dsw-alias-state-error-secondary)': return $r('app.color.desktop_state_error_primary');"), /未映射到 app\.color\.desktop_state_error_secondary/],
    ['jobOutputText', (t) => t.replace("case 'var(--dsw-alias-state-error-primary)': return $r('app.color.desktop_state_error_primary');", "case 'var(--dsw-alias-state-error-primary)': return $r('sys.color.font_primary');"), /state-error-primary 未映射/],
    ['jobOutputText', (t) => t.replace("case 'var(--dsw-alias-state-error-secondary)':", `// ${JOB_STALE_COMMENT}\n    case 'var(--dsw-alias-state-error-secondary)':`), /过时注释/],
    ['jobOutputText', (t) => `${t}\n// duplicate $r('app.color.desktop_state_error_secondary')`, /引用 desktop_state_error_secondary 次数/],
    ['jobOutputText', () => '', /缺少文件/],
    // warn-primary / warn-label：错值、缺项、跨文件重复
    ['baseColor', (t) => setColor(t, 'desktop_state_warn_primary', '#F59E0C'), /base desktop_state_warn_primary/],
    ['darkColor', (t) => setColor(t, 'desktop_state_warn_primary', '#F59E0C'), /dark desktop_state_warn_primary/],
    ['baseColor', (t) => setColor(t, 'desktop_state_warn_label', '#DD862A'), /base desktop_state_warn_label/],
    // 主题外观 / 字号步进器令牌：错值、缺项、跨文件重复
    ['baseColor', (t) => setColor(t, 'appearance_selected_fill', '#EBEEF3'), /base appearance_selected_fill/],
    ['darkColor', (t) => setColor(t, 'appearance_selected_fill', '#43454B'), /dark appearance_selected_fill/],
    ['baseColor', (t) => dropColor(t, 'appearance_selected_fill'), /base appearance_selected_fill.*缺失/],
    ['darkColor', (t) => dropColor(t, 'appearance_selected_fill'), /dark appearance_selected_fill.*缺失/],
    ['baseSurface', (t) => addColor(t, 'appearance_selected_fill', '#EBEEF2'), /base appearance_selected_fill 同时在/],
    ['baseColor', (t) => setColor(t, 'appearance_selected_border', '#61666C'), /base appearance_selected_border/],
    ['darkColor', (t) => setColor(t, 'appearance_selected_border', '#979DA7'), /dark appearance_selected_border/],
    ['baseColor', (t) => dropColor(t, 'appearance_selected_border'), /base appearance_selected_border.*缺失/],
    ['darkColor', (t) => dropColor(t, 'appearance_selected_border'), /dark appearance_selected_border.*缺失/],
    ['baseSurface', (t) => addColor(t, 'appearance_selected_border', '#61666B'), /base appearance_selected_border 同时在/],
    ['baseColor', (t) => setColor(t, 'appearance_stepper_chip', '#FFFFFFBF'), /base appearance_stepper_chip/],
    ['darkColor', (t) => setColor(t, 'appearance_stepper_chip', '#BF232325'), /dark appearance_stepper_chip/],
    ['baseColor', (t) => dropColor(t, 'appearance_stepper_chip'), /base appearance_stepper_chip.*缺失/],
    ['darkColor', (t) => dropColor(t, 'appearance_stepper_chip'), /dark appearance_stepper_chip.*缺失/],
    ['baseSurface', (t) => addColor(t, 'appearance_stepper_chip', '#BFFFFFFF'), /base appearance_stepper_chip 同时在/],
    ['darkColor', (t) => setColor(t, 'desktop_state_warn_label', '#DD862A'), /dark desktop_state_warn_label/],
    ['baseColor', (t) => dropColor(t, 'desktop_state_warn_primary'), /base desktop_state_warn_primary.*缺失/],
    ['darkColor', (t) => dropColor(t, 'desktop_state_warn_primary'), /dark desktop_state_warn_primary.*缺失/],
    ['baseColor', (t) => dropColor(t, 'desktop_state_warn_label'), /base desktop_state_warn_label.*缺失/],
    ['darkColor', (t) => dropColor(t, 'desktop_state_warn_label'), /dark desktop_state_warn_label.*缺失/],
    ['baseSurface', (t) => addColor(t, 'desktop_state_warn_primary', '#F59E0B'), /base desktop_state_warn_primary 同时在/],
    ['baseSurface', (t) => addColor(t, 'desktop_state_warn_label', '#DD8629'), /base desktop_state_warn_label 同时在/],
    // DesktopJobOutputText：warn 主色回退旧色、次色误改新令牌
    ['jobOutputText', (t) => t.replace("case 'var(--dsw-alias-state-warn-primary)': return $r('app.color.desktop_state_warn_primary');", "case 'var(--dsw-alias-state-warn-primary)': return $r('sys.color.warning');"), /state-warn-primary 未映射/],
    ['jobOutputText', (t) => t.replace("case 'var(--dsw-alias-state-warn-secondary)': return $r('app.color.desktop_state_warn_secondary');", "case 'var(--dsw-alias-state-warn-secondary)': return $r('sys.color.warning');"), /state-warn-secondary 未映射/],
    ['jobOutputText', (t) => t.replace("case 'var(--dsw-alias-state-business-primary)': return $r('app.color.desktop_state_business_primary');", "case 'var(--dsw-alias-state-business-primary)': return $r('sys.color.brand');"), /state-business-primary 未映射/],
    ['jobOutputText', (t) => t.replace("case 'var(--dsw-static-blue-400)': return '#60A5FA';", "case 'var(--dsw-static-blue-400)': return '#6C85FF';"), /旧静态蓝/],
    ['jobOutputText', (t) => t.replace("case 'var(--dsw-alias-state-success-secondary)': return $r('app.color.desktop_state_success_secondary');", "case 'var(--dsw-alias-state-success-secondary)': return $r('app.color.desktop_diff_add_count');"), /state-success-secondary 未映射/],
    // 运行态 label-deep-diving（desktop_chat_running_label）：旧蓝错值、缺项、跨文件重复
    ['baseColor', (t) => setColor(t, 'desktop_chat_running_label', '#3367E3'), /base desktop_chat_running_label/],
    ['darkColor', (t) => setColor(t, 'desktop_chat_running_label', '#7397F7'), /dark desktop_chat_running_label/],
    ['baseColor', (t) => dropColor(t, 'desktop_chat_running_label'), /base desktop_chat_running_label.*缺失/],
    ['darkColor', (t) => dropColor(t, 'desktop_chat_running_label'), /dark desktop_chat_running_label.*缺失/],
    ['baseSurface', (t) => addColor(t, 'desktop_chat_running_label', '#345EBA'), /base desktop_chat_running_label 同时在/],
    // 运行态扫光 label-deep-diving-shimmer（desktop_chat_running_shimmer）：错值、缺项、跨文件重复
    ['baseColor', (t) => setColor(t, 'desktop_chat_running_shimmer', '#243D81'), /base desktop_chat_running_shimmer/],
    ['darkColor', (t) => setColor(t, 'desktop_chat_running_shimmer', '#8ABCFD'), /dark desktop_chat_running_shimmer/],
    ['baseColor', (t) => dropColor(t, 'desktop_chat_running_shimmer'), /base desktop_chat_running_shimmer.*缺失/],
    ['darkColor', (t) => dropColor(t, 'desktop_chat_running_shimmer'), /dark desktop_chat_running_shimmer.*缺失/],
    ['baseSurface', (t) => addColor(t, 'desktop_chat_running_shimmer', '#243D80'), /base desktop_chat_running_shimmer 同时在/],
    // info/success 10% tint 背景（第 7 轮任务 3）：错值、缺项、跨文件重复
    ['baseColor', (t) => setColor(t, 'desktop_state_business_background', '#1A4176E7'), /base desktop_state_business_background/],
    ['darkColor', (t) => setColor(t, 'desktop_state_business_background', '#1A7AAAFC'), /dark desktop_state_business_background/],
    ['baseColor', (t) => dropColor(t, 'desktop_state_business_background'), /base desktop_state_business_background.*缺失/],
    ['darkColor', (t) => dropColor(t, 'desktop_state_business_background'), /dark desktop_state_business_background.*缺失/],
    ['baseSurface', (t) => addColor(t, 'desktop_state_business_background', '#1A4176E6'), /base desktop_state_business_background 同时在/],
    ['baseColor', (t) => setColor(t, 'desktop_state_success_background', '#1422C55E'), /base desktop_state_success_background/],
    ['darkColor', (t) => setColor(t, 'desktop_state_success_background', '#1422C55E'), /dark desktop_state_success_background/],
    ['baseColor', (t) => dropColor(t, 'desktop_state_success_background'), /base desktop_state_success_background.*缺失/],
    ['darkColor', (t) => dropColor(t, 'desktop_state_success_background'), /dark desktop_state_success_background.*缺失/],
    ['baseSurface', (t) => addColor(t, 'desktop_state_success_background', '#1A22C55E'), /base desktop_state_success_background 同时在/],
    // 差异视图令牌：旧值/缺项/新 gutter+marker 漂移
    ['baseColor', (t) => setColor(t, 'desktop_diff_added', '#DDF4E3'), /base desktop_diff_added /],
    ['darkColor', (t) => setColor(t, 'desktop_diff_deleted', '#462B2C'), /dark desktop_diff_deleted /],
    ['baseColor', (t) => setColor(t, 'desktop_diff_added_gutter', '#EDF7EE'), /base desktop_diff_added_gutter /],
    ['darkColor', (t) => setColor(t, 'desktop_diff_deleted_gutter', '#28130F'), /dark desktop_diff_deleted_gutter /],
    ['baseColor', (t) => setColor(t, 'desktop_diff_added_marker', '#01A242'), /base desktop_diff_added_marker /],
    ['darkColor', (t) => setColor(t, 'desktop_diff_deleted_marker', '#FA423F'), /dark desktop_diff_deleted_marker /],
    ['baseColor', (t) => setColor(t, 'desktop_diff_add_count', '#197237'), /base desktop_diff_add_count /],
    ['darkColor', (t) => setColor(t, 'desktop_diff_delete_count', '#FF9794'), /dark desktop_diff_delete_count /],
    ['baseColor', (t) => dropColor(t, 'desktop_diff_added_marker'), /base desktop_diff_added_marker.*缺失/],
    ['darkColor', (t) => dropColor(t, 'desktop_diff_deleted_gutter'), /dark desktop_diff_deleted_gutter.*缺失/],
    // 第 8 轮任务 2：时间轴层级色令牌（done / chart-messages）错值、缺项、跨文件重复
    ['baseColor', (t) => setColor(t, 'desktop_state_done_primary', '#7B70D3'), /base desktop_state_done_primary/],
    ['darkColor', (t) => setColor(t, 'desktop_state_done_primary', '#7B70D3'), /dark desktop_state_done_primary/],
    ['baseColor', (t) => dropColor(t, 'desktop_state_done_primary'), /base desktop_state_done_primary.*缺失/],
    ['darkColor', (t) => dropColor(t, 'desktop_state_done_primary'), /dark desktop_state_done_primary.*缺失/],
    ['baseSurface', (t) => addColor(t, 'desktop_state_done_primary', '#7C3AED'), /base desktop_state_done_primary 同时在/],
    ['baseColor', (t) => setColor(t, 'desktop_chart_messages', '#4084DB'), /base desktop_chart_messages/],
    ['darkColor', (t) => setColor(t, 'desktop_chart_messages', '#4084DB'), /dark desktop_chart_messages/],
    ['baseColor', (t) => dropColor(t, 'desktop_chart_messages'), /base desktop_chart_messages.*缺失/],
    ['darkColor', (t) => dropColor(t, 'desktop_chart_messages'), /dark desktop_chart_messages.*缺失/],
    ['darkSurface', (t) => addColor(t, 'desktop_chart_messages', '#4D93F8'), /dark desktop_chart_messages 同时在/],
    // 第 9 轮任务 1：插件 follow-up 令牌（warn 40% 边框 / 高亮环 / 骨架底）错值、缺项、跨文件重复
    ['baseColor', (t) => setColor(t, 'desktop_state_warn_border', '#66F59E0C'), /base desktop_state_warn_border/],
    ['darkColor', (t) => setColor(t, 'desktop_state_warn_border', '#66F59E0C'), /dark desktop_state_warn_border/],
    ['baseColor', (t) => dropColor(t, 'desktop_state_warn_border'), /base desktop_state_warn_border.*缺失/],
    ['baseColor', (t) => setColor(t, 'desktop_state_business_border', '#664176E7'), /base desktop_state_business_border/],
    ['darkColor', (t) => setColor(t, 'desktop_state_business_border', '#667AAAFC'), /dark desktop_state_business_border/],
    ['darkColor', (t) => dropColor(t, 'desktop_state_business_border'), /dark desktop_state_business_border.*缺失/],
    ['baseSurface', (t) => addColor(t, 'desktop_state_business_border', '#664176E6'), /base desktop_state_business_border 同时在/],
    ['baseColor', (t) => setColor(t, 'desktop_skeleton_fill', '#0B0A0A0A'), /base desktop_skeleton_fill/],
    ['darkColor', (t) => setColor(t, 'desktop_skeleton_fill', '#0FFFFFFF'), /dark desktop_skeleton_fill/],
    ['darkColor', (t) => dropColor(t, 'desktop_skeleton_fill'), /dark desktop_skeleton_fill.*缺失/],
    // 第 9 轮任务 9：旧错误色语义值 + 时间轴 3%/6%/30%/8%/22%/70% 混色令牌
    ['baseColor', (t) => setColor(t, 'workspace_status_error', '#B33232'), /base workspace_status_error/],
    ['darkColor', (t) => setColor(t, 'workspace_status_error', '#FF9794'), /dark workspace_status_error/],
    ['baseColor', (t) => setColor(t, 'desktop_timeline_done_status', '#1C8F49'), /base desktop_timeline_done_status/],
    ['darkColor', (t) => setColor(t, 'desktop_timeline_done_status', '#63D58D'), /dark desktop_timeline_done_status/],
    ['baseColor', (t) => setColor(t, 'desktop_timeline_blocked_stripe', '#ECEEF0'), /base desktop_timeline_blocked_stripe/],
    ['darkColor', (t) => dropColor(t, 'desktop_timeline_blocked_stripe'), /dark desktop_timeline_blocked_stripe.*缺失/],
    ['baseColor', (t) => setColor(t, 'desktop_timeline_overview_active_background', '#FFFFFF'), /base desktop_timeline_overview_active_background/],
    ['darkColor', (t) => setColor(t, 'desktop_timeline_overview_neutral_background', '#151517'), /dark desktop_timeline_overview_neutral_background/],
    ['baseColor', (t) => dropColor(t, 'desktop_timeline_overview_done_background'), /base desktop_timeline_overview_done_background.*缺失/],
    ['baseColor', (t) => setColor(t, 'desktop_timeline_report_level2_background', '#FFFFFF'), /base desktop_timeline_report_level2_background/],
    ['darkColor', (t) => setColor(t, 'desktop_timeline_report_level4_border', '#54D81111'), /dark desktop_timeline_report_level4_border/],
    ['baseSurface', (t) => addColor(t, 'desktop_timeline_report_level0_border', '#544787E3'), /base desktop_timeline_report_level0_border 同时在/],
    ['baseColor', (t) => setColor(t, 'desktop_timeline_priority_business_background', '#1A4176E6'), /base desktop_timeline_priority_business_background/],
    ['darkColor', (t) => dropColor(t, 'desktop_timeline_priority_secondary_background'), /dark desktop_timeline_priority_secondary_background.*缺失/],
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