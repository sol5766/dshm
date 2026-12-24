#!/usr/bin/env node
/**
 * 第 7 轮无障碍杂项落地门禁（任务 13）。
 *
 * 覆盖：
 *  A. TimelineRuler：层级钮保存周期说明、报告块「打开/展开报告」动作名、表头分组名、空窗口单次播报、全部按钮焦点环；
 *  B. TimelineDock：移除失败单次播报、按钮焦点环、失败文本与移除逻辑不回退；
 *  C. TimelinePriorityControl：菜单展开态（onAppear/onDisappear + selected + stateDescription）、按钮焦点环；
 *  D. TimelineHelp：`?` 钮焦点环、既有弹出逻辑不回退；
 *  E. AccountSettings：身份/余额加载完成与外链失败去重播报、错误描述、4 钮焦点环；
 *  F. ModelProviderRemoval：ALERT_DIALOG + 标题、错误单次播报/描述、3 钮焦点环、Escape/defaultFocus 不回退；
 *  G. PiAiModelDiscovery：DIALOG + 标题、探测错误/搜索状态单次播报、5 钮焦点环、Escape/defaultFocus 不回退；
 *  H. RetryPolicy：字段错误关联输入、校验/失败单次播报、自定义码读屏名、6 钮焦点环、既有错误色锚点不回退；
 *  I. DirectoryOpenButton：主/更多钮焦点环与既有键盘/弹出逻辑不回退；
 *  J. SessionEnvironmentPanel：更多钮焦点环与既有菜单/Escape 不回退；
 *  K. RemoteConnection：4 个按钮焦点环与既有确认/警告锚点不回退；
 *  L. CuaPermissionSettings：4 个按钮焦点环与语义色锚点不回退；
 *  M. AddModelProvider：4 个按钮焦点环与模式选中态不回退；
 *  N. PiAiModelReasoning：4 个按钮焦点环与既有布局锚点不回退。
 *
 * 用法：node tools/check-a11y-misc.mjs [--self-test]
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const D = 'entry/src/main/ets/desktop/';
const V = 'entry/src/main/ets/view/';
const FILES = {
  ruler: D + 'DesktopTimelineRuler.ets',
  dock: D + 'DesktopTimelineDock.ets',
  priority: D + 'DesktopTimelinePriorityControl.ets',
  help: D + 'DesktopTimelineHelp.ets',
  account: D + 'DesktopAccountSettings.ets',
  removal: V + 'DesktopModelProviderRemoval.ets',
  discovery: D + 'DesktopPiAiModelDiscovery.ets',
  retry: D + 'DesktopRetryPolicy.ets',
  directory: D + 'DesktopDirectoryOpenButton.ets',
  environment: D + 'DesktopSessionEnvironmentPanel.ets',
  remote: D + 'DesktopRemoteConnection.ets',
  cua: D + 'DesktopCuaPermissionSettings.ets',
  addProvider: V + 'DesktopAddModelProvider.ets',
  reasoning: V + 'PiAiModelReasoning.ets'
};

function load() {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) {
    out[key] = readFileSync(join(ROOT, rel), 'utf8');
  }
  return out;
}

function count(text, re) {
  return (text.match(re) || []).length;
}

function judge(src) {
  const problems = [];
  const fail = (code, msg) => { problems.push(`[${code}] ${msg}`); };
  const need = (code, text, needle, label) => {
    if (!text.includes(needle)) { fail(code, `${label} 缺失：${needle}`); }
  };
  const needRe = (code, text, re, label) => {
    if (!re.test(text)) { fail(code, `${label} 缺失或不匹配：${re}`); }
  };
  const exact = (code, text, re, expected, label) => {
    const got = count(text, re);
    if (got !== expected) { fail(code, `${label} 数量应为 ${expected}，实际 ${got}`); }
  };
  const forEachButtonRing = (code, text, label) => {
    const buttons = count(text, /\bButton\(/g);
    const rings = count(text, /focusBox\(desktopFocusBox\(\)\)/g);
    const touches = count(text, /focusOnTouch\(false\)/g);
    if (rings !== buttons) { fail(code, `${label} 按钮 ${buttons} 个，焦点环 ${rings} 个`); }
    if (touches < buttons) { fail(code, `${label} 按钮 ${buttons} 个，focusOnTouch(false) ${touches} 个`); }
  };

  // ── A. DesktopTimelineRuler ──
  {
    const t = src.ruler;
    need('A', t, "import { accessibility } from '@kit.AccessibilityKit';", 'Ruler 播报导入');
    need('A', t, "import { desktopFocusBox } from './DesktopFocus';", 'Ruler 焦点环导入');
    need('A', t, '.accessibilityDescription(this.savedPeriodDescription(level))', '层级钮保存周期说明');
    needRe('A', t,
      /private savedPeriodDescription\(level: number\): string \{[\s\S]{0,260}?level < this\.configured\.length[\s\S]{0,160}?desktop_timeline_saved_period/,
      '层级保存周期说明逻辑');
    need('A', t, '.accessibilityText(this.blockAccessibilityText(block))', '报告块动作名');
    needRe('A', t,
      /private reportActionLabel\(show: boolean\): string \{[\s\S]{0,320}?desktop_about_expand[\s\S]{0,160}?desktop_webapp_open_action[\s\S]{0,160}?desktop_timeline_report_label/,
      '报告块「打开/展开报告」标签');
    needRe('A', t,
      /\.accessibilityGroup\(false\)\.accessibilityText\(\$r\('app\.string\.desktop_timeline_reports'\)\)/,
      '表头分组名');
    need('A', t, 'this.syncEmptyAnnouncement(nextEmpty);', '空窗口播报触发');
    needRe('A', t,
      /private syncEmptyAnnouncement\(next: boolean\): void \{[\s\S]{0,380}?if \(this\.announcedEmpty\) \{ return; \}[\s\S]{0,160}?desktop_timeline_empty_window/,
      '空窗口单次播报去重');
    need('A', t, 'this.syncEmptyAnnouncement(this.empty);', '激活时补播空态');
    need('A', t, "new accessibility.EventInfo('announceForAccessibilityNotInterrupt', bundle, 'common')", 'Ruler 播报事件');
    exact('A', t, /focusBox\(desktopFocusBox\(\)\)/g, 6, 'Ruler 焦点环');
    exact('A', t, /focusOnTouch\(false\)/g, 6, 'Ruler focusOnTouch(false)');
    need('A', t, '.focusBox({ strokeWidth: LengthMetrics.vp(0) })', 'Ruler 键盘锚点不回退');
    need('A', t, ".key('desktopTimelineRulerJumpLast')", 'Ruler 按钮锚点');
  }

  // ── B. DesktopTimelineDock ──
  {
    const t = src.dock;
    need('B', t, "import { accessibility } from '@kit.AccessibilityKit';", 'Dock 播报导入');
    need('B', t, "import { desktopFocusBox } from './DesktopFocus';", 'Dock 焦点环导入');
    needRe('B', t,
      /@State @Watch\('failedChanged'\) private failed: boolean = false;/,
      'Dock 失败态监听');
    need('B', t, 'private failedChanged(): void {', 'Dock 失败播报方法');
    needRe('B', t,
      /private failedChanged\(\): void \{[\s\S]{0,700}?desktop_timeline_dock_remove_failed/,
      'Dock 移除失败播报');
    need('B', t, 'if (!this.mounted || !this.failed) { return; }', 'Dock 卸载守卫');
    need('B', t, 'this.mounted = true;', 'Dock 挂载标记');
    need('B', t, 'this.mounted = false;', 'Dock 卸载标记');
    need('B', t, '.key(\'desktopTimelineDockToggle\').width(28).height(28).padding(0).focusBox(desktopFocusBox()).focusOnTouch(false)', 'Dock 切换钮焦点环');
    needRe('B', t,
      /\.focusBox\(desktopFocusBox\(\)\)\s+\.enabled\(!this\.removing\)\.focusOnTouch\(false\)/,
      'Dock 移除钮焦点环');
    exact('B', t, /focusBox\(desktopFocusBox\(\)\)/g, 2, 'Dock 焦点环');
    need('B', t, ".key('desktopTimelineDockRemoveError')", 'Dock 失败文本不回退');
    need('B', t, '.fontColor($r(\'app.color.desktop_state_error_primary\')).padding({ left: 12 })', 'Dock 失败文本颜色锚点不回退');
  }

  // ── C. DesktopTimelinePriorityControl ──
  {
    const t = src.priority;
    need('C', t, "import { desktopFocusBox } from './DesktopFocus';", 'Priority 焦点环导入');
    need('C', t, "@State private menuOpen: boolean = false;", 'Priority 菜单展开态');
    need('C', t, 'options.onAppear = (): void => { this.menuOpen = true; };', 'Priority 菜单展开监听');
    need('C', t, 'options.onDisappear = (): void => { this.menuOpen = false; };', 'Priority 菜单关闭监听');
    need('C', t, '.accessibilitySelected(this.menuOpen)', 'Priority 菜单选中态语义');
    needRe('C', t,
      /\.accessibilityStateDescription\(this\.menuOpen \?\s*\$r\('app\.string\.desktop_queue_expanded'\) : \$r\('app\.string\.desktop_queue_collapsed'\)\)/,
      'Priority 菜单展开描述');
    need('C', t, '.focusBox(desktopFocusBox()).focusOnTouch(false)', 'Priority 焦点环');
    exact('C', t, /focusBox\(desktopFocusBox\(\)\)/g, 1, 'Priority 焦点环');
    need('C', t, ".accessibilityText($r('app.string.desktop_timeline_priority_value', this.currentLabel()))", 'Priority 既有读屏名不回退');
    need('C', t, ".bindMenu(this.PriorityMenu, this.menuOptions()).hoverEffect(HoverEffect.Auto)", 'Priority 既有菜单绑定不回退');
  }

  // ── D. DesktopTimelineHelp ──
  {
    const t = src.help;
    need('D', t, "import { desktopFocusBox } from './DesktopFocus';", 'Help 焦点环导入');
    need('D', t, '.accessibilitySelected(this.open)', 'Help 展开态');
    need('D', t, '.focusBox(desktopFocusBox()).focusOnTouch(false)', 'Help 焦点环');
    exact('D', t, /focusBox\(desktopFocusBox\(\)\)/g, 1, 'Help 焦点环');
    need('D', t, '.key(this.buttonKey).width(28).height(28).padding(0)', 'Help 按钮尺寸锚点不回退');
  }

  // ── E. DesktopAccountSettings ──
  {
    const t = src.account;
    need('E', t, "import { accessibility } from '@kit.AccessibilityKit';", 'Account 播报导入');
    need('E', t, "import { desktopFocusBox } from './DesktopFocus';", 'Account 焦点环导入');
    need('E', t, 'private announcedStatus: string = \'\';', 'Account 播报去重字段');
    needRe('E', t,
      /private syncStatusAnnouncement\(\): void \{[\s\S]{0,1300}?if \(key === this\.announcedStatus\) \{ return; \}[\s\S]{0,160}?this\.announcedStatus = key;/,
      'Account 状态去重播报');
    needRe('E', t,
      /private syncStatusAnnouncement\(\): void \{[\s\S]{0,1500}?desktop_account_settings_profile_unavailable[\s\S]{0,900}?desktop_account_settings_balance[\s\S]{0,400}?desktop_account_settings_bonus/,
      'Account 身份/余额状态文案');
    need('E', t, 'this.syncStatusAnnouncement();\n  }\n\n  private async followLink', 'Account 详情变化触发播报');
    needRe('E', t,
      /this\.linkFailed = true;\s*\n\s*this\.announce\(\$r\('app\.string\.desktop_account_settings_open_failed'\)\);/,
      'Account 外链失败播报');
    need('E', t, ".accessibilityDescription($r('app.string.desktop_account_settings_open_failed'))", 'Account 错误描述');
    need('E', t, '.focusBox(desktopFocusBox()).focusOnTouch(false)\n        .onClick((): void => { this.followLink(this.infoUrl, false); }).hoverEffect(HoverEffect.Auto)', 'Info 钮焦点环');
    need('E', t, '.focusBox(desktopFocusBox()).focusOnTouch(false)\n          .onClick((): void => { this.followLink(this.usageUrl, false); }).hoverEffect(HoverEffect.Auto)', '余额不可用钮焦点环');
    exact('E', t, /focusBox\(desktopFocusBox\(\)\)/g, 4, 'Account 焦点环');
    need('E', t, ".key('desktopAccountSettingsLinkError')", 'Account 错误文本不回退');
  }

  // ── F. DesktopModelProviderRemoval ──
  {
    const t = src.removal;
    need('F', t, "import { accessibility } from '@kit.AccessibilityKit';", 'Removal 播报导入');
    need('F', t, "import { desktopFocusBox } from '../desktop/DesktopFocus';", 'Removal 焦点环导入');
    needRe('F', t,
      /\.key\('desktopModelProviderRemovalDialog'\)\.width\('100%'\)\s*\n\s*\.accessibilityRole\(AccessibilityRoleType\.ALERT_DIALOG\)\s*\n\s*\.accessibilityText\(\$r\('app\.string\.desktop_model_provider_removal_title', target\.label\)\)/,
      'Removal 弹窗角色与标题');
    need('F', t, "@State @Watch('problemChanged') private problem: ResourceStr = '';", 'Removal 错误监听');
    needRe('F', t,
      /private problemChanged\(\): void \{[\s\S]{0,1000}?if \(key\.length === 0 \|\| key === this\.announcedProblem\) \{ return; \}[\s\S]{0,160}?this\.announcedProblem = key;/,
      'Removal 错误去重播报');
    needRe('F', t,
      /new accessibility\.EventInfo\('announceForAccessibilityNotInterrupt', bundle, 'common'\)/,
      'Removal 播报事件');
    need('F', t, '.accessibilityDescription(this.errorText(host === undefined))', 'Removal 错误文本描述');
    need('F', t, '.key(\'desktopModelProviderRemovalClose\').width(28).height(28).padding(0).borderRadius(Radius.S)', 'Removal 关闭钮锚点不回退');
    need('F', t, '.key(\'desktopModelProviderRemovalCancel\').defaultFocus(true).height(36).borderRadius(Radius.M)', 'Removal 取消钮默认焦点不回退');
    need('F', t, '.focusBox(desktopFocusBox()).focusOnTouch(false)\n          .enabled(!this.busy).onClick((): void => { this.cancel(); })', 'Removal 取消钮焦点环');
    exact('F', t, /height\(36\)\.borderRadius\(Radius\.M\)/g, 2, 'Removal 按钮布局锚点');
    exact('F', t, /focusBox\(desktopFocusBox\(\)\)/g, 3, 'Removal 焦点环');
    needRe('F', t,
      /if \(event\.type !== KeyType\.Down \|\| event\.keyCode !== KeyCode\.KEYCODE_ESCAPE\) \{ return false; \}[\s\S]{0,160}?this\.cancel\(\);/,
      'Removal Escape 不回退');
  }

  // ── G. DesktopPiAiModelDiscovery ──
  {
    const t = src.discovery;
    need('G', t, "import { accessibility } from '@kit.AccessibilityKit';", 'Discovery 播报导入');
    need('G', t, "import { desktopFocusBox } from './DesktopFocus';", 'Discovery 焦点环导入');
    needRe('G', t,
      /\.key\('desktopModelDiscoveryDialog'\)\.width\('100%'\)\s*\n\s*\.accessibilityRole\(AccessibilityRoleType\.DIALOG\)\s*\n\s*\.accessibilityText\(\$r\('app\.string\.desktop_model_discover_title'\)\)/,
      'Discovery 弹窗角色与标题');
    need('G', t, "@State @Watch('probeErrorChanged') private probeError: ResourceStr = '';", 'Discovery 探测错误监听');
    needRe('G', t,
      /private probeErrorChanged\(\): void \{[\s\S]{0,700}?if \(key\.length === 0 \|\| key === this\.announcedProbe\) \{ return; \}[\s\S]{0,160}?this\.announcedProbe = key;[\s\S]{0,160}?this\.announce\(this\.probeError\);/,
      'Discovery 探测错误去重播报');
    need('G', t, 'private announceSearchState(): void {', 'Discovery 搜索状态播报方法');
    needRe('G', t,
      /private announceSearchState\(\): void \{[\s\S]{0,900}?searchPending[\s\S]{0,300}?searchFailed[\s\S]{0,300}?desktop_model_discover_search_pending[\s\S]{0,160}?desktop_model_discover_search_failed[\s\S]{0,160}?desktop_model_discover_no_matches/,
      'Discovery 搜索状态播报');
    need('G', t, "if (key === this.announcedSearch) { return; }", 'Discovery 搜索播报去重');
    needRe('G', t, /this\.announceSearchState\(\);\s*\n\s*\}/, 'Discovery 查询变化触发播报');
    needRe('G', t,
      /this\.visibleCandidates = index\(this\.query\)[\s\S]{0,200}?this\.announceSearchState\(\);/,
      'Discovery 匹配结果落定后播报');
    need('G', t, '.accessibilityDescription(this.searchStatusText())', 'Discovery 搜索状态描述');
    need('G', t, '.accessibilityDescription(this.probeErrorText())', 'Discovery 错误描述');
    need('G', t, '.accessibilityStateDescription(this.probeStateDescription())', 'Discovery 探测状态描述');
    need('G', t, '.key(\'desktopModelDiscoveryClose\').width(28).height(28).padding(0).borderRadius(Radius.S)', 'Discovery 关闭钮锚点不回退');
    need('G', t, ".key('desktopModelDiscoverySearch').defaultFocus(true)", 'Discovery 搜索框默认焦点不回退');
    need('G', t, ".accessibilityText($r('app.string.desktop_model_discover_search'))", 'Discovery 搜索框读屏名');
    exact('G', t, /focusBox\(desktopFocusBox\(\)\)/g, 5, 'Discovery 焦点环');
    needRe('G', t,
      /if \(event\.type !== KeyType\.Down \|\| event\.keyCode !== KeyCode\.KEYCODE_ESCAPE\) \{ return false; \}[\s\S]{0,160}?this\.closePicker\(\);/,
      'Discovery Escape 不回退');
  }

  // ── H. DesktopRetryPolicy ──
  {
    const t = src.retry;
    need('H', t, "import { accessibility } from '@kit.AccessibilityKit';", 'Retry 播报导入');
    need('H', t, "import { desktopFocusBox } from './DesktopFocus';", 'Retry 焦点环导入');
    need('H', t, "@State @Watch('draftChanged') private draft: DesktopRetryDraft = desktopRetryDraft();", 'Retry 草稿监听');
    need('H', t, "@State @Watch('failureChanged') private failure: string = '';", 'Retry 失败监听');
    needRe('H', t,
      /private fieldDescription\(key: string\): string \{[\s\S]{0,200}?change\.problemField === key \? this\.warningText\(\) : ''/,
      'Retry 字段错误关联');
    need('H', t, '.accessibilityDescription(this.fieldDescription(field.key))', 'Retry 数值输入错误描述');
    need('H', t, ".accessibilityText($r('app.string.desktop_model_retry_custom_code'))", 'Retry 自定义码读屏名');
    need('H', t, ".accessibilityDescription(this.fieldDescription('codes'))", 'Retry 自定义码错误描述');
    needRe('H', t,
      /private draftChanged\(\): void \{[\s\S]{0,600}?if \(key === this\.announcedProblem\) \{ return; \}[\s\S]{0,160}?this\.announcedProblem = key;/,
      'Retry 校验错误去重播报');
    needRe('H', t,
      /private failureChanged\(\): void \{[\s\S]{0,420}?if \(this\.failure === this\.announcedFailure\) \{ return; \}[\s\S]{0,160}?this\.announcedFailure = this\.failure;/,
      'Retry 失败去重播报');
    need('H', t, '.accessibilityDescription(this.warningText())', 'Retry 校验文本描述');
    need('H', t, '.accessibilityDescription(this.failure)', 'Retry 失败文本描述');
    exact('H', t, /focusBox\(desktopFocusBox\(\)\)/g, 6, 'Retry 焦点环');
    exact('H', t, /focusOnTouch\(false\)/g, 6, 'Retry focusOnTouch(false)');
    exact('H', t, /desktop_state_error_primary/g, 2, 'Retry 语义色锚点不回退');
  }

  // ── I. DesktopDirectoryOpenButton ──
  {
    const t = src.directory;
    need('I', t, "import { desktopFocusBox } from './DesktopFocus';", 'Directory 焦点环导入');
    exact('I', t, /focusBox\(desktopFocusBox\(\)\)/g, 2, 'Directory 焦点环');
    exact('I', t, /\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)\.enabled\(!this\.isDisabled\(\)\)/g, 2, 'Directory 主/更多钮焦点环+启用链');
    need('I', t, 'private choiceKey(event: KeyEvent', 'Directory 菜单键盘不回退');
    need('I', t, '=== KeyCode.KEYCODE_ESCAPE', 'Directory Escape 不回退');
    need('I', t, 'this.restoreMoreFocus(key, generation, moreId, 0)', 'Directory 焦点归还保留');
    exact('I', t, /HoverEffect\.Auto/g, 0, 'Directory 不得引入 HoverEffect.Auto');
    // R15 a11y F3：外层互斥隐藏（Visibility.None）仍可能留在 Tab/读屏树；显式禁用并隐藏整棵子树。
    need('I', t, ".visibility(this.showPrimary() ? Visibility.Visible : Visibility.None)\n      // R15 a11y F3：外层互斥隐藏（Visibility.None）仍可能留在 Tab/读屏树；显式禁用并隐藏整棵子树。\n      .enabled(this.showPrimary())\n      .hitTestBehavior(this.showPrimary() ? HitTestMode.Default : HitTestMode.None)\n      .accessibilityLevel(this.showPrimary() ? 'auto' : 'no-hide-descendants')",
      'Directory 隐藏分支禁用/禁命中/隐藏读屏子树');
  }

  // ── J. DesktopSessionEnvironmentPanel ──
  {
    const t = src.environment;
    need('J', t, "import { desktopFocusBox } from './DesktopFocus';", 'Environment 焦点环导入');
    need('J', t, '.width(24).height(24).padding(0).borderRadius(DESKTOP_RADIUS_XS).focusable(true)\n          .focusBox(desktopFocusBox()).focusOnTouch(false)', 'Environment 更多钮焦点环');
    exact('J', t, /focusBox\(desktopFocusBox\(\)\)/g, 1, 'Environment 焦点环');
    need('J', t, 'private handleKeys(event: KeyEvent): boolean', 'Environment 键盘不回退');
    need('J', t, 'if (event.keyCode === KeyCode.KEYCODE_ESCAPE)', 'Environment Escape 不回退');
    need('J', t, '.bindMenu(this.menuAnchor === DirectoryMenuAnchor.MORE, this.DirectoryMenu, this.moreMenuOptions())', 'Environment 菜单绑定不回退');
  }

  // ── K. DesktopRemoteConnection ──
  {
    const t = src.remote;
    need('K', t, "import { desktopFocusBox } from './DesktopFocus';", 'Remote 焦点环导入');
    exact('K', t, /focusBox\(desktopFocusBox\(\)\)/g, 3, 'Remote 焦点环');
    exact('K', t, /focusOnTouch\(false\)/g, 3, 'Remote focusOnTouch(false)');
    need('K', t, '.fontColor($r(\'sys.color.font_primary\')).focusBox(desktopFocusBox()).focusOnTouch(false)\n      .enabled(enabled).onClick(action)', 'Remote OutlineButton 焦点环不回退');
    // R51 F08：Remote 警告描边改 0.5 hairline 语义档 desktop_state_warn_border（次数锁 2，旧 warn_primary 实芯描边判红）。
    exact('K', t, /\.border\(\{ width: 0\.5, color: \$r\('app\.color\.desktop_state_warn_border'\) \}\)/g, 2, 'Remote 警告描边锚点不回退');
    if (t.includes("color: $r('app.color.desktop_state_warn_primary') }")) problems.push('[K] Remote 警告描边回退为旧 desktop_state_warn_primary');
    need('K', t, "this.OutlineButton($r('app.string.desktop_remote_connection_pairing_retry'), 'desktopRemoteConnectionPairRetry'", 'Remote 配对重试不回退');
  }

  // ── L. DesktopCuaPermissionSettings ──
  {
    const t = src.cua;
    need('L', t, "import { desktopFocusBox } from './DesktopFocus';", 'Cua 焦点环导入');
    exact('L', t, /focusBox\(desktopFocusBox\(\)\)/g, 4, 'Cua 焦点环');
    exact('L', t, /focusOnTouch\(false\)/g, 4, 'Cua focusOnTouch(false)');
    need('L', t, "Text(label).fontSize(Fs.COMPACT).fontColor($r('app.color.desktop_state_error_primary')).layoutWeight(1)", 'Cua 错误文本锚点不回退');
    need('L', t, ".key('desktopCuaPermission-' + permission)", 'Cua 权限按钮锚点不回退');
  }

  // ── M. DesktopAddModelProvider ──
  {
    const t = src.addProvider;
    need('M', t, "import { desktopFocusBox } from '../desktop/DesktopFocus';", 'AddProvider 焦点环导入');
    exact('M', t, /focusBox\(desktopFocusBox\(\)\)/g, 4, 'AddProvider 焦点环');
    exact('M', t, /focusOnTouch\(false\)/g, 4, 'AddProvider focusOnTouch(false)');
    need('M', t, '.accessibilitySelected(this.activeMode() === mode)', 'AddProvider 模式选中态不回退');
    need('M', t, ".key('desktopModelProviderAddCatalogSelect').id('desktopModelProviderAddCatalogSelect').width('100%').height(32)", 'AddProvider 目录选择钮锚点不回退');
    need('M', t, ".key('desktopModelProviderAddCancel').id('desktopModelProviderAddCancel')", 'AddProvider 取消钮锚点不回退');
  }

  // ── N. PiAiModelReasoning ──
  {
    const t = src.reasoning;
    need('N', t, "import { desktopFocusBox } from '../desktop/DesktopFocus';", 'Reasoning 焦点环导入');
    exact('N', t, /focusBox\(desktopFocusBox\(\)\)/g, 4, 'Reasoning 焦点环');
    exact('N', t, /focusOnTouch\(false\)/g, 4, 'Reasoning focusOnTouch(false)');
    need('N', t, ".key('desktopPiAiReasoningAdd-' + this.rowIndex).height(32).padding({ left: 10, right: 10 }).margin({ top: 4 })", 'Reasoning 添加钮布局锚点不回退');
    need('N', t, ".accessibilityText($r('app.string.desktop_model_reasoning_help'))", 'Reasoning 帮助钮读屏名不回退');
    need('N', t, ".accessibilityText($r('app.string.desktop_model_reasoning_remove', this.levelAt(index)))", 'Reasoning 移除钮读屏名不回退');
  }

  return problems;
}

function runMain() {
  const sources = load();
  const problems = judge(sources);
  if (problems.length === 0) {
    console.log('✓ 第 7 轮无障碍杂项检查通过（Timeline/账号/Provider/重试/目录/远程/权限/模型 14 个文件）');
    return 0;
  }
  for (const problem of problems) console.log(problem);
  console.log(`✗ 无障碍杂项检查失败：${problems.length} 项`);
  return 1;
}

if (process.argv.includes('--self-test')) {
  const sources = load();
  const mutations = [
    ['Ruler 层级丢保存周期说明', (s) => ({ ...s, ruler: s.ruler.replace('.accessibilityDescription(this.savedPeriodDescription(level))', '') }), /\[A\]/],
    ['Ruler 报告块丢动作名', (s) => ({ ...s, ruler: s.ruler.replace('.accessibilityText(this.blockAccessibilityText(block))', ".accessibilityText((block.report.progress[0] ?? '') + ' · ' + this.clockText(block.report.end))") }), /\[A\]/],
    ['Ruler 空态播报不去重', (s) => ({ ...s, ruler: s.ruler.replace('if (this.announcedEmpty) { return; }', '') }), /\[A\]/],
    ['Ruler 按钮丢焦点环', (s) => ({ ...s, ruler: s.ruler.replace('.focusBox(desktopFocusBox()).focusOnTouch(false)', '.focusOnTouch(false)') }), /\[A\]/],
    ['Ruler 表头丢分组名', (s) => ({ ...s, ruler: s.ruler.replace(".accessibilityGroup(false).accessibilityText($r('app.string.desktop_timeline_reports'))", '') }), /\[A\]/],
    ['Dock 移除失败不播报', (s) => ({ ...s, dock: s.dock.replace("event.textResourceAnnouncedForAccessibility = $r('app.string.desktop_timeline_dock_remove_failed');", '') }), /\[B\]/],
    ['Dock 移除钮丢焦点环', (s) => ({ ...s, dock: s.dock.replace('.focusBox(desktopFocusBox())', '') }), /\[B\]/],
    ['Priority 丢展开态', (s) => ({ ...s, priority: s.priority.replace('.accessibilitySelected(this.menuOpen)\n        ', '') }), /\[C\]/],
    ['Priority 丢 onAppear 监听', (s) => ({ ...s, priority: s.priority.replace('options.onAppear = (): void => { this.menuOpen = true; };\n    ', '') }), /\[C\]/],
    ['Help 丢焦点环', (s) => ({ ...s, help: s.help.replace('.focusBox(desktopFocusBox()).focusOnTouch(false)\n      ', '') }), /\[D\]/],
    ['Account 状态播报不去重', (s) => ({ ...s, account: s.account.replace('if (key === this.announcedStatus) { return; }', '') }), /\[E\]/],
    ['Account 外链失败不播报', (s) => ({ ...s, account: s.account.replace("this.announce($r('app.string.desktop_account_settings_open_failed'));", '') }), /\[E\]/],
    ['Account Info 钮丢焦点环', (s) => ({ ...s, account: s.account.replace('.focusBox(desktopFocusBox()).focusOnTouch(false)\n        .onClick((): void => { this.followLink(this.infoUrl, false); })', '.onClick((): void => { this.followLink(this.infoUrl, false); })') }), /\[E\]/],
    ['Removal 丢弹窗角色', (s) => ({ ...s, removal: s.removal.replace('.accessibilityRole(AccessibilityRoleType.ALERT_DIALOG)\n      ', '') }), /\[F\]/],
    ['Removal 错误播报不去重', (s) => ({ ...s, removal: s.removal.replace('if (key.length === 0 || key === this.announcedProblem) { return; }', '') }), /\[F\]/],
    ['Removal 取消钮丢焦点环', (s) => ({ ...s, removal: s.removal.replace('.focusBox(desktopFocusBox()).focusOnTouch(false)\n          .enabled(!this.busy).onClick((): void => { this.cancel(); })', '.enabled(!this.busy).onClick((): void => { this.cancel(); })') }), /\[F\]/],
    ['Discovery 丢弹窗角色', (s) => ({ ...s, discovery: s.discovery.replace('.accessibilityRole(AccessibilityRoleType.DIALOG)\n      ', '') }), /\[G\]/],
    ['Discovery 探测错误不播报', (s) => ({ ...s, discovery: s.discovery.replace("this.announce(this.probeError);", '') }), /\[G\]/],
    ['Discovery 搜索播报不去重', (s) => ({ ...s, discovery: s.discovery.replace('if (key === this.announcedSearch) { return; }', '') }), /\[G\]/],
    ['Discovery 下拉钮丢焦点环', (s) => ({ ...s, discovery: s.discovery.replace('.focusBox(desktopFocusBox()).focusOnTouch(false)\n            .enabled(this.visibleCandidates.length > 0)', '.enabled(this.visibleCandidates.length > 0)') }), /\[G\]/],
    ['Retry 字段错误未关联输入', (s) => ({ ...s, retry: s.retry.replace('.accessibilityDescription(this.fieldDescription(field.key))', '') }), /\[H\]/],
    ['Retry 校验播报不去重', (s) => ({ ...s, retry: s.retry.replace('if (key === this.announcedProblem) { return; }', '') }), /\[H\]/],
    ['Retry 失败播报不去重', (s) => ({ ...s, retry: s.retry.replace('if (this.failure === this.announcedFailure) { return; }', '') }), /\[H\]/],
    ['Retry 自定义码丢读屏名', (s) => ({ ...s, retry: s.retry.replace(".accessibilityText($r('app.string.desktop_model_retry_custom_code'))", '') }), /\[H\]/],
    ['Retry 按钮丢焦点环', (s) => ({ ...s, retry: s.retry.replace('.key(\'desktopRetryPolicyReload\').focusBox(desktopFocusBox()).focusOnTouch(false)', ".key('desktopRetryPolicyReload')") }), /\[H\]/],
    ['Directory 更多钮丢焦点环', (s) => ({ ...s, directory: s.directory.replace('.focusBox(desktopFocusBox()).focusOnTouch(false).enabled(!this.isDisabled())\n          .onHover((hovered: boolean): void => { this.moreHovered = hovered; })', '.focusOnTouch(false).enabled(!this.isDisabled())\n          .onHover((hovered: boolean): void => { this.moreHovered = hovered; })') }), /\[I\]/],
    ['Directory 隐藏分支漏 a11y 隐藏', (s) => ({ ...s, directory: s.directory.replace(".hitTestBehavior(this.showPrimary() ? HitTestMode.Default : HitTestMode.None)\n      .accessibilityLevel(this.showPrimary() ? 'auto' : 'no-hide-descendants')", ".hitTestBehavior(this.showPrimary() ? HitTestMode.Default : HitTestMode.None)") }), /\[I\]/],
    ['Environment 更多钮丢焦点环', (s) => ({ ...s, environment: s.environment.replace('.focusBox(desktopFocusBox()).focusOnTouch(false)', '') }), /\[J\]/],
    ['Remote 生成钮丢焦点环', (s) => ({ ...s, remote: s.remote.replace(".key('desktopRemoteConnectionGenerate').enabled(!this.waiting())\n          .focusBox(desktopFocusBox()).focusOnTouch(false)", ".key('desktopRemoteConnectionGenerate').enabled(!this.waiting())") }), /\[K\]/],
    ['Remote 警告描边回旧 warn_primary', (s) => ({ ...s, remote: s.remote.replace(".border({ width: 0.5, color: $r('app.color.desktop_state_warn_border') })", ".border({ width: 0.5, color: $r('app.color.desktop_state_warn_primary') })") }), /\[K\]/],
    ['Cua 应用钮丢焦点环', (s) => ({ ...s, cua: s.cua.replace('.focusBox(desktopFocusBox())', '') }), /\[L\]/],
    ['AddProvider 取消钮丢焦点环', (s) => ({ ...s, addProvider: s.addProvider.replace(/\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)\r?\n\s+\.enabled\(!this\.busy\(\)\)/, '.enabled(!this.busy())') }), /\[M\]/],
    ['Reasoning 帮助钮丢焦点环', (s) => ({ ...s, reasoning: s.reasoning.replace('.focusBox(desktopFocusBox())', '') }), /\[N\]/]
  ];
  let failed = 0;
  for (const [name, mutate, expected] of mutations) {
    let mutated;
    try { mutated = mutate(sources); } catch (error) { console.log(`  FAIL 自检异常 ${name}: ${error.message}`); failed++; continue; }
    if (Object.keys(sources).every((key) => mutated[key] === sources[key])) {
      console.log(`  FAIL 自检变异未命中：${name}`);
      failed++;
      continue;
    }
    const problems = judge(mutated);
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