import direct, { DirectAuthorityReadLease, DirectEntry, DirectListing, DirectRead, DirectSessionDirectoryProbe,
  DirectSessionRead, DurableDecodedFrames } from 'libdshdirect.so';
import { AuthorityCwdResolver, AuthorityDirectoryWitness, AuthorityEntry, AuthorityEntryKind, AuthorityFileReader,
  AuthorityOwnerKey, AuthorityOwnerLease, AuthoritySessionSourceRead, AuthorityStartupFence, AuthorityWorkspaceGroup,
  AuthorityWorkspaceReadOptions, AuthorityWorkspaceSelectedSession, AuthorityWorkspaceStartupCandidate,
  AuthorityZstdDecoder } from './AuthorityWorkspaceBinding';
import { DESKTOP_DIRECT_GATE_RETRIES, DESKTOP_DIRECT_PERSISTENCE_SOURCE, DirectGrantedDirectoryReceipt,
  DesktopDirectWorkspaceAuthority, DesktopDirectWorkspaceData, DesktopDirectWorkspaceGroup,
  DesktopDirectWorkspaceSession, DesktopDirectWorkspaceSnapshot, waitDesktopDirectGate } from './DesktopDirectWorkspaceSeed';
import { readDirectStartupWorkspace } from './ReadDirectWorkspace';
import { DirectSessionReadResult, readDirectSession } from './ReadDirectSession';
import { DirectWorkspaceWorkerJob, workerReadEvidence } from './DirectWorkspaceWorkerWire';

const ROOT_ENTRY_LIMIT: number = 512;

interface ObservedPath {
  path: string[];
  stamp: string;
}

class TrialFileReader implements AuthorityFileReader {
  readonly scope: string;
  private readonly handle: number;
  private readonly observed = new Map<string, ObservedPath>();
  private closed: boolean = false;
  private conflict: boolean = false;

  constructor(scope: string, handle: number) {
    this.scope = scope;
    this.handle = handle;
  }

  private remember(path: string[], stamp: string): void {
    const key: string = JSON.stringify(path);
    const previous: ObservedPath | undefined = this.observed.get(key);
    if (previous !== undefined && previous.stamp !== stamp) {
      this.conflict = true;
      throw new Error('stored object changed');
    }
    this.observed.set(key, { path: path.slice(), stamp: stamp });
  }

  async list(relative: string[]): Promise<AuthorityEntry[]> {
    const result: DirectListing | undefined = direct.listDirect(this.handle, relative, ROOT_ENTRY_LIMIT);
    if (result === undefined || this.closed) { throw new Error('directory read failed'); }
    this.remember(relative, result.stamp);
    const rows: AuthorityEntry[] = [];
    const entries: DirectEntry[] = result.entries;
    for (let index: number = 0; index < entries.length; index++) {
      const entry: DirectEntry = entries[index];
      let kind: AuthorityEntryKind = AuthorityEntryKind.Unsupported;
      if (entry.kind === 'file') { kind = AuthorityEntryKind.File; }
      if (entry.kind === 'directory') { kind = AuthorityEntryKind.Directory; }
      rows.push({ name: entry.name, kind: kind });
    }
    return rows;
  }

  async hasSessionDirectory(project: string, name: string): Promise<boolean> {
    if (this.closed) { throw new Error('file reader closed'); }
    const probe: DirectSessionDirectoryProbe | undefined = direct.probeDirectSessionDirectory(this.handle, project, name);
    if (probe === undefined) { throw new Error('session directory probe failed'); }
    this.remember(['sessions', project], probe.stamp);
    return probe.present;
  }

  private read(relative: string[], maximum: number, prefix: boolean): ArrayBuffer {
    if (this.closed) { throw new Error('file reader closed'); }
    const result: DirectRead | undefined = direct.readDirect(this.handle, relative, maximum, prefix);
    if (result === undefined) { throw new Error('file read failed'); }
    this.remember(relative, result.stamp);
    return result.data;
  }

  async readFile(relative: string[], maximum: number): Promise<ArrayBuffer> {
    return this.read(relative, maximum, false);
  }

  async readPrefix(relative: string[], maximum: number): Promise<ArrayBuffer> {
    return this.read(relative, maximum, true);
  }

  async readSessionSource(relative: string[], maximum: number,
    deadlineMs: number): Promise<AuthoritySessionSourceRead> {
    if (this.closed) { throw new Error('file reader closed'); }
    const result: DirectSessionRead | undefined =
      direct.readDirectSessionSource(this.handle, relative, maximum, deadlineMs);
    if (result === undefined) { throw new Error('session read failed'); }
    // The full-file stamp joins the header prefix and directory stamps, so the
    // final verify() also witnesses the bytes this session projection consumed.
    this.remember(relative, result.stamp);
    return { data: result.data, firstFrameBytes: result.firstFrameBytes };
  }

  async verify(): Promise<boolean> {
    if (this.closed || this.conflict) { return false; }
    for (const value of this.observed.values()) {
      if (!direct.verifyDirect(this.handle, value.path, value.stamp)) { return false; }
    }
    return true;
  }

