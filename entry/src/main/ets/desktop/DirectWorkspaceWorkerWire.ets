import { process } from '@kit.ArkTS';
import { hilog } from '@kit.PerformanceAnalysisKit';
import type { AuthoritySessionCompression } from './AuthorityWorkspaceBinding';
import { getArray, getBoolean, getField, getNumber, getRecord, getString, parseJson, stringifyJson } from 'connection';
import { DESKTOP_DIRECT_PERSISTENCE_SOURCE, DESKTOP_DIRECT_TRANSCRIPT_RECORD_LIMIT, DESKTOP_DIRECT_TRANSCRIPT_RECORD_TEXT_LIMIT,
  DirectGrantedDirectoryReceipt, DesktopDirectWorkspaceAuthority, DesktopDirectWorkspaceData, DesktopDirectWorkspaceGroup,
  DesktopDirectWorkspaceMessage, DesktopDirectWorkspaceSession, DesktopDirectWorkspaceSnapshot } from './DesktopDirectWorkspaceSeed';

const TAG: string = 'DSHM_DIRECT_SOURCE';
const DOMAIN: number = 0xD5D2;
const JOB_LIMIT: number = 16 * 1024;
const REPLY_LIMIT: number = 512 * 1024;
// An absolute job deadline further out than this from decode time is malformed,
// not a request that may pin a Worker; deadlines already in the past are allowed
// structurally and are handled as expired by the Worker.
const JOB_DEADLINE_HORIZON_MS: number = 60 * 1000;
const TRANSCRIPT_EVENTS: Set<string> = new Set<string>([
  'turn/start', 'turn/end', 'step/start', 'step/end', 'user/message', 'assistant/message',
  'tool/call', 'tool/result',
]);

export interface DirectWorkspaceWorkerJob {
  id: number;
  origin: string;
  scope: string;
  home: string;
  appFiles: string;
  grantPaths: string[];
  sessionId: string;
  compression: AuthoritySessionCompression;
  // Absolute epoch-ms end-to-end budget fixed by the main thread. The Worker and
  // native read derive their remaining time from this value and never restart it.
  deadlineAt: number;
}

export type DirectWorkspaceWorkerPhase = 'workspace' | 'history';

export interface DirectWorkspaceWorkerStage {
  phase: DirectWorkspaceWorkerPhase;
  snapshot?: DesktopDirectWorkspaceSnapshot;
}

interface DirectWorkspaceWorkerReply {
  id: number;
  phase: DirectWorkspaceWorkerPhase;
  scope?: string;
  generation?: string;
  directory?: DirectGrantedDirectoryReceipt;
  result?: DesktopDirectWorkspaceData;
}

export function workerReadEvidence(stage: string, started: number, groups: number = 0, messages: number = 0): void {
  hilog.warn(DOMAIN, TAG,
    'stage=%{public}s elapsedMs=%{public}d workspaceCount=%{public}d messages=%{public}d tid=%{public}d',
    stage, Date.now() - started, groups, messages, process.tid);
}

export function encodeWorkerJob(job: DirectWorkspaceWorkerJob): string | undefined {
  const text: string | undefined = stringifyJson(job);
  return text !== undefined && text.length <= JOB_LIMIT ? text : undefined;
}

