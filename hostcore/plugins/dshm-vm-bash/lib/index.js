/*
 * Agent 命令和交互终端共享同一条执行路线。宿主探测 Bash/Zsh 和系统 sh，
 * 插件负责选择与派发。受限工作区只能交给有 hostfs 的 UML 会话。
 * 保留原 subprocess 的控制管道、自定义程序和取消语义。用户命令只提交一次。
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { translateProgram } from './handle.js';
import { umlAssetsPresent } from './paths.js';
import { runUmlPoc, umlPocPlan } from './uml-poc.js';
import umlExecModule from './uml-exec.cjs';
const { startUmlExecution, stopUmlExecution, waitUmlSession } = umlExecModule;
import umlHandleModule from './uml-handle.cjs';
const { createUmlHandle } = umlHandleModule;
import umlTerminalModule from './uml-terminal.cjs';
const { createUmlTerminal } = umlTerminalModule;

/**
 * UML 延迟静默预热的默认延迟（秒）。
 * 首屏通常 2~5 s 落地，留 20 s 足够避开抢占；预热本身 8~13 s，
 * 用户在"重启后十几秒才第一次跑命令"这个最常见节奏里就正好赶上。
 */
const DEFAULT_UML_PREWARM_SEC = 20;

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

// 旧版 pnpm 垫片探针仅供独立诊断，不参与终端选择。
export function hostSpawnProbe() {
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

// 尊重显式策略。旧版桌面宿主没有传递入口模块或终端策略。
export function nativeExecutionOnly(env = process.env) {
  const policy = String(env.DSHM_NATIVE_TERMINAL_ONLY ?? '').trim();
  if (policy === '0' || policy === '1') return policy === '1';
  return !env.DSHM_ENTRY_MODULE && env.DSHM_DEVICE_FORM === 'desktop';
}

/** 判断 UML 是否允许接管。实际选择还取决于宿主探针与 hostfs 能力。 */
export function enabled(env = process.env, deps = {}) {
  const assets = deps.assets ?? umlAssetsPresent;
  const mode = String(env.DSHM_VM_BASH || '').trim().toLowerCase();
  if (mode === 'off') return { enabled: false, reason: 'DSHM_VM_BASH=off（显式关闭）' };
  if (mode === 'force') return { enabled: true, forced: true, reason: 'DSHM_VM_BASH=force（显式接管）' };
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
    return { enabled: false, missingAssets: true, reason: `UML 资产未就位（${detail.join('、')}）` };
  }
  return { enabled: true, reason: '鸿蒙端侧且 UML 资产齐备' };
}

// 显式仅原生的旧宿主即使强制启用 UML 命令，也保留原生终端。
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

// 只在装载时选择。尚未授权工作区不代表 UML 缺失，交给启动时的授权检查。
function selectRoute(host) {
  const decision = enabled();
  if (!host || decision.forced || (!decision.enabled && !decision.missingAssets)) return decision;
  const shell = host.nativeShell();
  if (shell) return { ...decision, shell, reason: '原生 Shell 探测通过' };
  const startup = decision.enabled ? umlExecModule.umlStartupDecision() : null;
  if (startup?.diagnostic || startup?.artifacts?.profile === 'hostfs') return { ...decision, startup };
  return { enabled: false, shell: host.fallbackShell(), reason: startup?.reason ?? decision.reason };
}

