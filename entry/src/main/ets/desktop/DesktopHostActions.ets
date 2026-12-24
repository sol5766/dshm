import { common } from '@kit.AbilityKit';
import { Connection, getArray, getBoolean, getField, getRecord, getString, RemoteFailure, RpcCancellation, rpcFail } from 'connection';
import { OPEN_LINK_CTX_KEY } from 'platform';
import type { DuplexStream, PluginDetailFile, RpcResult, StreamSink } from 'connection';
import { argsFor, MODEL_CATALOG_ENDPOINT, REMOTE_ACCESS_FOLLOW_ENDPOINT, SKILLS_LIST_ENDPOINT, TIMELINE_EDIT_ROUTE } from 'dshcompat';
import { desktopChangeSummary, desktopFileDiff, DesktopChangeSummary, DesktopDiff } from './DesktopArtifacts';
import { desktopModelCatalog } from './DesktopModelCatalog';
import type { DesktopModelCatalogResult } from './DesktopModelCatalog';
import { DesktopSkill, readDesktopSkills } from './DesktopSkills';
import { DesktopRemoteAccessFeed } from './DesktopRemoteAccessFeed';
import { COT_TRANSLATION_LIMITS_ENDPOINT } from './DesktopCotTranslationSettingsModel';

import { desktopFileAssociationKey, desktopFileOpenApplications } from './DesktopOpenInApp';
import type { DesktopOpenInAppOption } from './DesktopOpenInApp';

/** Settled outcome of one native artifact-open gesture. */
export enum DesktopArtifactOpenOutcome {
  SUCCESS,
  FAILED,
  UNAVAILABLE,
  SKIPPED
}

const MAX_APPLICATION_ICONS: number = 34;
const MAX_CHANGE_DIFFS: number = 32;

/**
 * 模型层无 UI 上下文：经 EntryAbility 存入 AppStorage 的应用上下文读取任务专用文案资源（跟随应用语言）；
 * 读不到资源时回落英文，不在英文环境回落中文。
 */
function desktopHostActionText(key: Resource, fallback: string): string {
  try {
    const stored = AppStorage.get<common.Context>(OPEN_LINK_CTX_KEY);
    const context: common.Context | undefined = stored ?? getContext() as common.Context;
    if (context !== undefined) {
      const value = context.resourceManager.getStringSync(key.id);
      if (value.length > 0) { return value; }
    }
  } catch (_) {}
  return fallback;
}
// Count both projections of the 5,000-line WebUI comparison limit.
const MAX_CACHED_CHANGE_DIFF_ROWS: number = 10000;
const MAX_CACHED_CHANGE_DIFF_TEXT: number = 256 * 1024;
const FILE_OPEN_DRIVE = new RegExp('^[A-Za-z]:');

function fileOpenHostPath(path: string): boolean {
  if (!path || path.length > 4096 || path.includes('\0')) { return false; }
  return path.startsWith('/') || (path.charCodeAt(0) === 92 && path.charCodeAt(1) === 92) ||
    (FILE_OPEN_DRIVE.test(path) && (path.charCodeAt(2) === 47 || path.charCodeAt(2) === 92));
}

interface WorkspaceFileAssociationAnswer {
  sequence: number;
  apps: DesktopOpenInAppOption[];
}

function sameWorkspaceFileApplications(a: DesktopOpenInAppOption[], b: DesktopOpenInAppOption[]): boolean {
  return a.length === b.length && a.every((app: DesktopOpenInAppOption, index: number): boolean => {
    const current = b[index];
    return app.id === current.id && app.label === current.label && app.systemDefault === current.systemDefault &&
      app.icon === current.icon;
  });
}

export interface DesktopWorkspaceByteRange {
  offset: number;
  length: number;
}

export interface DesktopReasoningTranslationSetting {
  revision: number;
  locale: string;
}

interface DesktopArtifactHostRequest {
  origin: string;
  value: Promise<boolean | undefined>;
}

interface DesktopArtifactHostAvailability {
  origin: string;
  available: boolean;
}

function changeDiffFitsCache(diff: DesktopDiff): boolean {
  if (diff.rows.length + diff.splitRows.length > MAX_CACHED_CHANGE_DIFF_ROWS) { return false; }
  let text = 0;
  for (const row of diff.rows) {
    text += row.title.length + (row.left?.text.length ?? 0) + (row.right?.text.length ?? 0);
    if (text > MAX_CACHED_CHANGE_DIFF_TEXT) { return false; }
  }
  return true;
}

