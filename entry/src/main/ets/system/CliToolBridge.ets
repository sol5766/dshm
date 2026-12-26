/**
 * CLI 工具桥（ArkTS 侧）——把 Host / 终端里的 aa、bm 请求转成系统 cliManager / appManager 调用。
 *
 * ── 为什么必须走这座桥 ──────────────────────────────────────────────────────
 * DSHM 的 Host（内嵌 Node）与 bash 工具直接 spawn 出来的 aa/bm 子进程拿不到 DSHM 的 HAP
 * access token：实测子进程 GetSelfTokenID() 为另一类 token，OH_AT_CheckSelfPermission
 * 对 ALLOW_USE_BM / LOCAL_DEBUG_OTHER_APPS 全部为 false。即使 Profile 已批 ACL，bm 也会在
 * BMS GetBundleInstaller 处被拒，aa 的 force-stop/debug 路径也会被 AAFwk 拒绝。
 *
 * 系统 `@ohos.app.cli.cliManager.execCmd` 由 CliToolManagerService 执行：它在子进程里给
 * token 打上 CLI binary invoker 标记并设置父 HAP token，再经 claw_sandbox 跑命令，因此
 * `bm`（PATH 中的 bm）与公共 CLI 工具 `ohos-aa start` 可以看到 DSHM 的 ALLOW_USE_BM /
 * LOCAL_DEBUG_OTHER_APPS。claw_sandbox 的 ai_shell 域不能直接 exec /bin/aa，所以 aa 由
 * Host 包装器翻译为 `ohos-aa`（仅 start / force-stop 两个子命令）；其中 force-stop 走
 * cliManager 的 CLI shell token 会被 AAFwk 拒绝，改由本模块直接调用同进程 appManager。
 * 这些 API 只存在于 ArkTS 侧，Host 调不到 ⇒ 沿用项目既有的文件队列桥范式（CuaLauncher /
 * OpenLinkBridge）。
 *
 * ── 协议（与 Host 侧 hostcore/app/dshm-cli-bridge.cjs 逐字对齐）─────────────
 * 目录：`<filesDir>/cli-bridge/`
 *   · Host 侧客户端（bin/aa、bin/bm 包装器调起的 Node 脚本）写 `request.json`：
 *       { id, cmd, workDir?, timeoutSec?, createdAt, op?, bundleName? }
 *     op='force-stop' 时 cmd 为空，由本模块调 appManager.killProcessesByBundleName；
 *     否则调 cliManager.execCmd。
 *   · 本模块轮询、原子改名为 `request.claim` 认领并执行；
 *     写 `result.json`（先写临时文件再 rename）：
 *       { id, ok, exitCode, stdout, stderr, error, status, timedOut, durationMs }
 *   · 客户端只认 id 匹配的 result.json；多个 aa/bm 调用由客户端侧 lock 文件串行。
 *   · 心跳：`cli-bridge/heartbeat`，回答"桥是否真的在轮询"。
 *
 * 约束：仅 entry（2in1）模块引用本文件；权限声明 `ohos.permission.EXEC_PUBLIC_CLI_TOOL`
 * 为 normal/system_grant，无需 ACL。
 */

import { appManager, cliManager } from '@kit.AbilityKit';
import { fileIo as fs } from '@kit.CoreFileKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { BusinessError } from '@kit.BasicServicesKit';

const DOMAIN: number = 0xD5A4;
const TAG: string = 'platform/cli-tool-bridge';
const POLL_MS: number = 80;
const HEARTBEAT_TICKS: number = 25;
const REQUEST_FILENAME: string = 'request.json';
const CLAIM_FILENAME: string = 'request.claim';
const RESULT_FILENAME: string = 'result.json';
const HEARTBEAT_FILENAME: string = 'heartbeat';
const DEFAULT_TIMEOUT_SEC: number = 600;
const MAX_TIMEOUT_SEC: number = 1800;
const MAX_CMD_LENGTH: number = 8000;

