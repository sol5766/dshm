#!/usr/bin/env node
/**
 * 门禁：文件面板（DesktopFilesPane）大目录与预览切换性能不回退（r5 任务 15）。
 *
 * 背景（随包核心 0.3.0-rc.2+dshm.40）：
 * - dsh-client-ui-sidebar-files FileTree.tsx:297-298 以 `.map` 渲染条目、hover 由 CSS
 *   FileTree.module.css:57-70 的 `.row:hover` 完成；原生 ArkUI 用共享 @State hoveredFileRow，
 *   本门禁锁定已落地的安全优化：
 *   1. 每行 fileTarget 按行对象缓存（WeakMap），hover/选中/菜单更新不重复分配对象；
 *   2. 每行 ForEach 键按行对象 + 查询串缓存，避免无变化时整列表重拼；
 *   3. 头部菜单目标缓存 + 根尾斜杠正则常量化（不在每次调用 new RegExp）；
 *   4. 非当前菜单的 ContextMenuOptions 按普通 / compact 档各共享一个惰性构造的 idle 对象；
 *   5. drawNavigator 仅在视图快照实际变化时写 @State navigatorView；
 *   6. 行为不回退：行 hover 洗色、focus ring + row.openable、other/hidden 墨色、
 *      List+ForEach+rowKey、纯文本预览单 Text（换行/不换行）。
 *
 * 用法：
 *   node tools/check-files-pane-performance.mjs
 *   node tools/check-files-pane-performance.mjs --self-test
 *
 * 退出码：0 通过；1 判定失败；2 --self-test 有变异体没生效/没判红。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PANE = 'entry/src/main/ets/desktop/DesktopFilesPane.ets';

const norm = (text) => text.replace(/\r\n/g, '\n');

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

export function loadSource(root = ROOT) {
  const abs = join(root, PANE);
  return existsSync(abs) ? norm(readFileSync(abs, 'utf8')) : '';
}

export function judge(files) {
  const problems = [];
  const pane = files[PANE] ?? '';
  if (pane.trim() === '') {
    return ['✗ 找不到 ' + PANE];
  }

  const regions = {
    fileTarget: sliceRegion(pane, 'private fileTarget(row: DesktopFileNavigatorRow): WorkspaceFileMenuTarget {',
      'private headerFileTarget()'),
    headerTarget: sliceRegion(pane, 'private headerFileTarget(): WorkspaceFileMenuTarget {', 'private previewHeadingPath()'),
    contextOptions: sliceRegion(pane, 'private fileContextOptions(key: string): ContextMenuOptions {',
      'private cancelFileMenu('),
    rowKey: sliceRegion(pane, 'private rowKey(row: DesktopFileNavigatorRow): string {', 'private previewToggleLabel()'),
    sameView: sliceRegion(pane, 'function sameDesktopFileNavigatorView(', 'export struct DesktopFilesPane'),
    drawNavigator: sliceRegion(pane, 'private drawNavigator(view: DesktopFileNavigatorView): void {',
      'private restoreNavigatorScroll('),
    navList: sliceRegion(pane, 'List({ scroller: this.navigatorScroller }) {',
      '.width(\'100%\').layoutWeight(1).padding({ top: 8, left: 8, right: 8, bottom: 8 })'),
    fileLine: sliceRegion(pane, 'private FileLine(row: DesktopFileNavigatorRow) {', 'private FileNote('),
    previewBody: sliceRegion(pane, 'private PreviewBody() {', 'private FileNavigatorContents()'),
  };
  for (const [name, text] of Object.entries(regions)) {
    if (text === '') problems.push(`✗ 找不到 ${name} 构建/方法区`);
  }

  // 一、每行 fileTarget 缓存
  expect(problems, '字段', pane,
    /private readonly fileTargetCache: WeakMap<DesktopFileNavigatorRow, WorkspaceFileMenuTarget> = new WeakMap\(\);/,
    '缺少 fileTargetCache（WeakMap<Row, WorkspaceFileMenuTarget>）');
  expect(problems, 'fileTarget', regions.fileTarget,
    /const cached = this\.fileTargetCache\.get\(row\);\s*\n\s*if \(cached !== undefined\) \{ return cached; \}/,
    'fileTarget 必须先查缓存并命中即返回');
  expect(problems, 'fileTarget', regions.fileTarget,
    /this\.fileTargetCache\.set\(row, target\);/,
    'fileTarget 缓存未写入 WeakMap');
  expect(problems, 'fileTarget', regions.fileTarget,
    /const target: WorkspaceFileMenuTarget = \{ key: \(row\.spans === undefined \? 'tree:' : 'result:'\) \+ row\.path,\s*\n\s*path: row\.path, name: row\.name, directory: row\.directory \};/,
    'fileTarget 目标对象字段/键规则被改动');
  if (regions.fileTarget.includes('return { key:')) {
    problems.push('✗ fileTarget 仍直接返回新对象字面量（每次调用都分配）');
  }
  const getAt = regions.fileTarget.indexOf('fileTargetCache.get(row)');
  const setAt = regions.fileTarget.indexOf('fileTargetCache.set(row, target)');
  if (!(getAt >= 0 && setAt > getAt && regions.fileTarget.indexOf('const target:') > getAt)) {
    problems.push('✗ fileTarget 应先查缓存、未命中再构造并写缓存');
  }
  expect(problems, 'FileLine', regions.fileLine,
    /\.bindContextMenu\(this\.fileMenu\?\.target\.key === this\.fileTarget\(row\)\.key && row\.openable,/,
    '行 bindContextMenu 条件应继续走缓存后的 fileTarget(row).key（且保持 row.openable 约束）');

  // 二、每行 ForEach 键缓存
  expect(problems, '字段', pane,
    /private readonly rowKeyCache: WeakMap<DesktopFileNavigatorRow, FilesPaneRowKeyEntry> = new WeakMap\(\);/,
    '缺少 rowKeyCache（WeakMap<Row, FilesPaneRowKeyEntry>）');
  expect(problems, 'rowKey', regions.rowKey,
    /const query = this\.navigatorView\.query;\s*\n\s*const cached = this\.rowKeyCache\.get\(row\);\s*\n\s*if \(cached !== undefined && cached\.query === query\) \{ return cached\.key; \}/,
    'rowKey 缓存命中必须校验当前查询串');
  expect(problems, 'rowKey', regions.rowKey,
    /const entry: FilesPaneRowKeyEntry = \{ query: query, key: key \};\s*\n\s*this\.rowKeyCache\.set\(row, entry\);\s*\n\s*return key;/,
    'rowKey 未把构造出的键写回缓存');
  expect(problems, 'rowKey', regions.rowKey,
    /`\$\{view\}\$\{row\.path\}:\$\{row\.depth\}:\$\{row\.directory\}:\$\{row\.openable\}:\$\{row\.expanded\}:\$\{row\.loading\}\$\{note\}`/,
    'rowKey 字段组成不得变化');
  const keyGetAt = regions.rowKey.indexOf('rowKeyCache.get(row)');
  const keyBuildAt = regions.rowKey.indexOf('const view =');
  if (!(keyGetAt >= 0 && keyBuildAt > keyGetAt)) {
    problems.push('✗ rowKey 应先查缓存再拼接模板串');
  }
  if (regions.rowKey.includes('return `${view}${row.path}')) {
    problems.push('✗ rowKey 仍直接 return 新拼字符串（未走缓存）');
  }

  // 三、头部菜单目标缓存 + 尾斜杠正则常量
  expect(problems, 'const', pane, /const FILE_TRAILING_SLASH = new RegExp\('\/\+\$'\);/,
    '缺少常量化 FILE_TRAILING_SLASH 正则');
  if (regions.headerTarget.includes('new RegExp(')) {
    problems.push('✗ headerFileTarget 每次调用仍新建 RegExp');
  }
  expect(problems, 'headerFileTarget', regions.headerTarget,
    /const cacheKey = \(file === undefined \? 'root\\0' : 'file\\0' \+ file\.path \+ '\\0' \+ file\.name \+ '\\0'\) \+ rawRoot;/,
    'headerFileTarget 缓存键应覆盖选中文件（路径/文件名）与根路径');
  expect(problems, 'headerFileTarget', regions.headerTarget,
    /if \(this\.headerTargetKey === cacheKey && this\.headerTargetValue !== undefined\) \{ return this\.headerTargetValue; \}/,
    'headerFileTarget 缺少缓存命中返回');
  expect(problems, 'headerFileTarget', regions.headerTarget,
    /const root = rawRoot\.replace\(FILE_TRAILING_SLASH, ''\);/,
    'headerFileTarget 应使用常量正则裁尾斜杠');
  expect(problems, 'headerFileTarget', regions.headerTarget,
    /this\.headerTargetKey = cacheKey;\s*\n\s*this\.headerTargetValue = target;\s*\n\s*return target;/,
    'headerFileTarget 未写回缓存');
  expect(problems, 'headerFileTarget', regions.headerTarget,
    /\{ key: 'root', path: '\.', name: root\.slice\(root\.lastIndexOf\('\/'\) \+ 1\) \|\| rawRoot, directory: true \} :\s*\n\s*\{ key: 'preview', path: file\.path, name: file\.name, directory: false \};/,
    'headerFileTarget 目标字段/回退名规则（|| rawRoot）被改动');

  // 四、非活动菜单 ContextMenuOptions 按普通 / compact 档共享两份 idle 缓存
  expect(problems, '字段', pane,
    /private idleFileContextOptions\?: ContextMenuOptions = undefined;/,
    '缺少 idleFileContextOptions 惰性缓存字段（普通档）');
  expect(problems, '字段', pane,
    /private idleFileContextCompactOptions\?: ContextMenuOptions = undefined;/,
    '缺少 idleFileContextCompactOptions 惰性缓存字段（compact 档）');
  expect(problems, 'fileContextOptions', regions.contextOptions,
    /const visible = this\.fileMenu;\s*\n\s*const compact = fileContextCompact\(key\);\s*\n(?:\s*\/\/[^\n]*\n)*\s*const radius = compact \? DESKTOP_MENU_RADIUS : DESKTOP_RADIUS_LG;/,
    '半径必须随 fileContextCompact 档位切换（compact→DESKTOP_MENU_RADIUS，普通→DESKTOP_RADIUS_LG）');
  expect(problems, 'fileContextOptions', regions.contextOptions,
    /if \(visible\?\.target\.key !== key\) \{\s*\n\s*const cached = compact \? this\.idleFileContextCompactOptions : this\.idleFileContextOptions;\s*\n\s*if \(cached !== undefined\) \{ return cached; \}\s*\n\s*const idle: MenuOptions = desktopMenuOptions\(Placement\.BottomLeft, radius\);\s*\n\s*const options: ContextMenuOptions = \{ placement: Placement\.BottomLeft, borderRadius: radius,\s*\n\s*systemMaterial: idle\.systemMaterial \};\s*\n\s*if \(compact\) \{ this\.idleFileContextCompactOptions = options; \} else \{ this\.idleFileContextOptions = options; \}\s*\n\s*return options;\s*\n\s*\}/,
    '非当前菜单的 options 应按档复用两份 idle 缓存（普通 / compact），不得每次重建或混用');
  expect(problems, 'fileContextOptions', regions.contextOptions,
    /const options: MenuOptions = desktopMenuOptions\(Placement\.BottomLeft, radius\);\s*\n\s*const serial = visible\.serial;\s*\n\s*return \{ placement: Placement\.BottomLeft, borderRadius: radius,\s*\n\s*systemMaterial: options\.systemMaterial, offset: visible\.offset,\s*\n\s*onDisappear: \(\): void => \{ this\.finishFileMenu\(serial\); \} \};/,
    '当前菜单 options 的位置 / 材质 / 圆角 / offset / onDisappear(serial) 行为丢失');
  if (!/desktopMenuOptions\(Placement\.BottomLeft, radius\)/.test(regions.contextOptions)) {
    problems.push('✗ fileContextOptions 不再经 desktopMenuOptions（沉浸材质配置丢失）');
  }

  // 五、drawNavigator 无变化时不写 @State navigatorView
  expect(problems, 'sameDesktopFileNavigatorView', regions.sameView,
    /function sameDesktopFileNavigatorView\(previous: DesktopFileNavigatorView, view: DesktopFileNavigatorView\): boolean \{/,
    '缺少 sameDesktopFileNavigatorView 比较函数');
  const compared = [
    ['open', 'previous.open === view.open'],
    ['width', 'previous.width === view.width'],
    ['rows', 'previous.rows === view.rows'],
    ['matches', 'previous.matches === view.matches'],
    ['query', 'previous.query === view.query'],
    ['preferences', 'previous.preferences === view.preferences'],
    ['found', 'previous.found === view.found'],
    ['searching', 'previous.searching === view.searching'],
    ['rootLoading', 'previous.rootLoading === view.rootLoading'],
    ['rootTruncated', 'previous.rootTruncated === view.rootTruncated'],
    ['notice', 'previous.notice === view.notice'],
    ['searchNotice', 'previous.searchNotice === view.searchNotice'],
  ];
  for (const [field, snippet] of compared) {
    if (!regions.sameView.includes(snippet)) {
      problems.push(`✗ sameDesktopFileNavigatorView 漏比较字段 ${field}（会导致无变化/有变化判断失真）`);
    }
  }
  expect(problems, 'drawNavigator', regions.drawNavigator,
    /if \(!sameDesktopFileNavigatorView\(previous, view\)\) \{ this\.navigatorView = view; \}/,
    'drawNavigator 应在快照内容一致时跳过 navigatorView 赋值');
  const viewWrites = (regions.drawNavigator.match(/this\.navigatorView = view;/g) ?? []).length;
  if (viewWrites !== 1) {
    problems.push(`✗ drawNavigator 中 navigatorView 赋值应为 1 处受守卫（当前 ${viewWrites} 处）`);
  }

  // 六、既有行为不回退
  expect(problems, 'List', regions.navList,
    /ForEach\(this\.navigatorRows\(\), \(row: DesktopFileNavigatorRow\): void => \{\s*\n\s*ListItem\(\) \{ this\.FileLine\(row\) \}\s*\n\s*\}, \(row: DesktopFileNavigatorRow\): string => this\.rowKey\(row\)\)/,
    '文件树仍应是 List + ForEach(navigatorRows) 并按 rowKey 建键');
  expect(problems, 'FileLine', regions.fileLine,
    /\.onHover\(\(hovered: boolean\): void => \{\s*\n?\s*if \(hovered\) \{ this\.hoveredFileRow = row\.path; \}\s*\n?\s*else if \(this\.hoveredFileRow === row\.path\) \{ this\.hoveredFileRow = ''; \}/,
    '行 hover 仍应只记录/清理当前行 hoveredFileRow');
  expect(problems, 'FileLine', regions.fileLine,
    /\.focusable\(row\.openable\)\.tabIndex\(row\.openable \? 0 : -1\)\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/,
    'row.openable 焦点约束与 focusBox 丢失');
  expect(problems, 'helper', pane,
    /if \(!row\.openable\) \{ return \$r\('app\.color\.desktop_surface_label_tertiary'\); \}/,
    'other 不可打开行 label-tertiary 墨色丢失');
  expect(problems, 'helper', pane,
    /return this\.hoveredFileRow === row\.path \? \$r\('app\.color\.desktop_surface_hover'\) : Color\.Transparent;/,
    '非当前行 hover 洗色丢失');
  const plainTexts = (regions.previewBody.match(/Text\(this\.preview\.text\)/g) ?? []).length;
  if (plainTexts < 2) {
    problems.push(`✗ 纯文本预览换行/不换行仍应各用单个 Text(this.preview.text)（当前 ${plainTexts} 处）`);
  }

  // A hidden preview releases a versioned stream and compares before restarting the renderer.
  const watch = sliceRegion(pane, 'private syncPreviewWatch()', 'private closePreview()');
  const verify = sliceRegion(pane, 'private verifyPreviewAfterShow()', 'private syncPreviewWatch()');
  expect(problems, 'preview watch', watch,
    /!this\.shown && this\.previewRenderedVersion !== ''\) \{\s*this\.stopPreviewWatch\(\);\s*return;/,
    '隐藏时仅解除已有版本的预览订阅');
  expect(problems, 'preview watch', watch, /token !== this\.previewWatchToken/,
    '丢弃旧订阅的回调');
  expect(problems, 'preview version', verify,
    /this\.cancelPreviewWatch === undefined \|\| this\.previewWatchReady/,
    '等文件变化订阅就绪或不可用后对照版本');
  expect(problems, 'preview version', verify,
    /version === this\.previewRenderedVersion\) \{ return; \}/,
    '文件版本未变时保持当前预览，不重读文件');

  return problems;
}

function runMain() {
  const files = { [PANE]: loadSource(ROOT) };
  const problems = judge(files);
  if (problems.length === 0) {
    console.log('✓ 文件面板大目录/预览切换性能门禁通过（DesktopFilesPane.ets）');
    return 0;
  }
  for (const problem of problems) console.log(problem);
  console.log(`✗ 文件面板性能门禁失败：${problems.length} 项`);
  return 1;
}

/* 变异体：每个都必须让 judge 判红（缺项 / 旧实现 / 行为回退）。 */
const MUTANTS = [
  ['隐藏时不释放已知版本的预览订阅',
    (text) => text.replace("if (!this.shown && this.previewRenderedVersion !== '') {", 'if (false) {')],
  ['重显时在订阅 ready 前过早检查版本',
    (text) => text.replace('this.cancelPreviewWatch === undefined || this.previewWatchReady', 'true')],
  ['重显时同一文件版本仍重读',
    (text) => text.replace('version === this.previewRenderedVersion) { return; }', 'false) { return; }')],
  ['fileTarget 回退为每次新建对象',
    (t) => t.replace(`  private fileTarget(row: DesktopFileNavigatorRow): WorkspaceFileMenuTarget {
    const cached = this.fileTargetCache.get(row);
    if (cached !== undefined) { return cached; }
    const target: WorkspaceFileMenuTarget = { key: (row.spans === undefined ? 'tree:' : 'result:') + row.path,
      path: row.path, name: row.name, directory: row.directory };
    this.fileTargetCache.set(row, target);
    return target;
  }`,
    `  private fileTarget(row: DesktopFileNavigatorRow): WorkspaceFileMenuTarget {
    return { key: (row.spans === undefined ? 'tree:' : 'result:') + row.path,
      path: row.path, name: row.name, directory: row.directory };
  }`)],
  ['fileTarget 命中后不写入缓存',
    (t) => t.replace('    this.fileTargetCache.set(row, target);\n    return target;',
      '    return target;')],
  ['rowKey 回退为无缓存模板串',
    (t) => t.replace(`  private rowKey(row: DesktopFileNavigatorRow): string {
    const query = this.navigatorView.query;
    const cached = this.rowKeyCache.get(row);
    if (cached !== undefined && cached.query === query) { return cached.key; }
    const view = row.spans === undefined ? '' : query.trim() + ':';
    const note = row.note === undefined ? '' : \`:note:\${row.note}:\${row.noteText ?? ''}\`;
    const key = \`\${view}\${row.path}:\${row.depth}:\${row.directory}:\${row.openable}:\${row.expanded}:\${row.loading}\${note}\`;
    const entry: FilesPaneRowKeyEntry = { query: query, key: key };
    this.rowKeyCache.set(row, entry);
    return key;
  }`,
    `  private rowKey(row: DesktopFileNavigatorRow): string {
    const view = row.spans === undefined ? '' : this.navigatorView.query.trim() + ':';
    const note = row.note === undefined ? '' : \`:note:\${row.note}:\${row.noteText ?? ''}\`;
    return \`\${view}\${row.path}:\${row.depth}:\${row.directory}:\${row.openable}:\${row.expanded}:\${row.loading}\${note}\`;
  }`)],
  ['rowKey 缓存忽略查询串',
    (t) => t.replace('if (cached !== undefined && cached.query === query) { return cached.key; }',
      'if (cached !== undefined) { return cached.key; }')],
  ['headerFileTarget 回退每次 new RegExp',
    (t) => t.replace("const root = rawRoot.replace(FILE_TRAILING_SLASH, '');",
      "const root = rawRoot.replace(new RegExp('/+$'), '');")],
  ['headerFileTarget 去掉缓存命中',
    (t) => t.replace('    if (this.headerTargetKey === cacheKey && this.headerTargetValue !== undefined) { return this.headerTargetValue; }\n', '')],
  ['fileContextOptions 回退每次分配 idle 对象',
    (t) => t.replace(`    if (visible?.target.key !== key) {
      const cached = compact ? this.idleFileContextCompactOptions : this.idleFileContextOptions;
      if (cached !== undefined) { return cached; }
      const idle: MenuOptions = desktopMenuOptions(Placement.BottomLeft, radius);
      const options: ContextMenuOptions = { placement: Placement.BottomLeft, borderRadius: radius,
        systemMaterial: idle.systemMaterial };
      if (compact) { this.idleFileContextCompactOptions = options; } else { this.idleFileContextOptions = options; }
      return options;
    }`,
    `    if (visible?.target.key !== key) {
      const idle: MenuOptions = desktopMenuOptions(Placement.BottomLeft, radius);
      return { placement: Placement.BottomLeft, borderRadius: radius, systemMaterial: idle.systemMaterial };
    }`)],
  ['fileContextOptions 双档共用同一 idle 缓存',
    (t) => t.replace('const cached = compact ? this.idleFileContextCompactOptions : this.idleFileContextOptions;',
      'const cached = this.idleFileContextOptions;')],
  ['fileContextOptions 双档写回同一缓存',
    (t) => t.replace('if (compact) { this.idleFileContextCompactOptions = options; } else { this.idleFileContextOptions = options; }',
      'this.idleFileContextOptions = options;')],
  ['fileContextOptions 半径不随档切换（普通也 12）',
    (t) => t.replace('const radius = compact ? DESKTOP_MENU_RADIUS : DESKTOP_RADIUS_LG;',
      'const radius = DESKTOP_MENU_RADIUS;')],
  ['fileContextOptions 半径不随档切换（compact 也 16）',
    (t) => t.replace('const radius = compact ? DESKTOP_MENU_RADIUS : DESKTOP_RADIUS_LG;',
      'const radius = DESKTOP_RADIUS_LG;')],
  ['fileContextOptions idle 圆角回退 12',
    (t) => t.replace(`const options: ContextMenuOptions = { placement: Placement.BottomLeft, borderRadius: radius,`,
      `const options: ContextMenuOptions = { placement: Placement.BottomLeft, borderRadius: DESKTOP_MENU_RADIUS,`)],
  ['fileContextOptions 当前菜单圆角回退 12',
    (t) => t.replace(`    return { placement: Placement.BottomLeft, borderRadius: radius,
      systemMaterial: options.systemMaterial, offset: visible.offset,`,
      `    return { placement: Placement.BottomLeft, borderRadius: DESKTOP_MENU_RADIUS,
      systemMaterial: options.systemMaterial, offset: visible.offset,`)],
  ['fileContextOptions 当前菜单丢失 offset',
    (t) => t.replace(`systemMaterial: options.systemMaterial, offset: visible.offset,
      onDisappear: (): void => { this.finishFileMenu(serial); } };`,
    `systemMaterial: options.systemMaterial,
      onDisappear: (): void => { this.finishFileMenu(serial); } };`)],
  ['fileContextOptions 当前菜单丢失沉浸材质',
    (t) => t.replace(`systemMaterial: options.systemMaterial, offset: visible.offset,
      onDisappear: (): void => { this.finishFileMenu(serial); } };`,
    `offset: visible.offset,
      onDisappear: (): void => { this.finishFileMenu(serial); } };`)],
  ['fileContextOptions 丢失 onDisappear',
    (t) => t.replace(`      systemMaterial: options.systemMaterial, offset: visible.offset,
      onDisappear: (): void => { this.finishFileMenu(serial); } };`,
    `      systemMaterial: options.systemMaterial, offset: visible.offset };`)],
  ['drawNavigator 回退无条件赋 view',
    (t) => t.replace('if (!sameDesktopFileNavigatorView(previous, view)) { this.navigatorView = view; }',
      'this.navigatorView = view;')],
  ['sameDesktopFileNavigatorView 漏比较 rows',
    (t) => t.replace('previous.rows === view.rows && previous.matches === view.matches', 'previous.matches === view.matches')],
  ['sameDesktopFileNavigatorView 漏比较 found',
    (t) => t.replace('previous.preferences === view.preferences && previous.found === view.found', 'previous.preferences === view.preferences')],
  ['行为回退：文件树行丢 focusBox',
    (t) => t.replace('.focusable(row.openable).tabIndex(row.openable ? 0 : -1).focusBox(desktopFocusBox()).focusOnTouch(false)',
      '.focusable(row.openable).tabIndex(row.openable ? 0 : -1).focusOnTouch(false)')],
  ['行为回退：other 行墨色回退主色',
    (t) => t.replace("if (!row.openable) { return $r('app.color.desktop_surface_label_tertiary'); }",
      "if (!row.openable) { return $r('app.color.desktop_surface_label_primary'); }")],
  ['行为回退：行 hover 不再记录 hoveredFileRow',
    (t) => t.replace('if (hovered) { this.hoveredFileRow = row.path; }\n          else if (this.hoveredFileRow === row.path) { this.hoveredFileRow = \'\'; }',
      'if (hovered) { this.hoveredFileRow = \'\'; }')],
  ['行为回退：纯文本预览被拆成非 preview.text 文本',
    (t) => t.replaceAll('Text(this.preview.text)', 'Text(this.preview.text.slice(0, 0))')],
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
    const result = judge({ ...files, [PANE]: mutated });
    if (result.length === 0) {
      failures.push(`变异体未被判红：${name}`);
    }
  }
  return { failures, count: MUTANTS.length };
}

function runSelfTest() {
  const files = { [PANE]: loadSource(ROOT) };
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