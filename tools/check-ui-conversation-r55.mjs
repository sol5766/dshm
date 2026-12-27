#!/usr/bin/env node
/**
 * 第 55 轮 R55-2（UI T）门禁：R54-3B-01/02/06/10 通用命令 / 压缩输出 / 反馈 toast / 用量胶囊对齐。
 *
 * 覆盖：
 *  B01 通用命令 fallback：DesktopCommandStatusHeader 24px 单行 disclosure，标题=命令名、右=状态 summary，
 *      仅多行 text 可展开且默认收起；保留实时查表、复制、执行状态、点击/键盘/焦点/a11y 与输出代码块面。
 *  B02 压缩输出 body：r16 / markdown_code_block_fill / desktop_hairline_l1 / margin 4px 0 4px 4px；保留 padding 12/16、
 *      maxHeight 260、失败色、24px 行与焦点/a11y 旧行为；运行态保留 API 图标 + desktop_chat_running_label，
 *      不再使用 LoadingProgress，并锁定 running 分支提示/无障碍/禁用守卫。
 *  B06 远程反馈 toast：desktop_toast_label / r16 / desktop_toast_fill / OUTER_DEFAULT_MD 同域统一；
 *      保留 16/12 padding、640 宽与 18×18 图标。
 *  B10 用量胶囊：只改消息尾部 turn 变体（gap 4 / lineHeight 24），dock 保持 gap 6 / line 20；trigger 尺寸不变。
 *
 * 用法：node tools/check-ui-conversation-r55.mjs [--self-test]
 * 退出码：0 通过；1 判定失败；2 --self-test 有变异体未判红 / 锚点漂移。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const D = 'entry/src/main/ets/desktop/';
const TARGETS = {
  pane: D + 'DesktopConversationPane.ets',
  compaction: D + 'DesktopCompactionRow.ets',
  toast: D + 'DesktopRemoteFeedbackToast.ets',
  usage: D + 'DesktopChatUsage.ets',
  question: D + 'DesktopQuestionHistoryView.ets',
  actions: D + 'DesktopUserMessageActions.ets'
};
const norm = (text) => text.replace(/\r\n/g, '\n');
const count = (text, needle) => text.split(needle).length - 1;

export function load() {
  const out = {};
  for (const [key, rel] of Object.entries(TARGETS)) {
    const abs = join(ROOT, rel);
    out[key] = existsSync(abs) ? norm(readFileSync(abs, 'utf8')) : '';
  }
  return out;
}

function slice(text, startAnchor, endAnchor) {
  const start = text.indexOf(startAnchor);
  if (start < 0) return '';
  const end = endAnchor === undefined ? text.length : text.indexOf(endAnchor, start + startAnchor.length);
  return text.slice(start, end < 0 ? text.length : end);
}

export function judge(src) {
  const problems = [];
  const bad = (code, msg) => problems.push(`[${code}] ${msg}`);
  const need = (code, cond, msg) => { if (!cond) bad(code, msg); };

  for (const [key, rel] of Object.entries(TARGETS)) {
    if (!src[key]) bad('SRC', `缺少受检文件 ${rel}`);
  }

  // ---- B01 通用命令 fallback ----
  {
    const pane = src.pane;
    const card = slice(pane, 'private CommandCard(', 'private interactionCacheValid');
    need('B01', card.length > 0, '未找到 ConversationPane.CommandCard');
    need('B01', card.includes('DesktopCommandStatusHeader({ name: this.liveTranscriptCommand(ownerId, row).name,'),
      'CommandCard 未按 GenericCommandCard 用命令名作标题（DesktopCommandStatusHeader.name）');
    need('B01', card.includes('this.liveTranscriptCommand(ownerId, row).completed < 0 ? this.conversationCopy.running')
      && card.includes('this.commandSummary(ownerId, row)'),
      'CommandCard 右侧 summary 未保留 running → 输出/状态口径');
    need('B01', card.includes('expandable: this.commandExpandable(ownerId, row)'),
      'CommandCard 未把多行可展开性交给 commandExpandable');
    need('B01', card.includes('expanded: this.expandedTranscriptDetails.includes(ownerId)'),
      'CommandCard 展开态未走 expandedTranscriptDetails（默认应收起）');
    need('B01', card.includes('if (this.liveTranscriptCommand(ownerId, row).text) {')
      && card.includes('text: this.liveTranscriptCommand(ownerId, row).text'),
      'CommandCard 丢失实时输出查表锚点（R27-3 稳定键就地更新）');
    need('B01', !card.includes('MarkdownRenderer(') && !card.includes('/${row.name}'),
      'CommandCard 仍常驻展开 MarkdownRenderer 大卡或显示 /${row.name} 标题');
    need('B01', pane.includes("private commandExpandable(ownerId: string, row: DesktopCommandRecord): boolean {\n    return this.liveTranscriptCommand(ownerId, row).text.includes('\\n');")
      || pane.includes("private commandExpandable(ownerId: string, row: DesktopCommandRecord): boolean {\n    return this.liveTranscriptCommand(ownerId, row).text.includes('\\n');"),
      'commandExpandable 未按 GenericCommandCard 仅在 text 含换行时可展开');
    need('B01', pane.includes("else { this.CommandCard(item.command, item.id) }"),
      '通用命令 fallback 调用点被改坏（应保留 else 分支）');

    const header = slice(pane, 'struct DesktopCommandStatusHeader', 'struct DesktopCommandOutput');
    need('B01', header.length > 0 && header.includes('Text(this.name)') && !header.includes('row.args'),
      'DesktopCommandStatusHeader 标题未取命令名 name');
    need('B01', header.includes('height(this.bodySize + 10)') && header.includes('desktopSecondaryFontSize(this.bodySize)'),
      'disclosure 行未保持 24px（bodySize+10）/ 次级字号');
    need('B01', header.includes('Circle({ width: 2, height: 2 })') && header.includes('desktop_surface_label_caption'),
      'CommandStatusRow 分隔圆点（2×2 label-caption）缺失');
    need('B01', header.includes("this.liveTranscriptCommand") === false && header.includes('expandable: boolean = false')
      && header.includes('expanded: boolean = false'),
      'DesktopCommandStatusHeader 默认应收起且由 prop 驱动');
    need('B01', header.includes('Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })')
      && header.includes('.focusBox(desktopFocusBox()).focusOnTouch(false)')
      && header.includes('.accessibilityGroup(true)')
      && header.includes('.accessibilityDescription(this.actionDescription())')
      && header.includes('.accessibilitySelected(this.expanded)')
      && header.includes('.onClick((): void => { this.onToggle(); })')
      && header.includes('.hoverEffect(HoverEffect.None)'),
      'disclosure Button 丢失 Normal/键盘/焦点/a11y 行为');
    need('B01', header.includes("desktop_question_collapse") && header.includes("desktop_question_expand"),
      'disclosure a11y 展开/折叠描述缺失');
    need('B01', header.includes("Image(this.leadingIcon())") && header.includes('dsh_compaction_api_outline')
      && header.includes('dsh_queue_chevron_down_outline') && header.includes('dsh_browser_chevron_right_outline'),
      'CommandStatusRow leading 图标/展开 chevron 缺失');
    need('B01', header.includes("this.failed ? $r('app.color.desktop_state_error_primary')"),
      'summary 失败态未取 state-error-primary');
    need('B01', header.includes('maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })'),
      'summary 未单行省略');

    const output = slice(pane, 'struct DesktopCommandOutput');
    need('B01', output.length > 0 && output.includes('.copyOption(CopyOptions.LocalDevice)'),
      'DesktopCommandOutput 丢失复制能力');
    need('B01', output.includes('.lineHeight(this.codeSize + 5)') && output.includes('.fontFamily(this.codeFamily)'),
      'DesktopCommandOutput 未使用代码字体/行高');
    need('B01', output.includes('.padding({ left: 16, right: 16, top: 12, bottom: 12 })')
      && output.includes('.margin({ left: 4, top: 4, bottom: 4 })')
      && output.includes('.constraintSize({ maxHeight: 260 })'),
      'DesktopCommandOutput 代码块面 padding/margin/maxHeight 不符 CommandStatusRow');
    need('B01', output.includes('.borderRadius(Radius.L)') && output.includes("$r('app.color.desktop_hairline_l1')")
      && output.includes("$r('app.color.markdown_code_block_fill')"),
      'DesktopCommandOutput 未对齐 CommandStatusRow（r16 / border-l1 / markdown-code-block）');
    need('B01', output.includes("this.failed ? $r('app.color.desktop_state_error_primary') : $r('sys.color.font_primary')"),
      'DesktopCommandOutput 失败色未取 state-error-primary');
  }

  // ---- B02 压缩输出 body ----
  {
    const compaction = src.compaction;
    const body = slice(compaction, 'if (this.expanded && this.details() !== undefined) {', 'if (this.failure !== undefined)');
    need('B02', body.length > 0, '未找到 DesktopCompactionRow 输出 body');
    need('B02', body.includes('.borderRadius(Radius.L)') && !body.includes('Radius.S'),
      '压缩输出 body 圆角未从 r8 改为 r16（Radius.L）');
    need('B02', body.includes("backgroundColor($r('app.color.markdown_code_block_fill'))")
      && !body.includes("backgroundColor($r('app.color.workspace_panel'))"),
      '压缩输出 body 底色未换 markdown_code_block_fill');
    need('B02', body.includes("borderColor($r('app.color.desktop_hairline_l1'))")
      && body.includes('.borderWidth(DESKTOP_HAIRLINE_BORDER)'),
      '压缩输出 body 描边未取 desktop_hairline_l1（CommandStatusRow .body border-l1）');
    need('B02', body.includes('.margin({ left: 4, top: 4, bottom: 4 })'),
      '压缩输出 body 缺 margin 4px 0 4px 4px（左/上/下 4）');
    need('B02', body.includes('.padding({ left: 16, right: 16, top: 12, bottom: 12 })')
      && body.includes('.constraintSize({ maxHeight: 260 })')
      && body.includes('.copyOption(CopyOptions.LocalDevice)'),
      '压缩输出 body 既有 padding 12/16、maxHeight 260、复制退化');
    need('B02', body.includes("this.failed() ? $r('app.color.desktop_state_error_primary')"),
      '压缩输出失败色旧回归丢失');
    need('B02', !compaction.includes('comp_divider') && compaction.includes('desktop_hairline_l1')
      && compaction.includes('desktop_question_collapse') && compaction.includes('focusBox(desktopFocusBox()).focusOnTouch(false)')
      && compaction.includes('height(this.bodySize + 10)')
      && compaction.includes('Circle({ width: 2, height: 2 })')
      && compaction.includes("$r('app.color.desktop_surface_label_tertiary')"),
      '压缩行旧回归（24px 行 / 焦点 / a11y / 无 comp_divider）丢失');
    const leading = slice(compaction, 'private leadingIcon(): Resource {', '@Builder');
    const header = slice(compaction, 'private Header()', 'private PreviewTooltip()');
    need('B02', !compaction.includes('LoadingProgress(')
      && leading.includes("return $r('app.media.dsh_compaction_api_outline');"),
      '压缩行运行态未保留 API 图标（不得回退 LoadingProgress）');
    need('B02', header.includes('Image(this.leadingIcon()).width(this.bodySize).height(this.bodySize)')
      && header.includes('.supportSvg2(true).draggable(false).accessibilityLevel(\'no\')'),
      '压缩行图标尺寸=bodySize / SVG / 无障碍屏蔽退化');
    need('B02', count(compaction, ".fontColor($r('app.color.desktop_chat_running_label'))") === 2
      && header.includes(".fontColor($r('app.color.desktop_chat_running_label')).maxLines(1)\n          .shaderStyle(this.titleShader())")
      && header.includes(".fontColor($r('app.color.desktop_chat_running_label')).shaderStyle(this.summaryShader())")
      && compaction.includes('private titleShader(): ShaderStyle {')
      && compaction.includes('private summaryShader(): ShaderStyle {')
      && count(header, 'if (this.running()) {') === 2,
      '压缩行运行态标题/摘要未取 desktop_chat_running_label + titleShader/summaryShader 扫光');
    need('B02', compaction.includes("if (this.opening || this.running()) { return $r('app.string.status_running'); }")
      && compaction.includes('.accessibilityStateDescription(this.statusLabel())'),
      '压缩行运行态无障碍状态提示（status_running / accessibilityStateDescription）丢失');
    need('B02', compaction.includes('private running(): boolean {')
      && compaction.includes("return this.row.status === 'running';")
      && compaction.includes('.enabled(!this.opening)'),
      '压缩行 running() 判定或打开中禁用守卫丢失');
  }

  // ---- R611 历史条：独立提问时间 / 继承历史分隔条 / 折叠压缩标记 ----
  {
    const pane = src.pane;
    const divider = slice(pane, '} else if (item.inheritedHistory === true) {', '} else if (item.message !== undefined) {');
    need('R611', divider.length > 0, '未找到 inheritedHistory 分隔条分支');
    need('R611', count(divider, "strokeWidth(DESKTOP_HAIRLINE_BORDER).color($r('app.color.desktop_hairline_l2'))") === 2
      && count(divider, '.constraintSize({ minWidth: 16 })') === 2,
      '继承历史分隔线应为 .5px border-l2 且两端 min-width 16');
    need('R611', divider.includes('Row({ space: 6 })') && divider.includes('Row({ space: 12 })'),
      '继承历史分隔：行 gap 12、caption 内 gap 6');
    need('R611', divider.includes("$r('app.color.desktop_surface_label_tertiary')")
      && divider.includes('.maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).flexShrink(1)'),
      '继承历史标题应取 label-tertiary 且单行省略');
    need('R611', divider.includes('desktopContentFontDelta(this.typography.textSize)') && !divider.includes('workspace_border'),
      '继承历史标题应随正文缩放且不再借 workspace_border');

    const compaction = src.compaction;
    const header = slice(compaction, 'private Header()', 'private PreviewTooltip()');
    need('R611', !compaction.includes('Column({ space: 4 })') && compaction.includes('Column() {'),
      '压缩标记行与展开/错误内容之间不得额外叠加 4px gap');
    need('R611', count(header, "$r('app.color.desktop_surface_label_tertiary')") >= 2
      && count(header, "$r('app.color.desktop_surface_label_secondary')") >= 2
      && !header.includes('sys.color.font_tertiary') && !header.includes('sys.color.font_secondary'),
      '压缩标记正常/hover 前景应取 label-tertiary / label-secondary 令牌');
    need('R611', compaction.includes("!this.opening && this.hoverActive()\n            ? $r('app.color.desktop_surface_hover') : Color.Transparent")
      && !header.includes('workspace_selection'),
      '压缩标记 hover 底色应为 desktop_surface_hover，禁用时不铺底');
    need('R611', count(compaction, '.lineHeight(24 + desktopContentFontDelta(this.bodySize))') >= 4,
      '压缩标记标题/摘要行高应为 24 + 正文增量');

    const question = src.question;
    need('R613', question.length > 0, '未找到 DesktopQuestionHistoryView');
    need('R613', question.includes('DesktopUserMessageActions({') && question.includes('questionReplyStyle: true'),
      '提问回复必须复用 DesktopUserMessageActions 并传 questionReplyStyle: true');
    need('R613', !question.includes('copyGeneration') && !question.includes('tooltipTimer') && !question.includes('private ReplyActions('),
      '提问回复不得另抄复制/提示/计时器样式实现');
    const actions = src.actions;
    need('R613', actions.includes('@Prop questionReplyStyle: boolean = false;'),
      'DesktopUserMessageActions 缺少默认关闭的 questionReplyStyle 样式参数');
    need('R613', actions.includes('this.questionReplyStyle ? Fs.COMPACT : desktopSecondaryFontSize(this.bodySize)')
      && actions.includes('this.questionReplyStyle ? DESKTOP_TYPE_BODY_LINE : 24 + desktopContentFontDelta(this.bodySize)')
      && actions.includes('this.questionReplyStyle ? Sp.XS : Sp.M')
      && actions.includes('private actionSide(): number {\n    return this.questionReplyStyle ? QUESTION_REPLY_ACTION_SIDE : this.bodySize + 14;')
      && actions.includes('this.questionReplyStyle ? QUESTION_REPLY_GLYPH_SIDE : this.bodySize + 1')
      && actions.includes('Math.max(this.questionReplyStyle ? QUESTION_REPLY_ACTION_SIDE : this.bodySize + 14, this.slotHeight)')
      && actions.includes('.padding({ right: this.questionReplyStyle ? Sp.XS : 0 })'),
      '提问回复样式参数未选择调整 time 13/24/右距4、按钮28、图标15、行高28/右内距4（默认消息样式不变）');
    need('R613', actions.includes('.width(this.actionSide()).height(this.actionSide()).padding(0).borderRadius(Radius.S)')
      && actions.includes('.width(this.glyphSide()).height(this.glyphSide())')
      && actions.includes('.focusBox(desktopFocusBox()).accessibilityText(this.actionLabel())')
      && actions.includes('.enabled(this.text.length > 0)')
      && actions.includes('this.actionHovered = hovered && this.text.length > 0;')
      && actions.includes("this.actionHovered ? $r('app.color.desktop_surface_hover') : Color.Transparent"),
      '复用后复制钮、焦点/无障碍、禁用态与 hover 语义丢失');
  }

  // ---- B06 远程反馈 toast ----
  {
    const toast = src.toast;
    need('B06', toast.includes("fontColor($r('app.color.desktop_toast_label'))")
      && !toast.includes("fontColor($r('sys.color.font_primary'))"),
      '远程反馈 toast 文色未换 desktop_toast_label');
    need('B06', toast.includes('.borderRadius(Radius.L)') && toast.includes("backgroundColor($r('app.color.desktop_toast_fill'))")
      && !toast.includes("backgroundColor($r('app.color.workspace_panel'))"),
      '远程反馈 toast 未换 r16 / desktop_toast_fill');
    need('B06', toast.includes('.shadow(ShadowStyle.OUTER_DEFAULT_MD)'),
      '远程反馈 toast 阴影未与同域 toast 统一（OUTER_DEFAULT_MD）');
    need('B06', toast.includes('.padding({ left: 16, right: 16, top: 12, bottom: 12 })')
      && toast.includes('.constraintSize({ maxWidth: 640 })')
      && toast.includes('dsh_remote_feedback_check') && toast.includes('dsh_quota_warning_outline')
      && count(toast, '.width(18).height(18)') === 2,
      '远程反馈 toast padding / 宽度 / 18×18 图标被改动');
  }

  // ---- B10 用量胶囊 ----
  {
    const usage = src.usage;
    const pill = slice(usage, 'struct DesktopChatUsagePill', 'export struct DesktopChatUsageDock');
    const dock = slice(usage, 'export struct DesktopChatUsageDock', 'export struct DesktopChatUsageTurn');
    const turn = slice(usage, 'export struct DesktopChatUsageTurn');
    need('B10', pill.length > 0 && pill.includes('@Prop turn: boolean = false;'),
      'DesktopChatUsagePill 缺少 turn 变体参数');
    need('B10', count(pill, 'Row({ space: this.turn ? 4 : 6 })') === 2,
      'Reading/Content 未按 turn 变体切 gap（dock 6 / turn 4）');
    need('B10', count(pill, '.lineHeight(this.turn ? 24 : 20)') === 3,
      'Reading 行高未按 turn 变体切换（dock 20 / turn 24）');
    need('B10', dock.length > 0 && !dock.includes('turn:'),
      '消息尾部 turn 变体不应改动 dock 触发点');
    need('B10', turn.length > 0 && turn.includes('iconSize: 15, triggerHeight: 28, turn: true,'),
      'DesktopChatUsageTurn 未传 turn: true 或改动了 trigger 尺寸');
    need('B10', pill.includes('.height(this.triggerHeight).padding(0).borderRadius(Radius.S)')
      && pill.includes('.padding({ left: this.labelHidden ? 6 : 8, right: this.labelHidden ? 6 : 8 })')
      && pill.includes('.focusBox(desktopFocusBox()).focusOnTouch(false)')
      && pill.includes('.accessibilityGroup(true).accessibilityText(this.title)')
      && pill.includes(".accessibilityRole(AccessibilityRoleType.BUTTON).focusBox(desktopFocusBox()).focusOnTouch(false)"),
      '用量胶囊 trigger 尺寸 / 内边距 / 焦点 / a11y 旧回归被改动');
    need('B10', pill.includes("this.popupVisible || this.hovering ? $r('app.color.desktop_surface_hover') : Color.Transparent")
      && !pill.includes('workspace_selection'),
      '用量胶囊 hover/展开底应为 --dsw-alias-interactive-bg-hover（desktop_surface_hover），不是 workspace_selection 实色');
  }

  return problems;
}

const MUTANTS = [
  ['B01', 'CommandCard 退回常驻 Markdown 大卡', (s) => ({ ...s, pane: s.pane.replace(
    "    // R55-2 B-01：GenericCommandCard / CommandStatusRow——24px 单行 disclosure，仅多行输出可展开且默认收起。",
    "    // R55-2 B-01：GenericCommandCard / CommandStatusRow——24px 单行 disclosure，仅多行输出可展开且默认收起。\n    MarkdownRenderer({ text: this.liveTranscriptCommand(ownerId, row).text, onLink: this.onLink, typography: this.typography })") })],
  ['B01', 'CommandCard 标题退回 /row.name+args', (s) => ({ ...s, pane: s.pane.replace(
    'DesktopCommandStatusHeader({ name: this.liveTranscriptCommand(ownerId, row).name,',
    'DesktopCommandStatusHeader({ name: `/` + row.name + row.args,') })],
  ['B01', 'commandExpandable 改为任意 text', (s) => ({ ...s, pane: s.pane.replace(
    "return this.liveTranscriptCommand(ownerId, row).text.includes('\\n');",
    'return this.liveTranscriptCommand(ownerId, row).text !== \'\';') })],
  ['B01', 'disclosure 默认展开', (s) => ({ ...s, pane: s.pane.replace(
    'expanded: boolean = false;', 'expanded: boolean = true;') })],
  ['B01', 'disclosure 丢失焦点环/focusOnTouch', (s) => ({ ...s, pane: s.pane.replace(
    '.focusBox(desktopFocusBox()).focusOnTouch(false).accessibilityGroup(true)',
    '.accessibilityGroup(true)') })],
  ['B01', 'disclosure 丢失键盘点击/a11y 描述', (s) => ({ ...s, pane: s.pane.replace(
    ".accessibilityDescription(this.actionDescription()).accessibilitySelected(this.expanded)",
    ".accessibilitySelected(this.expanded)") })],
  ['B01', '输出代码块面退回无圆角/无复制', (s) => ({ ...s, pane: s.pane.replace(
    ".copyOption(CopyOptions.LocalDevice)\n        .fontColor(this.failed ? $r('app.color.desktop_state_error_primary') : $r('sys.color.font_primary'))",
    ".fontColor(this.failed ? $r('app.color.desktop_state_error_primary') : $r('sys.color.font_primary'))") })],
  ['B01', 'CommandCard 丢掉实时 text 锚点', (s) => ({ ...s, pane: s.pane.replace(
    'text: this.liveTranscriptCommand(ownerId, row).text,', 'text: row.text,') })],
  ['B02', '压缩输出圆角退回 r8', (s) => ({ ...s, compaction: s.compaction.replace(
    ".margin({ left: 4, top: 4, bottom: 4 })\n          .borderRadius(Radius.L).backgroundColor($r('app.color.markdown_code_block_fill'))",
    ".margin({ left: 4, top: 4, bottom: 4 })\n          .borderRadius(Radius.S).backgroundColor($r('app.color.markdown_code_block_fill'))") })],
  ['B02', '压缩输出底色退回 workspace_panel', (s) => ({ ...s, compaction: s.compaction.replace(
    "backgroundColor($r('app.color.markdown_code_block_fill'))", "backgroundColor($r('app.color.workspace_panel'))") })],
  ['B02', '压缩输出描边退回 l2', (s) => ({ ...s, compaction: s.compaction.replace(
    "borderColor($r('app.color.desktop_hairline_l1'))", "borderColor($r('app.color.desktop_hairline_l2'))") })],
  ['B02', '压缩输出丢 margin', (s) => ({ ...s, compaction: s.compaction.replace(
    "          .margin({ left: 4, top: 4, bottom: 4 })\n", '') })],
  ['B02', '压缩行丢失 24px 高', (s) => ({ ...s, compaction: s.compaction.replaceAll(
    'height(this.bodySize + 10)', 'height(this.bodySize + 16)') })],
  ['B02', '压缩行运行态前景回退 font_tertiary', (s) => ({ ...s, compaction: s.compaction.replaceAll(
    ".fontColor($r('app.color.desktop_chat_running_label'))",
    ".fontColor($r('sys.color.font_tertiary'))") })],
  ['B02', '压缩行标题扫光丢失', (s) => ({ ...s, compaction: s.compaction.replace(
    '.shaderStyle(this.titleShader())', '') })],
  ['B02', '压缩行摘要扫光丢失', (s) => ({ ...s, compaction: s.compaction.replace(
    '.shaderStyle(this.summaryShader())', '') })],
  ['B02', '压缩行回退 LoadingProgress', (s) => ({ ...s, compaction: s.compaction.replace(
    'Image(this.leadingIcon()).width(this.bodySize).height(this.bodySize)',
    'LoadingProgress().width(this.bodySize).height(this.bodySize)') })],
  ['B02', '压缩行图标丢失无障碍屏蔽', (s) => ({ ...s, compaction: s.compaction.replace(
    ".supportSvg2(true).draggable(false).accessibilityLevel('no')",
    '.supportSvg2(true).draggable(false)') })],
  ['B02', '压缩行运行态无障碍提示丢失', (s) => ({ ...s, compaction: s.compaction.replace(
    "if (this.opening || this.running()) { return $r('app.string.status_running'); }",
    "if (this.opening) { return $r('app.string.status_running'); }") })],
  ['B02', '压缩行打开禁用守卫丢失', (s) => ({ ...s, compaction: s.compaction.replace(
    '.enabled(!this.opening)', '.enabled(true)') })],
  ['B06', 'toast 文色退回 font_primary', (s) => ({ ...s, toast: s.toast.replace(
    "fontColor($r('app.color.desktop_toast_label'))", "fontColor($r('sys.color.font_primary'))") })],
  ['B06', 'toast 圆角退回 r12', (s) => ({ ...s, toast: s.toast.replace(
    '.borderRadius(Radius.L)', '.borderRadius(Radius.M)') })],
  ['B06', 'toast 底色退回 workspace_panel', (s) => ({ ...s, toast: s.toast.replace(
    "backgroundColor($r('app.color.desktop_toast_fill'))", "backgroundColor($r('app.color.workspace_panel'))") })],
  ['B06', 'toast 阴影丢失', (s) => ({ ...s, toast: s.toast.replace(
    '.shadow(ShadowStyle.OUTER_DEFAULT_MD)', '') })],
  ['B06', 'toast 图标尺寸退化', (s) => ({ ...s, toast: s.toast.replace(
    '.width(18).height(18)', '.width(16).height(16)') })],
  ['B10', 'Reading gap 不退 dock 6', (s) => ({ ...s, usage: s.usage.replace(
    'Row({ space: this.turn ? 4 : 6 })', 'Row({ space: 4 })') })],
  ['B10', 'Reading lineHeight 固定 20', (s) => ({ ...s, usage: s.usage.replace(
    '.lineHeight(this.turn ? 24 : 20)', '.lineHeight(20)') })],
  ['B10', 'Turn 未传 turn: true', (s) => ({ ...s, usage: s.usage.replace(
    'iconSize: 15, triggerHeight: 28, turn: true,', 'iconSize: 15, triggerHeight: 28,') })],
  ['B10', 'dock 误传 turn', (s) => ({ ...s, usage: s.usage.replace(
    "triggerMaxWidth: this.pillMaxWidth() })\n      }\n      if (this.showsUsage())",
    "triggerMaxWidth: this.pillMaxWidth(), turn: true })\n      }\n      if (this.showsUsage())") })],
  ['B10', 'trigger 焦点环/a11y 退化', (s) => ({ ...s, usage: s.usage.replace(
    '.accessibilityGroup(true).accessibilityText(this.title)', '.accessibilityGroup(true)') })],
  ['B10', 'trigger hover 底退回 workspace_selection 实色', (s) => ({ ...s, usage: s.usage.replace(
    "this.popupVisible || this.hovering ? $r('app.color.desktop_surface_hover') : Color.Transparent",
    "this.popupVisible || this.hovering ? $r('app.color.workspace_selection') : Color.Transparent") })],
  ['R611', '继承历史分隔线回 workspace_border', (s) => ({ ...s, pane: s.pane.replaceAll(
    "strokeWidth(DESKTOP_HAIRLINE_BORDER).color($r('app.color.desktop_hairline_l2'))",
    "strokeWidth(DESKTOP_HAIRLINE_BORDER).color($r('app.color.workspace_border'))") })],
  ['R611', '继承历史 caption gap 回 12', (s) => ({ ...s, pane: s.pane.replace(
    'Row({ space: 6 }) {\n          Image($r(\'app.media.dsh_session_branch_outline\'))',
    'Row({ space: 12 }) {\n          Image($r(\'app.media.dsh_session_branch_outline\'))') })],
  ['R611', '继承历史 label 丢单行省略', (s) => ({ ...s, pane: s.pane.replace(
    '.maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).flexShrink(1)', '') })],
  ['R611', '压缩标记 hover 底回 workspace_selection', (s) => ({ ...s, compaction: s.compaction.replace(
    "!this.opening && this.hoverActive()\n            ? $r('app.color.desktop_surface_hover') : Color.Transparent",
    "this.active() ? $r('app.color.workspace_selection') : Color.Transparent") })],
  ['R611', '压缩标记行间多 4px gap', (s) => ({ ...s, compaction: s.compaction.replace(
    'Column() {', 'Column({ space: 4 }) {') })],
  ['R611', '压缩标记正常/hover 前景回 sys 色', (s) => ({ ...s, compaction: s.compaction.replaceAll(
    "$r('app.color.desktop_surface_label_tertiary')", "$r('sys.color.font_tertiary')") })],
  ['R611', '压缩标记丢 24 行高', (s) => ({ ...s, compaction: s.compaction.replaceAll(
    '.lineHeight(24 + desktopContentFontDelta(this.bodySize))', '') })],
  ['R613', '提问回复退回另抄 actions（不再复用传参）', (s) => ({ ...s, question: s.question.replace(
    'DesktopUserMessageActions({', 'private ReplyActions(row: DesktopQuestionHistoryRow) { DesktopUserMessageActions({')
    .replace(',\n            questionReplyStyle: true', '') })],
  ['R613', '提问回复重新引入计时/提示逻辑', (s) => ({ ...s, question: s.question + '\n  private copyGeneration: number = 0;' })],
  ['R613', '样式参数默认值改为开启（污染普通消息）', (s) => ({ ...s, actions: s.actions.replace(
    '@Prop questionReplyStyle: boolean = false;', '@Prop questionReplyStyle: boolean = true;') })],
  ['R613', '提问时间字号随正文轴', (s) => ({ ...s, actions: s.actions.replace(
    'this.questionReplyStyle ? Fs.COMPACT : desktopSecondaryFontSize(this.bodySize)',
    'this.questionReplyStyle ? Fs.CAPTION : desktopSecondaryFontSize(this.bodySize)') })],
  ['R613', '提问时间行高脱离 24', (s) => ({ ...s, actions: s.actions.replace(
    'this.questionReplyStyle ? DESKTOP_TYPE_BODY_LINE : 24 + desktopContentFontDelta(this.bodySize)',
    'this.questionReplyStyle ? 20 : 24 + desktopContentFontDelta(this.bodySize)') })],
  ['R613', '提问时间右距回 8', (s) => ({ ...s, actions: s.actions.replace(
    'this.questionReplyStyle ? Sp.XS : Sp.M', 'this.questionReplyStyle ? Sp.S : Sp.M') })],
  ['R613', '提问复制钮脱离固定 28', (s) => ({ ...s, actions: s.actions.replace(
    'private actionSide(): number {\n    return this.questionReplyStyle ? QUESTION_REPLY_ACTION_SIDE : this.bodySize + 14;',
    'private actionSide(): number {\n    return this.questionReplyStyle ? this.bodySize + 14 : this.bodySize + 14;') })],
  ['R613', '提问复制图标脱离固定 15', (s) => ({ ...s, actions: s.actions.replace(
    'this.questionReplyStyle ? QUESTION_REPLY_GLYPH_SIDE : this.bodySize + 1',
    'this.questionReplyStyle ? this.bodySize + 1 : this.bodySize + 1') })],
  ['R613', '提问 actions 丢右内距 4', (s) => ({ ...s, actions: s.actions.replace(
    '.padding({ right: this.questionReplyStyle ? Sp.XS : 0 })', '') })],
  ['R613', '提问复制禁用态不抑制 hover', (s) => ({ ...s, actions: s.actions.replace(
    'this.actionHovered = hovered && this.text.length > 0;', 'this.actionHovered = hovered;') })],
  ['R613', '提问复制钮丢无障碍名称', (s) => ({ ...s, actions: s.actions.replace(
    '.focusBox(desktopFocusBox()).accessibilityText(this.actionLabel())', '.focusBox(desktopFocusBox())') })],
  ['R613', '普通消息时间字号退化', (s) => ({ ...s, actions: s.actions.replace(
    'desktopSecondaryFontSize(this.bodySize)', 'this.bodySize - 1') })]
];

export function selfTest(src) {
  const failures = [];
  const original = judge(src);
  if (original.length > 0) { failures.push('基线源码未通过：' + original[0]); }
  for (const [code, name, mutate] of MUTANTS) {
    const mutated = mutate({ ...src });
    const changed = Object.keys(src).some((key) => mutated[key] !== src[key]);
    if (!changed) { failures.push(`变异体未生效（锚点漂移）：${name}`); continue; }
    const result = judge(mutated);
    if (result.length === 0 || !result.some((p) => p.startsWith(`[${code}]`))) {
      failures.push(`变异体未被判红：${name}`);
    }
  }
  return { failures, count: MUTANTS.length };
}

function main() {
  const src = load();
  if (process.argv.includes('--self-test')) {
    const { failures, count } = selfTest(src);
    if (failures.length === 0) {
      console.log(`✓ 自检通过：${count} 个变异体全部判红`);
      return 0;
    }
    for (const failure of failures) console.log('✗ ' + failure);
    console.log(`✗ 自检失败：${failures.length} 项`);
    return 2;
  }
  const problems = judge(src);
  if (problems.length === 0) {
    console.log('✓ 第 55 轮 R55-2（UI T）会话对齐门禁通过');
    return 0;
  }
  for (const problem of problems) console.log(problem);
  console.log(`✗ 门禁失败：${problems.length} 项`);
  return 1;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) { process.exit(main()); }