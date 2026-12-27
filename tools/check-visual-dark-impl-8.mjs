#!/usr/bin/env node
// 第 12 轮任务 10 门禁：R12-4 深色复核确定项落地（D12D-01/02/03/05/06/07/08 本任务文件子集 / 11 / 12）。
// 只读源码与资源，不修改任何文件；--self-test 对关键锚点做变异并确认判红（任意变异未检出 -> rc 3）。
//
// 覆盖：
//   - color.json base/dark：新增 5 枚预乘/工具提示令牌精确值 + 键集对称（D12D-01/02/03）。
//   - DesktopTrajectoryPane：泳道/选区/拖拽/标签/hover 线颜色改语义令牌，硬编码浅色槽位清除（D12D-01）。
//   - DesktopJobsControl：HoverCard 标题/状态/时长/图标改 label-*；popupColor 随主题；tooltip 取
//     desktop_tooltip_fill/desktop_toast_label；作业行 hover 取 desktop_surface_hover（D12D-02/12）。
//   - DesktopSubagentsControl：两处 HoverCard 与 AsideTip 去固定暗色常量（D12D-03）。
//   - 13 个本任务独占文件全部 LoadingProgress 语义着色：12 个取 sys.color.font_tertiary；
//     DesktopModelPicker 按 WebUI 精确色值取 app.color.desktop_surface_label_tertiary（D12D-05/06/07/08）。
//   - DesktopConversationWidthHandle：宽柄 glow 取 desktop_scrollbar_thumb（D12D-12）。
//   - base/dark sidebar_toggle.svg 无 UTF-8 BOM 且 fill 不变（D12D-11）。
//   - 沉浸光感回归：Jobs/Subagents 的 dialogMaterial() 挂点保留。
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const D = 'entry/src/main/ets/desktop/';
const FILES = {
  baseColor: 'entry/src/main/resources/base/element/color.json',
  darkColor: 'entry/src/main/resources/dark/element/color.json',
  baseToggle: 'entry/src/main/resources/base/media/sidebar_toggle.svg',
  darkToggle: 'entry/src/main/resources/dark/media/sidebar_toggle.svg',
  trajectory: D + 'DesktopTrajectoryPane.ets',
  jobs: D + 'DesktopJobsControl.ets',
  subagents: D + 'DesktopSubagentsControl.ets',
  widthHandle: D + 'DesktopConversationWidthHandle.ets',
  attachments: D + 'DesktopAttachments.ets',
  changes: D + 'DesktopChangesPane.ets',
  palette: D + 'DesktopCommandPalette.ets',
  htmlPreview: D + 'DesktopHtmlPreview.ets',
  modelPicker: D + 'DesktopModelPicker.ets',
  planPreview: D + 'DesktopPlanPreviewPane.ets',
  pluginSettings: D + 'DesktopPluginSettings.ets',
  remote: D + 'DesktopRemoteConnection.ets',
  retry: D + 'DesktopRetryPolicy.ets',
  timelineDock: D + 'DesktopTimelineDock.ets',
  timelineRemove: D + 'DesktopTimelineRemoveDialog.ets',
  timelineTransfer: D + 'DesktopTimelineTransferDialog.ets',
  workspaceRemoval: D + 'DesktopWorkspaceRemovalDialog.ets',
};

// 亮 / 暗精确值（WebUI 真源 + color-mix 重算）：
// trajectory_context = 68% state-success-primary(#22C55E) + 32% label-secondary(#61666B/#CFD3D6)
// trajectory_message = 60% brand-primary-new(#4176E6/#5686FE) + 40% state-error-secondary(#F25A5A)
// selection = state-business-primary(#4176E6/#7AAAFF) 12% / drag 18%（alpha 0x1F / 0x2E）
// tooltip_fill = design-platform.css:305,462 tooltip-bg（亮 bluish-850 #2C2C2E / 暗 bluish-750 #43454A）
const TOKENS = [
  ['desktop_trajectory_context', '#36A762', '#59C984'],
  ['desktop_trajectory_message', '#886BAE', '#9474BC'],
  ['desktop_trajectory_selection', '#1F4176E6', '#1F7AAAFF'],
  ['desktop_trajectory_selection_drag', '#2E4176E6', '#2E7AAAFF'],
  ['desktop_tooltip_fill', '#2C2C2E', '#43454A'],
];