  async close(): Promise<void> {
    if (this.closed) { return; }
    this.closed = true;
    direct.closeDirect(this.handle);
  }
}

class TrialAuthorityFence implements AuthorityStartupFence {
  private readonly home: string;
  private active?: AuthorityOwnerLease;
  private historyRetries: number = 0;

  constructor(home: string) { this.home = home; }

  private generation(expected: string): string | undefined {
    const permit: DirectAuthorityReadLease | undefined = direct.tryAcquireDirectAuthorityRead(this.home, expected);
    if (permit === undefined) { return undefined; }
    try {
      return permit.generation && (!expected || permit.generation === expected) ? permit.generation : undefined;
    } finally {
      direct.closeDirectAuthorityRead(permit.handle);
    }
  }

  async begin(owner: AuthorityOwnerKey): Promise<AuthorityOwnerLease | undefined> {
    if (this.active !== undefined) { return undefined; }
    const generation = this.generation('');
    if (generation === undefined) { return undefined; }
    const lease: AuthorityOwnerLease = { owner: owner, generation: generation };
    this.active = lease;
    return lease;
  }

  async isCurrent(lease: AuthorityOwnerLease): Promise<boolean> {
    if (this.active !== lease) { return false; }
    // The published workspace can be committing on the main thread's exclusive reader gate.
    while (this.generation(lease.generation) !== lease.generation) {
      if (this.historyRetries <= 0) { return false; }
      this.historyRetries--;
      await waitDesktopDirectGate();
      if (this.active !== lease) { return false; }
    }
    return true;
  }

  workspacePublished(): void { this.historyRetries = DESKTOP_DIRECT_GATE_RETRIES; }

  capturedGeneration(): string | undefined { return this.active?.generation; }
}

class TrialDirectoryWitness implements AuthorityDirectoryWitness {
  readonly canonical: string;
  private readonly handle: number;
  private readonly stamp: string;

  constructor(path: string, handle: number, stamp: string) {
    this.canonical = path;
    this.handle = handle;
    this.stamp = stamp;
  }

  async confirm(): Promise<boolean> {
    return direct.verifyDirect(this.handle, [], this.stamp);
  }

  close(): void {
    direct.closeDirect(this.handle);
  }
}

class TrialGrantedDirectoryWitness implements AuthorityDirectoryWitness {
  readonly canonical: string;
  readonly stamp: string;

  constructor(path: string, stamp: string) { this.canonical = path; this.stamp = stamp; }

  async confirm(): Promise<boolean> {
    return direct.stampDirectGrantedDirectory(this.canonical) === this.stamp;
  }
}

class TrialDirectoryResolver implements AuthorityCwdResolver {
  private readonly appFiles: string;
  private readonly grantPaths: string[];
  private granted?: TrialGrantedDirectoryWitness;
  private readonly retained: TrialDirectoryWitness[] = [];

  constructor(appFiles: string, grantPaths: string[]) {
    this.appFiles = appFiles;
    this.grantPaths = grantPaths;
  }

  receipt(path: string): DirectGrantedDirectoryReceipt | undefined {
    const granted = this.granted;
    return granted !== undefined && granted.canonical === path ? { path: path, stamp: granted.stamp } : undefined;
  }

  async resolveAuthorizedDirectory(path: string): Promise<AuthorityDirectoryWitness | undefined> {
    if (path !== this.appFiles && !path.startsWith(this.appFiles + '/')) {
      if (!this.grantPaths.includes(path)) { return undefined; }
      const stamp: string | undefined = direct.stampDirectGrantedDirectory(path);
      if (stamp === undefined) { return undefined; }
      const witness: TrialGrantedDirectoryWitness = new TrialGrantedDirectoryWitness(path, stamp);
      this.granted = witness;
      return witness;
    }
    const handle: number | undefined = direct.openDirectHome(path);
    if (handle === undefined) { return undefined; }
    const stamp: string | undefined = direct.stampDirectDirectory(handle);
    if (stamp === undefined) {
      direct.closeDirect(handle);
      return undefined;
    }
    const witness = new TrialDirectoryWitness(path, handle, stamp);
    this.retained.push(witness);
    return witness;
  }

  close(): void {
    for (const witness of this.retained) { witness.close(); }
  }
}

class TrialWorkspaceDecoder implements AuthorityZstdDecoder {
  decodeChecked(frame: ArrayBuffer, maximumOutput: number): ArrayBuffer {
    const result: DurableDecodedFrames | undefined = direct.decodeDurableZstd(frame, maximumOutput);
    if (result === undefined || result.firstFrameBytes !== result.data.byteLength) { throw new Error('invalid complete frame'); }
    return result.data;
  }
}

function directWorkspaceGroups(input: AuthorityWorkspaceGroup[]): DesktopDirectWorkspaceGroup[] {
  const groups: DesktopDirectWorkspaceGroup[] = [];
  for (const group of input) {
    groups.push({ id: group.id, title: group.title, sessions: [] });
  }
  return groups;
}

