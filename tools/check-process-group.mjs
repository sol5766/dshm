#!/usr/bin/env node
/**
 * 工具组头 / ProcessPane 结构 1:1 门禁（2026-12-16 第二轮任务 E）。
 *
 * 本轮把原生折叠组头从旧 `TurnProcessNodeView` 结构（33+delta 固定高 + 底线 + 尾箭头旋转）
 * 改为当前 WebUI 真正渲染进程组的 `ChatGroupSeat.tsx` / `ChatGroupSeat.module.css`：
 *   · 无底线，仅展开时 8px 底部内距（`.title[aria-expanded="true"]`）；
 *   · leading 16+delta 方槽内放活动图标，hover/展开时原位切 chevron 上/下图标；
 *   · 标签 body 字号 24+delta，运行详情以 ` · ` 拼在同一行；
 *   · 成员行相邻间距 4px；
 *   · leading 类别与 `process-activity.ts:9-23` 的 `activity(name)` 一致，
 *     `closed → counts[0] ?? thinking`、未关闭 → `running ?? thinking`（DesktopToolLog 补只读 closed）。
 *
 * 用法：
 *   node tools/check-process-group.mjs              # 检查
 *   node tools/check-process-group.mjs --self-test  # 注入式自检（每条断言都有变异体）
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const PROCESS = 'entry/src/main/ets/desktop/DesktopProcessPane.ets';
const TOOL_LOG = 'entry/src/main/ets/desktop/DesktopToolLog.ets';
const MEDIA_DIR = 'entry/src/main/resources/base/media';

const ICON_RULES = [
  [/activity === 'thinking'[\s\S]{0,80}?dsh_chat_think_outline/, 'thinking → dsh_chat_think_outline'],
  [/activity === 'read' \|\| activity === 'readImage' \|\| activity === 'webFetch'[\s\S]{0,100}?dsh_preset_browse/, 'read/readImage/webFetch → dsh_preset_browse'],
  [/activity === 'search'[\s\S]{0,80}?dsh_workspace_search_outline/, 'search → dsh_workspace_search_outline'],
  [/activity === 'edit' \|\| activity === 'write'[\s\S]{0,90}?dsh_dock_edit/, 'edit/write → dsh_dock_edit'],
  [/activity === 'commands'[\s\S]{0,80}?dsh_compaction_api_outline/, 'commands → dsh_compaction_api_outline'],
  [/activity === 'code'[\s\S]{0,80}?dsh_cordis_code_outline/, 'code → dsh_cordis_code_outline'],
  [/activity === 'webSearch'[\s\S]{0,80}?dsh_browser_globe_outline/, 'webSearch → dsh_browser_globe_outline'],
  [/activity === 'subagents'[\s\S]{0,80}?dsh_team_users_outline/, 'subagents → dsh_team_users_outline'],
  [/activity === 'plan'[\s\S]{0,80}?dsh_plan_mode_icon/, 'plan → dsh_plan_mode_icon'],
  [/activity === 'questions'[\s\S]{0,80}?dsh_question_outline/, 'questions → dsh_question_outline'],
  [/activity === 'context'[\s\S]{0,90}?dsh_context_injection_outline/, 'context → dsh_context_injection_outline'],
  [/return \$r\('app\.media\.dsh_skill_outline'\);/, '其余类别（tools/sparkle）→ dsh_skill_outline']
];

const ACTIVITY_CASES = [
  ['read', 'read'], ['read_image', 'readImage'],
  ['grep', 'search'], ['glob', 'search'], ['notebook_inspect', 'search'],
  ['write', 'write'], ['edit', 'edit'], ['apply_patch', 'edit'],
  ['bash', 'commands'], ['pwsh', 'commands'], ['exec_command', 'commands'], ['write_stdin', 'commands'],
  ['terminal_create', 'commands'],
  ['run_code', 'code'], ['cua_run_code', 'code'],
  ['web_search', 'webSearch'], ['web_fetch', 'webFetch'],
  ['subagent', 'subagents'], ['subagent_wait', 'subagents'],
  ['todo_write', 'plan'], ['create_goal', 'plan'], ['update_goal', 'plan'], ['get_goal', 'plan'],
  ['ask_user_question', 'questions'], ['request_user_input', 'questions'],
  ['mystery_tool', 'tools']
];

function sliceBetween(text, startMarker, endMarker) {
  const start = text.indexOf(startMarker);
  if (start < 0) { return ''; }
  const end = text.indexOf(endMarker, start + startMarker.length);
  return end < 0 ? text.slice(start) : text.slice(start, end);
}

/** 从 ArkTS 源码截出 `desktopProcessActivity`，去掉简单类型标注后在 Node 里验证行为。 */
function activityFromSource(process) {
  const start = process.indexOf('function desktopProcessActivity(');
  if (start < 0) { return undefined; }
  const end = process.indexOf('\n}', start);
  if (end < 0) { return undefined; }
  let body = process.slice(start, end + 2);
  body = body.replace(/\(name:\s*string\):\s*string\s*\{/, '(name) {');
  try {
    return new Function(body + '; return desktopProcessActivity;')();
  } catch {
    return undefined;
  }
}

function judge(texts) {
  const process = texts.process;
  const toolLog = texts.toolLog;
  const problems = [];
  const header = sliceBetween(process, 'private GroupHeader(', 'build() {');
  const build = sliceBetween(process, 'build() {', '\n}');
  if (header.length === 0) { problems.push('✗ 未找到 @Builder GroupHeader（组头结构缺失）'); }
  if (build.length === 0) { problems.push('✗ 未找到 build()（ProcessPane 结构缺失）'); }

  // 1. 组头无底线（ChatGroupSeat.module.css:5-21 `.title { border: 0 }`）。
  if (/\.border\(\{ width: \{ bottom:/.test(process)) {
    problems.push('✗ 组头仍画底线（ChatGroupSeat.module.css:5-21 `.title` border:0）');
  }
  // 2. 组头高度 = 24+delta，展开时 +8（ChatGroupSeat.module.css:15 + 98-100）。
  if (!/\.height\(24 \+ desktopContentFontDelta\(this\.bodySize\) \+ \(this\.expanded \? 8 : 0\)\)/.test(process)) {
    problems.push('✗ 组头高度未按 24+delta（展开 +8，ChatGroupSeat.module.css:15,98-100）');
  }
  // 3. padding-bottom 仅展开态为 8（ChatGroupSeat.module.css:98-100）。
  if (!/\.padding\(\{ left: 0, right: 0, top: 0, bottom: this\.expanded \? 8 : 0 \}\)/.test(process)) {
    problems.push('✗ 组头底内距未按仅展开态 8px（ChatGroupSeat.module.css:98-100）');
  }
  // 4. Row gap 6（ChatGroupSeat.module.css:8）。
  if (!header.includes('Row({ space: 6 })')) {
    problems.push('✗ 组头 Row 间距未取 gap 6（ChatGroupSeat.module.css:8）');
  }
  // 5. leading 槽 16+delta 方形（ChatGroupSeat.module.css:31-37）。
  if (!/\.width\(16 \+ desktopContentFontDelta\(this\.bodySize\)\)\.height\(16 \+ desktopContentFontDelta\(this\.bodySize\)\)/.test(header)) {
    problems.push('✗ 组头 leading 槽未取 16+delta 方形（ChatGroupSeat.module.css:31-37）');
  }
  // 6. hover/展开时 leading 槽内切箭头，上下按展开切换（ChatGroupSeat.tsx:125-127；module.css:109-114）。
  if (!header.includes('this.groupHovered || this.expanded') ||
    !/this\.expanded \? \$r\('app\.media\.dsh_queue_chevron_up_outline'\) :\s*\$r\('app\.media\.dsh_queue_chevron_down_outline'\)/.test(header)) {
    problems.push('✗ 组头箭头未在 hover/展开时于 leading 槽内切上/下箭头（ChatGroupSeat.tsx:125-127）');
  }
  // 7. 不再用 180° 旋转箭头（旧 TurnProcessNodeView 结构）。
  if (/\.rotate\(\{ angle: this\.expanded \? 180/.test(process)) {
    problems.push('✗ 组头仍旋转 180° 尾箭头（旧 TurnProcessNodeView 结构，ChatGroupSeat 用上/下图标互换）');
  }
  // 8. 图标尺寸：thinking 16+delta，其余 14+delta（ChatGroupSeat.module.css:42-50）。
  if (!process.includes("return (activity === 'thinking' ? 16 : 14) + desktopContentFontDelta(this.bodySize);")) {
    problems.push('✗ leading 图标尺寸未按 thinking 16+delta / 其余 14+delta（ChatGroupSeat.module.css:42-50）');
  }
  // 9. 类别 → 图标映射完整且资产存在（ChatGroupSeat.tsx:40-56）。
  const iconBody = sliceBetween(process, 'private processIcon(', 'private processIconSize(');
  for (const [pattern, label] of ICON_RULES) {
    if (!pattern.test(iconBody)) { problems.push(`✗ 组头图标映射缺失/不符：${label}（ChatGroupSeat.tsx:40-56）`); }
  }
  for (const name of ['dsh_chat_think_outline', 'dsh_preset_browse', 'dsh_workspace_search_outline',
    'dsh_dock_edit', 'dsh_compaction_api_outline', 'dsh_cordis_code_outline', 'dsh_browser_globe_outline',
    'dsh_team_users_outline', 'dsh_plan_mode_icon', 'dsh_question_outline', 'dsh_context_injection_outline',
    'dsh_skill_outline']) {
    if (!existsSync(join(MEDIA_DIR, `${name}.svg`))) {
      problems.push(`✗ 组头图标资产不存在：${name}.svg`);
    }
  }
  // 10. 工具名类别映射与 WebUI process-activity.ts:9-23 行为一致。
  const classify = activityFromSource(process);
  if (classify === undefined) {
    problems.push('✗ 无法加载 desktopProcessActivity 类别映射（process-activity.ts:9-23）');
  } else {
    for (const [tool, expected] of ACTIVITY_CASES) {
      if (classify(tool) !== expected) {
        problems.push(`✗ 组头类别映射与 process-activity.ts:9-23 不一致：${tool} 应为 ${expected}，实际 ${classify(tool)}`);
      }
    }
  }
  // 11. 关闭组取排名首位类别、进行中组取最新运行类别，否则 thinking（ChatGroupSeat.tsx:114-119）。
  if (!process.includes('const closed: boolean = this.group?.closed === true;') ||
    !process.includes('const ranked: string[] = desktopProcessRank(order, counts);') ||
    !process.includes("activity = ranked.length > 0 ? ranked[0] : 'thinking';")) {
    problems.push('✗ 组头类别未按 closed → counts[0] / 未关闭 → running ?? thinking（ChatGroupSeat.tsx:114-119）');
  }
  if (!process.includes('if ((counts.get(remaining[i]) ?? 0) > (counts.get(remaining[best]) ?? 0)) { best = i; }')) {
    problems.push('✗ 计数并列未保留首次出现顺序（processActivity.js:29-35）');
  }
  // 12. 运行摘要与标题同一行、以 separator 拼接、仅未关闭且 liveProcessDetail（ChatGroupSeat.tsx:117-118）。
  if (!process.includes("if (detail.length > 0) { label = label + this.resourceText($r('app.string.desktop_process_separator')) + detail; }") ||
    !process.includes('const detail: string = this.liveProcessDetail ?') ||
    !process.includes("desktopProcessLiveDetail(running.item.toolName, running.item.toolArgs) : '';")) {
    problems.push('✗ 组头运行详情未以 " · " 拼在同一标题且受 liveProcessDetail/未关闭约束（ChatGroupSeat.tsx:117-118）');
  }
  // 13. 组头文字样式与 label 一致：bodySize / 24+delta / groupInk；无旧 caption 详情、无 LoadingProgress。
  if (!header.includes('Text(view.label).fontSize(this.bodySize)') ||
    !header.includes('.lineHeight(24 + desktopContentFontDelta(this.bodySize))') ||
    header.includes('Fs.CAPTION') || process.includes('LoadingProgress()')) {
    problems.push('✗ 组头标题/详情样式或加载指示未对齐（WebUI 无 spinner，摘要继承标题 bodySize/24+delta/groupInk）');
  }
  // 14. hover 文字色同时作用于标签与 leading 图标（ChatGroupSeat.module.css:13,23-27；图标 currentColor）。
  if (!header.includes('.fontColor(this.groupInk())') || !header.includes('.colorFilter(this.groupInk())')) {
    problems.push('✗ 组头标签/leading 图标未共用 groupInk（hover tertiary→secondary，ChatGroupSeat.module.css:23-27）');
  }
  // 15. 成员行相邻间距 4px，组头与首行之间不再额外叠加 Column space（ChatGroupSeat.module.css:150-151）。
  if (!process.includes('Column({ space: 4 }) {') || !build.includes('Column() {')) {
    problems.push('✗ 组内成员相邻间距未取 4px（ChatGroupSeat.module.css:150-151）');
  }
  if (!/build\(\) \{\s*Column\(\) \{/.test(process)) {
    problems.push('✗ 根 Column 不应有 space（组头到首行只由展开态 8px 底内距承担，ChatGroupSeat.module.css:98-100）');
  }
  // 16. 无障碍：按钮暴露展开态（aria-expanded）。
  if (!build.includes('.accessibilitySelected(this.expanded)')) {
    problems.push('✗ 组头按钮缺少 accessibilitySelected(this.expanded) 映射 aria-expanded');
  }
  // 17. DesktopToolLog 只读派生 closed：新建/缓存叶子刷新/turn end 失效/按段复制/合并传播。
  const groupIface = sliceBetween(toolLog, 'export interface DesktopProcessGroup {', '\n}');
  if (!/closed\?: boolean;/.test(groupIface)) {
    problems.push('✗ DesktopToolLog：DesktopProcessGroup 缺少只读派生 closed 字段');
  }
  if (!toolLog.includes('closed: this.closed.has(root.turn)')) {
    problems.push('✗ DesktopToolLog：新建/缓存组未写入 closed = closed.has(root.turn)');
  }
  if (!toolLog.includes('cached.closed = this.closed.has(root.turn);')) {
    problems.push('✗ DesktopToolLog：复用完成叶子时未刷新 closed 字段');
  }
  const turnEnd = sliceBetween(toolLog, "if (type === 'turn/end' && turn > 0) {", 'return false;');
  if (!turnEnd.includes('this.cachedGroups = undefined;')) {
    problems.push('✗ DesktopToolLog：turn/end 未失效 cachedGroups，组头 closed 会滞后');
  }
  if (!toolLog.includes('closed: group.closed === true')) {
    problems.push('✗ DesktopToolLog：desktopToolTranscriptItem 未复制 closed 到段落 process');
  }
  if (!toolLog.includes('if (process.closed === true) { tail.closed = true; }')) {
    problems.push('✗ DesktopToolLog：mergeDesktopToolTranscriptItems 未向合并后的 tail 传播 closed');
  }
  return problems;
}

function mutateSlice(text, startMarker, endMarker, target, replacement) {
  const start = text.indexOf(startMarker);
  if (start < 0) { throw new Error(`mutateSlice missing start: ${startMarker}`); }
  let end = text.indexOf(endMarker, start + startMarker.length);
  if (end < 0) { end = text.length; }
  const slice = text.slice(start, end);
  if (!slice.includes(target)) { throw new Error(`mutateSlice missing target: ${target}`); }
  return text.slice(0, start) + slice.split(target).join(replacement) + text.slice(end);
}

function replaceOnce(text, target, replacement) {
  if (!text.includes(target)) { throw new Error(`replaceOnce missing target: ${target}`); }
  return text.split(target).join(replacement);
}

const MUTANTS = [
  ['组头底线', (t) => ({
    ...t,
    process: replaceOnce(t.process,
      '.borderRadius(Radius.S).accessibilitySelected(this.expanded)',
      ".border({ width: { bottom: 0.5 }, color: $r('app.color.desktop_hairline_l2') }).borderRadius(Radius.S).accessibilitySelected(this.expanded)")
  }), /组头仍画底线/],
  ['固定高度', (t) => ({
    ...t,
    process: replaceOnce(t.process,
      '.height(24 + desktopContentFontDelta(this.bodySize) + (this.expanded ? 8 : 0))',
      '.height(33 + desktopContentFontDelta(this.bodySize))')
  }), /组头高度/],
  ['常驻底内距', (t) => ({
    ...t,
    process: replaceOnce(t.process,
      'bottom: this.expanded ? 8 : 0', 'bottom: 8')
  }), /底内距/],
  ['Row 间距', (t) => ({
    ...t,
    process: mutateSlice(t.process, 'private GroupHeader(', 'build() {', 'Row({ space: 6 })', 'Row({ space: 4 })')
  }), /Row 间距/],
  ['leading 槽尺寸', (t) => ({
    ...t,
    process: mutateSlice(t.process, 'private GroupHeader(', 'build() {',
      '.width(16 + desktopContentFontDelta(this.bodySize)).height(16 + desktopContentFontDelta(this.bodySize))',
      '.width(18 + desktopContentFontDelta(this.bodySize)).height(16 + desktopContentFontDelta(this.bodySize))')
  }), /leading 槽/],
  ['chevron 切换条件', (t) => ({
    ...t,
    process: mutateSlice(t.process, 'private GroupHeader(', 'build() {',
      'this.groupHovered || this.expanded', 'this.groupHovered && this.expanded')
  }), /箭头/],
  ['chevron 方向', (t) => ({
    ...t,
    process: mutateSlice(t.process, 'private GroupHeader(', 'build() {',
      'this.expanded ? $r(\'app.media.dsh_queue_chevron_up_outline\')',
      'this.expanded ? $r(\'app.media.dsh_queue_chevron_down_outline\')')
  }), /箭头/],
  ['旋转尾箭头', (t) => ({
    ...t,
    process: mutateSlice(t.process, 'private GroupHeader(', 'build() {',
      '.height(14 + desktopContentFontDelta(this.bodySize))',
      '.height(14 + desktopContentFontDelta(this.bodySize)).rotate({ angle: this.expanded ? 180 : 0 })')
  }), /旋转 180/],
  ['thinking 图标尺寸', (t) => ({
    ...t,
    process: replaceOnce(t.process, "(activity === 'thinking' ? 16 : 14)", "(activity === 'thinking' ? 14 : 14)")
  }), /leading 图标尺寸/],
  ['类别图标映射', (t) => ({
    ...t,
    process: replaceOnce(t.process,
      "if (activity === 'commands') { return $r('app.media.dsh_compaction_api_outline'); }",
      "if (activity === 'commands') { return $r('app.media.dsh_browser_link_outline'); }")
  }), /图标映射缺失/],
  ['类别映射行为', (t) => ({
    ...t,
    process: replaceOnce(t.process, "if (name === 'read') { return 'read'; }",
      "if (name === 'read_file') { return 'read'; }")
  }), /类别映射与 process-activity/],
  ['closed 派生逻辑', (t) => ({
    ...t,
    process: replaceOnce(t.process,
      "activity = ranked.length > 0 ? ranked[0] : 'thinking';",
      "activity = running !== undefined ? desktopProcessActivity(running.item.toolName) : 'thinking';")
  }), /组头类别/],
  ['并列顺序', (t) => ({
    ...t,
    process: replaceOnce(t.process,
      'if ((counts.get(remaining[i]) ?? 0) > (counts.get(remaining[best]) ?? 0)) { best = i; }',
      'if ((counts.get(remaining[i]) ?? 0) >= (counts.get(remaining[best]) ?? 0)) { best = i; }')
  }), /并列|首次出现/],
  ['详情分隔符', (t) => ({
    ...t,
    process: replaceOnce(t.process,
      "label = label + this.resourceText($r('app.string.desktop_process_separator')) + detail;",
      'label = label + detail;')
  }), /运行详情/],
  ['标题样式/摘要字号', (t) => ({
    ...t,
    process: mutateSlice(t.process, 'private GroupHeader(', 'build() {',
      'Text(view.label).fontSize(this.bodySize)', 'Text(view.label).fontSize(Fs.CAPTION)')
  }), /标题\/详情样式/],
  ['回流 spinner', (t) => ({
    ...t,
    process: replaceOnce(t.process,
      'this.GroupHeader(this.processHeader())',
      'LoadingProgress().width(15).height(15)\n          this.GroupHeader(this.processHeader())')
  }), /标题\/详情样式/],
  ['hover 文字色', (t) => ({
    ...t,
    process: mutateSlice(t.process, 'private GroupHeader(', 'build() {',
      '.fontColor(this.groupInk())', ".fontColor($r('sys.color.font_tertiary'))")
  }), /groupInk/],
  ['成员行间距', (t) => ({
    ...t,
    process: replaceOnce(t.process, 'Column({ space: 4 }) {', 'Column({ space: 2 }) {')
  }), /组内成员相邻间距/],
  ['根 Column 间距', (t) => ({
    ...t,
    process: replaceOnce(t.process, 'build() {\n    Column() {', 'build() {\n    Column({ space: 2 }) {')
  }), /根 Column/],
  ['展开态无障碍', (t) => ({
    ...t,
    process: replaceOnce(t.process, '.accessibilitySelected(this.expanded)', '.accessibilitySelected(false)')
  }), /accessibilitySelected/],
  ['ToolLog closed 字段', (t) => ({
    ...t,
    toolLog: replaceOnce(t.toolLog, 'closed?: boolean;', 'closedFlag?: boolean;')
  }), /closed 字段/],
  ['ToolLog 新建 closed', (t) => ({
    ...t,
    toolLog: replaceOnce(t.toolLog,
      'steps: steps, closed: this.closed.has(root.turn) };', 'steps: steps };')
  }), /未写入 closed/],
  ['ToolLog 缓存叶子 closed', (t) => ({
    ...t,
    toolLog: replaceOnce(t.toolLog, 'cached.closed = this.closed.has(root.turn);', 'cached.closed = false;')
  }), /复用完成叶子/],
  ['ToolLog turn/end 失效', (t) => ({
    ...t,
    toolLog: replaceOnce(t.toolLog, 'this.cachedGroups = undefined;', '')
  }), /turn\/end 未失效/],
  ['ToolLog 段落复制 closed', (t) => ({
    ...t,
    toolLog: replaceOnce(t.toolLog, 'closed: group.closed === true', 'closed: false')
  }), /desktopToolTranscriptItem/],
  ['ToolLog 合并传播 closed', (t) => ({
    ...t,
    toolLog: replaceOnce(t.toolLog, 'if (process.closed === true) { tail.closed = true; }', '')
  }), /mergeDesktopToolTranscriptItems/]
];

function main() {
  const texts = {
    process: readFileSync(PROCESS, 'utf8'),
    toolLog: readFileSync(TOOL_LOG, 'utf8')
  };
  if (process.argv.includes('--self-test')) {
    const baseline = judge(texts);
    if (baseline.length > 0) {
      console.error('self-test 基线应为绿，实际：');
      for (const p of baseline) { console.error('  ' + p); }
      process.exit(1);
    }
    let failures = 0;
    for (const [name, mutate, expected] of MUTANTS) {
      let mutated;
      try {
        mutated = mutate(texts);
      } catch (error) {
        console.error(`self-test 变异体【${name}】构造失败：${error.message}`);
        failures++;
        continue;
      }
      const problems = judge(mutated);
      if (problems.length === 0 || !problems.some((p) => expected.test(p))) {
        console.error(`self-test 变异体【${name}】未被判红或未命中期望 ${expected}：`);
        for (const p of problems) { console.error('  ' + p); }
        failures++;
      }
    }
    if (failures > 0) {
      console.error(`self-test 失败：${failures}/${MUTANTS.length}`);
      process.exit(1);
    }
    console.log(`check-process-group self-test OK（${MUTANTS.length} 个变异体全部判红）`);
    return;
  }
  const problems = judge(texts);
  if (problems.length > 0) {
    for (const p of problems) { console.error(p); }
    process.exit(1);
  }
  console.log('check-process-group OK');
}

main();