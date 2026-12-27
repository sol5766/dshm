#!/usr/bin/env node
/**
 * 门禁：文件面板（DesktopFilesPane）表面令牌与文件树交互态 1:1。
 *
 * WebUI 真源（随包核心 0.3.0-rc.2+dshm.40）：
 * - FilesBody.module.css:45/157   pane 左边 / header 底边 0.5px border-l3（desktop_chrome_divider）
 * - FilesBody.module.css:300-314  .searchField 底色 bg-layer-1、0.5px border-l4、聚焦 state-business-primary
 * - FilesBody.module.css:100-112  .push/.overlay 底色 bg-layer-1、圆角 16、描边 light-dark(l2, l3)
 * - FileTree.module.css:57-70     .row:hover interactive-bg-hover、.current/.current:hover interactive-bg-active
 * - FileTree.module.css:90-94     .hidden label-secondary；:96-101 .other label-tertiary（不可打开行优先）
 * - FileTree.module.css:117-119   .match state-business-primary
 * 以及已对齐度量不得回退（header 38/padding 16·6、搜索条 42 / 搜索框 30、行高 30、缩进 22、卡片圆角 16 等）。
 *
 * 用法：
 *   node tools/check-files-pane.mjs
 *   node tools/check-files-pane.mjs --self-test
 *
 * 退出码：0 通过；1 判定失败；2 --self-test 有变异体没判红。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PANE = 'entry/src/main/ets/desktop/DesktopFilesPane.ets';
const BASE_DIR = 'entry/src/main/resources/base/element';
const DARK_DIR = 'entry/src/main/resources/dark/element';

const norm = (text) => text.replace(/\r\n/g, '\n');

/** 取两个锚点之间的片段（含起点，不含终点）；锚点缺失时返回空串，由调用方判问题。 */
export function sliceRegion(text, startAnchor, endAnchor) {
  const start = text.indexOf(startAnchor);
  if (start < 0) return '';
  const end = text.indexOf(endAnchor, start + startAnchor.length);
  return end < 0 ? '' : text.slice(start, end);
}

function colorMap(files, dir) {
  const map = new Map();
  for (const name of files) {
    const text = src[join(dir, name)];
    if (text === undefined) continue;
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (_) {
      continue;
    }
    const rows = parsed && Array.isArray(parsed.color) ? parsed.color : [];
    for (const row of rows) {
      if (row && typeof row.name === 'string' && typeof row.value === 'string') {
        map.set(row.name, row.value.toUpperCase());
      }
    }
  }
  return map;
}

let src = {};

function readSource(root) {
  const files = {};
  const panePath = join(root, PANE);
  files[PANE] = existsSync(panePath) ? norm(readFileSync(panePath, 'utf8')) : '';
  const colorFiles = ['color.json', 'desktop_surface_tokens.json'];
  for (const dir of [BASE_DIR, DARK_DIR]) {
    for (const name of colorFiles) {
      const abs = join(root, dir, name);
      files[join(dir, name)] = existsSync(abs) ? readFileSync(abs, 'utf8') : '';
    }
  }
  return files;
}

/** 断言工具：缺失即记录问题并返回 false。 */
function expect(problems, regionName, text, re, desc) {
  if (!re.test(text)) {
    problems.push(`✗ ${regionName}：${desc}`);
    return false;
  }
  return true;
}

