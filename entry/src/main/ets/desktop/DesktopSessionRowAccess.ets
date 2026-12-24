import { getArray, getBoolean, getRecord, getString } from 'connection';
import { FILE_UPLOAD_ENDPOINT, SESSION_CANCEL_ENDPOINT, SESSION_FORK_ENDPOINT, SESSION_PROMPT_ENDPOINT, SESSION_RENAME_ENDPOINT,
  SESSION_STATUS_MARK_ENDPOINT, WORKSPACE_ARCHIVE_SESSION_ENDPOINT,
  WORKSPACE_DELETE_ENDPOINT, WORKSPACE_PIN_SESSION_ENDPOINT, WORKSPACE_RENAME_ENDPOINT,
  WORKSPACE_UNARCHIVE_SESSION_ENDPOINT, WORKSPACE_UNPIN_SESSION_ENDPOINT } from 'dshcompat';

/** The only global grant the landing picker needs: opening the system folder picker. */
const DIRECTORY_PICKER_ENDPOINT: string = 'directoryPicker/pick';
const DIRECTORY_PICK: number = 1;
const RENAME: number = 1;
const FORK: number = 2;
const ARCHIVE: number = 4;
const PIN: number = 8;
const UNPIN: number = 16;
const RESTORE: number = 32;
const MARK: number = 64;
const PROMPT: number = 128;
const CANCEL: number = 256;
const UPLOAD: number = 512;
const WORKSPACE_RENAME: number = 1;
const WORKSPACE_DELETE: number = 2;

function rowActionBit(endpoint: string): number {
  switch (endpoint) {
    case SESSION_RENAME_ENDPOINT: return RENAME;
    case SESSION_FORK_ENDPOINT: return FORK;
    case WORKSPACE_ARCHIVE_SESSION_ENDPOINT: return ARCHIVE;
    case WORKSPACE_PIN_SESSION_ENDPOINT: return PIN;
    case WORKSPACE_UNPIN_SESSION_ENDPOINT: return UNPIN;
    case WORKSPACE_UNARCHIVE_SESSION_ENDPOINT: return RESTORE;
    case SESSION_STATUS_MARK_ENDPOINT: return MARK;
    case SESSION_PROMPT_ENDPOINT: return PROMPT;
    case SESSION_CANCEL_ENDPOINT: return CANCEL;
    case FILE_UPLOAD_ENDPOINT: return UPLOAD;
    default: return 0;
  }
}

function workspaceActionBit(endpoint: string): number {
  if (endpoint === WORKSPACE_RENAME_ENDPOINT) { return WORKSPACE_RENAME; }
  return endpoint === WORKSPACE_DELETE_ENDPOINT ? WORKSPACE_DELETE : 0;
}

function directoryActionBit(endpoint: string): number {
  return endpoint === DIRECTORY_PICKER_ENDPOINT ? DIRECTORY_PICK : 0;
}

function validGrant(grant: Object): boolean {
  const resource = getRecord(grant, 'resource');
  const kind = getString(resource, 'kind');
  const actions = getArray(grant, 'actions');
  return kind !== undefined && (kind === 'global' || getString(resource, 'id') !== undefined) &&
    actions !== undefined && actions.every((action: Object): boolean => typeof action === 'string');
}

/** Resource-specific grants for the sidebar and composer actions. Global grants use a distinct resource. */
export class DesktopSessionRowAccess {
  private owner: boolean = false;
  private ready: boolean = false;
  private directory: boolean = false;
  private readonly sessions = new Map<string, number>();
  private readonly workspaces = new Map<string, number>();

  allows(session: string, endpoint: string): boolean {
    const bit = rowActionBit(endpoint);
    return !!session && bit !== 0 && this.ready && (this.owner || ((this.sessions.get(session) ?? 0) & bit) !== 0);
  }

  allowsWorkspace(workspace: string, endpoint: string): boolean {
    const bit = workspaceActionBit(endpoint);
    return !!workspace && bit !== 0 && this.ready && (this.owner || ((this.workspaces.get(workspace) ?? 0) & bit) !== 0);
  }

  /** A global baseline always wins it; otherwise only a matching directoryPicker/pick action does. */
  allowsDirectoryPicker(): boolean {
    return this.ready && (this.owner || this.directory);
  }

  reset(): boolean {
    const changed = this.owner || this.directory || this.sessions.size > 0 || this.workspaces.size > 0;
    this.ready = false;
    this.owner = false;
    this.directory = false;
    this.sessions.clear();
    this.workspaces.clear();
    return changed;
  }

  unavailable(): boolean {
    // Owner access does not depend on the stream after a valid owner baseline.
    return this.owner ? false : this.reset();
  }

  observe(frame: Object): boolean {
    const type = getString(frame, 'type');
    if (type === 'baseline') {
      const owner = getBoolean(frame, 'owner');
      const grants = getArray(frame, 'grants');
      if (owner === undefined || (!owner && (grants === undefined || !grants.every(validGrant)))) { return this.reset(); }
      this.reset();
      this.ready = true;
      this.owner = owner;
      if (!owner) {
        for (const grant of grants ?? []) { this.setGrant(grant); }
      }
      return true;
    }
    if (!this.ready || this.owner) { return false; }
    if (type === 'upsert') { return this.setGrant(getRecord(frame, 'grant')); }
    if (type === 'remove') {
      const resource = getRecord(frame, 'resource');
      const kind = getString(resource, 'kind');
      if (kind === 'global') { return this.setDirectory(false); }
      const id = getString(resource, 'id');
      const grants = this.grantsFor(kind);
      return !!id && grants?.delete(id) === true;
    }
    return false;
  }

  private grantsFor(kind?: string): Map<string, number> | undefined {
    return kind === 'session' ? this.sessions : kind === 'workspace' ? this.workspaces : undefined;
  }

  private setDirectory(allowed: boolean): boolean {
    if (this.directory === allowed) { return false; }
    this.directory = allowed;
    return true;
  }

  private setGrant(grant?: Object): boolean {
    const resource = getRecord(grant, 'resource');
    const kind = getString(resource, 'kind');
    const actions = getArray(grant, 'actions');
    if (kind === 'global') {
      let directoryBits = 0;
      if (actions !== undefined && actions.every((action: Object): boolean => typeof action === 'string')) {
        for (const action of actions) {
          if (typeof action === 'string') { directoryBits |= directoryActionBit(action); }
        }
      }
      return this.setDirectory(directoryBits !== 0);
    }
    const id = getString(resource, 'id');
    const grants = this.grantsFor(kind);
    if (grants === undefined || !id) { return false; }
    let bits = 0;
    if (actions !== undefined && actions.every((action: Object): boolean => typeof action === 'string')) {
      for (const action of actions) {
        if (typeof action === 'string') { bits |= kind === 'workspace' ? workspaceActionBit(action) : rowActionBit(action); }
      }
    }
    if (bits === 0) { return grants.delete(id); }
    if (grants.get(id) === bits) { return false; }
    grants.set(id, bits);
    return true;
  }
}
