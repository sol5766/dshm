/**
 * 1.1.8 平板沙箱迁移（entry → tablet 拆分）。
 *
 * 拆分前 phone/tablet/2in1 共用一个名为 `entry` 的 HAP；1.1.8 把 2in1 与平板
 * 拆成独立 HAP（`entry` 只留 2in1），因此平板同一 bundle 下 `context.filesDir` 从：
 *
 *   <el2>/haps/entry/files
 *
 * 变成了：
 *
 *   <el2>/haps/tablet/files
 *
 * CoreStore 原本把 `$DSH_HOME=<filesDir>/dsh/home` 当作"跨版本共享"的唯一
 * 用户数据，但这个承诺只在**模块名不变**时成立。平板模块改名后，新目录是空的，
 * 所以会话、工作区注册和插件看起来全丢了；回退旧包又读回 entry 目录，
 * 数据于是"恢复"。
 *
 * 本迁移只补这两个模块目录之间的断层：
 *   - 复制 `<legacy>/dsh/home`：sessions / profiles / plugins / credentials / 工作区注册；
 *   - 复制 `<legacy>/workspace`：用户在应用沙箱内创建的工作区文件。
 *
 * 纪律：
 *   1. **只复制，不移动、不删除旧目录**。回退旧包的路径必须继续可用；
 *   2. 目录合并，同名文件以新目录为准，绝不覆盖新目录已写入的数据；
 *   3. marker 原子落盘；有任一失败就不写 marker，下次启动可继续补齐；
 *   4. 不复制 host-ready / host-exit-mode / host-stop-request 这类上一个进程的
 *      瞬态控制文件，避免把旧 PID、旧 token 或待退出请求带进新进程。
 */
import fs from '@ohos.file.fs';
import { bundleManager } from '@kit.AbilityKit';
import { BusinessError } from '@kit.BasicServicesKit';

const LEGACY_SUFFIX: string = '/haps/entry/files';
const CURRENT_SUFFIX: string = '/haps/tablet/files';
const MARKER_NAME: string = 'dshm-legacy-entry-migration-tablet.v2.json';

const TRANSIENT_HOME_FILES: string[] = [
  'host-ready.json',
  'host-exit-mode',
  'host-stop-request',
];

export interface LegacyStorageMigrationResult {
  ok: boolean;
  status: string;
  sourceDir: string;
  targetDir: string;
  files: number;
  directories: number;
  bytes: number;
  skippedExisting: number;
  failures: string[];
}

interface CopyStats {
  files: number;
  directories: number;
  bytes: number;
  skippedExisting: number;
  failures: string[];
}

interface MigrationMarker {
  version: number;
  sourceDir: string;
  targetDir: string;
  completedAt: string;
  files: number;
  directories: number;
  bytes: number;
  skippedExisting: number;
}

const activeMigrations = new Map<string, Promise<LegacyStorageMigrationResult>>();

function result(status: string, sourceDir: string, targetDir: string): LegacyStorageMigrationResult {
  return {
    ok: status === 'migrated' || status === 'already-done' || status === 'not-applicable'
      || status === 'legacy-empty',
    status: status,
    sourceDir: sourceDir,
    targetDir: targetDir,
    files: 0,
    directories: 0,
    bytes: 0,
    skippedExisting: 0,
    failures: [],
  };
}

export function initialLegacyStorageMigrationResult(): LegacyStorageMigrationResult {
  return result('not-started', '', '');
}

function legacyFilesDir(current: string): string {
  if (!current.endsWith(CURRENT_SUFFIX)) {
    return '';
  }
  return `${current.substring(0, current.length - CURRENT_SUFFIX.length)}${LEGACY_SUFFIX}`;
}

// Only ENOENT means absent. Keep permission and I/O failures retryable.
function legacyPathExists(path: string): boolean {
  try {
    fs.lstatSync(path);
    return true;
  } catch (e) {
    if ((e as BusinessError).code === 13900002) {
      return false;
    }
    throw e as Error;
  }
}

function isTransientHomeFile(name: string, sourceRoot: string): boolean {
  if (sourceRoot.endsWith('/dsh/home')) {
    return TRANSIENT_HOME_FILES.indexOf(name) >= 0;
  }
  return false;
}

