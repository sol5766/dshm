/**
 * 任务页子智能体花名册：从会话列表投影推导子智能体行与状态。
 *
 * 纯逻辑、零依赖：不引用 ArkUI、连接层或宿主客户端，因此可用测试数据
 * （tools/check-layout-fixtures.mjs 的 fixture）在主机端直接执行校验，
 * 不必通过模型生成真实子智能体。
 *
 * 事实基线：
 *   - 父会话 `projections.values.subagentCatalog` 是委派花名册（id/label/name/mode/createdAt）；
 *   - 子会话列表项提供 `running`、`subagentTiming`（settledMs/active/lastTurnCompleted/lastTurnEndedAt）
 *     与 `tokenUsage`；
 *   - 子会话自身也可能带 `subagentCatalog`（嵌套委派）。
 */

/** 父会话投影里的子智能体目录项 */
export interface SubagentCatalogEntry {
  /** 子会话 id */
  id: string;
  /** 显示标签（Host 的 label，可能为空） */
  label: string;
  /** 子智能体名称（continuable/external 才有，可能为空） */
  name: string;
  /** 模式：one-shot / continuable / external / unknown */
  mode: string;
  /** 创建时间（毫秒时间戳） */
  createdAt: number;
}

/** 子智能体会话的运行计时投影（`projections.values.subagentTiming`） */
export interface SubagentTiming {
  /** 已结算的活动时长（毫秒） */
  settledMs: number;
  /** 当前/最近一段活动起点（毫秒时间戳；hasActive=false 时无意义） */
  activeSince: number;
  /** 当前/最近一段活动终点（毫秒时间戳；运行时为最近观测值） */
  activeThrough: number;
  /** 是否存在 active 段 */
  hasActive: boolean;
  /** 最近一次轮次是否正常完成 */
  lastTurnCompleted: boolean;
  /** 最近一次轮次结束时间（毫秒时间戳） */
  lastTurnEndedAt: number;
}

/** 花名册推导所需的最小会话项形状（SessionListItem 继承它） */
export interface RosterSession {
  id: string;
  title: string;
  cwd: string;
  updatedAt: number;
  createdAt: number;
  running: boolean;
  parentSessionId: string;
  origin: string;
  subagentCatalog: SubagentCatalogEntry[];
  subagentTiming: SubagentTiming;
  /** 会话累计 token 用量（四桶之和；缺失为 0） */
  tokenTotal: number;
}

/** 子智能体行的运行状态 */
export enum SubagentRowState {
  RUNNING = 'running',
  DONE = 'done',
  IDLE = 'idle'
}

/** 任务页子智能体行（已合并目录与子会话事实） */
export interface SubagentRosterRow {
  id: string;
  title: string;
  name: string;
  mode: string;
  parentId: string;
  parentTitle: string;
  depth: number;
  state: SubagentRowState;
  durationMs: number;
  tokensTotal: number;
  createdAt: number;
}

export interface SubagentRosterResult {
  rows: SubagentRosterRow[];
  runningCount: number;
  historyCount: number;
}

/** 子智能体委派模式的中文短标签（未知模式保留原值）。 */
export function subagentModeLabel(mode: string): string {
  if (mode === 'one-shot') {
    return '一次性任务';
  }
  if (mode === 'continuable') {
    return '可持续会话';
  }
  if (mode === 'external') {
    return '外部任务';
  }
  if (mode === 'unknown') {
    return '子智能体';
  }
  return mode.length > 0 ? mode : '子智能体';
}

/** 子智能体活动时长短标签（空/非正数返回空串，不占位） */
export function subagentDurationLabel(ms: number): string {
  if (ms <= 0) {
    return '';
  }
  const totalSeconds: number = Math.floor(ms / 1000);
  if (totalSeconds < 60) {
    return `${totalSeconds} 秒`;
  }
  const totalMinutes: number = Math.floor(totalSeconds / 60);
  if (totalMinutes < 60) {
    const seconds: number = totalSeconds % 60;
    return seconds > 0 ? `${totalMinutes} 分 ${seconds} 秒` : `${totalMinutes} 分钟`;
  }
  const hours: number = Math.floor(totalMinutes / 60);
  const minutes: number = totalMinutes % 60;
  return minutes > 0 ? `${hours} 小时 ${minutes} 分` : `${hours} 小时`;
}

