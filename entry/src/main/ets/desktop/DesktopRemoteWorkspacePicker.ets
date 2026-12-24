import { LengthMetrics } from '@kit.ArkUI';
import { dialogMaterial } from 'platform';
import { KeyCode } from '@kit.InputKit';
import { Fs, Radius, Sp } from 'appstate';
import { getArray, getBoolean, getField, getString, isRecord, RpcCancellation } from 'connection';
import type { DesktopHostActions } from './DesktopHostActions';
import { desktopFocusBox } from './DesktopFocus';
import { DESKTOP_HAIRLINE_BORDER, DESKTOP_RADIUS_PANEL, DESKTOP_TYPE_SMALL_LINE, DESKTOP_TYPE_BODY_LINE, DESKTOP_TYPE_TABLE_LINE } from './DesktopSurfaceTokens';

const REMOTE_PANE_MIN_WIDTH: number = 256;
const REMOTE_PANE_GAP: number = 12;
const REMOTE_DUAL_PANE_MIN_WIDTH: number =
  REMOTE_PANE_MIN_WIDTH * 2 + REMOTE_PANE_GAP * 2 + DESKTOP_HAIRLINE_BORDER;

interface RemoteFolder {
  ordinal: number;
  folded: string;
  name: string;
  path: string;
  hidden: boolean;
}

interface RemoteListing {
  path: string;
  home?: string;
  crumbs: RemoteFolder[];
  entries: RemoteFolder[];
  truncated: boolean;
}

// Keep the remote platform's spelling. Never use local path resolution or a local filesystem API.
function remoteAbsolute(path: string): boolean {
  return path.length > 0 && path.length <= 8192 && !path.includes('\u0000') &&
    (path.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(path) || /^\\\\[^\\/]+[\\/][^\\/]+/.test(path));
}

function remoteFolderName(name: string): boolean {
  return name.trim().length > 0 && name !== '.' && name !== '..' &&
    !name.includes('/') && !name.includes('\\') && !name.includes('\u0000');
}

function remoteFolderRows(raw: Object, key: string): RemoteFolder[] | undefined {
  const items = getArray(raw, key);
  if (items === undefined) { return undefined; }
  const rows: RemoteFolder[] = [];
  for (const item of items) {
    const path = getString(item, 'path');
    const name = getString(item, 'name');
    const hidden = getBoolean(item, 'hidden');
    if (path === undefined || !remoteAbsolute(path) || name === undefined || !name || hidden === undefined) {
      return undefined;
    }
    rows.push({ name: name, path: path, hidden: hidden, ordinal: rows.length, folded: name.toLowerCase() });
  }
  return rows;
}

function remoteListing(raw: Object | undefined): RemoteListing | undefined {
  if (raw === undefined || !isRecord(raw)) { return undefined; }
  const path = getString(raw, 'path');
  const home = getString(raw, 'home');
  const truncated = getBoolean(raw, 'truncated');
  if (path === undefined || !remoteAbsolute(path) || truncated === undefined) { return undefined; }
  if (getField(raw, 'home') !== undefined) {
    if (home === undefined || !remoteAbsolute(home)) { return undefined; }
  }
  const crumbs = remoteFolderRows(raw, 'crumbs');
  const entries = remoteFolderRows(raw, 'entries');
  if (entries === undefined || crumbs === undefined || !crumbs.length || crumbs[crumbs.length - 1].path !== path) {
    return undefined;
  }
  if (home === undefined) {
    return { path: path, crumbs: crumbs, entries: entries, truncated: truncated };
  }
  return { path: path, home: home, crumbs: crumbs, entries: entries, truncated: truncated };
}

// Miller columns keep their data sources across selection changes. Only the
// rows exposed by LazyForEach receive buttons and an ArkUI measurement.
class RemoteFolderSource implements IDataSource {
  private listeners: DataChangeListener[] = [];
  private entries?: RemoteFolder[];
  private rows: RemoteFolder[] = [];
  private epoch: number = 0;
  private needle: string = '';
  private selected: string = '';
  private showHidden: boolean = false;

  totalCount(): number { return this.rows.length; }
  getData(index: number): RemoteFolder { return this.rows[index]; }
  registerDataChangeListener(listener: DataChangeListener): void {
    if (!this.listeners.includes(listener)) { this.listeners.push(listener); }
  }
  unregisterDataChangeListener(listener: DataChangeListener): void {
    this.listeners = this.listeners.filter((other: DataChangeListener): boolean => other !== listener);
  }
  key(row: RemoteFolder): string { return this.epoch + '-' + row.ordinal; }
  includes(row: RemoteFolder): boolean {
    return this.entries?.[row.ordinal] === row && this.rows.includes(row);
  }
  selectedIndex(): number {
    return this.rows.findIndex((entry: RemoteFolder): boolean => entry.path === this.selected);
  }

  update(level: RemoteListing | undefined, selected: string, showHidden: boolean, prefix: string): void {
    const entries = level?.entries;
    const needle = prefix.toLowerCase();
    const changed = this.entries !== entries;
    if (!changed && this.needle === needle && this.showHidden === showHidden && this.selected === selected) { return; }
    if (changed) { this.epoch++; }
    this.entries = entries;
    this.needle = needle;
    this.showHidden = showHidden;
    this.selected = selected;
    const rows: RemoteFolder[] = entries ?? [];
    // Dot prefixes reveal matching hidden names. A zero-match prefix leaves
    // the level intact. The selected entry always anchors its child column.
    const includeHidden = showHidden || needle.startsWith('.');
    const matches = (entry: RemoteFolder): boolean =>
      (includeHidden || !entry.hidden) && entry.folded.startsWith(needle);
    const narrow = needle !== '' && rows.some(matches);
    const next: RemoteFolder[] = !narrow && showHidden ? rows : rows.filter((row: RemoteFolder): boolean =>
      row.path === selected || (narrow ? matches(row) : !row.hidden));
    if (!changed && next.length === this.rows.length &&
      next.every((row: RemoteFolder, i: number): boolean => row === this.rows[i])) { return; }
    this.rows = next;
    this.listeners.forEach((listener: DataChangeListener): void => { listener.onDataReloaded(); });
  }
}

