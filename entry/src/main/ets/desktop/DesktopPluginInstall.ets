import { url, util } from '@kit.ArkTS';
import { getArray, getBoolean, getField, getNumber, getRecord, getString, isStringArray, parseJson, toStringArray } from 'connection';
import type { RpcResult } from 'connection';
import { EVENT_PLUGIN_INSTALL_LOG, EVENT_PLUGIN_INSTALL_STATE, EVENT_PLUGIN_MANAGER_CHANGED } from 'dshcompat';
import { DesktopHostActions } from './DesktopHostActions';
import { desktopPluginHostProblem } from './DesktopPluginHostText';
import { desktopPluginCompatibility } from './DesktopPluginCompatibility';
import type { DesktopPluginCompatibilityProblem } from './DesktopPluginCompatibility';

const MAX_OUTPUT: number = 24000;
const MAX_INSTALL_RUNS: number = 24;
const NPMMIRROR_REGISTRY: string = 'https://registry.npmmirror.com/';
const OFFICIAL_NPM_REGISTRY: string = 'https://registry.npmjs.org/';
const REGISTRY_URL = new RegExp('^https?://\\S+$');
const OUTPUT_ESCAPE = new RegExp('\\x1b\\[[0-?]*[ -/]*[@-~]|[\\x00-\\x08\\x0b\\x0c\\x0e-\\x1f\\x7f]', 'g');

// Stable fallback codes for the cases where the Host answers without a message or reason. The dialog
// localizes them; whenever the Host does send text, that text still wins in `problem`.
export const DESKTOP_PLUGIN_PROBLEM_UNRECOGNIZED: string = 'host-unrecognized-plugin';
export const DESKTOP_PLUGIN_PROBLEM_RESULT_UNRETAINED: string = 'install-result-unretained';
export const DESKTOP_PLUGIN_PROBLEM_CANCEL_UNCONFIRMED: string = 'cancel-unconfirmed';
export const DESKTOP_PLUGIN_PROBLEM_RESULT_UNCONFIRMED: string = 'install-result-unconfirmed';

export interface DesktopPluginCatalogTarget {
  name: string;
  version: string;
  spec: string;
  description: string;
}

export interface DesktopPluginInstallRun {
  jobId: string;
  command: string;
  cwd: string;
  output: string;
  exitCode?: number | null;
  revision: number;
}

interface DesktopPluginInstallAttempt {
  index: number;
  registry: string | null;
}

interface DesktopBundledPluginOffer {
  readonly name: string;
  readonly version: string;
  readonly source: string;
}

function eligibleShippedBundle(row?: Object): boolean {
  return getString(row, 'availability') === 'installation' && getBoolean(row, 'optional') === true &&
    getBoolean(row, 'listedByDefault') === false && getBoolean(row, 'enabled') === false &&
    getField(row, 'error') === undefined && getField(row, 'readOnlyReason') === undefined;
}

function typedPluginCatalogTarget(name: string, row?: Object): DesktopPluginCatalogTarget | undefined {
  if (getString(row, 'availability') !== 'missing' || getField(row, 'error') !== undefined) { return undefined; }
  const target = getRecord(row, 'installTarget');
  const spec = getString(target, 'spec');
  const version = getString(target, 'version');
  return spec && version ? { name: name, spec: spec, version: version, description: '' } : undefined;
}

function asksNpmMirror(value: string): boolean {
  return registryKey(value, '') === NPMMIRROR_REGISTRY;
}

function registryKey(registry: string | null, resolved: string): string {
  const value = registry ?? resolved;
  try {
    const parsed = url.URL.parseURL(value);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') { return value; }
    if (!parsed.pathname.endsWith('/')) { parsed.pathname += '/'; }
    return parsed.href;
  } catch (_) { return value; }
}

interface DesktopPluginRegistryChoice {
  value: string | null;
  custom: boolean;
}

interface DesktopPluginInstallSubject {
  readonly kind: string;
  readonly preselected: boolean;
  readonly spec: string;
  readonly inputRegistry: string;
  readonly inputPnpmDefault: boolean;
  readonly registry: string;
  readonly pnpmDefault: boolean;
  readonly host: string;
  readonly name: string;
  readonly version: string;
  readonly catalogSelection: boolean;
  readonly typedCatalog: boolean;
}

interface DesktopPluginInstallVersionNotice {
  installed: string;
  inspected: string;
  exact: string;
}

export interface DesktopPluginInstallReceipt {
  noDependency: boolean;
  restartReason: string;
  versionNotice?: DesktopPluginInstallVersionNotice;
}

function buildNames(value: Object | undefined, key: string): string[] {
  const entries = getArray(value, key);
  if (entries === undefined || !isStringArray(entries)) { return []; }
  const names = toStringArray(entries);
  return names.every((name: string): boolean => name.length > 0) ? names : [];
}

@Observed
export class DesktopPluginInstall {
  phase: string = 'idle';
  spec: string = '';
  registry: string = '';
  registries: (string | null)[] = [null];
  registryCustom: boolean = false;
  registryInvalid: boolean = false;
  name: string = '';
  version: string = '';
  description: string = '';
  source: string = '';
  problem: string = '';
  problemFallback?: Resource;
  // WebUI `manager-store.ts:269-287` InstallState.failure：安装/启用失败的分类字段，供对话框一句式副文
  // （`PluginManagerPage.tsx:1069-1086` failureText）选择文案；`failureHasError` 表示 Host 返回了带 code 的拒绝。
  failureKind: string = '';
  failureFailedAt: string = '';
  failureStage: string = '';
  failureEnabled: boolean = false;
  failureHasError: boolean = false;
  failureErrorCode: string = '';
  failureReason: string = '';
  failureHost: string = '';
  failureRegistries: string[] = [];
  /** WebUI `manager-store.ts:1416-1418`：目录选中安装成功后的待高亮包名，由面板取走并滚动居中。 */
  private highlightBundle: string = '';
  compatibility?: DesktopPluginCompatibilityProblem;
  output: string = '';
  logRuns: DesktopPluginInstallRun[] = [];
  logDetailsOpen: boolean = false;
  logAttempts: DesktopPluginInstallAttempt[] = [];
  tried: string = '';
  logPath: string = '';
  installedName: string = '';
  receipt?: DesktopPluginInstallReceipt;
  restartRequired: boolean = false;
  enabled: boolean = false;
  enabling: boolean = false;
  pendingBuilds: string[] = [];
  approvedBuilds: string[] = [];
  bundled: boolean = false;
  bundleNotice: string = '';
  mirrorRecovery: boolean = false;
  mirrorGuide: boolean = false;
  catalogChecking: boolean = false;
  catalogTargetChanged: boolean = false;

