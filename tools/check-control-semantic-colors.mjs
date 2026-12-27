#!/usr/bin/env node
// 控制面语义色门禁（2026-12-16 第 2 轮 任务 F）：
// 钉住工具行 / 任务面板 / 子代理面板 / CUA 权限设置 / 压缩行 / 时间线设置 / 默认权限行
// 中已对照随包 WebUI 真源确认的 state-error-primary 与 label-caption 迁移点，
// 以及对照 WebUI 后刻意保持 warning / label-primary / label-tertiary 语义的点。
// 来源（dist/core/work/dsh-core-0.3.0-rc.2+dshm.40/node_modules/@deepseek-ai）：
//   dsh-client-ui-skill/src/client/SkillRow.module.css
//   dsh-client-ui-jobs/src/client/JobActivityViews.module.css & tsx
//   dsh-client-ui-session-panel/src/client/ActivitySection.module.css & ActivityStatusIcon.module.css
//   dsh-client-ui-subagent/src/client/SubagentCatalog.module.css
//   dsh-client-ui-agent-team/src/client/TeamBoard.tsx
//   dsh-cua/src/client/PermissionPanel.module.css
//   dsh-client-ui-chat/src/client/chat/CommandStatusRow.module.css & CompactionItem.tsx
//   dsh-timeline/src/client/timeline.css
//   dsh-client-ui-permission-presets/src/client/PermissionRow.module.css & tsx
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  base: 'entry/src/main/resources/base/element/color.json',
  dark: 'entry/src/main/resources/dark/element/color.json',
  skill: 'entry/src/main/ets/desktop/DesktopSkillToolRow.ets',
  jobs: 'entry/src/main/ets/desktop/DesktopJobsControl.ets',
  subagents: 'entry/src/main/ets/desktop/DesktopSubagentsControl.ets',
  cua: 'entry/src/main/ets/desktop/DesktopCuaPermissionSettings.ets',
  compaction: 'entry/src/main/ets/desktop/DesktopCompactionRow.ets',
  timeline: 'entry/src/main/ets/desktop/DesktopTimelineSettings.ets',
  permission: 'entry/src/main/ets/desktop/DesktopPermissionDefault.ets',
};
const TOKENS = ['desktop_state_error_primary', 'desktop_surface_label_caption'];

function read(rel) {
  const abs = join(ROOT, rel);
  return existsSync(abs) ? readFileSync(abs, 'utf8').replace(/\r\n/g, '\n') : '';
}

function load() {
  const texts = {};
  for (const [key, rel] of Object.entries(FILES)) texts[key] = read(rel);
  return texts;
}

function sliceOf(text, startMarker, endMarker) {
  const start = text.indexOf(startMarker);
  if (start < 0) return '';
  const end = text.indexOf(endMarker, start + startMarker.length);
  return end < 0 ? text.slice(start) : text.slice(start, end);
}

function colorNames(jsonText) {
  const names = new Set();
  if (!jsonText) return names;
  try {
    const parsed = JSON.parse(jsonText);
    for (const row of parsed?.color ?? []) {
      if (row && typeof row.name === 'string' && typeof row.value === 'string' && row.value.length > 0) {
        names.add(row.name);
      }
    }
  } catch {
    return names;
  }
  return names;
}