export interface DesktopChangeDiffResult {
  diff?: DesktopDiff;
  missing: boolean;
}

export class DesktopHostActions {
  private readonly connection: Connection;
  private remoteAccess?: DesktopRemoteAccessFeed;
  private openInAppCatalogue?: Promise<string[]>;
  private fileOpenDesktop?: Promise<boolean>;
  private fileOpenFinder: boolean = false;
  private fileAssociationSequence: number = 0;
  private fileAssociationRefresh?: RpcCancellation;
  private readonly fileAssociations = new Map<string, WorkspaceFileAssociationAnswer>();
  private readonly fileAssociationListeners = new Map<string, Set<() => void>>();
  private readonly applicationIcons = new Map<string, Promise<string | undefined>>();
  private readonly referencePaths: Map<string, Promise<boolean>> = new Map();
  private readonly skillCatalogs: Map<string, Promise<DesktopSkill[] | undefined>> = new Map();
  private readonly changes: Map<string, Promise<DesktopChangeSummary | undefined>> = new Map();
  private changeDiffOwner?: RpcCancellation;
  private readonly changeDiffCache = new Map<string, DesktopChangeDiffResult>();
  private readonly changeDiffPending = new Map<string, Promise<DesktopChangeDiffResult>>();
  private modelCatalogWatchers?: Set<() => void>;
  private modelProviderWatchers?: Set<() => void>;
  private generalHostPreferenceWatchers?: Set<(togglesOnly: boolean) => void>;
  private modelCatalogRequest?: Promise<DesktopModelCatalogResult>;
  private modelCatalogSettled: boolean = false;
  private reasoningTranslation?: DesktopReasoningTranslationSetting;
  private reasoningLimits?: Promise<RpcResult>;
  private readonly reasoningWatchers = new Set<() => void>();
  private artifactHostRequest?: DesktopArtifactHostRequest;
  private artifactHost?: DesktopArtifactHostAvailability;
  private readonly artifactOpenRequests = new Map<string, Promise<DesktopArtifactOpenOutcome>>();
  private readonly unavailableArtifactRoutes = new Map<string, string>();

  constructor(connection: Connection) {
    this.connection = connection;
  }

  isLoopbackHost(): boolean { return this.connection.getConfig()?.isLoopback === true; }

  workspaceApplications(): Promise<string[]> {
    this.openInAppCatalogue ??= this.connection.readOpenInAppApplications().then((apps: string[]): string[] => {
      this.fileOpenFinder = apps.includes('finder');
      return apps;
    });
    return this.openInAppCatalogue;
  }

  openWorkspaceInApp(app: string, path: string): Promise<boolean> {
    return this.connection.openWorkspaceInApp(app, path);
  }

  openDirectoryInApp(app: string, path: string): Promise<boolean> {
    return this.connection.openDirectoryInApp(app, path);
  }

  workspaceApplicationIcon(id: string): Promise<string | undefined> {
    const cached = this.applicationIcons.get(id);
    if (cached !== undefined) { return cached; }
    const read = this.connection.readOpenInAppIcon(id).catch((): undefined => undefined);
    if (this.applicationIcons.size < MAX_APPLICATION_ICONS) { this.applicationIcons.set(id, read); }
    return read;
  }

  watchRemoteAccess(sink: StreamSink): () => void {
    const feed = this.remoteAccess ?? new DesktopRemoteAccessFeed((listener: StreamSink): (() => void) | undefined =>
      this.watch(REMOTE_ACCESS_FOLLOW_ENDPOINT, {}, listener));
    this.remoteAccess = feed;
    return feed.subscribe(sink);
  }

  sessionSkills(sessionId: string): Promise<DesktopSkill[] | undefined> {
    const cached = this.skillCatalogs.get(sessionId);
    if (cached !== undefined) { return cached; }
    if (this.skillCatalogs.size >= 64) {
      const oldest = this.skillCatalogs.keys().next();
      if (!oldest.done) { this.skillCatalogs.delete(oldest.value); }
    }
    const task = this.call(SKILLS_LIST_ENDPOINT, { 'sessionId': sessionId })
      .then((result: RpcResult): DesktopSkill[] | undefined => {
        const skills = result.ok ? readDesktopSkills(result.value) : undefined;
        if (skills === undefined && this.skillCatalogs.get(sessionId) === task) { this.skillCatalogs.delete(sessionId); }
        return skills;
      });
    this.skillCatalogs.set(sessionId, task);
    return task;
  }

