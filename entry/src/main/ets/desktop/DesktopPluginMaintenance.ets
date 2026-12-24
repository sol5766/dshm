import { util } from '@kit.ArkTS';
import { getArray, getRecord, getString } from 'connection';
import type { RpcResult } from 'connection';
import { EVENT_PLUGIN_INSTALL_LOG, EVENT_PLUGIN_UPDATE_STATE } from 'dshcompat';
import { DesktopHostActions } from './DesktopHostActions';
import { desktopPluginHostProblem } from './DesktopPluginHostText';
import { desktopPluginCompatibility } from './DesktopPluginCompatibility';
import type { DesktopPluginCompatibilityProblem } from './DesktopPluginCompatibility';

const OUTPUT_ESCAPE = new RegExp('\\x1b\\[[0-?]*[ -/]*[@-~]|[\\x00-\\x08\\x0b\\x0c\\x0e-\\x1f\\x7f]', 'g');
/** WebUI `manager-store.ts` 安装输出只保留最后 10000 字符（LOG_TAIL）。 */
const OUTPUT_LIMIT: number = 10000;

export interface DesktopPluginCatalogUpdate {
  fromVersion: string;
  fromSource: string;
  targetSpec: string;
}

@Observed
export class DesktopPluginMaintenance {
  phase: 'idle' | 'confirm' | 'running' | 'done' = 'idle';
  action: 'update' | 'remove' = 'update';
  name: string = '';
  title: string = '';
  fromVersion: string = '';
  toVersion: string = '';
  catalog?: DesktopPluginCatalogUpdate;
  step: string = '';
  /** WebUI `UpdateState.steps`：Host 已宣布的步骤（按序累积，不因后续步骤覆盖而丢掉前面的步骤）。 */
  announcedSteps: string[] = [];
  application: string = '';
  problem: string = '';
  problemFallback?: Resource;
  /** WebUI `versions.tsx:383-387`：目标变更是否带拒绝 code，及 code 本身（仅非 operation-error 才追加到回滚句）。 */
  problemHasError: boolean = false;
  problemCode: string = '';
  /** Host 结构化 `error.diagnostic` 原文（WebUI `managementText` 只认它，不透出 `error.message`）。 */
  problemDiagnostic: string = '';
  /** WebUI `presentation.ts:115-120`：`unsupported-platform` 拒绝带出的平台 id 列表。 */
  problemPlatforms: string[] = [];
  compatibility?: DesktopPluginCompatibilityProblem;
  resultStep: string = '';
  restore: string = '';
  restoreReported: boolean = false;
  output: string = '';
  connectionLost: boolean = false;
  /** Pending `allowBuilds` keys from a failed target installation (`PluginUpdateResult.result.pendingBuilds`). */
  pendingBuilds: string[] = [];
  /** Scripts the Host ran because this update allowed them (`result.approvedBuilds`). */
  approvedBuilds: string[] = [];
  /** Why a restart is required (`result.restartReason`), empty when the Host named none. */
  restartReason: string = '';
  private active: boolean = true;
  private requestId: string = '';
  private registry?: string | null;
  private spec: string = '';
  private approved: string[] = [];

  private readonly host: DesktopHostActions;

  constructor(host: DesktopHostActions) { this.host = host; }

  /** Silent Host failures carry a `Resource`; the diagnostic / Host text still wins. */
  hasProblem(): boolean { return this.problem !== '' || this.problemFallback !== undefined; }

  dispose(): void { this.active = false; }

  offerUpdate(name: string, title: string, from: string, to: string, registry?: string | null, spec: string = ''): boolean {
    if (!from || !to || from === to || !this.offer('update', name, title)) { return false; }
    this.fromVersion = from;
    this.toVersion = to;
    this.registry = registry;
    this.spec = spec;
    return true;
  }

  offerRemove(name: string, title: string): boolean { return this.offer('remove', name, title); }

