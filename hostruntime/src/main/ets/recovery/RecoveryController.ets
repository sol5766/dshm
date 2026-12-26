/**
 * 原生恢复模式控制器（Host 未启动也能工作的纯本地文件操作）。
 *
 * 与 Host 侧 hostcore/app/dshm-recovery.cjs 共用同一份快照目录/清单格式：
 *   <DSH>/recovery/last-good/{manifest.json,files/...}
 *   <DSH>/recovery/checkpoints/slot-{1,2,3}/{manifest.json,files/...}
 *   <DSH>/recovery/backups/<ts>-<action>/...
 *   <DSH>/recovery/safe-mode.flag
 *   <DSH>/recovery/exports/recovery-export-<ts>.json
 *
 * 所有修改类动作都先抓一份当前配置备份；备份失败则动作不执行（fail closed）。
 */
import { common } from '@kit.AbilityKit';
import { fileIo as fs } from '@kit.CoreFileKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { publicDownloadFolder, sha256OfFile } from 'platform';
import type {
  RecoveryActionResult,
  RecoveryCheckpointSummary,
  RecoveryControllerApi,
  RecoveryPluginRow,
  RecoveryState,
} from 'platform';
import { CoreStore, OpResult } from '../core/CoreStore';
import { newestVersion } from '../core/Naming';
import { ActivationAction, ActivationDecision, CoreState } from '../core/Types';
import { clearUserRows, readUserRows, userRowsPath, writeUserRows, UserPluginRow } from '../core/PluginRows';

const DOMAIN: number = 0x0000;
const TAG: string = 'DSHM-Recovery';
const SNAPSHOT_VERSION: number = 1;
const MAX_FILE_BYTES: number = 4 * 1024 * 1024;
const MAX_LOG_TAIL_CHARS: number = 200000;
const MAX_BOOT_FAIL_FILES: number = 10;

interface SnapshotFileDef {
  key: string;
  target: string;
  limit: number;
}

/** 与 Host 侧 SNAPSHOT_FILES 保持逐项一致。 */
const SNAPSHOT_FILES: SnapshotFileDef[] = [
  { key: 'state.json', target: 'core:/state.json', limit: 1 * 1024 * 1024 },
  { key: 'profile/package.json', target: 'profile:/package.json', limit: 1 * 1024 * 1024 },
  { key: 'profile/cordis.patch.yml', target: 'profile:/cordis.patch.yml', limit: MAX_FILE_BYTES },
  { key: 'profile/.dshm-plugin-rows.yml', target: 'profile:/.dshm-plugin-rows.yml', limit: 1 * 1024 * 1024 },
  { key: 'profile/.dsh-market/state.json', target: 'profile:/.dsh-market/state.json', limit: 1 * 1024 * 1024 },
  { key: 'home/cordis.patch.yml', target: 'home:/cordis.patch.yml', limit: MAX_FILE_BYTES },
];

interface SnapshotFileMeta {
  present?: boolean;
  sha256?: string;
  size?: number;
}

interface RecoveryManifest {
  version?: number;
  slot?: string;
  reason?: string;
  created?: string;
  coreVersion?: string;
  files?: Record<string, SnapshotFileMeta>;
}

interface BootFailFile {
  at?: string;
  stage?: string;
  reason?: string;
}

interface DiagnosticsReport {
  generatedAt: string;
  safeMode: boolean;
  failureReason: string;
  failureDetail: string;
  currentCore: string;
  previousCore: string;
  installedCores: string[];
  checkpoints: RecoveryCheckpointSummary[];
  files: Record<string, string>;
  errors: string[];
}

interface PreparedRestore {
  target: string;
  temp: string;
}

function pathExists(path: string): boolean {
  try {
    return fs.accessSync(path);
  } catch (_e) {
    return false;
  }
}

function ensureDir(path: string): void {
  try {
    if (!pathExists(path)) {
      fs.mkdirSync(path, true);
    }
  } catch (e) {
    const be = e as BusinessError;
    if (be.code !== 13900015) {
      throw e as Error;
    }
  }
}

function readTextSafe(path: string): string {
  try {
    return fs.readTextSync(path);
  } catch (_e) {
    return '';
  }
}

