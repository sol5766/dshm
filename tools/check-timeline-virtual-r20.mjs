#!/usr/bin/env node
// R20 任务 E 门禁：Timeline 主列表虚拟化（List + LazyForEach + IDataSource 增量源，R15 P-12 残差）。
// 只读 DesktopTimelinePane.ets；--self-test 对关键锚点做变异（含旧主列表 ForEach 回归）并确认判红。
//
// 覆盖：
//   - 主任务树列表 / 报告详情子报告列表均改用 List + LazyForEach，旧 ForEach(visibleTasks / report.children 不得回退
//   - 两个 IDataSource 源（totalCount/getData/register/unregister + ADD/DELETE/CHANGE 增量通知 / RELOAD 回退）
//   - 稳定 key（taskRowKey 复合 key + WeakMap 缓存；reportRowKey id + 内容指纹）、cachedCount 6、scroller 复用 this.scroll
//   - List 滚动状态记忆/恢复链路（onDidScroll/saveScroll/scheduleScrollRestore/scrollMeasured）保留
//   - Timeline 树缩进/折叠键/悬停/焦点归还/空态/子报告折叠/删选键不变
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TIMELINE = 'entry/src/main/ets/desktop/DesktopTimelinePane.ets';

export function judge(text) {
  const t = (text ?? '').replace(/\r\n/g, '\n');
  const problems = [];
  const need = (ok, msg) => { if (!ok) problems.push(msg); };
  const count = (needle) => t.split(needle).length - 1;
  const has = (needle) => t.includes(needle);

  // 1) 主任务树列表：List + LazyForEach + 增量 IDataSource
  need(has('class TimelineTaskListSource implements IDataSource {'), '缺少 TimelineTaskListSource IDataSource 实现');
  need(has('class TimelineReportListSource implements IDataSource {'), '缺少 TimelineReportListSource IDataSource 实现');
  need(count('totalCount(): number { return this.items.length; }') === 2,
    '两个 IDataSource 源需各自实现 totalCount()');
  need(has('getData(index: number): DesktopTimelineTask') && has('getData(index: number): string'),
    '两个 IDataSource 源需各自实现 getData()');
  need(count('\n  registerDataChangeListener(listener: DataChangeListener): void {') === 2 &&
    count('\n  unregisterDataChangeListener(listener: DataChangeListener): void {') === 2,
    '两个 IDataSource 源需注册/注销 DataChangeListener');
  need(has('DataOperationType.ADD') && has('DataOperationType.DELETE') &&
    has('DataOperationType.CHANGE') && has('DataOperationType.RELOAD'),
    '增量通知需覆盖 ADD/DELETE/CHANGE 与 RELOAD 回退');
  need(count('listener.onDatasetChange(operations);') >= 2,
    '两个 IDataSource 源需通过 onDatasetChange 发增量通知');

  need(has('List({ space: 9, scroller: this.scroll }) {'), '主任务树根列表需为 List 且绑定 this.scroll（space 9）');
  need(has('LazyForEach(this.taskListSource, (task: DesktopTimelineTask): void => {'),
    '主任务树需 LazyForEach(this.taskListSource)');
  need(!has('ForEach(this.visibleTasks('), '旧主列表 ForEach(this.visibleTasks(...)) 不得回退');
  need(has('private taskRowKey(tree: DesktopTimelineTree, task: DesktopTimelineTask): string {') &&
    has("const key = tree.id + ':' + task.id + ':' + task.status + ':' + task.progress + ':' +\n      task.title + ':' + task.note + ':' + task.priority + ':' + task.depth + ':' + task.children;") &&
    has('this.taskKeyCache.set(task, key);'),
    '主任务行需稳定复合 key（tree/task 内容指纹）并缓存');
  need(has('}, (task: DesktopTimelineTask): string => this.taskRowKey(this.selectedTree()!, task))'),
    '主任务 LazyForEach keyGenerator 需走 taskRowKey');
  need(has('this.taskListSource.reset(rows, keys);'), '主任务列表需经 syncTaskList 增量同步可见行');

  // 2) 报告详情子报告列表：List + LazyForEach
  need(has('List({ space: 8, scroller: this.scroll }) {'), '报告详情正文需为 List 且绑定 this.scroll（space 8）');
  need(has('LazyForEach(this.reportListSource, (id: string): void => {'), '子报告列表需 LazyForEach(this.reportListSource)');
  need(!has('ForEach(report.children'), '旧子报告 ForEach(report.children...) 不得回退');
  need(has('private reportRowKey(id: string): string {') &&
    has("return id + ':' + report.level + ':' + report.start + ':' + report.end + ':' +\n      (report.progress[0] ?? '') + ':' + report.children.length;"),
    '子报告行需稳定 key（id + 内容指纹）');
  need(has('}, (id: string): string => this.reportRowKey(id))'), '子报告 LazyForEach keyGenerator 需走 reportRowKey');
  need(has('this.reportListSource.reset(ids, ids.map((id: string): string => this.reportRowKey(id)));'),
    '子报告列表需经 syncReportList 同步');
  need(has('this.subReportsOpen = !this.subReportsOpen; this.syncReportList();'),
    '子报告折叠切换需同步懒加载源');
  need(has('if (this.subReportsOpen) {') && has('if (report.children.length > 0) {'),
    '子报告列表受折叠态与 children 数控制');

  // 3) 列表参数与滚动 / 焦点不变量
  need(count('.cachedCount(6)') === 2, '两处 List 需设 cachedCount(6)');
  need(count('.scrollBar(BarState.Auto).edgeEffect(EdgeEffect.None)') === 2,
    'List 滚动条/回弹需与旧 Scroll 默认一致（BarState.Auto + EdgeEffect.None）');
  need(has("}.key('desktopTimelineDetailViewport').id(TIMELINE_TABPANEL_ID).layoutWeight(1).width('100%').align(Alignment.TopStart)\n            .focusable(true).tabIndex(0)"),
    'List tabpanel 需保留 focusable/tabIndex 与固定 id');
  need(has('this.scroll.scrollTo({ xOffset: 0, yOffset: offset, animation: false });') &&
    has('private scheduleScrollRestore(): void {') &&
    count('this.saveScroll(this.recordedScrollOffset());') >= 6 &&
    count('this.scrollMeasured = Number(area.height) > 0;') === 3 &&
    count('.onDisAppear((): void => { this.scrollMeasured = false; })') === 3,
    'List 分支需完整保留滚动测量/记忆/恢复链路（scrollMeasured/onDidScroll/saveScroll/scheduleScrollRestore）');
  need(count('this.syncTaskList();') >= 7 && count('this.syncReportList();') >= 9,
    '视图/浏览态/折叠/导航/焦点切换路径需调用 syncTaskList/syncReportList');

  // 4) Timeline 既有行为/无障碍不变量
  need(has('private TaskListHeader(tree?: DesktopTimelineTree) {') && has('private ReportDetailBody(report: DesktopTimelineReport) {'),
    '根列表头与报告正文需拆为独立 @Builder 供 ListItem 承载');
  need(has('this.TreeNavigation(tree)') && has('this.TreeControl({ kind: \'tree\', tree: tree.id, id: \'\' })'),
    'TaskListHeader 需保留树切换与播放控制');
  need(has("desktop_timeline_no_tasks") && has("desktop_timeline_tree_unavailable") &&
    has("desktop_timeline_open_active_tree") && has("desktop_timeline_import_tree"),
    '空态（无任务/树失效/打开活动树/导入树）锚点不得丢失');
  need(has('.id(\'desktopTimelineTask-\' + task.id)') && has(".key('desktopTimelineFold-' + task.id)"),
    '任务行 id 与折叠键需保留');
  need(has('DESKTOP_TL_TREE_CONTENT_BASE + this.taskIndentLevel(task.depth) * DESKTOP_TL_TREE_STEP'),
    '任务树缩进/连接线几何不得改变');
  need(has('this.hoveredTask === task.id ? $r(') && has('this.hoveredReport === report.id'),
    '任务/报告悬停态需保留');
  need(has("ids.push('desktopTimelineTask-' + closed.id);") && has("ids.push('desktopTimelineReportChild-' + closed.id);"),
    '详情返回焦点归还 id 需保留');
  need(has(".key('desktopTimelineChildReportsToggle').constraintSize({ minHeight: 30 })") &&
    has(".margin({ top: 16 }).padding({ top: 10 })\n            .border({ width: { top: 0.5 }, color: $r('app.color.desktop_hairline_l1') })"),
    '子报告折叠摘要与容器分隔锚点不得丢失');
  need(has('ForEach(this.taskGuides(task.depth)') && has('ForEach(entries,') &&
    has('ForEach(task.history.slice().reverse()') && has('ForEach(lines,'),
    '保留的非懒加载小列表（guide/discussion/history/section lines）不得误删');

  return problems;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const abs = join(ROOT, TIMELINE);
  if (!existsSync(abs)) {
    console.error(`✗ 缺少受检文件：${TIMELINE}`);
    process.exit(1);
  }
  const text = readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
  const problems = judge(text);
  if (problems.length) {
    for (const p of problems) console.error(`✗ ${p}`);
    console.error(`✗ timeline-virtual-r20 门禁失败：${problems.length} 处`);
    process.exit(1);
  }
  console.log('PASS R20 Timeline 主列表虚拟化（任务树 List+LazyForEach + 报告子列表 LazyForEach + IDataSource 增量/稳定 key/cachedCount/滚动记忆）');

  if (process.argv.includes('--self-test')) {
    const mutations = [
      ['timeline', (t) => t.replace('LazyForEach(this.taskListSource, (task: DesktopTimelineTask): void => {',
        'ForEach(this.visibleTasks(this.selectedTree()), (task: DesktopTimelineTask): void => {'), /旧主列表 ForEach|主任务树需 LazyForEach/],
      ['timeline', (t) => t.replace('LazyForEach(this.reportListSource, (id: string): void => {',
        'ForEach(report.children, (id: string): void => {'), /旧子报告 ForEach|子报告列表需 LazyForEach/],
      ['timeline', (t) => t.replace('class TimelineTaskListSource implements IDataSource {', 'class TimelineTaskListSource {'),
        /TimelineTaskListSource IDataSource/],
      ['timeline', (t) => t.replace('class TimelineReportListSource implements IDataSource {', 'class TimelineReportListSource {'),
        /TimelineReportListSource IDataSource/],
      ['timeline', (t) => t.replace('DataOperationType.ADD', 'DataOperationType.MOVE'),
        /增量通知需覆盖 ADD\/DELETE\/CHANGE/],
      ['timeline', (t) => t.replaceAll('.cachedCount(6)', ''), /cachedCount/],
      ['timeline', (t) => t.replace("const key = tree.id + ':' + task.id + ':' + task.status + ':' + task.progress + ':' +",
        "const key = 'task';"), /稳定复合 key/],
      ['timeline', (t) => t.replace('List({ space: 9, scroller: this.scroll }) {', 'List({ space: 9 }) {'),
        /主任务树根列表需为 List 且绑定 this\.scroll/],
      ['timeline', (t) => t.replace('List({ space: 8, scroller: this.scroll }) {', 'List({ space: 8 }) {'),
        /报告详情正文需为 List 且绑定 this\.scroll/],
      ['timeline', (t) => t.replaceAll('this.saveScroll(this.recordedScrollOffset());', ''),
        /滚动测量\/记忆\/恢复链路/],
      ['timeline', (t) => t.replace('this.browse = state;\n    this.syncTaskList();', 'this.browse = state;'),
        /syncTaskList\/syncReportList/],
      ['timeline', (t) => t.replace('this.subReportsOpen = !this.subReportsOpen; this.syncReportList();',
        'this.subReportsOpen = !this.subReportsOpen;'), /折叠切换需同步懒加载源/],
      ['timeline', (t) => t.replace("return id + ':' + report.level + ':' + report.start + ':' + report.end + ':' +",
        "return id + ':' +"), /子报告行需稳定 key/],
      ['timeline', (t) => t.replace('desktop_timeline_tree_unavailable', 'desktop_timeline_other'), /空态/],
      ['timeline', (t) => t.replace(".key('desktopTimelineFold-' + task.id)", ".key('x')"), /任务行 id 与折叠键/],
      ['timeline', (t) => t.replaceAll('this.hoveredTask === task.id', 'false'), /悬停态/],
      ['timeline', (t) => t.replace("ids.push('desktopTimelineTask-' + closed.id);", ''), /焦点归还/],
      ['timeline', (t) => t.replaceAll('.scrollBar(BarState.Auto).edgeEffect(EdgeEffect.None)', ''),
        /List 滚动条\/回弹/],
      ['timeline', (t) => t.replace("desktopTimelineChildReportsToggle').constraintSize({ minHeight: 30 })", "x'"),
        /子报告折叠摘要/],
    ];
    let missed = 0;
    for (const [key, mutate, expect] of mutations) {
      const after = mutate(text);
      if (after === text) {
        console.error(`✗ 自检：变异锚点未命中（${key} ${expect}）`);
        missed += 1;
        continue;
      }
      if (!judge(after).some((p) => expect.test(p))) {
        console.error(`✗ 自检：变异体未判红（${key} ${expect}）`);
        missed += 1;
      }
    }
    if (missed > 0) process.exit(3);
    console.log(`自检通过：${mutations.length} 个变异体全部判红（含旧主列表 ForEach 回归）。`);
  }
}