function remoteSeparator(level: RemoteListing): string {
  const first: string = level.crumbs.length > 0 ? level.crumbs[0].path : level.path;
  const anchor: string = level.home ?? first;
  return anchor.includes('\\') ? '\\' : '/';
}

function directoryPart(level: RemoteListing, draft: string): string {
  const slash: number = draft.lastIndexOf('/');
  const cut: number = remoteSeparator(level) === '\\' ? Math.max(slash, draft.lastIndexOf('\\')) : slash;
  return draft.slice(0, cut + 1);
}

function directoryAnswers(level: RemoteListing, directory: string, scanned: string): boolean {
  const separator: string = remoteSeparator(level);
  const full: string = level.path.endsWith(separator) ? level.path : level.path + separator;
  return directory.length > 0 && (directory === full || directory === scanned);
}

function trail(level: RemoteListing): RemoteFolder[] {
  const home: string | undefined = level.home;
  if (home === undefined) { return level.crumbs; }
  const index: number = level.crumbs.findIndex((row: RemoteFolder): boolean => row.path === home);
  return index > 0 ? level.crumbs.slice(index) : level.crumbs;
}

/**
 * Mounted only by the landing picker's Add gesture on an explicit external owner connection.
 * directoryPicker/list is capability-checked by the Host. Only a successful listing can be adopted.
 */
@Component
export struct DesktopRemoteWorkspacePicker {
  host?: DesktopHostActions;
  current: () => boolean = (): boolean => false;
  close: () => void = (): void => {};
  adopt: (path: string) => Promise<boolean> = (): Promise<boolean> => Promise.resolve(false);
  private readonly pickerMaterial = dialogMaterial();
  private readonly createMaterial = dialogMaterial();
  private focusTimer: number = -1;
  @State private focusKey: string = '';
  private alive: boolean = false;
  private cancelRead?: RpcCancellation;
  private serial: number = 0;
  private editorEpoch: number = 0;
  @State private mismatchedSelection: boolean = false;
  private readonly scroller: Scroller = new Scroller();
  private readonly childScroller: Scroller = new Scroller();
  private readonly columnScroll: Scroller = new Scroller();
  private readonly trailScroll: Scroller = new Scroller();
  private readonly leftRows: RemoteFolderSource = new RemoteFolderSource();
  private readonly rightRows: RemoteFolderSource = new RemoteFolderSource();
  private scanned: string = '';
  private previewTimer: number = -1;
  private parentTimer: number = -1;
  private trailVersion: number = 0;
  private childAttached: boolean = false;
  @State private paneWidth: number = 0;
  @State private crumbs: RemoteFolder[] = [];
  @State private editing: boolean = false;
  @State private composing: boolean = false;
  @State private scanning: boolean = false;
  @State private parentLevel?: RemoteListing = undefined;
  @State private selectedPath: string = '';
  @State private listing?: RemoteListing = undefined;
  @State private address: string = '';
  @State private busy: boolean = false;
  @State private problem?: Resource = undefined;
  @State private showHidden: boolean = false;
  @State private creating: boolean = false;
  @State private folder: string = '';
  @State private hovered: string = '';

  aboutToAppear(): void {
    this.alive = true;
    this.load();
  }

  aboutToDisappear(): void {
    this.retire();
  }

  private retire(): void {
    if (!this.alive) { return; }
    this.alive = false;
    this.editorEpoch++;
    if (this.focusTimer >= 0) { clearTimeout(this.focusTimer); this.focusTimer = -1; }
    this.serial++;
    this.stopScan();
    this.listing = undefined;
    this.parentLevel = undefined;
    this.crumbs = [];
    this.selectedPath = '';
    this.scanned = '';
    this.editing = false;
    this.showHidden = false;
    this.refreshRows();
    this.address = '';
    this.folder = '';
    this.creating = false;
    this.busy = false;
    this.hovered = '';
    this.problem = undefined;
  }

  private dismiss(): void {
    this.retire();
    this.close();
  }

  private live(token: number): boolean {
    if (!this.alive || token !== this.serial) { return false; }
    if (this.current()) { return true; }
    this.dismiss();
    return false;
  }

  private clearPreview(): void {
    if (this.previewTimer >= 0) { clearTimeout(this.previewTimer); this.previewTimer = -1; }
  }

  private stopScan(): void {
    this.clearPreview();
    if (this.parentTimer >= 0) { clearTimeout(this.parentTimer); this.parentTimer = -1; }
    if (this.cancelRead === undefined) { return; }
    this.serial++;
    this.cancelRead.cancel();
    this.cancelRead = undefined;
    this.scanning = false;
    this.busy = false;
  }

  private async scan(path: string | undefined, cancel: RpcCancellation): Promise<RemoteListing | undefined> {
    const host = this.host;
    if (host === undefined || cancel.cancelled || (path !== undefined && !remoteAbsolute(path))) { return undefined; }
    const args: Record<string, Object | null> = path === undefined ? {} : { 'path': path };
    try {
      const result = await host.call('directoryPicker/list', args, 15000, 4 * 1024 * 1024, true, cancel);
      return result.ok && !cancel.cancelled ? remoteListing(result.value) : undefined;
    } catch (_) {
      return undefined;
    }
  }

  private refreshRows(): void {
    const level = this.listing;
    let prefix: string = '';
    if (this.editing && level !== undefined) {
      const part = directoryPart(level, this.address);
      if (directoryAnswers(level, part, this.scanned)) { prefix = this.address.slice(part.length); }
    }
    this.leftRows.update(this.parentLevel ?? level, this.selectedPath, this.showHidden, this.parentLevel ? '' : prefix);
    this.rightRows.update(this.parentLevel ? level : undefined, '', this.showHidden, prefix);
  }

