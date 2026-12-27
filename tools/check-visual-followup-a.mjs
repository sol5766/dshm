#!/usr/bin/env node
/**
 * 门禁：第 6 轮视觉 follow-up A —— 交互 / 审批 / 目标栏 / 回复动作 / Plan 模式 chip 与随包 WebUI 对齐。
 * （2026-12-17；审计来源 dist/acceptance/20261217-r6-visual-followup/report.md 第 1/2/5/6/7/8/15 条）
 *
 * 钉住的关键值（真源均为 dist/core/.../node_modules/@deepseek-ai 当前代码树）：
 *   A. 资源：state-warn-tertiary（amber-100/900）+ warning Tag 12/18/22% 底；
 *      PlanModeChip 实底 state-business-tertiary（deepseek-100/800）+ 6% primary hover。
 *   B. DesktopInteractionPane：Question/PlanReview 卡片底色 specific-input-major（layer2）、
 *      去 0.5 描边改 elevation-panel 阴影；PlanReview 全宽警示带 + summary 14/16/12 + footer 8/16/12；
 *      标题 15/22/500 单行、摘要 14/24 两行、反馈 11/16；保留 warn 圆点与 error 令牌钉点。
 *   C. DesktopApprovalCard：layer2 卡片底；RiskTrigger 改 warning Tag 胶囊（999、1/8、11/17/500、
 *      warn-primary 字与 12% 底，hover 18% / active 22%）。
 *   D. DesktopGoalBar：label 13/24/500、objective 13/20 primary-dimmed、动作组 gap 8、行 gap 10；
 *      图标钮 label-tertiary → hover secondary + interactive-bg-hover 底、disabled 0.4；提示 12/20。
 *   E. DesktopReplyActions：失败提示 13/20 + 左内距 4；图标 label-tertiary → hover secondary；
 *      禁用只靠 enabled(false) 原生单层灰化（fork 仅不可用态显式 0.4）。
 *   F. DesktopPlanModeChip：前景 state-business-primary（不再 sys.color.brand），图标同色，行高 20 保留。
 *
 * 用法：
 *   node tools/check-visual-followup-a.mjs             # 主跑
 *   node tools/check-visual-followup-a.mjs --self-test # 变异自检（必须全部判红）
 * 退出码：0 通过；1 判定失败；3 自检变异锚点未命中/未判红。
 */
import { existsSync, readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const FILES = {
  baseTokens: 'entry/src/main/resources/base/element/desktop_surface_tokens.json',
  darkTokens: 'entry/src/main/resources/dark/element/desktop_surface_tokens.json',
  basePlan: 'entry/src/main/resources/base/element/desktop_plan_mode_color.json',
  darkPlan: 'entry/src/main/resources/dark/element/desktop_plan_mode_color.json',
  pane: 'entry/src/main/ets/desktop/DesktopInteractionPane.ets',
  approval: 'entry/src/main/ets/desktop/DesktopApprovalCard.ets',
  goal: 'entry/src/main/ets/desktop/DesktopGoalBar.ets',
  conversation: 'entry/src/main/ets/desktop/DesktopConversationPane.ets',
  reply: 'entry/src/main/ets/desktop/DesktopReplyActions.ets',
  userActions: 'entry/src/main/ets/desktop/DesktopUserMessageActions.ets',
  scroll: 'entry/src/main/ets/desktop/DesktopChatScrollControls.ets',
  chip: 'entry/src/main/ets/desktop/DesktopPlanModeChip.ets',
};

function load() {
  const texts = {};
  for (const [key, rel] of Object.entries(FILES)) {
    const abs = join(ROOT, rel);
    texts[key] = existsSync(abs) ? readFileSync(abs, 'utf8').replace(/\r\n/g, '\n') : '';
  }
  return texts;
}

function count(text, needle) {
  if (!needle) return 0;
  let n = 0;
  let at = 0;
  while ((at = text.indexOf(needle, at)) !== -1) { n += 1; at += needle.length; }
  return n;
}

function parseMap(text, rel, problems) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    problems.push(`\u2717 [A0] ${rel}：JSON 解析失败（${err.message}）`);
    return null;
  }
  if (!parsed || !Array.isArray(parsed.color)) {
    problems.push(`\u2717 [A0] ${rel}：顶层缺少 color 数组`);
    return null;
  }
  const map = {};
  for (const row of parsed.color) {
    if (row && typeof row.name === 'string' && typeof row.value === 'string') { map[row.name] = row.value; }
  }
  return map;
}

function expectValue(map, rel, name, expect, field, problems, code) {
  if (!map) return;
  if (!(name in map)) {
    problems.push(`\u2717 [${code}] ${rel}：缺少令牌 ${name}（期望 ${expect}）`);
    return;
  }
  if (map[name].trim().toLowerCase() !== expect.toLowerCase()) {
    problems.push(`\u2717 [${code}] ${rel}：${name} = ${map[name]}，期望 ${expect}（${field}）`);
  }
}