  private readonly host: DesktopHostActions;
  private readonly listeners: Set<() => void> = new Set();
  private active: boolean = true;
  private inspection: number = 0;
  private requested: string = '';
  private logRequestId: string = '';
  private accepted: boolean = false;
  private cancelWhenAccepted: boolean = false;
  private cancellingRequest: string = '';
  private recovering: boolean = false;
  private registryGeneration: number = 0;
  private registryChoiceRevision: number = 0;
  private registryRead?: Promise<void>;
  private registryReadChoice: number = -1;
  private registryChoicesPending: boolean = false;
  private registryTransient: boolean = false;
  private registryMemory?: DesktopPluginRegistryChoice;
  private customRegistryDraft: string = '';
  private writeRegistryChoice?: (value: string) => void;
  private inspectedRegistry: string = '';
  private inspectedPnpmDefault: boolean = false;
  private inspectedHost: string = '';
  private inspectedKind: string = '';
  private registryAttemptCount: number = 0;
  private pnpmDefault: boolean = false;
  private configuredRegistry: string = '';
  private resolvedRegistry: string = '';
  private mirrorOffer: string | null | undefined = undefined;
  private githubFailure: string = '';
  private registryFailure: boolean = false;
  private preselectedSpec: boolean = false;
  private catalogSelection: boolean = false;
  private catalogActivation: string = '';
  private requestSubject?: DesktopPluginInstallSubject;
  private bundledOffer?: DesktopBundledPluginOffer;
  private typedCatalog?: DesktopPluginCatalogTarget;

  constructor(host: DesktopHostActions) { this.host = host; }

  /**
   * Silent Host failures carry a `Resource`, so the dialog renders it with the current UI locale
   * instead of resolving text through the Host context's language. Real Host text still wins.
   */
  hasProblem(): boolean {
    return this.problem !== '' || this.problemFallback !== undefined;
  }

  /** WebUI confirmed-refused screen (`PluginManagerPage.tsx:1233`): confirmed spec whose check left a problem. */
  refused(): boolean {
    return this.active && this.phase === 'review' && this.hasProblem();
  }

  private setHostProblem(result: RpcResult, otherwise: string = ''): void {
    const problem = desktopPluginHostProblem(result);
    if (problem.text !== '') {
      this.problem = problem.text;
      this.problemFallback = undefined;
      return;
    }
    if (otherwise !== '') {
      this.problem = otherwise;
      this.problemFallback = undefined;
      return;
    }
    this.problem = '';
    this.problemFallback = problem.fallback;
  }

  dispose(): void {
    this.active = false;
    this.stopRegistryRead();
    this.writeRegistryChoice = undefined;
    this.clearBuildApproval();
    this.clearBundledOffer();
    this.clearTypedCatalog();
    this.clearInstallLogs();
    this.listeners.clear();
  }

  busy(): boolean {
    return this.phase === 'starting' || this.phase === 'running' || this.phase === 'applying' ||
      this.phase === 'cancelling' || this.phase === 'unconfirmed';
  }

  /** WebUI `InstallState.confirmed !== undefined`（从市场/目录已确认条目打开并直接安装）：无表单可退回。 */
  confirmed(): boolean {
    return this.catalogSelection;
  }

  canCancel(): boolean {
    return this.active && this.requested.length > 0 && this.cancellingRequest !== this.requested &&
      (this.phase === 'starting' || this.phase === 'running' || this.phase === 'unconfirmed');
  }

  private applying(): boolean { return this.phase === 'applying'; }

  watchCatalog(listener: () => void): () => void {
    this.listeners.add(listener);
    return (): void => { this.listeners.delete(listener); };
  }

  private catalogChanged(): void {
    this.listeners.forEach((listener: () => void): void => { listener(); });
  }

  offer(spec: string, registry: string): void {
    if (spec && !this.busy() && this.phase !== 'checking' && !this.enabling) {
      this.reset();
      this.spec = spec;
      this.preselectedSpec = true;
    }
    if (!this.active || this.phase !== 'idle') { return; }
    this.registryChoicesPending = true;
    this.registryTransient = registry.length > 0;
    if (this.registryTransient) { this.applyRegistryChoice({ value: registry, custom: true }); }
  }

  installCatalogTarget(target: DesktopPluginCatalogTarget): void {
    if (!this.active || !target.name || !target.spec || !target.version || this.busy() ||
        this.phase === 'checking' || this.enabling) { return; }
    this.reset();
    this.name = target.name;
    this.spec = target.spec;
    this.version = target.version;
    this.inspectedKind = target.spec.startsWith('link:') ? 'path' : 'registry';
    this.description = target.description;
    this.source = target.spec;
    this.catalogSelection = true;
    this.phase = 'review';
    this.start();
  }

  takeCatalogActivation(): string {
    const pending = this.catalogActivation;
    this.catalogActivation = '';
    return pending;
  }

  takeHighlight(): string {
    const pending = this.highlightBundle;
    this.highlightBundle = '';
    return pending;
  }

