#!/usr/bin/env node
// R27-2 门禁：Timeline 运行中进度 tick 不得因换 key 销毁聚焦节点（K24-01 P2）。
// 只读 DesktopTimelinePane.ets + DesktopTimelineRuler.ets；--self-test 判红旧 tick 换 key / 旧焦点丢失 / 旧进度不更新 /
// 旧详情每 tick 重建 / 旧标尺块重建。
//
// 覆盖：
//   A. 主任务列表：结构签名（任务增删/顺序/折叠/标题/备注/优先级/层级/子任务数）未变不 reset、不换 key；
//      行数据用 TimelineTaskLive 实时视图（getter 读取 @State view），进度/状态文字原地刷新；R20 稳定 key/LazyForEach 保留。
//   B. 子报告列表：结构签名（目标/折叠/子报告列表/内容章节）未变不 reset；ReportRow/ReportLinkBody 用 TimelineReportLive 实时视图。
//   C. 详情内容指纹：只序列化任务/报告结构字段与目标讨论；进度/状态/单位/历史/结束时间/耗时/计数不触发 viewRevision++；
//      R23 accept() 条件递增与 reportDetailKey/detailSceneKey 契约保留；详情正文/章节/历史条目实时文字原地刷新。
//   D. 标尺：ForEach(this.blocks) key 仅 report.id；Block 经 TimelineRulerBlockLive 读取 @State blocks 实时位置/高度/进度文字；
//      稳定 .key/.id 与 6 处 focusBox/focusOnTouch(false) 保留。
//   E. 焦点/隐藏视图：TaskRow/Block/TaskHistory 开关/报告详情子报告开关不注入焦点；隐藏标尺仍 enabled(false)+no-hide-descendants。
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PANE = 'entry/src/main/ets/desktop/DesktopTimelinePane.ets';
const RULER = 'entry/src/main/ets/desktop/DesktopTimelineRuler.ets';

function methodSlice(text, start, ends) {
  const at = text.indexOf(start);
  if (at < 0) { return ''; }
  let to = text.length;
  for (const end of ends) {
    const next = text.indexOf(end, at + start.length);
    if (next >= 0 && next < to) { to = next; }
  }
  return text.slice(at, to);
}