function judge(texts) {
  const problems = [];
  const require = (cond, message) => { if (!cond) problems.push(message); };
  const requireRegex = (text, re, message) => require(re.test(text), message);

  for (const tier of ['base', 'dark']) {
    const names = colorNames(texts[tier]);
    for (const token of TOKENS) {
      require(names.has(token), `\u2717 ${tier} 缺少语义令牌 ${token}`);
    }
  }
  for (const [key, rel] of Object.entries(FILES)) {
    if (!texts[key]) problems.push(`\u2717 缺少文件 ${rel}`);
  }

  // ---- DesktopSkillToolRow（SkillRow.module.css:8-15,27-29,31-33,51-62,75-77）----
  const skill = texts.skill;
  const skillSummary = sliceOf(skill, 'private summaryColor(', '\n  }');
  require(skillSummary.includes("if (this.view.state === 'failed') { return $r('app.color.desktop_state_error_primary'); }"),
    '\u2717 技能行失败摘要未取 desktop_state_error_primary（SkillRow.module.css:27-29）');
  require(skillSummary.includes("if (this.view.state === 'stopped') { return $r('app.color.desktop_state_warn_label'); }"),
    '\u2717 技能行已停止摘要未取 desktop_state_warn_label（R11-4 D10-13：SkillRow.module.css:31-33 为 state-warn-label）');
  requireRegex(skill,
    /if \(this\.view\.state !== 'preparing'\) \{\s*(?:\/\/[^\n]*\n\s*)*Circle\(\)\.width\(2\)\.height\(2\)\.fill\(\$r\('app\.color\.desktop_surface_label_caption'\)\)/,
    '\u2717 技能行 2\u00d72 分隔点未取 desktop_surface_label_caption（SkillRow.module.css:8-15）');
  requireRegex(skill,
    /Text\(\$r\('app\.string\.desktop_skill_tool_instructions'\)\)[\s\S]{0,320}?\.fontWeight\(500\)\s*\.fontColor\(\$r\('app\.color\.desktop_surface_label_caption'\)\)/,
    '\u2717 技能说明头未取 desktop_surface_label_caption（SkillRow.module.css:51-62）');
  require(skill.includes("this.view.state === 'failed' ? $r('app.color.desktop_state_error_primary') : $r('sys.color.font_secondary')"),
    '\u2717 技能指令失败文本未取 desktop_state_error_primary（SkillRow.module.css:75-77）');
  require(!skill.includes('workspace_status_error'),
    '\u2717 DesktopSkillToolRow 残留 workspace_status_error');
  require(!skill.includes('desktop_code_caption_ink'),
    '\u2717 DesktopSkillToolRow 残留 desktop_code_caption_ink');

  // ---- DesktopJobsControl（JobActivityViews.module.css:31-33 & tsx:19-30,219-221；
  //      ActivityStatusIcon.module.css:15-17；ActivitySection.module.css:128-139,157-165）----
  const jobs = texts.jobs;
  const jobsDot = sliceOf(jobs, 'private dot(', '\n  }');
  require(jobsDot.includes("if (state === JobDot.ERROR || (job.exitCode ?? 0) !== 0) { return $r('app.color.desktop_state_error_primary'); }"),
    '\u2717 任务圆点 failed / 非零 exitCode 未取 desktop_state_error_primary（JobActivityViews.tsx:19-30）');
  require(jobsDot.includes("if (state === JobDot.WARNING) { return $r('app.color.desktop_state_warn_primary'); }"),
    '\u2717 任务圆点 warning 分支应取 desktop_state_warn_primary（StateDot.module.css:21-23）');
  require(jobs.includes("Text(this.rosterError).fontSize(Fs.MICRO).fontColor($r('app.color.desktop_state_error_primary'))"),
    '\u2717 任务表流错误未取 desktop_state_error_primary');
  requireRegex(jobs,
    /this\.stopState === 'armed' \|\| this\.stopState === 'failed' \|\| this\.stopHover \?\s*\$r\('app\.color\.desktop_state_error_primary'\)/,
    '\u2717 任务停止图标错误态未取 desktop_state_error_primary（ActivitySection.module.css:128-139,157-165）');
  requireRegex(jobs,
    /Text\(\$r\('app\.string\.desktop_jobs_kill_confirm_action'\)\)\.fontSize\(Fs\.MICRO\)\.lineHeight\(18\)\s*\.fontColor\(\$r\('app\.color\.desktop_state_error_primary'\)\)/,
    '\u2717 任务停止确认文案未取 desktop_state_error_primary');
  requireRegex(jobs,
    /Text\(\$r\('app\.string\.desktop_jobs_output_error', this\.outputError\)\)\.fontSize\(Fs\.MICRO\)\.lineHeight\(16\)\.width\('100%'\)\s*\.fontColor\(\$r\('app\.color\.desktop_state_error_primary'\)\)/,
    '\u2717 任务输出流错误未取 desktop_state_error_primary（JobActivityViews.module.css:31-33）');
  require(!jobs.includes('workspace_status_error'),
    '\u2717 DesktopJobsControl 残留 workspace_status_error');

  // ---- DesktopSubagentsControl（SubagentCatalog.module.css:375-394；
  //      TeamBoard.tsx:58-66；ActivityStatusIcon.module.css:7-9；ActivitySection.module.css:28）----
  const subagents = texts.subagents;
  requireRegex(subagents,
    /Text\(this\.branch\(id\)\?\.error \|\| \$r\('app\.string\.desktop_subagent_panel_load_error'\)\)\.layoutWeight\(1\)\.fontSize\(Fs\.CAPTION\)\s*\.fontColor\(\$r\('app\.color\.desktop_state_error_primary'\)\)/,
    '\u2717 子代理分支错误文本未取 desktop_state_error_primary（SubagentCatalog.module.css:375-381）');
  const retry = sliceOf(subagents, "Image($r('app.media.dsh_browser_refresh_outline'))", "key('desktopSubagentRetry-'");
  require(retry.includes(".colorFilter($r('app.color.desktop_state_error_primary'))"),
    '\u2717 子代理重试图标未随 .refresh{color:inherit} 取 desktop_state_error_primary（SubagentCatalog.module.css:383-394）');
  requireRegex(retry,
    /Text\(\$r\('app\.string\.desktop_subagent_panel_retry'\)\)\.fontSize\(Fs\.CAPTION\)\s*\.fontColor\(\$r\('app\.color\.desktop_state_error_primary'\)\)/,
    '\u2717 子代理重试文案未随 .refresh{color:inherit} 取 desktop_state_error_primary（SubagentCatalog.module.css:383-394）');
  const teamFailure = sliceOf(subagents, "if (this.team?.failure) {", "}.key('desktopTeamFailure')");
  require(teamFailure.includes("Circle().width(7).height(7).fill($r('app.color.desktop_state_warn_primary'))"),
    '\u2717 团队失败圆点应为 desktop_state_warn_primary（TeamBoard.tsx:58-66 attention \u2192 ActivityStatusIcon state-warn-primary）');
  require(teamFailure.includes(".fontColor($r('sys.color.font_primary'))"),
    '\u2717 团队失败行文本应为 label-primary（ActivitySection.module.css:28）');
  require(!teamFailure.includes('desktop_state_error_primary'),
    '\u2717 团队失败行不应借 desktop_state_error_primary（WebUI 为 attention 警示态）');
  require(!subagents.includes('workspace_status_error'),
    '\u2717 DesktopSubagentsControl 残留 workspace_status_error');

  // ---- DesktopCuaPermissionSettings（PermissionPanel.module.css:30-35,67）----
  const cua = texts.cua;
  requireRegex(cua,
    /Text\(label\)\.fontSize\(Fs\.COMPACT\)\.fontColor\(\$r\('app\.color\.desktop_state_error_primary'\)\)\.layoutWeight\(1\)/,
    '\u2717 CUA 权限 Problem 文本未取 desktop_state_error_primary（PermissionPanel.module.css:67）');
  const config = sliceOf(cua, "$r('app.string.desktop_cua_perm_persistent_unavailable')))", 'private ');
  requireRegex(config,
    /\.fontSize\(Fs\.COMPACT\)\.fontColor\(\$r\('app\.color\.desktop_state_error_primary'\)\)/,
    '\u2717 CUA 权限不可用/只读提示未取 desktop_state_error_primary');
  requireRegex(cua,
    /Text\(defaultPreset \? this\.defaultError : this\.persistentError\)\.fontSize\(Fs\.COMPACT\)\s*\.fontColor\(\$r\('app\.color\.desktop_state_error_primary'\)\)/,
    '\u2717 CUA 权限保存错误未取 desktop_state_error_primary');
  requireRegex(cua,
    /Text\(\$r\('app\.string\.desktop_cua_perm_provider_lookup_failed', this\.view\.providerError\)\)\.fontSize\(Fs\.COMPACT\)\s*\.fontColor\(\$r\('app\.color\.desktop_state_error_primary'\)\)/,
    '\u2717 CUA 权限提供方查询错误未取 desktop_state_error_primary');
  require(!cua.includes('workspace_status_error'),
    '\u2717 DesktopCuaPermissionSettings 残留 workspace_status_error');

  // ---- DesktopCompactionRow（MessageItem.module.css:170-177,277-281；
  //      CommandStatusRow.module.css:33-36；CompactionItem.tsx:103）----
  const compaction = texts.compaction;
  require(compaction.includes("Circle({ width: 2, height: 2 }).fill($r('app.color.desktop_surface_label_caption'))"),
    '\u2717 压缩行 2\u00d72 分隔点未取 desktop_surface_label_caption（MessageItem.module.css:170-177）');
  const compactionSummary = sliceOf(compaction, 'Text(this.summary())', '}.width(\'100%\').height(this.bodySize + 10)');
  require(compactionSummary.includes("this.failed() ? $r('app.color.desktop_state_error_primary')"),
    '\u2717 压缩行失败摘要未取 desktop_state_error_primary（CommandStatusRow.module.css:33-36）');
  require(compaction.includes(".fontColor(this.failed() ? $r('app.color.desktop_state_error_primary') :"),
    '\u2717 压缩详情失败正文未取 desktop_state_error_primary（CommandStatusRow.module.css:33-36）');
  requireRegex(compaction,
    /Text\(this\.failure\)[\s\S]{0,260}?\.fontColor\(\$r\('sys\.color\.font_primary'\)\)/,
    '\u2717 压缩打开失败文案应保持 label-primary（CompactionItem.tsx:103 role=alert 无错误配色）');
  require(!sliceOf(compaction, 'if (this.failure !== undefined) {', '}.key(').includes('desktop_state_error_primary'),
    '\u2717 压缩打开失败文案不应借 desktop_state_error_primary');
  require(!compaction.includes('workspace_status_error'),
    '\u2717 DesktopCompactionRow 残留 workspace_status_error');

  // ---- DesktopTimelineSettings（timeline.css:67-70,74,319）----
  const timeline = texts.timeline;
  const trash = sliceOf(timeline, "Image($r('app.media.dsh_dock_trash'))", "key('desktopTimelineRemovePeriod-'");
  require(trash.includes(".colorFilter($r('app.color.desktop_state_error_primary'))"),
    '\u2717 时间线删除周期图标未取 desktop_state_error_primary（timeline.css:74,319）');
  requireRegex(timeline,
    /Text\(\$r\('app\.string\.desktop_timeline_conflict'\)\)\.fontSize\(Fs\.COMPACT\)\.key\('desktopTimelineConflict'\)\s*\.fontColor\(\$r\('app\.color\.desktop_state_error_primary'\)\)/,
    '\u2717 时间线冲突提示未取 desktop_state_error_primary（timeline.css:68-70）');
  require(timeline.includes("Text(this.error).fontSize(Fs.COMPACT).fontColor($r('app.color.desktop_state_error_primary'))"),
    '\u2717 时间线保存失败提示未取 desktop_state_error_primary（timeline.css:68-70）');
  requireRegex(timeline,
    /Text\(\$r\('app\.string\.desktop_timeline_saved'\)\)\.fontSize\(Fs\.COMPACT\)\.key\('desktopTimelineSaved'\)\s*\.fontColor\(\$r\('sys\.color\.font_secondary'\)\)/,
    '\u2717 时间线已保存提示未取 label-secondary（timeline.css:67 .timeline-muted）');
  requireRegex(timeline,
    /Text\(\$r\('app\.string\.desktop_timeline_invalid'\)\)\.fontSize\(Fs\.COMPACT\)\s*\.fontColor\(\$r\('app\.color\.desktop_state_error_primary'\)\)/,
    '\u2717 时间线校验失败提示未取 desktop_state_error_primary（timeline.css:68-70）');
  require(!timeline.includes('workspace_status_error'),
    '\u2717 DesktopTimelineSettings 残留 workspace_status_error');

  // ---- DesktopPermissionDefault（PermissionRow.module.css:35-40；PermissionRow.tsx:85-92）----
  const permission = texts.permission;
  const desc = sliceOf(permission, 'Text(this.problem ||', 'private ');
  require(desc.includes(".fontColor($r('sys.color.font_tertiary'))"),
    '\u2717 默认权限说明行未取 label-tertiary（PermissionRow.module.css:35-40）');
  require(!permission.includes('workspace_status_error'),
    '\u2717 DesktopPermissionDefault 残留 workspace_status_error（错误文案在 WebUI 复用 .desc，不用错误红）');

  return problems;
}

const texts = load();
const problems = judge(texts);
if (problems.length) {
  for (const p of problems) console.error(p);
  process.exit(1);
}
console.log('PASS 控制面语义色（state-error-primary / label-caption / warning 保留点）');

if (process.argv.includes('--self-test')) {
  const dropColor = (jsonText, name) => {
    const parsed = JSON.parse(jsonText);
    parsed.color = parsed.color.filter((row) => row.name !== name);
    return JSON.stringify(parsed, null, 2);
  };
  const mutations = [
    ['base', (t) => dropColor(t, 'desktop_state_error_primary'), /base 缺少语义令牌 desktop_state_error_primary/],
    ['dark', (t) => dropColor(t, 'desktop_state_error_primary'), /dark 缺少语义令牌 desktop_state_error_primary/],
    ['base', (t) => dropColor(t, 'desktop_surface_label_caption'), /base 缺少语义令牌 desktop_surface_label_caption/],
    ['dark', (t) => dropColor(t, 'desktop_surface_label_caption'), /dark 缺少语义令牌 desktop_surface_label_caption/],
    ['skill', (t) => t.replace(
      "if (this.view.state === 'failed') { return $r('app.color.desktop_state_error_primary'); }",
      "if (this.view.state === 'failed') { return $r('app.color.workspace_status_error'); }"), /技能行失败摘要/],
    ['skill', (t) => t.replace(
      "if (this.view.state === 'stopped') { return $r('app.color.desktop_state_warn_label'); }",
      "if (this.view.state === 'stopped') { return $r('sys.color.warning'); }"), /已停止摘要未取 desktop_state_warn_label/],
    ['skill', (t) => t.replace(
      "Circle().width(2).height(2).fill($r('app.color.desktop_surface_label_caption'))",
      "Circle().width(2).height(2).fill($r('sys.color.font_tertiary'))"), /技能行 2×2 分隔点/],
    ['skill', (t) => t.replace(
      ".fontWeight(500)\n        .fontColor($r('app.color.desktop_surface_label_caption'))",
      ".fontWeight(500)\n        .fontColor($r('app.color.desktop_code_caption_ink'))"), /技能说明头/],
    ['skill', (t) => t.replace(
      "this.view.state === 'failed' ? $r('app.color.desktop_state_error_primary') : $r('sys.color.font_secondary')",
      "this.view.state === 'failed' ? $r('app.color.workspace_status_error') : $r('sys.color.font_secondary')"), /技能指令失败文本/],
    ['skill', (t) => t.replace(
      "if (this.view.state === 'stopped') { return $r('app.color.desktop_state_warn_label'); }",
      "if (this.view.state === 'stopped') { return $r('app.color.workspace_status_error'); }"), /残留 workspace_status_error/],
    ['skill', (t) => t.replace(
      ".fontWeight(500)\n        .fontColor($r('app.color.desktop_surface_label_caption'))",
      ".fontWeight(500)\n        .fontColor($r('app.color.desktop_code_caption_ink'))"), /残留 desktop_code_caption_ink/],
    ['jobs', (t) => t.replace(
      "if (state === JobDot.ERROR || (job.exitCode ?? 0) !== 0) { return $r('app.color.desktop_state_error_primary'); }",
      "if (state === JobDot.ERROR) { return $r('app.color.workspace_status_error'); }\n    if ((job.exitCode ?? 0) !== 0) { return $r('sys.color.warning'); }"), /任务圆点 failed/],
    ['jobs', (t) => t.replace(
      "if (state === JobDot.WARNING) { return $r('app.color.desktop_state_warn_primary'); }",
      "if (state === JobDot.WARNING) { return $r('sys.color.warning'); }"), /warning 分支应取 desktop_state_warn_primary/],
    ['jobs', (t) => t.replace(
      "Text(this.rosterError).fontSize(Fs.MICRO).fontColor($r('app.color.desktop_state_error_primary'))",
      "Text(this.rosterError).fontSize(Fs.MICRO).fontColor($r('app.color.workspace_status_error'))"), /任务表流错误/],
    ['jobs', (t) => t.replace(
      "$r('app.color.desktop_state_error_primary') : $r('sys.color.font_tertiary')).accessibilityLevel('no')",
      "$r('app.color.workspace_status_error') : $r('sys.color.font_tertiary')).accessibilityLevel('no')"), /任务停止图标/],
    ['jobs', (t) => t.replace(
      "Text($r('app.string.desktop_jobs_kill_confirm_action')).fontSize(Fs.MICRO).lineHeight(18)\n            .fontColor($r('app.color.desktop_state_error_primary'))",
      "Text($r('app.string.desktop_jobs_kill_confirm_action')).fontSize(Fs.MICRO).lineHeight(18)\n            .fontColor($r('app.color.workspace_status_error'))"), /任务停止确认文案/],
    ['jobs', (t) => t.replace(
      ".fontColor($r('app.color.desktop_state_error_primary')).padding({ left: 8, right: 8 })\n      }\n      Column()",
      ".fontColor($r('app.color.workspace_status_error')).padding({ left: 8, right: 8 })\n      }\n      Column()"), /任务输出流错误/],
    ['jobs', (t) => t.replace(
      "Text(this.rosterError).fontSize(Fs.MICRO).fontColor($r('app.color.desktop_state_error_primary'))",
      "Text(this.rosterError).fontSize(Fs.MICRO).fontColor($r('app.color.workspace_status_error'))"), /DesktopJobsControl 残留/],
    ['subagents', (t) => t.replace(
      ".fontColor($r('app.color.desktop_state_error_primary'))\n        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {",
      ".fontColor($r('app.color.workspace_status_error'))\n        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {"), /子代理分支错误文本/],
    ['subagents', (t) => t.replace(
      "Image($r('app.media.dsh_browser_refresh_outline')).width(14).height(14).supportSvg2(true)\n              .colorFilter($r('app.color.desktop_state_error_primary'))",
      "Image($r('app.media.dsh_browser_refresh_outline')).width(14).height(14).supportSvg2(true)"), /子代理重试图标/],
    ['subagents', (t) => t.replace(
      "Text($r('app.string.desktop_subagent_panel_retry')).fontSize(Fs.CAPTION)\n              .fontColor($r('app.color.desktop_state_error_primary'))",
      "Text($r('app.string.desktop_subagent_panel_retry')).fontSize(Fs.CAPTION)"), /子代理重试文案/],
    ['subagents', (t) => t.replace(
      "Circle().width(7).height(7).fill($r('app.color.desktop_state_warn_primary'))",
      "Circle().width(7).height(7).fill($r('sys.color.warning'))"), /团队失败圆点/],
    ['subagents', (t) => t.replace(
      ".fontColor($r('sys.color.font_primary')).layoutWeight(1)",
      ".fontColor($r('app.color.desktop_state_error_primary')).layoutWeight(1)"), /团队失败行文本/],
    ['subagents', (t) => t.replace(
      ".fontColor($r('sys.color.font_primary')).layoutWeight(1)",
      ".fontColor($r('app.color.desktop_state_error_primary')).layoutWeight(1)"), /团队失败行不应借/],
    ['subagents', (t) => t.replace(
      "Row({ space: 8 }) {\n        Text(this.branch(id)?.error",
      "Row({ space: 8 }) {\n        // workspace_status_error\n        Text(this.branch(id)?.error"), /DesktopSubagentsControl 残留/],
    ['cua', (t) => t.replace(
      "Text(label).fontSize(Fs.COMPACT).fontColor($r('app.color.desktop_state_error_primary')).layoutWeight(1)",
      "Text(label).fontSize(Fs.COMPACT).fontColor($r('app.color.workspace_status_error')).layoutWeight(1)"), /CUA 权限 Problem/],
    ['cua', (t) => t.replace(
      ".fontSize(Fs.COMPACT).fontColor($r('app.color.desktop_state_error_primary'))\n      }\n      if (defaultPreset ?",
      ".fontSize(Fs.COMPACT).fontColor($r('app.color.workspace_status_error'))\n      }\n      if (defaultPreset ?"), /CUA 权限不可用/],
    ['cua', (t) => t.replace(
      "Text(defaultPreset ? this.defaultError : this.persistentError).fontSize(Fs.COMPACT)\n          .fontColor($r('app.color.desktop_state_error_primary'))",
      "Text(defaultPreset ? this.defaultError : this.persistentError).fontSize(Fs.COMPACT)\n          .fontColor($r('app.color.workspace_status_error'))"), /CUA 权限保存错误/],
    ['cua', (t) => t.replace(
      "Text($r('app.string.desktop_cua_perm_provider_lookup_failed', this.view.providerError)).fontSize(Fs.COMPACT)\n            .fontColor($r('app.color.desktop_state_error_primary'))",
      "Text($r('app.string.desktop_cua_perm_provider_lookup_failed', this.view.providerError)).fontSize(Fs.COMPACT)\n            .fontColor($r('app.color.workspace_status_error'))"), /CUA 权限提供方查询错误/],
    ['cua', (t) => t.replace(
      "Text(label).fontSize(Fs.COMPACT).fontColor($r('app.color.desktop_state_error_primary')).layoutWeight(1)",
      "Text(label).fontSize(Fs.COMPACT).fontColor($r('app.color.workspace_status_error')).layoutWeight(1)"), /DesktopCuaPermissionSettings 残留/],
    ['compaction', (t) => t.replace(
      "Circle({ width: 2, height: 2 }).fill($r('app.color.desktop_surface_label_caption'))",
      "Circle({ width: 2, height: 2 }).fill($r('sys.color.font_tertiary'))"), /压缩行 2×2 分隔点/],
    ['compaction', (t) => t.replace(
      ".fontColor(this.failed() ? $r('app.color.desktop_state_error_primary')\n            : this.hoverActive() ?",
      ".fontColor(this.failed() ? $r('app.color.workspace_status_error')\n            : this.hoverActive() ?"), /压缩行失败摘要/],
    ['compaction', (t) => t.replace(
      ".fontFamily(this.codeFamily).fontColor(this.failed() ? $r('app.color.desktop_state_error_primary') :",
      ".fontFamily(this.codeFamily).fontColor(this.failed() ? $r('app.color.workspace_status_error') :"), /压缩详情失败正文/],
    ['compaction', (t) => t.replace(
      ".fontFamily(this.fontFamily).fontColor($r('sys.color.font_primary'))\n          .width('100%').accessibilityLevel('yes')",
      ".fontFamily(this.fontFamily).fontColor($r('app.color.workspace_status_error'))\n          .width('100%').accessibilityLevel('yes')"), /压缩打开失败文案应保持/],
    ['compaction', (t) => t.replace(
      ".fontFamily(this.fontFamily).fontColor($r('sys.color.font_primary'))\n          .width('100%').accessibilityLevel('yes')",
      ".fontFamily(this.fontFamily).fontColor($r('app.color.desktop_state_error_primary'))\n          .width('100%').accessibilityLevel('yes')"), /压缩打开失败文案不应借/],
    ['compaction', (t) => t.replace(
      "Circle({ width: 2, height: 2 }).fill($r('app.color.desktop_surface_label_caption'))",
      "Circle({ width: 2, height: 2 }).fill($r('app.color.workspace_status_error'))"), /DesktopCompactionRow 残留/],
    ['timeline', (t) => t.replace(
      "Image($r('app.media.dsh_dock_trash')).width(16).height(16).supportSvg2(true)\n          .colorFilter($r('app.color.desktop_state_error_primary'))",
      "Image($r('app.media.dsh_dock_trash')).width(16).height(16).supportSvg2(true)"), /时间线删除周期图标/],
    ['timeline', (t) => t.replace(
      "Text($r('app.string.desktop_timeline_conflict')).fontSize(Fs.COMPACT).key('desktopTimelineConflict')\n          .fontColor($r('app.color.desktop_state_error_primary'))",
      "Text($r('app.string.desktop_timeline_conflict')).fontSize(Fs.COMPACT).key('desktopTimelineConflict')\n          .fontColor($r('app.color.workspace_status_error'))"), /时间线冲突提示/],
    ['timeline', (t) => t.replace(
      "Text(this.error).fontSize(Fs.COMPACT).fontColor($r('app.color.desktop_state_error_primary'))",
      "Text(this.error).fontSize(Fs.COMPACT).fontColor($r('app.color.workspace_status_error'))"), /时间线保存失败提示/],
    ['timeline', (t) => t.replace(
      "Text($r('app.string.desktop_timeline_saved')).fontSize(Fs.COMPACT).key('desktopTimelineSaved')\n          .fontColor($r('sys.color.font_secondary'))",
      "Text($r('app.string.desktop_timeline_saved')).fontSize(Fs.COMPACT).key('desktopTimelineSaved')"), /时间线已保存提示/],
    ['timeline', (t) => t.replace(
      "Text($r('app.string.desktop_timeline_invalid')).fontSize(Fs.COMPACT)\n            .fontColor($r('app.color.desktop_state_error_primary'))",
      "Text($r('app.string.desktop_timeline_invalid')).fontSize(Fs.COMPACT)\n            .fontColor($r('app.color.workspace_status_error'))"), /时间线校验失败提示/],
    ['timeline', (t) => t.replace(
      "Text(this.error).fontSize(Fs.COMPACT).fontColor($r('app.color.desktop_state_error_primary'))",
      "Text(this.error).fontSize(Fs.COMPACT).fontColor($r('app.color.workspace_status_error'))"), /DesktopTimelineSettings 残留/],
    ['permission', (t) => t.replace(
      ".key('desktopDefaultPermissionDescription').width('100%')\n          .fontColor($r('sys.color.font_tertiary'))",
      ".key('desktopDefaultPermissionDescription').width('100%')\n          .fontColor($r('app.color.workspace_status_error'))"), /默认权限说明行/],
    ['permission', (t) => t.replace(
      ".key('desktopDefaultPermissionDescription').width('100%')\n          .fontColor($r('sys.color.font_tertiary'))",
      ".key('desktopDefaultPermissionDescription').width('100%')\n          // workspace_status_error\n          .fontColor($r('sys.color.font_tertiary'))"), /DesktopPermissionDefault 残留/],
  ];
  let missed = 0;
  for (const [key, mutate, expect] of mutations) {
    const mutated = { ...texts, [key]: mutate(texts[key]) };
    if (mutated[key] === texts[key]) {
      console.error(`\u2717 自检：变异锚点未命中（${key}）`);
      missed += 1;
      continue;
    }
    const hits = judge(mutated);
    if (!hits.some((p) => expect.test(p))) {
      console.error(`\u2717 自检：变异体未判红（${key} ${expect}）`);
      missed += 1;
    }
  }
  if (missed > 0) process.exit(3);
  console.log(`自检通过：${mutations.length} 个变异体全部判红。`);
}