'use strict';
// 线程仅借用授权目录 FD。内核、console 和 initramfs 生命周期由本线程持有。
const { parentPort, workerData } = require('node:worker_threads');
const fs = require('node:fs');
const koffi = require('koffi');

function diag(message) { parentPort.postMessage({ type: 'diag', message }); }

/** 当前走到哪一步（失败时随 catch 一起上报，替代"socketpair 失败"这种笼统文案）。 */
let currentStep = 'load-libc';

(async () => {
  const libc = koffi.load('/lib/ld-musl-aarch64.so.1');
  const socketpair = libc.func('int socketpair(int, int, int, void *)');
  const close = libc.func('int close(int)');
  const pair = Buffer.alloc(8);
  currentStep = 'console-socketpair';
  if (socketpair(1, 1 | 0x80000, 0, pair) !== 0) throw new Error('UML console socketpair 失败');
  const hostEnd = pair.readInt32LE(0);
  const guestEnd = pair.readInt32LE(4);
  let initramfsFd = -1;
  let handedOff = false;
  /*
   * 【第17轮 P0】报告通道先于一切可失败步骤建立：libc / ABI 检查 / initramfs 打开
   * 任何一步抛出时，外层 catch 都要能把原因报给宿主（见文件末尾的 catch）。
   *
   * 同步 recv 走 libc（dgram.Socket 的同步 `recv()` 在 koffi + 工作线程里不可靠）；
   * 报告只有 16 字节且原生侧发完即返，NONBLOCK 下读一次即可。
   */
  currentStep = 'report-socketpair';
  const pair2 = Buffer.alloc(8);
  if (socketpair(1, 1 | 0x80000, 0, pair2) !== 0) throw new Error('UML report socketpair 失败');
  /*
   * 【第18轮 P0：这里曾读错偏移】
   *
   * socketpair 往 8 字节缓冲区写**两个** int32：偏移 0 和偏移 **4**。
   * 第17轮写成 `readInt32LE(1)` ⇒ 从第 2 字节跨字节读，得到 285212673 / -218103808
   * 这种垃圾 fd。原生侧只在 `report_fd >= 3` 时写报告，非法 fd 直接让 worker 在
   * 进 VM 前返回（真机：1 ms、零输出、readBytes=-1），bash 全废。
   * 两个 fd 现在都从正确偏移读，并且**前置断言**，垃圾值不许进原生层。
   */
  const reportReadFd = pair2.readInt32LE(0);
  const reportFd = pair2.readInt32LE(4);
  if (!Number.isInteger(reportFd) || !Number.isInteger(reportReadFd)
      || reportFd < 3 || reportReadFd < 3 || reportFd === reportReadFd) {
    throw new Error(`UML 报告通道 fd 非法：read=${reportReadFd} write=${reportFd}`
      + '（socketpair 结果解析错位，拒绝把非法 fd 传给原生层）');
  }
  const recvFrom = libc.func('long recv(int, void *, unsigned long, int)');
  try {
    currentStep = 'open-initramfs';
    initramfsFd = fs.openSync(workerData.initramfsPath, 'r');
    const initramfsLength = fs.fstatSync(initramfsFd).size;
    if (initramfsLength <= 0) throw new Error('UML initramfs 为空');
    currentStep = 'load-worker-lib';
    const lib = koffi.load(workerData.libPath);
    /*
     * 【f1f7f1ca 上游同步：双 ABI 分派】ABI19 worker（shell ABI 19 / launch v3）额外导出
     * 数据符号 UmlWorkerBridgeIdentity；Round23 的 ABI17 worker 没有它。koffi 的 dlsym
     * 命中返回地址（bigint）、未命中返回 null——真机已验证（2026-12-07，
     * dist/acceptance/uml-upstream-f1f7f1ca-20261207）。不探测就硬切 ABI19 会让
     * worker_run.cpp 以 EINVAL 拒绝现网 ABI17 工件，直接打断生产终端。
     */
    currentStep = 'detect-abi';
    const dlopenRaw = libc.func('void *dlopen(const char *, int)');
    const dlsymRaw = libc.func('void *dlsym(void *, const char *)');
    /* RTLD_NOW；koffi 已 dlopen 同一路径，这里只拿同一句柄做符号探测，不 dlclose。 */
    const probeHandle = dlopenRaw(workerData.libPath, 2);
    if (probeHandle === null) throw new Error('UML worker ABI 探测失败（dlopen 未返回句柄）');
    const bridgeIdentity = dlsymRaw(probeHandle, 'UmlWorkerBridgeIdentity');
    const abi19 = bridgeIdentity !== null && bridgeIdentity !== undefined;
    currentStep = 'request-layout';
    const media = koffi.struct('UmlShellMedia', { fd: 'int', offset: 'uint64_t', length: 'uint64_t' });
    /*
     * 字段序即 ABI：enable_audio（ABI19 新增，@72）插在 enable_vsock 与 scanout_fd 之间，
     * aot_release（160B：id[96]+manifest_sha256[32]+system_sha256[32]，@2228）尾接
     * host_forwards，与 runtime/session/uml_shell.h 一一对应；ABI17 分支不展开这两处，
     * 其余字段两代相同（编译器探针核对过两侧布局，见验收目录）。
     */
    const argsFields = {
      abi_version: 'uint32_t', kernel_fd: 'int', console_fd: 'int', initramfs_fd: 'int',
      initramfs_offset: 'uint64_t', initramfs_length: 'uint64_t', cache_dir: 'const char *', disk_path: 'const char *',
      hvc_console: 'int', management_dir: 'const char *', enable_network: 'int', enable_vsock: 'int',
      ...(abi19 ? { enable_audio: 'int' } : {}),
      scanout_fd: 'int', scanout_notify_fd: 'int', scanout_width: 'uint32_t', scanout_height: 'uint32_t',
      cpu_count: 'uint32_t', keyboard_fd: 'int', mouse_fd: 'int', touch_fd: 'int', readonly_disk_path: 'const char *',
      diagnostics: 'void *', share_fds: koffi.array('int', 2), control_fd: 'int', control_port: 'uint32_t',
      control_timeout_ms: 'uint32_t', guest_memory_bytes: 'uint64_t', guest_arg_count: 'uint32_t',
      guest_args: 'const char **', host_forward_count: 'uint32_t', host_forwards: koffi.array('char', 2048),
      ...(abi19 ? { aot_release: koffi.array('uint8_t', 160) } : {}),
    };
    const args = koffi.struct(abi19 ? 'UmlShellArgs19' : 'UmlShellArgs', argsFields);
    /* v3 尾部新增 legacy_disk_size / grow_filesystem_arg（worker_launch.hpp），保持禁用。 */
    const requestType = koffi.struct(abi19 ? 'UmlWorkerLaunchRequest19' : 'UmlWorkerLaunchRequest', {
      version: 'uint32_t', size: 'uint32_t', session: args, report_fd: 'int',
      disk_directory: 'const char *', disk_name: 'const char *', disk_seed: media, disk_size: 'uint64_t',
      ...(abi19 ? { legacy_disk_size: 'uint64_t', grow_filesystem_arg: 'const char *' } : {}),
    });
    if (!abi19 && (koffi.sizeof(args) !== 2224 || koffi.sizeof(requestType) !== 2288 ||
        koffi.offsetof(args, 'share_fds') !== 120 || koffi.offsetof(requestType, 'report_fd') !== 2232)) {
      throw new Error('UML ABI17 WorkerLaunchRequest 布局不匹配');
    }
    if (abi19 && (koffi.sizeof(args) !== 2392 || koffi.sizeof(requestType) !== 2472 ||
        koffi.offsetof(args, 'enable_audio') !== 72 || koffi.offsetof(args, 'share_fds') !== 128 ||
        koffi.offsetof(args, 'host_forwards') !== 180 || koffi.offsetof(args, 'aot_release') !== 2228 ||
        koffi.offsetof(requestType, 'report_fd') !== 2400 ||
        koffi.offsetof(requestType, 'legacy_disk_size') !== 2456 ||
        koffi.offsetof(requestType, 'grow_filesystem_arg') !== 2464)) {
      throw new Error('UML ABI19 WorkerLaunchRequest 布局不匹配');
    }
    currentStep = 'validate-share';
    const shareFd = workerData.shareFd ?? -1;
    const downloadFd = workerData.downloadFd ?? -1;
    if (downloadFd !== -1 && (workerData.diagnostic || !Number.isInteger(downloadFd) || downloadFd < 3 || !fs.fstatSync(downloadFd).isDirectory())) {
      throw new Error('Invalid download directory FD');
    }
    if (!workerData.diagnostic && (!Number.isInteger(shareFd) || shareFd < 3 || !fs.fstatSync(shareFd).isDirectory())) {
      throw new Error('UML 缺少有效的授权目录 FD');
    }
    /*
     * 【第18轮：guest 内核命令行参数】
     *
     * 原生侧把 `guest_args` 逐个 push 进 UML 的 argv（runtime/session/uml_shell.cpp:620），
     * 而 DSHM 一直传 0 个 ⇒ initramfs 里的 `/init` 没有任何地址/路由信息可用。
     * 这里按"网络是否真的请求"给内核加 `ip=dhcp`（UML 内核走 SLiRP 时由内置 DHCP
     * 给出 10.0.2.15/24 + 默认路由 10.0.2.2）；**只有在 enable_network 时才加**，
     * 旧 worker/内核（会 ENOTSUP）与离线形态不受影响。
     * DNS 不用内核参数：initramfs 里由 init 脚本按需写入 SLiRP 的 10.0.2.3。
     */
    // The fixed SLiRP subnet is configured after the console handshake.
    /*
     * 【2026-12-04 动态配额】这两个值过去写死 1 / 512 MiB，与设备能力无关；
     * 现在由宿主 `uml-resources.cjs` 计算后随 workerData 下发。这里只做最后一道
     * 形态校验：非整数/越界就退回安全值，绝不把 0 核或 0 字节传给原生层。
     */
    const requestedCpus = Number.isInteger(workerData.cpuCount) && workerData.cpuCount >= 1
      && workerData.cpuCount <= 8 ? workerData.cpuCount : 1;
    const requestedMemory = Number.isInteger(workerData.guestMemoryBytes)
      && workerData.guestMemoryBytes >= 256 * 1024 * 1024
      && workerData.guestMemoryBytes <= 4096 * 1024 * 1024
      ? workerData.guestMemoryBytes : 512 * 1024 * 1024;
    const guestArgPtrs = [];
    const request = {
      version: abi19 ? 3 : 1, size: abi19 ? 2472 : 2288,
      session: {
        abi_version: abi19 ? 19 : 17, kernel_fd: -1, console_fd: guestEnd, initramfs_fd: initramfsFd,
        initramfs_offset: 0, initramfs_length: initramfsLength, cache_dir: workerData.cacheDir, disk_path: null,
        hvc_console: 1, management_dir: workerData.managementDir || null,
        // 仅 R73 三件齐备时由 uml-exec 置 true；回退工件必须发 0，否则旧 worker 会 ENOTSUP。
        enable_network: workerData.enableNetwork === true ? 1 : 0, enable_vsock: 0,
        // ABI19：DSHM 不建模音频偏好，enable_audio=0 不加声卡（uml_shell.h:53）。
        ...(abi19 ? { enable_audio: 0 } : {}),
        scanout_fd: -1, scanout_notify_fd: -1, scanout_width: 0, scanout_height: 0, cpu_count: requestedCpus,
        keyboard_fd: -1, mouse_fd: -1, touch_fd: -1, readonly_disk_path: null, diagnostics: null,
        share_fds: [shareFd, downloadFd], control_fd: -1, control_port: 0, control_timeout_ms: 0,
        guest_memory_bytes: requestedMemory,
        /* 第18轮：guest 侧额外内核参数（见上方 GUEST_ARGS 说明）。0 个时保持 null。 */
        guest_arg_count: guestArgPtrs.length, guest_args: guestArgPtrs.length > 0 ? guestArgPtrs : null,
        host_forward_count: 0, host_forwards: Buffer.alloc(2048),
        // ABI19：aot_release 全零 = 空 ID，AOT 执行保持关闭（uml_shell.h:26）。
        ...(abi19 ? { aot_release: Buffer.alloc(160) } : {}),
      },
      /*
       * 【第17轮 P0：把 worker 的退出原因带回来】
       *
       * 原生侧只在 `report_fd >= 3` 时写 `ShellExitReport{version, error, entry, shutdown}`
       * （runtime/worker/worker_run.cpp:76，worker_report.hpp:6/14）。这里以前恒发 -1
       * ⇒ 内核 1 ms 就返回时宿主只看到「console closed before ready」，连 errno 都没有。
       * 在拉起 VM 之前就要把报告通道建好，否则"起不来"本身也无法解释。
       */
      report_fd: reportFd, disk_directory: null, disk_name: null,
      disk_seed: { fd: -1, offset: 0, length: 0 }, disk_size: 0,
      // ABI19 v3：不做 GPT 扩容、不给 grow 参数（worker_launch.hpp:38）。
      ...(abi19 ? { legacy_disk_size: 0, grow_filesystem_arg: null } : {}),
    };
    currentStep = 'bind-UmlWorkerRun';
    const run = lib.func(`void UmlWorkerRun(const ${abi19 ? 'UmlWorkerLaunchRequest19' : 'UmlWorkerLaunchRequest'} *)`);
    /* 四个 fd 一起打：下次错位一眼就能看出来（第18轮就是这么定位到的）。 */
    diag(`ABI${abi19 ? 19 : 17} request=${request.size} share_fds=[${shareFd},${downloadFd}] 网络${workerData.enableNetwork ? '启用' : '关闭'}`
      + ` vCPU=${requestedCpus} guest=${Math.round(requestedMemory / 1048576)}MiB`
      + ` fds: console_host=${hostEnd} console_guest=${guestEnd}`
      + ` report_read=${reportReadFd} report_write=${reportFd}`);
    /*
     * 原生侧在建网、建 hostfs、入 VM 之前失败时只写 hilog；JS 这里没有 hilog 句柄。
     * 顺手把常见 errno 命名写进日志，日志里就不必再靠猜。
     */
    const errnoName = (code) => {
      const table = {
        1: 'EPERM', 2: 'ENOENT', 8: 'ENOEXEC', 12: 'ENOMEM', 13: 'EACCES', 14: 'EFAULT',
        16: 'EBUSY', 19: 'ENODEV', 22: 'EINVAL', 92: 'ENOPROTOOPT', 95: 'EOPNOTSUPP', 104: 'ECONNRESET',
      };
      return table[code] || '';
    };
    parentPort.postMessage({ type: 'prepared', consoleFd: hostEnd });
    handedOff = true;
    await new Promise((resolve) => parentPort.once('message', (message) => {
      if (message?.type === 'go') resolve();
    }));
    const t0 = Date.now();
    parentPort.postMessage({ type: 'entered', t0 });
    currentStep = 'call-UmlWorkerRun';
    run(request);
    currentStep = 'read-exit-report';
    {
      const ms = Date.now() - t0;
      /* 原生侧发完即返；NONBLOCK 读一次，拿到 16 字节才算有效报告。 */
      let report = null;
      try {
        const buf = Buffer.alloc(16);
        let total = 0;
        while (total < buf.length) {
          const got = Number(recvFrom(reportReadFd, buf.subarray(total), buf.length - total, 0x40));
          const errno = got < 0 ? koffi.errno() : 0;
          if (errno === 4) continue; // EINTR
          if (got <= 0) {
            report = { readBytes: got, received: total, errno };
            break;
          }
          total += got;
        }
        if (total === 16 && buf.readInt32LE(0) === 4) {
          report = {
            version: buf.readInt32LE(0), error: buf.readInt32LE(4),
            entry: buf.readInt32LE(8), shutdown: buf.readInt32LE(12),
          };
          report.errnoName = errnoName(report.error);
        } else if (total === 16) {
          report = { readError: `unexpected ShellExitReport version=${buf.readInt32LE(0)}` };
        }
      } catch (error) {
        report = { readError: String((error && error.message) || error) };
      }
      parentPort.postMessage({ type: 'returned', ms, report });
    }
  } finally {
    if (initramfsFd >= 0) fs.closeSync(initramfsFd);
    close(guestEnd);
    if (!handedOff) close(hostEnd);
    close(reportReadFd);
    close(reportFd);
  }
})().catch((error) => parentPort.postMessage({
  /*
   * 【第17轮】失败必须带"走到哪一步"，否则宿主只能看到和上次一模一样的
   * 「console closed before ready」。currentStep 在进入每个阶段前更新。
   */
  type: 'error', step: currentStep, message: (error && error.message) || String(error),
}));
