// 第 12 轮任务 7 门禁：R12-1 视觉审计 19 项确定项落地（R11 后回归与剩余视觉/主次按钮/禁用态）。
// 只读取源码与资源，不修改任何文件；--self-test 对关键锚点做变异并确认判红。
//
// 覆盖：
//   - Timeline（#1-#7）：树几何 28.5+24.5*depth / 竖线 11+24.5*k 含根级 / 横杈 12.5+24.5*depth；
//     子报告默认折叠 + 合并计数文案；标题 13/400、note/percent 10.14、percent minWidth 45；
//     报告行摘要 13；hover 覆盖层实测高度非 '100%'；详情页头 chevron-left 18 + 「报告 · 第 N 级」+ 时长；
//     元信息可换行 Flex（10.4/·）+ 小节标题 margin 12/4 + 列表左缩进 20 / 项距 6。
//   - Schedule（#8）：页签 Stack 底对齐（文字顶 15）+ 2px 圆角下划线 offset y1（无流布局 Divider）。
//   - 插件（#9-#11）：卸载确认 outline/error 实底；安装弹窗 4 个 outline 钮 r12/hover/禁用 0.4/无 Auto；
//     插件页头刷新 hover surface_hover + 禁用 0.4。
//   - Cot/Connector/Notice/Account/Quota/Onboarding/PiAi/Conversation（#12-#19）：
//     去 EMPHASIZED 改显式 primaryFill/outline token；hover 受控；禁用 0.4；
//     Conversation 发送钮禁用只降 opacity 0.4（保持品牌蓝 + font_on_primary）。
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const D = 'entry/src/main/ets/desktop/';
const FILES = {
  baseStrings: 'entry/src/main/resources/base/element/desktop_visual_followup_r12.json',
  enStrings: 'entry/src/main/resources/en_US/element/desktop_visual_followup_r12.json',
  timeline: D + 'DesktopTimelinePane.ets',
  schedule: D + 'DesktopSchedulePane.ets',
  maintenance: D + 'DesktopPluginMaintenanceDialog.ets',
  install: D + 'DesktopPluginInstallDialog.ets',
  plugins: D + 'DesktopPluginsPane.ets',
  cot: D + 'DesktopCotTranslationSettings.ets',
  connector: D + 'DesktopConnectorAccountView.ets',
  notice: D + 'DesktopAccountNoticeCard.ets',
  account: D + 'DesktopAccountSettings.ets',
  quota: D + 'DesktopQuotaNotice.ets',
  onboarding: D + 'DesktopAccountOnboarding.ets',
  piai: D + 'DesktopPiAiModelDiscovery.ets',
  conversation: D + 'DesktopConversationPane.ets',
};

function read(rel) {
  const abs = join(ROOT, rel);
  return existsSync(abs) ? readFileSync(abs, 'utf8').replace(/\r\n/g, '\n') : '';
}
function load() {
  const texts = {};
  for (const key of Object.keys(FILES)) texts[key] = read(FILES[key]);
  return texts;
}
function strings(text, problems, label) {
  const map = new Map();
  if (!text) { problems.push(`✗ 缺少资源文件 ${label}`); return map; }
  let parsed;
  try { parsed = JSON.parse(text); } catch (err) {
    problems.push(`✗ ${label} 不是合法 JSON：${err.message}`); return map;
  }
  for (const row of parsed?.string ?? []) {
    if (row && typeof row.name === 'string' && typeof row.value === 'string') map.set(row.name, row.value);
  }
  return map;
}
function count(text, needle) {
  let n = 0;
  let at = 0;
  while ((at = text.indexOf(needle, at)) !== -1) { n += 1; at += needle.length; }
  return n;
}
function section(text, start, end) {
  const a = text.indexOf(start);
  if (a < 0) return '';
  const b = end ? text.indexOf(end, a + start.length) : -1;
  return b < 0 ? text.slice(a) : text.slice(a, b);
}

