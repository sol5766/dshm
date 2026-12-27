#!/usr/bin/env node
// 剩余错误/说明语义色门禁（2026-12-16 第 3 轮 任务 9）：
// 钉住剩余 workspace_status_error 用点按随包 WebUI 真源核验后的迁移、改引其它既有语义色与刻意保持点，
// 防止回退到 workspace_status_error / desktop_code_caption_ink。
// 来源（dist/core/work/dsh-core-0.3.0-rc.2+dshm.40/node_modules/@deepseek-ai）：
//   dsh-client-ui-chat/src/client/ModelSelect.module.css:144-170（命令面板错误/重试）
//   dsh-client-ui-connector-account/src/client/ConnectorAccount.module.css:61-62
//   dsh-client-ui-sidebar-files/src/client/FilesBody.module.css:477-480（SearchSettings 校验错误）
//   dsh-client-ui-jobs OutputStyles：state-error-primary / state-error-secondary（次色已映射 desktop_state_error_secondary #F25A5A）
//   dsh-client-ui-primitives/src/client/Menu.module.css:351-354（危险菜单项）
//   dsh-client-ui-settings-models/src/client/ModelsSection.module.css:1181-1186（模型发现错误）
//   dsh-client-ui-plan/src/client/PlanModeControl.module.css:78-82
//   dsh-client-ui-plugin-manager/src/client/PluginManagerPage.module.css:764-768,1156-1160,1791-1799,1958-1959
//   dsh-client-ui-plugin-manager/src/client/PluginManagerPage.tsx:892（详情只读原因 .reason 取 state-error-primary）
//   dsh-client-ui-plugin-market/src/client/DiscoverSection.module.css:70-75,394-398
//   dsh-client-ui-primitives/src/client/settings-form/fields.module.css:141-145 & SettingsForm.module.css:23-30
//   dsh-client-ui-action-cards/src/client/SettingsRow.tsx:51（个性化推荐保存失败继承 label-primary）
//   dsh-client-remote-connection/src/client/RemoteConnectionSection.module.css:8,61-70 & PairingRequests.module.css:16-18
//   dsh-client-ui-message-feedback/src/client/MessageFeedbackActions.module.css:43-48（label-tertiary）
//   dsh-client-ui-schedule/src/client/TaskManagerPage.module.css:1364-1368（危险 outline）
//   dsh-client-ui-workspace/src/client/rows/WorkspaceBrowser.module.css:601-603 & WorkspaceBrowser.tsx:406-408
//   dsh-client-ui-sidebar-terminal/src/client/terminal.module.css:14（.error 取 label-primary）
//   dsh-timeline/src/client/timeline.css:40,68-69,127
//   dsh-experimental-client-ui-voice-input/src/client/VoiceInput.module.css:16,52 & PreparationCard.tsx:41,43,141,197,202
//   dsh-client-ui-settings-account/src/client/DesktopOnboarding.module.css:7,250（.status 继承 label-primary）
//   dsh-client-ui-primitives/src/client/StateDot.module.css:17-19,25-27（会话未读完成点取 state-success-primary #22C55E，失败点取 state-error-primary）
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  base: 'entry/src/main/resources/base/element/color.json',
  dark: 'entry/src/main/resources/dark/element/color.json',
  accountOnboarding: 'entry/src/main/ets/desktop/DesktopAccountOnboarding.ets',
  commandPalette: 'entry/src/main/ets/desktop/DesktopCommandPalette.ets',
  connectorAccount: 'entry/src/main/ets/desktop/DesktopConnectorAccountView.ets',
  fileSearchSettings: 'entry/src/main/ets/desktop/DesktopFileSearchSettings.ets',
  jobOutputText: 'entry/src/main/ets/desktop/DesktopJobOutputText.ets',
  nativePluginSurface: 'entry/src/main/ets/desktop/DesktopNativePluginSurface.ets',
  piDiscovery: 'entry/src/main/ets/desktop/DesktopPiAiModelDiscovery.ets',
  planChip: 'entry/src/main/ets/desktop/DesktopPlanModeChip.ets',
  pluginBundle: 'entry/src/main/ets/desktop/DesktopPluginBundleComponents.ets',
  pluginSettings: 'entry/src/main/ets/desktop/DesktopPluginSettings.ets',
  pluginsPane: 'entry/src/main/ets/desktop/DesktopPluginsPane.ets',
  recommendationPreference: 'entry/src/main/ets/desktop/DesktopRecommendationPreference.ets',
  remoteConnection: 'entry/src/main/ets/desktop/DesktopRemoteConnection.ets',
  replyActions: 'entry/src/main/ets/desktop/DesktopReplyActions.ets',
  schedulePane: 'entry/src/main/ets/desktop/DesktopSchedulePane.ets',
  sessionArchive: 'entry/src/main/ets/desktop/DesktopSessionArchive.ets',
  terminalChrome: 'entry/src/main/ets/desktop/DesktopTerminalChrome.ets',
  themeSettings: 'entry/src/main/ets/desktop/DesktopThemeSettings.ets',
  timelineDock: 'entry/src/main/ets/desktop/DesktopTimelineDock.ets',
  timelinePane: 'entry/src/main/ets/desktop/DesktopTimelinePane.ets',
  timelinePriority: 'entry/src/main/ets/desktop/DesktopTimelinePriorityControl.ets',
  voiceSettings: 'entry/src/main/ets/desktop/DesktopVoiceSettings.ets',
  voiceMicrophone: 'entry/src/main/ets/desktop/DesktopVoiceSettingsMicrophone.ets',
  voicePreparation: 'entry/src/main/ets/desktop/DesktopVoiceSettingsPreparation.ets',
  workspaceSearch: 'entry/src/main/ets/desktop/DesktopWorkspaceSearch.ets',
  workspacePage: 'entry/src/main/ets/pages/DesktopWorkspace.ets',
};
const ETS_KEYS = Object.keys(FILES).filter((k) => k !== 'base' && k !== 'dark');
const TOKENS = ['desktop_state_error_primary', 'desktop_state_error_secondary', 'desktop_state_success_primary', 'desktop_surface_label_caption'];
const OLD = 'workspace_status_error';
const NEW = 'desktop_state_error_primary';
const SUCCESS = 'desktop_state_success_primary';
const SECONDARY = 'desktop_state_error_secondary';
const CAPTION = 'desktop_code_caption_ink';

