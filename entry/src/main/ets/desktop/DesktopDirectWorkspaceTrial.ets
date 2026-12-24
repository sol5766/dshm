import { common } from '@kit.AbilityKit';
import { MessageEvents, worker } from '@kit.ArkTS';
import { CoreStore } from 'hostruntime';
import type { DesktopStartupStorageBinding } from './DesktopStorageBindingAuthority';
import { publishDesktopStorageBinding } from './DesktopStorageBindingReceipt';
import { BundledStorageAuthority, matchesInstalledStorageAuthority } from './BundledStorageAuthority';
import { HostStore, restoredWorkspacePickerPaths } from 'platform';
import direct, { DirectAuthorityReadLease } from 'libdshdirect.so';
import { DESKTOP_DIRECT_GATE_RETRIES, DESKTOP_DIRECT_GATE_RETRY_MS, DesktopDirectWorkspaceAdapter,
  DesktopDirectWorkspaceAuthority, DesktopDirectWorkspaceRequest, DesktopDirectWorkspaceSnapshot,
  DesktopDirectWorkspaceSnapshots, waitDesktopDirectGate } from './DesktopDirectWorkspaceSeed';
import { DirectWorkspaceWorkerJob, decodeWorkerReply, encodeWorkerJob, workerReadEvidence } from './DirectWorkspaceWorkerWire';

const WORKER_PATH: string = 'entry/ets/workers/DesktopDirectWorkspaceWorker.ets';
const WAIT_MS: number = 800;

function emptyWorkspaceRead(): DesktopDirectWorkspaceSnapshots {
  const empty: Promise<DesktopDirectWorkspaceSnapshot | undefined> = Promise.resolve(undefined);
  return { workspace: empty, history: empty };
}

function readFromWorker(job: DirectWorkspaceWorkerJob, started: number): DesktopDirectWorkspaceSnapshots {
  const input: string | undefined = encodeWorkerJob(job);
  if (input === undefined) { return emptyWorkspaceRead(); }
  // One absolute deadline is shared by the main thread, the wire and the Worker.
  // Message acceptance is decided when the reply arrives, never from a queued timer.
  const deadline: number = job.deadlineAt;
  let current: worker.ThreadWorker | undefined;
  let timeout: number = -1;
  let settled: boolean = false;
  let workspaceSettled: boolean = false;
  let resolveWorkspace = (value: DesktopDirectWorkspaceSnapshot | undefined): void => {};
  let resolveHistory = (value: DesktopDirectWorkspaceSnapshot | undefined): void => {};
  const workspace = new Promise<DesktopDirectWorkspaceSnapshot | undefined>((resolve) => { resolveWorkspace = resolve; });
  const history = new Promise<DesktopDirectWorkspaceSnapshot | undefined>((resolve) => { resolveHistory = resolve; });
  const finishWorkspace = (result: DesktopDirectWorkspaceSnapshot | undefined): void => {
    if (workspaceSettled) { return; }
    workspaceSettled = true;
    resolveWorkspace(result);
  };
  const finish = (result: DesktopDirectWorkspaceSnapshot | undefined): void => {
    if (settled) { return; }
    settled = true;
    if (timeout >= 0) { clearTimeout(timeout); }
    try { current?.terminate(); } catch (_) {}
    finishWorkspace(undefined);
    resolveHistory(result);
  };
  const unavailable = (): void => {
    if (!settled) { workerReadEvidence('worker-unavailable', started); }
    finish(undefined);
  };
  const expired = (): void => {
    if (!settled) { workerReadEvidence('worker-expired', started); }
    finish(undefined);
  };
  try {
    current = new worker.ThreadWorker(WORKER_PATH, { name: 'dsh-direct-read' });
    current.onmessage = (event: MessageEvents): void => {
      if (settled) { return; }
      // Reject a reply that arrives at or after the deadline before any decode work,
      // even if the queued timeout callback has not run yet.
      if (Date.now() >= deadline) { expired(); return; }
      try {
        const reply = decodeWorkerReply(event.data, job);
        // A reply can become stale while its envelope is being decoded, so the same
        // deadline is checked again before it may settle either phase.
        if (Date.now() >= deadline) { expired(); return; }
        if (reply === undefined) { unavailable(); }
        else if (reply.phase === 'workspace') { finishWorkspace(reply.snapshot); }
        else { finish(reply.snapshot); }
      } catch (_) {
        unavailable();
      }
    };
    current.onmessageerror = unavailable;
    current.onAllErrors = unavailable;
    current.onerror = unavailable;
    current.onexit = unavailable;
    const remaining: number = deadline - Date.now();
    timeout = setTimeout((): void => {
      workerReadEvidence('worker-timeout', started);
      finish(undefined);
    }, remaining > 0 ? remaining : 0);
    current.postMessage(input);
  } catch (_) {
    unavailable();
  }
  return { workspace: workspace, history: history };
}

