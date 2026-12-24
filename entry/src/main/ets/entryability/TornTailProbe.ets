/**
 * 【仅 DEBUG】撕裂尾故障注入探针。
 *
 * 目的：验证"会话文件被截断成半条记录"时，重启后能否恢复（旧消息可用、坏尾被丢弃、不崩）。
 * 这是 authority-writers 那套补丁要保证的性质，但正常使用中几乎不可能自然复现。
 *
 * 触发方式：在应用沙箱里放一个标记文件 `files/dsh-torn-tail-probe`，下次启动时：
 *   1. 在 `files/dsh/home/sessions` 下递归找最新的 `.jsonl`；
 *   2. 把它的尾部截掉 {@link TRUNCATE_BYTES} 字节（制造"撕裂尾"）；
 *   3. 删掉标记（一次性），并打 `DSHM-TORN` 日志。
 *
 * 安全边界：只在 `BuildProfile.DEBUG` 为真时被调用，release 不会执行；标记文件不存在时
 * 函数立刻返回，不碰任何数据；标记文件删不掉时下次启动会再截一次，因此验证完请删除标记。
 */
import { fileIo as fs } from '@kit.CoreFileKit';
import { hilog } from '@kit.PerformanceAnalysisKit';

const TAG: string = 'DSHM-TORN';
const MARKER: string = 'dsh-torn-tail-probe';
const TRUNCATE_BYTES: number = 80;

function walk(dir: string, depth: number, out: string[]): void {
  if (depth > 4) { return; }
  let names: string[] = [];
  try {
    names = fs.listFileSync(dir);
  } catch (error) {
    return;
  }
  for (const name of names) {
    const full: string = dir + '/' + name;
    let isDir: boolean = false;
    try {
      isDir = fs.statSync(full).isDirectory();
    } catch (error) {
      continue;
    }
    if (isDir) { walk(full, depth + 1, out); } else { out.push(full); }
  }
}

/** 在最新会话目录里挑"最大的非锁文件"作为截断目标。 */
function newestSession(filesDir: string): string {
  const root: string = filesDir + '/dsh/home/sessions';
  const files: string[] = [];
  walk(root, 0, files);
  /* 先按会话目录归组，取修改时间最新的那个目录。 */
  let newestDir: string = '';
  let newestAt: number = -1;
  for (const full of files) {
    const cut: number = full.lastIndexOf('/');
    if (cut < 0) { continue; }
    const dir: string = full.substring(0, cut);
    try {
      const at: number = fs.statSync(dir).mtime;
      if (at > newestAt) { newestAt = at; newestDir = dir; }
    } catch (error) {
      continue;
    }
  }
  if (newestDir.length === 0) {
    hilog.warn(0x0000, TAG, 'no session dir (files=%{public}d)', files.length);
    return '';
  }
  let best: string = '';
  let bestSize: number = -1;
  for (const full of files) {
    if (!full.startsWith(newestDir + '/')) { continue; }
    if (full.endsWith('session.lock')) { continue; }
    try {
      const size: number = fs.statSync(full).size;
      if (size > bestSize) { bestSize = size; best = full; }
    } catch (error) {
      continue;
    }
  }
  hilog.info(0x0000, TAG, 'scan files=%{public}d dir=%{public}s target=%{public}s size=%{public}d',
    files.length, newestDir, best, bestSize);
  return best;
}

/** 启动时调用一次；没有标记就什么都不做。 */
export function runTornTailProbeOnce(filesDir: string): void {
  const marker: string = filesDir + '/' + MARKER;
  let armed: boolean = false;
  try {
    armed = fs.accessSync(marker);
  } catch (error) {
    return;
  }
  hilog.info(0x0000, TAG, 'probe check dir=%{public}s armed=%{public}s', filesDir, String(armed));
  if (!armed) { return; }
  try {
    const target: string = newestSession(filesDir);
    if (target.length === 0) {
      hilog.warn(0x0000, TAG, 'no session jsonl found');
      fs.unlinkSync(marker);
      return;
    }
    const size: number = fs.statSync(target).size;
    if (size <= TRUNCATE_BYTES) {
      hilog.warn(0x0000, TAG, 'session too small %{public}d', size);
      fs.unlinkSync(marker);
      return;
    }
    fs.truncateSync(target, size - TRUNCATE_BYTES);
    fs.unlinkSync(marker);
    hilog.info(0x0000, TAG, 'truncated %{public}s %{public}d -> %{public}d',
      target, size, size - TRUNCATE_BYTES);
  } catch (error) {
    hilog.error(0x0000, TAG, 'probe failed %{public}s',
      error instanceof Error ? error.message : String(error));
  }
}