function judge(t) {
  const problems = [];
  const need = (key, needle, label) => {
    if (!t[key].includes(needle)) problems.push(`✗ ${key}: ${label}`);
  };
  const absent = (key, needle, label) => {
    if (t[key].includes(needle)) problems.push(`✗ ${key}: ${label}`);
  };
  const exact = (key, needle, expected, label) => {
    const got = count(t[key], needle);
    if (got !== expected) problems.push(`✗ ${key}: ${label}（出现 ${got} 次，应 ${expected} 次）`);
  };

  // ── A. 任务专用字符串 ──────────────────────────────────────────────────────
  {
    const base = strings(t.baseStrings, problems, FILES.baseStrings);
    const en = strings(t.enStrings, problems, FILES.enStrings);
    if (base.get('desktop_visual_followup_r12_timeline_rollup_level') !== '报告 · 层级 %1$d') {
      problems.push('✗ base 缺少「报告 · 层级 %1$d」模板（R12-1 #6 / R14 LOC-23）');
    }
    if (base.get('desktop_visual_followup_r12_timeline_child_reports_count') !== '包含的报告 · %1$d') {
      problems.push('✗ base 缺少「包含的报告 · %1$d」合并计数模板（R12-1 #2 / R14 LOC-23）');
    }
    if (en.get('desktop_visual_followup_r12_timeline_rollup_level') !== 'Report · Level %1$d' ||
      en.get('desktop_visual_followup_r12_timeline_child_reports_count') !== 'Included reports · %1$d') {
      problems.push('✗ en_US 缺少对应模板或含中文');
    }
  }

  // ── B. Timeline（#1-#7）───────────────────────────────────────────────────
  {
    need('timeline', 'const DESKTOP_TL_TREE_STEP = 24.5;', '每级 24.5px 常量（#1）');
    need('timeline', 'const DESKTOP_TL_TREE_CONTENT_BASE = 4;', '内容基线 4 常量（R14 V-01：顶层无缩进）');
    need('timeline', 'const DESKTOP_TL_TREE_LINE_BASE = 11;', '竖线基线 11（#1）');
    need('timeline', 'const DESKTOP_TL_TREE_BRANCH_BASE = 12.5;', '横杈基线 12.5（#1）');
    need('timeline', 'x: DESKTOP_TL_TREE_LINE_BASE + index * DESKTOP_TL_TREE_STEP, y: 0', '竖线 x=11+24.5*k（#1）');
    need('timeline', 'for (let index = 0; index < level; index++) { guides.push(index); }', '竖线仅嵌套层级 k=1..depth（R14 V-01）');
    need('timeline', 'x: DESKTOP_TL_TREE_BRANCH_BASE + (this.taskIndentLevel(task.depth) - 1) * DESKTOP_TL_TREE_STEP, y: 26', '横杈 x=12.5+24.5*(depth-1)（R14 V-01）');
    need('timeline', '.padding({ left: DESKTOP_TL_TREE_CONTENT_BASE + this.taskIndentLevel(task.depth) * DESKTOP_TL_TREE_STEP,', '行左内距 4+24.5*depth（R14 V-01）');
    absent('timeline', '* 23', '不得残留 23px 旧缩进（#1）');

    need('timeline', '@State private subReportsOpen: boolean = false;', '子报告默认折叠（#2）');
    need('timeline', "Text($r('app.string.desktop_visual_followup_r12_timeline_child_reports_count', report.children.length))", 'summary 合并为单一计数文案（#2）');
    absent('timeline', "Text(' · ' + report.children.length)", '不得残留分开的 · 计数 Text（#2）');
    need('timeline', 'Row({ space: 4 }) {\n              Image($r(\'app.media.dsh_browser_chevron_right_outline\')).width(12).height(12)', 'summary chevron 近似 marker 且去多余间距（#2）');

    need('timeline', '.fontSize(Fs.COMPACT).fontWeight(FontWeight.Normal).width(\'100%\')', '任务标题 13/400（#3）');
    need('timeline', 'Text(task.note).fontSize(DESKTOP_TL_EM78_FONT)', '任务 note 10.14（#3）');
    need('timeline', '.fontSize(DESKTOP_TL_EM78_FONT)\n          .fontColor($r(\'sys.color.font_secondary\')).constraintSize({ minWidth: DESKTOP_TL_PERCENT_MIN_WIDTH })', '任务 percent 10.14 / minWidth 45（#3）');
    need('timeline', 'const DESKTOP_TL_PERCENT_MIN_WIDTH = 45;', 'percent minWidth 45 常量（#3）');

    need('timeline', 'Text(report.progress[0] || $r(\'app.string.desktop_timeline_report_label\')).layoutWeight(1)\n          .fontSize(Fs.COMPACT)', '报告行摘要 13（#4）');

    // R14 R-04/P-07：去掉共享 @State reportRowHeight 与每行 onAreaChange，hover 直接用按钮自身底色。
    // 详情滚动区的 onAreaChange（滚动位置测量/恢复）不属报告行，只钉 ReportLinkBody 构建器内不得出现逐行测量。
    absent('timeline', 'reportRowHeight', '不得残留共享 reportRowHeight 状态（R14 R-04/P-07）');
    {
      const reportBody = section(t.timeline, 'private ReportLinkBody(', 'private ReportRow(');
      if (reportBody.length === 0) {
        problems.push('✗ timeline: 找不到报告行构建器 ReportLinkBody（R14 R-04/P-07）');
      } else if (reportBody.includes('.onAreaChange(')) {
        problems.push('✗ timeline: 报告行不得逐行 onAreaChange（R14 R-04/P-07）');
      }
    }
    need('timeline', 'this.hoveredReport === report.id ? this.levelHover(report.level) : this.levelBackground(report.level)', '报告行 hover 换底（R14 R-04/P-07）');

    need('timeline', "Image($r('app.media.dsh_browser_chevron_left_outline')).width(18).height(18).supportSvg2(true)", '返回改 18px chevron-left（#6）');
    need('timeline', "Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {\n        Image($r('app.media.dsh_browser_chevron_left_outline'))", '返回为图标钮（#6）');
    need('timeline', "this.report(this.target()?.id ?? '')!.level + 1", '页头标题取报告级别（#6）');
    need('timeline', 'desktop_visual_followup_r12_timeline_rollup_level', '页头标题含「报告 · 第 N 级」模板（#6）');
    need('timeline', 'const DESKTOP_TL_H2_FONT = 13.65;', 'h2 13.65 常量（#6）');
    exact('timeline', '.fontSize(DESKTOP_TL_H2_FONT).fontWeight(FontWeight.Medium)', 2, 'h2 13.65/500（#6；报告标题 + 空态标题）');
    need('timeline', 'desktopTimelineDuration(this.report(this.target()?.id ?? \'\')!.end -', '页头右侧总时长（#6）');
    need('timeline', "Text(desktopTimelineDuration(this.report(this.target()?.id ?? '')!.end -\n            this.report(this.target()?.id ?? '')!.start)).fontSize(DESKTOP_TL_MUTED_FONT)", '页头时长 11.05（#6）');
    // R22-2：页头标题/时长包进 ForEach([reportDetailKey()]) 随 viewRevision 重建，缩进 12 空格；断言语义不变。
    need('timeline', '.fontSize(DESKTOP_TL_META_FONT).fontColor($r(\'sys.color.font_secondary\'))', '元信息 10.4 secondary（#7）');
    need('timeline', 'Flex({ wrap: FlexWrap.Wrap, space: { main: LengthMetrics.vp(16), cross: LengthMetrics.vp(6) } }) {\n        Text($r(\'app.string.desktop_timeline_tool_calls\', report.toolCount))', '元信息合并为可换行 Flex（#7 / R15 V15-01 gap 16/6）');
    absent('timeline', "Text(' · ').fontSize(DESKTOP_TL_META_FONT)", '元信息不得再以 · 文本分隔（R15 V15-01）');
    need('timeline', '.margin({ top: 12, bottom: 4 })', '小节标题 margin 12/4（#7）');
    need('timeline', 'Column({ space: 6 }) {\n          ForEach(lines', '小节条目间距 6（#7）');
    need('timeline', "}.width('100%').padding({ left: 20 })", '小节列表左缩进 20（#7）');
    need('timeline', 'Text(title).fontWeight(FontWeight.Medium).fontSize(Fs.COMPACT).layoutWeight(1)', '小节标题 13/500（#7/R14 V-17）');
    // R14 V-17：ReportDetail 卡片（padding 16 + hairline + r12 + 顶部 3px 等级色条）与小节强调条。
    need('timeline', '.padding(16).borderRadius(Radius.M)', 'ReportDetail 卡片 padding 16 / r12（R14 V-17）');
    need('timeline', 'width: { top: 3, left: 0.5, right: 0.5, bottom: 0.5 },', 'ReportDetail 顶部恒 3px 等级色条（R14 V-17 / R15 V15-01）');
    need('timeline', "this.ReportSection($r('app.string.desktop_timeline_report_unknowns'), report.uncertainties, 'warn')", 'uncertainties warn 强调条（R14 V-17）');
    need('timeline', "this.ReportSection($r('app.string.desktop_timeline_report_actions'), report.actions, 'business')", 'userActions business 强调条（R14 V-17）');
    need('timeline', '.backgroundColor(accent === \'warn\' ? $r(\'app.color.desktop_state_warn_primary\') :', '强调条用 warn/business 语义令牌（R14 V-17）');
  }

  // ── C. Schedule（#8）───────────────────────────────────────────────────────
  {
    const tab = section(t.schedule, 'private DetailTab(tabKey: string, label: Resource, selected: boolean, onChoose: () => void) {', '\n  @Builder\n  private Detail()');
    if (!tab) problems.push('✗ schedule: 找不到 DetailTab（锚点漂移？）');
    else {
      if (!tab.includes('Stack({ alignContent: Alignment.Bottom })')) problems.push('✗ schedule: 详情页签应改 Stack 底对齐（#8）');
      if (tab.includes('Divider()')) problems.push('✗ schedule: 详情页签不得再用流布局 Divider（#8）');
      if (!tab.includes("if (selected) {\n          Row().width('100%').height(2).borderRadius(2)")) {
        problems.push('✗ schedule: 选中下划线应为 2px 圆角 Row（#8）');
      }
      if (!tab.includes(".backgroundColor($r('app.color.desktop_state_business_primary')).offset({ y: 1 })")) {
        problems.push('✗ schedule: 下划线应 business-primary 并 offset y1 外探底线（#8）');
      }
    }
  }

  // ── D. 插件卸载确认（#9）──────────────────────────────────────────────────
  {
    absent('maintenance', 'ButtonStyleMode.EMPHASIZED', '卸载确认不得再用系统蓝 EMPHASIZED（#9）');
    absent('maintenance', 'ButtonRole.ERROR', '不得用系统 role ERROR 代替 WebUI dangerButton（#9）');
    const remove = section(t.maintenance, 'private RemoveConfirmation() {', 'build() {');
    if (!remove) problems.push('✗ maintenance: 找不到 RemoveConfirmation');
    else {
      for (const [needle, label] of [
        ["Button($r('app.string.desktop_plugin_maintenance_cancel'),\n          { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })", 'cancel NORMAL'],
        [".height(36).padding({ left: 14, right: 14 })\n          .borderRadius(Radius.M)", 'h36/r12/0 14'],
        [".backgroundColor(this.hoverFooter === 'removeCancel' ? $r('app.color.desktop_surface_hover') : Color.Transparent)", 'cancel hover surface_hover'],
        [".border({ width: 0.5, radius: Radius.M, color: $r('app.color.desktop_hairline_l3') })", 'outline 0.5 l3'],
        ["Button($r('app.string.desktop_plugin_maintenance_remove_action'),\n          { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })", 'confirm NORMAL'],
        [".backgroundColor($r('app.color.desktop_state_error_primary'))", 'confirm error 实底'],
        [".fontColor($r('app.color.desktop_surface_label_primary_foreground'))", 'confirm 前景 label-primary-foreground'],
        [".onClick(this.onConfirm).hoverEffect(HoverEffect.None)", 'confirm 无系统 hover（error 同色）']
      ]) {
        if (!remove.includes(needle)) problems.push(`✗ maintenance: ${label}（#9）`);
      }
    }
  }

  // ── E. 插件安装弹窗（#10）─────────────────────────────────────────────────
  {
    for (const [needle, label] of [
      ["Button($r('app.string.desktop_plugin_install_close'),\n        { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })\n        .key('desktopPluginInstallCloseFooter').height(36).padding({ left: 14, right: 14 }).borderRadius(Radius.M)", '关闭钮 md outline h36/r12/0 14'],
      [".backgroundColor(this.hoverKey === 'closeFooter' ? $r('app.color.desktop_surface_hover') : Color.Transparent)", '关闭钮 hover surface_hover'],
      [".key('desktopPluginInstallRecover').height(32).borderRadius(Radius.M).padding({ left: 10, right: 10 })", 'recover sm outline + footAction h32/r12'],
      [".key('desktopPluginInstallCancel').height(32).borderRadius(Radius.M).padding({ left: 10, right: 10 })", 'cancel sm outline + footAction'],
      [".backgroundColor(this.hoverKey === 'cancelRun' && this.installer.canCancel() ?\n            $r('app.color.desktop_surface_hover') : Color.Transparent)", 'cancel hover'],
      [".enabled(this.installer.canCancel())\n          .onHover", 'cancel 禁用仅 enabled 原生单层灰化'],
      [".key('desktopPluginInstallChangeRegistry').height(32).borderRadius(Radius.M).padding({ left: 10, right: 10 })", 'changeRegistry sm outline'],
      [".backgroundColor(this.hoverKey === 'changeRegistry' ? $r('app.color.desktop_surface_hover') : Color.Transparent)", 'changeRegistry hover']
    ]) {
      if (!t.install.includes(needle)) problems.push(`✗ install: ${label}（#10）`);
    }
    const wiz = section(t.install, 'private WizardButtons() {', 'private WizardFoot() {');
    if (!wiz) problems.push('✗ install: 找不到 WizardButtons');
    else {
      const auto = count(wiz, 'HoverEffect.Auto');
      if (auto !== 0) problems.push(`✗ install: WizardButtons 仍有 ${auto} 处 HoverEffect.Auto（#10）`);
      const none = count(wiz, 'hoverEffect(HoverEffect.None)');
      if (none < 4) problems.push(`✗ install: WizardButtons outline 钮 hoverEffect(None) 不足（${none}/4）（#10）`);
    }
  }

  // ── F. 插件页头刷新（#11）─────────────────────────────────────────────────
  {
    const refresh = section(t.plugins, "private refreshEnabled(): boolean {", "@Builder\n  private PageHeader() {");
    if (!refresh) problems.push('✗ plugins: 缺少 refreshEnabled()（#11）');
    const btn = section(t.plugins, ".key('desktopPluginRefresh').height(32)", ".key('desktopPluginRefreshProgress')");
    if (!btn) problems.push('✗ plugins: 找不到刷新钮链');
    else {
      for (const [needle, label] of [
        [".backgroundColor(this.refreshHovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)", 'hover 底 surface_hover'],
        [".onHover((isHover: boolean): void => { this.refreshHovered = isHover && this.refreshEnabled(); })", '受控 hover'],
        [".hoverEffect(HoverEffect.None)", '关系统 hover']
      ]) {
        if (!btn.includes(needle)) problems.push(`✗ plugins: 刷新钮 ${label}（#11）`);
      }
      // 禁用态只保留 enabled 的 ArkUI 原生单层灰化：再叠 .opacity(...0.4) 会双重变暗。
      if (!/\.enabled\(this\.refreshEnabled\(\)\)(?!\s*\.opacity\([^\n]*0\.4\))/.test(btn)) {
        problems.push('✗ plugins: 刷新钮 禁用单层（#11）');
      }
    }
  }

  // ── G. Cot 保存钮（#12）───────────────────────────────────────────────────
  {
    absent('cot', 'ButtonStyleMode.EMPHASIZED', 'Cot 保存钮不得再用 EMPHASIZED（#12）');
    for (const [needle, label] of [
      ["{ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }).key('desktopCotTranslationSave')", 'NORMAL'],
      [".borderRadius(Radius.M)", 'r12'],
      [".fontSize(Fs.COMPACT).fontColor($r('app.color.desktop_surface_layer3'))", '13 / bg-layer-3 字'],
      [".backgroundColor($r('app.color.desktop_surface_label_primary'))", 'label-primary 底'],
      [".enabled(this.canSave()).opacity(this.canSave() ? 1 : 0.4)", '禁用 0.4'],
      [".onClick((): void => { this.save(); }).hoverEffect(HoverEffect.None)", '无 hover 换底/系统高亮']
    ]) {
      if (!t.cot.includes(needle)) problems.push(`✗ cot: ${label}（#12）`);
    }
  }

  // ── H. Connector 账号动作（#13）────────────────────────────────────────────
  {
    absent('connector', 'ButtonStyleMode.EMPHASIZED', 'Connector 主操作不得再用 EMPHASIZED（#13）');
    need('connector', '@State private hoveredAction: string = \'\';', '受控 hover 状态');
    need('connector', "private actionKey(action: DesktopConnectorAction): string {", '动作 key helper');
    for (const [needle, label] of [
      ["Button(action.label, { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })", 'NORMAL'],
      ["$r('app.color.desktop_approval_primary_hover') : $r('app.color.desktop_surface_label_primary')) :", 'primary hover/base'],
      ["$r('app.color.desktop_surface_hover') : Color.Transparent))", 'outline hover/transparent'],
      [".fontColor(action.variant === 'primary' ? $r('app.color.desktop_surface_label_primary_foreground')", 'primary 前景'],
      [".borderColor($r('app.color.desktop_hairline_l3'))", 'outline 0.5 border-l3'],
      [".enabled(this.actionsEnabled).opacity(this.actionsEnabled ? 1 : 0.4)", '禁用 0.4'],
      ["}).hoverEffect(HoverEffect.None)", '关系统 hover']
    ]) {
      if (!t.connector.includes(needle)) problems.push(`✗ connector: ${label}（#13）`);
    }
  }

  // ── I. 账号通知卡动作（#14）───────────────────────────────────────────────
  {
    absent('notice', 'ButtonStyleMode.EMPHASIZED', '通知卡主操作不得再用 EMPHASIZED（#14）');
    for (const [needle, label] of [
      ["Button(action.label, { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })", 'NORMAL'],
      ["$r('app.color.desktop_approval_primary_hover')", 'primary hover'],
      ["$r('app.color.desktop_surface_label_primary')) :", 'primary 实底 label-primary'],
      ["$r('app.color.desktop_surface_hover') : Color.Transparent))", 'outline hover'],
      [".fontColor(action.primary ? $r('app.color.desktop_surface_label_primary_foreground') :", 'primary 前景'],
      [".borderWidth(action.primary ? 0 : 0.5).borderColor($r('app.color.desktop_hairline_l3'))", 'outline 0.5 l3'],
      [".onHover((isHover: boolean): void => { this.hoveredAction = isHover ? String(index) : ''; })", '受控 hover'],
      ["}).hoverEffect(HoverEffect.None)", '关系统 hover']
    ]) {
      if (!t.notice.includes(needle)) problems.push(`✗ notice: ${label}（#14）`);
    }
  }

  // ── J. 账号设置 充值/使用（#15）────────────────────────────────────────────
  {
    absent('account', 'ButtonStyleMode.EMPHASIZED', 'AccountSettings 不得再用 EMPHASIZED（#15）');
    for (const [needle, label] of [
      ["Button($r('app.string.desktop_account_settings_top_up'),\n            { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })", 'TopUp NORMAL'],
      [".backgroundColor(this.topUpHovered && this.topUpUrl.length > 0 ?\n              $r('app.color.desktop_approval_primary_hover') : $r('app.color.desktop_surface_label_primary'))", 'TopUp hover/base'],
      [".fontColor($r('app.color.desktop_surface_label_primary_foreground'))", 'TopUp 前景'],
      [".enabled(this.topUpUrl.length > 0).opacity(this.topUpUrl.length > 0 ? 1 : 0.4)", 'TopUp 禁用 0.4'],
      [".onHover((hovered: boolean): void => { this.topUpHovered = hovered; }).hoverEffect(HoverEffect.None)", 'TopUp 受控 hover/无高亮'],
      ["$r('app.color.desktop_surface_hover') : Color.Transparent)", 'Usage outline hover'],
      [".enabled(this.usageUrl.length > 0).opacity(this.usageUrl.length > 0 ? 1 : 0.4)", 'Usage 禁用 0.4']
    ]) {
      if (!t.account.includes(needle)) problems.push(`✗ account: ${label}（#15）`);
    }
  }

  // ── K. 配额弹窗（#16）─────────────────────────────────────────────────────
  {
    absent('quota', 'ButtonStyleMode.EMPHASIZED', '配额弹窗不得再用 EMPHASIZED（#16）');
    for (const [needle, label] of [
      ["Button($r('app.string.desktop_account_quota_top_up'), {\n          type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL\n        })", 'TopUp NORMAL'],
      [".backgroundColor(this.topUpHovered ? $r('app.color.desktop_approval_primary_hover') :\n            $r('app.color.desktop_surface_label_primary'))", 'TopUp hover/base'],
      [".fontColor($r('app.color.desktop_surface_label_primary_foreground'))", 'TopUp 前景'],
      [".onHover((hovered: boolean): void => { this.topUpHovered = hovered; })", 'TopUp 受控 hover']
    ]) {
      if (!t.quota.includes(needle)) problems.push(`✗ quota: ${label}（#16）`);
    }
    need('quota', '.focusBox(desktopFocusBox()).focusOnTouch(false).onClick(this.onTopUp).hoverEffect(HoverEffect.None)', 'TopUp 焦点/回调/无高亮（#16）');
  }

  // ── L. Onboarding（#17）───────────────────────────────────────────────────
  {
    for (const [needle, label] of [
      ["@State private hoveredAction: string = '';", '受控 hover 状态'],
      ["private actionActive(enabled: boolean): boolean {", '可用性 helper'],
      ["$r('app.color.desktop_approval_primary_hover') : $r('app.color.desktop_action_fill')) :", 'primary hover'],
      ["$r('app.color.desktop_surface_hover') : Color.Transparent)", 'outline hover 叠 secondary-fill'],
      ["$r('app.color.onboarding_secondary_fill'))", 'outline secondary-fill 底'],
      [".fontSize(Fs.SECONDARY).lineHeight(22)", '按钮字 14/22'],
      [".opacity(this.actionActive(enabled) ? 1 : 0.4)", '主/次禁用 0.4'],
      [".enabled(this.actionActive(enabled)).onClick(onAction).hoverEffect(HoverEffect.None)", '关系统 hover'],
      ["this.hoveredFooter === 'skip' ? $r('sys.color.font_primary') : $r('sys.color.font_secondary')", '跳过钮 hover 字色'],
      [".onClick(this.onSkip).hoverEffect(HoverEffect.None)", '跳过钮无系统灰底'],
      ["this.hoveredFooter === 'back' ? $r('sys.color.font_primary') : $r('sys.color.font_secondary')", '返回钮 hover 字色']
    ]) {
      if (!t.onboarding.includes(needle)) problems.push(`✗ onboarding: ${label}（#17）`);
    }
    const footer = section(t.onboarding, 'private Footer() {', 'build() {');
    if (footer.includes('HoverEffect.Auto')) problems.push('✗ onboarding: footer 仍残留 HoverEffect.Auto（#17）');
  }

  // ── M. PiAi 模型发现（#18）────────────────────────────────────────────────
  {
    absent('piai', 'ButtonStyleMode.EMPHASIZED', 'PiAi 发现不得用 EMPHASIZED（#18）');
    for (const [needle, label] of [
      ["private fetchEnabled(): boolean {", 'fetch 可用性 helper'],
      ["private applyEnabled(): boolean {\n    return !this.searchPending && !this.wouldClear();", 'apply 可用性 helper'],
      ["Button($r('app.string.desktop_model_discover_cancel'),\n          { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })", 'cancel NORMAL'],
      [".key('desktopModelDiscoveryCancel').height(36).padding({ left: 14, right: 14 }).borderRadius(Radius.M)", 'cancel md outline'],
      ["$r('app.color.desktop_surface_hover') : Color.Transparent)", 'outline hover'],
      [".border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })", '0.5 border-l3'],
      [".key('desktopModelDiscoveryApply').enabled(this.applyEnabled()).height(36)", 'apply md'],
      [".opacity(this.applyEnabled() ? 1 : 0.4)", 'apply 禁用 0.4'],
      ["Button(this.probing ? $r('app.string.desktop_model_discover_loading') : $r('app.string.desktop_model_discover_fetch'),\n          { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })", 'fetch NORMAL'],
      [".key('desktopModelDiscoveryFetch').fontSize(Fs.CAPTION)", 'fetch sm 12/18'],
      [".height(28).padding({ left: 10, right: 10 }).borderRadius(Radius.S)", 'fetch sm 28/r8/0 10'],
      [".enabled(this.fetchEnabled()).opacity(this.fetchEnabled() ? 1 : 0.4)", 'fetch 禁用 0.4']
    ]) {
      if (!t.piai.includes(needle)) problems.push(`✗ piai: ${label}（#18）`);
    }
    const foot = section(t.piai, "Button($r('app.string.desktop_model_discover_cancel')", 'private selectModel(');
    const fetchBtn = section(t.piai, "Button(this.probing ? $r('app.string.desktop_model_discover_loading')", '');
    if (foot.includes('HoverEffect.Auto') || fetchBtn.includes('HoverEffect.Auto')) {
      problems.push('✗ piai: 发现弹窗底部/获取模型钮不得再用 HoverEffect.Auto（#18）');
    }
  }

  // ── N. Conversation 发送钮禁用态（#19）────────────────────────────────────
  {
    const submit = section(t.conversation,
      "Image(this.primaryStops() ? $r('app.media.dsh_composer_stop') : $r('app.media.dsh_composer_send'))",
      ".enabled(!this.primaryDisabled())");
    if (!submit) problems.push('✗ conversation: 找不到发送钮链（#19）');
    else {
      if (submit.includes('composer_selector_fill')) problems.push('✗ conversation: 发送钮禁用态不得换灰底 composer_selector_fill（#19）');
      if (submit.includes('icon_tertiary')) problems.push('✗ conversation: 发送钮禁用态图标不得换 icon_tertiary（#19）');
      if (!submit.includes('.colorFilter($r(\'sys.color.font_on_primary\'))')) problems.push('✗ conversation: 发送钮图标应恒为 font_on_primary（#19）');
      if (submit.includes(".opacity(")) {
        problems.push('✗ conversation: 发送钮禁用后不能再次降低透明度（#19）');
      }
      if (!submit.includes('this.primaryHovered() ?') ||
          !t.conversation.includes("return this.hoverPointer && this.hoveredControl === 'composerSubmit' && !this.primaryDisabled();")) {
        problems.push('✗ conversation: 发送钮 hover 应受 hoverPointer 与未禁用双门（#19）');
      }
      if (!submit.includes("$r('app.color.desktop_composer_submit_hover') : $r('app.color.desktop_state_business_primary')))")) {
        problems.push('✗ conversation: 发送钮非材质回退应保持 desktop_state_business_primary（#19）');
      }
      if (!submit.includes('.systemMaterial(inTabBar && !this.primaryShowsDisabledStyle() ?') ||
          !submit.includes('this.composerSendMaterialHover : this.composerSendMaterial) : undefined)')) {
        problems.push('✗ conversation: 发送钮 tabBar 材质分支被回退（#19）');
      }
      if (!submit.includes('.hoverEffect(HoverEffect.None)') || !submit.includes("this.controlHover('composerSubmit', hovered)")) {
        problems.push('✗ conversation: 发送钮受控 hover 接线回退（#19）');
      }
    }
    if (t.conversation.includes("Image(this.primaryStops() ? $r('app.media.dsh_composer_stop') : $r('app.media.dsh_composer_send'))\n                      .width(16).height(16).draggable(false).accessibilityLevel('no')\n                      // WebUI InputBar.module.css:392-408 `.primary` 图标恒为 label-on-color（白），禁用态由整钮 opacity .4 淡化。\n                      .colorFilter(this.primaryShowsDisabledStyle()")) {
      problems.push('✗ conversation: 发送图标仍按禁用态分流（#19）');
    }
  }

  return problems;
}

