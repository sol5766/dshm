import { hilog } from '@kit.PerformanceAnalysisKit';
import { util } from '@kit.ArkTS';
import { getArray, getBoolean, getField, getNumber, getRecord, getString, isRecord, parseJson, stringifyJson } from 'connection';
import { AuthorityFileReader, AuthoritySessionHeader, AuthoritySessionSourceRead } from './AuthorityWorkspaceBinding';
import { desktopHideActionCardFences } from './DesktopActionCards';
import { DESKTOP_DIRECT_TRANSCRIPT_RECORD_LIMIT, DESKTOP_DIRECT_TRANSCRIPT_RECORD_TEXT_LIMIT,
  DesktopDirectWorkspaceMessage } from './DesktopDirectWorkspaceSeed';
import { validDirectToolResultMetadata } from './DirectToolResultMetadata';

export interface DirectSessionReadResult {
  messages: DesktopDirectWorkspaceMessage[];
  title: string;
  transcriptRecords?: Object[];
}

// Upper bound for one native session lease. The Worker passes only the positive
// remainder of its shared job deadline, never more than this cap.
const SESSION_READ_DEADLINE_MS: number = 500;
const MAX_SESSION_BYTES: number = 16 * 1024 * 1024;
const HISTORY_MESSAGE_COUNT: number = 50;
const MAX_VISIBLE_BODY_CHARS: number = 65536;
const MAX_HUMAN_SOURCE_COUNT: number = 192;
const V4_RAW: string = 'session.v4.jsonl';
const V4_ZSTD: string = V4_RAW + '.zstd';
const HEADER_FIELDS: Set<string> = new Set<string>(['type', 'version', 'id', 'cwd', 'createdAt',
  'isSeeded', 'delegationDepth', 'agentPreset']);
const REASONING_BLOCKS: Set<string> = new Set<string>(['reasoning', 'thinking', 'analysis',
  'reasoning-text', 'reasoning_text']);
const TRANSCRIPT_EVENTS: Set<string> = new Set<string>(['turn/start', 'turn/end', 'step/start', 'step/end',
  'user/message', 'assistant/message', 'tool/call', 'tool/result']);
const CONTEXT_ID: RegExp = new RegExp('^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$');
const CONTEXT_TEXT_LIMIT: number = 8192;
const CLOCK_ZONE: RegExp = new RegExp('^(?:UTC|[A-Za-z][A-Za-z0-9_+-]*(?:/[A-Za-z][A-Za-z0-9_+-]*)+)$');
const CLOCK_TIMESTAMP: RegExp = new RegExp('^[0-9]{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12][0-9]|3[01])T' +
  '(?:[01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9][+-](?:0[0-9]|1[0-4]):[0-5][0-9]\\[([^\\]\\r\\n]{1,80})\\]$');
const CLOCK_ELAPSED: RegExp = new RegExp('^(?:unavailable|(?:[1-9][0-9]*d )?(?:(?:[1-9]|1[0-9]|2[0-3])h )?' +
  '(?:(?:[1-9]|[1-5][0-9])m )?(?:[0-9]|[1-5][0-9])s)$');
// Some calls also contribute question, plan, card or file-link rows outside the ordinary tool transcript.
const SPECIAL_TOOL_NAMES: Set<string> = new Set<string>(['ask_user', 'ask_user_question',
  'enter_plan_mode', 'exit_plan_mode', 'skill', 'timeline_tasks',
  'cordis_define', 'cordis_run', 'cordis_stop', 'cordis_undefine', 'write', 'edit', 'str_replace_editor']);
const TOOL_TOKEN: RegExp = new RegExp('^[A-Za-z0-9_.:-]{1,192}$');
const IGNORABLE_PLUGIN: RegExp = new RegExp('^plugin:[a-z0-9][a-z0-9._-]*(?:/[a-z0-9][a-z0-9._-]*)*$');

interface OrdinaryToolCall {
  index: number;
  id: string;
  name: string;
  args: string;
  sequence: number;
}

interface DirectTranscriptRecord {
  type: string;
  event: Object;
}

interface DirectHistoryWindow {
  first: number;
  proofFirst: number;
  cursor: number;
}

interface HistorySourceRange {
  first: number;
  last: number;
}

interface HistorySources {
  first: number;
  ranges: HistorySourceRange[];
}

interface CitedDirectUserEvent {
  type: string;
  seq: number;
  time: number;
  data: Object;
  surfaceOp: string;
  sourceEventSeqs: number[];
}

function admissibleRelative(path: string[]): boolean {
  if (path.length !== 4 || path[0] !== 'sessions' || (path[3] !== V4_RAW && path[3] !== V4_ZSTD)) {
    return false;
  }
  for (const segment of path) {
    if (!segment || segment === '.' || segment === '..' || segment.includes('/') || segment.includes('\\') ||
      segment.includes('\u0000')) {
      return false;
    }
  }
  return true;
}

function nonnegative(value: number | undefined): boolean {
  return value !== undefined && Number.isSafeInteger(value) && value >= 0 && (value !== 0 || 1 / value > 0);
}