  clearSkillCatalog(sessionId?: string): void {
    if (sessionId === undefined) { this.skillCatalogs.clear(); }
    else { this.skillCatalogs.delete(sessionId); }
  }

  watchModelCatalog(listener: () => void): () => void {
    const watchers = this.modelCatalogWatchers ?? new Set<() => void>();
    this.modelCatalogWatchers = watchers;
    watchers.add(listener);
    return (): void => { watchers.delete(listener); };
  }

  modelCatalogChanged(): void {
    this.modelCatalogRequest = undefined;
    this.modelCatalogSettled = false;
    this.modelCatalogWatchers?.forEach((listener: () => void): void => { listener(); });
    this.modelProvidersChanged();
  }

  watchModelProviders(listener: () => void): () => void {
    const watchers = this.modelProviderWatchers ?? new Set<() => void>();
    this.modelProviderWatchers = watchers;
    watchers.add(listener);
    return (): void => { watchers.delete(listener); };
  }

  modelProvidersChanged(invalidateReasoning: boolean = true): void {
    this.modelProviderWatchers?.forEach((listener: () => void): void => { listener(); });
    if (invalidateReasoning && this.reasoningTranslation !== undefined) { this.invalidateReasoningTranslation(); }
  }

  setReasoningTranslation(value?: DesktopReasoningTranslationSetting): void {
    if (this.reasoningTranslation?.revision === value?.revision &&
      this.reasoningTranslation?.locale === value?.locale) { return; }
    this.reasoningTranslation = value;
    this.invalidateReasoningTranslation();
  }

  reasoningTranslationSetting(): DesktopReasoningTranslationSetting | undefined { return this.reasoningTranslation; }

  watchReasoningTranslation(listener: () => void): () => void {
    this.reasoningWatchers.add(listener);
    return (): void => { this.reasoningWatchers.delete(listener); };
  }

  invalidateReasoningTranslation(): void {
    this.reasoningLimits = undefined;
    this.reasoningWatchers.forEach((listener: () => void): void => { listener(); });
  }

  readReasoningTranslationLimits(): Promise<RpcResult> {
    const previous = this.reasoningLimits;
    if (previous !== undefined) { return previous; }
    const read = this.call(COT_TRANSLATION_LIMITS_ENDPOINT).then((result: RpcResult): RpcResult => {
      if (!result.ok && this.reasoningLimits === read) { this.reasoningLimits = undefined; }
      return result;
    });
    this.reasoningLimits = read;
    return read;
  }

  watchGeneralHostPreferences(listener: (togglesOnly: boolean) => void): () => void {
    const watchers = this.generalHostPreferenceWatchers ?? new Set<(togglesOnly: boolean) => void>();
    this.generalHostPreferenceWatchers = watchers;
    watchers.add(listener);
    return (): void => { watchers.delete(listener); };
  }

  /** Reconnect and the permission family still refresh the whole view. */
  permissionDefaultsChanged(): void {
    this.generalHostPreferencesChanged(false);
  }

  /** Only a real emit for a native toggle namespace may narrow the refresh to toggles. */
  generalHostPreferencesChanged(togglesOnly: boolean): void {
    this.generalHostPreferenceWatchers?.forEach((listener: (togglesOnly: boolean) => void): void => {
      listener(togglesOnly);
    });
  }

  modelCatalog(refresh: boolean = false): Promise<DesktopModelCatalogResult> {
    const previous = this.modelCatalogRequest;
    if (previous !== undefined && (!refresh || !this.modelCatalogSettled)) { return previous; }
    this.modelCatalogSettled = false;
    const request = this.call(MODEL_CATALOG_ENDPOINT).then((result: RpcResult): DesktopModelCatalogResult => {
      if (this.modelCatalogRequest === request) {
        this.modelCatalogSettled = true;
        if (!result.ok) { this.modelCatalogRequest = undefined; }
      }
      return result.ok ? { catalog: desktopModelCatalog(result.value), problem: '' } :
        { problem: result.error?.message || $r('app.string.desktop_host_model_catalog_failed') }
    });
    this.modelCatalogRequest = request;
    return request;
  }

  canOpenWorkspacePath(): Promise<boolean> {
    this.fileOpenDesktop ??= this.call('session/canOpenWorkspacePath', {}, 6000, 16384)
      .then((result: RpcResult): boolean => result.ok && result.value === true).catch((): boolean => false);
    return this.fileOpenDesktop;
  }

