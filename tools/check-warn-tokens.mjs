#!/usr/bin/env node
// 警告语义色令牌门禁（2026-12-16 第 5 轮 任务 7）：
// 钉住 WebUI state-warn-primary / state-warn-label 两枚令牌的 base/dark 取值，
// 钉住已确认迁移点的代表性用法，并禁止未授权文件回退到 sys.color.warning。
// 真源：dist/core/work/dsh-core-0.3.0-rc.2+dshm.40/node_modules/@deepseek-ai
//   - dsh-client-ui-theme/src/styles/design-platform.css:297-298,452-453
//     --dsw-alias-state-warn-label: var(--dsw-static-amber-600);
//     --dsw-alias-state-warn-primary: var(--dsw-static-amber-500);
//   - 同文件 :8/:94 amber-600 rgb(221,134,41) = #DD8629；:7/:93 amber-500 rgb(245,158,11) = #F59E0B（亮暗同值）。
//   - StateDot.module.css:21-23 warning 态取 state-warn-primary；CordisRunRow.module.css:73 等文本警告取 state-warn-label。
// 保留点说明：
//   - 独占文件（其它第 5 轮任务）：DesktopFilesPane / DesktopPluginInstallDialog / DesktopPluginsPane / DesktopWorkspace。
//   - 既有门禁 check-control-semantic-colors.mjs 钉住的符号：DesktopSkillToolRow stopped（保留）；
//     DesktopJobsControl warning 点与 DesktopSubagentsControl 团队失败点已在第 9 轮改取 desktop_state_warn_primary。
//   - DesktopJobOutputText 的 state-warn-secondary（amber-400 #F7AD31）因只授权新增两枚令牌而暂留 sys.color.warning。
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ETS_ROOT = 'entry/src/main/ets';
const BASE = 'entry/src/main/resources/base/element/color.json';
const DARK = 'entry/src/main/resources/dark/element/color.json';
const W = "$r('sys.color.warning')";

const TOKENS = {
  desktop_state_warn_primary: '#F59E0B',
  desktop_state_warn_label: '#DD8629',
};
const ALLOWED_RETAINED = new Set([
  // 独占文件（并发任务），不钉次数，避免干扰其改动。
  join(ETS_ROOT, 'desktop/DesktopFilesPane.ets'),
  join(ETS_ROOT, 'desktop/DesktopPluginInstallDialog.ets'),
  join(ETS_ROOT, 'desktop/DesktopPluginsPane.ets'),
  // R14：DesktopWorkspace 的 pending 点 / chatError 已迁 semantic warn/error 令牌，退出白名单。
  // 既有门禁钉住的保留点 / 未授权新增令牌的次色。
  // R9：DesktopJobsControl warning 点与 DesktopSubagentsControl 团队失败点已改取
  // desktop_state_warn_primary（StateDot/ActivityStatusIcon 真源），不再属于保留白名单。
  // R11：DesktopSkillToolRow stopped 已取 desktop_state_warn_label（SkillRow.module.css:31-33），
  // DesktopJobOutputText warn-secondary 已取 desktop_state_warn_secondary，两者不再保留 sys.color.warning。
  // R144：DesktopSessionArchive 错误提示由 warn_label 改取 desktop_state_error_primary，不再属于警告语义。
]);

function read(rel) {
  const abs = join(ROOT, rel);
  return existsSync(abs) ? readFileSync(abs, 'utf8').replace(/\r\n/g, '\n') : '';
}

function collectEts(dir, out) {
  const abs = join(ROOT, dir);
  if (!existsSync(abs)) return;
  for (const name of readdirSync(abs)) {
    const rel = join(dir, name);
    const st = statSync(join(ROOT, rel));
    if (st.isDirectory()) collectEts(rel, out);
    else if (name.endsWith('.ets')) out.set(rel, read(rel));
  }
}

