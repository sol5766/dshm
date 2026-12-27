// 第 7 轮「视觉/深色 follow-up 落地」门禁：核对任务 10 授权的视觉/深色修正。
// 覆盖：语义 tint / outline 描边 / Tag 药丸 / 版本摘要 checking+latest 面板 / 维护弹层 /
// 终端徽标 / 缩放控件 / 快捷设置弹层 / 时间线页签 / 设置模型色 / 深色令牌与 SVG。
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  pane: 'entry/src/main/ets/desktop/DesktopPluginsPane.ets',
  maintenance: 'entry/src/main/ets/desktop/DesktopPluginMaintenanceDialog.ets',
  detail: 'entry/src/main/ets/desktop/DesktopPluginMarketDetail.ets',
  install: 'entry/src/main/ets/desktop/DesktopPluginInstallDialog.ets',
  fact: 'entry/src/main/ets/desktop/DesktopMarketFactRow.ets',
  settings: 'entry/src/main/ets/view/SettingsModels.ets',
  rowHead: 'entry/src/main/ets/view/DesktopModelProviderRowHead.ets',
  timeline: 'entry/src/main/ets/desktop/DesktopTimelinePane.ets',
  terminal: 'entry/src/main/ets/desktop/DesktopTerminalChrome.ets',
  zoom: 'entry/src/main/ets/desktop/DesktopDocumentZoomControls.ets',
  shortcuts: 'entry/src/main/ets/desktop/DesktopShortcutDialog.ets',
  baseColor: 'entry/src/main/resources/base/element/color.json',
  darkColor: 'entry/src/main/resources/dark/element/color.json'
};

const SVG_FILES = {
  composer_add: ['entry/src/main/resources/base/media/dsh_composer_add.svg', 'entry/src/main/resources/dark/media/dsh_composer_add.svg'],
  sign_out: ['entry/src/main/resources/base/media/dsh_account_menu_sign_out.svg', 'entry/src/main/resources/dark/media/dsh_account_menu_sign_out.svg'],
  trace_duration: ['entry/src/main/resources/base/media/dsh_trace_duration_outline.svg', 'entry/src/main/resources/dark/media/dsh_trace_duration_outline.svg'],
  zoom_minus: ['entry/src/main/resources/base/media/dsh_document_zoom_minus.svg', 'entry/src/main/resources/dark/media/dsh_document_zoom_minus.svg'],
  message_quote: ['entry/src/main/resources/base/media/dsh_message_quote.svg', 'entry/src/main/resources/dark/media/dsh_message_quote.svg'],
  footnote_backref: ['entry/src/main/resources/base/media/dsh_markdown_footnote_backref.svg', 'entry/src/main/resources/dark/media/dsh_markdown_footnote_backref.svg'],
  workspace: ['entry/src/main/resources/base/media/dsh_sidebar_workspace.svg', 'entry/src/main/resources/dark/media/dsh_sidebar_workspace.svg']
};

function block(text, anchor) {
  const start = text.indexOf(anchor);
  if (start < 0) { return ''; }
  let depth = 0;
  let seen = false;
  for (let i = start; i < text.length; i += 1) {
    if (text[i] === '{') { depth += 1; seen = true; }
    else if (text[i] === '}') {
      depth -= 1;
      if (seen && depth === 0) { return text.slice(start, i + 1); }
    }
  }
  return text.slice(start);
}

const hasAll = (text, items) => items.every((item) => text.includes(item));
const countOf = (text, needle) => text.split(needle).length - 1;