  async verifiedWorkspaceFilePath(sessionId: string, path: string, cancellation?: RpcCancellation): Promise<string> {
    const result = await this.call('workspaceFiles/stat', { 'workspaceFileScopeId': sessionId, 'path': path },
      8000, 32768, true, cancellation).catch((): undefined => undefined);
    if (result?.ok !== true || getString(result.value, 'kind') !== 'file') { return ''; }
    const absolute = getString(result.value, 'absolutePath') ?? '';
    return fileOpenHostPath(absolute) ? absolute : '';
  }

  hasWorkspaceFinder(): boolean { return this.fileOpenFinder; }

  cachedWorkspacePathApplications(path: string): DesktopOpenInAppOption[] | undefined {
    return this.fileAssociations.get(desktopFileAssociationKey(path))?.apps;
  }

  observeWorkspacePathApplications(path: string, listener: () => void): () => void {
    const key = desktopFileAssociationKey(path);
    const listeners = this.fileAssociationListeners.get(key) ?? new Set<() => void>();
    this.fileAssociationListeners.set(key, listeners);
    listeners.add(listener);
    return (): void => {
      listeners.delete(listener);
      if (listeners.size === 0 && this.fileAssociationListeners.get(key) === listeners) {
        this.fileAssociationListeners.delete(key);
      }
    };
  }

  refreshFileContextApplications(path: string): Promise<void> {
    this.fileAssociationRefresh?.cancel();
    const cancellation = new RpcCancellation();
    this.fileAssociationRefresh = cancellation;
    return this.workspacePathApplications(path, cancellation).then((): void => {
      if (this.fileAssociationRefresh === cancellation) { this.fileAssociationRefresh = undefined; }
    });
  }

  async workspacePathApplications(path: string, cancellation?: RpcCancellation): Promise<DesktopOpenInAppOption[] | undefined> {
    if (!fileOpenHostPath(path)) { return undefined; }
    const sequence = ++this.fileAssociationSequence;
    const result = await this.call('session/workspacePathApplications', { 'path': path }, 10000, 2 * 1024 * 1024,
      true, cancellation).catch((): undefined => undefined);
    const apps = result?.ok === true ? desktopFileOpenApplications(result.value) : undefined;
    if (apps === undefined || cancellation?.cancelled === true) { return apps; }
    const key = desktopFileAssociationKey(path);
    const stored = this.fileAssociations.get(key);
    if (stored === undefined || sequence >= stored.sequence) {
      const same = stored !== undefined && sameWorkspaceFileApplications(stored.apps, apps);
      this.fileAssociations.set(key, { sequence: sequence, apps: same ? stored.apps : apps });
      if (!same) { this.fileAssociationListeners.get(key)?.forEach((listener: () => void): void => listener()); }
    }
    return apps;
  }

  async openWorkspacePath(path: string, reveal: boolean, application: string = ''): Promise<boolean> {
    if (!fileOpenHostPath(path) || application.length > 4096 || application.includes('\0')) { return false; }
    const request: Record<string, Object> = { 'path': path };
    if (reveal) { request['action'] = 'reveal'; }
    else if (application) { request['application'] = application; }
    const result = await this.call('session/openWorkspacePath', request, 15000, 32768, true).catch((): undefined => undefined);
    return result?.ok === true && getBoolean(result.value, 'opened') === true;
  }

  // ─────────────────────────── 交付物原生打开 ───────────────────────────

  /** Configured Host origin (scheme, host and port) serving the fixed artifact routes. */
  artifactOrigin(): string {
    return this.connection.getConfig()?.baseUrl ?? '';
  }

  /**
   * Read and cache strict stock desktop metadata for the current origin.
   * Concurrent readers coalesce; an error, invalid metadata or a stale result
   * leaves the cache empty so a later call retries. Only `available` is exposed.
   */
  artifactDesktop(): Promise<boolean | undefined> {
    const origin: string = this.artifactOrigin();
    const cached = this.artifactHost;
    if (cached !== undefined && cached.origin === origin) { return Promise.resolve(cached.available); }
    const pending = this.artifactHostRequest;
    if (pending !== undefined && pending.origin === origin) { return pending.value; }
    const value = this.loadArtifactDesktop(origin);
    this.artifactHostRequest = { origin: origin, value: value };
    return value;
  }

