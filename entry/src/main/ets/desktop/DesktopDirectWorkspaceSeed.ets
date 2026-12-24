import { hilog } from '@kit.PerformanceAnalysisKit';
import { common } from '@kit.AbilityKit';

export const DESKTOP_DIRECT_WORKSPACE_LEASE: string = 'dshDesktopDirectWorkspaceLease';
export const DESKTOP_DIRECT_PERSISTENCE_SOURCE: string = 'authoritative-persistence';
export const DESKTOP_DIRECT_TRANSCRIPT_RECORD_LIMIT: number = 192;
export const DESKTOP_DIRECT_TRANSCRIPT_RECORD_TEXT_LIMIT: number = 128 * 1024;
export const DESKTOP_DIRECT_GATE_RETRY_MS: number = 4;
export const DESKTOP_DIRECT_GATE_RETRIES: number = 2;

export function waitDesktopDirectGate(): Promise<void> {
  return new Promise<void>((resolve) => {
    setTimeout((): void => { resolve(); }, DESKTOP_DIRECT_GATE_RETRY_MS);
  });
}

export interface DesktopDirectWorkspaceSession {
  id: string;
  title: string;
}

export interface DesktopDirectWorkspaceGroup {
  id: string;
  title: string;
  sessions: DesktopDirectWorkspaceSession[];
}

export interface DesktopDirectWorkspaceMessage {
  id: string;
  user: boolean;
  text: string;
}

export interface DesktopDirectWorkspaceData {
  source: string;
  fencedRead: boolean;
  origin: string;
  scope: string;
  workspaceId: string;
  sessionId: string;
  groups: DesktopDirectWorkspaceGroup[];
  messages: DesktopDirectWorkspaceMessage[];
  transcriptRecords?: Object[];
}

export interface DirectGrantedDirectoryReceipt {
  readonly path: string;
  readonly stamp: string;
}

export interface DesktopDirectWorkspaceAuthority {
  readonly scope: string;
  readonly generation: string;
  readonly directory?: DirectGrantedDirectoryReceipt;
}

export interface DesktopDirectWorkspaceSnapshot {
  readonly value: DesktopDirectWorkspaceData;
  readonly authority: DesktopDirectWorkspaceAuthority;
}

export interface DesktopDirectWorkspacePublication {
  readonly value: DesktopDirectWorkspaceData;
  readonly commit: (assign: () => boolean) => Promise<boolean>;
}

export interface DesktopDirectWorkspaceSnapshots {
  readonly workspace: Promise<DesktopDirectWorkspaceSnapshot | undefined>;
  readonly history: Promise<DesktopDirectWorkspaceSnapshot | undefined>;
}

export interface DesktopDirectWorkspacePublications {
  readonly workspace: Promise<DesktopDirectWorkspacePublication | undefined>;
  readonly history: Promise<DesktopDirectWorkspacePublication | undefined>;
}

export interface DesktopDirectWorkspaceRequest {
  readonly origin: string;
  readonly scope: string;
  readonly selectedSessionId: string;
  readonly context: common.Context;
  readonly isCurrent: () => boolean;
}

/**
 * The native main workspace installs an adapter for the validated local Host and data root.
 * authorize must verify the current account, app data root and directory access.
 * read returns the verified storage generation. publishRead reacquires that generation for synchronous publication.
 */
export interface DesktopDirectWorkspaceAdapter {
  authorize(request: DesktopDirectWorkspaceRequest): Promise<boolean>;
  read(request: DesktopDirectWorkspaceRequest): DesktopDirectWorkspaceSnapshots;
  publishRead(request: DesktopDirectWorkspaceRequest, authority: DesktopDirectWorkspaceAuthority,
    assign: () => boolean): Promise<boolean>;
}

let trialReader: DesktopDirectWorkspaceAdapter | undefined = undefined;
let nextLeaseTicket: number = 0;
const workspaceLeases = new Map<number, DesktopDirectWorkspaceLease>();

export function installDesktopDirectWorkspaceAdapter(adapter: DesktopDirectWorkspaceAdapter | undefined): void {
  trialReader = adapter;
}

function allRestored(summary: string): boolean {
  if (summary === '无已登记目录') { return true; }
  const match = new RegExp('^([0-9]+)/([0-9]+) 已启用（.*）$').exec(summary);
  return match !== null && Number(match[1]) > 0 && Number(match[1]) === Number(match[2]);
}

function ordinaryId(id: string): boolean {
  return typeof id === 'string' && id.length > 0 &&
    id.length <= 192 && new RegExp('^[A-Za-z0-9_.:-]+$').test(id) && id !== '.' && id !== '..';
}

export function desktopDirectRequestedSession(value: string): string {
  return ordinaryId(value) ? value : '';
}