  openRegistryChoices(saved: string, write: (value: string) => void): void {
    this.writeRegistryChoice = write;
    if (this.registryMemory === undefined && saved) {
      const stored = parseJson(saved);
      const value = getString(stored, 'value');
      if (value !== undefined || getField(stored, 'value') === null) {
        this.registryMemory = { value: value ?? null, custom: getBoolean(stored, 'custom') === true };
      }
    }
    if (!this.registryChoicesPending || this.phase !== 'idle') { return; }
    this.registryChoicesPending = false;
    if (!this.registryTransient) { this.applyRegistryChoice(this.registryMemory ?? { value: null, custom: false }); }
    const generation = ++this.registryGeneration;
    const choice = this.registryChoiceRevision;
    this.registryReadChoice = choice;
    this.registryRead = this.loadRegistries(generation, choice).finally((): void => {
      if (this.registryGeneration === generation) { this.registryRead = undefined; }
    });
  }

  private stopRegistryRead(): void {
    this.registryGeneration++;
    this.registryRead = undefined;
    this.registryChoicesPending = false;
  }

  private registryUntouched(generation: number, choice: number): boolean {
    return this.active && this.registryGeneration === generation && this.registryChoiceRevision === choice &&
      !this.registryTransient && (this.phase === 'idle' || this.phase === 'checking');
  }

  private async loadRegistries(generation: number, choice: number): Promise<void> {
    this.mirrorOffer = undefined;
    this.configuredRegistry = '';
    this.resolvedRegistry = '';
    this.registries = [null];
    const result = await this.host.call('pluginManager/registries').catch((): undefined => undefined);
    if (!this.active || this.registryGeneration !== generation) { return; }
    if (result?.ok !== true) { return; }
    this.configuredRegistry = getString(result.value, 'registry') ?? '';
    this.resolvedRegistry = getString(result.value, 'resolved') ?? '';
    const configured: Object | null | undefined = getField(result.value, 'registry');
    const fallbacks = getArray(result.value, 'fallbackRegistries') ?? [];
    const urls = toStringArray(fallbacks.filter((value: Object): boolean => typeof value === 'string'));
    const first = typeof configured === 'string' ? configured : null;
    const candidates: (string | null)[] = [first, ...urls, null];
    const keys = new Set<string>();
    const options: (string | null)[] = [];
    for (const candidate of candidates) {
      const key = registryKey(candidate, this.resolvedRegistry);
      if (!keys.has(key)) {
        keys.add(key);
        options.push(candidate);
      }
      if (key === NPMMIRROR_REGISTRY && this.mirrorOffer === undefined) { this.mirrorOffer = candidate; }
    }
    this.registries = options;
    if (!this.registryUntouched(generation, choice)) { return; }
    const remembered = this.registryMemory;
    if (remembered === undefined) { this.applyRegistryChoice({ value: first, custom: false }); }
    else if (!remembered.custom && remembered.value !== null) {
      const key = registryKey(remembered.value, this.resolvedRegistry);
      const match = options.findIndex((value: string | null): boolean => registryKey(value, this.resolvedRegistry) === key);
      this.applyRegistryChoice(match < 0 ? { value: remembered.value, custom: true } : { value: options[match], custom: false });
    }
    if (remembered !== undefined || configured !== null || registryKey(null, this.resolvedRegistry) !== OFFICIAL_NPM_REGISTRY ||
      !urls.includes(NPMMIRROR_REGISTRY)) { return; }
    const fastest = await this.host.call('pluginRegistryProbe/fastest').catch((): undefined => undefined);
    if (fastest?.ok && fastest.value === NPMMIRROR_REGISTRY && this.registryUntouched(generation, choice)) {
      this.applyRegistryChoice({ value: NPMMIRROR_REGISTRY, custom: false });
    }
  }

  closeInspection(): void {
    this.stopRegistryRead();
    if (this.catalogChecking) {
      this.inspection++;
      this.clearTypedCatalog();
    }
    if (this.phase === 'checking') {
      this.inspection++;
      this.phase = 'idle';
    }
    if (this.phase === 'review') { this.edit(); }
    // WebUI `manager-store.ts:799-809` closeInstall(): closing a settled wizard returns install to
    // IDLE_INSTALL; pending phases keep request/log state above so a reopen resumes recovery.
    if (this.phase === 'done' || this.phase === 'failed' || this.phase === 'cancelled' ||
      this.phase === 'unknown') {
      // The pane consumes a catalog install's one-shot activation/highlight right after this close
      // (onDidDisappear). Keep only the still-unconsumed values of a settled `done` sheet; new tasks
      // still clear both through reset(), and consumed values are already empty.
      const keepActivation = this.phase === 'done' ? this.catalogActivation : '';
      const keepHighlight = this.phase === 'done' ? this.highlightBundle : '';
      this.enabling = false;
      this.reset();
      this.catalogActivation = keepActivation;
      this.highlightBundle = keepHighlight;
    } else if (this.bundledOffer !== undefined) {
      this.revokeBundledOffer();
    }
  }

  edit(): void {
    if (!this.busy() && !this.enabling) {
      this.clearBuildApproval();
      this.clearBundledOffer();
      this.clearTypedCatalog();
      this.clearInstallLogs();
      this.clearGithubRecovery();
      this.registryFailure = false;
      this.catalogSelection = false;
      this.receipt = undefined;
      this.phase = 'idle';
      this.problem = '';
      this.problemFallback = undefined;
      this.resetFailure();
      this.compatibility = undefined;
    }
  }

  retry(): void {
    if (this.catalogSelection && (this.phase === 'failed' || this.phase === 'cancelled')) {
      this.phase = 'review';
      this.start();
    } else { this.edit(); }
  }

  canChangeFailedRegistry(): boolean {
    return this.active && this.phase === 'failed' && this.registryFailure && this.pendingBuilds.length === 0 &&
      !this.catalogSelection;
  }