/** V4 inherits the physical V2 source codec. The page selector only needs a validated minimum. */
function historySources(raw: Object[], sequence: number): HistorySources | undefined {
  if (raw.length === 0 || raw.length > MAX_HUMAN_SOURCE_COUNT) { return undefined; }
  const ranges: HistorySourceRange[] = [];
  const individual = new Set<number>();
  let hasRange: boolean = false;
  let ordered: boolean = true;
  let previousEnd: number = -1;
  let minimum: number = sequence;
  let count: number = 0;
  for (const item of raw) {
    let first: number;
    let last: number;
    if (typeof item === 'number') {
      if (individual.has(item)) { return undefined; }
      individual.add(item);
      first = item;
      last = item;
    } else {
      if (!Array.isArray(item) || item.length !== 2 ||
        typeof item[0] !== 'number' || typeof item[1] !== 'number') { return undefined; }
      hasRange = true;
      first = item[0];
      last = item[1];
    }
    if (!nonnegative(first) || !nonnegative(last) || first > last || last >= sequence) { return undefined; }
    ordered = ordered && first > previousEnd;
    previousEnd = last;
    minimum = Math.min(minimum, first);
    count += last - first + 1;
    if (count > sequence || count > MAX_HUMAN_SOURCE_COUNT) { return undefined; }
    ranges.push({ first: first, last: last });
  }
  return hasRange && !ordered ? undefined : { first: minimum, ranges: ranges };
}

function sessionLine(bytes: Uint8Array, decoder: util.TextDecoder, start: number, end: number): string {
  // A BOM belongs only at the start of a document and the durable session format rejects it there too.
  if (end - start >= 3 && bytes[start] === 239 && bytes[start + 1] === 187 && bytes[start + 2] === 191) { return ''; }
  return decoder.decodeToString(bytes.subarray(start, end));
}

/** Select exactly the desktop Host page. Earlier events only establish the containing turn's proof. */
function latestHistoryWindow(bytes: Uint8Array, decoder: util.TextDecoder,
  headerEnd: number): DirectHistoryWindow | undefined {
  let count: number = 0;
  let first: number | undefined;
  let cursor: number = -1;
  let end: number = bytes.length - 1;
  while (end > headerEnd) {
    const previous: number = bytes.lastIndexOf(10, end - 1);
    if (previous < headerEnd) { return undefined; }
    const event: Object | undefined = parseJson(sessionLine(bytes, decoder, previous + 1, end));
    const sequence: number | undefined = getNumber(event, 'seq');
    const type: string | undefined = getString(event, 'type');
    if (sequence === undefined || !nonnegative(sequence) || type === undefined) { return undefined; }
    if (cursor < 0) { cursor = sequence; }
    if (first === undefined && (type === 'user/message' || type === 'assistant/message') &&
      getString(event, 'surfaceOp') === 'append') {
      count++;
      if (count === HISTORY_MESSAGE_COUNT) {
        const raw: Object | undefined = getField(event, 'sourceEventSeqs');
        if (raw === undefined) {
          first = sequence;
        } else {
          const sources: Object[] | undefined = getArray(event, 'sourceEventSeqs');
          const decoded: HistorySources | undefined = sources === undefined ? undefined : historySources(sources, sequence);
          if (decoded === undefined) { return undefined; }
          first = decoded.first;
        }
      }
    }
    if (first !== undefined && sequence <= first && type === 'turn/start') {
      return { first: first, proofFirst: sequence, cursor: cursor };
    }
    end = previous;
  }
  return { first: first ?? 0, proofFirst: 0, cursor: cursor };
}

/** Admit citations only from an ordinary human append into events in its proven active turn. */
function citedUserEvent(event: Object, data: Object, sequence: number, turnStart: number): CitedDirectUserEvent | undefined {
  const raw: Object[] | undefined = getArray(event, 'sourceEventSeqs');
  const refs: HistorySources | undefined = raw === undefined ? undefined : historySources(raw, sequence);
  if (refs === undefined || refs.first < turnStart ||
    Object.keys(event).length !== 6) { return undefined; }
  const sources: number[] = [];
  for (const range of refs.ranges) {
    for (let current = range.first; current <= range.last; current++) { sources.push(current); }
  }
  return { type: 'user/message', seq: sequence, time: getNumber(event, 'time') ?? 0,
    data: data, surfaceOp: 'append', sourceEventSeqs: sources };
}

function validHeader(record: Object | undefined, id: string, cwd: string): boolean {
  if (record === undefined || !isRecord(record) || getString(record, 'type') !== 'session' ||
    getNumber(record, 'version') !== 4 || getString(record, 'id') !== id || getString(record, 'cwd') !== cwd ||
    getBoolean(record, 'isSeeded') !== false || getNumber(record, 'delegationDepth') !== 0 ||
    !nonnegative(getNumber(record, 'createdAt')) ||
    (getField(record, 'agentPreset') !== undefined && getString(record, 'agentPreset') === undefined)) {
    return false;
  }
  return Object.keys(record).every((key: string): boolean => HEADER_FIELDS.has(key));
}

// `collect` is true only for a row that will reach the visible history page. Every
// other row must still pass the same structural checks, but its displayed text is
// discarded, so the response never fences, trims or joins assistant bodies that the
// page cannot show. Returning '' keeps the accept/reject decision identical to a
// collected body, which the callers rely on.
function messageBody(message: Object | undefined, role: string, messageIds: Set<string>,
  collect: boolean, calls?: OrdinaryToolCall[]): string | undefined {
  const id: string | undefined = getString(message, 'id');
  const source: Object | undefined = getRecord(message, 'source');
  const kind: string | undefined = getString(source, 'kind');
  const blocks: Object[] | undefined = getArray(message, 'content');
  if (!id || messageIds.has(id) || getString(message, 'role') !== role || !kind || blocks === undefined) {
    return undefined;
  }
  if (role === 'assistant' && (kind !== 'model' || !getString(source, 'provider') || !getString(source, 'model'))) {
    return undefined;
  }
  if (role === 'system' && kind !== 'system-prompt') { return undefined; }
  if (role === 'user' && kind !== 'user' && kind !== 'runtime-context' && kind !== 'time-context') { return undefined; }
  if (role === 'tool' && kind !== 'tool') { return undefined; }
  const parts: string[] = [];
  for (let index = 0; index < blocks.length; index++) {
    const block: Object = blocks[index];
    const type: string | undefined = getString(block, 'type');
    const text: string | undefined = getString(block, 'text');
    if (type === 'tool-call' && calls !== undefined) {
      const call = readToolCall(block, index);
      if (call === undefined || calls.length >= DESKTOP_DIRECT_TRANSCRIPT_RECORD_LIMIT / 2) { return undefined; }
      calls.push(call);
      continue;
    }
    if (role === 'assistant' && type !== undefined && REASONING_BLOCKS.has(type) && text !== undefined) {
      continue;
    }
    if (type !== 'text' || text === undefined || (role === 'tool' && Object.keys(block).length !== 2)) {
      return undefined;
    }
    if (role === 'assistant') {
      if (collect) {
        const display: string = desktopHideActionCardFences(text);
        if (display.trim()) { parts.push(display); }
      }
    } else if (role === 'user' && kind === 'user') {
      if (collect) { parts.push(text); }
    }
  }
  messageIds.add(id);
  return collect ? parts.join('\n') : '';
}