export function desktopDirectHasSession(data: DesktopDirectWorkspaceData, id: string): boolean {
  return data.groups.some((group: DesktopDirectWorkspaceGroup): boolean =>
    group.sessions.some((session: DesktopDirectWorkspaceSession): boolean => session.id === id));
}

function ownedProjection(input: DesktopDirectWorkspaceData,
  request: DesktopDirectWorkspaceRequest): DesktopDirectWorkspaceData | undefined {
  if (input.source !== DESKTOP_DIRECT_PERSISTENCE_SOURCE || input.fencedRead !== true ||
    input.origin !== request.origin || input.scope !== request.scope ||
    !Array.isArray(input.groups) || input.groups.length === 0 || input.groups.length > 32 ||
    !Array.isArray(input.messages) || input.messages.length > 50) { return undefined; }
  const groups: DesktopDirectWorkspaceGroup[] = [];
  const groupIds = new Set<string>();
  const sessionIds = new Set<string>();
  let selectedGroup: string | undefined;
  for (const group of input.groups) {
    if (!Array.isArray(group.sessions) || groupIds.has(group.id) || typeof group.title !== 'string' ||
      (group.id === '' ? group.title !== '' || group.sessions.length !== 1 :
        !ordinaryId(group.id) || !group.title.trim() || group.title.length > 256)) { return undefined; }
    const sessions: DesktopDirectWorkspaceSession[] = [];
    groupIds.add(group.id);
    for (const row of group.sessions) {
      if (!ordinaryId(row.id) || sessionIds.has(row.id) || sessionIds.size >= 192 ||
        typeof row.title !== 'string' || row.title.length > 256) { return undefined; }
      sessionIds.add(row.id);
      sessions.push({ id: row.id, title: row.title });
      if (row.id === request.selectedSessionId) { selectedGroup = group.id; }
    }
    groups.push({ id: group.id, title: group.title, sessions: sessions });
  }
  const sameSelection: boolean = selectedGroup !== undefined && request.selectedSessionId.length > 0 &&
    request.selectedSessionId === input.sessionId && selectedGroup === input.workspaceId;
  if (input.sessionId ? !sameSelection || input.messages.length === 0 :
    input.workspaceId.length > 0 || input.messages.length > 0 || sessionIds.size > 0) { return undefined; }
  const transcriptRecords = input.transcriptRecords;
  if (transcriptRecords !== undefined && (!sameSelection || !Array.isArray(transcriptRecords) ||
    transcriptRecords.length === 0 || transcriptRecords.length > DESKTOP_DIRECT_TRANSCRIPT_RECORD_LIMIT)) { return undefined; }
  const messages: DesktopDirectWorkspaceMessage[] = [];
  if (sameSelection) {
    const seen = new Set<string>();
    let total = 0;
    for (const row of input.messages) {
      if (!ordinaryId(row.id) || seen.has(row.id) || typeof row.user !== 'boolean' ||
        typeof row.text !== 'string' || !row.text.trim()) { return undefined; }
      total += row.text.length;
      if (total > 65536) { return undefined; }
      seen.add(row.id);
      messages.push({ id: row.id, user: row.user, text: row.text });
    }
  }
  return {
    source: DESKTOP_DIRECT_PERSISTENCE_SOURCE, fencedRead: true, origin: request.origin, scope: request.scope,
    workspaceId: sameSelection ? (selectedGroup ?? '') : '',
    sessionId: sameSelection ? request.selectedSessionId : '', groups: groups, messages: messages,
    transcriptRecords: transcriptRecords?.slice(),
  };
}

export class DesktopDirectWorkspaceLease {
  readonly origin: string;
  readonly scope: string;
  private readonly context: common.Context;
  private readonly grants: Promise<string>;
  private readonly adapter: DesktopDirectWorkspaceAdapter;
  private revoked: boolean = false;
  private used: boolean = false;
  private primedSelection: string = '';
  private primed?: DesktopDirectWorkspacePublications;

  constructor(origin: string, scope: string, context: common.Context,
    grants: Promise<string>, adapter: DesktopDirectWorkspaceAdapter) {
    this.origin = origin;
    this.scope = scope;
    this.context = context;
    this.grants = grants;
    this.adapter = adapter;
  }

  current(): boolean {
    return !this.revoked && trialReader === this.adapter;
  }

  revoke(): void {
    this.revoked = true;
  }

  prime(selectedSession: string, sameLaunch: () => boolean): void {
    if (this.used || this.primed !== undefined || !this.current() || !sameLaunch()) { return; }
    this.primedSelection = selectedSession;
    this.primed = this.load(selectedSession, sameLaunch);
  }