  changeFailedRegistry(): boolean {
    if (!this.canChangeFailedRegistry()) { return false; }
    this.edit();
    this.output = '';
    this.logPath = '';
    this.tried = '';
    return true;
  }

  reset(): void {
    if (this.busy() || this.enabling) { return; }
    this.inspection++;
    this.stopRegistryRead();
    this.clearBuildApproval();
    this.clearBundledOffer();
    this.clearTypedCatalog();
    this.clearInstallLogs();
    this.clearGithubRecovery();
    this.registryFailure = false;
    this.preselectedSpec = false;
    this.phase = 'idle';
    this.spec = '';
    this.registry = '';
    this.registryCustom = false;
    this.registryInvalid = false;
    this.registryTransient = false;
    this.customRegistryDraft = '';
    this.inspectedRegistry = '';
    this.inspectedPnpmDefault = false;
    this.inspectedHost = '';
    this.inspectedKind = '';
    this.pnpmDefault = false;
    if (this.registryMemory !== undefined) { this.applyRegistryChoice(this.registryMemory); }
    this.catalogSelection = false;
    this.catalogActivation = '';
    this.highlightBundle = '';
    this.problem = '';
    this.problemFallback = undefined;
    this.resetFailure();
    this.compatibility = undefined;
    this.output = '';
    this.tried = '';
    this.logPath = '';
    this.installedName = '';
    this.receipt = undefined;
    this.restartRequired = false;
    this.enabled = false;
  }

  private clearGithubRecovery(): void {
    this.githubFailure = '';
    this.mirrorRecovery = false;
    this.mirrorGuide = false;
  }

  private resetFailure(): void {
    this.failureKind = '';
    this.failureFailedAt = '';
    this.failureStage = '';
    this.failureEnabled = false;
    this.failureHasError = false;
    this.failureErrorCode = '';
    this.failureReason = '';
    this.failureHost = '';
    this.failureRegistries = [];
  }

  setRegistry(value: string): void {
    if (this.phase !== 'idle') { return; }
    this.registryChoiceRevision++;
    this.registryTransient = false;
    this.registryInvalid = false;
    this.applyRegistryChoice({ value: value, custom: true });
  }

  chooseRegistry(value: string | null): void {
    if (this.phase !== 'idle' || !this.registries.includes(value)) { return; }
    this.registryChoiceRevision++;
    this.registryTransient = false;
    this.registryInvalid = false;
    this.applyRegistryChoice({ value: value, custom: false });
  }

  chooseCustomRegistry(): void { this.setRegistry(this.customRegistryDraft); }

  selectedRegistry(): string | null { return this.pnpmDefault || !this.registry ? null : this.registry; }

  registryIsSelected(value: string | null): boolean {
    return !this.registryCustom && (value === null ? this.pnpmDefault : !this.pnpmDefault && this.registry === value);
  }

  registryHost(value: string | null): string {
    const target = value ?? this.resolvedRegistry;
    if (!target) { return ''; }
    try { return url.URL.parseURL(target).host; }
    catch (_) { return target; }
  }

  private applyRegistryChoice(choice: DesktopPluginRegistryChoice): void {
    this.registry = choice.value ?? '';
    this.pnpmDefault = choice.value === null;
    this.registryCustom = choice.custom;
    if (choice.custom) { this.customRegistryDraft = this.registry; }
  }

  private rememberRegistry(registry: string, pnpmDefault: boolean): void {
    if (this.registryTransient) { return; }
    const choice: DesktopPluginRegistryChoice = { value: pnpmDefault ? null : registry, custom: this.registryCustom };
    this.registryMemory = choice;
    this.writeRegistryChoice?.(JSON.stringify(choice));
  }

  canRecoverGithub(): boolean {
    return this.active && this.phase === 'failed' && this.githubFailure !== '' && this.mirrorOffer !== undefined;
  }

  githubTimedOut(): boolean { return this.githubFailure === 'timeout'; }

  asksGithubMirror(): boolean {
    const current = this.registry || (this.pnpmDefault ? this.resolvedRegistry :
      this.configuredRegistry || this.resolvedRegistry);
    return asksNpmMirror(current);
  }

  recoverGithub(): void {
    const mirror = this.mirrorOffer;
    if (mirror === undefined || !this.canRecoverGithub()) { return; }
    const alreadyMirror = this.asksGithubMirror();
    this.edit();
    this.spec = '';
    if (!alreadyMirror) {
      this.registryChoiceRevision++;
      this.registryTransient = false;
      this.applyRegistryChoice({ value: mirror, custom: false });
      this.rememberRegistry(this.registry, this.pnpmDefault);
    }
    this.mirrorRecovery = true;
    this.mirrorGuide = alreadyMirror;
  }

  private clearBundledOffer(): void {
    this.bundledOffer = undefined;
    this.bundled = false;
    this.bundleNotice = '';
  }

  private clearTypedCatalog(): void {
    this.typedCatalog = undefined;
    this.catalogChecking = false;
    this.catalogTargetChanged = false;
  }

  private revokeBundledOffer(): void {
    this.inspection++;
    this.clearBundledOffer();
    this.installedName = '';
    this.enabling = false;
    this.phase = 'idle';
  }

  private async readBundleRows(): Promise<Object[] | undefined> {
    const result = await this.host.call('pluginManager/listBundles').catch((): undefined => undefined);
    if (result?.ok !== true || result.value === undefined) { return undefined; }
    const response: Record<string, Object> = { 'items': result.value };
    return getArray(response, 'items');
  }

  private applyListedBundle(spec: string, row?: Object): boolean {
    if (eligibleShippedBundle(row)) {
      this.name = spec;
      this.version = getString(row, 'version') ?? '';
      this.description = getString(row, 'description') ?? '';
      this.source = getString(row, 'source') ?? '';
      this.installedName = spec;
      this.catalogSelection = false;
      this.restartRequired = false;
      this.enabled = false;
      this.output = '';
      this.logPath = '';
      this.tried = '';
      this.bundledOffer = { name: spec, version: this.version, source: this.source };
      this.bundled = true;
      this.phase = 'done';
      return true;
    }
    const availability = getString(row, 'availability');
    if (availability === 'installation' || availability === 'profile') {
      this.bundleNotice = availability === 'installation' ? 'shipped' : 'installed';
      this.phase = 'idle';
      return true;
    }
    return false;
  }

