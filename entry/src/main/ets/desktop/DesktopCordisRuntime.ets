import { getArray, getBoolean, getRecord, getString } from 'connection';
import type { RpcResult } from 'connection';
import { DesktopHostActions, desktopHostItems } from './DesktopHostActions';

const RUNNER: string = 'dynamicCordisRunner/';
const REQUEST_RUN: string = 'cordis/request-run';
const REQUEST_RESOLVED: string = 'cordis/request-run-resolved';

export interface DesktopCordisPackage {
  id: string;
  name: string;
  purpose: string;
  hasClient: boolean;
}

export interface DesktopCordisRow {
  id: string;
  session: string;
  packages: DesktopCordisPackage[];
  running: string;
  runId: string;
  current: string;
  next: string;
  approval: string;
  target: string;
  attemptId: string;
  mode: string;
  status: string;
  problem: string;
}

export interface DesktopCordisSnapshot {
  rows: DesktopCordisRow[];
  inventoryRows: DesktopCordisRow[];
  problem: string;
  removed: Set<string>;
  inventoryReady: boolean;
}

interface DesktopCordisPendingRequest {
  id: string;
  session: string;
  plugin: string;
  mode: string;
  targetPackage: DesktopCordisPackage;
}

function readPendingRequest(raw: Object | undefined): DesktopCordisPendingRequest | undefined {
  if (getBoolean(raw, 'requiresApproval') !== true) { return undefined; }
  const id = getString(raw, 'requestId');
  const session = getString(raw, 'agentId');
  const plugin = getString(raw, 'pluginId');
  const target = getString(raw, 'packageId');
  const mode = getString(raw, 'mode');
  const name = getString(raw, 'name');
  const purpose = getString(raw, 'purpose');
  if (!id || !session || !plugin || !target || (mode !== 'run' && mode !== 'update') ||
    name === undefined || purpose === undefined) { return undefined; }
  return { id: id, session: session, plugin: plugin, mode: mode,
    targetPackage: { id: target, name: name, purpose: purpose, hasClient: true } };
}

function pendingRow(request: DesktopCordisPendingRequest, row?: DesktopCordisRow): DesktopCordisRow {
  const packages = row?.packages ?? [];
  return {
    id: request.plugin, session: request.session,
    packages: packages.some((item: DesktopCordisPackage): boolean => item.id === request.targetPackage.id)
      ? packages : packages.concat(request.targetPackage),
    running: row?.running ?? '', runId: row?.runId ?? '', current: row?.current ?? '',
    next: request.targetPackage.id, approval: request.id, target: request.targetPackage.id,
    attemptId: row !== undefined && row.approval === request.id ? row.attemptId : '',
    mode: request.mode, status: 'awaiting-approval', problem: ''
  };
}

function rowWithoutApproval(row: DesktopCordisRow): DesktopCordisRow {
  return {
    id: row.id, session: row.session, packages: row.packages, running: row.running, runId: row.runId,
    current: row.current, next: row.next, approval: '', target: '', attemptId: '', mode: '', status: '', problem: ''
  };
}

function readRow(raw: Object): DesktopCordisRow | undefined {
  const id = getString(raw, 'pluginId');
  const session = getString(raw, 'agentId');
  if (!id || !session) { return undefined; }
  const packages: DesktopCordisPackage[] = [];
  for (const item of getArray(raw, 'packages') ?? []) {
    const packageId = getString(item, 'packageId');
    if (packageId) {
      packages.push({ id: packageId, name: getString(item, 'name') || packageId,
        purpose: getString(item, 'purpose') ?? '', hasClient: getBoolean(item, 'hasClientHalf') === true });
    }
  }
  const attempt = getRecord(raw, 'latestRun');
  const status = getString(attempt, 'status') ?? '';
  const active = getRecord(raw, 'activeRun');
  return {
    id: id, session: session, packages: packages,
    running: getString(active, 'packageId') ?? '', runId: getString(active, 'pluginRunId') ?? '',
    current: getString(raw, 'currentPackageId') ?? '', next: getString(raw, 'nextPackageId') ?? '',
    approval: status === 'awaiting-approval' ? getString(attempt, 'approvalRequestId') ?? '' : '',
    target: getString(attempt, 'packageId') ?? '', status: status,
    attemptId: getString(attempt, 'pluginRunId') ?? '', mode: getString(attempt, 'mode') ?? '',
    problem: getString(getRecord(attempt, 'error'), 'message') ?? ''
  };
}