// 已确认 WebUI state-error-primary 且全量迁移（文件 → 期望处数）
const MIGRATED = {
  commandPalette: 3, // 原 2 + R147 ModelFailureRow 真实错误提示
  connectorAccount: 2,
  fileSearchSettings: 1,
  piDiscovery: 1,
  planChip: 1,
  pluginBundle: 4,
  pluginSettings: 7, // 原 5（含 R183 通用 Field 无效描边）+ R533 子代理未选模型提示（.invalid）与冲突文案（.conflict），见 SubagentModelSelectionFields.module.css:41-44
  pluginsPane: 23, // 原 22 + 详情只读原因行（PluginManagerPage.tsx:892 .reason）
  schedulePane: 2,
  sessionArchive: 1, // R144：错误提示改取 error_primary（原 warn_label），确认钮危险文字经共享 DesktopDialogButton dangerText
  timelinePane: 3, // 原错误行 1 + R9 层级色 error 档 1 + R9 P0 优先级 1
  timelinePriority: 1,
  voicePreparation: 3,
  workspaceSearch: 1,
};

function read(rel) {
  const abs = join(ROOT, rel);
  return existsSync(abs) ? readFileSync(abs, 'utf8').replace(/\r\n/g, '\n') : '';
}
function load() {
  const texts = {};
  for (const [key, rel] of Object.entries(FILES)) texts[key] = read(rel);
  return texts;
}
function count(text, needle) {
  let n = 0;
  let at = 0;
  while ((at = text.indexOf(needle, at)) !== -1) { n += 1; at += needle.length; }
  return n;
}
function colorNames(jsonText) {
  const names = new Set();
  if (!jsonText) return names;
  try {
    const parsed = JSON.parse(jsonText);
    for (const row of parsed?.color ?? []) {
      if (row && typeof row.name === 'string' && typeof row.value === 'string' && row.value.length > 0) names.add(row.name);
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
    for (const token of TOKENS) require(names.has(token), `\u2717 ${tier} 缺少语义令牌 ${token}`);
  }
  for (const [key, rel] of Object.entries(FILES)) {
    if (!texts[key]) problems.push(`\u2717 缺少文件 ${rel}`);
  }

  // ---- 全量迁移：state-error-primary ----
  for (const [key, expected] of Object.entries(MIGRATED)) {
    const text = texts[key];
    const label = FILES[key].split('/').pop();
    const got = count(text, `$r('app.color.${NEW}')`);
    require(got === expected,
      `\u2717 ${label} 的 ${NEW} 次数 ${got} !== ${expected}（应为 WebUI state-error-primary 迁移点）`);
    require(!text.includes(OLD), `\u2717 ${label} 残留 ${OLD}`);
  }

  // ---- R183：原生插件通用 Field 无效描边取 error_primary（fields.module.css aria-invalid） ----
  const settings = texts.pluginSettings;
  const borderStart = settings.indexOf('private fieldBorderColor(');
  const borderEnd = borderStart >= 0 ? settings.indexOf('\n  }', borderStart) : -1;
  const borderColor = borderStart >= 0 && borderEnd > borderStart ? settings.slice(borderStart, borderEnd) : '';
  require(borderColor.includes(`if (this.invalidWebLimit(namespace, field) || this.invalidIntegerField(namespace, field)) {\n      return $r('app.color.${NEW}');\n    }`),
    `\u2717 DesktopPluginSettings.fieldBorderColor 非法字段描边未取 ${NEW}（R183 通用 Field invalid 分支）`);

  // ---- R533：子代理未选模型（.invalid）与冲突文案（.conflict）取 state-error-primary ----
  // 真源：dsh-client-ui-settings-subagent/src/client/SubagentModelSelectionFields.module.css:41-44
  require(settings.includes(`Text($r('app.string.desktop_plugin_settings_select_model_before_save')).fontSize(Fs.CAPTION)\n            .lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('app.color.${NEW}'))`),
    `\u2717 子代理未选模型提示未取 ${NEW}（SubagentModelSelectionFields.module.css:41-44 .invalid）`);
  require(settings.includes(`Text($r('app.string.desktop_plugin_settings_subagent_conflict')).fontSize(Fs.CAPTION)\n          .lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('app.color.${NEW}'))`),
    `\u2717 子代理冲突文案未取 ${NEW}（SubagentModelSelectionFields.module.css:41-44 .conflict）`);
  require(count(settings, "$r('app.color.desktop_state_warn_label')") === 0,
    '\u2717 DesktopPluginSettings 不得残留 desktop_state_warn_label（R533 两处文案已改取 desktop_state_error_primary）');

  // ---- DesktopJobOutputText：主色、次色均已迁移新令牌 ----
  const job = texts.jobOutputText;
  require(job.includes(`case 'var(--dsw-alias-state-error-primary)': return $r('app.color.${NEW}');`),
    `\u2717 任务输出错误主色未取 ${NEW}（OutputStyles: state-error-primary）`);
  require(job.includes(`case 'var(--dsw-alias-state-error-secondary)': return $r('app.color.${SECONDARY}');`),
    `\u2717 任务输出错误次色未取 ${SECONDARY}（OutputStyles: state-error-secondary，亮暗 #F25A5A）`);
  require(count(job, `$r('app.color.${SECONDARY}')`) === 1,
    `\u2717 DesktopJobOutputText 的 ${SECONDARY} 应恰有一处（次色映射）`);
  require(!job.includes(OLD), `\u2717 DesktopJobOutputText 残留 ${OLD}`);

  // ---- R147：DesktopCommandPalette ModelFailureRow 展示真实错误 ----
  const palette = texts.commandPalette;
  const failureStart = palette.indexOf('private ModelFailureRow(');
  const failureEnd = palette.indexOf('\n  @Builder', failureStart);
  const failureRow = failureStart >= 0 && failureEnd > failureStart ? palette.slice(failureStart, failureEnd) : '';
  require(failureRow !== '', '\u2717 DesktopCommandPalette 缺少 ModelFailureRow');
  require(failureRow.includes("Text($r('app.string.desktop_palette_load_error', failure.message)).fontSize(Fs.MICRO).lineHeight(PALETTE_LINE_MICRO)"),
    '\u2717 ModelFailureRow 错误提示未展示真实 failure.message（应使用 desktop_palette_load_error 资源）');
  require(palette.includes('const PALETTE_LINE_MICRO: number = 16;'),
    '\u2717 DesktopCommandPalette 的 PALETTE_LINE_MICRO 定义须严格等于 16（ModelFailureRow 行高等值令牌锁定）');
  require(failureRow.includes("fontColor($r('app.color.desktop_state_error_primary')).maxLines(2)"),
    '\u2717 ModelFailureRow 错误提示未取 desktop_state_error_primary');
  require(!failureRow.includes('Button') && !failureRow.includes('onClick') && !failureRow.includes('accessibilitySelected'),
    '\u2717 ModelFailureRow 错误提示不可选（不得使用 Button/onClick/accessibilitySelected）');

  // ---- R144：DesktopSessionArchive 错误提示取 error_primary，确认钮仍为共享 OUTLINE + dangerText ----
  const archive = texts.sessionArchive;
  require(!archive.includes('desktop_state_warn_label') && !archive.includes('desktop_state_warn_primary'),
    '\u2717 DesktopSessionArchive 错误提示不得回退旧警告色（应取 desktop_state_error_primary）');
  require(archive.includes(`$r('app.color.${NEW}')`),
    `\u2717 DesktopSessionArchive 错误提示未取 ${NEW}`);
  require(archive.includes("import { DesktopDialogButton, DesktopDialogButtonVariant } from './DesktopDialogButton';"),
    '\u2717 DesktopSessionArchive 未引入共享 DesktopDialogButton');
  requireRegex(archive,
    /label: \$r\('app\.string\.desktop_archive_confirm'\),\s*variant: DesktopDialogButtonVariant\.OUTLINE,[\s\S]{0,160}?dangerText: true,\s*isDisabled: this\.busy,\s*buttonKey: 'desktopArchiveConfirm'/,
    '\u2717 DesktopSessionArchive 确认按钮须为共享 DesktopDialogButton OUTLINE + dangerText: true');

  // ---- DesktopNativePluginSurface：危险菜单项迁移，原生通知保持并记录 ----
  const nps = texts.nativePluginSurface;
  require(count(nps, `item.danger ? $r('app.color.${NEW}')`) === 2,
    `\u2717 原生插件表面 danger 菜单项未取 ${NEW}（Menu.module.css:351-354）`);
  require(nps.includes(`Text(this.notice).fontSize(Fs.MICRO).fontColor($r('app.color.${OLD}')).width('100%')`),
    `\u2717 原生插件表面顶栏通知保持点被改动（原生自绘，无 WebUI state-error-primary 锚点）`);
  require(nps.includes(`.fontColor($r('app.color.${OLD}'))\n            .padding({ left: 8, right: 8, top: 4, bottom: 4 })`),
    `\u2717 原生插件表面面板通知保持点被改动（原生自绘，无 WebUI state-error-primary 锚点）`);
  require(count(nps, OLD) === 2, `\u2717 DesktopNativePluginSurface 的 ${OLD} 只应保留两处通知`);

  // ---- 改引其它既有语义色（WebUI 非错误红）----
  const onboarding = texts.accountOnboarding;
  requireRegex(onboarding,
    /Text\(\$r\('app\.string\.desktop_account_onboarding_save_failed'\)\)\.fontSize\(Fs\.COMPACT\)\s*\.fontColor\(\$r\('sys\.color\.font_primary'\)\)/,
    '\u2717 账户引导保存失败未取 label-primary（DesktopOnboarding.module.css:250 .status 不设色，继承 :7）');
  require(!onboarding.includes(OLD), `\u2717 DesktopAccountOnboarding 残留 ${OLD}`);

  const rec = texts.recommendationPreference;
  requireRegex(rec,
    /Text\(\$r\('app\.string\.desktop_recommendations_failed'\)\)\.key\('desktopRecommendationsSaveError'\)\s*\.fontSize\(Fs\.COMPACT\)\.fontColor\(\$r\('sys\.color\.font_primary'\)\)/,
    '\u2717 个性化推荐保存失败未取 label-primary（SettingsRow.tsx:51 无样式继承正文色）');
  require(!rec.includes(OLD), `\u2717 DesktopRecommendationPreference 残留 ${OLD}`);

  const reply = texts.replyActions;
  // 第 6 轮 R6-13：MessageFeedbackActions.module.css:43-48 `.failure` 对齐为 13/20 + 左内距 4（label-tertiary）。
  requireRegex(reply,
    /Text\(this\.ratingNotice\(\)\)\.key\('desktopReplyRatingNotice-' \+ this\.messageId\)[\s\S]{0,260}?\.fontSize\(Fs\.COMPACT\)\.lineHeight\(DESKTOP_TYPE_SMALL_LINE\)\.padding\(\{ left: 4 \}\)\s*\.fontColor\(\$r\('sys\.color\.font_tertiary'\)\)/,
    '\u2717 回复评分提示未取 label-tertiary（MessageFeedbackActions.module.css:43-48 .failure）');
  require(!reply.includes(OLD), `\u2717 DesktopReplyActions 残留 ${OLD}`);

  const remote = texts.remoteConnection;
  requireRegex(remote,
    /Text\(this\.statusProblem\(\)\)\.fontSize\(Fs\.COMPACT\)\.lineHeight\(20\)\.fontColor\(\$r\('sys\.color\.font_primary'\)\)/,
    '\u2717 远程连接状态错误文案未取 label-primary（RemoteConnectionSection.module.css:8,61-70 .error 不设色）');
  requireRegex(remote,
    /Text\(\$r\('app\.string\.desktop_remote_connection_pairing_read_failed'\)\)\.fontSize\(Fs\.COMPACT\)\s*\.fontColor\(\$r\('app\.color\.desktop_state_error_primary'\)\)/,
    `\u2717 配对读取失败未取 ${NEW}（PairingRequests.module.css:16-18）`);
  require(!remote.includes(OLD), `\u2717 DesktopRemoteConnection 残留 ${OLD}`);

  const voice = texts.voiceSettings;
  require(voice.includes(`Text(this.configurationProblem).key('desktopVoiceConfigureError').fontSize(Fs.COMPACT)\n            .fontColor($r('sys.color.font_primary'))`),
    '\u2717 语音识别保存失败未取 label-primary（PreparationCard.tsx:197 无样式 p）');
  require(voice.includes(`Text(this.connectionProblem).key('desktopVoiceCatalogError').fontSize(Fs.COMPACT).layoutWeight(1)\n            .fontColor($r('sys.color.font_primary'))`),
    '\u2717 语音识别服务读取失败未取 label-primary（PreparationCard.tsx:202 无样式 p）');
  require(!voice.includes(OLD), `\u2717 DesktopVoiceSettings 残留 ${OLD}`);

  // R9：TimelinePane 新增 levelColor(error) 与 P0 优先级两处合法 NEW，原错误行必须仍在。
  require(texts.timelinePane.includes("if (this.view.error) { Text(this.view.error).fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_state_error_primary')) }"),
    `\u2717 DesktopTimelinePane 原错误行未取 ${NEW}`);

  const term = texts.terminalChrome;
  requireRegex(term,
    /Text\(\$r\('app\.string\.desktop_terminal_chrome_failed', this\.problem\)\)\.key\('desktopTerminalGuideFailure'\)\s*\.fontSize\(Fs\.CAPTION\)\.fontColor\(\$r\('sys\.color\.font_primary'\)\)\.layoutWeight\(1\)/,
    '\u2717 终端引导失败文案未取 label-primary（terminal.module.css:14 .error）');
  require(term.includes(`.fontColor($r('app.color.desktop_surface_label_primary_foreground'))\n          .backgroundColor(this.confirmHovered ? $r('app.color.desktop_approval_primary_hover')\n            : $r('app.color.desktop_action_fill'))`),
    '\u2717 终端关闭确认应取 WebUI primary（desktop_action_fill + label-primary-foreground + hover）');
  require(count(term, OLD) === 0 && count(term, NEW) === 0,
    `\u2717 DesktopTerminalChrome 不得残留 ${OLD}（R10-1 旧调用点已按 WebUI primary 收口）`);

  // ---- 麦克风：预览错误与选中设备不可用提示均迁移 state-error-primary ----
  const mic = texts.voiceMicrophone;
  require(mic.includes(`Text(this.problem).fontSize(Fs.CAPTION).fontColor($r('app.color.${NEW}')).layoutWeight(1)`),
    `\u2717 麦克风预览错误未取 ${NEW}（VoiceInput.module.css:52 .deviceError）`);
  require(mic.includes(`Text($r('app.string.desktop_voice_device_lost')).key('desktopVoiceMicrophoneUnavailable')\n          .fontSize(Fs.CAPTION).fontColor($r('app.color.${NEW}'))`),
    `\u2717 选中设备不可用提示应取 ${NEW}（R10-1 旧 ${OLD} 调用点迁移）`);
  require(count(mic, NEW) === 2 && count(mic, OLD) === 0,
    `\u2717 DesktopVoiceSettingsMicrophone 应恰有两处 ${NEW} 且不残留 ${OLD}`);

  // ---- R10-1：主题设置写入错误 / 时间线停靠移除失败迁移 state-error-primary ----
  const theme = texts.themeSettings;
  require(theme.includes(`Text(this.problem).fontSize(Fs.CAPTION).fontColor($r('app.color.${NEW}')).padding({ top: 8, bottom: 16 })`),
    `\u2717 主题设置写入错误行应取 ${NEW}（R10-1 旧 ${OLD} 调用点迁移）`);
  require(count(theme, OLD) === 0 && count(theme, NEW) === 1, `\u2717 DesktopThemeSettings 应恰有一处 ${NEW} 且不残留 ${OLD}`);

  const dock = texts.timelineDock;
  require(dock.includes(`Text($r('app.string.desktop_timeline_dock_remove_failed')).fontSize(Fs.CAPTION).key('desktopTimelineDockRemoveError')\n          .fontColor($r('app.color.${NEW}')).padding({ left: 12 })`),
    `\u2717 时间线停靠移除失败行应取 ${NEW}（R10-1 旧 ${OLD} 调用点迁移）`);
  require(count(dock, OLD) === 0, `\u2717 DesktopTimelineDock 不得残留 ${OLD}`);

  const page = texts.workspacePage;
  requireRegex(page,
    /\$r\('app\.color\.desktop_state_error_primary'\)\s*:\s*\$r\('app\.color\.desktop_state_success_primary'\)\)\.key\('desktopSessionUnread-' \+ session\.id\)/,
    `\u2717 会话未读点应为失败 ${NEW} / 完成 ${SUCCESS}（StateDot.module.css:17-19,25-27）`);
  require(!page.includes(`$r('sys.color.brand')).key('desktopSessionUnread-'`),
    `\u2717 会话未读完成态回退 sys.color.brand（应取 ${SUCCESS}，StateDot.module.css:17-19）`);
  require(!page.includes(`$r('app.color.${OLD}') : $r('app.color.${SUCCESS}')).key('desktopSessionUnread-'`),
    `\u2717 会话未读失败态残留 ${OLD}（应取 ${NEW}）`);
  require(!page.includes(`$r('app.color.${SUCCESS}') : $r('app.color.${NEW}')).key('desktopSessionUnread-'`),
    `\u2717 会话未读失败态/完成态分支错位（失败应取 ${NEW}、完成应取 ${SUCCESS}）`);

  // ---- 全量禁回 desktop_code_caption_ink ----
  for (const key of ETS_KEYS) {
    require(!texts[key].includes(CAPTION), `\u2717 ${FILES[key].split('/').pop()} 残留 ${CAPTION}`);
  }
  return problems;
}

