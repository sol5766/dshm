import { url } from '@kit.ArkTS';
import { getArray, getBoolean, getField, getNumber, getRecord, getString, parseJson } from 'connection';
import { EVENT_DELIVERABLES_PRESENTED, EVENT_TOOL_CALL, EVENT_TOOL_RESULT } from 'dshcompat';
import { desktopFileName } from './DesktopArtifacts';

interface ReplyProducedPath {
  path: string;
  argument: string;
}

interface ReplyToolCall {
  sequence: number;
  argument: string;
}

interface ReplyToolResult {
  callId: string;
  sequence: number;
  metadata?: Object;
}

interface ReplyFileTurn {
  calls: Map<string, ReplyToolCall>;
  results: Map<number, ReplyToolResult>;
  presented: Set<string>;
}

const WINDOWS_DRIVE: RegExp = new RegExp('^[a-z]:[/\\\\]', 'i');
const HTTP_PREFIX: RegExp = new RegExp('^https?:', 'i');

function absolutePath(path: string): boolean {
  return path.startsWith('/') || path.startsWith('\\\\') || WINDOWS_DRIVE.test(path);
}

function declaredPath(path?: string): string {
  return path !== undefined && path.trim().length > 0 ? path : '';
}

function editorMutation(args?: Object): string {
  const path = declaredPath(getString(args, 'path'));
  if (!path) { return ''; }
  switch (getString(args, 'command')) {
    case 'create':
      return getString(args, 'file_text') !== undefined ? path : '';
    case 'str_replace':
      return (getString(args, 'old_str') ?? '').length > 0 &&
        (getField(args, 'new_str') === undefined || getString(args, 'new_str') !== undefined) ? path : '';
    case 'insert': {
      const line = getNumber(args, 'insert_line') ?? -1;
      return Number.isInteger(line) && line >= 0 && getString(args, 'new_str') !== undefined ? path : '';
    }
    default:
      return '';
  }
}

function mutationArgument(data?: Object): string {
  const name = getString(data, 'name');
  if (name !== 'write' && name !== 'edit' && name !== 'str_replace_editor') { return ''; }
  const args = parseJson(getString(data, 'arguments') ?? '');
  if (name === 'str_replace_editor') { return editorMutation(args); }
  const path = declaredPath(getString(args, 'file_path'));
  if (name === 'write') { return getString(args, 'content') !== undefined ? path : ''; }
  const before = getString(args, 'old_string') ?? '';
  const after = getString(args, 'new_string');
  return before.length > 0 && after !== undefined && after !== before &&
    (getField(args, 'replace_all') === undefined || getBoolean(args, 'replace_all') !== undefined) ? path : '';
}

function mutationResult(argument: string, metadata?: Object): string {
  if (getField(metadata, 'path') === undefined) { return argument; }
  const path = getString(metadata, 'path') ?? '';
  return absolutePath(path) ? path : absolutePath(argument) ? argument : '';
}

/** A literal code URL takes precedence over a turn-scoped file mention. */
export function desktopInlineCodeHttpUrl(value: string): string {
  if (value.trim() !== value || !HTTP_PREFIX.test(value)) { return ''; }
  try {
    const target = url.URL.parseURL(value);
    return target.protocol === 'http:' || target.protocol === 'https:' ? value : '';
  } catch (_) {
    return '';
  }
}

/** Index exact paths, basenames and literal mutation arguments with one shared ambiguity rule. */
export class DesktopReplyFileVocabulary {
  readonly key: string;
  private readonly paths: Map<string, string> = new Map();

  constructor(files: ReplyProducedPath[]) {
    this.key = JSON.stringify(files);
    for (const file of files) {
      this.add(file.path, file.path);
      this.add(desktopFileName(file.path), file.path);
      this.add(file.argument, file.path);
    }
  }

  private add(token: string, path: string): void {
    if (!token) { return; }
    const previous = this.paths.get(token);
    this.paths.set(token, previous === undefined || previous === path ? path : '');
  }

  resolve(token: string): string {
    return this.paths.get(token) ?? '';
  }
}

/** Retain recorded mutations and results independently, including when history pages arrive out of order. */
export class DesktopReplyFileMentions {
  private readonly turns: Map<number, ReplyFileTurn> = new Map();

  clear(): void {
    this.turns.clear();
  }

  observe(event?: Object): void {
    const type = getString(event, 'type');
    if (type !== EVENT_TOOL_CALL && type !== EVENT_TOOL_RESULT && type !== EVENT_DELIVERABLES_PRESENTED) { return; }
    if (type === EVENT_TOOL_RESULT && getString(event, 'surfaceOp') !== 'append') { return; }
    const data = getRecord(event, 'data');
    const turn = getNumber(data, 'turn') ?? -1;
    const sequence = getNumber(event, 'seq') ?? -1;
    if (!Number.isSafeInteger(turn) || turn <= 0 || !Number.isSafeInteger(sequence) || sequence < 0) { return; }
    const state: ReplyFileTurn = this.turns.get(turn) ?? { calls: new Map<string, ReplyToolCall>(),
      results: new Map<number, ReplyToolResult>(), presented: new Set<string>() };
    if (type === EVENT_TOOL_CALL) {
      const callId = getString(data, 'callId') ?? '';
      if (!callId || (state.calls.get(callId)?.sequence ?? -1) >= sequence) { return; }
      state.calls.set(callId, { sequence: sequence, argument: mutationArgument(data) });
    } else if (type === EVENT_TOOL_RESULT) {
      const message = getRecord(data, 'message');
      const callId = getString(getRecord(message, 'source'), 'callId') ?? '';
      if (message === undefined || !callId || getBoolean(message, 'isError') === true) { return; }
      state.results.set(sequence, { callId: callId, sequence: sequence, metadata: getRecord(data, 'meta') });
    } else {
      for (const file of getArray(data, 'files') ?? []) {
        const path = declaredPath(getString(file, 'path'));
        if (path && (getField(file, 'description') === undefined || getString(file, 'description') !== undefined)) {
          state.presented.add(path);
        }
      }
    }
    this.turns.set(turn, state);
  }

  forTurn(turn: number): DesktopReplyFileVocabulary | undefined {
    const state = this.turns.get(turn);
    if (state === undefined) { return undefined; }
    const files: ReplyProducedPath[] = [];
    const results = Array.from(state.results.values()).sort((a: ReplyToolResult, b: ReplyToolResult): number =>
      a.sequence - b.sequence);
    for (const result of results) {
      const call = state.calls.get(result.callId);
      if (call === undefined || call.sequence >= result.sequence || !call.argument) { continue; }
      const path = mutationResult(call.argument, result.metadata);
      if (path) { files.push({ path: path, argument: path === call.argument ? '' : call.argument }); }
    }
    for (const path of state.presented) { files.push({ path: path, argument: '' }); }
    return files.length > 0 ? new DesktopReplyFileVocabulary(files) : undefined;
  }
}
