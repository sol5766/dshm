#!/usr/bin/env node
/**
 * 第 11 轮无障碍 + 深色修复落地门禁（任务 4：R10-3 AR-01..AR-13 + R10-5 本任务文件项）。
 *
 * 覆盖：
 *  A. SettingRow：重置/CHOICE/STRUCT/TEXT 改 Button、焦点环、展开态；
 *  B. DesktopTimelineSettings：12 个按钮焦点环；
 *  C. 语音设置 3 文件：8 个按钮焦点环；
 *  D. DesktopCotTranslationSettings：焦点环、语言错误关联、@Watch 播报；
 *  E. DeepSeek Provider/模型编辑器/ProviderSecret：端点读屏名与错误关联、按钮焦点环；
 *  F. PiAiModelSettingsRow：模型 ID/名称读屏名、容量错误关联、按钮焦点环；
 *  G. 转录折叠/展开 8 组件：焦点环、Compaction 失败播报、Skill stopped warn-label、Notices error-primary；
 *  H. 小部件焦点环批次（通知/推荐/提问历史/拖拽把手/转录偏好）；
 *  I. Onboarding 引导屏：焦点环、失败/加载播报、主按钮桌面令牌；
 *  J. AccountPane：主按钮/等待钮桌面令牌、状态与错误播报；
 *  K. CuaPermissionSettings：按钮去 EMPHASIZED、状态描述、错误播报；
 *  L. CloudSyncSettings：通知播报、开关描述；
 *  M. ConnectorAccountView：焦点环、失败播报与描述关联；
 *  N. ActionCardPane / InteractionPane / PdfPreview / WorkspacePicker：输入读屏名、播报、D10-17；
 *  O. ConversationPane：D10-01/03/09 与 AR-07 6 钮/PlanCard 名；
 *  P. 文案资源：新增键 base/en_US 同名，英文不含中文；
 *  Q. 卫生：使用 desktopFocusBox 的文件均已导入；未引入不存在的 accessibilityExpanded。
 *
 * 用法：node tools/check-a11y-followup-3.mjs [--self-test]
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const D = 'entry/src/main/ets/desktop/';
const V = 'entry/src/main/ets/view/';
const FILES = {
  settingRow: V + 'SettingRow.ets',
  timeline: D + 'DesktopTimelineSettings.ets',
  voice: D + 'DesktopVoiceSettings.ets',
  voicePrep: D + 'DesktopVoiceSettingsPreparation.ets',
  voiceMic: D + 'DesktopVoiceSettingsMicrophone.ets',
  cot: D + 'DesktopCotTranslationSettings.ets',
  provider: V + 'DesktopDeepSeekProvider.ets',
  modelsEditor: V + 'DesktopDeepSeekModelsEditor.ets',
  secret: V + 'DesktopProviderSecret.ets',
  modelRow: V + 'PiAiModelSettingsRow.ets',
  compaction: D + 'DesktopCompactionRow.ets',
  disclosure: D + 'DesktopTranscriptDisclosureRow.ets',
  reasoningHeader: D + 'DesktopReasoningHeader.ets',
  turnTrigger: D + 'DesktopTurnTriggerRow.ets',
  skill: D + 'DesktopSkillToolRow.ets',
  contextMessage: D + 'DesktopContextMessageRow.ets',
  notices: D + 'DesktopTranscriptNotices.ets',
  reasoningBody: D + 'DesktopReasoningBody.ets',
  noticeCard: D + 'DesktopAccountNoticeCard.ets',
  recommendation: D + 'DesktopRecommendationPreference.ets',
  questionHistory: D + 'DesktopQuestionHistoryView.ets',
  reorderHandle: D + 'DesktopPiAiReorderHandle.ets',
  transcriptPrefs: D + 'DesktopTranscriptPreferences.ets',
  onboarding: D + 'DesktopAccountOnboarding.ets',
  onboardingLayer: D + 'DesktopAccountOnboardingLayer.ets',
  account: D + 'DesktopAccountPane.ets',
  cua: D + 'DesktopCuaPermissionSettings.ets',
  cloud: D + 'DesktopCloudSyncSettings.ets',
  connector: D + 'DesktopConnectorAccountView.ets',
  action: D + 'DesktopActionCardPane.ets',
  interaction: D + 'DesktopInteractionPane.ets',
  pdf: D + 'DesktopPdfPreview.ets',
  picker: D + 'DesktopWorkspacePicker.ets',
  conversation: D + 'DesktopConversationPane.ets'
};
const STRING_FILES = ['entry/src/main/resources/base/element/string.json',
  'entry/src/main/resources/en_US/element/string.json'];

function load() {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) {
    out[key] = readFileSync(join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
  }
  return out;
}

function parseStrings(text) {
  const map = new Map();
  const data = JSON.parse(text);
  for (const entry of (data.string || [])) {
    if (entry && typeof entry.name === 'string') map.set(entry.name, entry.value || '');
  }
  return map;
}

function loadStrings() {
  return {
    baseText: readFileSync(join(ROOT, STRING_FILES[0]), 'utf8').replace(/\r\n/g, '\n'),
    enText: readFileSync(join(ROOT, STRING_FILES[1]), 'utf8').replace(/\r\n/g, '\n')
  };
}

function count(text, sub) {
  let n = 0;
  let at = 0;
  while ((at = text.indexOf(sub, at)) >= 0) { n++; at += sub.length; }
  return n;
}

function judge(src, strings) {
  const problems = [];
  const bad = (code, msg) => problems.push(`[${code}] ${msg}`);
  const need = (code, cond, msg) => { if (!cond) bad(code, msg); };
  const focus = 'focusBox(desktopFocusBox())';
  let base = new Map();
  let en = new Map();
  try {
    base = parseStrings(strings.baseText);
    en = parseStrings(strings.enText);
  } catch (error) {
    bad('P', 'string.json 无法解析：' + error.message);
  }

  // ---- A. SettingRow ----
  need('A', count(src.settingRow, focus) >= 8, 'SettingRow 焦点环不足 8 处');
  need('A', count(src.settingRow, 'Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })') >= 4,
    'SettingRow 重置/CHOICE/STRUCT/TEXT 未全部改为 Button');
  need('A', /\.accessibilitySelected\(this\.linkPickerOpen\)/.test(src.settingRow), 'SettingRow 链接打开方式缺展开态');
  const rowChoiceStart = src.settingRow.indexOf('// WebUI 的设置表单把值画成 34 高');
  const rowChoiceEnd = src.settingRow.indexOf('} else if (this.item.kind === SettingKind.STRUCT)', rowChoiceStart);
  const rowChoice = rowChoiceStart < 0 || rowChoiceEnd < 0 ? '' : src.settingRow.slice(rowChoiceStart, rowChoiceEnd);
  need('A', /\.accessibilityText\(this\.labelOf\(this\.item\)\)\n\s*\.accessibilityDescription\(this\.valueLabelOf\(this\.item\)\)/.test(rowChoice),
    'SettingRow 选择器缺可读名（字段名先于当前值，R13 a11y #14）');
  need('A', /import \{ desktopFocusBox \} from '\.\.\/desktop\/DesktopFocus';/.test(src.settingRow), 'SettingRow 缺 desktopFocusBox 导入');

  // ---- B. TimelineSettings ----
  need('B', count(src.timeline, focus) >= 12, 'TimelineSettings 焦点环不足 12 处');
  need('B', /desktopTimelineSelectLevel-[\s\S]{0,120}?accessibilitySelected\(this\.level === row\.id\)/.test(src.timeline),
    'TimelineSettings 级别选中态回退');
  need('B', count(src.timeline, 'announceForAccessibilityNotInterrupt') >= 1, 'TimelineSettings 既有播报回退');

  // ---- C. Voice 3 files ----
  need('C', count(src.voice, focus) >= 2, 'VoiceSettings 焦点环不足 2 处');
  need('C', count(src.voicePrep, focus) >= 4, 'VoiceSettingsPreparation 焦点环不足 4 处');
  need('C', count(src.voiceMic, focus) >= 2, 'VoiceSettingsMicrophone 焦点环不足 2 处');

  // ---- D. CotTranslation ----
  // R13 V-16 删除了「放弃」按钮（WebUI SettingsForm 无 discard）⇒ 焦点环由 5 降为 4（重试/重置/提供方/保存）。
  need('D', count(src.cot, focus) >= 4, 'CotTranslation 焦点环不足 4 处');
  need('D', /@State @Watch\('feedbackChanged'\) private saveFailed: boolean = false;/.test(src.cot), 'CotTranslation 保存失败未挂播报');
  need('D', /private feedbackChanged\(\): void[\s\S]{0,900}?desktop_cot_translation_invalid_language/.test(src.cot),
    'CotTranslation 无效语言未播报');
  need('D', /\.accessibilityDescription\(desktopCotTranslationLanguage\(this\.text\('targetLanguage'\)\)[\s\S]{0,120}?desktop_cot_translation_invalid_language/.test(src.cot),
    'CotTranslation 语言错误未关联输入');
  need('D', /private announce\(message: ResourceStr\): void[\s\S]{0,700}?sendAccessibilityEvent/.test(src.cot), 'CotTranslation 播报送达缺失');
  need('D', /\.accessibilityDescription\(this\.providerCaption\(\)\)/.test(src.cot), 'CotTranslation 提供方缺当前值描述');

  // ---- E. DeepSeek Provider ----
  need('E', count(src.provider, focus) >= 8, 'DeepSeekProvider 焦点环不足 8 处');
  need('E', /\.accessibilityText\(\$r\('app\.string\.desktop_deepseek_endpoint'\)\)\s*\n\s*\.accessibilityDescription\(this\.endpointDescription\(\)\)/.test(src.provider),
    'DeepSeekProvider 端点缺读屏名或错误关联');
  need('E', /private endpointDescription\(\): Resource[\s\S]{0,500}?desktop_deepseek_endpoint_invalid/.test(src.provider),
    'DeepSeekProvider 端点错误描述缺失');
  need('E', /\.accessibilitySelected\(this\.authHelp\)/.test(src.provider), 'DeepSeekProvider 帮助钮缺展开态');
  need('E', count(src.modelsEditor, focus) >= 3, 'DeepSeekModelsEditor 焦点环不足 3 处');
  need('E', count(src.secret, focus) >= 1, 'ProviderSecret 显示/隐藏钮缺焦点环');

  // ---- F. PiAiModelSettingsRow ----
  need('F', count(src.modelRow, focus) >= 2, 'PiAiModelSettingsRow 焦点环不足 2 处');
  need('F', /\.accessibilityText\(\$r\('app\.string\.desktop_a11y_model_id_position'/.test(src.modelRow), '模型 ID 缺带序号读屏名');
  need('F', /\.accessibilityText\(\$r\('app\.string\.desktop_a11y_model_name_position'/.test(src.modelRow), '模型名称缺带序号读屏名');
  need('F', /\.accessibilityDescription\(!this\.deepSeekMode && this\.invalidCapacity\(field\)/.test(src.modelRow),
    '模型容量错误未关联输入');

  // ---- G. Transcript 组件 ----
  need('G', count(src.compaction, focus) >= 1, 'CompactionRow 缺焦点环');
  need('G', /@State @Watch\('failureChanged'\) private failure/.test(src.compaction), 'CompactionRow 失败摘要未挂播报');
  need('G', /private failureChanged\(\): void[\s\S]{0,800}?sendAccessibilityEvent/.test(src.compaction), 'CompactionRow 失败播报送达缺失');
  need('G', count(src.disclosure, focus) >= 1, 'TranscriptDisclosureRow 缺焦点环');
  need('G', count(src.reasoningHeader, focus) >= 1, 'ReasoningHeader 缺焦点环');
  need('G', count(src.turnTrigger, focus) >= 1, 'TurnTriggerRow 缺焦点环');
  need('G', count(src.skill, focus) >= 2, 'SkillToolRow 焦点环不足 2 处');
  need('G', /desktop_state_warn_label/.test(src.skill) && !/sys\.color\.warning/.test(src.skill), 'SkillToolRow stopped 未用 warn-label');
  need('G', count(src.contextMessage, focus) >= 2, 'ContextMessageRow 焦点环不足 2 处');
  need('G', count(src.notices, focus) >= 1, 'TranscriptNotices 缺焦点环');
  need('G', /desktop_state_error_primary/.test(src.notices) && !/sys\.color\.alert/.test(src.notices), 'TranscriptNotices 失败标题未用 error-primary');
  need('G', count(src.reasoningBody, focus) >= 2, 'ReasoningBody 焦点环不足 2 处');

  // ---- H. 小部件焦点环批次 ----
  need('H', count(src.noticeCard, focus) >= 2, 'AccountNoticeCard 焦点环不足 2 处');
  need('H', /import \{ outlineFocusBox \} from '\.\/DesktopFocus';/.test(src.recommendation) && /\.focusBox\(outlineFocusBox\(\)\)\.focusOnTouch\(false\)/.test(src.recommendation), 'RecommendationPreference 缺焦点环');
  need('H', count(src.questionHistory, focus) >= 1, 'QuestionHistoryView 缺焦点环');
  need('H', /import \{ desktopFocusBox \} from '\.\/DesktopFocus';/.test(src.reorderHandle), 'PiAiReorderHandle 缺 desktopFocusBox 导入');
  need('H', count(src.reorderHandle, focus) >= 1, 'PiAiReorderHandle 缺焦点环');
  need('H', count(src.transcriptPrefs, focus) >= 1, 'TranscriptPreferences 缺焦点环');
  need('H', /\.accessibilitySelected\(this\.pickerOpen\)/.test(src.transcriptPrefs), 'TranscriptPreferences 缺展开态');

  // ---- I. Onboarding ----
  need('I', count(src.onboarding, focus) >= 5, 'Onboarding 焦点环不足 5 处');
  need('I', /desktop_action_fill/.test(src.onboarding) && !/sys\.color\.brand/.test(src.onboarding), 'Onboarding 主按钮未用桌面主按钮令牌');
  need('I', /desktop_surface_label_primary_foreground/.test(src.onboarding), 'Onboarding 主按钮缺前景色令牌');
  need('I', /@Prop @Watch\('errorChanged'\) error: boolean = false;/.test(src.onboarding), 'Onboarding 保存失败未挂播报');
  need('I', /private errorChanged\(\): void[\s\S]{0,500}?sendAccessibilityEvent/.test(src.onboarding), 'Onboarding 失败播报送达缺失');
  need('I', /@Prop @Watch\('announceView'\) view: DesktopOnboardingView/.test(src.onboardingLayer), 'OnboardingLayer 加载/失败未挂播报');
  need('I', /private announceView\(\): void[\s\S]{0,700}?desktop_account_onboarding_loading/.test(src.onboardingLayer), 'OnboardingLayer 加载态播报缺失');

  // ---- J. AccountPane ----
  need('J', count(src.account, focus) >= 8, 'AccountPane 既有焦点环回退');
  need('J', /desktop_action_fill/.test(src.account) && !/sys\.color\.brand/.test(src.account), 'AccountPane 主按钮/等待钮未用桌面主按钮令牌');
  need('J', /DesktopLoadingOutline\(\{ tint: \$r\('app\.color\.desktop_surface_label_primary_foreground'\) \}\)/.test(src.account), 'AccountPane 等待钮 spinner 颜色未改');
  need('J', /@State @Watch\('feedbackChanged'\) private failure: string = '';/.test(src.account), 'AccountPane failure 未挂播报');
  need('J', /private feedbackChanged\(\): void[\s\S]{0,1200}?desktop_account_sign_out_failed/.test(src.account), 'AccountPane 退出失败未播报');
  need('J', /private announce\(message: ResourceStr\): void[\s\S]{0,700}?sendAccessibilityEvent/.test(src.account), 'AccountPane 播报送达缺失');

  // ---- K. CuaPermissionSettings ----
  need('K', !/ButtonStyleMode\.EMPHASIZED/.test(src.cua), 'CuaPermissionSettings 仍用 EMPHASIZED');
  need('K', /desktop_action_fill/.test(src.cua) && /desktop_surface_label_primary_foreground/.test(src.cua), 'CuaPermissionSettings 缺桌面主按钮令牌');
  need('K', /private statusDescription\(defaultPreset: boolean\): Resource/.test(src.cua), 'CuaPermissionSettings 缺按钮状态描述');
  need('K', /private announceFeedback\(\): void[\s\S]{0,900}?desktop_cua_perm_provider_lookup_failed/.test(src.cua), 'CuaPermissionSettings 错误未播报');
  need('K', /private announce\(message: ResourceStr\): void[\s\S]{0,700}?sendAccessibilityEvent/.test(src.cua), 'CuaPermissionSettings 播报送达缺失');

  // ---- L. CloudSyncSettings ----
  need('L', /@State @Watch\('noticeChanged'\) private notice: ResourceStr = '';/.test(src.cloud), 'CloudSyncSettings notice 未挂播报');
  need('L', /private noticeChanged\(\): void[\s\S]{0,800}?sendAccessibilityEvent/.test(src.cloud), 'CloudSyncSettings 通知播报送达缺失');
  need('L', /\.accessibilityDescription\(this\.view\?\.enabled \? \$r\('app\.string\.desktop_cloud_enable_hint'\)/.test(src.cloud), 'CloudSyncSettings 开关缺状态描述');

  // ---- M. ConnectorAccountView ----
  need('M', count(src.connector, focus) >= 4, 'ConnectorAccountView 焦点环不足 4 处');
  need('M', /@Prop @Watch\('accountChanged'\) account\?: DesktopConnectorAccount/.test(src.connector), 'ConnectorAccountView 失败未挂播报');
  need('M', /private accountChanged\(\): void[\s\S]{0,700}?sendAccessibilityEvent/.test(src.connector), 'ConnectorAccountView 失败播报送达缺失');
  need('M', /\.accessibilityDescription\(this\.account\?\.failure \?\? ''\)/.test(src.connector), 'ConnectorAccountView 失败未关联动作按钮');

  // ---- N. ActionCardPane / InteractionPane / PdfPreview / WorkspacePicker ----
  need('N', /@State @Watch\('problemChanged'\) private problem: ResourceStr = '';/.test(src.action), 'ActionCardPane problem 未挂播报');
  need('N', /private problemChanged\(\): void[\s\S]{0,700}?this\.announce\(this\.problem\)/.test(src.action), 'ActionCardPane problem 未播报');
  need('N', /private announcePhase\(\): void/.test(src.action), 'ActionCardPane phase 未播报');
  need('N', /desktopActionCardCustomLocation[\s\S]{0,200}?\.accessibilityText\(\$r\('app\.string\.desktop_action_where'\)\)/.test(src.action),
    'ActionCardPane 自定义位置输入缺读屏名');
  need('N', !/ohos_id_color_activated/.test(src.interaction), 'InteractionPane 仍用内部系统激活色');
  need('N', /Circle\(\)\.width\(6\)\.height\(6\)\.fill\(this\.questionLocked\(\) \? \$r\('sys\.color\.font_tertiary'\)/.test(src.interaction),
    'InteractionPane 锁定态圆点未改 font_tertiary');
  need('N', /desktopQuestionCustom'\)\.id\(this\.customFocusId\(\)\)\.enabled\(!this\.questionLocked\(\)\)[\s\S]{0,260}?accessibilityText\(\$r\('app\.string\.desktop_question_input'\)\)/.test(src.interaction),
    'InteractionPane 自定义回答缺读屏名');
  need('N', /@State @Watch\('passwordChanged'\) private wrongPassword: boolean = false;/.test(src.pdf), 'PdfPreview 密码错误未挂播报');
  need('N', /desktopPdfPassword'\)[\s\S]{0,300}?accessibilityText\(\$r\('app\.string\.desktop_pdf_password_placeholder'\)\)/.test(src.pdf),
    'PdfPreview 密码输入缺读屏名');
  need('N', /\.accessibilityDescription\(this\.wrongPassword \? \$r\('app\.string\.desktop_pdf_password_incorrect'\)/.test(src.pdf),
    'PdfPreview 密码错误未关联输入');
  need('N', /desktopWorkspacePickerSearch'\)[\s\S]{0,260}?\.accessibilityText\(this\.labels\(\)\.search\)/.test(src.picker),
    'WorkspacePicker 搜索框缺读屏名');

  // ---- O. ConversationPane（D10-01/03/09 + AR-07）----
  need('O', /Image\(\$r\('app\.media\.sidebar_toggle'\)\)\.width\(15\)\.height\(15\)\.rotate\(\{ angle: 180 \}\)\s*\n\s*\.colorFilter\(\$r\('app\.color\.desktop_surface_label_secondary'\)\)/.test(src.conversation),
    'D10-01 sidebar_toggle 缺 colorFilter');
  need('O', /composerButtonMaterial\(\$r\('app\.color\.desktop_state_business_primary'\)\)/.test(src.conversation),
    'D10-03 沉浸发送材质未改 business_primary');
  const stopKey = ".key('desktopComposerStop')";
  const stopAt = src.conversation.indexOf(stopKey);
  const stopTail = stopAt < 0 ? -1 : src.conversation.indexOf('if (this.composerShowsPrimary())', stopAt + stopKey.length);
  const stopRegion = stopAt < 0 || stopTail < 0 ? '' : src.conversation.slice(stopAt, stopTail);
  need('O', /\.backgroundColor\(inTabBar && this\.composerSendMaterial !== undefined && !this\.stopping \? Color\.Transparent :\s*\(this\.stopHovered\(\) \? \$r\('app\.color\.desktop_composer_submit_hover'\) :\s*\$r\('app\.color\.desktop_state_business_primary'\)\)\)/.test(stopRegion),
    'D10-03 停止钮静止背景缺 business_primary 或 hover 背景退化');
  need('O', /desktop_composer_submit_hover'\) : \$r\('app\.color\.desktop_state_business_primary'\)/.test(src.conversation),
    'D10-03 发送钮未改 business_primary');
  need('O', /LoadingProgress\(\)\.width\(16\)\.height\(16\)\.color\(\$r\('sys\.color\.font_tertiary'\)\)/.test(src.conversation),
    'D10-09 启动行 spinner 未改 font_tertiary');
  need('O', /desktopSessionPanelSectionGrip-' \+ id\)[\s\S]{0,200}?focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/.test(src.conversation),
    'AR-07 拖拽把手缺焦点环');
  need('O', /\.key\('desktopOpenOriginalSessionPanel'\)[\s\S]{0,160}?\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/.test(src.conversation),
    'AR-07 打开原版会话面板缺焦点环');
  need('O', /\.key\('desktopTeamCommand-' \+ row\.id\)[\s\S]{0,160}?\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/.test(src.conversation),
    'AR-07 TeamCommand 缺焦点环');
  need('O', /\.accessibilityText\(\$r\('app\.string\.desktop_plan_open_named', plan\.title\)\)\s*\n\s*\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/.test(src.conversation),
    'AR-07 PlanCard 缺读屏名或焦点环');
  need('O', /desktopOpenOriginalAssistantRender-' \+ \(item\.replyTail\?\.messageId \?\? ''\)\)[\s\S]{0,700}?\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/.test(src.conversation),
    'AR-07 原版渲染钮缺焦点环');
  need('O', /desktopReplyOriginalCard-' \+ card\.id\)[\s\S]{0,700}?\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/.test(src.conversation),
    'AR-07 原版卡片钮缺焦点环');

  // ---- P. 文案资源 ----
  for (const key of ['desktop_a11y_model_id_position', 'desktop_a11y_model_name_position', 'desktop_plan_open_named']) {
    need('P', base.has(key), `base 缺少文案 ${key}`);
    need('P', en.has(key), `en_US 缺少文案 ${key}`);
    need('P', !/[\u4e00-\u9fff]/.test(en.get(key) || ''), `en_US 文案含中文：${key}`);
    need('P', /%1\$s/.test(base.get(key) || ''), `base 文案缺占位符：${key}`);
  }

  // ---- Q. 卫生 ----
  for (const [key, text] of Object.entries(src)) {
    if (text.includes('focusBox(desktopFocusBox())')) {
      need('Q', /import \{[^}]*desktopFocusBox[^}]*\} from '[^']*DesktopFocus';/.test(text), `${key} 使用 desktopFocusBox 但未导入`);
    }
    need('Q', !/\.accessibilityExpanded\(/.test(text), `${key} 引入了不存在的 accessibilityExpanded`);
  }
  return problems;
}

function runMain() {
  const sources = load();
  const strings = loadStrings();
  const problems = judge(sources, strings);
  if (problems.length > 0) {
    console.log(`❌ check-a11y-followup-3 判红 ${problems.length} 条：`);
    for (const p of problems) console.log('  ✗ ' + p);
    return 1;
  }
  console.log('✓ check-a11y-followup-3 通过：设置行/时间线/语音/翻译/提供方/模型/转录/引导/账户/权限/云同步/连接器/动作卡/会话面板锚点齐全');
  return 0;
}

function runSelfTest() {
  const sources = load();
  const strings = loadStrings();
  const baseline = judge(sources, strings);
  if (baseline.length > 0) {
    console.log(`✗ 自检前置失败：基线本应通过，实际 ${baseline.length} 条`);
    for (const p of baseline.slice(0, 10)) console.log('  ✗ ' + p);
    return 1;
  }
  const mutations = [
    ['SettingRow 重置钮退回 Text', (s) => ({ ...s, settingRow: s.settingRow.replace(/Button\(\{ type: ButtonType\.Normal, buttonStyle: ButtonStyleMode\.TEXTUAL \}\) \{\n\s*Text\(\$r\('app\.string\.action_reset'\)\)/, "Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {\n          Text($r('app.string.action_reset'))") }), /\[A\]/],
    ['SettingRow 链接选择丢展开态', (s) => ({ ...s, settingRow: s.settingRow.split('.accessibilitySelected(this.linkPickerOpen)').join('') }), /\[A\]/],
    ['SettingRow 选择器读屏顺序退回值先于名', (s) => ({ ...s, settingRow: s.settingRow.replace("          .accessibilityText(this.labelOf(this.item))\n          .accessibilityDescription(this.valueLabelOf(this.item))\n          .focusBox(desktopFocusBox()).focusOnTouch(false)\n        }\n      } else if (this.item.kind === SettingKind.STRUCT)", "          .accessibilityText(this.valueLabelOf(this.item))\n          .accessibilityDescription(this.labelOf(this.item))\n          .focusBox(desktopFocusBox()).focusOnTouch(false)\n        }\n      } else if (this.item.kind === SettingKind.STRUCT)") }), /\[A\]/],
    ['时间线焦点环减少', (s) => ({ ...s, timeline: s.timeline.split('focusBox(desktopFocusBox())').join('focusBox()') }), /\[B\]/],
    ['语音准备焦点环缺失', (s) => ({ ...s, voicePrep: s.voicePrep.replaceAll('focusBox(desktopFocusBox())', 'focusBox()') }), /\[C\]/],
    ['翻译焦点环回退', (s) => ({ ...s, cot: s.cot.split('.focusBox(desktopFocusBox()).focusOnTouch(false)').join('') }), /\[D\]/],
    ['翻译保存失败未播报', (s) => ({ ...s, cot: s.cot.replace("@State @Watch('feedbackChanged') private saveFailed: boolean = false;", '@State private saveFailed: boolean = false;') }), /\[D\]/],
    ['翻译语言错误未关联', (s) => ({ ...s, cot: s.cot.replace(/\n\s*\.accessibilityDescription\(desktopCotTranslationLanguage[\s\S]{0,240}?invalid_language'\)\.id\) \?\? ''\)/, '') }), /\[D\]/],
    ['提供方端点缺读屏名', (s) => ({ ...s, provider: s.provider.replace("              .accessibilityText($r('app.string.desktop_deepseek_endpoint'))\n", '') }), /\[E\]/],
    ['模型 ID 缺带序号名', (s) => ({ ...s, modelRow: s.modelRow.replace(/\.accessibilityText\(\$r\('app\.string\.desktop_a11y_model_id_position'[^\n]*\n/, '') }), /\[F\]/],
    ['Compaction 失败不播报', (s) => ({ ...s, compaction: s.compaction.replace("@State @Watch('failureChanged') private failure", '@State private failure') }), /\[G\]/],
    ['Skill stopped 退回系统 warning', (s) => ({ ...s, skill: s.skill.replace("$r('app.color.desktop_state_warn_label')", "$r('sys.color.warning')") }), /\[G\]/],
    ['Notices 失败标题退回 alert', (s) => ({ ...s, notices: s.notices.replace("$r('app.color.desktop_state_error_primary')", "$r('sys.color.alert')") }), /\[G\]/],
    ['Onboarding 主按钮退回品牌蓝', (s) => ({ ...s, onboarding: s.onboarding.replace("$r('app.color.desktop_action_fill')", "$r('sys.color.brand')") }), /\[I\]/],
    ['OnboardingLayer 加载不播报', (s) => ({ ...s, onboardingLayer: s.onboardingLayer.replace("@Prop @Watch('announceView') view", '@Prop view') }), /\[I\]/],
    ['账户等待钮 spinner 白色', (s) => ({ ...s, account: s.account.replace("DesktopLoadingOutline({ tint: $r('app.color.desktop_surface_label_primary_foreground') })", 'DesktopLoadingOutline()') }), /\[J\]/],
    ['CUA 退回 EMPHASIZED', (s) => ({ ...s, cua: s.cua.replace('Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {', 'Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.EMPHASIZED }) {') }), /\[K\]/],
    ['云同步通知不播报', (s) => ({ ...s, cloud: s.cloud.replace("@State @Watch('noticeChanged') private notice", '@State private notice') }), /\[L\]/],
    ['连接器失败未关联', (s) => ({ ...s, connector: s.connector.replace("      .accessibilityDescription(this.account?.failure ?? '')\n", '') }), /\[M\]/],
    ['动作卡 problem 不播报', (s) => ({ ...s, action: s.action.replace("@State @Watch('problemChanged') private problem", '@State private problem') }), /\[N\]/],
    ['计划审阅锁点用内部色', (s) => ({ ...s, interaction: s.interaction.replace("$r('sys.color.font_tertiary')", "$r('sys.color.ohos_id_color_activated')") }), /\[N\]/],
    ['PDF 密码缺读屏名', (s) => ({ ...s, pdf: s.pdf.replace("          .accessibilityText($r('app.string.desktop_pdf_password_placeholder'))\n", '') }), /\[N\]/],
    ['工作区搜索缺读屏名', (s) => ({ ...s, picker: s.picker.replace("          .accessibilityText(this.labels().search)\n", '') }), /\[N\]/],
    ['D10-01 侧栏图标丢 fillColor', (s) => ({ ...s, conversation: s.conversation.replace(/(Image\(\$r\('app\.media\.sidebar_toggle'\)\)\.width\(15\)\.height\(15\)\.rotate\(\{ angle: 180 \}\)\s*\n)\s*\.colorFilter\(\$r\('app\.color\.desktop_surface_label_secondary'\)\)\n/, '$1') }), /\[O\]/],
    ['D10-03 停止钮缺 business_primary', (s) => ({ ...s, conversation: s.conversation.replace("                  .backgroundColor(inTabBar && this.composerSendMaterial !== undefined && !this.stopping ? Color.Transparent :\n                    (this.stopHovered() ? $r('app.color.desktop_composer_submit_hover') :\n                      $r('app.color.desktop_state_business_primary')))", "                  .backgroundColor(inTabBar && this.composerSendMaterial !== undefined && !this.stopping ? Color.Transparent :\n                    (this.stopHovered() ? $r('app.color.desktop_composer_submit_hover') :\n                      $r('sys.color.brand')))") }), /\[O\]/],
    ['D10-03 停止钮 hover 退回 brand', (s) => ({ ...s, conversation: s.conversation.replace("                    (this.stopHovered() ? $r('app.color.desktop_composer_submit_hover') :\n                      $r('app.color.desktop_state_business_primary')))", "                    (this.stopHovered() ? $r('sys.color.brand') :\n                      $r('app.color.desktop_state_business_primary')))") }), /\[O\]/],
    ['D10-09 spinner 退回 brand', (s) => ({ ...s, conversation: s.conversation.replace("LoadingProgress().width(16).height(16).color($r('sys.color.font_tertiary'))", "LoadingProgress().width(16).height(16).color($r('sys.color.brand'))") }), /\[O\]/],
    ['AR-07 PlanCard 缺读屏名', (s) => ({ ...s, conversation: s.conversation.replace("    .accessibilityText($r('app.string.desktop_plan_open_named', plan.title))\n", '') }), /\[O\]/],
    ['英文文案含中文', (s, t) => ({ sources: s, strings: { ...t, enText: t.enText.replace('"value": "Open plan %1$s"', '"value": "打开计划 %1$s"') } }), /\[P\]/],
    ['文案缺占位符', (s, t) => ({ sources: s, strings: { ...t, baseText: t.baseText.replace('"value": "模型 ID %1$s"', '"value": "模型 ID"') } }), /\[P\]/],
    ['卫生：缺少 desktopFocusBox 导入', (s) => ({ ...s, noticeCard: s.noticeCard.replace("import { desktopFocusBox } from './DesktopFocus';\n", '') }), /\[Q\]/]
  ];
  let failed = 0;
  for (const [name, mutate, expected] of mutations) {
    let mutatedSources;
    let mutatedStrings = strings;
    try {
      const out = mutate({ ...sources }, { ...strings });
      if (out && out.sources) { mutatedSources = out.sources; mutatedStrings = out.strings; }
      else { mutatedSources = out; }
    } catch (error) {
      console.log(`  FAIL 自检异常 ${name}: ${error.message}`);
      failed++;
      continue;
    }
    const same = Object.keys(sources).every((key) => mutatedSources[key] === sources[key]) &&
      mutatedStrings.baseText === strings.baseText && mutatedStrings.enText === strings.enText;
    if (same) {
      console.log(`  FAIL 自检变异未命中：${name}`);
      failed++;
      continue;
    }
    const problems = judge(mutatedSources, mutatedStrings);
    if (problems.length === 0 || !problems.some((problem) => expected.test(problem))) {
      console.log(`  FAIL 自检未判红：${name}`);
      failed++;
    } else {
      console.log(`  PASS 自检判红：${name}`);
    }
  }
  if (failed > 0) {
    console.log(`✗ 自检失败：${failed} / ${mutations.length}`);
    return 1;
  }
  console.log(`✓ 自检通过：${mutations.length} / ${mutations.length} 项变异均判红`);
  return 0;
}

process.exit(process.argv.includes('--self-test') ? runSelfTest() : runMain());