  private land(target: RemoteListing, parent: RemoteListing | undefined, anchor: string,
    preview: string = ''): void {
    const oldLeft = this.parentLevel ?? this.listing;
    this.parentLevel = parent;
    this.listing = target;
    this.mismatchedSelection = false;
    this.selectedPath = anchor;
    this.trailVersion++;
    this.crumbs = trail(target);
    this.scanned = preview;
    this.editing = preview.length > 0;
    this.composing = false;
    if (!this.editing) { this.address = target.path; }
    this.problem = undefined;
    this.hovered = '';
    this.refreshRows();
    if (oldLeft !== (parent ?? target)) {
      const index = this.leftRows.selectedIndex();
      if (index >= 0) { this.scroller.scrollToIndex(index, false, ScrollAlign.AUTO); }
      else { this.scroller.scrollEdge(Edge.Top); }
    }
    if (parent !== undefined && this.childAttached) { this.childScroller.scrollEdge(Edge.Top); }
  }

  // Selection keeps the parent on screen. A crumb or a submitted path needs
  // an extra parent scan only when that parent is not already displayed.
  private async load(path?: string, from?: RemoteListing, preview: boolean = false): Promise<void> {
    if ((this.busy && !this.cancelRead) || !this.live(this.serial) || this.creating) { return; }
    this.stopScan();
    if (path !== undefined && !remoteAbsolute(path)) {
      if (!preview) { this.problem = $r('app.string.remote_workspace_bad_path'); }
      return;
    }
    // Typed paths may be canonicalized by the remote Host. For a Host-issued
    // entry or crumb, never substitute another path, even one resolving a symlink.
    const exact = path !== undefined && (from !== undefined || (!this.editing && !preview));
    const token: number = ++this.serial;
    const cancel = new RpcCancellation();
    this.cancelRead = cancel;
    this.scanning = true;
    this.hovered = '';
    this.busy = true;
    if (!preview) { this.problem = undefined; }
    if (from !== undefined && path !== undefined) {
      this.editing = false;
      this.parentLevel = from;
      this.selectedPath = path;
      this.listing = undefined;
      this.address = from.path;
      this.trailVersion++;
      this.crumbs = trail(from);
      this.refreshRows();
    }
    try {
      const target = await this.scan(path, cancel);
      if (!this.live(token)) { return; }
      const mismatch = target !== undefined && exact && (target.path !== path ||
        (from !== undefined && (target.crumbs.length < 2 || target.crumbs[target.crumbs.length - 2].path !== from.path)));
      if (!target || mismatch) {
        if (from) { this.land(from, undefined, ''); }
        if (mismatch) { this.mismatchedSelection = true; }
        if (!preview) { this.problem = $r('app.string.remote_workspace_unavailable'); }
        return;
      }
      const requested: string = preview && path !== undefined ? path : '';
      const crumbs = trail(target);
      if (from || crumbs.length < 2) {
        this.land(target, from, from && path ? path : '', requested);
        return;
      }
      const parentPath = crumbs[crumbs.length - 2].path;
      let older: RemoteListing | undefined = this.parentLevel?.path === parentPath ? this.parentLevel :
        this.listing?.path === parentPath ? this.listing : undefined;
      // The cached parent can predate a createDirectory receipt. Refresh only on a miss.
      const windows = remoteSeparator(target) === '\\';
      const childPath = windows ? target.path.toLowerCase() : target.path;
      const matchesChild = (row: RemoteFolder): boolean =>
        (windows ? row.path.toLowerCase() : row.path) === childPath;
      let anchor: RemoteFolder | undefined = older?.entries.find(matchesChild);
      if (!anchor) {
        if (!preview) {
          this.parentTimer = setTimeout((): void => {
            if (!this.live(token)) { return; }
            this.parentTimer = -1;
            this.land(target, undefined, '');
            this.busy = false;
          }, 200);
        }
        older = await this.scan(parentPath, cancel);
        if (!this.live(token)) { return; }
        if (older?.path !== parentPath) { older = undefined; }
        anchor = older?.entries.find(matchesChild);
      }
      this.land(target, anchor ? older : undefined, anchor?.path ?? '', requested);
    } finally {
      if (this.live(token)) {
        if (this.parentTimer >= 0) { clearTimeout(this.parentTimer); this.parentTimer = -1; }
        this.busy = false;
        this.cancelRead = undefined;
        this.scanning = false;
      }
    }
  }

  private async pick(row: RemoteFolder, right: boolean): Promise<void> {
    const source = right ? this.rightRows : this.leftRows;
    const level = right ? this.listing : this.parentLevel ?? this.listing;
    if (!this.creating && level !== undefined && source.includes(row)) { await this.load(row.path, level); }
  }

  private editorCurrent(epoch: number, create: boolean): boolean {
    return epoch === this.editorEpoch && (create ? this.creating && !this.busy : this.editing) && this.live(this.serial);
  }

  private beginEdit(): void {
    if (this.creating || (this.busy && !this.scanning) || !this.live(this.serial)) { return; }
    const level = this.listing;
    this.stopScan();
    if (level === undefined) {
      this.address = '';
    } else {
      const separator: string = remoteSeparator(level);
      this.address = level.path.endsWith(separator) ? level.path : level.path + separator;
    }
    this.editorEpoch++;
    this.editing = true;
    this.refreshRows();
    this.composing = false;
  }

  private editAddress(value: string): void {
    if (!this.editing || !this.live(this.serial)) { return; }
    this.stopScan();
    this.address = value;
    this.refreshRows();
    const current = this.listing;
    if (current === undefined) { return; }
    const directory: string = directoryPart(current, value);
    if (!remoteAbsolute(directory) || directoryAnswers(current, directory, this.scanned)) { return; }
    const token = this.serial;
    this.previewTimer = setTimeout((): void => {
      if (!this.live(token) || !this.editing || this.address !== value) { return; }
      this.previewTimer = -1;
      this.load(directory, undefined, true);
    }, 250);
  }

