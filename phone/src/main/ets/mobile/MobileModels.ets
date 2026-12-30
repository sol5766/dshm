/**
 * 手机原生界面共享模型与懒加载数据源。
 * 从 MobileShell.ets 拆出：包含 tab 常量、对话/会话分组结构、光场状态与星尘参数。
 */
import type { FileNode, ModelOption, PendingItem, SessionListItem, SettingItem, TrajectoryItem } from 'appstate';

export const TAB_HOME: string = 'home';
export const TAB_SESSIONS: string = 'sessions';
export const TAB_TASKS: string = 'tasks';
export const TAB_ME: string = 'me';
/** @Builder 参数不使用空串（ArkUI 对空串实参的行为不可靠）；选择本地时用该哨兵再归一为 '' */
export const LOCAL_HOST_ID: string = '__local__';

/** 同轮内按轨迹次序展示的正文、工具和错误。思考过程由助手卡顶部单独承载。 */
export interface ConversationPart {
  id: string;
  /** 'text' | 'tool' | 'error' */
  kind: string;
  text: string;
  item: TrajectoryItem;
}

/** 对话列表展示条目：把同一轮里被 Host 分成多段的助手输出收拢成一张卡 */
export interface ConversationEntry {
  id: string;
  /** 'user' | 'assistant' | 'item'（item = 目标/任务/子代理等独立后续条目） */
  role: string;
  at: number;
  model: string;
  /** 用户气泡正文，或用于朗读和分享的完整助手正文。 */
  body: string;
  reasoning: string;
  streaming: boolean;
  parts: ConversationPart[];
  tools: TrajectoryItem[];
  errors: string;
  item: TrajectoryItem;
  /** 按行内容变化分配的实例内版本键。 */
  key: string;
}

/** 模型选择列表按提供商分组 */
export interface ModelProviderGroup {
  key: string;
  label: string;
  models: ModelOption[];
}

export const EFFORT_STAR_IDS: number[] = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19
];
export const EFFORT_TRACK_HEIGHT: number = 28;
export const EFFORT_THUMB_SIZE: number = 36;
export const EFFORT_STAR_CYCLE_MS: number = 1500;
/** 最高档先展示“使用额度消耗更快”的停留时长，随后墨汁晕染回模型名与箭头。 */
export const EFFORT_HINT_DELAY_MS: number = 1700;
/** 悬浮输入卡承载层顶部为阴影留出的透明空间，不计入列表占位高度。 */
export const COMPOSER_SHADOW_TOP_ROOM: number = 14;
/** 会话页顶部悬浮控件承载层上下为系统材质阴影预留的透明空间。 */
export const SESSIONS_HEADER_SHADOW_ROOM: number = 22;

export class EffortStarSpec {
  size: number = 2;
  yRatio: number = 0;
  offset: number = 0;
  twinkle: number = 0;

  constructor(size: number, yRatio: number, offset: number, twinkle: number) {
    this.size = size;
    this.yRatio = yRatio;
    this.offset = offset;
    this.twinkle = twinkle;
  }
}

function effortStarHash(index: number, salt: number): number {
  const raw: number = Math.sin(index * 12.9898 + salt * 78.233) * 43758.5453;
  return raw - Math.floor(raw);
}

/** 预生成 20 颗星尘的尺寸/纵向位置/相位，逐帧只做轻量坐标与透明度计算。 */
function buildEffortStarSpecs(): EffortStarSpec[] {
  const out: EffortStarSpec[] = [];
  for (let i: number = 0; i < EFFORT_STAR_IDS.length; i++) {
    out.push(new EffortStarSpec(
      2 + effortStarHash(i, 2.17) * 2.4,
      effortStarHash(i, 1.31),
      i / EFFORT_STAR_IDS.length,
      i * 0.41
    ));
  }
  return out;
}

export const EFFORT_STAR_SPECS: EffortStarSpec[] = buildEffortStarSpecs();

export interface SessionGroup {
  cwd: string;
  label: string;
  sessions: SessionListItem[];
  /** 分组内可见行的置顶签名，用于单行置顶切换时触发可见列表刷新。 */
  pinnedSig: string;
  /** 分组下的可见行由 ListItemGroup 按需创建，数据源随同一分组复用。 */
  rows: RowListDataSource<SessionListItem>;
}

