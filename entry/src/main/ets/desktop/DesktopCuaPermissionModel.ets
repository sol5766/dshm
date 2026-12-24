import { getArray, getBoolean, getField, getNumber, getRecord, getString } from 'connection';
import { PLUGIN_INVENTORY_ENDPOINT, SETTINGS_DESCRIBE_ENDPOINT, SETTINGS_MUTATE_ENDPOINT } from 'dshcompat';
import type { DesktopHostActions } from './DesktopHostActions';
import { desktopPluginPathOps } from './DesktopPluginSettingsModel';
import type { DesktopPluginEdit } from './DesktopPluginSettingsModel';

export const DESKTOP_CUA_BUNDLE: string = '@deepseek-ai/dsh-cua-bundle';
const PRESET_NAMESPACE: string = 'agent-preset-registry';
const WINDOWS_PROVIDER: string = '@deepseek-ai/dsh-cua-windows';
const ACCESS: string = 'cuaAccess/';
const PNG_ICON: RegExp = new RegExp('^data:image/png;base64,[A-Za-z0-9+/]+={0,2}$');

export type DesktopCuaPrivilege = 'accessibility' | 'screenRecording';

export interface DesktopCuaSystem {
  platform: 'darwin' | 'windows';
  accessibility?: boolean;
  screenRecording?: boolean;
  sessionLocked?: boolean;
  captureAvailable?: boolean;
  elevated?: boolean;
  launchName?: string;
  launchIcon?: string;
}

export interface DesktopCuaGrant {
  id: string;
  name: string;
  path: string;
}

export interface DesktopCuaApplications {
  allowed: DesktopCuaGrant[];
  blocked: DesktopCuaGrant[];
  persistentAvailable: boolean;
}

export interface DesktopCuaPtc {
  persistent: boolean;
  writable: boolean;
}

export interface DesktopCuaPreset {
  current: string;
  revision: number;
  writable: boolean;
}

export interface DesktopCuaPermissionView {
  supported: boolean;
  reading: boolean;
  acting: boolean;
  system?: DesktopCuaSystem;
  applications?: DesktopCuaApplications;
  runtime?: DesktopCuaPtc;
  preset?: DesktopCuaPreset;
  icons: Map<string, string>;
  windowsProvider: boolean;
  systemError: string;
  applicationsError: string;
  iconsError: string;
  providerError: string;
  runtimeError: string;
  presetError: string;
}

export interface DesktopCuaResult {
  ok: boolean;
  error: string;
}

interface DesktopCuaRead {
  ok: boolean;
  value?: Object;
  error: string;
}

export function emptyDesktopCuaPermissionView(): DesktopCuaPermissionView {
  return { supported: false, reading: false, acting: false, icons: new Map<string, string>(), windowsProvider: false,
    systemError: '', applicationsError: '', iconsError: '', providerError: '', runtimeError: '', presetError: '' };
}

export function desktopCuaIcon(value?: string): string {
  return value !== undefined && value.length <= 65536 && PNG_ICON.test(value) ? value : '';
}

export function readDesktopCuaSystem(value?: Object): DesktopCuaSystem | undefined {
  const platform = getString(value, 'platform');
  if (platform === 'darwin') {
    const accessibility = getBoolean(value, 'accessibility');
    const screenRecording = getBoolean(value, 'screenRecording');
    if (accessibility === undefined || screenRecording === undefined) { return undefined; }
    const launch = getRecord(value, 'launchApplication');
    return { platform: platform, accessibility: accessibility, screenRecording: screenRecording,
      launchName: getString(launch, 'name'), launchIcon: desktopCuaIcon(getString(launch, 'icon')) };
  }
  if (platform === 'windows') {
    const locked = getField(value, 'sessionLocked');
    const capture = getBoolean(value, 'captureAvailable');
    const elevated = getBoolean(value, 'elevated');
    if ((locked !== null && typeof locked !== 'boolean') || capture === undefined || elevated === undefined) {
      return undefined;
    }
    return { platform: platform, sessionLocked: typeof locked === 'boolean' ? locked : undefined,
      captureAvailable: capture, elevated: elevated };
  }
  return undefined;
}

function cuaGrantRows(rows: Object[]): DesktopCuaGrant[] {
  const grants: DesktopCuaGrant[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const id = getString(row, 'id') ?? '';
    const name = getString(row, 'name') ?? '';
    if (!id || !name || seen.has(id)) { continue; }
    seen.add(id);
    grants.push({ id: id, name: name, path: getString(row, 'executablePath') ?? '' });
  }
  return grants;
}