function writeAtomic(path: string, text: string): boolean {
  try {
    const slash: number = path.lastIndexOf('/');
    if (slash > 0) {
      ensureDir(path.substring(0, slash));
    }
    const tmp: string = `${path}.${Date.now()}.${Math.floor(Math.random() * 1000000)}.tmp`;
    const file: fs.File = fs.openSync(tmp, fs.OpenMode.CREATE | fs.OpenMode.READ_WRITE | fs.OpenMode.TRUNC);
    try {
      fs.writeSync(file.fd, text);
      fs.fsyncSync(file.fd);
    } finally {
      fs.closeSync(file);
    }
    if (pathExists(path)) {
      fs.unlinkSync(path);
    }
    fs.renameSync(tmp, path);
    return true;
  } catch (e) {
    const be = e as BusinessError;
    hilog.warn(DOMAIN, TAG, '写文件失败 %{public}s：%{public}s', path, `${be.code} ${be.message}`);
    return false;
  }
}

function removeTree(path: string): void {
  if (!pathExists(path)) {
    return;
  }
  try {
    const stat: fs.Stat = fs.statSync(path);
    if (stat.isDirectory()) {
      const names: string[] = fs.listFileSync(path);
      for (let i: number = 0; i < names.length; i++) {
        removeTree(`${path}/${names[i]}`);
      }
      fs.rmdirSync(path);
    } else {
      fs.unlinkSync(path);
    }
  } catch (e) {
    const be = e as BusinessError;
    hilog.warn(DOMAIN, TAG, '清理路径失败 %{public}s：%{public}s', path, `${be.code} ${be.message}`);
  }
}

function readManifest(dir: string): RecoveryManifest | undefined {
  const text: string = readTextSafe(`${dir}/manifest.json`);
  if (text.length === 0) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(text) as RecoveryManifest;
    if (parsed === null || parsed === undefined || parsed.version !== SNAPSHOT_VERSION) {
      return undefined;
    }
    if (parsed.files === null || parsed.files === undefined) {
      return undefined;
    }
    return parsed;
  } catch (_e) {
    return undefined;
  }
}

function countPresentFiles(manifest: RecoveryManifest | undefined): number {
  if (manifest === undefined || manifest.files === undefined) {
    return 0;
  }
  let count: number = 0;
  for (let i: number = 0; i < SNAPSHOT_FILES.length; i++) {
    const meta = manifest.files[SNAPSHOT_FILES[i].key];
    if (meta !== undefined && meta !== null && meta.present === true) {
      count++;
    }
  }
  return count;
}

function redactText(text: string): string {
  let out: string = text.replace(/([?&]token=)[^&\s"'\\]+/gi, '$1[REDACTED]');
  out = out.replace(/("?(?:access_token|token|api[_-]?key|password|passwd|secret|authorization|cookie|credential)"?\s*[:=]\s*"?)[^"\n,}\]]+/gi,
    '$1[REDACTED]');
  return out;
}

function isReservedRowId(id: string): boolean {
  return id.startsWith('@deepseek-ai/') || id.startsWith('dshm-boot-rescue');
}