function load() {
  const texts = {
    [BASE]: read(BASE),
    [DARK]: read(DARK),
  };
  const ets = new Map();
  collectEts(ETS_ROOT, ets);
  for (const [key, value] of ets) texts[key] = value;
  return texts;
}

function count(text, needle) {
  let n = 0, at = 0;
  while ((at = text.indexOf(needle, at)) !== -1) { n += 1; at += needle.length; }
  return n;
}

function parseColors(jsonText, label, problems) {
  if (!jsonText) { problems.push(`\u2717 缺少颜色资源 ${label}`); return null; }
  let parsed;
  try { parsed = JSON.parse(jsonText); } catch (err) {
    problems.push(`\u2717 ${label} 不是合法 JSON：${err.message}`);
    return null;
  }
  const map = new Map();
  for (const row of parsed?.color ?? []) {
    if (!row || typeof row.name !== 'string' || typeof row.value !== 'string') continue;
    if (map.has(row.name)) problems.push(`\u2717 ${label} 重复定义 ${row.name}`);
    map.set(row.name, row.value.toUpperCase());
  }
  return map;
}

function judge(texts) {
  const problems = [];
  const base = parseColors(texts[BASE], BASE, problems);
  const dark = parseColors(texts[DARK], DARK, problems);
  if (base && dark) {
    for (const [name, hex] of Object.entries(TOKENS)) {
      if (base.get(name) !== hex) {
        problems.push(`\u2717 base ${name} 期望 ${hex}，实际 ${base.get(name) ?? '缺失'}`);
      }
      if (dark.get(name) !== hex) {
        problems.push(`\u2717 dark ${name} 期望 ${hex}，实际 ${dark.get(name) ?? '缺失'}`);
      }
    }
  }

  // 全仓扫描：仍引用 sys.color.warning 的文件必须在保留白名单内。
  for (const [rel, text] of Object.entries(texts)) {
    if (!rel.endsWith('.ets')) continue;
    if (!text.includes(W)) continue;
    const norm = rel.replace(/\\/g, '/').replace('entry/src/main/ets/', 'entry/src/main/ets/');
    const allowed = [...ALLOWED_RETAINED].some((p) => p.replace(/\\/g, '/') === norm);
    if (!allowed) {
      problems.push(`\u2717 未迁移文件残留 sys.color.warning：${norm}`);
    }
  }

  // 保留点精确钉住，防止误删既有门禁依赖或次色语义。
  const jobs = texts[join(ETS_ROOT, 'desktop/DesktopJobsControl.ets')] ?? '';
  if (count(jobs, W) !== 0) problems.push('\u2717 DesktopJobsControl 已迁移，不得残留 sys.color.warning');
  if (!jobs.includes("if (state === JobDot.WARNING) { return $r('app.color.desktop_state_warn_primary'); }")) {
    problems.push('\u2717 DesktopJobsControl warning 圆点未取 desktop_state_warn_primary');
  }
  const skill = texts[join(ETS_ROOT, 'desktop/DesktopSkillToolRow.ets')] ?? '';
  // R11-4（D10-13）：stopped 摘要取 state-warn-label（SkillRow.module.css:31-33），不再保留 sys.color.warning。
  if (count(skill, W) !== 0) problems.push('\u2717 DesktopSkillToolRow 已迁移，不得残留 sys.color.warning');
  if (!skill.includes("if (this.view.state === 'stopped') { return $r('app.color.desktop_state_warn_label'); }")) {
    problems.push('\u2717 DesktopSkillToolRow stopped 摘要未取 desktop_state_warn_label');
  }
  const sub = texts[join(ETS_ROOT, 'desktop/DesktopSubagentsControl.ets')] ?? '';
  if (count(sub, W) !== 0) problems.push('\u2717 DesktopSubagentsControl 已迁移，不得残留 sys.color.warning');
  if (!sub.includes("Circle().width(7).height(7).fill($r('app.color.desktop_state_warn_primary'))")) {
    problems.push('\u2717 DesktopSubagentsControl 团队失败圆点未取 desktop_state_warn_primary');
  }
  if (!sub.includes("if (this.task.blocked) { return $r('app.color.desktop_state_warn_primary'); }")) {
    problems.push('\u2717 DesktopSubagentsControl blocked 圆点未取 desktop_state_warn_primary');
  }

  const job = texts[join(ETS_ROOT, 'desktop/DesktopJobOutputText.ets')] ?? '';
  // R11-3（D10-14）：warn-secondary 已授权新增 desktop_state_warn_secondary（amber-400 #F7AD31），JobOutputText 不再残留 sys.color.warning。
  if (count(job, W) !== 0) problems.push('\u2717 DesktopJobOutputText 已迁移，不得残留 sys.color.warning');
  if (count(job, "$r('app.color.desktop_state_warn_primary')") !== 1) {
    problems.push('\u2717 DesktopJobOutputText state-warn-primary 应恰映射 1 次 desktop_state_warn_primary');
  }
  if (!job.includes("case 'var(--dsw-alias-state-warn-secondary)': return $r('app.color.desktop_state_warn_secondary');")) {
    problems.push('\u2717 DesktopJobOutputText state-warn-secondary 应映射 desktop_state_warn_secondary');
  }

  // R144：DesktopSessionArchive 错误提示从警告色改取错误主色，必须拒绝旧 warn_label / warn_primary。
  const archive = texts[join(ETS_ROOT, 'desktop/DesktopSessionArchive.ets')] ?? '';
  if (count(archive, "$r('app.color.desktop_state_warn_label')") !== 0) {
    problems.push('\u2717 DesktopSessionArchive 错误提示不得回退 desktop_state_warn_label（应取 desktop_state_error_primary）');
  }
  if (count(archive, "$r('app.color.desktop_state_warn_primary')") !== 0) {
    problems.push('\u2717 DesktopSessionArchive 错误提示不得取 desktop_state_warn_primary（应取 desktop_state_error_primary）');
  }
  if (!archive.includes(".fontColor(this.busy ? $r('sys.color.font_secondary') : $r('app.color.desktop_state_error_primary'))")) {
    problems.push('\u2717 DesktopSessionArchive 错误提示未取 desktop_state_error_primary');
  }
  if (!archive.includes("label: $r('app.string.desktop_archive_confirm'), variant: DesktopDialogButtonVariant.OUTLINE")
    || !/\n\s*dangerText: true, isDisabled: this\.busy, buttonKey: 'desktopArchiveConfirm'/.test(archive)) {
    problems.push('\u2717 DesktopSessionArchive 确认按钮未保持共享 Button OUTLINE + dangerText: true');
  }

  // R533：DesktopPluginSettings 子代理未选模型提示（.invalid）与冲突文案（.conflict）按 WebUI 取 state-error-primary，不得回退 warn_label / warn_primary。
  // 真源：dsh-client-ui-settings-subagent/src/client/SubagentModelSelectionFields.module.css:41-44
  const pluginSettings = texts[join(ETS_ROOT, 'desktop/DesktopPluginSettings.ets')] ?? '';
  if (count(pluginSettings, "$r('app.color.desktop_state_warn_label')") !== 0) {
    problems.push('\u2717 DesktopPluginSettings 不得残留 desktop_state_warn_label（R533 子代理提示应取 desktop_state_error_primary）');
  }
  if (count(pluginSettings, "$r('app.color.desktop_state_warn_primary')") !== 0) {
    problems.push('\u2717 DesktopPluginSettings 不得取 desktop_state_warn_primary（R533 子代理提示应取 desktop_state_error_primary）');
  }
  const r533Targets = [
    ['desktop_plugin_settings_select_model_before_save', `Text($r('app.string.desktop_plugin_settings_select_model_before_save')).fontSize(Fs.CAPTION)\n            .lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('app.color.desktop_state_error_primary'))`],
    ['desktop_plugin_settings_subagent_conflict', `Text($r('app.string.desktop_plugin_settings_subagent_conflict')).fontSize(Fs.CAPTION)\n          .lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('app.color.desktop_state_error_primary'))`],
  ];
  for (const [name, needle] of r533Targets) {
    if (!pluginSettings.includes(needle)) {
      problems.push(`\u2717 DesktopPluginSettings ${name} 未取 desktop_state_error_primary（SubagentModelSelectionFields.module.css:41-44）`);
    }
  }

  const anchors = [
    ['desktop/DesktopWorkspaceSearch.ets', "if (this.marker() === 'pending') { return $r('app.color.desktop_state_warn_primary'); }", 1],
    ['desktop/DesktopTimelinePriorityControl.ets', "$r('app.color.desktop_state_warn_primary')", 1],
    // R51 F08：warn 描边改用 desktop_state_warn_border（WebUI state-warn-primary 40% 描边档），钉点次数与位置不变。
    ['desktop/DesktopRemoteConnection.ets', ".border({ width: 0.5, color: $r('app.color.desktop_state_warn_border') })", 2],
    ['desktop/DesktopMarketInstallConfirm.ets', ".colorFilter($r('app.color.desktop_state_warn_primary'))", 1],
    ['desktop/DesktopPluginCompatibility.ets', ".colorFilter($r('app.color.desktop_state_warn_primary'))", 1],
    ['desktop/DesktopPluginMarketDetail.ets', ".colorFilter($r('app.color.desktop_state_warn_primary'))", 1],
    ['desktop/DesktopSchedulePane.ets', ".id('desktopScheduleLimitError').fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_state_warn_label')).layoutWeight(1)", 1],
    ['desktop/DesktopConnectorAccountView.ets', "case 'unavailable': return $r('app.color.desktop_state_warn_primary');", 1],
        ['desktop/DesktopProcessPane.ets', "if (row.questionExit?.interrupted) { return $r('app.color.desktop_state_warn_label'); }", 1],
    ['desktop/DesktopShortcutDialog.ets', ".fontColor(this.failed ? $r('app.color.desktop_state_warn_label') : $r('sys.color.font_secondary'))", 1],
    ['desktop/DesktopInteractionPane.ets', "Circle().width(6).height(6).fill(this.questionLocked() ? $r('sys.color.font_tertiary') :\n            $r('app.color.desktop_state_warn_primary'))", 1],
    ['desktop/DesktopInteractionPane.ets', "$r('app.color.desktop_state_error_primary')", 7],
    ['desktop/DesktopWorkbookPreview.ets', ".fontColor($r('app.color.desktop_state_warn_label')).layoutWeight(1).key('desktopWorkbookUnsupported')", 1],
    // R7（第 6 轮）：WebUI ExcelBody.module.css:72-88 `.notice` color: state-warn-label，`.notice > svg` 继承 currentColor（:99 formulaWarning 同 warn-label）；
    // 图标与文本均为 warn-label，不得再取 warn-primary。
    ['desktop/DesktopWorkbookPreview.ets', ".colorFilter($r('app.color.desktop_state_warn_label'))", 1],
    ['desktop/DesktopWorkflowPane.ets', "case DesktopWorkflowStatus.FAILED: return $r('app.color.desktop_state_error_primary');", 1],
    ['desktop/DesktopWorkflowPane.ets', "case DesktopWorkflowStatus.INTERRUPTED: return $r('app.color.desktop_state_warn_primary');", 1],
    ['desktop/DesktopCordisCardView.ets', "if (this.reading === 'client' || this.reading === 'approval') {\n      return $r('app.color.desktop_state_warn_label');\n    }\n    if (this.reading === 'failed') {\n      return $r('app.color.desktop_state_error_primary');\n    }", 1],
    // R27-3：TeamCommand 结果文案/展开体改在更新作用域里现查 liveTranscriptCommand(ownerId, row)
    // （transcriptRowRevision 触发，Button key 只认稳定 command id），错误色与基准色断言不变。
    ['desktop/DesktopConversationPane.ets', "this.liveTranscriptCommand(ownerId, row).outcome === 'error' ?\n              $r('app.color.desktop_state_error_primary') : $r('sys.color.font_secondary')", 1],
    ['desktop/DesktopConversationPane.ets', "this.liveTranscriptCommand(ownerId, row).outcome === 'error' ?\n              $r('app.color.desktop_state_error_primary') : $r('sys.color.font_primary')", 1],
    ['desktop/DesktopConversationPane.ets', ".lineHeight(20).fontColor($r('app.color.desktop_state_error_primary'))", 1],
    ['desktop/DesktopConversationPane.ets', ".lineHeight(DESKTOP_TYPE_BADGE_LINE).fontColor($r('sys.color.font_secondary')).width('100%')", 2],
    // R13D-11：已授权状态点/标签由 sys.color.confirm 改语义成功色（暗色适配）。
    ['view/SettingsDevice.ets', ".backgroundColor(h.authorized ? $r('app.color.desktop_state_success_primary') : $r('app.color.desktop_state_warn_primary'))", 1],
    ['view/SettingsDevice.ets', ".fontColor(h.authorized ? $r('app.color.desktop_state_success_primary') : $r('app.color.desktop_state_warn_label'))", 1],
    ['view/DiagnosticsPane.ets', "$r('app.color.desktop_state_warn_label')", 2],
    ['desktop/DesktopGoalBar.ets', "$r('app.color.desktop_state_error_primary')", 1],
    ['desktop/DesktopApprovalCard.ets', "$r('app.color.desktop_state_error_primary')", 1],
    ['desktop/DesktopTrajectoryPane.ets', "$r('app.color.desktop_state_error_primary')", 2],
    ['desktop/DesktopTrajectoryInspector.ets', "$r('app.color.desktop_state_error_primary')", 1],
    ['desktop/DesktopRetryPolicy.ets', "$r('app.color.desktop_state_error_primary')", 2],
    ['desktop/DesktopCordisControl.ets', "$r('app.color.desktop_state_warn_label')", 2],
    ['desktop/DesktopCordisControl.ets', "$r('app.color.desktop_state_error_primary')", 3],
  ];
  for (const [rel, needle, expected] of anchors) {
    const text = texts[join(ETS_ROOT, rel)] ?? '';
    const got = count(text, needle);
    if (got !== expected) {
      problems.push(`\u2717 ${rel} 钉点次数 ${got} !== ${expected}（${needle.slice(0, 48)}）`);
    }
  }
  return problems;
}

