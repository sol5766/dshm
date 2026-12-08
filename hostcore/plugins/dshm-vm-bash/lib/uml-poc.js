/*
 * UML PoC（A 线 P1，2026-11-29）：在端侧宿主进程内起一台 UML（uml-ohos，无 JIT、
 * 无 QEMU）量「冷启动到 shell 就绪」的读数，与 QEMU TCG 基线（8~13 s / RSS +1.22 GB）
 * 对照。目标：≤1.5 s、≤350 MB。
 *
 * 【为什么做成 PoC 而不是直接替换】换执行核心是 6~10 周的工程（JD 口径），先要一个
 * 端到端读数钉死三件事：① 本仓的 dlopen 白名单路（HSP libs/arm64-v8a）能不能加载
 * `libuml_shell_worker.so`；② `UmlAppShellRun`（ABI v17）在 dsh 宿主进程里能不能把
 * 内核拉到 `UML_SHELL_READY`（initramfs 的 init 打的标记，见 uml-ohos
 * tools/rootfs/init）；③ 读数本身。三件都过再谈 P2（执行通道）与替换。
 *
 * 【触发是三级门控，默认全关】
 *   ① `DSHM_UML_POC=on|1|true`（env，调试/CI 用）；
 *   ② 运行目录标记文件 `<vm>/UML_POC_ON`（真机上 `hdc shell touch` 一下就开，
 *      不用改 ArkTS 侧 env、不用重新签名）；
 *   ③ 资产预检：`libuml_shell_worker.so` + `libuml_kernel_image.so`（libs 目录）与
 *      `initramfs.cpio.gz`（resfile/vm）都在且非空 —— 少一件就判"未启用"，
 *      绝不带半套资产进内核（与 assetsPresent() 同一纪律）。
 * QEMU 主路零改动：PoC 不接管 spawn/spawnTerminal，只旁路起一台 VM、量完就关。
 *
 * 【时间线怎么量】worker 进 `UmlAppShellRun` 前发 `entered`（t0），主线程在 console
 * 流里看到 `UML_SHELL_READY` 的时刻 - t0 = 冷启动。握手（prepared→go）保证主线程
 * 先挂好读端再进入，读数不被握手延迟污染。postMessage 的跨线程延迟（µs 级）忽略。
 *
 * 【关机怎么收】ready 后往 console 写一行探测命令（uname）+ `exit`：init 的
 * `busybox sh -i` 退出 ⇒ init 打印 `UML_SHELL_EXIT=`、`poweroff -f` ⇒ UML 关机 ⇒
 * `UmlAppShellRun` 返回 ⇒ worker 发 `returned`。总时长、探测输出、RSS 增量一并入日志。
 */
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Socket } from 'node:net';
import { Worker } from 'node:worker_threads';
import { libsDir, resfileVmDir, vmWorkDir, workPath } from './paths.js';

const TAG = '[dshm-vm-bash]';

/** 与 QEMU 预热同款日志通道（dsh 宿主 stdout → node-output.log）。 */
function log(message) {
  try {
    console.log(`${TAG} ${message}`);
  } catch {
    /* 日志通道异常不许影响功能 */
  }
}

/** PoC 延迟：避开宿主启动窗口（插件装载、编译缓存回灌），但不等预热那么久。 */
const UML_POC_DELAY_MS = 1500;
/** 等 UML_SHELL_READY 的上限：UML 冷启动目标 1.5 s，给足 60 s 余量（含首启换页）。 */
const UML_POC_READY_TIMEOUT_MS = 60000;
/** 会话总上限：ready 之后探测 + exit + 关机，超过就强制收场。 */
const UML_POC_SESSION_TIMEOUT_MS = 120000;
/** console 文本环：只留尾部做诊断（内核早期输出里 device tree 带 NUL 是常态，先剔）。 */
const UML_POC_CONSOLE_TAIL = 8192;
/** ready 之后给 shell 的探测命令（一行；`exit` 让 init 走 poweroff 收场）。 */
const UML_POC_PROBE = 'uname -srmo; echo POC_PROBE_DONE; exit\n';

/** PoC 资产清单（与 tools/place-uml-poc-assets.mjs 的目标表必须一致）。 */
export const UML_POC_ASSETS = {
  libs: ['libuml_shell_worker.so', 'libuml_kernel_image.so'],
  resfile: ['initramfs.cpio.gz'],
};

/**
 * 三级门控（env / 标记文件 / 资产预检）。纯读、无副作用，可反复调用。
 * @returns {{enabled: boolean, reason: string}}
 */