let bridgeStarted: boolean = false;
let pollTicks: number = 0;
let lastEvent: string = 'idle';

interface CliBridgeRequest {
  id?: string;
  cmd?: string;
  workDir?: string;
  timeoutSec?: number;
  createdAt?: number;
  /** force-stop：aa 的强制停止由本进程 appManager 直接执行（CLI shell token 会被 AAFwk 拒绝）。 */
  op?: string;
  bundleName?: string;
}

interface CliBridgeResult {
  id: string;
  ok: boolean;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  error: string;
  status: string;
  timedOut: boolean;
  durationMs: number;
}

function pathExists(path: string): boolean {
  try {
    return fs.accessSync(path);
  } catch (_e) {
    return false;
  }
}

function writeAtomic(filePath: string, text: string): void {
  const tmp: string = `${filePath}.${Date.now()}.${Math.floor(Math.random() * 1000000)}.tmp`;
  const file = fs.openSync(tmp, fs.OpenMode.READ_WRITE | fs.OpenMode.CREATE | fs.OpenMode.TRUNC);
  try {
    fs.writeSync(file.fd, text);
  } finally {
    fs.closeSync(file);
  }
  fs.renameSync(tmp, filePath);
}

function writeHeartbeat(bridgeDir: string, line: string): void {
  try {
    writeAtomic(`${bridgeDir}/${HEARTBEAT_FILENAME}`, `${new Date().toISOString()} ${line}\n`);
  } catch (_e) {
    /* 心跳失败不影响执行 */
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise<void>((resolve: () => void): void => {
    setTimeout((): void => resolve(), ms);
  });
}

function clampTimeout(value: Object | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_TIMEOUT_SEC;
  }
  return Math.min(MAX_TIMEOUT_SEC, Math.max(1, Math.floor(value)));
}

function errorDetail(err: Object): string {
  const be = err as BusinessError;
  const code: number = typeof be.code === 'number' ? be.code : -1;
  const message: string = typeof be.message === 'string' && be.message.length > 0
    ? be.message : String(err);
  let hint: string = '';
  if (code === 201) {
    hint = '（权限未授予：请确认 entry 已声明 EXEC_PUBLIC_CLI_TOOL 且安装包包含该普通权限）';
  } else if (code === 801) {
    hint = '（设备未开启 CLI shell 能力：const.abilityms.support_exec_cmd 未设置）';
  } else if (code === 35600031) {
    hint = '（CLI 并发会话数已达上限）';
  } else if (code === 35600050) {
    hint = '（无法连接 CLI 工具系统服务）';
  }
  return `cliManager error code=${code}: ${message}${hint}`;
}

function toResult(id: string, ok: boolean, status: string, exitCode: number | null,
  stdout: string, stderr: string, error: string, timedOut: boolean, startedAt: number): CliBridgeResult {
  return {
    id, ok, exitCode, stdout, stderr, error, status, timedOut, durationMs: Date.now() - startedAt,
  };
}

async function executeForceStop(bundleName: string, id: string, startedAt: number): Promise<CliBridgeResult> {
  try {
    await appManager.killProcessesByBundleName(bundleName, false);
    return toResult(id, true, 'completed', 0, 'force stop process successfully.\n', '', '', false, startedAt);
  } catch (err) {
    const be = err as BusinessError;
    const code: number = typeof be.code === 'number' ? be.code : -1;
    const message: string = typeof be.message === 'string' && be.message.length > 0
      ? be.message : String(err);
    return toResult(id, false, 'failed', null, '', '',
      `force-stop ${bundleName} failed code=${code}: ${message}`, false, startedAt);
  }
}