function readToolCall(block: Object, index: number): OrdinaryToolCall | undefined {
  const id: string = getString(block, 'id') ?? '';
  const name: string = getString(block, 'name') ?? '';
  const args: string | undefined = getString(block, 'arguments');
  if (Object.keys(block).length !== 4 || !TOOL_TOKEN.test(id) || !TOOL_TOKEN.test(name) ||
    SPECIAL_TOOL_NAMES.has(name) || args === undefined || !isRecord(parseJson(args))) { return undefined; }
  return { index: index, id: id, name: name, args: args, sequence: -1 };
}

function compactStringRun(record: Object, field: string): boolean {
  const texts: Object[] | undefined = getArray(record, field);
  const gaps: Object[] | undefined = getArray(record, 'dt');
  const start: number | undefined = getNumber(record, 'time0');
  if (start === undefined || !nonnegative(start) || !nonnegative(getNumber(record, 'index')) ||
    texts === undefined || gaps === undefined || texts.length === 0 || gaps.length !== texts.length - 1 ||
    !texts.every((text: Object): boolean => typeof text === 'string')) {
    return false;
  }
  let time: number = start;
  for (const gap of gaps) {
    if (typeof gap !== 'number' || !Number.isSafeInteger(gap) || !nonnegative(time + gap)) { return false; }
    time += gap;
  }
  return true;
}

function ordinaryStream(data: Object, calls: OrdinaryToolCall[]): boolean {
  const stream: Object[] | undefined = getArray(data, 'stream');
  if (stream === undefined) { return false; }
  if (stream.length === 0) { return true; }
  const hasTools: boolean = calls.length > 0;
  const openedTools = hasTools ? new Set<number>() : undefined;
  const endedTools = hasTools ? new Set<number>() : undefined;
  let toolFinish: boolean = false;
  for (const record of stream) {
    const type: string | undefined = getString(record, 'type');
    if (type === 'text-chunks' || type === 'reasoning-chunks') {
      if (toolFinish || !compactStringRun(record, 'texts')) { return false; }
      continue;
    }
    if (type === 'tool-call-chunks') {
      const index: number = getNumber(record, 'index') ?? -1;
      const call = calls.find((item: OrdinaryToolCall): boolean => item.index === index);
      const name: Object | undefined = getField(record, 'name');
      if (toolFinish || call === undefined || openedTools?.has(index) !== true || endedTools?.has(index) !== false ||
        Object.keys(record).length !== (name === undefined ? 6 : 7) ||
        getString(record, 'id') !== call.id || (name !== undefined && name !== call.name) ||
        !compactStringRun(record, 'args')) { return false; }
      continue;
    }
    if (toolFinish || type !== 'chunk' || !nonnegative(getNumber(record, 'time'))) { return false; }
    const chunk: Object | undefined = getRecord(record, 'chunk');
    const kind: string | undefined = getString(chunk, 'type');
    if (kind === 'usage' || kind === 'finish') {
      if (kind === 'usage' ? getRecord(chunk, 'usage') === undefined :
        getString(getRecord(chunk, 'reason'), 'kind') !== (hasTools ? 'tool-calls' : 'stop')) {
        return false;
      }
      if (kind === 'finish' && hasTools) { toolFinish = true; }
      continue;
    }
    const index: number = getNumber(chunk, 'index') ?? -1;
    if (!nonnegative(index)) { return false; }
    const block: Object | undefined = getRecord(chunk, 'block');
    const blockType: string | undefined = kind === 'block-start' ? getString(chunk, 'blockType') :
      getString(block, 'type');
    if (blockType === 'tool-call') {
      const call = calls.find((item: OrdinaryToolCall): boolean => item.index === index);
      if (call === undefined || openedTools === undefined || endedTools === undefined ||
        chunk === undefined || Object.keys(record).length !== 3 || Object.keys(chunk).length !== 3 ||
        endedTools.has(index)) { return false; }
      if (kind === 'block-start') {
        if (openedTools.has(index)) { return false; }
        openedTools.add(index);
      } else {
        if (kind !== 'block-end' || !openedTools.has(index) || block === undefined ||
          Object.keys(block).length !== 4 || getString(block, 'id') !== call.id ||
          getString(block, 'name') !== call.name || getString(block, 'arguments') !== call.args) { return false; }
        endedTools.add(index);
      }
      continue;
    }
    if (blockType === undefined || (blockType !== 'text' && !REASONING_BLOCKS.has(blockType)) ||
      (kind !== 'block-start' && (kind !== 'block-end' || getString(block, 'text') === undefined))) {
      return false;
    }
  }
  return !hasTools || (toolFinish && endedTools?.size === calls.length);
}

function sameStep(data: Object, turn: number, step: number): boolean {
  return turn > 0 && step > 0 && getNumber(data, 'turn') === turn && getNumber(data, 'step') === step;
}

