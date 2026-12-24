import { getArray, getBoolean, getString } from 'connection';
import { AGENT_PRESETS_LIST_ENDPOINT, SETTINGS_MUTATE_ENDPOINT } from 'dshcompat';
import { desktopHostProblem } from './DesktopHostActions';
import type { DesktopHostActions } from './DesktopHostActions';
import { desktopPluginPathOps, readDesktopPluginDocument } from './DesktopPluginSettingsModel';
import type { DesktopPluginDocument, DesktopPluginEdit } from './DesktopPluginSettingsModel';
import { DESKTOP_PRESET_SETTINGS_NS, pendingDesktopPresetDefault, writeDesktopPresetDefault } from './DesktopPresetDefaults';

export const DESKTOP_CODING_TOOLS_NS: string = 'ui-settings';

export interface DesktopCodingToolsSnapshot {
  enabled: boolean;
  available: boolean;
  writable: boolean;
  busy: boolean;
  error: string;
  presetProblem: ResourceStr;
  presetCorrection: number;
  presetSaving: boolean;
}

export function emptyDesktopCodingToolsSnapshot(): DesktopCodingToolsSnapshot {
  return { enabled: false, available: false, writable: false, busy: false, error: '',
    presetProblem: '', presetCorrection: 0, presetSaving: false };
}

export function desktopPresetVisible(id: string, name: string | undefined, developerTools: boolean): boolean {
  return developerTools || name !== undefined || (id !== 'ptc' && id !== 'minimal');
}

export class DesktopCodingTools {
  private readonly host: DesktopHostActions;
  private readonly readSettings: () => Promise<void>;
  private readonly onChange: (state: DesktopCodingToolsSnapshot) => void;
  private state: DesktopCodingToolsSnapshot = emptyDesktopCodingToolsSnapshot();
  private document?: DesktopPluginDocument;
  private presetDocument?: DesktopPluginDocument;
  private alive: boolean = true;
  private ready: boolean = false;
  private waitingForSettings: boolean = true;
  private epoch: number = 0;
  private writable: boolean = false;
  private saving: boolean = false;
  /** 写入在途时的乐观值：开关点下去要立刻动，Host 回执再纠正。 */
  private pendingEnabled?: boolean = undefined;
  private error: string = '';
  private presetProblem: ResourceStr = '';
  private presetCorrection: number = 0;
  private presetSaving: boolean = false;
  private presetRecheck: boolean = false;
  private reconcilingPreset: boolean = false;
  private presetDecisionVersion: number = 0;

  constructor(host: DesktopHostActions, readSettings: () => Promise<void>,
    onChange: (state: DesktopCodingToolsSnapshot) => void) {
    this.host = host;
    this.readSettings = readSettings;
    this.onChange = onChange;
  }

  observeSettings(value?: Object): void {
    if (!this.alive || value === undefined) { return; }
    this.ready = true;
    this.writable = getBoolean(value, 'writable') === true;
    const namespaces = getArray(value, 'namespaces') ?? [];
    const row = namespaces.find((raw: Object): boolean =>
      getString(raw, 'ns') === DESKTOP_CODING_TOOLS_NS);
    const doc = readDesktopPluginDocument(row);
    if (this.waitingForSettings || doc === undefined) { this.document = doc; }
    else { this.accept(doc); }
    const preset = namespaces.find((raw: Object): boolean => getString(raw, 'ns') === DESKTOP_PRESET_SETTINGS_NS);
    const presetDocument = getBoolean(preset, 'writable') === false ? undefined : readDesktopPluginDocument(preset);
    if (this.waitingForSettings || presetDocument === undefined ||
      presetDocument.revision >= (this.presetDocument?.revision ?? -1)) {
      this.presetDocument = presetDocument;
    }
    this.waitingForSettings = false;
    this.publish();
    this.recheckPresetDefault();
  }

  stop(): void { this.alive = false; }

  invalidatePresetDecision(): void {
    this.presetDecisionVersion++;
    this.presetDocument = undefined;
    this.presetRecheck = false;
  }

  connectionLost(): void {
    if (this.waitingForSettings) { return; }
    this.epoch++;
    this.waitingForSettings = true;
    this.saving = false;
    this.error = '';
    this.presetProblem = '';
    this.invalidatePresetDecision();
    this.presetSaving = false;
    this.publish();
  }

  async setEnabled(enabled: boolean): Promise<void> {
    const document = this.document;
    if (!this.alive || this.waitingForSettings || !this.writable || this.saving || document === undefined ||
      this.state.enabled === enabled) { return; }
    const epoch = this.epoch;
    const edit: DesktopPluginEdit = { namespace: DESKTOP_CODING_TOOLS_NS, field: 'enabled', value: enabled };
    this.saving = true;
    this.error = '';
    // 乐观：先让开关翻过去，Host 回执（或回读纠正）再定稿。
    this.pendingEnabled = enabled;
    this.publish();
    try {
      const result = await this.host.call(SETTINGS_MUTATE_ENDPOINT, { 'ns': DESKTOP_CODING_TOOLS_NS,
        'expectedRevision': document.revision, 'ops': desktopPluginPathOps([edit], DESKTOP_CODING_TOOLS_NS) });
      if (!this.alive || epoch !== this.epoch) { return; }
      const next = result.ok ? readDesktopPluginDocument(result.value) : undefined;
      if (next?.id === DESKTOP_CODING_TOOLS_NS) { this.accept(next); }
      if (!result.ok || getBoolean(this.document?.value, 'enabled') !== enabled) { await this.readSettings(); }
      if (epoch === this.epoch && getBoolean(this.document?.value, 'enabled') !== enabled) {
        this.error = desktopHostProblem(result) || 'settings';
      }
    } catch (_) {
      if (epoch === this.epoch) { this.error = 'settings'; }
    } finally {
      if (epoch === this.epoch) {
        this.saving = false;
        this.pendingEnabled = undefined;
        this.publish();
        this.recheckPresetDefault();
      }
    }
  }