function safeStamp(): string {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

export class RecoveryController implements RecoveryControllerApi {
  private readonly filesDir: string;
  private readonly context: common.UIAbilityContext | undefined;
  private readonly store: CoreStore;
  private readonly baseDir: string;
  private readonly homeDir: string;
  private readonly profileDirPath: string;
  private readonly recoveryDirPath: string;

  constructor(filesDir: string, context?: common.UIAbilityContext) {
    this.filesDir = filesDir;
    this.context = context;
    this.store = new CoreStore(filesDir);
    this.baseDir = `${filesDir}/dsh`;
    this.homeDir = `${this.baseDir}/home`;
    this.profileDirPath = `${this.homeDir}/profiles/ondevice`;
    this.recoveryDirPath = `${this.baseDir}/recovery`;
  }

  private resolveTarget(def: SnapshotFileDef): string {
    if (def.target === 'core:/state.json') {
      return `${this.baseDir}/state.json`;
    }
    if (def.target.startsWith('profile:/')) {
      return `${this.profileDirPath}/${def.target.substring('profile:/'.length)}`;
    }
    return `${this.homeDir}/${def.target.substring('home:/'.length)}`;
  }

  private bootFailMarkerPath(): string {
    return `${this.homeDir}/.dshm-boot-failed`;
  }

  private safeModeMarkerPath(): string {
    return `${this.recoveryDirPath}/safe-mode.flag`;
  }

  private skipMarkerPath(): string {
    return `${this.recoveryDirPath}/skip-next-healthy.json`;
  }

  private isSafeMode(): boolean {
    return pathExists(this.safeModeMarkerPath());
  }

  private clearBootFailMarker(): void {
    try {
      if (pathExists(this.bootFailMarkerPath())) {
        fs.unlinkSync(this.bootFailMarkerPath());
      }
    } catch (_e) { /* 标记删不掉不影响已完成的动作 */ }
  }

  private writeSkipMarker(reason: string): void {
    writeAtomic(this.skipMarkerPath(), JSON.stringify({
      version: 1,
      reason: reason,
      createdAt: new Date().toISOString(),
    }, null, 2) + '\n');
  }

  private latestBootFail(): BootFailFile | undefined {
    let names: string[] = [];
    try {
      names = fs.listFileSync(this.homeDir).filter((name: string): boolean => {
        return name.startsWith('boot-fail-') && name.endsWith('.json');
      });
    } catch (_e) {
      return undefined;
    }
    if (names.length === 0) {
      return undefined;
    }
    names.sort((a: string, b: string): number => a < b ? 1 : (a > b ? -1 : 0));
    for (let i: number = 0; i < names.length && i < MAX_BOOT_FAIL_FILES; i++) {
      try {
        const parsed = JSON.parse(readTextSafe(`${this.homeDir}/${names[i]}`)) as BootFailFile;
        if (parsed !== null && parsed !== undefined) {
          return parsed;
        }
      } catch (_e) { /* 继续看更早的 */ }
    }
    return undefined;
  }

  private summaryOf(dir: string, slotId: string, label: string): RecoveryCheckpointSummary {
    const manifest: RecoveryManifest | undefined = readManifest(dir);
    if (manifest === undefined) {
      return {
        slotId: slotId,
        label: label,
        available: false,
        created: '',
        coreVersion: '',
        reason: '',
        fileCount: 0,
      };
    }
    return {
      slotId: slotId,
      label: label,
      available: true,
      created: typeof manifest.created === 'string' ? manifest.created : '',
      coreVersion: typeof manifest.coreVersion === 'string' ? manifest.coreVersion : '',
      reason: typeof manifest.reason === 'string' ? manifest.reason : '',
      fileCount: countPresentFiles(manifest),
    };
  }

  private recentPluginFrom(rows: UserPluginRow[]): string {
    let candidate: string = '';
    for (let i: number = 0; i < rows.length; i++) {
      const row = rows[i];
      if (!row.disabled && row.id.length > 0 && !isReservedRowId(row.id)) {
        candidate = row.id;
      }
    }
    return candidate;
  }

  loadState(): RecoveryState {
    const state: CoreState = this.store.readState();
    const installed: string[] = this.store.listInstalled();
    const markerText: string = readTextSafe(this.bootFailMarkerPath()).trim();
    const bootFail: BootFailFile | undefined = this.latestBootFail();
    let failureReason: string = '';
    let failureDetail: string = '';
    if (bootFail !== undefined) {
      failureReason = typeof bootFail.reason === 'string' && bootFail.reason.length > 0
        ? bootFail.reason : '上次启动失败（原因未记录）';
      const stage: string = typeof bootFail.stage === 'string' ? bootFail.stage : '';
      const at: string = typeof bootFail.at === 'string' ? bootFail.at : '';
      failureDetail = `${stage.length > 0 ? `阶段 ${stage}` : '启动阶段未知'}${at.length > 0 ? ` · ${at}` : ''}`;
    } else if (markerText.length > 0) {
      failureReason = markerText;
    }
    const rawRows: UserPluginRow[] = readUserRows(this.profileDirPath);
    const rows: RecoveryPluginRow[] = rawRows.map((row: UserPluginRow): RecoveryPluginRow => {
      return { id: row.id, disabled: row.disabled };
    });
    const rowsText: string = readTextSafe(userRowsPath(this.profileDirPath));
    const lastGood: RecoveryCheckpointSummary =
      this.summaryOf(`${this.recoveryDirPath}/last-good`, 'last-good', '上次可用配置');
    const checkpoints: RecoveryCheckpointSummary[] = [];
    for (let i: number = 1; i <= 3; i++) {
      const slotId: string = `slot-${i}`;
      checkpoints.push(this.summaryOf(`${this.recoveryDirPath}/checkpoints/${slotId}`, slotId, `检查点 ${i}`));
    }
    const previous: string = state.previous;
    // 与 DshHost.start 同口径：state.current 缺失时 Host 实际启动最新已安装版本。
    const effectiveCurrent: string = state.current.length > 0 && installed.includes(state.current)
      ? state.current : (installed.length > 0 ? newestVersion(installed) : '');
    const canRollback: boolean = previous.length > 0 && previous !== effectiveCurrent && installed.includes(previous);
    return {
      failureReason: failureReason,
      failureDetail: failureDetail,
      marker: markerText,
      currentCore: effectiveCurrent,
      previousCore: previous,
      installedCores: installed,
      canRollback: canRollback,
      userRows: rows,
      recentPluginId: this.recentPluginFrom(rawRows),
      hasUserRows: rowsText.trim().length > 0,
      lastGood: lastGood,
      checkpoints: checkpoints,
      safeMode: this.isSafeMode(),
      recoveryDir: this.recoveryDirPath,
      profileDir: this.profileDirPath,
    };
  }

  /** 动作前备份当前声明式配置（含失败标记原文）；失败则抛错阻止动作。 */
  private async backup(action: string): Promise<string> {
    const target: string = `${this.recoveryDirPath}/backups/${Date.now()}-${action}`;
    const filesDir: string = `${target}/files`;
    ensureDir(filesDir);
    try {
      const files: Record<string, SnapshotFileMeta> = {};
      let coreVersion: string = '';
      for (let i: number = 0; i < SNAPSHOT_FILES.length; i++) {
        const def: SnapshotFileDef = SNAPSHOT_FILES[i];
        const source: string = this.resolveTarget(def);
        let meta: SnapshotFileMeta = { present: false, sha256: '', size: 0 };
        if (pathExists(source)) {
          const stat: fs.Stat = fs.statSync(source);
          if (stat.isFile() && stat.size <= def.limit) {
            const dest: string = `${filesDir}/${def.key}`;
            const slash: number = dest.lastIndexOf('/');
            if (slash > 0) {
              ensureDir(dest.substring(0, slash));
            }
            fs.copyFileSync(source, dest);
            const hash: string = await sha256OfFile(source);
            meta = { present: true, sha256: hash, size: stat.size };
            if (def.key === 'state.json') {
              try {
                const parsed = JSON.parse(readTextSafe(source)) as CoreState;
                coreVersion = typeof parsed.current === 'string' ? parsed.current : '';
              } catch (_e) { /* ignore */ }
            }
          }
        }
        files[def.key] = meta;
      }
      if (coreVersion.length === 0) {
        const installed: string[] = this.store.listInstalled();
        coreVersion = installed.length > 0 ? newestVersion(installed) : '';
      }
      const manifest: RecoveryManifest = {
        version: SNAPSHOT_VERSION,
        slot: 'backup',
        reason: action,
        created: new Date().toISOString(),
        coreVersion: coreVersion,
        files: files,
      };
      const written: boolean = writeAtomic(`${target}/manifest.json`, JSON.stringify(manifest, null, 2) + '\n');
      if (!written) {
        throw new Error('备份清单写入失败');
      }
      if (pathExists(this.bootFailMarkerPath())) {
        fs.copyFileSync(this.bootFailMarkerPath(), `${target}/boot-failed.marker`);
      }
      return target;
    } catch (e) {
      removeTree(target);
      throw e as Error;
    }
  }

  private async restoreSnapshotDir(sourceDir: string, slotId: string): Promise<RecoveryActionResult> {
    const manifest: RecoveryManifest | undefined = readManifest(sourceDir);
    if (manifest === undefined || manifest.files === undefined) {
      return { ok: false, message: `快照不可用：${slotId}` };
    }
    const files: Record<string, SnapshotFileMeta> = manifest.files;
    const coreVersion: string = typeof manifest.coreVersion === 'string' ? manifest.coreVersion : '';
    if (coreVersion.length > 0 && !this.store.listInstalled().includes(coreVersion)) {
      return { ok: false, message: `快照对应的核心版本 ${coreVersion} 已不存在，无法恢复` };
    }
    // 先验证快照文件完整性，再备份当前配置，最后原子替换。
    for (let i: number = 0; i < SNAPSHOT_FILES.length; i++) {
      const def: SnapshotFileDef = SNAPSHOT_FILES[i];
      const meta = files[def.key];
      if (meta === undefined || meta === null || meta.present !== true) {
        continue;
      }
      const src: string = `${sourceDir}/files/${def.key}`;
      if (!pathExists(src)) {
        return { ok: false, message: `快照文件缺失：${def.key}` };
      }
      const stat: fs.Stat = fs.statSync(src);
      if (!stat.isFile()) {
        return { ok: false, message: `快照文件不是普通文件：${def.key}` };
      }
      if (typeof meta.size === 'number' && meta.size >= 0 && stat.size !== meta.size) {
        return { ok: false, message: `快照文件大小不一致：${def.key}` };
      }
      if (typeof meta.sha256 === 'string' && meta.sha256.length > 0) {
        const hash: string = await sha256OfFile(src);
        if (hash !== meta.sha256) {
          return { ok: false, message: `快照文件校验失败：${def.key}` };
        }
      }
    }
    let backupPath: string = '';
    try {
      backupPath = await this.backup(`restore-${slotId}`);
    } catch (e) {
      return { ok: false, message: `动作前备份失败，已取消恢复：${(e as Error).message}` };
    }
    const prepared: PreparedRestore[] = [];
    const removeList: string[] = [];
    try {
      for (let i: number = 0; i < SNAPSHOT_FILES.length; i++) {
        const def: SnapshotFileDef = SNAPSHOT_FILES[i];
        const meta = files[def.key];
        const target: string = this.resolveTarget(def);
        if (meta !== undefined && meta !== null && meta.present === true) {
          const slash: number = target.lastIndexOf('/');
          if (slash > 0) {
            ensureDir(target.substring(0, slash));
          }
          const temp: string = `${target}.restore-${Date.now()}-${i}.tmp`;
          fs.copyFileSync(`${sourceDir}/files/${def.key}`, temp);
          prepared.push({ target: target, temp: temp });
        } else if (pathExists(target)) {
          removeList.push(target);
        }
      }
      for (let i: number = 0; i < prepared.length; i++) {
        const item = prepared[i];
        if (pathExists(item.target)) {
          fs.unlinkSync(item.target);
        }
        fs.renameSync(item.temp, item.target);
      }
      for (let i: number = 0; i < removeList.length; i++) {
        if (pathExists(removeList[i])) {
          fs.unlinkSync(removeList[i]);
        }
      }
    } catch (e) {
      for (let i: number = 0; i < prepared.length; i++) {
        removeTree(prepared[i].temp);
      }
      return {
        ok: false,
        message: `恢复文件时失败：${(e as Error).message}；原配置备份：${backupPath}`,
        backupPath: backupPath,
      };
    }
    this.writeSkipMarker(`restore-${slotId}`);
    this.clearBootFailMarker();
    return {
      ok: true,
      message: `已恢复「${slotId}」配置；原配置已备份；重启应用后生效`,
      backupPath: backupPath,
    };
  }

  async restoreLastGood(): Promise<RecoveryActionResult> {
    return await this.restoreSnapshotDir(`${this.recoveryDirPath}/last-good`, 'last-good');
  }

  async restoreCheckpoint(slotId: string): Promise<RecoveryActionResult> {
    if (slotId !== 'slot-1' && slotId !== 'slot-2' && slotId !== 'slot-3') {
      return { ok: false, message: `未知检查点槽位：${slotId}` };
    }
    return await this.restoreSnapshotDir(`${this.recoveryDirPath}/checkpoints/${slotId}`, slotId);
  }

  async rollbackCore(): Promise<RecoveryActionResult> {
    const state: CoreState = this.store.readState();
    const installed: string[] = this.store.listInstalled();
    if (state.previous.length === 0 || state.previous === state.current || !installed.includes(state.previous)) {
      return { ok: false, message: '没有可回滚的上一核心版本' };
    }
    let backupPath: string = '';
    try {
      backupPath = await this.backup('rollback-core');
    } catch (e) {
      return { ok: false, message: `动作前备份失败，已取消回滚：${(e as Error).message}` };
    }
    const before: string = state.current;
    const decision: ActivationDecision = this.store.rollback();
    if (decision.action === ActivationAction.REFUSE) {
      return { ok: false, message: `未回滚：${decision.reason}`, backupPath: backupPath };
    }
    this.clearBootFailMarker();
    return {
      ok: true,
      message: `核心已回滚：${before} → ${decision.next.current}；原配置已备份；重启应用后生效`,
      backupPath: backupPath,
    };
  }

  async disableRecentPlugin(): Promise<RecoveryActionResult> {
    const rows: UserPluginRow[] = readUserRows(this.profileDirPath);
    const candidate: string = this.recentPluginFrom(rows);
    if (candidate.length === 0) {
      return { ok: false, message: '没有可禁用的用户插件行（内置行不受影响）' };
    }
    let backupPath: string = '';
    try {
      backupPath = await this.backup('disable-plugin');
    } catch (e) {
      return { ok: false, message: `动作前备份失败，已取消：${(e as Error).message}` };
    }
    const next: UserPluginRow[] = rows.map((row: UserPluginRow): UserPluginRow => {
      if (row.id === candidate) {
        return { id: row.id, disabled: true };
      }
      return row;
    });
    const written: OpResult = writeUserRows(this.profileDirPath, next);
    if (!written.ok) {
      return { ok: false, message: `写入用户插件行失败：${written.message}`, backupPath: backupPath };
    }
    this.clearBootFailMarker();
    return {
      ok: true,
      message: `已禁用最近启用的用户插件：${candidate}；重启应用后生效`,
      backupPath: backupPath,
    };
  }

  async resetUserRows(): Promise<RecoveryActionResult> {
    let backupPath: string = '';
    try {
      backupPath = await this.backup('reset-plugin-rows');
    } catch (e) {
      return { ok: false, message: `动作前备份失败，已取消：${(e as Error).message}` };
    }
    const cleared: OpResult = clearUserRows(this.profileDirPath);
    if (!cleared.ok) {
      return { ok: false, message: `重置用户插件行失败：${cleared.message}`, backupPath: backupPath };
    }
    this.clearBootFailMarker();
    return {
      ok: true,
      message: '已重置用户插件行（原文件已备份）；重启应用后生效',
      backupPath: backupPath,
    };
  }

  async enterSafeMode(): Promise<RecoveryActionResult> {
    let backupPath: string = '';
    try {
      backupPath = await this.backup('enter-safe-mode');
    } catch (e) {
      return { ok: false, message: `动作前备份失败，已取消：${(e as Error).message}` };
    }
    const written: boolean = writeAtomic(this.safeModeMarkerPath(), JSON.stringify({
      version: 1,
      createdAt: new Date().toISOString(),
      reason: 'native-recovery-page',
    }, null, 2) + '\n');
    if (!written) {
      return { ok: false, message: '写入安全模式标记失败', backupPath: backupPath };
    }
    return {
      ok: true,
      message: '已启用安全模式：下次启动使用隔离的 safe-home（不读取用户配置/插件）；请重启应用',
      backupPath: backupPath,
    };
  }

  async exitSafeMode(): Promise<RecoveryActionResult> {
    try {
      if (pathExists(this.safeModeMarkerPath())) {
        fs.unlinkSync(this.safeModeMarkerPath());
      }
    } catch (e) {
      return { ok: false, message: `退出安全模式失败：${(e as Error).message}` };
    }
    return { ok: true, message: '已退出安全模式；重启应用后恢复使用正常配置' };
  }

  private collectDiagnostics(): DiagnosticsReport {
    const state: RecoveryState = this.loadState();
    const report: DiagnosticsReport = {
      generatedAt: new Date().toISOString(),
      safeMode: state.safeMode,
      failureReason: state.failureReason,
      failureDetail: state.failureDetail,
      currentCore: state.currentCore,
      previousCore: state.previousCore,
      installedCores: state.installedCores,
      checkpoints: [state.lastGood].concat(state.checkpoints),
      files: {},
      errors: [],
    };
    const addFile = (name: string, path: string, redact: boolean): void => {
      if (!pathExists(path)) {
        return;
      }
      try {
        const raw: string = readTextSafe(path);
        report.files[name] = redact ? redactText(raw) : raw;
      } catch (e) {
        report.errors.push(`${name}: ${(e as Error).message}`);
      }
    };
    addFile('boot-failed.marker', this.bootFailMarkerPath(), false);
    const addRedacted = (name: string, path: string): void => {
      addFile(name, path, true);
    };
    try {
      const names: string[] = fs.listFileSync(this.homeDir).filter((name: string): boolean => {
        return name.startsWith('boot-fail-') && name.endsWith('.json');
      });
      names.sort((a: string, b: string): number => a < b ? 1 : (a > b ? -1 : 0));
      for (let i: number = 0; i < names.length && i < MAX_BOOT_FAIL_FILES; i++) {
        addFile(`boot-fail/${names[i]}`, `${this.homeDir}/${names[i]}`, false);
      }
    } catch (_e) { /* ignore */ }
    addFile('profile-quarantine.log', `${this.homeDir}/profile-quarantine.log`, false);
    addFile('boot-summary.json', `${this.homeDir}/boot-summary.json`, false);
    const hostReady: string = readTextSafe(`${this.homeDir}/host-ready.json`);
    if (hostReady.length > 0) {
      report.files['host-ready.json'] = redactText(hostReady);
    }
    const runtimeFacts: string = readTextSafe(`${this.homeDir}/runtime-facts.json`);
    if (runtimeFacts.length > 0) {
      report.files['runtime-facts.json'] = redactText(runtimeFacts);
    }
    const hostLog: string = readTextSafe(`${this.homeDir}/dshm-host.log`);
    if (hostLog.length > 0) {
      const tail: string = hostLog.length > MAX_LOG_TAIL_CHARS
        ? hostLog.substring(hostLog.length - MAX_LOG_TAIL_CHARS) : hostLog;
      report.files['dshm-host.log.tail'] = redactText(tail);
    }
    for (let i: number = 0; i < SNAPSHOT_FILES.length; i++) {
      const def: SnapshotFileDef = SNAPSHOT_FILES[i];
      addRedacted(`config/${def.key}`, this.resolveTarget(def));
    }
    return report;
  }

  async exportDiagnostics(): Promise<RecoveryActionResult> {
    const stamp: string = safeStamp();
    const name: string = `recovery-export-${stamp}.json`;
    const exportDir: string = `${this.recoveryDirPath}/exports`;
    const localPath: string = `${exportDir}/${name}`;
    try {
      const report: DiagnosticsReport = this.collectDiagnostics();
      if (!writeAtomic(localPath, JSON.stringify(report, null, 2) + '\n')) {
        return { ok: false, message: '写入诊断导出文件失败' };
      }
    } catch (e) {
      return { ok: false, message: `收集诊断失败：${(e as Error).message}` };
    }
    let displayPath: string = localPath;
    if (this.context !== undefined) {
      try {
        const folder = await publicDownloadFolder(this.context);
        if (folder.path.length > 0) {
          const dest: string = `${folder.path}/${name}`;
          fs.copyFileSync(localPath, dest);
          displayPath = dest;
        }
      } catch (_e) {
        /* 公共下载目录不可写时保留沙箱导出文件 */
      }
    }
    return { ok: true, message: `诊断已导出：${displayPath}`, exportPath: displayPath };
  }
}
