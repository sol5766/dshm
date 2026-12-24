import { getNumber, getString, openChatImportFile, RpcCancellation } from 'connection';
import type { ChatImportClient, ChatImportFile, RpcResult } from 'connection';
import type { DesktopAccountDetailsSnapshot } from './DesktopAccountDetails';
import { desktopAccountLocale, desktopAccountMetadata } from './DesktopAccountClient';
import { DesktopChatImportReader, desktopChatImportLimits } from './DesktopChatImportModel';
import type { DesktopChatImportLimits, DesktopChatImportOutcome, DesktopChatImportProgress } from './DesktopChatImportModel';
import type { DesktopWorkspaceData } from './DesktopWorkspaceData';
import type { DesktopWorkspacePickerRow, DesktopWorkspacePickerSnapshot } from './DesktopWorkspacePickerModel';

export interface DesktopChatImportBinding {
  data: DesktopWorkspaceData;
  launch: string;
  visit: number;
  current: () => boolean;
  rows: () => DesktopWorkspacePickerRow[];
  selected: () => string;
  directory: () => string;
  signIn: () => void;
  close: () => void;
}

export async function readChatImportLimits(data: DesktopWorkspaceData, cancel: RpcCancellation):
  Promise<DesktopChatImportLimits | undefined> {
  try {
    const result = await data.actions.call('deepseekChatImport/limits', {}, 10000, 8192, true, cancel);
    return !cancel.cancelled && result.ok ? desktopChatImportLimits(result.value) : undefined;
  } catch (_) {
    return undefined;
  }
}

/** One user-opened dialog owns exactly one selection and at most one non-replayable submission. */
@Observed
export class DesktopChatImportSession {
  readonly binding: DesktopChatImportBinding;
  limits: DesktopChatImportLimits;
  picker: DesktopWorkspacePickerSnapshot;
  selectedTitle: string = '';
  account: boolean;
  signedIn: boolean = false;
  accountName: string = '';
  accountContact: string = '';
  avatar: string = '';
  profileReady: boolean = false;
  fileName: string = '';
  bytes: number = 0;
  busy: boolean = false;
  error: string = '';
  progress?: DesktopChatImportProgress;
  outcome?: DesktopChatImportOutcome;
  resultWorkspace: string = '';

  private alive: boolean = true;
  private file?: ChatImportFile;
  private revision: number = 0;
  private identity: number = -1;
  private releaseAccount?: () => void;
  private submission?: RpcCancellation;
  private lastProgressAt: number = 0;
  private uncertain: boolean = false;
  private pickedPath: string = '';
  private grant: string = '';
  private directoryLost?: () => void;

  constructor(binding: DesktopChatImportBinding, limits: DesktopChatImportLimits) {
    this.binding = binding;
    this.limits = limits;
    this.account = limits.account;
    const rows = binding.rows();
    const currentId = binding.selected();
    const selected = rows.find((item: DesktopWorkspacePickerRow): boolean => item.id === currentId);
    this.picker = { owner: 'import-' + binding.visit, rows: rows, selectedId: selected?.id ?? '',
      disabled: false, ready: true, loading: false, directoryAvailable: !!binding.directory() };
    this.selectedTitle = selected?.title ?? '';
    this.pickedPath = selected?.path ?? '';
  }

  connect(): void {
    if (!this.current() || this.releaseAccount || !this.limits.account) { return; }
    const details = this.binding.data.accountNotices.details;
    this.releaseAccount = details.observe((snapshot: DesktopAccountDetailsSnapshot): void => {
      if (!this.current()) { return; }
      const next = snapshot.identity;
      const replaced = this.identity !== next.revision || this.signedIn !== next.signedIn;
      if (replaced && this.account && this.submission) { this.submission.cancel(); }
      this.identity = next.revision;
      this.signedIn = next.ready && next.signedIn;
      this.profileReady = this.signedIn && snapshot.profileLoaded;
      this.accountName = this.profileReady ? snapshot.profile?.name ?? '' : '';
      this.accountContact = this.profileReady ? snapshot.profile?.contact ?? '' : '';
      this.avatar = this.profileReady ? snapshot.profile?.avatarUrl ?? '' : '';
    });
    if (this.signedIn) { details.refresh().catch((): void => {}); }
  }

  current(): boolean { return this.alive && this.binding.current(); }

  dispose(): void {
    if (!this.alive) { return; }
    this.alive = false;
    this.revision++;
    this.releaseAccount?.();
    this.releaseAccount = undefined;
    this.submission?.cancel();
    this.directoryLost?.();
    this.directoryLost = undefined;
    this.forgetFile();
    this.accountName = '';
    this.accountContact = '';
    this.avatar = '';
  }