export function decodeWorkerJob(value: Object): DirectWorkspaceWorkerJob | undefined {
  if (typeof value !== 'string' || value.length > JOB_LIMIT) { return undefined; }
  const raw: Object | undefined = parseJson(value);
  const id: number | undefined = getNumber(raw, 'id');
  const origin: string | undefined = getString(raw, 'origin');
  const scope: string | undefined = getString(raw, 'scope');
  const home: string | undefined = getString(raw, 'home');
  const appFiles: string | undefined = getString(raw, 'appFiles');
  const sessionId: string | undefined = getString(raw, 'sessionId');
  const compression: string | undefined = getString(raw, 'compression');
  const deadlineAt: number | undefined = getNumber(raw, 'deadlineAt');
  const grants: Object[] | undefined = getArray(raw, 'grantPaths');
  if (id === undefined || !Number.isSafeInteger(id) || id <= 0 || !origin ||
    scope === undefined || !scope.startsWith('/') || home === undefined || !home.startsWith(scope + '/') ||
    appFiles === undefined || !appFiles.startsWith('/') || sessionId === undefined || grants === undefined ||
    (compression !== 'zstd' && compression !== 'none') || deadlineAt === undefined ||
    !Number.isSafeInteger(deadlineAt) || deadlineAt <= 0 ||
    deadlineAt - Date.now() > JOB_DEADLINE_HORIZON_MS) {
    return undefined;
  }
  const grantPaths: string[] = [];
  for (const path of grants) {
    if (typeof path !== 'string' || !path.startsWith('/') || path.length < 2 || grantPaths.includes(path)) { return undefined; }
    grantPaths.push(path);
  }
  return { id: id, origin: origin, scope: scope, home: home, appFiles: appFiles, sessionId: sessionId,
    grantPaths: grantPaths, compression: compression, deadlineAt: deadlineAt };
}

export function encodeWorkerReply(id: number, phase: DirectWorkspaceWorkerPhase,
  snapshot?: DesktopDirectWorkspaceSnapshot): string | undefined {
  if (snapshot === undefined || !snapshot.authority.generation || snapshot.authority.scope !== snapshot.value.scope) {
    const failed: DirectWorkspaceWorkerReply = { id: id, phase: phase };
    return stringifyJson(failed);
  }
  const proof = snapshot.authority.directory;
  const directory: DirectGrantedDirectoryReceipt | undefined = proof === undefined ? undefined :
    { path: proof.path, stamp: proof.stamp };
  const response: DirectWorkspaceWorkerReply = { id: id, phase: phase, scope: snapshot.authority.scope,
    generation: snapshot.authority.generation, directory: directory, result: snapshot.value };
  const text: string | undefined = stringifyJson(response);
  if (text !== undefined && text.length <= REPLY_LIMIT) { return text; }
  const failed: DirectWorkspaceWorkerReply = { id: id, phase: phase };
  return stringifyJson(failed);
}

function validTranscriptRecords(records: Object[]): boolean {
  if (records.length === 0 || records.length > DESKTOP_DIRECT_TRANSCRIPT_RECORD_LIMIT) { return false; }
  let previous = -1;
  let calls = 0;
  let results = 0;
  let contexts = false;
  for (const record of records) {
    const event = getRecord(record, 'event');
    const type = getString(event, 'type');
    const sequence = getNumber(event, 'seq');
    const data = getRecord(event, 'data');
    if (getString(record, 'type') !== 'event' || !type || !TRANSCRIPT_EVENTS.has(type) ||
      sequence === undefined || !Number.isSafeInteger(sequence) || sequence <= previous ||
      data === undefined) { return false; }
    previous = sequence;
    if (type === 'tool/call') { calls++; }
    if (type === 'tool/result') { results++; }
    if (type === 'user/message') {
      const source = getString(getRecord(data, 'source'), 'kind');
      if (source === 'runtime-context' || source === 'time-context') { contexts = true; }
      else if (source !== 'user') { return false; }
    }
  }
  const text = stringifyJson(records);
  return (calls > 0 || contexts) && calls === results && text !== undefined &&
    text.length <= DESKTOP_DIRECT_TRANSCRIPT_RECORD_TEXT_LIMIT;
}

export function decodeWorkerReply(value: Object, job: DirectWorkspaceWorkerJob): DirectWorkspaceWorkerStage | undefined {
  if (typeof value !== 'string' || value.length > REPLY_LIMIT) { return undefined; }
  const envelope: Object | undefined = parseJson(value);
  const phase = getString(envelope, 'phase');
  if (envelope === undefined || getNumber(envelope, 'id') !== job.id ||
    (phase !== 'workspace' && phase !== 'history')) { return undefined; }
  const snapshot = decodeWorkerSnapshot(envelope, job, phase);
  return { phase: phase, snapshot: snapshot };
}

