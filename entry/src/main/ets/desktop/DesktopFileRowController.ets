import { getArray, getBoolean, getString, isRecord, parseJson, randomUuid } from 'connection';
import { desktopOriginalFileActionPath } from './DesktopFileContextModel';
import type { DesktopFileRowUiItem, DesktopFileRowUiSnapshot } from './DesktopFilesPane';

/**
 * R265：原版文件树行内动作的父级协调（纯数据 + 小状态机，不碰 UI / WebView）。
 *
 * 约定（与 FilePane 代理、Native `DesktopFileRowActionProtocol` 同口径）：
 * · 目标行绑定 `{owner, pane, session, root, path(relative), absolute, serial}`，再叠加捕获时的
 *   宿主 / 权限代数；`path` 保持 FilePane 的原始相对路径（快照 / invoke 按它逐字匹配），
 *   `absolute` 是沿用原版文件树归一口径得到的绝对路径（发给隐藏探针做 lease）。
 * · lease 只在目标行真实出现且探针文档已就绪时分配一条；取消 / 换目标即作废旧 lease；
 * · invoke 单飞（同一 lease 上已有在途请求时不再发第二条），结果按 requestId 精确匹配；
 * · 事件 / 结果里的会话或 lease 对不上当前绑定就丢弃（晚到结果绝不回写）。
 */
export const DESKTOP_FILE_ROW_PROTOCOL_KIND: string = 'dshm-file-row-v1';
const DESKTOP_FILE_ROW_MAX_ACTIONS: number = 4;
const DESKTOP_FILE_ROW_MAX_ID: number = 128;
const DESKTOP_FILE_ROW_MAX_LABEL: number = 200;
const DESKTOP_FILE_ROW_MAX_ERROR: number = 400;

/** Immutable target binding captured when FilePane reports a real row. */
export interface DesktopFileRowTarget {
  index: number;
  tabId: string;
  owner: string;
  pane: string;
  session: string;
  root: string;
  /** FilePane relative row path (verbatim; snapshot.path / invoke match it). */
  path: string;
  /** Normalized absolute path sent to the original probe as the lease target. */
  absolute: string;
  serial: number;
  permission: number;
  host: string;
}

/** Parsed original probe envelope (canonical raw JSON from Native validator). */
export interface DesktopFileRowEvent {
  event: string;
  session: string;
  lease: string;
  request: string;
  ok: boolean;
  error: string;
  rows: DesktopFileRowUiItem[];
}

/** Existing original file-tree path normalization (`desktopOriginalFileActionPath`) + root trim. */
export function desktopFileRowRootPath(root: string): string {
  const base: string = desktopOriginalFileActionPath(root, '.');
  if (base.length === 0) { return ''; }
  const trimmed: string = base.replace(/\/+$/, '');
  if (trimmed.length === 0) { return '/'; }
  return trimmed.endsWith(':') ? trimmed + '/' : trimmed;
}

/** Relative / Windows / duplicate-slash path → absolute normalized path inside the dock root. */
export function desktopFileRowPath(root: string, path: string): string {
  const joined: string = desktopOriginalFileActionPath(root, path);
  if (joined.length === 0) { return ''; }
  let normalized: string = joined.replace(/\/+/g, '/');
  if (normalized.length > 1 && normalized.endsWith('/')) {
    normalized = normalized.replace(/\/+$/, '');
  }
  return normalized;
}

function desktopFileRowCleanId(value: string): boolean {
  return value.length > 0 && value.length <= DESKTOP_FILE_ROW_MAX_ID && !/[\u0000-\u001f\u007f]/.test(value);
}