function ordinaryClockSnapshot(text: string, turn: number, step: number, zones: Set<Object>): boolean {
  const lines: string[] = text.split('\n');
  const prefix: string = 'Time sampled while preparing turn ' + turn + ', step ' + step + ': ';
  if (lines.length !== 3 || !lines[0].startsWith(prefix) || zones.size > 1) { return false; }
  const timestamp: RegExpExecArray | null = CLOCK_TIMESTAMP.exec(lines[0].slice(prefix.length));
  const zone: string = timestamp?.[1] ?? '';
  if (!CLOCK_ZONE.test(zone)) { return false; }
  const zonePrefix: string = 'Browser time zone for this request: ';
  if (zones.size === 0) {
    if (lines[1] !== zonePrefix + 'unavailable. Ask the user to clarify otherwise-unqualified dates and times.') {
      return false;
    }
  } else if (!zones.has(zone) || lines[1] !== zonePrefix + zone +
    '. Interpret otherwise-unqualified dates and times in this zone.') {
    return false;
  }
  const baseline: string = step === 1 ? 'model-visible message' : 'step context';
  const elapsed: string = 'Elapsed since the preceding ' + baseline + ': ';
  return lines[2].startsWith(elapsed) && lines[2].endsWith('.') &&
    CLOCK_ELAPSED.test(lines[2].slice(elapsed.length, -1));
}

/** Keep the complete bounded history for the same transcript projectors used by Host follow. */
class OrdinaryTranscriptHistory {
  private records: Object[] = [];
  private available: boolean = true;
  private size: number = 0;
  private readonly usedIds = new Set<string>();
  private calls: OrdinaryToolCall[] = [];
  private started: number = 0;
  private settled: number = 0;
  private hasDetailsInPage: boolean = false;
  private hasDirectoryContext: boolean = false;

  context(message: Object, cwd: string, turn: number, step: number, zones: Set<Object>,
    clockAllowed: boolean): boolean {
    const source: Object | undefined = getRecord(message, 'source');
    const kind: string | undefined = getString(source, 'kind');
    const content: Object[] | undefined = getArray(message, 'content');
    const sections: Object[] | undefined = getArray(source, 'sections');
    if (!this.available || source === undefined || getString(source, 'form') !== 'snapshot' ||
      Object.keys(source).length !== 3 || Object.keys(message).length !== 4 ||
      !CONTEXT_ID.test(getString(message, 'id') ?? '') || content?.length !== 1 || sections?.length !== 1) {
      return false;
    }
    const name: string | undefined = getString(sections[0], 'name');
    const sectionText: string | undefined = getString(sections[0], 'text');
    const body: string | undefined = getString(content[0], 'text');
    if (!sectionText || !body || body.length > CONTEXT_TEXT_LIMIT || Object.keys(sections[0]).length !== 2 ||
      Object.keys(content[0]).length !== 2) { return false; }
    if (kind === 'runtime-context') {
      const cwdText: string = 'Current working directory: ' + stringifyJson(cwd) + '.';
      const escaped: string = cwdText.replace(/<\/system-reminder\s*>/gi, (tag: string): string => '<\\' + tag.slice(1));
      if (this.hasDirectoryContext || name !== 'working-directory:current' || sectionText !== cwdText ||
        body !== '<system-reminder>\nThe following information describes your current session:\n\n' +
          escaped + '\n</system-reminder>') { return false; }
      this.hasDirectoryContext = true;
    } else if (kind !== 'time-context' || !clockAllowed || name !== kind || sectionText !== body ||
      !ordinaryClockSnapshot(body, turn, step, zones)) {
      return false;
    }
    return true;
  }

  expect(calls: OrdinaryToolCall[]): boolean {
    if (!this.complete() || (calls.length > 0 && !this.available)) { return false; }
    for (const call of calls) {
      if (this.usedIds.has(call.id)) { return false; }
      this.usedIds.add(call.id);
    }
    this.calls = calls;
    this.started = 0;
    this.settled = 0;
    return true;
  }

  start(data: Object, sequence: number): boolean {
    const call = this.calls[this.started];
    if (call === undefined || Object.keys(data).length !== 5 || getString(data, 'callId') !== call.id ||
      getString(data, 'name') !== call.name || getString(data, 'arguments') !== call.args) { return false; }
    call.sequence = sequence;
    this.started++;
    return true;
  }

  finish(event: Object, data: Object, messageIds: Set<string>, cwd: string, first: number): boolean {
    const call = this.calls[this.settled];
    const refs: Object[] | undefined = getArray(event, 'sourceEventSeqs');
    const message: Object | undefined = getRecord(data, 'message');
    const source: Object | undefined = getRecord(message, 'source');
    const metadata: Object | undefined = getField(data, 'meta');
    if (call === undefined || call.sequence < 0 || refs?.length !== 1 || refs[0] !== call.sequence ||
      ((getNumber(event, 'seq') ?? -1) >= first && call.sequence < first) ||
      Object.keys(data).length !== (metadata === undefined ? 3 : 4) || message === undefined ||
      Object.keys(message).length !== 6 ||
      source === undefined || Object.keys(source).length !== 2 || getString(source, 'callId') !== call.id ||
      getString(message, 'toolCallId') !== call.id || getBoolean(message, 'isError') !== false ||
      messageBody(message, 'tool', messageIds, false) === undefined ||
      (metadata !== undefined && !validDirectToolResultMetadata(call.name, call.args, cwd, metadata, message))) {
      return false;
    }
    this.settled++;
    return true;
  }

  complete(): boolean { return this.settled === this.calls.length; }

  needsRecords(): boolean { return this.hasDetailsInPage; }

  decline(): void {
    this.available = false;
    this.records = [];
  }

