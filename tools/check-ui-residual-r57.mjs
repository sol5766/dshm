#!/usr/bin/env node
/**
 * R57-3 门禁（R54-3 §2 R2-07 残余 / R2-15 旧令牌）：UI 残余对齐 WebUI。
 *
 * 受检文件（6 个 ets + 2 个用量文案资源）：
 *   goalBar    entry/src/main/ets/view/GoalBar.ets
 *   aboutPanel entry/src/main/ets/view/AboutPanel.ets
 *   piAiSheet  entry/src/main/ets/view/PiAiProviderSheet.ets
 *   noticeCard entry/src/main/ets/desktop/DesktopAccountNoticeCard.ets
 *   chatUsage  entry/src/main/ets/desktop/DesktopChatUsage.ets
 *   structEd   entry/src/main/ets/view/PluginStructEditor.ets
 *
 * 标签：
 *   [R2-07] ScalarControl 输入框：h34 / Radius.M / 0.5 desktop_hairline_l4 描边 /
 *           desktop_surface_layer3 底（fields.module.css .input border-l4 / bg-layer-3）；
 *           保留 padding 10、canEdit、a11y、onChange、AcceptEditButton 与 bool/enum/文本分支。
 *   [R2-15] GoalBar：桌面菜单材质（GoalBar.module.css .bar/::before：specific-menu +
 *           backdrop-filter 40px + elevation-panel + elevation-stroke 重绑 border-l1）；
 *           DesktopChatUsage 标题分隔线：stat-dialog.module.css:56-59 border-l2；
 *           DesktopAccountNoticeCard 前景材质不可用回退：AccountNotifications.module.css:8
 *           --dsw-specific-input-major → desktop_surface_layer2（明 #FFF / 暗 #2C2C2E）；
 *           PiAiProviderSheet ExistingFields 高级区上分隔线：ModelsSection.module.css:537-543
 *           `.fold` border-top border-l2。
 *   [WHITELIST] 未改白名单（证据弱/无 WebUI 对应，待核实）：
 *           AboutPanel.ets:124 embedded 分支 workspace_border（该分支是死分支：唯一
 *           dividerTone() 调用在非 embedded 的浮动面板头部）；DesktopAccountNoticeCard
 *           第 57/62 行堆叠装饰条 workspace_selection/workspace_panel（原生深度近似，
 *           WebUI 卡堆靠 scale/translate + elevation 阴影区分）；PluginStructEditor 其余
 *           composer_selector_fill 12 处（按钮/行外壳，R56-1 已锁）。
 *   [REGRESS] R55-2 ChatUsage turn 变体、R51/R54 已对齐的 a11y/焦点/编辑行为不回退。
 *
 * 用法：
 *   node tools/check-ui-residual-r57.mjs
 *   node tools/check-ui-residual-r57.mjs --self-test
 *
 * 退出码：0 通过；1 基线判定失败；2 前置缺失；3 自检臂失败。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  goalBar: 'entry/src/main/ets/view/GoalBar.ets',
  aboutPanel: 'entry/src/main/ets/view/AboutPanel.ets',
  piAiSheet: 'entry/src/main/ets/view/PiAiProviderSheet.ets',
  noticeCard: 'entry/src/main/ets/desktop/DesktopAccountNoticeCard.ets',
  chatUsage: 'entry/src/main/ets/desktop/DesktopChatUsage.ets',
  structEd: 'entry/src/main/ets/view/PluginStructEditor.ets',
  usageStringsZh: 'entry/src/main/resources/base/element/string.json',
  usageStringsEn: 'entry/src/main/resources/en_US/element/string.json',
};

function load() {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) {
    const abs = join(ROOT, rel);
    if (!existsSync(abs)) throw new Error(`缺少受检文件：${rel}`);
    out[key] = readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
  }
  return out;
}

function count(text, needle) {
  if (!needle) return 0;
  let n = 0;
  let at = text.indexOf(needle);
  while (at >= 0) {
    n += 1;
    at = text.indexOf(needle, at + needle.length);
  }
  return n;
}

function sliceBetween(text, start, ends) {
  const at = text.indexOf(start);
  if (at < 0) return '';
  let to = text.length;
  for (const end of ends) {
    const next = text.indexOf(end, at + start.length);
    if (next >= 0 && next < to) to = next;
  }
  return text.slice(at, to);
}

function replaceInside(text, start, end, needle, replacement, label) {
  const at = text.indexOf(start);
  if (at < 0) throw new Error(`self-test 区间未命中（${label}）：${start.slice(0, 80)}`);
  const to = text.indexOf(end, at + start.length);
  if (to < 0) throw new Error(`self-test 区间终点未命中（${label}）：${end.slice(0, 80)}`);
  const block = text.slice(at, to);
  const first = block.indexOf(needle);
  if (first < 0) throw new Error(`self-test 锚点未命中（${label}）：${needle.slice(0, 90)}`);
  if (block.indexOf(needle, first + needle.length) >= 0) {
    throw new Error(`self-test 锚点不唯一（${label}）：${needle.slice(0, 90)}`);
  }
  const nextBlock = block.slice(0, first) + replacement + block.slice(first + needle.length);
  return text.slice(0, at) + nextBlock + text.slice(to);
}

// PluginStructEditor 锚点
const ED_SCALAR_START = '  private ScalarControl(row: PluginStructRow) {';
const ED_SCALAR_END = '\n  @Builder';
const ED_INPUT_START = "TextInput({ text: this.editingText, placeholder: row.scalarKind === 'number' ? '0' : '' })";
const ED_INPUT_END = 'this.AcceptEditButton(row)';

// GoalBar 锚点（整文件即目标组件）
const GOAL_STYLE_START = "    Row({ space: 10 }) {";
const GOAL_STYLE_END = '\n  }\n}';

// DesktopChatUsage 锚点
const USAGE_TITLE = "}.width('100%').alignItems(VerticalAlign.Top).margin({ bottom: 8 })";
const USAGE_DETAIL = 'Column({ space: 6 }) {';
const USAGE_PANEL_START = '  private Panel() {';
const USAGE_PANEL_END = '    }.key(this.popupKey)';
const USAGE_TOKEN_ROWS_END = '/** Trigger-anchored';

// DesktopAccountNoticeCard 锚点
const NOTICE_STACK_START = 'if (this.behind >= 2) {';
const NOTICE_STACK_END = 'Column({ space: 8 }) {';
const NOTICE_CARD_START = "Column({ space: 8 }) {\n        // WebUI AccountNotifications.module.css:13-14";
const NOTICE_CARD_END = '.onVisibleAreaChange([0]';

// PiAiProviderSheet 锚点
const PIAI_START = '  private ExistingFields() {';
const PIAI_END = '  private ExistingFooter() {';

// AboutPanel 锚点
const ABOUT_BUILD_START = '\n  build() {\n    if (this.embedded) {';

const DIVIDER_L2 = "Divider().strokeWidth(0.5).color($r('app.color.desktop_hairline_l2'))";

function stringValue(raw, name) {
  try {
    const list = JSON.parse(raw).string;
    const hit = Array.isArray(list) ? list.find((item) => item && item.name === name) : undefined;
    return typeof hit?.value === 'string' ? hit.value : '';
  } catch {
    return '';
  }
}

export function judge(data) {
  const structEd = String(data?.structEd ?? '');
  const goalBar = String(data?.goalBar ?? '');
  const chatUsage = String(data?.chatUsage ?? '');
  const noticeCard = String(data?.noticeCard ?? '');
  const piAiSheet = String(data?.piAiSheet ?? '');
  const aboutPanel = String(data?.aboutPanel ?? '');
  const usageStringsZh = String(data?.usageStringsZh ?? '');
  const usageStringsEn = String(data?.usageStringsEn ?? '');
  const fails = [];
  const need = (area, ok, msg) => { if (!ok) fails.push(`[${area}] ${msg}`); };

  // ── R2-07：PluginStructEditor ScalarControl 输入框 ──────────────────────────────────────────
  const scalar = sliceBetween(structEd, ED_SCALAR_START, [ED_SCALAR_END]);
  need('R2-07', scalar.length > 0, '找不到 ScalarControl 方法');
  const input = sliceBetween(scalar, ED_INPUT_START, [ED_INPUT_END]);
  need('R2-07', input.length > 0, '找不到 ScalarControl 的 string/number TextInput 分支');
  need('R2-07', input.includes('.height(34)'), 'ScalarControl 输入框高度应为 34');
  need('R2-07', input.includes('.fontSize(Fs.COMPACT)'), 'ScalarControl 输入框字号应为 13（Fs.COMPACT）');
  need('R2-07', input.includes('.borderRadius(Radius.M)'), 'ScalarControl 输入框圆角应为 Radius.M（12）');
  need('R2-07', input.includes(".backgroundColor($r('app.color.desktop_surface_layer3'))"),
    'ScalarControl 输入框底应为 desktop_surface_layer3（fields.module.css .input bg-layer-3）');
  need('R2-07', input.includes(".border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })"),
    'ScalarControl 输入框描边应为 0.5 desktop_hairline_l4（fields.module.css .input border-l4）');
  need('R2-07', !input.includes('composer_selector_fill') && !input.includes('workspace_border'),
    'ScalarControl 输入框不得残留 composer_selector_fill / workspace_border');
  need('REGRESS', input.includes('.padding({ left: 10, right: 10 })'), 'ScalarControl 输入框 padding 10 被改');
  need('REGRESS', input.includes('.layoutWeight(1)') && input.includes('.enabled(this.canEdit())'),
    'ScalarControl 输入框 layoutWeight/canEdit 被改');
  need('REGRESS', input.includes('.accessibilityText(row.label)')
    && input.includes('.key(`desktopPluginStructInput-${row.pathKey}`)'),
  'ScalarControl 输入框 a11y/key 回退');
  need('REGRESS', input.includes('.onChange((value: string) => {\n            this.editingText = value;\n          })'),
    'ScalarControl 输入框 onChange 写编辑态被删');
  need('REGRESS', scalar.includes('this.AcceptEditButton(row)'), 'ScalarControl 输入框保存钮被删');
  need('REGRESS', scalar.includes('.systemMaterial(controlMaterial())')
    && scalar.includes('.accessibilityDescription(row.boolValue ? \'true\' : \'false\')'),
  'ScalarControl boolean 分支材质/a11y 回退');
  need('REGRESS', scalar.includes('pluginStructSetValue(this.item, this.draftJson, row.path, isOn)'),
    'ScalarControl boolean 结构化写回被删');
  need('REGRESS', structEd.includes('private applyResult(res: PluginStructEditResult): void {')
    && structEd.includes('private beginEdit(row: PluginStructRow): void {')
    && structEd.includes('private commitEdit(row: PluginStructRow): void {'),
  'PluginStructEditor 编辑/写回链路被删');
  need('REGRESS', structEd.includes('个未在 schema 中声明的键将原样保留')
    && structEd.includes('SettingsWriteOutcome.CONFLICT'),
  'PluginStructEditor 未知键保留 / 冲突处理锚点丢失');
  need('R2-07', count(structEd, 'workspace_border') === 0, 'PluginStructEditor 仍残留 workspace_border');
  need('WHITELIST', count(structEd, 'composer_selector_fill') === 12,
    'PluginStructEditor composer_selector_fill 白名单应为 12 处（仅按钮/行外壳，ScalarControl 输入框应为 0）');

  // ── R2-15：GoalBar 菜单材质 + l1 描边 + elevation-panel ─────────────────────────────────────
  need('R2-15', goalBar.includes("import {\n  DESKTOP_ELEVATION_PANEL_OFFSET_Y, DESKTOP_ELEVATION_PANEL_RADIUS, DESKTOP_HAIRLINE_BORDER, DESKTOP_MENU_BLUR\n} from '../desktop/DesktopSurfaceTokens';"),
    'GoalBar 未引入 DesktopSurfaceTokens 阴影/描边/模糊常量');
  const goalStyle = sliceBetween(goalBar, GOAL_STYLE_START, [GOAL_STYLE_END]);
  need('R2-15', goalStyle.length > 0, '找不到 GoalBar Row 样式块');
  need('R2-15', goalStyle.includes(".backgroundColor($r('app.color.desktop_surface_menu_fill'))"),
    'GoalBar 底应为 desktop_surface_menu_fill（GoalBar.module.css .bar::before specific-menu）');
  need('R2-15', goalStyle.includes('.backdropBlur(DESKTOP_MENU_BLUR)'),
    'GoalBar 缺 backdropBlur(DESKTOP_MENU_BLUR)（--dsw-menu-backdrop-filter）');
  need('R2-15', goalStyle.includes(".border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l1') })"),
    'GoalBar 描边应为 0.5 desktop_hairline_l1（.bar 重绑 --dsw-elevation-stroke-color: border-l1）');
  need('R2-15', goalStyle.includes('.shadow({ radius: DESKTOP_ELEVATION_PANEL_RADIUS, offsetX: 0, offsetY: DESKTOP_ELEVATION_PANEL_OFFSET_Y,')
    && goalStyle.includes("color: $r('app.color.desktop_surface_shadow_panel') })"),
  'GoalBar 缺 elevation-panel 阴影（GoalBar.module.css .bar box-shadow）');
  need('R2-15', !goalBar.includes('workspace_panel') && !goalBar.includes('workspace_border')
    && !goalBar.includes('composer_selector_fill'),
  'GoalBar 仍残留旧底/旧描边令牌');
  need('REGRESS', goalStyle.includes('.height(36)')
    && goalStyle.includes('.padding({ left: 12, right: 5, top: 4, bottom: 4 })')
    && goalStyle.includes('.borderRadius(Radius.M)') && goalStyle.includes('Row({ space: 10 })'),
  'GoalBar 尺寸/内距/圆角/gap 回退');
  need('REGRESS', goalBar.includes('.fontSize(Fs.COMPACT).lineHeight(24).fontWeight(FontWeight.Medium)')
    && goalBar.includes('.fontSize(Fs.COMPACT).lineHeight(20)')
    && goalBar.includes('.textOverflow({ overflow: TextOverflow.Ellipsis })'),
  'GoalBar 标题/正文排版回退');

  // ── R2-15：DesktopChatUsage 标题分隔线 border-l2 ───────────────────────────────────────────
  const usageTitleRule = sliceBetween(chatUsage, USAGE_TITLE, [USAGE_DETAIL]);
  need('R2-15', usageTitleRule.length > 0, '找不到 DesktopChatUsage 标题分隔线区间');
  need('R2-15', usageTitleRule.includes(DIVIDER_L2),
    'ChatUsage 标题分隔线应为 0.5 desktop_hairline_l2（stat-dialog.module.css:56-59 .titleRule border-l2）');
  need('R2-15', count(chatUsage, 'workspace_border') === 0, 'DesktopChatUsage 仍残留 workspace_border');
  need('REGRESS', usageTitleRule.includes("}.width('100%').alignItems(VerticalAlign.Top).margin({ bottom: 8 })")
    && chatUsage.includes('.margin({ top: 10 })') && chatUsage.includes('.padding(16)'),
  'ChatUsage 标题下 8 / 分隔线下 10 / 正文内距 16 回退');
  need('REGRESS', count(chatUsage, 'Row({ space: this.turn ? 4 : 6 })') >= 2
    && count(chatUsage, 'lineHeight(this.turn ? 24 : 20)') >= 3,
  'ChatUsage R55-2 turn 变体（gap 4/6、行高 24/20）回退');
  need('REGRESS', chatUsage.includes('.fadingEdge(true)') && chatUsage.includes('.focusable(true).defaultFocus(true)')
    && chatUsage.includes('.onKeyEvent((event: KeyEvent): boolean => this.handleKey(event))')
    && chatUsage.includes('.accessibilityText(this.title)'),
  'ChatUsage 焦点/键盘/滚动边缘/a11y 回退');
  const usagePanel = sliceBetween(chatUsage, USAGE_PANEL_START, [USAGE_PANEL_END]);
  need('R2-15', usagePanel.length > 0, '找不到 DesktopChatUsage Panel 区间');
  need('R2-15', usagePanel.includes('Row({ space: 16 }) {') && usagePanel.includes('this.TitleGlyph()')
    && chatUsage.includes('private TitleGlyph() {\n    Image(this.glyph).width(14).height(14)'),
  'ChatUsage 弹层标题应为 gap 16、标题图标 14（stat-dialog.module.css .title gap:16 / .titleLabel svg 14）');
  need('R2-15', usagePanel.includes('.fontSize(Fs.CAPTION).lineHeight(18).fontWeight(FontWeight.Medium)'),
    'ChatUsage 弹层标题应继承面板 line-height 18（stat-dialog.module.css .panel）');
  need('R2-15', chatUsage.includes('reasoning?: Resource;')
    && chatUsage.includes("private detailReasoning(id: string): ResourceStr {\n    return this.detailRows.find((row: ChatUsageDetail): boolean => row.id === id)?.reasoning ?? '';\n  }")
    && usagePanel.includes('Span(this.detailValue(row.id))')
    && usagePanel.includes("Span(this.detailReasoning(row.id)).fontColor($r('sys.color.font_tertiary'))")
    && !usagePanel.includes('row.reasoning')
    && sliceBetween(chatUsage, 'function tokenRows', [USAGE_TOKEN_ROWS_END])
      .includes("reasoning: $r('app.string.desktop_chat_usage_reasoning', desktopChatExactTokens(reasoning))"),
  'ChatUsage 输出行推理后缀应按 id 取最新 detailRows（显隐/数值随用量刷新）并独立为 tertiary Span（stat-dialog.module.css .reasoning）');
  need('R2-15', stringValue(usageStringsZh, 'desktop_chat_usage_reasoning') === '（其中推理 %s tok）'
    && stringValue(usageStringsEn, 'desktop_chat_usage_reasoning') === ' (%s tok reasoning)',
  'ChatUsage 推理后缀文案应为独立后缀（原版 message.turnUsage.reasoning）');

  // ── R2-15：DesktopAccountNoticeCard 前景材质不可用回退 input-major → layer2 ─────────────────
  need('R2-15', noticeCard.includes(".backgroundColor(controlMaterial() === undefined ? $r('app.color.desktop_surface_layer2') : undefined)"),
    'AccountNoticeCard 前景回退底应为 desktop_surface_layer2（AccountNotifications.module.css:8 --dsw-specific-input-major）');
  need('REGRESS', noticeCard.includes('.systemMaterial(controlMaterial())')
    && noticeCard.includes('.borderRadius(Radius.L)')
    && noticeCard.includes(".shadow({ radius: 16, color: $r('app.color.desktop_surface_shadow_prominent'), offsetY: 3 })")
    && noticeCard.includes('.padding(20)'),
  'AccountNoticeCard 材质/圆角/阴影/内距回退');
  need('REGRESS', noticeCard.includes('announceForAccessibilityNotInterrupt')
    && noticeCard.includes("key('desktopAccountNoticeClose')")
    && noticeCard.includes(".accessibilityText($r('app.string.desktop_account_notice_close'))")
    && noticeCard.includes('.focusBox(desktopFocusBox())')
    && noticeCard.includes("key('desktopAccountNoticeAction-' + index)"),
  'AccountNoticeCard 播报/关闭钮/动作钮 a11y/焦点回退');
  const noticeStack = sliceBetween(noticeCard, NOTICE_STACK_START, [NOTICE_STACK_END]);
  need('WHITELIST', noticeStack.length > 0 && count(noticeCard, 'workspace_panel') === 1
    && count(noticeCard, 'workspace_selection') === 1
    && noticeStack.includes("backgroundColor($r('app.color.workspace_selection'))")
    && noticeStack.includes("backgroundColor($r('app.color.workspace_panel'))"),
  'AccountNoticeCard 堆叠装饰条（第 57/62 行 workspace_selection/workspace_panel）应保持未改白名单');

  // ── R2-15：PiAiProviderSheet ExistingFields 高级区上分隔线 border-l2 ───────────────────────
  const piFields = sliceBetween(piAiSheet, PIAI_START, [PIAI_END]);
  need('R2-15', piFields.length > 0, '找不到 PiAiProviderSheet ExistingFields 区间');
  need('R2-15', piFields.includes(DIVIDER_L2),
    'PiAiProviderSheet ExistingFields 分隔线应为 0.5 desktop_hairline_l2（ModelsSection.module.css:537-543 .fold border-l2）');
  need('R2-15', count(piAiSheet, 'workspace_border') === 0, 'PiAiProviderSheet 仍残留 workspace_border');
  need('REGRESS', piFields.includes('if (!this.hideKey) { this.ExistingKeyField() }')
    && piFields.includes("key('desktopPiAiProviderAdvanced')")
    && piFields.includes('.accessibilitySelected(this.advanced)')
    && piFields.includes('.accessibilityStateDescription(this.advanced ?')
    && piFields.includes("$r('app.string.desktop_a11y_section_expanded')")
    && piFields.includes("$r('app.string.desktop_a11y_section_collapsed')")
    && piFields.includes('.visibility(this.advanced ? Visibility.Visible : Visibility.None)')
    && piFields.includes(".accessibilityLevel(this.advanced ? 'auto' : 'no-hide-descendants')"),
  'PiAiProviderSheet 高级区开关/a11y/隐藏分支回退');

  // ── WHITELIST：AboutPanel 未改（embedded 无 WebUI 对应且该分支为死分支）─────────────────────
  const aboutEmbedded = sliceBetween(aboutPanel, ABOUT_BUILD_START, ['\n    } else {']);
  need('WHITELIST', aboutEmbedded.length > 0 && aboutEmbedded.includes('this.Content()')
    && !aboutEmbedded.includes('Divider'),
  'AboutPanel embedded 分支应无 Divider（标题由设置导航承担）');
  need('WHITELIST', aboutPanel.includes("if (this.embedded) { return $r('app.color.workspace_border'); }")
    && count(aboutPanel, 'workspace_border') === 1
    && count(aboutPanel, 'this.dividerTone()') === 1
    && aboutPanel.includes('Divider().color(this.dividerTone())'),
  'AboutPanel 仅允许 dividerTone() 旧分支产物 1 处 workspace_border（死分支，待核实）');
  need('WHITELIST', !aboutEmbedded.includes('this.dividerTone()'),
    'AboutPanel 唯一 dividerTone() 调用应位于非 embedded 浮动面板分支');

  return fails;
}

function selfTest(data) {
  const arms = [
    {
      name: 'R2-07 ScalarControl 底回退 composer_selector_fill',
      expect: /\[R2-07\]/,
      mutate: (d) => ({ structEd: replaceInside(d.structEd, ED_INPUT_START, ED_INPUT_END,
        ".backgroundColor($r('app.color.desktop_surface_layer3'))",
        ".backgroundColor($r('app.color.composer_selector_fill'))", 'scalar bg') }),
    },
    {
      name: 'R2-07 ScalarControl 描边回退 workspace_border',
      expect: /\[R2-07\]/,
      mutate: (d) => ({ structEd: replaceInside(d.structEd, ED_INPUT_START, ED_INPUT_END,
        ".border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })",
        ".border({ width: 0.5, color: $r('app.color.workspace_border') })", 'scalar border') }),
    },
    {
      name: 'R2-07 ScalarControl 圆角回退 Radius.S',
      expect: /\[R2-07\]/,
      mutate: (d) => ({ structEd: replaceInside(d.structEd, ED_INPUT_START, ED_INPUT_END,
        '.borderRadius(Radius.M)', '.borderRadius(Radius.S)', 'scalar radius') }),
    },
    {
      name: 'R2-07 ScalarControl 高度回退 32',
      expect: /\[R2-07\]/,
      mutate: (d) => ({ structEd: replaceInside(d.structEd, ED_INPUT_START, ED_INPUT_END,
        '.height(34)', '.height(32)', 'scalar height') }),
    },
    {
      name: 'REGRESS ScalarControl onChange 被删',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ structEd: replaceInside(d.structEd, ED_SCALAR_START, ED_SCALAR_END,
        '.onChange((value: string) => {\n            this.editingText = value;\n          })', '', 'scalar onChange') }),
    },
    {
      name: 'REGRESS ScalarControl bool 写回被删',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ structEd: replaceInside(d.structEd, ED_SCALAR_START, ED_SCALAR_END,
        'pluginStructSetValue(this.item, this.draftJson, row.path, isOn)', 'undefined', 'scalar bool write') }),
    },
    {
      name: 'REGRESS 未知键保留锚点被删',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({
        structEd: d.structEd.replace('个未在 schema 中声明的键将原样保留', '已忽略未知键'),
      }),
    },
    {
      name: 'R2-15 GoalBar 底回退 workspace_panel',
      expect: /\[R2-15\]/,
      mutate: (d) => ({ goalBar: replaceInside(d.goalBar, GOAL_STYLE_START, GOAL_STYLE_END,
        ".backgroundColor($r('app.color.desktop_surface_menu_fill'))",
        ".backgroundColor($r('app.color.workspace_panel'))", 'goal bg') }),
    },
    {
      name: 'R2-15 GoalBar 描边回退 workspace_border',
      expect: /\[R2-15\]/,
      mutate: (d) => ({ goalBar: replaceInside(d.goalBar, GOAL_STYLE_START, GOAL_STYLE_END,
        ".border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l1') })",
        ".border({ width: 0.5, color: $r('app.color.workspace_border') })", 'goal border') }),
    },
    {
      name: 'R2-15 GoalBar 玻璃模糊被删',
      expect: /\[R2-15\]/,
      mutate: (d) => ({ goalBar: replaceInside(d.goalBar, GOAL_STYLE_START, GOAL_STYLE_END,
        '.backdropBlur(DESKTOP_MENU_BLUR)', '', 'goal blur') }),
    },
    {
      name: 'R2-15 GoalBar 阴影被删',
      expect: /\[R2-15\]/,
      mutate: (d) => ({ goalBar: replaceInside(d.goalBar, GOAL_STYLE_START, GOAL_STYLE_END,
        ".shadow({ radius: DESKTOP_ELEVATION_PANEL_RADIUS, offsetX: 0, offsetY: DESKTOP_ELEVATION_PANEL_OFFSET_Y,\n      color: $r('app.color.desktop_surface_shadow_panel') })", '', 'goal shadow') }),
    },
    {
      name: 'R2-15 ChatUsage 分隔线回退 workspace_border',
      expect: /\[R2-15\]/,
      mutate: (d) => ({ chatUsage: replaceInside(d.chatUsage, USAGE_TITLE, USAGE_DETAIL,
        DIVIDER_L2, "Divider().strokeWidth(0.5).color($r('app.color.workspace_border'))", 'usage rule') }),
    },
    {
      name: 'REGRESS ChatUsage R55-2 turn 变体被改回固定值',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({
        chatUsage: d.chatUsage.replace(/this\.turn \? 4 : 6/g, '6'),
      }),
    },
    {
      name: 'R2-15 ChatUsage 标题图标回退 15',
      expect: /\[R2-15\]/,
      mutate: (d) => ({ chatUsage: d.chatUsage.replace(
        'Image(this.glyph).width(14).height(14)', 'Image(this.glyph).width(this.iconSize).height(this.iconSize)') }),
    },
    {
      name: 'R2-15 ChatUsage 推理后缀回退 secondary 同色',
      expect: /\[R2-15\]/,
      mutate: (d) => ({ chatUsage: d.chatUsage.replace(
        "Span(this.detailReasoning(row.id)).fontColor($r('sys.color.font_tertiary'))",
        'Span(this.detailReasoning(row.id))') }),
    },
    {
      name: 'R2-15 ChatUsage 推理后缀退回旧 row 直读（显隐/变更不刷新）',
      expect: /\[R2-15\]/,
      mutate: (d) => ({ chatUsage: d.chatUsage.replace(
        "Span(this.detailReasoning(row.id)).fontColor($r('sys.color.font_tertiary'))",
        "if (row.reasoning !== undefined) Span(row.reasoning).fontColor($r('sys.color.font_tertiary'))") }),
    },
    {
      name: 'R2-15 ChatUsage 推理后缀文案回退合并 %s tok',
      expect: /\[R2-15\]/,
      mutate: (d) => ({ usageStringsZh: d.usageStringsZh.replace('（其中推理 %s tok）', '%s tok（其中推理 %s tok）') }),
    },
    {
      name: 'R2-15 AccountNoticeCard 回退底回退 workspace_panel',
      expect: /\[R2-15\]/,
      mutate: (d) => ({ noticeCard: replaceInside(d.noticeCard, NOTICE_CARD_START, NOTICE_CARD_END,
        ".backgroundColor(controlMaterial() === undefined ? $r('app.color.desktop_surface_layer2') : undefined)",
        ".backgroundColor(controlMaterial() === undefined ? $r('app.color.workspace_panel') : undefined)", 'notice bg') }),
    },
    {
      name: 'WHITELIST AccountNoticeCard 堆叠条被误改 layer2',
      expect: /\[WHITELIST\]/,
      mutate: (d) => ({ noticeCard: replaceInside(d.noticeCard, NOTICE_STACK_START, NOTICE_STACK_END,
        "backgroundColor($r('app.color.workspace_panel'))",
        "backgroundColor($r('app.color.desktop_surface_layer2'))", 'notice stack') }),
    },
    {
      name: 'R2-15 PiAiProviderSheet 分隔线回退 workspace_border',
      expect: /\[R2-15\]/,
      mutate: (d) => ({ piAiSheet: replaceInside(d.piAiSheet, PIAI_START, PIAI_END,
        DIVIDER_L2, "Divider().strokeWidth(0.5).color($r('app.color.workspace_border'))", 'piai rule') }),
    },
    {
      name: 'REGRESS PiAiProviderSheet 高级区隐藏分支被删',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ piAiSheet: replaceInside(d.piAiSheet, PIAI_START, PIAI_END,
        ".accessibilityLevel(this.advanced ? 'auto' : 'no-hide-descendants')", '', 'piai a11y hide') }),
    },
    {
      name: 'WHITELIST AboutPanel 死分支被盲改 l2',
      expect: /\[WHITELIST\]/,
      mutate: (d) => ({ aboutPanel: d.aboutPanel.replace(
        "if (this.embedded) { return $r('app.color.workspace_border'); }",
        "if (this.embedded) { return $r('app.color.desktop_hairline_l2'); }") }),
    },
  ];

  let bad = 0;
  for (const arm of arms) {
    let mutated;
    try {
      mutated = { ...data, ...arm.mutate(data) };
    } catch (e) {
      console.log(`  FAIL 自检：${arm.name}（${e.message}）`);
      bad += 1;
      continue;
    }
    const changed = Object.keys(mutated).some((k) => mutated[k] !== data[k]);
    const fails = judge(mutated);
    const red = changed && fails.length > 0 && fails.some((f) => arm.expect.test(f));
    console.log(`  ${red ? 'PASS' : 'FAIL'} 自检：${arm.name}`);
    if (!red) {
      bad += 1;
      if (!changed) console.log('    变异臂未命中源码锚点（anchor drift）');
      else if (fails.length === 0) console.log('    变异体竟然全绿');
      else console.log('    标签不符预期：' + fails.join(' | '));
    }
  }
  console.log(`自检：${arms.length - bad}/${arms.length} 条变异臂判红`);
  return bad > 0 ? 3 : 0;
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  let data;
  try {
    data = load();
  } catch (e) {
    console.error(`✗ ${e.message}`);
    process.exit(2);
  }
  const fails = judge(data);
  if (fails.length > 0) {
    for (const fail of fails) console.error('FAIL ' + fail);
    console.error(`FAIL R57-3 UI 残余（R2-07/R2-15）：${fails.length} 条违规`);
    process.exit(1);
  }
  if (process.argv.includes('--self-test')) {
    process.exit(selfTest(data));
  }
  console.log('PASS R57-3 UI 残余：ScalarControl 输入框 r12/l4/layer3 + GoalBar 菜单材质/l1/阴影 + ChatUsage l2 分隔线 + NoticeCard layer2 回退 + PiAi divider l2 + AboutPanel/堆叠条白名单');
}