function desktopFileRowParseRows(record: Object): DesktopFileRowUiItem[] {
  const rawRows: Object[] = getArray(record, 'rows') ?? [];
  const rows: DesktopFileRowUiItem[] = [];
  const limit: number = Math.min(rawRows.length, DESKTOP_FILE_ROW_MAX_ACTIONS);
  for (let i = 0; i < limit; i++) {
    const item: Object = rawRows[i];
    if (!isRecord(item)) { continue; }
    // Page rows carry { id: "row-N", actionId: "<stable action id>", label, iconData }.
    // FilePane's snapshot row `id` is the action id sent back through onFileRowInvoke.
    const actionId: string = getString(item, 'actionId') ?? getString(item, 'id') ?? '';
    const label: string = getString(item, 'label') ?? '';
    const iconData: string = getString(item, 'iconData') ?? '';
    if (!desktopFileRowCleanId(actionId) || label.length === 0 || label.length > DESKTOP_FILE_ROW_MAX_LABEL) {
      continue;
    }
    if (rows.some((row: DesktopFileRowUiItem): boolean => row.id === actionId)) { continue; }
    const row: DesktopFileRowUiItem = { id: actionId, label: label, iconData: iconData };
    const hover: string | undefined = getString(item, 'hoverIconData');
    if (hover !== undefined && hover.length > 0) { row.hoverIconData = hover; }
    rows.push(row);
  }
  return rows;
}

/** Parse the canonical raw JSON forwarded by `onFileRowEvent`; malformed / unknown envelopes fail closed. */
export function desktopFileRowParseEvent(raw: string): DesktopFileRowEvent | undefined {
  if (raw.length === 0 || raw.length > 65536) { return undefined; }
  const parsed: Object | undefined = parseJson(raw);
  if (parsed === undefined || !isRecord(parsed)) { return undefined; }
  if (getString(parsed, 'kind') !== DESKTOP_FILE_ROW_PROTOCOL_KIND) { return undefined; }
  const event: string = getString(parsed, 'event') ?? '';
  if (event !== 'ready' && event !== 'rows' && event !== 'result') { return undefined; }
  const session: string = getString(parsed, 'sessionId') ?? '';
  const lease: string = getString(parsed, 'leaseId') ?? '';
  if (!desktopFileRowCleanId(session)) { return undefined; }
  if (event !== 'ready' && !desktopFileRowCleanId(lease)) { return undefined; }
  let request: string = '';
  let ok: boolean = false;
  let error: string = '';
  if (event === 'result') {
    request = getString(parsed, 'requestId') ?? '';
    if (!desktopFileRowCleanId(request)) { return undefined; }
    ok = getBoolean(parsed, 'ok') === true;
    const rawError: string = getString(parsed, 'error') ?? '';
    error = rawError.length > DESKTOP_FILE_ROW_MAX_ERROR ? rawError.slice(0, DESKTOP_FILE_ROW_MAX_ERROR) : rawError;
  }
  const rows: DesktopFileRowUiItem[] = event === 'rows' ? desktopFileRowParseRows(parsed) : [];
  return { event: event, session: session, lease: lease, request: request, ok: ok, error: error, rows: rows };
}

export function desktopFileRowSameTarget(left: DesktopFileRowTarget | undefined,
  right: DesktopFileRowTarget | undefined): boolean {
  if (left === undefined || right === undefined) { return left === right; }
  return left.index === right.index && left.tabId === right.tabId && left.owner === right.owner &&
    left.pane === right.pane && left.session === right.session && left.root === right.root &&
    left.path === right.path && left.absolute === right.absolute && left.serial === right.serial &&
    left.permission === right.permission && left.host === right.host;
}

export function desktopFileRowSameSnapshot(left: DesktopFileRowUiSnapshot | undefined,
  right: DesktopFileRowUiSnapshot | undefined): boolean {
  if (left === undefined || right === undefined) { return left === right; }
  if (left.path !== right.path || left.serial !== right.serial || left.rows.length !== right.rows.length) {
    return false;
  }
  for (let i = 0; i < left.rows.length; i++) {
    const a: DesktopFileRowUiItem = left.rows[i];
    const b: DesktopFileRowUiItem = right.rows[i];
    if (a.id !== b.id || a.label !== b.label || a.iconData !== b.iconData || a.hoverIconData !== b.hoverIconData) {
      return false;
    }
  }
  return true;
}