function main() {
  const texts = load();
  const problems = judge(texts);
  if (problems.length) {
    console.error(problems.join('\n'));
    console.error(`\n统计：${problems.length} 条问题。`);
    process.exit(1);
  }
  console.log('PASS R12-1 视觉复核 19 项落地门禁（Timeline 7 + Schedule + 插件 3 + Cot/Connector/Notice/Account/Quota/Onboarding/PiAi/Conversation）');
}

function selfTest() {
  const texts = load();
  const mutations = [
    ['baseStrings', (t) => t.replace('报告 · 层级 %1$d', '第 %1$d 级'), /报告 · 层级 %1\$d/],
    ['enStrings', (t) => t.replace('Report · Level %1$d', 'Level %1$d'), /en_US 缺少对应模板/],
    ['timeline', (t) => t.replace('x: DESKTOP_TL_TREE_LINE_BASE + index * DESKTOP_TL_TREE_STEP, y: 0', 'x: 8 + index * 23, y: 0'), /竖线 x=11\+24\.5\*k/],
    ['timeline', (t) => t.replace('for (let index = 0; index < level; index++) { guides.push(index); }', 'for (let index = 0; index <= level; index++) { guides.push(index); }'), /竖线仅嵌套层级/],
    ['timeline', (t) => t.replace('x: DESKTOP_TL_TREE_BRANCH_BASE + (this.taskIndentLevel(task.depth) - 1) * DESKTOP_TL_TREE_STEP, y: 26', 'x: 19 + (this.taskIndentLevel(task.depth) - 1) * 23, y: 26'), /横杈 x=12\.5/],
    ['timeline', (t) => t.replace('.padding({ left: DESKTOP_TL_TREE_CONTENT_BASE + this.taskIndentLevel(task.depth) * DESKTOP_TL_TREE_STEP,', '.padding({ left: 8 + this.taskIndentLevel(task.depth) * 23,'), /行左内距 4\+24\.5\*depth/],
    ['timeline', (t) => t.replace('@State private subReportsOpen: boolean = false;', '@State private subReportsOpen: boolean = true;'), /子报告默认折叠/],
    ['timeline', (t) => t.replace("Text($r('app.string.desktop_visual_followup_r12_timeline_child_reports_count', report.children.length))", "Text($r('app.string.desktop_timeline_child_reports'))"), /summary 合并为单一计数文案/],
    ['timeline', (t) => t.replace('.fontSize(Fs.COMPACT).fontWeight(FontWeight.Normal).width(\'100%\')', '.fontSize(Fs.SECONDARY).fontWeight(FontWeight.Medium).width(\'100%\')'), /任务标题 13\/400/],
    ['timeline', (t) => t.replace('Text(task.note).fontSize(DESKTOP_TL_EM78_FONT)', 'Text(task.note).fontSize(Fs.MICRO)'), /任务 note 10\.14/],
    ['timeline', (t) => t.replace('.constraintSize({ minWidth: DESKTOP_TL_PERCENT_MIN_WIDTH })', '.constraintSize({ minWidth: 52 })'), /任务 percent 10\.14 \/ minWidth 45/],
    ['timeline', (t) => t.replace('Text(report.progress[0] || $r(\'app.string.desktop_timeline_report_label\')).layoutWeight(1)\n          .fontSize(Fs.COMPACT)', 'Text(report.progress[0] || $r(\'app.string.desktop_timeline_report_label\')).layoutWeight(1)\n          .fontSize(Fs.SECONDARY)'), /报告行摘要 13/],
    ['timeline', (t) => t.replace('this.hoveredReport === report.id ? this.levelHover(report.level) : this.levelBackground(report.level)', 'this.levelBackground(report.level)'), /报告行 hover 换底/],
    ['timeline', (t) => t.replace('@State private hoveredDetailBack: boolean = false;', '@State private reportRowHeight: number = 0;\n  @State private hoveredDetailBack: boolean = false;'), /不得残留共享 reportRowHeight/],
    ['timeline', (t) => t.replace(".onClick((): void => { this.pushDetail('', report.id); })", ".onAreaChange((_o: Area, _a: Area): void => {}).onClick((): void => { this.pushDetail('', report.id); })"), /报告行不得逐行 onAreaChange/],
    ['timeline', (t) => t.replace('(this.taskIndentLevel(task.depth) - 1) * DESKTOP_TL_TREE_STEP, y: 26', 'this.taskIndentLevel(task.depth) * DESKTOP_TL_TREE_STEP, y: 26'), /横杈 x=12\.5/],
    ['timeline', (t) => t.replace("this.report(this.target()?.id ?? '')!.start)).fontSize(DESKTOP_TL_MUTED_FONT)", "this.report(this.target()?.id ?? '')!.start)).fontSize(Fs.CAPTION)"), /页头时长 11\.05/],
    ['timeline', (t) => t.split(".fontSize(DESKTOP_TL_H2_FONT).fontWeight(FontWeight.Medium)").join(".fontSize(Fs.TITLE_M).fontWeight(FontWeight.Medium)"), /h2 13\.65\/500/],
    ['timeline', (t) => t.split(".fontSize(DESKTOP_TL_META_FONT).fontColor($r('sys.color.font_secondary'))").join(".fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))"), /元信息 10\.4 secondary/],
    ['timeline', (t) => t.replace('}.width(\'100%\').padding({ left: 20 })', '}.width(\'100%\')'), /小节列表左缩进 20/],
    ['schedule', (t) => t.replace("Row().width('100%').height(2).borderRadius(2)", "Divider().strokeWidth(2).width('100%')"), /详情页签不得再用流布局 Divider|选中下划线应为 2px 圆角 Row/],
    ['schedule', (t) => t.replace('.offset({ y: 1 })', ''), /offset y1 外探底线/],
    ['maintenance', (t) => t.replace('type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })\n          .key(\'desktopPluginRemoveConfirm\')', 'type: ButtonType.Normal, buttonStyle: ButtonStyleMode.EMPHASIZED })\n          .key(\'desktopPluginRemoveConfirm\')'), /卸载确认不得再用系统蓝 EMPHASIZED/],
    ['maintenance', (t) => t.replace(".backgroundColor($r('app.color.desktop_state_error_primary'))", ".backgroundColor($r('app.color.desktop_state_business_primary'))"), /confirm error 实底/],
    ['maintenance', (t) => t.replace(".border({ width: 0.5, radius: Radius.M, color: $r('app.color.desktop_hairline_l3') })", ".border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })"), /outline 0\.5 l3/],
    ['install', (t) => t.replace(".borderRadius(Radius.M)\n        .fontSize(Fs.SECONDARY).fontColor($r('sys.color.font_primary'))", ".borderRadius(Radius.S)\n        .fontSize(Fs.SECONDARY).fontColor($r('sys.color.font_primary'))"), /关闭钮 md outline/],
    ['install', (t) => t.replace(".enabled(this.installer.canCancel())\n", ".enabled(this.installer.canCancel()).opacity(this.installer.canCancel() ? 1 : 0.4)\n"), /cancel 禁用仅 enabled/],
    ['plugins', (t) => t.replace(".onHover((isHover: boolean): void => { this.refreshHovered = isHover && this.refreshEnabled(); })", ""), /刷新钮 受控 hover/],
    ['plugins', (t) => t.replace(".enabled(this.refreshEnabled())\n", ".enabled(this.refreshEnabled())\n          .opacity(this.refreshEnabled() ? 1 : 0.4)\n"), /刷新钮 禁用单层/],
    ['plugins', (t) => t.replace(".enabled(this.refreshEnabled())\n", ".enabled(this.refreshEnabled()).opacity(this.refreshEnabled() ? 1 : 0.4)\n"), /刷新钮 禁用单层/],
    ['cot', (t) => t.replace('{ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }).key(\'desktopCotTranslationSave\')', '{ buttonStyle: ButtonStyleMode.EMPHASIZED }).key(\'desktopCotTranslationSave\')'), /Cot 保存钮不得再用 EMPHASIZED/],
    ['cot', (t) => t.replace(".enabled(this.canSave()).opacity(this.canSave() ? 1 : 0.4)", ".enabled(this.canSave())"), /cot: 禁用 0\.4/],
    ['connector', (t) => t.replace("Button(action.label, { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })", "Button(action.label, { buttonStyle: action.variant === 'primary' ? ButtonStyleMode.EMPHASIZED : ButtonStyleMode.TEXTUAL })"), /Connector 主操作不得再用 EMPHASIZED/],
    ['connector', (t) => t.replace(".enabled(this.actionsEnabled).opacity(this.actionsEnabled ? 1 : 0.4)", ".enabled(this.actionsEnabled)"), /connector: 禁用 0\.4/],
    ['notice', (t) => t.replace("Button(action.label, { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })", "Button(action.label, { buttonStyle: action.primary ? ButtonStyleMode.EMPHASIZED : ButtonStyleMode.NORMAL })"), /通知卡主操作不得再用 EMPHASIZED/],
    ['account', (t) => t.replace("Button($r('app.string.desktop_account_settings_top_up'),\n            { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })", "Button($r('app.string.desktop_account_settings_top_up'), { buttonStyle: ButtonStyleMode.EMPHASIZED })"), /AccountSettings 不得再用 EMPHASIZED/],
    ['quota', (t) => t.replace("type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL\n        })\n          .key('desktopAccountQuotaTopUp')", "type: ButtonType.Normal, buttonStyle: ButtonStyleMode.EMPHASIZED\n        })\n          .key('desktopAccountQuotaTopUp')"), /配额弹窗不得再用 EMPHASIZED/],
    ['quota', (t) => t.replace(".backgroundColor(this.topUpHovered ? $r('app.color.desktop_approval_primary_hover') :\n            $r('app.color.desktop_surface_label_primary'))", ".backgroundColor(Color.Transparent)"), /TopUp hover\/base/],
    ['onboarding', (t) => t.replace(".opacity(this.actionActive(enabled) ? 1 : 0.4)", ""), /主\/次禁用 0\.4/],
    ['onboarding', (t) => t.replace("$r('app.color.onboarding_secondary_fill'))", "$r('app.color.workspace_panel'))"), /outline secondary-fill 底/],
    ['onboarding', (t) => t.replace("this.hoveredFooter === 'skip' ? $r('sys.color.font_primary') : $r('sys.color.font_secondary')", "$r('sys.color.font_secondary')"), /跳过钮 hover 字色/],
    ['piai', (t) => t.replace(".enabled(this.fetchEnabled()).opacity(this.fetchEnabled() ? 1 : 0.4)", ".enabled(this.fetchEnabled())"), /fetch 禁用 0\.4/],
    ['piai', (t) => t.replace(".key('desktopModelDiscoveryFetch').fontSize(Fs.CAPTION)", ".key('desktopModelDiscoveryFetch').fontSize(Fs.COMPACT).height(32)"), /fetch sm 12\/18/],
    ['conversation', (t) => t.replace(".enabled(!this.primaryDisabled())", ".opacity(0.4).enabled(!this.primaryDisabled())"), /发送钮禁用后不能再次降低透明度/],
    ['conversation', (t) => t.replace("Image(this.primaryStops() ? $r('app.media.dsh_composer_stop') : $r('app.media.dsh_composer_send'))\n                      .width(16).height(16).draggable(false).accessibilityLevel('no')\n                      // WebUI InputBar.module.css:392-408 `.primary` 图标恒为 label-on-color（白），禁用态由整钮 opacity .4 淡化。\n                      .colorFilter($r('sys.color.font_on_primary'))", "Image(this.primaryStops() ? $r('app.media.dsh_composer_stop') : $r('app.media.dsh_composer_send'))\n                      .width(16).height(16).draggable(false).accessibilityLevel('no')\n                      .colorFilter(this.primaryShowsDisabledStyle() ? $r('sys.color.icon_tertiary') : $r('sys.color.font_on_primary'))"), /发送钮禁用态图标不得换 icon_tertiary|发送图标仍按禁用态分流/],
    ['conversation', (t) => t.replace("$r('app.color.desktop_composer_submit_hover') : $r('app.color.desktop_state_business_primary')))", "$r('app.color.desktop_composer_submit_hover') : $r('app.color.desktop_surface_hover')))"), /非材质回退应保持 desktop_state_business_primary/]
  ];
  let missed = 0;
  for (const [key, mutate, expect] of mutations) {
    const mutated = { ...texts, [key]: mutate(texts[key]) };
    if (mutated[key] === texts[key]) {
      console.error(`✗ 自检：变异锚点未命中（${key}）`);
      missed += 1;
      continue;
    }
    if (!judge(mutated).some((p) => expect.test(p))) {
      console.error(`✗ 自检：变异体未判红（${key} ${expect}）`);
      missed += 1;
    }
  }
  if (missed > 0) process.exit(3);
  console.log(`自检通过：${mutations.length} 个变异体全部判红。`);
}

if (process.argv.includes('--self-test')) selfTest();
else main();