const texts = load();
const problems = judge(texts);
if (problems.length) {
  for (const p of problems) console.error(p);
  process.exit(1);
}
console.log('PASS 剩余错误/说明语义色（迁移点、改引点、保持点与防回退）');

if (process.argv.includes('--self-test')) {
  const dropColor = (jsonText, name) => {
    const parsed = JSON.parse(jsonText);
    parsed.color = parsed.color.filter((row) => row.name !== name);
    return JSON.stringify(parsed, null, 2);
  };
  const mutations = [];
  for (const tier of ['base', 'dark']) {
    for (const token of TOKENS) {
      mutations.push([tier, (t) => dropColor(t, token), new RegExp(`${tier} 缺少语义令牌 ${token}`)]);
    }
  }
  for (const [key, expected] of Object.entries(MIGRATED)) {
    const label = FILES[key].split('/').pop();
    mutations.push([key,
      (t) => t.replaceAll(`$r('app.color.${NEW}')`, "$r('sys.color.font_primary')"),
      new RegExp(`${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} 的 ${NEW} 次数`)]);
    mutations.push([key,
      (t) => t.replace(`$r('app.color.${NEW}')`, `$r('app.color.${OLD}')`),
      /残留 workspace_status_error/]);
    if (expected > 1) {
      // 防止多删：少一处也判红
      mutations.push([key,
        (t) => t.replace(`$r('app.color.${NEW}')`, "$r('sys.color.font_primary')"),
        new RegExp(`${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} 的 ${NEW} 次数`)]);
    }
  }
  mutations.push(
    ['jobOutputText', (t) => t.replace(`case 'var(--dsw-alias-state-error-primary)': return $r('app.color.${NEW}');`, `case 'var(--dsw-alias-state-error-primary)':\n    case 'var(--dsw-alias-state-error-secondary)': return $r('app.color.${OLD}');`), /任务输出错误主色/],
    ['jobOutputText', (t) => t.replace(`case 'var(--dsw-alias-state-error-secondary)': return $r('app.color.${SECONDARY}');`, `case 'var(--dsw-alias-state-error-secondary)': return $r('app.color.${OLD}');`), /任务输出错误次色/],
    ['jobOutputText', (t) => t.replace(`case 'var(--dsw-alias-state-error-secondary)': return $r('app.color.${SECONDARY}');`, `case 'var(--dsw-alias-state-error-secondary)': return $r('app.color.${NEW}');`), /任务输出错误次色/],
    ['nativePluginSurface', (t) => t.replace(`item.danger ? $r('app.color.${NEW}')`, `item.danger ? $r('app.color.${OLD}')`), /danger 菜单项/],
    ['nativePluginSurface', (t) => t.replace(`Text(this.notice).fontSize(Fs.MICRO).fontColor($r('app.color.${OLD}')).width('100%')`, `Text(this.notice).fontSize(Fs.MICRO).fontColor($r('app.color.${NEW}')).width('100%')`), /顶栏通知保持点/],
    ['nativePluginSurface', (t) => t.replace(`.fontColor($r('app.color.${OLD}'))\n            .padding({ left: 8, right: 8, top: 4, bottom: 4 })`, `.fontColor($r('app.color.${NEW}'))\n            .padding({ left: 8, right: 8, top: 4, bottom: 4 })`), /面板通知保持点/],
    ['accountOnboarding', (t) => t.replace(".fontColor($r('sys.color.font_primary'))\n                Button($r('app.string.desktop_account_onboarding_retry')", `.fontColor($r('app.color.${OLD}'))\n                Button($r('app.string.desktop_account_onboarding_retry')`), /账户引导保存失败/],
    ['recommendationPreference', (t) => t.replace(".fontSize(Fs.COMPACT).fontColor($r('sys.color.font_primary'))\n          }\n        }.layoutWeight(1)", `.fontSize(Fs.COMPACT).fontColor($r('app.color.${OLD}'))\n          }\n        }.layoutWeight(1)`), /个性化推荐保存失败/],
    ['replyActions', (t) => t.replace(".fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_SMALL_LINE).padding({ left: 4 })\n          .fontColor($r('sys.color.font_tertiary'))", `.fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_SMALL_LINE).padding({ left: 4 })\n          .fontColor($r('app.color.${OLD}'))`), /回复评分提示/],
    ['remoteConnection', (t) => t.replace("lineHeight(20).fontColor($r('sys.color.font_primary'))", `lineHeight(20).fontColor($r('app.color.${OLD}'))`), /远程连接状态错误文案/],
    ['remoteConnection', (t) => t.replace(`.fontColor($r('app.color.${NEW}'))\n        this.OutlineButton($r('app.string.desktop_remote_connection_pairing_retry')`, `.fontColor($r('app.color.${OLD}'))\n        this.OutlineButton($r('app.string.desktop_remote_connection_pairing_retry')`), /配对读取失败/],
    ['voiceSettings', (t) => t.replace("Text(this.configurationProblem).key('desktopVoiceConfigureError').fontSize(Fs.COMPACT)\n            .fontColor($r('sys.color.font_primary'))", `Text(this.configurationProblem).key('desktopVoiceConfigureError').fontSize(Fs.COMPACT)\n            .fontColor($r('app.color.${OLD}'))`), /语音识别保存失败/],
    ['voiceSettings', (t) => t.replace("Text(this.connectionProblem).key('desktopVoiceCatalogError').fontSize(Fs.COMPACT).layoutWeight(1)\n            .fontColor($r('sys.color.font_primary'))", `Text(this.connectionProblem).key('desktopVoiceCatalogError').fontSize(Fs.COMPACT).layoutWeight(1)\n            .fontColor($r('app.color.${OLD}'))`), /语音识别服务读取失败/],
    ['terminalChrome', (t) => t.replace(".fontSize(Fs.CAPTION).fontColor($r('sys.color.font_primary')).layoutWeight(1)", `.fontSize(Fs.CAPTION).fontColor($r('app.color.${OLD}')).layoutWeight(1)`), /终端引导失败文案/],
    ['terminalChrome', (t) => t.replace(": $r('app.color.desktop_action_fill'))", `: $r('app.color.${OLD}'))`), /终端关闭确认/],
    ['voiceMicrophone', (t) => t.replace(`Text(this.problem).fontSize(Fs.CAPTION).fontColor($r('app.color.${NEW}')).layoutWeight(1)`, `Text(this.problem).fontSize(Fs.CAPTION).fontColor($r('app.color.${OLD}')).layoutWeight(1)`), /麦克风预览错误未取/],
    ['voiceMicrophone', (t) => t.replace(`Text($r('app.string.desktop_voice_device_lost')).key('desktopVoiceMicrophoneUnavailable')\n          .fontSize(Fs.CAPTION).fontColor($r('app.color.${NEW}'))`, `Text($r('app.string.desktop_voice_device_lost')).key('desktopVoiceMicrophoneUnavailable')\n          .fontSize(Fs.CAPTION).fontColor($r('app.color.${OLD}'))`), /选中设备不可用提示|DesktopVoiceSettingsMicrophone/],
    ['themeSettings', (t) => t.replace(`Text(this.problem).fontSize(Fs.CAPTION).fontColor($r('app.color.${NEW}'))`, `Text(this.problem).fontSize(Fs.CAPTION).fontColor($r('app.color.${OLD}'))`), /主题设置写入错误行应取/],
    ['timelineDock', (t) => t.replace(".key('desktopTimelineDockRemoveError')\n          .fontColor($r('app.color.desktop_state_error_primary'))", `.key('desktopTimelineDockRemoveError')\n          .fontColor($r('app.color.${OLD}'))`), /时间线停靠移除失败行应取/],
    ['workspacePage', (t) => t.replace(`$r('app.color.${NEW}') : $r('app.color.${SUCCESS}')).key('desktopSessionUnread-' + session.id)`, `$r('app.color.${NEW}') : $r('sys.color.brand')).key('desktopSessionUnread-' + session.id)`), /完成态回退 sys\.color\.brand/],
    ['workspacePage', (t) => t.replace(`$r('app.color.${NEW}') : $r('app.color.${SUCCESS}')).key('desktopSessionUnread-' + session.id)`, `$r('app.color.${SUCCESS}') : $r('app.color.${NEW}')).key('desktopSessionUnread-' + session.id)`), /分支错位/],
    ['workspacePage', (t) => t.replace(`$r('app.color.${NEW}') : $r('app.color.${SUCCESS}')).key('desktopSessionUnread-' + session.id)`, `$r('app.color.${OLD}') : $r('app.color.${SUCCESS}')).key('desktopSessionUnread-' + session.id)`), /残留 workspace_status_error/],
    ['replyActions', (t) => t.replace("Text(this.ratingNotice())", `// ${CAPTION}\n        Text(this.ratingNotice())`), /残留 desktop_code_caption_ink/],
    ['timelinePane', (t) => t.replace("if (this.view.error) { Text(this.view.error).fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_state_error_primary')) }", "if (this.view.error) { Text(this.view.error).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_primary')) }"), /DesktopTimelinePane 原错误行未取/],
    ['sessionArchive', (t) => t.replace(`$r('app.color.${NEW}')`, "$r('app.color.desktop_state_warn_label')"), /回退旧警告色/],
    ['sessionArchive', (t) => t.replace('dangerText: true, isDisabled: this.busy, buttonKey:', 'isDisabled: this.busy, buttonKey:'), /确认按钮须为共享 DesktopDialogButton OUTLINE \+ dangerText/],
    ['sessionArchive', (t) => t.replace(`label: $r('app.string.desktop_archive_confirm'), variant: DesktopDialogButtonVariant.OUTLINE`, `label: $r('app.string.desktop_archive_confirm'), variant: DesktopDialogButtonVariant.PRIMARY`), /确认按钮须为共享 DesktopDialogButton OUTLINE \+ dangerText/],
    ['commandPalette', (t) => t.replace("Text($r('app.string.desktop_palette_load_error', failure.message)).fontSize(Fs.MICRO).lineHeight(PALETTE_LINE_MICRO)", "Text($r('app.string.desktop_palette_no_option')).fontSize(Fs.MICRO).lineHeight(PALETTE_LINE_MICRO)"), /ModelFailureRow 错误提示未展示真实 failure\.message/],
    ['commandPalette', (t) => t.replace("fontColor($r('app.color.desktop_state_error_primary')).maxLines(2)", "fontColor($r('app.color.desktop_state_warn_label')).maxLines(2)"), /ModelFailureRow 错误提示未取 desktop_state_error_primary/],
    ['commandPalette', (t) => t.replace("}.key('desktopPaletteModelFailure-' + index)", "}.onClick((): void => {}).key('desktopPaletteModelFailure-' + index)"), /ModelFailureRow 错误提示不可选/],
    ['pluginSettings', (t) => t.replace(
      `if (this.invalidWebLimit(namespace, field) || this.invalidIntegerField(namespace, field)) {\n      return $r('app.color.${NEW}');\n    }`,
      `if (this.invalidWebLimit(namespace, field) || this.invalidIntegerField(namespace, field)) {\n      return $r('sys.color.font_primary');\n    }`), /fieldBorderColor 非法字段描边未取/],
    ['pluginSettings', (t) => t.replace(
      `Text($r('app.string.desktop_plugin_settings_select_model_before_save')).fontSize(Fs.CAPTION)\n            .lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('app.color.${NEW}'))`,
      `Text($r('app.string.desktop_plugin_settings_select_model_before_save')).fontSize(Fs.CAPTION)\n            .lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('app.color.desktop_state_warn_label'))`), /子代理未选模型提示未取/],
    ['pluginSettings', (t) => t.replace(
      `Text($r('app.string.desktop_plugin_settings_select_model_before_save')).fontSize(Fs.CAPTION)\n            .lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('app.color.${NEW}'))`,
      `Text($r('app.string.desktop_plugin_settings_select_model_before_save')).fontSize(Fs.CAPTION)\n            .lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('sys.color.font_primary'))`), /子代理未选模型提示未取/],
    ['pluginSettings', (t) => t.replace(
      `Text($r('app.string.desktop_plugin_settings_subagent_conflict')).fontSize(Fs.CAPTION)\n          .lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('app.color.${NEW}'))`,
      `Text($r('app.string.desktop_plugin_settings_subagent_conflict')).fontSize(Fs.CAPTION)\n          .lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('app.color.desktop_state_warn_label'))`), /子代理冲突文案未取/],
    ['pluginSettings', (t) => t.replace(
      `Text($r('app.string.desktop_plugin_settings_subagent_conflict')).fontSize(Fs.CAPTION)\n          .lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('app.color.${NEW}'))`,
      `Text($r('app.string.desktop_plugin_settings_subagent_conflict')).fontSize(Fs.CAPTION)\n          .lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('sys.color.font_primary'))`), /子代理冲突文案未取/],
    ['pluginSettings', (t) => t.replace(
      `Text($r('app.string.desktop_plugin_settings_subagent_conflict')).fontSize(Fs.CAPTION)\n          .lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('app.color.${NEW}'))`,
      `Text($r('app.string.desktop_plugin_settings_subagent_conflict')).fontSize(Fs.CAPTION)\n          .lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('app.color.${NEW}')).fontColor($r('app.color.desktop_state_warn_label'))`), /不得残留 desktop_state_warn_label/],
  );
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