function judge(s) {
  const problems = [];
  const check = (ok, message) => { if (!ok) { problems.push('✗ ' + message); } };

  // ── 1) D7-11 10% error tint 新令牌（老 8% 令牌保留给浏览器等既有调用点） ─────────────
  check(s.baseColor.includes('"name": "desktop_state_error_background_strong"') &&
    s.baseColor.includes('"value": "#1AEC1313"'), 'base：缺少 10% error tint 令牌 #1AEC1313');
  check(s.darkColor.includes('"name": "desktop_state_error_background_strong"') &&
    s.darkColor.includes('"value": "#1AF25A5A"'), 'dark：缺少 10% error tint 令牌 #1AF25A5A');
  check(s.baseColor.includes('"name": "desktop_state_error_background"') &&
    s.baseColor.includes('"value": "#14EC1313"'), 'base：8% 老错误底令牌不得被改写');
  check(/desktop_sidebar_new_session_border"\s*,\s*"value":\s*"#29FFFFFF"/.test(s.darkColor),
    'dark：desktop_sidebar_new_session_border 必须为 #29FFFFFF');

  // ── 2) 插件告警底 / outline 描边 / Tag / 版本摘要面板 ─────────────────────────────
  check(!s.pane.includes('desktop_approval_warning_background'), 'DesktopPluginsPane：不得再引用旧 approval warn 底');
  check(s.pane.includes("desktop_surface_warn_tertiary'),") || s.pane.includes("desktop_surface_warn_tertiary'))"),
    'DesktopPluginsPane：信任提示底应为 desktop_surface_warn_tertiary');
  const trust = block(s.pane, 'private MarketSourceTrustNotice(');
  check(trust.includes("$r('app.color.desktop_surface_warn_tertiary')") &&
    trust.includes("$r('app.color.desktop_state_warn_primary')"),
    'DesktopPluginsPane：信任提示条底/图标应为 warn-tertiary / warn-primary');
  check(!s.pane.includes("$r('app.color.workspace_border')"), 'DesktopPluginsPane：不得再引用 workspace_border（应 desktop_hairline_l3）');
  check(s.pane.includes("color: $r('app.color.desktop_hairline_l3')"), 'DesktopPluginsPane：缺少 l3 描边');
  const pill = block(s.pane, 'private VersionPill(label: ResourceStr, outlined: boolean, warn: boolean) {');
  check(pill.includes("(outlined ? Color.Transparent : $r('app.color.composer_selector_fill'))"),
    'DesktopPluginsPane：VersionPill outline 底必须透明、neutral 取 composer_selector_fill');
  const cardTag = block(s.pane, 'private CardTag(label: Resource, color: Resource, info: boolean) {');
  check(cardTag.includes("info ? $r('app.color.desktop_state_business_background') : Color.Transparent") &&
    cardTag.includes("$r('app.color.desktop_hairline_l4')") && cardTag.includes("$r('sys.color.font_tertiary')"),
    'DesktopPluginsPane：CardTag neutral 档应为 outline（透明 + l4 + tertiary）');
  const status = block(s.pane, 'private BundleStatus(row: DesktopPluginRow, detail: boolean) {');
  check(status.includes('desktop_state_error_background_strong'), 'DesktopPluginsPane：BundleStatus 应为 10% error tint');
  const summary = block(s.pane, 'private VersionSummary() {');
  check(summary.includes('desktop_state_business_primary') && summary.includes('desktop_state_warn_primary'),
    'DesktopPluginsPane：版本摘要图标应走语义 primary 色');
  check(!summary.includes('sys.color.brand') && !summary.includes('sys.color.warning'),
    'DesktopPluginsPane：版本摘要图标不得再用系统 brand/warning');
  check(summary.includes('this.versionSummaryChecking()'), 'DesktopPluginsPane：版本摘要需覆盖检查中态');
  check(summary.includes('.fontSize(12.5).lineHeight(18)'), 'DesktopPluginsPane：副文案/尾组应为 12.5/18');
  check(s.pane.includes('private versionSummaryChecking(): boolean {') &&
    s.pane.includes('this.versionChecking || this.versionOwner !== this.detailName'),
    'DesktopPluginsPane：缺少 checking 摘要判定');
  const section = block(s.pane, 'private BundleVersionSection(row: DesktopPluginRow) {');
  check(section.includes('this.versionSummaryChecking() || this.versionOwner === row.id') &&
    section.includes('this.versionExpanded ? $r(\'app.color.composer_selector_fill\') : Color.Transparent'),
    'DesktopPluginsPane：checking/latest 也必须包在 versionPanel，展开底取 composer_selector_fill');
  check(!section.includes('desktopPluginVersionsChecking'), 'DesktopPluginsPane：旧行内 checking 行应已移除');
  const rows = block(s.pane, 'private VersionRows(row: DesktopPluginRow) {');
  check(!rows.includes('this.versionStatus') || !rows.includes('.fontSize(Fs.COMPACT).fontColor($r(\'sys.color.font_secondary\'))\n        }\n      ForEach'),
    'DesktopPluginsPane：created versionStatus 裸行不得再单独输出');
  check(rows.includes('fontFamily(this.codeFamily)'), 'DesktopPluginsPane：版本号应为等宽字体');
  check(rows.includes("padding({ left: 16, right: 16 })") && rows.includes("width: { top: 0.5 }, color: $r('app.color.desktop_hairline_l2')"),
    'DesktopPluginsPane：VersionRows 需 16 水平内缩与 l2 上发丝');
  check(rows.includes("border({ width: { bottom: index < this.visibleVersions().length - 1 ? 0.5 : 0 },\n            color: $r('app.color.desktop_hairline_l2') })"),
    'DesktopPluginsPane：版本行分隔线应为 l2');
  check(rows.includes("Text(this.versionInstalled).key('desktopPluginInstalledVersion').fontSize(Fs.COMPACT)") &&
    rows.includes("backgroundColor($r('app.color.composer_selector_fill'))"),
    'DesktopPluginsPane：已安装行 13/20 + 标签 composer_selector_fill');
  check(rows.includes("Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center,\n          space: { main: LengthMetrics.vp(24), cross: LengthMetrics.vp(8) } })") &&
    rows.includes("padding({ top: 12, bottom: 12 })"),
    'DesktopPluginsPane：meta 行需 wrap 24/8 间距 + 上下 12 内距');
  check(countOf(s.pane, 'desktop_state_error_background_strong') >= 3,
    'DesktopPluginsPane：BundleStatus / 失败图标 / 尝试问题需用 10% error tint');
  const detailMissing = s.pane.slice(s.pane.indexOf("key('desktopPluginDetailMissing')"));
  check(detailMissing.includes("backgroundColor(Color.Transparent)") && detailMissing.includes('desktop_hairline_l4'),
    'DesktopPluginsPane：详情缺失标签应为 outline（透明 + l4）');
  const marketLabel = s.pane.slice(s.pane.indexOf('ForEach(this.marketEntryLabels(entry)'));
  check(marketLabel.includes("backgroundColor(Color.Transparent)") && marketLabel.includes('desktop_hairline_l4'),
    'DesktopPluginsPane：市场卡片声明标签应为 outline');

  // 维护弹层：步骤 gap 12 / 10% failed / l3 unknown / composer 卡底 / 14 箭头 / warn 叠层
  check(s.maintenance.includes('desktop_state_error_background_strong'), '维护弹层：失败底应为 10% error tint');
  check(block(s.maintenance, 'private toneBackground(').includes('desktop_state_error_background_strong'),
    '维护弹层：错误结果底应为 10% error tint');
  const steps = block(s.maintenance, 'private UpdateSteps() {');
  check(steps.includes('Column({ space: 12 })') && steps.includes("color: $r('app.color.desktop_hairline_l3')") &&
    steps.includes("backgroundColor($r('app.color.composer_selector_fill'))"),
    '维护弹层：步骤应 gap 12 / unknown l3 / composer 卡底');
  check(!s.maintenance.includes("Text('→')") && s.maintenance.includes("Image($r('app.media.dsh_browser_chevron_right_outline')).width(14).height(14)"),
    '维护弹层：版本箭头应为 14×14 图标');
  check(countOf(s.maintenance, "backgroundColor($r('app.color.composer_selector_fill'))") >= 3,
    '维护弹层：步骤/版本/输出三张卡底应为 composer_selector_fill');
  check(s.maintenance.includes("$r('app.color.desktop_surface_label_tertiary')"), '维护弹层：箭头取 label-tertiary');

  // 市场详情：l3 / warn_tertiary / 28 高 10 内距 / neutral Tag / outline 标签 / 无旧底
  check(!s.detail.includes('desktop_approval_warning_background') && !s.detail.includes('workspace_'),
    'DesktopPluginMarketDetail：不得再引用旧 approval / workspace 色');
  check(block(s.detail, 'private Notice(').includes('desktop_surface_warn_tertiary'), '市场详情：提示条底应为 warn_tertiary');
  const primary = block(s.detail, 'private PrimaryAction(');
  check(!primary.includes('height(30)') && countOf(primary, 'height(28)') >= 3 && countOf(primary, "padding({ left: 10, right: 10 })") >= 2,
    '市场详情：入口按钮应 sm 28 高 + 左右 10 内距');
  check(countOf(primary, 'desktop_hairline_l3') >= 3, '市场详情：入口按钮 outline 描边应为 l3');
  check(s.detail.includes("tone === 'warning' ? $r('app.color.desktop_surface_warn_tint') : $r('app.color.composer_selector_fill'))"),
    '市场详情：VersionTag neutral 底应为 composer_selector_fill');
  const facts = s.detail.slice(s.detail.indexOf('ForEach(this.labelTitles'));
  check(facts.includes("backgroundColor(Color.Transparent)") && facts.includes('desktop_hairline_l4') && facts.includes('font_tertiary'),
    '市场详情：事实标签应为 outline（透明 + l4 + tertiary）');
  check(s.detail.includes("key('desktopPluginMarketDetailVersionTag')") &&
    s.detail.includes(".backgroundColor($r('app.color.composer_selector_fill')).fontColor($r('sys.color.font_secondary'))"),
    '市场详情：版本号 neutral Tag 底应为 composer_selector_fill');
  check(countOf(s.fact, "backgroundColor($r('app.color.composer_selector_fill'))") >= 2,
    'DesktopMarketFactRow：内联代码底应为 composer_selector_fill');

  // 安装弹层：outline l3 + warn_tertiary
  check(!s.install.includes('desktop_approval_warning_background'), '安装弹层：不得再引用旧 approval warn 底');
  check(!s.install.includes("$r('app.color.workspace_border')"), '安装弹层：不得再引用 workspace_border');
  check(countOf(s.install, 'desktop_surface_warn_tertiary') >= 2, '安装弹层：安全披露/构建批准提示底应为 warn_tertiary');
  check(countOf(s.install, 'desktop_hairline_l3') >= 7, '安装弹层：按钮/输入框 outline 描边应为 l3');

  // ── 3) 设置-模型语义色 / 行头 ────────────────────────────────────────────────────
  check(!s.settings.includes('sys.color.brand') && !s.settings.includes('sys.color.confirm'),
    'SettingsModels：不得再用 sys.color.brand / confirm');
  check(!s.settings.includes("$r('sys.color.brand')") && countOf(s.settings, "desktop_state_business_primary") >= 11,
    'SettingsModels：链接/当前标识应改 desktop_state_business_primary');
  check(s.settings.includes("return c.configured ? $r('app.color.desktop_state_success_primary') : $r('app.color.desktop_state_error_primary');"),
    'SettingsModels：configured 行操作应为 success-primary');
  check(!s.rowHead.includes('sys.color.confirm') && countOf(s.rowHead, 'desktop_state_success_primary') >= 3,
    'DesktopModelProviderRowHead：登录/凭据应取 success-primary');
  check(s.rowHead.includes(".constraintSize({ minHeight: 28 })"), 'DesktopModelProviderRowHead：行 minHeight 应为 28');

  // ── 4) 终端徽标 / 缩放控件 / 快捷弹层 ───────────────────────────────────────────
  check(s.terminal.includes("this.agentControlled ? $r('app.color.desktop_state_business_primary') : $r('sys.color.font_secondary')") &&
    s.terminal.includes("this.agentControlled ? $r('app.color.desktop_state_business_background') : $r('app.color.composer_selector_fill')"),
    'DesktopTerminalChrome：Agent 徽标应取 business primary/background，sandbox 取 composer_selector_fill');
  check(!s.terminal.includes('desktop_chat_running_label') && !s.terminal.includes('desktop_terminal_agent_fill'),
    'DesktopTerminalChrome：不得再用旧 running_label / terminal_agent_fill');
  const zoom = block(s.zoom, 'build() {');
  check(zoom.includes("radius: 16") && zoom.includes("$r('app.color.desktop_surface_layer1')") &&
    zoom.includes("desktop_hairline_l3"), 'DesktopDocumentZoomControls：r16 / layer1 / l3');
  const sc = s.shortcuts;
  check(sc.includes('private dialogHeight(): number {') && sc.includes('Math.min(600, available)') &&
    sc.includes('px2vp(rect.height) - 108') && sc.includes('height: this.dialogHeight()'),
    'DesktopShortcutDialog：高度需受视口 calc(100dvh - 108px) 上限 600 约束');
  check(sc.includes("$r('app.color.desktop_hairline_l4') })") &&
    countOf(sc, 'desktop_hairline_l2') >= 3 && !sc.includes("$r('app.color.workspace_border')"),
    'DesktopShortcutDialog：recorder l4、搜索/底栏 l2、无旧 workspace_border');
  const editable = sc.slice(sc.indexOf('private EditableRow('), sc.indexOf('private FixedEntry('));
  const editAt = editable.indexOf('dsh_shortcut_edit');
  check(editAt >= 0 && editAt < editable.indexOf('this.Keys(') &&
    editable.slice(editAt).includes("colorFilter($r('app.color.desktop_surface_label_tertiary'))") &&
    editable.includes('.width(20).height(26).padding(0)'),
    '快捷键编辑按钮应在键帽前，占 20×26，使用三级文字色');
  check(editable.includes('!this.hoverCapable || this.hoveredEditableRowId === row.id || this.focusedEditRowId === row.id') &&
    editable.includes("this.setEditableRowHover(row.id, hovered)") && editable.includes("app.color.desktop_surface_hover"),
    '快捷键编辑入口需响应触控、行悬停与键盘焦点');
  const keyGroup = sc.slice(sc.indexOf('private Keys('), sc.indexOf('private previewText('));
  check(keyGroup.includes('padding(capsule ? { left: 12, right: 12 } : 0)') &&
    keyGroup.includes("backgroundColor(capsule ? $r('app.color.composer_selector_fill') : Color.Transparent)") &&
    sc.includes('this.Keys(entry.keys, entry.combine, entry.pair, false)'),
    '仅可编辑的快捷键使用键帽底色和内距');
  check(sc.includes(".key('desktopShortcutClearSearch').width(16).height(16)") &&
    sc.includes(".margin({ top: 20, right: 14 })") && sc.includes(".height(46)"),
    '快捷键速查标题、关闭位置与清空搜索按钮尺寸');
  check(sc.includes('.scrollBar(BarState.Auto).align(Alignment.TopStart)'),
    '快捷键搜索结果应从列表顶端开始显示');
  check(sc.includes("Image($r('app.media.dsh_dock_close')).supportSvg2(true).width(10).height(10).colorFilter($r('app.color.desktop_surface_label_secondary'))"),
    '快捷键搜索清空图标应使用二级文字色（Reference.module.css:254 .clearSearch color）');
  const recorderStart = sc.indexOf("Button(this.preview.length > 0 && !this.failed ? this.previewText()");
  const recorder = recorderStart < 0 ? '' : sc.slice(recorderStart, sc.indexOf('.onAppear(', recorderStart));
  const recorderBorder = ".border({ width: this.failed ? 1 : 0.5, color: this.failed ? $r('app.color.desktop_state_error_primary') : $r('app.color.desktop_hairline_l4') })";
  check(recorder.includes('this.preview.length > 0 && !this.failed') &&
    recorder.includes("backgroundColor(this.preview.length > 0 && !this.failed ? Color.Transparent : $r('app.color.composer_selector_fill'))") &&
    recorder.includes('padding({ left: this.preview.length > 0 && !this.failed ? 0 : 14, right: this.preview.length > 0 && !this.failed ? 0 : 14 })') &&
    countOf(recorder, '.border(') === 1 && recorder.includes(recorderBorder) &&
    !recorder.includes('.borderWidth(') && !recorder.includes('.borderColor(') &&
    recorder.indexOf(recorderBorder) < recorder.indexOf('.borderRadius(10)') &&
    recorder.includes('opacity(this.busy ? 0.45 : 1)'),
    '快捷键录制器：仅一处 .border({ width: failed ? 1 : 0.5, color: failed ? error : l4 })，.borderRadius(10) 排在其后；非失败态（含录制预览）保留 0.5 l4 描边、.invalid 换 1px error（Reference.module.css:216-218 .recorder/.invalid），预览透明去内距、busy 0.45 走 .opacity');
  const clearStart = sc.indexOf(".key('desktopShortcutClearSearch')");
  const clearButton = clearStart < 0 ? '' : sc.slice(clearStart, sc.indexOf('.accessibilityText(', clearStart));
  const clearBorder = ".border({ width: 0.5, color: $r('app.color.desktop_surface_label_tertiary') })";
  check(clearButton.includes('.width(16).height(16).padding(0)') &&
    countOf(clearButton, '.border(') === 1 && clearButton.includes(clearBorder) &&
    clearButton.indexOf(clearBorder) < clearButton.indexOf('.borderRadius(Radius.S)'),
    '快捷键清空搜索钮：16×16、0.5 tertiary 描边 + Radius.S(8) 圆形，.borderRadius 必须排在 .border 之后（Reference.module.css:230 .clearSearch，避免真机被重置为直角）');
  const searchFieldStart = sc.indexOf(".width('100%').height(36).padding({ left: 14, right: 14 })");
  const searchField = searchFieldStart < 0 ? '' : sc.slice(searchFieldStart, sc.indexOf('.height(60)', searchFieldStart));
  const searchFieldBorder = ".border({ width: 0.5, color: $r('app.color.desktop_hairline_l2') })";
  check(searchField.includes(searchFieldBorder) && countOf(searchField, '.border(') === 1 &&
    searchField.indexOf(searchFieldBorder) < searchField.indexOf('.borderRadius(Radius.M)'),
    '快捷键搜索框：0.5 l2 描边 + Radius.M(12)，.borderRadius 必须排在 .border 之后（Reference.module.css:106-117 .searchField，避免真机直角）');

  check(recorder.includes('.hoverEffect(HoverEffect.None)'),
    '快捷键录制器：无自绘 hover 底色，需关闭 ArkUI NORMAL 默认 hover 蒙层（Reference.module.css:216 .recorder 无 :hover）');
  const recorderFocusStart = sc.indexOf('function shortcutRecorderFocusBox(): FocusBoxStyle {');
  const recorderFocus = recorderFocusStart < 0 ? '' : sc.slice(recorderFocusStart, sc.indexOf('\n}\n', recorderFocusStart));
  check(sc.includes('let cachedShortcutRecorderFocusBox: FocusBoxStyle | undefined = undefined;') &&
    recorderFocus.includes('if (cachedShortcutRecorderFocusBox !== undefined) { return cachedShortcutRecorderFocusBox; }') &&
    recorderFocus.includes('strokeWidth: LengthMetrics.vp(1)') &&
    recorderFocus.includes("strokeColor: ColorMetrics.resourceColor($r('app.color.desktop_state_business_primary'))") &&
    recorderFocus.includes('margin: LengthMetrics.vp(2)') &&
    recorder.includes('.focusBox(shortcutRecorderFocusBox()).focusOnTouch(false)'),
    '快捷键录制器：focus-visible 应为缓存的组件专属 focusBox（1vp solid 品牌色 + offset 2 外扩，r513 真 React 实测）');
  check(recorder.includes(".accessibilityDescription(this.text('record-help'))"),
    '快捷键录制器：srOnly 录制说明须经 accessibilityDescription 关联录制按钮（aria-describedby）');
  const removeStart = editable.indexOf(".key('desktopShortcutRemove')");
  const removeNextKey = removeStart < 0 ? -1 : editable.indexOf('.key(', removeStart + 1);
  const removeChain = removeStart < 0 ? '' : editable.slice(removeStart, removeNextKey < 0 ? undefined : removeNextKey);
  const removeVisibility = '.visibility(row.binding.code !== 0 ? Visibility.Visible : Visibility.None)';
  check(removeChain.includes(removeVisibility) && countOf(removeChain, '.visibility(') === 1 &&
    removeChain.indexOf(removeVisibility) > removeChain.indexOf('.onClick('),
    '快捷键行内移除按钮：有按键绑定才显示，未绑定（binding.code === 0）时用 Visibility.None 不渲染，与 Editor.tsx:166 target.binding !== null 条件一致');
  const clearGuardStart = clearStart < 0 ? -1 : sc.lastIndexOf('if (this.query.length > 0) {', clearStart);
  const clearGuardHeader = clearGuardStart < 0 ? '' : sc.slice(clearGuardStart, sc.indexOf('{', clearGuardStart) + 1).trim();
  const clearGuard = clearGuardStart < 0 ? '' : block(sc.slice(clearGuardStart), 'if (this.query.length > 0) {');
  check(clearGuardHeader === 'if (this.query.length > 0) {' && clearGuard.includes(".key('desktopShortcutClearSearch')") &&
    !clearGuard.includes('row.') && !clearGuard.includes('binding') && !clearGuard.includes('.visibility(') &&
    !clearButton.includes('.visibility(') &&
    clearGuard.includes('.onClick((): void => { this.clearSearch(); })'),
    '快捷键搜索清空按钮：仅由搜索文本（query.length > 0）决定渲染，不得绑定行状态或额外 visibility（Reference.tsx 搜索清空只看 query）');
  const helpStart = sc.indexOf("Text(this.text('record-help'))");
  const help = helpStart < 0 ? '' : sc.slice(helpStart, sc.indexOf('if (this.needsReview)', helpStart));
  check(help.includes('.width(1).height(1).opacity(0)') && help.includes(".accessibilityLevel('no')"),
    '快捷键录制说明：WebUI Editor.tsx:175 使用 .srOnly 仅播报不占视觉版面，原生不得显示为可见文本，且自身不再独立朗读（由录制按钮描述播报一次）');
  const latestStart = sc.indexOf(".key('desktopShortcutReviewLatest')");
  const latest = latestStart < 0 ? '' : sc.slice(latestStart, sc.indexOf(".key('desktopShortcutRetrySave')", latestStart));
  const retryStart = sc.indexOf(".key('desktopShortcutRetrySave')");
  const retry = retryStart < 0 ? '' : sc.slice(retryStart, sc.indexOf('}', retryStart));
  check(latest.includes('.alignSelf(ItemAlign.End)') && retry.includes('.alignSelf(ItemAlign.End)'),
    '快捷键录制态的已核对/重试保存按钮应右对齐（Reference.module.css:212 .inlineEditor align-items:flex-end）');

  // ── 5) 时间线页签 ────────────────────────────────────────────────────────────────
  const tab = block(s.timeline, 'private Tab(label: Resource, id: string, key: string, count?: number) {');
  check(tab.includes('Row({ space: 6 })') && tab.includes("fontColor(this.tab === id ? $r('app.color.desktop_state_business_primary')") &&
    tab.includes("Row().width('100%').height(2)") && tab.includes("borderRadius(5)") &&
    tab.includes('desktop_surface_layer1') && tab.includes("fontSize(Fs.COMPACT)"),
    'DesktopTimelinePane：页签应为文字 + 2px 选中底 + 计数药丸（6 间距 / layer1 / r5）');
  check(s.timeline.includes('Row({ space: 20 })') && s.timeline.includes("width: { bottom: 0.5 }, color: $r('app.color.desktop_hairline_l1')") &&
    s.timeline.includes('margin({ bottom: 20 })'),
    'DesktopTimelinePane：页签栏应为 gap 20 + 0.5 l1 底线 + 底距 20');

  // ── 6) 亮暗 SVG ──────────────────────────────────────────────────────────────────
  const svg = (key, index) => s['svg_' + key + '_' + index];
  check(svg('composer_add', 0).includes('#61666B') && svg('composer_add', 1).includes('#CFD3D6'), 'composer_add：应为 #61666B/#CFD3D6');
  check(svg('sign_out', 0).includes('#61666B') && svg('sign_out', 1).includes('#CFD3D6'), 'sign_out：应为 #61666B/#CFD3D6');
  check(svg('trace_duration', 0).includes('#61666B') && svg('trace_duration', 1).includes('#CFD3D6'), 'trace_duration：应为 #61666B/#CFD3D6');
  check(svg('zoom_minus', 0).includes('#61666B') && svg('zoom_minus', 1).includes('#CFD3D6'), 'zoom_minus：应为 #61666B/#CFD3D6');
  check(svg('message_quote', 0).includes('#81858C') && svg('message_quote', 1).includes('#ADB2B8'), 'message_quote：应为 #81858C/#ADB2B8');
  check(svg('footnote_backref', 0).includes('#81858C') && svg('footnote_backref', 1).includes('#ADB2B8'), 'footnote_backref：应为 #81858C/#ADB2B8');
  check(svg('workspace', 0).includes('#81858C') && svg('workspace', 1).includes('#ADB2B8'), 'sidebar_workspace：应为 #81858C/#ADB2B8');

  return problems;
}