  private forgetFile(): void {
    const file = this.file;
    this.file = undefined;
    this.fileName = '';
    this.bytes = 0;
    file?.close().catch((): void => {});
  }

  editable(): boolean {
    return !this.uncertain && !this.busy && !this.progress && !this.outcome && this.current();
  }

  private knownWorkspace(): DesktopWorkspacePickerRow | undefined {
    const id = this.picker.selectedId;
    return id ? this.binding.rows().find((row: DesktopWorkspacePickerRow): boolean =>
      row.id === id && row.path === this.pickedPath) : undefined;
  }

  refreshRows(selected?: string): void {
    if (!this.current()) { return; }
    const grant = this.binding.directory();
    if (this.grant && this.grant !== grant) {
      this.revision++;
      this.busy = false;
      this.grant = '';
      const release = this.directoryLost;
      this.directoryLost = undefined;
      release?.();
    }
    const rows = this.binding.rows();
    const id = selected ?? this.picker.selectedId;
    const next = rows.find((row: DesktopWorkspacePickerRow): boolean =>
      row.id === id && (selected !== undefined || row.path === this.pickedPath));
    if (id && next === undefined && !this.uncertain && !this.outcome) {
      this.error = 'workspace-not-found';
      this.submission?.cancel();
    }
    this.selectedTitle = next?.title ?? '';
    this.pickedPath = next?.path ?? '';
    this.picker = { owner: this.picker.owner, rows: rows, selectedId: next?.id ?? '', ready: true,
      loading: false, disabled: this.uncertain || this.busy || !!this.progress, directoryAvailable: !!grant };
  }

  selectWorkspace(id: string, expectedPath: string): void {
    if (!this.editable()) { return; }
    const old = this.picker.rows.find((row: DesktopWorkspacePickerRow): boolean => row.id === id);
    if (old === undefined || old.path !== expectedPath || !this.binding.rows().some((row: DesktopWorkspacePickerRow): boolean =>
      row.id === id && row.path === old.path)) { this.refreshRows(); return; }
    this.error = '';
    this.refreshRows(id);
  }

  chooseSource(account: boolean): void {
    if (!this.editable() || (account && !this.limits.account) || this.account === account) { return; }
    this.account = account;
    this.error = '';
  }

  // Each system picker/drop owns a ticket. A late result must not replace another selection.
  beginSelection(grant: string = '', lost?: () => void): number {
    if (!this.editable() || (grant && this.binding.directory() !== grant)) { return 0; }
    this.grant = grant;
    this.directoryLost = lost;
    this.busy = true;
    this.error = '';
    this.refreshRows();
    return ++this.revision;
  }

  selectionCurrent(ticket: number): boolean {
    return ticket > 0 && ticket === this.revision && this.busy && this.current();
  }

  finishSelection(ticket: number, error: string = '', selected?: string): void {
    if (!this.selectionCurrent(ticket)) { return; }
    this.revision++;
    this.busy = false;
    this.grant = '';
    this.directoryLost = undefined;
    this.error = error;
    this.refreshRows(selected);
  }

  async acceptArchive(ticket: number, uri: string): Promise<void> {
    if (!this.selectionCurrent(ticket) || this.account) { return; }
    if (!uri.startsWith('file://')) { this.finishSelection(ticket, 'file-read'); return; }
    let tooLarge: boolean = false;
    const file = await openChatImportFile(uri, this.limits.maxUploadBytes, (): void => { tooLarge = true; });
    if (!this.selectionCurrent(ticket)) { await file?.close(); return; }
    if (!file) { this.finishSelection(ticket, tooLarge ? 'too-large' : 'file-read'); return; }
    if (!file.name.toLowerCase().endsWith('.zip')) {
      await file.close();
      this.finishSelection(ticket, 'not-zip');
      return;
    }
    this.forgetFile();
    this.file = file;
    this.fileName = file.name;
    this.bytes = file.bytes;
    this.finishSelection(ticket);
  }

  async adoptDirectory(ticket: number, grant: string, path: string): Promise<boolean> {
    if (!path || !grant || !this.selectionCurrent(ticket) || this.binding.directory() !== grant) { return false; }
    try {
      const created = await this.binding.data.createWorkspace(path);
      if (!this.selectionCurrent(ticket) || this.binding.directory() !== grant ||
        !created.id || !this.binding.rows().some((row: DesktopWorkspacePickerRow): boolean => row.id === created.id && row.path === path)) {
        return false;
      }
      this.finishSelection(ticket, '', created.id);
      return true;
    } catch (_) { return false; }
  }

