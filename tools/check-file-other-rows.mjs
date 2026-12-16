#!/usr/bin/env node
/**
 * 门禁：文件树 `other`（不可打开）行模型与墨色 1:1（2026-12-16 第 3 轮任务 2）。
 *
 * WebUI 真源（随包核心 0.3.0-rc.2+dshm.40）：
 * - dsh-api-workspace-files/src/types.ts:96-108  entry.type 为 'file' | 'directory' | 'other'，other 既非普通文件也非目录
 * - dsh-client-ui-sidebar-files/src/client/FileTree.tsx:22,244-273
 *     kind === 'other' 或 canOpen === false 归为不可打开行（span + aria-disabled，无按钮/点击/菜单/焦点）
 * - dsh-client-ui-sidebar-files/src/client/FileTree.module.css:92-101
 *     `.hidden{color:label-secondary}`、`.other{color:label-tertiary}`（.other 后声明，覆盖 hidden）
 * - dsh-client-ui-sidebar-files/src/client/FileTree.module.css:103-107
 *     `.inactive:hover{background:transparent}`（不可打开行不参与 hover/当前行底色）
 *
 * 原生链路：
 *   Wire.projectWorkspaceListing → FileNode.openable
 *   DesktopFileSearchResults.type → DesktopFileSearchNode.openable
 *   DesktopFileNavigator → DesktopFileNavigatorRow.openable
 *   DesktopFilesPane → fileRowInk / fileRowBackground / 点击/键盘/无障碍守卫
 *
 * 用法：
 *   node tools/check-file-other-rows.mjs
 *   node tools/check-file-other-rows.mjs --self-test
 *
 * 退出码：0 通过；1 判定失败；2 --self-test 有变异体没判红。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const WORKSPACE = 'appstate/src/main/ets/model/Workspace.ets';
const WIRE = 'appstate/src/main/ets/model/Wire.ets';
const SEARCH = 'entry/src/main/ets/desktop/DesktopFileSearchResults.ets';
const NAVIGATOR = 'entry/src/main/ets/desktop/DesktopFileNavigator.ets';
const PANE = 'entry/src/main/ets/desktop/DesktopFilesPane.ets';

const norm = (text) => text.replace(/\r\n/g, '\n');

/** 取两个锚点之间的片段（含起点，不含终点）；锚点缺失时返回空串，由调用方判问题。 */
function sliceRegion(text, startAnchor, endAnchor) {
  const start = text.indexOf(startAnchor);
  if (start < 0) return '';
  const end = text.indexOf(endAnchor, start + startAnchor.length);
  return end < 0 ? '' : text.slice(start, end);
}

function expect(problems, regionName, text, re, desc) {
  if (!re.test(text)) {
    problems.push(`✗ ${regionName}：${desc}`);
    return false;
  }
  return true;
}

let src = {};