export function readDesktopCuaApplications(value?: Object): DesktopCuaApplications | undefined {
  const allowed = getArray(value, 'allowedApps');
  const blocked = getArray(value, 'blockedApps');
  const persistentAvailable = getBoolean(value, 'persistentAvailable');
  if (allowed === undefined || blocked === undefined || persistentAvailable === undefined) { return undefined; }
  const allowedGrants = cuaGrantRows(allowed);
  return { allowed: allowedGrants, blocked: cuaGrantRows(blocked).filter((grant: DesktopCuaGrant): boolean =>
    !allowedGrants.some((saved: DesktopCuaGrant): boolean => saved.id === grant.id)), persistentAvailable: persistentAvailable };
}

export function readDesktopCuaPtc(value?: Object): DesktopCuaPtc | undefined {
  const persistent = getBoolean(value, 'persistent');
  const writable = getBoolean(value, 'writable');
  return persistent !== undefined && writable !== undefined ? { persistent: persistent, writable: writable } : undefined;
}

export function readDesktopCuaPreset(value?: Object): DesktopCuaPreset | undefined {
  const row = getArray(value, 'namespaces')?.find((entry: Object): boolean => getString(entry, 'ns') === PRESET_NAMESPACE);
  const revision = getNumber(row, 'revision');
  const data = getRecord(row, 'value');
  const current = getString(data, 'selectedDefault') ?? getString(data, 'default') ?? '';
  return current && revision !== undefined && Number.isSafeInteger(revision) && revision >= 0 ?
    { current: current, revision: revision,
      writable: getBoolean(value, 'writable') === true && getBoolean(row, 'writable') !== false } : undefined;
}

function cuaIcons(value: Object | undefined, apps?: DesktopCuaApplications): Map<string, string> {
  const icons = new Map<string, string>();
  for (const row of [...(apps?.allowed ?? []), ...(apps?.blocked ?? [])]) {
    if (!row.path) { continue; }
    const icon = desktopCuaIcon(getString(value, row.path));
    if (icon) { icons.set(row.path, icon); }
  }
  return icons;
}

function readProblem(read: DesktopCuaRead, usable: boolean): string {
  return usable ? '' : read.error || '—';
}

/** One bundle-detail lifetime. All mutations enter only through explicit panel actions. */
export class DesktopCuaPermissionModel {
  private readonly host: DesktopHostActions;
  private readonly notify: (view: DesktopCuaPermissionView) => void;
  private state: DesktopCuaPermissionView = emptyDesktopCuaPermissionView();
  private active: boolean = true;
  private managing: boolean = false;
  private generation: number = 0;

  constructor(host: DesktopHostActions, notify: (view: DesktopCuaPermissionView) => void) {
    this.host = host;
    this.notify = notify;
  }

  dispose(): void {
    this.active = false;
    this.generation++;
  }

  setManaging(managing: boolean): void {
    if (this.managing === managing) { return; }
    this.managing = managing;
    if (managing) {
      this.generation++;
      this.state.reading = false;
      this.state.acting = false;
      this.publish();
    } else { this.refresh(); }
  }