  private accountCurrent(): boolean {
    const identity = this.binding.data.accountNotices.confirmedIdentity();
    return this.signedIn && identity?.signedIn === true && identity.revision === this.identity;
  }

  canSubmit(): boolean {
    return this.editable() && !!this.picker.selectedId &&
      (this.account ? this.limits.account && this.accountCurrent() : this.file !== undefined);
  }

  private showProgress(next: DesktopChatImportProgress): void {
    const previous = this.progress;
    const now = Date.now();
    if (previous?.phase === next.phase && next.done !== next.total && now - this.lastProgressAt < 80) { return; }
    this.lastProgressAt = now;
    this.progress = next;
  }

  private async transfer(target: string, file: ChatImportFile | undefined, cancel: RpcCancellation):
    Promise<DesktopChatImportOutcome | undefined> {
    const data = this.binding.data;
    const reader = new DesktopChatImportReader(target, this.pickedPath);
    const accept = (line: string): boolean => {
      if (cancel !== this.submission || cancel.cancelled || !this.current() || !reader.take(line)) { return false; }
      if (reader.progress) { this.showProgress(reader.progress); }
      return true;
    };
    let reply: RpcResult;
    if (file) {
      this.showProgress({ phase: 'uploading', done: 0, total: file.bytes });
      reply = await data.importChatArchive(this.binding.launch, target, file, cancel, (sent: number): void => {
        if (this.submission === cancel && this.current() && !cancel.cancelled && this.progress?.phase === 'uploading') {
          this.showProgress({ phase: 'uploading', done: sent, total: file.bytes });
        }
      }, accept);
    } else {
      const metadata = desktopAccountMetadata(desktopAccountLocale(data.accountLanguagePreference()));
      const client: ChatImportClient = { version: getString(metadata, 'version') ?? '',
        locale: getString(metadata, 'locale') ?? '', timezoneOffsetSeconds: getNumber(metadata, 'timezoneOffsetSeconds') ?? 0 };
      reply = await data.importChatAccount(this.binding.launch, target, client, cancel, accept);
    }
    if (!reply.ok || cancel.cancelled || !this.current()) { return undefined; }
    const result = reader.finish();
    if (file && result?.ok && !file.finished) { return undefined; }
    return result;
  }

  // The Host allocates new session IDs. No automatic retry, including after ambiguous disconnects.
  async submit(): Promise<void> {
    if (!this.canSubmit()) { return; }
    const target = this.knownWorkspace();
    if (target === undefined) { this.refreshRows(); return; }
    const cancel = new RpcCancellation();
    this.submission = cancel;
    const file = this.account ? undefined : this.file;
    this.error = '';
    this.progress = { phase: this.account ? 'requesting' : 'reading', done: 0, total: 0 };
    let sent = false;
    try {
      const limits = await readChatImportLimits(this.binding.data, cancel);
      if (!this.current() || cancel.cancelled) { return; }
      if (!limits) { this.error = 'preflight'; return; }
      if (this.knownWorkspace()?.id !== target.id) { this.error = 'workspace-not-found'; return; }
      if (file) {
        if (file.bytes > limits.maxUploadBytes) {
          this.limits = limits;
          this.error = 'too-large';
          this.forgetFile();
          return;
        }
      } else if (!this.account || !limits.account || !this.accountCurrent()) {
        this.error = 'signed-out';
        return;
      }
      this.resultWorkspace = target.title;
      sent = true;
      const result = await this.transfer(target.id, file, cancel);
      if (!this.current() || cancel.cancelled) { return; }
      if (this.knownWorkspace()?.id !== target.id || (!file && !this.accountCurrent())) {
        this.error = 'transport';
        return;
      }
      if (!result?.ok) { this.error = result?.reason || 'transport'; return; }
      this.outcome = result;
      this.forgetFile();
    } catch (_) {
      if (this.current()) { this.error = 'transport'; }
    } finally {
      if (sent && file) { this.forgetFile(); }
      if (this.current()) {
        this.progress = undefined;
        this.submission = undefined;
        if (cancel.cancelled) { this.error = sent ? 'transport' : 'preflight'; }
        if (sent && this.error === 'transport') { this.uncertain = true; }
        this.refreshRows();
      }
      if (sent) { this.binding.data.refreshSessions().catch((): void => {}); }
    }
  }
}
