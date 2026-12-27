#!/usr/bin/env node
// 共享菜单列表门禁（2026-12-16 任务 T）：
// 钉住 DesktopMenuList.ets 的分组分隔线、分组标题、危险行墨色/图标与既有行度量，
// 以及选择型菜单的可选 checked/badge（仅 checked 显式定义才写无障碍选中态、勾图标独占尾标、
// Auto badge 紧邻 label 的 8/10/500 tertiary 且不改变普通行度量），
// 防止回退到 workspace_border / workspace_status_error 或旧的行几何。
// 真源：随包 WebUI dsh-client-ui-primitives/src/client/Menu.module.css:204-238,284-302,352-364,381-385；
//      MenuGroup.module.css:19-29；dsh-client-ui-permission-presets/src/client/PermissionSelect.module.css:54-76；
//      design-platform.css:200/291/355/446。
import { existsSync, readFileSync } from 'node:fs';
import * as nodeModule from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MENU_SOURCE = 'entry/src/main/ets/desktop/DesktopMenuList.ets';
const FILES = {
  workspace: 'entry/src/main/ets/pages/DesktopWorkspace.ets',
  baseColor: 'entry/src/main/resources/base/element/color.json',
  darkColor: 'entry/src/main/resources/dark/element/color.json',
  baseSurface: 'entry/src/main/resources/base/element/desktop_surface_tokens.json',
  darkSurface: 'entry/src/main/resources/dark/element/desktop_surface_tokens.json',
  tokens: 'platform/src/main/ets/ui/Tokens.ets',
};
const EXPECTED_TOKENS = [
  ['desktop_hairline_l2', '#1A000000', '#1FFFFFFF',
    'design-platform.css:200,355 border-l2（Menu.module.css:381-385 separator）'],
  ['desktop_state_error_primary', '#EC1313', '#F25A5A',
    'design-platform.css:291,446 state-error-primary（Menu.module.css:352-358 danger）'],
  ['desktop_surface_hover', '#0F263148', '#14FFFFFF',
    'design-platform.css:245,400 interactive-bg-hover（Menu.module.css 行 hover）'],
  ['desktop_surface_hover_danger', '#0DEC1313', '#26F25A5A',
    'design-platform.css:243,398 interactive-bg-hover-danger（Menu.module.css:360-364）'],
  ['desktop_menu_icon', '#353638', '#EBEEF2',
    'design-platform.css:294,449 menu-icon（Menu.module.css:288-296 .itemIcon）'],
  ['desktop_surface_label_primary', '#0F1115', '#F9FAFB',
    'design-platform.css:202,357 label-primary（Menu.module.css:335-338 .check）'],
  ['desktop_surface_label_caption', '#ADB2B8', '#81858C',
    'design-platform.css label-caption（Menu.module.css:323-327 .shortcut .shortcutKeys）'],
];

function read(rel) {
  const abs = join(ROOT, rel);
  return existsSync(abs) ? readFileSync(abs, 'utf8') : '';
}

function sliceOf(text, startMarker, endMarker) {
  const start = text.indexOf(startMarker);
  if (start < 0) return '';
  const end = text.indexOf(endMarker, start);
  return end < 0 ? text.slice(start) : text.slice(start, end);
}

function colorMap(text, problems, label) {
  const map = new Map();
  if (!text) {
    problems.push(`✗ 缺少颜色资源文件：${label}`);
    return map;
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    problems.push(`✗ ${label} 不是合法 JSON：${err.message}`);
    return map;
  }
  for (const row of parsed?.color ?? []) {
    if (row && typeof row.name === 'string' && typeof row.value === 'string') {
      map.set(row.name, row.value.toUpperCase());
    }
  }
  return map;
}