// workspace-write 的原始命令也是 bash -c。在权限信息仍可见时指定 guest 绝对路径，
// 避免和完全访问的裸 bash 混淆，也不使用会被并发请求覆盖的全局权限标志。
function workspaceArgv(argv, shell) {
  const path = argv[0] === shell?.path ? '/bin/bash' : guestShellPath(argv[0]);
  if (!path) throw new Error('此程序无法通过 UML 提供工作区隔离');
  return [path, ...argv.slice(1)];
}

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
  const runtime = ctx.subprocess;
  if (runtime === undefined || runtime === null || typeof runtime.spawn !== 'function') {
    log('不接管：ctx.subprocess 上没有 spawn（上游结构变化？）');
    return;
  }
  if (runtime[WRAPPED] === true) {
    log('已接管（跳过重复包装）');
    return;
  }
  const host = globalThis.__DSHM_HOST_SHELL__;
  const decision = selectRoute(host);
  const { shell, enabled: uml } = decision;
  if (!uml && !shell) {
    log(`不接管：${decision.reason}`);
    return;
  }
  runtime[WRAPPED] = true;
  const restore = [];
  function replace(key, method) {
    const original = runtime[key];
    runtime[key] = method;
    restore.push(() => {
      if (runtime[key] === method) runtime[key] = original;
    });
  }
  if (host) {
    host.route = decision;
    if (uml) host.workspaceArgv = argv => workspaceArgv(argv, shell);
  }
  ctx.effect(() => () => {
    for (const undo of restore) undo();
    delete runtime[WRAPPED];
    if (host?.route === decision) {
      host.route = null;
      delete host.workspaceArgv;
    }
  });
  if (uml && !nativeExecutionOnly() && ['phone', 'tablet'].includes(process.env.DSHM_ENTRY_MODULE || process.env.DSHM_DEVICE_FORM)) {
    const acquire = async (root, signal) => {
      const plan = umlExecModule.umlStartupDecision(process.env, root);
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
      let { session } = await startUmlExecution(log, root);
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
        ({ session } = await startUmlExecution(log, root));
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
  // 有原生默认值时，仅 /bin 下的 guest 入口需要改派，其他程序沿用原实现。
  const guestProgram = program => uml && (!shell || guestShellPath(program) === program);
  const originalSpawn = runtime.spawn.bind(runtime);
  let taken = 0;
  let delegated = 0;
  replace('spawn', (spec) => {
    const argv = spec?.argv;
    if (shell && spec?.stdio?.control !== 'pipe' && Array.isArray(argv) &&
        argv.length === 3 && argv[0] === 'bash' && argv[1] === '-c') {
      return originalSpawn({ ...spec, argv: [...shell.argv, '-c', argv[2]] });
    }
    if (!guestProgram(argv?.[0]) || !shouldTakeOver(spec).take) {
      delegated += 1;
      return originalSpawn(spec);
    }
    taken += 1;
    const execOff = ['off', '0', 'false', 'no'].includes(String(process.env.DSHM_UML_EXEC ?? '').toLowerCase());
    if (execOff) {
      throw new Error('bash 工具不可用：DSHM_UML_EXEC=off');
    }
    /*
     * 【2026-12-01 手机真机修复】cwd 是授权根的祖先（如 .../Download 包含
     * .../Download/com.dshm.dshclient）时，收缩到授权根再执行。只收不扩：
     * 命令仍只在已授权目录内跑，不改变"不越权"的契约。
     */
    let execSpec = spec;
    const execStartup = umlExecModule.umlStartupDecision(process.env, spec.cwd);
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
        const live = await waitUmlSession(8000);
        if (live === null) throw new Error('UML 会话 8 s 内未就绪');
        return live;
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
          started = await startUmlExecution(log, cwd);
          if (!umlExecModule.umlExecutionDecision(execSpec, started.session).take) {
            throw new Error('cwd 不在本次 UML 授权共享内');
          }
          return started.session;
        } catch (error) {
          /*
           * 2026-12-25（飞书 #143）：acquire 失败不再默认 stopUmlExecution()。
           * 多会话并发时另一个工作区可能正在启动/执行共享 UML；一条命令的授权/根不匹配
           * 失败不能把整台共享 VM 停掉（否则影响所有会话）。真正启动失败由 uml-exec 自己清理。
           */
          log(`UML 会话获取失败（保留共享场景，不停止现有会话）：${(error && error.message) || error}`);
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
  });
  log(`终端与命令默认使用 ${shell?.path ?? 'UML'}（${decision.reason}）`);

  let takenTerminal = 0;
  let delegatedTerminal = 0;
  if (terminalTakeoverEnabled(process.env)) {
    /* 【UML-only】终端 acquire 指向 UML 会话；不再拉 QEMU。已就绪直接复用，否则冷启动。 */
    const acquireUml = async (cwd) => {
      const startup = umlExecModule.umlStartupDecision(process.env, cwd);
      if (!startup.enabled || startup.diagnostic || !umlExecModule.withinRoot(cwd, startup.root)) {
        throw new Error(`UML 终端不可用：授权根=${startup.root || '无'}，cwd=${cwd || '(空)'}`);
      }
      /* 冷启动（8~13 s）：startUmlExecution 内部有并发闸门，重复调用共享同一次启动。 */
      const started = await startUmlExecution(log, cwd);
      if (!umlExecModule.umlExecutionDecision({ cwd }, started.session).take) {
        throw new Error('终端 cwd 不在本次 UML 授权共享内');
      }
      return started.session;
    };
    if (typeof runtime.spawnTerminal === 'function') {
      const originalSpawnTerminal = runtime.spawnTerminal.bind(runtime);
      replace('spawnTerminal', async (spec) => {
        const program = spec?.argv?.[0];
        if (shell && (program === shell.path || program === 'bash')) {
          return originalSpawnTerminal({ ...spec, argv: [...shell.argv, ...spec.argv.slice(1)] });
        }
        if (!guestProgram(program) || !shouldTakeOverTerminal(spec).take) {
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
        const startupGate = umlExecModule.umlStartupDecision(process.env, spec?.cwd);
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
      });
      log(`已接管 ctx.subprocess.spawnTerminal（${decision.reason}）`);
    } else {
      log('未接管 spawnTerminal：ctx.subprocess 上没有它（上游结构变化？）');
    }
    if (typeof runtime.terminalEnvironment === 'function') {
      replace('terminalEnvironment', async (signal) => {
        signal?.throwIfAborted();
        return { platform: 'posix', defaultShell: shell?.path ?? '/bin/sh' };
      });
    }
    if (typeof runtime.resolveExecutable === 'function') {
      const resolve = runtime.resolveExecutable.bind(runtime);
      replace('resolveExecutable', async (command, env, signal) => {
        signal?.throwIfAborted();
        if (shell && (command === shell.path || command === shell.name)) return shell.path;
        if (shell?.name === 'sh' && command === 'bash') {
          const error = new Error('本机没有可执行的 Bash');
          error.name = 'SubprocessExecutableNotFoundError';
          throw error;
        }
        return (!shell && guestShellPath(command)) || resolve(command, env, signal);
      });
    }
  } else {
    log('不接管终端：系统原生终端路线（DSHM_NATIVE_TERMINAL_ONLY=1）');
  }
  // 原生环境不主动启动或校验整套镜像，受限请求仍按需使用 UML。
  if (shell) return;
  const poc = umlPocPlan();
  const umlStartup = decision.startup || umlExecModule.umlStartupDecision();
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
          log(`UML 执行核心启动失败：${error.message}（终端暂不可用；无旧后端可回落）`);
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
    // 【插件重载不 stop() UML】一进程一 UML 会话：插件重载后会话还在，新实例复用。
    // **进程真正退出时**由宿主经 `globalThis.__DSHM_HOST_SHUTDOWN_HOOKS__` 调用
    // 下面导出的 shutdown()，停会话并等 worker 退出。
  });
}

/** 机器可读诊断（进宿主自检，不必靠用户复现）。 */
export function vmDiagnostics() {
  const route = globalThis.__DSHM_HOST_SHELL__?.route ?? enabled();
  const backend = route.shell ? 'host-' + route.shell.name : route.enabled ? 'uml-command-mode' : 'default';
  return { plugin: name, enabled: Boolean(route.shell || route.enabled), reason: route.reason,
    vm: { backend: 'uml', assets: umlAssetsPresent() }, terminal: { backend } };
}

/** 宿主退出时的收尾（由宿主调用；幂等）。返回 Promise，宿主必须等它 settle。 */
export async function shutdown() {
  /* 【UML-only】宿主退出只停 UML 会话；QEMU worker 已移除。 */
  await stopUmlExecution();
}