export function umlPocPlan(env = process.env) {
  /*
   * 【2026-11-29 用户裁定：默认开】UML 从"旁路测量"转为默认启动执行核心。
   * 仍保留显式关闭口（DSHM_UML_POC=off）与资产预检：资产缺失时**不开**，
   * 因为带半套资产进内核只会得到一个更难诊断的失败。
   */
  const raw = String(env.DSHM_UML_POC ?? '').trim().toLowerCase();
  const explicitlyOff = raw === 'off' || raw === '0' || raw === 'false' || raw === 'no';
  const marker = workPath('UML_POC_ON');
  const markerOn = marker.length > 0 && existsSync(marker);
  if (explicitlyOff && !markerOn) {
    return { enabled: false, reason: 'DSHM_UML_POC=off' };
  }
  const missing = [];
  for (const name of UML_POC_ASSETS.libs) {
    const full = join(libsDir(), name);
    try {
      if (statSync(full).size > 0) continue;
    } catch {
      /* 落到下面统一记 missing */
    }
    missing.push(full);
  }
  for (const name of UML_POC_ASSETS.resfile) {
    const full = join(resfileVmDir(), name);
    try {
      if (statSync(full).size > 0) continue;
    } catch {
      /* 落到下面统一记 missing */
    }
    missing.push(full);
  }
  if (missing.length > 0) {
    return { enabled: false, reason: `资产缺失：${missing.join('、')}` };
  }
  return { enabled: true, reason: '默认开启（UML 为执行核心；DSHM_UML_POC=off 可临时关闭）' };
}

/** 防重入：一进程只跑一次 PoC（apply 可能被调多次，插件重载不重跑）。 */
let launched = false;

/** 设备可用内存（MiB，读不到返回 null）：只是读数的背景信息，不做闸门。 */
function memAvailableMib() {
  try {
    const line = readFileSync('/proc/meminfo', 'utf8').split('\n').find((l) => l.startsWith('MemAvailable:'));
    return line ? Math.round(Number(line.split(/\s+/)[1]) / 1024) : null;
  } catch {
    return null;
  }
}

/** console 文本环（剔 NUL —— 设备侧 grep 把 NUL 当行尾，含 NUL 的行会假截断）。 */
function pushTail(state, chunk) {
  state.tail += String(chunk).split('\u0000').join('');
  if (state.tail.length > UML_POC_CONSOLE_TAIL) {
    state.tail = state.tail.slice(-UML_POC_CONSOLE_TAIL);
  }
}

/**
 * 跑一次 PoC：起 worker → 握手挂 console → 记 ready → 探测 → 收场 → 汇总日志。
 * 任何一步失败都只打日志，不影响 QEMU 主路（PoC 是旁路测量，不是功能面）。
 */