  private endEdit(): void {
    this.stopScan();
    this.editing = false;
    this.composing = false;
    this.address = this.listing?.path ?? '';
    this.problem = undefined;
    this.refreshRows();
    if (this.listing === undefined) { this.load(); }
  }

  private canUseDirectory(): boolean {
    return !this.mismatchedSelection && !this.editing && !this.busy && this.listing !== undefined && this.address === this.listing.path;
  }

  private async createFolder(): Promise<void> {
    const host = this.host;
    const listing = this.listing;
    const name: string = this.folder;
    if (host === undefined || listing === undefined || this.composing || !this.creating || !this.live(this.serial) ||
      !this.canUseDirectory() || !remoteFolderName(name)) { return; }
    this.stopScan();
    this.hovered = '';
    this.busy = true;
    this.problem = undefined;
    const token: number = ++this.serial;
    let activeCancel: RpcCancellation | undefined = undefined;
    try {
      const args: Record<string, Object | null> = { 'path': listing.path, 'name': name };
      const result = await host.call('directoryPicker/createDirectory', args, 15000, 65536, true);
      const createdPath = result.value;
      if (!this.live(token)) { return; }
      if (!result.ok || typeof createdPath !== 'string' || !remoteAbsolute(createdPath)) {
        this.problem = $r('app.string.remote_workspace_create_failed');
        return;
      }
      const separator: string = remoteSeparator(listing);
      const parentDir: string = listing.path.endsWith(separator) ? listing.path : listing.path + separator;
      const expectedPath: string = parentDir + name;
      const windowsParent: boolean = separator === '\\';
      if (windowsParent ?
        (createdPath.length !== expectedPath.length ||
          createdPath.slice(0, parentDir.length).toLowerCase() !== parentDir.toLowerCase() ||
          createdPath.slice(parentDir.length) !== name) :
        createdPath !== expectedPath) {
        this.problem = $r('app.string.remote_workspace_create_failed');
        return;
      }
      const parentCancel = new RpcCancellation();
      activeCancel = parentCancel;
      this.cancelRead = parentCancel;
      this.scanning = true;
      const parentLevel = await this.scan(listing.path, parentCancel);
      if (!this.live(token)) { return; }
      if (parentLevel === undefined || parentLevel.path !== listing.path) {
        this.problem = $r('app.string.remote_workspace_create_failed');
        return;
      }
      const windows = remoteSeparator(parentLevel) === '\\';
      const createdKey: string = windows ? createdPath.toLowerCase() : createdPath;
      const matchesChild = (row: RemoteFolder): boolean =>
        (windows ? row.path.toLowerCase() : row.path) === createdKey;
      const matches: RemoteFolder[] = parentLevel.entries.filter(matchesChild);
      let anchor: RemoteFolder | undefined = undefined;
      if (matches.length > 1) {
        this.problem = $r('app.string.remote_workspace_create_failed');
        return;
      }
      if (matches.length === 1) {
        if (matches[0].name !== name) {
          this.problem = $r('app.string.remote_workspace_create_failed');
          return;
        }
        anchor = matches[0];
      } else if (!parentLevel.truncated) {
        this.problem = $r('app.string.remote_workspace_create_failed');
        return;
      }
      const childCancel = new RpcCancellation();
      activeCancel = childCancel;
      this.cancelRead = childCancel;
      const child = await this.scan(createdPath, childCancel);
      if (!this.live(token)) { return; }
      if (child === undefined || child.path !== createdPath || child.crumbs.length < 2 ||
        child.crumbs[child.crumbs.length - 2].path !== listing.path ||
        child.crumbs[child.crumbs.length - 1].name !== name) {
        this.problem = $r('app.string.remote_workspace_create_failed');
        return;
      }
      if (!this.live(token)) { return; }
      const anchorPath: string = anchor !== undefined ? anchor.path : createdPath;
      this.creating = false;
      this.folder = '';
      this.busy = false;
      this.land(child, parentLevel, anchorPath, '');
      if (this.alive && this.current() && !this.creating) { this.focusAfterLayout('remoteNew'); }
    } catch (_) {
      if (this.live(token)) { this.problem = $r('app.string.remote_workspace_create_failed'); }
    } finally {
      if (this.live(token)) {
        if (activeCancel !== undefined && this.cancelRead === activeCancel) { this.cancelRead = undefined; }
        this.busy = false;
        this.scanning = false;
      }
    }
  }

  private async open(): Promise<void> {
    const listing = this.listing;
    if (!this.live(this.serial) || !this.canUseDirectory() || this.creating || listing === undefined) { return; }
    this.stopScan();
    const token: number = ++this.serial;
    this.hovered = '';
    this.busy = true;
    this.problem = undefined;
    try {
      const accepted = await this.adopt(listing.path);
      if (this.live(token) && !accepted) { this.problem = $r('app.string.remote_workspace_open_failed'); }
    } catch (_) {
      if (this.live(token)) { this.problem = $r('app.string.remote_workspace_open_failed'); }
    } finally {
      if (this.live(token)) { this.busy = false; }
    }
  }

  private hover(key: string, over: boolean): void {
    if (over) { this.hovered = key; }
    else if (this.hovered === key) { this.hovered = ''; }
  }