// D12D-05/06/07/08 本任务独占的 spinner 文件（真实条数）。
const SPINNERS = [
  ['attachments', 1], ['changes', 1], ['palette', 1], ['htmlPreview', 1],
  ['modelPicker', 2], ['planPreview', 1], ['pluginSettings', 1], ['remote', 3],
  ['retry', 1], ['timelineDock', 1], ['timelineRemove', 1], ['timelineTransfer', 1],
  ['workspaceRemoval', 1],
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
function hasBom(text) { return text.charCodeAt(0) === 0xFEFF; }

function judge(t) {
  const problems = [];
  const need = (key, needle, label) => {
    if (!t[key] || !t[key].includes(needle)) problems.push(`✗ ${key}: ${label}`);
  };
  const absent = (key, needle, label) => {
    if (t[key] && t[key].includes(needle)) problems.push(`✗ ${key}: ${label}`);
  };
  const exact = (key, needle, expected, label) => {
    const got = count(t[key] ?? '', needle);
    if (got !== expected) problems.push(`✗ ${key}: ${label}（出现 ${got} 次，应 ${expected} 次）`);
  };

  // ── A. 令牌与主题 ──────────────────────────────────────────────────────────
  {
    const base = colorMap(t.baseColor, problems, FILES.baseColor);
    const dark = colorMap(t.darkColor, problems, FILES.darkColor);
    for (const [name, light, night] of TOKENS) {
      if (!base.has(name)) problems.push(`✗ base ${name} 缺失`);
      else if (base.get(name) !== light.toUpperCase()) problems.push(`✗ base ${name}=${base.get(name)}，应 ${light}`);
      if (!dark.has(name)) problems.push(`✗ dark ${name} 缺失`);
      else if (dark.get(name) !== night.toUpperCase()) problems.push(`✗ dark ${name}=${dark.get(name)}，应 ${night}`);
    }
    if (base.size > 0 && dark.size > 0) {
      for (const name of base.keys()) if (!dark.has(name)) problems.push(`✗ dark 缺少与 base 同名键 ${name}`);
      for (const name of dark.keys()) if (!base.has(name)) problems.push(`✗ base 缺少与 dark 同名键 ${name}`);
    }
  }

  // ── B. DesktopTrajectoryPane（D12D-01）──────────────────────────────────────
  {
    const body = section(t.trajectory, 'private color(row: DesktopTraceRow): ResourceColor {', '\n  private stamp(');
    if (!body) problems.push('✗ trajectory: 找不到 color() 投影（锚点漂移？）');
    else {
      need('trajectory', "case 'user': return $r('app.color.desktop_state_business_primary');", '泳道 user=business_primary');
      need('trajectory', "case 'assistant': return $r('app.color.desktop_trajectory_message');", '泳道 assistant=trajectory_message');
      need('trajectory', "case 'request': return $r('app.color.desktop_trajectory_context');", '泳道 request=trajectory_context');
      exact('trajectory', "case 'tool': return $r('app.color.desktop_state_warn_label');", 1, '泳道 tool=warn_label');
      exact('trajectory', "case 'subtool': return $r('app.color.desktop_state_warn_label');", 1, '泳道 subtool=warn_label');
      need('trajectory', "default: return $r('app.color.desktop_surface_label_secondary');", '泳道缺省=label-secondary');
      if (body.includes("return '#")) problems.push('✗ trajectory: color() 仍返回固定 hex');
    }
    for (const old of ["'#6A9BE4'", "'#4777E8'", "'#71AF98'", "'#7F69C7'", "'#AE93DE'",
      "'#1F4777E8'", "'#334777E8'"]) {
      absent('trajectory', old, `轨迹面板残留固定浅色 ${old}`);
    }
    need('trajectory', ".backgroundColor($r('app.color.desktop_trajectory_selection')).borderRadius(2)",
      '选区底色=trajectory_selection（12% business-primary）');
    need('trajectory', ".backgroundColor($r('app.color.desktop_trajectory_selection_drag')).borderRadius(2)",
      '拖拽选区底色=trajectory_selection_drag（18%）');
    exact('trajectory', ".fontColor($r('app.color.desktop_surface_label_caption'))", 4,
      '三条泳道标签 + 空态取 label-caption');
    exact('trajectory', ".backgroundColor($r('app.color.desktop_state_business_primary')).opacity(1)",
      1, 'hover 指示线 business-primary 全值不透明度');
    absent('trajectory', 'opacity(0.4)', 'hover 指示线不得退回 opacity 0.4');
  }

  // ── C. DesktopJobsControl（D12D-02 / D12D-12）──────────────────────────────
  {
    const card = section(t.jobs, 'private CardDetails() {', '\n  @Builder\n  private StopTip');
    if (!card) problems.push('✗ jobs: 找不到 CardDetails（锚点漂移？）');
    else {
      need('jobs', "Text(this.job.kind).fontSize(Fs.CAPTION).lineHeight(16).fontColor($r('sys.color.font_primary')).maxLines(6)",
        '详情标题 label-primary');
      need('jobs', "Text(this.job.detail || this.status()).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_tertiary'))",
        '状态行 label-tertiary');
      need('jobs', "Image($r('app.media.dsh_trace_duration_outline')).width(14).height(14).supportSvg2(true).draggable(false)\n          .colorFilter($r('sys.color.font_tertiary')).accessibilityLevel('no')",
        '时长图标 fillColor label-tertiary');
      need('jobs', "Text(this.duration()).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_tertiary'))",
        '时长 facts label-tertiary');
      for (const old of ["'#CFD3D6'", "'#ADB2B8'"]) absent('jobs', old, `详情卡固定暗色 ${old} 回退`);
    }
    need('jobs', "Text(this.stopTitle()).fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_toast_label'))",
      '停止 tooltip 文字=desktop_toast_label');
    absent('jobs', "'#F9FAFB'", 'StopTip 残留固定 #F9FAFB');
    exact('jobs', "popupColor: $r('app.color.desktop_tooltip_fill')", 1, 'StopTip popupColor=tooltip_fill');
    exact('jobs', "popupColor: $r('app.color.desktop_surface_layer1')", 1, '详情 popupColor=surface_layer1');
    absent('jobs', "'#29292A'", 'popupColor 残留 #29292A');
    need('jobs', "$r('app.color.desktop_surface_hover') : Color.Transparent)", '作业行 hover=desktop_surface_hover');
    for (const old of ["'#14FFFFFF'", "'#0F263148'", 'private dark()']) {
      absent('jobs', old, `作业行 hover 残留硬编码/主题分支 ${old}`);
    }
    exact('jobs', 'systemMaterial: dialogMaterial()', 2, 'Jobs 两处 popup 沉浸材质保留');
  }

  // ── D. DesktopSubagentsControl（D12D-03）──────────────────────────────────
  {
    absent('subagents', 'const HOVER_COLOR', '残留固定 HOVER_COLOR 常量');
    absent('subagents', 'const HOVER_SECONDARY', '残留固定 HOVER_SECONDARY 常量');
    absent('subagents', 'const HOVER_TERTIARY', '残留固定 HOVER_TERTIARY 常量');
    for (const old of ["'#2C2C2E'", "'#CFD3D6'", "'#ADB2B8'", 'HOVER_SECONDARY', 'HOVER_TERTIARY', 'HOVER_COLOR']) {
      absent('subagents', old, `子代理 HoverCard 残留固定色 ${old}`);
    }
    if ((t.subagents.match(/'#FFFFFF'/g) ?? []).length > 0) {
      problems.push('✗ subagents: 残留 #FFFFFF 固定白字');
    }
    const slice1 = section(t.subagents,
      'private Details() {\n    Column({ space: 8 }) {\n      Text(this.row.title)',
      '\n  @Builder\n  private AsideTip()');
    const slice2 = section(t.subagents,
      'private Details() {\n    Column({ space: 8 }) {\n      Text(this.task.subject)',
      '\n  build() {');
    if (!slice1) problems.push('✗ subagents: 找不到子代理行 Details（锚点漂移？）');
    else {
      need('subagents', "Text(this.row.title).fontSize(Fs.SECONDARY).lineHeight(20).fontColor($r('sys.color.font_primary'))",
        '子代理 HoverCard 标题 label-primary');
      need('subagents', ".fontColor($r('sys.color.font_secondary')).maxLines(6)", 'owner 行 label-secondary');
      const t1 = count(slice1, ".fontColor($r('sys.color.font_tertiary'))");
      if (t1 !== 3) problems.push(`✗ subagents: 子代理状态/令牌/时长 label-tertiary 应 3 处，实际 ${t1}`);
    }
    if (!slice2) problems.push('✗ subagents: 找不到团队任务 Details（锚点漂移？）');
    else {
      need('subagents', "Text(this.task.subject).fontSize(Fs.SECONDARY).lineHeight(20).fontColor($r('sys.color.font_primary'))",
        '团队任务 HoverCard 标题 label-primary');
      need('subagents', "Text(this.task.description).fontSize(Fs.CAPTION).lineHeight(16).fontColor($r('sys.color.font_secondary'))",
        '团队任务描述 label-secondary');
      need('subagents', "Text(this.status()).fontSize(Fs.CAPTION).lineHeight(20).fontColor($r('sys.color.font_tertiary'))",
        '团队任务状态 label-tertiary');
    }
    exact('subagents', "popupColor: $r('app.color.desktop_surface_layer1')", 2, '两处详情 popupColor=surface_layer1');
    exact('subagents', "popupColor: $r('app.color.desktop_tooltip_fill')", 1, 'AsideTip popupColor=tooltip_fill');
    need('subagents', "$r('app.color.desktop_toast_label')).padding(6)", 'AsideTip 文字=desktop_toast_label');
    exact('subagents', 'systemMaterial: dialogMaterial()', 3, 'Subagents 三处 popup 沉浸材质保留');
  }

  // ── E. LoadingProgress 漏色（D12D-05/06/07/08）─────────────────────────────
  // DesktopModelPicker 两个 spinner 对齐 WebUI 精确色值，使用应用语义令牌而非系统 label-tertiary。
  const SPINNER_COLORS = { modelPicker: 'app.color.desktop_surface_label_tertiary' };
  const SPINNER_COLOR_DEFAULT = 'sys.color.font_tertiary';
  for (const [key, expected] of SPINNERS) {
    const token = SPINNER_COLORS[key] ?? SPINNER_COLOR_DEFAULT;
    const coloredNeedle = `.color($r('${token}'))`;
    const text = t[key] ?? '';
    const total = count(text, 'LoadingProgress()');
    if (total !== expected) problems.push(`✗ ${key}: LoadingProgress 应 ${expected} 处，实际 ${total}`);
    const colored = count(text, coloredNeedle);
    if (colored < expected) problems.push(`✗ ${key}: ${token} 着色应 ${expected} 处，实际 ${colored}`);
    let at = 0;
    while ((at = text.indexOf('LoadingProgress()', at)) !== -1) {
      const chain = text.slice(at, at + 260);
      if (!chain.includes(coloredNeedle)) {
        problems.push(`✗ ${key}: 存在未设 ${token} 的 LoadingProgress（偏移 ${at}）`);
      }
      at += 'LoadingProgress()'.length;
    }
    if (token !== SPINNER_COLOR_DEFAULT && text.includes(`.color($r('${SPINNER_COLOR_DEFAULT}'))`)) {
      problems.push(`✗ ${key}: 仍残留系统色 ${SPINNER_COLOR_DEFAULT}，应统一为 ${token}`);
    }
  }

  // ── F. DesktopConversationWidthHandle（D12D-12）────────────────────────────
  {
    absent('widthHandle', '#3C3C3D', '宽柄 glow 残留固定暗色 #3C3C3D');
    absent('widthHandle', '#E5E5E5', '宽柄 glow 残留固定亮色 #E5E5E5');
    absent('widthHandle', "from '@kit.LocalizationKit'", '宽柄残留系统色检测导入');
    absent('widthHandle', 'getConfigurationSync', '宽柄残留系统 colorMode 手写分支');
    need('widthHandle', "return $r('app.color.desktop_scrollbar_thumb');",
      '宽柄 glow=desktop_scrollbar_thumb 令牌');
  }

  // ── G. sidebar_toggle.svg BOM 与填充（D12D-11）─────────────────────────────
  {
    for (const [key, expected] of [['baseToggle', '#353638'], ['darkToggle', '#EBEEF2']]) {
      const svg = t[key] ?? '';
      if (!svg) { problems.push(`✗ 缺少 ${FILES[key]}`); continue; }
      if (hasBom(svg)) problems.push(`✗ ${key}: sidebar_toggle.svg 带 UTF-8 BOM`);
      if (!svg.startsWith('<svg')) problems.push(`✗ ${key}: SVG 首字符不是 '<'（BOM/杂质）`);
      if (count(svg, `fill="${expected}"`) !== 2) {
        problems.push(`✗ ${key}: sidebar_toggle.svg 应有 2 个 fill="${expected}"`);
      }
    }
  }
  return problems;
}

function loadRawBytes(rel) {
  const abs = join(ROOT, rel);
  return existsSync(abs) ? readFileSync(abs) : Buffer.alloc(0);
}

const texts = load();
const problems = judge(texts);
if (problems.length) {
  for (const p of problems) console.error(p);
  process.exit(1);
}
for (const rel of [FILES.baseToggle, FILES.darkToggle]) {
  const b = loadRawBytes(rel);
  if (b.length >= 3 && b[0] === 0xEF && b[1] === 0xBB && b[2] === 0xBF) {
    console.error(`✗ ${rel}: 原始字节以 UTF-8 BOM (EF BB BF) 开头`);
    process.exit(1);
  }
}
console.log('PASS R12-4 深色复核落地：轨迹/HoverCard/tooltip/spinner/宽柄/sidebar_toggle BOM 令牌与防回退');

if (process.argv.includes('--self-test')) {
  const setColor = (jsonText, name, value) => {
    const parsed = JSON.parse(jsonText);
    parsed.color = parsed.color.map((row) => (row.name === name ? { ...row, value } : row));
    return JSON.stringify(parsed, null, 2);
  };
  const dropColor = (jsonText, name) => {
    const parsed = JSON.parse(jsonText);
    parsed.color = parsed.color.filter((row) => row.name !== name);
    return JSON.stringify(parsed, null, 2);
  };
  const rep = (value, from, to) => {
    if (!value.includes(from)) throw new Error(`self-test 变异锚点缺失：${from}`);
    return value.replace(from, to);
  };
  const mutations = [
    ['轨迹 user 回退固定浅蓝', (s) => ({ ...s, trajectory: rep(s.trajectory,
      "case 'user': return $r('app.color.desktop_state_business_primary');", "case 'user': return '#6A9BE4';") }), /desktop_state_business_primary|固定 hex/],
    ['轨迹泳道标签回退 font_tertiary', (s) => ({ ...s, trajectory: rep(s.trajectory,
      ".fontColor($r('app.color.desktop_surface_label_caption')).position({ x: 0, y: TIMELINE_TOP })",
      ".fontColor($r('sys.color.font_tertiary')).position({ x: 0, y: TIMELINE_TOP })") }), /label-caption/],
    ['轨迹选区回退硬编码', (s) => ({ ...s, trajectory: rep(s.trajectory,
      "$r('app.color.desktop_trajectory_selection')", "'#1F4777E8'") }), /trajectory_selection|#1F4777E8/],
    ['轨迹 hover 线回退 opacity 0.4', (s) => ({ ...s, trajectory: rep(s.trajectory,
      ".opacity(1).hitTestBehavior(HitTestMode.None)", ".opacity(0.4).hitTestBehavior(HitTestMode.None)") }), /opacity/],
    ['Jobs 详情标题回退固定灰', (s) => ({ ...s, jobs: rep(s.jobs,
      ".fontColor($r('sys.color.font_primary')).maxLines(6)", ".fontColor('#CFD3D6').maxLines(6)") }), /jobs/],
    ['Jobs popupColor 回退 #29292A', (s) => ({ ...s, jobs: rep(s.jobs,
      "popupColor: $r('app.color.desktop_surface_layer1')", "popupColor: '#29292A'") }), /popupColor|#29292A/],
    ['Jobs hover 回退硬编码分支', (s) => ({ ...s, jobs: rep(s.jobs,
      "$r('app.color.desktop_surface_hover') : Color.Transparent)", "(this.dark() ? '#14FFFFFF' : '#0F263148') : Color.Transparent)") }), /hover|desktop_surface_hover/],
    ['Jobs tooltip 底色回退', (s) => ({ ...s, jobs: rep(s.jobs,
      "popupColor: $r('app.color.desktop_tooltip_fill')", "popupColor: '#29292A'") }), /tooltip_fill|#29292A/],
    ['Subagents 回退 HOVER 常量', (s) => ({ ...s, subagents: rep(s.subagents,
      'const FOLD_LIMIT: number = 5;', "const HOVER_COLOR: string = '#2C2C2E';\nconst FOLD_LIMIT: number = 5;") }), /HOVER_COLOR/],
    ['Subagents 标题回退 #FFFFFF', (s) => ({ ...s, subagents: rep(s.subagents,
      "Text(this.row.title).fontSize(Fs.SECONDARY).lineHeight(20).fontColor($r('sys.color.font_primary'))",
      "Text(this.row.title).fontSize(Fs.SECONDARY).lineHeight(20).fontColor('#FFFFFF')") }), /#FFFFFF|title/],
    ['Attachments spinner 漏色', (s) => ({ ...s, attachments: rep(s.attachments,
      "LoadingProgress().width(24).height(24).color($r('sys.color.font_tertiary'))",
      'LoadingProgress().width(24).height(24)') }), /attachments/],
    ['Remote spinner 漏色', (s) => ({ ...s, remote: rep(s.remote,
      "LoadingProgress().width(20).height(20).color($r('sys.color.font_tertiary')).key('desktopRemoteConnectionQrBusy')",
      "LoadingProgress().width(20).height(20).key('desktopRemoteConnectionQrBusy')") }), /remote/],
    ['ModelPicker spinner 漏色', (s) => ({ ...s, modelPicker: rep(s.modelPicker,
      "if (this.saving) { LoadingProgress().width(13).height(13).color($r('app.color.desktop_surface_label_tertiary')) }",
      'if (this.saving) { LoadingProgress().width(13).height(13) }') }), /modelPicker/],
    ['ModelPicker spinner 回退系统 font_tertiary', (s) => ({ ...s, modelPicker: rep(s.modelPicker,
      "LoadingProgress().width(13).height(13).color($r('app.color.desktop_surface_label_tertiary'))",
      "LoadingProgress().width(13).height(13).color($r('sys.color.font_tertiary'))") }), /modelPicker/],
    ['宽柄 glow 回退硬编码', (s) => ({ ...s, widthHandle: rep(s.widthHandle,
      "return $r('app.color.desktop_scrollbar_thumb');", "return '#3C3C3D';") }), /scrollbar_thumb|#3C3C3D/],
    ['base 令牌值漂移', (s) => ({ ...s, baseColor: setColor(s.baseColor, 'desktop_trajectory_context', '#000000') }), /base desktop_trajectory_context/],
    ['dark 缺少令牌', (s) => ({ ...s, darkColor: dropColor(s.darkColor, 'desktop_tooltip_fill') }), /dark desktop_tooltip_fill|同名键/],
    ['base SVG 回注 BOM', (s) => ({ ...s, baseToggle: '\uFEFF' + s.baseToggle }), /BOM/],
    ['sidebar_toggle fill 漂移', (s) => ({ ...s, darkToggle: s.darkToggle.replace(/#EBEEF2/g, '#FFFFFF') }), /fill=/],
    ['沉浸材质挂点丢失', (s) => ({ ...s, jobs: rep(s.jobs,
      'systemMaterial: dialogMaterial(),\n        onStateChange', 'onStateChange') }), /沉浸材质/],
  ];
  let failed = 0;
  for (const [name, mutate, pattern] of mutations) {
    let mutated;
    try {
      mutated = mutate(texts);
    } catch (err) {
      console.error(`✗ 自检变异体无法应用「${name}」：${err.message}`);
      failed += 1;
      continue;
    }
    const found = judge(mutated);
    if (!found.some((p) => pattern.test(p))) {
      console.error(`✗ 自检未判红「${name}」（期望命中 ${pattern}）`);
      failed += 1;
    }
  }
  if (failed) {
    console.error(`自检失败：${failed}/${mutations.length} 个变异体未判红。`);
    process.exit(3);
  }
  console.log(`自检通过：${mutations.length} 个变异体全部判红。`);
}