  private accept(document: DesktopPluginDocument): void {
    if (document.revision >= (this.document?.revision ?? -1)) { this.document = document; }
  }

  private presetMayBeHidden(): boolean {
    // The registry uses selectedDefault when present and otherwise uses its configured default.
    const value = this.presetDocument?.value;
    const id = getString(value, 'selectedDefault') ?? getString(value, 'default');
    return id === undefined || !desktopPresetVisible(id, undefined, false);
  }

  private canRecheckPreset(): boolean {
    return this.alive && !this.waitingForSettings && this.writable && !this.saving &&
      this.presetDocument !== undefined && getBoolean(this.document?.value, 'enabled') === false &&
      this.presetMayBeHidden();
  }

  private recheckPresetDefault(): void {
    if (!this.canRecheckPreset()) {
      if (this.presetProblem !== '' && (getBoolean(this.document?.value, 'enabled') === true || !this.presetMayBeHidden())) {
        this.presetProblem = '';
        this.publish();
      }
      return;
    }
    this.presetRecheck = true;
    if (!this.reconcilingPreset) { this.reconcilePresetDefaults(); }
  }

  private async reconcilePresetDefaults(): Promise<void> {
    this.reconcilingPreset = true;
    try {
      while (this.presetRecheck && this.canRecheckPreset()) {
        this.presetRecheck = false;
        await this.reconcilePresetDefault();
      }
    } finally {
      this.reconcilingPreset = false;
    }
  }

  private async reconcilePresetDefault(): Promise<void> {
    const epoch = this.epoch;
    const decision = this.presetDecisionVersion;
    const pending = pendingDesktopPresetDefault(this.host);
    if (pending !== undefined) {
      try { await pending; } catch (_) {}
    }
    const revision = this.presetDocument?.revision;
    const current = (): boolean => this.epoch === epoch && decision === this.presetDecisionVersion && this.canRecheckPreset() &&
      this.presetDocument?.revision === revision;
    if (revision === undefined || !current()) { return; }
    try {
      const result = await this.host.call(AGENT_PRESETS_LIST_ENDPOINT);
      if (!current()) { return; }
      if (pendingDesktopPresetDefault(this.host) !== undefined) {
        this.presetRecheck = true;
        return;
      }
      const rows = result.ok ? getArray(result.value, 'presets') : undefined;
      if (rows === undefined) {
        this.presetProblem = result.error?.message || $r('app.string.desktop_preset_default_save_failed');
      } else {
        const selected = rows.find((row: Object): boolean => getBoolean(row, 'isDefault') === true);
        const id = getString(selected, 'id') ?? '';
        if (desktopPresetVisible(id, getString(selected, 'name'), false)) {
          this.presetProblem = '';
        } else if (!rows.some((row: Object): boolean =>
          getString(row, 'id') === 'standard' && getString(row, 'broken') === undefined)) {
          this.presetProblem = $r('app.string.desktop_preset_standard_unavailable');
        } else {
          this.presetProblem = '';
          this.presetSaving = true;
          this.publish();
          let problem: ResourceStr | undefined = undefined;
          try {
            problem = await writeDesktopPresetDefault(this.host, 'standard', undefined, undefined, revision, current);
          } finally {
            this.presetSaving = false;
            this.publish();
          }
          if (problem === undefined || !this.alive || this.epoch !== epoch || this.waitingForSettings) { return; }
          this.presetProblem = problem;
          if (problem === '') { this.presetCorrection++; }
        }
      }
      this.publish();
    } catch (_) {
      if (current()) {
        this.presetProblem = $r('app.string.desktop_preset_default_save_failed');
        this.publish();
      }
    }
  }

  private publish(): void {
    if (!this.alive) { return; }
    const available = this.document !== undefined;
    const next: DesktopCodingToolsSnapshot = {
      enabled: this.pendingEnabled ?? (this.ready && (getBoolean(this.document?.value, 'enabled') ?? true)), available: available,
      writable: available && !this.waitingForSettings && this.writable, busy: this.saving, error: this.error,
      presetProblem: this.presetProblem, presetCorrection: this.presetCorrection, presetSaving: this.presetSaving
    };
    if (next.enabled === this.state.enabled && next.available === this.state.available &&
      next.writable === this.state.writable && next.busy === this.state.busy && next.error === this.state.error &&
      next.presetProblem === this.state.presetProblem && next.presetCorrection === this.state.presetCorrection &&
      next.presetSaving === this.state.presetSaving) { return; }
    this.state = next;
    this.onChange(next);
  }
}