  private actionEnabled(key: string): boolean {
    if (key === 'remoteCancel') { return !this.creating && (!this.busy || this.scanning); }
    if (key === 'remoteStopEdit') { return this.editing; }
    if (key === 'remoteHidden' && this.scanning && this.editing) { return true; }
    if (key === 'remoteEdit') { return !this.creating && (!this.busy || this.scanning); }
    if (this.busy) { return false; }
    if (key === 'remoteRetry') { return this.listing === undefined && this.problem !== undefined; }
    if (this.listing === undefined) {
      if (key === 'remoteGo') {
        return !this.creating && this.editing && !this.composing && this.address.trim().length > 0;
      }
      return key === 'remoteHidden' && !this.creating;
    }
    if (this.creating) {
      return key === 'remoteAbortCreate' ||
        (key === 'remoteCreate' && !this.composing && this.canUseDirectory() && remoteFolderName(this.folder));
    }
    if (key === 'remoteParent') { return this.listing.crumbs.length > 1; }
    if (key === 'remoteGo') { return this.editing && !this.composing && this.address.trim().length > 0; }
    if (key === 'remoteNew' || key === 'remoteOpen') { return this.canUseDirectory(); }
    return key === 'remoteHome' || key === 'remoteHidden';
  }

  private actionLabel(key: string): Resource {
    switch (key) {
      case 'remoteHidden':
        return $r('app.string.remote_workspace_show');
      case 'remoteEdit': return $r('app.string.remote_workspace_edit');
      case 'remoteOpen': return $r('app.string.remote_workspace_open');
      case 'remoteNew': return $r('app.string.remote_workspace_new');
      case 'remoteCreate': return $r('app.string.remote_workspace_create');
      case 'remoteRetry': return $r('app.string.desktop_common_retry');
      case 'remoteGo': return $r('app.string.remote_workspace_go');
      case 'remoteHome': return $r('app.string.remote_workspace_home');
      case 'remoteParent': return $r('app.string.remote_workspace_parent');
      default: return $r('app.string.remote_workspace_cancel');
    }
  }

  private actionPrimary(key: string): boolean {
    return key === 'remoteOpen' || key === 'remoteCreate';
  }

  private actionFill(key: string): ResourceColor {
    const hovered = this.hovered === key && this.actionEnabled(key);
    if (this.actionPrimary(key)) {
      return hovered ? $r('app.color.desktop_approval_primary_hover') : $r('app.color.desktop_action_fill');
    }
    return hovered ? $r('app.color.desktop_surface_hover') : Color.Transparent;
  }

  private focusAfterLayout(id: string): void {
    if (this.focusTimer >= 0) { clearTimeout(this.focusTimer); }
    this.focusTimer = setTimeout((): void => {
      this.focusTimer = -1;
      if (!this.alive || !this.current() || this.creating !== (id === 'remoteFolder')) { return; }
      try { this.getUIContext().getFocusController().requestFocus(id); } catch (_) {}
    }, 30);
  }

  private beginCreate(): void {
    if (!this.actionEnabled('remoteNew') || !this.live(this.serial)) { return; }
    this.stopScan();
    this.hovered = '';
    this.folder = '';
    this.problem = undefined;
    this.composing = false;
    this.editorEpoch++;
    this.creating = true;
    this.focusKey = 'remoteFolder';
    this.focusAfterLayout('remoteFolder');
  }

  private cancelCreate(): void {
    if (!this.creating || this.busy) { return; }
    this.folder = '';
    this.hovered = '';
    this.problem = undefined;
    this.composing = false;
    this.creating = false;
    this.focusAfterLayout('remoteNew');
  }

  private dialogKey(event: KeyEvent): boolean {
    if (event.type !== KeyType.Down) { return false; }
    if (this.creating && event.keyCode === KeyCode.KEYCODE_TAB) {
      event.stopPropagation();
      if (this.busy) { return true; }
      const ids: string[] = ['remoteFolder', 'remoteAbortCreate'];
      if (this.actionEnabled('remoteCreate')) { ids.push('remoteCreate'); }
      const offset = event.getModifierKeyState?.(['Shift']) ? -1 : 1;
      const next = (Math.max(0, ids.indexOf(this.focusKey)) + ids.length + offset) % ids.length;
      try { this.getUIContext().getFocusController().requestFocus(ids[next]); } catch (_) {}
      return true;
    }
    if (event.keyCode !== KeyCode.KEYCODE_ESCAPE) { return false; }
    event.stopPropagation();
    if (this.composing || event.metaKey === 1 || event.getModifierKeyState?.(['Ctrl']) ||
      event.getModifierKeyState?.(['Alt']) || event.getModifierKeyState?.(['Shift'])) { return true; }
    if (this.creating) { this.cancelCreate(); }
    else if (this.editing) { this.endEdit(); }
    else if (this.busy && !this.scanning && !this.creating) { return true; }
    else { this.dismiss(); }
    return true;
  }

  private creationTarget(): string {
    const level = this.listing;
    if (level === undefined) { return ''; }
    return level.crumbs[level.crumbs.length - 1].name;
  }

  private hiddenTone(): ResourceColor {
    if (!this.actionEnabled('remoteHidden')) { return $r('app.color.desktop_surface_label_caption'); }
    return this.showHidden || this.hovered === 'remoteHidden' ?
      $r('app.color.desktop_surface_label_primary') : $r('app.color.desktop_surface_label_secondary');
  }