  private async loadArtifactDesktop(origin: string): Promise<boolean | undefined> {
    try {
      const result: RpcResult = await this.connection.readArtifactDesktop();
      if (!result.ok || this.artifactOrigin() !== origin) { return undefined; }
      const value = result.value;
      const name: string | undefined = getString(value, 'name');
      const available: boolean | undefined = getBoolean(value, 'available');
      const manager: Object | undefined = getField(value, 'fileManager');
      const managerText: string | undefined = getString(value, 'fileManager');
      const validManager: boolean = manager === null || managerText === 'finder' ||
        managerText === 'explorer' || managerText === 'directory';
      if (name === undefined || available === undefined || !validManager) { return undefined; }
      this.artifactHost = { origin: origin, available: available };
      return available;
    } catch (_) {
      return undefined;
    } finally {
      if (this.artifactHostRequest?.origin === origin) { this.artifactHostRequest = undefined; }
    }
  }

  /** Each mounted file control owns the cancellation of its association read. */
  async artifactApplications(changed: boolean, sessionId: string, sequence: number, index: number,
    cancellation?: RpcCancellation): Promise<DesktopOpenInAppOption[] | undefined> {
    const origin = this.artifactOrigin();
    const result = await this.connection.readArtifactApplications(changed, sessionId, sequence, index, cancellation)
      .catch((): undefined => undefined);
    return result?.ok === true && !cancellation?.cancelled && this.artifactOrigin() === origin ?
      desktopFileOpenApplications(result.value) : undefined;
  }

  /**
   * Open one verified file through the fixed authenticated route. A duplicate
   * gesture for the exact same route is dropped and reported as SKIPPED.
   */
  openArtifactFile(changed: boolean, sessionId: string, sequence: number, index: number,
    reveal: boolean, application: string = ''): Promise<DesktopArtifactOpenOutcome> {
    if (this.artifactRouteUnavailable(changed, sessionId, sequence, index)) {
      return Promise.resolve(DesktopArtifactOpenOutcome.UNAVAILABLE);
    }
    const key: string = this.artifactOrigin() + '|' + this.artifactRouteKey(changed, sessionId, sequence, index);
    if (this.artifactOpenRequests.has(key)) {
      return Promise.resolve(DesktopArtifactOpenOutcome.SKIPPED);
    }
    const task = this.performArtifactOpen(changed, sessionId, sequence, index, reveal, application);
    this.artifactOpenRequests.set(key, task);
    void task.then((): void => {
      if (this.artifactOpenRequests.get(key) === task) { this.artifactOpenRequests.delete(key); }
    });
    return task;
  }

  private async performArtifactOpen(changed: boolean, sessionId: string, sequence: number, index: number,
    reveal: boolean, application: string): Promise<DesktopArtifactOpenOutcome> {
    const origin: string = this.artifactOrigin();
    const result: RpcResult | undefined = await this.connection.requestArtifactOpen(
      changed, sessionId, sequence, index, reveal, application).catch((): undefined => undefined);
    if (this.artifactOrigin() !== origin) { return DesktopArtifactOpenOutcome.FAILED; }
    if (result?.ok === true) { return DesktopArtifactOpenOutcome.SUCCESS; }
    const status: number = result?.error?.httpStatus ?? 0;
    if (status === 422) {
      // Only the changed route's refusal is remembered; the presented card stays retryable.
      if (changed) { this.rememberUnavailableArtifactRoute(changed, sessionId, sequence, index, origin); }
      return DesktopArtifactOpenOutcome.UNAVAILABLE;
    }
    return DesktopArtifactOpenOutcome.FAILED;
  }

  /** Whether the owner has seen a 422 refusal for this exact changed-file route. */
  artifactRouteUnavailable(changed: boolean, sessionId: string, sequence: number, index: number): boolean {
    if (!changed) { return false; }
    return this.unavailableArtifactRoutes.get(this.artifactRouteKey(changed, sessionId, sequence, index)) ===
      this.artifactOrigin();
  }

  private rememberUnavailableArtifactRoute(changed: boolean, sessionId: string, sequence: number,
    index: number, origin: string): void {
    if (!changed) { return; }
    const key: string = this.artifactRouteKey(changed, sessionId, sequence, index);
    if (this.unavailableArtifactRoutes.size >= 256) {
      const oldest = this.unavailableArtifactRoutes.keys().next();
      if (!oldest.done) { this.unavailableArtifactRoutes.delete(oldest.value); }
    }
    this.unavailableArtifactRoutes.set(key, origin);
  }

