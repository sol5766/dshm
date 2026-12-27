#!/usr/bin/env node
/**
 * 门禁：键盘焦点环第五批接入（2026-12-17 第 7 轮任务 1）。
 *
 * 真源（随包 WebUI `dsh-core-0.3.0-rc.2+dshm.40`）：
 *  - `dsh-client-ui-theme/src/styles/focus.css:2-13`：2px `state-business-primary` 内缩焦点环；
 *    `:15-21` 指针模态不画环 → 原生共享 `desktopFocusBox()` + `focusOnTouch(false)`；
 *  - 终端：`dsh-client-ui-sidebar-terminal/src/client/terminal.tsx:72-75`（重连/重试/取回控制按钮）；
 *  - 预览：`dsh-client-ui-sidebar-documentpreview/src/client/pdf/pdf.tsx:90,200,128`
 *    （重试/解锁/打开系统）、`excel/excel.tsx:49,60`（重试/公式警告）、
 *    `dsh-client-ui-office-frame-forwarding/src/client/SheetTabs.tsx:29-48,139-154`（页签/溢出按钮）、
 *    `dsh-client-ui-primitives/src/client/ZoomControls.tsx`（缩放三钮）；
 *  - 快捷参考：`dsh-client-ui-shortcuts/src/client/Reference.tsx`（搜索框 aria-label = search、
 *    空结果与保存反馈 `role="status"`）；
 *  - 消息动作：`dsh-client-ui-chat/src/client/chat/MessageIconActions.tsx:60-81`（复制/分支按钮）；
 *  - 聊天滚动：`dsh-client-ui-chat/src/client/chat/ChatView.tsx:269-281`（加载更早按钮）。
 *
 * 钉什么：
 *  A. 9 个目标文件均从共享 `DesktopFocus` 导入 `desktopFocusBox`；
 *  B. 每个 Button 接 `.focusBox(desktopFocusBox())` 且配套 `.focusOnTouch(false)`，
 *     禁止本地复制焦点环几何（DelimitedPreview 地址栏 TextInput 的 0 宽隐形 focusBox 为既有键盘锚点，单列放行）；
 *  C. 关键控件链钉点与顺序不变量（终端 ALERT_DIALOG/Escape/默认焦点、终端引导 56 高链、
 *     预览缩放/页签/页底、快捷参考 DIALOG/Escape/搜索焦点、消息动作 revealed、滚动控制 enabled）；
 *  D. ShortcutDialog 搜索框可访问名 `search`、空结果与保存反馈单次 polite 播报（签名去重、清空重置、不新增 string key）；
 *  E. 不回退：TextInput 保持文本焦点、装饰控件不接环、无本地 FocusBoxStyle。
 *
 * 用法：
 *   node tools/check-focus-ring-5.mjs              # 主跑
 *   node tools/check-focus-ring-5.mjs --self-test  # 变异体自检（必须全部判红）
 *
 * 退出码：0 通过；1 判红；3 自检变异体未判红或锚点未命中。
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const FILES = {
  terminalPane: 'entry/src/main/ets/desktop/DesktopTerminalPane.ets',
  terminalChrome: 'entry/src/main/ets/desktop/DesktopTerminalChrome.ets',
  pdf: 'entry/src/main/ets/desktop/DesktopPdfPreview.ets',
  workbook: 'entry/src/main/ets/desktop/DesktopWorkbookPreview.ets',
  delimited: 'entry/src/main/ets/desktop/DesktopDelimitedPreview.ets',
  zoom: 'entry/src/main/ets/desktop/DesktopDocumentZoomControls.ets',
  shortcut: 'entry/src/main/ets/desktop/DesktopShortcutDialog.ets',
  userActions: 'entry/src/main/ets/desktop/DesktopUserMessageActions.ets',
  chatScroll: 'entry/src/main/ets/desktop/DesktopChatScrollControls.ets'
};

const ADDRESS_ZERO_RING = '.focusBox({ strokeWidth: LengthMetrics.vp(0) })';
const SHORTCUT_RECORDER_RING = '.focusBox(shortcutRecorderFocusBox())';
const SHORTCUT_DIALOG_AUTOFOCUS = /\.onKeyEvent\(\(event: KeyEvent\): boolean => this\.referenceKey\(event\)\)\r?\n\s*\.focusBox\(\{ strokeWidth: LengthMetrics\.vp\(0\) \}\)\.focusOnTouch\(false\)/g;
const SHORTCUT_TITLE_AUTOFOCUS = /\.id\('desktopShortcutFocusAnchor'\)[^\n]*\n\s*\.fontColor\([^\n]*\n\s*\.width\('100%'\)\.padding\(\{ left: 24, right: 54, top: 22 \}\)\n\s*\.focusable\(true\)\.tabIndex\(-1\)\.focusBox\(\{ strokeWidth: LengthMetrics\.vp\(0\) \}\)\.focusOnTouch\(false\)/g;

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

function segAround(text, needle, before, after) {
  const at = text.indexOf(needle);
  if (at < 0) { return ''; }
  return text.slice(Math.max(0, at - before), Math.min(text.length, at + needle.length + after));
}

export function judge(src) {
  const problems = [];
  const need = (code, ok, msg) => { if (!ok) { problems.push(`[${code}] ${msg}`); } };
  const has = (key, needle, code, msg) => {
    const text = src[key] || '';
    need(code, text.includes(needle), `${FILES[key]}：${msg}`);
  };
  const hasIn = (key, seg, needle, code, msg) => {
    need(code, seg !== '' && seg.includes(needle), `${FILES[key]}：${msg}`);
  };
  const ringIn = (key, seg, label, box = '.focusBox(desktopFocusBox())') => {
    need('C', seg !== '' && seg.includes(box) &&
      seg.includes('.focusOnTouch(false)'), `${FILES[key]}：${label} 缺少共享键盘焦点环（focusBox + focusOnTouch(false)）`);
  };

  // ---------- A. 共享 helper 导入 ----------
  for (const [key, rel] of Object.entries(FILES)) {
    const text = src[key] || '';
    need('A', /import \{ desktopFocusBox \} from '\.\/DesktopFocus';/.test(text),
      `${rel}：未从共享 DesktopFocus 导入 desktopFocusBox`);
  }

  // ---------- B. 覆盖度：每个 Button 接环，focusBox 与 focusOnTouch(false) 配对 ----------
  for (const [key, rel] of Object.entries(FILES)) {
    const text = src[key] || '';
    if (!text) { problems.push(`[B] 缺少 ${rel}`); continue; }
    const buttons = count(text, /\bButton\(/g);
    // R513：快捷键录制器 focus-visible 为 1vp 品牌色外扩 offset 2，仅允许快捷弹层缓存这一份组件专属样式。
    const customBox = key === 'shortcut' ? count(text, /\.focusBox\(shortcutRecorderFocusBox\(\)\)/g) : 0;
    const box = count(text, /\.focusBox\(desktopFocusBox\(\)\)/g) + customBox;
    const touch = count(text, /\.focusOnTouch\(false\)/g);
    need('B', box >= buttons, `${rel}：focusBox 覆盖不足（Box ${box} < Button ${buttons}）`);
    need('B', touch >= box, `${rel}：focusBox 缺少配套 focusOnTouch(false)（Box ${box} vs Touch ${touch}）`);
    need('B', customBox <= 1, `${rel}：组件专属录制器焦点环只能用于录制器 1 处`);
    let stripped = text.replace(/\.focusBox\(desktopFocusBox\(\)\)/g, '');
    if (key === 'shortcut') {
      stripped = stripped.replaceAll(SHORTCUT_RECORDER_RING, '');
      // R529：DIALOG 容器与标题回焦锚点（真实非 Scope 叶子）只允许这两处零宽环。
      if ((text.match(SHORTCUT_DIALOG_AUTOFOCUS) || []).length === 1) { stripped = stripped.replace(SHORTCUT_DIALOG_AUTOFOCUS, ''); }
      if ((text.match(SHORTCUT_TITLE_AUTOFOCUS) || []).length === 1) { stripped = stripped.replace(SHORTCUT_TITLE_AUTOFOCUS, ''); }
    }
    if (key === 'delimited') { stripped = stripped.replace(ADDRESS_ZERO_RING, ''); }
    const allowedRecorderCache = key === 'shortcut' &&
      text.includes('let cachedShortcutRecorderFocusBox: FocusBoxStyle | undefined = undefined;') &&
      text.includes('function shortcutRecorderFocusBox(): FocusBoxStyle {') &&
      text.includes('if (cachedShortcutRecorderFocusBox !== undefined) { return cachedShortcutRecorderFocusBox; }');
    need('B', !/\.focusBox\(/.test(stripped) && (!/FocusBoxStyle/.test(text) || allowedRecorderCache),
      `${rel}：本地复制 focusBox 几何/取色（应从共享 DesktopFocus 取，仅快捷录制器可缓存组件专属样式）`);
  }

  // ---------- C. 关键控件链与不回退 ----------
  // C1. TerminalPane：状态条三钮 + 链接确认弹层两钮；ALERT_DIALOG/Escape/defaultFocus 不回退。
  {
    const tp = src.terminalPane || '';
    ringIn('terminalPane', slice(tp, "Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.EMPHASIZED })", ['@Builder\n  private TerminalStatus()']), 'ReplaceTerminalButton');
    ringIn('terminalPane', slice(tp, ".key('desktopTerminalTakeInput')", ['.onClick((): void => { this.client?.reconnect(); })']), '取回控制按钮');
    ringIn('terminalPane', slice(tp, ".key('desktopTerminalRecoveryRetry')", ['.onClick((): void => { this.retryTerminal(); })']), '恢复重试按钮');
    ringIn('terminalPane', slice(tp, ".key('desktopTerminalLinkCancel')", ['.accessibilityText($r(\'app.string.desktop_terminal_link_cancel\'))']), '链接确认取消钮');
    ringIn('terminalPane', slice(tp, ".key('desktopTerminalLinkOpen')", ['.onClick((): void => { this.confirmTerminalLink(request); })']), '链接确认打开钮');
    has('terminalPane', ".key('desktopTerminalLinkCancel').height(36).borderRadius(Radius.M).defaultFocus(true)",
      'C', '链接确认取消钮默认焦点链回退');
    need('C', count(tp, /\.accessibilityRole\(AccessibilityRoleType\.ALERT_DIALOG\)/g) === 1,
      `${FILES.terminalPane}：链接确认弹层 ALERT_DIALOG 角色须 1 处`);
    need('C', !tp.includes('.accessibilityRole(AccessibilityRoleType.DIALOG)'),
      `${FILES.terminalPane}：链接确认弹层不得降级为普通 DIALOG`);
    has('terminalPane', '.focusable(true).onKeyEvent((event: KeyEvent): boolean => this.terminalLinkEscape(event, request))',
      'C', '链接确认弹层根节点 Escape 接线回退');
    // 隐藏终端输入面仍保持文本焦点。
    has('terminalPane', 'TextInput({ text: this.input, controller: this.inputController })', 'C', '终端输入 TextInput 焦点锚点回退');
    has('terminalPane', '.key(INPUT_ID)', 'C', '终端输入 TextInput 键回退');
    has('terminalPane', '.id(this.inputFocusId)', 'C', '终端输入 TextInput 焦点 id 回退');
  }

  // C2. TerminalChrome：壳选择器 / 引导新建 56 高链 / 重试 / 关闭确认三钮。
  {
    const tc = src.terminalChrome || '';
    ringIn('terminalChrome', slice(tc, 'Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {\n      Image($r(\'app.media.dsh_queue_chevron_down_outline\'))', ['.bindMenu(this.open, this.ShellMenu, this.menuOptions())']), '终端壳选择器按钮');
    has('terminalChrome', 'private ShellMenu()', 'C', '终端壳菜单 Builder 回退');
    has('terminalChrome', '.key(this.createKey).width(\'100%\').height(this.guideHeight).padding(0).borderRadius(Radius.XL)\n          .focusBox(desktopFocusBox()).focusOnTouch(false)', 'C', '引导新建卡 56 高链回退');
    ringIn('terminalChrome', slice(tc, '.key(this.createKey).width(\'100%\').height(this.guideHeight)', ['.onClick(this.onCreate)']), '引导新建卡按钮');
    ringIn('terminalChrome', slice(tc, ".key('desktopTerminalGuideRetry')", ['.onClick(this.onRetry)']), '引导重试按钮');
    ringIn('terminalChrome', slice(tc, ".key('desktopTerminalCloseDismiss')", ['.onClick(this.onCancel)']), '关闭确认关闭钮');
    ringIn('terminalChrome', slice(tc, ".key('desktopTerminalCloseCancel')", ['.onClick(this.onCancel)']), '关闭确认取消钮');
    ringIn('terminalChrome', slice(tc, ".key('desktopTerminalCloseConfirm')", ['.onClick(this.onConfirm)']), '关闭确认确认钮');
    has('terminalChrome', ".fontSize(Fs.SECONDARY).fontColor($r('sys.color.font_primary')).focusBox(desktopFocusBox()).focusOnTouch(false).defaultFocus(true)",
      'C', '关闭确认取消钮默认焦点回退');
    need('C', count(tc, /\.accessibilityRole\(AccessibilityRoleType\.ALERT_DIALOG\)/g) === 1,
      `${FILES.terminalChrome}：关闭确认弹层 ALERT_DIALOG 角色须 1 处`);
    has('terminalChrome', '.onKeyEvent((event: KeyEvent): boolean => this.dismissFromKeyboard(event))', 'C', '关闭确认 Escape 接线回退');
  }

  // C3. PdfPreview：翻页/缩放/重试/解锁/打开系统；密码框保持输入焦点。
  {
    const pdf = src.pdf || '';
    ringIn('pdf', slice(pdf, ".key('desktopPdfPreviousPage')", ['.onClick((): void => this.jump(this.page - 1))']), 'PDF 上一页钮');
    ringIn('pdf', slice(pdf, ".key('desktopPdfNextPage')", ['.onClick((): void => this.jump(this.page + 1))']), 'PDF 下一页钮');
    ringIn('pdf', slice(pdf, "Button($r('app.string.desktop_pdf_unlock')", ['.onClick((): void => { this.load(this.password); })']), 'PDF 解锁钮');
    ringIn('pdf', slice(pdf, ".key('desktopPdfRetry')", ['.onClick((): void => { this.load(\'\'); })']), 'PDF 重试钮');
    const openSystem = count(pdf, /\.key\('desktopPdfOpenSystem'\)\.focusOnTouch\(false\)\.focusBox\(desktopFocusBox\(\)\)/g);
    need('C', openSystem === 2, `${FILES.pdf}：PDF 打开系统钮（不可用态 + 失败/密码态）须 2 处接环，实际 ${openSystem}`);
    has('pdf', '.enabled(this.page > 1)', 'C', 'PDF 上一页禁用逻辑回退');
    has('pdf', '.enabled(this.page < this.pages)', 'C', 'PDF 下一页禁用逻辑回退');
    has('pdf', '.enabled(this.password.length > 0)', 'C', 'PDF 解锁禁用逻辑回退');
    const password = slice(pdf, ".key('desktopPdfPassword')", ['.onSubmit(']);
    need('C', password !== '' && !password.includes('desktopFocusBox()') && password.includes('.type(InputType.Password)'),
      `${FILES.pdf}：PDF 密码 TextInput 应保持输入焦点，不得接按钮焦点环`);
  }

  // C4. WorkbookPreview：底栏按钮 / 页签 / 缩放菜单。
  {
    const wb = src.workbook || '';
    ringIn('workbook', slice(wb, 'private FooterButton(', ['private Footer()']), '工作簿底栏按钮构造器');
    ringIn('workbook', slice(wb, "Button(sheet.name, { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })", ['.onClick((): void => { this.switchSheet(index); })']), '工作簿页签');
    ringIn('workbook', slice(wb, "Button(String(this.zoom) + '%'", ['bindMenu(this.zoomOptions()']), '工作簿缩放菜单钮');
    has('workbook', '.accessibilitySelected(index === this.active)', 'C', '工作簿页签选中态无障碍回退');
    has('workbook', 'private zoomOptions(): MenuElement[]', 'C', '工作簿缩放菜单项回退');
  }

  // C5. DelimitedPreview：数据单元格（环内缩在 clip 内）与公式警告钮；地址栏 TextInput 保持隐形锚点。
  {
    const dp = src.delimited || '';
    const dataCell = slice(dp, 'private DataCell(row: number, part: DesktopGridPart, style?: DesktopWorkbookCell)', ['private CellSelectionOverlay(']);
    ringIn('delimited', dataCell, '表格数据单元格');
    need('C', dataCell.indexOf('.clip(true)') >= 0 && dataCell.indexOf('.clip(true)') < dataCell.indexOf('.focusBox(desktopFocusBox())'),
      `${FILES.delimited}：数据单元格焦点环应在 clip 内缩绘制（focusBox 位于 clip 之后）`);
    ringIn('delimited', slice(dp, "Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {\n            Image($r('app.media.dsh_quota_warning_outline'))", ['bindPopup(this.formulaNoticeVisible']), '公式警告钮');
    const address = slice(dp, 'TextInput({ text: this.rangeAddress() })', ['.onKeyPreIme((event: KeyEvent): boolean => this.gridKey(event))']);
    need('C', address.includes('.focusable(true)') && address.includes('.enableKeyboardOnFocus(false)') &&
      address.includes(ADDRESS_ZERO_RING), `${FILES.delimited}：地址栏 TextInput 键盘锚点/隐形焦点环回退`);
    has('delimited', 'private SheetHeader(', 'C', '行列表头指针选择回退');
  }

  // C6. DocumentZoomControls：缩小/菜单/放大三钮；焦点激活态与菜单语义保留。
  {
    const zm = src.zoom || '';
    ringIn('zoom', slice(zm, 'private Tool(direction: number', ['build() {']), '缩放步进按钮');
    ringIn('zoom', slice(zm, ".key(this.keyPrefix + 'Menu')", ['bindMenu(this.ZoomMenu, this.options())']), '缩放百分比菜单钮');
    need('C', count(zm, /\.focusBox\(desktopFocusBox\(\)\)/g) === 2,
      `${FILES.zoom}：缩放控件应有 2 处共享焦点环（步进 + 百分比菜单）`);
    has('zoom', ".accessibilityText($r('app.string.desktop_document_zoom_menu'))", 'C', '缩放菜单钮无障碍名回退');
    has('zoom', '.accessibilityDescription(zoomPercent(this.zoomScale))', 'C', '缩放菜单钮当前值描述回退');
    has('zoom', 'this.focusChanged(true)', 'C', '缩放控件键盘焦点激活态回退');
  }

  // C7. ShortcutDialog：10 个按钮接环 + 搜索框可访问名 + 单次 polite 播报 + DIALOG/Escape 不回退。
  {
    const sc = src.shortcut || '';
    for (const [needle, label] of [
      [".key('desktopShortcutRestore')", '恢复默认行内钮'],
      [".key('desktopShortcutRemove')", '移除行内钮'],
      [".key('desktopShortcutRecorder')", '录制器'],
      ['.key(`desktopShortcutEdit-${row.id}`)', '编辑行内钮'],
      [".key('desktopShortcutReviewLatest')", '已核对最新配置钮'],
      [".key('desktopShortcutRetrySave')", '重试保存钮'],
      [".key('desktopShortcutClose')", '关闭速查钮'],
      [".key('desktopShortcutClearSearch')", '清空搜索钮'],
      [".key('desktopShortcutResetAll')", '恢复全部默认钮'],
      [".key('desktopSettingsEditShortcuts')", '设置行编辑快捷键钮']
    ]) {
      const seg = slice(sc, needle, ['.onClick', '.bindMenu', '.onAppear', '.onKeyPreIme', '.hoverEffect']);
      ringIn('shortcut', seg, label, needle === ".key('desktopShortcutRecorder')" ? SHORTCUT_RECORDER_RING : '.focusBox(desktopFocusBox())');
    }
    // R513：录制器组件专属焦点环 1vp solid 品牌色 + offset 2（外扩），缓存复用且仅用于录制器。
    const recorderFocus = slice(sc, 'function shortcutRecorderFocusBox(): FocusBoxStyle {', ['\n}\n']);
    need('C', recorderFocus.includes('LengthMetrics.vp(1)') &&
      recorderFocus.includes("ColorMetrics.resourceColor($r('app.color.desktop_state_business_primary'))") &&
      recorderFocus.includes('margin: LengthMetrics.vp(2)') &&
      recorderFocus.includes('if (cachedShortcutRecorderFocusBox !== undefined) { return cachedShortcutRecorderFocusBox; }') &&
      recorderFocus.includes('return cachedShortcutRecorderFocusBox;'),
      `${FILES.shortcut}：录制器焦点环须缓存 1vp 品牌色 solid + offset 2 的组件专属 focusBox（r513 实测）`);
    need('C', count(sc, /\.focusBox\(shortcutRecorderFocusBox\(\)\)/g) === 1,
      `${FILES.shortcut}：组件专属录制器焦点环只能接在录制器 1 处`);
    need('C', (sc.match(SHORTCUT_DIALOG_AUTOFOCUS) || []).length === 1,
      `${FILES.shortcut}：DIALOG 容器代码回焦须用零宽焦点环（WebUI .dialog:focus outline none）`);
    need('C', (sc.match(SHORTCUT_TITLE_AUTOFOCUS) || []).length === 1,
      `${FILES.shortcut}：标题回焦锚点须 id=desktopShortcutFocusAnchor、focusable(true)、tabIndex(-1)、零宽焦点环与 focusOnTouch(false)`);
    need('C', count(sc, /\.focusBox\(\{ strokeWidth: LengthMetrics\.vp\(0\) \}\)/g) === 2,
      `${FILES.shortcut}：零宽焦点环只允许根 DIALOG 与标题回焦锚点 2 处`);
    // 搜索框：可访问名复用既有 search 文案，保持默认焦点与键盘判据，不加按钮环。
    const search = slice(sc, ".key('desktopShortcutSearch')", ['.onKeyPreIme((event: KeyEvent): boolean => this.referenceKey(event))']);
    need('C', search.includes('.defaultFocus(true)') &&
      search.includes('.accessibilityText(this.text(\'search\'))') &&
      !search.includes('desktopFocusBox()'),
      `${FILES.shortcut}：搜索框缺少 search 可访问名/默认焦点，或误加按钮焦点环`);
    // 动态播报：空结果与保存/错误反馈单次 polite；签名去重、清空重置。
    has('shortcut', "import { accessibility } from '@kit.AccessibilityKit';", 'D', '未引入 AccessibilityKit 动态播报');
    has('shortcut', "'announceForAccessibilityNotInterrupt'", 'D', '动态播报未用 polite 事件');
    has('shortcut', 'event.textAnnouncedForAccessibility = message;', 'D', '动态播报缺少 textAnnouncedForAccessibility');
    has('shortcut', 'signature === this.announcedFeedback', 'D', '反馈播报缺少签名去重');
    has('shortcut', "this.announce(this.text('empty'));", 'D', '空结果未播报既有 empty 文案');
    has('shortcut', 'this.syncEmptyAnnouncement();', 'D', '空结果播报未接到搜索结果路径');
    need('D', count(sc, /this\.syncEmptyAnnouncement\(\);/g) >= 2,
      `${FILES.shortcut}：空结果播报须在 applyMatches 与加载失败路径都同步`);
    has('shortcut', 'this.announcedFeedback = \'\';', 'D', '清空反馈未重置播报签名（同文案无法再次播报）');
    has('shortcut', 'this.announcedEmpty = false;', 'D', '搜索内容变化未重置空结果播报状态');
    need('D', !sc.includes('desktop_shortcut_') && !sc.includes('app.string.desktopShortcut'),
      `${FILES.shortcut}：不得新增 string key（复用既有 desktopShortcutText 文案）`);
    // R6-17 弹层语义不回退。
    need('C', count(sc, /\.accessibilityRole\(AccessibilityRoleType\.DIALOG\)/g) === 1,
      `${FILES.shortcut}：速查弹层 DIALOG 角色须 1 处`);
    has('shortcut', '.focusable(true).onKeyEvent((event: KeyEvent): boolean => this.referenceKey(event))', 'C', '速查弹层根节点 Escape 接线回退');
    has('shortcut', 'desktopDialogEscapeClose(event', 'C', '速查 Escape 共享判据回退');
    has('shortcut', '.onClick((): void => { if (this.editing !== row.id && !this.busy && this.readable) { this.startRecording(row.id); } })',
      'C', '可编辑行指针快捷入口回退');
    has('shortcut', ".accessibilityText(desktopShortcutText(this.locale, 'view'))",
      'C', '设置行按钮无障碍文本回退');
  }

  // C8. UserMessageActions：插件扩展钮 + 复制钮接环，hover/focus 显隐逻辑保留。
  {
    const ua = src.userActions || '';
    ringIn('userActions', slice(ua, ".key('desktopUserPluginExtension-' + this.messageId)", ['.bindMenu(this.extensionMenuRows())']), '用户消息插件扩展钮');
    ringIn('userActions', slice(ua, ".key('desktopUserCopy-' + this.messageId)", ['.bindPopup(this.tooltipVisible']), '用户消息复制钮');
    has('userActions', '.enabled(this.text.length > 0).focusOnTouch(false).focusBox(desktopFocusBox()).accessibilityText(this.actionLabel())',
      'C', '复制钮禁用/焦点环/无障碍文本链回退');
    has('userActions', 'this.actionFocused ||', 'C', '消息动作键盘聚焦显隐回退（复制钮）');
    has('userActions', 'this.extensionFocused ||', 'C', '消息动作键盘聚焦显隐回退（插件扩展钮）');
    has('userActions', '.accessibilityText($r(\'app.string.desktop_native_plugin_user_before_title\'))', 'C', '插件扩展钮无障碍名回退');
  }

  // C9. ChatScrollControls：加载更早页与回到底部按钮接环；禁用/材质逻辑保留。
  {
    const cs = src.chatScroll || '';
    ringIn('chatScroll', slice(cs, '.height(26).padding({ left: 12, right: 12 }).borderRadius(Radius.S)', ['.onClick((): void => {']), '加载更早页按钮');
    has('chatScroll', '.enabled(desktopChatCanLoadHistory(this.status))', 'C', '加载更早页禁用逻辑回退');
    has('chatScroll', '.accessibilityText(historyLabel(this.status))', 'C', '加载更早页无障碍文本回退');
    ringIn('chatScroll', slice(cs, '.shadow(this.returnMaterial === undefined', ['.onClick(this.onReturn)']), '回到底部按钮');
    has('chatScroll', '.accessibilityText($r(\'app.string.desktop_chat_return_to_tail\'))', 'C', '回到底部按钮无障碍名回退');
    has('chatScroll', '.systemMaterial(this.returnMaterial)', 'C', '回到底部按钮沉浸材质回退');
  }

  return problems;
}

function load() {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) {
    const abs = join(ROOT, rel);
    if (!existsSync(abs)) {
      console.error(`✗ 缺少受检文件 ${rel}`);
      process.exit(2);
    }
    out[key] = readFileSync(abs, 'utf8');
  }
  return out;
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const original = load();
  const problems = judge(original);
  if (problems.length > 0) {
    for (const p of problems) console.error(p);
    process.exit(1);
  }
  console.log('PASS 第 7 轮键盘焦点环第五批：终端 / 预览 / 快捷参考 / 消息动作 / 滚动控制');

  if (process.argv.includes('--self-test')) {
    const mutations = [
      ['终端新建钮丢 focusBox', 'terminalPane',
        ".enabled(this.state?.canCreate === true).focusOnTouch(false).focusBox(desktopFocusBox())",
        ".enabled(this.state?.canCreate === true).focusOnTouch(false)", /\[B\]|ReplaceTerminalButton/],
      ['终端链接确认取消钮丢默认焦点', 'terminalPane',
        ".key('desktopTerminalLinkCancel').height(36).borderRadius(Radius.M).defaultFocus(true)",
        ".key('desktopTerminalLinkCancel').height(36).borderRadius(Radius.M)", /默认焦点/],
      ['终端链接确认降级为 DIALOG', 'terminalPane',
        '.accessibilityRole(AccessibilityRoleType.ALERT_DIALOG)',
        '.accessibilityRole(AccessibilityRoleType.DIALOG)', /ALERT_DIALOG|DIALOG/],
      ['终端引导新建卡丢 focusBox', 'terminalChrome',
        ".key(this.createKey).width('100%').height(this.guideHeight).padding(0).borderRadius(Radius.XL)\n          .focusBox(desktopFocusBox()).focusOnTouch(false)",
        ".key(this.createKey).width('100%').height(this.guideHeight).padding(0).borderRadius(Radius.XL)\n          .focusOnTouch(false)", /引导新建卡|\[B\]/],
      ['终端壳选择器丢 focusOnTouch', 'terminalChrome',
        ".borderRadius(DESKTOP_RADIUS_XS)\n      .focusBox(desktopFocusBox()).focusOnTouch(false).enabled(this.pickerEnabled",
        ".borderRadius(DESKTOP_RADIUS_XS)\n      .focusBox(desktopFocusBox()).enabled(this.pickerEnabled", /\[B\]|终端壳选择器/],
      ['PDF 解锁钮丢 focusBox', 'pdf',
        ".enabled(this.password.length > 0).focusOnTouch(false).focusBox(desktopFocusBox())",
        ".enabled(this.password.length > 0).focusOnTouch(false)", /\[B\]|PDF 解锁钮/],
      ['PDF 密码框误接按钮环', 'pdf',
        ".key('desktopPdfPassword')", ".key('desktopPdfPassword').focusBox(desktopFocusBox())", /密码 TextInput|\[B\]/],
      ['工作簿底栏按钮丢 focusBox', 'workbook',
        ".borderRadius(DESKTOP_RADIUS_XS).focusBox(desktopFocusBox()).focusOnTouch(false)",
        ".borderRadius(DESKTOP_RADIUS_XS).focusOnTouch(false)", /\[B\]|工作簿底栏/],
      ['表格数据单元格丢 focusBox', 'delimited',
        ".clip(true).borderRadius(0).focusBox(desktopFocusBox()).focusOnTouch(false)",
        ".clip(true).borderRadius(0).focusOnTouch(false)", /\[B\]|数据单元格/],
      ['表格地址栏误换按钮环', 'delimited',
        '.focusBox({ strokeWidth: LengthMetrics.vp(0) })',
        '.focusBox(desktopFocusBox())', /地址栏|\[B\]/],
      ['缩放菜单钮丢 focusBox', 'zoom',
        ".borderRadius(Radius.S).focusOnTouch(false).focusBox(desktopFocusBox())\n        .accessibilityText($r('app.string.desktop_document_zoom_menu'))",
        ".borderRadius(Radius.S).focusOnTouch(false)\n        .accessibilityText($r('app.string.desktop_document_zoom_menu'))", /缩放百分比菜单钮|\[B\]/],
      ['快捷录制器回退共享内缩环', 'shortcut',
        ".focusBox(shortcutRecorderFocusBox()).focusOnTouch(false)",
        ".focusBox(desktopFocusBox()).focusOnTouch(false)", /录制器焦点环|组件专属/],
      ['快捷录制器焦点环宽度回 2vp', 'shortcut',
        'strokeWidth: LengthMetrics.vp(1),', 'strokeWidth: LengthMetrics.vp(2),', /录制器焦点环/],
      ['快捷录制器焦点环回内缩 offset', 'shortcut',
        'margin: LengthMetrics.vp(2)', 'margin: LengthMetrics.vp(-2)', /录制器焦点环/],
      ['快捷录制器焦点环回非品牌色', 'shortcut',
        "ColorMetrics.resourceColor($r('app.color.desktop_state_business_primary'))",
        "ColorMetrics.resourceColor($r('app.color.desktop_state_error_primary'))", /录制器焦点环/],
      ['快捷录制器焦点环不缓存', 'shortcut',
        'if (cachedShortcutRecorderFocusBox !== undefined) { return cachedShortcutRecorderFocusBox; }',
        '', /录制器焦点环|组件专属/],
      ['快捷弹层其他按钮复制本地 focusBox', 'shortcut',
        ".accessibilityText(this.text('close')).focusBox(desktopFocusBox()).focusOnTouch(false)",
        ".accessibilityText(this.text('close')).focusBox(localFocus()).focusOnTouch(false)",
        /\[B\]|本地复制|关闭速查钮/],
      ['快捷搜索框丢可访问名', 'shortcut',
        ".accessibilityText(this.text('search'))",
        "", /search 可访问名/],
      ['快捷反馈丢播报事件', 'shortcut',
        "'announceForAccessibilityNotInterrupt'", "'announceForAccessibility'", /polite/],
      ['快捷反馈丢去重', 'shortcut',
        "signature === this.announcedFeedback", "false", /签名去重/],
      ['快捷空结果不播报', 'shortcut',
        "this.announce(this.text('empty'));", "", /空结果未播报|syncEmptyAnnouncement/],
      ['快捷弹层容器自动焦点环回系统环', 'shortcut',
        '.focusable(true).onKeyEvent((event: KeyEvent): boolean => this.referenceKey(event))\n      .focusBox({ strokeWidth: LengthMetrics.vp(0) }).focusOnTouch(false)',
        '.focusable(true).onKeyEvent((event: KeyEvent): boolean => this.referenceKey(event))\n      .focusBox(desktopFocusBox()).focusOnTouch(false)', /容器代码回焦/],
      ['快捷标题回焦锚点进 Tab 顺序', 'shortcut',
        '.focusable(true).tabIndex(-1)', '.focusable(true).tabIndex(0)', /标题回焦锚点/],
      ['快捷标题回焦锚点不可聚焦', 'shortcut',
        '.focusable(true).tabIndex(-1)', '.focusable(false).tabIndex(-1)', /标题回焦锚点/],
      ['快捷标题回焦锚点换系统环', 'shortcut',
        '.focusable(true).tabIndex(-1).focusBox({ strokeWidth: LengthMetrics.vp(0) }).focusOnTouch(false)',
        '.focusable(true).tabIndex(-1).focusBox(desktopFocusBox()).focusOnTouch(false)', /标题回焦锚点|零宽焦点环/],
      ['快捷标题回焦锚点丢稳定 id', 'shortcut',
        "Text(this.text('title')).id('desktopShortcutFocusAnchor')", "Text(this.text('title'))", /标题回焦锚点/],
      ['快捷弹层降级为 ALERT_DIALOG', 'shortcut',
        '.accessibilityRole(AccessibilityRoleType.DIALOG)',
        '.accessibilityRole(AccessibilityRoleType.ALERT_DIALOG)', /DIALOG 角色/],
      ['快捷按钮丢 focusBox', 'shortcut',
        ".accessibilityText(this.text('close')).focusBox(desktopFocusBox()).focusOnTouch(false)",
        ".accessibilityText(this.text('close')).focusOnTouch(false)", /\[B\]|关闭速查钮/],
      ['用户复制钮丢 focusBox', 'userActions',
        ".enabled(this.text.length > 0).focusOnTouch(false).focusBox(desktopFocusBox()).accessibilityText(this.actionLabel())",
        ".enabled(this.text.length > 0).focusOnTouch(false).accessibilityText(this.actionLabel())", /\[B\]|复制钮/],
      ['回到底部按钮丢 focusBox', 'chatScroll',
        ".focusOnTouch(false).focusBox(desktopFocusBox())\n    .key('desktopChatReturnToTail')",
        ".focusOnTouch(false)\n    .key('desktopChatReturnToTail')", /\[B\]|回到底部按钮/],
      ['加载更早页丢禁用判据', 'chatScroll',
        '.enabled(desktopChatCanLoadHistory(this.status))', '.enabled(true)', /禁用逻辑/]
    ];
    for (const [label, key, from, to, expect] of mutations) {
      const changed = (original[key] || '').replace(from, to);
      if (changed === original[key]) {
        console.error(`✗ 自检锚点未命中：${label}`);
        process.exit(3);
      }
      const found = judge({ ...original, [key]: changed });
      if (!found.some((p) => expect.test(p))) {
        console.error(`✗ 自检变异体未判红：${label}`);
        process.exit(3);
      }
    }
    console.log('PASS', mutations.length, 'focus-ring-5 mutations rejected');
  }
}