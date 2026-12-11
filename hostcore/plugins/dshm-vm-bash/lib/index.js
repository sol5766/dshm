/*
 * DSHM 端侧「guest 虚拟机 bash 通道」。
 *
 * ── 要解决什么 ────────────────────────────────────────────────────────────
 * 手持档（手机/平板）的应用沙箱里**没有任何可 execve 的 shell**：真机读数
 * `system-sh=缺` / `ash=denied` / `bash=denied` / `realShell=no`（docs/104）。
 * 于是链 1（模型的 `bash` 工具 = `tool-bash` → `ctx.shell`(`dsh-bash-local`) →
 * `ctx.subprocess` → 本机 `execve`）在本档**结构性不可用**：命令一条都跑不了。
 * 上游把这条链的最后一跳收在 `ctx.subprocess` 上，而这一跳是**可以换实现**的。
 *
 * ── 换什么 ────────────────────────────────────────────────────────────────
 * 换成随包 QEMU guest（HiSH 同源的 Linux VM，`docs/119` 已把可行性验到端到端：
 * QGA 可用 11.8 s、命令 81~219 ms）。本插件只做三件事：
 *   ① 判据：本档是不是"真的没有可用的 spawn"（与 dshm-market-bridge /
 *      dshm-profile-pnpm **同源判据**：同步探随包假壳能不能跑）；
 *   ② 接管 `ctx.subprocess.spawn`：把 `["bash","-c",cmd]` 改派到 guest；
 *   ③ 生命周期：**延迟静默预热 + 按需兜底**（2026-10-16 用户拍板）：进 APP 后延迟 60 s
 *      （`DSHM_VM_PREWARM_SEC` 可配、`DSHM_VM_PREWARM=off` 可关）悄悄拉起来，预热前要过
 *      "阈值 +512 MiB"的更严内存闸门、cwd 取上一次真实请求的记录；没有记录就退回纯按需。
 *
 * ── 刻意不做的（写在这里，免得被当成"漏了"）────────────────────────────
 *   · **`spawnTerminal` 的拒绝面与 spawn 逐条一致**：只有能过 `translateProgram`
 *     的 argv[0]（bash/sh/ash/dash/zsh）才改派到 guest；端侧 profile 给 `terminal-bash`
 *     配的 `/usr/bin/zsh`（本档不存在）**不接管**，与今天一致 —— 不假装能跑。
 *   · **宿主随包假壳（`bin/pnpm` / `python3` / `git`…）不进白名单**：它们的逻辑是
 *     "在宿主上做事"（探 execve 白名单、转发 127.0.0.1 的 Python 桥），搬进 guest
 *     只会得到看不懂的失败（guest 的 `127.0.0.1` 是它自己的回环）。
 *   · **`stdio.control === 'pipe'` 不接管**：control pipe 是 subprocess-local 的
 *     私有协议，用伪 handle 假装实现会静默改变调用方语义 ⇒ 如实退回"本档跑不了"。
 *   · **不新增权限、不碰用户数据**：只用包内资产 + 沙箱内的 `vm/` 运行目录。
 *
 * ── 纪律 ──────────────────────────────────────────────────────────────────
 *   · **三端 VM 路线**：release 应用域下随包假壳无法 `execve`（PC 也一样 ——
 *     2026-10-14 早期真机 `dshm-market-bridge` 的同一探针报「随包假壳无法 spawn」），
 *     所以 PC / 手机 / 平板的 bash 与终端都由本插件改派到 guest VM。
 *   · **不做"起 VM 之前的可执行页预检"**：那一层曾试图用 memfd 上的
 *     `mmap(PROT_EXEC)` 提前判定平台给不给可执行页，但探针自己漏了 `MFD_EXEC`
 *     ⇒ 在**能跑**的设备上恒判失败、把整条 VM 主路掐死（2026-10-14 12:43 的
 *     `+dshm.41`，真机报文「端侧 VM 不可用：worker 线程退出（code=0）」）。
 *     QEMU 自己走的是带 `MFD_EXEC` 的 `qemu_memfd_alloc`，能不能起来由它定；
 *     本插件只如实转述它的成败，不代它下结论。见 docs/155。
 *   · **失败一律 fail-open 到原实现**：不管哪一步失败，都退回原来的 `spawn`
 *     （也就是"本档跑不了"这一既有事实），绝不返回一个假的成功 handle。
 *   · **UML 起来之前不许伪装**：UML 会话启动失败的情形（资产缺失/dlopen 失败/内核不就绪）
 *     会把原因写进 `done` 的失败里，报文是中文、可行动。
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { translateProgram } from './handle.js';
import { umlAssetsPresent } from './paths.js';
import { terminalDiagnostics } from './terminal.js';
import { runUmlPoc, umlPocPlan } from './uml-poc.js';
import umlExecModule from './uml-exec.cjs';
const { startUmlExecution, stopUmlExecution, waitUmlSession } = umlExecModule;
import umlHandleModule from './uml-handle.cjs';
const { createUmlHandle } = umlHandleModule;
import umlTerminalModule from './uml-terminal.cjs';
const { createUmlTerminal } = umlTerminalModule;
/* 【UML-only】不再从 ./vm.js 引入任何 QEMU 启动能力；仅保留只读 diagnostics 供自检。 */