function loadAll() {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) { out[key] = readFileSync(join(ROOT, rel), 'utf8'); }
  for (const [key, pair] of Object.entries(SVG_FILES)) {
    out['svg_' + key + '_0'] = readFileSync(join(ROOT, pair[0]), 'utf8');
    out['svg_' + key + '_1'] = readFileSync(join(ROOT, pair[1]), 'utf8');
  }
  return out;
}

const sources = loadAll();
const problems = judge(sources);

if (process.argv.includes('--self-test')) {
  if (problems.length > 0) {
    for (const p of problems) { console.error('  ' + p); }
    console.error('自检中止：干净工作树先判红。');
    process.exit(1);
  }
  const mutations = [
    ['10% error tint 回 8%', 'pane', (t) => t.replace('desktop_state_error_background_strong', 'desktop_state_error_background')],
    ['dark 新会话描边回旧值', 'darkColor', (t) => t.replace('"desktop_sidebar_new_session_border", "value": "#29FFFFFF"', '"desktop_sidebar_new_session_border", "value": "#2AFFF9F0"')],
    ['信任提示底回 approval', 'pane', (t) => t.replace("$r('app.color.desktop_surface_warn_tertiary')", "$r('app.color.desktop_approval_warning_background')")],
    ['信任提示图标回系统 warning', 'pane', (t) => t.replace("colorFilter($r('app.color.desktop_state_warn_primary')).draggable(false).accessibilityLevel('no').margin({ top: 2 })", "colorFilter($r('sys.color.warning')).draggable(false).accessibilityLevel('no').margin({ top: 2 })")],
    ['VersionPill outline 回底色', 'pane', (t) => t.replace("(outlined ? Color.Transparent : $r('app.color.composer_selector_fill'))", "$r('app.color.workspace_canvas')")],
    ['CardTag 回实底', 'pane', (t) => t.replace("info ? $r('app.color.desktop_state_business_background') : Color.Transparent", "info ? $r('app.color.desktop_state_business_background') : $r('app.color.workspace_selection')")],
    ['版本摘要图标回系统色', 'pane', (t) => t.replace(".colorFilter($r('app.color.desktop_state_business_primary')).draggable(false)", ".colorFilter($r('sys.color.brand')).draggable(false)")],
    ['版本摘要丢 checking', 'pane', (t) => t.replace('return this.versionChecking || this.versionOwner !== this.detailName;', 'return false;')],
    ['展开底回 layer3', 'pane', (t) => t.replace("backgroundColor(this.versionExpanded ? $r('app.color.composer_selector_fill') : Color.Transparent)", "backgroundColor(this.versionExpanded ? $r('app.color.desktop_surface_layer3') : Color.Transparent)")],
    ['版本行分隔回 l3', 'pane', (t) => t.replace("border({ width: { bottom: index < this.visibleVersions().length - 1 ? 0.5 : 0 },\n            color: $r('app.color.desktop_hairline_l2') })", "border({ width: { bottom: index < this.visibleVersions().length - 1 ? 0.5 : 0 },\n            color: $r('app.color.desktop_hairline_l3') })")],
    ['版本号丢等宽', 'pane', (t) => t.replaceAll('.fontFamily(this.codeFamily)', '')],
    ['meta 间距回 16', 'pane', (t) => t.replace("space: { main: LengthMetrics.vp(24), cross: LengthMetrics.vp(8) } }) {\n          Row({ space: 4 })", "space: { main: LengthMetrics.vp(16), cross: LengthMetrics.vp(8) } }) {\n          Row({ space: 4 })")],
    ['维护步骤丢行距', 'maintenance', (t) => t.replace('Column({ space: 12 }) {', 'Column() {')],
    ['维护箭头回文本', 'maintenance', (t) => t.replace("Image($r('app.media.dsh_browser_chevron_right_outline')).width(14).height(14).supportSvg2(true).draggable(false)", "Text('→')")],
    ['维护卡底回 workspace_panel', 'maintenance', (t) => t.replace("borderRadius(Radius.M).backgroundColor($r('app.color.composer_selector_fill'))\n            .fadingEdge(true)", "borderRadius(Radius.M).backgroundColor($r('app.color.workspace_panel'))\n            .fadingEdge(true)")],
    ['详情提示底回 approval', 'detail', (t) => t.replace("backgroundColor($r('app.color.desktop_surface_warn_tertiary'))", "backgroundColor($r('app.color.desktop_approval_warning_background'))")],
    ['详情按钮高回 30', 'detail', (t) => t.replace(".key(this.installKey).height(28)", ".key(this.installKey).height(30)")],
    ['VersionTag neutral 回 workspace_panel', 'detail', (t) => t.replace("tone === 'warning' ? $r('app.color.desktop_surface_warn_tint') : $r('app.color.composer_selector_fill'))", "tone === 'warning' ? $r('app.color.desktop_surface_warn_tint') : $r('app.color.workspace_panel'))")],
    ['事实标签回实底', 'detail', (t) => t.replace(".borderRadius(Radius.PILL).backgroundColor(Color.Transparent)\n                    .border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })\n                    .fontColor($r('sys.color.font_tertiary'))", ".borderRadius(Radius.PILL).backgroundColor($r('app.color.workspace_panel'))\n                    .fontColor($r('sys.color.font_secondary'))")],
    ['FactRow 回 workspace_panel', 'fact', (t) => t.replace("backgroundColor($r('app.color.composer_selector_fill'))", "backgroundColor($r('app.color.workspace_panel'))")],
    ['安装安全卡底回 approval', 'install', (t) => t.replace("backgroundColor($r('app.color.desktop_surface_warn_tertiary'))", "backgroundColor($r('app.color.desktop_approval_warning_background'))")],
    ['SettingsModels 回系统 brand', 'settings', (t) => t.replace("$r('app.color.desktop_state_business_primary')", "$r('sys.color.brand')")],
    ['SettingsModels 回系统 confirm', 'settings', (t) => t.replace("return c.configured ? $r('app.color.desktop_state_success_primary')", "return c.configured ? $r('sys.color.confirm')")],
    ['RowHead 回系统 confirm', 'rowHead', (t) => t.replace("fill($r('app.color.desktop_state_success_primary'))", "fill($r('sys.color.confirm'))")],
    ['RowHead 丢 minHeight', 'rowHead', (t) => t.replace('.constraintSize({ minHeight: 28 })', '')],
    ['终端徽标回旧 running_label', 'terminal', (t) => t.replace("this.agentControlled ? $r('app.color.desktop_state_business_primary') : $r('sys.color.font_secondary')", "this.agentControlled ? $r('app.color.desktop_chat_running_label') : $r('sys.color.font_secondary')")],
    ['缩放控件回 r12/layer3', 'zoom', (t) => t.replace("radius: 16", "radius: 12")],
    ['快捷弹层丢高度钳制', 'shortcuts', (t) => t.replace('height: this.dialogHeight()', 'height: 600')],
    ['固定快捷键回退为键帽', 'shortcuts', (t) => t.replace('entry.combine, entry.pair, false)', 'entry.combine, entry.pair)')],
    ['编辑图标占位回退', 'shortcuts', (t) => t.replace('.width(20).height(26).padding(0)', '.width(30).height(30).padding(0)')],
    ['快捷键编辑行丢失键盘显现', 'shortcuts', (t) => t.replace(' || this.focusedEditRowId === row.id', '')],
    ['快捷键标题回退到 50', 'shortcuts', (t) => t.replace('.height(46)', '.height(50)')],
    ['快捷键列表恢复垂直居中', 'shortcuts', (t) => t.replace('.align(Alignment.TopStart)', '')],
    ['快捷弹层 recorder 非失败描边回 l2', 'shortcuts', (t) => t.replace(": $r('app.color.desktop_hairline_l4') })\n              .borderRadius(10)", ": $r('app.color.desktop_hairline_l2') })\n              .borderRadius(10)")],
    ['快捷键清空搜索图标回三级色', 'shortcuts', (t) => t.replace(".width(10).height(10).colorFilter($r('app.color.desktop_surface_label_secondary'))", ".width(10).height(10).colorFilter($r('app.color.desktop_surface_label_tertiary'))")],
    ['快捷键录制错误态丢 1px error 描边', 'shortcuts', (t) => t.replace('width: this.failed ? 1 : 0.5, color:', 'width: 0.5, color:')],
    ['快捷键录制器保留默认 hover 蒙层', 'shortcuts', (t) => t.replace('.focusOnTouch(false).hoverEffect(HoverEffect.None).onAppear(', '.focusOnTouch(false).onAppear(')],
    ['快捷键录制器焦点环回共享内缩环', 'shortcuts', (t) => t.replace('.focusBox(shortcutRecorderFocusBox()).focusOnTouch(false)', '.focusBox(desktopFocusBox()).focusOnTouch(false)')],
    ['快捷键录制器焦点环宽度回 2vp', 'shortcuts', (t) => t.replace('strokeWidth: LengthMetrics.vp(1),', 'strokeWidth: LengthMetrics.vp(2),')],
    ['快捷键录制器焦点环回内缩 offset', 'shortcuts', (t) => t.replace('margin: LengthMetrics.vp(2)', 'margin: LengthMetrics.vp(-2)')],
    ['快捷键录制器焦点环回非品牌色', 'shortcuts', (t) => t.replace("strokeColor: ColorMetrics.resourceColor($r('app.color.desktop_state_business_primary')),", "strokeColor: ColorMetrics.resourceColor($r('app.color.desktop_state_error_primary')),")],
    ['快捷键录制器焦点环不再缓存', 'shortcuts', (t) => t.replace('let cachedShortcutRecorderFocusBox: FocusBoxStyle | undefined = undefined;', '')],
    ['快捷键录制器丢录制说明描述', 'shortcuts', (t) => t.replace(".accessibilityDescription(this.text('record-help'))", '')],
    ['快捷键录制说明恢复独立朗读', 'shortcuts', (t) => t.replace("\n          .accessibilityLevel('no')", '')],
    ['快捷键未绑定行仍显示移除按钮', 'shortcuts', (t) => t.replace('.height(28).visibility(row.binding.code !== 0 ? Visibility.Visible : Visibility.None)', '.height(28)')],
    ['快捷键移除按钮显隐条件反转', 'shortcuts', (t) => t.replace('row.binding.code !== 0 ? Visibility.Visible : Visibility.None', 'row.binding.code === 0 ? Visibility.Visible : Visibility.None')],
    ['快捷键搜索清空按钮错绑行绑定状态', 'shortcuts', (t) => t.replace('.onClick((): void => { this.clearSearch(); })', '.onClick((): void => { this.clearSearch(); }).visibility(row.binding.code !== 0 ? Visibility.Visible : Visibility.None)')],
    ['快捷键搜索清空按钮脱离搜索文本条件', 'shortcuts', (t) => t.replace('if (this.query.length > 0) {', 'if (this.query.length >= 0) {')],
    ['快捷键录制说明恢复可见', 'shortcuts', (t) => t.replace('.width(1).height(1).opacity(0)', '')],
    ['快捷键已核对按钮不再右对齐', 'shortcuts', (t) => t.replace('borderRadius(Radius.M).height(28).alignSelf(ItemAlign.End)', 'borderRadius(Radius.M).height(28)')],
    ['快捷键重试保存按钮不再右对齐', 'shortcuts', (t) => t.replace('borderRadius(Radius.M).height(28).alignSelf(ItemAlign.End)', 'borderRadius(Radius.M).height(28)')],
    ['快捷键录制预览回实底', 'shortcuts', (t) => t.replace(".backgroundColor(this.preview.length > 0 && !this.failed ? Color.Transparent : $r('app.color.composer_selector_fill'))", ".backgroundColor($r('app.color.composer_selector_fill'))")],
    ['快捷键录制器回冗余 borderWidth', 'shortcuts', (t) => t.replace(".borderRadius(10)\n              .defaultFocus(true).opacity(this.busy ? 0.45 : 1)", ".borderRadius(10)\n              .defaultFocus(true).borderWidth(0.5).opacity(this.busy ? 0.45 : 1)")],
    ['快捷键录制器 borderRadius 回到 .border 之前', 'shortcuts', (t) => t.replace(".fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_surface_label_secondary'))\n              .backgroundColor(this.preview.length > 0 && !this.failed ? Color.Transparent : $r('app.color.composer_selector_fill'))\n              .border({ width: this.failed ? 1 : 0.5, color: this.failed ? $r('app.color.desktop_state_error_primary') : $r('app.color.desktop_hairline_l4') })\n              .borderRadius(10)", ".borderRadius(10).fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_surface_label_secondary'))\n              .backgroundColor(this.preview.length > 0 && !this.failed ? Color.Transparent : $r('app.color.composer_selector_fill'))\n              .border({ width: this.failed ? 1 : 0.5, color: this.failed ? $r('app.color.desktop_state_error_primary') : $r('app.color.desktop_hairline_l4') })")],
    ['快捷键清空搜索钮 borderRadius 回到 .border 之前', 'shortcuts', (t) => t.replace(".border({ width: 0.5, color: $r('app.color.desktop_surface_label_tertiary') })\n                .borderRadius(Radius.S)", ".borderRadius(Radius.S)\n                .border({ width: 0.5, color: $r('app.color.desktop_surface_label_tertiary') })")],
    ['快捷键搜索框 borderRadius 回到 .border 之前', 'shortcuts', (t) => t.replace(".border({ width: 0.5, color: $r('app.color.desktop_hairline_l2') })\n            .borderRadius(Radius.M)", ".borderRadius(Radius.M)\n            .border({ width: 0.5, color: $r('app.color.desktop_hairline_l2') })")],
    ['时间线页签丢底线', 'timeline', (t) => t.replace("border({ width: { bottom: 0.5 }, color: $r('app.color.desktop_hairline_l1') })", '')],
    ['workspace SVG 亮档回二级', 'svg_workspace_0', (t) => t.replace(/#81858C/g, '#61666B')],
    ['sign_out 暗档回旧值', 'svg_sign_out_1', (t) => t.replace('#CFD3D6', '#B8BCC5')],
    ['quote 亮档回旧值', 'svg_message_quote_0', (t) => t.replace(/#81858C/g, '#727277')]
  ];
  let missed = 0;
  for (const [name, key, mutate] of mutations) {
    const changed = mutate(sources[key]);
    if (changed === sources[key]) {
      console.error(`✗ 自检：变异锚点未命中（${name}）`);
      missed += 1;
      continue;
    }
    const mutated = { ...sources, [key]: changed };
    if (judge(mutated).length === 0) {
      console.error(`✗ 自检：变异体未判红（${name}）`);
      missed += 1;
    }
  }
  if (missed > 0) { process.exit(1); }
  console.log(`视觉/深色 follow-up 落地门禁 self-test 通过（${mutations.length} 个变异体均判红）。`);
  process.exit(0);
}

if (problems.length > 0) {
  for (const p of problems) { console.error('  ' + p); }
  console.error(`视觉/深色 follow-up 落地门禁失败（${problems.length} 项）。`);
  process.exit(1);
}
console.log('视觉/深色 follow-up 落地门禁通过：语义 tint / l3 outline / Tag / 版本面板 / 维护弹层 / 终端 / 缩放 / 快捷 / 时间线页签 / 设置模型 / 深色 SVG。');
