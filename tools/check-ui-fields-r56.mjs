#!/usr/bin/env node
/**
 * R56-1 门禁（R54-3 §2 R2-04 / R2-07）：SettingRow 字段框 + PluginStructEditor 枚举/文本/头钮对齐 WebUI。
 *
 * 受检文件（仅这 2 个）：
 *   settingRow    entry/src/main/ets/view/SettingRow.ets
 *   structEditor  entry/src/main/ets/view/PluginStructEditor.ets
 *
 * 标签：
 *   [R2-04] SettingRow 通用设置 CHOICE / STRUCT / TEXT 三框：0.5 desktop_hairline_l4 描边，
 *           材质不可用时显式 desktop_surface_layer3 回退底（fields.module.css .input border-l4 / bg-layer-3）；
 *           h34 / pad 0 12 / Radius.M / 13px / 禁用只换字色 / 焦点 / 菜单 / 编辑回调保留。
 *   [R2-07] PluginStructEditor enum / 文本钮：Radius.S→Radius.M、0.5 desktop_hairline_l4、
 *           desktop_surface_layer3 底；Header 两个头钮旧描边同步换 desktop_hairline_l4；
 *           保留按钮尺寸/焦点/a11y/菜单与编辑行为；ScalarControl 按本轮指令保持未改。
 *   [REGRESS] 焦点 / a11y / 禁用 / hover 策略 / 回调 / ScalarControl 输入与写回不回退。
 *
 * 用法：
 *   node tools/check-ui-fields-r56.mjs
 *   node tools/check-ui-fields-r56.mjs --self-test
 *
 * 退出码：0 通过；1 基线判定失败；2 前置缺失；3 自检臂失败。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  settingRow: 'entry/src/main/ets/view/SettingRow.ets',
  structEditor: 'entry/src/main/ets/view/PluginStructEditor.ets',
  controls: 'platform/src/main/ets/ui/ImmersiveControls.ets',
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

const SR_CHOICE_START = '          // WebUI 的设置表单把值画成 34 高';
const SR_STRUCT_START = '      } else if (this.item.kind === SettingKind.STRUCT) {';
const SR_TEXT_START = '        // TEXT（字符串 / 数字）';
const SR_END = '\n  private accessibilityLabel(): string {';
const SR_LINK_START = 'private LinkOpeningButton() {';
const SR_LINK_END = '/** PreferenceRow';
const SR_PERF_START =
  "Button(this.valueLabelOf(this.item), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) .key('desktopPerformanceUsage') .fontSize(Fs.COMPACT)";
const SR_PERF_END = '} } else {';
const SR_RESET_START =
  "Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) { Text($r('app.string.action_reset'))";
const SR_RESET_END = '} if (this.item.kind === SettingKind.TOGGLE) {';

const ED_HEADER_START = '  private Header() {';
const ED_SCALAR_START = '  private ScalarControl(row: PluginStructRow) {';
const ED_ENUM_START = "    } else if (row.scalarKind === 'enum') {";
const ED_TEXT_START = "    } else {\n      Button(row.valueText.length > 0 ? row.valueText : $r('app.string.settings_not_set'),";
const ED_TEXT_END = '\n  @Builder\n  private Footer() {';
const ED_BUILDER_END = '\n  @Builder';

const L4_BORDER = ".border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })";
const LAYER3_FALLBACK =
  ".backgroundColor(this.rowMaterial === undefined ? $r('app.color.desktop_surface_layer3') : undefined).systemMaterial(this.rowMaterial)";
const LAYER3_BG = ".backgroundColor(this.rowMaterial === undefined ? $r('app.color.desktop_surface_layer3') : undefined)";
const OLD_BORDER = ".border({ width: 0.5, color: $r('app.color.workspace_border') })";
const OLD_FILL = ".backgroundColor($r('app.color.composer_selector_fill'))";
const FOCUS_BOX = '.focusBox(desktopFocusBox()).focusOnTouch(false)';
const LABEL_STYLE = '.labelStyle({ overflow: TextOverflow.Ellipsis, maxLines: 1 })';
const CHOICE_MENU = '.bindMenu(desktopSettingsChoiceMenu(this.inlineChoices()), desktopMenuOptions(Placement.BottomLeft))';
const PERF_KEY = ".key('desktopPerformanceUsage')";
const PERF_ENABLED = '.enabled(this.item.hostWritable && !this.item.readOnly && this.item.choices.length > 0)';
const LINK_ENABLED = '.enabled(this.linkWritable()).focusable(true).tabIndex(0)';
const LINK_POPUP = '.bindPopup(this.linkPickerOpen, this.linkPopupOptions())';
const LINK_POPUP_NORMAL = `${LINK_POPUP}.type(ButtonType.Normal)`;

const squash = (s) => String(s).replace(/\s+/g, ' ').trim();
const wsRe = (s) => new RegExp(squash(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+'));

function sliceWs(text, start, ends) {
  const hay = squash(text);
  const at = hay.indexOf(squash(start));
  if (at < 0) return '';
  let to = hay.length;
  for (const end of ends) {
    const next = hay.indexOf(squash(end), at + squash(start).length);
    if (next >= 0 && next < to) to = next;
  }
  return hay.slice(at, to);
}

function replaceInsideWs(text, start, end, needle, replacement, label) {
  const s = wsRe(start).exec(text);
  if (!s) throw new Error(`self-test 区间未命中（${label}）：${start.slice(0, 80)}`);
  const from = s.index + s[0].length;
  const e = wsRe(end).exec(text.slice(from));
  if (!e) throw new Error(`self-test 区间终点未命中（${label}）：${end.slice(0, 80)}`);
  const block = text.slice(s.index, from + e.index);
  const n = wsRe(needle).exec(block);
  if (!n) throw new Error(`self-test 锚点未命中（${label}）：${needle.slice(0, 90)}`);
  const rest = block.slice(n.index + n[0].length);
  if (wsRe(needle).test(rest)) throw new Error(`self-test 锚点不唯一（${label}）：${needle.slice(0, 90)}`);
  const nextBlock = block.slice(0, n.index) + replacement + rest;
  return text.slice(0, s.index) + nextBlock + text.slice(from + e.index);
}

export function judge(data) {
  const settingRow = String(data?.settingRow ?? '');
  const editor = String(data?.structEditor ?? '');
  const controls = String(data?.controls ?? '');
  const fails = [];
  const need = (area, ok, msg) => { if (!ok) fails.push(`[${area}] ${msg}`); };

  // ── R2-04：SettingRow CHOICE / STRUCT / TEXT 三框 ──────────────────────────────────────────
  const choice = sliceBetween(settingRow, SR_CHOICE_START, [SR_STRUCT_START]);
  const struct = sliceBetween(settingRow, SR_STRUCT_START, [SR_TEXT_START]);
  const text = sliceBetween(settingRow, SR_TEXT_START, [SR_END]);

  need('R2-04', choice.length > 0, '找不到 SettingRow CHOICE 字段框分支');
  need('R2-04', choice.includes(L4_BORDER) && choice.includes(LAYER3_FALLBACK),
    'CHOICE 框未对齐 0.5 desktop_hairline_l4 描边 + 材质缺失 desktop_surface_layer3 显式回退底');
  need('R2-04', !choice.includes('workspace_border') && !choice.includes('composer_selector_fill'),
    'CHOICE 框仍残留旧 workspace_border / composer_selector_fill');
  need('R2-04', !choice.includes('Radius.S') && choice.includes('.borderRadius(Radius.M)'),
    'CHOICE 框半径未保持 Radius.M');
  need('REGRESS', choice.includes('.constraintSize({ minWidth: 96, maxWidth: 240, minHeight: 34 })') &&
    choice.includes('.padding({ left: 12, right: 12 })') &&
    choice.includes('Text(this.valueLabelOf(this.item)).fontSize(Fs.COMPACT).lineHeight(20)') &&
    choice.includes(".fontColor(this.item.hostWritable && !this.item.readOnly && this.item.choices.length > 0 ?\n                  $r('sys.color.font_primary') : $r('sys.color.font_tertiary'))") &&
    choice.includes('.opacity(1)') &&
    choice.includes('.enabled(this.item.hostWritable && !this.item.readOnly && this.item.choices.length > 0)') &&
    choice.includes('.accessibilityText(this.labelOf(this.item))') &&
    choice.includes('.accessibilityDescription(this.valueLabelOf(this.item))') &&
    choice.includes('.focusBox(desktopFocusBox()).focusOnTouch(false)') &&
    choice.includes('.bindMenu(desktopSettingsChoiceMenu(this.inlineChoices()), desktopMenuOptions(Placement.BottomLeft))'),
    'CHOICE 框 h34 / pad12 / 13px / 禁用只换字色 / 焦点 / 菜单 / a11y 回退');

  need('R2-04', struct.length > 0, '找不到 SettingRow STRUCT 字段框分支');
  need('R2-04', struct.includes(L4_BORDER) && struct.includes(LAYER3_FALLBACK),
    'STRUCT 框未对齐 0.5 desktop_hairline_l4 描边 + 材质缺失 desktop_surface_layer3 显式回退底');
  need('R2-04', !struct.includes('workspace_border') && !struct.includes('composer_selector_fill'),
    'STRUCT 框仍残留旧 workspace_border / composer_selector_fill');
  need('REGRESS', struct.includes('.constraintSize({ maxWidth: 216, minHeight: 34 })') &&
    struct.includes('.padding({ left: 12, right: 12 })') &&
    struct.includes('.borderRadius(Radius.M)') &&
    struct.includes('Text(this.structValueText(this.item))') &&
    struct.includes('.fontSize(Fs.COMPACT).lineHeight(20)') &&
    struct.includes(".fontColor(this.item.readOnly ? $r('sys.color.font_tertiary') : $r('sys.color.font_primary'))") &&
    struct.includes('.opacity(1)') &&
    struct.includes('.enabled(!this.item.readOnly)') &&
    struct.includes('.accessibilityText(this.labelOf(this.item))') &&
    struct.includes('.accessibilityDescription(this.structValueText(this.item))') &&
    struct.includes('.focusBox(desktopFocusBox()).focusOnTouch(false)') &&
    struct.includes('this.onEditStruct(this.item);'),
    'STRUCT 框 h34 / pad12 / 13px / 禁用只换字色 / 焦点 / 编辑回调 / a11y 回退');

  need('R2-04', text.length > 0, '找不到 SettingRow TEXT 字段框分支');
  need('R2-04', text.includes(L4_BORDER) && text.includes(LAYER3_FALLBACK),
    'TEXT 框未对齐 0.5 desktop_hairline_l4 描边 + 材质缺失 desktop_surface_layer3 显式回退底');
  need('R2-04', !text.includes('workspace_border') && !text.includes('composer_selector_fill'),
    'TEXT 框仍残留旧 workspace_border / composer_selector_fill');
  need('REGRESS', text.includes('.constraintSize({ maxWidth: 216, minHeight: 34 })') &&
    text.includes('.padding({ left: 12, right: 12 })') &&
    text.includes('.borderRadius(Radius.M)') &&
    text.includes('Text(this.item.textValue.length > 0 ? this.item.textValue : this.resText($r(\'app.string.settings_not_set\')))') &&
    text.includes('.fontSize(Fs.COMPACT).lineHeight(20)') &&
    text.includes(".fontColor(this.item.readOnly ? $r('sys.color.font_tertiary') : $r('sys.color.font_primary'))") &&
    text.includes('.opacity(1)') &&
    text.includes('.enabled(!this.item.readOnly)') &&
    text.includes('.accessibilityText(this.labelOf(this.item))') &&
    text.includes('this.item.textValue.length > 0 ? this.item.textValue :') &&
    text.includes('.focusBox(desktopFocusBox()).focusOnTouch(false)') &&
    text.includes('this.onEditText(this.item);'),
    'TEXT 框 h34 / pad12 / 13px / 禁用只换字色 / 焦点 / 编辑回调 / a11y 回退');

  need('REGRESS', settingRow.length > 0 && !settingRow.includes('workspace_border') &&
    !settingRow.includes('desktop_surface_hover_danger') && settingRow.includes('import { desktopFocusBox }'),
    'SettingRow 残留旧 workspace_border 或焦点导入回退');
  need('REGRESS', settingRow.includes("import { controlMaterial, ImmersiveSwitch } from 'platform';") &&
    /ImmersiveSwitch\(\{\s*isOn: this\.item\.boolValue,\s*isEnabled: !this\.item\.readOnly,\s*accessibilityLabel: this\.labelOf\(this\.item\),\s*focusBoxStyle: desktopFocusBox\(\),\s*onChange: \(on: boolean\): void => \{[\s\S]{0,180}?if \(on === this\.item\.boolValue\) \{ return; \}[\s\S]{0,90}?this\.onToggleSetting\(this\.item\.key, on\);/ .test(settingRow),
    'SettingRow TOGGLE 共享开关合约被误改');

  // 非偏好 performanceUsage 选择器（r668-settings 对齐 fields `.input`）与链接/复位钮保留行为。
  const perf = sliceWs(settingRow, SR_PERF_START, [SR_PERF_END]);
  need('R2-04', perf.length > 0, '找不到 SettingRow 非偏好 performanceUsage 选择器分支');
  need('R2-04', perf.includes('.fontSize(Fs.COMPACT)') &&
    perf.includes('.height(34).padding({ left: 12, right: 12 }).borderRadius(Radius.M)') &&
    perf.includes(L4_BORDER) &&
    perf.includes(LAYER3_BG) &&
    perf.includes('.systemMaterial(this.rowMaterial)') &&
    perf.includes('.fontColor(this.item.hostWritable && !this.item.readOnly && this.item.choices.length > 0 ? $r(\'sys.color.font_primary\') : $r(\'sys.color.font_tertiary\'))') &&
    perf.includes('.opacity(1)'),
    '非偏好 performanceUsage 未对齐 fields .input 度量/描边/材质回退/禁用字色不透明');
  need('REGRESS', perf.includes(PERF_KEY) &&
    perf.includes(LABEL_STYLE) &&
    perf.includes(PERF_ENABLED) &&
    perf.includes('.hoverEffect(HoverEffect.None)') &&
    perf.includes(FOCUS_BOX) &&
    perf.includes('.accessibilityText(this.labelOf(this.item))') &&
    perf.includes('.accessibilityDescription(this.valueLabelOf(this.item))') &&
    perf.includes(CHOICE_MENU),
    '非偏好 performanceUsage 选择器 key/禁用/焦点/a11y/菜单行为回退');

  const link = sliceWs(settingRow, SR_LINK_START, [SR_LINK_END]);
  need('R2-04', link.length > 0, '找不到 SettingRow 非偏好 LinkOpeningButton 分支');
  need('R2-04', link.includes('.fontSize(Fs.COMPACT).fontWeight(FontWeight.Normal)') &&
    !link.includes('.fontSize(Fs.SECONDARY)') &&
    link.includes(".fontColor(this.linkWritable() ? $r('sys.color.font_primary') : $r('sys.color.font_tertiary'))") &&
    link.includes(LABEL_STYLE) &&
    link.includes('.height(34).padding({ left: 12, right: 12 }).borderRadius(Radius.M)') &&
    link.includes(L4_BORDER) &&
    link.includes(LAYER3_BG) &&
    link.includes('.systemMaterial(this.rowMaterial).opacity(1)'),
    '非偏好链接选择钮未对齐 fields .input 度量/描边/材质回退/字号');
  need('REGRESS', link.includes(LINK_ENABLED) &&
    link.includes(FOCUS_BOX) &&
    link.includes('.accessibilityText(this.labelOf(this.item))') &&
    link.includes('.accessibilityDescription(this.linkValueLabel())') &&
    link.includes('.accessibilitySelected(this.linkPickerOpen)') &&
    link.includes('.onClick((): void => { this.toggleLinkPicker(false); })') &&
    link.includes('.onKeyPreIme((event: KeyEvent): boolean => this.linkButtonKey(event))') &&
    link.includes(`${LINK_POPUP_NORMAL}.hoverEffect(HoverEffect.None)`),
    '非偏好链接选择钮启用/焦点/a11y/点击/键盘/弹窗行为回退');

  const reset = sliceWs(settingRow, SR_RESET_START, [SR_RESET_END]);
  need('R2-04', reset.length > 0 &&
    reset.includes('.fontSize(Fs.CAPTION).lineHeight(18)') &&
    reset.includes(".fontColor($r('sys.color.font_secondary'))") &&
    reset.includes('.padding(0)'),
    'SettingRow 复位钮未对齐 fields .reset 12/18 次要字色纯文字样式');
  need('REGRESS', reset.includes(FOCUS_BOX) &&
    reset.includes('this.onResetSetting(this.item.key);'),
    'SettingRow 复位钮焦点/重置回调回退');
  const swStart = controls.indexOf('if (this.accessibleFocus()) {');
  const swEnd = controls.indexOf('} else {', swStart);
  const swEnhanced = swStart >= 0 && swEnd > swStart ? controls.slice(swStart, swEnd) : '';
  need('REGRESS', /\.systemMaterial\(toggleMaterial\(this\.checked, this\.isDark\(\)\)\)/.test(swEnhanced) &&
    /\.accessibilityText\(this\.accessibilityLabel\)/.test(swEnhanced) &&
    /\.accessibilityChecked\(this\.checked\)/.test(swEnhanced) &&
    /if \(event\.source === SourceType\.KEY\) \{ return; \}/.test(swEnhanced),
    '共享 ImmersiveSwitch 材质/可访问名/开合态/防重复激活被误改');

  // ── R2-07：PluginStructEditor 头钮 / enum / 文本钮 / ScalarControl ──────────────────────────
  const header = sliceBetween(editor, ED_HEADER_START, [ED_BUILDER_END]);
  const scalar = sliceBetween(editor, ED_SCALAR_START, [ED_BUILDER_END]);
  const enumBlock = sliceBetween(editor, ED_ENUM_START, [ED_TEXT_START]);
  const textBlock = sliceBetween(editor, ED_TEXT_START, [ED_TEXT_END]);

  const headerL4 = (header.match(/\.border\(\{ width: 0\.5, color: \$r\('app\.color\.desktop_hairline_l4'\) \}\)/g) || []).length;
  need('R2-07', header.length > 0, '找不到 PluginStructEditor Header Builder');
  need('R2-07', headerL4 === 2 && !header.includes('workspace_border'),
    'Header 两个头钮描边未统一为 0.5 desktop_hairline_l4 或残留 workspace_border');
  need('REGRESS', (header.match(/app\.color\.composer_selector_fill/g) || []).length === 2,
    'Header 两个头钮底不再为 composer_selector_fill（本轮只要求换旧描边）');
  need('REGRESS', header.includes("Button($r('app.string.desktop_timeline_back'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })\n        .height(36)\n        .fontSize(Fs.SECONDARY)\n        .borderRadius(Radius.M)") &&
    header.includes("Button('高级 JSON', { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })\n        .height(36)\n        .fontSize(Fs.CAPTION)\n        .borderRadius(Radius.M)") &&
    header.includes(".focusBox(desktopFocusBox())\n        .focusOnTouch(false)\n        .enabled(!this.busy)") &&
    header.includes(".key('desktopPluginStructBack')") &&
    header.includes(".key('desktopPluginStructAdvanced')") &&
    header.includes('.accessibilityText($r(\'app.string.desktop_timeline_back\'))') &&
    header.includes(".accessibilityText('高级 JSON')") &&
    header.includes('if (!this.busy) {\n            this.onBack();') &&
    header.includes('if (!this.busy) {\n            this.onAdvancedJson(this.item);'),
    'Header 头钮高度/字号/半径/焦点/a11y/禁用/回调回退');

  need('R2-07', enumBlock.length > 0, '找不到 ScalarControl enum 分支');
  need('R2-07', enumBlock.includes('.borderRadius(Radius.M)') && !enumBlock.includes('Radius.S'),
    'enum 钮半径未由 Radius.S 改为 Radius.M');
  need('R2-07', enumBlock.includes(L4_BORDER) && !enumBlock.includes('workspace_border'),
    'enum 钮描边未换为 desktop_hairline_l4 或残留 workspace_border');
  need('R2-07', enumBlock.includes(".backgroundColor($r('app.color.desktop_surface_layer3'))") &&
    !enumBlock.includes('composer_selector_fill'),
    'enum 钮底未换为 desktop_surface_layer3 或残留 composer_selector_fill');
  need('REGRESS', enumBlock.includes('.constraintSize({ maxWidth: 220 })') &&
    enumBlock.includes('.height(34)') &&
    enumBlock.includes('.fontSize(Fs.CAPTION)') &&
    enumBlock.includes(".focusBox(desktopFocusBox())\n        .focusOnTouch(false)") &&
    enumBlock.includes('.enabled(this.canEdit() && !row.readOnly && row.choices.length > 0)') &&
    enumBlock.includes('.accessibilityText(row.label)') &&
    enumBlock.includes('.accessibilityDescription(row.valueText)') &&
    enumBlock.includes('.key(`desktopPluginStructEnum-${row.pathKey}`)') &&
    enumBlock.includes('.bindMenu(desktopSettingsChoiceMenu(this.enumMenu(row)), desktopMenuOptions(Placement.BottomLeft))'),
    'enum 钮尺寸/焦点/a11y/禁用/菜单回退');

  need('R2-07', textBlock.length > 0, '找不到 ScalarControl 文本/编辑钮分支');
  need('R2-07', textBlock.includes('.borderRadius(Radius.M)') && !textBlock.includes('Radius.S'),
    '文本钮半径未由 Radius.S 改为 Radius.M');
  need('R2-07', textBlock.includes(L4_BORDER) && !textBlock.includes('workspace_border'),
    '文本钮描边未换为 desktop_hairline_l4 或残留 workspace_border');
  need('R2-07', textBlock.includes(".backgroundColor($r('app.color.desktop_surface_layer3'))") &&
    !textBlock.includes('composer_selector_fill'),
    '文本钮底未换为 desktop_surface_layer3 或残留 composer_selector_fill');
  need('REGRESS', textBlock.includes('.constraintSize({ maxWidth: 220 })') &&
    textBlock.includes('.height(34)') &&
    textBlock.includes('.fontSize(Fs.CAPTION)') &&
    textBlock.includes(".focusBox(desktopFocusBox())\n        .focusOnTouch(false)") &&
    textBlock.includes('.enabled(this.canEdit() && !row.readOnly)') &&
    textBlock.includes('.accessibilityText(row.label)') &&
    textBlock.includes('.accessibilityDescription(row.valueText)') &&
    textBlock.includes('.key(`desktopPluginStructEdit-${row.pathKey}`)') &&
    textBlock.includes('this.beginEdit(row);'),
    '文本钮尺寸/焦点/a11y/禁用/编辑回调回退');

  need('REGRESS', scalar.length > 0 &&
    scalar.includes('TextInput({ text: this.editingText, placeholder: row.scalarKind === \'number\' ? \'0\' : \'\' })') &&
    scalar.includes('.height(34)') &&
    scalar.includes('.fontSize(Fs.COMPACT)') &&
    scalar.includes('.borderRadius(Radius.M)') &&
    scalar.includes('.onChange((value: string) => {\n            this.editingText = value;\n          })') &&
    scalar.includes('this.AcceptEditButton(row)') &&
    scalar.includes('Toggle({ type: ToggleType.Switch, isOn: row.boolValue })') &&
    scalar.includes('.systemMaterial(controlMaterial())') &&
    scalar.includes('pluginStructSetValue(this.item, this.draftJson, row.path, isOn)'),
    'ScalarControl 输入/开关/写回逻辑回退（本轮按指令保持未改）');

  const editorOldBorders = (editor.match(/workspace_border/g) || []).length;
  need('REGRESS', editorOldBorders === 0 || (editorOldBorders === 1 && scalar.includes('workspace_border')),
    'PluginStructEditor 出现未登记的旧 workspace_border（仅允许本轮按指令保持未改的 ScalarControl）');
  need('REGRESS', editor.includes('// ── R51-STRUCT-PURE-BEGIN') &&
    editor.includes('// ── R51-STRUCT-PURE-END') &&
    editor.includes('pluginStructArrayAdd(this.item, this.draftJson, row.path)') &&
    editor.includes('pluginStructArrayMove(this.item, this.draftJson, row.path.slice(0, -1), row.index, -1)') &&
    editor.includes('pluginStructArrayMove(this.item, this.draftJson, row.path.slice(0, -1), row.index, 1)') &&
    editor.includes('pluginStructArrayDuplicate(this.item, this.draftJson, row.path.slice(0, -1), row.index)') &&
    editor.includes('pluginStructArrayRemove(this.item, this.draftJson, row.path.slice(0, -1), row.index)'),
    '结构化 schema / 数组增删移拷贝纯逻辑区块回退');

  return fails;
}

export function selfTest(data) {
  const arms = [
    {
      name: 'R2-04 CHOICE 描边回退 workspace_border',
      expect: /\[R2-04\]/,
      mutate: (d) => ({ settingRow: replaceInside(d.settingRow, SR_CHOICE_START, SR_STRUCT_START,
        L4_BORDER, ".border({ width: 0.5, color: $r('app.color.workspace_border') })", 'choice border') }),
    },
    {
      name: 'R2-04 STRUCT 描边回退 workspace_border',
      expect: /\[R2-04\]/,
      mutate: (d) => ({ settingRow: replaceInside(d.settingRow, SR_STRUCT_START, SR_TEXT_START,
        L4_BORDER, ".border({ width: 0.5, color: $r('app.color.workspace_border') })", 'struct border') }),
    },
    {
      name: 'R2-04 TEXT 描边回退 workspace_border',
      expect: /\[R2-04\]/,
      mutate: (d) => ({ settingRow: replaceInside(d.settingRow, SR_TEXT_START, SR_END,
        L4_BORDER, ".border({ width: 0.5, color: $r('app.color.workspace_border') })", 'text border') }),
    },
    {
      name: 'R2-04 CHOICE 缺 layer3 回退底',
      expect: /\[R2-04\]/,
      mutate: (d) => ({ settingRow: replaceInside(d.settingRow, SR_CHOICE_START, SR_STRUCT_START,
        LAYER3_FALLBACK, '.systemMaterial(this.rowMaterial)', 'choice fallback') }),
    },
    {
      name: 'R2-04 STRUCT 缺 layer3 回退底',
      expect: /\[R2-04\]/,
      mutate: (d) => ({ settingRow: replaceInside(d.settingRow, SR_STRUCT_START, SR_TEXT_START,
        LAYER3_FALLBACK, '.systemMaterial(this.rowMaterial)', 'struct fallback') }),
    },
    {
      name: 'R2-04 TEXT 缺 layer3 回退底',
      expect: /\[R2-04\]/,
      mutate: (d) => ({ settingRow: replaceInside(d.settingRow, SR_TEXT_START, SR_END,
        LAYER3_FALLBACK, '.systemMaterial(this.rowMaterial)', 'text fallback') }),
    },
    {
      name: 'R2-04 CHOICE 半径回退 Radius.S',
      expect: /\[R2-04\]/,
      mutate: (d) => ({ settingRow: replaceInside(d.settingRow, SR_CHOICE_START, SR_STRUCT_START,
        '.borderRadius(Radius.M)', '.borderRadius(Radius.S)', 'choice radius') }),
    },
    {
      name: 'REGRESS STRUCT h34 被改 32',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ settingRow: replaceInside(d.settingRow, SR_STRUCT_START, SR_TEXT_START,
        '.constraintSize({ maxWidth: 216, minHeight: 34 })', '.constraintSize({ maxWidth: 216, minHeight: 32 })', 'struct height') }),
    },
    {
      name: 'REGRESS TEXT 禁用 opacity(1) 丢失',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ settingRow: replaceInside(d.settingRow, SR_TEXT_START, SR_END,
        '.opacity(1)', '.opacity(0.4)', 'text disabled opacity') }),
    },
    {
      name: 'R2-07 enum 半径回退 Radius.S',
      expect: /\[R2-07\]/,
      mutate: (d) => ({ structEditor: replaceInside(d.structEditor, ED_ENUM_START, ED_TEXT_START,
        '.borderRadius(Radius.M)', '.borderRadius(Radius.S)', 'enum radius') }),
    },
    {
      name: 'R2-07 enum 描边回退 workspace_border',
      expect: /\[R2-07\]/,
      mutate: (d) => ({ structEditor: replaceInside(d.structEditor, ED_ENUM_START, ED_TEXT_START,
        L4_BORDER, ".border({ width: 0.5, color: $r('app.color.workspace_border') })", 'enum border') }),
    },
    {
      name: 'R2-07 enum 底回退 composer_selector_fill',
      expect: /\[R2-07\]/,
      mutate: (d) => ({ structEditor: replaceInside(d.structEditor, ED_ENUM_START, ED_TEXT_START,
        ".backgroundColor($r('app.color.desktop_surface_layer3'))",
        ".backgroundColor($r('app.color.composer_selector_fill'))", 'enum bg') }),
    },
    {
      name: 'REGRESS enum bindMenu 被删',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ structEditor: replaceInside(d.structEditor, ED_ENUM_START, ED_TEXT_START,
        '.bindMenu(desktopSettingsChoiceMenu(this.enumMenu(row)), desktopMenuOptions(Placement.BottomLeft))', '', 'enum menu') }),
    },
    {
      name: 'R2-07 文本钮半径回退 Radius.S',
      expect: /\[R2-07\]/,
      mutate: (d) => ({ structEditor: replaceInside(d.structEditor, ED_TEXT_START, ED_TEXT_END,
        '.borderRadius(Radius.M)', '.borderRadius(Radius.S)', 'text button radius') }),
    },
    {
      name: 'R2-07 文本钮描边回退 workspace_border',
      expect: /\[R2-07\]/,
      mutate: (d) => ({ structEditor: replaceInside(d.structEditor, ED_TEXT_START, ED_TEXT_END,
        L4_BORDER, ".border({ width: 0.5, color: $r('app.color.workspace_border') })", 'text button border') }),
    },
    {
      name: 'R2-07 文本钮底回退 composer_selector_fill',
      expect: /\[R2-07\]/,
      mutate: (d) => ({ structEditor: replaceInside(d.structEditor, ED_TEXT_START, ED_TEXT_END,
        ".backgroundColor($r('app.color.desktop_surface_layer3'))",
        ".backgroundColor($r('app.color.composer_selector_fill'))", 'text button bg') }),
    },
    {
      name: 'REGRESS 文本钮编辑回调被删',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ structEditor: replaceInside(d.structEditor, ED_TEXT_START, ED_TEXT_END,
        'this.beginEdit(row);', '', 'text button edit') }),
    },
    {
      name: 'R2-07 头钮返回描边回退 workspace_border',
      expect: /\[R2-07\]/,
      mutate: (d) => ({ structEditor: replaceInside(d.structEditor, ED_HEADER_START, ED_BUILDER_END,
        ".fontSize(Fs.SECONDARY)\n        .borderRadius(Radius.M)\n        .border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })",
        ".fontSize(Fs.SECONDARY)\n        .borderRadius(Radius.M)\n        .border({ width: 0.5, color: $r('app.color.workspace_border') })", 'back border') }),
    },
    {
      name: 'R2-07 头钮高级 JSON 描边回退 workspace_border',
      expect: /\[R2-07\]/,
      mutate: (d) => ({ structEditor: replaceInside(d.structEditor, ED_HEADER_START, ED_BUILDER_END,
        ".fontSize(Fs.CAPTION)\n        .borderRadius(Radius.M)\n        .border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })",
        ".fontSize(Fs.CAPTION)\n        .borderRadius(Radius.M)\n        .border({ width: 0.5, color: $r('app.color.workspace_border') })", 'advanced border') }),
    },
    {
      name: 'REGRESS 头钮底被误换 layer3（本轮只换旧描边）',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ structEditor: replaceInside(d.structEditor, ED_HEADER_START, ED_BUILDER_END,
        ".backgroundColor($r('app.color.composer_selector_fill'))\n        .fontColor($r('sys.color.font_primary'))\n        .focusBox(desktopFocusBox())\n        .focusOnTouch(false)\n        .enabled(!this.busy)\n        .accessibilityText('高级 JSON')",
        ".backgroundColor($r('app.color.desktop_surface_layer3'))\n        .fontColor($r('sys.color.font_primary'))\n        .focusBox(desktopFocusBox())\n        .focusOnTouch(false)\n        .enabled(!this.busy)\n        .accessibilityText('高级 JSON')", 'header bg') }),
    },
    {
      name: 'REGRESS ScalarControl 输入 onChange 被删',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ structEditor: replaceInside(d.structEditor, ED_SCALAR_START, ED_BUILDER_END,
        '.onChange((value: string) => {\n            this.editingText = value;\n          })', '', 'scalar onChange') }),
    },
    {
      name: 'REGRESS SettingRow TOGGLE 丢禁用态',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ settingRow: d.settingRow.replace('isEnabled: !this.item.readOnly,', 'isEnabled: true,') }),
    },
    {
      name: 'REGRESS SettingRow TOGGLE 丢同值回显守卫',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ settingRow: d.settingRow.replace('if (on === this.item.boolValue) { return; }', 'if (false) { return; }') }),
    },
    {
      name: 'R2-04 非偏好 performanceUsage 字号回退 Fs.SECONDARY',
      expect: /\[R2-04\]/,
      mutate: (d) => ({ settingRow: replaceInsideWs(d.settingRow, SR_PERF_START, SR_PERF_END,
        '.fontSize(Fs.COMPACT)', '.fontSize(Fs.SECONDARY)', 'perf fontSize') }),
    },
    {
      name: 'R2-04 非偏好 performanceUsage 描边回退 workspace_border',
      expect: /\[R2-04\]/,
      mutate: (d) => ({ settingRow: replaceInsideWs(d.settingRow, SR_PERF_START, SR_PERF_END,
        L4_BORDER, OLD_BORDER, 'perf border') }),
    },
    {
      name: 'R2-04 非偏好 performanceUsage 缺 layer3 回退底',
      expect: /\[R2-04\]/,
      mutate: (d) => ({ settingRow: replaceInsideWs(d.settingRow, SR_PERF_START, SR_PERF_END,
        LAYER3_BG, OLD_FILL, 'perf fallback') }),
    },
    {
      name: 'REGRESS 非偏好 performanceUsage 丢 hoverEffect None',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ settingRow: replaceInsideWs(d.settingRow, SR_PERF_START, SR_PERF_END,
        '.hoverEffect(HoverEffect.None)', '', 'perf hover') }),
    },
    {
      name: 'REGRESS 非偏好 performanceUsage 丢禁用守卫',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ settingRow: replaceInsideWs(d.settingRow, SR_PERF_START, SR_PERF_END,
        PERF_ENABLED, '.enabled(true)', 'perf enabled') }),
    },
    {
      name: 'REGRESS 非偏好 performanceUsage 丢菜单',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ settingRow: replaceInsideWs(d.settingRow, SR_PERF_START, SR_PERF_END,
        CHOICE_MENU, '', 'perf menu') }),
    },
    {
      name: 'R2-04 非偏好链接选择钮字号回退 Fs.SECONDARY',
      expect: /\[R2-04\]/,
      mutate: (d) => ({ settingRow: replaceInsideWs(d.settingRow, SR_LINK_START, SR_LINK_END,
        '.fontSize(Fs.COMPACT).fontWeight(FontWeight.Normal)',
        '.fontSize(Fs.SECONDARY).fontWeight(FontWeight.Normal)', 'link fontSize') }),
    },
    {
      name: 'REGRESS 非偏好链接选择钮丢弹窗禁用唤出态',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ settingRow: replaceInsideWs(d.settingRow, SR_LINK_START, SR_LINK_END,
        `${LINK_POPUP_NORMAL}.hoverEffect(HoverEffect.None)`, LINK_POPUP_NORMAL, 'link popup') }),
    },
    {
      name: 'R2-04 重置钮丢 12/18 行高',
      expect: /\[R2-04\]/,
      mutate: (d) => ({ settingRow: replaceInsideWs(d.settingRow, SR_RESET_START, SR_RESET_END,
        '.fontSize(Fs.CAPTION).lineHeight(18)', '.fontSize(Fs.CAPTION)', 'reset lineHeight') }),
    },
    {
      name: 'REGRESS 重置钮丢回调',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ settingRow: replaceInsideWs(d.settingRow, SR_RESET_START, SR_RESET_END,
        'this.onResetSetting(this.item.key);', '', 'reset callback') }),
    },
    {
      name: 'REGRESS 共享开关材质误改',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ controls: d.controls.replace('toggleMaterial(this.checked, this.isDark())', 'toggleMaterial(false, this.isDark())') }),
    },
    {
      name: 'REGRESS 共享开关开合态误改',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ controls: d.controls.replace('.accessibilityChecked(this.checked)', '.accessibilityChecked(!this.checked)') }),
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
    console.error(`FAIL R56-1 UI 字段框/结构化编辑器（R2-04/R2-07）：${fails.length} 条违规`);
    process.exit(1);
  }
  if (process.argv.includes('--self-test')) {
    process.exit(selfTest(data));
  }
  console.log('PASS R56-1 UI 字段框/结构化编辑器：SettingRow 三框 l4/layer3 回退 + PluginStructEditor enum/文本钮 r12/l4/layer3 + 头钮 l4 + 旧回归保留');
}