/** 单个工作区分组当前的展示条数上限（与随行鸭一致，默认 5 条，-1 表示展开全部）。 */
export interface SessionGroupLimit {
  key: string;
  limit: number;
}

/** 分组分页计算结果：当前展示条数与剩余未展示条数。 */
export interface SessionGroupPage {
  visible: number;
  remaining: number;
}

export type SessionGroupPageAction = 'more' | 'less' | 'all' | 'reset';

/** 会话分组列表的懒加载数据源：分组重建时统一通知 LazyForEach 刷新。 */
export class SessionGroupDataSource implements IDataSource {
  private items: SessionGroup[] = [];
  private listeners: DataChangeListener[] = [];

  totalCount(): number {
    return this.items.length;
  }

  getData(index: number): SessionGroup {
    return this.items[index];
  }

  registerDataChangeListener(listener: DataChangeListener): void {
    if (this.listeners.indexOf(listener) < 0) {
      this.listeners.push(listener);
    }
  }

  unregisterDataChangeListener(listener: DataChangeListener): void {
    const index: number = this.listeners.indexOf(listener);
    if (index >= 0) {
      this.listeners.splice(index, 1);
    }
  }

  setData(items: SessionGroup[]): void {
    this.items = items;
    for (let i: number = 0; i < this.listeners.length; i++) {
      this.listeners[i].onDataReloaded();
    }
  }
}

/** 对话详情懒加载列表行：普通对话条目或待处理卡（两者在同一 List 中按原顺序展示）。 */
export interface ConversationRow {
  key: string;
  entry: ConversationEntry | undefined;
  pending: PendingItem | undefined;
}

/** 对话详情列表的懒加载数据源：快照到达后统一通知 LazyForEach 刷新。 */
export class ConversationRowDataSource implements IDataSource {
  private items: ConversationRow[] = [];
  private listeners: DataChangeListener[] = [];

  totalCount(): number {
    return this.items.length;
  }

  getData(index: number): ConversationRow {
    return this.items[index];
  }

  registerDataChangeListener(listener: DataChangeListener): void {
    if (this.listeners.indexOf(listener) < 0) {
      this.listeners.push(listener);
    }
  }

  unregisterDataChangeListener(listener: DataChangeListener): void {
    const index: number = this.listeners.indexOf(listener);
    if (index >= 0) {
      this.listeners.splice(index, 1);
    }
  }

  private sameRow(a: ConversationRow, b: ConversationRow): boolean {
    return a === b || (a.key === b.key && a.pending === b.pending);
  }

  setData(items: ConversationRow[]): void {
    const old: ConversationRow[] = this.items;
    const common: number = Math.min(old.length, items.length);
    let first: number = 0;
    while (first < common && this.sameRow(old[first], items[first])) {
      first++;
    }
    if (first === common && old.length === items.length) {
      return;
    }

    // follow 的短窗口先显示，page 再补旧消息。按共同后缀确定插入区间，
    // 让 List 保留正在阅读的可见行，也适用于待答卡前新增消息。
    let suffix: number = 0;
    while (first + suffix < common &&
      this.sameRow(old[old.length - 1 - suffix], items[items.length - 1 - suffix])) {
      suffix++;
    }
    const removed: number = old.length - first - suffix;
    const added: number = items.length - first - suffix;
    let operation: DataOperation;
    if (removed === 0 && old.length > 0) {
      operation = { type: DataOperationType.ADD, index: first, count: added };
    } else if (added === 0 && items.length > 0) {
      operation = { type: DataOperationType.DELETE, index: first, count: removed };
    } else if (removed === 1 && added === 1) {
      operation = { type: DataOperationType.CHANGE, index: first };
    } else {
      operation = { type: DataOperationType.RELOAD };
    }
    this.items = items;
    for (let i: number = 0; i < this.listeners.length; i++) {
      this.listeners[i].onDatasetChange([operation]);
    }
  }
}

export interface FileTreeRow {
  node: FileNode;
  depth: number;
}

/**
 * 会话页顶部光场分组状态：左侧滑块/搜索共用灰光，按住左侧时让右侧蓝色按钮退出共享光场，
 * 避免灰光映射到强调蓝按钮。
 */
