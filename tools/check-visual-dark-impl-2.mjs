#!/usr/bin/env node
// 第 8 轮任务 2「视觉/深色与无障碍残留收口（非插件、非 Workspace/ConversationPane）」门禁。
//
// 真源（随包 WebUI dist/core/work/dsh-core-0.3.0-rc.2+dshm.40/node_modules/@deepseek-ai/）：
//   - dsh-timeline/src/client/timeline.css:44,46-50,191-194,212,227；Schedule.tsx:274-439
//   - dsh-client-ui-theme/src/styles/design-platform.css:13,86-87,99,172,226,290,381,445
//     （chart-messages=static-blue-450 #4D93F8；state-done-primary 亮 violet-600 #7C3AED / 暗 violet-400 #A78BFA）
//   - dsh-client-ui-user-questions/src/client/QuestionComposer.module.css:270,492
//     （选中/高亮行底 interactive-bg-hover → 原生 desktop_surface_hover #0F263148 / #14FFFFFF）
//   - dsh-client-ui-sidebar-documentpreview/... `dsh_spreadsheet_fx` 图标随主题 label-tertiary
//   - dsh-client-ui-connector-account/src/client/components.tsx:20-26,238；Tag.module.css:4-14,16-52
//     （BADGE_TONE：checking/disconnected=outline、connecting=info、connected=success、unavailable=warning）
//   - dsh-client-remote-connection/src/client/RemoteConnectionSection.module.css:190-205,226-230
//     （.caution background=state-warn-tertiary，原生 desktop_surface_warn_tertiary #FEF5E7 / #27241F）
//   - dsh-client-ui-settings-models/src/client/ModelsSection.module.css:98-106,185-219,228-235
//     （行头编辑/移除钮需共享键盘焦点环，视觉不变）
//
// 用法：node tools/check-visual-dark-impl-2.mjs [--self-test]
// 退出码：0 通过；1 断言失败；3 自检变异体未判红或锚点未命中。
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  baseColor: 'entry/src/main/resources/base/element/color.json',
  darkColor: 'entry/src/main/resources/dark/element/color.json',
  baseSurface: 'entry/src/main/resources/base/element/desktop_surface_tokens.json',
  darkSurface: 'entry/src/main/resources/dark/element/desktop_surface_tokens.json',
  ruler: 'entry/src/main/ets/desktop/DesktopTimelineRuler.ets',
  interaction: 'entry/src/main/ets/desktop/DesktopInteractionPane.ets',
  delimited: 'entry/src/main/ets/desktop/DesktopDelimitedPreview.ets',
  connector: 'entry/src/main/ets/desktop/DesktopConnectorAccountView.ets',
  remote: 'entry/src/main/ets/desktop/DesktopRemoteConnection.ets',
  rowHead: 'entry/src/main/ets/view/DesktopModelProviderRowHead.ets',
};

function read(rel) {
  const abs = join(ROOT, rel);
  if (!existsSync(abs)) {
    console.error(`✗ 缺少受检文件 ${rel}`);
    process.exit(2);
  }
  return readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
}

function load() {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) out[key] = read(rel);
  return out;
}