  async inspect(): Promise<void> {
    if (!this.active || this.phase !== 'idle' || !this.spec.trim()) { return; }
    const version = ++this.inspection;
    this.clearBuildApproval();
    this.clearBundledOffer();
    this.clearTypedCatalog();
    this.clearInstallLogs();
    this.receipt = undefined;
    const spec = this.spec.trim();
    const choice = this.registryChoiceRevision;
    this.githubFailure = '';
    this.spec = spec;
    this.registryInvalid = false;
    this.problem = '';
    this.problemFallback = undefined;
    this.phase = 'checking';
    const rows = await this.readBundleRows();
    if (!this.active || this.inspection !== version) { return; }
    if (this.spec !== spec || this.registryChoiceRevision !== choice) {
      this.phase = 'idle';
      return;
    }
    const listed = rows?.find((row: Object): boolean => getString(row, 'name') === spec);
    if (this.applyListedBundle(spec, listed)) { return; }
    const registryRead = this.registryRead;
    if (registryRead !== undefined && choice === this.registryReadChoice && !this.registryTransient) { await registryRead; }
    if (!this.active || this.inspection !== version) { return; }
    if (this.spec !== spec || this.registryChoiceRevision !== choice) { this.phase = 'idle'; return; }
    const registry = this.registry.trim();
    const pnpmDefault = this.pnpmDefault;
    this.registry = registry;
    if ((this.registryCustom || registry.length > 0) && !REGISTRY_URL.test(registry)) {
      this.registryInvalid = true;
      this.phase = 'idle';
      return;
    }
    const opts: Record<string, Object | null> = {};
    if (pnpmDefault) { opts['registry'] = null; }
    else if (registry) { opts['registry'] = registry; }
    if (pnpmDefault || registry) { this.rememberRegistry(registry, pnpmDefault); }
    const catalog = !this.preselectedSpec ? typedPluginCatalogTarget(spec, listed) : undefined;
    if (catalog !== undefined) {
      this.typedCatalog = catalog;
      this.name = catalog.name;
      this.version = catalog.version;
      this.description = catalog.description;
      this.inspectedKind = catalog.spec.startsWith('link:') ? 'path' : 'registry';
      this.inspectedRegistry = registry;
      this.inspectedPnpmDefault = pnpmDefault;
      this.inspectedHost = '';
      this.source = catalog.spec;
      this.phase = 'review';
      return;
    }
    const result = await this.host.call('pluginManager/inspect', { 'spec': spec, 'options': opts });
    if (!this.active || this.inspection !== version) { return; }
    if (!result.ok || getString(result.value, 'status') !== 'accepted') {
      const reason = getString(result.value, 'reason') ?? '';
      this.setHostProblem(result, reason !== '' ? reason : DESKTOP_PLUGIN_PROBLEM_UNRECOGNIZED);
      this.phase = 'idle';
      return;
    }
    this.name = getString(result.value, 'name') ?? '';
    this.version = getString(result.value, 'version') ?? '';
    this.description = getString(result.value, 'description') ?? '';
    this.inspectedKind = getString(result.value, 'kind') ?? '';
    const inspectedRegistry = getString(result.value, 'registry');
    this.inspectedPnpmDefault = getField(result.value, 'registry') === null || (pnpmDefault && inspectedRegistry === undefined);
    this.inspectedRegistry = this.inspectedPnpmDefault ? '' : inspectedRegistry ?? registry;
    this.inspectedHost = getString(result.value, 'host') ?? '';
    this.source = this.inspectedHost || this.inspectedRegistry;
    this.phase = 'review';
  }

  private clearBuildApproval(): void {
    this.pendingBuilds = [];
    this.approvedBuilds = [];
    this.requestSubject = undefined;
  }

  canApproveBuilds(): boolean {
    const subject = this.requestSubject;
    return this.active && this.phase === 'failed' && this.pendingBuilds.length > 0 && subject !== undefined &&
      subject.spec === (this.typedCatalog?.spec ?? this.spec) &&
      (this.typedCatalog === undefined || this.typedCatalog.name === this.spec) &&
      subject.inputRegistry === this.registry && subject.inputPnpmDefault === this.pnpmDefault &&
      subject.registry === this.inspectedRegistry && subject.pnpmDefault === this.inspectedPnpmDefault &&
      subject.catalogSelection === this.catalogSelection && subject.name === this.name && subject.version === this.version;
  }

  async approveBuildsAndRetry(): Promise<void> {
    const subject = this.requestSubject;
    if (subject === undefined || !this.canApproveBuilds()) { return; }
    await this.confirmInstallSubject(subject, this.pendingBuilds.slice());
  }

  async start(): Promise<void> {
    if (!this.active || this.phase !== 'review') { return; }
    const subject: DesktopPluginInstallSubject = { kind: this.inspectedKind, preselected: this.preselectedSpec,
      spec: this.typedCatalog?.spec ?? this.spec, inputRegistry: this.registry,
      inputPnpmDefault: this.pnpmDefault, registry: this.inspectedRegistry, pnpmDefault: this.inspectedPnpmDefault,
      host: this.inspectedHost, name: this.name, version: this.version, catalogSelection: this.catalogSelection,
      typedCatalog: this.typedCatalog !== undefined };
    await this.confirmInstallSubject(subject);
  }

