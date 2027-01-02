/**
 * 运行时载体接口（RuntimePort）—— 端侧核心"跑在什么上面"的抽象（D6 §4）。
 *
 * 为什么要有这一层：D6 把运行时分成两阶段——
 *   阶段一（开发期验证通道）：复用 Electron-on-鸿蒙 运行时，只当 Node 用
 *   阶段二（上架形态）：自建 `libnode.so` + NAPI 引导，可 jitless
 * 上层（DshHost / 核心页）**只认本文件**，换载体不动上层。这也是 D6 §4.0 的硬要求：
 * "阶段一的产物不能泄漏到状态层与 UI 层"。
 *
 * 纪律：
 *  1. `probe()` 必须如实报告"没探测到"，不允许用默认值伪装成已探测（`unknownFact` 同源纪律）；
 *  2. `available === false` 时**必须**给出 `note` 说明原因与下一步；
 *  3. 本层不依赖 appstate / UI（分层规则 D1 §10.1；D6 §2）。
 */

/** 运行时载体种类。 */
export enum RuntimeKind {
  /** 还没接任何载体 */
  NONE = 'none',
  /** 阶段一：Electron-on-鸿蒙 运行时（只当 Node 用） */
  ELECTRON_OHOS = 'electron-ohos',
  /** 阶段二：自建 libnode.so + NAPI 引导（上架形态，可 jitless） */
  LIBNODE = 'libnode',
}

/** 一个原生模块的加载事实。 */
export interface NativeFact {
  name: string;
  loaded: boolean;
  note: string;
}

/** 运行时探测结果。字段为空串/undefined 一律表示"未探测"，不要填猜测值。 */
export interface RuntimeProbe {
  kind: RuntimeKind;
  /** 载体是否**已被接线并可尝试启动** */
  available: boolean;
  /** 未接线时的原因与下一步 */
  note: string;
  /** Node 版本（要求 >= 22.17.0）；空串 = 未探测 */
  nodeVersion: string;
  /** process.platform（鸿蒙上应为 openharmony）；空串 = 未探测 */
  platform: string;
  /** node:zlib 的 zstd 能力（会话持久化依赖）；null = 未探测 */
  zstd: boolean | null;
  /** 是否以 jitless 运行（本项目各端统一 jitless，不申请特殊权限）；null = 未探测 */
  jitless: boolean | null;
  /** 三个硬原生依赖的加载事实 */
  natives: NativeFact[];
  /** 实际监听地址（应只有 127.0.0.1）；空串 = 未启动 */
  listenAddress: string;
}

/** 起核心后拿到的句柄。 */
export interface HostHandle {
  port: number;
  /** 客户端可直接用的基址（含 token 时也在这里，交给调用方决定怎么用） */
  url: string;
}

/** 运行时载体接口。 */
export interface RuntimePort {
  kind(): RuntimeKind;

  /** 人类可读的载体名（用于诊断页与核心页） */
  label(): string;

  /** 探测（不启动）。允许开销小；未接线的实现应立刻返回 available=false。 */
  probe(): Promise<RuntimeProbe>;

  /** 启动 Host。coreDir 是某一版核心的根（内含 node_modules 与 profiles/）。 */
  /**
   * @param portOverride 显式端口（可选）。superagent 跑独立进程时用它固定 3082，
   *                     否则按包名推导的端口会与主宿主撞车（EADDRINUSE）。
   */
  start(coreDir: string, homeDir: string, profile: string,
    portOverride?: number, safeMode?: boolean): Promise<HostHandle>;

  /** 停止 Host。未启动时应是幂等的 no-op。 */
  stop(): Promise<void>;

  /**
   * Host 是否**正在这个进程里跑**（进程级事实，不是调用方实例的记忆）。
   *
   * 【为什么必须是接口的一部分】端侧只有一个 Node 进程，Host 一起就是全局事实；
   * 但 `DshHost` 是**可多次构造**的（页面每次刷新都 new 一个，见 Index 的 coreHost）。
   * 如果"在跑"这件事只记在实例字段里，那么新构造的实例会报"未启动"，
   * 而真实情况是端口已经在监听——用户看到的就是"端口通了，页面却说没有启动核心"。
   * 载体实现应当问**引导层**（`libdshhost.isHostRunning()`），而不是记自己的账。
   * 未接线的载体如实返回 false。
   */
  isRunning(): boolean;
}