function replayReplyStates(source) {
  const names = ['revealed', 'actionHovered', 'actionBackground', 'iconColor', 'readEnabled', 'shareEnabled', 'rateEnabled'];
  const body = names.map(name => {
    const start = source.indexOf('private ' + name + '(');
    const end = source.indexOf('\n  }', start);
    if (start < 0 || end < 0) throw Error(name);
    return source.slice(start, end + 4);
  }).join('\n');
  const View = runInNewContext(stripTypeScriptTypes('(class Reply { ' + body + ' })'),
    { Color: { Transparent: 'transparent' }, $r: key => key });
  const view = Object.assign(new View(), { revealOnHover: true, reading: false, replyMedia: {},
    mediaTextAvailable: true, canFork: true });
  if (view.revealed()) return false;
  view.reading = true;
  if (!view.revealed()) return false;
  // ReadAloud.module.css: `.action[data-read-aloud='playing']` 用 business-primary；hover 时 secondary 优先。
  view.hoveredAction = '';
  if (view.iconColor('read', false) !== 'app.color.desktop_state_business_primary') return false;
  view.hoveredAction = 'read';
  if (view.iconColor('read', false) !== 'app.color.desktop_surface_label_secondary') return false;
  view.hoveredAction = '';
  view.reading = false;
  for (const [id, flag] of [['fork', 'forking'], ['share', 'sharing'], ['desktopReplyLike', 'ratingPending'],
    ['desktopReplyDislike', 'choosing'], ['read', 'mediaTextAvailable']]) {
    view.hoveredAction = id;
    if (view.actionBackground(id) !== 'app.color.desktop_surface_hover' ||
      view.iconColor(id, false) !== 'app.color.desktop_surface_label_secondary' ||
      view.iconColor(id, true) !== 'app.color.desktop_surface_label_tertiary') return false;
    view[flag] = flag !== 'mediaTextAvailable';
    if (view.actionBackground(id) !== 'transparent' ||
      view.iconColor(id, false) !== 'app.color.desktop_surface_label_tertiary') return false;
    view[flag] = flag === 'mediaTextAvailable';
  }
  return true;
}