function publish(staged: string, target: string): boolean {
  try {
    fs.moveFileSync(staged, target, 1);
    return true;
  } catch (e) {
    if ((e as BusinessError).code === 13900015) {
      return false;
    }
    throw e as Error;
  }
}

function removeDirRecursive(dir: string): void {
  try {
    const names: string[] = fs.listFileSync(dir);
    for (const name of names) {
      const p: string = `${dir}/${name}`;
      try {
        if (fs.lstatSync(p).isDirectory()) {
          removeDirRecursive(p);
        } else {
          fs.unlinkSync(p);
        }
      } catch (e) { /* best-effort */ }
    }
  } catch (e) { /* best-effort */ }
  try { fs.rmdirSync(dir); } catch (e) { /* best-effort */ }
}

function sweepStaleStageDirs(targetFilesDir: string): void {
  try {
    const names: string[] = fs.listFileSync(targetFilesDir);
    for (const name of names) {
      if (name.startsWith('.entry-migration-')) {
        removeDirRecursive(`${targetFilesDir}/${name}`);
      }
    }
  } catch (e) { /* 目录尚不存在：忽略 */ }
}

async function copyTree(source: string, target: string, sourceRoot: string, stage: string,
  stats: CopyStats): Promise<void> {
  try {
    if (!fs.accessSync(target)) {
      try {
        fs.mkdirSync(target, true);
      } catch (e) {
        if ((e as BusinessError).code !== 13900015) {
          throw e as Error;
        }
      }
      stats.directories += 1;
    }
    if (!fs.lstatSync(target).isDirectory() || !fs.lstatSync(source).isDirectory()) {
      throw new Error('Expected directory');
    }
  } catch (e) {
    stats.failures.push(`建目录失败 ${target}：${String(e)}`);
    return;
  }

  let names: string[] = [];
  try {
    names = fs.listFileSync(source);
  } catch (e) {
    stats.failures.push(`列目录失败 ${source}：${String(e)}`);
    return;
  }

  for (const name of names) {
    if (source === sourceRoot && isTransientHomeFile(name, sourceRoot)) {
      continue;
    }
    const from: string = `${source}/${name}`;
    const to: string = `${target}/${name}`;
    try {
      const stat = fs.lstatSync(from);
      if (stat.isDirectory()) {
        await copyTree(from, to, sourceRoot, stage, stats);
      } else if (stat.isFile()) {
        if (fs.accessSync(to)) {
          stats.skippedExisting += 1;
          continue;
        }
        const staged: string = `${stage}/file`;
        await fs.copyFile(from, staged);
        if (!publish(staged, to)) {
          stats.skippedExisting += 1;
          continue;
        }
        stats.files += 1;
        stats.bytes += stat.size;
      }
    } catch (e) {
      stats.failures.push(`复制失败 ${from} -> ${to}：${String(e)}`);
    }
  }
}

/** @throws Propagates marker I/O errors to the retryable migration result. */
function writeMarker(targetDir: string, sourceDir: string, stage: string, stats: CopyStats): void {
  const marker: MigrationMarker = {
    version: 2,
    sourceDir: sourceDir,
    targetDir: targetDir,
    completedAt: new Date().toISOString(),
    files: stats.files,
    directories: stats.directories,
    bytes: stats.bytes,
    skippedExisting: stats.skippedExisting,
  };
  const tmpPath: string = `${stage}/marker`;
  const markerPath: string = `${targetDir}/${MARKER_NAME}`;
  const file: fs.File = fs.openSync(tmpPath,
    fs.OpenMode.READ_WRITE | fs.OpenMode.CREATE | fs.OpenMode.TRUNC);
  try {
    const text = JSON.stringify(marker, null, 2);
    fs.writeSync(file.fd, text);
    fs.fsyncSync(file.fd);
    if (fs.readTextSync(tmpPath) !== text) {
      throw new Error('Incomplete migration marker');
    }
  } finally {
    fs.closeSync(file);
  }
  publish(tmpPath, markerPath);
}

/**
 * 仅对 `.../haps/tablet/files` 生效。迁移函数自身绝不 reject，调用方可把它当作
 * Host 启动前的一道可等待栅栏。
 */
