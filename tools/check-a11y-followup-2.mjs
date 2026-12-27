#!/usr/bin/env node
/**
 * 第 8 轮非插件无障碍 follow-up 落地门禁（任务 7）。
 *
 * 覆盖（对应 dist/acceptance/20261218-r8-a11y-audit/report.md 第 1–10 条与"其余"）：
 *  A. 审批卡：4 个按钮焦点环；
 *  B. 语音输入：3 处焦点环、状态单次播报、录音中 Escape 取消 + 键盘启动的焦点交接；
 *  C. Core：动作/版本切换伪按钮改可键盘 + BUTTON 角色 + 禁用原因描述、恢复默认焦点环、插件开关命名、提示播报；
 *  D. 自建提供方：3 个字段读屏名、字段错误/提示立即播报与端点关联、9 个按钮焦点环、既有锚点不回退；
 *  E–J. 弹层批次：Feedback / Rename / WorkspaceFolder / WorkspaceRemoval / SessionLog / MarketInstallConfirm 焦点环与播报；
 *  K. 改动面板：diff 加载/缺失/失败播报、重试钮焦点环；
 *  L. 用量触发钮：ContextMeter / ChatUsage 焦点环；
 *  M. 文件代码预览：复制钮焦点环、失败播报与三态读屏名；
 *  N. 计划预览：失败/失效/不可用播报、重试钮焦点环；
 *  O. 时间线：讨论输入框读屏名、保存提示播报（失败立即、成功/未确认不打断）；
 *  P. 语言偏好：选择器/重置钮焦点环、展开态、菜单项选中态；
 *  Q. 模型选择：搜索框读屏名、空态/目录问题/团队失败播报；
 *  R. 自动化任务：9 个输入读屏名、目录错误/搜索失败/空态播报；
 *  S. 文案资源：base/en_US 同名、英文无中文、引用的键都存在；
 *  T. 卫生：未引入不存在的 accessibilityExpanded，焦点相关文件都引入 desktopFocusBox。
 *
 * 用法：node tools/check-a11y-followup-2.mjs [--self-test]
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const D = 'entry/src/main/ets/desktop/';
const V = 'entry/src/main/ets/view/';
const FILES = {
  approval: D + 'DesktopApprovalCard.ets',
  voice: D + 'DesktopVoiceInput.ets',
  core: V + 'CorePane.ets',
  settingsCore: V + 'SettingsCore.ets',
  controls: 'platform/src/main/ets/ui/ImmersiveControls.ets',
  piai: V + 'PiAiProviderSheet.ets',
  feedback: D + 'DesktopFeedbackDialog.ets',
  rename: D + 'DesktopRenameDialog.ets',
  folder: D + 'DesktopWorkspaceFolderDialog.ets',
  removal: D + 'DesktopWorkspaceRemovalDialog.ets',
  log: D + 'DesktopSessionLogDialog.ets',
  market: D + 'DesktopMarketInstallConfirm.ets',
  changes: D + 'DesktopChangesPane.ets',
  meter: D + 'DesktopContextMeter.ets',
  usage: D + 'DesktopChatUsage.ets',
  code: D + 'DesktopFileCodePreview.ets',
  plan: D + 'DesktopPlanPreviewPane.ets',
  timeline: D + 'DesktopTimelinePane.ets',
  lang: D + 'DesktopLanguagePreference.ets',
  models: D + 'DesktopModelPicker.ets',
  schedule: D + 'DesktopSchedulePane.ets'
};

function load() {
  const out = {};
  // 统一换行，门禁正则按 LF 匹配（部分文件为 CRLF）。
  for (const [key, rel] of Object.entries(FILES)) out[key] = readFileSync(join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
  return out;
}

function stringSet(dir) {
  const map = new Map();
  for (const file of readdirSync(join(ROOT, dir))) {
    if (!file.endsWith('.json')) continue;
    let data;
    try { data = JSON.parse(readFileSync(join(ROOT, dir, file), 'utf8')); } catch (_) { continue; }
    for (const entry of (data.string || [])) if (entry && typeof entry.name === 'string') map.set(entry.name, entry.value || '');
  }
  return map;
}

function loadStrings() {
  return {
    base: stringSet('entry/src/main/resources/base/element'),
    en: stringSet('entry/src/main/resources/en_US/element')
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

  // ---- A. 审批卡 ----
  need('A', count(src.approval, 'focusBox(desktopFocusBox())') >= 4, '审批卡 4 个按钮缺焦点环');
  need('A', /\.enabled\(this\.canAnswer\(\)\)\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/.test(src.approval),
    '审批卡三钮焦点环或禁用态顺序回退');
  need('A', /\.key\('desktopCuaApprovalRisk'\)[\s\S]{0,120}?\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/.test(src.approval),
    '风险触发钮缺焦点环');

  // ---- B. 语音输入 ----
  need('B', count(src.voice, 'focusBox(desktopFocusBox())') >= 3, '语音输入焦点环少于 3 处');
  need('B', /@State @Watch\('statusChanged'\) private status: ResourceStr/.test(src.voice), '语音状态未挂 @Watch');
  need('B', /private statusChanged\(\): void[\s\S]{0,500}?this\.announce\(message\);/.test(src.voice),
    '语音状态未单次播报（role=status 等价）');
  need('B', /private announce\(message: ResourceStr\): void[\s\S]{0,700}?announceForAccessibilityNotInterrupt[\s\S]{0,700}?sendAccessibilityEvent/
    .test(src.voice), '语音状态播报送达缺失');
  need('B', /if \(key === this\.announcedStatus\) \{ return; \}/.test(src.voice), '语音状态播报未去重');
  need('B', /private voiceKey\(event: KeyEvent\): boolean[\s\S]{0,400}?KEYCODE_ESCAPE[\s\S]{0,400}?this\.cancel\(\)/.test(src.voice),
    '录音中缺少 Escape 取消');
  need('B', /event\.stopPropagation\(\);\s*\n\s*this\.cancel\(\);/.test(src.voice), 'Escape 取消未拦截冒泡');
  need('B', count(src.voice, '.onKeyEvent((event: KeyEvent): boolean => this.voiceKey(event))') >= 3,
    '语音控件未全部挂键盘处理');
  need('B', /focusLater\('desktopVoice' \+ 'Start', 'idle'\)/.test(src.voice), '键盘启动后结束未归还焦点');
  need('B', /this\.focusLater\('desktopVoiceFinish', 'recording'\)/.test(src.voice), '键盘录制时未把焦点交给停止钮');
  need('B', /@Watch\('phaseChanged'\) private phase/.test(src.voice), '语音原 phaseChanged 契约回退');
  need('B', /this\.onActivityChanged\(this\.sessionId, this\.phase !== 'idle'\)/.test(src.voice), '语音活动通知回退');

  // ---- C. Core ----
  need('C', count(src.core, 'accessibilityRole(AccessibilityRoleType.BUTTON)') >= 3, 'Core 动作/版本切换/恢复默认缺 BUTTON 角色');
  need('C', count(src.core, '.focusable(true).tabIndex(0).focusBox(desktopFocusBox()).focusOnTouch(false)') >= 2,
    'Core 伪按钮缺可聚焦/焦点环');
  need('C', /private activateKey\(event: KeyEvent\): boolean/.test(src.core), 'Core 伪按钮缺键盘激活判定');
  need('C', count(src.core, 'if (!this.activateKey(event)) { return false; }') >= 2, 'Core 伪按钮未接键盘激活');
  need('C', /private reasonText\(a: CoreActionSpec\): string/.test(src.core), 'Core 禁用原因描述缺失');
  need('C', /\.accessibilityDescription\(this\.reasonText\(a\)\)/.test(src.core), 'Core 禁用原因未关联到动作');
  need('C', /ImmersiveSwitch\(\{\s*isOn: !p\.disabled,\s*accessibilityLabel: this\.getUIContext\(\)\.getHostContext\(\)\?\.resourceManager\.getStringSync\(\$r\('app\.string\.core_plugin_toggle_name'\)\.id, p\.id\.length > 0 \? p\.id : p\.name\) \?\? '',\s*focusBoxStyle: desktopFocusBox\(\),\s*onChange: \(isOn: boolean\): void => \{\s*this\.onTogglePlugin\(p\.id, !isOn\);\s*\}\s*\}\)/
    .test(src.core), 'Core 插件开关未用共享 ImmersiveSwitch 传输参本地化名/焦点/回调');
  need('C', /@Prop @Watch\('pluginNoticeChanged'\) pluginNotice: string/.test(src.core), 'Core 插件提示未挂播报');
  need('C', /private pluginNoticeChanged\(\): void[\s\S]{0,500}?this\.announce\(this\.pluginNotice\);/.test(src.core),
    'Core 插件提示未播报');
  need('C', /private announce\(message: ResourceStr\): void[\s\S]{0,700}?sendAccessibilityEvent/.test(src.core), 'Core 播报送达缺失');
  need('C', /\.accessibilityRole\(AccessibilityRoleType\.BUTTON\)\s*\n\s*\.accessibilityText\(\$r\('app\.string\.core_reset_plugins'\)\)\s*\n\s*\.focusable\(true\)\.tabIndex\(0\)\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/
    .test(src.core), 'Core 恢复默认按钮缺 BUTTON 角色 / 本地化名 / 可聚焦焦点环');
  need('C', count(src.core, '.focusBox(desktopFocusBox())') >= 3 && /focusBoxStyle: desktopFocusBox\(\)/.test(src.core),
    'Core 假按钮或插件开关焦点环接线缺失');
  // 共享沉浸光感开关（带可访问名分支）：渲染节点的可访问名 / 开合态 / 禁用 / 焦点 / 键盘单次激活。
  const controls = src.controls;
  const enhStart = controls.indexOf('if (this.accessibleFocus()) {');
  const enhEnd = controls.indexOf('} else {', enhStart);
  const enhanced = enhStart >= 0 && enhEnd > enhStart ? controls.slice(enhStart, enhEnd) : '';
  const legacy = enhEnd >= 0 ? controls.slice(enhEnd, controls.indexOf('/** 沉浸光感勾选框', enhEnd)) : '';
  need('C', /\.systemMaterial\(toggleMaterial\(this\.checked, this\.isDark\(\)\)\)/.test(enhanced),
    '共享开关材质未走 toggleMaterial（开厚/关薄）');
  need('C', /\.opacity\(this\.isEnabled \? 1 : 0\.45\)\s*\n\s*\.enabled\(this\.isEnabled\)/.test(enhanced),
    '共享开关禁用态绑定 isEnabled');
  need('C', /\.accessibilityRole\(AccessibilityRoleType\.SWITCH\)/.test(enhanced), '共享开关缺 SWITCH 角色');
  need('C', /\.accessibilityText\(this\.accessibilityLabel\)/.test(enhanced), '共享开关未把可访问名落到渲染节点');
  need('C', /\.accessibilityChecked\(this\.checked\)/.test(enhanced), '共享开关未暴露开/关状态');
  need('C', /\.focusable\(this\.isEnabled\)\s*\n\s*\.tabIndex\(this\.isEnabled \? 0 : -1\)\s*\n\s*\.focusBox\(this\.focusBoxStyle !== undefined \? this\.focusBoxStyle : defaultSwitchFocusBox\(\)\)\s*\n\s*\.focusOnTouch\(false\)/.test(enhanced),
    '共享开关键盘焦点链缺失');
  need('C', /\.onKeyEvent\(\(event: KeyEvent\): boolean => this\.handleSwitchKey\(event\)\)/.test(enhanced),
    '共享开关未接键盘激活');
  need('C', /\.onClick\(\(event: ClickEvent\): void => \{\s*\n\s*if \(event\.source === SourceType\.KEY\) \{ return; \}\s*\n\s*this\.toggle\(\);\s*\n\s*\}\)/.test(enhanced),
    '共享开关点击未屏蔽键盘源（可能重复激活）');
  need('C', /\.systemMaterial\(toggleMaterial\(this\.checked, this\.isDark\(\)\)\)/.test(legacy) && /this\.toggle\(\);/.test(legacy),
    '默认开关呼叫方共享材质/统一激活入口回退');
  const keyAt = controls.indexOf('private handleSwitchKey(event: KeyEvent): boolean {');
  const keyEnd = controls.indexOf('private accentSolid()', keyAt);
  const keyBlock = keyAt >= 0 && keyEnd > keyAt ? controls.slice(keyAt, keyEnd) : '';
  need('C', /if \(!this\.isEnabled \|\| event\.type !== KeyType\.Down\) \{ return false; \}/.test(keyBlock),
    '共享开关键盘未限制禁用/仅 Down');
  need('C', /KeyCode\.KEYCODE_SPACE[\s\S]{0,80}?KeyCode\.KEYCODE_ENTER[\s\S]{0,80}?KeyCode\.KEYCODE_NUMPAD_ENTER/.test(keyBlock),
    '共享开关键盘缺 Space/Enter 判定');
  need('C', /event\.stopPropagation\(\);\s*\n\s*this\.toggle\(\);\s*\n\s*return true;/.test(keyBlock) && count(keyBlock, 'this.toggle();') === 1,
    '共享开关键盘激活未消费或存在重复切换');
  const toggleAt = controls.indexOf('private toggle(): void {');
  const toggleEnd = controls.indexOf('private handleSwitchKey(', toggleAt);
  const toggleBlock = toggleAt >= 0 && toggleEnd > toggleAt ? controls.slice(toggleAt, toggleEnd) : '';
  need('C', /if \(!this\.isEnabled\) \{ return; \}\s*\n\s*this\.checked = !this\.checked;\s*\n\s*this\.onChange\(this\.checked\);/.test(toggleBlock),
    '共享开关统一激活入口/禁用守卫/回调缺失');
  need('C', /@Prop @Watch\('noticeChanged'\) notice: string = '';/.test(src.settingsCore), 'Core 设置提示未挂播报');
  need('C', /private noticeChanged\(\): void[\s\S]{0,500}?this\.announce\(this\.notice\);/.test(src.settingsCore), 'Core 设置提示未播报');
  need('C', /private announce\(message: ResourceStr\): void[\s\S]{0,700}?sendAccessibilityEvent/.test(src.settingsCore), 'Core 设置播报送达缺失');
  need('C', /if \(this\.notice === this\.announcedNotice\) \{\n\s*return;\n\s*\}/.test(src.settingsCore), 'Core 设置提示播报未去重');

  // ---- D. 自建提供方 ----
  need('D', count(src.piai, 'focusBox(desktopFocusBox())') >= 14, 'PiAiProviderSheet 焦点环不足 14 处');
  need('D', /\.accessibilityText\('Provider ID'\)/.test(src.piai), '自建提供方 ID 字段缺读屏名');
  need('D', /\.accessibilityText\(\$r\('app\.string\.settings_provider_display_name_optional'\)\)/.test(src.piai),
    '自建提供方显示名字段缺读屏名');
  need('D', /\.accessibilityText\(this\.isInlineEdit\(\)\s*\n?\s*\? \$r\('app\.string\.desktop_model_provider_editor_endpoint'\)/.test(src.piai),
    '自建提供方端点字段缺读屏名');
  need('D', /\.accessibilityDescription\(this\.baseURLDescription\(\)\)/.test(src.piai), '错误未关联到端点输入');
  need('D', /@Prop @Watch\('fieldErrorChanged'\) fieldError: string = '';/.test(src.piai), '字段错误未挂播报');
  need('D', /@Prop @Watch\('noticeChanged'\) notice: ResourceStr = '';/.test(src.piai), '结果提示未挂播报');
  need('D', /new accessibility\.EventInfo\('announceForAccessibility',/.test(src.piai), '错误提示未按 alert 立即播报');
  need('D', /if \(message === last\) \{ return; \}/.test(src.piai), '错误提示播报未去重');
  need('D', /\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)\s*\n\s*\.systemMaterial\(controlMaterial\(\)\)/.test(src.piai),
    '提供方协议钮既有链回退');
  need('D', /\.key\('desktopPiAiProviderAdvanced'\)[\s\S]{0,160}?\.accessibilitySelected\(this\.advanced\)\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/.test(src.piai),
    '提供方高级钮既有链回退');
  need('D', /\.key\('desktopPiAiProviderModelAdd'\)[\s\S]{0,760}?\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/.test(src.piai),
    '内联新建模型钮既有链回退');

  // ---- E. Feedback ----
  need('E', count(src.feedback, 'focusBox(desktopFocusBox())') >= 3, '反馈弹层按钮缺焦点环');
  need('E', /\.accessibilityText\(\$r\('app\.string\.a11y_close_feedback'\)\)\.onClick\(this\.onClose\)/.test(src.feedback),
    '反馈弹层关闭钮既有链回退');
  need('E', /accessibilitySelected\(this\.category === option\.id\)[\s\S]{0,200}?focusBox\(desktopFocusBox\(\)\)/.test(src.feedback),
    '反馈分类钮缺焦点环或选中态回退');

  // ---- F. Rename ----
  need('F', count(src.rename, 'focusBox(desktopFocusBox())') >= 1, '重命名弹层关闭钮缺焦点环');
  need('F', /@Prop @Watch\('syncAnnouncement'\) takenTitles/.test(src.rename), '重命名冲突名单未挂播报');
  need('F', /@Prop @Watch\('syncAnnouncement'\) problem/.test(src.rename), '重命名失败未挂播报');
  need('F', /@State @Watch\('syncAnnouncement'\) private draft/.test(src.rename), '重命名草稿未挂冲突播报');
  need('F', /private syncAnnouncement\(\): void[\s\S]{0,700}?announceForAccessibility'/.test(src.rename), '重命名冲突/失败未立即播报');
  need('F', /\.accessibilityDescription\(this\.inputDescription\(\)\)/.test(src.rename), '重命名错误未关联输入框');
  need('F', /desktopDialogEscapeClose\(event/.test(src.rename), '重命名 Escape 契约回退');

  // ---- G. WorkspaceFolder ----
  need('G', count(src.folder, 'focusBox(desktopFocusBox())') >= 1, '文件夹弹层关闭钮缺焦点环');
  need('G', /@Watch\('messageChanged'\) message: ResourceStr/.test(src.folder), '文件夹错误未挂播报');
  need('G', /private messageChanged\(\): void[\s\S]{0,700}?announceForAccessibility'/.test(src.folder), '文件夹错误未立即播报');
  need('G', /desktopDialogEscapeClose\(event/.test(src.folder), '文件夹弹层 Escape 契约回退');

  // ---- H. Removal ----
  need('H', count(src.removal, 'focusBox(desktopFocusBox())') >= 1, '删除弹层关闭钮缺焦点环');
  need('H', /@Prop @Watch\('syncAnnouncement'\) pending: boolean = false;/.test(src.removal), '删除等待未挂播报');
  need('H', /@Prop @Watch\('syncAnnouncement'\) problem: ResourceStr = '';/.test(src.removal), '删除失败未挂播报');
  need('H', /this\.announce\(pending, false\);/.test(src.removal) && /this\.announce\(problem, true\);/.test(src.removal),
    '删除等待/失败未分流到 notInterrupt/alert');
  need('H', /urgent \? 'announceForAccessibility' : 'announceForAccessibilityNotInterrupt'/.test(src.removal),
    '删除等待/失败未区分为 status/alert');
  need('H', /desktopDialogEscapeClose\(event/.test(src.removal), '删除弹层 Escape 契约回退');

  // ---- I. SessionLog ----
  need('I', count(src.log, 'focusBox(desktopFocusBox())') >= 1, '日志弹层关闭钮缺焦点环');
  need('I', /@Prop @Watch\('syncAnnouncement'\) stage: DesktopLogStage/.test(src.log), '日志阶段未挂播报');
  need('I', /@Prop @Watch\('syncAnnouncement'\) problem: string/.test(src.log), '日志失败原因未挂播报');
  need('I', /const failed = this\.stage === DesktopLogStage\.FAILED;/.test(src.log), '日志阶段判定缺失');
  need('I', /failed \? 'announceForAccessibility' : 'announceForAccessibilityNotInterrupt'/.test(src.log), '日志失败未立即播报');
  need('I', /desktopDialogEscapeClose\(event/.test(src.log), '日志弹层 Escape 契约回退');

  // ---- J. MarketInstallConfirm ----
  need('J', count(src.market, 'focusBox(desktopFocusBox())') >= 3, '市场安装确认弹层按钮缺焦点环');
  need('J', /\.accessibilityText\(\$r\('app\.string\.a11y_close_market_install'\)\)\.onClick\(this\.onCancel\)/.test(src.market),
    '市场确认关闭钮既有链回退');
  need('J', /\.key\('desktopMarketInstallConfirmCancel'\)\.onClick\(this\.onCancel\)/.test(src.market), '市场确认取消钮既有链回退');
  need('J', /\.key\('desktopMarketInstallConfirmApply'\)\.defaultFocus\(true\)\.onClick\(this\.onConfirm\)/.test(src.market),
    '市场确认安装钮默认焦点回退');
  need('J', /\.key\('desktopMarketInstallConfirmClose'\)\.width\(28\)\.height\(28\)\.padding\(0\)\.borderRadius\(Radius\.S\)/.test(src.market),
    '市场确认关闭钮尺寸回退');
  need('J', /accessibilityRole\(AccessibilityRoleType\.ALERT_DIALOG\)/.test(src.market), 'R8-1 警示面 ALERT_DIALOG 回退');

  // ---- K. Changes ----
  need('K', /private syncDiffAnnouncement\(\): void/.test(src.changes), 'diff 状态播报函数缺失');
  need('K', count(src.changes, 'this.syncDiffAnnouncement();') >= 6, 'diff 状态播报调用点不足');
  need('K', /announceForAccessibility'[\s\S]{0,200}?announceForAccessibilityNotInterrupt'|announceForAccessibilityNotInterrupt'[\s\S]{0,600}?announceForAccessibility'/
    .test(src.changes), 'diff 加载/失败未区分为 status/alert');
  need('K', /if \(message === this\.announcedDiff\) \{ return; \}/.test(src.changes), 'diff 播报未去重');
  need('K', /\.id\('desktopReviewDiffRetry'\)\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/.test(src.changes),
    'diff 重试钮缺焦点环');
  need('K', /id\('desktopReviewDiffLoading'\)/.test(src.changes) && /desktopReviewDiffError/.test(src.changes), 'diff 既有状态锚点回退');

  // ---- L. 用量触发钮 ----
  need('L', /\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)\.accessibilityText\(this\.accessibilityLabel\(\)\)/.test(src.meter),
    'ContextMeter 触发钮缺焦点环');
  need('L', count(src.usage, 'focusBox(desktopFocusBox())') >= 2, 'ChatUsage 触发钮缺焦点环');
  need('L', /\.accessibilityRole\(AccessibilityRoleType\.BUTTON\)\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/.test(src.usage),
    'ChatUsage 窄态行缺 BUTTON 角色或焦点环');
  need('L', /\.accessibilityText\(this\.title\)/.test(src.usage), 'ChatUsage 触发钮读屏名回退');

  // ---- M. 文件代码预览 ----
  need('M', /@State private copyFailed: boolean = false;/.test(src.code), '代码预览缺复制失败态');
  need('M', /private announceCopyFailure\(\): void[\s\S]{0,600}?desktop_account_copy_failed/.test(src.code), '复制失败未播报');
  need('M', /this\.announceCopyFailure\(\);/.test(src.code), '复制失败未接播报调用');
  need('M', /private copyLabel\(\): Resource[\s\S]{0,300}?desktop_account_copy_failed/.test(src.code), '复制钮读屏名缺失败态');
  need('M', /\.accessibilityText\(this\.copyLabel\(\)\)/.test(src.code), '复制钮未用三态读屏名');
  need('M', /\.key\('desktopFileCodeCopy'\)\.width\(24\)\.height\(24\)\.padding\(0\)\.borderRadius\(Radius\.S\)[\s\S]{0,120}?\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/
    .test(src.code), '复制钮缺焦点环或尺寸回退');
  need('M', /this\.copyFailed = false; \}, 1000\);/.test(src.code), '复制失败态未 1 秒复位');

  // ---- N. 计划预览 ----
  need('N', /private syncPlanAnnouncement\(\): void/.test(src.plan), '计划预览状态播报缺失');
  need('N', count(src.plan, 'this.syncPlanAnnouncement();') >= 4, '计划预览播报调用点不足');
  need('N', /announceForAccessibilityNotInterrupt'/.test(src.plan), '计划预览未按 status 播报');
  need('N', /\.key\('desktopPlanPreviewRetry'\)\.id\('desktopPlanPreviewRetry'\)[\s\S]{0,140}?\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/
    .test(src.plan), '计划预览重试钮缺焦点环');
  need('N', /\.accessibilityText\(\$r\('app\.string\.desktop_plan_preview_loading'\)\)/.test(src.plan), '计划预览加载读屏回退');

  // ---- O. 时间线 ----
  need('O', /TextArea\(\{ text: this\.discussionDraft\.text[\s\S]{0,600}?\.accessibilityText\(\$r\('app\.string\.desktop_timeline_discussion_add'\)\)/
    .test(src.timeline), '讨论输入框未关联标签');
  need('O', /@State @Watch\('discussionNoticeChanged'\) private discussionDraft/.test(src.timeline), '讨论提示未挂播报');
  need('O', /private discussionNoticeChanged\(\): void[\s\S]{0,1300}?accessibility\.sendAccessibilityEvent\(event\)/.test(src.timeline),
    '讨论保存提示未播报');
  need('O', /const urgent = notice !== saved && notice !== unknown;/.test(src.timeline), '讨论失败未区分 alert/status');
  need('O', /@State @Watch\('discussionNoticeChanged'\)[\s\S]{0,400}?announcedDiscussionNotice/.test(src.timeline), '讨论提示播报未去重');
  need('O', /\.key\('desktopTimelineDiscussionSave'\)\.height\(30\)[\s\S]{0,220}?\.focusBox\(desktopFocusBox\(\)\)/.test(src.timeline),
    '时间线讨论保存钮既有焦点环回退');

  // ---- P. 语言偏好 ----
  need('P', /\.accessibilityText\(this\.title\(\)\)\.accessibilityDescription\(this\.valueLabel\(\)\)\s*\n?\s*\.accessibilityStateDescription\(this\.pickerOpen \?/
    .test(src.lang), '语言选择器缺展开态');
  need('P', /desktop_a11y_workspace_row_expanded'\) : \$r\('app\.string\.desktop_a11y_workspace_row_collapsed'/.test(src.lang),
    '语言选择器展开/收起文案未复用既有键');
  need('P', /\.enabled\(this\.writable\(\)\)\.focusable\(true\)\.tabIndex\(0\)\s*\n?\s*\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/
    .test(src.lang), '语言选择器缺焦点环');
  need('P', /\.accessibilityText\(\$r\('app\.string\.action_reset'\)\)\s*\n?\s*\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/
    .test(src.lang), '语言重置钮缺焦点环');
  need('P', /\.focusable\(this\.itemsFocusable\)\s*\n?\s*\.accessibilitySelected\(this\.locale\(\) === option\.id\)/.test(src.lang),
    '语言菜单项缺选中态');
  need('P', /\.key\(LANGUAGE_BUTTON_ID\)\.id\(LANGUAGE_BUTTON_ID\)\.height\(36\)\.padding\(\{ left: 14, right: 40 \}\)\.borderRadius\(Radius\.M\)/.test(src.lang),
    '语言选择器尺寸链回退');
  need('P', /\.hoverEffect\(HoverEffect\.None\)\s*\n?\s*\.onHover\(/.test(src.lang), '语言选择器 hover 链回退');

  // ---- Q. 模型选择 ----
  need('Q', /@Prop @Watch\('syncAnnouncement'\) loading: boolean = false;/.test(src.models), '模型加载态未挂播报');
  need('Q', /@Prop @Watch\('syncAnnouncement'\) problem: ResourceStr = '';/.test(src.models), '目录问题未挂播报');
  need('Q', /@Prop @Watch\('syncAnnouncement'\) teamProblem: ResourceStr = '';/.test(src.models), '团队失败未挂播报');
  need('Q', /private syncAnnouncement\(\): void[\s\S]{0,1600}?desktop_chat_model_search_empty/.test(src.models), '搜索空态未播报');
  need('Q', /desktop_chat_model_empty/.test(src.models) && /this\.teamProblem/.test(src.models), '空态或团队失败分支缺失');
  need('Q', /new accessibility\.EventInfo\(\s*\n?\s*urgent \? 'announceForAccessibility' : 'announceForAccessibilityNotInterrupt'/.test(src.models),
    '模型播报未区分 alert/status');
  // 按行为锚点截取搜索输入框属性链（到 onChange 为止），不依赖中间样式属性的数量与顺序。
  const searchStart = src.models.indexOf('TextInput({ text: this.query');
  const searchChange = searchStart >= 0 ? src.models.indexOf('.onChange((query', searchStart) : -1;
  const searchInput = searchChange > searchStart ? src.models.slice(searchStart, searchChange) : '';
  need('Q', searchInput.length > 0 && searchInput.includes(".accessibilityText($r('app.string.desktop_chat_model_search'))"),
    '模型搜索框缺读屏名');
  need('Q', !/focusBox/.test(searchInput), '模型搜索框被改动成 focusBox（旧门禁要求）');
  need('Q', /\.accessibilityText\(this\.triggerAccessibilityText\(\)\)/.test(src.models), '模型触发钮读屏名回退');

  // ---- R. 自动化任务 ----
  need('R', /private syncListAnnouncement\(\): void/.test(src.schedule), '任务列表状态播报缺失');
  need('R', count(src.schedule, 'this.syncListAnnouncement();') >= 5, '任务列表播报调用点不足');
  need('R', /this\.catalogError\.length > 0[\s\S]{0,400}?desktop_schedule_search_failed[\s\S]{0,600}?this\.emptyTitle\(\)/
    .test(src.schedule), '任务列表错误/失败/空态分支缺失');
  need('R', /urgent \? 'announceForAccessibility' : 'announceForAccessibilityNotInterrupt'/.test(src.schedule),
    '任务列表播报未区分 alert/status');
  const inputNames = [
    ['desktopScheduleTitle', "app.string.desktop_schedule_field_title"],
    ['desktopSchedulePrompt', "app.string.desktop_schedule_field_prompt"],
    ['desktopScheduleRuleInterval', 'this.presetTitle()'],
    ['desktopScheduleRuleMonthDay', 'this.presetTitle()'],
    ['desktopScheduleRuleDate', "app.string.desktop_schedule_rule_at"],
    ['desktopScheduleRuleCustom', "app.string.desktop_schedule_rule_rrule"],
    ['desktopScheduleZoneSearch', "app.string.desktop_schedule_zone_search"],
    ['desktopSchedulePresetInput', "app.string.desktop_schedule_field_preset"],
    ['desktopScheduleSearch', "app.string.desktop_schedule_search"]
  ];
  for (const [key, name] of inputNames) {
    const at = src.schedule.indexOf(`'${key}'`);
    if (at < 0) { bad('R', `任务输入 ${key} 锚点丢失`); continue; }
    const near = src.schedule.slice(at, at + 420);
    if (!near.includes(`.accessibilityText(${name.startsWith('this.') ? name : `$r('${name}')`})`)) bad('R', `任务输入 ${key} 缺读屏名`);
  }
  need('R', /TextInput\(\{ text: this\.title/.test(src.schedule) && /TextArea\(\{ text: this\.prompt/.test(src.schedule)
    && /Search\(\{ value: this\.search/.test(src.schedule), '任务输入控件既有锚点回退');

  // ---- S. 文案资源 ----
  const mustHave = [
    'core_plugin_toggle_name', 'core_reset_plugins', 'desktop_a11y_workspace_row_expanded', 'desktop_a11y_workspace_row_collapsed',
    'desktop_account_copy_failed', 'desktop_timeline_discussion_add', 'desktop_timeline_discussion_saved',
    'desktop_timeline_discussion_notify_unknown', 'settings_provider_display_name_optional',
    'desktop_schedule_rule_rrule', 'desktop_schedule_search_failed', 'desktop_plan_preview_loading',
    'desktop_chat_model_search', 'desktop_chat_model_empty', 'desktop_chat_model_search_empty'
  ];
  for (const key of mustHave) {
    if (!strings.base.has(key)) bad('S', `base 缺文案 ${key}`);
    if (!strings.en.has(key)) bad('S', `en_US 缺文案 ${key}`);
  }
  const toggleBase = strings.base.get('core_plugin_toggle_name') || '';
  const toggleEn = strings.en.get('core_plugin_toggle_name') || '';
  if (!toggleBase.includes('%1$s') || !toggleEn.includes('%1$s')) bad('S', 'core_plugin_toggle_name 占位不一致');
  if (/[\u4e00-\u9fff]/.test(toggleEn)) bad('S', 'core_plugin_toggle_name 英文文案混入中文');
  if (!toggleBase.trim()) bad('S', 'core_plugin_toggle_name 中文文案为空');

  // ---- T. 卫生 ----
  for (const [key, text] of Object.entries(src)) {
    if (/accessibilityExpanded\(/.test(text)) bad('T', `${FILES[key]} 使用了不存在的 accessibilityExpanded`);
  }
  for (const key of ['approval', 'voice', 'core', 'piai', 'feedback', 'rename', 'folder', 'removal', 'log', 'market',
    'changes', 'meter', 'usage', 'code', 'plan', 'timeline', 'lang', 'models']) {
    if (!/from '(\.\.\/desktop\/|\.\/)DesktopFocus'/.test(src[key])) bad('T', `${FILES[key]} 缺 desktopFocusBox 引入`);
  }
  return problems;
}

function runMain() {
  const problems = judge(load(), loadStrings());
  if (problems.length === 0) {
    console.log('✓ 第 8 轮非插件无障碍 follow-up 检查通过（焦点环/角色/播报/键盘/表单关联 20 个组件 + 文案资源）');
    return 0;
  }
  for (const problem of problems) console.log(problem);
  console.log(`✗ 非插件无障碍 follow-up 检查失败：${problems.length} 项`);
  return 1;
}

if (process.argv.includes('--self-test')) {
  const sources = load();
  const strings = loadStrings();
  const mutations = [
    ['审批卡去掉风险触发钮焦点环', (s) => ({ ...s, approval: s.approval.replace(".key('desktopCuaApprovalRisk').id(this.riskFocusId).padding(0).focusBox(desktopFocusBox()).focusOnTouch(false)", ".key('desktopCuaApprovalRisk').id(this.riskFocusId).padding(0).focusOnTouch(false)") }), /\[A\]/],
    ['语音去掉状态播报', (s) => ({ ...s, voice: s.voice.replace("@State @Watch('statusChanged') private status: ResourceStr = '';", "@State private status: ResourceStr = '';") }), /\[B\]/],
    ['语音 Escape 不取消', (s) => ({ ...s, voice: s.voice.replace('this.cancel();\n      return true;', 'return true;') }), /\[B\]/],
    ['语音按钮丢焦点环', (s) => ({ ...s, voice: s.voice.replace('.width(32).height(32).padding(0).focusBox(desktopFocusBox()).focusOnTouch(false)', '.width(32).height(32).padding(0).focusOnTouch(false)') }), /\[B\]/],
    ['Core 动作丢 BUTTON 角色', (s) => ({ ...s, core: s.core.replace('.focusBox(desktopFocusBox()).focusOnTouch(false)\n        .onKeyEvent', '.focusBox(desktopFocusBox()).focusOnTouch(false)\n        .onKeyEvent').replace('.accessibilityRole(AccessibilityRoleType.BUTTON)\n        .accessibilityText(this.textOf(a.label))', '.accessibilityText(this.textOf(a.label))') }), /\[C\]/],
    ['Core 禁用原因不关联', (s) => ({ ...s, core: s.core.replace('.accessibilityDescription(this.reasonText(a))', '') }), /\[C\]/],
    ['Core 插件开关不命名', (s) => ({ ...s, core: s.core.replace("accessibilityLabel: this.getUIContext().getHostContext()?.resourceManager.getStringSync($r('app.string.core_plugin_toggle_name').id, p.id.length > 0 ? p.id : p.name) ?? '',\n", '') }), /\[C\]/],
    ['Core 插件开关丢回调', (s) => ({ ...s, core: s.core.replace('this.onTogglePlugin(p.id, !isOn);', '') }), /\[C\]/],
    ['Core 恢复默认丢可聚焦焦点链', (s) => ({ ...s, core: s.core.replace(".accessibilityRole(AccessibilityRoleType.BUTTON)\n          .accessibilityText($r('app.string.core_reset_plugins'))\n          .focusable(true).tabIndex(0).focusBox(desktopFocusBox()).focusOnTouch(false)", ".accessibilityText($r('app.string.core_reset_plugins'))") }), /\[C\]/],
    ['共享开关材质态失真', (s) => ({ ...s, controls: s.controls.replace('toggleMaterial(this.checked, this.isDark())', 'toggleMaterial(false, this.isDark())') }), /\[C\]/],
    ['共享开关可访问名未落地', (s) => ({ ...s, controls: s.controls.replace('.accessibilityText(this.accessibilityLabel)\n', '') }), /\[C\]/],
    ['共享开关开/关状态失真', (s) => ({ ...s, controls: s.controls.replace('.accessibilityChecked(this.checked)', '.accessibilityChecked(!this.checked)') }), /\[C\]/],
    ['共享开关焦点环丢失', (s) => ({ ...s, controls: s.controls.replace('.focusBox(this.focusBoxStyle !== undefined ? this.focusBoxStyle : defaultSwitchFocusBox())\n      .focusOnTouch(false)', '.focusOnTouch(false)') }), /\[C\]/],
    ['共享开关键盘激活重复切换', (s) => ({ ...s, controls: s.controls.replace('event.stopPropagation();\n    this.toggle();\n    return true;', 'event.stopPropagation();\n    this.toggle();\n    this.toggle();\n    return true;') }), /\[C\]/],
    ['共享开关点击未屏蔽键盘源', (s) => ({ ...s, controls: s.controls.replace('if (event.source === SourceType.KEY) { return; }\n        this.toggle();', 'this.toggle();') }), /\[C\]/],
    ['共享开关禁用态失效', (s) => ({ ...s, controls: s.controls.replace('.opacity(this.isEnabled ? 1 : 0.45)\n      .enabled(this.isEnabled)', '.opacity(this.isEnabled ? 1 : 0.45)\n      .enabled(true)') }), /\[C\]/],
    ['Core 设置提示不播报', (s) => ({ ...s, settingsCore: s.settingsCore.replace("@Prop @Watch('noticeChanged') notice: string = '';", "@Prop notice: string = '';") }), /\[C\]/],
    ['提供方 ID 字段失去读屏名', (s) => ({ ...s, piai: s.piai.replace(".accessibilityText('Provider ID')\n          ", '') }), /\[D\]/],
    ['提供方错误不关联端点', (s) => ({ ...s, piai: s.piai.replace('        .accessibilityDescription(this.baseURLDescription())\n', '') }), /\[D\]/],
    ['提供方错误不播报', (s) => ({ ...s, piai: s.piai.replace("@Prop @Watch('fieldErrorChanged') fieldError: string = '';", "@Prop fieldError: string = '';") }), /\[D\]/],
    ['反馈分类丢焦点环', (s) => ({ ...s, feedback: s.feedback.replace('.accessibilitySelected(this.category === option.id)\n            .focusBox(desktopFocusBox()).focusOnTouch(false)', '.accessibilitySelected(this.category === option.id)') }), /\[E\]/],
    ['重命名冲突不播报', (s) => ({ ...s, rename: s.rename.replace("@State @Watch('syncAnnouncement') private draft: string = '';", "@State private draft: string = '';") }), /\[F\]/],
    ['文件夹错误不播报', (s) => ({ ...s, folder: s.folder.replace("@Watch('messageChanged') message: ResourceStr = '';", "message: ResourceStr = '';") }), /\[G\]/],
    ['删除等待/失败不分级', (s) => ({ ...s, removal: s.removal.replace("@Prop @Watch('syncAnnouncement') pending: boolean = false;", '@Prop pending: boolean = false;') }), /\[H\]/],
    ['日志失败不播报', (s) => ({ ...s, log: s.log.replace("@Prop @Watch('syncAnnouncement') stage: DesktopLogStage = DesktopLogStage.PREPARING;", '@Prop stage: DesktopLogStage = DesktopLogStage.PREPARING;') }), /\[I\]/],
    ['市场确认丢警示面角色', (s) => ({ ...s, market: s.market.replace('.accessibilityRole(AccessibilityRoleType.ALERT_DIALOG)\n      ', '') }), /\[J\]/],
    ['diff 加载不播报', (s) => ({ ...s, changes: s.changes.replace('    this.loading = true;\n    this.syncDiffAnnouncement();', '    this.loading = true;') }), /\[K\]/],
    ['ContextMeter 丢焦点环', (s) => ({ ...s, meter: s.meter.replace('.focusBox(desktopFocusBox()).focusOnTouch(false).accessibilityText(this.accessibilityLabel())', '.focusOnTouch(false).accessibilityText(this.accessibilityLabel())') }), /\[L\]/],
    ['代码复制失败不播报', (s) => ({ ...s, code: s.code.replace(/this\.announceCopyFailure\(\);\n\s*/, '') }), /\[M\]/],
    ['代码复制钮尺寸回退 28×28', (s) => ({ ...s, code: s.code.replace(".key('desktopFileCodeCopy').width(24).height(24)", ".key('desktopFileCodeCopy').width(28).height(28)") }), /\[M\]/],
    ['计划失败不播报', (s) => ({ ...s, plan: s.plan.replace('      this.failure = result.error ?? RemoteFailure.parse(\'\');\n      this.syncPlanAnnouncement();', '      this.failure = result.error ?? RemoteFailure.parse(\'\');') }), /\[N\]/],
    ['讨论输入框丢标签', (s) => ({ ...s, timeline: s.timeline.replace('            .accessibilityText($r(\'app.string.desktop_timeline_discussion_add\'))\n', '') }), /\[O\]/],
    ['讨论失败不区分 alert', (s) => ({ ...s, timeline: s.timeline.replace('const urgent = notice !== saved && notice !== unknown;', 'const urgent = false;') }), /\[O\]/],
    ['语言选择器丢展开态', (s) => ({ ...s, lang: s.lang.replace('.accessibilityStateDescription(this.pickerOpen ?\n              $r(\'app.string.desktop_a11y_workspace_row_expanded\') : $r(\'app.string.desktop_a11y_workspace_row_collapsed\'))\n            ', '') }), /\[P\]/],
    ['语言重置钮丢焦点环', (s) => ({ ...s, lang: s.lang.replace(".accessibilityText($r('app.string.action_reset'))\n            .focusBox(desktopFocusBox()).focusOnTouch(false)", ".accessibilityText($r('app.string.action_reset'))") }), /\[P\]/],
    ['语言菜单项丢选中态', (s) => ({ ...s, lang: s.lang.replace('.accessibilitySelected(this.locale() === option.id)\n              ', '') }), /\[P\]/],
    ['模型搜索框丢读屏名', (s) => ({ ...s, models: s.models.replace(".accessibilityText($r('app.string.desktop_chat_model_search'))\n          ", '') }), /\[Q\]/],
    ['模型空态不播报', (s) => ({ ...s, models: s.models.replace("message = this.query ? $r('app.string.desktop_chat_model_search_empty') : $r('app.string.desktop_chat_model_empty');", "message = '';") }), /\[Q\]/],
    ['任务搜索框丢读屏名', (s) => ({ ...s, schedule: s.schedule.replace(".accessibilityText($r('app.string.desktop_schedule_search'))\n          ", '') }), /\[R\]/],
    ['任务列表失败分支丢搜索失败', (s) => ({ ...s, schedule: s.schedule.replace("    } else if (this.searchFailed) {\n      message = $r('app.string.desktop_schedule_search_failed');\n      key = 'f';\n      urgent = true;", '    } else if (false) {\n      urgent = true;') }), /\[R\]/],
    ['英文文案混入中文', (s, t) => ({ sources: s, strings: { base: t.base, en: new Map([...t.en, ['core_plugin_toggle_name', '插件开关']]) } }), /\[S\]/],
    ['引用文案缺失', (s, t) => ({ sources: s, strings: { base: new Map([...t.base].filter(([key]) => key !== 'core_plugin_toggle_name')), en: t.en } }), /\[S\]/],
    ['引入不存在的 accessibilityExpanded', (s) => ({ ...s, plan: s.plan.replace('.width(\'100%\').height(\'100%\').backgroundColor', '.accessibilityExpanded(true).width(\'100%\').height(\'100%\').backgroundColor') }), /\[T\]/]
  ];
  let failed = 0;
  for (const [name, mutate, expected] of mutations) {
    let mutatedSources;
    let mutatedStrings = strings;
    try {
      const out = mutate({ ...sources }, { base: strings.base, en: strings.en });
      if (out && out.sources) {
        mutatedSources = out.sources;
        mutatedStrings = out.strings;
      } else {
        mutatedSources = out;
      }
    } catch (error) { console.log(`  FAIL 自检异常 ${name}: ${error.message}`); failed++; continue; }
    const sameSources = Object.keys(sources).every((key) => mutatedSources[key] === sources[key]);
    if (sameSources && mutatedStrings === strings) {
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
    process.exit(1);
  }
  console.log(`✓ 自检通过：${mutations.length} / ${mutations.length} 项变异均判红`);
}

process.exit(runMain());