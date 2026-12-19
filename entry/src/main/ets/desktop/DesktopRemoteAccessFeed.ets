import { getArray, getBoolean, getRecord, getString } from 'connection';
import type { StreamSink } from 'connection';

interface RemoteAccessBaseline {
  type: string;
  owner: boolean;
  grants?: Object[];
}

function resourceKey(resource?: Object): string {
  const kind = getString(resource, 'kind');
  const id = getString(resource, 'id');
  if (kind === 'global') { return kind; }
  return kind && id !== undefined ? JSON.stringify([kind, id]) : '';
}

function validGrant(grant: Object): boolean {
  const actions = getArray(grant, 'actions');
  return !!resourceKey(getRecord(grant, 'resource')) && actions !== undefined &&
    actions.every((action: Object): boolean => typeof action === 'string');
}

/** One access stream for the workbench and its active panels, with the current snapshot for late subscribers. */
export class DesktopRemoteAccessFeed {
  private readonly subscribers = new Set<StreamSink>();
  private readonly grants = new Map<string, Object>();
  private readonly open: (sink: StreamSink) => (() => void) | undefined;
  private owner?: boolean;
  private stop?: () => void;
  private generation: number = 0;
  private opened: boolean = false;

  constructor(open: (sink: StreamSink) => (() => void) | undefined) { this.open = open; }

  subscribe(sink: StreamSink): () => void {
    this.subscribers.add(sink);
    const owner = this.owner;
    if (owner !== undefined) {
      const snapshot: RemoteAccessBaseline = { type: 'baseline', owner: owner };
      if (!owner) { snapshot.grants = Array.from(this.grants.values()); }
      sink.onItem(snapshot);
    }
    if (!this.opened) { this.start(); }
    return (): void => {
      if (this.subscribers.delete(sink) && this.subscribers.size === 0) { this.reset(); }
    };
  }

  private start(): void {
    if (this.subscribers.size === 0) { return; }
    this.opened = true;
    const generation = ++this.generation;
    const sink: StreamSink = {
      onItem: (frame: Object): void => {
        if (generation === this.generation) { this.receive(frame); }
      },
      onError: (code: string, message: string): void => { this.finish(generation, code, message); },
      onEnd: (): void => { this.finish(generation); }
    };
    const stop = this.open(sink);
    if (generation !== this.generation) { stop?.(); return; }
    this.stop = stop;
    if (stop === undefined) { this.finish(generation); }
  }

  private receive(frame: Object): void {
    const type = getString(frame, 'type');
    if (type === 'baseline') {
      const owner = getBoolean(frame, 'owner');
      const grants = getArray(frame, 'grants');
      // rc.4 owner baselines contain exactly type and owner. Reject extra or inherited
      // fields before caching, otherwise replay could turn an invalid frame into a grant.
      const fields: string[] = owner === true ? Object.keys(frame) : [];
      if (owner === undefined || (owner && (fields.length !== 2 || !fields.includes('type') || !fields.includes('owner'))) ||
        (!owner && (grants === undefined || !grants.every(validGrant)))) {
        this.finish(this.generation, 'access/invalid-baseline');
        return;
      }
      this.owner = owner;
      this.grants.clear();
      if (!owner) {
        for (const grant of grants ?? []) { this.storeGrant(grant); }
      }
    } else if (this.owner === true || getBoolean(frame, 'owner') === true) {
      // The owner receives only one baseline per follow stream and never receives deltas.
      this.finish(this.generation, 'access/invalid-owner-frame');
      return;
    } else if (this.owner === false) {
      if (type === 'upsert') { this.storeGrant(getRecord(frame, 'grant')); }
      else if (type === 'remove') { this.grants.delete(resourceKey(getRecord(frame, 'resource'))); }
    }
    for (const sink of Array.from(this.subscribers)) {
      if (this.subscribers.has(sink)) { sink.onItem(frame); }
    }
  }

  private storeGrant(grant?: Object): void {
    const key = resourceKey(getRecord(grant, 'resource'));
    const actions = getArray(grant, 'actions');
    if (!key) { return; }
    if (grant !== undefined && actions !== undefined && actions.every((action: Object): boolean => typeof action === 'string')) {
      this.grants.set(key, grant);
    } else {
      this.grants.delete(key);
    }
  }

  private finish(generation: number, code?: string, message: string = ''): void {
    if (generation !== this.generation) { return; }
    const subscribers = Array.from(this.subscribers);
    this.subscribers.clear();
    this.reset();
    for (const sink of subscribers) {
      if (code === undefined) { sink.onEnd(); }
      else { sink.onError(code, message); }
    }
  }

  private reset(): void {
    this.generation++;
    const stop = this.stop;
    this.stop = undefined;
    this.opened = false;
    this.owner = undefined;
    this.grants.clear();
    stop?.();
  }
}
