#!/usr/bin/env node
/**
 * 门禁：会话 / 输入区无障碍收口（2026-12-17 第 6 轮任务 23）。
 *
 * 真源（随包 WebUI `dsh-core-0.3.0-rc.2+dshm.40`）：
 *  - 隐藏占位控件不参与焦点/读屏：Room 槽位（`conversation.input.permission` / `hero.agentPreset` /
 *    `input.plan` / `input.attachments` / `input.model` / `input.activity`）、空白会话标题、头部整域
 *    与正文整域被原版替换时，`Visibility.Hidden` 的占位后代必须 `.enabled(false)` / `.focusable(false)` /
 *    `.tabIndex(-1)` 并在点击回调用同一判据守卫；
 *  - 主要交互控件（视图页签、更多视图、hero 原版选项、加号、权限药丸、停止/发送、定时任务 chip、
 *    返回父会话、会话头工具钮、引用删除、历史修复重试等）接共享 `desktopFocusBox()` + `.focusOnTouch(false)`，
 *    保留 `accessibilityText` / `accessibilitySelected` / `accessibilityDescription`；
 *  - 输入区 notice / error：WebUI `InputBar.tsx:451-453` info notice 是 `role="status"`（polite），
 *    error 走 toast `role="alert"`（assertive）。SDK API 26 无 `accessibilityLiveRegion` 属性，沿用仓内
 *    `announceForAccessibility*` 动态事件：按「最终文本 + 级别」去重，同一内容不重复播报、消失后可重播；
 *  - TeamDisableDialog：`ALERT_DIALOG` 语义 + 物理 Escape（共享 `desktopDialogEscapeClose`），
 *    `teamSaving` 忙碌守卫，取消/ESC 只关闭不触发 `onTeamMode`，关闭后焦点回到可用输入区；
 *  - 权限药丸菜单（R259）：改由共享 `DesktopMenuRow` 构建，行勾选对应当前档（checked → selected）、
 *    行选择必须经 chooseFooterPermission(owner, version, preset) 的 canChoosePermission + consent 守卫；
 *    danger-full-access/auto 两风险档确认还需 agreed；无沙箱能力仅追加不可用后缀；外框圆角与 onDisappear 保留；
 *  - 旧行为不回退：原触摸点击 / hover 接线 / 长按菜单 / 提示展示与取消按钮 / 材质 / 性能守卫都在。
 *
 * 用法：
 *   node tools/check-conversation-a11y.mjs              # 主跑
 *   node tools/check-conversation-a11y.mjs --self-test  # 变异体自检（必须全部判红）
 *
 * 退出码：0 通过；1 判红；3 自检变异体未判红或锚点未命中。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PANE = 'entry/src/main/ets/desktop/DesktopConversationPane.ets';

/** 从锚点向后取一小段链式调用窗口（在下一个 `Button(` 之前截断，避免误认邻钮的 focusBox）。 */
function chain(text, anchor, limit = 1200) {
  const at = text.indexOf(anchor);
  if (at < 0) { return ''; }
  let end = Math.min(text.length, at + limit);
  const nextButton = text.indexOf('Button(', at + anchor.length);
  if (nextButton >= 0 && nextButton < end) { end = nextButton; }
  return text.slice(at, end);
}

/** 取锚点所在完整控件链：向前回到本控件的 `Button(` 起点，向后到下一个 `Button(` 之前。 */
function controlChain(text, anchor, limit = 1600) {
  const at = text.indexOf(anchor);
  if (at < 0) { return ''; }
  const buttonAt = text.lastIndexOf('Button(', at);
  const start = buttonAt >= 0 && at - buttonAt < 2600 ? buttonAt : Math.max(0, at - 900);
  let end = Math.min(text.length, at + limit);
  const nextButton = text.indexOf('Button(', at + anchor.length);
  if (nextButton >= 0 && nextButton < end) { end = nextButton; }
  return text.slice(start, end);
}

/** 精确截出会话头标题行：从标题簇 Row 起点到 `.headerBlank` 分支注释之前（不按定长截断）。 */
function headerBlock(text) {
  const startAnchor = 'Row({ space: this.compactHeader ? 8 : 10 }) {';
  const endAnchor = '// 空白会话走 .headerBlank';
  const start = text.indexOf(startAnchor);
  const end = text.indexOf(endAnchor, start + startAnchor.length);
  if (start < 0 || end < 0 || end <= start) { return ''; }
  return text.slice(start, end);
}

/** 取方法体：从 `signature` 起，到下一个 2 空格缩进的 `}` 结束（仓库门禁 sliceMethod 同款约定）。 */
function methodBody(text, prefix) {
  const start = text.indexOf(prefix);
  if (start < 0) { return ''; }
  const end = text.indexOf('\n  }', start);
  return end < 0 ? text.slice(start) : text.slice(start, end + 4);
}

/** 一组必须接 focusBox + focusOnTouch(false) 的控件锚点。 */
export const FOCUS_CONTROLS = [
  ['视图页签', '.key(key).height(26)'],
  ['更多视图', ".key('desktopConversationViewsMore')"],
  ['hero 原版选项', ".key('desktopHeroOriginalOptions')"],
  ['输入区加号', ".enabled(this.composerCommandsAvailable()).key('desktopComposerCommands')"],
  ['权限药丸', ".key('desktopComposerPermission')"],
  ['停止按钮', ".key('desktopComposerStop')"],
  ['发送/继续主按钮', ".key('desktopComposerSubmit')"],
  ['定时任务 chip', ".key('desktopSessionScheduleChip')"],
  ['返回父会话', ".key('desktopSubagentParent')"],
  ['Dock 提升到主区', ".key('desktopDockChatPromote')"],
  ['会话环境面板开关', '.key(SESSION_PANEL_TOGGLE_ID)'],
  ['文件面板', ".key('desktopWorkspaceFiles')"],
  ['时间线', ".key('desktopConversationTimeline')"],
  ['终端', 'Button(this.conversationCopy.terminal'],
  ['插件工具', ".key('desktopSessionPluginTools')"],
  ['旧 WebUI 打开', ".key('desktopOpenCompatSession')"],
  ['会话更多菜单', ".key('desktopSessionMore')"],
  ['右坞开关', ".key('desktopToggleRightDock')"],
  ['历史修复重试', ".key('desktopHistoryRepairRetry')"],
  ['引用删除', ".key('desktopDraftQuoteRemove-'"]
];