  observe(event: Object, type: string, span: number, surface: boolean): void {
    const data: Object | undefined = getRecord(event, 'data');
    if (type === 'tool/call' || (type === 'user/message' &&
      getString(getRecord(data, 'source'), 'kind') !== 'user')) {
      this.hasDetailsInPage = true;
    }
    if (!this.available) { return; }
    if (!TRANSCRIPT_EVENTS.has(type)) { return; }
    this.size += span + 27; // Wire envelope plus array separator.
    const expectedKeys: number = getField(event, 'sourceEventSeqs') !== undefined ? 6 : surface ? 5 : 4;
    if (this.records.length >= DESKTOP_DIRECT_TRANSCRIPT_RECORD_LIMIT ||
      this.size > DESKTOP_DIRECT_TRANSCRIPT_RECORD_TEXT_LIMIT || Object.keys(event).length !== expectedKeys) {
      this.decline();
      return;
    }
    const record: DirectTranscriptRecord = { type: 'event', event: event };
    this.records.push(record);
  }

  projection(): Object[] | undefined {
    if (!this.needsRecords() || !this.available) { return undefined; }
    const serialized: string | undefined = stringifyJson(this.records);
    return serialized !== undefined && serialized.length <= DESKTOP_DIRECT_TRANSCRIPT_RECORD_TEXT_LIMIT ?
      this.records : undefined;
  }
}

function validTitleReferences(sequences: Object[], humanSequences: Set<number>): boolean {
  const seen: Set<number> = new Set<number>();
  for (const sequence of sequences) {
    if (typeof sequence !== 'number' || !humanSequences.has(sequence) || seen.has(sequence)) {
      return false;
    }
    seen.add(sequence);
  }
  return true;
}

function storedTitle(data: Object, humanSequences: Set<number>): string | undefined {
  const title: string | undefined = getString(data, 'title');
  const sequences: Object[] | undefined = getArray(data, 'messageSeqs');
  const source: Object | undefined = getRecord(data, 'source');
  const kind: string | undefined = getString(source, 'kind');
  if (!title || sequences === undefined) { return undefined; }
  if (kind === 'user') { return sequences.length === 0 ? title : undefined; }
  if ((kind !== 'fallback' && kind !== 'provider') || sequences.length === 0 ||
    (kind === 'fallback' && sequences.length !== 1) ||
    (kind === 'provider' && !getString(source, 'provider')) ||
    !validTitleReferences(sequences, humanSequences)) {
    return undefined;
  }
  return title;
}

function titleRequest(data: Object, humanSequences: Set<number>): boolean {
  const references: Object[] | undefined = getArray(data, 'messageSeqs');
  const messages: Object[] | undefined = getArray(data, 'messages');
  if (references === undefined || references.length === 0 || !validTitleReferences(references, humanSequences) ||
    messages === undefined || messages.length !== 1) {
    return false;
  }
  const message: Object = messages[0];
  const content: Object[] | undefined = getArray(message, 'content');
  return !!getString(message, 'id') && getString(message, 'role') === 'user' &&
    getString(getRecord(message, 'source'), 'kind') === 'dsh-session-title-llm' &&
    content !== undefined && content.length === 1 && getString(content[0], 'type') === 'text' &&
    getString(content[0], 'text') !== undefined;
}

class OrdinaryInbox {
  private nextTurn: string[] = [];
  private nextStep: string[] = [];
  private claimed: Set<string> = new Set<string>();

  appendOrClaim(data: Object, inTurn: boolean, messageIds: Set<string>): boolean {
    const target: string | undefined = getString(data, 'target');
    const start: number | undefined = getNumber(data, 'start');
    const inserted: Object[] | undefined = getArray(data, 'inserted');
    if ((target !== 'next-turn' && target !== 'next-step') || start === undefined || !nonnegative(start) ||
      inserted === undefined || getField(data, 'outcome') !== undefined) {
      return false;
    }
    const queue: string[] = target === 'next-turn' ? this.nextTurn : this.nextStep;
    const removal: Object | undefined = getField(data, 'removedCount');
    if (removal === undefined) {
      return start === queue.length && inserted.length > 0 && this.enqueue(queue, inserted, messageIds);
    }
    const removed: number | undefined = getNumber(data, 'removedCount');
    if (!inTurn || start !== 0 || inserted.length !== 0 || removed === undefined || !nonnegative(removed) ||
      removed === 0 || removed > queue.length || (target === 'next-turn' && removed !== 1)) {
      return false;
    }
    for (const id of queue.splice(0, removed)) { this.claimed.add(id); }
    return true;
  }

  private enqueue(queue: string[], inserted: Object[], messageIds: Set<string>): boolean {
    const batch: Set<string> = new Set<string>();
    for (const message of inserted) {
      const id: string | undefined = getString(message, 'id');
      if (!id || messageIds.has(id) || this.nextTurn.includes(id) || this.nextStep.includes(id) ||
        this.claimed.has(id) || getString(getRecord(message, 'source'), 'kind') !== 'user' ||
        messageBody(message, 'user', batch, false) === undefined) {
        return false;
      }
    }
    for (const id of batch) { queue.push(id); }
    return true;
  }

  commit(id: string): boolean {
    if (this.nextTurn.includes(id) || this.nextStep.includes(id)) { return false; }
    this.claimed.delete(id);
    return true;
  }

  noOutstandingClaims(): boolean {
    return this.claimed.size === 0;
  }

  empty(): boolean {
    return this.noOutstandingClaims() && this.nextTurn.length === 0 && this.nextStep.length === 0;
  }
}

const FEEDBACK_CATEGORIES: Set<string> = new Set<string>(['task-result', 'instruction-following',
  'product-interaction', 'service-stability', 'resource-cost', 'security-privacy-permission', 'other']);