const texts = load();
const problems = judge(texts);
if (problems.length) {
  for (const p of problems) console.error(p);
  process.exit(1);
}
console.log('PASS 警告语义令牌 state-warn-primary/label 两档取值、代表性迁移点与防回退');

if (process.argv.includes('--self-test')) {
  const setValue = (t, name, value) => {
    const parsed = JSON.parse(t);
    parsed.color = parsed.color.map((row) => (row.name === name ? { ...row, value } : row));
    return JSON.stringify(parsed, null, 2);
  };
  const drop = (t, name) => {
    const parsed = JSON.parse(t);
    parsed.color = parsed.color.filter((row) => row.name !== name);
    return JSON.stringify(parsed, null, 2);
  };
  const dup = (t, name, value) => {
    const parsed = JSON.parse(t);
    parsed.color = [...parsed.color, { name, value }];
    return JSON.stringify(parsed, null, 2);
  };
  const K = (rel) => join(ETS_ROOT, rel);
  const mutations = [
    [BASE, (t) => setValue(t, 'desktop_state_warn_primary', '#F59E0C'), /base desktop_state_warn_primary/],
    [DARK, (t) => setValue(t, 'desktop_state_warn_primary', '#F59E0C'), /dark desktop_state_warn_primary/],
    [BASE, (t) => setValue(t, 'desktop_state_warn_label', '#DD862A'), /base desktop_state_warn_label/],
    [DARK, (t) => setValue(t, 'desktop_state_warn_label', '#DD862A'), /dark desktop_state_warn_label/],
    [BASE, (t) => drop(t, 'desktop_state_warn_primary'), /base desktop_state_warn_primary/],
    [DARK, (t) => drop(t, 'desktop_state_warn_label'), /dark desktop_state_warn_label/],
    [BASE, (t) => dup(t, 'desktop_state_warn_primary', '#F59E0B'), /重复定义/],
    [K('desktop/DesktopGoalBar.ets'), (t) => t.replace("$r('app.color.desktop_state_error_primary')", W), /未迁移文件残留 sys\.color\.warning/],
    [K('view/SettingsModels.ets'), (t) => t.replace("$r('app.color.desktop_state_warn_label')", W), /未迁移文件残留 sys\.color\.warning/],
    [K('desktop/DesktopWorkspaceSearch.ets'), (t) => t.replace("$r('app.color.desktop_state_warn_primary')", "$r('app.color.desktop_state_warn_label')"), /DesktopWorkspaceSearch\.ets 钉点次数/],
    [K('desktop/DesktopRemoteConnection.ets'), (t) => t.replace(".border({ width: 0.5, color: $r('app.color.desktop_state_warn_border') })", '.border({ width: 0.5, color: $r(\'sys.color.font_tertiary\') })'), /DesktopRemoteConnection\.ets 钉点次数/],
    [K('desktop/DesktopRemoteConnection.ets'), (t) => t.replace(".border({ width: 0.5, color: $r('app.color.desktop_state_warn_border') })", ".border({ width: 0.5, color: $r('app.color.desktop_state_warn_primary') })"), /DesktopRemoteConnection\.ets 钉点次数/],
    [K('desktop/DesktopInteractionPane.ets'), (t) => t.replace("? $r('sys.color.font_tertiary') :\n            $r('app.color.desktop_state_warn_primary'))", "? $r('sys.color.font_tertiary') :\n            $r('sys.color.warning'))"), /残留 sys\.color\.warning|DesktopInteractionPane\.ets 钉点次数/],
    [K('desktop/DesktopWorkbookPreview.ets'), (t) => t.replace(".colorFilter($r('app.color.desktop_state_warn_label'))", ".colorFilter($r('app.color.desktop_state_warn_primary'))"), /DesktopWorkbookPreview\.ets 钉点次数/],
    [K('desktop/DesktopJobsControl.ets'), (t) => t.replace("if (state === JobDot.WARNING) { return $r('app.color.desktop_state_warn_primary'); }", "if (state === JobDot.WARNING) { return $r('sys.color.warning'); }"), /残留 sys\.color\.warning|warning 圆点/],
    [K('desktop/DesktopSubagentsControl.ets'), (t) => t.replace("Circle().width(7).height(7).fill($r('app.color.desktop_state_warn_primary'))", "Circle().width(7).height(7).fill($r('sys.color.warning'))"), /残留 sys\.color\.warning|团队失败圆点/],
    [K('desktop/DesktopSubagentsControl.ets'), (t) => t.replace("if (this.task.blocked) { return $r('app.color.desktop_state_warn_primary'); }", `if (this.task.blocked) { return ${W}; }`), /blocked 圆点|DesktopSubagentsControl 团队失败点保留点/],
    [K('desktop/DesktopJobOutputText.ets'), (t) => t.replace("$r('app.color.desktop_state_warn_primary')", W), /DesktopJobOutputText state-warn-primary 应恰映射/],
    [K('desktop/DesktopJobOutputText.ets'), (t) => t.replace("case 'var(--dsw-alias-state-warn-secondary)': return $r('app.color.desktop_state_warn_secondary');", "case 'var(--dsw-alias-state-warn-secondary)': return $r('sys.color.warning');"), /DesktopJobOutputText 已迁移|DesktopJobOutputText state-warn-secondary/],
    [K('desktop/DesktopSessionArchive.ets'), (t) => t.replace("$r('app.color.desktop_state_error_primary')", "$r('app.color.desktop_state_warn_label')"), /DesktopSessionArchive.*desktop_state_warn_label|DesktopSessionArchive 错误提示/],
    [K('desktop/DesktopSessionArchive.ets'), (t) => t.replace("$r('app.color.desktop_state_error_primary')", "$r('app.color.desktop_state_warn_primary')"), /DesktopSessionArchive.*desktop_state_warn_primary/],
    [K('desktop/DesktopSessionArchive.ets'), (t) => t.replace("dangerText: true, isDisabled: this.busy, buttonKey: 'desktopArchiveConfirm'", "isDisabled: this.busy, buttonKey: 'desktopArchiveConfirm'"), /DesktopSessionArchive 确认按钮/],
    [K('desktop/DesktopPluginSettings.ets'), (t) => t.replace(`Text($r('app.string.desktop_plugin_settings_select_model_before_save')).fontSize(Fs.CAPTION)\n            .lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('app.color.desktop_state_error_primary'))`, `Text($r('app.string.desktop_plugin_settings_select_model_before_save')).fontSize(Fs.CAPTION)\n            .lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('app.color.desktop_state_warn_label'))`), /DesktopPluginSettings.*desktop_state_warn_label|子代理未选模型提示未取/],
    [K('desktop/DesktopPluginSettings.ets'), (t) => t.replace(`Text($r('app.string.desktop_plugin_settings_subagent_conflict')).fontSize(Fs.CAPTION)\n          .lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('app.color.desktop_state_error_primary'))`, `Text($r('app.string.desktop_plugin_settings_subagent_conflict')).fontSize(Fs.CAPTION)\n          .lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('app.color.desktop_state_warn_label'))`), /DesktopPluginSettings.*desktop_state_warn_label|子代理冲突文案未取/],
    [K('desktop/DesktopPluginSettings.ets'), (t) => t.replace(`Text($r('app.string.desktop_plugin_settings_select_model_before_save')).fontSize(Fs.CAPTION)\n            .lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('app.color.desktop_state_error_primary'))`, `Text($r('app.string.desktop_plugin_settings_select_model_before_save')).fontSize(Fs.CAPTION)\n            .lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('app.color.desktop_state_warn_primary'))`), /DesktopPluginSettings.*desktop_state_warn_primary|子代理未选模型提示未取/],
    [K('desktop/DesktopPluginSettings.ets'), (t) => t.replace(`Text($r('app.string.desktop_plugin_settings_subagent_conflict')).fontSize(Fs.CAPTION)\n          .lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('app.color.desktop_state_error_primary'))`, `Text($r('app.string.desktop_plugin_settings_subagent_conflict')).fontSize(Fs.CAPTION)\n          .lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('sys.color.font_primary'))`), /DesktopPluginSettings.*desktop_state_error_primary|子代理冲突文案未取/],
  ];
  let missed = 0;
  for (const [key, mutate, expect] of mutations) {
    const mutated = { ...texts, [key]: mutate(texts[key]) };
    if (mutated[key] === texts[key]) {
      console.error(`\u2717 自检：变异锚点未命中（${key}）`);
      missed += 1;
      continue;
    }
    if (!judge(mutated).some((p) => expect.test(p))) {
      console.error(`\u2717 自检：变异体未判红（${key} ${expect}）`);
      missed += 1;
    }
  }
  if (missed > 0) process.exit(3);
  console.log(`自检通过：${mutations.length} 个变异体全部判红。`);
}