  offerCatalogUpdate(name: string, title: string, to: string, change: DesktopPluginCatalogUpdate): boolean {
    if (!to || !change.fromVersion || !change.fromSource || !change.targetSpec || !this.offer('update', name, title)) {
      return false;
    }
    this.catalog = change;
    this.fromVersion = change.fromVersion;
    this.toVersion = to;
    return true;
  }

  close(): void {
    if (this.phase !== 'running') { this.phase = 'idle'; }
  }

  private offer(action: 'update' | 'remove', name: string, title: string): boolean {
    if (!this.active || !name || this.phase === 'running') { return false; }
    this.action = action;
    this.name = name;
    this.title = title;
    this.fromVersion = '';
    this.toVersion = '';
    this.catalog = undefined;
    this.step = '';
    this.announcedSteps = [];
    this.application = '';
    this.problem = '';
    this.problemFallback = undefined;
    this.problemHasError = false;
    this.problemCode = '';
    this.problemDiagnostic = '';
    this.problemPlatforms = [];
    this.compatibility = undefined;
    this.resultStep = '';
    this.restore = '';
    this.restoreReported = false;
    this.output = '';
    this.connectionLost = false;
    this.pendingBuilds = [];
    this.approvedBuilds = [];
    this.restartReason = '';
    this.approved = [];
    this.phase = 'confirm';
    return true;
  }

  async confirm(onStart?: () => void): Promise<boolean> {
    if (!this.active || this.phase !== 'confirm') { return false; }
    this.phase = 'running';
    this.announcedSteps = [];
    onStart?.();
    let result: RpcResult;
    if (this.action === 'update') {
      this.requestId = util.generateRandomUUID();
      const options: Record<string, Object | null> = { 'requestId': this.requestId };
      if (this.catalog !== undefined) { options['catalog'] = this.catalog; }
      else if (this.spec) { options['spec'] = this.spec; }
      else if (this.registry !== undefined) { options['registry'] = this.registry; }
      if (this.approved.length > 0) { options['approvedBuilds'] = this.approved.slice(); }
      this.step = 'checking';
      result = await this.host.call('pluginManager/updateBundle', {
        'name': this.name, 'version': this.toVersion, 'options': options
      }, 180000);
    } else {
      this.step = 'removing';
      result = await this.host.call('pluginManager/removeBundle', { 'name': this.name }, 180000);
    }
    if (!this.active) { return false; }
    this.requestId = '';
    const resultValue = this.action === 'update' ? getRecord(result.value, 'result') : result.value;
    const restore = getRecord(result.value, 'restore');
    const packageResult = getRecord(resultValue, 'packageResult');
    const error = getRecord(resultValue, 'error');
    const outcome: RpcResult = { ok: result.ok, value: resultValue, error: result.error };
    this.connectionLost = !result.ok;
    this.application = getString(resultValue, 'application') ?? '';
    this.restartReason = getString(resultValue, 'restartReason') ?? '';
    this.compatibility = desktopPluginCompatibility(outcome, this.action === 'update');
    const problem = desktopPluginHostProblem(outcome);
    const diagnostic = getString(error, 'diagnostic') || '';
    this.problem = diagnostic !== '' ? diagnostic : problem.text;
    this.problemDiagnostic = diagnostic;
    this.problemFallback = this.problem !== '' ? undefined : problem.fallback;
    this.problemHasError = error !== undefined;
    this.problemCode = getString(error, 'code') ?? '';
    this.problemPlatforms = (getArray(error, 'platforms') ?? [])
      .map((item: Object): string => typeof item === 'string' ? item : '')
      .filter((item: string): boolean => item !== '');
    this.resultStep = result.ok && this.action === 'update' ? getString(result.value, 'step') ?? '' : '';
    this.restore = getString(restore, 'application') ?? '';
    this.restoreReported = restore !== undefined;
    // WebUI `manager-store.ts` `pendingUpdateBuilds`: only the target install step names pending scripts, and
    // only while neither the install nor a reinstallation was left undone.
    // WebUI `manager-store.ts:392-396` `pendingUpdateBuilds` / `versions.tsx:410-412`：结果 step 的真实值是
    // `'check' | 'remove' | 'install'`（`'installing'` 只出现在进度事件里）。
    const installStep = this.action === 'update' && result.ok && this.resultStep === 'install';
    const changeFailed = this.application === 'failed' || this.application === 'cancelled';
    const restoreFailed = restore !== undefined &&
      (this.restore === 'failed' || this.restore === 'cancelled');
    this.pendingBuilds = installStep && changeFailed && !restoreFailed ?
      (getArray(resultValue, 'pendingBuilds') ?? []).map((item: Object): string => typeof item === 'string' ? item : '')
        .filter((item: string): boolean => item !== '') : [];
    this.approvedBuilds = installStep && !changeFailed ?
      (getArray(resultValue, 'approvedBuilds') ?? []).map((item: Object): string => typeof item === 'string' ? item : '')
        .filter((item: string): boolean => item !== '') : [];
    this.approved = [];
    // WebUI `versions.tsx:406-409`：结果区输出只取失败变更的 `packageResult.output`（目标优先，其次回滚）。
    const targetOutput = changeFailed ? (getString(packageResult, 'output') ?? '') : '';
    const restoreOutput = restoreFailed ? (getString(getRecord(restore, 'packageResult'), 'output') ?? '') : '';
    const failedOutput = targetOutput !== '' ? targetOutput : restoreOutput;
    if (failedOutput !== '') { this.appendOutput(failedOutput); }
    else if (result.ok && !this.connectionLost && !changeFailed && !restoreFailed) { this.output = ''; }
    this.phase = 'done';
    return true;
  }