function decodeWorkerSnapshot(envelope: Object, job: DirectWorkspaceWorkerJob, phase: DirectWorkspaceWorkerPhase):
  DesktopDirectWorkspaceSnapshot | undefined {
  const data: Object | undefined = getRecord(envelope, 'result');
  const generation: string | undefined = getString(envelope, 'generation');
  if (!generation || getString(envelope, 'scope') !== job.scope ||
    getString(data, 'source') !== DESKTOP_DIRECT_PERSISTENCE_SOURCE || getBoolean(data, 'fencedRead') !== true ||
    getString(data, 'origin') !== job.origin || getString(data, 'scope') !== job.scope) {
    return undefined;
  }
  const workspaceId: string | undefined = getString(data, 'workspaceId');
  const sessionId: string | undefined = getString(data, 'sessionId');
  const rawGroups: Object[] | undefined = getArray(data, 'groups');
  const rawMessages: Object[] | undefined = getArray(data, 'messages');
  if (workspaceId === undefined || sessionId === undefined || rawGroups === undefined || rawMessages === undefined ||
    (phase === 'workspace' ? sessionId.length > 0 : !sessionId) ||
    (sessionId ? sessionId !== job.sessionId : workspaceId.length > 0) ||
    (rawMessages.length > 0) !== (sessionId.length > 0)) {
    return undefined;
  }
  const transcriptRecords = getArray(data, 'transcriptRecords');
  if (getField(data, 'transcriptRecords') !== undefined &&
    (!sessionId || transcriptRecords === undefined || !validTranscriptRecords(transcriptRecords))) { return undefined; }

  const groups: DesktopDirectWorkspaceGroup[] = [];
  const groupIds: Set<string> = new Set<string>();
  let selectedWorkspace: string | undefined;
  for (const rawGroup of rawGroups) {
    const id: string | undefined = getString(rawGroup, 'id');
    const title: string | undefined = getString(rawGroup, 'title');
    const rawSessions: Object[] | undefined = getArray(rawGroup, 'sessions');
    if (id === undefined || groupIds.has(id) || title === undefined || rawSessions === undefined ||
      (id.length === 0 && (title.length > 0 || rawSessions.length !== 1))) { return undefined; }
    groupIds.add(id);
    const sessions: DesktopDirectWorkspaceSession[] = [];
    for (const rawSession of rawSessions) {
      const sessionTitle: string | undefined = getString(rawSession, 'title');
      if (!sessionId || getString(rawSession, 'id') !== sessionId || sessionTitle === undefined ||
        selectedWorkspace !== undefined) {
        return undefined;
      }
      selectedWorkspace = id;
      sessions.push({ id: sessionId, title: sessionTitle });
    }
    groups.push({ id: id, title: title, sessions: sessions });
  }
  if (sessionId ? selectedWorkspace !== workspaceId : selectedWorkspace !== undefined) { return undefined; }

  const messages: DesktopDirectWorkspaceMessage[] = [];
  const messageIds: Set<string> = new Set<string>();
  for (const raw of rawMessages) {
    const id: string | undefined = getString(raw, 'id');
    const text: string | undefined = getString(raw, 'text');
    const user: boolean | undefined = getBoolean(raw, 'user');
    if (!id || messageIds.has(id) || text === undefined || user === undefined) { return undefined; }
    messageIds.add(id);
    messages.push({ id: id, text: text, user: user });
  }
  const result: DesktopDirectWorkspaceData = { source: DESKTOP_DIRECT_PERSISTENCE_SOURCE, fencedRead: true,
    origin: job.origin, scope: job.scope, workspaceId: workspaceId, sessionId: sessionId,
    groups: groups, messages: messages, transcriptRecords: transcriptRecords };
  let directory: DirectGrantedDirectoryReceipt | undefined;
  const rawDirectory: Object | undefined = getField(envelope, 'directory');
  if (rawDirectory !== undefined) {
    const path: string | undefined = getString(rawDirectory, 'path');
    const stamp: string | undefined = getString(rawDirectory, 'stamp');
    if (!sessionId || !path || !stamp || !job.grantPaths.includes(path)) { return undefined; }
    directory = { path: path, stamp: stamp };
  }
  const authority: DesktopDirectWorkspaceAuthority = { scope: job.scope, generation: generation, directory: directory };
  return { value: result, authority: authority };
}