/**
 * UML 延迟静默预热的默认延迟（秒）。
 * 首屏通常 2~5 s 落地，留 20 s 足够避开抢占；预热本身 8~13 s，
 * 用户在"重启后十几秒才第一次跑命令"这个最常见节奏里就正好赶上。
 */
const DEFAULT_UML_PREWARM_SEC = 20;
import { diagnostics, readPrewarmCwd } from './vm.js';

export const name = '@deepseek-ai/dshm-vm-bash';

/** 本插件要在 `subprocess` 服务就位之后才 apply。 */
export const inject = ['subprocess'];

const TAG = '[dshm-vm-bash]';

/** 只在测试/调试里用的接管标记（防止插件重载时二次包装同一个 runtime）。 */
const WRAPPED = Symbol.for('dshm.vmBash.wrapped');

function log(message) {
  const line = `${TAG} ${message}`;
  try {
    console.log(line);
  } catch {
    /* 日志通道异常不许影响功能 */
  }
  /*
   * 【2026-12-01 N2】同时写宿主诊断日志。
   * 本插件的 console 输出只进 `node-output.log`，而那份文件会轮转 ——
   * 真机复测时"终端到底有没有被接管"在 `dshm-host.log` 里查不到，只能靠人点一次终端
   * 再猜。改成双投：宿主注入的 diag 出口存在时一并落 `dshm-host.log`。
   * 这段是纯旁路：任何异常都吞掉，绝不影响 bash/终端本身。
   */
  try {
    const sink = globalThis.__DSHM_HOST_DIAG__;
    if (typeof sink === 'function') sink(line);
  } catch { /* ignore */ }
}

/**
 * 随包假壳能不能**真的**被 spawn 起来 —— 本插件唯一的"这档需不需要接管"判据。
 *
 * 与 `hostcore/plugins/dshm-market-bridge/lib/index.js:105` 的实现逐字同源：
 * 用 `spawnSync` 而不是异步探针（apply 期需要同步结论）；被拒时 `status === null`
 * 且 `error` 置位，几毫秒返回；能跑时是假壳自己打印版本号后退出 0。
 * 假壳缺失（未布置 / 非端侧部署）同样返回 false —— 那种场合"没有可用 spawn 链路"
 * 是更该有的默认（随后由 `DSHM_PLATFORM` 与资产预检把关）。
 */
function spawnProbeOk() {
  const sandbox = String(process.env.DSHM_SANDBOX_HOME || '').trim();
  if (sandbox.length === 0) {
    return false;
  }
  const shim = join(sandbox, 'bin', 'pnpm');
  if (!existsSync(shim)) {
    return false;
  }
  try {
    const result = spawnSync(shim, ['--version'], { stdio: 'ignore', timeout: 5000 });
    return result.status === 0;
  } catch {
    return false;
  }
}

/**
 * 调试用：确认当前宿主是否真的能 spawn 随包假壳。
 * release 应用域下 PC/手机/平板都会返回 false，因此 enabled() 不再以它分档；
 * 保留这个探针是为了诊断和与旧口径对照，不影响产品行为。
 */
export function hostSpawnProbe() {
  return spawnProbeOk();
}

/** 设备事实已选择宿主原生执行路线（2in1 / PC / Edge desktop）。 */
export function nativeExecutionOnly(env = process.env) {
  const policy = String(env.DSHM_NATIVE_TERMINAL_ONLY ?? '').trim();
  if (policy === '0' || policy === '1') return policy === '1';
  // Older hosts did not always send a terminal policy.
  if (String(env.DSHM_DEVICE_FORM || '').trim().toLowerCase() === 'desktop') return true;
  const model = String(env.DSHM_DEVICE_MODEL || '').trim().toUpperCase();
  return model.includes('QXS-');
}

/**
 * 本档要不要接管（纯函数，离线门禁直接对三种档位下断言）。
 *
 * @param env 环境变量表（默认 `process.env`）
 * @param deps `{probe, assets}` —— 测试注入点，默认真实现
 * @returns `{enabled, reason}`
 */
