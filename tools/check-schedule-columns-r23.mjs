// 第 23 轮任务 15 门禁：Schedule 两栏条件（P1）+ 详情开/关焦点管理（P2）。
// 只读源码，不修改任何文件；--self-test 对关键锚点做变异并确认判红。
//
// WebUI 真源：
//   1) TaskManagerPage.module.css:505-511 `.detailPane{flex:0 0 47%}` / `.listPane{flex:1}`，
//      :1403-1416 `@media (max-width:760px){ .hasDetails .listPane{display:none} .detailPane{flex-basis:100%} }`：
//      宽窗 53% 列表 + 47% 详情并存；窄窗（≤760）打开详情时卸载列表、只留详情。
//      旧实现把 splitPane 条件写反：宽窗 `if (!splitPane()) List()` 卸载列表，窄窗 List 100% 挤掉详情。
//   2) 详情开/关焦点管理（对照 DesktopTimelinePane R22 的逐帧归还模式）：
//      行/详情稳定 .id；打开详情焦点进入关闭钮；Escape/关闭/取消后回原任务行；
//      原行在虚拟列表未挂载时等待滚动恢复并 scrollToIndex 后逐帧重试；行已删除/筛选掉回退列表容器；
//      关闭时恢复列表滚动位置。
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  schedule: 'entry/src/main/ets/desktop/DesktopSchedulePane.ets',
};

function slice(text, start, ends) {
  const from = text.indexOf(start);
  if (from < 0) return undefined;
  let to = text.length;
  for (const end of ends) {
    const at = text.indexOf(end, from + start.length);
    if (at >= 0 && at < to) to = at;
  }
  return text.slice(from, to);
}