export function judge(texts) {
  const problems = [];
  const need = (id, ok, msg) => { if (!ok) problems.push(`\u2717 [${id}] ${msg}`); };

  // ---------- A. 资源令牌精确值 ----------
  const baseTokens = parseMap(texts.baseTokens, FILES.baseTokens, problems);
  const darkTokens = parseMap(texts.darkTokens, FILES.darkTokens, problems);
  expectValue(baseTokens, FILES.baseTokens, 'desktop_surface_warn_tertiary', '#FEF5E7', 'amber-100', problems, 'A1');
  expectValue(darkTokens, FILES.darkTokens, 'desktop_surface_warn_tertiary', '#27241F', 'amber-900', problems, 'A1');
  for (const [name, v] of [['desktop_surface_warn_tint', '#1FF59E0B'],
    ['desktop_surface_warn_tint_hover', '#2EF59E0B'], ['desktop_surface_warn_tint_active', '#38F59E0B']]) {
    expectValue(baseTokens, FILES.baseTokens, name, v, 'base', problems, 'A1');
    expectValue(darkTokens, FILES.darkTokens, name, v, 'dark', problems, 'A1');
  }
  // 卡片底色 specific-input-major = layer2（亮 #FFFFFF / 暗 #2C2C2E）。
  expectValue(baseTokens, FILES.baseTokens, 'desktop_surface_layer2', '#FFFFFF', 'base', problems, 'A1');
  expectValue(darkTokens, FILES.darkTokens, 'desktop_surface_layer2', '#2C2C2E', 'dark', problems, 'A1');

  const basePlan = parseMap(texts.basePlan, FILES.basePlan, problems);
  const darkPlan = parseMap(texts.darkPlan, FILES.darkPlan, problems);
  expectValue(basePlan, FILES.basePlan, 'desktop_plan_mode_fill', '#E4EDFD', 'deepseek-100', problems, 'A2');
  expectValue(darkPlan, FILES.darkPlan, 'desktop_plan_mode_fill', '#34415B', 'deepseek-800', problems, 'A2');
  expectValue(basePlan, FILES.basePlan, 'desktop_plan_mode_hover', '#DAE6FC', 'base 6% mix', problems, 'A2');
  expectValue(darkPlan, FILES.darkPlan, 'desktop_plan_mode_hover', '#384765', 'dark 6% mix', problems, 'A2');
  for (const key of ['basePlan', 'darkPlan']) {
    need('A2', !/#1A3367E3|#263367E3|#267397F7|#357397F7/i.test(texts[key]),
      `${FILES[key]}：仍残留半透明旧蓝（应改 state-business-tertiary 实底）`);
  }

  // ---------- B. DesktopInteractionPane：PlanReview + 卡片底 ----------
  const pane = texts.pane;
  need('B1', pane.includes('.backgroundColor($r(\'app.color.desktop_surface_layer2\'))'),
    'DesktopInteractionPane：Question/PlanReview 卡片底色未接 desktop_surface_layer2（specific-input-major）');
  need('B1', !pane.includes('app.color.workspace_panel'),
    'DesktopInteractionPane：仍引用 app.color.workspace_panel（应改 specific-input-major）');
  need('B2', !pane.includes('.border({ width: QUESTION_CARD_BORDER'),
    'DesktopInteractionPane：卡片仍保留额外 0.5 border（WebUI 为 border:0，描边由 elevation-panel 阴影承担）');
  need('B2', pane.includes('.shadow(ShadowStyle.OUTER_DEFAULT_MD).clip(true)'),
    'DesktopInteractionPane：卡片缺 elevation-panel 阴影/裁切');
  need('B3', count(pane, "Circle().width(6).height(6).fill(this.questionLocked() ? $r('sys.color.font_tertiary') :\n            $r('app.color.desktop_state_warn_primary'))") === 1,
    'DesktopInteractionPane：PlanReview 警示带 StateDot（10 槽内 6px 圆点 / warn-primary；锁定态 font_tertiary）锚点缺失');
  need('B4', pane.includes('.padding({ left: 16, right: 16, top: 12, bottom: 12 }).alignItems(VerticalAlign.Center)\n        .backgroundColor($r(\'app.color.desktop_surface_warn_tertiary\'))'),
    'DesktopInteractionPane：PlanReview 警示带缺 12/16 内距 + state-warn-tertiary 实底');
  need('B5', pane.includes('.fontSize(Fs.SECONDARY)\n          .lineHeight(DESKTOP_TYPE_SMALL_LINE).fontColor($r(\'app.color.desktop_state_warn_primary\'))'),
    'DesktopInteractionPane：PlanReview 警示带标题应为 14/20 + warn-primary 字色');
  need('B6', pane.includes('.padding({ left: 16, right: 16, top: 14, bottom: 12 })'),
    'DesktopInteractionPane：PlanReview summary 内距应为 14/16/12');
  need('B6', pane.includes('.fontSize(Fs.SUBHEAD).lineHeight(DESKTOP_TYPE_TABLE_LINE)\n          .fontWeight(FontWeight.Medium).key(\'desktopPlanReviewTitle\')\n          .maxLines(1)'),
    'DesktopInteractionPane：PlanReview 标题应为 15/22/500 单行');
  need('B6', pane.includes('.fontSize(Fs.SECONDARY).lineHeight(DESKTOP_TYPE_BODY_LINE)') && pane.includes('.key(\'desktopPlanReviewSummary\')\n            .maxLines(2)'),
    'DesktopInteractionPane：PlanReview 摘要应为 14/24 两行');
  need('B7', pane.includes('.padding({ left: 16, right: 16, top: 8, bottom: 12 }).alignItems(VerticalAlign.Center)'),
    'DesktopInteractionPane：PlanReview footer 内距应为 8/16/12');
  need('B7', pane.includes('.fontSize(Fs.MICRO).lineHeight(QUESTION_REVIEW_FEEDBACK_LINE)'),
    'DesktopInteractionPane：PlanReview 反馈行应为 11/16');
  need('B8', count(pane, "$r('app.color.desktop_state_error_primary')") === 7,
    'DesktopInteractionPane：desktop_state_error_primary 钉点应保持 7 处');

  // ---------- C. DesktopApprovalCard ----------
  const approval = texts.approval;
  need('C1', approval.includes('.alignItems(HorizontalAlign.Start).backgroundColor($r(\'app.color.desktop_surface_layer2\'))'),
    'DesktopApprovalCard：卡片底色未接 desktop_surface_layer2（specific-input-major）');
  need('C1', !approval.includes('app.color.workspace_panel'),
    'DesktopApprovalCard：仍引用 app.color.workspace_panel');
  need('C2', approval.includes(".padding({ left: 8, right: 8, top: 1, bottom: 1 }).borderRadius(Radius.PILL)\n        .backgroundColor(this.riskTagFill())"),
    'DesktopApprovalCard：RiskTrigger 缺 warning Tag 胶囊（999 圆角、1/8 内距、riskTagFill 底）');
  need('C3', approval.includes('const APPROVAL_RISK_TAG_LINE: number = 17;')
    && approval.includes('.fontSize(Fs.MICRO).lineHeight(APPROVAL_RISK_TAG_LINE)\n          .fontWeight(FontWeight.Medium).fontColor($r(\'app.color.desktop_state_warn_primary\'))'),
  'DesktopApprovalCard：RiskTrigger 字色应为 11/17/500 + warn-primary');
  need('C4', approval.includes(".colorFilter($r('app.color.desktop_state_warn_primary')).accessibilityLevel('no')"),
    'DesktopApprovalCard：风险图标未接 warn-primary 前景');
  need('C5', approval.includes("if (this.riskPressed) { return $r('app.color.desktop_surface_warn_tint_active'); }")
    && approval.includes("if (this.riskHovered) { return $r('app.color.desktop_surface_warn_tint_hover'); }")
    && approval.includes("return $r('app.color.desktop_surface_warn_tint');"),
  'DesktopApprovalCard：warning Tag 缺 active 22% / hover 18% / 静止 12% 底切换');
  need('C6', approval.includes('this.riskPressed = event.type === TouchType.Down;')
    && approval.includes('@State private riskHovered: boolean = false;')
    && approval.includes('@State private riskPressed: boolean = false;'),
  'DesktopApprovalCard：RiskTrigger 缺 hover/按压状态跟踪');
  need('C7', count(approval, '.enabled(this.canAnswer()).focusBox(desktopFocusBox()).focusOnTouch(false)') === 3
    && !approval.slice(approval.indexOf('private Actions()')).includes('.opacity('),
  'DesktopApprovalCard：三按钮须仅靠 .enabled(this.canAnswer()) 原生单层灰化（Button.module.css .button:disabled 0.4），不得再叠 .opacity');
  need('C8', approval.includes('Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center,\n          space: { main: LengthMetrics.vp(8), cross: LengthMetrics.vp(4) } })')
    && approval.includes(".key('desktopApprovalReason').flexShrink(1)")
    && approval.includes(".key('desktopApprovalReason').flexShrink(1).fontSize(Fs.SUBHEAD).lineHeight(24)")
    && !approval.includes(".key('desktopApprovalReason').layoutWeight(1)"),
  'DesktopApprovalCard：标题行应 flex-wrap + center 对齐（gap 8/4），风险 Tag 紧随标题而非被 layoutWeight 推到右端');
  need('C9', approval.includes(".key('desktopCuaApprovalRisk').id(this.riskFocusId).padding(0).focusBox(desktopFocusBox()).focusOnTouch(false).height(28)"),
    'DesktopApprovalCard：风险 Tag 触发钮应保持 Button sm 高度 28（ApprovalWarning.tsx size="sm"）');
  need('C10', approval.includes(".key('desktopCuaApprovalSubject').fontSize(Fs.TITLE_S)\n              .fontWeight(FontWeight.Bold)"),
    'DesktopApprovalCard：应用名 strong 应为 16/700（不是 Medium）');
  need('C11', approval.includes("Text($r('app.string.desktop_cua_approval_risk_title')).key('desktopCuaApprovalRiskTitle')\n            .width('100%').fontSize(Fs.SUBHEAD).lineHeight(24)"),
    'DesktopApprovalCard：风险弹层标题应为 15/24/500（warningTitle 15px）');
  need('C12', approval.includes(".color($r('app.color.desktop_hairline_l2')).accessibilityLevel('no')"),
    'DesktopApprovalCard：风险末段分隔线应 border-l2（desktop_hairline_l2）');

  // ---------- D. DesktopGoalBar ----------
  const goal = texts.goal;
  need('D1', goal.includes("import { DESKTOP_TYPE_BODY_LINE, DESKTOP_TYPE_SMALL_LINE } from './DesktopSurfaceTokens';"),
    'DesktopGoalBar：未引入行高令牌常量');
  need('D2', goal.includes('.fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_BODY_LINE).fontWeight(FontWeight.Medium)'),
    'DesktopGoalBar：label 应为 13/24/500');
  need('D2', goal.includes('.fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_SMALL_LINE)\n              .fontColor($r(\'app.color.desktop_surface_label_primary_dimmed\')).layoutWeight(1)'),
    'DesktopGoalBar：objective 应为 13/20 + label-primary-dimmed');
  need('D3', count(goal, 'Row({ space: 10 })') >= 3 && count(goal, 'Row({ space: 8 })') >= 2,
    'DesktopGoalBar：Row gap 应为 bar 10 / 动作组 8');
  need('D4', goal.includes('.colorFilter(this.hoveredButton === id && active && !this.busy ?\n          $r(\'app.color.desktop_surface_label_secondary\') : $r(\'app.color.desktop_surface_label_tertiary\'))'),
    'DesktopGoalBar：图标钮 hover 前景应 label-tertiary → label-secondary');
  need('D4', goal.includes('.backgroundColor(this.hoveredButton === id && active && !this.busy ?\n        $r(\'app.color.desktop_surface_hover\') : Color.Transparent)')
    && goal.includes('.opacity(active && !this.busy ? 1 : 0.4)')
    && goal.includes('.onHover((hovered: boolean): void => {\n        if (hovered && active && !this.busy) { this.hoveredButton = id; }'),
  'DesktopGoalBar：图标钮缺 hover 底 / disabled 0.4 / 自绘 hover');
  need('D4', goal.includes("}).hoverEffect(HoverEffect.None)"),
    'DesktopGoalBar：图标钮应改用 HoverEffect.None 自绘 hover');
  need('D5', goal.includes('.colorFilter($r(\'app.color.desktop_surface_label_tertiary\'))'),
    'DesktopGoalBar：goalGlyph 前景应为 label-tertiary');
  need('D6', goal.includes('.fontSize(Fs.CAPTION).lineHeight(DESKTOP_TYPE_SMALL_LINE)\n          .fontColor($r(\'app.color.desktop_state_error_primary\'))'),
    'DesktopGoalBar：提示行应为 12/20 + error');

  // ---------- E. DesktopReplyActions ----------
  const reply = texts.reply;
  need('E1', reply.includes("import { DESKTOP_TYPE_SMALL_LINE } from './DesktopSurfaceTokens';"),
    'DesktopReplyActions：未引入行高令牌常量');
  need('E1', reply.includes('.fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_SMALL_LINE).padding({ left: 4 })\n          .fontColor($r(\'sys.color.font_tertiary\')).maxLines(2)'),
    'DesktopReplyActions：失败/加载提示应为 13/20 + 左内距 4');
  need('E1', !reply.includes('.fontSize(Fs.CAPTION).lineHeight(17).fontColor($r(\'sys.color.font_tertiary\')).maxLines(2)'),
    'DesktopReplyActions：失败提示仍是旧 12/17 档');
  need('E2', reply.includes("if (!active && this.actionHovered(actionId)) { return $r('app.color.desktop_surface_label_secondary'); }\n    return $r('app.color.desktop_surface_label_tertiary');")
    && reply.includes('.colorFilter(this.iconColor(actionId, active))'),
  'DesktopReplyActions：图标未接 label-tertiary → hover label-secondary');
  need('E3', !/\.opacity\(this\.(rateEnabled|readEnabled|shareEnabled)\(\)/.test(reply)
    && reply.includes('.opacity(this.canFork || this.forking ? 1 : 0.4)'),
  'DesktopReplyActions：rate/read/share 禁用只用 enabled(false) 原生单层灰化，不得叠 opacity 0.4；fork 仅不可用态显式 0.4');
  const userActions = texts.userActions || '';
  need('E8', userActions.includes('.enabled(this.text.length > 0)') && !userActions.includes('.opacity(this.text.length'),
    'DesktopUserMessageActions：空文本复制禁用只用 enabled(false) 原生单层灰化，不得叠 opacity 0.4');

  let pointer = false;
  try { pointer = replayReplyStates(reply); } catch { /* Missing or invalid methods fail E4. */ }
  need('E4', pointer && reply.includes('motionDuration(80,') && reply.includes('curve: Curve.Ease'),
    'DesktopReplyActions：悬停、禁用、朗读保持可见或 80ms 渐显回退');
  need('E5', texts.conversation.includes('replyMedia: this.replyMedia, bodySize: this.typography.textSize') &&
    count(reply, '.width(this.bodySize + 14).height(this.bodySize + 14).padding(0).stateEffect(false)') === 6 &&
    reply.includes('Image(resource).width(this.bodySize + 2).height(this.bodySize + 2)') &&
    reply.includes('desktopSecondaryFontSize(this.bodySize) - 1') && reply.includes('24 + desktopContentFontDelta(this.bodySize)'),
    'DesktopReplyActions：助手尾栏按钮、图标与时钟应跟随正文字号');
  need('E6', reply.includes("if (actionId === 'read' && this.reading && !this.actionHovered(actionId)) { return $r('app.color.desktop_state_business_primary'); }"),
    'DesktopReplyActions：朗读中图标应为 state-business-primary（ReadAloud playing），hover 时才切 secondary');
  need('E7', reply.includes("        }.margin({ left: 8 })\n      }\n      if (this.clock() !== '')")
    && reply.includes(".margin({ left: !this.compactUsage && this.turnUsage !== undefined ? 0 : 8 }).maxLines(1)"),
    'DesktopReplyActions：usage 与时钟按 .endInfo 成组（usage margin-left 8，组内 gap 8，时钟不再叠 8）');

  // ---------- G. DesktopChatHistoryEdge（更多 / 重试 / 加载中） ----------
  const scroll = texts.scroll;
  expectValue(baseTokens, FILES.baseTokens, 'desktop_surface_hover_solid', '#F1F3F5', 'interactive-bg-hover-solid', problems, 'G1');
  expectValue(darkTokens, FILES.darkTokens, 'desktop_surface_hover_solid', '#353638', 'interactive-bg-hover-solid', problems, 'G1');
  expectValue(baseTokens, FILES.baseTokens, 'desktop_surface_label_secondary', '#61666B', 'label-secondary', problems, 'G2');
  expectValue(darkTokens, FILES.darkTokens, 'desktop_surface_label_secondary', '#CFD3D6', 'label-secondary', problems, 'G2');
  need('G1', scroll.includes(".backgroundColor($r('app.color.desktop_surface_hover_solid'))") && !scroll.includes('app.color.composer_selector_fill'),
    'DesktopChatHistoryEdge：更多/重试钮底色应为 interactive-bg-hover-solid（desktop_surface_hover_solid），不得用 composer_selector_fill 近似');
  need('G2', scroll.includes("DESKTOP_TYPE_BADGE_LINE } from './DesktopSurfaceTokens'")
    && scroll.includes(".fontSize(Fs.CAPTION).lineHeight(DESKTOP_TYPE_BADGE_LINE).fontColor($r('app.color.desktop_surface_label_secondary'))")
    && !scroll.includes('.lineHeight(18)') && !scroll.includes('sys.color.font_secondary'),
    'DesktopChatHistoryEdge：文字应为 12/18（DESKTOP_TYPE_BADGE_LINE）+ label-secondary，不写死 18、不取系统 font_secondary');
  need('G3', scroll.includes('.height(26).padding({ left: 12, right: 12 }).borderRadius(Radius.S)')
    && scroll.includes('.opacity(desktopChatCanLoadHistory(this.status) ? 1 : 0.6)')
    && scroll.includes('if (desktopChatCanLoadHistory(this.status)) { this.onLoad(); }\n        }).hoverEffect(HoverEffect.None)'),
  'DesktopChatHistoryEdge：26 高 / 12 横内距 / 8 圆角 / disabled 0.6 保留，且原版无 hover 样式（HoverEffect.None）');

  // ---------- F. DesktopPlanModeChip ----------
  const chip = texts.chip;
  need('F1', chip.includes('.fontColor($r(\'app.color.desktop_state_business_primary\')).accessibilityLevel(\'no\')')
    && !chip.includes('sys.color.brand'),
  'DesktopPlanModeChip：前景应为 state-business-primary（不得回退 sys.color.brand）');
  need('F2', chip.includes(".colorFilter($r('app.color.desktop_state_business_primary'))"),
    'DesktopPlanModeChip：图标前景应随 state-business-primary');
  need('F3', chip.includes('.lineHeight(DESKTOP_TYPE_SMALL_LINE).fontWeight(FontWeight.Medium)'),
    'DesktopPlanModeChip：13/20/500 行高不得回退');
  need('F4', count(chip, "$r('app.color.desktop_state_error_primary')") === 1,
    'DesktopPlanModeChip：desktop_state_error_primary 钉点应保持 1 处');

  return problems;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const texts = load();
  const missing = Object.entries(FILES).filter(([, rel]) => !existsSync(join(ROOT, rel)));
  if (missing.length) {
    for (const [, rel] of missing) console.error(`\u2717 缺少受检文件：${rel}`);
    process.exit(1);
  }
  const problems = judge(texts);
  if (problems.length) {
    for (const p of problems) console.error(p);
    console.error(`\u2717 视觉 follow-up A 门禁失败：${problems.length} 处`);
    process.exit(1);
  }
  console.log('PASS 视觉 follow-up A：PlanReview 警示带/排版、卡片 specific-input-major 底色、'
    + 'Approval 风险 Tag 胶囊与 hover/active、GoalBar 排版/动作组/hover、ReplyActions/UserMessageActions 提示/图标 hover/禁用单层灰化、'
    + 'PlanModeChip state-business-primary 实底与令牌取值均对齐 WebUI');

  if (process.argv.includes('--self-test')) {
    const mutations = [
      ['baseTokens', (t) => t.replace('"desktop_surface_warn_tertiary", "value": "#FEF5E7"', '"desktop_surface_warn_tertiary", "value": "#FEF5E8"'), /\[A1\]/],
      ['darkTokens', (t) => t.replace('"desktop_surface_warn_tertiary", "value": "#27241F"', '"desktop_surface_warn_tertiary", "value": "#27241E"'), /\[A1\]/],
      ['baseTokens', (t) => t.replace('"desktop_surface_warn_tint_hover", "value": "#2EF59E0B"', '"desktop_surface_warn_tint_hover", "value": "#2EF59E0C"'), /\[A1\]/],
      ['darkTokens', (t) => t.replace('"desktop_surface_layer2", "value": "#2C2C2E"', '"desktop_surface_layer2", "value": "#2C2C2F"'), /\[A1\]/],
      ['basePlan', (t) => t.replace('"desktop_plan_mode_hover", "value": "#DAE6FC"', '"desktop_plan_mode_hover", "value": "#1A3367E3"'), /\[A2\]/],
      ['darkPlan', (t) => t.replace('"desktop_plan_mode_fill", "value": "#34415B"', '"desktop_plan_mode_fill", "value": "#267397F7"'), /\[A2\]/],
      ['pane', (t) => t.replace(".borderRadius(Radius.XL).backgroundColor($r('app.color.desktop_surface_layer2'))", ".borderRadius(Radius.XL).backgroundColor($r('app.color.workspace_panel'))"), /\[B1\]/],
      ['pane', (t) => t.replace('.shadow(ShadowStyle.OUTER_DEFAULT_MD).clip(true)', ''), /\[B2\]/],
      ['pane', (t) => t.replace('Circle().width(6).height(6)', 'Circle().width(7).height(7)'), /\[B3\]/],
      ['pane', (t) => t.replace(".backgroundColor($r('app.color.desktop_surface_warn_tertiary'))", ".backgroundColor($r('app.color.desktop_surface_hover'))"), /\[B4\]/],
      ['pane', (t) => t.replace(".fontSize(Fs.SECONDARY)\n          .lineHeight(DESKTOP_TYPE_SMALL_LINE).fontColor($r('app.color.desktop_state_warn_primary'))", ".fontSize(Fs.SECONDARY)\n          .lineHeight(DESKTOP_TYPE_BODY_LINE).fontColor($r('app.color.desktop_state_warn_primary'))"), /\[B5\]/],
      ['pane', (t) => t.replace('.fontSize(Fs.SUBHEAD).lineHeight(DESKTOP_TYPE_TABLE_LINE)', '.fontSize(Fs.TITLE_S).lineHeight(DESKTOP_TYPE_TABLE_LINE)'), /\[B6\]/],
      ['pane', (t) => t.replace('.padding({ left: 16, right: 16, top: 8, bottom: 12 }).alignItems(VerticalAlign.Center)', '.padding({ left: 16, right: 16, top: 10, bottom: 12 }).alignItems(VerticalAlign.Center)'), /\[B7\]/],
      ['pane', (t) => t.replace(".fontColor($r('app.color.desktop_state_error_primary'))", ".fontColor($r('sys.color.font_tertiary'))"), /\[B8\]/],
      ['approval', (t) => t.replace('app.color.desktop_surface_layer2', 'app.color.workspace_panel'), /\[C1\]/],
      ['approval', (t) => t.replace('.borderRadius(Radius.PILL)', '.borderRadius(Radius.XS)'), /\[C2\]/],
      ['approval', (t) => t.replace('const APPROVAL_RISK_TAG_LINE: number = 17;', 'const APPROVAL_RISK_TAG_LINE: number = 18;'), /\[C3\]/],
      ['approval', (t) => t.replace(".colorFilter($r('app.color.desktop_state_warn_primary')).accessibilityLevel('no')", ".accessibilityLevel('no')"), /\[C4\]/],
      ['approval', (t) => t.replace("if (this.riskPressed) { return $r('app.color.desktop_surface_warn_tint_active'); }", "if (this.riskPressed) { return $r('app.color.desktop_surface_warn_tint_hover'); }"), /\[C5\]/],
      ['approval', (t) => t.replace('this.riskPressed = event.type === TouchType.Down;', 'this.riskPressed = false;'), /\[C6\]/],
      ['approval', (t) => t.replace(
        '.enabled(this.canAnswer()).focusBox(desktopFocusBox()).focusOnTouch(false)\n        .hoverEffect(HoverEffect.None)',
        '.enabled(this.canAnswer()).focusBox(desktopFocusBox()).focusOnTouch(false)\n        .hoverEffect(HoverEffect.None).opacity(this.canAnswer() ? 1 : 0.4)'), /\[C7\]/],
      ['approval', (t) => t.replace('Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center,', 'Flex({ wrap: FlexWrap.NoWrap, alignItems: ItemAlign.Center,'), /\[C8\]/],
      ['approval', (t) => t.replace('.focusOnTouch(false).height(28)', '.focusOnTouch(false)'), /\[C9\]/],
      ['approval', (t) => t.replace(".fontWeight(FontWeight.Bold).fontColor($r('sys.color.font_primary'))", ".fontWeight(FontWeight.Medium).fontColor($r('sys.color.font_primary'))"), /\[C10\]/],
      ['approval', (t) => t.replace("key('desktopCuaApprovalRiskTitle')\n            .width('100%').fontSize(Fs.SUBHEAD).lineHeight(24)", "key('desktopCuaApprovalRiskTitle')\n            .width('100%').fontSize(Fs.SECONDARY).lineHeight(24)"), /\[C11\]/],
      ['approval', (t) => t.replace(".color($r('app.color.desktop_hairline_l2')).accessibilityLevel('no')", ".color($r('app.color.workspace_border')).accessibilityLevel('no')"), /\[C12\]/],
      ['goal', (t) => t.replace("import { DESKTOP_TYPE_BODY_LINE, DESKTOP_TYPE_SMALL_LINE } from './DesktopSurfaceTokens';", ''), /\[D1\]/],
      ['goal', (t) => t.replace(".fontColor($r('app.color.desktop_surface_label_primary_dimmed')).layoutWeight(1)", ".fontColor($r('sys.color.font_secondary')).layoutWeight(1)"), /\[D2\]/],
      ['goal', (t) => t.replace('Row({ space: 8 }) {\n            this.IconButton($r(\'app.media.dsh_dock_edit\')', 'Row({ space: 10 }) {\n            this.IconButton($r(\'app.media.dsh_dock_edit\')'), /\[D3\]/],
      ['goal', (t) => t.replace('}).hoverEffect(HoverEffect.None)', '}).hoverEffect(HoverEffect.Auto)'), /\[D4\]/],
      ['reply', t => t.replace(' || this.copied || this.reading;', ' || this.copied;'), /\[E4\]/],
      ['reply', t => t.replace('desktop_surface_hover', 'workspace_selection'), /\[E4\]/],
      ['reply', t => t.replace("if (id === 'share') { return this.shareEnabled(); }", ''), /\[E4\]/],
      ['reply', t => t.replace('.width(this.bodySize + 14)', '.width(28)'), /\[E5\]/],
      ['reply', (t) => t.replace('.padding({ left: 4 })', '.padding({ left: 0 })'), /\[E1\]/],
      ['reply', (t) => t.replace("if (!active && this.actionHovered(actionId)) { return $r('app.color.desktop_surface_label_secondary'); }", ''), /\[E2\]/],
      ['reply', (t) => t.replace('.enabled(this.rateEnabled()).focusOnTouch(false).focusBox(desktopFocusBox())', '.enabled(this.rateEnabled()).focusOnTouch(false).focusBox(desktopFocusBox())\n      .opacity(this.rateEnabled() ? 1 : 0.4)'), /\[E3\]/],
      ['reply', (t) => t.replace('.opacity(this.canFork || this.forking ? 1 : 0.4)', '.opacity(this.canFork && !this.forking ? 1 : 0.4)'), /\[E3\]/],
      ['userActions', (t) => t.replace('.enabled(this.text.length > 0)', '.enabled(this.text.length > 0)\n        .opacity(this.text.length > 0 ? 1 : 0.4)'), /\[E8\]/],
      ['reply', (t) => t.replace("if (actionId === 'read' && this.reading && !this.actionHovered(actionId)) { return $r('app.color.desktop_state_business_primary'); }\n", ''), /\[E6\]/],
      ['reply', (t) => t.replace('        }.margin({ left: 8 })\n', '        }\n'), /\[E7\]/],
      ['reply', (t) => t.replace('.margin({ left: !this.compactUsage && this.turnUsage !== undefined ? 0 : 8 })', '.margin({ left: 8 })'), /\[E7\]/],
      ['chip', (t) => t.replace(".fontColor($r('app.color.desktop_state_business_primary')).accessibilityLevel('no')", ".fontColor($r('sys.color.brand')).accessibilityLevel('no')"), /\[F1\]/],
      ['scroll', (t) => t.replace(".backgroundColor($r('app.color.desktop_surface_hover_solid'))", ".backgroundColor($r('app.color.composer_selector_fill'))"), /\[G1\]/],
      ['scroll', (t) => t.replace(".fontSize(Fs.CAPTION).lineHeight(DESKTOP_TYPE_BADGE_LINE).fontColor($r('app.color.desktop_surface_label_secondary'))", ".fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))"), /\[G2\]/],
      ['scroll', (t) => t.replace('.lineHeight(DESKTOP_TYPE_BADGE_LINE)', '.lineHeight(18)'), /\[G2\]/],
      ['scroll', (t) => t.replace('DESKTOP_RADIUS_PILL, DESKTOP_TYPE_BADGE_LINE } from', 'DESKTOP_RADIUS_PILL } from'), /\[G2\]/],
      ['scroll', (t) => t.replace('}).hoverEffect(HoverEffect.None)', '}).hoverEffect(HoverEffect.Auto)'), /\[G3\]/],
      ['chip', (t) => t.replace(".colorFilter($r('app.color.desktop_state_business_primary'))", ''), /\[F2\]/],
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
}