export function enabled(env = process.env, deps = {}) {
  const probe = deps.probe ?? spawnProbeOk;
  const assets = deps.assets ?? umlAssetsPresent;
  const mode = String(env.DSHM_VM_BASH || '').trim().toLowerCase();
  if (mode === 'off') return { enabled: false, reason: 'DSHM_VM_BASH=off（显式关闭）' };
  if (mode === 'force') return { enabled: true, reason: 'DSHM_VM_BASH=force（显式接管）' };
  if (nativeExecutionOnly(env)) {
    return { enabled: false, reason: '系统原生执行路线（DSHM_NATIVE_TERMINAL_ONLY=1）' };
  }
  // 端侧标识：main.js 只在沙箱路径确实落在 /data/storage 下时设置它。
  if (String(env.DSHM_PLATFORM || '') !== 'ohos') {
    return { enabled: false, reason: 'DSHM_PLATFORM≠ohos（非鸿蒙应用沙箱）' };
  }
  const present = assets();
  if (!present.ok) {
    // 第16轮：区分"不存在/零字节"（真正挡接管）与"尺寸漂移"（构建期门禁处理，
    // 运行期不挡）；否则日志会把文件明明在的情况也报成"未随包"，误导排查。
    const detail = (present.missing || []).map((full) => `缺 ${full}`);
    for (const m of present.mismatches || []) {
      detail.push(`尺寸漂移 ${m.path}（期望 ${m.expected} 实际 ${m.actual}）`);
    }
    return { enabled: false, reason: `UML 资产未就位（${detail.join('、')}）` };
  }
  return { enabled: true, reason: '鸿蒙端侧且 UML 资产齐备（bash/终端统一走 UML）' };
}

/**
 * 终端是否仍由 guest VM 接管。
 *
 * The PC entry keeps its native PTY. The phone and tablet entries use UML.
 */
export function terminalTakeoverEnabled(env = process.env) {
  return !nativeExecutionOnly(env);
}

/**
 * guest 侧**保证存在**的 shell 绝对路径（随包 rootfs + provisioning 的产物）。
 *
 * 【为什么敢写成静态表】这张表不是猜的：镜像自带 `/bin/sh`、`/bin/ash`（都是 busybox），
 * 而 `/bin/bash` 是 `provision()` 的**成功判据**（`vm.js:413` 起不到就报错）⇒ 三者都在
 * 就是"VM 起来了"的同义词。反过来，**不在表里的名字一律交回原实现**：
 * `resolveShell()` 对缺失候选靠 `error.name === 'SubprocessExecutableNotFoundError'`
 * 忽略（`dsh-api-terminal-controller:54`），原实现给的正是这个名字错的信号。
 * 真机读数（docs/123 §1）：`/bin/sh -> /bin/busybox`、`/bin/ash -> /bin/busybox`、
 * `/bin/bash` 866000 B 的 GNU bash 5.2.37；`/bin/dash` / `/bin/zsh` / `/usr/bin/zsh` 全不存在。
 */
const GUEST_SHELL_EXECUTABLES = new Map([
  ['sh', '/bin/sh'],
  ['ash', '/bin/ash'],
  ['bash', '/bin/bash'],
]);

/**
 * 一次 `spawnTerminal` 要不要改派到 guest（纯函数）。
 *
 * 与 `shouldTakeOver` 同一把尺子：**只看 argv[0] 是不是 guest 里的 shell**。
 * `spawnTerminal` 的 spec 里没有 `stdio`（那是 `spawn` 才有的形态），所以没有 control 面要拒。
 * @param spec 上游 terminal spec
 * @returns `{take, reason}`
 */
export function shouldTakeOverTerminal(spec) {
  if (spec === null || typeof spec !== 'object' || !Array.isArray(spec.argv) || spec.argv.length === 0) {
    return { take: false, reason: 'argv 非法' };
  }
  if (translateProgram(spec.argv[0]) === null) {
    return { take: false, reason: 'argv[0]=' + String(spec.argv[0]) + ' 不在 guest shell 白名单' };
  }
  return { take: true, reason: 'guest tty（-serial 通道）' };
}

/**
 * 一次 `resolveExecutable` 要不要由本插件回答（纯函数）。
 *
 * 【为什么必须接管】侧边栏终端的 shell 解析链是 `terminalEnvironment()`（取默认 shell）
 * → `resolveExecutable(path)`（验存在），两步都在**宿主**上跑：手持档沙箱里既没有
 * `/bin/sh` 也没有 `/bin/bash` ⇒ 终端连"有哪些 shell"都问不出来，会话根本到不了
 * `spawnTerminal`。这里只回答**guest 的 shell 名字**，其余一律交回原实现（保持
 * "宿主上没有就是没有"这一既有事实，不扩散影响面）。
 * @param command 上游请求的可执行名或路径
 * @returns guest 侧绝对路径，或 null（= 交回原实现）
 */