// ── Host 启动契约：argv 与 env ──────────────────────────────────────────────
//
// 【为什么要在这里、以纯函数的形式定下来】端侧 Host 的配置通道**是环境变量而不是 argv**：
// `hostcore/app/main.js` 读 DSHM_CORE_DIR / DSHM_HOME / DSHM_SANDBOX_HOME / DSHM_PORT /
// DSHM_PROFILE，而 ArkTS 侧**没有任何办法设置原生进程的环境变量**——只能由引导层
// （`hostruntime/src/main/cpp/dshhost.cc` 的 startHost）在 node::Start 之前 setenv()。
// 于是"该传哪些键、argv 该带什么"就成了两端之间最容易写错、且写错了**不会报错**的接口：
// 键名拼错 → Host 用上默认目录，表面上起来了、实际指向错的 $DSH_HOME。
// 所以这两条契约必须是可单测的纯函数，而不是散在实现里的字符串拼接。

/** 端侧 Host 的回环端口。与 main.js 的 DSHM_PORT 默认值一致，但**显式传**，不依赖默认值。 */
export const HOST_DEFAULT_PORT: number = 3120;

/**
 * `startHost()` 的 argv（**不含 argv[0]**；引导层会补一个 "node"）。
 *
 * `entryScript` 是 Host 入口脚本（main.js）的绝对路径。它**不属于任何一版核心树**：
 * 核心树是可切换/回滚的，而入口脚本随应用发版，两者生命周期不同，混在一起会导致
 * "回滚核心版本把入口脚本也换掉了"。
 */
/**
 * V8 old-space 上限（MiB）：防止堆内对象无限增长拖垮整机（反馈 #6）。
 * 只是第一道硬上限；堆外 Buffer/ArrayBuffer 由 main.js 内存看门狗与
 * ArkTS onMemoryLevel 共同兜底。
 * 2026-12-29 飞书 #165/#167：PC/手机长会话+多任务在 1024MiB 触发
 * `Ineffective mark-compacts near heap limit` 崩退（old-space 1012–1017MiB），
 * 上调到 2048MiB；仍受内存看门狗（avail/heap 外部阈值）约束。
 */
export const HOST_MAX_OLD_SPACE_MB: number = 2048;

export function buildHostArgv(entryScript: string, jitless: boolean = false): string[] {
  const argv: string[] = [];
  if (jitless) {
    /*
     * 【回退路径，不再是产品铁律】2026-11-30 起 `kernel.ALLOW_WRITABLE_CODE_MEMORY`
     * 已获 AGC 批准（PC / 平板），因此默认走原生 JIT；只有「形态不是 PC/平板」或
     * 「ACL 未授予」（手机、debug/beta、读不到设备事实）时才由调用方传 true 回退。
     *
     * 传 true 时本行是**必须**：V8 会申请可写可执行内存，无 ACL 时被系统拦（D6 §4.4）。
     * 它必须排在脚本路径**之前**：Node 把第一个非选项参数当脚本。
     *
     * 【它是真实选项，不是碰运气透传】D6 E19：Node 自己在
     * `src/node_options.cc` 注册了 `--jitless`（一等 CLI 选项）；V8 侧
     * `flag-definitions.h` 用 `DEFINE_NEG_IMPLICATION(jitless, …)` 关掉
     * turbofan / sparkplug / always_sparkplug / maglev —— 整条 JIT 链。
     *
     * 【代价要写清，别当成免费】同处还隐含 `--no-expose-wasm`：**WebAssembly 会是
     * `undefined`**。因此依赖 WASM 的 npm 依赖在该模式下不可用，运行期垫片
     * （jitless-env.cjs / fetch-shim.js）正是为这条回退路径准备的。
     */
    argv.push('--jitless');
  }
  /*
   * 【反馈 #6】没有上限时 V8 old space 默认约 4GB，极端长会话/插件异常会在系统
   * 内存回收前把整机拖入换页抖动。显式 1024MiB old-space 上限与显式 heap 溢出
   * 错误比静默吃满更早暴露问题；仍需在 entryScript 前（Node CLI 选项）。
   */
  argv.push(`--max-old-space-size=${HOST_MAX_OLD_SPACE_MB}`);
  argv.push(
    // 【为什么没有 --no-experimental-fetch】端侧 libnode 已升级到 v26（libnode.so.147），
    // fetch 在 Node 24 已转正：`--experimental-fetch` 不再是 boolean 选项，`--no-` 否定形态
    // 会让进程死在 CLI 解析（真机实测：`invalid negation because it is not a boolean option`，
    // Host 因此从未启动，见 files/node-output.log）。原 flag 的目的——不装原生 fetch、
    // 避开 undici 的 WASM llhttp——改由运行期垫片兜底：fetch-shim.js 的 installFetchShim()
    // 在 WASM 不可用（jitless 必然如此）时无条件用 node:http/https 垫片覆盖
    // globalThis.fetch。原生 fetch 在 jitless 下反正不可用，覆盖是无损的。
    // 【为什么加它】`session-query-sqlite` 用 `node:sqlite`；Node 22 里该模块需要这个开关
    // 才会被暴露（我们的构建**确实带 SQLite**：版本串里有 `"sqlite":"3.51.3"`）。
    // 不加它，那一行会在 import 期抛 ERR_UNKNOWN_BUILTIN_MODULE —— 与其因此禁掉一个
    // 鸿蒙上**本来能做**的能力，不如把开关打开。
    '--experimental-sqlite',
    // 【为什么加它】0.1.6-alpha.2 的 host preparation（dsh-app-boot 的 internalModules，
    // 经 `node-addon-require-builtin`）要访问 internal 模块做 profile 的 link 解析。
    // 端侧没有该 addon 的 openharmony 平台包，main.js 的 installRequireBuiltinShim()
    // 用纯 JS shim 顶替，shim 的前提就是 `require("internal/…")` 可用——即本开关。
    // 官方桌面端同样开它（apps/desktop/src/host-process.ts 的 spawn 参数第 1 位）。
    // Node 在 node_options.cc 一等注册，无 CLI 解析风险（对照 E68 的教训仍成立）。
    '--expose-internals',
    /*
     * 【绝对不要把 dsh 的应用级选项放进来】这里返回的是交给 `node::Start` 的 **Node 自身 argv**：
     * 任何 Node 不认识的开关都会让进程直接死在 CLI 解析上。实测（E68）：
     *   把 `--trusted-host` 加在这里 ⇒ dsh 侧只有一行 `node: bad option: --trusted-host`，
     *   随后 `启动 Host：ok=false … 3120 端口未应答（Node 线程已经退出）`，
     *   而**上一版是能起来的**。dsh 的 `--port/--host/--no-open/--trusted-host` 一律走
     *   入口脚本里的 `runProfile({ args })`（→ `ctx.cmdlineArgs`），见 hostcore/app/main.js。
     */
    entryScript
  );
  return argv;
}

