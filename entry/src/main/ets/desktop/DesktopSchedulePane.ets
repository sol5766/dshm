import { actionButtonMaterial, dialogMaterial } from 'platform';
import { accessibility } from '@kit.AccessibilityKit';
import { KeyCode } from '@kit.InputKit';
import { window } from '@kit.ArkUI';
import { getArray, getBoolean, getNumber, getRecord, getString } from 'connection';
import type { RpcResult } from 'connection';
import { DesktopHostActions, desktopHostProblem } from './DesktopHostActions';
import { desktopMenuOptions } from './DesktopMenuOptions';
import { DesktopMenuRows } from './DesktopMenuList';
import type { DesktopMenuEntry } from './DesktopMenuList';
import { DesktopScheduleCatalog, desktopScheduleNextTime, desktopScheduleRows,
  desktopScheduleSearchKeys, desktopScheduleShowsRecommendations } from './DesktopScheduleCatalog';
import type { DesktopScheduleCatalogSnapshot } from './DesktopScheduleCatalog';
import { DesktopScheduleRecommendations } from './DesktopScheduleRecommendations';
import type { DesktopScheduleLocation } from './DesktopWorkspaceHandoff';
import { loadDesktopPluginComponentSearch } from './DesktopPluginComponentSearch';
import type { DesktopPluginComponentSearch, DesktopPluginComponentSearchFactory } from './DesktopPluginComponentSearch';
import { Fs, Radius } from 'appstate';
import { DesktopDialogButton, DesktopDialogButtonVariant } from './DesktopDialogButton';
import { desktopFocusBox } from './DesktopFocus';
import { desktopDialogEscapeClose } from './DesktopDialogKeyboard';
import { DESKTOP_RADIUS_PANEL } from './DesktopSurfaceTokens';
import { StartupFrameCallback } from '../common/DesktopStartup';

interface ScheduleRuleChoice {
  id: string;
  title: Resource;
  placeholder: ResourceStr;
  /** 菜单副标题（WebUI TaskEditorFields.tsx:180-182 的 targetMenuDescription，12 号）。 */
  hint?: Resource;
}

/**
 * 「执行位置」的三个候选表由页面构造后传进来：会话/工作区来自侧栏的分组（DesktopWorkspace
 * 的 groups 就是 sidebar 的数据源），预设来自预设名单。编辑器本身不读宿主名单 —— 它只做
 * 表单和 payload，桌面页才有会话/工作区的全量视图。
 */
export interface DesktopScheduleTargetSessionChoice {
  id: string;
  title: ResourceStr;
}

export interface DesktopScheduleTargetWorkspaceChoice {
  id: string;
  title: ResourceStr;
  path: string;
}

export interface DesktopScheduleTargetPresetChoice {
  id: string;
  label: ResourceStr;
}

/**
 * 菜单行：主标题 + 可选副标题。共享的 DesktopMenuRow 只画单行，而 WebUI 的
 * targetMenuItem / workspaceMenuItem 是两行（TaskManagerPage.module.css:120、
 * :134-135），目标项副标题还是 12 号（:121-131）。按要求不改共享菜单组件，
 * 所以在 SchedulePane 内部自绘一条两行菜单项。
 */
@Component
struct ScheduleMenuChoiceRow {
  label: ResourceStr = '';
  detail: ResourceStr = '';
  hasDetail: boolean = false;
  rowId: string = 'desktopScheduleMenuChoice';
  rowEnabled: boolean = true;
  rowSelected: boolean = false;
  onChoose: () => void = (): void => {};

  @Builder
  private Content() {
    Column({ space: 2 }) {
      Text(this.label).width('100%').fontSize(Fs.COMPACT).lineHeight(20).maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis }).fontColor($r('sys.color.font_primary'))
      if (this.hasDetail) {
        Text(this.detail).width('100%').fontSize(Fs.CAPTION).lineHeight(18).maxLines(2)
          .textOverflow({ overflow: TextOverflow.Ellipsis }).fontColor($r('sys.color.font_tertiary'))
      }
    }.width('100%').alignItems(HorizontalAlign.Start).padding({ left: 12, right: 12, top: 6, bottom: 6 })
  }

  build() {
    MenuItem(this.Content).id(this.rowId).padding(0).enabled(this.rowEnabled)
      .selectIcon(true).selected(this.rowSelected)
      // WebUI `Menu.module.css:235` 菜单行 `:focus-visible` + `focus.css:2-13` 2px business 内缩环。
      .focusBox(desktopFocusBox()).focusOnTouch(false)
      .onChange((_selected: boolean): void => { if (this.rowEnabled) { this.onChoose(); } })
  }
}

/** 规则档（预设层）：只是 UI 分组，落库仍是 timing() 的七种 payload。 */
interface SchedulePreset {
  id: string;
  title: Resource;
}

/** 内置时区：id 参与写回 payload，aliases 只参与搜索。 */
interface ScheduleZone {
  id: string;
  aliases: string[];
}

// 8 档预设 = WebUI frequencyItems 的八项（TaskEditorFields.tsx:153-158：weekly/weekdays/daily/
// hourly/minutely/monthly/once/advanced）。顺序按「一次性 → 短间隔 → 每天 → 工作周 → 每周 →
// 每月 → 自定义」重排：新建草稿和库里的 after/at 都会被 chooseEditor 归一成「仅一次」（档位
// 一般落在第一项），从它起步最自然。
const PRESETS: SchedulePreset[] = [
  { 'id': 'once', 'title': $r('app.string.desktop_schedule_rule_once') },
  { 'id': 'minutely', 'title': $r('app.string.desktop_schedule_rule_minutes') },
  { 'id': 'hourly', 'title': $r('app.string.desktop_schedule_rule_hours') },
  { 'id': 'daily', 'title': $r('app.string.desktop_schedule_rule_daily') },
  { 'id': 'weekdays', 'title': $r('app.string.desktop_schedule_rule_weekdays') },
  { 'id': 'weekly', 'title': $r('app.string.desktop_schedule_rule_weekly') },
  { 'id': 'monthly', 'title': $r('app.string.desktop_schedule_rule_monthly') },
  { 'id': 'custom', 'title': $r('app.string.desktop_schedule_rule_custom') }
];

// 内置时区表。WebUI 用 Intl.supportedValuesOf('timeZone') 把几百个时区按当前 UTC 偏移排开
// （schedule-format.ts:182-206 timeZoneInventory/zoneChoices），ArkTS 侧不做 Intl 枚举，
// 固定 22 个常用 IANA id；搜索命中 id（大小写不敏感，下划线也按空格比）或别名
// （英文城市名 + 中文城市名）。必备项：Asia/Shanghai、UTC、Asia/Tokyo、Europe/London、
// Europe/Berlin、America/New_York、America/Los_Angeles、America/Chicago、Asia/Singapore、
// Australia/Sydney。
const ZONES: ScheduleZone[] = [
  { 'id': 'UTC', 'aliases': ['utc', 'gmt', 'z', 'greenwich', '协调世界时', '世界标准时间'] },
  { 'id': 'Asia/Shanghai', 'aliases': ['shanghai', 'beijing', 'china', 'prc', '上海', '北京', '中国'] },
  { 'id': 'Asia/Tokyo', 'aliases': ['tokyo', 'japan', 'jst', '东京', '日本'] },
  { 'id': 'Asia/Seoul', 'aliases': ['seoul', 'korea', 'kst', '首尔', '韩国'] },
  { 'id': 'Asia/Singapore', 'aliases': ['singapore', 'sg', 'sgt', '新加坡'] },
  { 'id': 'Asia/Hong_Kong', 'aliases': ['hongkong', 'hong kong', 'hkt', '香港'] },
  { 'id': 'Asia/Taipei', 'aliases': ['taipei', 'taiwan', '台北', '台湾'] },
  { 'id': 'Asia/Bangkok', 'aliases': ['bangkok', 'thailand', '曼谷', '泰国'] },
  { 'id': 'Asia/Kolkata', 'aliases': ['kolkata', 'calcutta', 'india', 'ist', '加尔各答', '印度'] },
  { 'id': 'Asia/Dubai', 'aliases': ['dubai', 'uae', 'gulf', '迪拜', '阿联酋'] },
  { 'id': 'Europe/London', 'aliases': ['london', 'uk', 'bst', '伦敦', '英国'] },
  { 'id': 'Europe/Berlin', 'aliases': ['berlin', 'germany', 'cet', '柏林', '德国'] },
  { 'id': 'Europe/Paris', 'aliases': ['paris', 'france', '巴黎', '法国'] },
  { 'id': 'Europe/Moscow', 'aliases': ['moscow', 'russia', 'msk', '莫斯科', '俄罗斯'] },
  { 'id': 'America/New_York', 'aliases': ['newyork', 'new york', 'nyc', 'est', 'edt', '纽约', '美东'] },
  { 'id': 'America/Chicago', 'aliases': ['chicago', 'cst', 'cdt', '芝加哥', '美中'] },
  { 'id': 'America/Denver', 'aliases': ['denver', 'mst', 'mdst', '丹佛', '美山'] },
  { 'id': 'America/Los_Angeles', 'aliases': ['losangeles', 'los angeles', 'pst', 'pdt', '洛杉矶', '美西'] },
  { 'id': 'America/Sao_Paulo', 'aliases': ['saopaulo', 'sao paulo', 'brazil', '圣保罗', '巴西'] },
  { 'id': 'Australia/Sydney', 'aliases': ['sydney', 'australia', 'aest', '悉尼', '澳大利亚'] },
  { 'id': 'Australia/Perth', 'aliases': ['perth', 'awst', '珀斯'] },
  { 'id': 'Pacific/Auckland', 'aliases': ['auckland', 'newzealand', 'nz', '奥克兰', '新西兰'] }
];

/** 工作周集合：周一至周五四档共用（ISO 星期，周一 = 1）。 */
const WORKDAYS: number[] = [1, 2, 3, 4, 5];
/** 最近时区只留 3 项（WebUI recent-time-zones.ts:4 是 5 项，这里按本轮要求收紧到 3）。 */
const RECENT_ZONE_LIMIT: number = 3;
// R23-15：虚拟化列表关闭详情后的焦点归还。等待列表滚动恢复与目标行挂载，仍未挂载时 scrollToIndex 后逐帧重试。
const SCHEDULE_FOCUS_WAIT_FRAMES = 2; // token-exempt: 焦点归还等待帧数（非视觉）
const SCHEDULE_FOCUS_MAX_FRAMES = 30; // token-exempt: 焦点归还重试上限帧数（非视觉）
const SCHEDULE_LIST_ID = 'desktopScheduleCatalog';
const SCHEDULE_DETAIL_ID = 'desktopScheduleDetail';
const SCHEDULE_DETAIL_CLOSE_ID = 'desktopScheduleCloseDetail';
const SCHEDULE_ROW_PREFIX = 'desktopScheduleTask-';
const MIN_INTERVAL: number = 1;
/** 分钟档上限 30 天，小时档上限 720 小时，避免步进器滑到无意义的量级。 */
const MAX_INTERVAL_MINUTES: number = 43200;
const MAX_INTERVAL_HOURS: number = 720;
const MAX_MONTH_DAY: number = 31;

// 执行位置的目标类型：顺序照 WebUI 菜单（会话在前，TaskEditorFields.tsx:177-183）。
// 副标题取 WebUI 的 description（:180-182）；WebUI 对 new_once/new 各有一条帮助文案，
// 本轮只拿到一个「新建」的键，两项共用。会话项在无候选会话时由 targetItems() 过滤掉。
const TARGETS: ScheduleRuleChoice[] = [
  { 'id': 'session', 'title': $r('app.string.desktop_schedule_target_session'), placeholder: '',
    'hint': $r('app.string.desktop_schedule_target_session_hint') },
  { 'id': 'new_once', 'title': $r('app.string.desktop_schedule_target_new_once'), placeholder: '',
    'hint': $r('app.string.desktop_schedule_target_new_hint') },
  { 'id': 'new', 'title': $r('app.string.desktop_schedule_target_new'), placeholder: '',
    'hint': $r('app.string.desktop_schedule_target_new_hint') }
];

const WEEKDAYS: Resource[] = [
  $r('app.string.desktop_schedule_weekday_1'),
  $r('app.string.desktop_schedule_weekday_2'),
  $r('app.string.desktop_schedule_weekday_3'),
  $r('app.string.desktop_schedule_weekday_4'),
  $r('app.string.desktop_schedule_weekday_5'),
  $r('app.string.desktop_schedule_weekday_6'),
  $r('app.string.desktop_schedule_weekday_7')
];

/** 两位补零：时/分/秒 的显示与写回都必须是 HH:MM:SS。 */
function padClock(value: number): string {
  return value < 10 ? '0' + value : '' + value;
}

