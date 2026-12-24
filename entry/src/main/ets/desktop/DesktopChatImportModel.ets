import { getArray, getBoolean, getField, getNumber, getRecord, getString, isStringArray, parseJson } from 'connection';

export interface DesktopChatImportLimits {
  maxUploadBytes: number;
  maxSessions: number;
  account: boolean;
}

export interface DesktopChatImportProgress {
  phase: string;
  /** downloading 使用字节，importing 使用会话数。total 为 0 时不显示百分比。 */
  done: number;
  total: number;
}

/** 只保留界面需要的计数、复用时间和固定错误类别。 */
export interface DesktopChatImportOutcome {
  ok: boolean;
  reason: string;
  imported: number;
  skipped: number;
  conversationCount: number;
  omittedByLimit: number;
  reusedExportAt?: number;
}

const IMPORT_FAILURES: string[] = [
  'too-large', 'unreadable-archive', 'missing-manifest', 'missing-index', 'unsupported-version',
  'no-conversations', 'workspace-not-found', 'busy', 'signed-out', 'no-chat-account',
  'account-request-failed', 'export-failed', 'export-timeout', 'download-failed', 'staging-failed'
];

function count(row: Object | undefined, key: string): number | undefined {
  const value = getNumber(row, key);
  return value !== undefined && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

/** 只有 owner 的 limits 成功回执能开启导入，不用本地默认值代替访问检查。 */
export function desktopChatImportLimits(value?: Object): DesktopChatImportLimits | undefined {
  const maxUploadBytes = count(value, 'maxUploadBytes');
  const maxSessions = count(value, 'maxSessions');
  const account = getBoolean(value, 'account');
  if (!maxUploadBytes || !maxSessions || account === undefined) { return undefined; }
  return { maxUploadBytes: maxUploadBytes, maxSessions: maxSessions, account: account };
}

function validSkip(row: Object): boolean {
  return getString(row, 'conversationId') !== undefined && getString(row, 'reason') !== undefined &&
    (getField(row, 'title') === null || getString(row, 'title') !== undefined);
}

function readOutcome(row: Object | undefined, workspaceId?: string, workspacePath?: string): DesktopChatImportOutcome | undefined {
  const ok = getBoolean(row, 'ok');
  if (ok === false) {
    const error = getRecord(row, 'error');
    const reason = getString(error, 'reason');
    if (!reason || !IMPORT_FAILURES.includes(reason) || getString(error, 'message') === undefined) { return undefined; }
    return { ok: false, reason: reason, imported: 0, skipped: 0, conversationCount: 0, omittedByLimit: 0 };
  }
  if (ok !== true) { return undefined; }
  const value = getRecord(row, 'value');
  const target = getString(value, 'workspaceId');
  const path = getString(value, 'workspacePath');
  if (!target || (workspaceId !== undefined && target !== workspaceId) ||
    !path || (workspacePath !== undefined && path !== workspacePath)) {
    return undefined;
  }
  const sessionIds = getArray(value, 'sessionIds');
  const skipped = getArray(value, 'skipped');
  const conversations = count(value, 'conversationCount');
  const omitted = count(value, 'omittedByLimit');
  // rc.4 importer.ts 遇到跳过项会继续尝试更旧的会话。进度 total 只限制成功数，不能用它推算跳过数。
  if (!sessionIds || !skipped || !conversations || omitted === undefined ||
    conversations - omitted !== sessionIds.length + skipped.length || !isStringArray(sessionIds) ||
    !skipped.every(validSkip)) { return undefined; }
  const result: DesktopChatImportOutcome = {
    ok: true, reason: '', imported: sessionIds.length, skipped: skipped.length,
    conversationCount: conversations, omittedByLimit: omitted
  };
  if (getField(row, 'reusedExportAt') !== undefined) {
    const stamp = count(row, 'reusedExportAt');
    if (stamp === undefined || stamp > 8640000000000000) { return undefined; }
    result.reusedExportAt = stamp;
  }
  return result;
}

function readProgress(row: Object, kind: string): DesktopChatImportProgress | undefined {
  if (kind === 'export') {
    const state = getString(row, 'state');
    if (state !== 'requesting' && state !== 'waiting') { return undefined; }
    return { phase: state, done: 0, total: 0 };
  }
  if (kind !== 'download' && kind !== 'progress') { return undefined; }
  const download = kind === 'download';
  const done = count(row, download ? 'received' : 'done');
  const total = download && getField(row, 'total') === null ? 0 : count(row, 'total');
  if (done === undefined || total === undefined || (total === 0 && !download) || (total > 0 && done > total)) {
    return undefined;
  }
  return { phase: download ? 'downloading' : 'importing', done: done, total: total };
}

function follows(current: DesktopChatImportProgress, next: DesktopChatImportProgress): boolean {
  if (current.phase === next.phase) {
    return next.done >= current.done && (current.total === 0 || current.total === next.total);
  }
  if (current.phase === 'importing' || next.phase === 'requesting') { return false; }
  return current.phase !== 'downloading' || next.phase === 'importing';
}

/**
 * 每次 POST 独立接收 rc.4 的逐行响应。Host 可能已经写入部分会话，断流和坏行都不能触发重试。
 * 传输层负责流式分行、字节上限与取消，此处只处理单行，不持有归档、会话 ID 列表或错误原文。
 */
export class DesktopChatImportReader {
  private readonly workspaceId?: string;
  private readonly workspacePath?: string;
  private ended: boolean = false;
  private outcome?: DesktopChatImportOutcome;
  progress?: DesktopChatImportProgress;

  constructor(workspaceId?: string, workspacePath?: string) {
    this.workspaceId = workspaceId;
    this.workspacePath = workspacePath;
  }

  take(line: string): boolean {
    if (this.ended) { return false; }
    if (this.outcome !== undefined || line.length > 8 * 1024 * 1024 || line.includes('\n')) {
      return this.reject();
    }
    const row = parseJson(line);
    const kind = getString(row, 'type');
    if (row === undefined || !kind) { return this.reject(); }
    if (kind === 'outcome') {
      this.outcome = readOutcome(getRecord(row, 'outcome'), this.workspaceId, this.workspacePath);
      this.progress = undefined;
      if (this.outcome === undefined) { return this.reject(); }
      return true;
    }
    const next = readProgress(row, kind);
    if (next === undefined || (this.progress !== undefined && !follows(this.progress, next))) {
      return this.reject();
    }
    this.progress = next;
    return true;
  }

  finish(): DesktopChatImportOutcome | undefined {
    this.ended = true;
    this.progress = undefined;
    return this.outcome;
  }

  private reject(): boolean {
    this.outcome = undefined;
    this.finish();
    return false;
  }
}