export async function readSelectedWorkspaceInWorker(job: DirectWorkspaceWorkerJob,
  workspaceReady?: (snapshot: DesktopDirectWorkspaceSnapshot) => void):
  Promise<DesktopDirectWorkspaceSnapshot | undefined> {
  const started: number = Date.now();
  workerReadEvidence('read-begin', started);
  const handle: number | undefined = direct.openDirectHome(job.home);
  if (handle === undefined) {
    workerReadEvidence('scope-unavailable', started);
    return undefined;
  }
  const reader: TrialFileReader = new TrialFileReader(job.scope, handle);
  const cwd: TrialDirectoryResolver = new TrialDirectoryResolver(job.appFiles, job.grantPaths);
  try {
    const owner: AuthorityOwnerKey = { origin: job.origin, scope: job.scope };
    const fence: TrialAuthorityFence = new TrialAuthorityFence(job.home);
    const options: AuthorityWorkspaceReadOptions = {
      owner: owner, fence: fence, reader: reader,
      cwdResolver: cwd, compression: job.compression, decoder: new TrialWorkspaceDecoder(),
    };
    const publishWorkspace = (registry: AuthorityWorkspaceGroup[]): void => {
      const generation = fence.capturedGeneration();
      if (workspaceReady === undefined || generation === undefined) { return; }
      const value: DesktopDirectWorkspaceData = {
        source: DESKTOP_DIRECT_PERSISTENCE_SOURCE, fencedRead: true, origin: job.origin, scope: job.scope,
        workspaceId: '', sessionId: '', groups: directWorkspaceGroups(registry), messages: [],
      };
      const authority: DesktopDirectWorkspaceAuthority = { scope: job.scope, generation: generation };
      const workspace: DesktopDirectWorkspaceSnapshot = { value: value, authority: authority };
      workerReadEvidence('workspace-confirmed', started, value.groups.length);
      workspaceReady(workspace);
      fence.workspacePublished();
    };
    const candidate: AuthorityWorkspaceStartupCandidate | undefined = await readDirectStartupWorkspace(options, job.sessionId,
      workspaceReady === undefined ? undefined : publishWorkspace);
    if (candidate === undefined) {
      workerReadEvidence(fence.capturedGeneration() === undefined ? 'writer-authority-unavailable' : 'workspace-declined', started);
      return undefined;
    }
    const selected: AuthorityWorkspaceSelectedSession | undefined = candidate.selected;
    const session: DirectSessionReadResult | undefined =
      selected === undefined ? undefined : await readDirectSession(reader, selected.header, job.deadlineAt);
    // A session decode that finishes at or past the shared job deadline must not
    // add a stale history reply; the phased workspace already sent is left intact.
    if (Date.now() >= job.deadlineAt) {
      workerReadEvidence('session-expired', started);
      return undefined;
    }
    const groups = directWorkspaceGroups(candidate.groups);

    let workspaceId: string = '';
    let sessionId: string = '';
    if (selected !== undefined && session !== undefined && session.messages.length > 0) {
      workspaceId = selected.workspaceId;
      sessionId = selected.header.id;
      const row: DesktopDirectWorkspaceSession = { id: sessionId, title: session.title };
      if (workspaceId) {
        const group: DesktopDirectWorkspaceGroup | undefined = groups.find((item: DesktopDirectWorkspaceGroup): boolean =>
          item.id === workspaceId);
        if (group === undefined) { return undefined; }
        group.sessions.push(row);
      } else {
        groups.push({ id: '', title: '', sessions: [row] });
      }
    } else if (selected !== undefined) {
      workerReadEvidence('session-declined', started);
    }
    if (groups.length === 0 || (!sessionId && workspaceReady !== undefined)) { return undefined; }
    // Recheck all workspace, session and directory witnesses inside the worker's native environment.
    const generation = fence.capturedGeneration();
    if (generation === undefined || !await candidate.confirm()) {
      workerReadEvidence('read-invalidated', started);
      return undefined;
    }
    const data: DesktopDirectWorkspaceData = {
      source: DESKTOP_DIRECT_PERSISTENCE_SOURCE, fencedRead: true, origin: job.origin, scope: job.scope,
      workspaceId: workspaceId, sessionId: sessionId, groups: groups,
      messages: sessionId ? (session?.messages ?? []) : [],
      transcriptRecords: sessionId ? session?.transcriptRecords : undefined,
    };
    workerReadEvidence('read-confirmed', started, groups.length, data.messages.length);
    const path: string = sessionId ? (selected?.header.cwd ?? '') : '';
    const directory = path.length === 0 ? undefined : cwd.receipt(path);
    if (path && directory === undefined && path !== job.appFiles && !path.startsWith(job.appFiles + '/')) { return undefined; }
    const authority: DesktopDirectWorkspaceAuthority = { scope: job.scope, generation: generation, directory: directory };
    return { value: data, authority: authority };
  } catch (_) {
    workerReadEvidence('source-unavailable', started);
    return undefined;
  } finally {
    cwd.close();
    await reader.close();
  }
}