export async function migrateLegacyEntryStorage(
  targetFilesDir: string): Promise<LegacyStorageMigrationResult> {
  const sourceFilesDir: string = legacyFilesDir(targetFilesDir);
  if (sourceFilesDir.length === 0) {
    return result('not-applicable', '', targetFilesDir);
  }

  try {
    const info = bundleManager.getBundleInfoForSelfSync(bundleManager.BundleFlag.GET_BUNDLE_INFO_DEFAULT);
    if (info.installTime > 0 && info.installTime === info.updateTime) {
      return result('not-applicable', '', targetFilesDir);
    }
  } catch {
    // Unknown install history: inspect legacy data to protect upgrades.
  }
  const markerPath: string = `${targetFilesDir}/${MARKER_NAME}`;
  try {
    if (fs.accessSync(markerPath)) {
      return result('already-done', sourceFilesDir, targetFilesDir);
    }
  } catch {
    // 读 marker 失败时仍尝试合并；复制本身是幂等且不覆盖的。
  }

  const stats: CopyStats = {
    files: 0,
    directories: 0,
    bytes: 0,
    skippedExisting: 0,
    failures: [],
  };

  // The host uses filesDir as HOME, separately from DSH_HOME=dsh/home.
  const entries: string[] = ['../preferences', 'dsh/home', 'dsh/scans', '.dsh', '.agents', '.codex', 'workspace'];
  const baseFilesDir = `${targetFilesDir.substring(0, targetFilesDir.length - CURRENT_SUFFIX.length)}/files`;
  let present: number = 0;
  let stage: string = '';
  sweepStaleStageDirs(targetFilesDir);
  try {
    // Module-independent preferences may already exist on a fresh install.
    // They are not evidence that the former entry module ever held user data.
    if (!legacyPathExists(sourceFilesDir.substring(0, sourceFilesDir.lastIndexOf('/')))) {
      return result('legacy-empty', sourceFilesDir, targetFilesDir);
    }
    for (const root of [sourceFilesDir, baseFilesDir]) {
      if (root === baseFilesDir && present === 0) {
        break;
      }
      for (const relative of entries) {
        const from: string = relative === '../preferences'
          ? `${root.substring(0, root.lastIndexOf('/'))}/preferences` : `${root}/${relative}`;
        if (!legacyPathExists(from)) {
          continue;
        }
        present += 1;
        if (stage.length === 0) {
          stage = fs.mkdtempSync(`${targetFilesDir}/.entry-migration-`);
        }
        const to: string = relative === '../preferences'
          ? `${targetFilesDir.substring(0, targetFilesDir.lastIndexOf('/'))}/preferences`
          : `${targetFilesDir}/${relative}`;
        await copyTree(from, to, from, stage, stats);
      }
      // Do not let a lower-priority copy take the place of a failed entry file.
      if (stats.failures.length > 0) {
        break;
      }
    }
    if (present === 0) {
      return result('legacy-empty', sourceFilesDir, targetFilesDir);
    }
    if (stats.failures.length === 0) {
      writeMarker(targetFilesDir, sourceFilesDir, stage, stats);
    }
  } catch (e) {
    stats.failures.push(String(e));
  } finally {
    if (stage.length > 0) {
      try { fs.rmdirSync(stage); } catch { /* Private staging never counts as user data. */ }
    }
  }
  const migrated = result(stats.failures.length === 0 ? 'migrated' : 'partial', sourceFilesDir, targetFilesDir);
  migrated.files = stats.files;
  migrated.directories = stats.directories;
  migrated.bytes = stats.bytes;
  migrated.skippedExisting = stats.skippedExisting;
  migrated.failures = stats.failures;
  return migrated;
}

/**
 * 同进程只跑一份。specified 多窗会在同一进程创建多个 Ability，若各自复制同一棵树，
 * 会对同名文件产生无意义竞争。
 */
export function ensureLegacyEntryStorageMigration(
  targetFilesDir: string): Promise<LegacyStorageMigrationResult> {
  const running = activeMigrations.get(targetFilesDir);
  if (running !== undefined) {
    return running;
  }
  const migration = migrateLegacyEntryStorage(targetFilesDir).finally(() => {
    activeMigrations.delete(targetFilesDir);
  });
  activeMigrations.set(targetFilesDir, migration);
  return migration;
}