export function judge(t) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push(msg); };
  const schedule = t.schedule ?? '';

  // A. 两栏条件（P1）：twoPane 语义 / 列表宽度 / build 分支
  need(schedule.includes('private twoPane(): boolean { return this.hasDetail() && this.paneWidth >= 760; }'),
    '✗ 两栏：twoPane() 应保留 ≥760 宽度阈值且要求详情打开');
  need(schedule.includes('private showList(): boolean { return !this.hasDetail() || this.twoPane(); }'),
    '✗ 两栏：showList() 应为「无详情或宽窗两栏」');
  need(!schedule.includes('splitPane'),
    '✗ 两栏：残留旧 splitPane 写反条件');
  need(schedule.includes("}.width(this.twoPane() ? '53%' : '100%').height('100%')"),
    '✗ 两栏：列表宽度应为 twoPane ? 53% : 100%');
  need(schedule.includes('twoColumns: (this.twoPane() ? this.paneWidth * 0.53 : this.paneWidth) > 600,'),
    '✗ 两栏：推荐位两列宽度应按 twoPane 的 53% 计算');
  need(schedule.includes('if (this.showList()) { this.List() }\n          if (this.hasDetail()) { this.Detail() }'),
    '✗ 两栏：宽窗应列表+详情并存、窄窗打开详情时只构建详情（showList/hasDetail 分支写反）');
  need(!schedule.includes('if (!this.splitPane()) { this.List() }') &&
    !schedule.includes('if (!this.twoPane()) { this.List() }'),
    '✗ 两栏：旧写反条件（!splitPane 才建列表）回退');

  // B. 稳定 id 与滚动绑定
  need(schedule.includes("const SCHEDULE_LIST_ID = 'desktopScheduleCatalog';") &&
    schedule.includes("const SCHEDULE_DETAIL_ID = 'desktopScheduleDetail';") &&
    schedule.includes("const SCHEDULE_DETAIL_CLOSE_ID = 'desktopScheduleCloseDetail';") &&
    schedule.includes("const SCHEDULE_ROW_PREFIX = 'desktopScheduleTask-';"),
    '✗ id：缺少列表/详情/关闭钮/行 id 常量');
  need(schedule.includes("}.key('desktopScheduleTask-' + (getString(row, 'id') ?? ''))\n        .id(SCHEDULE_ROW_PREFIX + (getString(row, 'id') ?? ''))"),
    '✗ id：任务行主钮缺稳定 .id（焦点归还无法定位）');
  need(schedule.includes("}.layoutWeight(1).height('100%').key('desktopScheduleDetail').id(SCHEDULE_DETAIL_ID)"),
    '✗ id：详情根缺稳定 .id');
  need(schedule.includes("}.key('desktopScheduleCloseDetail').id(SCHEDULE_DETAIL_CLOSE_ID)"),
    '✗ id：详情关闭钮缺稳定 .id');
  need(schedule.includes(".key('desktopScheduleCatalog').id(SCHEDULE_LIST_ID).focusable(true)"),
    '✗ id：列表缺稳定 .id 或不可聚焦（删除行后无法回退到列表容器）');
  need(schedule.includes('List({ space: 2, scroller: this.listScroller }) {'),
    '✗ 滚动：列表未绑定 listScroller（无法在虚拟行未挂载时 scrollToIndex）');
  need(schedule.includes('private readonly listScroller: Scroller = new Scroller();'),
    '✗ 滚动：缺少 listScroller 字段');

  // C. 详情开/关焦点管理
  need(schedule.includes("import { StartupFrameCallback } from '../common/DesktopStartup';"),
    '✗ 焦点：缺少 StartupFrameCallback 导入（逐帧归还）');
  need(schedule.includes('private detailEscape(event: KeyEvent): boolean {') &&
    schedule.includes('return desktopDialogEscapeClose(event, (): void => { this.closeDetail(); });'),
    '✗ 焦点：详情缺少 Escape 关闭处理');
  need(schedule.includes('.onKeyPreIme((event: KeyEvent): boolean => this.detailEscape(event))'),
    '✗ 焦点：详情根未接 onKeyPreIme(Escape)');
  need(schedule.includes('private detailRowTargetId: string = \'\';') &&
    schedule.includes("if (targetId.length > 0) { ids.push(SCHEDULE_ROW_PREFIX + targetId); }") &&
    schedule.includes('ids.push(SCHEDULE_LIST_ID);'),
    '✗ 焦点：关闭详情未构造「原行 → 列表容器」归还候选');
  need(schedule.includes('this.focusAfterRender(ids);'),
    '✗ 焦点：closeDetail 未触发焦点归还');
  need(schedule.includes('if (!hadDetail || previousId !== this.detailId()) {\n      this.focusAfterRender([SCHEDULE_DETAIL_CLOSE_ID]);\n    }'),
    '✗ 焦点：打开/切换详情未把焦点送入详情关闭钮');
  need(schedule.includes('this.detailRowTargetId = rowId;'),
    '✗ 焦点：打开详情未记录原行 id');
  need(schedule.includes('private focusAfterRender(ids: string[]): void {') &&
    schedule.includes('private scheduleFocusFrame(token: number): void {') &&
    schedule.includes('this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {') &&
    schedule.includes('controller.requestFocus(id);'),
    '✗ 焦点：缺少逐帧 postFrameCallback + FocusController.requestFocus 归还框架');
  need(schedule.includes('if (this.pendingListScroll !== undefined) {\n        this.continueFocus(token, false);\n        return;\n      }'),
    '✗ 焦点：逐帧归还未等待列表滚动恢复落定');
  need(schedule.includes("if (id.startsWith(SCHEDULE_ROW_PREFIX)) { rowId = id; break; }") &&
    schedule.includes("const index = this.rows.findIndex((row: Object): boolean => getString(row, 'id') === id);"),
    '✗ 焦点：未按当前列表数据定位目标行下标');
  need(schedule.includes("if (!this.focusScrollTried && this.focusAttempts >= SCHEDULE_FOCUS_WAIT_FRAMES && this.listMeasured) {\n        this.focusScrollTried = true;\n        try { this.listScroller.scrollToIndex(index, false, ScrollAlign.CENTER); } catch (_) {}\n      }"),
    '✗ 焦点：虚拟化行未挂载时缺少 scrollToIndex(CENTER) 兜底');
  need(schedule.includes('if (index < 0) {\n        this.focusListFallback(token);\n        return;\n      }') &&
    schedule.includes('this.getUIContext().getFocusController().requestFocus(SCHEDULE_LIST_ID);'),
    '✗ 焦点：目标行已删除/被筛选掉时未回退到列表容器');
  need((schedule.match(/SCHEDULE_FOCUS_MAX_FRAMES/g) || []).length >= 4 &&
    schedule.includes('const SCHEDULE_FOCUS_MAX_FRAMES = 30;'),
    '✗ 焦点：逐帧重试缺少有界上限');
  need(schedule.includes('private stopFocusRequest(): void {') &&
    schedule.includes('this.stopFocusRequest();\n    this.pendingListScroll = undefined;'),
    '✗ 焦点：组件销毁未取消挂起焦点请求');

  // D. 列表滚动恢复
  need(schedule.includes('private recordListOffset(): void {') &&
    schedule.includes('const offset = this.listScroller.currentOffset().yOffset;'),
    '✗ 滚动：未记录列表滚动位置');
  need(schedule.includes('this.pendingListScroll = Math.max(0, this.listOffset);\n      this.listScrollRevision++;\n      this.scheduleListScrollRestore();'),
    '✗ 滚动：关闭详情未挂起并调度列表滚动恢复');
  need(schedule.includes('this.listScroller.scrollTo({ xOffset: 0, yOffset: offset, animation: false });') &&
    schedule.includes('this.pendingListScroll = undefined;'),
    '✗ 滚动：未用保存偏移恢复列表滚动');
  need(schedule.includes('this.listMeasured = Number(area.height) > 0;\n        this.scheduleListScrollRestore();'),
    '✗ 滚动：List onAreaChange 未触发滚动恢复');
  need(schedule.includes('if (this.active && this.listMeasured && this.pendingListScroll === undefined) { this.recordListOffset(); }') &&
    schedule.includes('.onDisAppear((): void => { this.listMeasured = false; })'),
    '✗ 滚动：List onDidScroll/onDisAppear 状态跟踪缺失');

  // E. 保留 R20/R21/R22 修复（虚拟化 / 差量 / 筛选 hover / List 选项 / 同步播报）
  need(schedule.includes('class ScheduleRowsSource implements IDataSource {') &&
    schedule.includes('scheduleListOperations(') && schedule.includes('onDatasetChange(operations)'),
    '✗ 保留：R22-5 差量刷新回退');
  need(schedule.includes('.cachedCount(6)') && schedule.includes('.fadingEdge(true)') &&
    schedule.includes('.scrollBar(BarState.Auto).edgeEffect(EdgeEffect.None)'),
    '✗ 保留：R20/R22 List 虚拟化/滚动选项回退');
  need(schedule.includes('this.filterHover') && schedule.includes('private syncListAnnouncement(): void {'),
    '✗ 保留：R21-2 筛选 hover / 读屏播报回退');

  return problems;
}