  private artifactRouteKey(changed: boolean, sessionId: string, sequence: number, index: number): string {
    return JSON.stringify([changed ? 'changes' : 'presented', sessionId, sequence, index]);
  }

  watch(endpoint: string, body: Record<string, Object>, sink: StreamSink): (() => void) | undefined {
    const args = argsFor(endpoint, body);
    return args === undefined ? undefined : this.connection.openStream(endpoint, args, sink);
  }

  attach(endpoint: string, body: Record<string, Object>, sink: StreamSink): DuplexStream | undefined {
    const args = argsFor(endpoint, body);
    return args === undefined ? undefined : this.connection.openDuplexStream(endpoint, args, sink);
  }

  async call(endpoint: string, body: Record<string, Object | null> = {},
    optionsTimeoutMs: number = 15000, responseLimit?: number, sensitiveBody?: boolean,
    cancellation?: RpcCancellation): Promise<RpcResult> {
    const args = argsFor(endpoint, body);
    if (args === undefined) {
      return rpcFail(new RemoteFailure('unsupported',
        desktopHostActionText($r('app.string.desktop_l10n_r21_host_unsupported_action'),
          'The current host protocol does not provide this action'), ''));
    }
    return this.connection.call(endpoint, args,
      { timeoutMs: optionsTimeoutMs, responseLimit: responseLimit, sensitiveBody: sensitiveBody,
        cancellation: cancellation });
  }

  readWorkspaceBytes(sessionId: string, path: string, limit: number,
    range?: DesktopWorkspaceByteRange, timeoutMs?: number): Promise<RpcResult> {
    const endpoint = 'workspaceFiles/readBytes';
    const options: Record<string, Object> = {};
    if (range !== undefined) {
      const window: Record<string, Object> = { 'offset': range.offset, 'length': range.length };
      options['range'] = window;
    }
    const body: Record<string, Object> = { 'workspaceFileScopeId': sessionId, 'path': path, 'options': options };
    const args = argsFor(endpoint, body);
    if (args === undefined) {
      return Promise.resolve(rpcFail(new RemoteFailure('unsupported',
        desktopHostActionText($r('app.string.desktop_l10n_r21_host_bytes_unsupported'),
          'The current host protocol does not support reading file bytes'), '')));
    }
    return this.connection.call(endpoint, args, { byteAttachment: true, responseLimit: limit + 64 * 1024,
      sensitiveBody: true, timeoutMs: timeoutMs });
  }

  editTimeline(payload: Object): Promise<RpcResult> {
    return this.connection.editTimeline(TIMELINE_EDIT_ROUTE, payload);
  }

  referencePathExists(sessionId: string, path: string): Promise<boolean> {
    const key = JSON.stringify([sessionId, path]);
    const cached = this.referencePaths.get(key);
    if (cached !== undefined) { return cached; }
    if (this.referencePaths.size >= 256) {
      const oldest = this.referencePaths.keys().next();
      if (!oldest.done) { this.referencePaths.delete(oldest.value); }
    }
    const request = this.call('workspaceFiles/stat', { 'workspaceFileScopeId': sessionId, 'path': path }, 5000)
      .then((result: RpcResult): boolean => {
        const code = result.error?.code;
        if (result.ok || code === 'workspace-file/not-regular-file') { return true; }
        if (code !== 'workspace-file/not-found' && this.referencePaths.get(key) === request) {
          this.referencePaths.delete(key);
        }
        return false;
      });
    this.referencePaths.set(key, request);
    return request;
  }

  changeSummary(sessionId: string, sequence: number): Promise<DesktopChangeSummary | undefined> {
    const key = `${sessionId}:${sequence}`;
    const cached = this.changes.get(key);
    if (cached !== undefined) {
      return cached;
    }
    if (this.changes.size >= 64) {
      const oldest = this.changes.keys().next();
      if (!oldest.done) {
        this.changes.delete(oldest.value);
      }
    }
    const task = this.connection.readApiDocument('changes.summary', {
      'sessionId': sessionId, 'seq': String(sequence)
    }).then((result: RpcResult): DesktopChangeSummary | undefined => {
      if (!result.ok && result.error?.httpStatus !== 404) {
        this.changes.delete(key);
      }
      return desktopChangeSummary(result.value);
    });
    this.changes.set(key, task);
    return task;
  }