/** Small typed lease / invoke state machine owned by DesktopWorkspace (never bundles UI state). */
export class DesktopFileRowController {
  private current?: DesktopFileRowTarget = undefined;
  private leaseId: string = '';
  private readySession: string = '';
  private requestId: string = '';
  private requestAction: string = '';
  private sequence: number = 0;

  public target(): DesktopFileRowTarget | undefined { return this.current; }

  public hasLease(): boolean { return this.current !== undefined && this.leaseId.length > 0; }

  public invoking(): boolean { return this.requestId.length > 0; }

  public isReady(session: string): boolean { return session.length > 0 && this.readySession === session; }

  /** Document ready (or reloaded): old lease / invoke died with the previous document. */
  public acceptReady(session: string): void {
    this.readySession = session;
    this.leaseId = '';
    this.clearInvoke();
  }

  /** Bind a new target (or clear); the caller is responsible for canceling any prior lease first. */
  public setTarget(target: DesktopFileRowTarget | undefined): void {
    this.current = target;
    this.leaseId = '';
    this.clearInvoke();
  }

  /** Allocate a lease only for a live target on a ready document; one lease per target at a time. */
  public takeLeaseRequest(): string {
    const target: DesktopFileRowTarget | undefined = this.current;
    if (target === undefined || !this.isReady(target.session) || this.leaseId.length > 0) { return ''; }
    this.sequence += 1;
    this.leaseId = 'fr-' + String(this.sequence) + '-' + randomUuid();
    return '{"kind":"lease","leaseId":' + JSON.stringify(this.leaseId) +
      ',"sessionId":' + JSON.stringify(target.session) + ',"root":' + JSON.stringify(target.root) +
      ',"path":' + JSON.stringify(target.absolute) + ',"isDir":false}';
  }

  /** Take the cancel payload for the current lease (and drop any in-flight invoke expectation). */
  public takeCancelRequest(): string {
    const target: DesktopFileRowTarget | undefined = this.current;
    const lease: string = this.leaseId;
    this.leaseId = '';
    this.clearInvoke();
    if (target === undefined || lease.length === 0) { return ''; }
    return '{"kind":"cancel","leaseId":' + JSON.stringify(lease) +
      ',"sessionId":' + JSON.stringify(target.session) + ',"root":' + JSON.stringify(target.root) +
      ',"path":"","isDir":false}';
  }

  /** Single-flight invoke: rejects a second click while one request for this lease is still in flight. */
  public takeInvokeRequest(actionId: string): string {
    const target: DesktopFileRowTarget | undefined = this.current;
    if (target === undefined || this.leaseId.length === 0 || this.requestId.length > 0 ||
      !desktopFileRowCleanId(actionId)) {
      return '';
    }
    this.sequence += 1;
    this.requestId = 'fq-' + String(this.sequence) + '-' + randomUuid();
    this.requestAction = actionId;
    return '{"leaseId":' + JSON.stringify(this.leaseId) + ',"requestId":' + JSON.stringify(this.requestId) +
      ',"actionId":' + JSON.stringify(actionId) + '}';
  }

  /** Settle the in-flight invoke only when requestId matches; returns the action id ('' for late results). */
  public settleInvoke(requestId: string): string {
    if (requestId.length === 0 || requestId !== this.requestId) { return ''; }
    const action: string = this.requestAction;
    this.clearInvoke();
    return action;
  }

  public sameLease(session: string, lease: string): boolean {
    return this.current !== undefined && this.leaseId.length > 0 && lease === this.leaseId &&
      this.current.session === session;
  }

  private clearInvoke(): void {
    this.requestId = '';
    this.requestAction = '';
  }
}