async function executeRequest(req: CliBridgeRequest, id: string): Promise<CliBridgeResult> {
  const startedAt: number = Date.now();
  if (req.op === 'force-stop') {
    const bundleName: string = typeof req.bundleName === 'string' ? req.bundleName.trim() : '';
    if (bundleName.length === 0) {
      return toResult(id, false, 'error', null, '', '', 'CLI bridge: force-stop requires bundleName', false, startedAt);
    }
    return await executeForceStop(bundleName, id, startedAt);
  }
  const cmd: string = typeof req.cmd === 'string' ? req.cmd : '';
  if (cmd.length === 0) {
    return toResult(id, false, 'error', null, '', '', 'CLI bridge: request.cmd is empty', false, startedAt);
  }
  if (cmd.length > MAX_CMD_LENGTH) {
    return toResult(id, false, 'error', null, '', '',
      `CLI bridge: command too long (${cmd.length} > ${MAX_CMD_LENGTH})`, false, startedAt);
  }
  const timeoutSec: number = clampTimeout(req.timeoutSec);
  const options: cliManager.ExecCmdOptions = {
    background: false,
    yieldMs: 0,
    timeout: timeoutSec,
  };
  if (typeof req.workDir === 'string' && req.workDir.length > 0) {
    options.workDir = req.workDir;
  }
  try {
    let session: cliManager.CliSessionInfo = await cliManager.execCmd(cmd, options);
    const deadline: number = startedAt + (timeoutSec + 5) * 1000;
    while (String(session.status) === 'running' && Date.now() < deadline) {
      await sleep(100);
      session = await cliManager.querySession(session.sessionId);
    }
    const status: string = String(session.status);
    const result = session.result;
    const exitCode: number | null = result !== undefined && typeof result.exitCode === 'number'
      ? result.exitCode : null;
    const stdout: string = result !== undefined && typeof result.outputText === 'string'
      ? result.outputText : '';
    const stderr: string = result !== undefined && typeof result.errorText === 'string'
      ? result.errorText : '';
    const timedOut: boolean = result !== undefined
      ? result.timeOut === true : status === 'running' || Date.now() >= deadline;
    let error: string = '';
    if (timedOut) {
      error = `cli command timed out after ${timeoutSec}s`;
    } else if (status === 'failed' && stderr.length === 0 && exitCode === null) {
      error = 'cliManager session failed without process output';
    }
    const ok: boolean = !timedOut && status === 'completed' && (exitCode === null || exitCode === 0);
    if (timedOut && status === 'running' && typeof session.sessionId === 'string' && session.sessionId.length > 0) {
      try {
        await cliManager.clearSession(session.sessionId);
      } catch (_e) {
        /* 清理失败不覆盖超时原因 */
      }
    }
    return toResult(id, ok, status, exitCode, stdout, stderr, error, timedOut, startedAt);
  } catch (err) {
    return toResult(id, false, 'error', null, '', '', errorDetail(err as Object), false, startedAt);
  }
}