/**
 * `startHost()` 的环境变量，每项是 `KEY=VALUE`。
 *
 * 用"KEY=VALUE"字符串而不是两个平行数组：两端都不必维护下标对应关系，
 * 少一类"键值错位"的错法。
 *
 * 【默认工作区的通道只有一条：`DSHM_PUBLIC_DOWNLOAD`】
 * 它由 ArkTS 侧在 **spawn 之前**认领（`platform` 的 `claimPublicDownloadFolder()`，
 * 值形如 `/storage/Users/currentUser/Download/<包名>`），是 Host 默认工作区的**唯一**
 * 路径来源：Host 只做 `lstat` 判目录 + 真探写，**不再自己 mkdir**（真机实测：应用进程
 * 直拼路径 mkdir 公共目录必 EPERM）。
 * **空串时不写这一项**：Host 会明确回退 `<SANDBOX_HOME>/workspace` 并把原因记进 diag，
 * 绝不允许 cwd 变成 `/` 或空串。
 * 【不要再加第二条"包名"通道】曾经同时传过 `DSHM_BUNDLE`（供 Host 自己拼
 * `$HOME/Download/<包名>/`）。那条路已整条删除：直拼公共路径建目录在端侧必 EPERM，
 * 包名作为**路径来源**只会指向一个不存在、也建不出来的目录。包名现在只用于诊断日志
 * （`NodeRuntime` 构造时打一行），**不参与任何路径解析**；Host 侧的"包名"是
 * `DSHM_PUBLIC_DOWNLOAD` 的末段，需要时从它反推。
 *
 * @param publicDownload ArkTS 侧启动前认领到的公共下载目录；空串 ⇒ 不写这一项
 */