@Observed
export class HeaderTopLightState {
  leftPressed: boolean = false;
}

/**
 * 首页输入卡光场分组状态：按压其他光感按钮时让发送键退出共享光场，
 * 避免灰白光晕映射到蓝色发送键；按压发送键时的蓝光可映照到其他按钮。
 */
@Observed
export class HomeComposerLightState {
  otherPressed: boolean = false;
}

/** 任务页懒加载行：运行中的会话、子智能体会话或子智能体轨迹条目。 */
export interface TaskRow {
  key: string;
  title: string;
  hint: string;
  body: string;
  elapsedMs: number;
  gapAfter: number;
  first: boolean;
  last: boolean;
  /** 行对应的会话（子智能体目录行没有会话项，点击改用 parentId 找父会话） */
  session: SessionListItem | undefined;
  /** 子智能体所在父会话 id（非子智能体行为空串） */
  parentId: string;
  /** 该行是否表示正在运行的任务（目录中的历史子智能体为空闲） */
  running: boolean;
  /** 子智能体是否已完成最近一轮（running=false 时区分“已完成/空闲”） */
  done: boolean;
  /** 子智能体次级信息：模式 · 时长 · 用量（单列一行，避免上级标题被截断） */
  meta: string;
  /** 是否为“展开/收起历史委派”操作行 */
  historyToggle: boolean;
  /** 子智能体 id（非子智能体行为空串） */
  subagentId: string;
  /** 子智能体委派模式（非子智能体行为空串） */
  subagentMode: string;
  /** 嵌套层级（顶层父会话的子智能体为 0） */
  depth: number;
}

/** 我的页通用设置分组入口行。 */
export interface MeRow {
  key: string;
  title: string;
  iconKind: string;
  action: string;
  gapAfter: number;
  first: boolean;
  last: boolean;
}

/** 设置分组页懒加载行：设置项与其在卡片中的首尾位置。 */
export interface SettingRow {
  key: string;
  item: SettingItem;
  first: boolean;
  last: boolean;
}

/** 通用扁平行数据源：整表重建时通知 LazyForEach 刷新（调用方按内容签名决定是否重建）。 */
export class RowListDataSource<T> implements IDataSource {
  private items: T[] = [];
  private listeners: DataChangeListener[] = [];

  totalCount(): number {
    return this.items.length;
  }

  getData(index: number): T {
    return this.items[index];
  }

  registerDataChangeListener(listener: DataChangeListener): void {
    if (this.listeners.indexOf(listener) < 0) {
      this.listeners.push(listener);
    }
  }

  unregisterDataChangeListener(listener: DataChangeListener): void {
    const index: number = this.listeners.indexOf(listener);
    if (index >= 0) {
      this.listeners.splice(index, 1);
    }
  }

  setData(items: T[]): void {
    this.items = items;
    for (let i: number = 0; i < this.listeners.length; i++) {
      this.listeners[i].onDataReloaded();
    }
  }

  /** 分页增删尾部项：前缀相同时发 ADD/DELETE 增量通知，保留已展示行并仅动画新进/退出行。 */
  syncPagedTail(items: T[]): void {
    const old: T[] = this.items;
    const common: number = Math.min(old.length, items.length);
    let prefixMatch: boolean = common > 0;
    for (let i: number = 0; i < common; i++) {
      if (old[i] !== items[i]) {
        prefixMatch = false;
        break;
      }
    }
    this.items = items;
    if (prefixMatch && items.length > old.length) {
      const op: DataOperation = {
        type: DataOperationType.ADD,
        index: old.length,
        count: items.length - old.length
      };
      for (let i: number = 0; i < this.listeners.length; i++) {
        this.listeners[i].onDatasetChange([op]);
      }
      return;
    }
    if (prefixMatch && items.length < old.length) {
      const op: DataOperation = {
        type: DataOperationType.DELETE,
        index: items.length,
        count: old.length - items.length
      };
      for (let i: number = 0; i < this.listeners.length; i++) {
        this.listeners[i].onDatasetChange([op]);
      }
      return;
    }
    if (prefixMatch && items.length === old.length) {
      return;
    }
    for (let i: number = 0; i < this.listeners.length; i++) {
      this.listeners[i].onDataReloaded();
    }
  }
}