/** 子智能体 token 用量短标签（0 返回空串） */
export function subagentTokensLabel(tokens: number): string {
  if (tokens <= 0) {
    return '';
  }
  if (tokens < 1000) {
    return `${tokens} tokens`;
  }
  if (tokens < 1000000) {
    return `${(tokens / 1000).toFixed(1)}k tokens`;
  }
  return `${(tokens / 1000000).toFixed(1)}M tokens`;
}

/** 子智能体次级信息行：时长 · 用量（空项省略；任务页只保留最关键的信息） */
export function subagentMetaLabel(durationMs: number, tokens: number): string {
  const parts: string[] = [];
  const duration: string = subagentDurationLabel(durationMs);
  if (duration.length > 0) {
    parts.push(duration);
  }
  const usage: string = subagentTokensLabel(tokens);
  if (usage.length > 0) {
    parts.push(usage);
  }
  return parts.join(' · ');
}

function emptyTiming(): SubagentTiming {
  return {
    settledMs: 0, activeSince: 0, activeThrough: 0,
    hasActive: false, lastTurnCompleted: false, lastTurnEndedAt: 0
  };
}

function isSubagent(item: RosterSession): boolean {
  return item.origin === 'subagent' || item.parentSessionId.length > 0;
}

function lastPathSegment(path: string): string {
  if (path.length === 0) {
    return '';
  }
  let end: number = path.length;
  while (end > 0 && (path.charAt(end - 1) === '/' || path.charAt(end - 1) === '\\')) {
    end--;
  }
  let start: number = end;
  while (start > 0) {
    const ch: string = path.charAt(start - 1);
    if (ch === '/' || ch === '\\') {
      break;
    }
    start--;
  }
  return path.substring(start, end);
}

function sessionTitle(item: RosterSession): string {
  if (item.title.trim().length > 0) {
    return item.title;
  }
  const base: string = lastPathSegment(item.cwd);
  return base.length > 0 ? base : item.id;
}

function catalogTitle(entry: SubagentCatalogEntry, child: RosterSession | undefined): string {
  if (entry.label.length > 0) {
    return entry.label;
  }
  if (entry.name.length > 0) {
    return entry.name;
  }
  if (child !== undefined) {
    return sessionTitle(child);
  }
  return entry.id;
}

function findSession(sessions: RosterSession[], id: string): RosterSession | undefined {
  for (let i = 0; i < sessions.length; i++) {
    if (sessions[i].id === id) {
      return sessions[i];
    }
  }
  return undefined;
}

function stateOf(item: RosterSession | undefined): SubagentRowState {
  if (item !== undefined && item.running) {
    return SubagentRowState.RUNNING;
  }
  if (item !== undefined && item.subagentTiming.lastTurnCompleted) {
    return SubagentRowState.DONE;
  }
  return SubagentRowState.IDLE;
}

/**
 * 子智能体活动时长：有 active 段时累加已结算段与当前段（运行时算到 nowMs），
 * 没有 active 段时退回 settledMs。公式与上游 `activityDuration` 一致。
 */
export function subagentDurationMs(timing: SubagentTiming, running: boolean, nowMs: number): number {
  if (!timing.hasActive) {
    return timing.settledMs > 0 ? timing.settledMs : 0;
  }
  const end: number = running ? nowMs : timing.activeThrough;
  const span: number = end - timing.activeSince;
  return timing.settledMs + (span > 0 ? span : 0);
}

function stateRank(state: SubagentRowState): number {
  if (state === SubagentRowState.RUNNING) {
    return 0;
  }
  if (state === SubagentRowState.DONE) {
    return 1;
  }
  return 2;
}