function load() {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) {
    out[key] = readFileSync(join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
  }
  return out;
}

const sources = load();
const problems = judge(sources);
if (problems.length) {
  for (const p of problems) console.error(p);
  console.error(`判红 ${problems.length} 条。`);
  process.exit(1);
}
console.log('PASS schedule-columns-r23（两栏 twoPane/showList 条件修正 + 行/详情 id + 详情开/关焦点归还 + 列表滚动恢复）');

if (process.argv.includes('--self-test')) {
  const S = 'schedule';
  const mutations = [
    ['旧写反：!splitPane 才建列表', S,
      (t) => t.replace('if (this.showList()) { this.List() }', 'if (!this.splitPane()) { this.List() }'), /两栏|splitPane/],
    ['旧写反：!twoPane 才建列表', S,
      (t) => t.replace('if (this.showList()) { this.List() }', 'if (!this.twoPane()) { this.List() }'), /两栏|写反/],
    ['两栏：丢 showList 定义', S,
      (t) => t.replace('private showList(): boolean { return !this.hasDetail() || this.twoPane(); }', ''), /showList/],
    ['两栏：twoPane 丢 hasDetail 条件', S,
      (t) => t.replace('return this.hasDetail() && this.paneWidth >= 760;', 'return this.paneWidth >= 760;'), /twoPane/],
    ['两栏：列表宽度写反', S,
      (t) => t.replace("}.width(this.twoPane() ? '53%' : '100%').height('100%')", "}.width(this.twoPane() ? '100%' : '53%').height('100%')"), /两栏|宽度/],
    ['两栏：推荐位宽度丢 twoPane', S,
      (t) => t.replace('twoColumns: (this.twoPane() ? this.paneWidth * 0.53 : this.paneWidth) > 600,', 'twoColumns: this.paneWidth > 600,'), /推荐位|两栏/],
    ['旧无 id：任务行缺 .id', S,
      (t) => t.replace("\n        .id(SCHEDULE_ROW_PREFIX + (getString(row, 'id') ?? ''))", ''), /任务行|id/],
    ['旧无 id：详情缺 .id', S,
      (t) => t.replace(".key('desktopScheduleDetail').id(SCHEDULE_DETAIL_ID)", ".key('desktopScheduleDetail')"), /详情根|id/],
    ['旧无 id：关闭钮缺 .id', S,
      (t) => t.replace(".key('desktopScheduleCloseDetail').id(SCHEDULE_DETAIL_CLOSE_ID)", ".key('desktopScheduleCloseDetail')"), /关闭钮|id/],
    ['旧无 id：列表缺 .id/focusable', S,
      (t) => t.replace(".key('desktopScheduleCatalog').id(SCHEDULE_LIST_ID).focusable(true)", ".key('desktopScheduleCatalog')"), /列表|id/],
    ['旧无焦点：打开详情不聚焦', S,
      (t) => t.replace('if (!hadDetail || previousId !== this.detailId()) {\n      this.focusAfterRender([SCHEDULE_DETAIL_CLOSE_ID]);\n    }', ''), /打开\/切换详情|焦点/],
    ['旧无焦点：关闭不归还', S,
      (t) => t.replace('      this.focusAfterRender(ids);\n', ''), /closeDetail|归还/],
    ['旧无焦点：Escape 不关闭', S,
      (t) => t.replace('.onKeyPreIme((event: KeyEvent): boolean => this.detailEscape(event))', ''), /Escape|onKeyPreIme/],
    ['旧无焦点：丢弃逐帧归还框架', S,
      (t) => t.replace('private focusAfterRender(ids: string[]): void {', 'private focusAfterRenderX(ids: string[]): void {'), /逐帧|focusAfterRender/],
    ['旧无焦点：不等待滚动恢复', S,
      (t) => t.replace('if (this.pendingListScroll !== undefined) {\n        this.continueFocus(token, false);\n        return;\n      }', ''), /滚动恢复|等待/],
    ['旧无焦点：虚拟行未挂载不 scrollToIndex', S,
      (t) => t.replace('try { this.listScroller.scrollToIndex(index, false, ScrollAlign.CENTER); } catch (_) {}', ''), /scrollToIndex|虚拟化行/],
    ['旧无焦点：行被删除不回退列表', S,
      (t) => t.replace('if (index < 0) {\n        this.focusListFallback(token);\n        return;\n      }', ''), /回退到列表容器|删除/],
    ['旧无滚动：关闭不保存偏移恢复', S,
      (t) => t.replace('this.pendingListScroll = Math.max(0, this.listOffset);\n      this.listScrollRevision++;\n      this.scheduleListScrollRestore();', ''), /滚动恢复|滚动/],
    ['旧无滚动：List 不绑 scroller', S,
      (t) => t.replace('List({ space: 2, scroller: this.listScroller }) {', 'List({ space: 2 }) {'), /listScroller|scroller/],
    ['旧无滚动：recordListOffset 丢失', S,
      (t) => t.replace('private recordListOffset(): void {', 'private recordListOffsetX(): void {'), /滚动位置|recordListOffset/],
  ];
  let missed = 0;
  for (const [name, key, mutate, expect] of mutations) {
    const orig = sources[key];
    const changed = mutate(orig);
    if (changed === orig) { console.error(`✗ 自检：变异锚点未命中（${name}）`); missed += 1; continue; }
    const hit = judge({ ...sources, [key]: changed }).some((p) => expect.test(p));
    if (!hit) { console.error(`✗ 自检：变异体未判红（${name} → ${expect}）`); missed += 1; }
  }
  if (missed > 0) process.exit(3);
  console.log(`自检通过：${mutations.length} 个变异体全部判红。`);
}