  changeDiffGeneration(): RpcCancellation | undefined {
    // A same-binding 401 rebind can temporarily clear cookies while this read is still in flight.
    return this.connection.getAuthenticatedReadGeneration() ??
      (this.changeDiffPending.size > 0 ? this.changeDiffOwner : undefined);
  }

  changeDiff(sessionId: string, sequence: number, index: number): Promise<DesktopChangeDiffResult> {
    const generation = this.connection.getAuthenticatedReadGeneration();
    const key = JSON.stringify([sessionId, String(sequence), String(index)]);
    if (generation === undefined) {
      // An outstanding read may finish rebind. Completed data requires current authentication.
      return this.changeDiffPending.get(key) ?? Promise.resolve<DesktopChangeDiffResult>({ missing: false });
    }
    if (this.changeDiffOwner !== generation) {
      this.changeDiffOwner = generation;
      this.changeDiffCache.clear();
      this.changeDiffPending.clear();
      generation.watch((): void => {
        if (this.changeDiffOwner !== generation) { return; }
        this.changeDiffOwner = undefined;
        this.changeDiffCache.clear();
        this.changeDiffPending.clear();
      });
    }
    const cached = this.changeDiffCache.get(key);
    if (cached !== undefined) { return Promise.resolve(cached); }
    const pending = this.changeDiffPending.get(key);
    if (pending !== undefined) { return pending; }
    if (this.changeDiffPending.size >= MAX_CHANGE_DIFFS) {
      return Promise.resolve<DesktopChangeDiffResult>({ missing: false });
    }
    const task = this.connection.readChangeDiff(sessionId, sequence, index, generation)
      .then((result: RpcResult): DesktopChangeDiffResult => {
        if (this.changeDiffOwner !== generation || this.connection.getAuthenticatedReadGeneration() !== generation) {
          return { missing: false };
        }
        const validFile = !!getString(result.value, 'path') && !!getString(result.value, 'display');
        const diff = result.ok && validFile ? desktopFileDiff(result.value) : undefined;
        const entry: DesktopChangeDiffResult = { diff: diff, missing: !result.ok && result.error?.httpStatus === 404 };
        if (entry.missing || (entry.diff !== undefined && changeDiffFitsCache(entry.diff))) {
          if (this.changeDiffCache.size >= MAX_CHANGE_DIFFS) {
            const oldest = this.changeDiffCache.keys().next();
            if (!oldest.done) { this.changeDiffCache.delete(oldest.value); }
          }
          this.changeDiffCache.set(key, entry);
        }
        return entry;
      }).catch((): DesktopChangeDiffResult => ({ missing: false }));
    this.changeDiffPending.set(key, task);
    void task.then((): void => {
      if (this.changeDiffPending.get(key) === task) { this.changeDiffPending.delete(key); }
    });
    return task;
  }

  /** Read one bounded relative image from the active plugin DETAIL document. */
  readPluginDetailFile(bundle: string, document: string, relative: string, sources: string[],
    cancellation?: RpcCancellation): Promise<PluginDetailFile | undefined> {
    return this.connection.readPluginDetailFile(bundle, document, relative, sources, cancellation);
  }

  /** Read one bounded relative image from a market DETAIL document (`plugin-market/detail-file`). */
  readMarketDetailFile(document: string, relative: string,
    cancellation?: RpcCancellation): Promise<PluginDetailFile | undefined> {
    return this.connection.readMarketDetailFile(document, relative, cancellation);
  }

  accountContactDocument(): Promise<RpcResult> {
    return this.connection.readApiDocument('dshm.account.contact', {});
  }
}

/** Zero-argument-at-the-view loader: the pane binds the exact document read from the Host. */
export type DesktopPluginDetailImageLoader = (destination: string,
  cancellation?: RpcCancellation) => Promise<PluginDetailFile | undefined>;

/**
 * Localized copy for `desktopHostProblem`'s generic fallbacks. It is only consulted when the Host
 * sent neither a message nor a code; the Host's own text always wins. Callers that omit it keep the
 * built-in Chinese text, so non-plugin surfaces behave exactly as before.
 */
export type DesktopHostProblemText = (key: string) => string;

export const DESKTOP_HOST_PROBLEM_REQUEST_FAILED: string = 'request-failed';
export const DESKTOP_HOST_PROBLEM_APPLICATION_FAILED: string = 'application-failed';
export const DESKTOP_HOST_PROBLEM_OVERRIDDEN: string = 'overridden';
export const DESKTOP_HOST_PROBLEM_CANCELLED: string = 'cancelled';