  private async confirmInstallSubject(subject: DesktopPluginInstallSubject, approvedBuilds?: string[]): Promise<void> {
    const target = this.typedCatalog;
    if (target !== undefined) {
      if (this.catalogChecking) { return; }
      const check = ++this.inspection;
      const phase = this.phase;
      this.catalogChecking = true;
      const rows = await this.readBundleRows();
      if (!this.active || this.inspection !== check || this.typedCatalog !== target || this.phase !== phase) { return; }
      this.catalogChecking = false;
      const row = rows?.find((item: Object): boolean => getString(item, 'name') === target.name);
      const current = typedPluginCatalogTarget(target.name, row);
      if (current?.spec !== target.spec || current?.version !== target.version || this.spec !== target.name ||
        this.registry !== subject.inputRegistry || this.pnpmDefault !== subject.inputPnpmDefault) {
        this.edit();
        this.catalogTargetChanged = true;
        return;
      }
    }
    await this.installSubject(subject, approvedBuilds);
  }

  private async installSubject(subject: DesktopPluginInstallSubject, approvedBuilds?: string[]): Promise<void> {
    this.clearBuildApproval();
    this.requestSubject = subject;
    this.clearGithubRecovery();
    this.registryFailure = false;
    const id = util.generateRandomUUID();
    this.clearInstallLogs();
    this.requested = id;
    this.logRequestId = id;
    this.accepted = false;
    this.cancelWhenAccepted = false;
    this.output = '';
    this.logPath = '';
    this.tried = '';
    this.problem = '';
    this.problemFallback = undefined;
    this.compatibility = undefined;
    this.installedName = '';
    this.receipt = undefined;
    this.registryAttemptCount = 0;
    this.enabled = false;
    this.restartRequired = false;
    this.phase = 'starting';
    const opts: Record<string, Object | null> = { 'enabled': subject.catalogSelection, 'requestId': id };
    if (subject.pnpmDefault) { opts['registry'] = null; }
    else if (subject.registry) { opts['registry'] = subject.registry; }
    if (subject.catalogSelection) {
      const expected: Record<string, Object> = { 'name': subject.name, 'version': subject.version };
      opts['expected'] = expected;
    }
    if ((subject.catalogSelection || subject.typedCatalog) && !subject.spec.startsWith('link:')) { opts['saveExact'] = true; }
    if (approvedBuilds !== undefined) { opts['approvedBuilds'] = approvedBuilds; }
    const result = await this.host.call('pluginManager/installBundle', { 'spec': subject.spec, 'options': opts }, 180000);
    if (!this.current(id)) { return; }
    if (result.ok) { this.settle(result); return; }
    this.setHostProblem(result);
    if (!this.applying()) { this.phase = 'unconfirmed'; }
    this.recover();
  }

  private current(id: string): boolean { return this.active && this.requested === id; }

  async recover(): Promise<void> {
    const id = this.requested;
    if (!id || this.recovering) { return; }
    this.recovering = true;
    const result = await this.host.call('pluginManager/waitForInstall', { 'requestId': id }, 180000);
    this.recovering = false;
    if (!this.current(id)) { return; }
    if (!result.ok) {
      this.setHostProblem(result);
      if (this.phase !== 'applying') { this.phase = 'unconfirmed'; }
    } else if (getString(result.value, 'application')) {
      this.settle(result);
    } else {
      this.requested = '';
      this.cancelWhenAccepted = false;
      this.clearBuildApproval();
      this.phase = 'unknown';
      this.problem = DESKTOP_PLUGIN_PROBLEM_RESULT_UNRETAINED;
      this.problemFallback = undefined;
      this.catalogChanged();
    }
  }

  reconnect(): void {
    if (this.phase === 'unconfirmed' || (this.phase === 'applying' && this.hasProblem())) { this.recover(); }
  }

  async cancel(): Promise<void> {
    if (this.catalogChecking) {
      this.inspection++;
      this.edit();
      return;
    }
    if (!this.canCancel()) { return; }
    const id = this.requested;
    const acceptedBefore = this.accepted;
    this.cancellingRequest = id;
    this.cancelWhenAccepted = false;
    this.phase = 'cancelling';
    this.problem = '';
    this.problemFallback = undefined;
    const result = await this.host.call('pluginManager/cancelInstall', { 'requestId': id }, 180000).finally((): void => {
      if (this.cancellingRequest === id) { this.cancellingRequest = ''; }
    });
    if (!this.current(id)) { return; }
    const status = result.ok ? getString(result.value, 'status') : undefined;
    if (status === 'cancelled') {
      this.requested = '';
      this.cancelWhenAccepted = false;
      this.clearBuildApproval();
      this.phase = 'cancelled';
      this.catalogChanged();
    } else if (status === 'too-late' || this.applying()) {
      this.phase = 'applying';
      this.cancelWhenAccepted = false;
      if (status === 'too-late') { this.recover(); }
    } else if (status === 'not-running' && !acceptedBefore && this.accepted) {
      this.phase = 'running';
      this.cancel();
    } else {
      const awaitingAcceptance = !this.accepted && (!result.ok || (status === 'not-running' && !acceptedBefore));
      this.cancelWhenAccepted = awaitingAcceptance;
      this.phase = awaitingAcceptance && result.ok ? 'starting' : 'unconfirmed';
      if (!awaitingAcceptance || !result.ok) {
        this.setHostProblem(result, DESKTOP_PLUGIN_PROBLEM_CANCEL_UNCONFIRMED);
      }
    }
  }

  private appendOutput(chunk: string): void {
    this.output = (this.output + chunk.replace(OUTPUT_ESCAPE, '')).slice(-MAX_OUTPUT);
  }

  private clearInstallLogs(): void {
    this.logRequestId = '';
    this.logRuns = [];
    this.logAttempts = [];
    this.logDetailsOpen = false;
  }

  private readLogExit(value: Object | undefined): number | null | undefined {
    if (getField(value, 'exitCode') === null) { return null; }
    return getNumber(value, 'exitCode');
  }