export function runUmlPoc() {
  if (launched) {
    log('UML PoC：本进程已跑过一次，跳过');
    return;
  }
  launched = true;

  const workerPath = join(dirname(fileURLToPath(import.meta.url)), 'uml-worker.cjs');
  const cacheDir = workPath('uml');
  mkdirSync(cacheDir, { recursive: true });
  const rssBefore = Math.round(process.memoryUsage().rss / 1048576);
  const memAvail = memAvailableMib();

  const worker = new Worker(workerPath, {
    /*
     * 【execArgv: [] 不能省】与 vm.js startWorker() 同因：继承 process.execArgv 会把
     * --jitless 写成显式数组触发 Node 严格校验失败。见 vm.js:958 头注。
     */
    execArgv: [],
    env: { ...process.env, TMPDIR: join(vmWorkDir(), 'tmp'), TMP: join(vmWorkDir(), 'tmp') },
    workerData: {
      libPath: join(libsDir(), 'libuml_shell_worker.so'),
      initramfsPath: join(resfileVmDir(), 'initramfs.cpio.gz'),
      cacheDir,
      filesDir: vmWorkDir(),
    },
    stdout: true,
    stderr: true,
  });

  const state = {
    t0: 0,
    socket: null,
    readyAt: 0,
    readyMs: 0,
    done: false,
    tail: '',
  };

  const finish = (summary) => {
    if (state.done) return;
    state.done = true;
    clearTimeout(readyTimer);
    clearTimeout(sessionTimer);
    try {
      state.socket?.destroy();
    } catch {
      /* 收尾异常不影响日志 */
    }
    log(`UML PoC 结果：${summary}（RSS 前置 ${rssBefore} MB → 结束 ${Math.round(process.memoryUsage().rss / 1048576)} MB；MemAvailable ${memAvail ?? '?'} MiB）`);
    void worker.terminate();
  };

  const readyTimer = setTimeout(() => {
    finish(`等 UML_SHELL_READY 超时（${UML_POC_READY_TIMEOUT_MS} ms）。console 尾部：${state.tail.slice(-1200)}`);
  }, UML_POC_READY_TIMEOUT_MS);
  const sessionTimer = setTimeout(() => {
    finish(`会话超时（${UML_POC_SESSION_TIMEOUT_MS} ms）。console 尾部：${state.tail.slice(-1200)}`);
  }, UML_POC_SESSION_TIMEOUT_MS);
  readyTimer.unref();
  sessionTimer.unref();

  /* worker 的 stdout/stderr 是接成管道的，不转发就既看不到又可能塞满 64 KB（vm.js:973 同因）。 */
  for (const [stream, tag] of [[worker.stdout, 'stdout'], [worker.stderr, 'stderr']]) {
    stream?.on('data', (chunk) => {
      const text = String(chunk).split('\u0000').join('').trim();
      if (text.length > 0) log(`uml worker ${tag}：${text}`);
    });
  }

  worker.on('message', (message) => {
    if (!message || typeof message !== 'object') return;
    if (message.type === 'diag') {
      log(`uml: ${message.message}`);
      return;
    }
    if (message.type === 'error') {
      finish(`worker 报错：${message.message}`);
      return;
    }
    if (message.type === 'preloaded') {
      log(`uml: 旁挂 .so 预挂 ${message.names.length} 项（${message.names.join('、')}）`);
      return;
    }
    if (message.type === 'prepared') {
      /* 挂 console 读端（worker 已建 socketpair，fd 全进程共享，按编号包 Socket）。 */
      state.socket = new Socket({ fd: message.consoleFd, readable: true, writable: true });
      state.socket.on('data', (chunk) => {
        pushTail(state, chunk);
        if (state.readyAt === 0 && state.tail.includes('UML_SHELL_READY')) {
          state.readyAt = Date.now();
          state.readyMs = state.readyAt - state.t0;
          const rssReady = Math.round(process.memoryUsage().rss / 1048576);
          log(`UML_SHELL_READY：冷启动（UmlAppShellRun 进入 → 标记出现）${state.readyMs} ms；RSS ${rssBefore} → ${rssReady} MB`);
          /* 探测 + exit 一次写入：shell 逐行执行，exit 后 init 走 poweroff 收场。 */
          state.socket.write(UML_POC_PROBE);
        }
        if (state.readyAt > 0 && state.tail.includes('POC_PROBE_DONE')) {
          const probeAt = state.tail.indexOf('POC_PROBE_DONE');
          const probeText = state.tail.slice(Math.max(0, probeAt - 200), probeAt).trim();
          log(`UML 探测输出：${probeText.split('\n').filter((l) => l.length > 0).slice(-2).join(' | ')}`);
        }
      });
      state.socket.on('error', () => {
        /* console 断开交给 returned/超时收场，这里不重复报 */
      });
      worker.postMessage({ type: 'go' });
      return;
    }
    if (message.type === 'entered') {
      state.t0 = message.t0;
      log(`UmlAppShellRun 已进入（t0=${state.t0}）——此后由 UML 接管（console）`);
      return;
    }
    if (message.type === 'returned') {
      const total = message.ms;
      if (state.readyAt === 0) {
        finish(`UmlAppShellRun 返回但没等到 UML_SHELL_READY（总 ${total} ms）——多半是 EINVAL 面被拒（fd/路径/布局），看 hilog UMLShell 的 worker_result 行。console 尾部：${state.tail.slice(-1200)}`);
        return;
      }
      finish(`冷启动 ${state.readyMs} ms、会话总时长 ${total} ms（exit → poweroff 收场正常）`);
    }
  });

  worker.on('error', (error) => {
    finish(`worker 线程异常：${(error && error.message) || error}`);
  });
  worker.on('exit', (code) => {
    if (!state.done) {
      finish(`worker 线程退出（code=${code}）`);
    }
  });

  log(`UML PoC 启动：worker=${workerPath}；lib=${join(libsDir(), 'libuml_shell_worker.so')}；initramfs=${join(resfileVmDir(), 'initramfs.cpio.gz')}；cache=${cacheDir}`);
}