  private async call(endpoint: string, args: Record<string, Object> = {}): Promise<DesktopCuaRead> {
    try {
      const reply = await this.host.call(endpoint, args, 15000, undefined, true);
      return { ok: reply.ok, value: reply.value, error: reply.error?.message ?? '' };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : '' };
    }
  }

  private current(generation: number): boolean { return this.active && this.generation === generation && !this.managing; }

  private publish(): void {
    const state = this.state;
    this.notify({ supported: state.supported, reading: state.reading, acting: state.acting,
      system: state.system, applications: state.applications, runtime: state.runtime, preset: state.preset,
      icons: state.icons, windowsProvider: state.windowsProvider, systemError: state.systemError,
      applicationsError: state.applicationsError, iconsError: state.iconsError, providerError: state.providerError,
      runtimeError: state.runtimeError, presetError: state.presetError });
  }

  async refresh(): Promise<void> {
    if (!this.active || this.managing || this.state.reading || this.state.acting) { return; }
    const generation = ++this.generation;
    this.state.reading = true;
    this.publish();
    const replies = await Promise.all([
      this.call(ACCESS + 'ptcConfiguration'), this.call(ACCESS + 'systemStatus'), this.call(ACCESS + 'applications')
    ]);
    if (!this.current(generation)) { return; }
    const runtime = replies[0].ok ? readDesktopCuaPtc(replies[0].value) : undefined;
    const system = replies[1].ok ? readDesktopCuaSystem(replies[1].value) : undefined;
    const apps = replies[2].ok ? readDesktopCuaApplications(replies[2].value) : undefined;
    const supported = this.state.supported || runtime !== undefined || system !== undefined || apps !== undefined;
    if (!supported) {
      this.state.reading = false;
      this.publish();
      return;
    }
    const extras = await Promise.all([
      this.call(SETTINGS_DESCRIBE_ENDPOINT),
      this.call(ACCESS + 'applicationIcons'),
      system === undefined && this.state.system === undefined ? this.call(PLUGIN_INVENTORY_ENDPOINT) :
        Promise.resolve<DesktopCuaRead>({ ok: true, error: '' })
    ]);
    if (!this.current(generation)) { return; }
    const preset = extras[0].ok ? readDesktopCuaPreset(extras[0].value) : undefined;
    const visibleApps = apps ?? this.state.applications;
    this.state = {
      supported: true, reading: false, acting: false, runtime: runtime ?? this.state.runtime,
      system: system ?? this.state.system, applications: visibleApps, preset: preset ?? this.state.preset,
      icons: extras[1].ok ? cuaIcons(extras[1].value, visibleApps) : this.state.icons,
      windowsProvider: (system ?? this.state.system)?.platform === 'windows' ||
        getArray(extras[2].value, 'entries')?.some((row: Object): boolean =>
          getBoolean(row, 'enabled') === true && getString(row, 'moduleName') === WINDOWS_PROVIDER) === true,
      runtimeError: readProblem(replies[0], runtime !== undefined),
      systemError: readProblem(replies[1], system !== undefined),
      applicationsError: readProblem(replies[2], apps !== undefined),
      presetError: readProblem(extras[0], preset !== undefined),
      iconsError: extras[1].ok ? '' : readProblem(extras[1], false),
      providerError: extras[2].ok ? '' : readProblem(extras[2], false)
    };
    this.publish();
  }

  private async act(endpoint: string, args: Record<string, Object>): Promise<DesktopCuaResult | undefined> {
    if (!this.active || !this.state.supported || this.managing || this.state.reading || this.state.acting) { return undefined; }
    const generation = this.generation;
    this.state.acting = true;
    this.publish();
    const response = await this.call(endpoint, args);
    if (!this.current(generation)) { return undefined; }
    this.state.acting = false;
    this.refresh();
    return { ok: response.ok, error: response.error };
  }

  async setDefaultPtc(): Promise<DesktopCuaResult | undefined> {
    const preset = this.state.preset;
    if (preset === undefined || this.state.presetError || !preset.writable || preset.current === 'ptc') { return undefined; }
    const edit: DesktopPluginEdit = { namespace: PRESET_NAMESPACE, field: 'selectedDefault', value: 'ptc' };
    return this.act(SETTINGS_MUTATE_ENDPOINT, { 'ns': PRESET_NAMESPACE, 'expectedRevision': preset.revision,
      'ops': desktopPluginPathOps([edit], PRESET_NAMESPACE) });
  }

  async enablePersistentPtc(): Promise<DesktopCuaResult | undefined> {
    const runtime = this.state.runtime;
    if (runtime === undefined || this.state.runtimeError || !runtime.writable || runtime.persistent) { return undefined; }
    return this.act(ACCESS + 'enablePersistentPtc', {});
  }

  async changePrivilege(permission: DesktopCuaPrivilege, request: boolean, locale: string): Promise<DesktopCuaResult | undefined> {
    const system = this.state.system;
    if (system?.platform !== 'darwin' || (permission !== 'accessibility' && permission !== 'screenRecording')) {
      return undefined;
    }
    const granted = permission === 'accessibility' ? system.accessibility : system.screenRecording;
    if (request !== (!this.state.systemError && granted === false)) { return undefined; }
    return this.act(ACCESS + (request ? 'requestPermission' : 'openSettings'), { 'permission': permission, 'locale': locale });
  }

  async changeApplication(id: string, revoke: boolean): Promise<DesktopCuaResult | undefined> {
    const apps = this.state.applications;
    if (apps === undefined || (revoke && !apps.persistentAvailable) ||
      !(revoke ? apps.allowed : apps.blocked).some((row: DesktopCuaGrant): boolean => row.id === id)) {
      return undefined;
    }
    return this.act(ACCESS + (revoke ? 'revoke' : 'retryApproval'), { 'id': id });
  }
}