  private appendInstallLog(value: Object | undefined, settled: boolean): void {
    const text = getString(value, 'text') ?? '';
    this.appendOutput(text);
    const jobId = getString(value, 'jobId') ?? '';
    if (!jobId) { return; }
    const index = this.logRuns.findIndex((run: DesktopPluginInstallRun): boolean => run.jobId === jobId);
    const current = this.logRuns[index];
    const exitCode = this.readLogExit(value);
    if (current === undefined) {
      const argv = getArray(value, 'argv');
      const cwd = getString(value, 'cwd') ?? '';
      if (argv === undefined || !isStringArray(argv) || !cwd || this.logRuns.length >= MAX_INSTALL_RUNS) { return; }
      const command = toStringArray(argv).join(' ');
      if (!command) { return; }
      this.logRuns = [...this.logRuns, { jobId: jobId, command: command, cwd: cwd,
        output: text.replace(OUTPUT_ESCAPE, '').slice(-MAX_OUTPUT),
        exitCode: exitCode === undefined && settled ? null : exitCode, revision: 0 }];
      return;
    }
    const output = (current.output + text.replace(OUTPUT_ESCAPE, '')).slice(-MAX_OUTPUT);
    if (output === current.output && (exitCode === undefined || exitCode === current.exitCode)) { return; }
    const next: DesktopPluginInstallRun = { jobId: jobId, command: current.command, cwd: current.cwd, output: output,
      exitCode: exitCode === undefined ? current.exitCode : exitCode, revision: current.revision + 1 };
    this.logRuns = this.logRuns.map((run: DesktopPluginInstallRun, at: number): DesktopPluginInstallRun =>
      at === index ? next : run);
  }

  private markInstallLogsSettled(exitCode: number | null): void {
    this.logRuns = this.logRuns.map((run: DesktopPluginInstallRun): DesktopPluginInstallRun => {
      return run.exitCode !== undefined ? run : { jobId: run.jobId, command: run.command, cwd: run.cwd,
        output: run.output, exitCode: exitCode, revision: run.revision + 1 };
    });
  }

  private rememberLogAttempt(index: number, registry: string | null): void {
    if (index <= 0 || index > MAX_INSTALL_RUNS) { return; }
    this.logAttempts = [...this.logAttempts.filter((attempt: DesktopPluginInstallAttempt): boolean => attempt.index !== index),
      { index: index, registry: registry }];
  }

  logRegistry(index: number): string | null | undefined {
    return this.logAttempts.find((attempt: DesktopPluginInstallAttempt): boolean => attempt.index === index)?.registry;
  }

  observe(frame: Object): void {
    if (!this.active) { return; }
    const event = getString(frame, 'event');
    if (event === EVENT_PLUGIN_MANAGER_CHANGED) { this.catalogChanged(); }
    if (event !== EVENT_PLUGIN_INSTALL_STATE && event !== EVENT_PLUGIN_INSTALL_LOG) { return; }
    const value = getArray(frame, 'args')?.[0];
    const requestId = getString(value, 'requestId');
    const settled = this.phase === 'done' || this.phase === 'failed';
    if (event === EVENT_PLUGIN_INSTALL_LOG && requestId && requestId === this.logRequestId &&
      (settled || requestId === this.requested)) {
      this.appendInstallLog(value, settled);
    }
    if (!this.requested || requestId !== this.requested) { return; }
    this.accepted = true;
    const phase = getString(value, 'phase');
    if (phase === 'applying') {
      this.phase = 'applying';
      this.cancelWhenAccepted = false;
    } else if (this.phase !== 'applying') {
      if (phase === 'cancelling') { this.phase = 'cancelling'; }
      if (phase === 'installing') {
        const attempt = getRecord(value, 'attempt');
        const index = getNumber(attempt, 'index');
        const total = getNumber(attempt, 'total');
        const registry = getString(attempt, 'registry') ?? '';
        if (index !== undefined) {
          this.registryAttemptCount = Math.max(this.registryAttemptCount, index);
          if (registry) {
            this.rememberLogAttempt(index, registry);
          } else if (getField(attempt, 'registry') === null) {
            this.rememberLogAttempt(index, null);
          }
        }
        this.tried = index !== undefined && total !== undefined ? `${index} / ${total}  ${registry}` : registry;
      }
      if (phase === 'installing' || this.phase === 'starting') {
        if (this.phase !== 'cancelling') { this.phase = 'running'; }
        if (this.cancelWhenAccepted) { this.cancelWhenAccepted = false; this.cancel(); }
      }
    }
  }

