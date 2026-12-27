#!/usr/bin/env node
// R51-7（UI C）：市场分类 Pill / 搜索框 / 工具条与 WebUI 对齐（F05 / F06 / F07）。
// 用法：node tools/check-ui-market-r51.mjs [--self-test]
//
// WebUI 真源（随包 0.3.0-rc.2+dshm.40）：
//   · dsh-client-ui-primitives/src/client/Pill.module.css:1-38
//     所有项 h24 / pad 0 8 / r999 / 12-18 / label-secondary / bg-layer-2；
//     active：label-primary + button-ghost-active-fill + inset 0 0 0 1px button-ghost-active-border；
//     非 active hover：interactive-bg-hover。
//   · dsh-client-ui-primitives/src/client/Input.module.css:1-38
//     .wrap h32 / pad 0 8 / gap 6 / 0.5 border-l4 / r12 / bg-layer-1；.icon 16 label-tertiary；
//     .input 14/22 去底；:focus-within 描边换 state-business-primary。
//   · dsh-client-ui-primitives/src/client/Button.module.css:1-34,78-84
//     .sm h28 / pad 0 10 / r8 / 12-18；.icon 16×16；gap 4。
//   · dsh-client-ui-plugin-market/src/client/DiscoverSection.module.css:10-27,35-38
//     .toolbar wrap gap 8；.marketButton weight 500 / .marketName 单行省略；.search flex 1。
//   · dsh-client-ui-plugin-market/src/client/DiscoverSection.tsx:693-735
//     Source / Labels / Sort / Refresh 均为 ghost sm；Refresh 纯图标。
//
// 同时锁：焦点 / IME 保留（focusBox+focusOnTouch、Tab 预输入流、onChange preview 合成态）、
// 窄栏断点（MARKET_SEARCH_STACK_WIDTH 420 / MARKET_TOOLBAR_COMPACT_WIDTH 680）、
// 零第三方 0 WebView 与 R41-2 市场 discover 槽保活口径回归。
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PANE_FILE = 'entry/src/main/ets/desktop/DesktopPluginsPane.ets';

function normalize(text) {
  return (text ?? '').replace(/\r\n/g, '\n');
}

function codeOnly(text) {
  return normalize(text)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

/** 取 `anchor` 之后第一个 `{` 起按大括号配平的代码块（@Builder / 方法体）。 */
function block(text, anchor) {
  const src = normalize(text);
  const at = src.indexOf(anchor);
  if (at < 0) { return ''; }
  const start = src.indexOf('{', at + anchor.length - 1);
  if (start < 0) { return ''; }
  let depth = 0;
  for (let i = start; i < src.length; i += 1) {
    const ch = src[i];
    if (ch === '{') { depth += 1; }
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) { return src.slice(start, i + 1); }
    }
  }
  return src.slice(start);
}