export class DesktopDirectWorkspaceTrial implements DesktopDirectWorkspaceAdapter {
  private readonly context: common.UIAbilityContext;
  private readonly scope: string;
  private readonly capability: BundledStorageAuthority;
  private readonly binding: DesktopStartupStorageBinding;
  private readEpoch: number = 0;
  private readonly readIds: WeakMap<DesktopDirectWorkspaceRequest, number> = new WeakMap();
  private publicationDeadline: number = 0;

  constructor(context: common.UIAbilityContext, scope: string, capability: BundledStorageAuthority,
    binding: DesktopStartupStorageBinding) {
    this.context = context;
    this.scope = scope;
    this.capability = capability;
    this.binding = binding;
  }

  private currentOwner(request: DesktopDirectWorkspaceRequest): boolean {
    return request.isCurrent() && request.context === this.context && request.scope === this.scope &&
      HostStore.readLocalStartupOrigin(this.context, this.scope) === request.origin;
  }

  async authorize(request: DesktopDirectWorkspaceRequest): Promise<boolean> {
    return this.currentOwner(request);
  }

  read(request: DesktopDirectWorkspaceRequest): DesktopDirectWorkspaceSnapshots {
    const started: number = Date.now();
    const id: number = ++this.readEpoch;
    try {
      if (!this.currentOwner(request)) { return emptyWorkspaceRead(); }
      const home: string = new CoreStore(this.scope).homeDir();
      // The same absolute value becomes the job deadline and the publication deadline.
      const deadline: number = started + WAIT_MS;
      const job: DirectWorkspaceWorkerJob = { id: id, origin: request.origin, scope: request.scope,
        home: home, appFiles: this.context.filesDir, sessionId: request.selectedSessionId,
        grantPaths: restoredWorkspacePickerPaths(this.context), compression: this.binding.receipt.encoding,
        deadlineAt: deadline };
      this.readIds.set(request, id);
      this.publicationDeadline = deadline;
      workerReadEvidence('worker-dispatched', started);
      const reading = readFromWorker(job, started);
      const check = (result: DesktopDirectWorkspaceSnapshot | undefined, stage: string):
        DesktopDirectWorkspaceSnapshot | undefined => {
        if (result === undefined || id !== this.readEpoch || !this.currentOwner(request) ||
          request.selectedSessionId !== job.sessionId) { return undefined; }
        workerReadEvidence(stage, started, result.value.groups.length, result.value.messages.length);
        return result;
      };
      return {
        workspace: reading.workspace.then((result: DesktopDirectWorkspaceSnapshot | undefined):
          DesktopDirectWorkspaceSnapshot | undefined => check(result, 'worker-workspace-confirmed')),
        history: reading.history.then((result: DesktopDirectWorkspaceSnapshot | undefined):
          DesktopDirectWorkspaceSnapshot | undefined => check(result, 'worker-confirmed')),
      };
    } catch (_) {
      return emptyWorkspaceRead();
    }
  }
  async publishRead(request: DesktopDirectWorkspaceRequest, authority: DesktopDirectWorkspaceAuthority,
    assign: () => boolean): Promise<boolean> {
    const started: number = Date.now();
    const deadline = this.publicationDeadline;
    try {
      if (authority.scope !== request.scope || !authority.generation) { return false; }
      const directory = authority.directory;
      const home: string = new CoreStore(this.scope).homeDir();
      let retries: number = 0;
      while (this.readIds.get(request) === this.readEpoch && this.currentOwner(request)) {
        if (directory !== undefined && !restoredWorkspacePickerPaths(this.context).includes(directory.path)) {
          return false;
        }
        let gateUnavailable: boolean = false;
        const committed = publishDesktopStorageBinding(home, this.binding.receipt, (): boolean => {
          const permit: DirectAuthorityReadLease | undefined = direct.tryAcquireDirectAuthorityRead(home, authority.generation);
          if (permit === undefined) {
            gateUnavailable = true;
            return false;
          }
          try {
            return permit.generation === authority.generation && this.currentOwner(request) &&
              matchesInstalledStorageAuthority(this.scope, this.capability) && this.binding.stillCurrent() &&
              (directory === undefined || direct.stampDirectGrantedDirectory(directory.path) === directory.stamp) && assign();
          } finally {
            direct.closeDirectAuthorityRead(permit.handle);
          }
        });
        if (committed || !gateUnavailable) { return committed; }
        if (retries >= DESKTOP_DIRECT_GATE_RETRIES || Date.now() + DESKTOP_DIRECT_GATE_RETRY_MS >= deadline) {
          workerReadEvidence('worker-publication-declined', started);
          return false;
        }
        retries++;
        await waitDesktopDirectGate();
        if (Date.now() >= deadline) { return false; }
      }
      return false;
    } catch (_) {
      return false;
    }
  }
}
