// 第 20 轮任务 D 门禁：Schedule 行列表虚拟化 + 新建 split 分组/弹出菜单语义。
// 只读源码，不修改任何文件；--self-test 对关键锚点做变异并确认判红。
//
// WebUI 真源：
//   1) TaskManagerPage.tsx:289-305 `.createGroup` role="group" aria-label=host.create +
//      右箭头 aria-label/aria-haspopup=menu/aria-expanded={createMenuOpen}。ArkUI 没有 GROUP role /
//      aria-haspopup 属性，沿用项目既有先例：容器 accessibilityGroup(false) + accessibilityLevel('yes') +
//      accessibilityText（DesktopFeedbackDialog，a11y-followup-5 [E]；不合并子按钮）；
//      展开态 accessibilitySelected + accessibilityStateDescription（DesktopTimelinePriorityControl /
//      DesktopLanguagePreference）。
//   2) 普通列表（WebUI 无虚拟化）：R20 性能改造为 List + LazyForEach + IDataSource + cachedCount(6)，
//      空态/搜索态/推荐位作为 List 内的 ListItem；R14 P-12 行 key 预计算（rowKeys）与
//      syncListAnnouncement() 读屏播报保留。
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

  // A. ScheduleRowsSource + rows 同步（LazyForEach 数据源）
  need(schedule.includes('class ScheduleRowsSource implements IDataSource {'),
    '✗ 虚拟化：缺少 ScheduleRowsSource implements IDataSource');
  need(schedule.includes('totalCount(): number { return this.rows.length; }'),
    '✗ 数据源：totalCount 未返回行数');
  need(schedule.includes('getData(index: number): Object { return this.rows[index]; }'),
    '✗ 数据源：getData 未按索引取行');
  need(schedule.includes('registerDataChangeListener(listener: DataChangeListener): void {') &&
    schedule.includes('unregisterDataChangeListener(listener: DataChangeListener): void {'),
    '✗ 数据源：监听注册/注销缺失');
  need(schedule.includes('this.listeners.forEach((listener: DataChangeListener): void => { listener.onDataReloaded(); });'),
    '✗ 数据源：reset 未发送 onDataReloaded');
  need(schedule.includes('private rowSource: ScheduleRowsSource = new ScheduleRowsSource();'),
    '✗ 组件：缺少 rowSource 数据源字段');
  need(schedule.includes('private applyRows(rows: Object[]): void {\n    this.rows = rows;\n    this.rowSource.reset(rows);\n  }'),
    '✗ 组件：rows 赋值未同步到 LazyForEach 数据源（applyRows）');
  need(schedule.includes('this.applyRows(ordered);') && schedule.includes('this.applyRows([]);') &&
    schedule.includes('this.applyRows(this.searchIndex(query).map((position: number): Object => ordered[position]));') &&
    schedule.includes('this.applyRows(index(query).map((position: number): Object => ordered[position]));'),
    '✗ refilter：rows 更新存在未走 applyRows 的分支（数据源会失步）');
  need(!/this\.rows = (ordered|\[\]|this\.searchIndex|index\()/.test(schedule),
    '✗ refilter：残留直接给 this.rows 赋值（数据源失步）');

  // B. List 构建块：List + LazyForEach + cachedCount，状态位/空态/推荐位是 ListItem
  const list = slice(schedule, 'private List() {', ['private DetailTab(']);
  need(list !== undefined, '✗ Schedule：找不到 List builder');
  if (list !== undefined) {
    need(list.includes('List({ space: 2 }) {'),
      '✗ 虚拟化：rows 列表应为 List({ space: 2 })（保留 WebUI 行距 2）');
    need(!list.includes('Scroll() {'), '✗ 虚拟化：List 构建块仍残留 Scroll()（旧无虚拟化外壳）');
    need(!list.includes('ForEach(this.rows'), '✗ 虚拟化：仍残留 ForEach(this.rows)（旧全量构建）');
    need(!list.includes('Column({ space: 2 })'), '✗ 虚拟化：仍残留 Column({ space: 2 }) 行容器');
    need(list.includes('LazyForEach(this.rowSource, (row: Object): void => {\n          ListItem() {\n            this.Task(row)\n          }\n        }, (row: Object): string => this.rowKeys.get(row) ?? (getString(row, \'id\') ?? \'\'))'),
      '✗ 虚拟化：缺少 LazyForEach(rowSource → ListItem(Task(row))) 且保留 rowKeys 预计算 key');
    need(list.includes('.cachedCount(6)'), '✗ 虚拟化：缺少 cachedCount(6)');
    need(list.includes('.fadingEdge(true)'), '✗ 列表：fadingEdge 回退');
    need(list.includes(".key('desktopScheduleCatalog')"), '✗ 列表：desktopScheduleCatalog key 回退');
    need(list.includes('ListItem() {\n            LoadingProgress().width(18).height(18).color($r(\'sys.color.font_tertiary\')).key(\'desktopScheduleSearchPending\')\n          }'),
      '✗ 列表：搜索中 spinner 必须是 ListItem 项目');
    need(list.includes('ListItem() {\n            Row({ space: 7 }) {\n              Text($r(\'app.string.desktop_schedule_search_failed\'))'),
      '✗ 列表：搜索失败行必须是 ListItem 项目');
    need(list.includes('ListItem() {\n            this.EmptyCatalog()\n          }'),
      '✗ 列表：空态必须是 ListItem 项目');
    need(list.includes('ListItem() {\n            DesktopScheduleRecommendations({'),
      '✗ 列表：推荐位必须是 ListItem 项目');
    need((list.match(/ListItem\(\) \{/g) || []).length >= 5,
      '✗ 列表：ListItem 数量不足（行 + spinner/失败/空态 + 推荐）');
  }

  // C. 读屏播报保留（目录错误 / 搜索失败 / 空态）
  need(schedule.includes('private syncListAnnouncement(): void {'),
    '✗ 无障碍：syncListAnnouncement 回退');
  need(schedule.includes("new accessibility.EventInfo(\n        urgent ? 'announceForAccessibility' : 'announceForAccessibilityNotInterrupt',"),
    '✗ 无障碍：动态播报 EventInfo 回退');
  need((schedule.match(/this\.syncListAnnouncement\(\);/g) || []).length >= 7,
    '✗ 无障碍：syncListAnnouncement 调用点减少');

  // D. 新建 split：group 语义 + 展开状态描述 + R17/R19 保留
  const create = slice(schedule, 'private CreateButtons()', ['private CreationMenu() {']);
  need(create !== undefined, '✗ Schedule：找不到 CreateButtons builder');
  if (create !== undefined) {
    need(create.includes(".accessibilityGroup(false).accessibilityLevel('yes')\n    .accessibilityText($r('app.string.desktop_action_create'))"),
      '✗ split 外层：缺少 group 语义（accessibilityGroup(false)+accessibilityLevel(\'yes\')+accessibilityText）');
    need(!create.includes('.accessibilityGroup(true)'),
      '✗ split 外层：accessibilityGroup(true) 会合并左右两个按钮为单焦点');
    need(create.includes('.accessibilitySelected(this.createMenuOpen)'),
      '✗ 右箭头：缺少展开态 accessibilitySelected(this.createMenuOpen)');
    need(create.includes(".accessibilityStateDescription(this.createMenuOpen ?\n          $r('app.string.desktop_queue_expanded') : $r('app.string.desktop_queue_collapsed'))"),
      '✗ 右箭头：缺少展开/收起状态描述（accessibilityStateDescription）');
    need(create.includes('.bindMenu(this.createMenuOpen, this.CreationMenu, this.createMenuOptions())\n        .onClick((): void => { this.createMenuOpen = !this.createMenuOpen; })'),
      '✗ 右箭头：bindMenu + toggle onClick 回退');
    need(create.includes('if (!this.createMenuOpen && event.keyCode === KeyCode.KEYCODE_DPAD_DOWN)'),
      '✗ 右箭头：键盘 DPAD_DOWN 打开回退');
    need(schedule.includes("import { KeyCode } from '@kit.InputKit';"),
      '✗ Schedule：缺少 KeyCode 导入');
    need(create.includes(".key('desktopScheduleNewMore').width(32).height(32).padding(0)\n        .borderRadius({ topLeft: 0, bottomLeft: 0, topRight: Radius.M, bottomRight: Radius.M })"),
      '✗ 右箭头：R17 32×32 / 0,0,12,12 几何回退');
    need(create.includes("Row().width(0.5).height(32).backgroundColor($r('app.color.desktop_surface_label_primary_foreground'))\n            .opacity(0.3).accessibilityLevel('no')"),
      '✗ split：0.5px 30% 分隔线回退');
    need(create.includes('.systemMaterial(this.createMoreMaterial)') && create.includes('.systemMaterial(this.createMaterial)'),
      '✗ split：左右独立沉浸材质回退');
    need(create.split('.focusBox(desktopFocusBox()).focusOnTouch(false)').length - 1 >= 2,
      '✗ split：左右两段焦点环回退');
    need(create.includes(".onClick((): void => { this.openDraft($r('app.string.desktop_schedule_creation_create_prompt')); })"),
      '✗ split：主钮直接新建回退');
  }
  need(schedule.includes('options.onDisappear = (): void => { this.createMenuOpen = false; };'),
    '✗ Schedule：菜单 onDisappear 复位回退');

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
console.log('PASS schedule-virtual-r20（List+LazyForEach+IDataSource+cachedCount(6) + split group/展开态语义）');

if (process.argv.includes('--self-test')) {
  const S = 'schedule';
  const listLazy = "LazyForEach(this.rowSource, (row: Object): void => {\n          ListItem() {\n            this.Task(row)\n          }\n        }, (row: Object): string => this.rowKeys.get(row) ?? (getString(row, 'id') ?? ''))";
  const mutations = [
    ['旧无虚拟化 Scroll 外壳', S, (t) => t.replace('List({ space: 2 }) {', 'Scroll() {\n        Column({ space: 2 }) {'), /Scroll|List|虚拟化/],
    ['旧 ForEach(this.rows) 全量构建', S, (t) => t.replace(listLazy, "ForEach(this.rows, (row: Object): void => {\n            this.Task(row)\n          }, (row: Object): string => this.rowKeys.get(row) ?? (getString(row, 'id') ?? ''))"), /ForEach|LazyForEach/],
    ['缺 cachedCount(6)', S, (t) => t.replace('      .cachedCount(6)\n', ''), /cachedCount/],
    ['cachedCount 改为 0', S, (t) => t.replace('.cachedCount(6)', '.cachedCount(0)'), /cachedCount/],
    ['丢失 ListItem(spinner)', S, (t) => t.replace("          ListItem() {\n            LoadingProgress().width(18).height(18).color($r('sys.color.font_tertiary')).key('desktopScheduleSearchPending')\n          }", "          LoadingProgress().width(18).height(18).color($r('sys.color.font_tertiary')).key('desktopScheduleSearchPending')"), /spinner|ListItem/],
    ['丢失 ListItem(搜索失败)', S, (t) => t.replace("          ListItem() {\n            Row({ space: 7 }) {", "          Row({ space: 7 }) {"), /搜索失败|ListItem/],
    ['丢失 ListItem(空态)', S, (t) => t.replace("          ListItem() {\n            this.EmptyCatalog()\n          }", "          this.EmptyCatalog()"), /空态|ListItem/],
    ['丢失 ListItem(推荐位)', S, (t) => t.replace("          ListItem() {\n            DesktopScheduleRecommendations({", "          DesktopScheduleRecommendations({"), /推荐位|ListItem/],
    ['丢失 IDataSource 实现', S, (t) => t.replace('implements IDataSource', ''), /IDataSource/],
    ['数据源 reset 丢失', S, (t) => t.replace('    this.rowSource.reset(rows);\n', ''), /applyRows|数据源/],
    ['refilter 回退直接赋值 this.rows', S, (t) => t.replace('this.applyRows(ordered);', 'this.rows = ordered;'), /applyRows|数据源/],
    ['丢失 syncListAnnouncement', S, (t) => t.replace('private syncListAnnouncement(): void {', 'private syncListAnnouncementX(): void {'), /syncListAnnouncement|播报/],
    ['split 外层缺 group 语义', S, (t) => t.replace("    .accessibilityGroup(false).accessibilityLevel('yes')\n    .accessibilityText($r('app.string.desktop_action_create'))\n", ''), /group/],
    ['split 外层合并子按钮 accessibilityGroup(true)', S, (t) => t.replace('.accessibilityGroup(false)', '.accessibilityGroup(true)'), /合并|accessibilityGroup/],
    ['右箭头缺展开状态描述', S, (t) => t.replace("        .accessibilityStateDescription(this.createMenuOpen ?\n          $r('app.string.desktop_queue_expanded') : $r('app.string.desktop_queue_collapsed'))\n", ''), /状态描述|stateDescription/],
    ['右箭头缺 accessibilitySelected', S, (t) => t.replace('        .accessibilitySelected(this.createMenuOpen)\n', ''), /accessibilitySelected/],
    ['fadingEdge 回退', S, (t) => t.replace("      .fadingEdge(true)\n      .cachedCount(6)", '      .cachedCount(6)'), /fadingEdge/],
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