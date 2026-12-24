// 第 22 轮任务 5 门禁：Schedule 目录 List 滚动选项 + Cordis 定义卡折叠行焦点环 + Schedule 行差量刷新。
// 只读源码，不修改任何文件；--self-test 对关键锚点做变异并确认判红。
//
// 来源：
//   1) R21 visual-a11y #3：Schedule 目录 List 漏 `.scrollBar(BarState.Auto).edgeEffect(EdgeEffect.None)`
//      （对照 DesktopTimelinePane 两个新 List）。
//   2) R21 visual-a11y #4：Cordis 定义卡折叠行钮缺 `.focusBox(desktopFocusBox()).focusOnTouch(false)`；
//      保留 R20-J：h24 / 无 borderRadius(7) 灰底 / hoverEffect(None) / accessibilitySelected / 读屏名。
//   3) R21 performance #8：ScheduleRowsSource.reset 每次 onDataReloaded 全量 reload；改为按行 key
//      公共前后缀差量 ADD/DELETE/CHANGE，整表替换/无公共前后缀回退 RELOAD（同 Timeline 模式）。
//      保留 R20：List + LazyForEach + ListItem 状态位/空态/推荐位 + cachedCount(6) + rowKeys 稳定 key。
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  schedule: 'entry/src/main/ets/desktop/DesktopSchedulePane.ets',
  cordis: 'entry/src/main/ets/desktop/DesktopCordisCardView.ets',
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
  const cordis = t.cordis ?? '';

  // A. Schedule 目录 List 滚动选项（R21 #3）
  const list = slice(schedule, 'private List() {', ['private DetailTab(']) ?? '';
  need(list.length > 0, '✗ Schedule：找不到 List builder');
  if (list.length > 0) {
    need(list.includes('List({ space: 2 }) {'), '✗ Schedule：List({ space: 2 }) 回退');
    need(list.includes('.scrollBar(BarState.Auto).edgeEffect(EdgeEffect.None)'),
      '✗ Schedule：List 缺 .scrollBar(BarState.Auto).edgeEffect(EdgeEffect.None)（默认弹簧回弹）');
    need(list.includes('LazyForEach(this.rowSource, (row: Object): void => {'),
      '✗ Schedule：LazyForEach(this.rowSource) 回退');
    need(list.includes('.cachedCount(6)'), '✗ Schedule：cachedCount(6) 回退');
    need(list.includes('.fadingEdge(true)'), '✗ Schedule：fadingEdge(true) 回退');
    need(list.includes(".key('desktopScheduleCatalog')"), '✗ Schedule：desktopScheduleCatalog key 回退');
    need(list.includes('.edgeEffect(EdgeEffect.None)') && !list.includes('EdgeEffect.Spring'),
      '✗ Schedule：edgeEffect 应显式 None');
  }

  // B. Schedule 行差量刷新（R21 性能 #8）
  need(schedule.includes('class ScheduleRowsSource implements IDataSource {'),
    '✗ Schedule：缺少 ScheduleRowsSource implements IDataSource');
  need(schedule.includes('private keys: string[] = [];'),
    '✗ Schedule：数据源缺 keys 缓存（无法差量）');
  need(schedule.includes('function desktopScheduleRowKeyOf(row: Object): string {'),
    '✗ Schedule：缺少行 key 共享函数 desktopScheduleRowKeyOf');
  need(/desktopScheduleRowKeyOf\(row: Object\): string \{[\s\S]*?getString\(row, 'id'\)[\s\S]*?getString\(row, 'updatedAt'\)[\s\S]*?getString\(row, 'status'\)[\s\S]*?desktopScheduleNextTime\(row\)/.test(schedule),
    '✗ Schedule：行 key 公式缺字段（id/updatedAt/status/nextTime）');
  need(schedule.includes('this.rowKeys.set(row, (getString(row, \'id\') ?? \'\') + \':\' + (getString(row, \'updatedAt\') ?? \'\') + \':\' +\n          (getString(row, \'status\') ?? \'\') + \':\' + nextTime);'),
    '✗ Schedule：R14 P-12 rowKeys 预计算锚点回退');
  need(schedule.includes('function scheduleListOperations(previousKeys: string[], keys: string[]): DataOperation[] {'),
    '✗ Schedule：缺少 scheduleListOperations 差量函数');
  const ops = slice(schedule, 'function scheduleListOperations(', ['/**\n * R20 P-12']) ?? '';
  need(ops.length > 0, '✗ Schedule：scheduleListOperations 切片失败');
  if (ops.length > 0) {
    need(ops.includes('DataOperationType.ADD') && ops.includes('DataOperationType.DELETE'),
      '✗ Schedule：差量未发 ADD/DELETE');
    need(ops.includes('DataOperationType.CHANGE') && ops.includes('key: keys[index]'),
      '✗ Schedule：等长替换未发带新 key 的 CHANGE');
    need(ops.includes('DataOperationType.RELOAD'), '✗ Schedule：差量缺 RELOAD 回退');
    need(ops.includes('previousKeys[first] === keys[first]') &&
      ops.includes('previousKeys[oldEnd - 1] === keys[newEnd - 1]'),
      '✗ Schedule：差量缺公共前后缀比对（将退化为整段删加/全量）');
  }
  const source = slice(schedule, 'class ScheduleRowsSource implements IDataSource {', ['@Component']) ?? '';
  need(source.length > 0, '✗ Schedule：ScheduleRowsSource 切片失败');
  if (source.length > 0) {
    const reset = slice(source, 'reset(rows: Object[]): void {', ['\n  }\n}']) ?? '';
    need(reset.length > 0, '✗ Schedule：ScheduleRowsSource.reset 缺失');
    need(reset.includes('desktopScheduleRowKeyOf(row)'), '✗ Schedule：reset 未按行 key 建 keys');
    need(reset.includes('scheduleListOperations(this.keys, keys)'), '✗ Schedule：reset 未走 scheduleListOperations 差量');
    need(reset.includes('operations.length === 0') && /if \(operations\.length === 0\) \{ return; \}/.test(reset),
      '✗ Schedule：无变化时应直接 return（不通知）');
    need(reset.includes('DataOperationType.RELOAD') &&
      reset.includes('this.listeners.forEach((listener: DataChangeListener): void => { listener.onDataReloaded(); });'),
      '✗ Schedule：RELOAD 回退必须走 onDataReloaded');
    need(reset.includes('listener.onDatasetChange(operations)'),
      '✗ Schedule：增量通知缺 onDatasetChange(operations)');
    need(!/reset\(rows: Object\[\]\): void \{\n    if \(this\.rows === rows\) \{ return; \}\n    this\.rows = rows;\n    this\.listeners\.forEach\(\(listener: DataChangeListener\): void => \{ listener\.onDataReloaded\(\); \}\);\n  \}/.test(source),
      '✗ Schedule：reset 退回旧版无条件 onDataReloaded 全量 reload');
    // 差量通知必须在 onDataReloaded 之前排除 RELOAD，不能两者都发。
    need(!/onDataReloaded\(\);\n      return;\n    \}\n    this\.listeners\.forEach\(\(listener: DataChangeListener\): void => \{ listener\.onDataReloaded/.test(source),
      '✗ Schedule：RELOAD 与增量通知重复发送');
  }
  need(schedule.includes('private applyRows(rows: Object[]): void {\n    this.rows = rows;\n    this.rowSource.reset(rows);\n  }'),
    '✗ Schedule：applyRows 同步数据源回退');
  need(schedule.includes('this.applyRows(ordered);') && schedule.includes('this.applyRows([]);') &&
    schedule.includes('this.applyRows(this.searchIndex(query).map((position: number): Object => ordered[position]));') &&
    schedule.includes('this.applyRows(index(query).map((position: number): Object => ordered[position]));'),
    '✗ Schedule：refilter 存在未走 applyRows 的分支');

  // C. 保留 R20 虚拟化/空态/推荐/播报/R21-2 筛选 hover
  need(list.includes('ListItem() {\n            LoadingProgress().width(18).height(18).color($r(\'sys.color.font_tertiary\')).key(\'desktopScheduleSearchPending\')\n          }'),
    '✗ Schedule：搜索中 spinner 必须是 ListItem');
  need(list.includes('ListItem() {\n            this.EmptyCatalog()\n          }'), '✗ Schedule：空态必须是 ListItem');
  need(list.includes('ListItem() {\n            DesktopScheduleRecommendations({'), '✗ Schedule：推荐位必须是 ListItem');
  need(schedule.includes('private syncListAnnouncement(): void {'), '✗ Schedule：syncListAnnouncement 回退');
  need(schedule.includes('this.filterHover'), '✗ Schedule：R21-2 筛选 hover 回退');
  need(schedule.includes(".accessibilityGroup(false).accessibilityLevel('yes')"),
    '✗ Schedule：R20 新建 split group 语义回退');

  // D. Cordis 定义卡折叠行钮焦点环（R21 #4），保留 R20-J 样式与语义
  need(cordis.includes("import { desktopFocusBox } from './DesktopFocus';"),
    '✗ Cordis：缺少 desktopFocusBox 导入');
  const def = slice(cordis, 'private Definition()', ['private ActionCard()']) ?? '';
  need(def.length > 0, '✗ Cordis：缺少 Definition builder');
  if (def.length > 0) {
    need(def.includes(".key('desktopCordisDefinitionToggle-' + this.card?.id).width('100%').height(24)"),
      '✗ Cordis 定义卡折叠行：h24 几何回退');
    need(/\.padding\(\{ left: 6, right: 6 \}\)[\s\S]{0,160}?\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/.test(def),
      '✗ Cordis 定义卡折叠行钮缺 focusBox(desktopFocusBox()).focusOnTouch(false)');
    const toggle = slice(def, ".key('desktopCordisDefinitionToggle-'", ['if (this.expanded)']) ?? '';
    need(toggle.length > 0, '✗ Cordis：折叠行按钮链切片失败');
    need(toggle.includes('.focusBox(desktopFocusBox()).focusOnTouch(false)'),
      '✗ Cordis 定义卡折叠行：focusBox 不在折叠按钮链上');
    need(toggle.includes('.hoverEffect(HoverEffect.None)') && !toggle.includes('.hoverEffect(HoverEffect.Auto)'),
      '✗ Cordis 定义卡折叠行：hoverEffect(None) 回退');
    need(!toggle.includes('.borderRadius(7)') && !toggle.includes('.height(33)'),
      '✗ Cordis 定义卡折叠行：残留旧灰底胶囊/33 高');
    need(toggle.includes('.accessibilitySelected(this.expanded)') &&
      toggle.includes('this.expanded = !this.expanded') &&
      toggle.includes(".accessibilityText($r('app.string.desktop_a11y_cordis_definition_toggle'))"),
      '✗ Cordis 定义卡折叠行：展开态/点击/读屏语义回退');
  }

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
console.log('PASS schedule-cordis-r22（Schedule List scrollBar/edgeEffect + 行 key 差量 + Cordis 折叠行 focusBox）');

if (process.argv.includes('--self-test')) {
  const S = 'schedule';
  const C = 'cordis';
  const mutations = [
    ['Schedule List 缺 scrollBar/edgeEffect', S,
      (t) => t.replace("\n      // R22-5（R21 视觉/无障碍 #3）：与 Timeline 两个新 List 对齐，关闭 List 默认弹簧回弹并自动显隐滚动条。\n      .scrollBar(BarState.Auto).edgeEffect(EdgeEffect.None)", ''),
      /scrollBar|edgeEffect/],
    ['Schedule List edgeEffect 为 Spring', S,
      (t) => t.replace('.scrollBar(BarState.Auto).edgeEffect(EdgeEffect.None)', '.scrollBar(BarState.Auto).edgeEffect(EdgeEffect.Spring)'),
      /edgeEffect/],
    ['旧版 reset 无条件 onDataReloaded 全量 reload', S,
      (t) => t.replace(slice(t, '  reset(rows: Object[]): void {', ['\n  }\n}']) ?? '###', '  reset(rows: Object[]): void {\n    if (this.rows === rows) { return; }\n    this.rows = rows;\n    this.listeners.forEach((listener: DataChangeListener): void => { listener.onDataReloaded(); });'),
      /全量|差量|onDatasetChange|keys/],
    ['reset 未记录 keys 直接全量', S,
      (t) => t.replace('    const operations = scheduleListOperations(this.keys, keys);\n', '    const operations: DataOperation[] = [{ type: DataOperationType.RELOAD }];\n'),
      /差量|scheduleListOperations/],
    ['差量缺 CHANGE（等长替换不发增量）', S,
      (t) => t.replace('      if (previousKeys[index] !== keys[index]) {\n        operations.push({ type: DataOperationType.CHANGE, index: index, key: keys[index] });\n      }', '      if (previousKeys[index] !== keys[index]) {\n        return [{ type: DataOperationType.RELOAD }];\n      }'),
      /CHANGE/],
    ['差量缺 ADD', S,
      (t) => t.replace("  if (removed === 0) { return [{ type: DataOperationType.ADD, index: first, count: inserted }]; }\n", ''),
      /ADD/],
    ['差量缺 DELETE', S,
      (t) => t.replace("  if (inserted === 0) { return [{ type: DataOperationType.DELETE, index: first, count: removed }]; }\n", ''),
      /DELETE/],
    ['reset 丢掉 onDatasetChange', S,
      (t) => t.replace('this.listeners.forEach((listener: DataChangeListener): void => { listener.onDatasetChange(operations); });', ''),
      /onDatasetChange/],
    ['Cordis 折叠行缺 focusBox', C,
      (t) => t.replace(".accessibilitySelected(this.expanded)\n      .focusBox(desktopFocusBox()).focusOnTouch(false)", '.accessibilitySelected(this.expanded)'),
      /focusBox/],
    ['Cordis 折叠行回退灰底圆角/33 高', C,
      (t) => t.replace(".key('desktopCordisDefinitionToggle-' + this.card?.id).width('100%').height(24)", ".key('desktopCordisDefinitionToggle-' + this.card?.id).width('100%').height(33).borderRadius(7)"),
      /h24|胶囊/],
    ['Cordis 折叠行恢复 hoverEffect(Auto)', C,
      (t) => t.replace('.onClick((): void => { if (this.expandable()) { this.expanded = !this.expanded; } }).hoverEffect(HoverEffect.None)', '.onClick((): void => { if (this.expandable()) { this.expanded = !this.expanded; } }).hoverEffect(HoverEffect.Auto)'),
      /hoverEffect/],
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