export function guestShellPath(command) {
  const requested = String(command ?? '');
  if (requested.length === 0) return null;
  const name = requested.slice(requested.lastIndexOf('/') + 1);
  const mapped = GUEST_SHELL_EXECUTABLES.get(name);
  if (mapped === undefined) return null;
  // 绝对路径请求必须与表里那条一致：`/usr/bin/bash` 这类走原实现（本档确实没有）。
  if (requested.includes('/') && requested !== mapped) return null;
  return mapped;
}

/**
 * 一次 spawn 要不要改派到 guest（纯函数）。
 * @param spec 上游 subprocess spec
 * @returns `{take, reason}`
 */
export function shouldTakeOver(spec) {
  if (spec === null || typeof spec !== 'object' || !Array.isArray(spec.argv) || spec.argv.length === 0) {
    return { take: false, reason: 'argv 非法' };
  }
  const stdio = spec.stdio && typeof spec.stdio === 'object' ? spec.stdio : {};
  if (stdio.control === 'pipe') {
    return { take: false, reason: 'stdio.control=pipe（control 通道是 subprocess-local 私有协议）' };
  }
  if (translateProgram(spec.argv[0]) === null) {
    return { take: false, reason: `argv[0]=${String(spec.argv[0])} 不在 guest shell 白名单` };
  }
  return { take: true, reason: 'guest shell' };
}

/**
 * 把 ctx.subprocess 的 spawn 换掉。
 *
 * 【为什么是"换方法"而不是"换服务"】`ctx.subprocess` 是 `LocalSubprocessRuntime`
 * 的实例（`@deepseek-ai/dsh-subprocess-local`），它之外的链路（terminal / LSP /
 * workspace-changes / deliverables）都持有**同一个实例引用**。只换 `spawn` 这一个
 * 方法，别的行为逐字保留（这些链路在本档该失败还是失败，语义不变）。
 */