/** 纯判定：pane = DesktopPluginsPane.ets 文本（可传变异文本）。返回问题列表。 */
export function judge(paneText) {
  const problems = [];
  const pane = normalize(paneText);
  const code = codeOnly(pane);
  const need = (cond, msg) => { if (!cond) { problems.push('✗ ' + msg); } };
  const no = (haystack, needle, msg) => {
    if (haystack.includes(needle)) { problems.push('✗ ' + msg); }
  };

  if (pane.length === 0) { return ['✗ 缺少 DesktopPluginsPane.ets']; }

  // ── 常量（统一 sm / 搜索规格）────────────────────────────────────────────────
  need(pane.includes('const MARKET_SM_BUTTON_HEIGHT: number = 28;'), '缺少 sm 按钮统一高度常量 28');
  need(pane.includes('const MARKET_SM_BUTTON_CHROME: number = 36;'), '缺少 sm 源钮固定占位预算 36（10×2 padding + gap 4 + chevron 12）');
  need(pane.includes('const MARKET_LABELS_FONT: Font = { size: 12, weight: FontWeight.Medium };'), 'Labels 字体必须是 sm 12/500（原 13/Normal）');
  need(pane.includes('const MARKET_SORT_FONT: Font = { size: 12, weight: FontWeight.Medium };'), 'Sort 字体必须是 sm 12/500（原 13/Normal）');
  need(pane.includes('const MARKET_SOURCE_FONT_SIZE: number = 12;'), 'Source 字号必须是 sm 12（原 13）');
  need(pane.includes('const MARKET_SEARCH_HEIGHT: number = 32;') &&
    pane.includes('const MARKET_SEARCH_PAD: number = 8;') &&
    pane.includes('const MARKET_SEARCH_GAP: number = 6;') &&
    pane.includes('const MARKET_SEARCH_ICON: number = 14;') &&
    pane.includes('const MARKET_SEARCH_FONT_LINE: number = 22;'),
    '搜索框规格常量必须是 Input.module.css 的 h32 / pad 8 / gap 6 / icon 16 / 14-22（原 h36 / pad 左 6 / gap 4 / icon 14 / 13）');

  // ── F05：市场分类 Pill ───────────────────────────────────────────────────────
  const category = block(pane, 'private MarketCategory(id: string, title: ResourceStr)');
  need(category.length > 0, '找不到 MarketCategory builder');
  if (category.length > 0) {
    need(category.includes(".key('desktopPluginDiscoverCategory-' + id)"), 'Pill 缺少既有 key（焦点/a11y 依赖）');
    need(category.includes('.focusBox(desktopFocusBox()).focusOnTouch(false)'), 'Pill 未接 focusBox/focusOnTouch(false)');
    need(category.includes('.accessibilitySelected(this.marketQuery.category === id)'), 'Pill 缺少 accessibilitySelected');
    need(category.includes('.fontSize(Fs.CAPTION)'), 'Pill 字号必须是 12（Fs.CAPTION，原 13）');
    need(category.includes('.fontColor(this.marketQuery.category === id ? $r(\'sys.color.font_primary\') : $r(\'sys.color.font_secondary\'))'),
      'Pill 字色必须是选中 label-primary / 未选 label-secondary');
    need(/\.height\(24\)\.padding\(\{ left: 8, right: 8 \}\)\.borderRadius\(Radius\.PILL\)/.test(category),
      'Pill 尺寸必须是 h24 / pad 0 8 / r999（Radius.PILL；原 h32 / pad 10 / r12）');
    need(category.includes('.backgroundColor(this.marketCategoryFill(id))'), 'Pill 底色必须走 marketCategoryFill（layer2 / hover / ghost-active-fill）');
    need(category.includes('.border({ width: 1, color: this.marketCategoryStroke(id) })'), 'Pill 选中态必须 1px inset 描边（.border width 1 + marketCategoryStroke）');
    need(category.includes('.enabled(!this.busy)'), 'Pill enabled(!this.busy) 丢失');
    need(category.includes('.onClick((): void => { this.selectMarketCategory(id); })'), 'Pill onClick selectMarketCategory 丢失');
    need(category.includes('.onHover(') && category.includes('.hoverEffect(HoverEffect.None)'),
      'Pill 必须显式 onHover 叠 interactive-bg-hover + hoverEffect(None)');
    no(category, 'height(32)', 'Pill 仍有旧 32 高');
    no(category, 'Radius.M', 'Pill 仍有旧 r12（Radius.M）');
    no(category, 'Fs.COMPACT', 'Pill 仍有旧 13 号（Fs.COMPACT）');
    no(category, 'workspace_panel', 'Pill 仍用旧 workspace_panel 底色');
  }
  const fill = block(pane, 'private marketCategoryFill(id: string): ResourceColor');
  need(fill.length > 0, '找不到 marketCategoryFill');
  if (fill.length > 0) {
    need(fill.includes('this.marketQuery.category === id') && fill.includes("$r('app.color.desktop_settings_nav_selected')"),
      'Pill 选中底色必须是 ghost-active-fill 同值令牌 desktop_settings_nav_selected（#EBEEF2/#43454A）');
    need(fill.includes('this.marketCategoryHovered === id') && fill.includes("$r('app.color.desktop_surface_hover')"),
      'Pill 非选中 hover 必须叠 interactive-bg-hover（desktop_surface_hover）');
    need(fill.includes("$r('app.color.desktop_surface_layer2')"), 'Pill 默认底色必须是 bg-layer-2（desktop_surface_layer2）');
  }
  const stroke = block(pane, 'private marketCategoryStroke(id: string): ResourceColor');
  need(stroke.length > 0 && stroke.includes('this.marketQuery.category === id') &&
    stroke.includes("$r('app.color.desktop_surface_label_caption')") && stroke.includes('Color.Transparent'),
    'Pill 描边必须只对选中项着色（资源冻结下的最近描边令牌 desktop_surface_label_caption），未选中透明');
  need(pane.includes("@State private marketCategoryHovered: string = '';"), '缺少 @State marketCategoryHovered');
  need(pane.includes("@State private marketSearchFocused: boolean = false;"), 'marketSearchFocused 必须是 @State（focus-within 描边才会刷新）');

  // ── F06：市场搜索框 ──────────────────────────────────────────────────────────
  const search = block(pane, 'private MarketSearchFields()');
  need(search.length > 0, '找不到 MarketSearchFields builder');
  if (search.length > 0) {
    need(search.includes('this.MarketSourceButton()'), '搜索区缺少源选择按钮');
    need(search.includes('Row({ space: MARKET_SEARCH_GAP })'), '搜索框 gap 必须是 6（原 4）');
    need(/Image\(\$r\('app\.media\.dsh_workspace_search_outline'\)\)\.width\(MARKET_SEARCH_ICON\)\.height\(MARKET_SEARCH_ICON\)\s*\n\s*\.colorFilter\(\$r\('sys\.color\.font_tertiary'\)\)/.test(search),
      '搜索图标必须是 14×14 + label-tertiary（原版 DiscoverSection.tsx:705 size=14）');
    need(search.includes('.fontSize(Fs.SECONDARY).lineHeight(MARKET_SEARCH_FONT_LINE)'), '输入字号行高必须是 14/22（原 13）');
    need(search.includes(".fontColor($r('sys.color.font_primary')).placeholderColor($r('sys.color.font_tertiary'))"),
      '输入框字色/占位色必须是 label-primary / label-tertiary');
    need(search.includes('.padding(0).layoutWeight(1).height(MARKET_SEARCH_HEIGHT).backgroundColor(Color.Transparent)'),
      '输入框必须去内距 / 高 32 / 透明底（原高 36）');
    need(/\.height\(MARKET_SEARCH_HEIGHT\)\.padding\(\{ left: MARKET_SEARCH_PAD, right: MARKET_SEARCH_PAD \}\)/.test(search),
      '搜索行必须 h32 / pad 0 8（原 pad 左 6）');
    need(search.includes('MARKET_SEARCH_STACK_WIDTH') && search.includes('MARKET_SEARCH_ROW_MIN_WIDTH') && search.includes('.constraintSize({ minWidth:'),
      '搜索行 420 窄栏断点 / minWidth 布局回归');
    need(search.includes(".backgroundColor($r('app.color.desktop_surface_layer1')).borderRadius(Radius.M)"),
      '搜索框底/圆角必须是 bg-layer-1 + r12（原 workspace_panel + r8）');
    need(/\.border\(\{ width: 0\.5, color: this\.marketSearchFocused \?\s*\n\s*\$r\('app\.color\.desktop_state_business_primary'\) : \$r\('app\.color\.desktop_hairline_l4'\) \}\)/.test(search),
      '搜索框描边必须是 0.5 hairline_l4，聚焦换 state-business-primary');
    need(search.includes('.key(MARKET_SEARCH_ID).id(MARKET_SEARCH_ID).nextFocus(this.marketToolbarFocus(MARKET_SEARCH_ID))'),
      '搜索框 key/id/nextFocus 焦点链回归');
    need(search.includes('.onChange((value: string, preview?: PreviewText): void => {') &&
      search.includes('this.marketSearchComposing = (preview?.value.length ?? 0) > 0;'),
      'IME 合成态 onChange(preview) 回归');
    need(search.includes('.onFocus((): void => { this.marketSearchFocused = true; })') &&
      search.includes('this.marketSearchFocused = false;') && search.includes('this.marketSearchComposing = false;'),
      '搜索框 focus/blur 状态与合成态复位回归');
    need(search.includes('.onKeyPreIme((event: KeyEvent): boolean => this.marketSearchTabKey(event))'), '搜索框 Tab 焦点流转（onKeyPreIme）回归');
    need(search.includes('.onSubmit((): void => { this.searchMarket(false); })'), '搜索提交 onSubmit 回归');
    no(search, 'height(36)', '搜索框仍有旧 36 高');
    no(search, 'padLeft6', '搜索框仍有旧 pad 左 6（占位锚点）');
    no(search, 'workspace_panel', '搜索框仍用旧 workspace_panel 底色');
    no(search, 'borderRadius(Radius.S)', '搜索框仍有旧 r8（Radius.S）');
  }

  // ── F07：工具条（Source / Labels / Sort / Refresh）──────────────────────────
  const source = block(pane, 'private MarketSourceButton()');
  need(source.length > 0, '找不到 MarketSourceButton builder');
  if (source.length > 0) {
    need(source.includes('Row({ space: 4 })'), 'Source 内容 gap 必须是 4（Button .button）');
    need(source.includes('.fontSize(MARKET_SOURCE_FONT_SIZE).lineHeight(18).fontWeight(FontWeight.Medium)'),
      'Source 文本必须 12/18/500（原 13 常规）');
    need(source.includes('.maxLines(1)'), 'Source 文本必须单行省略（.marketName nowrap）');
    need(source.includes('MARKET_SM_BUTTON_CHROME') && source.includes('marketSourceButtonMaxWidth()'),
      'Source 宽度预算必须按 sm 固定占位 36 扣减（原 -33）');
    need(source.includes('.constraintSize({ maxWidth: this.marketSourceButtonMaxWidth() }).height(MARKET_SM_BUTTON_HEIGHT)') &&
      source.includes('.padding({ left: 10, right: 10 })'),
      'Source 按钮必须 h28 / pad 0 10（原 minHeight 36 / pad 8,4）');
    need(source.includes('.hoverEffect(HoverEffect.None).borderRadius(Radius.S)'), 'Source 圆角必须是 r8（Radius.S，原 r12）+ hoverEffect(None) 避免叠加系统洗色');
    need(/Image\(\$r\('app\.media\.dsh_queue_chevron_down_outline'\)\)\.width\(12\)\.height\(12\)/.test(source), 'Source chevron 必须 12');
    need(source.includes('.focusBox(desktopFocusBox()).focusOnTouch(false)') &&
      source.includes('.nextFocus(this.marketToolbarFocus(MARKET_SOURCE_BUTTON_ID))') &&
      source.includes('.onKeyPreIme((event: KeyEvent): boolean => this.marketSourceButtonKey(event))') &&
      source.includes('.bindPopup(this.marketSourcePickerOpen, this.marketSourcePickerOptions())') &&
      source.includes('.onClick((): void => { this.toggleMarketSourcePicker(false); })'),
      'Source 焦点 / 键盘 / 弹层 / 点击交互回归');
    need(/\.backgroundColor\(this\.primaryHover === 'ghost:' \+ MARKET_SOURCE_BUTTON_ID && !this\.busy && this\.sources\.length > 0 \?\s*\n\s*\$r\('app\.color\.desktop_surface_hover'\) : Color\.Transparent\)/.test(source) &&
      /\.onHover\(\(hovered: boolean\): void => \{\s*\n\s*this\.setPrimaryHover\('ghost:' \+ MARKET_SOURCE_BUTTON_ID, hovered && !this\.busy && this\.sources\.length > 0\);/.test(source),
      'Source 悬停必须是受控 ghost wash（onHover setPrimaryHover + desktop_surface_hover）');
    no(source, 'minHeight: 36', 'Source 仍有旧 minHeight 36');
    no(source, 'Radius.M', 'Source 仍有旧 r12（Radius.M）');
    no(source, 'left: 8', 'Source 仍有旧 pad 8');
  }
  const sourceMax = block(pane, 'private marketSourceButtonMaxWidth(): number');
  need(sourceMax.length > 0 && sourceMax.includes('MARKET_TOOLBAR_COMPACT_WIDTH') && sourceMax.includes('this.paneWidth - 40'),
    'Source 窄栏（<680）宽度夹取 / 680 断点回归');

  const controls = block(pane, 'private MarketControls()');
  need(controls.length > 0, '找不到 MarketControls builder');
  if (controls.length > 0) {
    // Labels
    need(controls.includes('.key(MARKET_LABELS_ID).id(MARKET_LABELS_ID).nextFocus(this.marketToolbarFocus(MARKET_LABELS_ID))'),
      'Labels key/id/nextFocus 回归');
    need(controls.includes('.labelStyle({ overflow: TextOverflow.Ellipsis, maxLines: 1, font: MARKET_LABELS_FONT })'),
      'Labels 必须单行省略 12/500（原 compact 两行 / 13）');
    need(controls.includes('.height(MARKET_SM_BUTTON_HEIGHT)'), 'Labels/Sort 高度必须统一 sm 28（原宽态 18 / 窄态 36）');
    need(controls.includes('.padding({ left: 27, right: 10 }).enabled(!this.busy)'), 'Labels padding 必须 0 10 + 图标 13 + gap 4（左 27 右 10）');
    need(/\.padding\(\{ left: 27, right: 10 \}\)\.enabled\(!this\.busy\)[\s\S]{0,800}\.bindMenu\(this\.MarketLabelsMenu\(\), desktopMenuOptions\(Placement\.BottomRight\)\)\.hoverEffect\(HoverEffect\.None\)\.borderRadius\(Radius\.S\)/.test(controls),
      'Labels 圆角必须 r8（Radius.S）+ hoverEffect(None) 避免系统洗色');
    need(/\.backgroundColor\(this\.primaryHover === 'ghost:' \+ MARKET_LABELS_ID && !this\.busy \?\s*\n\s*\$r\('app\.color\.desktop_surface_hover'\) : Color\.Transparent\)/.test(controls) &&
      /\.onHover\(\(hovered: boolean\): void => \{\s*\n\s*if \(hovered\) \{ this\.releaseMarketMenuKeyboard\(\); \}\s*\n\s*this\.setPrimaryHover\('ghost:' \+ MARKET_LABELS_ID, hovered && !this\.busy\);/.test(controls),
      'Labels 悬停必须是受控 ghost wash（onHover 指针清理 + setPrimaryHover + desktop_surface_hover）');
    need(/Image\(\$r\('app\.media\.dsh_session_sliders_two_outline'\)\)\.width\(13\)\.height\(13\)\s*\n\s*\.margin\(\{ left: 10 \}\)/.test(controls),
      'Labels 图标 13 必须左距 10（对齐 Button sm pad 10）');
    need(controls.includes('.bindMenu(this.MarketLabelsMenu(),'), 'Labels 下拉菜单回归');
    need(/private MarketLabelsMenu\(\) \{[\s\S]{0,500}DesktopMenuRow\(\{ label: row\.title, checked: this\.marketQuery\.labels\.includes\(row\.id\)/.test(code),
      'Labels 菜单选中必须是 DesktopMenuRow 尾随 check（原 MenuElement.icon 行首勾）');
    // Sort
    need(controls.includes('.key(MARKET_SORT_ID).id(MARKET_SORT_ID).nextFocus(this.marketToolbarFocus(MARKET_SORT_ID))'), 'Sort 焦点链回归');
    need(controls.includes('.labelStyle({ overflow: TextOverflow.Ellipsis, maxLines: 1, font: MARKET_SORT_FONT })'),
      'Sort 必须单行省略 12/500（原 compact 两行 / 13）');
    need(controls.includes('.padding({ left: 10, right: 26 }).enabled(!this.busy)'), 'Sort padding 必须左 10 右 26（chevron 12 + gap 4 + pad 10）');
    need(/\.padding\(\{ left: 10, right: 26 \}\)\.enabled\(!this\.busy\)[\s\S]{0,800}\.bindMenu\(this\.MarketSortMenu\(\), desktopMenuOptions\(Placement\.BottomRight\)\)\.hoverEffect\(HoverEffect\.None\)\.borderRadius\(Radius\.S\)/.test(controls),
      'Sort bindMenu / hoverEffect(None) / r8 回归');
    need(/\.backgroundColor\(this\.primaryHover === 'ghost:' \+ MARKET_SORT_ID && !this\.busy \?\s*\n\s*\$r\('app\.color\.desktop_surface_hover'\) : Color\.Transparent\)/.test(controls) &&
      /\.onHover\(\(hovered: boolean\): void => \{\s*\n\s*if \(hovered\) \{ this\.releaseMarketMenuKeyboard\(\); \}\s*\n\s*this\.setPrimaryHover\('ghost:' \+ MARKET_SORT_ID, hovered && !this\.busy\);/.test(controls),
      'Sort 悬停必须是受控 ghost wash（onHover 指针清理 + setPrimaryHover + desktop_surface_hover）');
    need(/Image\(\$r\('app\.media\.dsh_queue_chevron_down_outline'\)\)\.width\(12\)\.height\(12\)\s*\n\s*\.margin\(\{ right: 10 \}\)/.test(controls),
      'Sort chevron 12 必须右距 10');
    // Refresh
    need(controls.includes('.key(MARKET_REFRESH_ID).id(MARKET_REFRESH_ID).nextFocus(this.marketToolbarFocus(MARKET_REFRESH_ID))'), 'Refresh 焦点链回归');
    need(/\.width\(MARKET_SM_BUTTON_HEIGHT\)\.height\(MARKET_SM_BUTTON_HEIGHT\)/.test(controls), 'Refresh 必须 28×28（原宽 34×14 / 窄 36）');
    need(controls.includes('.padding(0).enabled(!this.busy && !this.marketLoading)'), 'Refresh padding(0) / 禁用态回归');
    need(controls.includes('.onClick((): void => { this.searchMarket(false, true); }).hoverEffect(HoverEffect.None).borderRadius(Radius.S)'),
      'Refresh 点击 / hoverEffect(None) / r8 回归');
    need(/private MarketSortMenu\(\) \{[\s\S]{0,400}DesktopMenuRow\(\{ label: row\.label, checked: row\.checked, separatorBefore: row\.footer/.test(code),
      'Sort 菜单必须是 DesktopMenuRow 尾随 check + footer 行带分隔线');
    need(/private MarketLabelsMenu\(\) \{[\s\S]{0,700}DesktopMenuRow\(\{ label: row\.title, checked: this\.marketQuery\.labels\.includes\(row\.id\),[\s\S]{0,300}fileProfile: false, focusRing: false, focusVisible: this\.marketMenuKeyboard,[\s\S]{0,400}onKeyRow: \(event: KeyEvent\): boolean => this\.marketMenuKey\(event\)[\s\S]{0,200}\}\.width\(this\.marketLabelsMenuWidth\(\)\)\.padding\(4\)/.test(code),
      'Labels 菜单必须与二级菜单同用通用行栅格/4vp 间距/无蓝环/独立键盘焦点/有界宽度');
    need(/private MarketSortMenu\(\) \{[\s\S]{0,700}DesktopMenuRow\(\{ label: row\.label, checked: row\.checked, separatorBefore: row\.footer,\n          separatorFullWidth: row\.footer,[\s\S]{0,300}fileProfile: false, focusRing: false, focusVisible: this\.marketMenuKeyboard,[\s\S]{0,400}onKeyRow: \(event: KeyEvent\): boolean => this\.marketMenuKey\(event\)[\s\S]{0,200}\}\.width\(this\.marketSortMenuWidth\(\)\)\.padding\(4\)/.test(code),
      'Sort 菜单必须与二级菜单同用通用行栅格/4vp 间距/无蓝环/键盘焦点独立/有界宽度');
    need(/private marketLabelsMenuWidth\(\): number \{[\s\S]{0,300}this\.desktopMenuRowsWidth\(/.test(code) &&
      /private marketSortMenuWidth\(\): number \{[\s\S]{0,300}this\.desktopMenuRowsWidth\(/.test(code) &&
      /private desktopMenuRowsWidth\(labels: ResourceStr\[\], checked: boolean\[\]\): number \{[\s\S]{0,600}Math\.min\(144, available\)[\s\S]{0,200}Math\.min\(360, available\)/.test(code),
      '市场菜单宽度必须复用 desktopMenuRowsWidth（144..360 与面板可用宽夹取，避免无限宽或截断）');
    need(/private MarketLabelsMenu\(\) \{[\s\S]{0,800}row\.id \+ ':' \+ this\.resourceText\(row\.title\) \+ ':' \+[\s\S]{0,120}\(this\.marketQuery\.labels\.includes\(row\.id\) \? '1' : '0'\)/.test(code),
      'Labels 菜单 ForEach key 必须含文案与选中态，多选切换后才会刷新尾勾');
    need(/ghost:' \+ MARKET_LABELS_ID && !this\.busy \?[\s\S]{0,320}if \(hovered\) \{ this\.releaseMarketMenuKeyboard\(\); \}[\s\S]{0,320}\.onTouch\(\(event: TouchEvent\): void => \{[\s\S]{0,120}if \(event\.type === TouchType\.Down\) \{ this\.releaseMarketMenuKeyboard\(\); \}/.test(controls) &&
      /ghost:' \+ MARKET_SORT_ID && !this\.busy \?[\s\S]{0,320}if \(hovered\) \{ this\.releaseMarketMenuKeyboard\(\); \}[\s\S]{0,320}\.onTouch\(\(event: TouchEvent\): void => \{[\s\S]{0,120}if \(event\.type === TouchType\.Down\) \{ this\.releaseMarketMenuKeyboard\(\); \}/.test(controls),
      'Labels/Sort 锚点：触摸/鼠标打开不得点亮键盘焦点可见态');
    const labelsMenuBody = block(pane, 'private MarketLabelsMenu()');
    const sortMenuBody = block(pane, 'private MarketSortMenu()');
    need(controls.includes(".onKeyPreIme((event: KeyEvent): boolean => this.marketMenuKey(event))") &&
      !controls.includes('pluginSecondaryMenuKeyboard') && !controls.includes('pluginSecondaryMenuRowKey') &&
      !controls.includes('releasePluginMenuKeyboard'),
      'Labels/Sort 触发钮必须走 onKeyPreIme + 独立市场键盘模态，不得复用二级弹层状态');
    need(labelsMenuBody.length > 0 && sortMenuBody.length > 0 &&
      !labelsMenuBody.includes('pluginSecondaryMenuKeyboard') && !labelsMenuBody.includes('pluginSecondaryMenuRowKey') &&
      !sortMenuBody.includes('pluginSecondaryMenuKeyboard') && !sortMenuBody.includes('pluginSecondaryMenuRowKey'),
      '市场筛选/排序菜单行不得复用二级弹层键盘焦点态');
    const marketKeyBody = block(pane, 'private marketMenuKey(event: KeyEvent): boolean');
    need(marketKeyBody.includes('KEYCODE_ESCAPE') && marketKeyBody.includes('this.releaseMarketMenuKeyboard();') &&
      marketKeyBody.includes('this.plainMarketSourceKey(event, true)') && marketKeyBody.includes('this.marketMenuKeyboard = true;'),
      '市场菜单键必须 Esc 清本菜单模态、无修饰键点亮本菜单键盘模态');
    need(block(pane, 'private releaseMarketMenuKeyboard(): void').includes('this.marketMenuKeyboard = false;'),
      '缺少独立的市场菜单键盘模态清理');
    need(block(pane, 'private toggleMarketLabel(id: string): void').includes('this.releaseMarketMenuKeyboard();') &&
      block(pane, 'private chooseMarketSort(sort: DesktopMarketSort): void').includes('this.releaseMarketMenuKeyboard();'),
      '筛选/排序选择后必须清理市场菜单键盘模态');
    need(pane.includes('separatorBefore: row.footer,\n          separatorFullWidth: row.footer,'),
      'Sort footer 必须使用 WebUI .footer 通栏分隔线');
    need(/private MarketSourceButton\(\) \{[\s\S]{0,3600}\.margin\(\{ left: -8 \}\)/.test(code),
      'Source 按钮必须按 .marketButton 左移 8（margin-left -8）');
    need(controls.includes('.padding({ left: 27, right: 10 }).enabled(!this.busy)') &&
      !controls.includes('.opacity(!this.busy ? 1 : 0.4)'),
      'Labels 禁用态仅 enabled 原生单层灰化（r745）');
    need(controls.includes('.padding({ left: 10, right: 26 }).enabled(!this.busy)') &&
      !controls.includes('.opacity(!this.busy ? 1 : 0.4)'),
      'Sort 禁用态仅 enabled 原生单层灰化（r745）');
    need(controls.includes('.padding(0).enabled(!this.busy && !this.marketLoading)') &&
      !controls.includes('.opacity(!this.busy && !this.marketLoading ? 1 : 0.4)'),
      'Refresh 禁用态仅 enabled 原生单层灰化（r745）');
    need(/\.backgroundColor\(this\.primaryHover === 'ghost:' \+ MARKET_REFRESH_ID && !this\.busy && !this\.marketLoading \?\s*\n\s*\$r\('app\.color\.desktop_surface_hover'\) : Color\.Transparent\)/.test(controls) &&
      /\.onHover\(\(hovered: boolean\): void => \{\s*\n\s*this\.setPrimaryHover\('ghost:' \+ MARKET_REFRESH_ID, hovered && !this\.busy && !this\.marketLoading\);/.test(controls),
      'Refresh 悬停必须是受控 ghost wash（onHover setPrimaryHover + desktop_surface_hover）');
    need(/Image\(\$r\('app\.media\.dsh_browser_refresh_outline'\)\)\.width\(16\)\.height\(16\)/.test(controls), 'Refresh 图标必须 16（原 14）');
    need(controls.includes('LoadingProgress().width(13).height(13)') && controls.includes(".color($r('sys.color.font_tertiary'))"),
      'Refresh 进行中 StateDot（13×13 label-tertiary）回归');
    // 统一 sm：不得残留 18 / 36 / 34 混排
    no(controls, '? 36 : 18', '工具条仍有旧宽 18 / 窄 36 高度混排');
    no(controls, '? 36 : 14', 'Refresh 仍有旧宽 14 / 窄 36 高度混排');
    no(controls, 'width(34)', 'Refresh 仍有旧 34 宽');
    no(controls, '.height(18)', '工具条仍有旧 18 高');
  }

  // ── 焦点 / a11y 回归（与 check-focus-ring-2 同口径）──────────────────────────
  const buttonCount = (pane.match(/(?<![A-Za-z])Button\(/g) || []).length;
  const focusCount = (pane.match(/\.focusBox\(desktopFocusBox\(\)\)/g) || []).length;
  const touchCount = (pane.match(/\.focusOnTouch\(false\)/g) || []).length;
  need(buttonCount > 0 && focusCount >= buttonCount, `PluginsPane 有 Button 未接 focusBox（Button ${buttonCount} / focusBox ${focusCount}）`);
  need(touchCount >= focusCount, `focusBox 缺少配套 focusOnTouch(false)（${focusCount} vs ${touchCount}）`);

  // ── 零第三方 0 WebView / R41-2 市场 discover 槽保活回归 ───────────────────────
  need(!/\b(Web|WebView)\s*\(/.test(code), 'PluginsPane 不得直接实例化 Web/WebView（零第三方 0 WebView）');
  need(pane.includes('private marketSlotKeepAlive(): boolean {\n    return this.marketSlotVisited && this.hasThirdPartyBundles();\n  }'),
    'marketSlotKeepAlive 必须按「进入过市场 && hasThirdPartyBundles()」门控（零第三方不挂保活宿主）');
  need(pane.includes('if (this.marketSlotKeepAlive()) {\n            this.MarketSlotHost()\n          }'),
    '保活宿主未按 marketSlotKeepAlive 条件挂载（R41-2 回归）');
  need(pane.includes('if (!this.marketSlotKeepAlive()) {\n                  this.StockDiscover()\n                }'),
    '市场页签分支未在保活时让位给保活宿主（重复挂第二份 discover 回归）');
  need(pane.includes('if (this.hasThirdPartyBundles()) {') && pane.includes('slot: DESKTOP_PLUGIN_MANAGER_SLOT_TAB,') &&
    pane.includes('} else {\n        this.Discover()\n      }'),
    'StockDiscover 零第三方原生 Discover 回退回归');
  need((pane.match(/this\.StockDiscover\(\)/g) || []).length === 2,
    'StockDiscover() 必须只有保活宿主 + 零第三方内联两处调用');

  return problems;
}

/** 行为回放：市场菜单键盘模态独立于二级弹层；Esc/组合键/选择/指针清理语义按 WebUI。 */
function replayMarketMenuKeyboard(pane) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) { problems.push('✗ 市场菜单键盘回放：' + msg); } };
  const names = ['plainMarketSourceKey', 'marketMenuKey', 'releaseMarketMenuKeyboard', 'toggleMarketLabel', 'chooseMarketSort'];
  const sources = [];
  for (const name of names) {
    const at = pane.indexOf('  private ' + name + '(');
    if (at < 0) { return ['✗ 市场菜单键盘回放：无法定位 ' + name]; }
    const lineEnd = pane.indexOf('{\n', at);
    const signature = pane.slice(at + 2, lineEnd).trim();
    const body = block(pane, signature);
    if (body.length === 0) { return ['✗ 市场菜单键盘回放：无法提取 ' + name]; }
    sources.push('  ' + signature + ' ' + body);
  }
  let Fixture;
  try {
    const src = [
      'const KeyType = { Down: 0, Up: 1 };',
      'const KeyCode = { KEYCODE_ESCAPE: 2070, KEYCODE_ENTER: 2054, KEYCODE_DPAD_DOWN: 2013 };',
      'class F {',
      '  marketMenuKeyboard = false;',
      '  pluginSecondaryMenuKeyboard = true;',
      '  changed = [];',
      '  marketQuery = { text: "", category: null, labels: [], sort: { kind: "index", id: "", direction: "desc" } };',
      '  changeMarketQuery(q) { this.changed.push(q); }',
      ...sources, '}', 'F;',
    ].join('\n');
    Fixture = runInNewContext(stripTypeScriptTypes(src, { mode: 'strip' }));
  } catch (error) {
    return ['✗ 市场菜单键盘回放：装载失败（' + (error instanceof Error ? error.message : String(error)) + '）'];
  }
  const key = (code, extra) => Object.assign({ type: 0, keyCode: code, metaKey: 0, getModifierKeyState: () => false }, extra ?? {});
  try {
    const f = new Fixture();
    f.marketMenuKeyboard = true;
    f.releaseMarketMenuKeyboard();
    need(f.marketMenuKeyboard === false && f.pluginSecondaryMenuKeyboard === true,
      '释放市场菜单模态不得改动二级弹层键盘态');
    need(f.marketMenuKey(key(2054)) === false && f.marketMenuKeyboard === true && f.pluginSecondaryMenuKeyboard === true,
      '菜单内 Enter 应点亮市场菜单模态、放行原生激活且不污染二级弹层');
    need(f.marketMenuKey(key(2070)) === false && f.marketMenuKeyboard === false && f.pluginSecondaryMenuKeyboard === true,
      'Esc 应清市场菜单模态并放行原生收起，不污染二级弹层');
    for (const [label, event] of [
      ['抬起', key(2054, { type: 1 })],
      ['Meta 组合', key(2054, { metaKey: 1 })],
      ['Ctrl 组合', key(2054, { getModifierKeyState: (mods) => mods.includes('Ctrl') })],
      ['Alt 组合', key(2054, { getModifierKeyState: (mods) => mods.includes('Alt') })],
    ]) {
      const g = new Fixture();
      g.marketMenuKey(event);
      need(g.marketMenuKeyboard === false && g.pluginSecondaryMenuKeyboard === true,
        label + '不得点亮市场菜单键盘模态');
    }
    const h = new Fixture();
    h.marketMenuKeyboard = true;
    h.toggleMarketLabel('a');
    need(h.marketMenuKeyboard === false && h.pluginSecondaryMenuKeyboard === true &&
      h.changed.length === 1 && h.changed[0].labels.join(',') === 'a',
      '选择筛选项后应清市场菜单模态并更新 labels，不影响二级弹层');
    h.marketMenuKeyboard = true;
    h.toggleMarketLabel('a');
    need(h.marketMenuKeyboard === false && h.changed.length === 2 && h.changed[1].labels.length === 0,
      '再次选择同一筛选项应取消选中并清市场菜单模态');
    h.marketMenuKeyboard = true;
    h.chooseMarketSort({ kind: 'published', direction: 'desc' });
    need(h.marketMenuKeyboard === false && h.pluginSecondaryMenuKeyboard === true &&
      h.changed.length === 3 && h.changed[2].sort.kind === 'published',
      '选择排序后应清市场菜单模态并更新 sort，不影响二级弹层');
  } catch (error) {
    need(false, '回放异常：' + (error instanceof Error ? error.message : String(error)));
  }
  problems.push(...replayMarketMenuKeyboard(pane));
  return problems;
}

function readPane() {
  return readFileSync(join(ROOT, PANE_FILE), 'utf8');
}

function selfTest(pane) {
  const failures = [];
  let count = 0;
  const baseline = normalize(pane);
  const baselineProblems = judge(baseline);
  if (baselineProblems.length > 0) {
    failures.push(`当下基线未通过（${baselineProblems.length} 项）：${baselineProblems[0]}`);
  } else {
    console.log('  ok  基线：当前 DesktopPluginsPane.ets 主检通过');
  }
  // 同事可能删除无作用的 onHoverRow 空回调；门禁与变异锚点都不得依赖它。
  const noNoopHover = baseline.replace(/^[ \t]*onHoverRow: \(hovered: boolean\): void => \{ this\.pluginSecondaryMenuRowHover\(hovered\); \},\n/gm, '');
  const noNoopProblems = judge(noNoopHover);
  if (noNoopProblems.length > 0) {
    failures.push(`删除空 onHoverRow 回调后基线不应失败：${noNoopProblems[0]}`);
  } else {
    console.log('  ok  基线：删除无作用 onHoverRow 回调后仍通过');
  }
  const expectFailOn = (source, name, from, to) => {
    const mutated = source.split(from).join(to);
    if (mutated === source) { failures.push(`变异锚点未命中：${name}`); return; }
    count += 1;
    const found = judge(mutated);
    if (found.length === 0) { failures.push(`变异未被判红：${name}`); }
    else { console.log(`  ok  判红：${name} → ${found[0]}`); }
  };
  const expectFail = (name, from, to) => { expectFailOn(baseline, name, from, to); };

  expectFail('Pill 回 h32', '.height(24).padding({ left: 8, right: 8 }).borderRadius(Radius.PILL)',
    '.height(32).padding({ left: 10, right: 10 }).borderRadius(Radius.M)');
  expectFail('Pill 回 r12', '.borderRadius(Radius.PILL)', '.borderRadius(Radius.M)');
  expectFail('Pill 选中底色回 workspace_panel', "$r('app.color.desktop_settings_nav_selected')", '$r(\'app.color.workspace_panel\')');
  expectFail('Pill 默认底色回透明', 'return $r(\'app.color.desktop_surface_layer2\');', 'return Color.Transparent;');
  expectFail('Pill hover 丢失', "if (!this.busy && this.marketCategoryHovered === id) { return $r('app.color.desktop_surface_hover'); }", '');
  expectFail('Pill 选中描边丢失', '.border({ width: 1, color: this.marketCategoryStroke(id) })', '');
  expectFail('Pill 字色回默认', ".fontColor(this.marketQuery.category === id ? $r('sys.color.font_primary') : $r('sys.color.font_secondary'))", '');
  expectFail('Pill hoverEffect 回 Auto', '.hoverEffect(HoverEffect.None)\n  }', '.hoverEffect(HoverEffect.Auto)\n  }');
  expectFail('搜索框高回 36', 'const MARKET_SEARCH_HEIGHT: number = 32;', 'const MARKET_SEARCH_HEIGHT: number = 36;');
  expectFail('搜索框圆角回 r8', '.backgroundColor($r(\'app.color.desktop_surface_layer1\')).borderRadius(Radius.M)',
    '.backgroundColor($r(\'app.color.desktop_surface_layer1\')).borderRadius(Radius.S)');
  expectFail('搜索框描边回 hairline_l4 固定（丢 focus 业务色）',
    "$r('app.color.desktop_state_business_primary') : $r('app.color.desktop_hairline_l4') })",
    "$r('app.color.desktop_hairline_l4') : $r('app.color.desktop_hairline_l4') })");
  expectFail('搜索框背景回 workspace_panel', "$r('app.color.desktop_surface_layer1')", "$r('app.color.workspace_panel')");
  expectFail('搜索框字号回 13', '.fontSize(Fs.SECONDARY).lineHeight(MARKET_SEARCH_FONT_LINE)', '.fontSize(Fs.COMPACT).lineHeight(MARKET_SEARCH_FONT_LINE)');
  expectFail('搜索框图标回 16', 'const MARKET_SEARCH_ICON: number = 14;', 'const MARKET_SEARCH_ICON: number = 16;');
  expectFail('Labels 菜单回行首勾', 'DesktopMenuRow({ label: row.title, checked: this.marketQuery.labels.includes(row.id),',
    "DesktopMenuRow({ label: row.title, icon: this.marketQuery.labels.includes(row.id) ? $r('app.media.dsh_dock_check') : undefined,");
  expectFail('Sort footer 分隔线丢失', 'separatorBefore: row.footer,', 'separatorBefore: false,');
  expectFail('Labels 菜单恢复蓝环', 'fileProfile: false, focusRing: false, focusVisible: this.marketMenuKeyboard,\n          rowId: \'desktopPluginDiscoverLabel-\'',
    'fileProfile: false, focusRing: true, focusVisible: this.marketMenuKeyboard,\n          rowId: \'desktopPluginDiscoverLabel-\'');
  expectFail('Labels 菜单焦点态回用二级弹层', 'focusVisible: this.marketMenuKeyboard,\n          rowId: \'desktopPluginDiscoverLabel-\'',
    'focusVisible: this.pluginSecondaryMenuKeyboard,\n          rowId: \'desktopPluginDiscoverLabel-\'');
  expectFail('Sort 菜单焦点态回用二级弹层', 'focusVisible: this.marketMenuKeyboard,\n          rowId: \'desktopPluginDiscoverSortRow-\'',
    'focusVisible: this.pluginSecondaryMenuKeyboard,\n          rowId: \'desktopPluginDiscoverSortRow-\'');
  expectFail('Labels 菜单丢有界宽度', '.width(this.marketLabelsMenuWidth()).padding(4)', '');
  expectFail('Sort 菜单恢复蓝环', 'fileProfile: false, focusRing: false, focusVisible: this.marketMenuKeyboard,\n          rowId: \'desktopPluginDiscoverSortRow-\'',
    'fileProfile: false, focusRing: true, focusVisible: this.marketMenuKeyboard,\n          rowId: \'desktopPluginDiscoverSortRow-\'');
  expectFail('Sort 菜单丢 4vp 内边距', '.width(this.marketSortMenuWidth()).padding(4)', '.width(this.marketSortMenuWidth())');
  const labelsKeyAnchor = '          onKeyRow: (event: KeyEvent): boolean => this.marketMenuKey(event) })\n      }, (row: DesktopMarketDeclaration): string =>';
  const labelsKeyBroken = '        })\n      }, (row: DesktopMarketDeclaration): string =>';
  const sortKeyAnchor = '          onKeyRow: (event: KeyEvent): boolean => this.marketMenuKey(event) })\n      }, (row: DesktopMarketSortRow): string =>';
  const sortKeyBroken = '        })\n      }, (row: DesktopMarketSortRow): string =>';
  expectFail('Labels 菜单丢键盘焦点接线', labelsKeyAnchor, labelsKeyBroken);
  expectFail('Sort 菜单丢键盘焦点接线', sortKeyAnchor, sortKeyBroken);
  expectFailOn(noNoopHover, '无空 onHoverRow 时 Labels 菜单丢键盘焦点接线', labelsKeyAnchor, labelsKeyBroken);
  expectFailOn(noNoopHover, '无空 onHoverRow 时 Sort 菜单丢键盘焦点接线', sortKeyAnchor, sortKeyBroken);
  expectFail('Labels 锚点丢指针清理', '            if (hovered) { this.releaseMarketMenuKeyboard(); }\n            this.setPrimaryHover(\'ghost:\' + MARKET_LABELS_ID, hovered && !this.busy);',
    '            this.setPrimaryHover(\'ghost:\' + MARKET_LABELS_ID, hovered && !this.busy);');
  expectFail('Labels 锚点回用二级清理', '            if (hovered) { this.releaseMarketMenuKeyboard(); }\n            this.setPrimaryHover(\'ghost:\' + MARKET_LABELS_ID, hovered && !this.busy);',
    '            if (hovered) { this.releasePluginMenuKeyboard(); }\n            this.setPrimaryHover(\'ghost:\' + MARKET_LABELS_ID, hovered && !this.busy);');
  expectFail('Sort 锚点丢指针清理', '            if (hovered) { this.releaseMarketMenuKeyboard(); }\n            this.setPrimaryHover(\'ghost:\' + MARKET_SORT_ID, hovered && !this.busy);',
    '            this.setPrimaryHover(\'ghost:\' + MARKET_SORT_ID, hovered && !this.busy);');
  expectFail('Sort footer 丢通栏线', 'separatorBefore: row.footer,\n          separatorFullWidth: row.footer,', 'separatorBefore: row.footer,');  expectFail('Source 丢 margin-left -8', '.constraintSize({ maxWidth: this.marketSourceButtonMaxWidth() }).margin({ left: -8 })',
    '.constraintSize({ maxWidth: this.marketSourceButtonMaxWidth() })');
  expectFail('Labels 禁用叠写 opacity .4 双重变暗',
    '.padding({ left: 27, right: 10 }).enabled(!this.busy)',
    '.opacity(!this.busy ? 1 : 0.4)\n          .padding({ left: 27, right: 10 }).enabled(!this.busy)');
  expectFail('搜索 IME 合成态丢失', 'this.marketSearchComposing = (preview?.value.length ?? 0) > 0;', '');
  expectFail('搜索 Tab 焦点流转丢失', '.onKeyPreIme((event: KeyEvent): boolean => this.marketSearchTabKey(event))', '');
  expectFail('搜索 focus 状态回不可观察 private', '@State private marketSearchFocused: boolean = false;', 'private marketSearchFocused: boolean = false;');
  expectFail('Source 高回 36', '.constraintSize({ maxWidth: this.marketSourceButtonMaxWidth() }).height(MARKET_SM_BUTTON_HEIGHT)',
    '.constraintSize({ maxWidth: this.marketSourceButtonMaxWidth(), minHeight: 36 })');
  expectFail('Source 圆角回 r12', '.hoverEffect(HoverEffect.None).borderRadius(Radius.S)\n    }.constraintSize',
    '.hoverEffect(HoverEffect.None).borderRadius(Radius.M)\n    }.constraintSize');
  expectFail('Source 重开系统 hover',
    '.bindPopup(this.marketSourcePickerOpen, this.marketSourcePickerOptions()).hoverEffect(HoverEffect.None).borderRadius(Radius.S)',
    '.bindPopup(this.marketSourcePickerOpen, this.marketSourcePickerOptions()).hoverEffect(HoverEffect.Auto).borderRadius(Radius.S)');
  expectFail('Labels 重开系统 hover',
    '.bindMenu(this.MarketLabelsMenu(), desktopMenuOptions(Placement.BottomRight)).hoverEffect(HoverEffect.None).borderRadius(Radius.S)',
    '.bindMenu(this.MarketLabelsMenu(), desktopMenuOptions(Placement.BottomRight)).hoverEffect(HoverEffect.Auto).borderRadius(Radius.S)');
  expectFail('Sort 重开系统 hover',
    '.bindMenu(this.MarketSortMenu(), desktopMenuOptions(Placement.BottomRight)).hoverEffect(HoverEffect.None).borderRadius(Radius.S)',
    '.bindMenu(this.MarketSortMenu(), desktopMenuOptions(Placement.BottomRight)).hoverEffect(HoverEffect.Auto).borderRadius(Radius.S)');
  expectFail('Refresh 重开系统 hover',
    '.onClick((): void => { this.searchMarket(false, true); }).hoverEffect(HoverEffect.None).borderRadius(Radius.S)',
    '.onClick((): void => { this.searchMarket(false, true); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.S)');
  expectFail('Source 字重回 400', '.fontSize(MARKET_SOURCE_FONT_SIZE).lineHeight(18).fontWeight(FontWeight.Medium)',
    '.fontSize(MARKET_SOURCE_FONT_SIZE).lineHeight(18).fontWeight(FontWeight.Normal)');
  expectFail('Labels 高回 18/36 混排', '.height(MARKET_SM_BUTTON_HEIGHT)\n          .labelStyle({ overflow: TextOverflow.Ellipsis, maxLines: 1, font: MARKET_LABELS_FONT })',
    '.height(this.paneWidth < MARKET_TOOLBAR_COMPACT_WIDTH ? 36 : 18)\n          .labelStyle({ overflow: TextOverflow.Ellipsis, maxLines: 1, font: MARKET_LABELS_FONT })');
  expectFail('Sort 字重回 400', 'const MARKET_SORT_FONT: Font = { size: 12, weight: FontWeight.Medium };',
    'const MARKET_SORT_FONT: Font = { size: 12, weight: FontWeight.Normal };');
  expectFail('Refresh 回 34×14', '.width(MARKET_SM_BUTTON_HEIGHT).height(MARKET_SM_BUTTON_HEIGHT)\n          .padding(0).enabled(!this.busy && !this.marketLoading)',
    '.width(34).height(14)\n          .padding(0).enabled(!this.busy && !this.marketLoading)');
  expectFail('Refresh 图标回 14', '.width(16).height(16).supportSvg2(true)', '.width(14).height(14).supportSvg2(true)');
  expectFail('Refresh LoadingProgress 回归', 'LoadingProgress().width(13).height(13)', 'LoadingProgress().width(18).height(18)');
  expectFail('工具条焦点链丢失', '.nextFocus(this.marketToolbarFocus(MARKET_SORT_ID))', '');
  expectFail('零第三方保活门控丢失', 'return this.marketSlotVisited && this.hasThirdPartyBundles();', 'return true;');
  expectFail('零第三方重复挂 discover', 'if (!this.marketSlotKeepAlive()) {\n                  this.StockDiscover()\n                }', 'this.StockDiscover()');
  expectFail('Pane 直接实例化 WebView', 'const MARKET_SEARCH_HEIGHT: number = 32;',
    'const MARKET_SEARCH_HEIGHT: number = 32;\nlet leaked: Web = Web({ src: \'\' });');

  if (failures.length > 0) {
    for (const failure of failures) { console.error('  ✗ ' + failure); }
    console.error(`❌ 自检失败 ${failures.length} 项`);
    return 1;
  }
  console.log(`✅ 自检通过：当下基线通过，${count} 个旧实现 / 回退变异体全部判红`);
  return 0;
}

function main() {
  let pane;
  try { pane = readPane(); } catch (error) { console.error('❌ ' + error.message); process.exit(3); }
  if (process.argv.includes('--self-test')) { process.exit(selfTest(pane)); }
  const problems = judge(pane);
  if (problems.length > 0) {
    for (const problem of problems) { console.error('  ' + problem); }
    console.error(`❌ 市场分类 Pill / 搜索框 / 工具条对齐（R51-7 F05-F07）${problems.length} 项不成立`);
    process.exit(1);
  }
  console.log('✅ 市场分类 Pill（h24/r999/ghost-active/hover）/ 搜索框（h32/r12/border-l4/focus business/icon16/14-22）/ 工具条（sm h28/r8/12-18/500、Refresh 28×28）对齐通过；焦点/IME/窄栏断点/零第三方 0 WebView/R41-2 保活回归通过。');
}

if (process.argv[1] !== undefined && process.argv[1].endsWith('check-ui-market-r51.mjs')) { main(); }