function colorMap(jsonText, label, problems) {
  const map = new Map();
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch (error) {
    problems.push(`[A] ${label} 不是合法 JSON：${error.message}`);
    return map;
  }
  for (const row of parsed?.color ?? []) {
    if (row && typeof row.name === 'string' && typeof row.value === 'string') {
      if (map.has(row.name)) problems.push(`[A] ${label} 重复定义 ${row.name}`);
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

function slice(text, start, ends) {
  const at = text.indexOf(start);
  if (at < 0) return '';
  let to = text.length;
  for (const end of ends) {
    const next = text.indexOf(end, at + start.length);
    if (next >= 0 && next < to) to = next;
  }
  return text.slice(at, to);
}

function judge(src) {
  const problems = [];
  const fail = (code, msg) => { problems.push(`[${code}] ${msg}`); };
  const need = (code, text, needle, label) => {
    if (!text.includes(needle)) fail(code, `${label} 缺失：${needle}`);
  };
  const needRe = (code, text, re, label) => {
    if (!re.test(text)) fail(code, `${label} 缺失或不匹配：${re}`);
  };
  const exact = (code, text, re, expected, label) => {
    const got = (text.match(re) || []).length;
    if (got !== expected) fail(code, `${label} 数量应为 ${expected}，实际 ${got}`);
  };

  // ── A. 令牌值与旧令牌清理 ──────────────────────────────────────────────────────
  {
    const base = colorMap(src.baseColor, FILES.baseColor, problems);
    const dark = colorMap(src.darkColor, FILES.darkColor, problems);
    const baseSurface = colorMap(src.baseSurface, FILES.baseSurface, problems);
    const darkSurface = colorMap(src.darkSurface, FILES.darkSurface, problems);
    const expect = (name, baseWant, darkWant, note) => {
      const inBaseColor = base.get(name);
      const inBaseSurface = baseSurface.get(name);
      const inDarkColor = dark.get(name);
      const inDarkSurface = darkSurface.get(name);
      if (inBaseColor !== undefined && inBaseSurface !== undefined) {
        fail('A', `base ${name} 同时在 color.json 与 surface tokens 定义（${note}）`);
      }
      if (inDarkColor !== undefined && inDarkSurface !== undefined) {
        fail('A', `dark ${name} 同时在 color.json 与 surface tokens 定义（${note}）`);
      }
      const baseGot = inBaseColor ?? inBaseSurface;
      const darkGot = inDarkColor ?? inDarkSurface;
      if (baseGot !== baseWant) fail('A', `base ${name} 期望 ${baseWant}，实际 ${baseGot ?? '缺失'}（${note}）`);
      if (darkGot !== darkWant) fail('A', `dark ${name} 期望 ${darkWant}，实际 ${darkGot ?? '缺失'}（${note}）`);
    };
    expect('desktop_state_done_primary', '#7C3AED', '#A78BFA', 'design-platform.css:290,445 state-done-primary');
    expect('desktop_chart_messages', '#4D93F8', '#4D93F8', 'design-platform.css:226,381 chart-messages');
    expect('desktop_surface_hover', '#0F263148', '#14FFFFFF', 'interactive-bg-hover（QuestionComposer.module.css:270,492）');
    expect('desktop_surface_warn_tertiary', '#FEF5E7', '#27241F', 'RemoteConnectionSection.module.css:190-205 .caution');
    expect('desktop_surface_warn_tint', '#1FF59E0B', '#1FF59E0B', 'Tag.module.css:49-52 warning 12%');
    expect('desktop_state_success_background', '#1A22C55E', '#1A22C55E', 'Tag.module.css:39-42 success 10%');
    expect('desktop_state_business_background', '#1A4176E6', '#1A7AAAFF', 'Tag.module.css:44-47 info 10%');
    expect('desktop_hairline_l4', '#29000000', '#33FFFFFF', 'Tag.module.css:16-19 outline border-l4');
    for (const [tier, map] of [['base', base], ['dark', dark]]) {
      if (map.has('desktop_connector_connected')) {
        fail('A', `${tier} 残留非令牌旧色 desktop_connector_connected（D7-15 应删除）`);
      }
    }
  }

  // ── B. DesktopTimelineRuler：层级色语义令牌 + R7-13 a11y 不回退 ─────────────────
  {
    const t = src.ruler;
    if (t.includes('LEVEL_COLORS')) fail('B', 'Ruler 仍残留写死调色板 LEVEL_COLORS');
    for (const oldHex of ['#4084DB', '#43A977', '#7B70D3', '#C98730', '#D46876']) {
      if (t.includes(oldHex)) fail('B', `Ruler 仍残留旧层级色 ${oldHex}`);
    }
    needRe('B', t,
      /private levelColor\(level: number\): Resource \{[\s\S]{0,620}?case 0: return \$r\('app\.color\.desktop_chart_messages'\);[\s\S]{0,160}?case 1: return \$r\('app\.color\.desktop_state_success_primary'\);[\s\S]{0,160}?case 2: return \$r\('app\.color\.desktop_state_done_primary'\);[\s\S]{0,160}?case 3: return \$r\('app\.color\.desktop_state_warn_primary'\);[\s\S]{0,160}?case 4: return \$r\('app\.color\.desktop_state_error_primary'\);[\s\S]{0,160}?default: return \$r\('app\.color\.desktop_chart_messages'\);/,
      'Ruler 层级色映射（chart-messages / success / done / warn / error / 缺省 chart-messages）');
    need('B', t,
      "Circle({ width: 6, height: 6 }).fill(level < this.configured.length ? this.levelColor(level) : Color.Transparent)",
      'Ruler 层级圆点填充');
    need('B', t, '.stroke(this.levelColor(level)).strokeWidth(1)', 'Ruler 层级圆点描边');
    needRe('B', t,
      /\.borderColor\(\{ left: \$r\('app\.color\.desktop_hairline_l2'\), bottom: this\.focusLevel === level \?\s*\n\s*this\.levelColor\(level\) : \$r\('app\.color\.desktop_hairline_l2'\) \}\)/,
      'Ruler 选中层级底边色');
    needRe('B', t,
      /\.borderColor\(block\.report\.source === 'no-activity' \? \$r\('app\.color\.desktop_hairline_l2'\) : this\.levelColor\(block\.report\.level\)\)/,
      'Ruler 报告块左边色');
    // R7-13 层级/保存周期/报告块 a11y 与焦点环保留。
    need('B', t, '.accessibilityDescription(this.savedPeriodDescription(level))', 'Ruler 保存周期说明');
    need('B', t, '.accessibilityText(this.blockAccessibilityText(block))', 'Ruler 报告块动作名');
    need('B', t, ".accessibilityGroup(false).accessibilityText($r('app.string.desktop_timeline_reports'))", 'Ruler 表头分组名');
    need('B', t, 'this.syncEmptyAnnouncement(nextEmpty);', 'Ruler 空窗口单次播报');
    exact('B', t, /focusBox\(desktopFocusBox\(\)\)/g, 6, 'Ruler 焦点环');
    exact('B', t, /focusOnTouch\(false\)/g, 6, 'Ruler focusOnTouch(false)');
    need('B', t, '.focusBox({ strokeWidth: LengthMetrics.vp(0) })', 'Ruler 键盘锚点');
  }

  // ── C. DesktopInteractionPane：D7-04 hover 底改半透明 interactive-bg-hover ──────
  {
    const t = src.interaction;
    if (t.includes('app.color.desktop_hover_fill')) fail('C', 'InteractionPane 仍引用不透明 desktop_hover_fill');
    exact('C', t, /app\.color\.desktop_surface_hover/g, 5, 'InteractionPane desktop_surface_hover');
    // R14-V03：PlanReview/Question 5 钮统一 outline/primary md（h36/r12/pad 0 14/0.5 border-l3/hover/disabled .4）。
    need('C', t, ".key('desktopPlanReviewDiscuss').height(36).padding({ left: 14, right: 14, top: 0, bottom: 0 })",
      'InteractionPane PlanReview 讨论钮 outline md');
    need('C', t, ".key('desktopPlanReviewApprove').height(36)", 'InteractionPane PlanReview 批准钮 primary md');
    need('C', t, ".key('desktopQuestionHold').height(36)", 'InteractionPane 等待钮 outline md');
    need('C', t, ".key('desktopQuestionSkip').height(36)", 'InteractionPane 跳过钮 outline md');
    need('C', t, ".key('desktopQuestionContinue').height(36)", 'InteractionPane 继续/提交钮 primary md');
    exact('C', t, /app\.color\.desktop_approval_primary_hover/g, 2, 'InteractionPane primary hover');
    exact('C', t, /\.enabled\(!this\.questionLocked\(\)\)\.opacity\(this\.questionLocked\(\) \? 0\.4 : 1\)/g, 4,
      'InteractionPane disabled opacity');
    need('C', t,
      ".backgroundColor(!question.multi && this.selected(option.label) ? $r('app.color.desktop_surface_hover') : Color.Transparent)",
      'InteractionPane 选项选中底');
    need('C', t,
      "this.customHighlighted(question) ? $r('app.color.desktop_surface_hover') : Color.Transparent)",
      'InteractionPane 自定义输入高亮底');
    need('C', t, '.accessibilityChecked(this.selected(option.label))', 'InteractionPane 选项选中语义');
    need('C', t, '.accessibilityRole(question.multi ? AccessibilityRoleType.CHECKBOX : AccessibilityRoleType.RADIO)', 'InteractionPane 选项角色');
  }

  // ── D. DesktopDelimitedPreview：D7-14 fx 图标随主题 label-tertiary ──────────────
  {
    const t = src.delimited;
    needRe('D', t,
      /Image\(\$r\('app\.media\.dsh_spreadsheet_fx'\)\)\.width\(18\)\.height\(18\)\.supportSvg2\(true\)\s*\n\s*\.margin\(\{ left: 12, right: 12 \}\)\.colorFilter\(\$r\('app\.color\.desktop_surface_label_tertiary'\)\)/,
      'DelimitedPreview fx 图标 fillColor');
    need('D', t, '.focusBox({ strokeWidth: LengthMetrics.vp(0) })', 'DelimitedPreview 地址栏键盘锚点');
  }

  // ── E. DesktopConnectorAccountView：D7-15 状态色 / Tag 徽标语义 ──────────────────
  {
    const t = src.connector;
    needRe('E', t,
      /function stateColor\(phase: string\): Resource \{[\s\S]{0,260}?case 'checking':\s*\n\s*case 'connecting': return \$r\('app\.color\.desktop_state_business_primary'\);[\s\S]{0,160}?case 'connected': return \$r\('app\.color\.desktop_state_success_primary'\);[\s\S]{0,160}?case 'unavailable': return \$r\('app\.color\.desktop_state_warn_primary'\);[\s\S]{0,160}?default: return \$r\('sys\.color\.font_tertiary'\);/,
      '连接器状态色映射');
    if (t.includes('sys.color.brand')) fail('E', 'ConnectorAccountView 仍残留系统 brand 色');
    if (t.includes('desktop_connector_connected')) fail('E', 'ConnectorAccountView 仍引用旧 non-token 绿 desktop_connector_connected');
    needRe('E', t,
      /function toneFill\(phase: string\): ResourceColor \{[\s\S]{0,420}?case 'connecting': return \$r\('app\.color\.desktop_state_business_background'\);[\s\S]{0,160}?case 'connected': return \$r\('app\.color\.desktop_state_success_background'\);[\s\S]{0,160}?case 'unavailable': return \$r\('app\.color\.desktop_surface_warn_tint'\);[\s\S]{0,120}?default: return Color\.Transparent;/,
      'Tag 徽标 tone 底色映射');
    needRe('E', t,
      /function toneOutline\(phase: string\): boolean \{\s*\n\s*return phase !== 'connecting' && phase !== 'connected' && phase !== 'unavailable';/,
      'Tag outline 判定');
    needRe('E', t,
      /Text\(this\.text\)\.key\('desktopConnectorBadge'\)\.fontSize\(Fs\.MICRO\)\.lineHeight\(17\)(?:\s*\/\/ token-exempt:[^\n]*)?\s*\n\s*\.fontWeight\(FontWeight\.Medium\)\.maxLines\(1\)\.fontColor\(toneInk\(this\.phase\)\)\s*\n\s*\.padding\(\{ top: 1, bottom: 1, left: 8, right: 8 \}\)\s*\n\s*\.backgroundColor\(toneFill\(this\.phase\)\)\.borderRadius\(Radius\.PILL\)\s*\n\s*\.borderWidth\(DESKTOP_HAIRLINE_BORDER\)\s*\n\s*\.borderColor\(toneOutline\(this\.phase\) \? \$r\('app\.color\.desktop_hairline_l4'\) : Color\.Transparent\)/,
      'DesktopConnectorBadge Tag 语义（几何/字色/底色/描边）');
    exact('E', t, /app\.color\.desktop_state_error_primary/g, 2, 'Connector 错误语义色');
    need('E', t, '.accessibilityRole(AccessibilityRoleType.ALERT_DIALOG)', 'Connector 弹层角色');
  }

  // ── F. DesktopRemoteConnection：D7-01 warn 底改既有 state-warn-tertiary ────────
  {
    const t = src.remote;
    if (t.includes('desktop_approval_warning_background')) fail('F', 'RemoteConnection 仍引用旧 desktop_approval_warning_background');
    exact('F', t, /backgroundColor\(\$r\('app\.color\.desktop_surface_warn_tertiary'\)\)/g, 2, 'RemoteConnection warn 提示底');
    // R51 F08：Remote warn 描边改 0.5 hairline 语义档 desktop_state_warn_border（旧 warn_primary 实芯描边 → 回退必须判红）。
    exact('F', t, /\.border\(\{ width: 0\.5, color: \$r\('app\.color\.desktop_state_warn_border'\) \}\)/g, 2, 'RemoteConnection warn 描边');
    if (t.includes("color: $r('app.color.desktop_state_warn_primary') }")) fail('F', 'RemoteConnection 警告描边回退为旧 desktop_state_warn_primary');
    exact('F', t, /focusBox\(desktopFocusBox\(\)\)/g, 3, 'RemoteConnection 焦点环');
    exact('F', t, /focusOnTouch\(false\)/g, 3, 'RemoteConnection focusOnTouch(false)');
  }

  // ── G. DesktopModelProviderRowHead：补按钮 focusBox（不改视觉/行为） ─────────────
  {
    const t = src.rowHead;
    need('G', t, "import { desktopFocusBox } from '../desktop/DesktopFocus';", 'RowHead 焦点环导入');
    exact('G', t, /focusBox\(desktopFocusBox\(\)\)/g, 2, 'RowHead 焦点环');
    exact('G', t, /focusOnTouch\(false\)/g, 2, 'RowHead focusOnTouch(false)');
    const edit = slice(t, ".key('desktopModelProviderEdit-' + this.rowKey)", ['if (this.removable) {']);
    need('G', edit, '.focusBox(desktopFocusBox()).focusOnTouch(false)', 'RowHead 编辑钮焦点环');
    need('G', edit, '.accessibilitySelected(this.editing).onClick(this.onEdit)', 'RowHead 编辑钮选中态与回调');
    const remove = slice(t, ".key('desktopModelProviderRemove-' + this.rowKey)", ['}.flexShrink(0)']);
    need('G', remove, '.focusBox(desktopFocusBox()).focusOnTouch(false)', 'RowHead 移除钮焦点环');
    need('G', remove, '.enabled(this.writable).onClick((): void => { if (this.writable) { this.onRemove(); } })', 'RowHead 移除钮 writable 门控');
    need('G', t, '.constraintSize({ minHeight: 28 })', 'RowHead 行高');
    need('G', t, ".accessibilityText($r('app.string.desktop_model_provider_row_edit_named', this.providerName()))", 'RowHead 编辑钮读屏名');
    need('G', t, ".accessibilityText($r('app.string.desktop_model_provider_row_remove_named', this.providerName()))", 'RowHead 移除钮读屏名');
  }

  return problems;
}

function main() {
  const sources = load();
  const problems = judge(sources);
  if (process.argv.includes('--self-test')) {
    if (problems.length > 0) {
      for (const p of problems) console.error('  ' + p);
      console.error('自检中止：干净工作树先判红。');
      return 1;
    }
    const mutations = [
      ['done 令牌亮档回旧紫 #7B70D3', 'baseColor',
        (t) => t.replace('"name": "desktop_state_done_primary",\n      "value": "#7C3AED"', '"name": "desktop_state_done_primary",\n      "value": "#7B70D3"'), /\[A\].*desktop_state_done_primary/],
      ['chart-messages 暗档回旧蓝 #4084DB', 'darkColor',
        (t) => t.replace('"name": "desktop_chart_messages",\n      "value": "#4D93F8"', '"name": "desktop_chart_messages",\n      "value": "#4084DB"'), /\[A\].*desktop_chart_messages/],
      ['旧 connector 绿令牌回流', 'baseColor',
        (t) => t.replace('"name": "workspace_border",', '"name": "desktop_connector_connected", "value": "#23854A" },\n    { "name": "workspace_border",'), /\[A\].*desktop_connector_connected/],
      ['warn-tertiary 回旧暖底', 'baseSurface',
        (t) => t.replace('{ "name": "desktop_surface_warn_tertiary", "value": "#FEF5E7" }', '{ "name": "desktop_surface_warn_tertiary", "value": "#FFF4E1" }'), /\[A\].*desktop_surface_warn_tertiary/],
      ['Ruler 层级色写死旧调色板', 'ruler',
        (t) => t.replace("case 2: return $r('app.color.desktop_state_done_primary');", "case 2: return $r('app.color.desktop_state_business_primary');"), /\[B\].*层级色映射/],
      ['Ruler 层级圆点回硬编码数组', 'ruler',
        (t) => t.replace("const MIN_COLUMN: number = 48;", "const MIN_COLUMN: number = 48;\nconst LEVEL_COLORS: string[] = ['#4084DB'];"), /\[B\].*LEVEL_COLORS/],
      ['Ruler 保存周期 a11y 回退', 'ruler',
        (t) => t.replace('.accessibilityDescription(this.savedPeriodDescription(level))', ''), /\[B\].*保存周期说明/],
      ['InteractionPane hover 底回不透明', 'interaction',
        (t) => t.replace("$r('app.color.desktop_surface_hover')", "$r('app.color.desktop_hover_fill')"), /\[C\].*desktop_hover_fill/],
      ['InteractionPane 跳过钮尺寸回退 h28', 'interaction',
        (t) => t.replace(".key('desktopQuestionSkip').height(36)", ".key('desktopQuestionSkip').height(28)"), /\[C\].*跳过钮 outline md/],
      ['InteractionPane 主按钮 hover 丢 primary-hover', 'interaction',
        (t) => t.replace('$r(\'app.color.desktop_approval_primary_hover\') : $r(\'app.color.desktop_action_fill\'))\n            .enabled(!this.questionLocked())', '$r(\'app.color.desktop_surface_hover\') : $r(\'app.color.desktop_action_fill\'))\n            .enabled(!this.questionLocked())'), /\[C\].*primary hover/],
      ['DelimitedPreview fx 丢 fillColor', 'delimited',
        (t) => t.replace(".margin({ left: 12, right: 12 }).colorFilter($r('app.color.desktop_surface_label_tertiary'))", '.margin({ left: 12, right: 12 })'), /\[D\].*fx 图标/],
      ['Connector connected 回旧令牌', 'connector',
        (t) => t.replace("case 'connected': return $r('app.color.desktop_state_success_primary');", "case 'connected': return $r('app.color.desktop_connector_connected');"), /\[E\].*/],
      ['Connector 徽标丢 tint 底', 'connector',
        (t) => t.replace('.backgroundColor(toneFill(this.phase))', '.backgroundColor(Color.Transparent)'), /\[E\].*DesktopConnectorBadge/],
      ['Connector outline 描边回 workspace_border', 'connector',
        (t) => t.replace("toneOutline(this.phase) ? $r('app.color.desktop_hairline_l4') : Color.Transparent", "$r('app.color.workspace_border')"), /\[E\].*DesktopConnectorBadge/],
      ['Remote 提示底回 approval', 'remote',
        (t) => t.replace("backgroundColor($r('app.color.desktop_surface_warn_tertiary'))", "backgroundColor($r('app.color.desktop_approval_warning_background'))"), /\[F\].*approval/],
      ['Remote warn 描边回旧 warn_primary', 'remote',
        (t) => t.replace("color: $r('app.color.desktop_state_warn_border')", "color: $r('app.color.desktop_state_warn_primary')"), /\[F\].*warn 描边/],
      ['RowHead 编辑钮丢焦点环', 'rowHead',
        (t) => t.replace("borderRadius(Radius.S)\n              .focusBox(desktopFocusBox()).focusOnTouch(false)\n              .padding({ left: 10, right: 10 }).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_primary'))", "borderRadius(Radius.S)\n              .padding({ left: 10, right: 10 }).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_primary'))"), /\[G\].*焦点环/],
      ['RowHead 移除钮丢 focusOnTouch', 'rowHead',
        (t) => t.replace("borderRadius(Radius.S)\n              .focusBox(desktopFocusBox()).focusOnTouch(false)\n              .padding({ left: 10, right: 10 }).fontSize(Fs.CAPTION)\n", "borderRadius(Radius.S)\n              .focusBox(desktopFocusBox())\n              .padding({ left: 10, right: 10 }).fontSize(Fs.CAPTION)\n"), /\[G\].*focusOnTouch/],
    ];
    let failed = 0;
    for (const [name, key, mutate, expected] of mutations) {
      const changed = mutate(sources[key]);
      if (changed === sources[key]) {
        console.log(`  FAIL 自检锚点未命中：${name}`);
        failed += 1;
        continue;
      }
      const found = judge({ ...sources, [key]: changed });
      if (found.length === 0 || !found.some((p) => expected.test(p))) {
        console.log(`  FAIL 自检未判红：${name}`);
        failed += 1;
      } else {
        console.log(`  PASS 自检判红：${name}`);
      }
    }
    if (failed > 0) {
      console.log(`✗ 门禁自检失败：${failed} / ${mutations.length}`);
      return 3;
    }
    console.log(`门禁自检通过：${mutations.length} 个变异体全部判红。`);
  }
  if (problems.length > 0) {
    for (const p of problems) console.log(p);
    console.log(`✗ 第 8 轮视觉/深色与无障碍残留门禁失败：${problems.length} 项`);
    return 1;
  }
  console.log('✓ 第 8 轮视觉/深色与无障碍残留门禁通过：时间轴层级令牌 / hover 底 / fx 图标 / 连接器 Tag / 远程 warn 底 / 行头焦点环。');
  return 0;
}

process.exit(main());