/** 认领并执行一条请求；没有请求时返回 false。所有异常都落到 result.json，避免客户端干等。 */
async function processOne(bridgeDir: string): Promise<boolean> {
  const requestPath: string = `${bridgeDir}/${REQUEST_FILENAME}`;
  const claimPath: string = `${bridgeDir}/${CLAIM_FILENAME}`;
  const resultPath: string = `${bridgeDir}/${RESULT_FILENAME}`;
  if (!pathExists(requestPath)) {
    return false;
  }
  try {
    fs.renameSync(requestPath, claimPath);
  } catch (_e) {
    return false;
  }
  let raw: string = '';
  let parsed: CliBridgeRequest = {};
  let id: string = '';
  try {
    raw = fs.readTextSync(claimPath);
    parsed = JSON.parse(raw) as CliBridgeRequest;
    id = typeof parsed.id === 'string' && parsed.id.length > 0 ? parsed.id : '';
  } catch (e) {
    id = `invalid-${Date.now()}`;
    try {
      writeAtomic(resultPath, JSON.stringify(toResult(
        id, false, 'error', null, '', '', `CLI bridge: invalid request JSON: ${String(e)}`, false, Date.now()
      )));
    } catch (_w) {
      /* 写回执失败时清理 claim，客户端超时兜底 */
    }
    try { fs.unlinkSync(claimPath); } catch (_u) { /* ignore */ }
    return true;
  }
  if (id.length === 0) {
    id = `missing-id-${Date.now()}`;
  }
  lastEvent = `run id=${id}`;
  writeHeartbeat(bridgeDir, `got request id=${id}`);
  let result: CliBridgeResult;
  if (typeof parsed.id !== 'string' || parsed.id.length === 0) {
    result = toResult(id, false, 'error', null, '', '', 'CLI bridge: request.id is missing', false, Date.now());
  } else {
    result = await executeRequest(parsed, id);
  }
  try {
    writeAtomic(resultPath, JSON.stringify(result));
  } catch (e) {
    hilog.warn(DOMAIN, TAG, 'write cli result failed id=%{public}s: %{public}s', id, String(e));
  }
  try { fs.unlinkSync(claimPath); } catch (_e) { /* ignore */ }
  lastEvent = `done id=${id} status=${result.status} exit=${String(result.exitCode)} ok=${result.ok}`;
  writeHeartbeat(bridgeDir, lastEvent);
  hilog.info(DOMAIN, TAG, 'cli result id=%{public}s status=%{public}s exit=%{public}s ok=%{public}s',
    id, result.status, String(result.exitCode), String(result.ok));
  return true;
}

/**
 * 启动 CLI 工具桥（幂等：同一进程只挂一个轮询器）。
 * @param filesDir UIAbilityContext.filesDir（真机 = <filesDir>，Host 的 bin 在其下的 bin/）
 * @returns 停止函数（EntryAbility.onDestroy 调用）
 */
export function startCliToolBridge(filesDir: string): () => void {
  if (bridgeStarted) {
    return (): void => void 0;
  }
  bridgeStarted = true;
  const bridgeDir: string = `${filesDir}/cli-bridge`;
  try {
    if (!pathExists(bridgeDir)) {
      fs.mkdirSync(bridgeDir, true);
    }
  } catch (_e) {
    /* 每轮轮询仍会重试 */
  }
  /* 新进程启动时旧请求必已无人等待（Host 也已重启），清掉遗留协议文件避免误执行。 */
  for (const name of [REQUEST_FILENAME, CLAIM_FILENAME, RESULT_FILENAME]) {
    try {
      const path: string = `${bridgeDir}/${name}`;
      if (pathExists(path)) {
        fs.unlinkSync(path);
      }
    } catch (_e) {
      /* ignore */
    }
  }
  hilog.info(DOMAIN, TAG, 'CLI 工具桥已就绪，队列=%{public}s', bridgeDir);
  writeHeartbeat(bridgeDir, `started dir=${bridgeDir}`);

  let busy: boolean = false;
  const timer: number = setInterval((): void => {
    pollTicks += 1;
    if (pollTicks % HEARTBEAT_TICKS === 0) {
      writeHeartbeat(bridgeDir, `alive ticks=${pollTicks} busy=${busy} last=${lastEvent}`);
    }
    if (busy) {
      return;
    }
    busy = true;
    processOne(bridgeDir).then((handled: boolean): void => {
      busy = false;
      if (!handled) {
        return;
      }
    }, (err: Object): void => {
      busy = false;
      hilog.error(DOMAIN, TAG, 'CLI 桥轮询异常：%{public}s', String(err));
      writeHeartbeat(bridgeDir, `poll error: ${String(err).slice(0, 160)}`);
    });
  }, POLL_MS);
  if (timer < 0) {
    hilog.error(DOMAIN, TAG, 'CLI 桥轮询器未能启动');
  }
  return (): void => {
    clearInterval(timer);
    bridgeStarted = false;
  };
}