  private settle(result: RpcResult): void {
    const subject = this.requestSubject;
    this.clearBuildApproval();
    this.resetFailure();
    this.catalogActivation = '';
    this.highlightBundle = '';
    this.requested = '';
    this.cancelWhenAccepted = false;
    const value = result.value;
    const output = getRecord(value, 'packageResult');
    this.logPath = getString(output, 'logPath') ?? '';
    const finalOutput = getString(output, 'output') ?? '';
    if (finalOutput && !this.output) { this.appendOutput(finalOutput); }
    const application = getString(value, 'application');
    const registries = getArray(value, 'registries');
    if (registries !== undefined) {
      this.logAttempts = [];
      registries.slice(0, MAX_INSTALL_RUNS).forEach((registry: Object, at: number): void => {
        if (registry === null) { this.rememberLogAttempt(at + 1, null); }
        else if (typeof registry === 'string') { this.rememberLogAttempt(at + 1, toStringArray([registry])[0]); }
      });
    }
    const succeeded = application === 'applied' || application === 'restart-required';
    this.markInstallLogsSettled(succeeded ? 0 : this.readLogExit(output) ?? null);
    this.compatibility = desktopPluginCompatibility(result, true);
    if (application === 'cancelled') { this.phase = 'cancelled'; this.problem = ''; this.problemFallback = undefined; }
    else if (application === 'applied' || application === 'restart-required') {
      this.phase = 'done';
      this.problem = '';
      this.problemFallback = undefined;
      this.approvedBuilds = buildNames(value, 'approvedBuilds');
      this.installedName = getString(value, 'bundle') ?? '';
      const installedVersion = getString(value, 'version');
      const registryCount = registries?.length ?? (this.registryAttemptCount || 1);
      const versionNotice: DesktopPluginInstallVersionNotice | undefined = subject !== undefined &&
        subject.kind === 'registry' && subject.name.length > 0 && subject.version.length > 0 && installedVersion !== undefined &&
        installedVersion !== subject.version && registryCount === 1 ?
        { installed: installedVersion, inspected: subject.version, exact: `${subject.name}@${subject.version}` } : undefined;
      this.receipt = { noDependency: this.installedName.length === 0, restartReason: getString(value, 'restartReason') ?? '',
        versionNotice: versionNotice };
      this.version = installedVersion ?? this.version;
      this.restartRequired = application === 'restart-required';
      this.enabled = subject?.catalogSelection ?? this.catalogSelection;
      if (this.enabled && !this.restartRequired) { this.catalogActivation = this.installedName; }
      // WebUI `manager-store.ts:1416-1418`：仅由目录选中发起的安装成功才高亮目标卡片。
      this.highlightBundle = subject !== undefined && subject.catalogSelection && this.installedName !== '' ?
        this.installedName : '';
    } else {
      const errorRecord = getRecord(value, 'error');
      // WebUI `manager-store.ts:269-287,547-559` failureOf：保留 Host 分类字段供向导副文选择一句式文案。
      this.failureKind = getString(output, 'kind') ?? '';
      this.failureFailedAt = getString(value, 'failedAt') ?? '';
      this.failureStage = getString(value, 'stage') ?? '';
      this.failureEnabled = getBoolean(value, 'enabled') === true;
      this.failureHasError = getField(value, 'error') !== undefined;
      this.failureErrorCode = getString(errorRecord, 'code') ?? '';
      this.failureReason = getString(errorRecord, 'diagnostic') ?? '';
      this.failureHost = subject === undefined ? '' : subject.host;
      this.failureRegistries = [];
      const askedRegistries = getArray(value, 'registries');
      if (askedRegistries !== undefined) {
        for (const entry of askedRegistries) {
          if (entry === null) { this.failureRegistries.push(''); }
          else if (typeof entry === 'string' && entry.length > 0) { this.failureRegistries.push(entry); }
        }
      }
      const errorCode = this.failureErrorCode;
      if (result.ok && application === 'failed' && errorCode !== 'stale-approval' && this.compatibility === undefined &&
        subject !== undefined) {
        this.pendingBuilds = buildNames(value, 'pendingBuilds');
        if (this.pendingBuilds.length > 0) { this.requestSubject = subject; }
        this.registryFailure = !subject.catalogSelection && !subject.preselected && this.failureFailedAt === 'registry';
        const host = subject.host.toLowerCase().split(':')[0];
        const kind = this.failureKind;
        if (!subject.catalogSelection && this.failureFailedAt === 'spec-host' &&
          (host === 'github.com' || host.endsWith('.github.com')) && (kind === 'network' || kind === 'timeout')) {
          this.githubFailure = kind;
        }
      }
      this.phase = 'failed';
      this.setHostProblem(result, DESKTOP_PLUGIN_PROBLEM_RESULT_UNCONFIRMED);
    }
    this.catalogChanged();
  }

  offersEnable(): boolean {
    return this.phase === 'done' && this.installedName.length > 0 && !this.enabled &&
      (!this.bundled || this.bundledOffer !== undefined || this.enabling);
  }

  private async confirmBundledOffer(offer: DesktopBundledPluginOffer, inspection: number): Promise<boolean> {
    const rows = await this.readBundleRows();
    if (!this.active || this.inspection !== inspection) { return false; }
    if (rows === undefined) {
      this.bundleNotice = 'refresh-failed';
      return false;
    }
    const current = rows.find((row: Object): boolean => getString(row, 'name') === offer.name);
    if (!eligibleShippedBundle(current) || (getString(current, 'version') ?? '') !== offer.version ||
      (getString(current, 'source') ?? '') !== offer.source || this.spec !== offer.name || this.installedName !== offer.name) {
      this.revokeBundledOffer();
      this.bundleNotice = 'changed';
      return false;
    }
    return true;
  }

  async enable(): Promise<string> {
    if (!this.active || this.enabling || !this.offersEnable()) { return ''; }
    const name = this.installedName;
    this.enabling = true;
    this.compatibility = undefined;
    if (this.bundled) {
      const offer = this.bundledOffer;
      const inspection = this.inspection;
      this.bundleNotice = '';
      if (offer === undefined || !(await this.confirmBundledOffer(offer, inspection)) ||
        !this.active || this.inspection !== inspection) {
        if (this.active && this.inspection === inspection) { this.enabling = false; }
        return '';
      }
      this.bundledOffer = undefined;
    }
    const epoch = this.inspection;
    const result = await this.host.call('pluginManager/setBundleEnabled', { 'name': name, 'enabled': true });
    if (!this.active) { return ''; }
    const application = getString(result.value, 'application');
    const applied = result.ok && application !== 'failed' && getField(result.value, 'error') === undefined;
    // Old lifecycle: a close/reopen or a new task may own `enabling` and the wizard fields now.
    // Never clear the new task's guard or return the old name for highlight; a real success still
    // refreshes the catalog so installed state stays accurate.
    if (this.inspection !== epoch) {
      if (applied) { this.catalogChanged(); }
      return '';
    }
    this.enabling = false;
    this.compatibility = desktopPluginCompatibility(result, false);
    this.setHostProblem(result);
    if (!this.hasProblem()) {
      this.enabled = true;
      this.restartRequired = getString(result.value, 'application') === 'restart-required';
      this.catalogChanged();
      return this.restartRequired ? '' : name;
    }
    return '';
  }
}