export function judge(paneText, rulerText) {
  const p = (paneText ?? '').replace(/\r\n/g, '\n');
  const r = (rulerText ?? '').replace(/\r\n/g, '\n');
  const problems = [];
  const need = (ok, msg) => { if (!ok) problems.push(msg); };
  const has = (t, needle) => t.includes(needle);

  // ---------- A. 主任务列表：结构签名 gating + 实时视图 ----------
  const taskStructure = methodSlice(p, 'private taskRowStructureKey(task: DesktopTimelineTask): string {', ['\n  }']);
  need(taskStructure.length > 0, 'R27-2：缺少 taskRowStructureKey() 主任务行结构键');
  need(taskStructure.length > 0 && !/\.(status|progress|parts|unitsDone|unitsTotal|history)\b/.test(taskStructure),
    'R27-2：主任务行结构键不得包含 progress/status/parts/units/history 等实时字段（旧 tick 换 key）');
  need(taskStructure.includes('task.id') && taskStructure.includes('task.title') && taskStructure.includes('task.note') &&
    taskStructure.includes('task.priority') && taskStructure.includes('task.depth') && taskStructure.includes('task.children'),
    'R27-2：主任务行结构键需含任务增删/内容/优先级/层级/子任务数（结构变化仍重建）');
  const taskLayout = methodSlice(p, 'private taskListLayoutKey(tree: DesktopTimelineTree | undefined, rows: DesktopTimelineTask[]): string {', ['\n  }']);
  need(taskLayout.includes('tree.id') && taskLayout.includes('this.taskRowStructureKey(task)'),
    'R27-2：任务列表结构签名需由树 id + 可见行结构键组成');

  const syncTask = methodSlice(p, 'private syncTaskList(): void {', ['\n  /** 子报告行稳定 key']);
  need(syncTask.includes('const signature = this.taskListLayoutKey(tree, visible);') &&
    syncTask.includes('if (this.taskListSignature === signature) { return; }'),
    'R27-2：syncTaskList 需在结构签名未变时直接返回，进度 tick 不重置数据源/不换 key');
  need(!syncTask.includes('this.taskListView === this.view &&'),
    'R27-2：syncTaskList 不得退回按 view 身份每次推送 reset（旧 tick 换 key）');
  need(syncTask.includes('this.taskRowView(treeId, task)') && syncTask.includes('this.taskListSource.reset(rows, keys);'),
    'R27-2：syncTaskList 需以实时任务视图填充 LazyForEach 数据源并保留 reset(rows, keys)');
  need(syncTask.includes('this.taskRowKeys.get(rowId)') && syncTask.includes('this.taskRowKeyStructures.get(rowId) === structure'),
    'R27-2：任务列表结构变化 reset 时需复用结构未变行的旧 key（旧全表换 key 会重建无关行/焦点丢失）');
  need(syncTask.indexOf('if (this.taskListSignature === signature) { return; }') <
    syncTask.indexOf('this.taskListSource.reset(rows, keys);'),
    'R27-2：结构签名判等必须位于数据源 reset 之前');

  const taskLive = methodSlice(p, 'class TimelineTaskLive implements DesktopTimelineTask {', ['\nclass TimelineReportLive']);
  need(taskLive.includes('get progress(): number') && taskLive.includes('get status(): string') &&
    taskLive.includes('this.resolve() ?? this.base') && taskLive.includes('get history(): Object[]'),
    'R27-2：TimelineTaskLive 实时视图需经 resolve 暴露 progress/status/history（实时文字原地刷新，避免旧进度不更新）');
  const liveTask = methodSlice(p, 'private liveTaskRecord(tree: string, id: string): DesktopTimelineTask | undefined {', ['\n  }']);
  need(liveTask.includes('this.view.trees.length < 0') && liveTask.includes('this.taskById.get(tree +'),
    'R27-2：liveTaskRecord 需读取 @State view 以登记实时刷新依赖并查 taskById');
  const taskRowView = methodSlice(p, 'private taskRowView(tree: string, task: DesktopTimelineTask): DesktopTimelineTask {', ['\n  }']);
  need(taskRowView.includes('new TimelineTaskLive('), 'R27-2：任务行必须包装为 TimelineTaskLive 实时视图（旧 raw task 导致进度不更新）');
  need(p.includes('this.taskById.clear();') && p.indexOf('this.taskById.clear();') < p.indexOf('const nextDetailFingerprint = this.detailContentFingerprint();'),
    'R27-2：accept() 需在详情指纹前重建 taskById 实时索引');

  // ---------- B. 子报告列表：结构签名 gating + 实时报告视图 ----------
  const reportStructure = methodSlice(p, 'private reportRowStructureKey(report: DesktopTimelineReport): string {', ['\n  }']);
  need(reportStructure.length > 0, 'R27-2：缺少 reportRowStructureKey() 子报告结构键');
  need(reportStructure.length > 0 && !/\.(progress|end|workMs|savedPeriod|toolCount)\b/.test(reportStructure),
    'R27-2：子报告结构键不得包含 progress/结束时间/耗时/计数等实时字段（旧 tick 换 key）');
  need(reportStructure.includes('report.children') && reportStructure.includes('report.uncertainties') &&
    reportStructure.includes('report.actions') && reportStructure.includes('report.level'),
    'R27-2：子报告结构键需含层级/子报告列表/内容章节（结构变化仍重建）');
  const syncReport = methodSlice(p, 'private syncReportList(): void {', ['\n  private liveReportRecord']);
  need(syncReport.includes('const signature = JSON.stringify([targetId, open,') &&
    syncReport.includes('if (this.reportListSignature === signature) { return; }'),
    'R27-2：syncReportList 需在结构签名未变时直接返回，进度 tick 不重置子报告列表/不换 key');
  need(!syncReport.includes('this.reportListView === this.view &&'),
    'R27-2：syncReportList 不得退回按 view 身份每次推送 reset（旧 tick 换 key）');
  need(syncReport.includes("this.reportListSource.reset(ids, ids.map((id: string): string => this.reportRowKey(id)));"),
    'R27-2：syncReportList 的 lazy 数据源 reset 契约保留');
  need(syncReport.includes('this.reportRowKeys.set(id, this.reportRowKey(id))') &&
    syncReport.includes('this.reportRowKeyStructures.set(id, structure)'),
    'R27-2：子报告列表结构变化 reset 时需复用结构未变行的旧 key（旧全表换 key 重建无关子报告行/焦点丢失）');
  const reportRowKeyMethod = methodSlice(p, 'private reportRowKey(id: string): string {', ['\n  }']);
  need(reportRowKeyMethod.includes('this.reportRowKeys.get(id)') &&
    reportRowKeyMethod.includes('this.reportRowKeyStructures.get(id) === this.reportRowStructureKey(report)'),
    'R27-2：reportRowKey 需对结构未变行复用旧 key（复用结构未变行，进度/时间文字不换 key）');
  const reportLive = methodSlice(p, 'class TimelineReportLive implements DesktopTimelineReport {', ['\n/** 主任务树懒加载数据源']);
  need(reportLive.includes('get progress(): string[]') && reportLive.includes('get end(): number') &&
    reportLive.includes('get toolCount(): number') && reportLive.includes('this.resolve() ?? this.base'),
    'R27-2：TimelineReportLive 实时视图需经 resolve 暴露 progress/end/toolCount 等实时文字');
  const reportMethod = methodSlice(p, 'private report(id: string): DesktopTimelineReport | undefined {', ['\n  private task(']);
  need(reportMethod.includes('new TimelineReportLive(') && reportMethod.includes('this.reportViews.set(id, view)'),
    'R27-2：report() 需返回实时报告视图（旧 raw report 导致报告行/详情进度不更新）');
  need(reportMethod.includes('this.viewRevision < 0'), 'R22-2 report() 的 viewRevision 依赖登记契约保留');
  const liveReport = methodSlice(p, 'private liveReportRecord(id: string): DesktopTimelineReport | undefined {', ['\n  }']);
  need(liveReport.includes('this.view.reports.length < 0') && liveReport.includes('this.reportById.get(id)'),
    'R27-2：liveReportRecord 需读取 @State view 登记实时刷新依赖并查 reportById');

  // ---------- C. 详情指纹拆分（保留 R23 刷新契约与 R22 重建键） ----------
  const structuralTask = methodSlice(p, 'private structuralTask(task: DesktopTimelineTask): TimelineTaskContent {', ['\n  }']);
  need(structuralTask.length > 0 && !/\.(status|progress|parts|unitsDone|unitsTotal|history)\b/.test(structuralTask),
    'R27-2：任务详情结构指纹不得包含 progress/status/units/history（旧每 tick 重建详情/焦点丢失）');
  need(structuralTask.includes('task.title') && structuralTask.includes('task.description') &&
    structuralTask.includes('task.note') && structuralTask.includes('task.details') && structuralTask.includes('task.children'),
    'R27-2：任务详情结构指纹需含标题/描述/备注/详情/子任务数（目标内容变化仍重建）');
  const structuralReport = methodSlice(p, 'private structuralReport(report: DesktopTimelineReport): TimelineReportContent {', ['\n  }']);
  need(structuralReport.length > 0 && !/\.(progress|end|workMs|savedPeriod|toolCount)\b/.test(structuralReport),
    'R27-2：报告详情结构指纹不得包含 progress/end/workMs/savedPeriod/toolCount（旧每 tick 重建详情/焦点丢失）');
  need(structuralReport.includes('report.children') && structuralReport.includes('report.uncertainties') &&
    structuralReport.includes('report.actions') && structuralReport.includes('report.start'),
    'R27-2：报告详情结构指纹需含子报告列表/未知项/行动项（目标内容变化仍重建）');

  const fpMethod = methodSlice(p, 'private detailContentFingerprint(): string {', ['\n  }']);
  need(fpMethod.includes('JSON.stringify(task)') && fpMethod.includes('JSON.stringify(report)'),
    'R23-6 详情指纹序列化契约保留');
  need(fpMethod.includes('this.structuralTask(liveTask)') && fpMethod.includes('this.structuralReport(liveReport)'),
    'R27-2：详情指纹需经 structuralTask/structuralReport 拆分实时字段（旧整对象序列化每 tick 换 viewRevision）');
  need(fpMethod.includes("this.targetAnnotations('task', target.tree, target.id)") &&
    fpMethod.includes("this.targetAnnotations('report', '', target.id)") &&
    fpMethod.includes("if (target === undefined) { return ''; }"),
    'R23-6 详情指纹目标讨论/空目标契约保留');
  const acceptMethod = methodSlice(p, 'private accept(source: DesktopTimelineSource): void {', ['\n  private ']);
  need(acceptMethod.includes('const nextDetailFingerprint = this.detailContentFingerprint();') &&
    acceptMethod.includes('if (nextDetailFingerprint !== this.detailFingerprint) {') &&
    acceptMethod.includes('this.viewRevision++;'),
    'R23-6 accept() 条件递增 viewRevision 契约保留');
  need(has(p, "return JSON.stringify([this.viewRevision, target?.id ?? '']);"),
    'R22-2 reportDetailKey() [viewRevision, targetId] 契约保留');

  // 详情实时文字刷新
  need(p.includes('this.TaskDetail(this.taskDetailView(this.target()), this.target())'),
    'R27-2：任务详情需传入实时任务视图（旧 raw task 导致状态/进度文字不更新）');
  const taskDetailView = methodSlice(p, 'private taskDetailView(target?: DesktopTimelineDetailTarget): DesktopTimelineTask | undefined {', ['\n  }']);
  need(taskDetailView.includes('new TimelineTaskLive(') && taskDetailView.includes('this.taskById.get(treeId +'),
    'R27-2：taskDetailView 需按当前 view 构造实时任务视图');
  const taskDetail = methodSlice(p, 'private TaskDetail(task?: DesktopTimelineTask, target?: DesktopTimelineDetailTarget) {', ['\n  @Builder\n  private ReportSectionLines']);
  need(taskDetail.includes('DesktopTimelineTaskMetrics({ task: this.task(target), decimals: this.progressDecimals })'),
    'R27-2：任务详情指标需按当前 view 传入实时 task（旧 by-value task 指标不更新）');
  need(taskDetail.includes('this.TaskHistory(task, target.tree + \':\' + target.id)'),
    'R27-2：任务历史开关需保留在外层（焦点节点不被实时列表重建）');
  const taskHistory = methodSlice(p, 'private TaskHistory(task: DesktopTimelineTask, key: string) {', ['\n  @Builder\n  private RevisionMetric']);
  need(taskHistory.includes('TimelineTaskHistoryList({ task: this.task(this.target()), currentTitle: task.title,'),
    'R27-2：展开的任务历史需用 @Prop 实时 task 的子组件（旧 stale task.history 进度不更新）');
  need(taskHistory.includes(".key('desktopTimelineTaskHistoryToggle')"),
    'R27-2：任务历史开关按钮节点保留在稳定父级，焦点不随 tick 丢失');
  const historyList = methodSlice(p, '@Component\nstruct TimelineTaskHistoryList {', ['\n  build() {']);
  need(historyList.length > 0 && historyList.includes('@Prop task?: DesktopTimelineTask'),
    'R27-2：TimelineTaskHistoryList 需 @Prop task 随 view tick 更新');
  need(has(p, 'ForEach(task.history.slice().reverse()') && has(p, 'this.historyRevisionKey()'),
    'R27-2：历史条目列表需按实时 history 键刷新（保留 ForEach(task.history.slice().reverse()) 结构）');
  need(!methodSlice(p, '@Component\nstruct TimelineTaskHistoryList {', ['\n}\n']).includes("desktopTimelineTaskHistoryToggle"),
    'R27-2 焦点丢失：任务历史开关不得移入实时重建子组件（否则 tick 重建销毁聚焦按钮）');

  // 章节文字实时刷新（不换详情 key）
  need(p.includes('ForEach([this.reportSectionKey(title, lines)], (_sectionKey: string): void => {'),
    'R27-2：报告章节需以实时内容键驱动文本行（不换详情外层 key）');
  const sectionLines = methodSlice(p, 'private reportSectionLines(title: Resource, lines: string[]): string[] {', ['\n  }']);
  need(sectionLines.includes('this.liveReportRecord(target.id)') && sectionLines.includes('return live.progress;') &&
    sectionLines.includes('return live.uncertainties;') && sectionLines.includes('return live.actions;'),
    'R27-2：报告章节进度/未知项/行动项文字需实时解析（旧 lines 参数导致进度文字不更新）');
  need(has(p, "this.ReportSection($r('app.string.desktop_timeline_report_progress'), report.progress, '')") &&
    has(p, "this.ReportSection($r('app.string.desktop_timeline_report_unknowns'), report.uncertainties, 'warn')") &&
    has(p, "this.ReportSection($r('app.string.desktop_timeline_report_actions'), report.actions, 'business')"),
    'R14 V-17 ReportSection 三处调用契约保留');
  need(has(p, "this.ReportDetailBody(this.report(this.target()?.id ?? '')!)"),
    'R22-2 ReportDetailBody 需接收实时报告视图');
  need(has(p, ".key('desktopTimelineChildReportsToggle')"),
    'R27-2 焦点丢失：报告详情子报告折叠开关需保持在稳定详情正文内（不随进度 tick 重建）');

  // ---------- D. 标尺：块 key 仅 report.id + 实时块视图 ----------
  need(r.includes('(block: DesktopTimelineRulerBlock): string => block.report.id)'),
    'R27-2：标尺块 ForEach key 必须只含 report.id（旧含 top/height/columnWidth/progress 导致换 key 重建、聚焦块销毁焦点丢失）');
  need(!has(r, "block.report.id + ':' + block.top + ':' + block.height"),
    'R27-2：标尺块 key 不得退回位置/高度/列宽/进度组合（旧 tick 换 key）');
  need(r.includes('this.Block(this.blockView(block))'),
    'R27-2：标尺 Block 需以实时块视图渲染（旧 raw block 导致进度/几何不更新）');
  const rulerLiveClass = methodSlice(r, 'class TimelineRulerBlockLive implements DesktopTimelineRulerBlock {', ['\n@Component']);
  need(rulerLiveClass.length > 0 && rulerLiveClass.includes('get report(): DesktopTimelineReport') &&
    rulerLiveClass.includes('get top(): number') && rulerLiveClass.includes('get height(): number') &&
    rulerLiveClass.includes('this.resolve() ?? this.base'),
    'R27-2：TimelineRulerBlockLive 需经 resolve 暴露 report/top/height 实时属性');
  const blockView = methodSlice(r, 'private blockView(block: DesktopTimelineRulerBlock): DesktopTimelineRulerBlock {', ['\n  }']);
  need(blockView.includes('new TimelineRulerBlockLive(block,'), 'R27-2：标尺块视图工厂 blockView 保留');
  const liveBlock = methodSlice(r, 'private liveBlockRecord(id: string): DesktopTimelineRulerBlock | undefined {', ['\n  }']);
  need(liveBlock.includes('this.blocks.length < 0') && liveBlock.includes('this.blockRecords.get(id)'),
    'R27-2：liveBlockRecord 需读取 @State blocks 登记实时刷新依赖（含进度/时间文字）');
  const rebuild = methodSlice(r, 'private rebuild(): void {', ['\n    this.ticks =']);
  need(rebuild.includes('this.blockRecords = records;') && rebuild.includes('this.blocks = visible;'),
    'R27-2：rebuild() 需同步更新 blockRecords 与 blocks（实时视图解析新几何/报告）');
  const blockMethod = methodSlice(r, 'private Block(block: DesktopTimelineRulerBlock) {', ['\n  @Builder']);
  need(blockMethod.includes(".key('desktopTimelineReport-' + block.report.id).id('desktopTimelineReport-' + block.report.id)"),
    'R23-6 标尺报告块稳定 .key/.id 保留');
  need(!blockMethod.includes('requestFocus('), 'R27-2：标尺块构建器不得注入焦点');

  // ---------- E. 焦点 / 隐藏视图 ----------
  const taskRow = methodSlice(p, 'private TaskRow(tree: DesktopTimelineTree, task: DesktopTimelineTask) {', ['\n  private taskIndentLevel']);
  need(taskRow.includes(".key('desktopTimelineTask-' + task.id)") && taskRow.includes(".id('desktopTimelineTask-' + task.id)"),
    'R22-2/R20 任务行稳定 key/id 保留');
  need(!taskRow.includes('requestFocus('), 'R27-2：任务行构建器不得注入焦点');
  need(has(p, '.visibility(this.rulerShown() ? Visibility.Visible : Visibility.None)') &&
    has(p, '.enabled(this.rulerShown())') &&
    has(p, ".accessibilityLevel(this.rulerShown() ? 'auto' : 'no-hide-descendants')"),
    'R14/R27-2：隐藏标尺需保持 Visibility.None + enabled(false) + no-hide-descendants（隐藏视图不注入焦点）');

  return problems;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const paneAbs = join(ROOT, PANE);
  const rulerAbs = join(ROOT, RULER);
  for (const [abs, rel] of [[paneAbs, PANE], [rulerAbs, RULER]]) {
    if (!existsSync(abs)) {
      console.error(`✗ 缺少受检文件：${rel}`);
      process.exit(1);
    }
  }
  const paneText = readFileSync(paneAbs, 'utf8').replace(/\r\n/g, '\n');
  const rulerText = readFileSync(rulerAbs, 'utf8').replace(/\r\n/g, '\n');
  const problems = judge(paneText, rulerText);
  if (problems.length) {
    for (const problem of problems) console.error(`✗ ${problem}`);
    console.error(`✗ timeline-progress-key-r27 门禁失败：${problems.length} 处`);
    process.exit(1);
  }
  console.log('PASS R27-2 Timeline 进度 tick 不换 key：任务/子报告列表结构签名 gating + 实时行/详情/标尺块视图 + 详情结构指纹拆分（聚焦节点不销毁、进度/状态文字实时更新）');

  if (process.argv.includes('--self-test')) {
    const mutations = [
      ['旧 tick 换 key：syncTaskList 退回按 view 身份每次 reset', 'pane', (t) => t.replace(
        "    if (this.taskListSignature === signature) { return; }\n    this.taskListSignature = signature;",
        "    if (this.taskListView === this.view) { return; }\n    this.taskListView = this.view;"),
        /换 key|结构签名|不得退回/],
      ['旧任务行结构键混入 progress（tick 换 key）', 'pane', (t) => t.replace(
        "task.depth + '\\u0001' + task.children;",
        "task.depth + '\\u0001' + task.children + '\\u0001' + task.progress;"),
        /实时字段|换 key|进度/],
      ['旧子报告列表每 tick reset 换 key', 'pane', (t) => t.replace(
        "    if (this.reportListSignature === signature) { return; }\n    this.reportListSignature = signature;",
        "    if (this.reportListView === this.view) { return; }\n    this.reportListView = this.view;"),
        /子报告|换 key|不得退回/],
      ['子报告结构变化全表换 key（无关行重建/焦点丢失）', 'pane', (t) => t.replace(
        "if (cached !== undefined && this.reportRowKeyStructures.get(id) === this.reportRowStructureKey(report)) {",
        'if (cached !== undefined && false) {'),
        /子报告|复用结构未变行|焦点丢失/],
      ['旧任务行 raw task（进度不更新）', 'pane', (t) => t.replace(
        'for (const task of visible) { rows.push(this.taskRowView(treeId, task)); }',
        'for (const task of visible) { rows.push(task); }'),
        /实时任务视图|实时视图|TimelineTaskLive|不更新/],
      ['结构变化时全表换 key（未变行也被重建/焦点丢失）', 'pane', (t) => t.replace(
        'if (priorKey !== undefined && this.taskRowKeyStructures.get(rowId) === structure) {',
        'if (priorKey !== undefined && false) {'),
        /复用结构未变行|焦点丢失/],
      ['旧报告行 raw report（进度不更新）', 'pane', (t) => t.replace(
        'view = new TimelineReportLive(raw, (): DesktopTimelineReport | undefined => this.liveReportRecord(reportId));',
        'view = raw;'),
        /实时报告视图|进度不更新|TimelineReportLive/],
      ['旧详情指纹整任务序列化（每 tick 重建详情/焦点丢失）', 'pane', (t) => t.replace(
        'const task: TimelineTaskContent | undefined = liveTask === undefined ? undefined : this.structuralTask(liveTask);',
        'const task: DesktopTimelineTask | undefined = liveTask;'),
        /指纹|实时|结构/],
      ['旧详情指纹混入 progress（每 tick viewRevision++）', 'pane', (t) => t.replace(
        "children: task.children };",
        "children: task.children, progress: task.progress };"),
        /结构指纹|进度|实时/],
      ['旧详情指针整报告实时对象（每 tick 重建详情）', 'pane', (t) => t.replace(
        "const reportRow = report === undefined ? '' : JSON.stringify(report);",
        "const reportRow = report === undefined ? '' : JSON.stringify(liveReport);"),
        /指纹|结构/],
      ['旧任务详情 raw task（状态/指标不更新）', 'pane', (t) => t.replace(
        'this.TaskDetail(this.taskDetailView(this.target()), this.target())',
        'this.TaskDetail(this.task(this.target()), this.target())'),
        /任务详情|实时任务视图|进度不更新/],
      ['旧任务详情指标 by-value task（指标不更新）', 'pane', (t) => t.replace(
        'DesktopTimelineTaskMetrics({ task: this.task(target), decimals: this.progressDecimals })',
        'DesktopTimelineTaskMetrics({ task: task, decimals: this.progressDecimals })'),
        /指标|不更新/],
      ['旧章节进度文字取 stale lines（进度不更新）', 'pane', (t) => t.replace(
        "if (title.id === $r('app.string.desktop_timeline_report_progress').id) { return live.progress; }",
        "if (title.id === $r('app.string.desktop_timeline_report_progress').id) { return lines; }"),
        /进度|实时解析|不更新/],
      ['旧任务历史 stale task.history（展开行不更新）', 'pane', (t) => t.replace(
        'TimelineTaskHistoryList({ task: this.task(this.target()), currentTitle: task.title,',
        'TimelineTaskHistoryList({ task: task, currentTitle: task.title,'),
        /历史|实时|不更新/],
      ['焦点丢失：任务历史开关被移入实时重建子组件', 'pane', (t) => t.replace(
        '  build() {\n    Column({ space: 8 }) {\n      ForEach([this.historyRevisionKey()], (_key: string): void => {',
        "  build() {\n    Column({ space: 8 }) {\n      Button().key('desktopTimelineTaskHistoryToggle')\n      ForEach([this.historyRevisionKey()], (_key: string): void => {"),
        /焦点/],
      ['旧标尺块 key 含 geometry/progress（tick 换 key/焦点丢失）', 'ruler', (t) => t.replace(
        '(block: DesktopTimelineRulerBlock): string => block.report.id)',
        "(block: DesktopTimelineRulerBlock): string => block.report.id + ':' + block.top + ':' + block.height + ':' + (block.report.progress[0] ?? ''))"),
        /焦点|换 key|标尺块/],
      ['旧标尺 raw block（进度/几何不更新）', 'ruler', (t) => t.replace(
        'this.Block(this.blockView(block))', 'this.Block(block)'),
        /标尺 Block|实时块视图|不更新/],
    ];
    let missed = 0;
    for (const [label, which, mutate, expect] of mutations) {
      const nextPane = which === 'pane' ? mutate(paneText) : paneText;
      const nextRuler = which === 'ruler' ? mutate(rulerText) : rulerText;
      if ((which === 'pane' && nextPane === paneText) || (which === 'ruler' && nextRuler === rulerText)) {
        console.error(`✗ 自检：变异锚点未命中（${label}）`);
        missed += 1;
        continue;
      }
      if (!judge(nextPane, nextRuler).some((problem) => expect.test(problem))) {
        console.error(`✗ 自检：变异体未判红（${label} ${expect}）`);
        missed += 1;
      }
    }
    if (missed > 0) process.exit(3);
    console.log(`自检通过：${mutations.length} 个变异体全部判红（含旧 tick 换 key、旧焦点丢失、旧进度不更新、旧详情每 tick 重建、旧标尺块重建）。`);
  }
}