export function apply(ctx) {
  /*
   * 【P0-1 / docs/388】宿主退出前必须能找到 QMP 优雅关机入口。宿主 main.js 是
   * CommonJS、插件是 ESM，两边没有 import 关系 ⇒ 用进程级 Set 作唯一接线点。
   * Set 保证插件重载重复注册也只调一次；卸载时移除，新实例会重新注册。
   * 注意：这里**不调用** shutdown()（那是进程真正退出时才做的事）。
   */
  const hooks = globalThis.__DSHM_HOST_SHUTDOWN_HOOKS__
    || (globalThis.__DSHM_HOST_SHUTDOWN_HOOKS__ = new Set());
  hooks.add(shutdown);
  ctx.effect(() => () => { hooks.delete(shutdown); });
  const decision = enabled();
  if (!decision.enabled) {
    log(`不接管：${decision.reason}`);
    return;
  }
  const runtime = ctx.subprocess;
  if (runtime === undefined || runtime === null || typeof runtime.spawn !== 'function') {
    log('不接管：ctx.subprocess 上没有 spawn（上游结构变化？）');
    return;
  }
  if (runtime[WRAPPED] === true) {
    log('已接管（跳过重复包装）');
    return;
  }
  runtime[WRAPPED] = true;
  if (!nativeExecutionOnly() && ['phone', 'tablet'].includes(process.env.DSHM_DEVICE_FORM)) {
    const acquire = async (root, signal) => {
      const plan = umlExecModule.umlStartupDecision();
      /*
       * 【2026-12-09 修复（复测 P0-1）】会话沿用了旧工作区目录时，cwd 落在当前授权根之外；
       * 直接拒绝会让 python 工具整体不可用。按 bash 同一口径收缩到授权根（只收不扩）。
       */
      if (plan.enabled && plan.source === 'workspace-grant' && !umlExecModule.withinRoot(root, plan.root)) {
        log(`python cwd=${root || '(空)'} 不在授权根 ${plan.root} 内（会话沿用了旧目录），改在授权根执行`);
        root = plan.root;
      }
      if (!plan.enabled || plan.source !== 'workspace-grant' || !umlExecModule.withinRoot(root, plan.root)) {
        throw new Error('Python requires a granted UML workspace');
      }
      umlExecModule.syncRootChange();
      let { session } = await startUmlExecution(log);
      const check = () => {
        signal.throwIfAborted();
        const grant = umlExecModule.resolveUmlRoot();
        if (grant.source !== 'workspace-grant' || grant.id !== plan.id || session.authorizedRoot !== grant.root ||
            session.umlRootSource !== grant.source || session.umlRootId !== grant.id || session.retiring) throw new Error('UML workspace changed');
        if (session.state === 'failed' || umlExecModule.getUmlSession() !== session) throw new Error('UML session closed');
        if (!umlExecModule.umlExecutionDecision({ cwd: root }, session).take) throw new Error('UML workspace unavailable');
        if (session.state !== 'ready') throw new Error('UML busy');
      };
      // Cold start schedules a toolchain inventory on the same console.
      for (let attempt = 0; ; attempt++) {
        while (session.state === 'busy' && !session.retiring) {
          signal.throwIfAborted();
          await new Promise(resolve => setTimeout(resolve, 50));
        }
        if (attempt || session.state !== 'failed') break;
        signal.throwIfAborted();
        const grant = umlExecModule.resolveUmlRoot();
        if (grant.source !== plan.source || grant.id !== plan.id) throw new Error('UML workspace changed');
        ({ session } = await startUmlExecution(log));
      }
      check();
      return { check, session };
    };
    acquire.workspace = () => {
      const grant = umlExecModule.resolveUmlRoot();
      return grant.source === 'workspace-grant' ? grant.root : undefined;
    };
    globalThis.__DSHM_PYTHON_UML__ = acquire;
    ctx.effect(() => () => {
      if (globalThis.__DSHM_PYTHON_UML__ === acquire) delete globalThis.__DSHM_PYTHON_UML__;
    });
  }
  const originalSpawn = runtime.spawn.bind(runtime);
  let taken = 0;
  let delegated = 0;
  runtime.spawn = (spec) => {
    const choice = shouldTakeOver(spec);
    if (!choice.take) {
      delegated += 1;
      return originalSpawn(spec);
    }
    taken += 1;
    /*
     * 【2026-12-01：UML-only】QEMU 后端已移除。所有接管的 spawn 只走 UML：
     *   · 已就绪的 UML 会话 → 直接改派；
     *   · 未就绪但 hostfs 工件 + 授权根齐备 → 冷启动 UML；
     *   · 其余 → 返回可行动错误（不再静默回落 QEMU，也不假装成功）。
     * 命令尚未执行时的失败必须如实抛出，让上层把错误显示给用户。
     */
    const execOff = ['off', '0', 'false', 'no'].includes(String(process.env.DSHM_UML_EXEC ?? '').toLowerCase());
    if (execOff) {
      throw new Error('bash 工具不可用：DSHM_UML_EXEC=off（UML 是唯一执行后端）');
    }
    /*
     * 【2026-12-01 手机真机修复】cwd 是授权根的祖先（如 .../Download 包含
     * .../Download/com.dshm.dshclient）时，收缩到授权根再执行。只收不扩：
     * 命令仍只在已授权目录内跑，不改变"不越权"的契约。
     */
    let execSpec = spec;
    const execStartup = umlExecModule.umlStartupDecision();
    if (execStartup.enabled && !execStartup.diagnostic && execStartup.root
        && !umlExecModule.withinRoot(spec.cwd, execStartup.root)) {
      /*
       * 2026-12-09：此前只处理「cwd 是授权根祖先」；会话沿用旧目录时双向都不包含，
       * 直接报「cwd 不在授权工作区」导致 bash 整体不可用 —— 一并收缩到授权根。
       */
      log(umlExecModule.withinRoot(execStartup.root, spec.cwd)
        ? `bash cwd=${spec.cwd || '(空)'} 是授权根 ${execStartup.root} 的祖先，收缩到授权根`
        : `bash cwd=${spec.cwd || '(空)'} 不在授权根 ${execStartup.root} 内（会话沿用了旧目录），改在授权根执行`);
      execSpec = { ...spec, cwd: execStartup.root };
    }
    const umlChoice = umlExecModule.umlExecutionDecision(execSpec);
    if (umlChoice.take) {
      const umlHandle = createUmlHandle(execSpec, async () => {
        try {
          const live = await waitUmlSession(8000);
          if (live === null) throw new Error('UML 会话 8 s 内未就绪');
          return live;
        } catch (error) {
          void stopUmlExecution();
          throw error;
        }
      });
      if (umlHandle !== null) {
        log('execute 改派到 UML 会话');
        return umlHandle;
      }
    }
    const startup = execStartup;
    const cwd = typeof execSpec.cwd === 'string' ? execSpec.cwd : '';
    if (startup.enabled && !startup.diagnostic && umlExecModule.withinRoot(cwd, startup.root)) {
      return createUmlHandle(execSpec, async () => {
        let started;
        try {
          started = await startUmlExecution(log);
          if (!umlExecModule.umlExecutionDecision(execSpec, started.session).take) {
            throw new Error('cwd 不在本次 UML 授权共享内');
          }
          return started.session;
        } catch (error) {
          /* 【第14轮 P0 修复】acquire 失败（授权判定不过 / 启动异常）必须复位会话，
             否则坏会话被后续每条命令复用，永久卡死（报告：失败后不自动重启）。 */
          log(`UML 会话获取失败，复位后可由下条命令重新冷启动：${(error && error.message) || error}`);
          void stopUmlExecution();
          throw error;
        }
      });
    }
    const why = !startup.enabled
      ? (startup.artifacts?.profile === 'boot-only'
        ? 'UML 工件不具备 hostfs 能力'
        : `UML 工件能力未核验（${startup.artifacts?.profile ?? '?'}）`)
      : !umlExecModule.withinRoot(cwd, startup.root)
        ? `cwd 不在授权工作区（${startup.root || '未知'}）内`
        : (umlChoice.reason || 'UML 会话未就绪');
    throw new Error(`bash 工具不可用：${why}。请在设置里选择并授权工作区后重试。`);
  };
  log(`已接管 ctx.subprocess.spawn（${decision.reason}）；后端=UML（QEMU 已移除）`);

  // ── 侧边栏终端：`spawnTerminal` + 两个 shell 解析入口 ────────────────────────
  //
  // 【为什么是三个方法而不是一个】终端链路在到达 `spawnTerminal` 之前要先**解析 shell**：
  // `dsh-api-terminal-controller` 的 `resolveShell()` = `subprocess.terminalEnvironment()`
  // 取默认 shell → `subprocess.resolveExecutable(path)` 验它真的在。这两步在宿主沙箱里
  // 必然失败（没有 /bin/sh）⇒ 只包 `spawnTerminal` 的话，终端连"有哪些 shell"都问不出来，
  // 会话永远到不了我们这一跳。三个方法同生同死，判据都是上面那个 `decision`。
  let takenTerminal = 0;
  let delegatedTerminal = 0;
  if (terminalTakeoverEnabled(process.env)) {
    /* 【UML-only】终端 acquire 指向 UML 会话；不再拉 QEMU。已就绪直接复用，否则冷启动。 */
    const acquireUml = async (cwd) => {
      const startup = umlExecModule.umlStartupDecision();
      if (!startup.enabled || startup.diagnostic || !umlExecModule.withinRoot(cwd, startup.root)) {
        throw new Error(`UML 终端不可用：授权根=${startup.root || '无'}，cwd=${cwd || '(空)'}`);
      }
      /* 冷启动（8~13 s）：startUmlExecution 内部有并发闸门，重复调用共享同一次启动。 */
      const started = await startUmlExecution(log);
      if (!umlExecModule.umlExecutionDecision({ cwd }, started.session).take) {
        throw new Error('终端 cwd 不在本次 UML 授权共享内');
      }
      return started.session;
    };
    if (typeof runtime.spawnTerminal === 'function') {
      const originalSpawnTerminal = runtime.spawnTerminal.bind(runtime);
      runtime.spawnTerminal = async (spec) => {
        const choice = shouldTakeOverTerminal(spec);
        if (!choice.take) {
          delegatedTerminal += 1;
          return originalSpawnTerminal(spec);
        }
        takenTerminal += 1;
        /*
         * 【2026-12-01 手机真机修复】终端默认 cwd 常是工作区的父目录（如
         * .../Download），而 UML 授权根是用户手选的子目录（.../Download/com.dshm.dshclient）。
         * withinRoot 判据要求 cwd ⊆ 授权根，父目录会被拒 ⇒ "UML 终端不可用"。
         * 这里把根外 cwd **收缩**到授权根（只收不扩，不越权），让终端在已授权目录内开。
         */
        let terminalSpec = spec;
        const startupGate = umlExecModule.umlStartupDecision();
        if (startupGate.enabled && !startupGate.diagnostic && startupGate.root
            && !umlExecModule.withinRoot(spec?.cwd, startupGate.root)) {
          /* 2026-12-09：同 bash —— 会话沿用旧目录时也收缩到授权根。 */
          log(umlExecModule.withinRoot(startupGate.root, spec?.cwd)
            ? `终端 cwd=${spec?.cwd || '(空)'} 是授权根 ${startupGate.root} 的祖先，收缩到授权根`
            : `终端 cwd=${spec?.cwd || '(空)'} 不在授权根 ${startupGate.root} 内（会话沿用了旧目录），改在授权根执行`);
          terminalSpec = { ...spec, cwd: startupGate.root };
        }
        /*
         * 【2026-12-01 真机修复：cwd 为空时兜底到授权根】
         * 上游有时不给 cwd（或给了空串）。此前这种请求会一路带着空 cwd 进
         * createUmlTerminal，命令就在 guest 的 `/` 下执行 —— 用户看到的是
         * "设好了工作区，终端却不在工作区"。空 cwd 一律补成授权根：
         * 那是用户显式选过、hostfs 也挂载过的目录，不会越权。
         */
        if (startupGate.enabled && !startupGate.diagnostic && startupGate.root
            && (typeof terminalSpec?.cwd !== 'string' || terminalSpec.cwd.length === 0)) {
          log(`终端 cwd 为空 ⇒ 兜底到授权根 ${startupGate.root}`);
          terminalSpec = { ...terminalSpec, cwd: startupGate.root };
        }
        /*
         * 每次接管都留一行（含累计次数）：MatePad Edge 现场的"启动期连续建终端"只能靠
         * 这行计数判出来；失败在 createUmlTerminal 里已如实抛出，这里只负责把错误原文
         * 带进宿主日志（此前错误只回到前端，宿主侧看不到重试风暴）。
         */
        log(`终端接管请求 #${takenTerminal}：argv=${Array.isArray(spec && spec.argv) ? spec.argv.join(' ') : '(?)'} cwd=${terminalSpec?.cwd || '(空)'}`);
        try {
          const handle = await createUmlTerminal(terminalSpec, acquireUml);
          log(`终端接管请求 #${takenTerminal} 成功（UML 命令式终端；无 PTY tty/作业控制）`);
          return handle;
        } catch (error) {
          const msg = error && error.message ? error.message : String(error);
          log(`终端接管请求 #${takenTerminal} 失败：${msg}`);
          throw error;
        }
      };
      log(`已接管 ctx.subprocess.spawnTerminal（${decision.reason}）`);
    } else {
      log('未接管 spawnTerminal：ctx.subprocess 上没有它（上游结构变化？）');
    }
    if (typeof runtime.terminalEnvironment === 'function') {
      // 默认 shell 指向 guest 的 /bin/sh：调用方随后一定会拿它去 resolveExecutable，
      // 而那个入口也由本插件回答（见下）⇒ 两步一致，不会自相矛盾。
      runtime.terminalEnvironment = async (signal) => {
        signal?.throwIfAborted();
        return { platform: 'posix', defaultShell: '/bin/sh' };
      };
    }
    if (typeof runtime.resolveExecutable === 'function') {
      const originalResolveExecutable = runtime.resolveExecutable.bind(runtime);
      runtime.resolveExecutable = async (command, env, signal) => {
        const mapped = guestShellPath(command);
        if (mapped === null) return originalResolveExecutable(command, env, signal);
        signal?.throwIfAborted();
        return mapped;
      };
    }
  } else {
    log('不接管终端：系统原生终端路线（DSHM_NATIVE_TERMINAL_ONLY=1）');
  }
  /* 【UML-only】QEMU 延迟预热已删除。UML 是按需冷启动（首条命令/终端），不做后台预热。 */
  /*
   * 【UML PoC（A 线 P1，2026-11-29）】旁路测量：进程内起一台 UML（uml-ohos）量
   * 「UmlAppShellRun 进入 → UML_SHELL_READY」的冷启动读数，与 QEMU TCG 基线
   * （8~13 s / RSS +1.22 GB）对照。三级门控默认全关：DSHM_UML_POC=on / 运行目录标记
   * 文件 UML_POC_ON / PoC 资产齐备，缺一即静默。QEMU 主路零改动。详见 uml-poc.js 头注。
   */
  const poc = umlPocPlan();
  const umlStartup = umlExecModule.umlStartupDecision();
  if (poc.enabled) {
    // 测量为显式旁路；生产模式缺少已验证共享能力时不安排 UML 启动。
    const measurement = String(process.env.DSHM_UML_POC ?? '').toLowerCase() === 'poc';
    if (measurement && !['off', '0', 'false', 'no'].includes(String(process.env.DSHM_UML_EXEC ?? '').trim().toLowerCase())) {
      log(`UML PoC（显式请求）：插件装载后 1.5 s 旁路启动`);
      const pocTimer = setTimeout(() => runUmlPoc(), 1500);
      ctx.effect(() => () => clearTimeout(pocTimer));
    } else if (!umlStartup.enabled) {
      log(`UML 执行核心跳过：${umlStartup.reason}`);
    } else if (!umlStartup.diagnostic && umlStartup.artifacts?.profile === 'hostfs') {
      /*
       * 【2026-12-01 恢复「延迟静默预热」（诊断报告 B-1）】
       *
       * QEMU 时代这里是 60s 预热；切成 UML-only 后改成了"完全按需"，代价是
       * 用户重启后**第一次**让 agent 跑命令（或第一次点开终端）要干等 UML 冷启动
       * 8~13 s，期间宿主还会出现 2~3.7 s 的事件循环停顿 —— 真机感受就是"卡住"。
       *
       * 现在把预热加回来，但用**更短的延迟**（首屏先落地，再在后台悄悄起）：
       *   · DSHM_UML_PREWARM=off / 0 / false / no ⇒ 关闭（回到纯按需）
       *   · DSHM_UML_PREWARM_SEC=<秒>            ⇒ 自定义延迟，默认 20
       * 预热失败**静默**（只留一行日志）：它只是提速，不该影响任何功能路径；
       * 真正要用的时候 acquireUml 还会再走一次 startUmlExecution（内部有并发闸门）。
       */
      log('UML hostfs 已注册；首个授权工作区命令按需启动');
      const prewarmOff = ['off', '0', 'false', 'no']
        .includes(String(process.env.DSHM_UML_PREWARM ?? '').trim().toLowerCase());
      const prewarmRaw = Number.parseInt(String(process.env.DSHM_UML_PREWARM_SEC ?? ''), 10);
      const prewarmSec = Number.isFinite(prewarmRaw) && prewarmRaw >= 0
        ? prewarmRaw : DEFAULT_UML_PREWARM_SEC;
      /*
       * 【2026-12-04「不启动 UML 就休眠」】静默预热会在用户还没用过终端时就把 guest
       * 拉起来（常驻 1.2 GB 级 RSS + 一个 UML 线程）。对"装了但不用命令"的用户，
       * 这就是纯占用。改成：**只有本机确实用过 UML**（上一次真实请求留下过 cwd 记录）
       * 才预热；首次安装/从未使用过的用户不预热，把资源留到第一条真实命令到来时再起。
       * `DSHM_UML_PREWARM=on` 可强制恢复旧行为（对照臂/重度用户）。
       */
      const prewarmForced = ['on', '1', 'true', 'yes']
        .includes(String(process.env.DSHM_UML_PREWARM ?? '').trim().toLowerCase());
      // 旧 cwd 仅供已启动的 guest 选工作区，不作为本次启动意图。
      if (!prewarmOff && prewarmSec > 0 && prewarmForced) {
        log(`UML 延迟静默预热：${prewarmSec}s 后在后台拉起（消除首条命令 8~13s 冷启动等待）`);
        const prewarmTimer = setTimeout(() => {
          startUmlExecution(log).then(
      () => log('UML 预热完成'),
      /*
       * 【2026-12-02 措辞纠正】原来写"不影响功能，用到时会再试" —— 真机上这句话是错的：
       * 自检脚本一旦有语法错，重试也一样失败，bash 会 100% 不可用（第 11 轮现场）。
       * 现在如实区分两种情形：预热失败可能是"前面还没有可用根目录"（正常，稍后会成功），
       * 也可能是自检本身坏了（那就是真问题）。不再给一句误导性的安慰话。
       */
      (error) => log(`UML 预热未成功（若是根目录未就绪属正常，稍后会重试；若持续失败请查上面的自检原因）：${error.message}`));
        }, prewarmSec * 1000);
        ctx.effect(() => () => clearTimeout(prewarmTimer));
      } else {
        log(`UML 预热已关闭（${prewarmOff ? 'DSHM_UML_PREWARM' : prewarmSec === 0 ? 'sec=0'
          : '本机还没用过 UML；不启动就不占用 guest 资源（DSHM_UML_PREWARM=on 可强制）'}）`);
      }
      ctx.effect(() => () => { void stopUmlExecution(); });
    } else {
      log(`UML 显式诊断：插件装载后 1.5 s 起 guest 根目录会话`);
      const umlTimer = setTimeout(() => {
        startUmlExecution(log).catch((error) => {
          log(`UML 执行核心启动失败：${error.message}（QEMU 主路未改，终端暂时不可用 UML）`);
        });
      }, 1500);
      ctx.effect(() => () => clearTimeout(umlTimer));
      ctx.effect(() => () => { void stopUmlExecution(); });
    }
  } else {
    log(`UML 执行核心：未启用（${poc.reason}）`);
  }
  ctx.effect(() => () => {
    log(`插件卸载：本进程累计接管 ${taken} 次、退回原实现 ${delegated} 次；终端接管 ${takenTerminal} 次、退回 ${delegatedTerminal} 次`);
    // 【插件重载不 stop() VM】一进程一 VM 且不可重启（见 vm.js 头注）：插件重载后
    // VM 还在跑，新实例可继续用同一条 QGA。**进程真正退出时**由宿主经
    // `globalThis.__DSHM_HOST_SHUTDOWN_HOOKS__` 调用下面导出的 shutdown()，
    // 走 QMP quit 优雅关机并等 worker 退出（P0-1 / docs/388）。
  });
}

/** 机器可读诊断（进宿主自检，不必靠用户复现）。 */
export function vmDiagnostics() {
  const decision = enabled();
  return { plugin: name, enabled: decision.enabled, reason: decision.reason, vm: diagnostics(), terminal: terminalDiagnostics() };
}

/** 宿主退出时的收尾（由宿主调用；幂等）。返回 Promise，宿主必须等它 settle。 */
export async function shutdown() {
  /* 【UML-only】宿主退出只停 UML 会话；QEMU worker 已移除。 */
  await stopUmlExecution();
}
