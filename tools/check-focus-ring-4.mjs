#!/usr/bin/env node
/**
 * 门禁：键盘焦点环第四批接入（2026-12-17 第 6 轮任务 21）。
 *
 * 真源（随包 WebUI `dsh-core-0.3.0-rc.2+dshm.40`）：
 *  - `dsh-client-ui-theme/src/styles/focus.css:2-13`：2px 环、`state-business-primary`；
 *    `:15-21` 指针模态不画环 → 原生共享 `desktopFocusBox()` + `focusOnTouch(false)`；
 *  - Timeline：`dsh-timeline/src/client/Panel.tsx:86-103,153-197`（页签 roving 方向键/Home/End、
 *    详情进栈聚焦返回钮、退栈按顶层目标归还焦点）；焦点环取 `dsh-timeline` 页签/行按钮的 focus-visible；
 *  - 会话头（ModelPicker/PlanModeChip/GoalBar/TodoDock/Attachments/ReplyActions）、
 *    账号页（SignInDialog）、云同步设置（CloudSyncSettings）按钮 focus-visible。
 *
 * 钉什么：
 *  A. 10 个目标文件均从共享 `DesktopFocus` 导入 `desktopFocusBox`；
 *  B. 每个可点击控件（Button / Toggle）接 `.focusBox(desktopFocusBox())` 且配套 `.focusOnTouch(false)`，
 *     不只补一部分（box >= Button + Toggle，touch >= box），禁止本地复制 focusBox 几何；
 *  C. 关键控件链钉点：GoalBar/PlanModeChip/TodoDock/ReplyActions/ModelPicker/AccountPane/CloudSync/
 *     Attachments/Artifacts 的最低不变量（保留 visual-followup-a 的 hover/opacity 结构、无障碍选中态、
 *     TextInput 保持文本焦点、defaultFocus、HoverEffect.None 与 onHover 相邻）；
 *  D. Timeline：页签 `.id` + `.focusable(true).tabIndex(this.tab === id ? 0 : -1)` roving、左右方向键 +
 *     Home/End 切换并 requestFocus、accessibilitySelected 保留；pushDetail 聚焦返回钮 id、
 *     back 先取 closed 目标再按候选 id 归还焦点（task/report/child/tabpanel/页签兜底）、
 *     定时器在 aboutToDisappear/stop 清理；返回钮/任务行/报告行/Scroll tabpanel 具备 `.id`；
 *  E. 不回退：保留滚屏/位置恢复调用、无障碍选中态、回退按钮 key、文本输入焦点（TextInput 不加 focusBox）。
 *
 * 用法：
 *   node tools/check-focus-ring-4.mjs              # 主跑
 *   node tools/check-focus-ring-4.mjs --self-test  # 变异体自检（必须全部判红）
 *
 * 退出码：0 通过；1 判红；3 自检变异体未判红或锚点未命中。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const FILES = {
  picker: 'entry/src/main/ets/desktop/DesktopModelPicker.ets',
  todo: 'entry/src/main/ets/desktop/DesktopTodoDock.ets',
  account: 'entry/src/main/ets/desktop/DesktopAccountPane.ets',
  cloud: 'entry/src/main/ets/desktop/DesktopCloudSyncSettings.ets',
  timeline: 'entry/src/main/ets/desktop/DesktopTimelinePane.ets',
  artifacts: 'entry/src/main/ets/desktop/DesktopArtifactsPane.ets',
  attachments: 'entry/src/main/ets/desktop/DesktopAttachments.ets',
  reply: 'entry/src/main/ets/desktop/DesktopReplyActions.ets',
  goal: 'entry/src/main/ets/desktop/DesktopGoalBar.ets',
  chip: 'entry/src/main/ets/desktop/DesktopPlanModeChip.ets'
};

function count(text, re) {
  return (text.match(re) || []).length;
}

function slice(text, start, ends) {
  const at = text.indexOf(start);
  if (at < 0) { return ''; }
  let to = text.length;
  for (const end of ends) {
    const next = text.indexOf(end, at + start.length);
    if (next >= 0 && next < to) { to = next; }
  }
  return text.slice(at, to);
}

export function judge(src) {
  const problems = [];
  const need = (code, ok, msg) => { if (!ok) { problems.push(`[${code}] ${msg}`); } };
  const has = (key, needle, code, msg) => {
    const text = src[key] || '';
    need(code, text.includes(needle), `${FILES[key]}：${msg}`);
  };

  // ---------- A. 共享 helper 导入 ----------
  for (const [key, rel] of Object.entries(FILES)) {
    const text = src[key] || '';
    need('A', /import \{ desktopFocusBox(?:, outlineFocusBox)? \} from '\.\/DesktopFocus';/.test(text),
      `${rel}：未从共享 DesktopFocus 导入 desktopFocusBox`);
  }

  // ---------- B. 覆盖度：Button + Toggle 全部接环，focusBox 与 focusOnTouch(false) 配对 ----------
  for (const [key, rel] of Object.entries(FILES)) {
    const text = src[key] || '';
    if (!text) { problems.push(`[B] 缺少 ${rel}`); continue; }
    const buttons = count(text, /\bButton\(/g);
    const toggles = count(text, /\bToggle\(/g);
    const box = count(text, /\.focusBox\([^\n]*?(?:desktopFocusBox|outlineFocusBox)\(\)/g);
    const touch = count(text, /\.focusOnTouch\(false\)/g);
    need('B', box >= buttons + toggles,
      `${rel}：focusBox 覆盖不足（Box ${box} < Button ${buttons} + Toggle ${toggles}）`);
    need('B', touch >= box, `${rel}：focusBox 缺少配套 focusOnTouch(false)（Box ${box} vs Touch ${touch}）`);
    need('B', !/\.focusBox\(\s*\{/.test(text) && !/FocusBoxStyle/.test(text.replace(/\.focusBox\([^\n]*?(?:desktopFocusBox|outlineFocusBox)\(\)/g, '')),
      `${rel}：本地复制 focusBox 几何/取色（应从共享 DesktopFocus 取）`);
  }

  // ---------- C. 各组件链钉点 ----------
  has('goal', '.key(id).width(28).height(28).padding(0).focusOnTouch(false).focusBox(desktopFocusBox()).enabled(active && !this.busy)',
    'C1', 'GoalBar 图标钮未接 focusBox');
  has('goal', '}).hoverEffect(HoverEffect.None)', 'C1', 'GoalBar hoverEffect(HoverEffect.None) 回退');
  has('goal', '.opacity(active && !this.busy ? 1 : 0.4)', 'C1', 'GoalBar disabled 0.4 回退');

  has('chip', '.padding({ left: 8, right: 8 }).focusOnTouch(false).focusBox(desktopFocusBox()).enabled(!this.locked && !this.leaving)',
    'C2', 'PlanModeChip 未接 focusBox');
  has('chip', '.onFocus((): void => { this.focused = true; }).onBlur((): void => { this.focused = false; })',
    'C2', 'PlanModeChip focused 状态回退');

  has('todo', ".key('desktopTodoToggle').width('100%').height(24).padding(0).focusOnTouch(false).focusBox(desktopFocusBox())",
    'C3', 'TodoDock 头部开关未接 focusBox');
  has('todo', '.accessibilitySelected(this.expanded)', 'C3', 'TodoDock accessibilitySelected 回退');

  for (const [needle, label] of [
    ['.enabled(this.rateEnabled()).focusOnTouch(false).focusBox(desktopFocusBox())', '评分钮'],
    [".focusOnTouch(false).focusBox(desktopFocusBox())\n        .key('desktopReplyCopy-' + this.messageId)", '复制钮'],
    [".focusOnTouch(false).focusBox(desktopFocusBox())\n          .enabled(!this.forking).key('desktopReplyFork-' + this.messageId)", '分叉钮'],
    [".focusOnTouch(false).focusBox(desktopFocusBox())\n        .enabled(this.readEnabled())", '朗读钮'],
    [".focusOnTouch(false).focusBox(desktopFocusBox())\n        .enabled(this.shareEnabled())", '分享钮'],
    [".focusOnTouch(false).focusBox(desktopFocusBox())\n          .key('desktopReplyOriginalActions-' + this.messageId)", '原版操作钮']
  ]) {
    has('reply', needle, 'C4', `ReplyActions ${label}未接 focusBox`);
  }
  const replyText = src.reply || '';
  need('C4', !/\.opacity\(this\.(rateEnabled|readEnabled|shareEnabled)\(\)/.test(replyText),
    'ReplyActions 评分/朗读/分享禁用仅保留 enabled(false) 原生单层灰化，不得再叠 opacity 0.4');
  has('reply', '.opacity(this.canFork || this.forking ? 1 : 0.4)', 'C4',
    'ReplyActions 分叉仅不可用态显式 0.4；busy（forking）靠 enabled(false) 原生灰化');

  for (const [needle, label] of [
    ['.enabled(!this.saving && !this.busy).focusOnTouch(false).focusBox(desktopFocusBox())\n      .onClick((): void => { this.drill(id); })', 'DrillRow'],
    ['defaultFocus(id === \'models\')', 'DrillRow defaultFocus'],
    [".accessibilityText($r('app.string.desktop_chat_model_back')).focusOnTouch(false).focusBox(desktopFocusBox())", 'PaneTitle 返回钮'],
    [".accessibilitySelected(desktopModelMatches(row, this.selection)).enabled(!this.saving && !this.busy)\n      .focusOnTouch(false).focusBox(desktopFocusBox())", 'ModelRow'],
    [".height(16).padding(0).enabled(!this.loading && !this.saving).focusOnTouch(false).focusBox(desktopFocusBox())", '目录重试钮'],
    [".accessibilityText($r('app.string.desktop_chat_model_search_clear'))\n            .focusOnTouch(false).focusBox(desktopFocusBox())", '搜索清除钮'],
    [".key(this.pickerKey('settings')).focusOnTouch(false).focusBox(desktopFocusBox())", '设置入口钮'],
    ['.enabled(!this.saving && !this.busy).focusOnTouch(false).focusBox(desktopFocusBox())\n      .onClick((): void => { this.chooseEffort(id); })', 'EffortRow'],
    ['.enabled(this.teamReady && !this.busy && !this.teamSaving)\n        .focusOnTouch(false).focusBox(desktopFocusBox())', '团队 Toggle'],
    ['.padding({ left: 8, right: 4 }).borderRadius(Radius.S).focusOnTouch(false).focusBox(desktopFocusBox())', '触发器']
  ]) {
    has('picker', needle, 'C5', `ModelPicker ${label}未接 focusBox/焦点语义`);
  }
  need('C5', !slice(src.picker || '', 'TextInput({ text: this.query', ['.key(this.pickerKey(\'search\'))']).includes('focusBox'),
    'ModelPicker 搜索 TextInput 不应加 focusBox（保持文本输入焦点）');
  has('picker', "TextInput({ text: this.query, placeholder: $r('app.string.desktop_chat_model_search') })", 'C5', '搜索 TextInput 回退');

  for (const [needle, label] of [
    ['.enabled(enabled()).focusOnTouch(false).focusBox(desktopFocusBox())', 'Outlined 次按钮'],
    ['.enabled(!this.busy && !this.retryingState).focusOnTouch(false).focusBox(desktopFocusBox())', '重试状态钮'],
    ['!!this.signOutImpact).focusOnTouch(false).focusBox(desktopFocusBox())', '确认退出钮'],
    ['.enabled(!this.busy && this.authorizationAvailable).focusOnTouch(false).focusBox(desktopFocusBox())', '复制登录链接钮'],
    [".key('desktopAccountOpenBrowser').fontSize(Fs.SECONDARY).height(32).enabled(!this.busy)\n        .focusOnTouch(false).focusBox(desktopFocusBox())", '打开浏览器钮'],
    ['.enabled(false).focusOnTouch(false).focusBox(desktopFocusBox())', '等待态禁用钮'],
    ['(!this.activeAttempt() || this.failedSignIn()))\n          .focusOnTouch(false).focusBox(desktopFocusBox())', '主登录钮'],
    [".enabled(!this.busy && this.phase !== 'committing').focusOnTouch(false).focusBox(desktopFocusBox())", '关闭钮']
  ]) {
    has('account', needle, 'C6', `AccountPane ${label}未接 focusBox`);
  }
  has('account', '.focusable(true).defaultFocus(true).onKeyEvent', 'C6', 'AccountPane 默认焦点/对话框按键回退');

  for (const [needle, label] of [
    [".key('desktopCloudSignOut').fontSize(Fs.COMPACT).height(32).focusOnTouch(false).focusBox(desktopFocusBox())", '退出登录钮'],
    [".key('desktopCloudSignIn').id(SIGN_IN_FOCUS_ID).fontSize(Fs.COMPACT).height(34).enabled(!this.loginBusy)\n        .focusOnTouch(false).focusBox(desktopFocusBox())", '登录钮（保留 SIGN_IN_FOCUS_ID）'],
    ['.enabled(!this.busy && !this.running)\n      .focusOnTouch(false).focusBox(desktopFocusBox())', '启用 Toggle'],
    ['.enabled(!this.busy && !this.running && this.view?.enabled === true)\n        .focusOnTouch(false).focusBox(desktopFocusBox())', '上传钮'],
    ['.enabled(!this.busy && !this.running)\n        .focusOnTouch(false).focusBox(desktopFocusBox())', '拉取钮'],
    [".key('desktopCloudRestore').height(32).fontSize(Fs.COMPACT).focusOnTouch(false).focusBox(desktopFocusBox())", '恢复钮']
  ]) {
    has('cloud', needle, 'C7', `CloudSyncSettings ${label}未接 focusBox`);
  }

  for (const [needle, label] of [
    [".backgroundColor($r('app.color.desktop_surface_hover')).clip(true).focusOnTouch(false)\n        .focusBox(this.draftStroke !== undefined ? outlineFocusBox() : desktopFocusBox())", '附件缩略图钮（草稿 tile 按默认 outline-offset:0，消息帧保留共享环）'],
    ['.enabled(!this.busy).focusOnTouch(false).focusBox(outlineFocusBox()).accessibilityText(this.removeLabel)', '草稿移除钮（默认 outline-offset:0）'],
    ['.focusOnTouch(false).focusBox(desktopFocusBox()).hoverEffect(HoverEffect.None)\n      .onHover((active: boolean): void => {\n        if (direction < 0) { this.hoverLeft = active; } else { this.hoverRight = active; }\n      })', '草稿轨翻页钮'],
    ["desktopImageZoomOut').accessibilityText($r('app.string.desktop_image_zoom_out')).enabled((!!this.attachment?.draftImageSource || this.picture !== undefined) && this.zoom > 1)\n          .focusOnTouch(false).focusBox(desktopFocusBox())", '查看器缩小钮'],
    [".key('desktopImageZoomReset').accessibilityText($r('app.string.desktop_image_zoom_reset'))\n          .focusOnTouch(false).focusBox(desktopFocusBox())", '查看器缩放复位钮'],
    ["desktopImageZoomIn').accessibilityText($r('app.string.desktop_image_zoom_in')).enabled((!!this.attachment?.draftImageSource || this.picture !== undefined) && this.zoom < 4)\n          .focusOnTouch(false).focusBox(desktopFocusBox())", '查看器放大钮'],
    [".accessibilityText($r('app.string.a11y_close_image_viewer')).focusOnTouch(false).focusBox(desktopFocusBox())", '查看器关闭钮']
  ]) {
    has('attachments', needle, 'C8', `Attachments ${label}未接 focusBox`);
  }
  has('attachments', 'this.focused = true', 'C8', '草稿卡片 focused 状态回退');
  has('attachments', '.enabled(!this.busy)', 'C8', '草稿移除钮 enabled(!this.busy) 回退');

  for (const [needle, label] of [
    [".width('100%').height(60).padding({ left: 10, right: 10, top: 8, bottom: 8 })\n      .focusOnTouch(false).focusBox(desktopFocusBox())", '变更头按钮'],
    [".width('100%').height(32).padding({ top: 7, bottom: 7, left: 14, right: 18 })\n              .focusOnTouch(false).focusBox(desktopFocusBox())", '变更行按钮'],
    [".width('100%').padding({ left: 14, right: 18, top: 10, bottom: 10 })\n          .focusOnTouch(false).focusBox(desktopFocusBox())", '变更展开钮'],
    [".key('desktopDeliveredFile-' + file.id).layoutWeight(1).borderRadius(Radius.S).padding(0)\n      .focusOnTouch(false).focusBox(desktopFocusBox())\n      .hoverEffect(HoverEffect.None)", '交付卡主按钮（保留 hoverEffect 相邻链）'],
    [".accessibilityDescription(this.deliveryMenuDescription(file))\n        .focusOnTouch(false).focusBox(desktopFocusBox())", '交付卡更多钮'],
    [".focusOnTouch(false).focusBox(desktopFocusBox())\n          .accessibilitySelected(this.expandedFiles)", '交付展开钮（保留 accessibilitySelected）']
  ]) {
    has('artifacts', needle, 'C9', `ArtifactsPane ${label}未接 focusBox`);
  }
  has('artifacts', '.onHover((isHover: boolean): void => { this.hoverChangeHeader = isHover; })', 'C9', '变更头 onHover 回退');
  has('artifacts', '.accessibilitySelected(this.expandedChanges)', 'C9', '变更展开 accessibilitySelected 回退');

  // ---------- D. Timeline：页签 roving + 详情焦点归还 ----------
  const timeline = src.timeline || '';
  for (const [needle, label] of [
    ["import { KeyCode } from '@kit.InputKit';", 'KeyCode 导入'],
    ['const TIMELINE_DETAIL_BACK_ID: string = \'desktopTimelineDetailBack\';', '返回钮固定 id 常量'],
    ['const TIMELINE_TABPANEL_ID: string = \'desktopTimelineTabpanel\';', 'tabpanel 固定 id 常量'],
    ['.key(key).id(key).height(32).layoutWeight(1).focusable(true).tabIndex(this.tab === id ? 0 : -1)', '页签 roving（id + focusable + tabIndex 0/-1）'],
    ['.focusOnTouch(false).focusBox(desktopFocusBox())\n      .accessibilitySelected(this.tab === id)\n      .onKeyEvent((event: KeyEvent): boolean => this.tabKey(event, id))', '页签焦点环 + 选中态 + 方向键'],
    ['key === KeyCode.KEYCODE_DPAD_LEFT || key === KeyCode.KEYCODE_DPAD_RIGHT', '左右方向键切换'],
    ['key === KeyCode.KEYCODE_MOVE_HOME ? \'tasks\' : key === KeyCode.KEYCODE_MOVE_END ? \'reports\'', 'Home/End 首尾页签'],
    ['event.stopPropagation();\n    this.selectTab(next);', '方向键 stopPropagation + 切换'],
    ['this.getUIContext().getFocusController().requestFocus(this.tabFocusId(next))', '方向键切换后 requestFocus 新页签'],
    ['this.focusDetailAfterRender([TIMELINE_DETAIL_BACK_ID]);', 'pushDetail 聚焦详情返回钮'],
    ['const closed = this.target();\n    this.saveScroll(this.recordedScrollOffset());', 'back 先记录被关闭目标再恢复滚动'],
    ["ids.push('desktopTimelineTask-' + closed.id);", 'back 归还任务行焦点'],
    ["ids.push('desktopTimelineReportChild-' + closed.id);", 'back 归还报告子行焦点'],
    ['ids.push(this.rulerShown() ? this.tabFocusId(this.tab) : TIMELINE_TABPANEL_ID);', 'back 兜底到页签/tabpanel'],
    ['private focusDetailAfterRender(ids: string[]): void {', '归还焦点定时器 helper'],
    ['for (const id of ids) {\n        try {\n          controller.requestFocus(id);\n          return;\n        } catch (_) {}\n      }', '候选 id 依次尝试，首个存在即停'],
    ['this.stopDiscussionFocus();\n    this.stopDetailFocus();', 'aboutToDisappear 清理详情焦点定时器'],
    ['this.generation++;\n    this.stopDetailFocus();', 'stop() 清理详情焦点定时器'],
    [".key('desktopTimelineDetailBack').id(TIMELINE_DETAIL_BACK_ID).height(32).focusOnTouch(false).focusBox(desktopFocusBox())", '返回钮 id + 焦点环'],
    ["}.layoutWeight(1).padding(3).borderRadius(Radius.M).key('desktopTimelineTask-' + task.id)\n        .id('desktopTimelineTask-' + task.id).focusOnTouch(false).focusBox(desktopFocusBox())", '任务行 id + 焦点环'],
    ['.width(\'100%\').constraintSize({ minHeight: 38 }).padding(0).borderRadius(Radius.M).key(key).id(key)\n      // R14 R-04/P-07：hover 改为按钮自身换底色（与 WebUI .timeline-report-link:hover 等价），\n      // 不再用 Stack + onAreaChange 实测高度 + 每行 hover 覆盖层。\n      .backgroundColor(this.hoveredReport === report.id ? this.levelHover(report.level) : this.levelBackground(report.level))\n      .borderWidth({ left: 3, top: 0.5, right: 0.5, bottom: 0.5 })\n      .borderColor({ left: this.levelColor(report.level), top: this.levelBorder(report.level),\n        right: this.levelBorder(report.level), bottom: this.levelBorder(report.level) })\n      .focusOnTouch(false).focusBox(desktopFocusBox())', '报告行 id + 焦点环'],
        ['.enabled(this.canWrite() && state.available && !state.waiting)\n        .focusOnTouch(false).focusBox(desktopFocusBox())', 'ControlButton 焦点环'],
    [".key('desktopTimelineDiscussionCancel').height(30).enabled(!this.discussionDraft.busy)\n              .focusOnTouch(false).focusBox(desktopFocusBox())", '讨论取消钮'],
    ['.enabled(this.canWrite() && !this.discussionDraft.busy && this.discussionDraft.text.trim().length > 0)\n              .focusOnTouch(false).focusBox(desktopFocusBox())', '讨论保存钮'],
    [".key('desktopTimelineDiscuss').height(30).enabled(this.canWrite() && !this.discussionDraft.busy)\n            .focusOnTouch(false).focusBox(desktopFocusBox())", '讨论切换钮'],
    [".accessibilityText($r('app.string.desktop_a11y_timeline_fold', task.title)).onClick", '折叠钮焦点环前置锚点'],
    ["}.key('desktopTimelineDiscussionHistoryToggle').constraintSize({ minHeight: 30 })\n          // WebUI timeline.css:243 `summary`：min-height 30 / padding 4 6 / radius-md 12。\n          .padding({ top: 4, bottom: 4, left: 6, right: 6 }).borderRadius(Radius.M)\n          .focusOnTouch(false).focusBox(desktopFocusBox())", '讨论历史开关'],
    ['.enabled(index >= 0 && index < this.view.trees.length)\n      .focusOnTouch(false).focusBox(desktopFocusBox())', '树切换箭头'],
    ["Button(tree.title, { buttonStyle: ButtonStyleMode.TEXTUAL }).width('100%').key('desktopTimelineTree')\n              .focusOnTouch(false).focusBox(desktopFocusBox())", '树标题菜单钮'],
    [".key('desktopTimelineTreeMenu').accessibilityText($r('app.string.desktop_timeline_tree_options'))\n            .focusOnTouch(false).focusBox(desktopFocusBox())", '树更多菜单钮'],
    ['Button($r(\'app.string.desktop_timeline_open_active_tree\'), { buttonStyle: ButtonStyleMode.TEXTUAL })\n              .focusOnTouch(false).focusBox(desktopFocusBox())', '打开活动树钮'],
    [".key('desktopTimelineTreeImport').enabled(this.canImport()).focusOnTouch(false).focusBox(desktopFocusBox())", '导入树钮'],
    [".key('desktopTimelineTaskHistoryToggle').borderRadius(Radius.M).height(34)\n      .focusOnTouch(false).focusBox(desktopFocusBox())", '任务历史开关'],
    ["}.width(28).height(30).padding(0).key('desktopTimelineOpenWeb')\n          .focusOnTouch(false).focusBox(desktopFocusBox())", '打开 Web 动作钮'],
    [".key('desktopTimelineRetry').focusOnTouch(false).focusBox(desktopFocusBox())", '重试钮']
  ]) {
    need('D', timeline.includes(needle), `DesktopTimelinePane.ets：${label} 缺失/回退`);
  }
  // R15 V15-01 / R20 任务 E：报告详情卡 List、任务树根 List、任务详情 Scroll 三个 tabpanel 都必须可聚焦（按语义正则计数）。
  const detailPanels = (timeline.match(/\.key\('desktopTimelineDetailViewport'\)\.id\(TIMELINE_TABPANEL_ID\)\.layoutWeight\(1\)\.width\('100%'\)\.align\(Alignment\.TopStart\)\s*\n\s*\.focusable\(true\)\.tabIndex\(0\)/g) ?? []).length;
  need('D', detailPanels === 3, 'List/Scroll tabpanel 可聚焦（报告卡 List + 任务根 List + 任务详情 Scroll）');

  return problems;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const src = {};
  const missing = [];
  for (const [key, rel] of Object.entries(FILES)) {
    const abs = join(ROOT, rel);
    if (!existsSync(abs)) { missing.push(rel); continue; }
    src[key] = readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
  }
  if (missing.length) {
    for (const rel of missing) console.error(`✗ 缺少受检文件：${rel}`);
    process.exit(1);
  }
  const problems = judge(src);
  if (problems.length) {
    for (const p of problems) console.error(`✗ ${p}`);
    console.error(`✗ focus-ring-4 门禁失败：${problems.length} 处`);
    process.exit(1);
  }
  console.log('PASS focus-ring-4：会话头/模型/Todo/账号/云同步/Timeline/交付物/附件 均接共享 focusBox，'
    + 'Timeline 页签 roving 方向键与详情进/退焦点归还成立，无障碍选中态与视觉不变量保留');

  if (process.argv.includes('--self-test')) {
    const mutations = [
      ['picker', (t) => t.replace("import { desktopFocusBox } from './DesktopFocus';", ''), /\[A\]/],
      ['reply', (t) => t.replace("import { desktopFocusBox } from './DesktopFocus';", ''), /\[A\]/],
      ['todo', (t) => t.replace('focusOnTouch(false).focusBox(desktopFocusBox())', 'focusOnTouch(false)'), /\[B\]/],
      ['goal', (t) => t.replace('.focusOnTouch(false).focusBox(desktopFocusBox()).enabled(active && !this.busy)', '.focusOnTouch(false).enabled(active && !this.busy)'), /\[B\]|\[C1\]/],
      ['chip', (t) => t.replace('.focusOnTouch(false).focusBox(desktopFocusBox()).enabled(!this.locked && !this.leaving)', '.focusOnTouch(false).enabled(!this.locked && !this.leaving)'), /\[B\]|\[C2\]/],
      ['reply', (t) => t.replace(".focusOnTouch(false).focusBox(desktopFocusBox())\n        .key('desktopReplyCopy-'", ".focusOnTouch(false)\n        .key('desktopReplyCopy-'"), /\[B\]|\[C4\]/],
      ['picker', (t) => t.replace(".enabled(!this.saving && !this.busy).focusOnTouch(false).focusBox(desktopFocusBox())\n      .onClick((): void => { this.drill(id); })", ".enabled(!this.saving && !this.busy).focusOnTouch(false)\n      .onClick((): void => { this.drill(id); })"), /\[C5\]/],
      ['account', (t) => t.replace(".enabled(enabled()).focusOnTouch(false).focusBox(desktopFocusBox())", ".enabled(enabled()).focusOnTouch(false)"), /\[C6\]/],
      ['cloud', (t) => t.replace(".key('desktopCloudRestore').height(32).fontSize(Fs.COMPACT).focusOnTouch(false).focusBox(desktopFocusBox())", ".key('desktopCloudRestore').height(32).fontSize(Fs.COMPACT)"), /\[C7\]/],
      ['attachments', (t) => t.replace(").clip(true).focusOnTouch(false)\n        .focusBox(this.draftStroke !== undefined ? outlineFocusBox() : desktopFocusBox())", ").clip(true).focusOnTouch(false)"), /\[C8\]/],
      ['attachments', (t) => t.replace('.focusBox(outlineFocusBox()).accessibilityText(this.removeLabel)', '.focusBox(desktopFocusBox()).accessibilityText(this.removeLabel)'), /\[C8\]/],
      ['artifacts', (t) => t.replace(".padding({ left: 14, right: 18, top: 10, bottom: 10 })\n          .focusOnTouch(false).focusBox(desktopFocusBox())", ".padding({ left: 14, right: 18, top: 10, bottom: 10 })"), /\[C9\]/],
      ['timeline', (t) => t.replace('.key(key).id(key).height(32).layoutWeight(1).focusable(true).tabIndex(this.tab === id ? 0 : -1)', '.key(key).id(key).height(32).layoutWeight(1).focusable(true).tabIndex(0)'), /\[D\]/],
      ['timeline', (t) => t.replace('.focusOnTouch(false).focusBox(desktopFocusBox())\n      .accessibilitySelected(this.tab === id)\n      .onKeyEvent((event: KeyEvent): boolean => this.tabKey(event, id))', '.focusOnTouch(false).focusBox(desktopFocusBox())\n      .accessibilitySelected(this.tab === id)'), /\[B\]|\[D\]/],
      ['timeline', (t) => t.replace("key === KeyCode.KEYCODE_MOVE_HOME ? 'tasks' : key === KeyCode.KEYCODE_MOVE_END ? 'reports'", "key === KeyCode.KEYCODE_MOVE_HOME ? 'tasks' : ''"), /\[D\]/],
      ['timeline', (t) => t.replace('this.focusDetailAfterRender([TIMELINE_DETAIL_BACK_ID]);', ''), /\[D\]/],
      ['timeline', (t) => t.replace('const closed = this.target();\n    this.saveScroll(this.recordedScrollOffset());', 'this.saveScroll(this.recordedScrollOffset());'), /\[D\]/],
      ['timeline', (t) => t.replace("ids.push('desktopTimelineTask-' + closed.id);", ''), /\[D\]/],
      ['timeline', (t) => t.replace('this.stopDiscussionFocus();\n    this.stopDetailFocus();', 'this.stopDiscussionFocus();'), /\[D\]/],
      ['timeline', (t) => t.split('.focusable(true).tabIndex(0)').join(''), /\[D\]/],
      ['reply', (t) => t.replace('.enabled(this.rateEnabled()).focusOnTouch(false).focusBox(desktopFocusBox())', '.enabled(this.rateEnabled()).focusOnTouch(false).focusBox(desktopFocusBox())\n      .opacity(this.rateEnabled() ? 1 : 0.4)'), /\[C4\]/],
      ['reply', (t) => t.replace('.opacity(this.canFork || this.forking ? 1 : 0.4)', '.opacity(this.canFork && !this.forking ? 1 : 0.4)'), /\[C4\]/],
      ['todo', (t) => t.replace('.accessibilitySelected(this.expanded)', ''), /\[C3\]/],
      ['account', (t) => t.replace('.focusable(true).defaultFocus(true).onKeyEvent', '.onKeyEvent'), /\[C6\]/]
    ];
    let missed = 0;
    for (const [key, mutate, expect] of mutations) {
      const before = src[key];
      const after = mutate(before);
      if (after === before) {
        console.error(`✗ 自检：变异锚点未命中（${key}）`);
        missed += 1;
        continue;
      }
      const mutated = { ...src, [key]: after };
      if (!judge(mutated).some((p) => expect.test(p))) {
        console.error(`✗ 自检：变异体未判红（${key} 未命中 ${expect}）`);
        missed += 1;
      }
    }
    if (missed > 0) process.exit(3);
    console.log(`自检通过：${mutations.length} 个变异体全部判红。`);
  }
}