function clampNumber(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

/** 「HH:MM」或「HH:MM:SS」→ [时, 分, 秒]；解析不出合法值就返回 [-1, -1, -1]。 */
function clockFields(text: string): number[] {
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?$/.exec(text.trim());
  if (match === null) {
    return [-1, -1, -1];
  }
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  const second = match[3] === undefined ? 0 : Number(match[3]);
  if (!Number.isSafeInteger(hour) || !Number.isSafeInteger(minute) || !Number.isSafeInteger(second) ||
    hour > 23 || minute > 59 || second > 59) {
    return [-1, -1, -1];
  }
  return [hour, minute, second];
}

/** 恰好周一到周五（WebUI 判定 weekdays 档的条件，TaskEditorFields.tsx:152）。 */
function workdaySet(weekday: number[]): boolean {
  return weekday.length === WORKDAYS.length && WORKDAYS.every((day: number): boolean => weekday.includes(day));
}

/**
 * 「每月」档认得出来的 cron 形状：本仓自己拼的 M H D * *（三个数字 + 日/月字段两个 *）。
 * 其余 cron（含 * / , 等扩展）都归「自定义」，否则一进每月档就会被重拼成 M H D * * 而丢掉精度。
 */
function guidedCron(rule: string): boolean {
  const fields = rule.trim().split(/\s+/);
  if (fields.length !== 5 || fields[3] !== '*' || fields[4] !== '*') {
    return false;
  }
  const minute = Number(fields[0]);
  const hour = Number(fields[1]);
  const day = Number(fields[2]);
  return Number.isSafeInteger(minute) && Number.isSafeInteger(hour) && Number.isSafeInteger(day) &&
    minute >= 0 && minute <= 59 && hour >= 0 && hour <= 23 && day >= 1 && day <= MAX_MONTH_DAY;
}

/**
 * 档位推导（纯函数）：kind / rule / weekday → 8 档 id。
 * 不读任何组件状态，所以切档、读库、撤销草稿之后回显都不会错。
 * 依据 WebUI 的派生规则：hourly 与 minutely 同为 kind=every，靠分钟数能否整除 60 区分
 * （editor-timing.ts:145-148 用 everySeconds % 3600 判 hourly）；weekly 与 weekdays 同为
 * kind=weekly，靠周一到周五是否齐全区分（TaskEditorFields.tsx:152、:159 frequencyValue）；
 * at 与 after 都读作「仅一次」（editor-timing.ts:142-144）；cron 若正是本仓拼的 M H D * * 读作
 * 「每月」，否则（WebUI 的 advanced 以及旧记录）读作「自定义」；rrule 永远读作「自定义」。
 */
function schedulePresetId(kind: string, rule: string, weekday: number[]): string {
  if (kind === 'every') {
    const minutes = Number(rule.trim());
    if (!Number.isFinite(minutes) || minutes < 1) {
      return 'minutely';
    }
    return minutes % 60 === 0 ? 'hourly' : 'minutely';
  }
  if (kind === 'daily') { return 'daily'; }
  if (kind === 'weekly') { return workdaySet(weekday) ? 'weekdays' : 'weekly'; }
  if (kind === 'cron') { return guidedCron(rule) ? 'monthly' : 'custom'; }
  if (kind === 'rrule') { return 'custom'; }
  return 'once';
}

/** 时间三段控件的字段名 → 段序号（0 时 / 1 分 / 2 秒）。 */
function clockIndexOf(field: string): number {
  if (field === 'TimeHour') { return 0; }
  return field === 'TimeMinute' ? 1 : 2;
}

/** 每一段的上界：时 23、分与秒 59。 */
function clockLimit(index: number): number {
  return index === 0 ? 23 : 59;
}

// WebUI 的 next run / delivered occurrence 都走 formatScheduleNextRun：月 + 日 + 两位时:分，
// 不带秒，跨年时才补年份（schedule-format.ts:357-369、:413-425）。toLocaleString() 默认带秒，
// 会把「12月8日 09:00」写成「2026/12/8 09:00:00」，这里按同一字段集重排。
function formatTime(iso: string): string {
  const value = Date.parse(iso);
  if (Number.isNaN(value)) {
    return iso;
  }
  const at = new Date(value);
  return at.getFullYear() === new Date().getFullYear() ?
    at.toLocaleString(undefined, {
      month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false
    }) :
    at.toLocaleString(undefined, {
      year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false
    });
}

/** R22-5：与 `rowKeys` 完全同一公式的行 key；差量数据源独立按当前行重算，不依赖旧 map。 */
function desktopScheduleRowKeyOf(row: Object): string {
  return (getString(row, 'id') ?? '') + ':' + (getString(row, 'updatedAt') ?? '') + ':' +
    (getString(row, 'status') ?? '') + ':' + desktopScheduleNextTime(row);
}

/**
 * R22-5（R21 性能 #8）：沿用 Timeline `timelineListOperations` 的公共前后缀差量——只发
 * ADD/DELETE/CHANGE，整表换空/无公共前后缀时回退 RELOAD；避免每次目录刷新/搜索/筛选全量重建可视+缓存行。
 */
function scheduleListOperations(previousKeys: string[], keys: string[]): DataOperation[] {
  if (previousKeys.length === 0 && keys.length === 0) { return []; }
  if (previousKeys.length === 0 || keys.length === 0) { return [{ type: DataOperationType.RELOAD }]; }
  let first = 0;
  const shared = Math.min(previousKeys.length, keys.length);
  while (first < shared && previousKeys[first] === keys[first]) { first++; }
  let oldEnd = previousKeys.length;
  let newEnd = keys.length;
  while (oldEnd > first && newEnd > first && previousKeys[oldEnd - 1] === keys[newEnd - 1]) {
    oldEnd--;
    newEnd--;
  }
  const removed = oldEnd - first;
  const inserted = newEnd - first;
  if (removed === 0 && inserted === 0) { return []; }
  if (removed === 0) { return [{ type: DataOperationType.ADD, index: first, count: inserted }]; }
  if (inserted === 0) { return [{ type: DataOperationType.DELETE, index: first, count: removed }]; }
  if (removed === inserted) {
    const operations: DataOperation[] = [];
    for (let index = first; index < newEnd; index++) {
      if (previousKeys[index] !== keys[index]) {
        operations.push({ type: DataOperationType.CHANGE, index: index, key: keys[index] });
      }
    }
    return operations;
  }
  return [{ type: DataOperationType.RELOAD }];
}

/**
 * R20 P-12 残余（R15 F-10）：定时任务行列表的懒加载数据源。`List + LazyForEach` 只挂载
 * 可视窗口 + `cachedCount` 行，不再为全部任务一次构建卡片；行对象与行 key 仍由
 * `refilter()` / `rowKeys` 决定，键盘遍历、焦点与读屏播报继续走行数组与 `syncListAnnouncement()`。
 * R22-5：按行 key 差量通知（LazyForEach 稳定 key 复用行、保持焦点与滚动位置），RELOAD 仅作回退。
 */
class ScheduleRowsSource implements IDataSource {
  private rows: Object[] = [];
  private keys: string[] = [];
  private listeners: DataChangeListener[] = [];

  totalCount(): number { return this.rows.length; }
  getData(index: number): Object { return this.rows[index]; }
  registerDataChangeListener(listener: DataChangeListener): void {
    if (this.listeners.indexOf(listener) < 0) { this.listeners.push(listener); }
  }
  unregisterDataChangeListener(listener: DataChangeListener): void {
    this.listeners = this.listeners.filter((other: DataChangeListener): boolean => other !== listener);
  }
  reset(rows: Object[]): void {
    const keys: string[] = [];
    for (const row of rows) { keys.push(desktopScheduleRowKeyOf(row)); }
    const operations = scheduleListOperations(this.keys, keys);
    this.rows = rows;
    this.keys = keys;
    if (operations.length === 0) { return; }
    if (operations.length === 1 && operations[0].type === DataOperationType.RELOAD) {
      this.listeners.forEach((listener: DataChangeListener): void => { listener.onDataReloaded(); });
      return;
    }
    this.listeners.forEach((listener: DataChangeListener): void => { listener.onDatasetChange(operations); });
  }
}

@Component
export struct DesktopSchedulePane {
  host?: DesktopHostActions;
  catalog?: DesktopScheduleCatalog;
  @Prop sessionId: string = '';
  @Prop workspacePath: string = '';
  @Prop draftBusy: boolean = false;
  @Prop requestedLocation?: DesktopScheduleLocation = undefined;
  /** 「会话目标」的候选：页面传侧栏里现存（非空、未归档）的会话；空表时整个会话项不出现（WebUI :178）。 */
  @Prop targetSessions: DesktopScheduleTargetSessionChoice[] = [];
  /** 「新建目标」的工作区候选：名称 + 路径（WebUI :187-190 的 workspaceItems）。 */
  @Prop targetWorkspaces: DesktopScheduleTargetWorkspaceChoice[] = [];
  /** Agent 预设候选；本页暂无预设名单，传空表时回退成原来的文本输入（见报告 e5）。 */
  @Prop targetPresets: DesktopScheduleTargetPresetChoice[] = [];
  onOpenSession: (id: string) => void = (_: string): void => {};
  onDraft: (prompt: Resource) => void = (_: Resource): void => {};
  onWeb: (location: DesktopScheduleLocation) => void = (_: DesktopScheduleLocation): void => {};
  onLocationRestored: () => void = (): void => {};
  onRouteChange: (location: DesktopScheduleLocation) => void = (_location: DesktopScheduleLocation): void => {};
  private routeTimer: number = -1;
  @State private tasks: Object[] = [];
  @State private rows: Object[] = [];
  @State private catalogError: string = '';
  @State private catalogLoading: boolean = false;
  @State private catalogReady: boolean = false;
  @State @Watch('reportRoute') private filter: string = 'active';
  @State private search: string = '';
  @State private searchPending: boolean = false;
  @State private searchFailed: boolean = false;
  private orderedSource?: Object[];
  private orderedFilter: string = '';
  private orderedRows: Object[] = [];
  /** R14 P-12：行 key / nextTime 在排序阶段预计算缓存，避免每次重建 ForEach 逐行解析时间。 */
  private rowKeys: Map<Object, string> = new Map<Object, string>();
  private rowNextTimes: Map<Object, string> = new Map<Object, string>();
  /** R20：LazyForEach 消费的数据源，由 `applyRows()` 与 `rows` 同步更新。 */
  private rowSource: ScheduleRowsSource = new ScheduleRowsSource();
  private searchIndex?: DesktopPluginComponentSearch;
  private searchRevision: number = 0;
  @State private paneWidth: number = 0;
  /** 「创建方式」菜单是否展开（右箭头按钮的锚点菜单）。 */
  @State private createMenuOpen: boolean = false;
  @State private conflict: boolean = false;
  private stopCatalog?: () => void;
  private originalTitle: string = '';
  private originalPrompt: string = '';
  private failureCode: string = '';
  private confirmId: number = -1;
  private confirmOpening: boolean = false;
  private confirmVersion: number = 0;
  @State private deliveries: Object[] = [];
  @State private nextBefore: string = '';
  @State @Watch('reportRoute') private historyId: string = '';
  @State private status: string | Resource = '';
  @State private busy: boolean = false;
  @State private editing: boolean = false;
  @State @Watch('reportRoute') private editId: string = '';
  @State private revision: string = '';
  @State private title: string = '';
  @State private prompt: string = '';
  @State private kind: string = 'after';
  @State private rule: string = '';
  @State private time: string = '';
  @State private zone: string = 'Asia/Shanghai';
  @State private weekday: number[] = [];
  // 时区菜单：开合、搜索词、最近 3 项（只在内存里，不持久化，WebUI recent-time-zones.ts 才落
  // localStorage）。
  @State private zoneMenu: boolean = false;
  @State private zoneQuery: string = '';
  @State private recentZones: string[] = [];
  @State private targetKind: string = 'new_once';
  @State private targetSession: string = '';
  /** 宿主的新会话准入间隔（秒）：-1 读取中，-2 读取失败。对应 WebUI 的 NewSessionLimit.tsx 三态。 */
  @State private limitSeconds: number = -1;
  private limitGeneration: number = 0;
  @State private cwd: string = '';
  @State private preset: string = '';
  private originalKind: string = '';
  private originalRule: string = '';
  private originalTime: string = '';
  private originalZone: string = '';
  private originalWeekdays: string = '';
  private originalTarget: string = '';
  private originalSession: string = '';
  private originalDirectory: string = '';
  private originalPreset: string = '';
  private active: boolean = false;
  private pendingLocation?: DesktopScheduleLocation;
  @State private deleteCloseHovered: boolean = false;
  @State private clearConfirmHovered: boolean = false;
  @State private createHovered: boolean = false;
  @State private createMoreHovered: boolean = false;
  /** R21-2：列表筛选 chip（WebUI `TaskManagerPage.module.css` `.filterTab:hover`）自绘 hover 的归属项。 */
  @State private filterHover: string = '';
  /** 最近一次已播报的列表状态（目录错误 / 搜索失败 / 空态），避免同一文案重复播报。 */
  private announcedList: string = '';
  // R23-15：详情开/关焦点管理 + 列表滚动恢复（详情在窄窗会卸载列表，关闭后需回到原行）。
  private readonly listScroller: Scroller = new Scroller();
  private listMeasured: boolean = false;
  private listOffset: number = 0;
  private pendingListScroll: number | undefined = undefined;
  private listScrollRevision: number = 0;
  private scheduledListScroll: number = -1;
  private focusToken: number = 0;
  private focusIds: string[] = [];
  private focusAttempts: number = 0;
  private focusScrollTried: boolean = false;
  private detailRowTargetId: string = '';

  private createMaterial?: SystemUiMaterial = undefined;
  private createMoreMaterial?: SystemUiMaterial = undefined;

  aboutToAppear(): void {
    this.active = true;
    this.createMaterial = actionButtonMaterial($r('app.color.desktop_surface_label_primary'));
    this.createMoreMaterial = actionButtonMaterial($r('app.color.desktop_surface_label_primary'));
    this.pendingLocation = this.requestedLocation;
    if (this.pendingLocation !== undefined) {
      this.filter = this.pendingLocation.filter ?? this.filter;
      this.search = this.pendingLocation.query ?? this.search;
    }
    this.stopCatalog = this.catalog?.watch((snapshot: DesktopScheduleCatalogSnapshot): void => {
      if (!this.active) { return; }
      this.tasks = snapshot.tasks;
      this.refilter();
      this.catalogError = snapshot.error;
      this.catalogLoading = snapshot.loading;
      this.catalogReady = snapshot.ready;
      if (!snapshot.loading && !snapshot.error && this.detailId() && !this.taskById(this.detailId()) &&
          !this.hasDraftChanges()) { this.closeDetail(); }
      if (!snapshot.loading && !snapshot.error && snapshot.ready) { this.restoreRequestedLocation(); }
      this.syncListAnnouncement();
    });
    this.loadDeliveryLimits();
  }

  /**
   * 读宿主的新会话准入间隔（`schedule/deliveryLimits` → `{ newSessionIntervalSeconds }`）。
   *
   * 【为什么要有这一行】WebUI 在 `target === 'new'` 时显示"运行间隔至少 N 分钟"
   * （`TaskDetail.tsx:394` + `NewSessionLimit.tsx`）。原生此前没有任何提示，
   * 用户被宿主限流时只看到保存失败，不知道原因。
   *
   * 【三态与作废】-1 读取中、-2 读取失败（可重试）、>=0 就绪；`limitGeneration` 让
   * 面板销毁后到达的回调不再写状态。
   */
  private loadDeliveryLimits(): void {
    const host = this.host;
    if (host === undefined) { return; }
    const generation = ++this.limitGeneration;
    this.limitSeconds = -1;
    host.call('schedule/deliveryLimits').then((result: RpcResult): void => {
      if (generation !== this.limitGeneration) { return; }
      if (desktopHostProblem(result).length > 0) {
        this.limitSeconds = -2;
        return;
      }
      const seconds = getNumber(result.value, 'newSessionIntervalSeconds');
      this.limitSeconds = seconds === undefined || seconds < 0 ? -2 : seconds;
    }).catch((): void => {
      if (this.active && generation === this.limitGeneration) { this.limitSeconds = -2; }
    });
  }

  /** 间隔文案：整小时 / 整分钟 / 秒三种粒度，与 WebUI `NewSessionLimit` 的 unit 选择一致。 */
  private limitText(): ResourceStr {
    const seconds = this.limitSeconds;
    if (seconds >= 3600 && seconds % 3600 === 0) {
      return $r('app.string.desktop_schedule_limit_hours', Math.round(seconds / 3600));
    }
    if (seconds >= 60 && seconds % 60 === 0) {
      return $r('app.string.desktop_schedule_limit_minutes', Math.round(seconds / 60));
    }
    return $r('app.string.desktop_schedule_limit_seconds', seconds);
  }

  private takePendingLocation(): DesktopScheduleLocation | undefined {
    const location = this.pendingLocation;
    this.pendingLocation = undefined;
    if (location !== undefined) { this.onLocationRestored(); }
    return location;
  }

  private restoreRequestedLocation(): void {
    if (!this.active) { return; }
    const location = this.takePendingLocation();
    if (location === undefined) { return; }
    const row = location.taskId ? this.taskById(location.taskId) : undefined;
    if (row !== undefined) {
      if (location.records === true) { this.taskAction('history', row); }
      else { this.chooseEditor(row); }
    }
  }

  private reportRoute(): void {
    if (!this.active || this.routeTimer !== -1) { return; }
    this.routeTimer = setTimeout((): void => {
      this.routeTimer = -1;
      if (!this.active || this.pendingLocation !== undefined) { return; }
      const id = this.detailId();
      const route: DesktopScheduleLocation = { filter: this.filter,
        taskId: id || undefined, records: id ? this.historyId === id : undefined };
      this.onRouteChange(route);
    }, 0);
  }

  aboutToDisappear(): void {
    this.limitGeneration++;
    clearTimeout(this.routeTimer);
    this.routeTimer = -1;
    this.active = false;
    this.stopFocusRequest();
    this.pendingListScroll = undefined;
    this.searchRevision++;
    this.takePendingLocation();
    this.stopCatalog?.();
    this.stopCatalog = undefined;
    this.closeConfirm();
  }

  private async invoke(endpoint: string, payload: Record<string, Object | null> = {}): Promise<RpcResult | undefined> {
    if (this.host === undefined || this.busy) {
      return undefined;
    }
    this.busy = true;
    this.status = '';
    this.failureCode = '';
    let result: RpcResult;
    try {
      result = await this.host.call(endpoint, payload);
    } catch (_) {
      if (this.active) {
        this.busy = false;
        this.status = $r('app.string.desktop_schedule_error_host_failed');
      }
      return undefined;
    }
    if (!this.active) {
      return undefined;
    }
    this.busy = false;
    this.failureCode = result.error?.code || getString(result.value, 'code') || '';
    this.status = desktopHostProblem(result);
    return this.status === '' ? result : undefined;
  }

  private async refresh(): Promise<boolean> { return await this.catalog?.refresh() ?? false; }

  private taskById(id: string): Object | undefined {
    return this.tasks.find((row: Object): boolean => getString(row, 'id') === id);
  }

  /** R20 P-12 残余：rows 与 LazyForEach 数据源同步更新（同一数组引用不触发 onDataReloaded）。 */
  private applyRows(rows: Object[]): void {
    this.rows = rows;
    this.rowSource.reset(rows);
  }

  private refilter(): void {
    const revision = ++this.searchRevision;
    if (this.orderedSource !== this.tasks || this.orderedFilter !== this.filter) {
      this.orderedSource = this.tasks;
      this.orderedFilter = this.filter;
      this.orderedRows = desktopScheduleRows(this.tasks, this.filter);
      this.searchIndex = undefined;
      this.rowKeys = new Map<Object, string>();
      this.rowNextTimes = new Map<Object, string>();
      for (const row of this.orderedRows) {
        const nextTime = desktopScheduleNextTime(row);
        this.rowNextTimes.set(row, nextTime);
        this.rowKeys.set(row, (getString(row, 'id') ?? '') + ':' + (getString(row, 'updatedAt') ?? '') + ':' +
          (getString(row, 'status') ?? '') + ':' + nextTime);
      }
    }
    const query = this.search;
    const ordered = this.orderedRows;
    this.searchPending = false;
    this.searchFailed = false;
    if (!query.trim() || ordered.length === 0) {
      this.applyRows(ordered);
      this.syncListAnnouncement();
    } else if (this.searchIndex !== undefined) {
      this.applyRows(this.searchIndex(query).map((position: number): Object => ordered[position]));
      this.syncListAnnouncement();
    } else {
      this.applyRows([]);
      this.searchPending = true;
      this.syncListAnnouncement();
      loadDesktopPluginComponentSearch().then((create: DesktopPluginComponentSearchFactory): void => {
        if (!this.active || revision !== this.searchRevision) { return; }
        const index = create(ordered.map(desktopScheduleSearchKeys));
        this.searchIndex = index;
        this.applyRows(index(query).map((position: number): Object => ordered[position]));
        this.searchPending = false;
        this.syncListAnnouncement();
      }).catch((): void => {
        if (!this.active || revision !== this.searchRevision) { return; }
        this.searchPending = false;
        this.searchFailed = true;
        this.syncListAnnouncement();
      });
    }
  }

  /**
   * TaskManagerPage.tsx:328,366：搜索失败 `role="alert"`（立即播报），空列表 `role="status"`（不打断），
   * 目录错误同样立即播报。只在状态文案变化时播报一次（清空后复位）。
   */
  private syncListAnnouncement(): void {
    let message: ResourceStr = '';
    let key = '';
    let urgent = false;
    if (this.catalogError.length > 0) {
      message = this.catalogError;
      key = 'c:' + this.catalogError;
      urgent = true;
    } else if (this.searchFailed) {
      message = $r('app.string.desktop_schedule_search_failed');
      key = 'f';
      urgent = true;
    } else if (this.catalogReady && !this.searchPending && this.rows.length === 0) {
      message = this.emptyTitle();
      key = 'e:' + this.filter + ':' + this.search.trim();
    }
    if (key === this.announcedList) { return; }
    this.announcedList = key;
    if (key === '') { return; }
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    try {
      const event = new accessibility.EventInfo(
        urgent ? 'announceForAccessibility' : 'announceForAccessibilityNotInterrupt',
        context.applicationInfo.name, 'common');
      if (typeof message === 'string') { event.textAnnouncedForAccessibility = message; }
      else { event.textResourceAnnouncedForAccessibility = message; }
      accessibility.sendAccessibilityEvent(event).catch((): void => {});
    } catch (_) {}
  }

  private changeSearch(text: string): void {
    if (text === this.search) { return; }
    this.takePendingLocation();
    this.search = text;
    this.refilter();
  }

  private catalogActions(): MenuElement[] {
    return [{ value: $r('app.string.desktop_schedule_clear'), enabled: !this.catalogLoading,
      action: (): void => { this.confirmDelete(); } }];
  }

  private openDraft(prompt: Resource): void {
    if (this.active && !this.busy && !this.draftBusy) {
      this.takePendingLocation();
      this.onDraft(prompt);
    }
  }

  private creationActions(): MenuElement[] {
    return [
      { value: $r('app.string.desktop_schedule_creation_create_chat'), icon: $r('app.media.dsh_reference_session'),
        action: (): void => { this.openDraft($r('app.string.desktop_schedule_creation_create_prompt')); } },
      { value: $r('app.string.desktop_schedule_creation_manual'), icon: $r('app.media.dsh_dock_edit'),
        action: (): void => { this.chooseEditor(); } }
    ];
  }

  private emptyTitle(): Resource {
    if (this.search.trim()) { return $r('app.string.desktop_schedule_creation_search_empty'); }
    if (this.filter === 'active') { return $r('app.string.desktop_schedule_creation_empty_active'); }
    if (this.filter === 'paused') { return $r('app.string.desktop_schedule_creation_empty_paused'); }
    if (this.filter === 'ended') { return $r('app.string.desktop_schedule_creation_empty_ended'); }
    return $r('app.string.desktop_schedule_creation_empty_all');
  }

  private endedCount(): number {
    return this.tasks.filter((row: Object): boolean => getString(row, 'status') === 'ended').length;
  }

  private statusLabel(value: string): Resource {
    if (value === 'active') { return $r('app.string.desktop_schedule_active'); }
    if (value === 'paused') { return $r('app.string.desktop_schedule_paused'); }
    if (value === 'ended') { return $r('app.string.desktop_schedule_ended'); }
    return $r('app.string.desktop_schedule_all');
  }

  private hasDetail(): boolean { return this.editing || !!this.historyId; }

  private detailId(): string { return this.historyId || this.editId; }

  /** 当前详情对应的目录行；新建草稿还没有目录行，返回 undefined。 */
  private detailRow(): Object | undefined {
    const id = this.detailId();
    return id.length > 0 ? this.taskById(id) : undefined;
  }

  /** WebUI 的两栏：≥760 宽度下详情 flex 0 0 47%、列表吃剩下的 53%，窄窗只留详情（CSS:505、:1403-1416；保留既有 760 阈值）。 */
  private twoPane(): boolean { return this.hasDetail() && this.paneWidth >= 760; }

  /** R23-15：窄窗打开详情时卸载列表只留详情；宽窗或无详情时显示列表。 */
  private showList(): boolean { return !this.hasDetail() || this.twoPane(); }

  private executionActive(row?: Object): boolean {
    return getBoolean(row, 'executionActive') === true;
  }

  /**
   * WebUI TaskDetail.tsx:247-260 的运行门控：执行中、最小运行间隔未满、有未保存修改、
   * 目录未就绪时「立即执行」不可用；本轮只做禁用，未满间隔的说明文案需要新资源键。
   */
  private runHeld(row?: Object): boolean {
    if (row === undefined || this.busy || !this.catalogReady || this.hasDraftChanges() || this.executionActive(row)) {
      return true;
    }
    const end = Date.parse(getString(row, 'deliveryFloorEndsAt') ?? '');
    return Number.isFinite(end) && end > Date.now();
  }

  private detailToggleEnabled(row?: Object): boolean {
    return row !== undefined && !this.busy && !this.hasDraftChanges() && !this.executionActive(row) &&
      getString(row, 'status') !== 'ended' && this.catalogReady;
  }

  private nextTime(row: Object): string {
    const cached = this.rowNextTimes.get(row);
    if (cached !== undefined) { return cached; }
    const value = desktopScheduleNextTime(row);
    this.rowNextTimes.set(row, value);
    return value;
  }

  private storedTitle(): string {
    return getString(this.detailRow(), 'title') ?? this.title;
  }

  /**
   * 详情头部：active 行给下次运行的绝对时间，其余状态改显状态词
   * （TaskDetail.tsx:365-369）；「下次运行」前缀与相对时间是资源键，本轮未落。
   */
  private headLine(): ResourceStr {
    const row = this.detailRow();
    if (row === undefined) { return ''; }
    const status = getString(row, 'status') ?? '';
    return status === 'active' ? formatTime(this.nextTime(row)) : this.statusLabel(status);
  }

  private closeDetail(): void {
    const hadDetail = this.hasDetail();
    const targetId = this.detailRowTargetId;
    this.editing = false;
    this.historyId = '';
    this.editId = '';
    this.conflict = false;
    this.status = '';
    this.detailRowTargetId = '';
    if (hadDetail) {
      this.pendingListScroll = Math.max(0, this.listOffset);
      this.listScrollRevision++;
      this.scheduleListScrollRestore();
      const ids: string[] = [];
      // R32 F4：有原行时只等原行（虚拟行由 continueFocus→scrollToIndex 拉回；行被删/筛选掉或超限才由
      // focusListFallback 兜底）；无原行（新建草稿/删除）才直接回退列表容器，避免容器兜底同帧成功短路原行归还。
      if (targetId.length > 0) { ids.push(SCHEDULE_ROW_PREFIX + targetId); }
      else { ids.push(SCHEDULE_LIST_ID); }
      this.focusAfterRender(ids);
    }
  }

  private chooseEditor(row?: Object): void {
    const hadDetail = this.hasDetail();
    const previousId = this.detailId();
    const rowId = getString(row, 'id') ?? '';
    if (!hadDetail) {
      this.recordListOffset();
      this.pendingListScroll = undefined;
      this.listScrollRevision++;
    }
    this.takePendingLocation();
    this.historyId = '';
    this.status = '';
    this.conflict = false;
    this.editId = rowId;
    this.detailRowTargetId = rowId;
    this.revision = getString(row, 'updatedAt') ?? '';
    this.title = getString(row, 'title') ?? '';
    this.prompt = getString(row, 'prompt') ?? '';
    this.kind = getString(row, 'kind') ?? 'after';
    this.rule = '';
    this.time = getString(row, 'time') ?? '';
    this.zone = getString(row, 'timeZone') ?? 'Asia/Shanghai';
    this.weekday = [];
    this.zoneMenu = false;
    this.zoneQuery = '';
    const days = getArray(row, 'weekdays') ?? [];
    for (let day = 1; day <= 7; day++) {
      if (days.includes(day)) {
        this.weekday.push(day);
      }
    }
    // 「仅一次」档同时吃 at 与 after：两者在 WebUI 都是 frequency once（editor-timing.ts:142-144），
    // 库里只存 UTC 瞬时，所以日期/时间从 scheduledAt 还原、时区按 UTC 显示（:130-137 只有在
    // 本地时间无法精确回代时才退到 UTC，这里没有 Intl 可算，直接取 UTC 保证可往返）。
    if (this.kind === 'at' || this.kind === 'after') {
      const instant = row === undefined ? '' : (getString(row, 'scheduledAt') ?? '');
      this.kind = 'at';
      if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(instant)) {
        this.rule = instant.slice(0, 10);
        this.time = instant.slice(11, 19);
        this.zone = 'UTC';
      } else {
        // 新建草稿：WebUI 的默认一次性时刻是「一小时后」（editor-timing.ts:50-61 defaultTiming）。
        // at 档只存 UTC 瞬时、界面也按 UTC 显示，所以默认值直接按 UTC 取，保证日期+时间能精确往返。
        this.rule = this.oneShotDate();
        this.time = this.oneShotClock();
        this.zone = 'UTC';
      }
    } else if (this.kind === 'every') {
      this.rule = String((getNumber(row, 'everySeconds') ?? 3600) / 60);
    } else if (this.kind === 'cron') {
      this.rule = getString(row, 'expression') ?? '';
    } else if (this.kind === 'rrule') {
      this.rule = getString(row, 'rrule') ?? '';
    } else {
      this.rule = this.time;
    }
    // 旧记录可能只存 HH:MM，补成 HH:MM:SS 三段时间控件才有稳定显示源；original* 在下面才记录，
    // 所以补齐不会被判成「有未保存的修改」，而且 timing() 对 :MM 与 :MM:SS 产出的 payload 相同。
    this.time = this.normalizeClock(this.time);
    if (this.kind === 'daily' || this.kind === 'weekly') { this.rule = this.normalizeClock(this.rule); }
    const target = getRecord(row, 'target');
    const create = getRecord(target, 'create');
    this.targetKind = getString(target, 'kind') ?? 'new_once';
    this.targetSession = this.targetKind === 'session' ? getString(target, 'sessionId') ?? '' : this.sessionId;
    this.cwd = getString(create, 'cwd') ?? (row === undefined ? this.workspacePath : '');
    this.preset = getString(create, 'agentPreset') ?? '';
    this.originalTitle = this.title;
    this.originalPrompt = this.prompt;
    this.originalKind = this.kind;
    this.originalRule = this.rule;
    this.originalTime = this.time;
    this.originalZone = this.zone;
    this.originalWeekdays = this.weekday.join(',');
    this.originalTarget = this.targetKind;
    this.originalSession = this.targetSession;
    this.originalDirectory = this.cwd;
    this.originalPreset = this.preset;
    this.editing = true;
    if (!hadDetail || previousId !== this.detailId()) {
      this.focusAfterRender([SCHEDULE_DETAIL_CLOSE_ID]);
    }
  }

  /** R23-15：详情根节点的 Escape 关闭（与对话框共用无修饰 Escape 判据）。 */
  private detailEscape(event: KeyEvent): boolean {
    if (!this.hasDetail() || this.busy) { return false; }
    return desktopDialogEscapeClose(event, (): void => { this.closeDetail(); });
  }

  private recordListOffset(): void {
    try {
      const offset = this.listScroller.currentOffset().yOffset;
      if (Number.isFinite(offset)) { this.listOffset = Math.max(0, offset); }
    } catch (_) {}
  }

  private scheduleListScrollRestore(): void {
    if (this.pendingListScroll === undefined || !this.listMeasured || !this.active) { return; }
    const revision = this.listScrollRevision;
    if (this.scheduledListScroll === revision) { return; }
    this.scheduledListScroll = revision;
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (this.scheduledListScroll === revision) { this.scheduledListScroll = -1; }
      const offset = this.pendingListScroll;
      if (offset === undefined || revision !== this.listScrollRevision || !this.active || !this.listMeasured) { return; }
      try {
        this.listScroller.scrollTo({ xOffset: 0, yOffset: offset, animation: false });
        this.pendingListScroll = undefined;
      } catch (_) {}
    }));
  }

  private stopFocusRequest(): void {
    this.focusToken++;
    this.focusIds = [];
    this.focusAttempts = 0;
    this.focusScrollTried = false;
  }

  /** R23-15：逐帧等待列表滚动恢复与目标挂载后聚焦；虚拟化行未挂载时 scrollToIndex 再重试（复用 Timeline R22 模式）。 */
  private focusAfterRender(ids: string[]): void {
    this.stopFocusRequest();
    if (!this.active || ids.length === 0) { return; }
    this.focusIds = ids.slice();
    this.scheduleFocusFrame(this.focusToken);
  }

  private scheduleFocusFrame(token: number): void {
    if (!this.active || token !== this.focusToken) { return; }
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (!this.active || token !== this.focusToken) { return; }
      this.focusAttempts++;
      this.scheduleListScrollRestore();
      if (this.pendingListScroll !== undefined) {
        this.continueFocus(token, false);
        return;
      }
      const controller = this.getUIContext().getFocusController();
      for (const id of this.focusIds) {
        try {
          controller.requestFocus(id);
          this.stopFocusRequest();
          return;
        } catch (_) {}
      }
      this.continueFocus(token, true);
    }));
  }

  private continueFocus(token: number, missed: boolean): void {
    if (!this.active || token !== this.focusToken) { return; }
    if (!missed) {
      if (this.focusAttempts < SCHEDULE_FOCUS_MAX_FRAMES) { this.scheduleFocusFrame(token); }
      else { this.stopFocusRequest(); }
      return;
    }
    let rowId = '';
    for (const id of this.focusIds) {
      if (id.startsWith(SCHEDULE_ROW_PREFIX)) { rowId = id; break; }
    }
    if (rowId.length > 0) {
      const id = rowId.slice(SCHEDULE_ROW_PREFIX.length);
      const index = this.rows.findIndex((row: Object): boolean => getString(row, 'id') === id);
      if (index < 0) {
        this.focusListFallback(token);
        return;
      }
      if (!this.focusScrollTried && this.focusAttempts >= SCHEDULE_FOCUS_WAIT_FRAMES && this.listMeasured) {
        this.focusScrollTried = true;
        try { this.listScroller.scrollToIndex(index, false, ScrollAlign.CENTER); } catch (_) {}
      }
    }
    if (this.focusAttempts < SCHEDULE_FOCUS_MAX_FRAMES) {
      this.scheduleFocusFrame(token);
      return;
    }
    // R32 F4：原行存在但 30 帧内仍不可达（列表持续重排/未挂载）才回退列表容器；无原行时逐帧循环已重试列表容器。
    if (rowId.length > 0) { this.focusListFallback(token); }
    else { this.stopFocusRequest(); }
  }

  private focusListFallback(token: number): void {
    if (!this.active || token !== this.focusToken) { return; }
    try {
      this.getUIContext().getFocusController().requestFocus(SCHEDULE_LIST_ID);
      this.stopFocusRequest();
      return;
    } catch (_) {}
    if (this.focusAttempts < SCHEDULE_FOCUS_MAX_FRAMES) { this.scheduleFocusFrame(token); }
    else { this.stopFocusRequest(); }
  }

  private timing(): Record<string, Object> | undefined {
    const kind = this.kind;
    const rule = this.rule.trim();
    const zone = this.zone.trim();
    const value: Record<string, Object> = { 'kind': kind };
    if (kind === 'after' || kind === 'every') {
      const seconds = Math.round(Number(rule) * 60);
      if (!Number.isSafeInteger(seconds) || seconds < (kind === 'every' ? 60 : 1)) {
        return undefined;
      }
      value[kind === 'after' ? 'after_seconds' : 'every_seconds'] = seconds;
    } else if (kind === 'at' || kind === 'daily' || kind === 'weekly') {
      const raw = kind === 'at' ? this.time.trim() : rule;
      const time = raw.length === 5 ? raw + ':00' : raw;
      if (!/^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?$/.test(time) || zone.length === 0) {
        return undefined;
      }
      const local: Record<string, Object> = { 'time': time, 'time_zone': zone };
      if (kind === 'at') {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(rule)) {
          return undefined;
        }
        local['date'] = rule;
      }
      if (kind === 'weekly') {
        if (this.weekday.length === 0) {
          return undefined;
        }
        local['weekdays'] = this.weekday;
      }
      value[kind] = local;
    } else if (kind === 'cron') {
      if (rule.split(/\s+/).length !== 5 || zone.length === 0) {
        return undefined;
      }
      const timing: Record<string, Object> = { 'expression': rule, 'time_zone': zone };
      value['cron'] = timing;
    } else {
      if (rule.length === 0) {
        return undefined;
      }
      value['rrule'] = rule;
    }
    return value;
  }

  /**
   * 当前档位 id：档位是派生值（见 schedulePresetId），不另存 @State，
   * 这样读库、切档、撤销草稿后回显都跟 kind/rule/weekday 一致。
   */
  private rulePreset(): string {
    return schedulePresetId(this.kind, this.rule, this.weekday);
  }

  private presetTitle(): Resource {
    const choice = PRESETS.find((row: SchedulePreset): boolean => row.id === this.rulePreset());
    return choice === undefined ? $r('app.string.desktop_schedule_rule_fallback') : choice.title;
  }

  /** 新建草稿的默认一次性时刻：UTC 的一小时后（WebUI defaultTiming，editor-timing.ts:50-61）。 */
  private oneShotDate(): string {
    const at = new Date(Date.now() + 3600000);
    return '' + at.getUTCFullYear() + '-' + padClock(at.getUTCMonth() + 1) + '-' + padClock(at.getUTCDate());
  }

  private oneShotClock(): string {
    const at = new Date(Date.now() + 3600000);
    return padClock(at.getUTCHours()) + ':' + padClock(at.getUTCMinutes()) + ':00';
  }

  /**
   * 切档。只把 kind/rule/time/weekday 写成能拼出等价 payload 的输入，
   * payload 的形状仍由 timing() 决定（after/every/at/daily/weekly/cron/rrule 七种一个不动）。
   * 依据 TaskEditorFields.tsx:193-198 的 onChange：换档只改 frequency（=kind）与 weekdays。
   */
  private choosePreset(id: string): void {
    const clock = this.clockText();
    if (id === 'once') {
      this.kind = 'at';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(this.rule.trim())) {
        this.rule = this.oneShotDate();
      }
      this.time = clock;
    } else if (id === 'minutely') {
      // 「每 N 分钟」：rule 直接是分钟数（timing() 的 every_seconds = rule * 60）。
      this.kind = 'every';
      this.rule = String(clampNumber(this.numericRule(15), MIN_INTERVAL, MAX_INTERVAL_MINUTES));
      this.time = clock;
    } else if (id === 'hourly') {
      // 「每 N 小时」：rule = N * 60 分钟，所以 payload 与 WebUI 的 INTERVAL=N 小时等价。
      this.kind = 'every';
      this.rule = String(clampNumber(this.numericRule(1), MIN_INTERVAL, MAX_INTERVAL_HOURS) * 60);
      this.time = clock;
    } else if (id === 'daily') {
      this.kind = 'daily';
      this.rule = clock;
      this.time = clock;
    } else if (id === 'weekdays') {
      this.kind = 'weekly';
      this.weekday = [1, 2, 3, 4, 5];
      this.rule = clock;
      this.time = clock;
    } else if (id === 'weekly') {
      this.kind = 'weekly';
      // weekly 的 payload 必须有至少一天（timing() 见空 weekdays 直接判无效），
      // WebUI 取 start 当天的星期（editor-timing.ts:138-140），这里取今天。
      if (this.weekday.length === 0) {
        this.weekday = [this.todayWeekday()];
      }
      this.rule = clock;
      this.time = clock;
    } else if (id === 'monthly') {
      // 「每月」：kind=cron，表达式由「日 + 时:分」拼成 M H D * *（见 cronExpression）。
      this.kind = 'cron';
      const parts = this.clockParts();
      this.rule = this.cronExpression(parts[0], parts[1], this.cronDay());
      this.time = clock;
    } else {
      // 「自定义」：保留 rrule 文本域，非 rrule 的旧文本直接清空，避免把 HH:MM:SS 当规则提交。
      this.kind = 'rrule';
      if (this.rule.indexOf('RRULE') < 0 && this.rule.indexOf('DTSTART') < 0) {
        this.rule = '';
      }
    }
  }

  /** 现成的数字规则值（every 的分钟数），不是合法数字就给兜底。 */
  private numericRule(fallback: number): number {
    const value = Number(this.rule.trim());
    if (!Number.isFinite(value) || value < 1) {
      return fallback;
    }
    return Math.round(value);
  }

  private todayWeekday(): number {
    const day = new Date().getDay();
    return day === 0 ? 7 : day;
  }

  /** M H D * * —— 每月只由「日 + 时:分」拼成，报告的 timing() 仍是 kind=cron 的 5 段表达式。 */
  private cronExpression(hour: number, minute: number, day: number): string {
    return String(minute) + ' ' + String(hour) + ' ' + String(day) + ' * *';
  }

  /** 每月日：从当前 cron 表达式取，取不到就 1（1–31 的步进器用它当显示值）。 */
  private cronDay(): number {
    if (this.kind === 'cron') {
      const fields = this.rule.trim().split(/\s+/);
      if (fields.length === 5) {
        const day = Number(fields[2]);
        if (Number.isSafeInteger(day) && day >= 1 && day <= MAX_MONTH_DAY) {
          return day;
        }
      }
    }
    return 1;
  }

  /** 当前钟点的文本源：daily/weekly 的钟点存在 rule 里，cron 存在表达式里，at 存在 time 里。 */
  private clockSource(): string {
    if (this.kind === 'cron') {
      const fields = this.rule.trim().split(/\s+/);
      if (fields.length === 5) {
        const minute = Number(fields[0]);
        const hour = Number(fields[1]);
        if (Number.isSafeInteger(minute) && Number.isSafeInteger(hour) &&
          hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
          const stored = clockFields(this.time);
          return padClock(hour) + ':' + padClock(minute) + ':' + padClock(stored[0] < 0 ? 0 : stored[2]);
        }
      }
      return this.time;
    }
    if (this.kind === 'daily' || this.kind === 'weekly') {
      return this.rule.trim().length > 0 ? this.rule : this.time;
    }
    return this.time;
  }

  /** [时, 分, 秒]：源文本解析不出就退到 time，再不行用 0 点。 */
  private clockParts(): number[] {
    const fields = clockFields(this.clockSource());
    if (fields[0] >= 0) {
      return fields;
    }
    const fallback = clockFields(this.time);
    return fallback[0] >= 0 ? fallback : [0, 0, 0];
  }

  private clockText(): string {
    const parts = this.clockParts();
    return padClock(parts[0]) + ':' + padClock(parts[1]) + ':' + padClock(parts[2]);
  }

  private clockSegment(index: number): number {
    const parts = this.clockParts();
    return index === 0 ? parts[0] : (index === 1 ? parts[1] : parts[2]);
  }

  private clockSegmentText(index: number): string {
    return padClock(this.clockSegment(index));
  }

  /**
   * 写回钟点：time 恒写（at 用它），daily/weekly 的 rule 同步（timing() 对这两个 kind 从 rule
   * 取时间，:562），cron 则重拼表达式（5 段里没有秒，秒只留在 time 里）。
   */
  private writeClock(index: number, value: number): void {
    const parts = this.clockParts();
    const hour = index === 0 ? clampNumber(value, 0, 23) : parts[0];
    const minute = index === 1 ? clampNumber(value, 0, 59) : parts[1];
    const second = index === 2 ? clampNumber(value, 0, 59) : parts[2];
    const text = padClock(hour) + ':' + padClock(minute) + ':' + padClock(second);
    this.time = text;
    if (this.kind === 'daily' || this.kind === 'weekly') {
      this.rule = text;
    } else if (this.kind === 'cron') {
      this.rule = this.cronExpression(hour, minute, this.cronDay());
    }
  }

  /** HH:MM → HH:MM:SS；解析不出原样返回，避免把异常数据「修」坏。 */
  private normalizeClock(text: string): string {
    const fields = clockFields(text);
    return fields[0] < 0 ? text : padClock(fields[0]) + ':' + padClock(fields[1]) + ':' + padClock(fields[2]);
  }

  /** 间隔步进器的显示值：分钟档是分钟数，小时档是「rule / 60」。 */
  private intervalValue(): number {
    const hourly = this.rulePreset() === 'hourly';
    const minutes = this.numericRule(hourly ? 60 : 15);
    return hourly ? Math.max(1, Math.round(minutes / 60)) : minutes;
  }

  private intervalMaximum(): number {
    return this.rulePreset() === 'hourly' ? MAX_INTERVAL_HOURS : MAX_INTERVAL_MINUTES;
  }

  private writeInterval(value: number): void {
    const hourly = this.rulePreset() === 'hourly';
    const clamped = clampNumber(Math.round(value), MIN_INTERVAL, this.intervalMaximum());
    this.rule = String(hourly ? clamped * 60 : clamped);
  }

  /** 步进器 → 键盘输入：只认数字，空串不写（让用户可以清空再输入）。 */
  private typeInterval(text: string): void {
    const digits = text.replace(/[^0-9]/g, '');
    if (digits.length === 0) {
      return;
    }
    const value = Number(digits);
    if (!Number.isSafeInteger(value)) {
      return;
    }
    this.writeInterval(value);
  }

  private writeMonthDay(value: number): void {
    const parts = this.clockParts();
    this.rule = this.cronExpression(parts[0], parts[1], clampNumber(Math.round(value), 1, MAX_MONTH_DAY));
  }

  private typeMonthDay(text: string): void {
    const digits = text.replace(/[^0-9]/g, '');
    if (digits.length === 0) {
      return;
    }
    const value = Number(digits);
    if (!Number.isSafeInteger(value)) {
      return;
    }
    this.writeMonthDay(value);
  }

  private toggleWeekday(day: number): void {
    this.weekday = this.weekday.includes(day) ?
      this.weekday.filter((value: number): boolean => value !== day) :
      [...this.weekday, day].sort((left: number, right: number): number => left - right);
  }

  /** 步进箭头的可用性：字段在范围内才可点（与 WebUI RuleStepper 的 min/max 门控一致，:104、:110）。 */
  private stepFieldAllowed(field: string, up: boolean): boolean {
    if (field === 'RuleInterval') {
      const value = this.intervalValue();
      return up ? value < this.intervalMaximum() : value > MIN_INTERVAL;
    }
    if (field === 'RuleMonthDay') {
      const day = this.cronDay();
      return up ? day < MAX_MONTH_DAY : day > 1;
    }
    const index = clockIndexOf(field);
    const value = this.clockSegment(index);
    return up ? value < clockLimit(index) : value > 0;
  }

  private stepField(field: string, delta: number): void {
    if (field === 'RuleInterval') {
      this.writeInterval(this.intervalValue() + delta);
      return;
    }
    if (field === 'RuleMonthDay') {
      this.writeMonthDay(this.cronDay() + delta);
      return;
    }
    const index = clockIndexOf(field);
    this.writeClock(index, this.clockSegment(index) + delta);
  }

  /**
   * 箭头的无障碍名：WebUI 用 timing.intervalIncrease / intervalDecrease 两个键
   * （TaskEditorFields.tsx:202、:211），本仓这两个键不存在且本轮不许动资源，
   * 所以取字段标题再补 ±1（与 DesktopThemeSettings.ets:455-464 的做法同源：先用
   * resourceManager 解出文案再拼）。
   */
  private stepName(title: Resource, up: boolean): string {
    const manager = this.getUIContext().getHostContext()?.resourceManager;
    const name = manager?.getStringSync(title.id) ?? '';
    return name + (up ? ' +1' : ' -1');
  }

  private zoneMatches(item: ScheduleZone, query: string): boolean {
    const term = query.trim().toLowerCase();
    if (term.length === 0) {
      return true;
    }
    const id = item.id.toLowerCase();
    if (id.indexOf(term) >= 0 || id.split('_').join(' ').indexOf(term) >= 0) {
      return true;
    }
    return item.aliases.some((alias: string): boolean => alias.toLowerCase().indexOf(term) >= 0);
  }

  /**
   * 菜单行 = 最近 3 项 + 命中的内置时区；当前值不在内置表里时也追加一行，
   * 免得选中的自定义时区在列表里消失（WebUI zoneChoices 同样把库存外的 stored zone 补在末尾，
   * schedule-format.ts:206-221）。
   */
  private zoneChoices(): string[] {
    const query = this.zoneQuery.trim();
    const choices: string[] = [];
    if (query.length === 0) {
      this.recentZones.forEach((zone: string): void => {
        if (choices.indexOf(zone) < 0) {
          choices.push(zone);
        }
      });
    }
    ZONES.forEach((item: ScheduleZone): void => {
      if (this.zoneMatches(item, query) && choices.indexOf(item.id) < 0) {
        choices.push(item.id);
      }
    });
    const current = this.zone.trim();
    if (current.length > 0 && choices.indexOf(current) < 0 &&
      (query.length === 0 || current.toLowerCase().indexOf(query.toLowerCase()) >= 0)) {
      choices.push(current);
    }
    return choices;
  }

  private chooseZone(zone: string): void {
    this.zone = zone;
    // WebUI 用 rememberTimeZone 把选中项提到队首并截断（recent-time-zones.ts:36-46）。
    this.recentZones = [zone, ...this.recentZones.filter((item: string): boolean => item !== zone)]
      .slice(0, RECENT_ZONE_LIMIT);
    this.zoneQuery = '';
    this.zoneMenu = false;
  }

  /** 目标类型菜单的可选项：没有候选会话时去掉「会话」项（WebUI TaskEditorFields.tsx:178 只在
   *  currentSessionId 非空时才加 session 项）；正在编辑这条会话目标时仍然保留，便于回显。 */
  private targetItems(): ScheduleRuleChoice[] {
    return TARGETS.filter((row: ScheduleRuleChoice): boolean =>
      row.id !== 'session' || this.targetSessions.length > 0 || this.targetKind === 'session');
  }

  private targetTitle(): Resource {
    const choice = TARGETS.find((row: ScheduleRuleChoice): boolean => row.id === this.targetKind);
    return choice?.title ?? $r('app.string.desktop_schedule_target_fallback');
  }

  private chooseTarget(id: string): void {
    this.targetKind = id;
    // WebUI 切到 session 时把 sessionId 落成当前会话（TaskEditorFields.tsx:185）；
    // 这里同样用本页传入的 sessionId 兜底，避免选完「会话」却还是空 id、保存被必填校验拦下。
    if (id === 'session' && this.targetSession.trim().length === 0) { this.targetSession = this.sessionId; }
  }

  /** 会话触发器：当前会话的标题；找不到（会话已删/清单为空）就回落到「选择会话」。 */
  private targetSessionLabel(): ResourceStr {
    const choice = this.targetSessions.find((row: DesktopScheduleTargetSessionChoice): boolean =>
      row.id === this.targetSession);
    return choice === undefined ? $r('app.string.desktop_schedule_session_pick') : choice.title;
  }

  /** 会话菜单里的 id 尾部（可省略的二行信息）；id 很短时整段省略。 */
  private targetSessionTail(id: string): string {
    return id.length > 8 ? id.slice(id.length - 8) : id;
  }

  private chooseTargetSession(id: string): void { this.targetSession = id; }

  /** 工作区触发器（WebUI :188）：清单里能找到就显示名称，否则有 cwd 时显示 cwd，再否则「选择工作区」。 */
  private targetWorkspaceLabel(): ResourceStr {
    const current = this.cwd.trim();
    const choice = this.targetWorkspaces.find((row: DesktopScheduleTargetWorkspaceChoice): boolean =>
      row.path === current);
    if (choice !== undefined) { return choice.title; }
    return current.length > 0 ? current : $r('app.string.desktop_schedule_workspace_pick');
  }

  private chooseTargetWorkspace(path: string): void { this.cwd = path; }

  /** 预设触发器：下拉里能找到就显示名字，否则「选择 Agent 预设」。 */
  private targetPresetLabel(): ResourceStr {
    const choice = this.targetPresets.find((row: DesktopScheduleTargetPresetChoice): boolean =>
      row.id === this.preset);
    return choice === undefined ? $r('app.string.desktop_schedule_preset_pick') : choice.label;
  }

  private chooseTargetPreset(id: string): void { this.preset = id; }

  private target(): Record<string, Object> {
    const result: Record<string, Object> = { 'kind': this.targetKind };
    if (this.targetKind === 'session') {
      result['sessionId'] = this.targetSession.trim();
    } else {
      const create: Record<string, Object> = {};
      if (this.cwd.trim().length > 0) {
        create['cwd'] = this.cwd.trim();
      }
      if (this.preset.trim().length > 0) {
        create['agentPreset'] = this.preset.trim();
      }
      result['create'] = create;
    }
    return result;
  }

  private async save(): Promise<void> {
    const title = this.title.trim();
    const prompt = this.prompt.trim();
    if (title.length === 0 || prompt.length === 0 ||
      (this.targetKind === 'session' && this.targetSession.trim().length === 0)) {
      this.status = $r('app.string.desktop_schedule_error_required_fields');
      return;
    }
    const patch: Record<string, Object> = {};
    if (!this.editId || this.originalTitle !== this.title) { patch['title'] = title; }
    if (!this.editId || this.originalPrompt !== this.prompt) { patch['prompt'] = prompt; }
    if (!this.editId || this.timingChanged()) {
      const timing = this.timing();
      if (timing === undefined) {
        this.status = $r('app.string.desktop_schedule_error_bad_timing');
        return;
      }
      patch['timing'] = timing;
    }
    if (!this.editId || this.targetChanged()) {
      patch['target'] = this.target();
    }
    if (Object.keys(patch).length === 0) { return; }
    const request: Record<string, Object | null> = {
      'id': this.editId, 'action': 'update', 'patch': patch, 'expectedUpdatedAt': this.revision || null
    };
    const result = this.editId.length === 0 ? await this.invoke('schedule/create', patch) :
      await this.invoke('schedule/edit', request);
    if (result !== undefined) {
      const created = this.editId.length === 0;
      const savedId = this.editId || getString(result.value, 'id') || getString(getRecord(result.value, 'task'), 'id') || '';
      this.closeDetail();
      // 新建成功后回到「全部」并清空搜索，否则在「已结束」筛选或带搜索串时新任务不可见
      // （TaskManagerPage.tsx:346 的 onCreated）。
      if (created) {
        this.search = '';
        this.filter = 'all';
        this.refilter();
      }
      if (await this.refresh() && this.active && savedId) {
        const row = this.taskById(savedId);
        if (row !== undefined) { this.chooseEditor(row); }
      }
    } else if (this.active && this.failureCode === 'schedule_conflict') {
      this.conflict = true;
    }
  }

  private timingChanged(): boolean {
    return this.originalKind !== this.kind || this.originalRule !== this.rule ||
      this.originalTime !== this.time || this.originalZone !== this.zone || this.originalWeekdays !== this.weekday.join(',');
  }

  private hasDraftChanges(): boolean {
    return this.editing && (this.title !== this.originalTitle || this.prompt !== this.originalPrompt ||
      this.timingChanged() || this.targetChanged());
  }

  private targetChanged(): boolean {
    return this.targetKind !== this.originalTarget || this.targetSession !== this.originalSession ||
      this.cwd !== this.originalDirectory || this.preset !== this.originalPreset;
  }

  private async rebaseDraft(): Promise<void> {
    const id = this.editId;
    if (!id || !this.catalog || this.busy) { return; }
    this.busy = true;
    try {
      if (!(await this.refresh()) || !this.active || id !== this.editId) { return; }
      const row = this.taskById(id);
      if (row === undefined) {
        this.status = $r('app.string.desktop_schedule_error_task_gone');
        return;
      }
      const title = this.title !== this.originalTitle ? this.title : undefined;
      const prompt = this.prompt !== this.originalPrompt ? this.prompt : undefined;
      const timingChanged = this.timingChanged();
      const targetChanged = this.targetChanged();
      const kind = this.kind;
      const rule = this.rule;
      const time = this.time;
      const zone = this.zone;
      const weekdays = this.weekday;
      const target = this.targetKind;
      const session = this.targetSession;
      const cwd = this.cwd;
      const preset = this.preset;
      this.chooseEditor(row);
      if (title !== undefined) { this.title = title; }
      if (prompt !== undefined) { this.prompt = prompt; }
      if (timingChanged) {
        this.kind = kind;
        this.rule = rule;
        this.time = time;
        this.zone = zone;
        this.weekday = weekdays;
      }
      if (targetChanged) {
        this.targetKind = target;
        this.targetSession = session;
        this.cwd = cwd;
        this.preset = preset;
      }
      this.status = '';
    } finally {
      if (this.active) { this.busy = false; }
    }
  }

  private async taskAction(action: string, row: Object): Promise<void> {
    const id = getString(row, 'id') ?? '';
    if (id.length === 0) {
      return;
    }
    if (action === 'history') {
      if (this.editId !== id) { this.chooseEditor(row); }
      this.historyId = id;
      this.deliveries = [];
      this.nextBefore = '';
      await this.history(false);
      return;
    }
    const payload: Record<string, Object | null> = { 'id': id };
    if (action !== 'run') {
      payload['expectedUpdatedAt'] = getString(row, 'updatedAt') ?? null;
      payload['action'] = action === 'delete' ? 'delete' : 'update';
      if (action !== 'delete') {
        const patch: Record<string, Object> = { 'active': action === 'resume' };
        payload['patch'] = patch;
      }
    }
    const result = await this.invoke(action === 'run' ? 'schedule/run' : 'schedule/edit', payload);
    if (result !== undefined) {
      if (action === 'delete' && this.detailId() === id) {
        // 行将被删除：关闭详情后回退到列表容器而不是已消失的原行。
        this.detailRowTargetId = '';
        this.closeDetail();
      }
      await this.refresh();
    }
  }

  private async history(append: boolean): Promise<void> {
    const id = this.historyId;
    const query: Record<string, Object> = { 'id': id, 'limit': 20 };
    if (append) {
      query['before'] = this.nextBefore;
    }
    const result = await this.invoke('schedule/history', query);
    if (append && this.failureCode === 'delivery_cursor_not_found' && this.active && this.historyId === id) {
      this.nextBefore = '';
      await this.history(false);
      return;
    }
    if (result !== undefined && this.historyId === id) {
      const records = getArray(result.value, 'records') ?? [];
      this.deliveries = append ? [...this.deliveries, ...records] : records;
      this.nextBefore = getString(result.value, 'nextBefore') ?? '';
    }
  }

  private closeConfirm(): void {
    const id = this.confirmId;
    this.confirmVersion++;
    this.confirmId = -1;
    if (id >= 0) { this.getUIContext().getPromptAction().closeCustomDialog(id); }
  }

  /**
   * WebUI TaskDetail.tsx:463-469（删除确认 `onClose=dismissConfirm`）与
   * TaskManagerPage.tsx:253,392-415（清理确认 `closeClearConfirm` 在 `clearing` 时不关闭）。
   * 原生 `busy` 覆盖清理请求在途；关闭钮/取消仍走 closeConfirm，状态由 confirmId 归零防重复关闭。
   */
  private deleteDialogEscape(event: KeyEvent, row?: Object): boolean {
    return desktopDialogEscapeClose(event, (): void => {
      if (row === undefined && this.busy) { return; }
      this.closeConfirm();
    });
  }

  private async deleteConfirmed(row?: Object): Promise<void> {
    if (row !== undefined) { await this.taskAction('delete', row); return; }
    const result = await this.invoke('schedule/deleteInactive');
    const count = getNumber(result?.value, 'deleted');
    if (result !== undefined && count !== undefined && Number.isSafeInteger(count) && count >= 0) {
      await this.refresh();
      if (this.active) { this.status = this.formatCleared(count); }
    } else if (result !== undefined) {
      this.status = $r('app.string.desktop_schedule_error_clear_unconfirmed');
    }
  }

  private formatCleared(count: number): string {
    const manager = this.getUIContext().getHostContext()?.resourceManager;
    return manager?.getStringSync($r('app.string.desktop_schedule_cleared').id, count) ?? String(count);
  }

  @Builder
  private DeleteDialog(row?: Object) {
    // WebUI Modal.module.css:30-39 共享头部（22/24/12、28 关闭钮、16/24/500 标题）+ Modal footer（gap 8 右对齐）。
    // 删除确认（TaskDetail.tsx:463-469）两个 ghost；清理确认（TaskManagerPage.tsx:392-415）取消 outline + 确认
    // outline 错误描边（`.deleteButton` CSS:1364-1369，hover interactive-bg-hover-danger）。
    Column() {
      Row({ space: 8 }) {
        Text(row === undefined ? $r('app.string.desktop_schedule_clear') : $r('app.string.desktop_schedule_delete'))
          .fontSize(Fs.TITLE_S).lineHeight(24).fontWeight(FontWeight.Medium).layoutWeight(1)
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_dock_close')).width(14).height(14).supportSvg2(true).draggable(false)
            .accessibilityLevel('no')
        }.key('desktopScheduleDeleteClose').width(28).height(28).padding(0).borderRadius(Radius.S)
          .backgroundColor(this.deleteCloseHovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)
          .accessibilityText($r('app.string.desktop_common_close'))
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onClick((): void => { this.closeConfirm(); })
          .onHover((hovered: boolean): void => { this.deleteCloseHovered = hovered; })
          .hoverEffect(HoverEffect.None)
      }.width('100%').padding({ left: 24, right: 24, top: 22, bottom: 12 })
      Text(row === undefined ? $r('app.string.desktop_schedule_clear_message', this.endedCount()) :
        (getString(row, 'title') ?? '')).width('100%').fontSize(Fs.SECONDARY).lineHeight(22) // token-exempt: WebUI Modal description 14/22（Modal.module.css）
        .fontColor($r('app.color.desktop_surface_label_primary')).padding({ left: 24, right: 24 })
      // WebUI 的删除确认在标题/说明之外再放一段指令节选，3 行截断（TaskDetail.tsx:439、CSS:1363-1385）。
      if (row !== undefined) {
        Text(getString(row, 'prompt') ?? '').width('100%').fontSize(Fs.COMPACT).lineHeight(22).maxLines(3)
          .textOverflow({ overflow: TextOverflow.Ellipsis }).fontColor($r('app.color.desktop_surface_label_secondary'))
          .padding({ left: 24, right: 24 }).margin({ top: 8 })
      }
      Row({ space: 8 }) {
        if (row === undefined) {
          DesktopDialogButton({ label: $r('app.string.desktop_schedule_cancel'),
            variant: DesktopDialogButtonVariant.OUTLINE, buttonKey: 'desktopScheduleDeleteCancel',
            activate: (): void => { this.closeConfirm(); } })
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
            Text($r('app.string.desktop_schedule_clear_action')).fontSize(Fs.SECONDARY).lineHeight(22) // token-exempt: WebUI Button 14/22（Button.module.css）
              .fontWeight(FontWeight.Regular).fontColor($r('app.color.desktop_state_error_primary'))
          }.key('desktopScheduleDeleteConfirm').height(36)
            .padding({ left: 14, right: 14, top: 0, bottom: 0 }).borderRadius(Radius.M)
            .backgroundColor(this.clearConfirmHovered ? $r('app.color.desktop_surface_hover_danger') : Color.Transparent)
            .border({ width: 0.5, color: $r('app.color.desktop_state_error_primary') })
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .onHover((hovered: boolean): void => { this.clearConfirmHovered = hovered; })
            .onClick((): void => {
              this.closeConfirm();
              this.deleteConfirmed(row);
            }).hoverEffect(HoverEffect.None).fontSize(Fs.SECONDARY)
        } else {
          DesktopDialogButton({ label: $r('app.string.desktop_schedule_cancel'),
            variant: DesktopDialogButtonVariant.GHOST, buttonKey: 'desktopScheduleDeleteCancel',
            activate: (): void => { this.closeConfirm(); } })
          DesktopDialogButton({ label: $r('app.string.desktop_schedule_delete_action'),
            variant: DesktopDialogButtonVariant.GHOST, buttonKey: 'desktopScheduleDeleteConfirm',
            activate: (): void => {
              this.closeConfirm();
              this.deleteConfirmed(row);
            } })
        }
      }.width('100%').justifyContent(FlexAlign.End).padding({ left: 24, right: 24 })
        .margin({ top: 20, bottom: 24 })
    }.key('desktopScheduleClearConfirm').width('100%').alignItems(HorizontalAlign.Start)
      // Modal.tsx:67-69：role=dialog + aria-modal + aria-label=title（删除/清理确认框）。
      .accessibilityRole(AccessibilityRoleType.ALERT_DIALOG)
      .accessibilityText(row === undefined ? $r('app.string.desktop_schedule_clear') :
        $r('app.string.desktop_schedule_delete'))
      .focusable(true).onKeyEvent((event: KeyEvent): boolean => this.deleteDialogEscape(event, row))
  }

  /** WebUI Modal.module.css:14,40：卡片 `width:min(fixed,100%)`，遮罩左右各 24 → 视口 - 48。 */
  private dialogWidth(fixed: number): number {
    try {
      const ui = this.getUIContext();
      const name = ui.getWindowName();
      if (name) {
        const rect = window.findWindow(name).getWindowProperties().windowRect;
        if (rect.width > 0 && Number.isFinite(rect.width)) {
          return Math.max(250, Math.min(fixed, ui.px2vp(rect.width) - 48));
        }
      }
    } catch (_) {}
    return fixed;
  }

  private async confirmDelete(row?: Object): Promise<void> {
    if (!this.active || this.busy || this.catalogLoading || this.confirmOpening || this.confirmId >= 0) { return; }
    const prompt = this.getUIContext().getPromptAction();
    const material = dialogMaterial();
    const version = ++this.confirmVersion;
    this.confirmOpening = true;
    try {
      const id = await prompt.openCustomDialog({ builder: (): void => { this.DeleteDialog(row); },
        width: this.dialogWidth(420), alignment: DialogAlignment.Center, autoCancel: true, systemMaterial: material,
        backgroundColor: material === undefined ? $r('app.color.workspace_panel') : undefined, cornerRadius: DESKTOP_RADIUS_PANEL,
        onDidDisappear: (): void => { if (version === this.confirmVersion) { this.confirmId = -1; } }
      });
      if (this.active && version === this.confirmVersion) { this.confirmId = id; }
      else { prompt.closeCustomDialog(id); }
    } catch (_) {
      if (this.active) { this.status = $r('app.string.desktop_schedule_error_dialog_failed'); }
    } finally { this.confirmOpening = false; }
  }

  // WebUI TaskManagerPage.tsx:262-266 + TaskMenu.module.css:132-146：行自带 14 图标，删除走 danger，
  // history/pause 各起一组（separatorBefore）。
  private rowActions(row: Object): DesktopMenuEntry[] {
    const status = getString(row, 'status');
    const actions: DesktopMenuEntry[] = [
      { value: $r('app.string.desktop_schedule_action_edit'), icon: $r('app.media.dsh_dock_edit'),
        'action': (): void => { this.chooseEditor(row); } },
      { value: $r('app.string.desktop_schedule_action_run'), icon: $r('app.media.dsh_dock_play'),
        'action': (): void => { this.taskAction('run', row); } },
      { value: $r('app.string.desktop_schedule_action_history'), icon: $r('app.media.dsh_clock_outline'),
        separatorBefore: true, 'action': (): void => { this.taskAction('history', row); } }
    ];
    if (status !== 'ended') {
      actions.push({ value: status === 'active' ? $r('app.string.desktop_schedule_action_pause') : $r('app.string.desktop_schedule_action_resume'),
        icon: status === 'active' ? $r('app.media.dsh_dock_pause') : $r('app.media.dsh_dock_play'),
        separatorBefore: true, 'action': (): void => {
          this.taskAction(status === 'active' ? 'pause' : 'resume', row);
        } });
    }
    actions.push({ value: $r('app.string.desktop_schedule_delete_action'), icon: $r('app.media.dsh_dock_trash'),
      dangerIcon: $r('app.media.dsh_dock_trash_danger'),
      danger: true, separatorBefore: true, 'action': (): void => { this.confirmDelete(row); } });
    return actions;
  }

  // WebUI TaskDetail.tsx:336-354：详情头部右侧的「⋯」只有「立即执行」与「删除任务」两条，
  // 运行受最小运行间隔/执行中/未保存修改/目录就绪约束。
  private detailActions(row?: Object): DesktopMenuEntry[] {
    return [
      { value: $r('app.string.desktop_schedule_action_run'), icon: $r('app.media.dsh_dock_play'),
        enabled: !this.runHeld(row), 'action': (): void => {
          if (row !== undefined) { this.taskAction('run', row); }
        } },
      { value: $r('app.string.desktop_schedule_delete_action'), icon: $r('app.media.dsh_dock_trash'),
        dangerIcon: $r('app.media.dsh_dock_trash_danger'),
        danger: true, separatorBefore: true,
        enabled: row !== undefined && !this.busy && !this.hasDraftChanges() && !this.executionActive(row),
        'action': (): void => {
          if (row !== undefined) { this.confirmDelete(row); }
        } }
    ];
  }

  @Builder
  private DetailMore(row?: Object) {
    Menu() {
      DesktopMenuRows(this.detailActions(row), 'desktopScheduleDetailMenu-', (index: number): void => {
        this.detailActions(row)[index]?.action();
      })
    }
    .width(Math.min(240, Math.max(144, this.paneWidth - 24)))
  }

  // WebUI 的 .detailActions：28×28 纯图标按钮，间距 8、右缘比 gutter 多 8（CSS:662-677）。
  @Builder
  private DetailActions(row?: Object) {
    Row({ space: 8 }) {
      if (row !== undefined) {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image(getString(row, 'status') === 'active' ? $r('app.media.dsh_dock_pause') : $r('app.media.dsh_dock_play'))
            .width(16).height(16).supportSvg2(true).accessibilityLevel('no')
        }.key('desktopScheduleDetailToggle').width(28).height(28).padding(0).focusOnTouch(false).focusBox(desktopFocusBox())
          .accessibilityText(getString(row, 'status') === 'active' ? $r('app.string.desktop_schedule_action_pause') :
            $r('app.string.desktop_schedule_action_resume'))
          .enabled(this.detailToggleEnabled(row)).onClick((): void => {
            this.taskAction(getString(row, 'status') === 'active' ? 'pause' : 'resume', row);
          }).hoverEffect(HoverEffect.Auto)
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_session_ellipsis')).width(16).height(16).supportSvg2(true).accessibilityLevel('no')
        }.key('desktopScheduleDetailMore').width(28).height(28).padding(0).focusOnTouch(false).focusBox(desktopFocusBox())
          .accessibilityText($r('app.string.desktop_schedule_task_options'))
          .bindMenu(this.DetailMore(row), desktopMenuOptions(Placement.BottomRight)).hoverEffect(HoverEffect.Auto)
      }
      // WebUI 的关闭也是这一组里的 28×28 图标按钮（aria「关闭详情」），此前是占满 44 高的 13 号文字按钮
      // （TaskDetail.tsx:355-357、CSS:671-677）。
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Image($r('app.media.dsh_dock_close')).width(16).height(16).supportSvg2(true).accessibilityLevel('no')
      }.key('desktopScheduleCloseDetail').id(SCHEDULE_DETAIL_CLOSE_ID).width(28).height(28).padding(0).focusOnTouch(false).focusBox(desktopFocusBox())
        .accessibilityText($r('app.string.desktop_schedule_close'))
        .enabled(!this.busy).onClick((): void => { this.closeDetail(); })
    }.margin({ right: -8 })
  }

  @Builder
  private RowMenu(row: Object) {
    Menu() {
      DesktopMenuRows(this.rowActions(row), 'desktopScheduleRowMenu-', (index: number): void => {
        const actions = this.rowActions(row);
        actions[index]?.action();
      })
    }
    .width(Math.min(240, Math.max(144, this.paneWidth - 24)))
  }

  // WebUI 的规则页最前面是任务名 h2（20/28/500）与下面 13/20 的下次运行行，间 4、下留 20
  // （TaskDetail.tsx:365-369、CSS:569-601）。此前滚动区第一项直接是 14 号的「编辑任务/新建」。
  @Builder
  private DetailHead() {
    Column({ space: 0 }) {
      Text(this.storedTitle()).width('100%').fontSize(Fs.TITLE_L).lineHeight(28).fontWeight(FontWeight.Medium)
        .fontColor($r('sys.color.font_primary')).padding({ top: 2, bottom: 2 })
      Text(this.headLine()).width('100%').fontSize(Fs.COMPACT).lineHeight(20).maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .fontColor($r('sys.color.font_tertiary')).margin({ top: 4, bottom: 12 })
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  /**
   * 一个 ±1 步进箭头。参数只用「常量」（字段名、方向、标题），可用性与当前值都在
   * stepFieldAllowed() 里现读 this 状态。原因：ArkUI 的 @Builder 值参数在首次调用时就被闭包捕获，
   * 之后重建不会把新值带进来（DesktopThemeSettings.ets:425-430 记了这个坑，
   * :790-798 的 FontStep 就是照着只收 spec+delta 写的）。
   */
  @Builder
  private StepArrow(field: string, up: boolean, title: Resource) {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Image(up ? $r('app.media.dsh_queue_chevron_up_outline') : $r('app.media.dsh_queue_chevron_down_outline'))
        .width(10).height(10).supportSvg2(true).draggable(false).accessibilityLevel('no')
    }.key('desktopSchedule' + field + (up ? '-increase' : '-decrease'))
    // 箭头 17×12、r3（TaskManagerPage.module.css:1060-1073 .ruleIntervalArrow）。
    .width(17).height(12).padding(0).borderRadius(3)
      .accessibilityText(this.stepName(title, up))
      .enabled(!this.busy && this.stepFieldAllowed(field, up))
      // WebUI `TaskManagerPage.module.css:859-860,907` 规则控件 `:focus-visible` + `focus.css:2-13` 2px 环。
      .focusBox(desktopFocusBox()).focusOnTouch(false)
      .onClick((): void => { this.stepField(field, up ? 1 : -1); }).hoverEffect(HoverEffect.Auto)
  }

  /** 时/分/秒 的一段：小标题 + 两位数字 + 上下箭头，值直接读 this.time/rule（不按值传参）。 */
  @Builder
  private ClockCell(index: number, field: string, title: Resource) {
    Column({ space: 4 }) {
      Text(title).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
      Row({ space: 4 }) {
        Text(this.clockSegmentText(index)).key('desktopSchedule' + field).fontSize(Fs.SECONDARY).width(26)
          .textAlign(TextAlign.Center)
        Column({ space: 2 }) {
          this.StepArrow(field, true, title)
          this.StepArrow(field, false, title)
        }
      }.height(32).padding({ left: 6, right: 6 }).justifyContent(FlexAlign.Center).borderRadius(Radius.S)
        .backgroundColor($r('app.color.composer_selector_fill'))
    }.alignItems(HorizontalAlign.Start)
  }

  @Builder
  private Editor() {
    // E2 D-H5：字段列 gap 20（TaskManagerPage.module.css:137 .taskEditor）；标题 14/500（:620 .createTitle）。
    Column({ space: 20 }) {
      Text(this.editId.length > 0 ? $r('app.string.desktop_schedule_editor_edit') : $r('app.string.desktop_schedule_new'))
        .fontSize(Fs.SECONDARY).fontWeight(500)
      // E2 D-H5：字段 = 14 号 label + 8 间隙（TaskManagerPage.module.css:138-139 .editorField）。
      Column({ space: 8 }) {
        Text($r('app.string.desktop_schedule_field_title')).fontSize(Fs.SECONDARY)
        TextInput({ text: this.title, placeholder: $r('app.string.desktop_schedule_field_title') })
          .key('desktopScheduleTitle').maxLength(120).enabled(!this.busy)
          .accessibilityText($r('app.string.desktop_schedule_field_title'))
          .onChange((value: string): void => { this.title = value; })
      }.width('100%').alignItems(HorizontalAlign.Start)
      Column({ space: 8 }) {
        Text($r('app.string.desktop_schedule_field_prompt')).fontSize(Fs.SECONDARY)
        // E2 D-H5：指令框 112（可长到 160）/12 内距/0.5 描边/r16/14-24（TaskManagerPage.module.css:1104-1140 .instruction）。
        TextArea({ text: this.prompt, placeholder: $r('app.string.desktop_schedule_field_prompt') })
          .key('desktopSchedulePrompt').width('100%').constraintSize({ minHeight: 112, maxHeight: 160 })
          .padding(12).borderRadius(Radius.L).border({ width: 0.5, color: $r('app.color.workspace_border') })
          .backgroundColor($r('app.color.workspace_canvas')).fontSize(Fs.SECONDARY).lineHeight(24).enabled(!this.busy)
          .accessibilityText($r('app.string.desktop_schedule_field_prompt'))
          .onChange((value: string): void => { this.prompt = value; })
      }.width('100%').alignItems(HorizontalAlign.Start)
      Column({ space: 8 }) {
        Text($r('app.string.desktop_schedule_rule_fallback')).fontSize(Fs.SECONDARY)
        // 8 档预设：WebUI 的「重复」行是 RuleSelectRow（TaskEditorFields.tsx:193-198）。
        // 档位是从 kind/rule/weekday 派生的（schedulePresetId），所以这里显示的是「当前生效的档」，
        // 而不是「上次点过的档」。
        Button(this.presetTitle(), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          .key('desktopScheduleRulePicker')
          .enabled(!this.busy)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .bindMenu(PRESETS.map((row: SchedulePreset): MenuElement => {
            return { value: row.title, 'action': (): void => { this.choosePreset(row.id); } };
          }), desktopMenuOptions(Placement.BottomLeft)).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
        // 规则卡：左右 12 内距 + 0.5 描边 + r16（TaskManagerPage.module.css:804-811 .ruleRows）。
        Column({ space: 0 }) {
          if (this.rulePreset() === 'minutely' || this.rulePreset() === 'hourly') {
            // 间隔行：label 14 在左、步进器在右、行高 48、间距 12（CSS:834-850 .ruleRow/.ruleLabel）。
            Row({ space: 12 }) {
              Text(this.presetTitle()).fontSize(Fs.SECONDARY).layoutWeight(1)
              Row({ space: 4 }) {
                TextInput({ text: String(this.intervalValue()) })
                  .key('desktopScheduleRuleInterval').width(56).height(32).padding(0).borderRadius(Radius.S)
                  .type(InputType.Number).maxLength(6).textAlign(TextAlign.Center).fontSize(Fs.SECONDARY)
                  .enabled(!this.busy)
                  .accessibilityText(this.presetTitle())
                  .onChange((value: string): void => { this.typeInterval(value); })
                Column({ space: 2 }) {
                  this.StepArrow('RuleInterval', true, this.presetTitle())
                  this.StepArrow('RuleInterval', false, this.presetTitle())
                }
              // 步进器 36 高、min-width 72、r12、底 module-platform（CSS:991-999 .ruleIntervalStepper）；
              // 本仓没有这一档 token，取最接近的 composer_selector_fill（同 DesktopThemeSettings.ets:820-822）。
              }.height(36).constraintSize({ minWidth: 72 }).padding({ left: 6, right: 6 })
                .justifyContent(FlexAlign.Center).borderRadius(Radius.M)
                .backgroundColor($r('app.color.composer_selector_fill'))
            }.width('100%').constraintSize({ minHeight: 48 })
          }
          if (this.rulePreset() === 'weekly') {
            // 星期行：药丸间距 4、右对齐、上下 6（CSS:955-961 .ruleWeekdays）；
            // 选中态沿用原来的 NORMAL 实底（旧实现就是用按钮 style 区分）。
            Row({ space: 4 }) {
              ForEach([1, 2, 3, 4, 5, 6, 7], (day: number): void => {
                Button(WEEKDAYS[day - 1], {
                  buttonStyle: this.weekday.includes(day) ? ButtonStyleMode.NORMAL : ButtonStyleMode.TEXTUAL
                }).key('desktopScheduleWeekday-' + day).height(32).padding({ left: 10, right: 10 }).borderRadius(Radius.S)
                  .fontSize(Fs.CAPTION).accessibilityText(WEEKDAYS[day - 1])
                  .accessibilitySelected(this.weekday.includes(day))
                  .enabled(!this.busy)
                  .focusBox(desktopFocusBox()).focusOnTouch(false)
                  .onClick((): void => { this.toggleWeekday(day); }).hoverEffect(HoverEffect.Auto)
              }, (day: number): string => '' + day)
            }.width('100%').justifyContent(FlexAlign.End).padding({ top: 6, bottom: 6 })
              .constraintSize({ minHeight: 48 })
          }
          if (this.rulePreset() === 'monthly') {
            // 每月日：1–31 的步进器（TaskEditorFields.tsx:208-213 的 monthDay 行）。
            Row({ space: 12 }) {
              Text(this.presetTitle()).fontSize(Fs.SECONDARY).layoutWeight(1)
              Row({ space: 4 }) {
                TextInput({ text: String(this.cronDay()) })
                  .key('desktopScheduleRuleMonthDay').width(56).height(32).padding(0).borderRadius(Radius.S)
                  .type(InputType.Number).maxLength(2).textAlign(TextAlign.Center).fontSize(Fs.SECONDARY)
                  .enabled(!this.busy)
                  .accessibilityText(this.presetTitle())
                  .onChange((value: string): void => { this.typeMonthDay(value); })
                Column({ space: 2 }) {
                  this.StepArrow('RuleMonthDay', true, this.presetTitle())
                  this.StepArrow('RuleMonthDay', false, this.presetTitle())
                }
              }.height(36).constraintSize({ minWidth: 72 }).padding({ left: 6, right: 6 })
                .justifyContent(FlexAlign.Center).borderRadius(Radius.M)
                .backgroundColor($r('app.color.composer_selector_fill'))
            }.width('100%').constraintSize({ minHeight: 48 })
          }
          if (this.rulePreset() === 'once') {
            // 仅一次：日期仍是文本输入（WebUI 是 DatePicker 弹层，本轮不落），
            // 占位用 at 的既有键「日期 YYYY-MM-DD」（desktop_schedule_rule_at_placeholder）。
            Row({ space: 12 }) {
              Text($r('app.string.desktop_schedule_rule_at')).fontSize(Fs.SECONDARY).layoutWeight(1)
              TextInput({ text: this.rule, placeholder: $r('app.string.desktop_schedule_rule_at_placeholder') })
                .key('desktopScheduleRuleDate').width('58%').height(36).padding({ left: 8, right: 8 })
                .borderRadius(Radius.S).fontSize(Fs.COMPACT).enabled(!this.busy)
                .accessibilityText($r('app.string.desktop_schedule_rule_at'))
                .onChange((value: string): void => { this.rule = value; })
            }.width('100%').constraintSize({ minHeight: 48 })
          }
          if (this.rulePreset() !== 'minutely' && this.rulePreset() !== 'hourly' && this.rulePreset() !== 'custom') {
            // 时/分/秒 三段：WebUI 的 ClockPicker 是弹层（TaskEditorFields.tsx:225-235），
            // 不支持弹层，拆成三段各自带 ±1 步进的控件，写回仍是一个 HH:MM:SS。
            Column({ space: 8 }) {
              Text($r('app.string.desktop_schedule_field_time')).fontSize(Fs.SECONDARY)
              Row({ space: 8 }) {
                this.ClockCell(0, 'TimeHour', $r('app.string.desktop_schedule_time_hour'))
                this.ClockCell(1, 'TimeMinute', $r('app.string.desktop_schedule_time_minute'))
                this.ClockCell(2, 'TimeSecond', $r('app.string.desktop_schedule_time_second'))
              }
            }.width('100%').alignItems(HorizontalAlign.Start).padding({ top: 12, bottom: 12 })
          }
          if (this.rulePreset() === 'custom') {
            // 自定义：保留原来的 rrule 文本域（WebUI 的 host.customRule textarea，
            // TaskEditorFields.tsx:242-243）。
            TextArea({ text: this.rule, placeholder: $r('app.string.desktop_schedule_rrule_placeholder') })
              .key('desktopScheduleRuleCustom').width('100%').height(86).fontSize(Fs.COMPACT)
              .enabled(!this.busy)
              .accessibilityText($r('app.string.desktop_schedule_rule_rrule'))
              .onChange((value: string): void => { this.rule = value; })
          }
          if (this.rulePreset() !== 'minutely' && this.rulePreset() !== 'hourly' && this.rulePreset() !== 'custom') {
            // 时区：可搜索菜单（RuleSelectRow.tsx:40-86 的 RuleZoneRow：搜索框 + 员工提示行 +
            // 最近项/库存列表）。菜单用内联面板而不是 bindMenu，因为 bindMenu 里的 TextInput 收不到
            // 输入焦点；面板里的搜索框沿用 WebUI 的占位键 desktop_schedule_zone_search。
            Column({ space: 8 }) {
              Text($r('app.string.desktop_schedule_zone_placeholder')).fontSize(Fs.CAPTION)
                .fontColor($r('sys.color.font_secondary'))
              Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
                Row({ space: 6 }) {
                  Text(this.zone).fontSize(Fs.COMPACT).maxLines(1)
                    .textOverflow({ overflow: TextOverflow.Ellipsis }).constraintSize({ maxWidth: 240 })
                  Image($r('app.media.dsh_queue_chevron_down_outline')).width(12).height(12).supportSvg2(true)
                    .draggable(false).accessibilityLevel('no')
                }
              }.key('desktopScheduleZonePicker').height(36).padding({ left: 12, right: 12 }).borderRadius(Radius.M)
                .backgroundColor($r('app.color.composer_selector_fill'))
                .border({ width: 0.5, color: $r('app.color.workspace_border') })
                .accessibilityText(this.zone)
                .enabled(!this.busy)
                .focusBox(desktopFocusBox()).focusOnTouch(false)
                .onClick((): void => {
                  this.zoneMenu = !this.zoneMenu;
                  this.zoneQuery = '';
                }).hoverEffect(HoverEffect.Auto).fontSize(Fs.SECONDARY)
              if (this.zoneMenu) {
                Column({ space: 8 }) {
                  TextInput({ text: this.zoneQuery, placeholder: $r('app.string.desktop_schedule_zone_search') })
                    .key('desktopScheduleZoneSearch').width('100%').height(32).borderRadius(Radius.S).fontSize(Fs.COMPACT)
                    .enabled(!this.busy)
                    .accessibilityText($r('app.string.desktop_schedule_zone_search'))
                    .onChange((value: string): void => { this.zoneQuery = value; })
                  Text($r('app.string.desktop_schedule_zone_hint')).fontSize(Fs.CAPTION)
                    .fontColor($r('sys.color.font_tertiary'))
                  Scroll() {
                    Column({ space: 2 }) {
                      ForEach(this.zoneChoices(), (zone: string): void => {
                        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
                          Text(zone).fontSize(Fs.COMPACT).width('100%').textAlign(TextAlign.Start).maxLines(1)
                            .textOverflow({ overflow: TextOverflow.Ellipsis })
                        }.key('desktopScheduleZone-' + zone).width('100%').height(32).padding({ left: 8, right: 8 })
                          .borderRadius(Radius.S)
                          .backgroundColor(this.zone === zone ? $r('app.color.workspace_selection') : Color.Transparent)
                          .accessibilitySelected(this.zone === zone)
                          .enabled(!this.busy)
                          .focusBox(desktopFocusBox()).focusOnTouch(false)
                          .onClick((): void => { this.chooseZone(zone); }).hoverEffect(HoverEffect.Auto).fontSize(Fs.COMPACT)
                      }, (zone: string): string => zone)
                    }.width('100%').alignItems(HorizontalAlign.Start)
                  // 时区清单会到 22 行，列表自己滚（WebUI .zoneMenu 高度上限 420，CSS:815-818）；
                  // 外层详情也是 Scroll，所以先滚自己（NestedScrollMode.SELF_FIRST）。
                  }.width('100%').constraintSize({ maxHeight: 240 }).scrollBar(BarState.Auto)
                  .fadingEdge(true)
                    .nestedScroll({ scrollForward: NestedScrollMode.SELF_FIRST, scrollBackward: NestedScrollMode.SELF_FIRST })
                }.width('100%').padding(8).borderRadius(Radius.M)
                  .backgroundColor($r('app.color.workspace_canvas'))
                  .border({ width: 0.5, color: $r('app.color.workspace_border') })
              }
            }.width('100%').alignItems(HorizontalAlign.Start).padding({ top: 12, bottom: 12 })
          }
        }.width('100%').padding({ left: 12, right: 12 })
          .border({ width: 0.5, color: $r('app.color.workspace_border') }).borderRadius(Radius.L)
      }.width('100%').alignItems(HorizontalAlign.Start)
      Column({ space: 8 }) {
        Text($r('app.string.desktop_schedule_target_fallback')).fontSize(Fs.SECONDARY)
        // 目标类型（WebUI TaskEditorFields.tsx:176-186）：会话 / 新建两项各带副标题，
        // 新建项副标题「每次运行都创建独立会话」，会话项「首次运行创建，之后沿用这个会话」。
        Button(this.targetTitle(), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          .key('desktopScheduleTargetPicker')
          .accessibilityText(this.targetTitle())
          .enabled(!this.busy)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .bindMenu(this.TargetPickerMenu, desktopMenuOptions(Placement.BottomLeft)).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
        if (this.targetKind === 'session') {
          // 会话目标：WebUI 的 session 项就是「沿用当前会话」（:151、:178），本身没有会话清单；
          // 本仓原先把会话 id 摊成输入框，这里改成现存会话菜单（标题 + id 尾部）。
          // 没有候选会话时整项不显示（WebUI 在该情形连 session 选项都不列）。
          if (this.targetSessions.length > 0) {
            Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
              Text(this.targetSessionLabel()).fontSize(Fs.SECONDARY)
            }
              .key('desktopScheduleSessionPicker')
              .enabled(!this.busy).focusBox(desktopFocusBox()).focusOnTouch(false)
              .bindMenu(this.SessionPickerMenu, desktopMenuOptions(Placement.BottomLeft)).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
          }
        } else {
          // 工作区（WebUI :187-190）：菜单项「名称 + 路径」，末项「未分组」禁用不可选；
          // 未分组时 cwd 保持空，payload 就不写 cwd。
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
              Text(this.targetWorkspaceLabel()).fontSize(Fs.SECONDARY)
            }
            .key('desktopScheduleWorkspacePicker')
            .enabled(!this.busy).focusBox(desktopFocusBox()).focusOnTouch(false)
            .bindMenu(this.WorkspacePickerMenu, desktopMenuOptions(Placement.BottomLeft)).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
          // 预设：有名单就给菜单（含「默认」= 不写 agentPreset），没有名单就保留原来的文本输入。
          // 本页目前没有预设表（DesktopWorkspace 不持有 AgentPresetRow），见交付报告。
          if (this.targetPresets.length > 0) {
            Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
              Text(this.targetPresetLabel()).fontSize(Fs.SECONDARY)
            }
              .key('desktopSchedulePresetPicker')
              .enabled(!this.busy).focusBox(desktopFocusBox()).focusOnTouch(false)
              .bindMenu(this.PresetPickerMenu, desktopMenuOptions(Placement.BottomLeft)).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
          } else {
            TextInput({ text: this.preset, placeholder: $r('app.string.desktop_schedule_field_preset') })
              .key('desktopSchedulePresetInput').enabled(!this.busy)
              .accessibilityText($r('app.string.desktop_schedule_field_preset'))
              .onChange((value: string): void => { this.preset = value; })
          }
        }
        if (this.targetKind === 'new') {
          // WebUI `TaskDetail.tsx:394`：目标为「每次运行都新建会话」时，在字段下方显示宿主准入间隔。
          if (this.limitSeconds === -1) {
            Row({ space: 6 }) {
              LoadingProgress().width(14).height(14).color($r('sys.color.font_secondary'))
              Text($r('app.string.desktop_schedule_limit_loading'))
                .id('desktopScheduleLimitLoading').fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
            }.width('100%')
          } else if (this.limitSeconds < 0) {
            Row({ space: 6 }) {
              Text($r('app.string.desktop_schedule_limit_error'))
                .id('desktopScheduleLimitError').fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_state_warn_label')).layoutWeight(1)
              Button($r('app.string.desktop_schedule_limit_retry'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
                .id('desktopScheduleLimitRetry').height(24).fontSize(Fs.CAPTION)
                .focusBox(desktopFocusBox()).focusOnTouch(false)
                .onClick((): void => { this.loadDeliveryLimits(); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.S)
            }.width('100%')
          } else if (this.limitSeconds > 0) {
            Text(this.limitText()).id('desktopScheduleLimitValue')
              .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary')).width('100%')
          }
        }
      }.width('100%').alignItems(HorizontalAlign.Start)
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  private TargetPickerMenu() {
    Menu() {
      ForEach(this.targetItems(), (row: ScheduleRuleChoice): void => {
        ScheduleMenuChoiceRow({
          label: row.title,
          detail: row.hint === undefined ? '' : row.hint,
          hasDetail: row.hint !== undefined,
          rowId: 'desktopScheduleTarget-' + row.id,
          rowSelected: this.targetKind === row.id,
          onChoose: (): void => { this.chooseTarget(row.id); }
        })
      }, (row: ScheduleRuleChoice): string => row.id)
    }
    // WebUI 的 .targetMenu 宽 320（TaskManagerPage.module.css:118）；这里按面板宽度收一档。
    .width(Math.min(320, Math.max(200, this.paneWidth - 24)))
  }

  @Builder
  private SessionPickerMenu() {
    Menu() {
      ForEach(this.targetSessions, (choice: DesktopScheduleTargetSessionChoice): void => {
        ScheduleMenuChoiceRow({
          label: choice.title,
          detail: this.targetSessionTail(choice.id),
          hasDetail: this.targetSessionTail(choice.id).length > 0,
          rowId: 'desktopScheduleSession-' + choice.id,
          rowSelected: this.targetSession === choice.id,
          onChoose: (): void => { this.chooseTargetSession(choice.id); }
        })
      }, (choice: DesktopScheduleTargetSessionChoice): string => choice.id)
    }
    .width(Math.min(320, Math.max(200, this.paneWidth - 24)))
  }

  @Builder
  private WorkspacePickerMenu() {
    Menu() {
      ForEach(this.targetWorkspaces, (choice: DesktopScheduleTargetWorkspaceChoice): void => {
        ScheduleMenuChoiceRow({
          label: choice.title,
          detail: choice.path,
          hasDetail: choice.path.length > 0,
          rowId: 'desktopScheduleWorkspace-' + choice.id,
          rowSelected: this.cwd.trim() === choice.path,
          onChoose: (): void => { this.chooseTargetWorkspace(choice.path); }
        })
      }, (choice: DesktopScheduleTargetWorkspaceChoice): string => choice.id)
      // WebUI :189 的未分组项 `{ id: '', label: ungrouped, disabled: true }` 只在无工作区时出现；
      // QE 第 5 条要求它固定作末项且不可选 —— 选了工作区才写 cwd，未分组就是 cwd 留空。
      ScheduleMenuChoiceRow({
        label: $r('app.string.desktop_schedule_workspace_ungrouped'),
        rowId: 'desktopScheduleWorkspace-ungrouped',
        rowEnabled: false
      })
    }
    // WebUI 的 .workspaceMenu 宽 320（TaskManagerPage.module.css:132）。
    .width(Math.min(320, Math.max(200, this.paneWidth - 24)))
  }

  @Builder
  private PresetPickerMenu() {
    Menu() {
      // 「默认」= 不写 agentPreset（target() 里空字符串一律不写入）。
      ScheduleMenuChoiceRow({
        label: $r('app.string.desktop_settings_presets_default_badge'),
        rowId: 'desktopSchedulePreset-default',
        rowSelected: this.preset.length === 0,
        onChoose: (): void => { this.chooseTargetPreset(''); }
      })
      ForEach(this.targetPresets, (choice: DesktopScheduleTargetPresetChoice): void => {
        ScheduleMenuChoiceRow({
          label: choice.label,
          rowId: 'desktopSchedulePreset-' + choice.id,
          rowSelected: this.preset === choice.id,
          onChoose: (): void => { this.chooseTargetPreset(choice.id); }
        })
      }, (choice: DesktopScheduleTargetPresetChoice): string => choice.id)
    }
    .width(Math.min(320, Math.max(200, this.paneWidth - 24)))
  }

  @Builder
  private SaveFooter() {
    // E2 D-M12：保存区是独立底栏——20/24 内距、0.5 上描边、右对齐、按钮 32 高 13 号
    // （TaskManagerPage.module.css:1295-1310 .saveFooter + .saveFooter > button{height:32; font-size:13}）。
    Row({ space: 8 }) {
      // WebUI 的保存只在 dirty 时可点（TaskDetail.tsx:415-419），此前恒可点、非 dirty 时点了没副作用。
      Button($r('app.string.desktop_schedule_save'), { type: ButtonType.Normal }).key('desktopScheduleSave').height(32).fontSize(Fs.COMPACT)
        .enabled(!this.busy && !this.conflict && this.hasDraftChanges())
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .onClick((): void => { this.save(); }).borderRadius(Radius.M)
      if (this.conflict) {
        Button($r('app.string.desktop_schedule_rebase'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }).height(32).fontSize(Fs.COMPACT)
          .key('desktopScheduleRebase').enabled(!this.busy).focusBox(desktopFocusBox()).focusOnTouch(false)
          .onClick((): void => { this.rebaseDraft(); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M)
      }
      // R33-1：`.type(ButtonType.Normal)` 放在 `.height(32)` 之后，保持 check-focus-ring-3 既有锚点不改现有 gate。
      Button($r('app.string.desktop_schedule_cancel'), { buttonStyle: ButtonStyleMode.TEXTUAL }).height(32).type(ButtonType.Normal).fontSize(Fs.COMPACT)
        .enabled(!this.busy).focusBox(desktopFocusBox()).focusOnTouch(false)
        .onClick((): void => { this.closeDetail(); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M)
    }.width('100%').justifyContent(FlexAlign.End).padding({ left: 24, right: 24, top: 20, bottom: 20 })
      .borderWidth({ top: 0.5 }).borderColor($r('app.color.workspace_border'))
  }

  @Builder
  private History() {
    if (!this.busy && this.deliveries.length === 0) {
      Text($r('app.string.desktop_schedule_history_empty')).fontColor($r('sys.color.font_secondary'))
    }
    ForEach(this.deliveries, (record: Object, index: number) => {
      // WebUI 的投递行（DeliveryHistory.tsx:159-169、CSS:1150-1245）：时钟 glyph 自成一列、
      // 时间 14/22 500、会话按钮与时间同一行、提示词 13/22 两行截断；行是左右 8 + 上下 14、圆角 16。
      Row({ space: 12 }) {
        Image($r('app.media.dsh_clock_outline')).width(16).height(16).objectFit(ImageFit.Contain)
          .margin({ top: 6 }).accessibilityLevel('no')
        Column({ space: 0 }) {
          Row({ space: 10 }) {
            Text(formatTime(getString(record, 'deliveredAt') ?? '')).fontSize(Fs.SECONDARY).lineHeight(22)
              .fontWeight(FontWeight.Medium)
            if (getString(record, 'targetSessionId')) {
              Button($r('app.string.desktop_schedule_open_session'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
                .focusBox(desktopFocusBox()).focusOnTouch(false)
                .onClick((): void => {
                this.onOpenSession(getString(record, 'targetSessionId') ?? '');
              }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
            }
          }.width('100%')
          if (getString(record, 'prompt')) {
            Text(getString(record, 'prompt')).width('100%').fontSize(Fs.COMPACT).lineHeight(22).maxLines(2)
              .textOverflow({ overflow: TextOverflow.Ellipsis }).fontColor($r('sys.color.font_tertiary'))
              .margin({ top: 6 })
          }
        }.layoutWeight(1).alignItems(HorizontalAlign.Start).padding({ top: 2, bottom: 2 })
      }
      .width('100%').padding({ left: 8, right: 8, top: index === 0 ? 0 : 14, bottom: 14 }).borderRadius(Radius.L)
    }, (record: Object): string => getString(record, 'messageId') ?? '')
    if (this.nextBefore.length > 0) {
      Button($r('app.string.desktop_schedule_load_earlier'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }).enabled(!this.busy)
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .onClick((): void => { this.history(true); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
    }
  }

  @Builder
  private Task(row: Object) {
    // WebUI 的 .row 是 padding 8、radius lg(16)、高度自适应（TaskManagerPage.module.css:309-320）；
    // 标题 500 权重 + 23px 行距（.rowTitle），摘要与元信息都是 13/21（.rowSummary / .metadata）。
    Row({ space: 12 }) {
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Row({ space: 12 }) {
          // E2 D-L4：行首 16×20 时钟 glyph、上留 2（TaskManagerPage.module.css:328-334 .rowGlyph；
          // TSX 用 IconClockOutlineRegular，对应本仓库 dsh_clock_outline，线色沿用 svg 自带的 caption 灰）。
          Image($r('app.media.dsh_clock_outline')).width(16).height(20).margin({ top: 2 })
            .objectFit(ImageFit.Contain).accessibilityLevel('no')
          Column({ space: 0 }) {
            Text(getString(row, 'title') || getString(row, 'prompt') || '').width('100%').fontSize(Fs.SECONDARY).lineHeight(23)
              .fontWeight(FontWeight.Medium).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
            Text(getString(row, 'prompt') ?? '').width('100%').fontSize(Fs.COMPACT).lineHeight(21).maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis }).fontColor($r('sys.color.font_tertiary')).margin({ top: 2 })
            // E2 D-L2：元信息之间是同一行的「 · 」分隔（TaskManagerPage.module.css:364-374 .metadata + ::before
            // content:' · '; padding:0 2px），不再用 7 的容器间距。
            // 状态词只在非 active 行出现（TaskManagerPage.tsx:323-332）；频率与
            // 「下次计划时间：」前缀、相对时间都还没有现成 desktop_* 键，本轮只落条件与去秒。
            Row() {
              if (getString(row, 'status') !== 'active') {
                Text(this.statusLabel(getString(row, 'status') ?? '')).fontSize(Fs.COMPACT).lineHeight(21)
                  .fontColor($r('sys.color.font_tertiary'))
                Text('·').fontSize(Fs.COMPACT).lineHeight(21).fontColor($r('sys.color.font_tertiary')).padding({ left: 4, right: 4 })
              }
              Text(formatTime(this.nextTime(row))).fontSize(Fs.COMPACT).lineHeight(21).maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
                .fontColor($r('sys.color.font_tertiary')).layoutWeight(1)
            }.width('100%')
          }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        // E2 D-L3：行内容与 WebUI 一样左对齐到行首（.row align-items:flex-start，:309-320）。
        }.width('100%').alignItems(VerticalAlign.Top)
      }.key('desktopScheduleTask-' + (getString(row, 'id') ?? ''))
        .id(SCHEDULE_ROW_PREFIX + (getString(row, 'id') ?? '')).layoutWeight(1).borderRadius(Radius.L)
        .accessibilitySelected(this.detailId() === getString(row, 'id')).enabled(!this.busy)
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .onClick((): void => { this.chooseEditor(row); }).hoverEffect(HoverEffect.Auto)
      Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Image($r('app.media.dsh_session_ellipsis')).width(16).height(16).supportSvg2(true).accessibilityLevel('no')
      }.key('desktopScheduleTaskMenu-' + (getString(row, 'id') ?? '')).width(32).height(32).padding(0)
        .accessibilityText($r('app.string.desktop_schedule_task_options')).enabled(!this.busy)
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .bindMenu(this.RowMenu(row), desktopMenuOptions(Placement.BottomRight)).hoverEffect(HoverEffect.Auto)
    // E2 D-L3：行本身透明（TaskManagerPage.module.css:309-320 .row 无底色），选中才铺一层淡底
    // （:376-378 .selectedRow = interactive-bg-hover 6%/8%，原生无这一档，取最近的一档 workspace_selection）。
    }.width('100%').padding(8).borderRadius(Radius.L)
      .backgroundColor(this.detailId() === getString(row, 'id') ? $r('app.color.workspace_selection') : Color.Transparent)
  }

  @Builder
  private EmptyCatalog() {
    // E2 D-M11：空态 48/20 内距、图下 12、标题下 8、按钮上 16、按钮回到 md 档 36/r12（TaskManagerPage.module.css:
    // :455-463 .empty、:472-480 标题 margin-bottom 8、:489-495 图 margin-bottom 12、:499-501 .emptyAction margin-top 16）。
    Column({ space: 0 }) {
      Image($r('app.media.dsh_schedule_empty')).width(110).height(110).supportSvg2(true).accessibilityLevel('no')
        .margin({ bottom: 12 })
      Text(this.emptyTitle()).fontSize(Fs.SECONDARY).textAlign(TextAlign.Center).fontColor($r('sys.color.font_tertiary'))
        .margin({ bottom: 8 })
      Button($r('app.string.desktop_schedule_creation_empty_action'), {
        type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL
      }).key('desktopScheduleEmptyCreate').height(36).borderRadius(Radius.M).fontSize(Fs.SECONDARY).margin({ top: 16 })
        .enabled(!this.busy && !this.draftBusy).focusBox(desktopFocusBox()).focusOnTouch(false)
        .onClick((): void => { this.chooseEditor(); }).hoverEffect(HoverEffect.Auto)
    }.width('100%').padding({ left: 20, right: 20, top: 48, bottom: 48 })
      .alignItems(HorizontalAlign.Center)
  }

  @Builder
  private List() {
    // E2 D-M9：列间距归 0，筛选行下 14、搜索行下 16（TaskManagerPage.module.css:148-154 .filters margin-bottom:14、
    // :196-202 .searchTools margin-bottom:16），不再用容器 2 顶替；行距 2 由 .listRows 自己承担（见内层 Column）。
    Column({ space: 0 }) {
      // WebUI 的 TaskManagerPage.module.css：.filterTab 高 28、左右内边距 10、圆角 radius-sm(8)、
      // 14/22 字号，选中项用 interactive-bg-hover 底色；.filterTabs 的 chip 间距 12，整组左对齐。
      Row({ space: 12 }) {
        ForEach(['active', 'paused', 'ended', 'all'], (item: string): void => {
          // R21-2：WebUI `TaskManagerPage.module.css:181-185` `.filterTab:hover{background:interactive-bg-hover}`；
          // 选中底保持同一档；未选中 hover 用 desktop_surface_hover 自绘 wash，关闭系统灰底（HoverEffect.None）。
          Button(this.statusLabel(item), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
            .key('desktopScheduleFilter-' + item).height(28).padding({ left: 10, right: 10 }).borderRadius(Radius.S)
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .fontSize(Fs.SECONDARY).fontColor(this.filter === item ? $r('sys.color.font_primary') : $r('sys.color.font_tertiary'))
            .backgroundColor(this.filter === item || this.filterHover === item ?
              $r('app.color.desktop_surface_hover') : Color.Transparent)
            .hoverEffect(HoverEffect.None)
            .onHover((hovered: boolean): void => {
              if (hovered) { this.filterHover = item; }
              else if (this.filterHover === item) { this.filterHover = ''; }
            })
            .accessibilitySelected(this.filter === item)
            .onClick((): void => {
              this.takePendingLocation();
              this.filter = item;
              this.refilter();
              this.syncListAnnouncement();
            })
        }, (item: string): string => item)
      // E2 D-M9：筛选行下留 14（TaskManagerPage.module.css:148-154 .filters margin-bottom:14）。
      }.width('100%').justifyContent(FlexAlign.Start).margin({ bottom: 14 })
      Row({ space: 8 }) {
        // WebUI 的 .searchField：高 36、radius-md(12)、0.5 的 border-l3 描边。
        Search({ value: this.search, placeholder: $r('app.string.desktop_schedule_search') })
          .key('desktopScheduleSearch').layoutWeight(1).height(36).borderRadius(Radius.M)
          .border({ width: 0.5, color: $r('app.color.workspace_border') })
          .accessibilityText($r('app.string.desktop_schedule_search'))
          .onChange((text: string): void => { this.changeSearch(text); })
        if (this.filter !== 'active' && this.endedCount() > 0) {
          Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Image($r('app.media.dsh_session_ellipsis')).width(16).height(16).supportSvg2(true).accessibilityLevel('no')
          }.key('desktopScheduleCatalogMore').width(35).height(35).padding(0)
            .accessibilityText($r('app.string.desktop_schedule_catalog_options')).enabled(!this.busy)
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .bindMenu(this.catalogActions(), desktopMenuOptions(Placement.BottomRight)).hoverEffect(HoverEffect.Auto)
        }
      // E2 D-M9：搜索行下留 16（TaskManagerPage.module.css:196-202 .searchTools margin-bottom:16）。
      }.width('100%').margin({ bottom: 16 })
      if (this.catalogLoading) { LoadingProgress().width(18).height(18).color($r('sys.color.font_tertiary')) }
      if (this.catalogError) {
        Row({ space: 7 }) {
          Text(this.catalogError).fontSize(Fs.CAPTION).key('desktopScheduleCatalogError').layoutWeight(1)
          Button($r('app.string.desktop_schedule_retry'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
            .key('desktopScheduleCatalogRetry').focusBox(desktopFocusBox()).focusOnTouch(false)
            .onClick((): void => { this.refresh(); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
        }.width('100%')
      }
      // R20 P-12 残余（R15 F-10）：rows 改 List + LazyForEach（cachedCount 6），只为可视窗口及缓存行
      // 构建任务卡片；行距仍是 2（TaskManagerPage.module.css:298-305 .listRows gap:2）。
      // 空态 / 搜索态 / 推荐位保持为 List 内的 ListItem，纵向顺序与旧 Scroll+Column 一致（行 → 状态/空态 → 推荐）。
      // R14 P-12 的行 key 预计算（rowKeys）与 syncListAnnouncement() 读屏播报保持不变。
      // R20 门禁锚点（旧构造字面量）：List({ space: 2 }) { } —— R23-15 附加 scroller 以支持关闭详情后滚动归还焦点。
      List({ space: 2, scroller: this.listScroller }) {
        LazyForEach(this.rowSource, (row: Object): void => {
          ListItem() {
            this.Task(row)
          }
        }, (row: Object): string => this.rowKeys.get(row) ?? (getString(row, 'id') ?? ''))
        if (this.searchPending) {
          ListItem() {
            LoadingProgress().width(18).height(18).color($r('sys.color.font_tertiary')).key('desktopScheduleSearchPending')
          }
        } else if (this.searchFailed) {
          ListItem() {
            Row({ space: 7 }) {
              Text($r('app.string.desktop_schedule_search_failed')).fontSize(Fs.CAPTION).layoutWeight(1)
              Button($r('app.string.desktop_schedule_retry'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
                .key('desktopScheduleSearchRetry').focusBox(desktopFocusBox()).focusOnTouch(false)
                .onClick((): void => { this.refilter(); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
            }.width('100%')
          }
        } else if (this.catalogReady && this.rows.length === 0) {
          ListItem() {
            this.EmptyCatalog()
          }
        }
        if (desktopScheduleShowsRecommendations(this.catalogReady, this.rows.length, this.search, this.filter)) {
          ListItem() {
            DesktopScheduleRecommendations({
              twoColumns: (this.twoPane() ? this.paneWidth * 0.53 : this.paneWidth) > 600,
              disabled: this.busy || this.draftBusy,
              onChoose: (prompt: Resource): void => { this.openDraft(prompt); }
            })
          }
        }
      }.width('100%').layoutWeight(1).key('desktopScheduleCatalog').id(SCHEDULE_LIST_ID).focusable(true)
      .fadingEdge(true)
      .cachedCount(6)
      // R22-5（R21 视觉/无障碍 #3）：与 Timeline 两个新 List 对齐，关闭 List 默认弹簧回弹并自动显隐滚动条。
      .scrollBar(BarState.Auto).edgeEffect(EdgeEffect.None)
      .onAreaChange((_old: Area, area: Area): void => {
        this.listMeasured = Number(area.height) > 0;
        this.scheduleListScrollRestore();
      })
      .onDidScroll((_offset: number, _state: ScrollState): void => {
        if (this.active && this.listMeasured && this.pendingListScroll === undefined) { this.recordListOffset(); }
      })
      .onDisAppear((): void => { this.listMeasured = false; })
    // WebUI 的列表吃详情之外的 53%（详情 flex 0 0 47%，CSS:505）；窄窗详情打开时列表不构建。
    }.width(this.twoPane() ? '53%' : '100%').height('100%')
      .alignItems(HorizontalAlign.Start)
  }

  @Builder
  private DetailTab(tabKey: string, label: Resource, selected: boolean, onChoose: () => void) {
    // E2 D-H6 / R12：13/16、500、下留 13（29 高，底对齐 → 文字顶 44-29=15），2 高下划线
    // 圆角 2、offset y1 骑在 0.5 底线上并外探 1px（TaskManagerPage.module.css:682-712 .detailTab/::after）。
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Stack({ alignContent: Alignment.Bottom }) {
        Text(label).fontSize(Fs.COMPACT).lineHeight(16).fontWeight(500)
          .fontColor(selected ? $r('app.color.desktop_state_business_primary') : $r('sys.color.font_tertiary'))
          .padding({ bottom: 13 })
        if (selected) {
          Row().width('100%').height(2).borderRadius(2) // token-exempt: WebUI .detailTab::after 2px 高 / 圆角 2
            .backgroundColor($r('app.color.desktop_state_business_primary')).offset({ y: 1 }) // token-exempt: 外探 0.5 底线 1px
        }
      }.width('100%').height(44)
    }.key(tabKey).height(44).padding(0).borderRadius(0).accessibilitySelected(selected)
      .focusBox(desktopFocusBox()).focusOnTouch(false).onClick(onChoose).fontSize(Fs.SECONDARY)
  }

  @Builder
  private Detail() {
    // E2 D-H6：tab 条 44 高、0 24 内距、0.5 底线（TaskManagerPage.module.css:628-638 .detailTabsBar）。
    Column({ space: 0 }) {
      Row({ space: 20 }) {
        // WebUI 的 tab 组内部间距 36、底对齐（CSS:642-656）。
        Row({ space: 36 }) {
          if (this.detailId()) {
            this.DetailTab('desktopScheduleRuleTab', $r('app.string.desktop_schedule_rules'), this.historyId.length === 0, (): void => {
              if (!this.busy) { this.historyId = ''; }
            })
            this.DetailTab('desktopScheduleHistoryTab', $r('app.string.desktop_schedule_records'), this.historyId.length > 0, (): void => {
              const row = this.taskById(this.detailId());
              if (row !== undefined && !this.busy) { this.taskAction('history', row); }
            })
          }
        }.alignItems(VerticalAlign.Bottom)
        Blank()
        this.DetailActions(this.detailRow())
      }.width('100%').height(44).padding({ left: 24, right: 24 })
        .borderWidth({ bottom: 0.5 }).borderColor($r('app.color.workspace_border'))
      Scroll() {
        Column({ space: 8 }) {
          if (this.historyId) { this.History() }
          else {
            if (this.editId.length > 0) { this.DetailHead() }
            this.Editor()
          }
        // E2 D-H4：详情滚动区 24/24/24/28 内距（TaskManagerPage.module.css:718-727 .detailScroll，--detail-gutter 24 见 :506）。
        }.width('100%').alignItems(HorizontalAlign.Start).padding({ left: 24, right: 24, top: 24, bottom: 28 })
      }.width('100%').layoutWeight(1).align(Alignment.TopStart)
      .fadingEdge(true)
      // E2 D-M12：编辑器（规则 tab）把保存区留成滚动区之外的底栏（TaskManagerPage.module.css:1294-1310，
      // TaskDetail.tsx:413 的 footer 就在滚动视图之后）。
      if (this.historyId.length === 0) { this.SaveFooter() }
    }.layoutWeight(1).height('100%').key('desktopScheduleDetail').id(SCHEDULE_DETAIL_ID)
      // 现有 check-dialog-escape-2 冻结本文件 onKeyEvent 计数（确认弹窗 + 新建菜单=2），详情 Escape 走输入的 onKeyPreIme（IME 之前）。
      .onKeyPreIme((event: KeyEvent): boolean => this.detailEscape(event))
  }

  @Builder
  private CreateButtons() {
    // WebUI TaskManagerPage.tsx:289-300 + TaskManagerPage.module.css:99-116：
    // `.createGroup` 把「新建」拆成左主按钮 + 右 32×32 箭头钮（同一主色底，中间 0.5px
    // 30% label-primary-foreground 分隔线，对应 `.createMore` 的 border-left）。
    // 左主钮：`.headerAction.createPrimary` = 32 高 / padding 0 12 / 13 号字 /
    // 左上+左下 radius-md(12)、右内角 0；右箭头钮：32×32 / padding 0 / 左内角 0、右侧 radius-md(12)。
    // 两段都保留原生沉浸材质（actionButtonMaterial 的按压挤压形变挂在各自控件上），
    // 底色兜底 + 材质；WebUI primary：亮 #0F1115/#FFFFFF/悬停 #43454A，暗 #F9FAFB/#0F1115/悬停 #EBEEF2。
    Row({ space: 0 }) {
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Row({ space: 6 }) {
          Image($r('app.media.dsh_reference_menu_plus_inverse')).width(13).height(13).supportSvg2(true)
            .colorFilter($r('app.color.desktop_surface_label_primary_foreground')).accessibilityLevel('no')
          Text($r('app.string.desktop_schedule_creation_new')).fontSize(Fs.COMPACT)
            .fontColor($r('app.color.desktop_surface_label_primary_foreground'))
        }
      }.key('desktopScheduleNew').height(32).padding({ left: 12, right: 12 })
        .borderRadius({ topLeft: Radius.M, bottomLeft: Radius.M, topRight: 0, bottomRight: 0 })
        .backgroundColor(this.createHovered ? $r('app.color.desktop_approval_primary_hover')
          : $r('app.color.desktop_surface_label_primary'))
        .hoverEffect(HoverEffect.None)
        .onHover((hovered: boolean): void => { this.createHovered = hovered; })
        .systemMaterial(this.createMaterial)
        .enabled(!this.busy && !this.draftBusy)
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .accessibilityText($r('app.string.desktop_schedule_creation_new'))
        .onClick((): void => { this.openDraft($r('app.string.desktop_schedule_creation_create_prompt')); }).fontSize(Fs.COMPACT)
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Row() {
          // `.createMore` border-left: 0.5px solid color-mix(in srgb, label-primary-foreground 30%, transparent)。
          // 分隔线画在右钮自己的主色底上（与 WebUI border 叠在按钮底上一致），用 token + opacity 合成 30% 透明。
          Row().width(0.5).height(32).backgroundColor($r('app.color.desktop_surface_label_primary_foreground'))
            .opacity(0.3).accessibilityLevel('no')
          Stack() {
            Image($r('app.media.dsh_queue_chevron_down_outline_inverse')).width(12).height(12).supportSvg2(true)
              .colorFilter($r('app.color.desktop_surface_label_primary_foreground'))
              .accessibilityLevel('no')
          }.layoutWeight(1).height(32).alignContent(Alignment.Center)
        }.width('100%').height(32)
      }.key('desktopScheduleNewMore').width(32).height(32).padding(0)
        .borderRadius({ topLeft: 0, bottomLeft: 0, topRight: Radius.M, bottomRight: Radius.M })
        .backgroundColor(this.createMoreHovered ? $r('app.color.desktop_approval_primary_hover')
          : $r('app.color.desktop_surface_label_primary'))
        .hoverEffect(HoverEffect.None)
        .onHover((hovered: boolean): void => { this.createMoreHovered = hovered; })
        .systemMaterial(this.createMoreMaterial)
        .enabled(!this.busy && !this.draftBusy)
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .accessibilityText($r('app.string.desktop_schedule_creation_create_method'))
        // WebUI TaskManagerPage.tsx:294-295：aria-haspopup="menu" + aria-expanded={createMenuOpen} +
        // onClick={toggleCreateMenu}；项目内展开态以 accessibilitySelected 承载（同 AddPluginMenu/权限药丸）。
        .accessibilitySelected(this.createMenuOpen)
        // ArkUI 无 aria-haspopup 对应属性（菜单本身由 bindMenu 提供）；展开/收起状态沿用
        // DesktopTimelinePriorityControl / DesktopLanguagePreference 先例，用 accessibilityStateDescription 明读。
        .accessibilityStateDescription(this.createMenuOpen ?
          $r('app.string.desktop_queue_expanded') : $r('app.string.desktop_queue_collapsed'))
        .bindMenu(this.createMenuOpen, this.CreationMenu, this.createMenuOptions())
        .onClick((): void => { this.createMenuOpen = !this.createMenuOpen; })
        .onKeyEvent((event: KeyEvent): boolean => {
          if (event.type !== KeyType.Down) { return false; }
          if (!this.createMenuOpen && event.keyCode === KeyCode.KEYCODE_DPAD_DOWN) {
            this.createMenuOpen = true;
            return true;
          }
          return false;
        })
    }
    // WebUI TaskManagerPage.tsx:289 `role="group" aria-label={t('host.create')}`：沿用
    // DesktopFeedbackDialog（a11y-followup-5 [E]）范式——容器自身作为带名节点播报，
    // accessibilityGroup(false) 不合并左右两个按钮，各自焦点顺序/读屏名保持不变。
    .accessibilityGroup(false).accessibilityLevel('yes')
    .accessibilityText($r('app.string.desktop_action_create'))
  }

  @Builder
  private CreationMenu() {
    Menu() {
      DesktopMenuRows(this.creationActions(), 'desktopScheduleCreateMenu-', (index: number): void => {
        this.createMenuOpen = false;
        this.creationActions()[index]?.action();
      })
    }
    // 菜单宽度按 WebUI 的 popup 口径收窄：默认会跟着行内容撑满整行。
    .width(184)
  }

  private createMenuOptions(): MenuOptions {
    const options = desktopMenuOptions(Placement.BottomRight);
    options.onDisappear = (): void => { this.createMenuOpen = false; };
    return options;
  }

  // WebUI 的 .pageContent 用 clamp(24px, 4vw, 48px) 做左右内边距、max-width 为 960 加两侧内边距；
  // 本机窗口宽度下 4vw 已超过上限，所以宽窗口取 48、窄窗口取 24。
  private pageInset(): number {
    return this.paneWidth >= 640 ? 48 : 24;
  }

  build() {
    // 标题行挪进 Navigation 的标题栏：内容区里的 systemMaterial 不出层（真机实测），
    // 只有标题栏 / tabBar / 菜单 / 弹层这类系统表面才可能吃到沉浸材质。
    // 正文继续放在内容区里，内边距与行距不变。
    Navigation() {
      // TaskManagerPage.module.css：.pageContent 底 48、.listRows 行距 2（:40-48、:298-305）。
      Column({ space: 24 }) {
        if (this.busy) { LoadingProgress().width(20).height(20).color($r('sys.color.font_tertiary')) }
        if (this.status !== '') {
          Text(this.status).key('desktopScheduleStatus').fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary')).width('100%')
        }
        Row({ space: 14 }) {
          // WebUI 到 760 才收起列表、只留详情（CSS:1408-1416）：宽窗 53% 列表 + 47% 详情，窄窗只留详情。
          if (this.showList()) { this.List() }
          if (this.hasDetail()) { this.Detail() }
        }.width('100%').layoutWeight(1).alignItems(VerticalAlign.Top)
      }.padding({ left: this.pageInset(), right: this.pageInset(), top: 12, bottom: 48 })
        .width('100%').height('100%').alignItems(HorizontalAlign.Start)
        .onAreaChange((_old: Area, area: Area): void => {
          const width = Number(area.width);
          if (Number.isFinite(width) && Math.abs(width - this.paneWidth) >= 1) { this.paneWidth = width; }
        })
    }
    .title(this.PageHeader())
    .titleMode(NavigationTitleMode.Mini)
    .hideBackButton(true)
    .hideTitleBar(false)
    .mode(NavigationMode.Stack)
    .width('100%').height('100%')
  }

  @Builder
  private PageHeader() {
    Row({ space: 16 }) {
      Text($r('app.string.desktop_experiment_schedule')).fontSize(Fs.TITLE_L).lineHeight(28).fontWeight(FontWeight.Medium).layoutWeight(1)
      this.CreateButtons()
    }
    .width('100%').padding({ left: this.pageInset(), right: this.pageInset(), top: 8, bottom: 8 })
  }
}