/**
 * The Host's own diagnostic plus the silent branch that produced it. `text` is always the Host's
 * message / code (or the shared schedule diagnostic) and is returned unchanged; `kind` names the
 * fallback branch the plugin surfaces may localize without changing any non-plugin caller.
 */
export interface DesktopHostProblemDetail {
  text: string;
  kind: string;
}

export function desktopHostProblemDetail(result: RpcResult): DesktopHostProblemDetail {
  if (!result.ok) {
    return { text: result.error?.message || '', kind: DESKTOP_HOST_PROBLEM_REQUEST_FAILED };
  }
  const value = result.value;
  const code = getString(value, 'code');
  if (code === 'schedule_conflict') {
    return { text: desktopHostActionText($r('app.string.desktop_l10n_r21_schedule_conflict'),
      'The task was modified in another window. Refresh and try again.'), kind: '' };
  }
  if (code === 'schedule_execution_pending') {
    return { text: desktopHostActionText($r('app.string.desktop_l10n_r21_schedule_execution_pending'),
      'The task is already queued or running'), kind: '' };
  }
  if (code === 'schedule_not_found' || code === 'delivery_cursor_not_found') {
    return { text: desktopHostActionText($r('app.string.desktop_l10n_r21_schedule_not_found'),
      'The task or delivery record has changed. Refresh and try again.'), kind: '' };
  }
  const outcome = getString(value, 'application');
  if (outcome === 'failed' || outcome === 'overridden' || outcome === 'cancelled') {
    const error = getRecord(value, 'error');
    const hostText = getString(error, 'message') || getString(error, 'code') || '';
    if (hostText !== '') { return { text: hostText, kind: '' }; }
    return {
      text: '',
      kind: outcome === 'overridden' ? DESKTOP_HOST_PROBLEM_OVERRIDDEN :
        outcome === 'cancelled' ? DESKTOP_HOST_PROBLEM_CANCELLED : DESKTOP_HOST_PROBLEM_APPLICATION_FAILED
    };
  }
  return { text: '', kind: '' };
}

export function desktopHostProblem(result: RpcResult, text?: DesktopHostProblemText): string {
  const detail = desktopHostProblemDetail(result);
  if (detail.text !== '') { return detail.text; }
  if (detail.kind === DESKTOP_HOST_PROBLEM_REQUEST_FAILED) {
    const fallback = desktopHostActionText($r('app.string.desktop_l10n_r21_host_request_failed'),
      'The host request failed');
    return text === undefined ? fallback : (text(DESKTOP_HOST_PROBLEM_REQUEST_FAILED) || fallback);
  }
  if (detail.kind === DESKTOP_HOST_PROBLEM_OVERRIDDEN) {
    const fallback = desktopHostActionText($r('app.string.desktop_l10n_r21_host_overridden'),
      'A higher-priority configuration overrode this change');
    return text === undefined ? fallback : (text(DESKTOP_HOST_PROBLEM_OVERRIDDEN) || fallback);
  }
  if (detail.kind === DESKTOP_HOST_PROBLEM_CANCELLED) {
    const fallback = desktopHostActionText($r('app.string.desktop_l10n_r21_host_cancelled'),
      'The operation was cancelled');
    return text === undefined ? fallback : (text(DESKTOP_HOST_PROBLEM_CANCELLED) || fallback);
  }
  if (detail.kind === DESKTOP_HOST_PROBLEM_APPLICATION_FAILED) {
    const fallback = desktopHostActionText($r('app.string.desktop_l10n_r21_host_application_failed'),
      'The host could not apply the change');
    return text === undefined ? fallback : (text(DESKTOP_HOST_PROBLEM_APPLICATION_FAILED) || fallback);
  }
  return '';
}

export function desktopHostItems(result: RpcResult): Object[] {
  const wrapped: Record<string, Object> = { 'items': result.value ?? '' };
  return getArray(wrapped, 'items') ?? [];
}

export function desktopLocalizedText(value: Object | undefined, field: string, locale: string = ''): string {
  const map = getRecord(value, field);
  const language = locale.split('-')[0];
  return getString(value, field) || (locale ? getString(map, locale) || getString(map, language) ||
    (language === 'en' ? getString(map, 'en-US') : '') : '') || getString(map, 'zh-CN') || getString(map, 'zh') ||
    getString(map, 'en-US') || getString(map, 'en') || '';
}