export class DesktopCordisRuntime {
  private readonly host: DesktopHostActions;
  private readonly listeners: Set<(snapshot: DesktopCordisSnapshot) => void> = new Set();
  private readonly pendingRequests: Map<string, DesktopCordisPendingRequest> = new Map();
  private readonly resolvedRequests: Set<string> = new Set();
  private snapshot: DesktopCordisSnapshot = {
    rows: [], inventoryRows: [], problem: '', removed: new Set(), inventoryReady: false
  };
  private enabled: boolean = false;
  private generation: number = 0;
  private approvalRevision: number = 0;
  private reading: boolean = false;
  private queued: boolean = false;

  constructor(host: DesktopHostActions) { this.host = host; }

  watch(listener: (snapshot: DesktopCordisSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    return (): void => { this.listeners.delete(listener); };
  }

  private publish(snapshot: DesktopCordisSnapshot): void {
    this.snapshot = snapshot;
    this.listeners.forEach((listener: (value: DesktopCordisSnapshot) => void): void => {
      if (this.snapshot === snapshot) { listener(snapshot); }
    });
  }

  start(): void {
    this.enabled = true;
    this.refresh();
  }

  reconnect(): void {
    this.generation++;
    const generation = this.generation;
    this.reading = false;
    this.queued = false;
    this.pendingRequests.clear();
    this.resolvedRequests.clear();
    if (this.snapshot.inventoryReady || this.snapshot.rows.length > 0 || this.snapshot.inventoryRows.length > 0 ||
      this.snapshot.problem) {
      this.publish({ rows: [], inventoryRows: [], problem: '', removed: this.snapshot.removed, inventoryReady: false });
    }
    if (generation === this.generation) { this.refresh(); }
  }

  dispose(): void {
    this.enabled = false;
    this.listeners.clear();
    this.reconnect();
  }

  observe(frame: Object): void {
    if (getString(frame, 'type') !== 'emit') { return; }
    const event = getString(frame, 'event');
    if (event === 'cordis/dynamic-package' || event === 'cordis/dynamic-retract') {
      this.refresh();
      return;
    }
    if (event !== REQUEST_RUN && event !== REQUEST_RESOLVED) { return; }
    const generation = this.generation;
    const args = getArray(frame, 'args')?.[0];
    if (event === REQUEST_RUN) {
      const request = readPendingRequest(args);
      if (request !== undefined && !this.resolvedRequests.has(request.id)) {
        const previous = this.pendingRequests.get(request.plugin);
        if (previous?.id !== request.id) {
          if (previous !== undefined) { this.resolvedRequests.add(previous.id); }
          const listed = this.snapshot.inventoryRows.find((row: DesktopCordisRow): boolean =>
            row.id === request.plugin && row.session === request.session);
          if (listed !== undefined && listed.approval && listed.approval !== request.id) {
            this.resolvedRequests.add(listed.approval);
          }
          this.pendingRequests.set(request.plugin, request);
          this.publishApprovalChange();
        }
      }
    } else {
      const id = getString(args, 'requestId');
      const outcome = getString(args, 'outcome');
      if (id && !this.resolvedRequests.has(id) &&
        (outcome === 'approved' || outcome === 'completed' || outcome === 'rejected' ||
          outcome === 'cancelled' || outcome === 'failed')) {
        this.resolvedRequests.add(id);
        this.pendingRequests.forEach((request: DesktopCordisPendingRequest, plugin: string): void => {
          if (request.id === id) { this.pendingRequests.delete(plugin); }
        });
        this.publishApprovalChange();
      }
    }
    if (generation === this.generation) { this.refresh(); }
  }

  private publishApprovalChange(): void {
    this.approvalRevision++;
    const inventoryRows = this.snapshot.inventoryRows;
    this.publish({ rows: this.projectRows(inventoryRows), inventoryRows: inventoryRows, problem: this.snapshot.problem,
      removed: this.snapshot.removed, inventoryReady: false });
  }

  private projectRows(inventoryRows: DesktopCordisRow[]): DesktopCordisRow[] {
    const seen = new Set<string>();
    const rows = inventoryRows.map((row: DesktopCordisRow): DesktopCordisRow => {
      seen.add(row.id);
      const pending = this.pendingRequests.get(row.id);
      if (pending !== undefined && pending.session === row.session) { return pendingRow(pending, row); }
      return this.resolvedRequests.has(row.approval) ? rowWithoutApproval(row) : row;
    });
    this.pendingRequests.forEach((request: DesktopCordisPendingRequest): void => {
      if (!seen.has(request.plugin)) { rows.push(pendingRow(request)); }
    });
    return rows;
  }

  async refresh(): Promise<void> {
    if (!this.enabled) { return; }
    if (this.reading) { this.queued = true; return; }
    const generation = this.generation;
    const revision = this.approvalRevision;
    this.reading = true;
    const result: RpcResult = await this.host.call(RUNNER + 'inventory');
    if (generation !== this.generation) { return; }
    // An inventory issued before a request or resolution cannot supersede that event.
    if (revision === this.approvalRevision) { this.applyInventory(result); }
    if (generation !== this.generation) { return; }
    this.reading = false;
    if (this.queued) {
      this.queued = false;
      this.refresh();
    }
  }

  private applyInventory(result: RpcResult): void {
    // A void or malformed response must not look like an authoritative empty inventory.
    const items = result.ok && Array.isArray(result.value) ? desktopHostItems(result) : undefined;
    const rows: DesktopCordisRow[] = [];
    for (const item of items ?? []) {
      const row = readRow(item);
      if (row !== undefined) { rows.push(row); }
    }
    if (items !== undefined && rows.length === items.length) {
      const live = new Set(rows.map((row: DesktopCordisRow): string => row.id));
      const removed = new Set(this.snapshot.removed);
      this.snapshot.inventoryRows.forEach((row: DesktopCordisRow): void => {
        if (!live.has(row.id)) { removed.add(row.id); }
      });
      live.forEach((id: string): void => { removed.delete(id); });
      this.pendingRequests.clear();
      const approvals = new Set(rows.map((row: DesktopCordisRow): string => row.approval));
      this.resolvedRequests.forEach((id: string): void => {
        if (!approvals.has(id)) { this.resolvedRequests.delete(id); }
      });
      this.publish({ rows: this.projectRows(rows), inventoryRows: rows, problem: '', removed: removed,
        inventoryReady: this.resolvedRequests.size === 0 });
    } else {
      this.publish({ rows: this.snapshot.rows, inventoryRows: this.snapshot.inventoryRows,
        problem: result.error?.message ?? '', removed: this.snapshot.removed, inventoryReady: false });
    }
  }

  run(row: DesktopCordisRow, pkg: DesktopCordisPackage): Promise<ResourceStr> {
    // The host commits host-only runs itself. Client packages must go through the browser runner.
    return this.perform('runHostHalf', { 'agentId': row.session, 'pluginId': row.id, 'packageId': pkg.id,
      'mode': row.current && row.current !== pkg.id ? 'update' : 'run', 'requestId': null,
      'approveFutureVersions': false });
  }

  stop(row: DesktopCordisRow): Promise<ResourceStr> {
    return this.perform('stopFromPanel', { 'agentId': row.session, 'pluginId': row.id });
  }

  remove(row: DesktopCordisRow): Promise<ResourceStr> {
    return this.perform('undefineFromPanel', { 'agentId': row.session, 'pluginId': row.id });
  }

  decline(row: DesktopCordisRow): Promise<ResourceStr> {
    const resolution: Record<string, Object> = { 'ok': false, 'reason': 'rejected' };
    return this.perform('resolveRequestRun', { 'requestId': row.approval, 'resolution': resolution });
  }

  private async perform(method: string, body: Record<string, Object | null>): Promise<ResourceStr> {
    const result: RpcResult = await this.host.call(RUNNER + method, body);
    this.refresh();
    if (result.ok &&
      (getBoolean(result.value, 'ok') === true || getBoolean(result.value, 'accepted') === true ||
        (method === 'stopFromPanel' && getString(result.value, 'reason') === 'not-running'))) { return ''; }
    // WebUI `CordisPanel.tsx:331-348,493-498`：只透出 Host 的 message；reason-only 是内部码，
    // 不直接上屏，统一映射为本地化兜底句（中英文跟随当前 UI 语言）。
    const message = result.error?.message || getString(result.value, 'message') || '';
    if (message !== '') { return message; }
    return $r('app.string.desktop_cordis_operation_failed');
  }
}