export function judge(src) {
  const problems = [];
  const need = (code, ok, msg) => { if (!ok) { problems.push(`[${code}] ${msg}`); } };
  const text = src.pane || '';

  // ---------- A. 共享能力导入 ----------
  need('IMP', /import \{ desktopFocusBox \} from '\.\/DesktopFocus';/.test(text),
    '未从共享 DesktopFocus 导入 desktopFocusBox');
  need('IMP', /import \{ accessibility \} from '@kit\.AccessibilityKit';/.test(text),
    '未导入 @kit.AccessibilityKit 的 accessibility');
  need('IMP', /import \{ desktopDialogEscapeClose \} from '\.\/DesktopDialogKeyboard';/.test(text),
    '未复用 DesktopDialogKeyboard 的 desktopDialogEscapeClose');

  // ---------- B. 隐藏占位控件不可聚焦 / 不可交互 ----------
  // 权限药丸：Hidden 时 enabled/focusable 关闭、tabIndex -1、点击回调同一守卫。
  const permission = controlChain(text, ".key('desktopComposerPermission')", 2000);
  need('HF', permission.includes(".enabled(!this.busy && !this.composerSeatReady('conversation.input.permission'))"),
    '隐藏权限药丸仍 enabled（应同时受 busy 与 seatReady 守卫）');
  need('HF', permission.includes(".focusable(!this.composerSeatReady('conversation.input.permission'))"),
    '隐藏权限药丸仍可聚焦（缺 focusable(!composerSeatReady)）');
  need('HF', permission.includes(".tabIndex(this.composerSeatReady('conversation.input.permission') ? -1 : 0)"),
    '隐藏权限药丸未从 Tab 序列排除（tabIndex 应为 -1）');
  need('HF', permission.includes("if (this.busy || this.composerSeatReady('conversation.input.permission')) { return; }"),
    '隐藏权限药丸点击回调缺少 seatReady 守卫');

  // 空白会话标题：Hidden 时不可聚焦、tabIndex -1，打开上下文菜单同判据。
  const title = chain(text, ".key('desktopConversationTitleMenu')", 1800);
  need('HF', title.includes('.focusable(!this.blankHeaderChrome() && (this.sessionTitleActions.length > 0 || this.hasSessionOpenInApp()))'),
    '空白会话标题仍可聚焦（focusable 未排除 blankHeaderChrome）');
  need('HF', title.includes('.tabIndex(this.blankHeaderChrome() ? -1 : 0)'),
    '空白会话标题未从 Tab 序列排除（tabIndex 未按 blankHeaderChrome 置 -1）');
  need('HF', text.includes("if (!owner || this.blankHeaderChrome() || this.snapshot?.sessionId !== owner"),
    '空白会话标题上下文菜单入口缺少 blankHeaderChrome 守卫');

  // Room 槽位容器（内部是子组件按钮，用 enabled + accessibilityLevel 收掉后代）。
  for (const [id, cond] of [
    ['conversation.hero.agentPreset', "!this.composerSeatReady('conversation.hero.agentPreset')"],
    ['conversation.input.plan', "this.composerPlanActive() && !this.composerSeatReady('conversation.input.plan')"],
    ['conversation.input.attachments', "!this.composerSeatReady('conversation.input.attachments')"],
    ['conversation.input.model', "!this.composerSeatReady('conversation.input.model')"],
    ['conversation.input.activity', "!this.composerSeatReady('conversation.input.activity')"]
  ]) {
    need('HF', text.includes(`.enabled(${cond})`),
      `占位槽 ${id} 未按原版接管条件禁用后代（缺 .enabled(${cond})）`);
    need('HF', text.includes(`.accessibilityLevel(this.composerSeatReady('${id}') ? 'no-hide-descendants' : 'auto')`) ||
      text.includes(`.accessibilityLevel(this.composerPlanActive() && !this.composerSeatReady('${id}') ?\n            'auto' : 'no-hide-descendants')`),
      `占位槽 ${id} 隐藏时未从无障碍树排除（缺 accessibilityLevel no-hide-descendants）`);
  }
  need('HF', text.includes('.enabled(!this.blankHeaderChrome())\n            .accessibilityLevel(this.blankHeaderChrome() ? \'no-hide-descendants\' : \'auto\')'),
    '头部 Agent 预设隐藏占位未禁用/隐藏后代');
  need('HF', (text.match(/\.enabled\(!this\.regionHeaderReplacesNative\(\)\)/g) || []).length >= 2,
    '头部整域被原版替换时，头部行与页签行隐藏占位未禁用后代');
  need('HF', text.includes('.enabled(!this.regionBodyReplacesNative())'),
    '正文整域被原版替换时，隐藏正文占位未禁用后代');

  // ---------- C. 主要交互控件 focusBox / focusOnTouch(false) / 语义 ----------
  for (const [label, anchor] of FOCUS_CONTROLS) {
    const block = controlChain(text, anchor);
    need('FOCUS', block.length > 0, `${label}：找不到锚点 ${anchor}`);
    if (block.length === 0) { continue; }
    need('FOCUS', block.includes('.focusBox(desktopFocusBox())'), `${label} 未接 .focusBox(desktopFocusBox())`);
    need('FOCUS', block.includes('.focusOnTouch(false)'), `${label} 缺 .focusOnTouch(false)`);
    need('FOCUS', !block.includes('.focusOnTouch(true)'), `${label} 不应使用 focusOnTouch(true)`);
  }
  // 两个发送取消钮（等待行 + notice 行）都要接环。
  const cancels = text.split(".key('desktopComposerSendCancel')").slice(1);
  need('FOCUS', cancels.length >= 2, '发送取消钮数量异常（期望 2 处）');
  for (let i = 0; i < cancels.length; i++) {
    need('FOCUS', cancels[i].slice(0, 300).includes('.focusBox(desktopFocusBox())'), `第 ${i + 1} 个发送取消钮未接 focusBox`);
  }

  // 无障碍语义：补权限药丸，其余既有语义不得被删。
  need('A11Y', permission.includes('.accessibilityText($r(\'app.string.composer_permission_chip\', this.permissionPillLabel()))'),
    '权限药丸缺 accessibilityText（权限：当前档）');
  need('A11Y', permission.includes('.accessibilityDescription(this.permissionPillDescription())'),
    '权限药丸缺 accessibilityDescription（当前档说明）');
  need('A11Y', permission.includes('.accessibilitySelected(this.permissionMenuOpen)'),
    '权限药丸缺 accessibilitySelected（菜单展开态）');
  need('A11Y', methodBody(text, 'private permissionPillDescription(').includes('.detail'),
    'permissionPillDescription 未取当前档 detail');
  const viewTab = chain(text, '.key(key).height(26)');
  need('A11Y', viewTab.includes('.accessibilityText(label).accessibilitySelected(this.showTrajectory === trajectory)'),
    '视图页签 accessibilityText/Selected 回退');
  for (const [label, needle] of [
    ['环境面板开关', '.accessibilitySelected(this.sessionPanelShown())'],
    ['文件面板', '.accessibilitySelected(this.filesOpen)'],
    ['时间线', '.accessibilitySelected(this.timelineOpen)'],
    ['终端', '.accessibilitySelected(this.terminalOpen)'],
    ['插件工具', '.accessibilitySelected(this.pluginToolsOpen)'],
    ['右坞', '.accessibilitySelected(this.rightDockOpen)'],
    ['定时任务 chip', '.accessibilityText(this.scheduleChipLabel())'],
    ['返回父会话', 'this.conversationCopy.backToParent'],
    ['会话更多', 'a11y_more_session_actions'],
    ['停止', "$r('app.string.desktop_chat_stop')"],
    ['发送', "$r('app.string.desktop_chat_send')"]
  ]) {
    need('A11Y', text.includes(needle), `${label} 无障碍名称/选中态回退（缺 ${needle}）`);
  }

  // ---------- D. 键盘激活 ----------
  const titleKey = methodBody(text, 'private sessionTitleContextKey(');
  need('KB', titleKey.includes('KeyCode.KEYCODE_ENTER') && titleKey.includes('KeyCode.KEYCODE_SPACE'),
    '会话标题键盘激活缺 Enter/Space（Button 语义）');
  need('KB', titleKey.includes('KeyCode.KEYCODE_MENU') && titleKey.includes('KeyCode.KEYCODE_F10'),
    '会话标题上下文菜单键（Menu / Shift+F10）回退');

  // ---------- E. TeamDisableDialog：ALERT_DIALOG + Escape + 忙碌守卫 ----------
  const teamDialog = methodBody(text, 'private TeamDisableDialog(');
  need('TEAM', teamDialog.includes('.accessibilityRole(AccessibilityRoleType.ALERT_DIALOG)'),
    'TeamDisableDialog 缺 ALERT_DIALOG 角色');
  need('TEAM', teamDialog.includes('.accessibilityText(this.conversationCopy.confirmDisableTeam)'),
    'TeamDisableDialog 缺 accessibilityText 标题');
  need('TEAM', teamDialog.includes('.focusable(true).onKeyEvent((event: KeyEvent): boolean => this.teamDisableDialogEscape(event))'),
    'TeamDisableDialog 根节点未接物理 Escape');
  const teamEscape = methodBody(text, 'private teamDisableDialogEscape(');
  need('TEAM', teamEscape.includes('desktopDialogEscapeClose(event') && teamEscape.includes('if (!this.teamSaving) { this.dismissTeamDialog(); }'),
    'teamDisableDialogEscape 未走共享 Escape 判据或缺少 teamSaving 守卫');
  need('TEAM', !/applyTeamMode|onTeamMode|chooseTeamMode/.test(teamEscape),
    'teamDisableDialogEscape 不得触发禁用/确认（只能关闭）');
  const dismiss = methodBody(text, 'private dismissTeamDialog(');
  need('TEAM', dismiss.includes('if (this.teamSaving) { return; }') && dismiss.includes('this.closeTeamDialog();'),
    'dismissTeamDialog 缺忙碌守卫或未关闭弹层');
  need('TEAM', !/applyTeamMode|onTeamMode|chooseTeamMode/.test(dismiss),
    'dismissTeamDialog 不得触发禁用确认');
  need('TEAM', dismiss.includes('this.focusComposer()') &&
    dismiss.includes("this.composerCardInteractive() && this.composerReady && this.snapshot?.sessionId === this.sessionId"),
    'dismissTeamDialog 关闭后未在仍可用时归还输入区焦点');
  need('TEAM', teamDialog.includes(".key('desktopTeamDisableCancel').defaultFocus(true)"),
    'TeamDisableDialog 默认焦点回退（取消钮 defaultFocus）');
  need('TEAM', teamDialog.includes(".onClick((): void => { this.dismissTeamDialog(); })"),
    'TeamDisableDialog 取消/关闭钮未走 dismissTeamDialog');
  need('TEAM', teamDialog.includes('.onClick((): void => { if (!this.teamSaving) { this.applyTeamMode(owner, false); } })'),
    'TeamDisableDialog 确认钮缺 teamSaving 防重复提交守卫');
  const applyTeam = methodBody(text, 'private async applyTeamMode(');
  need('TEAM', /if \(this\.teamSaving/.test(applyTeam), 'applyTeamMode 缺 teamSaving 防重入守卫');

  // ---------- F. 输入区 notice / error 动态播报 ----------
  for (const field of [
    "@Prop @Watch('composerNoticeChanged') sendNotice:",
    "@Prop @Watch('composerNoticeChanged') sendNoticeKey:",
    "@Prop @Watch('composerNoticeChanged') sendProblem:",
    "@Prop @Watch('composerNoticeChanged') commandError:",
    "@State @Watch('composerNoticeChanged') private paletteNotice:",
    "@State @Watch('composerNoticeChanged') private paletteNoticeKey:"
  ]) {
    need('LIVE', text.includes(field), `notice 源缺少 @Watch 接线：${field}`);
  }
  const changed = methodBody(text, 'private composerNoticeChanged(');
  need('LIVE', changed.includes('if (!this.composerNoticeVisible()) {') && changed.includes("this.announcedComposerNotice = '';"),
    'composerNoticeChanged 未在 notice 消失时清理去重签名');
  need('LIVE', changed.includes('const signature = (urgent ? \'1\' : \'0\') + \':\' + text;'),
    'composerNoticeChanged 未按「最终文本 + 级别」构造去重签名');
  need('LIVE', changed.includes('if (signature === this.announcedComposerNotice) { return; }'),
    'composerNoticeChanged 缺同值去重（可能重复朗读/刷屏）');
  need('LIVE', changed.includes('this.announceComposerNoticeText(text, urgent);'),
    'composerNoticeChanged 未触发动态播报');
  const announce = methodBody(text, 'private announceComposerNoticeText(');
  need('LIVE', announce.includes("'announceForAccessibility'") && announce.includes("'announceForAccessibilityNotInterrupt'"),
    'announceComposerNoticeText 未区分 assertive / polite 事件');
  need('LIVE', announce.includes('accessibility.sendAccessibilityEvent(event)') && announce.includes('event.textAnnouncedForAccessibility = text'),
    'announceComposerNoticeText 未发送 accessibility 播报事件');
  need('LIVE', /private composerNoticeUrgent\(\): boolean \{[\s\S]*this\.commandError[\s\S]*this\.snapshot\?\.error[\s\S]*this\.sendProblem/.test(text),
    'composerNoticeUrgent 未把 commandError / snapshot.error / sendProblem 视为 error 级');
  need('LIVE', (text.match(/this\.composerNoticeChanged\(\);/g) || []).length === 1,
    'composerNoticeChanged() 只允许在 onSnapshotChanged 中调用一次（禁止在 build / 每帧调用）');
  const snapshotCall = text.indexOf('this.composerNoticeChanged();');
  const earlyReturn = text.indexOf('if (sameSession && !liveChanged && count === this.messageCount');
  need('LIVE', snapshotCall > 0 && earlyReturn > snapshotCall,
    'onSnapshotChanged 中 composerNoticeChanged() 必须在早退之前调用（snapshot.error 变化不重绘也要播报）');
  const switchAt = text.indexOf('if (!sameSession) {');
  const switchClose = switchAt < 0 ? -1 : text.indexOf('\n    }', switchAt);
  const switchBlock = switchAt < 0 ? '' : text.slice(switchAt, switchClose < 0 ? switchAt + 800 : switchClose);
  need('LIVE', switchBlock.includes("this.announcedComposerNotice = '';") &&
    switchBlock.includes('this.inputOverlayNativeRevision++;'),
    '换会话时未重置 announcedComposerNotice（新会话同文提示可重播）');
  const noticeKeyAt = text.indexOf(".key('desktopComposerSendNotice')");
  const noticeNeighborhood = noticeKeyAt < 0 ? '' : text.slice(Math.max(0, noticeKeyAt - 1400), noticeKeyAt + 900);
  need('LIVE', noticeNeighborhood.includes('.accessibilityGroup(true)'),
    'notice 视觉 pill 未合并为单个无障碍节点（accessibilityGroup(true)）');
  need('LIVE', text.includes(".key('desktopComposerSendProblem')"),
    'sendProblem 展示回退');

  // ---------- G. 旧行为不回退 ----------
  const addButton = controlChain(text, ".enabled(this.composerCommandsAvailable()).key('desktopComposerCommands')", 1600);
  need('REG', addButton.includes(".accessibilityText($r('app.string.desktop_composer_commands'))"),
    '加号钮无障碍名称回退');
  need('REG', addButton.includes(".accessibilitySelected(this.launcherAnchored())"),
    '加号钮展开态语义回退（应与 bindPopup 同用 launcherAnchored()，覆盖主菜单与二级 model/permission）');
  // 加号钮锚点语义真源：主菜单与二级 model/permission 共用锚点，二级仅在从加号主菜单进入时成立。
  need('REG', methodBody(text, 'private launcherAnchored(').includes('this.launcherPopupOpen() || this.launcherChoiceOpen()'),
    'launcherAnchored 未合并 launcherPopupOpen() 与 launcherChoiceOpen() 真实状态');
  need('REG', methodBody(text, 'private launcherPopupOpen(').includes("this.palette === 'commands' && this.commandLauncherDraft !== undefined"),
    'launcherPopupOpen 未以 commands 面板 + launcher 草稿判定加号主菜单展开');
  need('REG', methodBody(text, 'private launcherChoiceOpen(').includes("this.launcherChoiceSource && (this.palette === 'model' || this.palette === 'permission')"),
    'launcherChoiceOpen 未以 launcherChoiceSource 限定 model/permission 二级面板');
  need('REG', methodBody(text, 'private openChoice(').includes('const fromLauncher: boolean = this.launcherPopupOpen();') &&
    methodBody(text, 'private openChoice(').includes("this.launcherChoiceSource = fromLauncher && (kind === 'model' || kind === 'permission');"),
    'openChoice 未仅在从加号主菜单进入时标记 launcherChoiceSource（仅 model/permission）');
  const submit = controlChain(text, ".key('desktopComposerSubmit')", 2400);
  need('REG', submit.includes('this.handleSend()') && submit.includes('this.stopFromComposer()'),
    '发送/停止/继续点击行为回退');
  need('REG', submit.includes('.enabled(!this.primaryDisabled())'), '发送钮禁用条件回退');
  need('REG', permission.includes('this.permissionMenuOpen = !this.permissionMenuOpen;'),
    '权限药丸触摸展开行为回退');
  need('REG', permission.includes('.bindMenu(this.permissionMenuOpen, this.permissionMenuItems(), this.permissionMenuOptions())'),
    '权限药丸菜单绑定回退');
  need('REG', controlChain(text, ".key('desktopComposerStop')").includes('this.stopFromComposer()'),
    '停止钮点击行为回退');
  need('REG', controlChain(text, ".key('desktopSessionScheduleChip')").includes('this.onScheduleTask(taskId)'),
    '定时任务 chip 点击行为回退');
  need('REG', controlChain(text, ".key('desktopSubagentParent')").includes('this.onSubagentParent(child)'),
    '返回父会话点击行为回退');
  for (const call of ['this.onFiles', 'this.onTimeline', 'this.onTerminal', 'this.togglePluginTools()', 'this.onWeb',
    'this.onRightDock', 'this.onOpenMain']) {
    need('REG', text.includes(call), `会话头工具钮点击回调回退（缺 ${call}）`);
  }
  // hover 接线（check-composer-hover 的同一组判据）不回退。
  for (const [id, token] of [
    ['heroOptions', "desktop_surface_hover"],
    ['composerPermission', "desktop_surface_hover"],
    ['composerAdd', "desktop_surface_hover_solid"]
  ]) {
    need('REG', text.includes(`controlHover('${id}'`), `受控 hover 接线回退：controlHover('${id}')`);
    need('REG', text.includes(`hoveredControl === '${id}'`), `受控 hover 底色条件回退：${id}`);
    need('REG', text.includes(token), `受控 hover 令牌回退：${token}`);
  }
  need('REG', text.includes('.hoverEffect(HoverEffect.None)') && text.includes('controlHover(\'composerPermission\''),
    'hoverEffect(HoverEffect.None) 回退');
  // 会话标题右键/长按菜单保留。
  need('REG', text.includes('.onMouse((event: MouseEvent): void => { this.sessionTitleContextMouse(event); })') &&
    text.includes('.onKeyPreIme((event: KeyEvent): boolean => this.sessionTitleContextKey(event))') &&
    text.includes('LongPressGesture({ duration: 420 })'),
    '会话标题右键/键盘/长按菜单回退');
  // 材质与性能守卫保留。
  need('REG', text.includes('dialogMaterial()'), 'dialogMaterial() 材质调用被删/改');
  need('REG', text.includes('private transcriptDisclosure(') && text.includes('private sessionSummaryById(') &&
    text.includes('this.sessionTitleContextOwner !== \'\''),
    '任务 2/15 性能守卫或标题菜单状态回退');

  // ---------- H. TeamDisableDialog PF-17：warning 图标 / 结构间距 / 28 关闭钮 / 36 高 outline+primary ----------
  need('PF17', text.includes('const TEAM_DIALOG_TITLE_LINE: number = 24;') &&
    text.includes('const TEAM_DIALOG_BODY_LINE: number = 22;'),
    'TeamDisableDialog 行高常量回退（WebUI Modal .title 16/24、正文与按钮 14/22）');
  need('PF17', teamDialog.includes("Image($r('app.media.dsh_permission_warning_outline')).width(18).height(18)") &&
    teamDialog.includes(".margin({ top: 3 }).supportSvg2(true).draggable(false)\n              .colorFilter($r('app.color.desktop_state_warn_primary')).accessibilityLevel('no')"),
    'TeamDisableDialog warning 标题缺 18px 琥珀图标（state-warn-primary、顶距 3、装饰性）');
  need('PF17', teamDialog.includes('Text(this.conversationCopy.confirmDisableTeam).fontSize(Fs.TITLE_S).lineHeight(TEAM_DIALOG_TITLE_LINE)'),
    'TeamDisableDialog 标题回退（应为 16/24/500）');
  need('PF17', teamDialog.includes('Column({ space: 20 }) {') && teamDialog.includes('Column({ space: 12 }) {') &&
    teamDialog.includes('.padding({ left: 24, right: 24, top: 22 })') &&
    teamDialog.includes('.padding({ left: 24, right: 24 })') &&
    teamDialog.includes('.key(\'desktopTeamDisableDialog\').width(\'100%\').padding({ bottom: 24 })'),
    'TeamDisableDialog 结构间距偏离 Modal（content↔footer 20 / header 22·24·12 / footer 左右 24 / 卡片底 24）');
  need('PF17', teamDialog.includes('.width(28).height(28).padding(0).borderRadius(Radius.S)'),
    'TeamDisableDialog 关闭钮回退（应为 28×28、radius-sm）');
  need('PF17', teamDialog.includes('.backgroundColor(this.teamCloseHover && !this.teamSaving ?\n              $r(\'app.color.desktop_surface_hover\') : Color.Transparent)'),
    'TeamDisableDialog 关闭钮缺 hover interactive-bg-hover');
  need('PF17', (teamDialog.match(/Button\(\{ type: ButtonType\.Normal, buttonStyle: ButtonStyleMode\.NORMAL \}\)/g) || []).length === 2,
    'TeamDisableDialog 取消/确认应均为 ButtonType.Normal + ButtonStyleMode.NORMAL（对齐 WebUI outline/primary）');
  need('PF17', (teamDialog.match(/\.height\(36\)\.padding\(\{ left: 14, right: 14, top: 0, bottom: 0 \}\)\.borderRadius\(Radius\.M\)/g) || []).length === 2,
    'TeamDisableDialog 两按钮应显式高 36、r12、左右内距 14（Button.module.css .md/.button）');
  need('PF17', teamDialog.includes('.border({ width: 0.5, radius: Radius.M, color: $r(\'app.color.desktop_hairline_l3\') })'),
    'TeamDisableDialog 取消钮缺 outline 0.5px border-l3 内描边');
  need('PF17', teamDialog.includes('.backgroundColor(this.teamConfirmHover && !this.teamSaving ?\n            $r(\'app.color.desktop_approval_primary_hover\') : $r(\'app.color.desktop_surface_label_primary\'))'),
    'TeamDisableDialog 确认钮缺 primary 填充/primary-hover（button-primary-fill/hover）');
  need('PF17', teamDialog.includes('.fontColor($r(\'app.color.desktop_surface_label_primary_foreground\'))'),
    'TeamDisableDialog 确认钮缺 label-primary-foreground 墨色');
  need('PF17', (teamDialog.match(/\.hoverEffect\(HoverEffect\.None\)/g) || []).length >= 3 &&
    teamDialog.includes('this.teamCancelHover') && teamDialog.includes('this.teamConfirmHover'),
    'TeamDisableDialog 关闭/取消/确认缺受控 hover 态（禁用默认 HoverEffect.Auto）');
  need('PF17', (teamDialog.match(/\.fontColor\(\$r\('sys\.color\.font_secondary'\)\)/g) || []).length >= 2,
    'TeamDisableDialog 两段正文应同为 14/22 label-secondary（TeamDisableConfirmation.module.css .copy）');
  const teamClose = methodBody(text, 'private closeTeamDialog(');
  const teamOpen = methodBody(text, 'private async confirmTeamDisable(');
  need('PF17', teamClose.includes('this.teamCloseHover = false;') && teamClose.includes('this.teamCancelHover = false;') &&
    teamClose.includes('this.teamConfirmHover = false;'),
    'TeamDisableDialog 关闭时未复位按钮 hover 态');
  need('PF17', teamOpen.includes('this.teamCloseHover = false;') && teamOpen.includes('this.teamCancelHover = false;') &&
    teamOpen.includes('this.teamConfirmHover = false;'),
    'TeamDisableDialog 消失回调未复位按钮 hover 态');
  need('PF17', teamDialog.includes('.enabled(!this.teamSaving).opacity(this.teamSaving ? 0.4 : 1)') &&
    teamDialog.includes('.opacity(this.teamSaving ? 0.4 : 1)'),
    'TeamDisableDialog 忙碌禁用未按 Button.module.css :disabled opacity 0.4 呈现');

  // ---------- I. 会话头窄宽度响应（R7-5 #15）：断点 460，仅 headerActions gap 10→8，其余内距不压 ----------
  need('HEAD', text.includes('Row({ space: this.compactHeader ? 8 : 10 })') &&
    !text.includes('this.compactHeader ? 4 : 10'),
    '会话头窄宽标题簇 gap 回退（应仅 ≤460 时 10→8，禁止压到 4）');
  need('HEAD', /top: 10, bottom: this\.blankHeaderChrome\(\) \? 0 : 10,[\s\S]{0,220}left: 20, right: 28/.test(text) &&
    !text.includes('left: this.compactHeader ? 8 : 20'),
    '会话头内距回退（WebUI .header 固定 left 20 / right 28，禁止窄宽压到 8）');
  // WebUI .titleCluster gap 10（≤460 为 8），.headerUtilities margin-left 20；原生共用外层 Row gap：
  // 有预设时补 20 - gap，无预设时保留空 headerActions 的 gap 再补 20（R391）。
  const header = headerBlock(text);
  need('HEAD', header.length > 0, '会话头标题行锚点缺失，无法校验工具组 margin-left');
  need('HEAD', header.includes('        .margin({ left: this.showAgentPreset() ? 20 - (this.compactHeader ? 8 : 10) :\n          (this.compactHeader ? 8 : 10) + 20 })') &&
    !header.includes('.margin({ left: 10 })') && !header.includes('this.compactHeader ? 16 : 10'),
    '会话头工具组 margin-left 回退（WebUI headerUtilities margin-left 20 = gap 10 + 10，禁止窄宽改成 16）');
  need('HEAD', text.includes(".key('desktopConversationTabs').height(25).width('100%').padding({ left: 28 })") &&
    !text.includes('this.compactHeader ? 8 : 28'),
    '会话头页签行内距回退（WebUI .header 20 + .tabs 8 = 28，窄宽不变）');
  need('HEAD', text.includes('this.compactHeader = this.paneWidth <= 460;') && !text.includes('this.paneWidth < 500'),
    '会话头窄宽断点回退（WebUI @container max-width:460px）');
  need('HEAD', text.includes('.constraintSize({ maxWidth: this.compactHeader ? 85 : 180 })'),
    '会话头预设胶囊窄宽 maxWidth 回退（仅允许胶囊按 460 收窄）');
  need('HEAD', text.includes('ConversationRoot.module.css:178'),
    '会话头窄宽真源注释缺失（ConversationRoot.module.css:178 @container）');

  // ---------- I2. 会话头页签行 / More / 面包屑静态态（r634-header，WebUI ConversationRoot.module.css） ----------
  const tabsRow = methodBody(text, 'private ConversationTabs(');
  const viewTabBody = methodBody(text, 'private ViewTab(');
  need('HEAD', tabsRow.includes('Row({ space: 20 }) {') && tabsRow.includes('Row({ space: 32 }) {') &&
    (tabsRow.match(/\.alignItems\(VerticalAlign\.Top\)/g) || []).length >= 2,
    '页签行列间距回退（.tabs 20 / .viewTabs 32，均顶部对齐）');
  need('HEAD', viewTabBody.includes("$r('app.color.desktop_surface_label_tertiary')") &&
    !viewTabBody.includes('sys.color.font_tertiary') &&
    viewTabBody.includes('.height(26).padding({ bottom: 8 })') &&
    viewTabBody.includes('radius: { bottomLeft: 2, bottomRight: 2 }'),
    '页签静态态回退（未激活 label-tertiary；下划线应在文字底边、圆角 2）');
  const viewsMore = controlChain(text, ".key('desktopConversationViewsMore')");
  need('HEAD', viewsMore.includes('this.trajectoryInMenu() && this.showTrajectory ?\n' +
      "              $r('app.color.desktop_state_business_primary') : $r('app.color.desktop_surface_label_secondary')"),
    '更多视图图标色回退（label-secondary / 菜单内含当前轨迹视图时 state-business-primary）');
  need('HEAD', viewsMore.includes('.hoverEffect(HoverEffect.None)') &&
    viewsMore.includes("this.viewMenuOpen || (this.hoverPointer && this.hoveredControl === 'headerViewsMore') ?\n" +
      "            $r('app.color.desktop_surface_hover') : Color.Transparent") &&
    viewsMore.includes(".onHover((hovered: boolean): void => { this.controlHover('headerViewsMore', hovered); })"),
    '更多视图缺 hover/open 受控铺底（interactive-bg-hover）');
  need('HEAD', viewsMore.includes('.bindMenu(this.viewMenuOpen, this.viewMenu(), this.viewMenuOptions())') &&
    viewsMore.includes('this.viewMenuOpen = !this.viewMenuOpen;') &&
    methodBody(text, 'private viewMenuOptions(').includes('options.onDisappear = (): void => { if (this.viewMenuOpen) { this.viewMenuOpen = false; } };') &&
    methodBody(text, 'private selectView(').includes('this.viewMenuOpen = false;'),
    '更多视图受控菜单回退（aria-expanded 打开态 / 关闭复位）');
  need('HEAD', methodBody(text, 'private onSnapshotChanged(').includes(
    '      this.showTrajectory = this.developerTools && this.preferredTrajectory(id);\n      this.viewMenuOpen = false;\n'),
    '更多视图展开态未在切换会话时复位（onSnapshotChanged）');
  need('HEAD', methodBody(text, 'private codingToolsChanged(').includes(
    'if (!this.developerTools) { this.viewMenuOpen = false; }'),
    '更多视图展开态未在关闭开发者工具时复位（codingToolsChanged）');
  const crumb = controlChain(text, ".key('desktopSubagentParent')");
  need('HEAD', crumb.includes('Text(this.subagentParentTitle()).fontSize(Fs.SECONDARY).lineHeight(20)') &&
    crumb.includes("$r('app.color.desktop_surface_label_tertiary')") &&
    crumb.includes('.borderRadius(Radius.M)') && crumb.includes('.padding({ left: 8, right: 8 })') &&
    crumb.includes(".onHover((hovered: boolean): void => { this.controlHover('subagentParentCrumb', hovered); })"),
    '父会话面包屑静态态回退（14/20 label-tertiary、r12、8 内距、受控 hover）');
  need('HEAD', text.includes("Text(this.title).fontSize(Fs.SECONDARY).fontWeight(FontWeight.Medium).lineHeight(20)\n" +
    "            .fontColor($r('app.color.desktop_surface_label_primary')).maxLines(1)"),
    '当前会话标题未用 label-primary 令牌');

  // ---------- J. 性能/窄状态不回退（R8-3 / R9-4 仅校验存在性，不改其逻辑） ----------
  need('PERF', text.includes("@Prop @Watch('onLiveSnapshotChanged') live: DesktopConversationLiveSnapshot | undefined = undefined;") &&
    text.includes('TAIL_FOLLOW_MIN_INTERVAL_MS') && text.includes('desktopTranscriptRowsIncremental(this.transcriptRowsState') &&
    text.includes('this.transcriptRowsState = undefined;'),
    'R8-3 窄状态快照 / tail-follow 或 R9-4 transcript 增量检查点被回退');

  // ---------- K. 本轮 model/permission 防误发守卫（空选择 / 加载 / 风险态 / 长按重复） ----------
  const enter = methodBody(text, 'private submitComposerEnter(');
  const mpAt = enter.indexOf("    if (this.palette === 'model' || this.palette === 'permission') {");
  const mpEnd = enter.indexOf("    if ((this.palette === 'reference'", mpAt);
  const mp = mpAt < 0 || mpEnd < 0 ? '' : enter.slice(mpAt, mpEnd);
  need('MISFIRE', mp.includes('if (repeat || this.riskPreset || this.paletteChoiceLoading()) { return; }') &&
    mp.includes('const choiceRows = this.paletteRows();') && mp.includes('if (choiceRows.length === 0) { return; }') &&
    mp.includes('const choice = this.validPaletteRow(choiceRows, this.highlight);') &&
    mp.includes('if (choice !== undefined) { this.pickPalette(choice.id); }') && mp.includes('      return;\n    }') &&
    !/handleSend|onSteerQueue/.test(mp),
    'model/permission 分支缺 repeat/风险/加载/空选择守卫或未隔离发送');
  need('MISFIRE', enter.includes("    if ((this.palette === 'reference' && this.referenceLoading) ||") &&
    enter.includes("(this.palette === 'commands' && this.query.length > 0 && this.commandSearchLoading)) { return; }") &&
    enter.includes('else if (!repeat && accelerated && this.canSteerQueue())') &&
    enter.includes('else if (!repeat && this.hasDraft()) { this.handleSend(accelerated); }'),
    'submitComposerEnter 非面板分支缺加载守卫或长按 repeat 未拦截发送/入队');
  const submitted = methodBody(text, 'private composerSubmitted(');
  need('MISFIRE', submitted.includes("if (this.riskPreset || this.palette === 'model' || this.palette === 'permission') { return; }") &&
    submitted.includes('!this.composerComposing() && this.composerPreeditEnterKey === 0 && this.composerEnterPresses.size === 0 &&') &&
    submitted.includes('this.hasDraft()) { this.handleSend(); }'),
    'composerSubmitted 缺风险态/model/permission/组合与长按输入守卫');

  // ---------- L. 权限药丸菜单切共享 DesktopMenuRow（R259）：新勾选 / owner+version 路径 / consent+agreed ----------
  need('PERM', /import \{ DesktopMenuRow \} from '\.\/DesktopMenuList';/.test(text),
    '未从共享 DesktopMenuList 导入 DesktopMenuRow');
  const permItems = methodBody(text, 'private permissionMenuItems(');
  need('PERM', text.includes('@Builder\n  private permissionMenuItems() {') && permItems.includes('Menu() {'),
    'permissionMenuItems 未保持 @Builder 菜单体（Menu()）');
  need('PERM', permItems.includes('ForEach(this.snapshot?.permissions ?? []') &&
    permItems.includes("this.permissionMenuRow(row, this.snapshot?.sessionId ?? '', this.snapshot?.permissionCatalogVersion ?? -1,\n          this.snapshot?.permission ?? '')") &&
    permItems.includes('.width(this.permissionMenuWidth())') && !permItems.includes('MenuElement'),
    '权限菜单未以快照 permissions 逐行构建共享 MenuRow（owner/version/current 应随快照捕获）');
  const permRow = methodBody(text, 'private permissionMenuRow(');
  need('PERM', permRow.includes('DesktopMenuRow({') &&
    permRow.includes('label: this.permissionMenuRowLabel(row),') &&
    permRow.includes('icon: this.permissionMenuGlyph(row.value),') &&
    permRow.includes('reserveIcon: this.permissionMenuReserveIcon(),') &&
    permRow.includes('badge: this.permissionMenuBadge(row.value),') &&
    permRow.includes("rowId: 'desktopComposerPermissionItem-' + row.value,"),
    '权限菜单行未走共享 DesktopMenuRow（label/icon/badge/rowId 接线回退）');
  need('PERM', permRow.includes('checked: row.value === current,'),
    '权限菜单行勾选未对应当前档（checked 应为 row.value === current，读屏 selected 依赖该勾选态）');
  need('PERM', permRow.includes('onChoose: (): void => { this.chooseFooterPermission(owner, version, row.value); }') &&
    !permRow.includes('this.onPermission(') && !permItems.includes('this.onPermission('),
    '权限菜单选择绕过 chooseFooterPermission(owner, version, row.value)（直接 onPermission 会跳过 canChoosePermission/consent）');
  const permRowLabel = methodBody(text, 'private permissionMenuRowLabel(');
  need('PERM', permRowLabel.includes('(this.permissionLabel(row.value, row.title) || row.title) +') &&
    permRowLabel.includes("(desktopWorkspaceWriteUnavailable(row.value) ? this.permissionUnavailableSuffix() : '')") &&
    !permRow.includes('✓') && !permItems.includes('✓'),
    '权限菜单行文案回退（无沙箱能力时只应追加不可用后缀，勾选不再用 ✓ 前缀）');
  const consent = methodBody(text, 'private requiresPermissionConsent(');
  need('PERM', consent.includes("preset === 'danger-full-access' || preset === 'auto'"),
    '两风险档 consent 判据回退（danger-full-access / auto 必须都需确认）');
  const choose = methodBody(text, 'private chooseFooterPermission(');
  const canAt = choose.indexOf('if (!this.canChoosePermission(owner, version, preset)) { return; }');
  const consentAt = choose.indexOf('if (!this.requiresPermissionConsent(preset)) { this.onPermission(preset); return; }');
  need('PERM', choose.includes('this.permissionMenuOpen = false;') && canAt >= 0 && consentAt > canAt &&
    choose.split('this.onPermission(').length === 2 &&
    choose.includes('this.footerPermissionOwner = owner;') && choose.includes('this.footerPermissionVersion = version;') &&
    choose.indexOf('this.footerPermissionOwner = owner;') > consentAt &&
    choose.indexOf('this.riskPreset = preset;') > consentAt && choose.includes("this.palette = 'permission';"),
    'chooseFooterPermission 守卫顺序回退（先 canChoosePermission，风险档转确认且保留 owner/version，不得直发 onPermission）');
  const pick = methodBody(text, 'private async pickPalette(');
  const agreedAt = pick.indexOf("this.footerPermissionOwner === session && id === 'confirm' && this.agreed &&");
  const confirmGuardAt = pick.indexOf('this.canChoosePermission(this.footerPermissionOwner, this.footerPermissionVersion, preset))');
  const confirmApplyAt = pick.indexOf('this.closePalette();\n        this.onPermission(preset);', Math.max(0, agreedAt));
  need('PERM', agreedAt >= 0 && confirmGuardAt > agreedAt && confirmApplyAt > confirmGuardAt,
    '风险档确认路径缺 agreed + canChoosePermission 守卫（两风险档确认必须勾选同意后仍过 owner/version 校验）');
  const permOptions = methodBody(text, 'private permissionMenuOptions(');
  need('PERM', permOptions.includes('desktopMenuOptions(this.menuOptions?.placement ?? Placement.TopLeft, DESKTOP_RADIUS_LG)') &&
    permOptions.includes('options.onDisappear = (): void => { this.permissionMenuOpen = false; };'),
    '权限菜单外框圆角或 onDisappear 收起回退');

  return problems;
}

function main() {
  const panePath = join(ROOT, PANE);
  if (!existsSync(panePath)) {
    console.error(`缺失源文件：${PANE}`);
    process.exit(3);
  }
  const source = readFileSync(panePath, 'utf8').replaceAll('\r', '');
  const problems = judge({ pane: source });
  if (problems.length > 0) {
    for (const p of problems) { console.error(`❌ ${p}`); }
    process.exit(1);
  }
  console.log(`Conversation a11y checks passed (${FOCUS_CONTROLS.length + 14} controls/invariants).`);
  if (!process.argv.includes('--self-test')) { return; }

  const mutations = [
    {
      name: '隐藏权限药丸仍可聚焦',
      mutate: s => s.replace(".focusable(!this.composerSeatReady('conversation.input.permission'))", '.focusable(true)'),
      expect: /隐藏权限药丸仍可聚焦/
    },
    {
      name: '隐藏权限药丸未从 Tab 排除',
      mutate: s => s.replace(".tabIndex(this.composerSeatReady('conversation.input.permission') ? -1 : 0)", '.tabIndex(0)'),
      expect: /隐藏权限药丸未从 Tab 序列排除/
    },
    {
      name: '空白会话标题仍可聚焦',
      mutate: s => s.replace('.focusable(!this.blankHeaderChrome() && (this.sessionTitleActions.length > 0 || this.hasSessionOpenInApp()))', '.focusable(true)'),
      expect: /空白会话标题仍可聚焦/
    },
    {
      name: '模型隐藏槽位未禁用后代',
      mutate: s => s.replace(".enabled(!this.composerSeatReady('conversation.input.model'))", '.enabled(true)'),
      expect: /conversation\.input\.model 未按原版接管条件禁用后代/
    },
    {
      name: '发送按钮缺 focusBox',
      mutate: s => s.replace("this.composerSendMaterial) : undefined)\n                .focusOnTouch(false).focusBox(desktopFocusBox())", 'this.composerSendMaterial) : undefined)\n                .focusOnTouch(false)'),
      expect: /发送\/继续主按钮 未接 \.focusBox/
    },
    {
      name: '权限药丸缺无障碍名称',
      mutate: s => s.replace(".accessibilityText($r('app.string.composer_permission_chip', this.permissionPillLabel()))", ".accessibilityText('')"),
      expect: /权限药丸缺 accessibilityText/
    },
    {
      name: '标题缺 Enter/Space 键盘激活',
      mutate: s => s.replace("event.keyCode === KeyCode.KEYCODE_SPACE", 'event.keyCode === -1'),
      expect: /会话标题键盘激活缺 Enter\/Space/
    },
    {
      name: 'notice 缺同值去重',
      mutate: s => s.replace("if (signature === this.announcedComposerNotice) { return; }", ''),
      expect: /composerNoticeChanged 缺同值去重/
    },
    {
      name: '换会话缺 announcedComposerNotice 重置',
      mutate: s => s.replace("      this.announcedComposerNotice = '';\n      this.resetInputRightPlaceholder();",
        '      this.resetInputRightPlaceholder();'),
      expect: /换会话时未重置 announcedComposerNotice/
    },
    {
      name: 'notice 缺 watched error 源',
      mutate: s => s.replace("@Prop @Watch('composerNoticeChanged') commandError:", '@Prop commandError:'),
      expect: /notice 源缺少 @Watch 接线/
    },
    {
      name: 'notice 在早退之后检查',
      mutate: s => {
        const call = '    // snapshot.error 等错误不挂在独立 @Prop 上，随快照刷新统一检查一次动态播报（内部按文本去重）。\n    this.composerNoticeChanged();\n';
        const moved = s.replace(call, '');
        const anchor = '    this.scheduleTailFollow();\n  }\n';
        return moved.replace(anchor, '    this.composerNoticeChanged();\n' + anchor);
      },
      expect: /onSnapshotChanged 中 composerNoticeChanged\(\) 必须在早退之前调用/
    },
    {
      name: 'TeamDisableDialog 缺 ALERT_DIALOG',
      mutate: s => s.replace('.accessibilityRole(AccessibilityRoleType.ALERT_DIALOG)', ''),
      expect: /TeamDisableDialog 缺 ALERT_DIALOG 角色/
    },
    {
      name: 'TeamDisable Escape 触发禁用',
      mutate: s => s.replace('if (!this.teamSaving) { this.dismissTeamDialog(); }',
        'if (!this.teamSaving) { this.applyTeamMode(owner, false); }'),
      expect: /不得触发禁用|teamDisableDialogEscape 未走共享 Escape/
    },
    {
      name: 'TeamDisable 确认缺防重入',
      mutate: s => s.replace('.onClick((): void => { if (!this.teamSaving) { this.applyTeamMode(owner, false); } })',
        '.onClick((): void => { this.applyTeamMode(owner, false); })'),
      expect: /确认钮缺 teamSaving 防重复提交守卫/
    },
    {
      name: 'TeamDisable 关闭不归还焦点',
      mutate: s => s.replace('this.focusComposer();\n      }\n    }, 0);', '}\n    }, 0);'),
      expect: /关闭后未在仍可用时归还输入区焦点/
    },
    {
      name: '旧行为回退：权限药丸不展开',
      mutate: s => s.replace('this.permissionMenuOpen = !this.permissionMenuOpen;', ''),
      expect: /权限药丸触摸展开行为回退/
    },
    {
      name: '旧行为回退：加号钮展开态仅认主菜单',
      mutate: s => s.replace('.accessibilitySelected(this.launcherAnchored())',
        '.accessibilitySelected(this.launcherPopupOpen())'),
      expect: /加号钮展开态语义回退/
    },
    {
      name: '加号锚点漏掉二级 panel',
      mutate: s => s.replace('return this.launcherPopupOpen() || this.launcherChoiceOpen();',
        'return this.launcherPopupOpen();'),
      expect: /launcherAnchored 未合并/
    },
    {
      name: 'launcherChoiceOpen 未限定来源',
      mutate: s => s.replace("return this.launcherChoiceSource && (this.palette === 'model' || this.palette === 'permission');",
        "return this.palette === 'model' || this.palette === 'permission';"),
      expect: /launcherChoiceOpen 未以 launcherChoiceSource/
    },
    {
      name: 'openChoice 非加号进入也标记二级',
      mutate: s => s.replace("this.launcherChoiceSource = fromLauncher && (kind === 'model' || kind === 'permission');",
        "this.launcherChoiceSource = (kind === 'model' || kind === 'permission');"),
      expect: /openChoice 未仅在从加号主菜单进入时标记/
    },
    {
      name: '旧行为回退：hover 接线丢失',
      mutate: s => s.replace("this.controlHover('composerAdd'", "this.controlHoverX('composerAdd'"),
      expect: /受控 hover 接线回退/
    },
    {
      name: 'PF-17 缺 warning 图标',
      mutate: s => s.replace("$r('app.media.dsh_permission_warning_outline')", "$r('app.media.dsh_dock_close')"),
      expect: /warning 标题缺 18px 琥珀图标/
    },
    {
      name: 'PF-17 图标尺寸回退',
      mutate: s => s.replace("Image($r('app.media.dsh_permission_warning_outline')).width(18).height(18)",
        "Image($r('app.media.dsh_permission_warning_outline')).width(16).height(16)"),
      expect: /warning 标题缺 18px 琥珀图标/
    },
    {
      name: 'PF-17 标题字号回退',
      mutate: s => s.replace('Text(this.conversationCopy.confirmDisableTeam).fontSize(Fs.TITLE_S).lineHeight(TEAM_DIALOG_TITLE_LINE)',
        'Text(this.conversationCopy.confirmDisableTeam).fontSize(Fs.TITLE_L).lineHeight(TEAM_DIALOG_TITLE_LINE)'),
      expect: /标题回退/
    },
    {
      name: 'PF-17 关闭钮回退 30',
      mutate: s => s.replace('.width(28).height(28).padding(0).borderRadius(Radius.S)', '.width(30).height(30).padding(0)'),
      expect: /关闭钮回退/
    },
    {
      name: 'PF-17 取消钮回退 TEXTUAL',
      mutate: s => s.replace('        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {\n          Text(this.conversationCopy.cancel)',
        '        Button(this.conversationCopy.cancel, { buttonStyle: ButtonStyleMode.TEXTUAL }) {\n          Text(this.conversationCopy.cancel)'),
      expect: /取消\/确认应均为 ButtonType\.Normal/
    },
    {
      name: 'PF-17 按钮高度回退',
      mutate: s => s.replace('.height(36).padding({ left: 14, right: 14, top: 0, bottom: 0 }).borderRadius(Radius.M)',
        '.height(40).padding({ left: 14, right: 14, top: 0, bottom: 0 }).borderRadius(Radius.M)'),
      expect: /两按钮应显式高 36/
    },
    {
      name: 'PF-17 取消钮缺 outline 描边',
      mutate: s => s.replace("$r('app.color.desktop_surface_hover') : Color.Transparent)\n          .border({ width: 0.5, radius: Radius.M, color: $r('app.color.desktop_hairline_l3') })",
        "$r('app.color.desktop_surface_hover') : Color.Transparent)"),
      expect: /取消钮缺 outline/
    },
    {
      name: 'PF-17 取消钮后置 border 清掉圆角',
      mutate: s => s.replace(".border({ width: 0.5, radius: Radius.M, color: $r('app.color.desktop_hairline_l3') })",
        ".border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })"),
      expect: /取消钮缺 outline/
    },
    {
      name: 'PF-17 确认钮缺 primary 填充',
      mutate: s => s.replace(".backgroundColor(this.teamConfirmHover && !this.teamSaving ?\n            $r('app.color.desktop_approval_primary_hover') : $r('app.color.desktop_surface_label_primary'))",
        ".backgroundColor(this.teamConfirmHover ? $r('app.color.desktop_surface_hover') : Color.Transparent)"),
      expect: /确认钮缺 primary 填充/
    },
    {
      name: 'PF-17 确认钮墨色回退',
      mutate: s => s.replace("Text(this.conversationCopy.confirmClose).fontSize(Fs.SECONDARY).lineHeight(TEAM_DIALOG_BODY_LINE)\n            .fontColor($r('app.color.desktop_surface_label_primary_foreground'))",
        "Text(this.conversationCopy.confirmClose).fontSize(Fs.SECONDARY).lineHeight(TEAM_DIALOG_BODY_LINE)"),
      expect: /确认钮缺 label-primary-foreground/
    },
    {
      name: 'PF-17 受控 hover 态缺失',
      mutate: s => s.replace('.hoverEffect(HoverEffect.None).onHover((active: boolean): void => { this.teamCloseHover = active; })',
        '.hoverEffect(HoverEffect.Auto).onHover((active: boolean): void => { this.teamCloseHover = active; })'),
      expect: /缺受控 hover 态/
    },
    {
      name: 'PF-17 正文次色回退',
      mutate: s => s.replace("Text(this.conversationCopy.disableTeamEffect).fontSize(Fs.SECONDARY).lineHeight(TEAM_DIALOG_BODY_LINE)\n          .fontColor($r('sys.color.font_secondary'))",
        'Text(this.conversationCopy.disableTeamEffect).fontSize(Fs.SECONDARY).lineHeight(TEAM_DIALOG_BODY_LINE)'),
      expect: /两段正文应同为 14\/22 label-secondary/
    },
    {
      name: 'PF-17 关闭未复位 hover',
      mutate: s => s.replace('    this.teamProblem = \'\';\n    this.teamCloseHover = false;\n    this.teamCancelHover = false;\n    this.teamConfirmHover = false;\n    if (dialog >= 0)',
        '    this.teamProblem = \'\';\n    if (dialog >= 0)'),
      expect: /关闭时未复位按钮 hover 态/
    },
    {
      name: 'R7-5 #15 标题簇 gap 回退 4',
      mutate: s => s.replace('Row({ space: this.compactHeader ? 8 : 10 })', 'Row({ space: this.compactHeader ? 4 : 10 })'),
      expect: /标题簇 gap 回退/
    },
    {
      name: 'R7-5 #15 头部内距被压到 8',
      mutate: s => s.replace('left: 20, right: 28',
        'left: this.compactHeader ? 8 : 20, right: this.compactHeader ? 8 : 28'),
      expect: /会话头内距回退/
    },
    {
      name: 'R7-5 #15 工具组 margin 回退 16',
      mutate: s => s.replace('        .margin({ left: this.showAgentPreset() ? 20 - (this.compactHeader ? 8 : 10) :\n          (this.compactHeader ? 8 : 10) + 20 })',
        '        .margin({ left: this.compactHeader ? 16 : 10 })'),
      expect: /margin-left 回退/
    },
    {
      name: 'R7-5 #15 页签行内距回退',
      mutate: s => s.replace(".key('desktopConversationTabs').height(25).width('100%').padding({ left: 28 })",
        ".key('desktopConversationTabs').height(25).width('100%').padding({ left: this.compactHeader ? 8 : 28 })"),
      expect: /页签行内距回退/
    },
    {
      name: 'R7-5 #15 断点回退 500',
      mutate: s => s.replace('this.compactHeader = this.paneWidth <= 460;', 'this.compactHeader = this.paneWidth < 500;'),
      expect: /窄宽断点回退/
    },
    {
      name: 'R7-5 #15 预设胶囊 maxWidth 回退',
      mutate: s => s.replace('.constraintSize({ maxWidth: this.compactHeader ? 85 : 180 })', '.constraintSize({ maxWidth: 180 })'),
      expect: /预设胶囊窄宽 maxWidth 回退/
    },
    {
      name: 'R9-4 transcript 增量检查点回退',
      mutate: s => s.replace('desktopTranscriptRowsIncremental(this.transcriptRowsState',
        'desktopTranscriptRowsLegacy(this.transcriptRowsState'),
      expect: /transcript 增量检查点被回退/
    },
    {
      name: '材质调用回退',
      mutate: s => s.replace('const material = dialogMaterial();', 'const material = undefined;'),
      expect: /dialogMaterial\(\) 材质调用被删\/改/
    },
    { name: '防误发：model/permission 缺风险/加载/重复守卫',
      mutate: s => s.replace('if (repeat || this.riskPreset || this.paletteChoiceLoading()) { return; }', 'if (repeat) { return; }'),
      expect: /model\/permission 分支缺 repeat\/风险\/加载\/空选择守卫/ },
    { name: '防误发：空选择未阻断',
      mutate: s => s.replace('if (choiceRows.length === 0) { return; }', 'if (choiceRows.length === 0) { this.handleSend(); return; }'),
      expect: /model\/permission 分支缺 repeat\/风险\/加载\/空选择守卫/ },
    { name: '防误发：长按 repeat 仍发送',
      mutate: s => s.replace('else if (!repeat && this.hasDraft()) { this.handleSend(accelerated); }', 'else if (this.hasDraft()) { this.handleSend(accelerated); }'),
      expect: /非面板分支缺加载守卫或长按 repeat 未拦截发送\/入队/ },
    { name: '防误发：composerSubmitted 缺风险/palette 拦截',
      mutate: s => s.replace("if (this.riskPreset || this.palette === 'model' || this.palette === 'permission') { return; }", ''),
      expect: /composerSubmitted 缺风险态\/model\/permission\/组合与长按输入守卫/ },
    { name: '权限菜单行勾选未对应当前档',
      mutate: s => s.replace('checked: row.value === current,', 'checked: true,'),
      expect: /权限菜单行勾选未对应当前档/ },
    { name: '权限菜单选择绕过 consent 守卫',
      mutate: s => s.replace('onChoose: (): void => { this.chooseFooterPermission(owner, version, row.value); }',
        'onChoose: (): void => { this.onPermission(row.value); }'),
      expect: /权限菜单选择绕过 chooseFooterPermission/ },
    { name: 'r634 页签行退回单层 gap 32',
      mutate: s => s.replace('    Row({ space: 20 }) {\n      Row({ space: 32 }) {', '    Row({ space: 32 }) {\n      Row({ space: 32 }) {'),
      expect: /页签行列间距回退/ },
    { name: 'r634 页签下划线退回按钮整体底边',
      mutate: s => s.replace("        .height(26).padding({ bottom: 8 })\n", ''),
      expect: /页签静态态回退/ },
    { name: 'r634 未激活页签退回系统色',
      mutate: s => s.replace("$r('app.color.desktop_surface_label_tertiary'))\n        .height(26).padding({ bottom: 8 })",
        "$r('sys.color.font_tertiary'))\n        .height(26).padding({ bottom: 8 })"),
      expect: /页签静态态回退/ },
    { name: 'r634 More 退回非受控菜单',
      mutate: s => s.replace('.bindMenu(this.viewMenuOpen, this.viewMenu(), this.viewMenuOptions())',
        '.bindMenu(this.viewMenu(), desktopMenuOptions(Placement.BottomLeft))'),
      expect: /更多视图受控菜单回退/ },
    { name: 'r634 More 缺 hover/open 铺底',
      mutate: s => s.replace("          .backgroundColor(this.viewMenuOpen || (this.hoverPointer && this.hoveredControl === 'headerViewsMore') ?\n            $r('app.color.desktop_surface_hover') : Color.Transparent)\n", ''),
      expect: /更多视图缺 hover\/open 受控铺底/ },
    { name: 'r634 More 关闭未复位展开态',
      mutate: s => s.replace('    this.stopSequence.reset();\n    this.viewMenuOpen = false;\n', '    this.stopSequence.reset();\n'),
      expect: /更多视图受控菜单回退/ },
    { name: 'r634 父级面包屑退回 13 号字',
      mutate: s => s.replace('Text(this.subagentParentTitle()).fontSize(Fs.SECONDARY).lineHeight(20).maxLines(1)',
        'Text(this.subagentParentTitle()).fontSize(Fs.COMPACT).maxLines(1)'),
      expect: /父会话面包屑静态态回退/ },
    { name: 'r634 当前标题退回系统主色',
      mutate: s => s.replace("Text(this.title).fontSize(Fs.SECONDARY).fontWeight(FontWeight.Medium).lineHeight(20)\n            .fontColor($r('app.color.desktop_surface_label_primary')).maxLines(1)",
        "Text(this.title).fontSize(Fs.SECONDARY).fontWeight(FontWeight.Medium).lineHeight(20)\n            .fontColor($r('sys.color.font_primary')).maxLines(1)"),
      expect: /当前会话标题未用 label-primary 令牌/ },
    { name: 'r642 切会话未复位更多视图展开态',
      mutate: s => s.replace('      this.showTrajectory = this.developerTools && this.preferredTrajectory(id);\n      this.viewMenuOpen = false;\n',
        '      this.showTrajectory = this.developerTools && this.preferredTrajectory(id);\n'),
      expect: /更多视图展开态未在切换会话时复位/ },
    { name: 'r642 关闭开发者工具未复位更多视图展开态',
      mutate: s => s.replace('    if (!this.developerTools) { this.viewMenuOpen = false; }\n', ''),
      expect: /更多视图展开态未在关闭开发者工具时复位/ },
    { name: 'r642 页签指示条退回 25 行内绘制',
      mutate: s => s.replace('        .height(26).padding({ bottom: 8 })\n', '        .padding({ bottom: 7 })\n')
        .replace('    }.key(key).height(26).padding({ left: 10, right: 10 }).backgroundColor(Color.Transparent)\n',
          '    }.key(key).height(25).padding({ left: 10, right: 10 }).backgroundColor(Color.Transparent)\n'),
      expect: /页签静态态回退/ }
  ];

  let missed = 0;
  for (const item of mutations) {
    const mutated = item.mutate(source);
    if (mutated === source) {
      console.error(`❌ 自检锚点未命中：${item.name}`);
      missed++;
      continue;
    }
    const result = judge({ pane: mutated });
    if (result.length === 0 || !result.some(p => item.expect.test(p))) {
      console.error(`❌ 自检变异体未判红：${item.name}（得到 ${result.length} 条问题）`);
      missed++;
    } else {
      console.log(`✓ 自检判红：${item.name}`);
    }
  }
  if (missed > 0) {
    console.error(`自检失败：${missed}/${mutations.length} 个变异体未判红或锚点未命中`);
    process.exit(3);
  }
  console.log(`Self-test passed (${mutations.length} mutations).`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}