export function buildHostEnv(coreDir: string, homeDir: string, sandboxHome: string,
  port: number, profile: string, publicDownload: string = '', deviceForm: string = 'unknown',
  deviceModel: string = '', nativeTerminalOnly: boolean = false, deviceFamily: string = '',
  nativeLibsDir: string = '', hostResourceDir: string = '',
  pcResfileDir: string = '', compileCacheDir: string = '', umlRootFile: string = '',
  entryModule: string = '', pcMode: boolean = false,
  recoveryDir: string = '', safeMode: boolean = false): string[] {
  const rawRemoteName: string = String(deviceModel || '').trim();
  const remoteDeviceName: string = rawRemoteName.length > 0 && rawRemoteName.toLowerCase() !== 'unknown'
    ? `DSHM ${rawRemoteName}`.slice(0, 80) : 'DSHM';
  const env: string[] = [
    `DSHM_CORE_DIR=${coreDir}`,
    `DSHM_HOME=${homeDir}`,
    `DSHM_SANDBOX_HOME=${sandboxHome}`,
    `DSHM_PORT=${port}`,
    `DSHM_PROFILE=${profile}`,
    `DSHM_DEVICE_FORM=${deviceForm.length > 0 ? deviceForm : 'unknown'}`,
    `DSHM_DEVICE_MODEL=${deviceModel.length > 0 ? deviceModel : 'unknown'}`,
    `DSHM_DEVICE_FAMILY=${deviceFamily.length > 0 ? deviceFamily : 'unknown'}`,
    /* 远端/受控端展示名：鸿蒙 os.hostname() 返回 localhost，必须给上游 ds-harness-remote 稳定名字。 */
    `DSH_REMOTE_DEVICE_NAME=${remoteDeviceName}`,
    `DSHM_DEVICE_NAME=${remoteDeviceName}`,
    /* 本进程由哪个 HAP 模块启动：entry=2in1/PC、tablet、phone。
       电脑控制只允许 entry 安装包；device_* 在手持包或非 entry 的回退形态注册。 */
    `DSHM_ENTRY_MODULE=${entryModule.length > 0 ? entryModule : 'unknown'}`,
    `DSHM_NATIVE_TERMINAL_ONLY=${nativeTerminalOnly ? '1' : '0'}`,
    /* 双形态平板 PC 模式：deviceForm 仍可能上报 tablet，但窗口已是桌面形态。
       仅用于 CUA 能力门禁（不改变平板 UI 形态/终端路线）。 */
    `DSHM_PC_MODE=${pcMode ? '1' : '0'}`,
    // 【必须】关掉 libuv 的 io_uring。
    // 真机崩溃日志（D6 E42）：`Reason:Signal:SIGSYS(SYS_SECCOMP) syscall number is 425`，
    // 栈为 `uv_loop_init ← node::tracing::Agent::Agent() ← node::V8Platform::Initialize ← node::Start`。
    // arm64 上系统调用号 425 就是 `io_uring_setup` —— libuv 1.52 在 loop 初始化时会尝试它，
    // 而鸿蒙的 seccomp 策略**直接拒绝并杀掉进程**（不是返回错误码，是 SIGSYS）。
    // 真正的修复是构建期 `uv__use_io_uring()` 无条件 return 0（libuv 对普通
    // `flags=0` 路径根本不读这个环境变量，见 tools/node-runtime/fix-uv-io-uring.sh）；
    // 这里保留变量只为防御上游未来改变读取位置。
    'UV_USE_IO_URING=0',
  ];
  /*
   * 原生终端档同时用语义开关和插件强制关闭口关门。任一设备事实漏判时，
   * `DSHM_VM_BASH=off` 仍能阻止 PC / Edge 自启 UML；bash 工具改用系统 shell。
   */
  if (nativeTerminalOnly) {
    env.push('DSHM_VM_BASH=off');
    env.push('DSHM_BASH_EXECUTABLE=/usr/bin/zsh');
    env.push('SHELL=/usr/bin/zsh');
  }
  // 【为什么只在非空时追加】见上方说明：空值绝不写进去（Host 靠"这一项不存在"来判定回退）。
  if (publicDownload.length > 0) {
    env.push(`DSHM_PUBLIC_DOWNLOAD=${publicDownload}`);
  }
  // UML hostfs 当前授权根状态文件（Platform 的 FolderGrants 写、spawn 前定死）。
  // 它只在"用户已选目录且系统授权查证通过"时才指向有效根；空串 = Host 回退到
  // DSHM_PUBLIC_DOWNLOAD / UML。绝不从任意 cwd 或会话登记路径推导授权。
  if (umlRootFile.length > 0) {
    env.push(`DSHM_UML_ROOT_FILE=${umlRootFile}`);
  }
  if (nativeLibsDir.length > 0) {
    env.push(`DSHM_NATIVE_LIBS=${nativeLibsDir}`);
    env.push(`DSHM_VM_LIBS=${nativeLibsDir}`);
  }
  if (hostResourceDir.length > 0) {
    env.push(`DSHM_RESOURCE_DIR=${hostResourceDir}`);
    env.push(`DSHM_VM_RESFILE=${hostResourceDir}/vm`);
  }
  if (pcResfileDir.length > 0) {
    env.push(`DSHM_PC_RESFILE_DIR=${pcResfileDir}`);
  }
  /*
   * Node 模块**编译缓存**（2026-11-15 冷启动优化）。
   *
   * 【为什么值得】端侧宿主启动的绝大部分耗时在 `BOOT_40 → BOOT_50`：插件图装载，
   * 即上千个 CJS/ESM 模块的"读文件 → 解析 → 编译成字节码"。这段每次冷启动都要重来一遍，
   * 而模块源码是**只读核心树**，同一次安装内逐字节不变 ⇒ 天然适合 V8 的 code cache。
   * `NODE_COMPILE_CACHE` 由 libnode 自己实现（`src/compile_cache.cc` + `env.cc`
   * `Environment::InitializeCompileCache`），缓存键包含源码内容哈希与 Node 版本，
   * **不需要我们实现任何缓存失效逻辑**：换核心/换 Node 版本后旧条目自动不命中。
   *
   * 【为什么不改变功能】命中的只是"编译结果"，模块仍从原路径加载、仍按原顺序执行；
   * 未命中（首次启动、源码变化）时行为与没开这项逐字相同。`--jitless` 不受影响：
   * 缓存的是字节码，不是 JIT 生成的机器码。
   *
   * 【失败是安全的】缓存目录不可写 / 条目损坏时 libnode 只打一条调试信息并继续编译，
   * 绝不会因此启动失败。目录放在 **cacheDir**（系统可清理）而不是用户数据目录，
   * 避免把可再生成物混进会话/插件所在的 `files/dsh/home`。
   */
  if (compileCacheDir.length > 0) {
    env.push(`NODE_COMPILE_CACHE=${compileCacheDir}`);
  }
  if (recoveryDir.length > 0) {
    env.push(`DSHM_RECOVERY_DIR=${recoveryDir}`);
  }
  if (safeMode) {
    env.push('DSHM_SAFE_MODE=1');
  }
  return env;
}