const FEEDBACK_VERSION: RegExp = new RegExp('^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$', 'i');

function ordinaryFeedback(type: string, data: Object, sessionId: string, assistantIds: Set<string>): boolean {
  if (Object.keys(data).length !== 2 || getString(data, 'sessionId') !== sessionId) { return false; }
  if (type === 'feedback/message-delete') {
    return assistantIds.has(getString(data, 'messageId') ?? '');
  }
  const item: Object | undefined = getRecord(data, 'item');
  if (item === undefined || !assistantIds.has(getString(item, 'messageId') ?? '')) { return false; }
  const rating: string | undefined = getString(item, 'rating');
  const version: string = getString(item, 'version') ?? '';
  const created: number | undefined = getNumber(item, 'createdAt');
  const updated: number | undefined = getNumber(item, 'updatedAt');
  const note: Object | undefined = getField(item, 'note');
  const category: Object | undefined = getField(item, 'category');
  return Object.keys(item).length === 5 + (note === undefined ? 0 : 1) + (category === undefined ? 0 : 1) &&
    (rating === 'positive' || rating === 'negative') && FEEDBACK_VERSION.test(version) &&
    created !== undefined && updated !== undefined && nonnegative(created) && nonnegative(updated) && updated >= created &&
    (note === undefined || (typeof note === 'string' && note.trim().length > 0)) &&
    (category === undefined || (typeof category === 'string' && FEEDBACK_CATEGORIES.has(category)));
}

function ordinaryMetadata(type: string, data: Object, inTurn: boolean): boolean {
  switch (type) {
    case 'session/end-seed':
      // An ordinary restored Session appends an empty marker at a settled boundary.
      return !inTurn && Object.keys(data).length === 0;
    case 'permission/preset':
      return !!getString(data, 'preset');
    case 'sandbox/mode':
      return !!getString(data, 'mode');
    case 'approval/policy':
      return !!getString(data, 'policy');
    case 'agent-preset/selected':
      return !!getString(data, 'agentPreset');
    case 'request/context':
      return inTurn && !!getString(data, 'provider') && !!getString(data, 'model');
    case 'model/selection':
      return !!getString(data, 'provider') && !!getString(data, 'model');
    case 'request/header': {
      const reason: string | undefined = getString(data, 'reason');
      const config: Object | undefined = getRecord(getRecord(data, 'header'), 'config');
      return inTurn && !!getString(config, 'provider') && !!getString(config, 'model') &&
        (reason === 'initial' || reason === 'resume' || reason === 'change' || reason === 'series');
    }
    default:
      return false;
  }
}

function ordinaryUserStop(data: Object): boolean {
  const reason: Object | undefined = getRecord(data, 'reason');
  const cause: Object | undefined = getRecord(reason, 'reason');
  return Object.keys(data).length === 2 && reason !== undefined && Object.keys(reason).length === 2 &&
    getString(reason, 'kind') === 'aborted' && cause !== undefined && Object.keys(cause).length === 1 &&
    getString(cause, 'kind') === 'user';
}

function declineDirectSession(reason: string, sequence: number = -1, type: string = ''): undefined {
  const publicType: string = new RegExp('^[a-z0-9/-]{1,56}$').test(type) ? type : '';
  hilog.warn(0xD5D2, 'DSHM_DIRECT_SOURCE',
    'stage=session-parser-declined reason=%{public}s sequence=%{public}d event=%{public}s', reason, sequence, publicType);
  return undefined;
}