  // Only the stable action key crosses the Builder boundary. All mutable state is read here.
  @Builder
  private Action(key: string, run: () => void) {
    Button(this.actionLabel(key), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
      .id(key).height(36).constraintSize({ minWidth: key === 'remoteOpen' || key === 'remoteCancel' ? 72 : 0 })
      .onFocus((): void => { this.focusKey = key; })
      .padding({ left: 14, right: 14 }).fontSize(Fs.SECONDARY)
      .fontColor(this.actionPrimary(key) ? $r('app.color.desktop_surface_label_primary_foreground') :
        $r('app.color.desktop_surface_label_primary'))
      .border({ width: DESKTOP_HAIRLINE_BORDER, color: key === 'remoteNew' || key === 'remoteCancel' ||
        key === 'remoteAbortCreate' ? $r('app.color.desktop_hairline_l3') : Color.Transparent })
      .borderRadius(Radius.M).backgroundColor(this.actionFill(key))
      .opacity(this.actionEnabled(key) ? 1 : 0.4)
      .hoverEffect(HoverEffect.None).stateEffect(false).enabled(this.actionEnabled(key))
      .onHover((over: boolean): void => { this.hover(key, over && this.actionEnabled(key)); })
      .focusBox(desktopFocusBox()).focusOnTouch(false).defaultFocus(key === 'remoteCancel')
      .accessibilityText(this.actionLabel(key)).onClick((): void => {
        if (this.actionEnabled(key) && (key === 'remoteCancel' || this.live(this.serial))) { run(); }
      })
  }

  private selected(row: RemoteFolder, right: boolean): boolean {
    return !right && this.selectedPath === row.path;
  }

  private rowFill(row: RemoteFolder, right: boolean): ResourceColor {
    if (this.selected(row, right)) { return $r('app.color.desktop_surface_active'); }
    return !this.creating && this.hovered === this.folderKey(row, right) ?
      $r('app.color.desktop_surface_hover') : Color.Transparent;
  }

  private folderKey(row: RemoteFolder, right: boolean): string {
    return right ? 'right-' + this.rightRows.key(row) : 'left-' + this.leftRows.key(row);
  }

  @Builder
  private FolderRow(row: RemoteFolder, right: boolean) {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Row({ space: Sp.XS }) {
        Image(this.selected(row, right) ? $r('app.media.dsh_sidebar_folder_open') : $r('app.media.dsh_file_folder'))
          .width(16).height(16).supportSvg2(true)
          .colorFilter(this.selected(row, right) ? $r('app.color.desktop_state_business_primary') :
            $r('app.color.desktop_surface_label_secondary')).draggable(false).accessibilityLevel('no')
        Text(row.name).fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_SMALL_LINE).fontWeight(FontWeight.Medium)
          .fontColor($r('app.color.desktop_surface_label_primary')).layoutWeight(1)
          .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
        Image($r('app.media.dsh_browser_chevron_right_outline')).width(12).height(12).supportSvg2(true)
          .colorFilter($r('app.color.desktop_surface_label_tertiary')).draggable(false).accessibilityLevel('no')
      }.width('100%')
    }.width('100%').height(28).padding(Sp.XS).borderRadius(Radius.S).fontSize(Fs.COMPACT)
    .backgroundColor(this.rowFill(row, right)).accessibilitySelected(this.selected(row, right))
    .hoverEffect(HoverEffect.None).stateEffect(false).enabled(!this.creating && (!this.busy || this.scanning))
    .onHover((over: boolean): void => { this.hover(this.folderKey(row, right), over); })
    .accessibilityText(row.name).focusBox(desktopFocusBox()).focusOnTouch(false)
    .onClick((): void => { this.pick(row, right); })
  }

  @Builder
  private Level(source: RemoteFolderSource, right: boolean) {
    List({ scroller: right ? this.childScroller : this.scroller, space: 2 }) {
      LazyForEach(source, (row: RemoteFolder): void => {
        ListItem() { this.FolderRow(row, right) }.height(28)
      }, (row: RemoteFolder): string => this.folderKey(row, right))
    }.height('100%').constraintSize({ minWidth: REMOTE_PANE_MIN_WIDTH }).layoutWeight(1).padding({ right: Sp.S })
      .scrollBar(BarState.Auto)
      .onAppear((): void => { if (right) { this.childAttached = true; } })
      .onDisAppear((): void => { if (right) { this.childAttached = false; } })
  }

  @Builder
  private PaneStrip() {
    Scroll(this.columnScroll) {
      Row({ space: REMOTE_PANE_GAP }) {
        this.Level(this.leftRows, false)
        if (this.parentLevel !== undefined) {
          Divider().vertical(true).strokeWidth(DESKTOP_HAIRLINE_BORDER).color($r('app.color.desktop_hairline_l3'))
          this.Level(this.rightRows, true)
        }
      }.height('100%').width(Math.max(this.paneWidth,
        this.parentLevel === undefined ? REMOTE_PANE_MIN_WIDTH : REMOTE_DUAL_PANE_MIN_WIDTH))
        .onAreaChange((_before: Area, area: Area): void => {
          if (this.parentLevel !== undefined && Number(area.width) > this.paneWidth) {
            this.columnScroll.scrollTo({ xOffset: Number(area.width) - this.paneWidth, yOffset: 0, animation: false });
          }
        })
    }.layoutWeight(1).width('100%').scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off)
      .onAreaChange((_before: Area, area: Area): void => {
        const width = Number(area.width);
        if (width > 0 && this.paneWidth !== width) { this.paneWidth = width; }
      })
  }

  @Builder
  private AddressEditor(epoch: number) {
    TextInput({ text: this.address }).id('remoteAddress').defaultFocus(true).layoutWeight(1).height(22)
      .fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_SMALL_LINE).padding(0)
      .backgroundColor(Color.Transparent).border({ width: 0, radius: 0 }).enableAutoFill(false)
      .accessibilityText($r('app.string.remote_workspace_address'))
      .onChange((value: string, preview?: PreviewText): void => {
        if (!this.editorCurrent(epoch, false)) { return; }
        this.composing = preview !== undefined && preview.value.length > 0;
        if (this.composing) { this.stopScan(); } else { this.editAddress(value); }
      })
      .onSubmit((): void => { if (this.editorCurrent(epoch, false) && !this.composing && this.address.trim().length > 0) { this.load(this.address); } })
    this.Action('remoteGo', (): void => {
      if (this.editorCurrent(epoch, false) && !this.composing && this.address.trim().length > 0) {
        this.load(this.address);
      }
    })
    this.Action('remoteStopEdit', (): void => { if (this.editorCurrent(epoch, false)) { this.endEdit(); } })
  }

  @Builder
  private Location() {
    Row({ space: Sp.XS }) {
      if (this.editing) {
        this.AddressEditor(this.editorEpoch)
      } else {
        Scroll(this.trailScroll) {
          Row({ space: Sp.XS }) {
            ForEach(this.crumbs, (crumb: RemoteFolder, index: number) => {
              if (index > 0) {
                Image($r('app.media.dsh_browser_chevron_right_outline')).width(12).height(12).supportSvg2(true)
                  .colorFilter($r('app.color.desktop_surface_label_tertiary')).draggable(false).accessibilityLevel('no')
              }
              Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
                Text(crumb.path === (this.listing ?? this.parentLevel)?.home ? $r('app.string.remote_workspace_home') : crumb.name)
                  .fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_SMALL_LINE).fontWeight(FontWeight.Medium)
                  .fontColor(this.hovered === 'crumb' + index ? $r('app.color.desktop_surface_label_primary') :
                    $r('app.color.desktop_surface_label_tertiary'))
                  .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
              }
                .height(24).constraintSize({ maxWidth: 160 }).fontSize(Fs.COMPACT)
                .padding(0).borderRadius(Radius.S)
                .hoverEffect(HoverEffect.None).stateEffect(false)
                .enabled(!this.creating && (!this.busy || this.scanning))
                .accessibilityText(crumb.path === (this.listing ?? this.parentLevel)?.home ?
                  (this.getUIContext().getHostContext()?.resourceManager.getStringSync($r('app.string.remote_workspace_home').id) ?? crumb.name) :
                  crumb.name)
                .focusBox(desktopFocusBox()).focusOnTouch(false)
                .onHover((over: boolean): void => { this.hover('crumb' + index, over); })
                .onClick((): void => { if (this.crumbs[index]?.path === crumb.path) { this.load(crumb.path); } })
            }, (_row: RemoteFolder, index: number): string => this.trailVersion + '-' + index)
          }.onAreaChange((_before: Area, area: Area): void => {
            this.trailScroll.scrollTo({ xOffset: Number(area.width), yOffset: 0, animation: false });
          })
        }.flexGrow(0).flexShrink(1).scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off)
        this.Action('remoteParent', (): void => {
          const crumbs = this.listing?.crumbs;
          if (crumbs && crumbs.length > 1) { this.load(crumbs[crumbs.length - 2].path); }
        })
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Row() {
            Image($r('app.media.dsh_dock_edit')).width(14).height(14).supportSvg2(true)
              .colorFilter(!this.actionEnabled('remoteEdit') ? $r('app.color.desktop_surface_label_caption') :
                (this.hovered === 'remoteEdit' || this.focusKey === 'remoteEdit') ?
                  $r('app.color.desktop_surface_label_primary') : $r('app.color.desktop_surface_label_tertiary'))
              .draggable(false).accessibilityLevel('no')
          }.width('100%').justifyContent(FlexAlign.End)
        }.id('remoteEdit').layoutWeight(1).height(22).constraintSize({ minWidth: 34 }).padding(0)
          .fontSize(Fs.COMPACT)
          .backgroundColor(Color.Transparent).borderRadius(Radius.S)
          .hoverEffect(HoverEffect.None).stateEffect(false).enabled(this.actionEnabled('remoteEdit'))
          .opacity(this.actionEnabled('remoteEdit') ? 1 : 0.4)
          .accessibilityText($r('app.string.remote_workspace_edit'))
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onFocus((): void => { this.focusKey = 'remoteEdit'; })
          .onBlur((): void => { if (this.focusKey === 'remoteEdit') { this.focusKey = ''; } })
          .onHover((over: boolean): void => { this.hover('remoteEdit', over); })
          .onClick((): void => {
            if (this.actionEnabled('remoteEdit') && this.live(this.serial)) { this.beginEdit(); }
          })
      }
    }.width('100%').constraintSize({ minHeight: 24 }).margin({ left: -9 })
      .padding({ left: 8, right: 8 }).borderRadius(Radius.S)
      .border({ width: 1, radius: Radius.S, color: this.editing || (this.actionEnabled('remoteEdit') &&
        (this.hovered === 'remoteEdit' || this.focusKey === 'remoteEdit')) ?
        $r('app.color.desktop_hairline_l2') : Color.Transparent })
  }

  @Builder
  private HiddenToggle() {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Row({ space: Sp.XS }) {
        Text(this.actionLabel('remoteHidden')).fontColor(this.hiddenTone()).fontWeight(FontWeight.Medium)
          .fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_SMALL_LINE)
        if (this.showHidden) {
          Image($r('app.media.dsh_dock_check')).width(14).height(14).supportSvg2(true)
            .colorFilter(this.hiddenTone()).draggable(false).accessibilityLevel('no')
        }
      }
    }.id('remoteHidden').height(36).padding(0).borderRadius(Radius.S).fontSize(Fs.COMPACT)
      .backgroundColor(Color.Transparent).stateEffect(false).hoverEffect(HoverEffect.None)
      .enabled(this.actionEnabled('remoteHidden')).opacity(1)
      .accessibilityText(this.actionLabel('remoteHidden')).accessibilitySelected(this.showHidden)
      .focusBox(desktopFocusBox()).focusOnTouch(false)
      .onHover((over: boolean): void => { this.hover('remoteHidden', over); })
      .onClick((): void => {
        if (this.actionEnabled('remoteHidden') && this.live(this.serial)) {
          this.showHidden = !this.showHidden;
          this.refreshRows();
        }
      })
  }

  @Builder
  private Footer() {
    Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center,
      space: { main: LengthMetrics.vp(8), cross: LengthMetrics.vp(8) } }) {
      if (this.listing !== undefined || this.parentLevel !== undefined) {
        this.Action('remoteNew', (): void => { this.beginCreate(); })
      }
      this.HiddenToggle()
      Row().flexBasis(0).flexGrow(1).flexShrink(1)
      this.Action('remoteCancel', (): void => { this.dismiss(); })
      this.Action('remoteOpen', (): void => { this.open(); })
    }.width('100%').padding({ left: 24, right: 24, top: 16, bottom: 16 })
      .border({ width: { top: DESKTOP_HAIRLINE_BORDER }, color: $r('app.color.desktop_hairline_l3') })
  }

  @Builder
  private CreateDialog(epoch: number) {
    Stack() {
      Column({ space: Sp.M }) {
        Text($r('app.string.remote_workspace_new')).width('100%').fontWeight(FontWeight.Medium)
          .fontSize(Fs.TITLE_S).lineHeight(DESKTOP_TYPE_BODY_LINE)
          .fontColor($r('app.color.desktop_surface_label_primary'))
        Text($r('app.string.remote_workspace_create_in', this.creationTarget())).width('100%')
          .fontSize(Fs.SECONDARY).lineHeight(DESKTOP_TYPE_TABLE_LINE)
          .fontColor($r('app.color.desktop_surface_label_primary')).maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis })
        TextInput({ text: this.folder, placeholder: $r('app.string.remote_workspace_untitled') })
          .id('remoteFolder').width('100%').height(44).padding({ left: 14, right: 14, top: 7, bottom: 7 })
          .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })
          .borderRadius(Radius.L).backgroundColor(Color.Transparent).fontSize(Fs.SECONDARY)
          .fontColor($r('app.color.desktop_surface_label_primary')).placeholderColor($r('app.color.desktop_surface_label_caption'))
          .enabled(!this.busy).enableAutoFill(false).defaultFocus(true)
          .accessibilityText($r('app.string.remote_workspace_name'))
          .onFocus((): void => { this.focusKey = 'remoteFolder'; })
          .onChange((value: string, preview?: PreviewText): void => {
            if (!this.editorCurrent(epoch, true)) { return; }
            this.composing = preview !== undefined && preview.value.length > 0;
            if (!this.composing) { this.folder = value; this.problem = undefined; }
          })
          .onKeyPreIme((event: KeyEvent): boolean => this.editorCurrent(epoch, true) && !this.composing && this.dialogKey(event))
          .onSubmit((): void => { if (this.editorCurrent(epoch, true) && this.actionEnabled('remoteCreate')) { this.createFolder(); } })
        if (this.problem !== undefined) {
          Text(this.problem).width('100%').fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_state_error_primary'))
        }
        Row({ space: Sp.S }) {
          this.Action('remoteAbortCreate', (): void => { if (this.editorCurrent(epoch, true)) { this.cancelCreate(); } })
          this.Action('remoteCreate', (): void => { if (this.editorCurrent(epoch, true)) { this.createFolder(); } })
        }.width('100%').justifyContent(FlexAlign.End).margin({ top: Sp.S })
      }.width('100%').constraintSize({ maxWidth: 380 }).padding({ top: 22, right: 24, bottom: 20, left: 24 })
        .borderRadius(DESKTOP_RADIUS_PANEL).systemMaterial(this.createMaterial)
        .backgroundColor(this.createMaterial === undefined ? $r('app.color.desktop_surface_layer2') : undefined)
        .accessibilityRole(AccessibilityRoleType.DIALOG).accessibilityText($r('app.string.remote_workspace_new'))
        .hitTestBehavior(HitTestMode.Default)
    }.width('100%').height('100%').padding(24).backgroundColor($r('app.color.desktop_settings_mask'))
      .hitTestBehavior(HitTestMode.Default)
  }

  build() {
    Stack() {
      Column() {
        Column({ space: Sp.S }) {
          Text($r('app.string.remote_workspace_title')).fontSize(Fs.TITLE_S).fontWeight(FontWeight.Medium)
            .width('100%').constraintSize({ minHeight: 28 }).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
          this.Location()
        }.width('100%').padding({ left: 24, right: 14, top: 16, bottom: 8 })
          .border({ width: { bottom: DESKTOP_HAIRLINE_BORDER }, color: $r('app.color.desktop_hairline_l3') })
        Column({ space: Sp.S }) {
          if (this.problem !== undefined && !this.creating) {
            Text(this.problem).fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_state_error_primary')).width('100%')
            if (this.listing === undefined && !this.busy && !this.editing) {
              this.Action('remoteRetry', (): void => { this.load(); })
            }
          }
          if (this.busy && !this.creating) {
            Text($r('app.string.desktop_experiment_loading')).fontSize(Fs.CAPTION).width('100%')
          }
          this.PaneStrip()
          if (this.listing?.truncated === true || this.parentLevel?.truncated === true) {
            Text($r('app.string.remote_workspace_truncated')).width('100%').fontSize(Fs.CAPTION)
          }
        }.layoutWeight(1).width('100%').padding({ left: 24, right: 16, top: 16, bottom: 16 })
        this.Footer()
      }.width('100%').height('100%').constraintSize({ maxWidth: 680, maxHeight: 500 })
        .borderRadius(DESKTOP_RADIUS_PANEL).systemMaterial(this.pickerMaterial)
        .backgroundColor(this.pickerMaterial === undefined ? $r('app.color.desktop_surface_layer2') : undefined)
        .enabled(!this.creating).focusable(!this.creating)
        .hitTestBehavior(this.creating ? HitTestMode.BLOCK_DESCENDANTS : HitTestMode.Default)
        .accessibilityLevel(this.creating ? 'no-hide-descendants' : 'auto')
        .accessibilityRole(AccessibilityRoleType.DIALOG).accessibilityText($r('app.string.remote_workspace_title'))
      if (this.creating) { this.CreateDialog(this.editorEpoch) }
    }.width('100%').height('100%').padding(16).backgroundColor($r('app.color.desktop_settings_mask'))
      .hitTestBehavior(HitTestMode.Default)
      .onKeyEvent((event: KeyEvent): boolean => this.dialogKey(event))
  }
}