  /** WebUI `BuildApproval` `onApproveBuilds`: allow the pending install scripts and run the update again. */
  async approveBuilds(): Promise<boolean> {
    if (!this.active || this.action !== 'update' || this.phase !== 'done' || this.pendingBuilds.length === 0) {
      return false;
    }
    this.approved = this.pendingBuilds.slice();
    this.pendingBuilds = [];
    this.approvedBuilds = [];
    this.step = '';
    this.announcedSteps = [];
    this.application = '';
    this.problem = '';
    this.problemFallback = undefined;
    this.problemHasError = false;
    this.problemCode = '';
    this.problemDiagnostic = '';
    this.problemPlatforms = [];
    this.compatibility = undefined;
    this.resultStep = '';
    this.restore = '';
    this.restoreReported = false;
    this.restartReason = '';
    this.connectionLost = false;
    this.phase = 'confirm';
    return this.confirm();
  }

  observe(frame: Object): void {
    if (!this.requestId || this.phase !== 'running') { return; }
    const event = getString(frame, 'event');
    if (event !== EVENT_PLUGIN_UPDATE_STATE && event !== EVENT_PLUGIN_INSTALL_LOG) { return; }
    const value = getArray(frame, 'args')?.[0];
    if (getString(value, 'requestId') !== this.requestId) { return; }
    if (event === EVENT_PLUGIN_UPDATE_STATE) {
      const announced = getString(value, 'step') ?? this.step;
      this.step = announced;
      if (announced !== '' && !this.announcedSteps.includes(announced)) {
        this.announcedSteps = this.announcedSteps.concat([announced]);
      }
    } else {
      this.appendOutput(getString(value, 'text') ?? '');
    }
  }

  private appendOutput(text: string): void {
    const clean = text.replace(OUTPUT_ESCAPE, '');
    if (clean === '') { return; }
    const combined = this.output + clean;
    // WebUI `manager-store.ts:338-346`：尾窗去重 + 只保留最后 10000 字符。
    if (combined.slice(-OUTPUT_LIMIT) === this.output) { return; }
    this.output = combined.slice(-OUTPUT_LIMIT);
  }
}