/**
 * 一条 `KEY=VALUE` 是否合法：必须有 `=`，且键非空。
 *
 * 【为什么要有这个判据】引导层据此决定"跳过并计数"。**不允许静默忽略**：
 * 被忽略的 DSHM_HOME 会让 Host 悄悄用上默认目录，看上去一切正常却写错了地方。
 * 规则只有这一份，C++ 侧（dshhost.cc 的 startHost）按同一规则处理并把条数回报给上层。
 */
export function isWellFormedEnvPair(pair: string): boolean {
  const eq: number = pair.indexOf('=');
  return eq > 0;
}

/**
 * 移动端 UML 资源设置（2026-12-29）。
 *
 * Host 侧 /dshm-uml/settings 把用户选择写入 $DSHM_HOME/dshm-uml-resources.json；
 * NodeRuntime 在 spawn 之前读同一份文件，经 buildHostEnv 追加下面两个环境变量。
 * 插件 uml-resources.cjs 消费它们并夹在 1..6 核 / 512..3072 MiB；改动只能在
 * 下次 Host 启动时生效（VM 启动参数不可热改）。PC 不读取、不注入。
 */
export const UML_RESOURCE_FILENAME: string = 'dshm-uml-resources.json';
export const UML_MIN_CPUS: number = 1;
export const UML_MAX_CPUS: number = 6;
export const UML_MIN_MEMORY_MIB: number = 512;
export const UML_MAX_MEMORY_MIB: number = 3072;

export interface UmlResourceConfig {
  cpus: number;
  memoryMib: number;
}

/** 解析并严格校验持久化配置；坏值/非整数/越界一律返回 null（回退默认）。 */
export function parseUmlResourceConfig(raw: string): UmlResourceConfig | null {
  try {
    const parsed = JSON.parse(raw) as Record<string, number>;
    const cpus: number = Number(parsed.cpus);
    const memoryMib: number = Number(parsed.memoryMib);
    if (!Number.isInteger(cpus) || cpus < UML_MIN_CPUS || cpus > UML_MAX_CPUS) {
      return null;
    }
    if (!Number.isInteger(memoryMib) || memoryMib < UML_MIN_MEMORY_MIB || memoryMib > UML_MAX_MEMORY_MIB) {
      return null;
    }
    return { cpus, memoryMib };
  } catch (_e) {
    return null;
  }
}

/** 把持久化配置转成 Host 环境变量；null 返回空数组（由插件使用默认 4 vCPU / 1024 MiB）。 */
export function buildUmlResourceEnv(config: UmlResourceConfig | null): string[] {
  if (config === null) {
    return [];
  }
  return [`DSHM_UML_CPUS=${config.cpus}`, `DSHM_UML_MEMORY_MIB=${config.memoryMib}`];
}