export function judge(files) {
  src = files;
  const problems = [];
  const pane = files[PANE] ?? '';
  if (pane.trim() === '') {
    return ['✗ 找不到 ' + PANE];
  }

  // 一、令牌资源取值（防错误值 / 缺令牌）
  const base = colorMap(['color.json', 'desktop_surface_tokens.json'], BASE_DIR);
  const dark = colorMap(['color.json', 'desktop_surface_tokens.json'], DARK_DIR);
  const tokens = [
    ['desktop_state_business_primary', '#4176E6', '#7AAAFF'],
    ['desktop_surface_layer1', '#FFFFFF', '#232324'],
    ['desktop_surface_hover', '#0F263148', '#14FFFFFF'],
    ['desktop_surface_active', '#1A263148', '#24FFFFFF'],
    ['desktop_hairline_l2', '#1A000000', '#1FFFFFFF'],
    ['desktop_hairline_l3', '#1F000000', '#29FFFFFF'],
    ['desktop_hairline_l4', '#29000000', '#33FFFFFF'],
    ['desktop_chrome_divider', '#1F000000', '#29FFFFFF'],
  ];
  for (const [name, baseValue, darkValue] of tokens) {
    if (base.get(name) !== baseValue) {
      problems.push(`✗ 颜色令牌 ${name} 亮色应为 ${baseValue}，实为 ${base.get(name) ?? '缺失'}`);
    }
    if (dark.get(name) !== darkValue) {
      problems.push(`✗ 颜色令牌 ${name} 暗色应为 ${darkValue}，实为 ${dark.get(name) ?? '缺失'}`);
    }
  }

  // 二、WebUI 已对齐度量不回退
  const regions = {
    searchBar: sliceRegion(pane, 'private SearchBar()', 'private EmptyHintPopup()'),
    decoration: sliceRegion(pane, 'private FileLineDecoration(', 'private FileLine('),
    fileLine: sliceRegion(pane, 'private FileLine(', 'private FileNote('),
    fileNote: sliceRegion(pane, 'private FileNote(', 'private noteLabel('),
    navContents: sliceRegion(pane, 'private FileNavigatorContents()', 'private PreviewNavigatorResize()'),
    previewNav: sliceRegion(pane, 'private PreviewWithNavigator()', 'build()'),
    build: pane.slice(pane.indexOf('build() {')),
    helpers: sliceRegion(pane, 'private fileRowInk(', 'private FileLineDecoration('),
    strokeHelper: sliceRegion(pane, 'private isDarkTheme()', 'private PreviewWithNavigator()'),
  };
  if (regions.searchBar === '') problems.push('✗ 找不到 SearchBar 构建区');
  if (regions.decoration === '') problems.push('✗ 找不到 FileLineDecoration 构建区');
  if (regions.fileLine === '') problems.push('✗ 找不到 FileLine 构建区');
  if (regions.previewNav === '') problems.push('✗ 找不到 PreviewWithNavigator 构建区');
  expect(problems, 'const', pane, /const FILE_ROW_HEIGHT: number = 30;/, '文件树行高常量应为 30');
  expect(problems, 'FileLineDecoration', regions.decoration,
    /\.width\('100%'\)\.height\(FILE_ROW_HEIGHT\)\.padding\(\{ left: 10 \+ Math\.min\(row\.depth, 8\) \* 22, right: 10 \}\)/,
    '文件树行高/缩进/内边距（30 高、每层 22、左右 10）');
  expect(problems, 'FileLineDecoration', regions.decoration, /\.borderRadius\(Radius\.M\)/, '文件树行圆角 Radius.M（12）');
  expect(problems, 'FileLineDecoration', regions.decoration, /\.fontSize\(Fs\.COMPACT\)/, '文件树名称字号 Fs.COMPACT');
  expect(problems, 'FileNavigatorContents', regions.navContents,
    /Column\(\) \{ this\.SearchBar\(\) \}\.width\('100%'\)\.height\(42\)\.padding\(\{ top: 8, right: 8, bottom: 4, left: 8 \}\)/,
    '搜索条高度 42 / padding 8·8·4·8');
  expect(problems, 'SearchBar', regions.searchBar,
    /\.width\('100%'\)\.height\(30\)\.padding\(\{ left: 2, right: 2 \}\)\.borderRadius\(Radius\.M\)/,
    '搜索框 30 高 / padding 0 2 / 圆角 12');
  expect(problems, 'PreviewWithNavigator', regions.previewNav,
    /\.borderRadius\(this\.navigatorMode\(\) === DesktopFileNavigatorMode\.FILL \? 0 : 16\)/,
    'navigator 卡片圆角 16');
  expect(problems, 'build()', regions.build,
    /\.height\(38\)\.padding\(\{ left: 16, right: 6 \}\)\.width\('100%'\)/,
    'header 38 高 / padding 左 16 右 6');

  // 三、头部底边与 pane 左边 border-l3（desktop_chrome_divider），不得回到 workspace_border
  expect(problems, 'build()', regions.build,
    /\.border\(\{ width: \{ bottom: 0\.5 \}, color: \$r\('app\.color\.desktop_chrome_divider'\) \}\)/,
    'header 底边应为 0.5 desktop_chrome_divider（FilesBody.module.css:157）');
  expect(problems, 'build()', regions.build,
    /\.border\(\{ width: \{ left: 0\.5 \}, color: \$r\('app\.color\.desktop_chrome_divider'\) \}\)/,
    'pane 左边应为 0.5 desktop_chrome_divider（FilesBody.module.css:45）');
  if (pane.includes('workspace_border')) {
    problems.push('✗ 面板仍引用 workspace_border（应改用 border-l3/l4 语义令牌）');
  }

  // 四、搜索框：bg-layer-1 / border-l4 / 聚焦 state-business-primary
  expect(problems, 'SearchBar', regions.searchBar,
    /\.backgroundColor\(\$r\('app\.color\.desktop_surface_layer1'\)\)/,
    '搜索框底色应为 bg-layer-1（desktop_surface_layer1，FilesBody.module.css:307）');
  expect(problems, 'SearchBar', regions.searchBar,
    /\.border\(\{ width: 0\.5, color: this\.searchFieldFocused \? \$r\('app\.color\.desktop_state_business_primary'\) :\s*\n?\s*\$r\('app\.color\.desktop_hairline_l4'\) \}\)/,
    '搜索框描边应为 0.5 desktop_hairline_l4，聚焦 desktop_state_business_primary（FilesBody.module.css:308,312-314）');
  if (regions.searchBar.includes('workspace_canvas')) {
    problems.push('✗ 搜索框底色仍是 workspace_canvas（应为 desktop_surface_layer1）');
  }
  if (regions.searchBar.includes('sys.color.brand')) {
    problems.push('✗ 搜索框聚焦仍用 sys.color.brand（应为 desktop_state_business_primary）');
  }

  // 五、navigator 卡片：底色 bg-layer-1、描边亮 l2 / 暗 l3
  expect(problems, 'PreviewWithNavigator', regions.previewNav,
    /\.backgroundColor\(this\.navigatorMode\(\) === DesktopFileNavigatorMode\.FILL \?\s*\n?\s*\$r\('app\.color\.workspace_canvas'\) : \$r\('app\.color\.desktop_surface_layer1'\)\)/,
    '非 FILL 导航卡片底色应为 desktop_surface_layer1（FilesBody.module.css:103）');
  expect(problems, 'PreviewWithNavigator', regions.previewNav,
    /color: this\.navigatorCardStroke\(\) \}\)/,
    '导航卡片描边应走 navigatorCardStroke()（亮 l2 / 暗 l3）');
  expect(problems, 'helper', regions.strokeHelper,
    /private navigatorCardStroke\(\): ResourceColor \{\s*\n?\s*return this\.isDarkTheme\(\) \? \$r\('app\.color\.desktop_hairline_l3'\) : \$r\('app\.color\.desktop_hairline_l2'\);/,
    'navigatorCardStroke 应返回 dark ? desktop_hairline_l3 : desktop_hairline_l2');
  if (regions.previewNav.includes('desktop_card_fill')) {
    problems.push('✗ 导航卡片底色仍是 desktop_card_fill（应为 desktop_surface_layer1）');
  }
  if (pane.includes('desktop_card_fill')) {
    problems.push('✗ 面板仍引用 desktop_card_fill');
  }

  // 六、文件树行 hover / 当前行 active wash
  expect(problems, 'helper', regions.helpers,
    /if \(this\.navigatorCurrent === row\.path\) \{ return \$r\('app\.color\.desktop_surface_active'\); \}/,
    '当前行应为 desktop_surface_active（FileTree.module.css:67-70）');
  expect(problems, 'helper', regions.helpers,
    /return this\.hoveredFileRow === row\.path \? \$r\('app\.color\.desktop_surface_hover'\) : Color\.Transparent;/,
    '非当前行悬停应为 desktop_surface_hover（FileTree.module.css:57-60）');
  expect(problems, 'FileLine', regions.fileLine,
    /\.borderRadius\(Radius\.M\)\.backgroundColor\(this\.fileRowBackground\(row\)\)/,
    '行按钮底色应走 fileRowBackground(row)');
  expect(problems, 'FileLine', regions.fileLine,
    /\.onHover\(\(hovered: boolean\): void => \{\s*\n?\s*if \(hovered\) \{ this\.hoveredFileRow = row\.path; \}/,
    '行容器应据 onHover 记录悬停行');
  // 只认行按钮本身（行容器 Stack 也有 hoverEffect(None)，不能替按钮顶包）。
  const rowButton = regions.fileLine.split('this.FileLineDecoration(row)')[0];
  expect(problems, 'FileLine', rowButton,
    /\.hoverEffect\(HoverEffect\.None\)/,
    '自绘 wash 的行按钮应显式 hoverEffect(HoverEffect.None)');
  expect(problems, 'fileLine', regions.fileLine,
    /this\.hoveredFileRow = '';/,
    '悬停移出时应清空 hoveredFileRow');
  if (pane.includes('workspace_selection')) {
    problems.push('✗ 面板仍用不透明 workspace_selection（当前行应为 interactive-bg-active 半透明 wash）');
  }

  // 七、hidden / other 行墨色与搜索命中 business 令牌
  expect(problems, 'helper', regions.helpers,
    /private fileRowInk\(row: DesktopFileNavigatorRow\): ResourceColor \{\s*\n?\s*if \(!row\.openable\) \{ return \$r\('app\.color\.desktop_surface_label_tertiary'\); \}\s*\n?\s*return \$r\('app\.color\.desktop_surface_label_primary'\);/,
    'other 不可打开行应为 label-tertiary，其余行 label-primary（FileTree.module.css:90-101；FileNavigator 不写 meta.hidden）');
  if (/fileRowInk[\s\S]{0,300}startsWith\('\.'\)/.test(regions.helpers)) {
    problems.push('✗ 文件行墨色不得按点开头降级（FileNavigator workspaceEntries 不写 meta.hidden）');
  }
  const inkCalls = (regions.decoration.match(/\.fontColor\(this\.fileRowInk\(row\)\)/g) || []).length;
  if (inkCalls < 2) {
    problems.push(`✗ FileLineDecoration 的搜索/普通两分支都应设置 fileRowInk(row)（当前 ${inkCalls} 处）`);
  }
  expect(problems, 'FileLineDecoration', regions.decoration,
    /Span\(span\.text\)\.fontColor\(\$r\('app\.color\.desktop_state_business_primary'\)\)/,
    '搜索命中片段应为 desktop_state_business_primary（FileTree.module.css:117-119）');
  if (pane.includes('sys.color.brand')) {
    problems.push('✗ 面板仍引用 sys.color.brand（应为 desktop_state_business_primary）');
  }

  // 八、焦点环（第 5 轮第二批）：搜索工具/树行/预览工具/关闭钮共享 2px 内缩环。
  if (!/import \{ desktopFocusBox \} from '\.\/DesktopFocus';/.test(pane)) {
    problems.push('✗ FilesPane 未导入共享 desktopFocusBox');
  }
  if (!/\.key\('desktopFileSearchSettingsToggle'\)[\s\S]{0,1300}?\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/.test(pane)) {
    problems.push('✗ 搜索设置按钮未接 focusBox/focusOnTouch(false)');
  }
  if (!/\.key\('desktopFileSearchHidden'\)[\s\S]{0,900}?\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/.test(pane)) {
    problems.push('✗ 隐藏文件按钮未接 focusBox/focusOnTouch(false)');
  }
  if (!/\.focusable\(row\.openable\)\.tabIndex\(row\.openable \? 0 : -1\)\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/.test(pane)) {
    problems.push('✗ 文件树行未按 row.openable 控制焦点或缺少焦点环');
  }
  if (!/\.key\('desktopFilePreviewWrap'\)[\s\S]{0,500}?\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/.test(pane)) {
    problems.push('✗ 预览换行按钮未接 focusBox/focusOnTouch(false)');
  }
  const pathLabel = sliceRegion(pane, 'private PreviewPathLabel()', 'private PreviewPathHint()');
  expect(problems, 'PreviewPathLabel', pathLabel,
    /\.key\('desktopFilePreviewPathLabel'\)\s*\.width\(this\.previewPathTextWidth\(\)\)\s*\.fontSize\(Fs\.CAPTION\)\.maxLines\(1\)\s*\.textOverflow\(\{ overflow: TextOverflow\.Clip \}\)/,
    '路径栏按实测自然宽度单行排版并用 Clip 真实裁剪');
  if (/Ellipsis|ellipsisMode/.test(pathLabel)) problems.push('✗ 路径标签不得使用省略号，需真实裁剪保留右端');
  expect(problems, 'PreviewPathLabel', pathLabel,
    /desktop_surface_label_tertiary[\s\S]+desktop_surface_label_primary/,
    '目录使用三级文字色，文件名使用主文字色');
  if (pathLabel.includes('FontWeight.Medium')) problems.push('✗ 文件名应使用原版常规字重');
  expect(problems, 'PreviewPathLabel', pathLabel,
    /Stack\(\{ alignContent: this\.previewPathClipped\(\) \? Alignment\.End : Alignment\.Start \}\)/,
    '短路径左对齐，长路径右对齐切掉真实左端');
  expect(problems, 'PreviewPathLabel', pathLabel,
    /\.layoutWeight\(1\)\.margin\(\{ right: 12 \}\)\s*\.clip\(true\)\s*\.renderGroup\(this\.previewPathClipped\(\)\)\s*\.onAreaChange\(/,
    '定宽父盒保持 12 vp 右距，裁剪并跟随溢出状态与盒宽变化');
  expect(problems, 'PreviewPathLabel', pathLabel,
    /\.linearGradient\(\{ direction: GradientDirection\.Right, colors: this\.previewPathMaskStops\(\) \}\)\s*\.blendMode\(BlendMode\.DST_IN, BlendApplyType\.OFFSCREEN\)/,
    '仅溢出时在隔离层内以 28 vp 透明到黑 alpha 遮罩淡出左缘');
  expect(problems, 'DesktopFilesPane', pane,
    /const PREVIEW_PATH_FADE_WIDTH: number = 28;/,
    '路径左缘渐隐宽度固定为 28 vp（对齐 PathLabel.module.css）');
  expect(problems, 'DesktopFilesPane', pane,
    /private previewPathNaturalWidth\(\): number \{[\s\S]{0,700}?measureTextSize\(\{[\s\S]{0,200}?textContent: label, fontSize: Fs\.CAPTION, fontWeight: FontWeight\.Normal, maxLines: 1/,
    '路径标签按完整路径实测自然排版宽度');
  expect(problems, 'DesktopFilesPane', pane,
    /private previewPathMaskStops\(\): Array<\[ResourceColor, number\]> \{[\s\S]{0,220}?Math\.min\(1, PREVIEW_PATH_FADE_WIDTH \/ Math\.max\(1, this\.previewPathBoxWidth\)\)/,
    '遮罩 28 vp 按盒宽换算为 [0,1] stop 并在窄盒处夹到右缘');
  const closeFocusAt = pane.indexOf('desktop_files_close_panel');
  if (closeFocusAt < 0 || !pane.slice(Math.max(0, closeFocusAt - 350), closeFocusAt + 80).includes('.focusBox(desktopFocusBox())')) {
    problems.push('✗ 关闭面板按钮未接 focusBox');
  }

  // 九、文件操作菜单标准行回归：内置行与原版叶行复用 DesktopMenuRow，
  //     separatorBefore 挂到下一组真实首个动作，原版叶保留 disabled/hasChildren 保护。
  if (!/import \{ DesktopMenuRow, desktopMenuIconColumns \} from '\.\/DesktopMenuList';/.test(pane)) {
    problems.push('✗ FilesPane 未导入共享行 DesktopMenuRow / desktopMenuIconColumns');
  }
  const fileMenuRegions = {
    fileContextItem: sliceRegion(pane, 'private FileContextItem(', 'private originalFileMenuAttached('),
    originalItem: sliceRegion(pane, 'private OriginalFileMenuItem(', 'private FileContextMenu()'),
    fileContextMenu: sliceRegion(pane, 'private FileContextMenuRows()', 'private PreviewPathLabel()'),
    originalProjection: sliceRegion(pane, 'private originalFileMenuProjection()', 'private FileContextItem('),
  };
  if (fileMenuRegions.fileContextItem === '') problems.push('✗ 找不到 FileContextItem 构建区');
  if (fileMenuRegions.originalItem === '') problems.push('✗ 找不到 OriginalFileMenuItem 构建区');
  if (fileMenuRegions.fileContextMenu === '') problems.push('✗ 找不到 FileContextMenu 构建区');
  expect(problems, 'fileContextItem', fileMenuRegions.fileContextItem, /DesktopMenuRow\(\{/,
    '内置文件操作行应复用共享 DesktopMenuRow');
  expect(problems, 'fileContextItem', fileMenuRegions.fileContextItem,
    /label:\s*this\.fileContextTitle\(action\),[\s\S]{0,240}?icon:\s*this\.fileContextIcon\(action\),[\s\S]{0,240}?rowEnabled:\s*enabled,[\s\S]{0,160}?fileProfile:\s*this\.fileMenuUsesFileProfile\(\),[\s\S]{0,160}?focusRing:\s*!this\.fileMenuUsesFileProfile\(\),[\s\S]{0,180}?fileFocusVisible:\s*this\.fileMenuFocusVisible\(\),[\s\S]{0,160}?separatorBefore:\s*separatorBefore,[\s\S]{0,220}?rowId:\s*'desktopFileContext-' \+ action \+ '-' \+ this\.focusScope,[\s\S]{0,220}?onHoverRow:\s*\(hovered:\s*boolean\):\s*void => \{ this\.hoverFileMenuRow\(hovered\); \},[\s\S]{0,180}?onKeyRow:\s*\(event:\s*KeyEvent\):\s*boolean => this\.fileMenuRowKey\(event\),[\s\S]{0,220}?onChoose:\s*\(\):\s*void => \{ if \(enabled\) \{ this\.chooseFileAction\(action, serial, application\); \} \}/,
    '内置行应把 label/icon/enabled/按目标条件限定的 fileProfile+focus/separatorBefore/rowId/onHoverRow/onKeyRow/onChoose 传给 DesktopMenuRow');
  expect(problems, 'originalItem', fileMenuRegions.originalItem, /DesktopMenuRow\(\{/,
    '原版叶行应复用共享 DesktopMenuRow');
  expect(problems, 'originalItem', fileMenuRegions.originalItem,
    /label:\s*row\.label,[\s\S]{0,180}?reserveIcon:\s*reserveIcon,[\s\S]{0,180}?icon:\s*this\.originalFileMenuIcon\(row\.iconKey\),[\s\S]{0,180}?rowEnabled:\s*!row\.disabled && !row\.hasChildren,[\s\S]{0,140}?danger:\s*row\.danger,[\s\S]{0,180}?fileProfile:\s*this\.fileMenuUsesFileProfile\(\),[\s\S]{0,160}?focusRing:\s*!this\.fileMenuUsesFileProfile\(\),[\s\S]{0,180}?fileFocusVisible:\s*this\.fileMenuFocusVisible\(\),[\s\S]{0,160}?separatorBefore:\s*separatorBefore,[\s\S]{0,180}?rowId:\s*'desktopFileContext-original-' \+ serial \+ '-' \+ row\.id,[\s\S]{0,180}?onHoverRow:\s*\(hovered:\s*boolean\):\s*void => \{ this\.hoverFileMenuRow\(hovered\); \},[\s\S]{0,180}?onKeyRow:\s*\(event:\s*KeyEvent\):\s*boolean => this\.fileMenuRowKey\(event\),/,
    '原版叶行应传共享行字段、按目标条件限定的 fileProfile+focus 与 !disabled && !hasChildren 启用守卫');
  expect(problems, 'originalItem', fileMenuRegions.originalItem,
    /onChoose:\s*\(\):\s*void => \{\s*if \(!row\.disabled && !row\.hasChildren\) \{ this\.chooseOriginalFileAction\(row\.id, serial\); \}\s*\}/,
    '原版叶行选择回调应保留 !disabled && !hasChildren 守卫');
  for (const [name, region] of [['fileContextItem', fileMenuRegions.fileContextItem],
    ['originalItem', fileMenuRegions.originalItem], ['fileContextMenu', fileMenuRegions.fileContextMenu]]) {
    if (/\bMenuItem\(/.test(region)) {
      problems.push(`✗ ${name} 仍手写旧 MenuItem，应统一走 DesktopMenuRow`);
    }
  }
  expect(problems, 'originalProjection', fileMenuRegions.originalProjection,
    /separatorBefore:\s*row\.separatorBefore[\s\S]{0,200}?desktopMenuIconColumns\(columns\)/,
    '原版图标列投影应保留 separatorBefore 并走 desktopMenuIconColumns');
  expect(problems, 'fileContextMenu', fileMenuRegions.fileContextMenu,
    /this\.FileContextItem\(item\.action, item\.enabled, this\.fileMenu\?\.serial \?\? -1, '', index === 0\)/,
    '传输组 separatorBefore 应附到该组真实首个动作（index === 0）');
  expect(problems, 'fileContextMenu', fileMenuRegions.fileContextMenu,
    /this\.FileContextItem\(DesktopFileContextAction\.ADD_TO_CHAT,[\s\S]{0,160}?'', true\)/,
    '引用到对话组 separatorBefore 应附到该组真实首个动作（true）');
  expect(problems, 'fileContextMenu', fileMenuRegions.fileContextMenu,
    /this\.OriginalFileMenuItem\(entry\.item, this\.originalFileMenuSerial, entry\.reserveIcon,\s*index === 0 \|\| entry\.item\.separatorBefore\)/,
    '原版组 separatorBefore 应为首行或行自带标记');

  // 十、R261 原版文件动作相对位置：仅真有插件项的非预览树/工作区菜单重排为
  //     opening + transfer → 原版插件组 → copy path → addToChat；预览/无插件保持原顺序。
  const originalOrderFn = sliceRegion(pane, 'private fileContextOriginalMenuOrder()', 'private fileContextOpeningItems()');
  const openingItemsFn = sliceRegion(pane, 'private fileContextOpeningItems()', 'private fileContextCopyPathItems()');
  const copyPathItemsFn = sliceRegion(pane, 'private fileContextCopyPathItems()', 'private FileContextMenu()');
  if (originalOrderFn === '') problems.push('✗ 找不到 fileContextOriginalMenuOrder 判定区');
  if (openingItemsFn === '') problems.push('✗ 找不到 fileContextOpeningItems 构建区');
  if (copyPathItemsFn === '') problems.push('✗ 找不到 fileContextCopyPathItems 构建区');
  expect(problems, 'fileContextOriginalMenuOrder', originalOrderFn,
    /return this\.originalFileMenuAttached\(\) && this\.fileMenu\?\.target\.key !== 'preview';/,
    '只有真挂到原版插件行且非预览头部的菜单才重排（有插件/无插件分支守卫）');
  expect(problems, 'fileContextOpeningItems', openingItemsFn,
    /return this\.pathFileItems\(\)\.filter\(\(item: DesktopFileContextItem\): boolean =>\s*item\.action !== DesktopFileContextAction\.COPY_PATH\);/,
    'opening 行应复用 pathFileItems 并只排除 COPY_PATH');
  expect(problems, 'fileContextCopyPathItems', copyPathItemsFn,
    /return this\.pathFileItems\(\)\.filter\(\(item: DesktopFileContextItem\): boolean =>\s*item\.action === DesktopFileContextAction\.COPY_PATH\);/,
    'copy path 行应只取 pathFileItems 的 COPY_PATH（沿用同一启用判定）');
  expect(problems, 'FileContextMenu', fileMenuRegions.fileContextMenu,
    /if \(this\.fileContextOriginalMenuOrder\(\)\) \{[\s\S]{0,240}?this\.FileContextOpeningRows\(\)\s*if \(this\.fileMenu\?\.target\.directory !== true\) \{ this\.FileContextTransferRows\(\) \}\s*this\.FileContextOriginalRows\(\)\s*this\.FileContextCopyPathRows\(\)\s*if \(this\.fileMenu\?\.target\.directory !== true\) \{ this\.FileContextAddToChatRow\(\) \}\s*\} else \{/,
    '有插件项的树/工作区菜单行序应为 opening → transfer → 原版插件组 → copy path → addToChat（目录不渲染 transfer/addToChat）');
  expect(problems, 'FileContextMenuRows', fileMenuRegions.fileContextMenu,
    /\} else \{[\s\S]{0,240}?this\.FileContextPathRows\(\)\s*if \(this\.fileMenu\?\.target\.directory !== true\) \{\s*this\.FileContextTransferRows\(\)\s*this\.FileContextAddToChatRow\(\)\s*\}\s*this\.FileContextOriginalRows\(\)\s*\}\s*\}\s*@Builder\s*private FileContextMenu\(\)/,
    '预览头部/无插件菜单应保持 path → transfer → addToChat → 原版插件组原顺序');
  expect(problems, 'FileContextOriginalRows', fileMenuRegions.fileContextMenu,
    /private FileContextOriginalRows\(\) \{\s*if \(this\.originalFileMenuAttached\(\)\) \{/,
    '原版插件组仍应以 originalFileMenuAttached() 为渲染守卫');
  expect(problems, 'FileContextOpeningRows', fileMenuRegions.fileContextMenu,
    /ForEach\(this\.fileContextOpeningItems\(\), \(item: DesktopFileContextItem\): void => \{\s*this\.FileContextItem\(item\.action, item\.enabled, this\.fileMenu\?\.serial \?\? -1,\s*item\.action === DesktopFileContextAction\.OPEN \? this\.menuFileDefault\(this\.fileMenu\)\?\.id \?\? '' : '', false\)/,
    'opening 行应渲染 fileContextOpeningItems 并保留 OPEN 应用参数与无首行分隔');
  expect(problems, 'FileContextCopyPathRows', fileMenuRegions.fileContextMenu,
    /ForEach\(this\.fileContextCopyPathItems\(\), \(item: DesktopFileContextItem\): void => \{\s*this\.FileContextItem\(item\.action, item\.enabled, this\.fileMenu\?\.serial \?\? -1, '', false\)/,
    'copy path 行应渲染 fileContextCopyPathItems 且无首行分隔');

  // 十、R265 文件菜单 compact/preview 外框与宽度最小值：预览保持 216/16，树/搜索/根 compact 156 起、12 外圆角。
  expect(problems, 'fileContextCompact', pane,
    /export function fileContextCompact\(key: string\): boolean \{\s*return key === 'root' \|\| key\.startsWith\('tree:'\) \|\| key\.startsWith\('result:'\);\s*\}/,
    'compact 判定只允许 root / tree: / result:（preview 保持普通菜单外框）');
  expect(problems, 'const', pane, /const FILE_CONTEXT_MENU_WIDTH: number = 216;/,
    '预览文件菜单普通外宽应保持 216vp');
  expect(problems, 'const', pane, /const FILE_CONTEXT_COMPACT_MIN_WIDTH: number = 156;/,
    '紧凑文件菜单最小外宽应为 156vp');
  expect(problems, 'const', pane, /const FILE_CONTEXT_COMPACT_MAX_WIDTH: number = 360;/,
    '紧凑文件菜单最大外宽应为 360vp');
  expect(problems, 'const', pane, /const FILE_CONTEXT_COMPACT_VIEWPORT_INSET: number = 24;/,
    '紧凑文件菜单视口两侧留边应为 24vp');
  expect(problems, 'const', pane, /const FILE_CONTEXT_COMPACT_PAD: number = Sp\.XS;/,
    '紧凑文件菜单外框内边距应为 Sp.XS（4vp）');
  const fileContextMenuOuter = sliceRegion(pane, 'private FileContextMenu()', 'private FileContextPathRows()');
  if (fileContextMenuOuter === '') problems.push('✗ 找不到 FileContextMenu 外框构建区');
  expect(problems, 'FileContextMenu', fileContextMenuOuter,
    /if \(fileContextCompact\(this\.fileMenu\?\.target\.key \?\? ''\)\) \{\s*Menu\(\) \{\s*this\.FileContextMenuRows\(\)\s*\}\.width\(this\.fileContextMenuWidth\(\)\)\.padding\(FILE_CONTEXT_COMPACT_PAD\)\.borderRadius\(DESKTOP_MENU_RADIUS\)\s*\} else \{\s*Menu\(\) \{\s*this\.FileContextMenuRows\(\)\s*\}\.width\(FILE_CONTEXT_MENU_WIDTH\)\s*\}/,
    '紧凑外框只走 fileContextCompact：内容自适应宽度 + 4vp 内边距 + 12vp 圆角；预览分支保持普通 216vp 宽度');
  const fileContextOptionsFn = sliceRegion(pane, 'private fileContextOptions(key: string)', 'private cancelFileMenu(');
  if (fileContextOptionsFn === '') problems.push('✗ 找不到 fileContextOptions 外框选项区');
  expect(problems, 'fileContextOptions', fileContextOptionsFn,
    /const compact = fileContextCompact\(key\);[\s\S]{0,200}?const radius = compact \? DESKTOP_MENU_RADIUS : DESKTOP_RADIUS_LG;/,
    'compact 外圆角应为 DESKTOP_MENU_RADIUS（12vp），预览保持 DESKTOP_RADIUS_LG（16vp）');
  const fileContextWidthFn = sliceRegion(pane, 'private fileContextMenuWidth(): number {', 'private originalFileMenuIcon(');
  if (fileContextWidthFn === '') problems.push('✗ 找不到 fileContextMenuWidth 宽度测量区');
  expect(problems, 'fileContextMenuWidth', fileContextWidthFn,
    /const available: number = Math\.max\(1, this\.viewportWidth - FILE_CONTEXT_COMPACT_VIEWPORT_INSET\);\s*const minimum: number = Math\.min\(FILE_CONTEXT_COMPACT_MIN_WIDTH, available\);\s*const maximum: number = Math\.max\(minimum, Math\.min\(FILE_CONTEXT_COMPACT_MAX_WIDTH, available\)\);\s*const outer: number = rows \+ FILE_CONTEXT_COMPACT_PAD \* 2;\s*return Math\.min\(maximum, Math\.max\(minimum, Math\.ceil\(outer\)\)\);/,
    '紧凑宽度应按视口 24 留边与 156..360 最小/最大宽度收敛');
  const fileContextOriginalWidthFn = sliceRegion(pane, 'private fileContextOriginalRowWidth(): number {',
    'private fileContextMenuWidth()');
  if (fileContextOriginalWidthFn === '') problems.push('✗ 找不到 fileContextOriginalRowWidth 宽度测量区');
  expect(problems, 'fileContextOriginalRowWidth', fileContextOriginalWidthFn,
    /this\.originalFileMenuRows[\s\S]*desktopMenuIconColumns\(columns\)/,
    '原版行宽度应按 raw row 与图标列规则计算');
  if (fileContextOriginalWidthFn.includes('this.originalFileMenuProjection(')) {
    problems.push('✗ fileContextOriginalRowWidth：宽度测量不得调用 originalFileMenuProjection 重算整份图标哈希');
  }

  // 十一、R261/R262 文件树 opt-in 档与键盘焦点可见态：
  //     fileProfile / 焦点行为只限非 preview（tree/root/search）；预览头部保持普通 MenuOverlay 行行为；
  //     键盘打开才点亮焦点行，指针移入菜单行清除键盘模态避免双亮；关闭/取消清理状态，保留回焦路径。
  const fileProfileHelpers = sliceRegion(pane, 'private fileMenuUsesFileProfile(): boolean {', 'private cancelPendingFileRowMenu(');
  if (fileProfileHelpers === '') problems.push('✗ 找不到 fileProfile/焦点可见态辅助方法区');
  expect(problems, 'fileMenuUsesFileProfile', fileProfileHelpers,
    /private fileMenuUsesFileProfile\(\): boolean \{\s*return fileContextCompact\(this\.fileMenu\?\.target\.key \?\? ''\);\s*\}/,
    'fileProfile 必须复用 fileContextCompact 统一限定 tree/root/search（排除 preview）');
  expect(problems, 'fileMenuFocusVisible', fileProfileHelpers,
    /private fileMenuFocusVisible\(\): boolean \{\s*return this\.fileMenuUsesFileProfile\(\) && this\.fileMenuKeyboardModality;\s*\}/,
    'focus 可见态必须受 fileProfile 限制');
  expect(problems, 'fileMenuRowKey', fileProfileHelpers,
    /private fileMenuRowKey\(event: KeyEvent\): boolean \{\s*return this\.fileMenuUsesFileProfile\(\) \? this\.noteFileMenuKey\(event\) : false;\s*\}/,
    '菜单行按键只在 fileProfile 目标切换键盘可见态');
  expect(problems, 'hoverFileMenuRow', fileProfileHelpers,
    /private hoverFileMenuRow\(hovered: boolean\): void \{\s*if \(hovered && this\.fileMenuUsesFileProfile\(\) && this\.fileMenuKeyboardModality\) \{\s*this\.fileMenuKeyboardModality = false;\s*\}\s*\}/,
    '指针移入菜单行应清除键盘可见模态，避免焦点行与 hover 双亮');
  expect(problems, 'fileMenuKeyboard', pane,
    /private async showFileMenu\(target: WorkspaceFileMenuTarget, offset: Position, rowFocusId\?: string,\s*keyboardOpened: boolean = false\): Promise<void> \{[\s\S]{0,400}?this\.cancelFileMenu\(\);\s*this\.fileMenuKeyboardModality = keyboardOpened;/,
    'showFileMenu 应默认按指针打开并记录键盘打开来源');
  expect(problems, 'fileMenuKeyboard', pane,
    /this\.showFileMenu\(target, \{ x: 0, y: 0 \}, undefined, true\);/,
    'fileMenuKey 键盘打开应传入 keyboardOpened=true');
  expect(problems, 'fileMenuKeyboard', pane,
    /private noteFileMenuKey\(event: KeyEvent\): boolean \{\s*if \(event\.type === KeyType\.Down && !this\.fileMenuKeyboardModality\) \{ this\.fileMenuKeyboardModality = true; \}\s*return false;\s*\}/,
    '菜单内按键应把 fileMenuKeyboardModality 切到键盘可见态且不吞键');
  expect(problems, 'fileMenuKeyboard', pane,
    /this\.fileMenuRequestKey = '';\s*this\.fileMenuKeyboardModality = false;/,
    '取消/收尾菜单应重置键盘焦点可见态');

  // 十二、R632 提示行、树滚动区顶部内边距与深层缩进上限
  if (regions.fileNote === '') problems.push('✗ 找不到 FileNote 构建区');
  expect(problems, 'FileNote', regions.fileNote,
    /\.fontSize\(Fs\.CAPTION\)\.lineHeight\(DESKTOP_TYPE_BADGE_LINE\)\s*\n?\s*\.fontColor\(\$r\('app\.color\.desktop_surface_label_tertiary'\)\)/,
    '提示行 12/DESKTOP_TYPE_BADGE_LINE label-tertiary（FileTree.module.css:109-114）');
  if (/\.lineHeight\(\s*(?:16|18|20)\s*\)/.test(regions.fileNote)) {
    problems.push('✗ FileNote 行高不得写裸值 16/18/20（应取 DESKTOP_TYPE_BADGE_LINE）');
  }
  expect(problems, 'DesktopFilesPane SurfaceTokens import', pane,
    /import \{[^}]*\bDESKTOP_TYPE_BADGE_LINE\b[^}]*\} from '\.\/DesktopSurfaceTokens';/,
    'FileNote 行高须从 DesktopSurfaceTokens 引入 DESKTOP_TYPE_BADGE_LINE');
  expect(problems, 'FileNote', regions.fileNote,
    /\.padding\(\{ left: 10 \+ Math\.min\(row\.depth, 8\) \* 22, right: 10, top: 3, bottom: 3 \}\)/,
    '提示行 3/10 内边距、按层级缩进且保留 8 层上限（不额外 +22）');
  if (regions.fileNote.includes('height(FILE_ROW_HEIGHT)') || regions.fileNote.includes('maxLines(')) {
    problems.push('✗ FileNote 不应固定 30 高或截断 2 行（WebUI 提示行自然换行）');
  }
  expect(problems, 'FileLineDecoration', regions.decoration,
    /Math\.min\(row\.depth, 8\) \* 22/,
    '文件行缩进须保留 8 层上限，避免深层目录溢出挤掉标题与交互区域');
  expect(problems, 'FileNavigatorContents', regions.navContents,
    /List\(\{ scroller: this\.navigatorScroller \}\)[\s\S]*?\.width\('100%'\)\.layoutWeight\(1\)\.padding\(\{ top: 8, left: 8, right: 8, bottom: 8 \}\)/,
    '树滚动区顶部/左右/底部 8 内边距（FilesBody.module.css:193）');

  return problems;
}

function runMain() {
  const files = readSource(ROOT);
  const problems = judge(files);
  if (problems.length === 0) {
    console.log('✓ 文件面板表面令牌与文件树交互态检查通过（DesktopFilesPane.ets）');
    return 0;
  }
  for (const problem of problems) console.log(problem);
  console.log(`✗ 文件面板检查失败：${problems.length} 项`);
  return 1;
}

/* 变异体：每个都必须让 judge 判红（缺项 / 错误值 / 旧实现）。 */
const MUTANTS = [
  ['路径标签右侧间距回退',
    (t) => t.replace(".layoutWeight(1).margin({ right: 12 })", ".layoutWeight(1)")],
  ['路径标签恢复省略号',
    (t) => t.replace(".textOverflow({ overflow: TextOverflow.Clip })",
      ".textOverflow({ overflow: TextOverflow.Ellipsis }).ellipsisMode(EllipsisMode.START)")],
  ['路径标签自然宽度退化为满宽',
    (t) => t.replace(".width(this.previewPathTextWidth())", ".width('100%')")],
  ['路径标签长路径退化为左对齐',
    (t) => t.replace("this.previewPathClipped() ? Alignment.End : Alignment.Start", "Alignment.Start")],
  ['路径标签父盒裁剪丢失',
    (t) => t.replace(".layoutWeight(1).margin({ right: 12 })\n    .clip(true)",
      ".layoutWeight(1).margin({ right: 12 })")],
  ['路径标签离屏隔离丢失',
    (t) => t.replace(".renderGroup(this.previewPathClipped())", ".renderGroup(false)")],
  ['路径标签左缘遮罩混合回退',
    (t) => t.replace(".blendMode(BlendMode.DST_IN, BlendApplyType.OFFSCREEN)", "")],
  ['路径标签左缘渐隐宽度回退',
    (t) => t.replace("const PREVIEW_PATH_FADE_WIDTH: number = 28;", "const PREVIEW_PATH_FADE_WIDTH: number = 24;")],
  ['目录色误用主文字色',
    (t) => t.replace("Span(this.previewHeadingDirectory()).fontColor($r('app.color.desktop_surface_label_tertiary'))",
      "Span(this.previewHeadingDirectory()).fontColor($r('app.color.desktop_surface_label_primary'))")],
  ['搜索框底色旧值 workspace_canvas',
    (t) => t.replace(".backgroundColor($r('app.color.desktop_surface_layer1'))\n      .border({ width: 0.5, color: this.searchFieldFocused",
      ".backgroundColor($r('app.color.workspace_canvas'))\n      .border({ width: 0.5, color: this.searchFieldFocused")],
  ['搜索框描边旧值 workspace_border',
    (t) => t.replace("$r('app.color.desktop_hairline_l4') })", "$r('app.color.workspace_border') })")],
  ['搜索框聚焦旧值 sys.color.brand',
    (t) => t.replace("this.searchFieldFocused ? $r('app.color.desktop_state_business_primary')",
      "this.searchFieldFocused ? $r('sys.color.brand')")],
  ['header 底边旧值 workspace_border',
    (t) => t.replace(".border({ width: { bottom: 0.5 }, color: $r('app.color.desktop_chrome_divider') })",
      ".border({ width: { bottom: 0.5 }, color: $r('app.color.workspace_border') })")],
  ['pane 左边旧值 workspace_border',
    (t) => t.replace(".border({ width: { left: 0.5 }, color: $r('app.color.desktop_chrome_divider') })",
      ".border({ width: { left: 0.5 }, color: $r('app.color.workspace_border') })")],
  ['导航卡片底色旧值 desktop_card_fill',
    (t) => t.replace(": $r('app.color.desktop_surface_layer1'))\n            .borderRadius(this.navigatorMode()",
      ": $r('app.color.desktop_card_fill'))\n            .borderRadius(this.navigatorMode()")],
  ['导航卡片描边恒定 workspace_border',
    (t) => t.replace(".border({ width: this.navigatorMode() === DesktopFileNavigatorMode.FILL ? 0 : 0.5,\n              color: this.navigatorCardStroke() })",
      ".border({ width: this.navigatorMode() === DesktopFileNavigatorMode.FILL ? 0 : 0.5,\n              color: $r('app.color.workspace_border') })")],
  ['导航描边亮暗取反', (t) => t.replace("this.isDarkTheme() ? $r('app.color.desktop_hairline_l3') : $r('app.color.desktop_hairline_l2')",
    "this.isDarkTheme() ? $r('app.color.desktop_hairline_l2') : $r('app.color.desktop_hairline_l3')")],
  ['当前行旧值不透明 workspace_selection',
    (t) => t.replace("if (this.navigatorCurrent === row.path) { return $r('app.color.desktop_surface_active'); }",
      "if (this.navigatorCurrent === row.path) { return $r('app.color.workspace_selection'); }")],
  ['行 hover 丢失（恒透明）',
    (t) => t.replace("return this.hoveredFileRow === row.path ? $r('app.color.desktop_surface_hover') : Color.Transparent;",
      "return Color.Transparent;")],
  ['行按钮缺少 hoverEffect(None)',
    (t) => t.replace("}).hoverEffect(HoverEffect.None)\n      this.FileLineContent(row)", "})\n      this.FileLineContent(row)")],
  ['点开头行误降 secondary（WebUI 不写 meta.hidden）',
    (t) => t.replace("    return $r('app.color.desktop_surface_label_primary');",
      "    return row.name.startsWith('.') ? $r('app.color.desktop_surface_label_secondary') : $r('app.color.desktop_surface_label_primary');")],
  ['普通行墨色回退成 secondary',
    (t) => t.replace("    return $r('app.color.desktop_surface_label_primary');",
      "    return $r('app.color.desktop_surface_label_secondary');")],
  ['other 行墨色丢失（不可打开行回退主文字色）',
    (t) => t.replace("if (!row.openable) { return $r('app.color.desktop_surface_label_tertiary'); }",
      "if (!row.openable) { return $r('app.color.desktop_surface_label_primary'); }")],
  ['搜索命中旧值 sys.color.brand',
    (t) => t.replace("Span(span.text).fontColor($r('app.color.desktop_state_business_primary'))",
      "Span(span.text).fontColor($r('sys.color.brand'))")],
  ['度量回退：行高 30→34',
    (t) => t.replace('const FILE_ROW_HEIGHT: number = 30;', 'const FILE_ROW_HEIGHT: number = 34;')],
  ['度量回退：搜索框圆角 Radius.M→Radius.L',
    (t) => t.replace(".width('100%').height(30).padding({ left: 2, right: 2 }).borderRadius(Radius.M)",
      ".width('100%').height(30).padding({ left: 2, right: 2 }).borderRadius(Radius.L)")],
  ['焦点环：搜索设置按钮丢 focusBox',
    (t) => t.replace(".onHover((hovered: boolean): void => { this.hoveredSearchTool = hovered ? 'settings' : ''; })\n        .focusBox(desktopFocusBox()).focusOnTouch(false)",
      ".onHover((hovered: boolean): void => { this.hoveredSearchTool = hovered ? 'settings' : ''; })\n        .focusOnTouch(false)")],
  ['焦点环：文件树行丢 focusBox',
    (t) => t.replace('.focusable(row.openable).tabIndex(row.openable ? 0 : -1).focusBox(desktopFocusBox()).focusOnTouch(false)',
      '.focusable(row.openable).tabIndex(row.openable ? 0 : -1).focusOnTouch(false)')],
  ['焦点环：树行放开不可打开行',
    (t) => t.replace('.focusable(row.openable).tabIndex(row.openable ? 0 : -1)',
      '.focusable(true).tabIndex(0)')],
  ['文件操作菜单：原版叶行回退手写 MenuItem',
    (t) => t.replace("DesktopMenuRow({\n      label: row.label,",
      "MenuItem({\n      content: row.label,")],
  ['焦点环：关闭面板按钮丢 focusBox',
    (t) => t.replace("}.width(32).padding(0)\n          .focusBox(desktopFocusBox()).focusOnTouch(false)\n          .accessibilityText($r('app.string.desktop_files_close_panel'))",
      "}.width(32).padding(0)\n          .accessibilityText($r('app.string.desktop_files_close_panel'))")],
  ['原版文件动作行序退化：插件菜单把 copy path 排回原版插件组之前',
    (t) => t.replace("this.FileContextOriginalRows()\n      this.FileContextCopyPathRows()",
      "this.FileContextCopyPathRows()\n      this.FileContextOriginalRows()")],
  ['文件菜单外框回退：compact 分支/最小宽度/预览宽度与圆角漂移',
    (t) => t.replace('}.width(this.fileContextMenuWidth()).padding(FILE_CONTEXT_COMPACT_PAD).borderRadius(DESKTOP_MENU_RADIUS)',
      '}.width(FILE_CONTEXT_MENU_WIDTH).borderRadius(DESKTOP_RADIUS_LG)')
      .replace('const FILE_CONTEXT_COMPACT_MIN_WIDTH: number = 156;', 'const FILE_CONTEXT_COMPACT_MIN_WIDTH: number = 148;')
      .replace('const FILE_CONTEXT_MENU_WIDTH: number = 216;', 'const FILE_CONTEXT_MENU_WIDTH: number = 200;')
      .replace('const radius = compact ? DESKTOP_MENU_RADIUS : DESKTOP_RADIUS_LG;', 'const radius = DESKTOP_RADIUS_LG;')],
  ['文件树行退出 opt-in file profile',
    (t) => t.replace('fileProfile: this.fileMenuUsesFileProfile(),', 'fileProfile: false,')],
  ['文件树行用了带蓝框的键盘分支',
    (t) => t.replace('focusRing: !this.fileMenuUsesFileProfile(),', 'focusRing: true,')],
  ['预览头部误用 compact 文件档',
    (t) => t.replace("return key === 'root' || key.startsWith('tree:') || key.startsWith('result:');",
      "return key !== '';")],
  ['焦点可见态未限定 file profile 目标',
    (t) => t.replace('return this.fileMenuUsesFileProfile() && this.fileMenuKeyboardModality;',
      'return this.fileMenuKeyboardModality;')],
  ['菜单行按键未限定 file profile 目标',
    (t) => t.replace('return this.fileMenuUsesFileProfile() ? this.noteFileMenuKey(event) : false;',
      'return this.noteFileMenuKey(event);')],
  ['hover 移入行不清键盘可见模态',
    (t) => t.replace('this.fileMenuKeyboardModality = false;\n    }\n  }', '}\n  }')],
  ['键盘打开菜单未标记键盘可见态',
    (t) => t.replace('this.showFileMenu(target, { x: 0, y: 0 }, undefined, true);',
      'this.showFileMenu(target, { x: 0, y: 0 });')],
  ['菜单内按键不切换键盘可见态',
    (t) => t.replace('this.fileMenuKeyboardModality = true; }', 'this.fileMenuKeyboardModality = false; }')],
  ['R632 树滚动区顶部内边距丢失',
    (t) => t.replace(".padding({ top: 8, left: 8, right: 8, bottom: 8 })",
      ".padding({ left: 8, right: 8, bottom: 8 })")],
  ['R632 行缩进去掉 8 层上限（深层溢出）',
    (t) => t.replace('.height(FILE_ROW_HEIGHT).padding({ left: 10 + Math.min(row.depth, 8) * 22, right: 10 })',
      '.height(FILE_ROW_HEIGHT).padding({ left: 10 + row.depth * 22, right: 10 })')],
  ['R632 提示行去掉 8 层上限（深层溢出）',
    (t) => t.replace('.padding({ left: 10 + Math.min(row.depth, 8) * 22, right: 10, top: 3, bottom: 3 })',
      '.padding({ left: 10 + row.depth * 22, right: 10, top: 3, bottom: 3 })')],
  ['R632 提示行缩进多一层 22',
    (t) => t.replace('.padding({ left: 10 + Math.min(row.depth, 8) * 22, right: 10, top: 3, bottom: 3 })',
      '.padding({ left: 10 + Math.min(row.depth, 8) * 22 + 22, right: 10, top: 3, bottom: 3 })')],
  ['R632 提示行颜色回退 secondary',
    (t) => t.replace(".fontColor($r('app.color.desktop_surface_label_tertiary'))\n      .width('100%')",
      ".fontColor($r('app.color.desktop_surface_label_secondary'))\n      .width('100%')")],
  ['R632 提示行行高回退裸值 18',
    (t) => t.replace('.fontSize(Fs.CAPTION).lineHeight(DESKTOP_TYPE_BADGE_LINE)',
      '.fontSize(Fs.CAPTION).lineHeight(18)')],
  ['R632 提示行行高误用 SMALL_LINE',
    (t) => t.replace('.fontSize(Fs.CAPTION).lineHeight(DESKTOP_TYPE_BADGE_LINE)',
      '.fontSize(Fs.CAPTION).lineHeight(DESKTOP_TYPE_SMALL_LINE)')],
  ['R632 提示行丢失 BADGE_LINE 导入',
    (t) => t.replace("import { DESKTOP_RADIUS_LG, DESKTOP_TYPE_BADGE_LINE } from './DesktopSurfaceTokens';",
      "import { DESKTOP_RADIUS_LG } from './DesktopSurfaceTokens';")],
  ['R632 提示行固定 30 高回退',
    (t) => t.replace(".width('100%')\n      .padding({ left: 10 + Math.min(row.depth, 8) * 22, right: 10, top: 3, bottom: 3 })",
      ".width('100%').height(FILE_ROW_HEIGHT)\n      .padding({ left: 10 + Math.min(row.depth, 8) * 22, right: 10, top: 3, bottom: 3 })")],
];

export function selfTest(files) {
  const failures = [];
  const original = judge(files);
  if (original.length > 0) {
    failures.push('基线源码未通过：' + original[0]);
  }
  for (const [name, mutate] of MUTANTS) {
    const mutated = norm(mutate(files[PANE]));
    if (mutated === files[PANE]) {
      failures.push(`变异体未生效（锚点漂移）：${name}`);
      continue;
    }
    const next = { ...files, [PANE]: mutated };
    const result = judge(next);
    if (result.length === 0) {
      failures.push(`变异体未被判红：${name}`);
    }
  }
  // 资源变异：business 令牌值错误 / 缺失也必须判红。
  for (const [name, mutateFile, mutate] of [
    ['business 令牌亮色值错误', join(BASE_DIR, 'color.json'),
      (t) => t.replace('"name": "desktop_state_business_primary",\n      "value": "#4176E6"',
        '"name": "desktop_state_business_primary",\n      "value": "#0A59F7"')],
    ['business 令牌缺失', join(BASE_DIR, 'color.json'),
      (t) => t.replace('"desktop_state_business_primary"', '"desktop_state_business_primary_removed"')],
  ]) {
    const mutated = norm(mutate(files[mutateFile]));
    if (mutated === files[mutateFile]) {
      failures.push(`资源变异体未生效（锚点漂移）：${name}`);
      continue;
    }
    const result = judge({ ...files, [mutateFile]: mutated });
    if (result.length === 0) {
      failures.push(`资源变异体未被判红：${name}`);
    }
  }
  return { failures, count: MUTANTS.length + 2 };
}

function runSelfTest() {
  const files = readSource(ROOT);
  const { failures, count } = selfTest(files);
  if (failures.length === 0) {
    console.log(`✓ 自检通过：${count} 个变异体全部判红`);
    return 0;
  }
  for (const failure of failures) console.log('✗ ' + failure);
  console.log(`✗ 自检失败：${failures.length} 项`);
  return 2;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  if (process.argv.includes('--self-test')) {
    process.exit(runSelfTest());
  }
  process.exit(runMain());
}