function projectSession(data: ArrayBuffer, id: string, cwd: string): DirectSessionReadResult | undefined {
  const bytes: Uint8Array = new Uint8Array(data);
  if (bytes.length === 0 || bytes[bytes.length - 1] !== 10 ||
    (bytes.length >= 3 && bytes[0] === 239 && bytes[1] === 187 && bytes[2] === 191)) {
    return declineDirectSession('framing');
  }
  const decoder: util.TextDecoder = util.TextDecoder.create('utf-8', { fatal: true });
  const headerEnd: number = bytes.indexOf(10);
  if (headerEnd < 0 || !validHeader(parseJson(sessionLine(bytes, decoder, 0, headerEnd)), id, cwd)) {
    return declineDirectSession('header');
  }
  const page: DirectHistoryWindow | undefined = latestHistoryWindow(bytes, decoder, headerEnd);
  if (page === undefined) { return declineDirectSession('history-window'); }

  const messages: DesktopDirectWorkspaceMessage[] = [];
  const messageIds: Set<string> = new Set<string>();
  const assistantIds: Set<string> = new Set<string>();
  const humanSequences: Set<number> = new Set<number>();
  const inbox: OrdinaryInbox = new OrdinaryInbox();
  const transcript: OrdinaryTranscriptHistory = new OrdinaryTranscriptHistory();
  const browserZones = new Set<Object>();
  let title: string = '';
  let hasSurface: boolean = false;
  let activeTurn: number = 0;
  let activeTurnStart: number = -1;
  let lastTurn: number = 0;
  let activeStep: number = 0;
  let lastStep: number = 0;
  let hasAssistantOrContext: boolean = false;
  let turnHasHuman: boolean = false;
  let stepHasAssistant: boolean = false;
  let stepHasClock: boolean = false;
  let stoppedAttemptEnd: number = -1;
  let sequence: number = 0;
  let start: number = headerEnd + 1;
  let bodyChars: number = 0;
  while (start < bytes.length) {
    const end: number = bytes.indexOf(10, start);
    if (end < start) { return declineDirectSession('event-line', sequence); }
    const line: string = sessionLine(bytes, decoder, start, end);
    const event: Object | undefined = parseJson(line);
    const type: string | undefined = getString(event, 'type');
    const value: Object | undefined = getRecord(event, 'data');
    const operation: Object | undefined = getField(event, 'surfaceOp');
    const eventSequence: number | undefined = getNumber(event, 'seq');
    const refs: Object | undefined = getField(event, 'sourceEventSeqs');
    const ignorable: Object | undefined = getField(event, 'ignorable');
    const oldOpaque: boolean = event !== undefined && type !== undefined && sequence < page.proofFirst &&
      activeTurn > 0 && ignorable === true && operation === undefined && refs === undefined &&
      Object.keys(event).length === 5 && IGNORABLE_PLUGIN.test(type);
    if (event === undefined || type === undefined || value === undefined || !nonnegative(eventSequence) ||
      eventSequence !== sequence || !nonnegative(getNumber(event, 'time')) ||
      (type !== 'tool/result' && type !== 'user/message' && refs !== undefined) ||
      (ignorable !== undefined && !oldOpaque)) {
      return declineDirectSession('event-envelope', sequence, type ?? '');
    }
    const messageEvent: boolean = type === 'user/message' || type === 'system/message' ||
      type === 'assistant/message';
    const surfaceEvent: boolean = messageEvent || type === 'tool/result';
    if (surfaceEvent ? operation !== 'append' : operation !== undefined) {
      return declineDirectSession('surface-operation', sequence, type);
    }
    if (stoppedAttemptEnd >= 0 && type !== (sequence < stoppedAttemptEnd ? 'step/end' : 'turn/end')) {
      return declineDirectSession('attempt-closure', sequence, type);
    }
    if (oldOpaque) {
      sequence++;
      start = end + 1;
      continue;
    }
    let projectedEvent: Object = event;

    if (type === 'turn/start') {
      const turn: number | undefined = getNumber(value, 'turn');
      if (activeTurn !== 0 || turn === undefined || turn !== lastTurn + 1) {
        return declineDirectSession('turn-start', sequence, type);
      }
      if (Object.keys(value).length !== 1) { transcript.decline(); }
      activeTurn = turn;
      activeTurnStart = sequence;
      lastTurn = turn;
      lastStep = 0;
      hasAssistantOrContext = false;
      turnHasHuman = false;
      browserZones.clear();
    } else if (type === 'step/start') {
      const step: number | undefined = getNumber(value, 'step');
      if (activeTurn === 0 || activeStep !== 0 || getNumber(value, 'turn') !== activeTurn ||
        step === undefined || step !== lastStep + 1) {
        return declineDirectSession('step-start', sequence, type);
      }
      activeStep = step;
      lastStep = step;
      stepHasAssistant = false;
      stepHasClock = false;
    } else if (type === 'step/end') {
      if (!sameStep(value, activeTurn, activeStep) || !transcript.complete()) {
        return declineDirectSession('step-end', sequence, type);
      }
      activeStep = 0;
    } else if (type === 'turn/end') {
      // A stopped turn with visible assistant output or context needs the full Host transcript.
      const plainStop: boolean = !hasAssistantOrContext && ordinaryUserStop(value);
      const completed: boolean = stoppedAttemptEnd < 0 && getString(getRecord(value, 'reason'), 'kind') === 'completed';
      if (activeTurn === 0 || activeStep !== 0 || !inbox.noOutstandingClaims() || getNumber(value, 'turn') !== activeTurn ||
        (!completed && !plainStop)) {
        return declineDirectSession('turn-end', sequence, type);
      }
      activeTurn = 0;
      stoppedAttemptEnd = -1;
    } else if (type === 'assistant/attempt') {
      // An empty attempt is accepted only as the last settlement of a proven user stop.
      if (hasAssistantOrContext || !sameStep(value, activeTurn, activeStep) || Object.keys(value).length !== 3 ||
        getArray(value, 'stream')?.length !== 0) { return declineDirectSession('assistant-attempt', sequence, type); }
      stoppedAttemptEnd = sequence + 2;
    } else if (messageEvent) {
      const user: boolean = type === 'user/message';
      const system: boolean = type === 'system/message';
      if (activeTurn === 0 || (system && hasSurface) || (!user && !sameStep(value, activeTurn, activeStep)) ||
        (!user && !system && getField(value, 'interrupted') !== undefined && getBoolean(value, 'interrupted') !== false)) {
        return declineDirectSession('message-context', sequence, type);
      }
      const message: Object | undefined = user ? value : getRecord(value, 'message');
      const assistant: boolean = !user && !system;
      const calls: OrdinaryToolCall[] = [];
      const body: string | undefined = messageBody(message, user ? 'user' : (system ? 'system' : 'assistant'),
        messageIds, sequence >= page.first, assistant ? calls : undefined);
      if (body === undefined) { return declineDirectSession('message-body', sequence, type); }
      if (assistant) {
        if (!ordinaryStream(value, calls) || !transcript.expect(calls)) {
          return declineDirectSession('message-context', sequence, type);
        }
        assistantIds.add(getString(message, 'id') ?? '');
        stepHasAssistant = true;
      }
      hasSurface = true;
      const source: Object | undefined = user ? getRecord(value, 'source') : undefined;
      const sourceKind: string | undefined = getString(source, 'kind');
      const humanInput: boolean = sourceKind === 'user';
      if (refs !== undefined) {
        const cited: CitedDirectUserEvent | undefined = humanInput && activeStep > 0 ?
          citedUserEvent(event, value, sequence, activeTurnStart) : undefined;
        if (cited === undefined) { return declineDirectSession('human-source', sequence, type); }
        projectedEvent = cited;
      }
      if (!system && !humanInput) { hasAssistantOrContext = true; }
      if (humanInput) {
        if (!inbox.commit(getString(value, 'id') ?? '')) { return declineDirectSession('message-inbox', sequence, type); }
        humanSequences.add(sequence);
        turnHasHuman = true;
        const zone: Object | undefined = getField(source, 'clientTimeZone');
        if (zone !== undefined) { browserZones.add(zone); }
      } else if (user) {
        if (activeStep === 0 || !turnHasHuman || stepHasAssistant ||
          !transcript.context(value, cwd, activeTurn, activeStep, browserZones, !stepHasClock)) {
          return declineDirectSession('context-snapshot', sequence, type);
        }
        stepHasClock = stepHasClock || sourceKind === 'time-context';
      }
      if (sequence >= page.first && !system && body.trim()) {
        bodyChars += body.length;
        if (messages.length >= HISTORY_MESSAGE_COUNT || bodyChars > MAX_VISIBLE_BODY_CHARS) {
          return declineDirectSession('history-body-limit', sequence, type);
        }
        messages.push({ id: 'ev-' + sequence, user: user, text: body });
      }
    } else if (type === 'tool/call') {
      if (!sameStep(value, activeTurn, activeStep) || !transcript.start(value, sequence)) {
        return declineDirectSession('tool-call', sequence, type);
      }
    } else if (type === 'tool/result') {
      if (!sameStep(value, activeTurn, activeStep) || !transcript.finish(event, value, messageIds, cwd, page.first)) {
        return declineDirectSession('tool-result', sequence, type);
      }
    } else if (type === 'agent/inbox/spliced') {
      if (!inbox.appendOrClaim(value, activeTurn !== 0, messageIds)) { return declineDirectSession('inbox-splice', sequence, type); }
    } else if (type === 'session/title-llm-request') {
      if (!titleRequest(value, humanSequences)) { return declineDirectSession('title-request', sequence, type); }
    } else if (type === 'session/title') {
      const candidate: string | undefined = storedTitle(value, humanSequences);
      if (candidate === undefined) { return declineDirectSession('title-event', sequence, type); }
      title = candidate;
    } else if (type === 'feedback/message-put' || type === 'feedback/message-delete') {
      if (!ordinaryFeedback(type, value, id, assistantIds)) { return declineDirectSession('feedback-event', sequence, type); }
    } else if (type === 'session-log-deepseek/delivery-accepted') {
      const through: number | undefined = getNumber(value, 'throughSeq');
      if (getString(value, 'sessionId') !== id || getNumber(value, 'sessionFormatVersion') !== 4 ||
        through === undefined || !nonnegative(through) || through >= sequence) {
        return declineDirectSession('delivery-receipt', sequence, type);
      }
    } else if (!ordinaryMetadata(type, value, activeTurn !== 0)) {
      return declineDirectSession('unsupported-event', sequence, type);
    }
    if (sequence >= page.first) { transcript.observe(projectedEvent, type, line.length, surfaceEvent); }
    sequence++;
    start = end + 1;
  }
  if (activeTurn !== 0 || activeStep !== 0 || !inbox.empty() || page.cursor !== sequence - 1) {
    return declineDirectSession('incomplete-tail', sequence);
  }
  if (messages.length === 0) { return declineDirectSession('empty-history'); }
  const records: Object[] | undefined = transcript.projection();
  if (transcript.needsRecords() && records === undefined) { return declineDirectSession('transcript-projection-limit'); }
  if (page.first > 0) {
    hilog.warn(0xD5D2, 'DSHM_DIRECT_SOURCE', 'stage=session-window first=%{public}d proof=%{public}d cursor=%{public}d',
      page.first, page.proofFirst, page.cursor);
  }
  return { messages: messages, title: title, transcriptRecords: records };
}