export function judge(files) {
  src = files;
  const problems = [];

  const workspace = files[WORKSPACE] ?? '';
  const wire = files[WIRE] ?? '';
  const search = files[SEARCH] ?? '';
  const navigator = files[NAVIGATOR] ?? '';
  const pane = files[PANE] ?? '';
  for (const [name, text] of [[WORKSPACE, workspace], [WIRE, wire], [SEARCH, search],
    [NAVIGATOR, navigator], [PANE, pane]]) {
    if (text.trim() === '') {
      problems.push('✗ 找不到 ' + name);
    }
  }
  if (problems.length > 0) {
    return problems;
  }

  // 一、模型层：FileNode.openable 可选（不破坏既有构造方），NodeKind 不新增枚举（既有单测 other→FILE 不变）。
  expect(problems, 'Workspace', workspace,
    /export enum NodeKind \{\s*DIRECTORY = 'directory',\s*FILE = 'file'\s*\}/,
    'NodeKind 维持 DIRECTORY / FILE 两档，不把 other 扩成目录或破坏既有单测');
  expect(problems, 'Workspace', workspace,
    /children: FileNode\[\];\s*\n\s*\/\*\* 该文件是否为本次会话的交付物 \*\/\s*\n\s*deliverable: boolean;\s*\n\s*\/\*\*[^\n]*\*\/\s*\n\s*openable\?: boolean;/,
    'FileNode 增加可选 openable?: boolean（兼容既有构造方）');
  if (/^\s*openable: boolean;/m.test(workspace)) {
    problems.push('✗ Workspace：FileNode.openable 不能是必填字段（会破坏未授权文件的既有构造）');
  }

  // 二、Wire：entry.type 未知/other 不可打开，directory 仍只认 'directory'，普通 file 仍可打开。
  const wireHelpers = sliceRegion(wire, 'function entryKindOf(', 'export function projectWorkspaceListing(');
  const wireProjection = sliceRegion(wire, 'export function projectWorkspaceListing(', '/** 一层目录的投影结果');
  if (wireHelpers === '') problems.push('✗ Wire：找不到 entryKindOf/entryOpenableOf 区域');
  if (wireProjection === '') problems.push('✗ Wire：找不到 projectWorkspaceListing 区域');
  expect(problems, 'Wire', wireHelpers,
    /function entryKindOf\(type: string\): NodeKind \{\s*\n\s*return type === 'directory' \? NodeKind\.DIRECTORY : NodeKind\.FILE;\s*\n\}/,
    'entryKindOf 仍只把 directory 判为目录，其余为 FILE（既有 LiveWire 断言不变）');
  expect(problems, 'Wire', wireHelpers,
    /function entryOpenableOf\(type: string\): boolean \{\s*\n\s*return type === 'file' \|\| type === 'directory';\s*\n\}/,
    'entryOpenableOf 仅 file/directory 可打开，other 与未知取值都不可打开');
  expect(problems, 'Wire', wireProjection,
    /const type: string = readString\(entry, 'type'\);/,
    '投影先读取 entry.type 原始取值');
  expect(problems, 'Wire', wireProjection,
    /kind: entryKindOf\(type\),\s*\n\s*openable: entryOpenableOf\(type\),/,
    '投影把 type 同步写入 kind 与 openable');
  expect(problems, 'Wire', wireProjection,
    /openable: entryOpenableOf\(type\),/,
    'projectWorkspaceListing 必须携带 openable 标志（不可打开状态进入 FileNode）');

  // 三、搜索：原始 match.type 保留到 DesktopFileSearchNode.openable；祖先目录可展开，叶子 other/未知不可打开。
  const searchNode = sliceRegion(search, 'export interface DesktopFileSearchNode {', 'export interface DesktopFileSearchResults {');
  const searchLoop = sliceRegion(search, 'for (const row of getArray(value, \'matches\')', 'branch.sort(');
  if (searchNode === '') problems.push('✗ Search：找不到 DesktopFileSearchNode 接口');
  if (searchLoop === '') problems.push('✗ Search：找不到 matches 投影循环');
  expect(problems, 'Search', searchNode,
    /directory: boolean;\s*\n\s*\/\*\*[^\n]*\*\/\s*\n\s*openable: boolean;/,
    'DesktopFileSearchNode 增加 openable: boolean');
  expect(problems, 'Search', searchLoop,
    /const type: string = getString\(row, 'type'\) \?\? '';/,
    '搜索投影读取 match.type');
  expect(problems, 'Search', searchLoop,
    /const directory = depth < segments\.length - 1 \|\| type === 'directory';/,
    '目录判定：祖先或 type === directory');
  expect(problems, 'Search', searchLoop,
    /const openable = directory \|\| type === 'file';/,
    '可打开判定：目录或普通文件；叶子 other/未知为 false');
  expect(problems, 'Search', searchLoop,
    /node = \{ path: prefix, name: name, directory: directory, openable: openable, spans: splitName\(name, pattern\), children: \[\] \};/,
    '搜索节点字面量携带 openable');
  expect(problems, 'Search', searchLoop,
    /\} else if \(directory\) \{\s*\n\s*node\.directory = true;\s*\n\s*node\.openable = true;\s*\n\s*\}/,
    '同一路径后续作为祖先目录出现时同步提升 openable=true');

  // 四、导航行模型：tree/search 两路都把 openable 写入 DesktopFileNavigatorRow；提示行不可交互。
  const rowInterface = sliceRegion(navigator, 'export interface DesktopFileNavigatorRow {', 'export const DESKTOP_FILE_NOTE_LOADING');
  const appendRows = sliceRegion(navigator, 'private append(path: string, depth: number, rows: DesktopFileNavigatorRow[]): void {', 'private noteRow(');
  const noteRow = sliceRegion(navigator, 'private noteRow(', 'queueSearch(value: string');
  const appendMatches = sliceRegion(navigator, 'private appendMatches(', 'export function desktopFileNavigatorKey(');
  if (rowInterface === '') problems.push('✗ Navigator：找不到 DesktopFileNavigatorRow 接口');
  if (appendRows === '') problems.push('✗ Navigator：找不到 append 行构造');
  if (noteRow === '') problems.push('✗ Navigator：找不到 noteRow 行构造');
  if (appendMatches === '') problems.push('✗ Navigator：找不到 appendMatches 行构造');
  expect(problems, 'Navigator', rowInterface,
    /directory: boolean;\s*\n\s*\/\*\*[^\n]*\*\/\s*\n\s*openable: boolean;/,
    'DesktopFileNavigatorRow 增加 openable: boolean');
  expect(problems, 'Navigator', appendRows,
    /directory: file\.kind === NodeKind\.DIRECTORY,\s*\n\s*openable: file\.kind === NodeKind\.DIRECTORY \|\| file\.openable !== false, depth: depth,/,
    '文件树行：目录保持 directory；openable 由 FileNode.openable 传递（缺省可打开）');
  expect(problems, 'Navigator', noteRow,
    /path: '', name: '', directory: false, openable: false, depth: depth, expanded: false, loading: false,/,
    '提示行 openable=false（不参与交互）');
  expect(problems, 'Navigator', appendMatches,
    /rows\.push\(\{ path: node\.path, name: node\.name, directory: node\.directory, openable: node\.openable, depth: depth,\s*\n\s*expanded: expanded, loading: false, spans: node\.spans \}\);/,
    '搜索行把 DesktopFileSearchNode.openable 传入行模型');
  expect(problems, 'Navigator', appendRows,
    /showHidden \|\| !file\.name\.startsWith\('\.'\)/,
    '隐藏项过滤语义不变');
  expect(problems, 'Navigator', appendMatches,
    /const expanded = node\.directory && !this\.collapsedResults\.has\(node\.path\);/,
    '搜索结果目录展开语义不变');

  // 五、渲染层：other→tertiary（优先于 hidden→secondary），普通文件/目录主色不回退。
  const helpers = sliceRegion(pane, 'private fileRowInk(', 'private FileLineDecoration(');
  const nextFocus = sliceRegion(pane, 'function nextNavigatorFocus(', '@Component');
  const select = sliceRegion(pane, 'private select(row: DesktopFileNavigatorRow): void {', 'private fileFocusId(');
  const openPreview = sliceRegion(pane, 'private openPreview(row: DesktopFileNavigatorRow', 'private reloadPreview(');
  const prepareFileOpen = sliceRegion(pane, 'private async prepareFileOpen(row: DesktopFileNavigatorRow)', 'private async refreshFileApplications(');
  const openRequested = sliceRegion(pane, 'private openRequested(): void {', 'private previewPageStart(');
  const fileLine = sliceRegion(pane, 'private FileLine(row: DesktopFileNavigatorRow) {', 'private FileNote(');
  const fileRowKey = sliceRegion(pane, 'private rowKey(row: DesktopFileNavigatorRow): string {', '/** Button takes string or Resource');
  if (helpers === '') problems.push('✗ Pane：找不到 fileRowInk/fileRowBackground 辅助区');
  if (nextFocus === '') problems.push('✗ Pane：找不到 nextNavigatorFocus');
  if (select === '') problems.push('✗ Pane：找不到 select');
  if (openPreview === '') problems.push('✗ Pane：找不到 openPreview');
  if (prepareFileOpen === '') problems.push('✗ Pane：找不到 prepareFileOpen');
  if (openRequested === '') problems.push('✗ Pane：找不到 openRequested');
  if (fileLine === '') problems.push('✗ Pane：找不到 FileLine 构建区');
  if (fileRowKey === '') problems.push('✗ Pane：找不到 rowKey');

  expect(problems, 'Pane.ink', helpers,
    /private fileRowInk\(row: DesktopFileNavigatorRow\): ResourceColor \{\s*\n\s*if \(!row\.openable\) \{ return \$r\('sys\.color\.font_tertiary'\); \}\s*\n\s*return row\.name\.startsWith\('\.'\) \? \$r\('sys\.color\.font_secondary'\) : \$r\('sys\.color\.font_primary'\);\s*\n\s*\}/,
    'fileRowInk：other（不可打开）优先 font_tertiary，hidden（点开头）font_secondary，普通文件/目录 font_primary（FileTree.module.css:90-101）');
  expect(problems, 'Pane.background', helpers,
    /private fileRowBackground\(row: DesktopFileNavigatorRow\): ResourceColor \{\s*\n\s*if \(!row\.openable\) \{ return Color\.Transparent; \}\s*\n\s*if \(this\.navigatorCurrent === row\.path\) \{ return \$r\('app\.color\.desktop_surface_active'\); \}\s*\n\s*return this\.hoveredFileRow === row\.path \? \$r\('app\.color\.desktop_surface_hover'\) : Color\.Transparent;\s*\n\s*\}/,
    'fileRowBackground：other 恒透明（.inactive:hover），当前行/悬停对普通行保持 active/hover（FileTree.module.css:57-70,103-107）');
  expect(problems, 'Pane.openRequested', openRequested,
    /directory: false, openable: true, depth: 0, expanded: false,\s*\n\s*loading: false \}/,
    '通过引用直接预览的行字面量带 openable: true');
  expect(problems, 'Pane.select', select,
    /private select\(row: DesktopFileNavigatorRow\): void \{\s*\n\s*if \(!row\.openable\) \{ return; \}/,
    'select 拒绝不可打开行（不触发打开/预览/展开）');
  expect(problems, 'Pane.openPreview', openPreview,
    /private openPreview\(row: DesktopFileNavigatorRow, navigation\?: FilledPreviewNavigation\): void \{\s*\n\s*if \(!row\.openable\) \{ return; \}/,
    'openPreview 拒绝不可打开行（防御性守卫）');
  expect(problems, 'Pane.prepareFileOpen', prepareFileOpen,
    /row\.directory \|\| !row\.openable\) \{ return; \}/,
    'prepareFileOpen 不解析不可打开行的系统应用');
  expect(problems, 'Pane.focus', nextFocus,
    /rows\[next\]\.note !== undefined \|\| !rows\[next\]\.openable/,
    '键盘上下遍历跳过提示行与不可打开行（FileTree.tsx:264-272 非按钮行不在焦点序列）');
  expect(problems, 'Pane.fileLine', fileLine,
    /\.accessibilityText\(row\.name\)\.accessibilitySelected\(row\.openable && this\.navigatorCurrent === row\.path\)/,
    'other 行不标记为当前无障碍选中');
  expect(problems, 'Pane.fileLine', fileLine,
    /\.focusable\(row\.openable\)\.tabIndex\(row\.openable \? 0 : -1\)(?:\.focusBox\(desktopFocusBox\(\)\))?\.focusOnTouch\(false\)/,
    'other 行不可聚焦（focusable/tabIndex 随 openable）');
  expect(problems, 'Pane.fileLine', fileLine,
    /\.onClick\(\(\): void => \{\s*\n\s*this\.cancelFileMenu\(\);\s*\n\s*if \(!row\.openable\) \{ return; \}\s*\n\s*if \(row\.directory \|\| this\.onOpenFile === undefined\) \{ this\.select\(row\); \}/,
    '点击不可打开行不调用 openFile/select');
  expect(problems, 'Pane.fileLine', fileLine,
    /if \(row\.openable\) \{\s*\n\s*this\.fileMenuMouse\(event, this\.fileTarget\(row\), FILE_ROW_HEIGHT, this\.navigatorRowFocusId\(row\.path\)\);/,
    '不可打开行不响应右键菜单');
  expect(problems, 'Pane.fileLine', fileLine,
    /\.onKeyEvent\(\(event: KeyEvent\): boolean =>\s*\n\s*row\.openable && this\.fileMenuKey\(event, this\.fileTarget\(row\)\)\)/,
    '不可打开行不响应菜单键');
  expect(problems, 'Pane.fileLine', fileLine,
    /\.onAction\(\(event: GestureEvent\): void => \{\s*\n\s*if \(row\.openable\) \{\s*\n\s*this\.fileMenuTouch\(event, this\.fileTarget\(row\), FILE_ROW_HEIGHT, this\.navigatorRowFocusId\(row\.path\)\);/,
    '不可打开行不长按唤起菜单');
  expect(problems, 'Pane.fileLine', fileLine,
    /\.bindContextMenu\(this\.fileMenu\?\.target\.key === this\.fileTarget\(row\)\.key && row\.openable,/,
    '不可打开行不绑定上下文菜单');
  expect(problems, 'Pane.fileLine', fileLine,
    /row\.openable && this\.cancelPendingFileRowMenu\(event, row\)/,
    '不可打开行不参与菜单取消键处理');
  expect(problems, 'Pane.fileLine', fileLine,
    /\.borderRadius\(Radius\.M\)\.backgroundColor\(this\.fileRowBackground\(row\)\)/,
    '行底色仍走 fileRowBackground(row)');
  expect(problems, 'Pane.decoration', sliceRegion(pane, 'private FileLineDecoration(', 'private FileLine('),
    /Span\(span\.text\)\.fontColor\(\$r\('app\.color\.desktop_state_business_primary'\)\)/,
    '搜索命中片段仍为 business primary（不因 other 墨色改动回退）');
  expect(problems, 'Pane.rowKey', fileRowKey,
    /row\.directory\}:\$\{row\.openable\}:\$\{row\.expanded\}:\$\{row\.loading\}/,
    'rowKey 包含 openable，状态变化时行正常刷新');

  return problems;
}

function readSource(root) {
  const files = {};
  for (const name of [WORKSPACE, WIRE, SEARCH, NAVIGATOR, PANE]) {
    const abs = join(root, name);
    files[name] = existsSync(abs) ? norm(readFileSync(abs, 'utf8')) : '';
  }
  return files;
}

/* 变异体：每个都必须让 judge 判红（缺项 / 错误值 / 旧实现）。 */
const MUTANTS = [
  // 模型
  ['FileNode.openable 改为必填（破坏既有构造）', WORKSPACE,
    (t) => t.replace('openable?: boolean;', 'openable: boolean;')],
  ['NodeKind 新增 OTHER 破坏了既有 two-kind 约定', WORKSPACE,
    (t) => t.replace("DIRECTORY = 'directory',\n  FILE = 'file'",
      "DIRECTORY = 'directory',\n  FILE = 'file',\n  OTHER = 'other'")],
  ['Wire：未知 type 当作可打开', WIRE,
    (t) => t.replace("return type === 'file' || type === 'directory';", "return type !== 'directory';")],
  ['Wire：other 被当作目录（entryKindOf 回归）', WIRE,
    (t) => t.replace("return type === 'directory' ? NodeKind.DIRECTORY : NodeKind.FILE;",
      "return type === 'file' ? NodeKind.FILE : NodeKind.DIRECTORY;")],
  ['Wire：投影丢失 openable 标志', WIRE,
    (t) => t.replace('      openable: entryOpenableOf(type),\n', '')],
  // 搜索
  ['搜索：叶子 other 被标成可打开', SEARCH,
    (t) => t.replace("const openable = directory || type === 'file';", 'const openable = true;')],
  ['搜索：祖先提升目录时未同步 openable', SEARCH,
    (t) => t.replace('        node.directory = true;\n        node.openable = true;', '        node.directory = true;')],
  ['搜索：不读取 type 原始取值', SEARCH,
    (t) => t.replace("const type: string = getString(row, 'type') ?? '';", "const type: string = 'file';")],
  ['搜索：节点字面量丢失 openable', SEARCH,
    (t) => t.replace('directory: directory, openable: openable, spans: splitName(name, pattern)',
      'directory: directory, spans: splitName(name, pattern)')],
  // 导航行
  ['导航行：树行 openable 恒 true', NAVIGATOR,
    (t) => t.replace('openable: file.kind === NodeKind.DIRECTORY || file.openable !== false',
      'openable: true')],
  ['导航行：搜索结果行 openable 恒 true', NAVIGATOR,
    (t) => t.replace('directory: node.directory, openable: node.openable, depth: depth,',
      'directory: node.directory, openable: true, depth: depth,')],
  ['导航行：提示行被标成可交互', NAVIGATOR,
    (t) => t.replace("path: '', name: '', directory: false, openable: false, depth: depth",
      "path: '', name: '', directory: false, openable: true, depth: depth")],
  ['导航行：目录不再标记 directory', NAVIGATOR,
    (t) => t.replace('directory: file.kind === NodeKind.DIRECTORY,', 'directory: false,')],
  ['导航行：隐藏项过滤丢失', NAVIGATOR,
    (t) => t.replace("showHidden || !file.name.startsWith('.')", 'true')],
  ['导航行：搜索结果目录不再展开', NAVIGATOR,
    (t) => t.replace('const expanded = node.directory && !this.collapsedResults.has(node.path);',
      'const expanded = false;')],
  // 渲染
  ['other 墨色丢失（不可打开行回退主色）', PANE,
    (t) => t.replace("if (!row.openable) { return $r('sys.color.font_tertiary'); }",
      "if (!row.openable) { return $r('sys.color.font_primary'); }")],
  ['墨色优先级颠倒（hidden 覆盖 other）', PANE,
    (t) => t.replace("    if (!row.openable) { return $r('sys.color.font_tertiary'); }\n    return row.name.startsWith('.') ? $r('sys.color.font_secondary') : $r('sys.color.font_primary');",
      "    if (row.name.startsWith('.')) { return $r('sys.color.font_secondary'); }\n    return row.openable ? $r('sys.color.font_primary') : $r('sys.color.font_tertiary');")],
  ['hidden 墨色丢失', PANE,
    (t) => t.replace("return row.name.startsWith('.') ? $r('sys.color.font_secondary') : $r('sys.color.font_primary');",
      "return $r('sys.color.font_primary');")],
  ['普通文件墨色回退成 secondary', PANE,
    (t) => t.replace(": $r('sys.color.font_primary');", ": $r('sys.color.font_secondary');")],
  ['other 行不再屏蔽 hover/当前行底色', PANE,
    (t) => t.replace('    if (!row.openable) { return Color.Transparent; }\n', '')],
  ['other 行点击仍可打开（select 守卫丢失）', PANE,
    (t) => t.replace('private select(row: DesktopFileNavigatorRow): void {\n    if (!row.openable) { return; }\n',
      'private select(row: DesktopFileNavigatorRow): void {\n')],
  ['other 行点击仍可打开（onClick 守卫丢失）', PANE,
    (t) => t.replace('          this.cancelFileMenu();\n          if (!row.openable) { return; }\n',
      '          this.cancelFileMenu();\n')],
  ['openPreview 守卫丢失', PANE,
    (t) => t.replace('    if (!row.openable) { return; }\n    this.closePreview();',
      '    this.closePreview();')],
  ['prepareFileOpen 仍探测不可打开行', PANE,
    (t) => t.replace('row.directory || !row.openable) { return; }', 'row.directory) { return; }')],
  ['openRequested 行字面量丢失 openable', PANE,
    (t) => t.replace('directory: false, openable: true, depth: 0', 'directory: false, depth: 0')],
  ['键盘遍历不再跳过不可打开行', PANE,
    (t) => t.replace('(rows[next].note !== undefined || !rows[next].openable)',
      '(rows[next].note !== undefined)')],
  ['不可打开行仍可聚焦', PANE,
    (t) => t.replace('.focusable(row.openable).tabIndex(row.openable ? 0 : -1)',
      '.focusable(true).tabIndex(0)')],
  ['不可打开行删除 focusable 守卫', PANE,
    (t) => t.replace('.focusable(row.openable).tabIndex(row.openable ? 0 : -1)',
      '.tabIndex(row.openable ? 0 : -1)')],
  ['不可打开行删除 tabIndex 守卫', PANE,
    (t) => t.replace('.focusable(row.openable).tabIndex(row.openable ? 0 : -1).focusBox(desktopFocusBox())',
      '.focusable(row.openable).focusBox(desktopFocusBox())')],
  ['不可打开行仍响应右键', PANE,
    (t) => t.replace('          if (row.openable) {\n            this.fileMenuMouse',
      '          if (row.openable || true) {\n            this.fileMenuMouse')],
  ['不可打开行仍响应菜单键', PANE,
    (t) => t.replace('          row.openable && this.fileMenuKey(event, this.fileTarget(row)))',
      '          this.fileMenuKey(event, this.fileTarget(row)))')],
  ['不可打开行仍可长按唤菜单', PANE,
    (t) => t.replace('            if (row.openable) {\n              this.fileMenuTouch',
      '            if (row.openable || true) {\n              this.fileMenuTouch')],
  ['不可打开行仍绑定上下文菜单', PANE,
    (t) => t.replace('this.fileTarget(row).key && row.openable,', 'this.fileTarget(row).key,')],
  ['rowKey 丢失 openable', PANE,
    (t) => t.replace('${row.directory}:${row.openable}:${row.expanded}', '${row.directory}:${row.expanded}')],
  ['搜索命中色回退 sys.color.brand', PANE,
    (t) => t.replace("Span(span.text).fontColor($r('app.color.desktop_state_business_primary'))",
      "Span(span.text).fontColor($r('sys.color.brand'))")],
];

export function selfTest(files) {
  const failures = [];
  const original = judge(files);
  if (original.length > 0) {
    failures.push('基线源码未通过：' + original[0]);
  }
  for (const [name, file, mutate] of MUTANTS) {
    const before = files[file] ?? '';
    const mutated = norm(mutate(before));
    if (mutated === before) {
      failures.push(`变异体未生效（锚点漂移）：${name}`);
      continue;
    }
    const result = judge({ ...files, [file]: mutated });
    if (result.length === 0) {
      failures.push(`变异体未被判红：${name}`);
    }
  }
  return { failures, count: MUTANTS.length };
}

function runMain() {
  const files = readSource(ROOT);
  const problems = judge(files);
  if (problems.length === 0) {
    console.log('✓ 文件树 other 行模型与墨色检查通过（Workspace/Wire/SearchResults/Navigator/FilesPane）');
    return 0;
  }
  for (const problem of problems) console.log(problem);
  console.log(`✗ 文件树 other 行检查失败：${problems.length} 项`);
  return 1;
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