  read(selectedSession: string, sameLaunch: () => boolean): DesktopDirectWorkspacePublications {
    const empty: Promise<DesktopDirectWorkspacePublication | undefined> = Promise.resolve(undefined);
    if (this.used || !this.current() || !sameLaunch()) { return { workspace: empty, history: empty }; }
    this.used = true;
    const pending = this.primed;
    this.primed = undefined;
    if (pending !== undefined && selectedSession !== this.primedSelection) { return { workspace: empty, history: empty }; }
    const reading = pending ?? this.load(selectedSession, sameLaunch);
    const current = (): boolean => this.current() && sameLaunch();
    const guard = (publication: DesktopDirectWorkspacePublication | undefined):
      DesktopDirectWorkspacePublication | undefined => {
      if (publication === undefined || !current()) { return undefined; }
      const result: DesktopDirectWorkspacePublication = {
        value: publication.value,
        commit: async (assign: () => boolean): Promise<boolean> =>
          current() && await publication.commit((): boolean => current() && assign()),
      };
      return result;
    };
    return { workspace: reading.workspace.then(guard), history: reading.history.then(guard) };
  }

  private load(selectedSession: string, sameLaunch: () => boolean): DesktopDirectWorkspacePublications {
    const current = (): boolean => this.current() && sameLaunch();
    const request: DesktopDirectWorkspaceRequest = {
      origin: this.origin,
      scope: this.scope,
      selectedSessionId: desktopDirectRequestedSession(selectedSession),
      context: this.context,
      isCurrent: current,
    };
    const pending = this.startRead(request);
    const publication = async (workspace: boolean): Promise<DesktopDirectWorkspacePublication | undefined> => {
      try {
        const reading = await pending;
        if (reading === undefined) { return undefined; }
        const input = await (workspace ? reading.workspace : reading.history);
        return await this.preparePublication(input, request);
      } catch (_) {
        return undefined;
      }
    };
    return { workspace: publication(true), history: publication(false) };
  }

  private async startRead(request: DesktopDirectWorkspaceRequest): Promise<DesktopDirectWorkspaceSnapshots | undefined> {
    if (!allRestored(await this.grants) || !request.isCurrent()) {
      hilog.warn(0xD5D2, 'DSHM_DIRECT_SOURCE', 'stage=launch-or-grant-unavailable');
      return undefined;
    }
    if (!await this.adapter.authorize(request) || !request.isCurrent()) { return undefined; }
    return this.adapter.read(request);
  }

  private async preparePublication(input: DesktopDirectWorkspaceSnapshot | undefined, request: DesktopDirectWorkspaceRequest):
    Promise<DesktopDirectWorkspacePublication | undefined> {
    const current = request.isCurrent;
    if (input === undefined || !current() || input.authority.scope !== request.scope || !input.authority.generation) {
      return undefined;
    }
    const inputDirectory = input.authority.directory;
    const directory: DirectGrantedDirectoryReceipt | undefined = inputDirectory === undefined ? undefined :
      { path: inputDirectory.path, stamp: inputDirectory.stamp };
    const authority: DesktopDirectWorkspaceAuthority = {
      scope: input.authority.scope, generation: input.authority.generation, directory: directory,
    };
    const value = ownedProjection(input.value, request);
    if (value === undefined || !await this.adapter.authorize(request) || !current()) { return undefined; }
    let used = false;
    return {
      value: value,
      commit: async (assign: () => boolean): Promise<boolean> => {
        if (used || !current()) { return false; }
        used = true;
        return this.adapter.publishRead(request, authority, (): boolean => current() && assign());
      },
    };
  }
}

export function createDesktopDirectWorkspaceLease(origin: string, scope: string,
  context: common.Context, grants: Promise<string>): number {
  const adapter = trialReader;
  if (adapter === undefined || !origin || !scope) { return 0; }
  const id = ++nextLeaseTicket;
  workspaceLeases.set(id, new DesktopDirectWorkspaceLease(origin, scope, context, grants, adapter));
  return id;
}

export function getDesktopDirectWorkspaceLease(ticket: number): DesktopDirectWorkspaceLease | undefined {
  return workspaceLeases.get(ticket);
}

export function dropDesktopDirectWorkspaceLease(ticket: number): void {
  workspaceLeases.get(ticket)?.revoke();
  workspaceLeases.delete(ticket);
}

export class DesktopDirectWorkspaceEpoch {
  private serial: number = 0;
  private leased?: DesktopDirectWorkspaceLease;
  private live: boolean = false;

  begin(lease: DesktopDirectWorkspaceLease): number {
    if (this.live || !lease.current() || this.leased === lease) { return -1; }
    this.leased = lease;
    return ++this.serial;
  }

  current(lease: DesktopDirectWorkspaceLease, token: number): boolean {
    return token >= 0 && this.serial === token && !this.live && this.leased === lease && lease.current();
  }

  cancel(): void {
    this.serial++;
  }

  enterLive(): void {
    this.live = true;
    this.cancel();
  }
}