export async function readDirectSession(reader: AuthorityFileReader, source: AuthoritySessionHeader,
  deadlineAt: number): Promise<DirectSessionReadResult | undefined> {
  const id: string = source.id;
  const cwd: string = source.cwd;
  const path: string[] = source.relative.slice();
  if (!id || !cwd || !admissibleRelative(path)) { return declineDirectSession('source-path'); }
  // The absolute job deadline arrives from the Worker. A non-integer, zero or
  // negative value is malformed and never reaches the native lease.
  if (!Number.isSafeInteger(deadlineAt) || deadlineAt <= 0) { return declineDirectSession('session-deadline'); }
  try {
    // Native may only spend the positive remainder of the shared deadline, and never
    // more than the established per-session cap. A non-positive remainder is expired.
    const remaining: number = deadlineAt - Date.now();
    if (remaining <= 0) { return declineDirectSession('session-expired'); }
    const budget: number = Math.min(SESSION_READ_DEADLINE_MS, remaining);
    // Native re-checks the exact v4 source path, owns both stored and decoded bytes
    // in one lease, and returns the file identity stamp for the final verify().
    const sourceBytes: AuthoritySessionSourceRead =
      await reader.readSessionSource(path, MAX_SESSION_BYTES, budget);
    const data: ArrayBuffer = sourceBytes.data;
    if (data.byteLength === 0 || data.byteLength > MAX_SESSION_BYTES) {
      return declineDirectSession('stored-byte-limit');
    }
    if (path[3] === V4_ZSTD) {
      const frameBytes: number = sourceBytes.firstFrameBytes;
      if (!Number.isSafeInteger(frameBytes) || frameBytes <= 0 || frameBytes > data.byteLength ||
        new Uint8Array(data).indexOf(10) !== frameBytes - 1) {
        return declineDirectSession('first-frame');
      }
    } else if (sourceBytes.firstFrameBytes !== 0) {
      return declineDirectSession('session-envelope');
    }
    const projected: DirectSessionReadResult | undefined = projectSession(data, id, cwd);
    if (projected === undefined) { return undefined; }
    return await reader.verify() ? projected : declineDirectSession('file-identities');
  } catch (_) {
    return declineDirectSession('read-or-decode');
  }
}