function containsId(seen: string[], id: string): boolean {
  for (let i = 0; i < seen.length; i++) {
    if (seen[i] === id) {
      return true;
    }
  }
  return false;
}

function addCatalogRows(rows: SubagentRosterRow[], seen: string[], sessions: RosterSession[],
  parent: RosterSession, parentTitle: string, depth: number, nowMs: number): void {
  for (let i = 0; i < parent.subagentCatalog.length; i++) {
    const entry: SubagentCatalogEntry = parent.subagentCatalog[i];
    if (containsId(seen, entry.id)) {
      continue;
    }
    seen.push(entry.id);
    const child: RosterSession | undefined = findSession(sessions, entry.id);
    const state: SubagentRowState = stateOf(child);
    const title: string = catalogTitle(entry, child);
    const timing: SubagentTiming = child === undefined ? emptyTiming() : child.subagentTiming;
    const row: SubagentRosterRow = {
      id: entry.id,
      title: title,
      name: entry.name,
      mode: entry.mode,
      parentId: parent.id,
      parentTitle: parentTitle,
      depth: depth,
      state: state,
      durationMs: subagentDurationMs(timing, state === SubagentRowState.RUNNING, nowMs),
      tokensTotal: child === undefined ? 0 : child.tokenTotal,
      createdAt: entry.createdAt
    };
    rows.push(row);
    if (entry.mode !== 'external' && child !== undefined && child.subagentCatalog.length > 0) {
      addCatalogRows(rows, seen, sessions, child, title, depth + 1, nowMs);
    }
  }
}

function sortRows(rows: SubagentRosterRow[]): void {
  rows.sort((a: SubagentRosterRow, b: SubagentRosterRow): number => {
    const rankDiff: number = stateRank(a.state) - stateRank(b.state);
    if (rankDiff !== 0) {
      return rankDiff;
    }
    if (a.createdAt !== b.createdAt) {
      return b.createdAt - a.createdAt;
    }
    return a.id < b.id ? -1 : (a.id > b.id ? 1 : 0);
  });
}

/**
 * 推导任务页子智能体花名册。
 *
 * @param mainRunning 运行中的主会话（含因 follow 运行态兜底纳入的选中会话）
 * @param sessions 会话列表全量
 * @param nowMs 当前时间（计算运行中时长用；测试可注入固定值）
 */
export function buildSubagentRoster(mainRunning: RosterSession[], sessions: RosterSession[],
  nowMs: number): SubagentRosterResult {
  const rows: SubagentRosterRow[] = [];
  const seen: string[] = [];
  for (let i = 0; i < mainRunning.length; i++) {
    const parent: RosterSession = mainRunning[i];
    addCatalogRows(rows, seen, sessions, parent, sessionTitle(parent), 0, nowMs);
  }
  // 目录尚未追上的最新委派（或父会话未在运行集里）仍需要显示运行中的子会话。
  for (let i = 0; i < sessions.length; i++) {
    const item: RosterSession = sessions[i];
    if (!item.running || !isSubagent(item) || containsId(seen, item.id)) {
      continue;
    }
    seen.push(item.id);
    let parentTitle: string = '上级会话';
    const parent: RosterSession | undefined = findSession(sessions, item.parentSessionId);
    if (parent !== undefined) {
      parentTitle = sessionTitle(parent);
    }
    rows.push({
      id: item.id,
      title: sessionTitle(item),
      name: '',
      mode: '',
      parentId: item.parentSessionId,
      parentTitle: parentTitle,
      depth: 0,
      state: SubagentRowState.RUNNING,
      durationMs: subagentDurationMs(item.subagentTiming, true, nowMs),
      tokensTotal: item.tokenTotal,
      createdAt: item.createdAt
    });
  }
  sortRows(rows);
  let runningCount: number = 0;
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].state === SubagentRowState.RUNNING) {
      runningCount++;
    }
  }
  return { rows: rows, runningCount: runningCount, historyCount: rows.length - runningCount };
}