function judge(texts) {
  const problems = [];
  const base = new Map([
    ...colorMap(texts.baseColor, problems, FILES.baseColor),
    ...colorMap(texts.baseSurface, problems, FILES.baseSurface),
  ]);
  const dark = new Map([
    ...colorMap(texts.darkColor, problems, FILES.darkColor),
    ...colorMap(texts.darkSurface, problems, FILES.darkSurface),
  ]);

  for (const [name, baseValue, darkValue, source] of EXPECTED_TOKENS) {
    if (base.get(name) !== baseValue) {
      problems.push(`✗ base ${name} 期望 ${baseValue}，实际 ${base.get(name) ?? '缺失'}（${source}）`);
    }
    if (dark.get(name) !== darkValue) {
      problems.push(`✗ dark ${name} 期望 ${darkValue}，实际 ${dark.get(name) ?? '缺失'}（${source}）`);
    }
  }

  const menu = texts.menu;
  if (!menu) {
    problems.push(`✗ 缺少 ${MENU_SOURCE}`);
    return problems;
  }

  // ---- 分隔线：height 0.5 / margin 3 8 / border-l2（Menu.module.css:381-385）----
  const separator = sliceOf(menu, 'export function DesktopMenuSeparator()', '\n}');
  if (!separator) {
    problems.push('✗ 未找到 DesktopMenuSeparator');
  } else {
    if (!/\.strokeWidth\(0\.5\)/.test(separator)) {
      problems.push('✗ 分隔线高度未取 0.5（Menu.module.css:382 height: 0.5px）');
    }
    if (!separator.includes(".color($r('app.color.desktop_hairline_l2'))")) {
      problems.push('✗ 分隔线颜色未取 border-l2（desktop_hairline_l2，Menu.module.css:384）');
    }
    if (!/\.margin\(\{\s*left:\s*8,\s*right:\s*8,\s*top:\s*3,\s*bottom:\s*3\s*\}\)/.test(separator)) {
      problems.push('✗ 分隔线 margin 不是 3 8（Menu.module.css:383 margin: 3px 8px）');
    }
    if (separator.includes('workspace_border')) {
      problems.push('✗ 分隔线仍使用 workspace_border');
    }
  }

  // ---- 分组标题：11/16/500 tertiary，padding 4 7 2（MenuGroup.module.css:19-29）----
  const heading = sliceOf(menu, 'export function DesktopMenuHeading(', '\n}');
  if (!heading) {
    problems.push('✗ 未找到 DesktopMenuHeading');
  } else {
    if (!/\.fontSize\(Fs\.MICRO\)/.test(heading)) {
      problems.push('✗ 分组标题字号未取 11（Fs.MICRO，MenuGroup.module.css:26）');
    }
    if (!/\.lineHeight\(16\)/.test(heading)) {
      problems.push('✗ 分组标题行高未取 16（MenuGroup.module.css:27）');
    }
    if (!/\.fontWeight\(500\)/.test(heading)) {
      problems.push('✗ 分组标题字重未取 500（MenuGroup.module.css:28）');
    }
    if (!heading.includes(".fontColor($r('sys.color.font_tertiary'))")) {
      problems.push('✗ 分组标题颜色未取 label-tertiary（MenuGroup.module.css:25）');
    }
    if (!/\.padding\(\{\s*left:\s*7,\s*right:\s*7,\s*top:\s*4,\s*bottom:\s*2\s*\}\)/.test(heading)) {
      problems.push('✗ 分组标题 padding 不是 4 7 2（MenuGroup.module.css:23 padding: 4px 7px 2px）');
    }
  }

  // ---- 危险行：文字与图标均取 state-error-primary（Menu.module.css:352-358）----
  const labelColor = sliceOf(menu, 'private labelColor(): ResourceColor {', '\n  }');
  if (!labelColor) {
    problems.push('✗ 未找到行文字色 labelColor 方法');
  } else {
    if (!labelColor.includes("if (this.danger) { return $r('app.color.desktop_state_error_primary'); }")) {
      problems.push('✗ 危险行文字色未取 state-error-primary（desktop_state_error_primary，Menu.module.css:352-354）');
    }
    if (!labelColor.includes("return this.fileProfile ? $r('app.color.desktop_surface_label_primary') : $r('sys.color.font_primary');")) {
      problems.push('✗ 文件树 profile idle 文字色应为 label-primary，默认菜单仍为 sys.color.font_primary');
    }
  }
  if (menu.includes('workspace_status_error')) {
    problems.push('✗ DesktopMenuList 仍残留语义不匹配的 workspace_status_error');
  }
  const dangerIconStart = menu.indexOf('if (this.danger) {', menu.indexOf('private Content()'));
  const dangerIconEnd = dangerIconStart < 0 ? -1 : menu.indexOf('} else {', dangerIconStart);
  const dangerIcon = dangerIconStart >= 0 && dangerIconEnd > dangerIconStart
    ? menu.slice(dangerIconStart, dangerIconEnd) : '';
  if (!dangerIcon) {
    problems.push('✗ 未找到危险行图标分支');
  } else {
    if (!dangerIcon.includes('Image(this.dangerIcon !== undefined ? this.dangerIcon : this.icon)')) {
      problems.push('✗ 危险行图标未保留 dangerIcon 回退');
    }
    if (!dangerIcon.includes(".colorFilter($r('app.color.desktop_state_error_primary'))")) {
      problems.push('✗ 危险行图标未用 colorFilter 取 state-error-primary（Menu.module.css:356-358）');
    }
    if (!/\.width\(this\.iconPx\(\)\)\.height\(this\.iconPx\(\)\)\.supportSvg2\(true\)\.draggable\(false\)/.test(dangerIcon)) {
      problems.push('✗ 危险行图标度量未走 opt-in iconPx（默认 14 / 文件树 12，Menu.module.css:288-308）');
    }
    if (!dangerIcon.includes(".accessibilityLevel('no')")) {
      problems.push('✗ 危险行图标丢失 accessibilityLevel(no)');
    }
    if (dangerIcon.includes('.fillColor(')) {
      problems.push('✗ 描线危险图标不得用 fillColor（会涂成实心剪影）');
    }
  }
  // 常规行 `.itemIcon` 取 menu-icon（Menu.module.css:288-296）；旧烘焙 SVG 色暗档偏灰，
  // 与原生仓库其它菜单（DesktopPluginAddMenu / DesktopCommandPalette）统一走 colorFilter。
  const normalIcon = sliceOf(menu, 'Image(this.icon).width(this.iconPx())', '} else if (this.leadingArtwork.length > 0) {');
  if (!normalIcon ||
      !/\.colorFilter\(this\.primaryIcon \? \$r\('app\.color\.desktop_surface_label_primary'\) :\s*\$r\('app\.color\.desktop_menu_icon'\)\)/.test(normalIcon) ||
      !normalIcon.includes(".accessibilityLevel('no')")) {
    problems.push('✗ 常规行图标未用 colorFilter 取 desktop_menu_icon（primaryIcon 返回行取 label-primary；Menu.module.css:288-296,335-338）');
  }
  if (normalIcon.includes('.fillColor(')) {
    problems.push('✗ 描线常规图标不得用 fillColor（会涂成实心剪影）');
  }
  if (!/Image\(this\.icon\)\.width\(this\.iconPx\(\)\)\.height\(this\.iconPx\(\)\)/.test(normalIcon)) {
    problems.push('✗ 常规行图标/预留列未走 iconPx（默认 14 / 文件树 compact 12，第三方菜单同列对齐；Menu.module.css:288-308）');
  }

  // ---- 禁用行：自绘内容 Row 显式 0.4，hover/focus wash 只在启用行挂（Menu.module.css:278-282）----
  const contentStart = menu.indexOf('private Content()');
  const buildStart = menu.indexOf('\n  build()');
  const content = contentStart < 0 || buildStart < 0 ? '' : menu.slice(contentStart, buildStart);
  const reserveIconBranch = sliceOf(content, '} else if (this.reserveIcon) {', '\n        }');
  if (!reserveIconBranch ||
      !reserveIconBranch.includes("Row().width(this.iconPx()).height(this.iconPx()).accessibilityLevel('no')")) {
    problems.push('✗ reserveIcon 占位列未沿用 iconPx（无图标行须与有图标行/插件 artwork 行同宽；Menu.module.css:288-308）');
  }
  // 尾标顺序：label 分组 → shortcut（margin-inline-start:auto）→ 勾选/endIcon（Menu.module.css:318-338）。
  const shortcutAt = content.indexOf('if (this.shortcutLabel.length > 0) {');
  const checkedAt = content.indexOf('if (this.checked === true) {');
  const endIconAt = content.indexOf('} else if (this.endIcon !== undefined) {');
  if (!(shortcutAt > 0 && checkedAt > shortcutAt && endIconAt > checkedAt)) {
    problems.push('✗ shortcut 必须位于已收缩 label 之后、勾选/endIcon 尾列之前（Menu.module.css:310-338）');
  }
  const rowChain = sliceOf(content, 'Row({ space: this.rowGap() })', "}.width('100%')");
  if (!content || !rowChain) {
    problems.push('✗ 未找到 DesktopMenuRow.Content 的自绘内容 Row');
  } else {
    if (!rowChain.includes('.opacity(this.rowEnabled ? 1 : 0.4)')) {
      problems.push('✗ 自绘内容 Row 未显式取 0.4 禁用透明度（Menu.module.css:278-282，禁用文字/图标不得像可点）');
    }
    if (rowChain.includes('0.45')) {
      problems.push('✗ 自绘内容 Row 禁用透明度退回 0.45（WebUI 为 0.4）');
    }
    if (!rowChain.includes('.backgroundColor(this.rowBackground())')) {
      problems.push('✗ 行背景未走 rowBackground（hover/focus 与 danger 分档）');
    }
    if (content.includes(".backgroundColor(this.hovered ?")) {
      problems.push('✗ 行 hover wash 仍绕过 rowEnabled，禁用行会被点亮');
    }
    if (/\.width\('100%'\)\s*\.opacity\(/.test(content)) {
      problems.push('✗ 禁用透明度挂到了 Column / popup 层，会连带 hairline 一起变淡');
    }
    if (separator && separator.includes('.opacity(')) {
      problems.push('✗ 分隔线 hairline 不得随禁用行降低透明度');
    }
  }
  const rowBackground = sliceOf(menu, 'private rowBackground(): ResourceColor {', '\n  }');
  if (!rowBackground) {
    problems.push('✗ 未找到 rowBackground（hover/focus wash 判定）');
  } else {
    const rowBackgroundNorm = rowBackground.replace(/\s+/g, ' ');
    if (!rowBackgroundNorm.includes('const active: boolean = this.rowEnabled && (this.hovered || (this.focused && (this.focusVisible || this.fileFocusVisible)));')) {
      problems.push('✗ 行 hover/focus wash 必须由 rowEnabled、独立 hovered 与显式 focus-visible 开关（focusVisible/fileFocusVisible）共同表达，未并入 rowEnabled 或绕过键盘可见态（Menu.module.css :226-238/:278-282）');
    }
    if (!rowBackground.includes("this.danger ? $r('app.color.desktop_surface_hover_danger') : $r('app.color.desktop_surface_hover')")) {
      problems.push('✗ 行 hover/focus wash 回退：危险/普通行底令牌缺失');
    }
  }
  if (menu.split('.onFocus((): void => { this.focusContent(); })').length - 1 !== 2 ||
      menu.split('.onBlur((): void => { this.blurContent(); })').length - 1 !== 2) {
    problems.push('✗ 两条 MenuItem 分支都应接入 onFocus/onBlur 焦点态（fileProfile :focus-visible 填充）');
  }
  if (!/\.enabled\(this\.rowEnabled\)/.test(menu) || menu.split('.enabled(this.rowEnabled)').length - 1 !== 2) {
    problems.push('✗ MenuItem 的两条分支都必须保留 .enabled(this.rowEnabled) 原生禁用态');
  }
  if (menu.split('.onChange((_selected: boolean): void => { this.onChoose(); })').length - 1 !== 2) {
    problems.push('✗ MenuItem 保留的 onChoose 变更回调缺失（两条分支都不得改动）');
  }

  // ---- 既有行度量不回退（审计 §二.6；Menu.module.css:204-238,288-302）----
  const rowGapFn = sliceOf(menu, 'private rowGap(): number {', '\n  }');
  const rowRadiusFn = sliceOf(menu, 'private rowRadius(): number {', '\n  }');
  const iconPxFn = sliceOf(menu, 'private iconPx(): number {', '\n  }');
  const labelSizeFn = sliceOf(menu, 'private labelFontSize(): number {', '\n  }');
  const labelLineFn = sliceOf(menu, 'private labelLineHeight(): number {', '\n  }');
  if (!rowGapFn.includes('return this.fileProfile ? MENU_FILE_GAP : 6;')) {
    problems.push('✗ 行度量回退：默认 gap 应为 6，文件树 profile 取 MENU_FILE_GAP');
  }
  if (!menu.includes(".width('100%').constraintSize({ minHeight: this.fileProfile ? MENU_FILE_ROW_HEIGHT : 34 })")) {
    problems.push('✗ 行度量回退：默认 minHeight 不是 34 / 文件树 profile 未取 MENU_FILE_ROW_HEIGHT');
  }
  if (!/\.padding\(this\.fileProfile \?\s*\{ left: MENU_FILE_PAD_X, right: MENU_FILE_PAD_X, top: MENU_FILE_PAD_Y, bottom: MENU_FILE_PAD_Y \} :\s*\{ left: 8, right: 8, top: 6, bottom: 6 \}\)/.test(menu)) {
    problems.push('✗ 行度量回退：默认 padding 不是 6 8，或文件树 profile 未取 2 6');
  }
  if (!rowRadiusFn.includes('return this.fileProfile ? MENU_FILE_RADIUS : Radius.M;')) {
    problems.push('✗ 行度量回退：默认圆角不是 Radius.M（12）/ 文件树 profile 未取 MENU_FILE_RADIUS');
  }
  if (!labelSizeFn.includes('return this.fileProfile ? Fs.MICRO : Fs.COMPACT;') ||
      !labelLineFn.includes('return this.fileProfile ? MENU_FILE_LINE_HEIGHT : 20;')) {
    problems.push('✗ 行度量回退：默认行文字不是 13/20，或文件树 profile 未取 11/17');
  }
  if (!iconPxFn.includes('return this.fileProfile ? MENU_FILE_ICON : 14;')) {
    problems.push('✗ 图标度量回退：默认 14 / 文件树 compact 12 未走 opt-in iconPx');
  }
  if (!menu.includes('focusBox({ strokeWidth: LengthMetrics.vp(0) })')) {
    problems.push('✗ 指针菜单隐藏焦点框行为回退');
  }

  // ---- R262 文件树 opt-in file profile：stock Menu.module.css:252-308 .compactList 实测映射 ----
  const fileConstants = [
    ['MENU_FILE_ROW_HEIGHT', 'Sz.POINTER_MIN', /const MENU_FILE_ROW_HEIGHT: number = Sz\.POINTER_MIN;/],
    ['MENU_FILE_RADIUS', 'Radius.S', /const MENU_FILE_RADIUS: number = Radius\.S;/],
    ['MENU_FILE_ICON', '12', /const MENU_FILE_ICON: number = 12;/],
    ['MENU_FILE_GAP', '5', /const MENU_FILE_GAP: number = 5;/],
    ['MENU_FILE_PAD_X', '6', /const MENU_FILE_PAD_X: number = 6;/],
    ['MENU_FILE_PAD_Y', '2', /const MENU_FILE_PAD_Y: number = 2;/],
    ['MENU_FILE_LINE_HEIGHT', '17', /const MENU_FILE_LINE_HEIGHT: number = 17;/],
    ['MENU_FILE_SEPARATOR_X', '6', /const MENU_FILE_SEPARATOR_X: number = 6;/],
    ['MENU_FILE_SEPARATOR_Y', '2', /const MENU_FILE_SEPARATOR_Y: number = 2;/],
  ];
  for (const [name, expected, pattern] of fileConstants) {
    if (!pattern.test(menu)) {
      problems.push(`✗ 文件树 file profile 常量 ${name} 应为 ${expected}（Menu.module.css:252-308）`);
    }
  }
  if (!/export function DesktopMenuFileSeparator\(\) \{\s*Divider\(\)\.width\('100%'\)\.strokeWidth\(0\.5\)\.color\(\$r\('app\.color\.desktop_hairline_l2'\)\)\s*\.margin\(\{ left: MENU_FILE_SEPARATOR_X, right: MENU_FILE_SEPARATOR_X,\s*top: MENU_FILE_SEPARATOR_Y, bottom: MENU_FILE_SEPARATOR_Y \}\)\s*\}/.test(menu)) {
    problems.push('✗ 文件树 profile 分隔线应保持 0.5 border-l2 且 margin 2 6（Menu.module.css:272-274）');
  }
  if (!content.includes("if (this.separatorFullWidth) {\n          DesktopMenuFooterSeparator()\n        } else if (this.fileProfile) {\n          DesktopMenuFileSeparator()\n        } else {\n          DesktopMenuSeparator()\n        }")) {
    problems.push('✗ separators 未按 fullWidth / fileProfile 分流（普通菜单仍用 3 8，footer 用通栏 border-top）');
  }
  const footerSeparator = sliceOf(menu, 'export function DesktopMenuFooterSeparator()', '\n}');
  if (!footerSeparator ||
      !footerSeparator.includes("Divider().width('100%').strokeWidth(0.5).color($r('app.color.desktop_hairline_l2'))") ||
      !footerSeparator.includes('.margin({ top: 3, bottom: 3 })')) {
    problems.push('✗ footer 通栏分隔线应保持 0.5 border-l2 与上下 3vp、无水平缩进（Menu.module.css:164-171）');
  }
  if (!content.includes("if (this.fileProfile) {\n            DesktopPluginArtwork({ icon: this.leadingArtwork, artworkSize: MENU_FILE_ICON, allowFallback: false })\n          } else {\n            DesktopPluginArtwork({ icon: this.leadingArtwork, artworkSize: 14, allowFallback: false })\n          }")) {
    problems.push('✗ leadingArtwork 应随 fileProfile 切 12vp，普通菜单仍 14vp 且 allowFallback=false');
  }
  if (!menu.includes('@Prop focusVisible: boolean = false;') ||
      !menu.includes('@Prop fileFocusVisible: boolean = false;')) {
    problems.push('✗ DesktopMenuRow 必须保留显式键盘焦点可见态 focusVisible/fileFocusVisible（不得仅因 onFocus 高亮）');
  }
  const focusContent = sliceOf(menu, 'private focusContent(): void {', '\n  }');
  if (!focusContent || !focusContent.includes('if (!this.focused) { this.focused = true; }') ||
      focusContent.includes('this.fileProfile')) {
    problems.push('✗ onFocus 只记录 focused，不得按 fileProfile 分流；是否显示 focus-visible 填充只由显式键盘模态决定');
  }
  const tokens = texts.tokens || '';
  for (const [pattern, label] of [
    [/static readonly POINTER_MIN: number = 24;/, 'Sz.POINTER_MIN = 24'],
    [/static readonly MICRO: number = 11;/, 'Fs.MICRO = 11'],
    [/static readonly S: number = 8;/, 'Radius.S = 8'],
  ]) {
    if (!pattern.test(tokens)) {
      problems.push(`✗ Tokens.ets 缺少既有令牌 ${label}`);
    }
  }

  // ---- 选择型菜单可选 checked/badge（PermissionSelect.module.css:54-76）----
  if (!menu.includes('checked: boolean | undefined = undefined;')) {
    problems.push('✗ DesktopMenuRow 缺少可选 checked: boolean | undefined（选择菜单专用）');
  }
  if (!menu.includes('badge: ResourceStr | undefined = undefined;')) {
    problems.push('✗ DesktopMenuRow 缺少可选 badge: ResourceStr | undefined');
  }
  const selection = sliceOf(menu, 'class DesktopMenuSelectionAttribute', '\n}');
  if (!selection.includes('implements AttributeModifier<MenuItemAttribute>') ||
      !/if \(this\.checked !== undefined\) \{\s*instance\.accessibilitySelected\(this\.checked\);\s*\}/.test(selection)) {
    problems.push('✗ 选中语义必须在 checked 显式定义时才设置 accessibilitySelected（常规行保持默认语义）');
  }
  if (menu.split('.attributeModifier(new DesktopMenuSelectionAttribute(this.checked))').length - 1 !== 2) {
    problems.push('✗ MenuItem 的两条分支都必须接入 DesktopMenuSelectionAttribute');
  }
  if (menu.split('accessibilitySelected(').length - 1 !== 1 ||
      !selection.includes('accessibilitySelected(')) {
    problems.push('✗ accessibilitySelected 只允许在 DesktopMenuSelectionAttribute 内按 checked 条件写入一次');
  }
  if (!/if \(this\.checked === true\) \{[\s\S]*?\} else if \(this\.endIcon !== undefined\) \{/.test(content)) {
    problems.push('✗ checked=true 必须显示勾图标且与 endIcon 互斥（表观尾标不能双显示）');
  }
  const checkedIcon = sliceOf(content, 'if (this.checked === true) {', '} else if (this.endIcon !== undefined) {');
  if (!checkedIcon ||
      !checkedIcon.includes("Image($r('app.media.dsh_dock_check')).width(this.iconPx()).height(this.iconPx()).supportSvg2(true).draggable(false)") ||
      !checkedIcon.includes(".colorFilter($r('app.color.desktop_surface_label_primary'))") ||
      !checkedIcon.includes(".accessibilityLevel('no')")) {
    problems.push('✗ checked=true 未沿用 14vp 默认 / 12vp compact 勾图标与 label-primary 语义色');
  }
  // WebUI MenuRow.tsx:47 的右箭头与勾选共用 `.check { color: label-primary }`（Menu.module.css:335-338）。
  const endIcon = sliceOf(content, '} else if (this.endIcon !== undefined) {', '\n        }\n      }');
  if (!endIcon ||
      !endIcon.includes('Image(this.endIcon).width(this.iconPx()).height(this.iconPx()).supportSvg2(true).draggable(false)') ||
      !endIcon.includes(".colorFilter($r('app.color.desktop_surface_label_primary'))") ||
      !endIcon.includes(".accessibilityLevel('no')")) {
    problems.push('✗ endIcon 未沿用 14vp 默认 / 12vp compact 尾标与 label-primary 语义色（Menu.module.css:335-338 .check）');
  }
  if (content.split('Text(this.label)').length - 1 !== 1) {
    problems.push('✗ label 必须保持单份统一排版（badge 不得复制第二份 label 分支）');
  }
  if (!menu.includes("import { Fs, Radius, Sp, Sz } from 'appstate';") ||
      !content.includes('Row({ space: Sp.XS })')) {
    problems.push('✗ Auto badge 与 label 的 gap=4 必须取既有 Sp.XS 令牌');
  }
  const labelGroupEnd = '.layoutWeight(1).alignItems(VerticalAlign.Center)';
  const labelGroup = sliceOf(content, 'Row({ space: Sp.XS })', '}' + labelGroupEnd);
  if (!labelGroup) {
    problems.push('✗ 未找到 label/badge 统一排版分组（需保留 layoutWeight(1) 维持普通行度量）');
  } else {
    if (!labelGroup.includes('Text(this.label).flexShrink(1).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })') ||
        !labelGroup.includes('.fontSize(this.labelFontSize()).lineHeight(this.labelLineHeight()).fontWeight(400)') ||
        !labelGroup.includes('.fontColor(this.labelColor())')) {
      problems.push('✗ label/badge 分组未保持可收缩并按 fileProfile 切 11/17 或 13/20');
    }
    if (!labelGroup.includes('if (this.badge !== undefined) {')) {
      problems.push('✗ badge 必须保持可选分支（undefined 时不得新增节点影响普通行度量）');
    }
    if (!labelGroup.includes('Text(this.badge).fontSize(MENU_FONT_BADGE).lineHeight(MENU_LINE_BADGE).fontWeight(500).letterSpacing(0.2)') ||
        !labelGroup.includes(".fontColor($r('app.color.desktop_surface_label_tertiary'))") ||
        !labelGroup.includes('.maxLines(1).flexShrink(0)')) {
      problems.push('✗ Auto badge 不是 8/10/500 tertiary（MENU_FONT_BADGE / MENU_LINE_BADGE 令牌）');
    }
  }
  if (!/const MENU_FONT_BADGE: number = 8;/.test(menu) ||
      !/const MENU_LINE_BADGE: number = 10;/.test(menu)) {
    problems.push('✗ Auto badge 的局部字体令牌不是 8/10');
  }
  const shortcut = sliceOf(content, 'if (this.shortcutLabel.length > 0) {', 'if (this.checked === true) {');
  if (!shortcut ||
      !shortcut.includes(".fontColor($r('app.color.desktop_surface_label_caption'))") ||
      shortcut.includes('desktop_surface_label_tertiary') || shortcut.includes('desktop_surface_label_primary')) {
    problems.push('✗ shortcut 文字色必须取 desktop_surface_label_caption（Menu.module.css:323-327 .shortcut .shortcutKeys；不是 label-tertiary/primary）');
  }
  if (!content.includes('}.layoutWeight(1).alignItems(VerticalAlign.Center)')) {
    problems.push('✗ 未传 badge 的普通行 label 分组丢失原 layoutWeight(1) 行度量');
  }

  // ---- R262 file-actions 可选 artwork：默认空串不影响普通行；与 icon / reserveIcon 互斥；只走 DesktopPluginArtwork 14vp 无回退 ----
  if (!menu.includes("import { DesktopPluginArtwork } from './DesktopPluginArtwork';")) {
    problems.push('✗ missing DesktopPluginArtwork import for leadingArtwork');
  }
  if (!menu.includes("@Prop leadingArtwork: string = '';")) {
    problems.push('✗ leadingArtwork 默认必须为空串（普通行渲染路径不变）');
  }
  const iconBranch = content.indexOf('if (this.icon !== undefined) {');
  const artworkBranch = content.indexOf('} else if (this.leadingArtwork.length > 0) {');
  const reserveBranch = content.indexOf('} else if (this.reserveIcon) {');
  const artworkBody = sliceOf(content, '} else if (this.leadingArtwork.length > 0) {', '} else if (this.reserveIcon) {');
  if (artworkBranch < 0 || !artworkBody || !(iconBranch >= 0 && iconBranch < artworkBranch && artworkBranch < reserveBranch)) {
    problems.push('✗ leadingArtwork 必须位于 icon 之后、reserveIcon 之前的互斥分支');
  } else {
    if (!artworkBody.includes('DesktopPluginArtwork({ icon: this.leadingArtwork, artworkSize: 14, allowFallback: false })')) {
      problems.push('✗ leadingArtwork 必须走 DesktopPluginArtwork 14vp（普通菜单行）且 allowFallback=false');
    }
    if (!artworkBody.includes('DesktopPluginArtwork({ icon: this.leadingArtwork, artworkSize: MENU_FILE_ICON, allowFallback: false })')) {
      problems.push('✗ leadingArtwork 必须走 DesktopPluginArtwork 12vp（文件树 profile）且 allowFallback=false');
    }
    if (artworkBody.includes('Image(')) {
      problems.push('✗ leadingArtwork 不得直接用 Image 渲染');
    }
  }
  if (menu.includes('workspace_border')) {
    problems.push('✗ DesktopMenuList 仍残留 workspace_border');
  }

  // ---- R600/R603 侧栏会话菜单：返回行图标取 label-primary，footer 首行通栏、其余行内缩，内联首项去重 ----
  if (!menu.includes('primaryIcon: boolean = false;')) {
    problems.push('✗ 缺少 primaryIcon opt-in 开关（默认 false 不得改变普通行 menu-icon）');
  }
  const workspace = texts.workspace || '';
  if (!workspace) {
    problems.push(`✗ 缺少受检文件：${FILES.workspace}`);
  } else {
    if (workspace.split('primaryIcon: true,').length - 1 < 2) {
      problems.push('✗ 侧栏内联 / 侧卡返回行必须传 primaryIcon: true（原版返回图标带 .check 类取 label-primary）');
    }
    if (workspace.split('separatorBefore: slot.separatorBefore,\n            separatorFullWidth: slot.separatorFullWidth,').length - 1 !== 2) {
      problems.push('✗ 原生行与第三方行都必须消费排好的 separatorBefore / separatorFullWidth');
    }
    const rootMenu = sliceOf(workspace, 'private sidebarRootMenuPresentation(', '\n  private sidebarPluginMenuPresentation(');
    const pluginMenu = sliceOf(workspace, 'private sidebarPluginMenuPresentation(', '\n  private sidebarMenuRowWidth(');
    if (!rootMenu.includes('desktopMenuFooterStart(entry.footer,') ||
        !rootMenu.includes('slots.length - 1].footer') ||
        !rootMenu.includes('separatorBefore: footerStart || item.separatorBefore === true') ||
        !rootMenu.includes('separatorBefore: footerStart || plugin.separatorBefore === true') ||
        rootMenu.includes('desktopMenuRowSeparators(')) {
      problems.push('✗ 侧栏根菜单须在原有 slots 循环按前一项 footer 标量推导 footerStart 与分隔状态（不再做额外数组映射/多轮循环）');
    }
    if (!pluginMenu.includes('desktopMenuInlineSeparatorBefore(index, item.separatorBefore === true, inline)') ||
        !pluginMenu.includes('separatorBefore: desktopMenuInlineSeparatorBefore(')) {
      problems.push('✗ 侧开卡与内联子菜单都要传 inline 状态：宽窗侧开首项保留原 separatorBefore，窄窗 inline 才去重首项（对应原版 `.separator + .separator`）');
    }
    if (!workspace.includes('this.SidebarPluginMenuRows(serial, card.branch, card.inline)') ||
        !workspace.includes('this.SidebarPluginMenuRows(serial, this.sidebarInlineMenuBranch, true)') ||
        !workspace.includes('separatorBefore: row.separatorBefore,\n        focusRing: false,')) {
      problems.push('✗ SidebarPluginMenuRows 显式消费 card.inline 与内联分支 true，并按 row.separatorBefore 渲染');
    }
    if (!workspace.includes('slot.separatorBefore, slot.separatorFullWidth)') ||
        !workspace.includes('this.sidebarPluginRowKey(row.item, row.reserveIcon, row.separatorBefore)')) {
      problems.push('✗ RowKey 必须纳入生效后的 separatorBefore / separatorFullWidth，避免状态切换后 ForEach 复用旧行');
    }
  }
  const scalars = loadMenuScalars(menu);
  if (!scalars) {
    problems.push('✗ desktopMenuFooterStart / desktopMenuInlineSeparatorBefore 无法加载执行');
  } else {
    for (const [footer, previousFooter, expected] of
      [[true, false, true], [true, true, false], [false, false, false], [false, true, false]]) {
      let actual;
      try { actual = scalars.footerStart(footer, previousFooter); } catch (error) { actual = String(error); }
      if (actual !== expected) {
        problems.push(`✗ desktopMenuFooterStart(${footer}, ${previousFooter}) 期望 ${expected}，实得 ${actual}`);
      }
    }
    const inlineCases = [
      [0, true, true, false], [0, false, true, false], [1, true, true, true], [1, false, true, false],
      [0, true, false, true], [0, false, false, false], [1, true, false, true], [1, false, false, false],
    ];
    for (const [index, before, inline, expected] of inlineCases) {
      let actual;
      try { actual = scalars.inlineBefore(index, before, inline); } catch (error) { actual = String(error); }
      if (actual !== expected) {
        problems.push(`✗ desktopMenuInlineSeparatorBefore(${index}, ${before}, ${inline}) 期望 ${expected}，实得 ${actual}`);
      }
    }
    const iconCases = [
      [[], []],
      [[{ hasIcon: false }, { hasIcon: false }], [false, false]],
      [[{ hasIcon: true }, { hasIcon: false }], [true, true]],
      [[{ hasIcon: false }, { hasIcon: true }], [true, true]],
      [[{ hasIcon: false }, { hasIcon: true }, { hasIcon: false }], [true, true, true]],
      [[{ hasIcon: true }, { hasIcon: false, separatorBefore: true }, { hasIcon: false }], [true, false, false]],
      [[{ hasIcon: false, separatorBefore: true }, { hasIcon: true }], [true, true]],
      [[{ hasIcon: true, separatorBefore: true }, { hasIcon: false }], [true, true]],
      [[{ hasIcon: false }, { hasIcon: false, separatorBefore: true }, { hasIcon: true }], [false, true, true]],
    ];
    for (const [rows, expected] of iconCases) {
      let actual;
      try { actual = scalars.iconColumns(rows); } catch (error) { actual = String(error); }
      if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        problems.push(`✗ desktopMenuIconColumns(${JSON.stringify(rows)}) 期望 ${JSON.stringify(expected)}，实得 ${JSON.stringify(actual)}`);
      }
    }
  }
  return problems;
}

function loadMenuScalars(source) {
  const names = ['desktopMenuFooterStart', 'desktopMenuInlineSeparatorBefore', 'desktopMenuIconColumns'];
  const parts = [];
  for (const name of names) {
    const start = source.indexOf(`export function ${name}(`);
    const end = start < 0 ? -1 : source.indexOf('\n}', start);
    if (start < 0 || end < 0) return undefined;
    parts.push(source.slice(start, end + 2).replace(/^\s*export\s+/gm, ''));
  }
  try {
    const snippet = parts.join('\n');
    const js = typeof nodeModule.stripTypeScriptTypes === 'function'
      ? nodeModule.stripTypeScriptTypes(snippet)
      : snippet.replace(/:\s*(?:boolean|number|DesktopMenuIconColumnRow\[\]|boolean\[\])/g, '');
    return new Function(js + '\nreturn { footerStart: desktopMenuFooterStart, inlineBefore: desktopMenuInlineSeparatorBefore, iconColumns: desktopMenuIconColumns };')();
  } catch (error) {
    return undefined;
  }
}

function load() {
  const out = { menu: read(MENU_SOURCE) };
  for (const [key, rel] of Object.entries(FILES)) out[key] = read(rel);
  return out;
}

function setColor(jsonText, name, value) {
  const parsed = JSON.parse(jsonText);
  parsed.color = parsed.color.map((row) => (row.name === name ? { ...row, value } : row));
  return JSON.stringify(parsed, null, 2);
}

function dropColor(jsonText, name) {
  const parsed = JSON.parse(jsonText);
  parsed.color = parsed.color.filter((row) => row.name !== name);
  return JSON.stringify(parsed, null, 2);
}

const texts = load();
const problems = judge(texts);
if (problems.length) {
  for (const p of problems) console.error(p);
  process.exit(1);
}
console.log('PASS 共享菜单分隔线 / 分组标题 / 危险行语义色 / 禁用行 0.4 / checked-badge 行度量');

if (process.argv.includes('--self-test')) {
  const mutations = [
    ['menu', (t) => t.replace(
      "Divider().width('100%').strokeWidth(0.5).color($r('app.color.desktop_hairline_l2'))",
      "Divider().width('100%').strokeWidth(0.5).color($r('app.color.workspace_border'))"), /分隔线颜色/],
    ['menu', (t) => t.replace(
      "Divider().width('100%').strokeWidth(0.5)",
      "Divider().width('100%').strokeWidth(1)"), /分隔线高度/],
    ['menu', (t) => t.replace(
      '.margin({ left: 8, right: 8, top: 3, bottom: 3 })',
      '.margin({ left: 8, right: 8, top: 4, bottom: 3 })'), /分隔线 margin/],
    ['menu', (t) => t.replace(
      'padding({ left: 7, right: 7, top: 4, bottom: 2 })',
      'padding({ left: 8, right: 8, top: 5, bottom: 2 })'), /分组标题 padding/],
    ['menu', (t) => t.replace('.lineHeight(16).fontWeight(500)', '.lineHeight(15).fontWeight(500)'), /分组标题行高/],
    ['menu', (t) => t.replace('.lineHeight(16).fontWeight(500)', '.lineHeight(16).fontWeight(400)'), /分组标题字重/],
    ['menu', (t) => t.replace(
      "Text(text).width('100%').fontSize(Fs.MICRO).lineHeight(16).fontWeight(500)\n    .fontColor($r('sys.color.font_tertiary'))",
      "Text(text).width('100%').fontSize(Fs.MICRO).lineHeight(16).fontWeight(500)\n    .fontColor($r('sys.color.font_secondary'))"), /分组标题颜色/],
    ['menu', (t) => t.replace(
      "if (this.danger) { return $r('app.color.desktop_state_error_primary'); }",
      "if (this.danger) { return $r('app.color.workspace_status_error'); }"), /危险行文字色/],
    ['menu', (t) => t.replace(
      "return this.fileProfile ? $r('app.color.desktop_surface_label_primary') : $r('sys.color.font_primary');",
      "return this.fileProfile ? $r('sys.color.font_secondary') : $r('sys.color.font_primary');"),
      /文件树 profile idle 文字色/],
    ['menu', (t) => t.replace(
      ".colorFilter($r('app.color.desktop_state_error_primary'))",
      ".fillColor($r('app.color.desktop_state_error_primary'))"), /危险行图标/],
    ['menu', (t) => t.replace(
      ".colorFilter(this.primaryIcon ? $r('app.color.desktop_surface_label_primary') :\n                $r('app.color.desktop_menu_icon'))", ''), /常规行图标/],
    ['menu', (t) => t.replace(
      ".colorFilter(this.primaryIcon ? $r('app.color.desktop_surface_label_primary') :\n                $r('app.color.desktop_menu_icon'))",
      ".fillColor($r('app.color.desktop_menu_icon'))"), /常规行图标/],
    ['menu', (t) => t.replace(
      ".colorFilter(this.primaryIcon ? $r('app.color.desktop_surface_label_primary') :\n                $r('app.color.desktop_menu_icon'))",
      ".colorFilter($r('app.color.desktop_menu_icon'))"), /常规行图标/],
    ['menu', (t) => t.replace(
      "$r('app.color.desktop_surface_label_primary') :\n                $r('app.color.desktop_menu_icon')",
      "$r('app.color.desktop_menu_icon') :\n                $r('app.color.desktop_menu_icon')"), /常规行图标/],
    ['menu', (t) => t.replace(
      'return footer && !previousFooter;', 'return footer;'), /desktopMenuFooterStart\(true, true\)/],
    ['menu', (t) => t.replace(
      'return footer && !previousFooter;', 'return footer && previousFooter;'), /desktopMenuFooterStart\(true, false\)/],
    ['menu', (t) => t.replace(
      'return separatorBefore && (!inline || index > 0);', 'return separatorBefore;'), /desktopMenuInlineSeparatorBefore\(0, true, true\)/],
    ['menu', (t) => t.replace(
      'return separatorBefore && (!inline || index > 0);', 'return separatorBefore && index > 0;'), /desktopMenuInlineSeparatorBefore\(0, true, false\)/],
    ['workspace', (t) => t.replace(
      'separatorBefore: footerStart || plugin.separatorBefore === true',
      'separatorBefore: plugin.separatorBefore === true'), /slots 循环/],
    ['workspace', (t) => t.replace(
      'desktopMenuInlineSeparatorBefore(index, item.separatorBefore === true, inline)',
      'item.separatorBefore === true'), /内联子菜单/],
    ['workspace', (t) => t.replace(
      'desktopMenuInlineSeparatorBefore(index, item.separatorBefore === true, inline)',
      'desktopMenuInlineSeparatorBefore(index, item.separatorBefore === true, true)'), /内联子菜单/],
    ['workspace', (t) => t.replace(
      'this.SidebarPluginMenuRows(serial, card.branch, card.inline)',
      'this.SidebarPluginMenuRows(serial, card.branch, true)'), /SidebarPluginMenuRows/],
    ['workspace', (t) => t.replace(
      'this.SidebarPluginMenuRows(serial, this.sidebarInlineMenuBranch, true)',
      'this.SidebarPluginMenuRows(serial, this.sidebarInlineMenuBranch, false)'), /SidebarPluginMenuRows/],
    ['workspace', (t) => t.replace('primaryIcon: true,\n', ''), /primaryIcon: true/],
    ['workspace', (t) => t.replace(
      'separatorBefore: row.separatorBefore,\n        focusRing: false,',
      'separatorBefore: row.item.separatorBefore,\n        focusRing: false,'), /SidebarPluginMenuRows/],
    ['workspace', (t) => t.replace(
      'slot.separatorBefore, slot.separatorFullWidth)',
      'slot.separatorBefore)'), /RowKey/],
    ['menu', (t) => t.replace(
      "Image(this.endIcon).width(this.iconPx()).height(this.iconPx()).supportSvg2(true).draggable(false)\n            .colorFilter($r('app.color.desktop_surface_label_primary'))",
      "Image(this.endIcon).width(this.iconPx()).height(this.iconPx()).supportSvg2(true).draggable(false)"), /endIcon/],
    ['menu', (t) => t.replace(
      "Image(this.endIcon).width(this.iconPx()).height(this.iconPx()).supportSvg2(true).draggable(false)\n            .colorFilter($r('app.color.desktop_surface_label_primary'))",
      "Image(this.endIcon).width(this.iconPx()).height(this.iconPx()).supportSvg2(true).draggable(false)\n            .colorFilter($r('app.color.desktop_surface_label_tertiary'))"), /endIcon/],
    ['menu', (t) => t.replace(
      ".colorFilter($r('app.color.desktop_state_error_primary'))", ''), /危险行图标/],
    ['menu', (t) => t.replace(
      "Image(this.dangerIcon !== undefined ? this.dangerIcon : this.icon)",
      'Image(this.icon)'), /dangerIcon/],
    ['menu', (t) => t.replace(
      'const MENU_FILE_ROW_HEIGHT: number = Sz.POINTER_MIN;',
      'const MENU_FILE_ROW_HEIGHT: number = 22;'), /MENU_FILE_ROW_HEIGHT/],
    ['menu', (t) => t.replace(
      'minHeight: this.fileProfile ? MENU_FILE_ROW_HEIGHT : 34',
      'minHeight: this.fileProfile ? MENU_FILE_ROW_HEIGHT : 32'), /minHeight/],
    ['menu', (t) => t.replace(
      '{ left: 8, right: 8, top: 6, bottom: 6 })',
      '{ left: 8, right: 8, top: 5, bottom: 6 })'), /padding 不是 6 8/],
    ['menu', (t) => t.replace(
      'return this.fileProfile ? MENU_FILE_RADIUS : Radius.M;',
      'return this.fileProfile ? MENU_FILE_RADIUS : Radius.S;'), /圆角/],
    ['menu', (t) => t.replace(
      'return this.fileProfile ? Fs.MICRO : Fs.COMPACT;',
      'return this.fileProfile ? Fs.MICRO : Fs.CAPTION;'), /行文字|行度量/],
    ['menu', (t) => t.replace(
      "$r('app.color.desktop_surface_hover_danger') : $r('app.color.desktop_surface_hover')",
      "$r('app.color.desktop_surface_hover') : $r('app.color.desktop_surface_hover')"), /hover wash|hover\/focus wash/],
    ['menu', (t) => t.replace('      .opacity(this.rowEnabled ? 1 : 0.4)\n', ''), /禁用透明度/],
    ['menu', (t) => t.replace('this.rowEnabled ? 1 : 0.4', 'this.rowEnabled ? 1 : 0.45'), /禁用透明度/],
    ['menu', (t) => t.replace(
      'const active: boolean = this.rowEnabled && (this.hovered || (this.focused && (this.focusVisible || this.fileFocusVisible)));',
      'const active: boolean = (this.hovered || (this.focused && (this.focusVisible || this.fileFocusVisible)));'),
      /未并入 rowEnabled|绕过 rowEnabled/],
    ['menu', (t) => t.replace(
      'const active: boolean = this.rowEnabled && (this.hovered || (this.focused && (this.focusVisible || this.fileFocusVisible)));',
      'const active: boolean = this.rowEnabled && (this.hovered || this.focused);'),
      /focus-visible|键盘可见态/],
    ['menu', (t) => t.replace(
      'if (!this.focused) { this.focused = true; }',
      'if (this.fileProfile && !this.focused) { this.focused = true; }'), /onFocus/],
    ['menu', (t) => t.replace(
      ".fontColor($r('app.color.desktop_surface_label_caption'))",
      ".fontColor($r('app.color.desktop_surface_label_tertiary'))"), /shortcut/],
    ['menu', (t) => t.replace(
      ".fontColor($r('app.color.desktop_surface_label_caption'))", ''), /shortcut/],
    ['baseColor', (t) => setColor(t, 'desktop_surface_label_caption', '#000000'), /base desktop_surface_label_caption/],
    ['darkColor', (t) => setColor(t, 'desktop_surface_label_caption', '#FFFFFF'), /dark desktop_surface_label_caption/],
    ['menu', (t) => t.replace('MENU_FILE_GAP: number = 5;', 'MENU_FILE_GAP: number = 6;'), /MENU_FILE_GAP/],
    ['menu', (t) => t.replace('MENU_FILE_PAD_X: number = 6;', 'MENU_FILE_PAD_X: number = 5;'), /MENU_FILE_PAD_X/],
    ['menu', (t) => t.replace('MENU_FILE_PAD_Y: number = 2;', 'MENU_FILE_PAD_Y: number = 3;'), /MENU_FILE_PAD_Y/],
    ['menu', (t) => t.replace('MENU_FILE_LINE_HEIGHT: number = 17;', 'MENU_FILE_LINE_HEIGHT: number = 18;'), /MENU_FILE_LINE_HEIGHT/],
    ['menu', (t) => t.replace('MENU_FILE_RADIUS: number = Radius.S;', 'MENU_FILE_RADIUS: number = Radius.M;'), /MENU_FILE_RADIUS/],
    ['menu', (t) => t.replace('MENU_FILE_ICON: number = 12;', 'MENU_FILE_ICON: number = 13;'), /MENU_FILE_ICON/],
    ['menu', (t) => t.replace('MENU_FILE_SEPARATOR_X: number = 6;', 'MENU_FILE_SEPARATOR_X: number = 8;'), /MENU_FILE_SEPARATOR_X/],
    ['menu', (t) => t.replace(
      "      .opacity(this.rowEnabled ? 1 : 0.4)\n    }.width('100%')",
      "    }.width('100%').opacity(this.rowEnabled ? 1 : 0.4)"), /hairline|内容 Row/],
    ['menu', (t) => t.replace(
      '.enabled(this.rowEnabled)\n        .borderRadius(this.rowRadius())\n        // WebUI `focus.css:2-13`',
      '.enabled(true)\n        .borderRadius(this.rowRadius())\n        // WebUI `focus.css:2-13`'), /原生禁用态/],
    ['menu', (t) => t.replace(
      'this.onChoose(); })\n    }', 'void 0; })\n    }'), /onChoose/],
    ['menu', (t) => t.replace('focusBox({ strokeWidth: LengthMetrics.vp(0) })', ''), /焦点框/],
    ['menu', (t) => t.replace(
      'checked: boolean | undefined = undefined;', 'checked: boolean = false;'), /可选 checked/],
    ['menu', (t) => t.replace(
      'badge: ResourceStr | undefined = undefined;', 'badge?: ResourceStr;'), /可选 badge/],
    ['menu', (t) => t.replace(
      'if (this.checked !== undefined) {\n      instance.accessibilitySelected(this.checked);\n    }',
      'instance.accessibilitySelected(this.checked === true);'), /选中语义/],
    ['menu', (t) => t.replace(
      '        .attributeModifier(new DesktopMenuSelectionAttribute(this.checked))\n', ''),
      /DesktopMenuSelectionAttribute/],
    ['menu', (t) => t.replace(
      ".colorFilter($r('app.color.desktop_surface_label_primary'))\n            .accessibilityLevel('no')",
      ".colorFilter($r('app.color.desktop_surface_label_tertiary'))\n            .accessibilityLevel('no')"), /勾图标/],
    ['menu', (t) => t.replace(
      '        } else if (this.endIcon !== undefined) {', '        }\n        if (this.endIcon !== undefined) {'), /双显示/],
    ['menu', (t) => t.replace('Row({ space: Sp.XS })', 'Row({ space: 6 })'), /Sp\.XS/],
    ['menu', (t) => t.replace(
      'Text(this.badge).fontSize(MENU_FONT_BADGE).lineHeight(MENU_LINE_BADGE).fontWeight(500).letterSpacing(0.2)',
      'Text(this.badge).fontSize(MENU_FONT_BADGE).lineHeight(MENU_LINE_BADGE).fontWeight(600).letterSpacing(0.2)'), /8\/10\/500/],
    ['menu', (t) => t.replace(
      'Text(this.label).flexShrink(1).maxLines(1)', 'Text(this.label).layoutWeight(1).maxLines(1)'), /可收缩/],
    ['menu', (t) => t.replace(
      '}.layoutWeight(1).alignItems(VerticalAlign.Center)', '}.alignItems(VerticalAlign.Center)'), /普通行 label 分组/],
    ['menu', (t) => t.replace(
      'if (this.badge !== undefined) {', 'if (true) {'), /badge 必须保持可选分支/],
    ['menu', (t) => t.replace(
      'Text(this.label).flexShrink(1)', 'Text(this.label).flexShrink(1) Text(this.label)'), /单份统一排版/],
    ['menu', (t) => t.replace("@Prop leadingArtwork: string = '';", ''), /leadingArtwork 默认/],
    ['menu', (t) => t.replace('allowFallback: false', 'allowFallback: true'), /leadingArtwork 必须走/],
    ['menu', (t) => t.replace('artworkSize: 14', 'artworkSize: 16'), /leadingArtwork 必须走/],
    ['menu', (t) => t.replace(
      '        } else if (this.leadingArtwork.length > 0) {',
      '        } else if (false) {'), /leadingArtwork 必须位于/],
    ['baseColor', (t) => setColor(t, 'desktop_state_error_primary', '#B33232'), /base desktop_state_error_primary/],
    ['darkColor', (t) => setColor(t, 'desktop_state_error_primary', '#FF9794'), /dark desktop_state_error_primary/],
    ['baseColor', (t) => setColor(t, 'desktop_hairline_l2', '#33FFFFFF'), /base desktop_hairline_l2/],
    ['darkColor', (t) => setColor(t, 'desktop_hairline_l2', '#0FFFFFFF'), /dark desktop_hairline_l2/],
    ['baseSurface', (t) => setColor(t, 'desktop_surface_hover_danger', '#0F263148'), /base desktop_surface_hover_danger/],
    ['darkSurface', (t) => setColor(t, 'desktop_surface_hover_danger', '#14FFFFFF'), /dark desktop_surface_hover_danger/],
    ['baseSurface', (t) => setColor(t, 'desktop_menu_icon', '#000000'), /base desktop_menu_icon/],
    ['darkSurface', (t) => setColor(t, 'desktop_menu_icon', '#FFFFFF'), /dark desktop_menu_icon/],
    ['baseSurface', (t) => setColor(t, 'desktop_surface_label_primary', '#000000'), /base desktop_surface_label_primary/],
    ['darkSurface', (t) => setColor(t, 'desktop_surface_label_primary', '#FFFFFF'), /dark desktop_surface_label_primary/],
    ['darkColor', (t) => dropColor(t, 'desktop_state_error_primary'), /dark desktop_state_error_primary.*缺失/],
    ['darkSurface', (t) => dropColor(t, 'desktop_surface_hover'), /dark desktop_surface_hover /],
    ['menu', (t) => t.replace("Row().width(this.iconPx()).height(this.iconPx()).accessibilityLevel('no')",
      "Row().width(14).height(14).accessibilityLevel('no')"), /reserveIcon|iconPx/],
    ['menu', (t) => t.replace('Image(this.icon).width(this.iconPx()).height(this.iconPx())',
      'Image(this.icon).width(14).height(14)'), /常规行图标|iconPx/],
    ['menu', (t) => t.replace('hasIcon = hasIcon || row.hasIcon;', 'hasIcon = row.hasIcon;'), /desktopMenuIconColumns/],
    ['menu', (t) => t.replace('if (index === 0 || row.separatorBefore === true) {',
      'if (row.separatorBefore === true) {'), /desktopMenuIconColumns/],
    ['menu', (t) => t.replace('if (index === 0 || row.separatorBefore === true) {',
      'if (index === 0) {'), /desktopMenuIconColumns/],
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
