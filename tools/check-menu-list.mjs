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
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MENU_SOURCE = 'entry/src/main/ets/desktop/DesktopMenuList.ets';
const FILES = {
  baseColor: 'entry/src/main/resources/base/element/color.json',
  darkColor: 'entry/src/main/resources/dark/element/color.json',
  baseSurface: 'entry/src/main/resources/base/element/desktop_surface_tokens.json',
  darkSurface: 'entry/src/main/resources/dark/element/desktop_surface_tokens.json',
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
  if (!/\.fontColor\(this\.danger \? \$r\('app\.color\.desktop_state_error_primary'\) : \$r\('sys\.color\.font_primary'\)\)/.test(menu)) {
    problems.push('✗ 危险行文字色未取 state-error-primary（desktop_state_error_primary，Menu.module.css:352-354）');
  }
  if (menu.includes('workspace_status_error')) {
    problems.push('✗ DesktopMenuList 仍残留语义不匹配的 workspace_status_error');
  }
  const dangerIcon = sliceOf(menu, 'if (this.danger) {', '} else {');
  if (!dangerIcon) {
    problems.push('✗ 未找到危险行图标分支');
  } else {
    if (!dangerIcon.includes('Image(this.dangerIcon !== undefined ? this.dangerIcon : this.icon)')) {
      problems.push('✗ 危险行图标未保留 dangerIcon 回退');
    }
    if (!dangerIcon.includes(".colorFilter($r('app.color.desktop_state_error_primary'))")) {
      problems.push('✗ 危险行图标未用 colorFilter 取 state-error-primary（Menu.module.css:356-358）');
    }
    if (!/\.width\(14\)\.height\(14\)\.supportSvg2\(true\)\.draggable\(false\)/.test(dangerIcon)) {
      problems.push('✗ 危险行图标度量不是 14×14（Menu.module.css:284-298）');
    }
    if (!dangerIcon.includes(".accessibilityLevel('no')")) {
      problems.push('✗ 危险行图标丢失 accessibilityLevel(no)');
    }
    if (dangerIcon.includes('.fillColor(')) {
      problems.push('✗ 描线危险图标不得用 fillColor（会涂成实心剪影）');
    }
  }

  // ---- 禁用行：自绘内容 Row 显式 0.4，hover wash 只在启用行挂（Menu.module.css:278-282）----
  const contentStart = menu.indexOf('private Content()');
  const buildStart = menu.indexOf('\n  build()');
  const content = contentStart < 0 || buildStart < 0 ? '' : menu.slice(contentStart, buildStart);
  const rowChain = sliceOf(content, 'Row({ space: 6 })', "}.width('100%')");
  if (!content || !rowChain) {
    problems.push('✗ 未找到 DesktopMenuRow.Content 的自绘内容 Row');
  } else {
    if (!rowChain.includes('.opacity(this.rowEnabled ? 1 : 0.4)')) {
      problems.push('✗ 自绘内容 Row 未显式取 0.4 禁用透明度（Menu.module.css:278-282，禁用文字/图标不得像可点）');
    }
    if (rowChain.includes('0.45')) {
      problems.push('✗ 自绘内容 Row 禁用透明度退回 0.45（WebUI 为 0.4）');
    }
    if (!rowChain.includes('.backgroundColor(this.rowEnabled && this.hovered ?')) {
      problems.push('✗ 行 hover wash 未并入 rowEnabled（Menu.module.css :hover 排除 disabled / aria-disabled）');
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
  if (!/\.enabled\(this\.rowEnabled\)/.test(menu) || menu.split('.enabled(this.rowEnabled)').length - 1 !== 2) {
    problems.push('✗ MenuItem 的两条分支都必须保留 .enabled(this.rowEnabled) 原生禁用态');
  }
  if (menu.split('.onChange((_selected: boolean): void => { this.onChoose(); })').length - 1 !== 2) {
    problems.push('✗ MenuItem 保留的 onChoose 变更回调缺失（两条分支都不得改动）');
  }

  // ---- 既有行度量不回退（审计 §二.6；Menu.module.css:204-238,288-302）----
  if (!menu.includes('Row({ space: 6 })')) {
    problems.push('✗ 行度量回退：未找到 Row({ space: 6 })');
  }
  if (!menu.includes('.width(\'100%\').constraintSize({ minHeight: 34 }).alignItems(VerticalAlign.Center)')) {
    problems.push('✗ 行度量回退：minHeight 不是 34');
  }
  if (!/\.padding\(\{\s*left:\s*8,\s*right:\s*8,\s*top:\s*6,\s*bottom:\s*6\s*\}\)/.test(menu)) {
    problems.push('✗ 行度量回退：padding 不是 6 8');
  }
  if (!menu.includes('.borderRadius(Radius.M)')) {
    problems.push('✗ 行度量回退：圆角不是 Radius.M（12）');
  }
  if (!menu.includes('.fontSize(Fs.COMPACT).lineHeight(20).fontWeight(400)')) {
    problems.push('✗ 行度量回退：行文字不是 13/20/400');
  }
  if (!menu.includes(".backgroundColor(this.rowEnabled && this.hovered ?") ||
      !menu.includes("$r('app.color.desktop_surface_hover_danger') : $r('app.color.desktop_surface_hover')")) {
    problems.push('✗ 行 hover wash 回退：危险/普通行底令牌缺失或未并入 rowEnabled');
  }
  if (!menu.includes('focusBox({ strokeWidth: LengthMetrics.vp(0) })')) {
    problems.push('✗ 指针菜单隐藏焦点框行为回退');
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
      !checkedIcon.includes("Image($r('app.media.dsh_dock_check')).width(14).height(14).supportSvg2(true).draggable(false)") ||
      !checkedIcon.includes(".colorFilter($r('app.color.desktop_surface_label_primary'))") ||
      !checkedIcon.includes(".accessibilityLevel('no')")) {
    problems.push('✗ checked=true 未沿用 14vp 勾图标与 label-primary 语义色');
  }
  if (content.split('Text(this.label)').length - 1 !== 1) {
    problems.push('✗ label 必须保持单份统一排版（badge 不得复制第二份 label 分支）');
  }
  if (!menu.includes("import { Fs, Radius, Sp } from 'appstate';") ||
      !content.includes('Row({ space: Sp.XS })')) {
    problems.push('✗ Auto badge 与 label 的 gap=4 必须取既有 Sp.XS 令牌');
  }
  const labelGroupEnd = '.layoutWeight(1).alignItems(VerticalAlign.Center)';
  const labelGroup = sliceOf(content, 'Row({ space: Sp.XS })', '}' + labelGroupEnd);
  if (!labelGroup) {
    problems.push('✗ 未找到 label/badge 统一排版分组（需保留 layoutWeight(1) 维持普通行度量）');
  } else {
    if (!labelGroup.includes('Text(this.label).flexShrink(1).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })') ||
        !labelGroup.includes('.fontSize(Fs.COMPACT).lineHeight(20).fontWeight(400)')) {
      problems.push('✗ label/badge 分组未保持 label 13/20/400 且可收缩');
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
      problems.push('✗ leadingArtwork 必须走 DesktopPluginArtwork 14vp 且 allowFallback=false');
    }
    if (artworkBody.includes('Image(')) {
      problems.push('✗ leadingArtwork 不得直接用 Image 渲染');
    }
  }
  if (menu.includes('workspace_border')) {
    problems.push('✗ DesktopMenuList 仍残留 workspace_border');
  }
  return problems;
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
      "$r('app.color.desktop_state_error_primary') : $r('sys.color.font_primary')",
      "$r('app.color.workspace_status_error') : $r('sys.color.font_primary')"), /危险行文字色/],
    ['menu', (t) => t.replace(
      ".colorFilter($r('app.color.desktop_state_error_primary'))",
      ".fillColor($r('app.color.desktop_state_error_primary'))"), /危险行图标/],
    ['menu', (t) => t.replace(
      ".colorFilter($r('app.color.desktop_state_error_primary'))", ''), /危险行图标/],
    ['menu', (t) => t.replace(
      "Image(this.dangerIcon !== undefined ? this.dangerIcon : this.icon)",
      'Image(this.icon)'), /dangerIcon/],
    ['menu', (t) => t.replace("constraintSize({ minHeight: 34 })", "constraintSize({ minHeight: 32 })"), /minHeight/],
    ['menu', (t) => t.replace(
      'padding({ left: 8, right: 8, top: 6, bottom: 6 })',
      'padding({ left: 8, right: 8, top: 5, bottom: 6 })'), /padding 不是 6 8/],
    ['menu', (t) => t.replace(/\.borderRadius\(Radius\.M\)/g, '.borderRadius(Radius.S)'), /圆角/],
    ['menu', (t) => t.replace('.fontSize(Fs.COMPACT).lineHeight(20).fontWeight(400)', '.fontSize(Fs.MICRO).lineHeight(20).fontWeight(400)'), /行文字/],
    ['menu', (t) => t.replace(
      "$r('app.color.desktop_surface_hover_danger') : $r('app.color.desktop_surface_hover')",
      "$r('app.color.desktop_surface_hover') : $r('app.color.desktop_surface_hover')"), /hover wash/],
    ['menu', (t) => t.replace('      .opacity(this.rowEnabled ? 1 : 0.4)\n', ''), /禁用透明度/],
    ['menu', (t) => t.replace('this.rowEnabled ? 1 : 0.4', 'this.rowEnabled ? 1 : 0.45'), /禁用透明度/],
    ['menu', (t) => t.replace(
      '.backgroundColor(this.rowEnabled && this.hovered ?',
      '.backgroundColor(this.hovered ?'), /未并入 rowEnabled|绕过 rowEnabled/],
    ['menu', (t) => t.replace(
      "      .opacity(this.rowEnabled ? 1 : 0.4)\n    }.width('100%')",
      "    }.width('100%').opacity(this.rowEnabled ? 1 : 0.4)"), /hairline|内容 Row/],
    ['menu', (t) => t.replace(
      '.enabled(this.rowEnabled)\n        .borderRadius(Radius.M)\n        // WebUI `focus.css:2-13`',
      '.enabled(true)\n        .borderRadius(Radius.M)\n        // WebUI `focus.css:2-13`'), /原生禁用态/],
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
      '        } else if (this.leadingArtwork.length > 0) {\n          DesktopPluginArtwork({ icon: this.leadingArtwork, artworkSize: 14, allowFallback: false })\n        } else if (this.reserveIcon) {',
      '        } else if (this.reserveIcon) {'), /leadingArtwork 必须位于/],
    ['baseColor', (t) => setColor(t, 'desktop_state_error_primary', '#B33232'), /base desktop_state_error_primary/],
    ['darkColor', (t) => setColor(t, 'desktop_state_error_primary', '#FF9794'), /dark desktop_state_error_primary/],
    ['baseColor', (t) => setColor(t, 'desktop_hairline_l2', '#33FFFFFF'), /base desktop_hairline_l2/],
    ['darkColor', (t) => setColor(t, 'desktop_hairline_l2', '#0FFFFFFF'), /dark desktop_hairline_l2/],
    ['baseSurface', (t) => setColor(t, 'desktop_surface_hover_danger', '#0F263148'), /base desktop_surface_hover_danger/],
    ['darkSurface', (t) => setColor(t, 'desktop_surface_hover_danger', '#14FFFFFF'), /dark desktop_surface_hover_danger/],
    ['darkColor', (t) => dropColor(t, 'desktop_state_error_primary'), /dark desktop_state_error_primary.*缺失/],
    ['darkSurface', (t) => dropColor(t, 'desktop_surface_hover'), /dark desktop_surface_hover /],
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