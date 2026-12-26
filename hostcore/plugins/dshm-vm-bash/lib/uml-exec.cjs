/**
 * UML 执行核心：生产启动须通过工件与共享能力核验。
 * 已核验 hostfs 工件按需启动，Boot-only 仅允许显式 diagnostic，不预热闲置会话。
 * console 交给 UmlSession；交互终端同样走 UML（端侧已无 QEMU 后端）。
 * 授权根来自用户所选、系统 picker 已 persist/check 并冷启动 activate 的目录
 * （DSHM_UML_ROOT_FILE；无该根时才用启动前认领的应用专属目录 DSHM_PUBLIC_DOWNLOAD），
 * 不按任意 cwd 或会话登记路径推断权限；切换工作区即停旧会话换新 FD。
 */

'use strict';

const fs = require('node:fs');
const { Worker } = require('node:worker_threads');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { createUmlBackend } = require('./uml-backend.cjs');
const { UmlSession } = require('./uml-session.cjs');
const { planUmlResources } = require('./uml-resources.cjs');

let session = null;
let readyPromise = null;
let stoppingPromise = null;

// Startup checks directory identity; the production integration gate exercises writes.
// Only reviewed kernel/worker pairs and matching initramfs images pass loader admission.
const HOSTFS_PAIRS = new Map([
  ['9f9e0c2ecd7d672be09c1a6e1706d7ac649ad5e28d8e6a7f64d2a33ed0f0a119',
    '100259bb131ee5accfe6067bb874d53795a896a11f3187c89e85054612a36ff1'],
  ['7fd555e99d21013e4fc254ab0a3836f46e5e3706c4a09bd9d06becd0755d09a6',
    'e6bd3cfd7aef4c41fbd690615d5983c75a26d12d575fa8c4c18f21e61dfa7241'],
]);
const HOSTFS_INITRAMFS = new Set(['26e07b28fd118310c3c982f9826c49106bbf70abab44e03b2a9df85c4c191d4d',
  '52f853d371629ef51ae0866e5d37d32a1a6a22c3884c1efa2eb7d3e1639110f2',
  'dcbe4d9706ebdff333a3c93fd478fb85d3a14197515882082c556da272465cfa',
  '3474b0e8bf2de70b811ea575f66817a96bd9793e6c1e890e7a39d6dd21e5f184']);
let ownedShareFd = -1;
let ownedDownloadFd = -1;
let idleTimer = null;
let grantTimer = null;
let retiringPromise = null;
/** 正在启动中的授权根计划：并发不同根请求据此提前拒绝，绝不改写 preferredCwd/打断在途启动。 */
let launchingPlan = null;
/**
 * 第17轮：网络降级闸门。只降级一次，且只在"本次确实请求了网络"时触发；
 * 关网仍失败就不再重试（那时问题与网络无关，重复启动只会拖慢失败）。
 */
let networkRetryUsed = false;
let networkWorkerLibrary;
/** 切根时最多等旧 FD 命令结算多久（与空闲回收同口径）；超时强制停，在途命令按 onExit 拒绝。 */
const DRAIN_TIMEOUT_MS = 300000;

/**
 * Platform 落根状态文件的固定文件名。必须与 FolderGrants.ets 的 `UML_ROOT_FILE`
 * 以及 NodeRuntime.ets 注入 DSHM_UML_ROOT_FILE 时用的文件名逐字一致。
 * 两个平台端当前都用 `dshm-uml-root.json`（不是 r72 建议稿里的 `uml-root.json`）。
 */
const UML_ROOT_FILENAME = 'dshm-uml-root.json';

/**
 * 读 Platform 落盘的「用户所选且系统授权已查证」的 UML 授权根。
 *
 * r72 兜底：显式 env `DSHM_UML_ROOT_FILE` 一旦有值就**以它为准**（非绝对路径按原纪律
 * 拒绝，不悄悄换成固定路径）；只有 env 缺失（空串）时才回退读取固定路径
 * `<DSHM_SANDBOX_HOME>/<UML_ROOT_FILENAME>`。这样平台只需把文件落到 filesDir，
 * 不必保证 env 注入时序；两端文件名统一，且 `DSHM_SANDBOX_HOME` 在平台侧就是
 * `filesDir`（NodeRuntime 的 sandboxHome）。
 *
 * 文件不存在 / 损坏 / 路径不合法一律返回 null —— 绝不从任意 cwd 或会话登记路径猜授权；
 * sandbox 为空/相对路径也返回 null（不读相对路径）。
 */
function readUmlRoot(env = process.env) {
  const configured = String(env.DSHM_UML_ROOT_FILE || '').trim();
  // 兜底仅在 env 缺失时启用；env 有值（哪怕是相对路径）都不回退，仍以 env 为准。
  let file = configured;
  if (file.length === 0) {
    const sandbox = String(env.DSHM_SANDBOX_HOME || '').trim();
    if (sandbox.length === 0 || !path.isAbsolute(sandbox)) return null;
    file = path.join(sandbox, UML_ROOT_FILENAME);
  }
  if (!path.isAbsolute(file)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    const value = typeof parsed?.path === 'string' ? parsed.path.trim() : '';
    if (!path.isAbsolute(value) || path.normalize(value) === '/') return null;
    const at = typeof parsed.at === 'number' && Number.isFinite(parsed.at) ? parsed.at : 0;
    const uri = typeof parsed.uri === 'string' ? parsed.uri : '';
    return { path: path.normalize(value), uri, at };
  } catch {
    return null;
  }
}

/** 拒绝过宽的根：整个 /storage、/data、用户主目录本身、公共 Download 根都不能挂。 */
function isForbiddenRoot(root) {
  const normalized = path.normalize(root);
  if (normalized === path.parse(normalized).root) return true;
  const lowered = normalized.replace(/\/+$/, '').toLowerCase();
  if (['/storage', '/data', '/sdcard', '/storage/users', '/storage/users/currentuser'].includes(lowered)) return true;
  return ['download', 'downloads'].includes(path.basename(normalized).toLowerCase());
}

function authorizedRoot(env = process.env) {
  // ① 用户经系统 picker 选中、persist/check 已通过的目录优先（含非下载路径）。
  const granted = readUmlRoot(env);
  if (granted && !isForbiddenRoot(granted.path)) return granted.path;
  // ② 没有用户所选授权根时才回退应用专属下载目录（DOWNLOAD 模式认领）。
  const value = String(env.DSHM_PUBLIC_DOWNLOAD || '').trim();
  if (!path.isAbsolute(value) || isForbiddenRoot(value)) return '';
  return path.normalize(value);
}

/**
 * 会话当前工作区偏好（绝对路径）。2026-12-11 起「会话工作区 = UML 授权根」：
 * 每次 bash/终端/python 带 cwd 启动 UML 时把它记下来，授权根取这个目录（rw 槽），
 * 而不是让陈旧 dshm-uml-root.json / 注册表里的旧目录继续当根。
 * 仅在显式传入绝对路径时更新；预热/探针（无 cwd）必须沿用已选偏好，不能清空。
 */
let preferredCwd = '';

function isUsableWorkspaceDir(candidate) {
  if (typeof candidate !== 'string' || !path.isAbsolute(candidate) || isForbiddenRoot(candidate)) return false;
  try {
    return fs.statSync(candidate).isDirectory();
  } catch {
    return false;
  }
}

/** 本次进程「当前授权根」及其身份；id 变化即视为切换工作区。 */
function resolveUmlRoot(env = process.env, cwd = preferredCwd) {
  const granted = readUmlRoot(env);
  const fromFile = granted && !isForbiddenRoot(granted.path) ? granted.path : '';
  const base = fromFile || authorizedRoot(env);
  // The platform sets this claim from the current bundle's DOWNLOAD picker.
  const claim = env.DSHM_PUBLIC_DOWNLOAD || '';
  const claimValid = ['phone', 'tablet'].includes(env.DSHM_DEVICE_FORM) &&
    /^\/storage\/Users\/currentUser\/Download\/[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+$/.test(claim);
  /*
   * 【2026-12-11 会话工作区 = 授权根】优先用本次命令/终端/脚本的 cwd 当根：
   *   · 它在用户授权根内（只收不扩）⇒ 直接把它（子目录）挂成 rw 根；
   *   · 它在应用自己的 Download/<包名> 认领目录内 ⇒ 同样视为已授权，挂成 rw 根；
   *   · 其余不可信路径（如会话沿用的旧 Documents/Test）不采用，回退 base。
   * 这样 bash 的 cwd、python 的 workspace、guest 的 hostfs 根三者是同一个目录，
   * 不会出现"宿主能写、guest 只读"或"python cd 不到"的错位。
   */
  /*
   * 【2026-12-13 C 方案：会话工作区一律挂成 rw 根】真机复测（0.3.0-rc.1+dshm.34）：
   * 会话 cwd 是 /storage/Users/currentUser/Documents/Test，但它既不在旧授权根也不在
   * Download 认领目录内 ⇒ 原来回退到 Download/<包名>，guest 只看到那一条 hostfs，
   * bash/python 与 fs 工具变成两套文件系统（P1）。
   *
   * 现在把用户目录范围内的会话工作区也当作可挂根：guest 的 hostfs 槽 0 直接指向它，
   * 于是 pwd、python cwd、fs 工具的根三者一致（P2 随之不再报假路径）。
   *
   * 为什么可以放宽：本应用的 fs 闸门本来就允许读写整个 /storage/Users/currentUser
   * （docs/137），会话 cwd 不可能超出这个面；guest 拿到的是同一面内的一个子目录，
   * 不是新增权限。禁挂名单（/storage、/data、用户主目录本身、Download 根）仍然生效。
   */
  const userScoped = isUsableWorkspaceDir(cwd)
    && withinRoot(cwd, '/storage/Users/currentUser')
    && path.normalize(cwd) !== '/storage/Users/currentUser';
  const preferred = userScoped || (isUsableWorkspaceDir(cwd) && (
    (fromFile.length > 0 && withinRoot(cwd, fromFile)) ||
    (claimValid && withinRoot(cwd, claim))));
  /*
   * 回退顺序：会话 cwd 不可忍（如历史 Documents/Test）时，优先用应用自己的
   * Download/<包名> 认领目录当 rw 根 —— 那是产品默认工作区，也是用户实际在用的
   * 目录；只有它也不可用时才退回授权文件里的旧根。
   */
  const root = preferred ? path.normalize(cwd) : (claimValid ? path.normalize(claim) : base);
  const download = root.length > 0 && claimValid && !withinRoot(claim, root) ? claim : '';
  return {
    root, download,
    source: (preferred || claimValid || fromFile.length > 0) && root.length > 0 ? 'workspace-grant' : (root ? 'app-download' : 'none'),
    // 根路径即身份：同一目录即使被重新选择（at 变化）也不无谓重启 UML。
    id: download ? JSON.stringify([root, download]) : root,
  };
}

function openAuthorizedRoot(root) {
  if (!path.isAbsolute(root) || path.normalize(root) === '/') throw new Error('无效授权根');
  if (fs.realpathSync(root) !== root) throw new Error('授权根包含符号链接，拒绝共享');
  const flags = fs.constants.O_RDONLY | fs.constants.O_DIRECTORY | fs.constants.O_NOFOLLOW;
  const pathFlags = 0x200000 | fs.constants.O_DIRECTORY | fs.constants.O_NOFOLLOW; // Linux O_PATH
  let fd = fs.openSync('/', pathFlags);
  try {
    // 父级只取 O_PATH 引用，不要求读取权限、不传给 guest；仅末级取得共享读目录 FD。
    const components = root.split('/').filter(Boolean);
    for (let index = 0; index < components.length; index++) {
      const next = fs.openSync(`/proc/self/fd/${fd}/${components[index]}`,
        index === components.length - 1 ? flags : pathFlags);
      fs.closeSync(fd);
      fd = next;
    }
    const held = fs.fstatSync(fd);
    const current = fs.lstatSync(root);
    if (!held.isDirectory() || !current.isDirectory() || held.dev !== current.dev || held.ino !== current.ino) {
      throw new Error('授权根在打开期间发生变化');
    }
    const result = fd;
    fd = -1;
    return result;
  } finally {
    if (fd >= 0) fs.closeSync(fd);
  }
}

function withinRoot(cwd, root) {
  if (!root || typeof cwd !== 'string' || !path.isAbsolute(cwd)) return false;
  const relative = path.relative(root, path.resolve(cwd));
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

const BOOT_KERNELS = new Set([
  '19a2ecbd4c78a63f769e656da84452eb0225a07ff4becf9a34c19cc3d61241dc',
  '7e8ad6d4e3866ba9889078dc3b55a63412659e66cdfaf2399edbc89f30b85cb0',
]);
const BOOT_WORKERS = new Set([
  'f4b73d45cccf2f3cbc3916e25b96d44074c40f7909dcbd803cc98fc1eb7fd944',
  '480331205553623aaf7750d20b9e29813555c69ecb52804f0f72776a078e44ce',
]);

function inspectUmlArtifacts(digest = (file) => require('node:crypto').createHash('sha256').update(fs.readFileSync(file)).digest('hex')) {
  const p = paths();
  try {
    const kernelSha256 = digest(path.join(path.dirname(p.libPath), 'libuml_kernel_image.so'));
    const workerSha256 = digest(p.libPath);
    const initramfsSha256 = digest(p.initramfsPath);
    const profile = HOSTFS_PAIRS.get(kernelSha256) === workerSha256 && HOSTFS_INITRAMFS.has(initramfsSha256)
      ? 'hostfs' : BOOT_KERNELS.has(kernelSha256) && BOOT_WORKERS.has(workerSha256) ? 'boot-only' : 'unverified';
    const networkReady = kernelSha256 === '7fd555e99d21013e4fc254ab0a3836f46e5e3706c4a09bd9d06becd0755d09a6' &&
      workerSha256 === 'e6bd3cfd7aef4c41fbd690615d5983c75a26d12d575fa8c4c18f21e61dfa7241' &&
      ['52f853d371629ef51ae0866e5d37d32a1a6a22c3884c1efa2eb7d3e1639110f2',
        'dcbe4d9706ebdff333a3c93fd478fb85d3a14197515882082c556da272465cfa',
      '3474b0e8bf2de70b811ea575f66817a96bd9793e6c1e890e7a39d6dd21e5f184'].includes(initramfsSha256);
    return { profile: networkReady ? 'hostfs' : profile, networkReady, kernelSha256, workerSha256, initramfsSha256 };
  } catch (error) {
    return { profile: 'missing', error: error.message };
  }
}

function umlStartupDecision(env = process.env, cwd = preferredCwd) {
  const mode = String(env.DSHM_UML_EXEC ?? '').trim().toLowerCase();
  if (['off', '0', 'false', 'no'].includes(mode)) return { enabled: false, reason: 'DSHM_UML_EXEC=off' };
  if (mode === 'diagnostic') return { enabled: true, diagnostic: true, reason: '显式 guest 根目录诊断（不提供 hostfs）' };
  const artifacts = inspectUmlArtifacts();
  if (artifacts.profile === 'hostfs') {
    const plan = resolveUmlRoot(env, cwd);
    return {
      enabled: plan.root !== '', artifacts, root: plan.root, download: plan.download, source: plan.source, id: plan.id,
      reason: plan.root
        ? (plan.source === 'workspace-grant'
          ? '已核验 hostfs 工件与用户所选授权工作区（DSHM_UML_ROOT_FILE）'
          : '已核验 hostfs 工件与授权工作区来源 DSHM_PUBLIC_DOWNLOAD')
        : '缺少授权工作区来源（DSHM_UML_ROOT_FILE / DSHM_PUBLIC_DOWNLOAD）',
    };
  }
  return { enabled: false, artifacts, reason: artifacts.profile === 'boot-only'
    ? '已核验 Boot 工件不提供授权工作区 hostfs；不启动闲置 UML'
    : `UML 工件能力未核验（${artifacts.profile}）；不启动生产会话` };
}

function bundleRoot() {
  return process.env.DSHM_VM_BUNDLE || path.join(os.homedir(), 'data/storage/el1/bundle');
}

function vmWorkDir() {
  return process.env.DSHM_VM_DIR
    || path.join(process.env.DSHM_SANDBOX_HOME || path.join(os.homedir(), 'dsh'), 'vm');
}

function paths() {
  const bundle = bundleRoot();
  return {
    libPath: process.env.DSHM_VM_LIBS
      ? path.join(process.env.DSHM_VM_LIBS, 'libuml_shell_worker.so')
      : path.join(bundle, 'libs/arm64/libuml_shell_worker.so'),
    initramfsPath: process.env.DSHM_VM_RESFILE
      ? path.join(process.env.DSHM_VM_RESFILE, 'initramfs.cpio.gz')
      : path.join(bundle, 'hostruntime/resources/resfile/vm/initramfs.cpio.gz'),
    cacheDir: path.join(vmWorkDir(), 'uml'),
    filesDir: vmWorkDir(),
  };
}

/** 返回当前 UML 会话（未就绪时为 null）。 */
function getUmlSession() {
  return session !== null && ['ready', 'busy'].includes(session.state) ? session : null;
}

/** 等旧会话在途/排队命令结算完（或超时），避免停后端/释放 FD 时命令正读半路径。 */
function waitForCommandsSettled(sess, timeoutMs = DRAIN_TIMEOUT_MS) {
  return new Promise((resolve) => {
    const deadline = Date.now() + timeoutMs;
    const check = () => {
      if (sess.state !== 'busy' && !(Array.isArray(sess.queue) && sess.queue.length > 0)) return resolve();
      if (Date.now() >= deadline) return resolve();
      const timer = setTimeout(check, 50);
      timer.unref?.();
    };
    check();
  });
}

/**
 * 工作区切换校正：授权根身份变化时，运行中的会话持的是**旧目录 FD**。
 * 先把它标成 retiring（不再接新命令），等在途命令结算完再停后端、释放旧 FD；
 * 同根（仅 at 变化）不无谓重启。绝不静默复用旧 FD 读写错目录。
 */
function syncRootChange(env = process.env) {
  if (retiringPromise !== null) return false; // 已在切换中，等它完成
  if (session === null || readyPromise === null) return false;
  const current = resolveUmlRoot(env);
  if (!session.umlRootId) return false;
  const revoked = session.umlRootSource === 'workspace-grant' && current.source !== 'workspace-grant';
  if (!revoked && session.umlRootId === current.id) return false;
  const old = session;
  old.retiring = true;
  retiringPromise = (async () => {
    if (!revoked) await waitForCommandsSettled(old, 1000);
    await stopUmlExecution();
  })().catch(() => {}).finally(() => { retiringPromise = null; });
  return true;
}

// 当前 Boot 工件无可用 hostfs。仅保留显式 guest 根目录诊断；端侧没有第二后端可回落。
function umlExecutionDecision(spec, live) {
  const switched = syncRootChange();
  if (retiringPromise !== null) {
    return { take: false, reason: '工作区切换中：等待旧 FD 命令结算后换新根，不复用旧会话' };
  }
  if (live === undefined || switched) live = getUmlSession();
  if (live !== null && live.retiring) live = null;
  if (live === null || !['ready', 'busy'].includes(live.state)) {
    return {
      take: false,
      reason: switched
        ? '工作区已切换：等旧会话在途命令结算后换新根（旧 FD 不复用）'
        : 'UML 会话未就绪',
    };
  }
  if (live.profile === 'hostfs' && withinRoot(spec.cwd, live.authorizedRoot)) {
    return { take: true, reason: 'hostfs 已实测就绪且 cwd 位于授权根内' };
  }
  if (!live.diagnostic || typeof spec.cwd !== 'string' || spec.cwd !== '/') {
    return {
      take: false,
      reason: live.profile === 'hostfs'
        ? `cwd 不在本次授权根（${live.authorizedRoot || '未知'}）内；不静默改用下载目录`
        : 'UML Boot 未具备授权工作区共享（hostfs）',
    };
  }
  return { take: true, reason: '仅 guest 根目录验证；无宿主工作区共享' };
}

/** 等 UML 就绪（最多 timeoutMs）；超时返回 null，让调用方退回原实现。 */
async function waitUmlSession(timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  while (session === null && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 100));
  }
  return session;
}

/** 等待 UML_SHELL_READY（最多 60 s，与 PoC 同口径）。 */
function waitShellReady(be, timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    let tail = '';
    let done = false;
    let offExit = null;
    const timer = setTimeout(() => finish(new Error(`UML_SHELL_READY 超时（${timeoutMs}ms）尾部：${tail.slice(-800)}`)), timeoutMs);
    timer.unref?.();
    const off = be.onData((buf) => {
      tail += String(buf).replace(/\u0000/g, '');
      if (tail.includes('UML_SHELL_READY')) finish(null);
      if (tail.length > 8192) tail = tail.slice(-4096);
    });
    function finish(error) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      off?.();
      offExit?.();
      if (error) reject(error); else resolve(tail);
    }
    offExit = be.onExit((err) => finish(err ?? new Error(`UML console closed before ready；console 尾部：${tail.slice(-1200) || '(无输出)'}`)));
  });
}

/**
 * READY 握手（r64 P1-1）：init 打印 UML_SHELL_READY 是在 sh 启动之前，
 * 光认字符串会把"还没能执行命令"的会话标成 ready。发一条回显探针，收到才算数。
 */
function shellHandshake(be, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    let tail = '';
    let done = false;
    let offExit = null;
    const timer = setTimeout(() => finish(new Error(`shell 握手超时，console 尾部：${tail.slice(-1200) || '(无输出)'}`)), timeoutMs);
    timer.unref?.();
    const off = be.onData((buf) => {
      tail += String(buf).replace(/ /g, '');
      if (tail.includes('__DSHM_READY_ECHO__')) finish(null);
      if (tail.length > 8192) tail = tail.slice(-4096);
    });
    function finish(error) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      off?.();
      offExit?.();
      if (error) reject(error); else resolve(tail);
    }
    offExit = be.onExit((err) => finish(err ?? new Error('UML console closed during handshake')));
    // 显式脚本文件模式避免 ash 的 tty 自动交互；拆分标记，输入回显不能伪造握手。
    be.write("exec /bin/sh -c 'PS1=; PS2=; LANG=${LANG:-C.UTF-8}; LC_ALL=C.UTF-8; LC_CTYPE=${LC_CTYPE:-C.UTF-8}; export PS1 PS2 LANG LC_ALL LC_CTYPE; [ -r /proc/self/fd/0 ] || /bin/busybox mount -t proc proc /proc; /bin/busybox stty -echo -onlcr 2>/dev/null; printf \"%s%s\\n\" __DSHM_READY_ ECHO__; exec /bin/sh /proc/self/fd/0'\n");
  });
}

/**
 * @param {(msg: string) => void} log
 * @returns {Promise<{session: object, consoleFd: number}>}
 */
let deadUntil = 0;

/**
 * 挂载 hostfs（**一条短命令**）。
 *
 * 为什么单独拆出来：它是"宿主路径在 guest 里成立"的唯一前提。挂载成功之前，
 * guest 里任何 `cd <工作区>` 都会失败，所以这一步值得同步等（百毫秒级）；
 * 而"工具链是否齐全"（node/python/bash/git）不影响命令下发，属异步补验。
 */
async function mountHostfs(sess, root, shareFd, slot = 0, existing = false) {
  const quote = (value) => `'${String(value).replace(/'/g, "'\\''")}'`;
  const prepare = existing ? `[ -d ${quote(root)} ]` : `[ ! -e ${quote(root)} ] && mkdir -p -- ${quote(root)}`;
  const cmd = `${prepare} && mount -t hostfs -o hostfs=${slot},uid=0,gid=0${slot ? ',ro' : ''} hostfs ${quote(root)} && [ -d ${quote(root)} ] && /bin/busybox stat -c %i -- ${quote(root)} || exit 71`;
  const r = await sess.exec(cmd);
  if (r.code !== 0) {
    throw new Error(`hostfs 挂载失败(${r.code})：${String(r.stdout || '').slice(0, 200)}`);
  }
  const held = fs.fstatSync(shareFd, { bigint: true });
  const current = fs.lstatSync(root, { bigint: true });
  if (!current.isDirectory() || !held.isDirectory() || held.dev !== current.dev || held.ino !== current.ino
      || String(r.stdout).trim() !== String(held.ino)) throw new Error('hostfs directory identity mismatch');
}

async function verifyWorkspace(sess, network, inventory = true) {
    const lines = [
      '#!/bin/sh',
      ...(inventory ? [
      "/bin/bash -c '[[ -n \"$BASH_VERSION\" ]] && a=(one two) && [[ ${#a[@]} = 2 ]]' || exit 74",
      `/usr/bin/node --jitless -e 'if (!require("fs").statSync("/").isDirectory()) process.exit(1)' || exit 75`,
      `/usr/local/bin/python3 -c 'import ssl, sqlite3; print("UML_PYTHON_OK")' || exit 76`,
      'git --version || exit 77',
      ] : []),
      '',
      '# ── git 全局配置（不依赖 HOME：显式 --file）─────────────────────────────',
      'mkdir -p /root',
      'git config --file /root/.gitconfig --replace-all safe.directory "*" || true',
      'git config --file /root/.gitconfig --replace-all core.filemode false || true',
      '',
      '# ── /usr/bin/env（pnpm/npm 的 shebang 依赖它）────────────────────────────',
      'ln -sf /bin/env /usr/bin/env 2>/dev/null || true',
      '',
      '# ── npm / npx（guest 只有 pnpm；参数化 printf，不把 \\n 写进字符串）──────',
      'if [ ! -e /usr/bin/npm ]; then',
      '  if [ -x /usr/local/lib/node_modules/npm/bin/npm-cli.js ]; then',
      "    printf '%s\\n' '#!/bin/sh' 'exec /usr/bin/node /usr/local/lib/node_modules/npm/bin/npm-cli.js \"$@\"' > /usr/bin/npm",
      '  else',
      "    printf '%s\\n' '#!/bin/sh' 'exec /usr/bin/pnpm \"$@\"' > /usr/bin/npm",
      '  fi',
      '  chmod 0755 /usr/bin/npm',
      'fi',
      /* 【第15轮 D16-b 修复】pnpx 实际在 /usr/local/bin/pnpx，旧 shim 指向不存在的
         /usr/bin/pnpx ⇒ `npx --version` 报 "exec: /usr/bin/pnpx: not found"。
         两处都要修：① 无条件 ln -sf 修好**已生成的存量坏 shim**（shim 生成用
         `if [ ! -e /usr/bin/npx ]`，一旦生成就不会自愈）；② 新 shim 的目标改对。 */
      'ln -sf /usr/local/bin/pnpx /usr/bin/pnpx 2>/dev/null || true',
      'if [ ! -e /usr/bin/npx ]; then',
      '  if [ -x /usr/local/lib/node_modules/npm/bin/npx-cli.js ]; then',
      "    printf '%s\\n' '#!/bin/sh' 'exec /usr/bin/node /usr/local/lib/node_modules/npm/bin/npx-cli.js \"$@\"' > /usr/bin/npx",
      '  else',
      "    cat > /usr/bin/npx <<'DSHM_NPX'",
      '#!/bin/sh',
      'case "$1" in',
      '  -v|--version) exec /usr/local/bin/pnpm --version ;;',
      '  --) shift ;;',
      'esac',
      '# npm npx accepts --yes/-y before the package; pnpm dlx treats it as a package name.',
      'while [ "$1" = "--yes" ] || [ "$1" = "-y" ]; do shift; done',
      'case "$1" in',
      '  ""|-*|*/*) ;;',
      '  *) dir=$PWD; while :; do',
      '       bin="$dir/node_modules/.bin/$1"',
      '       if [ -f "$bin" ] && [ -x "$bin" ]; then shift; PATH="${bin%/*}:$PATH" exec "$bin" "$@"; fi',
      '       [ "$dir" != / ] || break; dir=${dir%/*}; dir=${dir:-/}',
      '     done ;;',
      'esac',
      ...(network ? ['exec /usr/local/bin/pnpm dlx "$@"'] : []),
      'printf "%s\\n" "npx: offline guest: local executable unavailable: $1" >&2',
      'exit 1',
      'DSHM_NPX',
      '  fi',
      '  chmod 0755 /usr/bin/npx',
      'fi',
      '',
      '# ── DNS（缺失时才写）────────────────────────────────────────────────────',
      'if [ ! -s /etc/resolv.conf ]; then',
      "  printf '%s\\n' 'nameserver 10.0.2.3' > /etc/resolv.conf 2>/dev/null || true",
      'fi',
      '',
      '# ── git wrapper（heredoc：脚本是文件，sh 直接解析，无 eval 层）──────────',
      'mkdir -p /usr/local/bin',
      "cat > /usr/local/bin/git <<'DSHM_GIT_EOF'",
      '#!/bin/sh',
      /*
       * 【2026-12-04 端侧报告 F4】GitHub 的 TLS 会偶发 `unexpected eof`，更糟的是
       * `git ls-remote`/`clone` 挂起不返回：UML 会话是串行的，一条命令挂住就把整条
       * bash 通道堵死（报告里 25 s / 90 s 两次挂起，最后 guest 被回收）。
       * 这里给网络子命令加两层护栏：
       *   ① 低速阈值（默认 1 KB/s × 60 s，env 可调）—— 让"半死"连接尽快报错而不是挂着；
       *   ② `timeout 90s` 硬上限 —— 连低速判据都不触发时也能收尾（124 单独提示）。
       * 本地命令（status/log/init…）不套 timeout，行为不变。
       */
      'export GIT_TERMINAL_PROMPT=0',
      // 不覆盖调用方设定；小响应和弱网不以 1 KB/s 强行判死。
      'export GIT_HTTP_LOW_SPEED_LIMIT=${GIT_HTTP_LOW_SPEED_LIMIT:-1000}',
      'export GIT_HTTP_LOW_SPEED_TIME=${GIT_HTTP_LOW_SPEED_TIME:-60}',
      'net=0; skip=0; sub=',
      'for a in "$@"; do',
      '  if [ "$skip" = 1 ]; then skip=0; continue; fi',
      '  case "$a" in -C|-c|--git-dir|--work-tree|--namespace|--config-env|--super-prefix) skip=1 ;; -*) ;; *) sub=$a; break ;; esac',
      'done',
      'case "$sub" in clone|fetch|pull|push|ls-remote) net=1 ;; esac',
      'if [ -n "$DSHM_GIT_DEBUG" ]; then printf "%s\\n" "[git] sub=${sub:-none} net=$net low=${GIT_HTTP_LOW_SPEED_LIMIT}B/s x${GIT_HTTP_LOW_SPEED_TIME}s" >&2; fi',
      'if [ "$net" = "1" ] && command -v timeout >/dev/null 2>&1; then',
      '  budget=${DSHM_GIT_TIMEOUT:-90}',
      '  case "$sub" in clone|fetch|pull|push) budget=${DSHM_GIT_TIMEOUT:-1800} ;; esac',
      '  if [ -n "$DSHM_GIT_DEBUG" ]; then printf "%s\\n" "[git] timeout budget=${budget}s" >&2; fi',
      '  timeout "$budget" /usr/bin/git "$@"',
      '  rc=$?',
      '  if [ "$rc" = "124" ] || [ "$rc" = "143" ]; then',
      '    printf "%s\\n" "[git] 网络命令超时或被终止（限时 ${budget}s）；请检查连接后重试" >&2',
      '  elif [ "$rc" = "128" ]; then',
      '    printf "%s\\n" "[git] 请以原始错误为准：若提示网络中断或低速可重试；认证或地址错误请先修正。" >&2',
      '  fi',
      '  exit "$rc"',
      'fi',
      'is_init=0',
      'for a in "$@"; do [ "$a" = "init" ] && is_init=1; done',
      'if [ "$is_init" = "0" ]; then exec /usr/bin/git "$@"; fi',
      'out=$(/usr/bin/git "$@" 2>&1); rc=$?',
      'if [ "$rc" = "0" ]; then printf "%s\\n" "$out"; exit 0; fi',
      'case "$out" in',
      '  *chmod*|*filemode*|*"Operation not permitted"*|*repositoryformatversion*) ;;',
      '  *) printf "%s\\n" "$out" >&2; exit "$rc" ;;',
      'esac',
      'target="."; bare=0; saw=0',
      'while [ $# -gt 0 ]; do',
      '  case "$1" in',
      '    -C) shift; target="${1:-.}"; cd "$target" 2>/dev/null || true; shift ;;',
      '    -c) shift 2 ;;',
      '    --bare) bare=1; shift ;;',
      '    --git-dir=*|--work-tree=*|--initial-branch=*|--separate-git-dir=*) shift ;;',
      '    -b) shift 2 ;;',
      '    init) saw=1; shift ;;',
      '    -*) shift ;;',
      '    *) if [ "$saw" = "1" ]; then target="$1"; fi; shift ;;',
      '  esac',
      'done',
      'if [ "$bare" = "1" ]; then',
      '  mkdir -p "$target/objects" "$target/refs/heads" || exit 1',
      "  [ -e \"$target/HEAD\" ] || printf 'ref: refs/heads/main\\n' > \"$target/HEAD\"",
      '  [ -e "$target/config" ] || printf "[core]\\n\\trepositoryformatversion = 0\\n\\tfilemode = false\\n\\tbare = true\\n[init]\\n\\tdefaultBranch = main\\n" > "$target/config"',
      '  echo "Initialized empty Git repository in $target/ (bare; hostfs no-chmod compat mode)"',
      'else',
      '  mkdir -p "$target/.git/objects" "$target/.git/refs/heads" || exit 1',
      "  [ -e \"$target/.git/HEAD\" ] || printf 'ref: refs/heads/main\\n' > \"$target/.git/HEAD\"",
      '  [ -e "$target/.git/config" ] || printf "[core]\\n\\trepositoryformatversion = 0\\n\\tfilemode = false\\n\\tbare = false\\n[init]\\n\\tdefaultBranch = main\\n" > "$target/.git/config"',
      '  echo "Initialized empty Git repository in $target/.git/ (hostfs no-chmod compat mode)"',
      'fi',
      'exit 0',
      'DSHM_GIT_EOF',
      'chmod 0755 /usr/local/bin/git',
      '',
      'printf "%s\\n" DSHM_HOSTFS_VERIFIED',
    ];
    // Quoted heredoc preserves literal shell source and short console lines.
    const result = await sess.exec(`/bin/sh <<'DSHM_VERIFY_EOF'\n${lines.join('\n')}\nDSHM_VERIFY_EOF`);
    if (result.code !== 0 || !String(result.stdout || '').includes('DSHM_HOSTFS_VERIFIED')) {
      throw new Error(`UML hostfs/工具链自检失败(${result.code})：${String(result.stdout || '').slice(0, 300)}`);
    }
}

function requestPoweroff(directory) {
  // mconsole v2：复用上游公开协议，不依赖占用中的 guest shell。
  const koffi = require('koffi');
  const libc = koffi.load('/lib/ld-musl-aarch64.so.1');
  const socket = libc.func('int socket(int, int, int)');
  const bind = libc.func('int bind(int, const void *, unsigned int)');
  const connect = libc.func('int connect(int, const void *, unsigned int)');
  const send = libc.func('long send(int, const void *, unsigned long, int)');
  const close = libc.func('int close(int)');
  const fd = socket(1, 2 | 0x80000 | 0x800, 0);
  if (fd < 0) throw new Error('UML mconsole socket 失败');
  try {
    const address = Buffer.alloc(110);
    address.writeUInt16LE(1);
    if (bind(fd, address, 2) !== 0) throw new Error('UML mconsole bind 失败');
    const name = Buffer.from(path.join(directory, 'mconsole'));
    if (name.length >= 108) throw new Error('UML mconsole 路径过长');
    name.copy(address, 2);
    if (connect(fd, address, address.length) !== 0) throw new Error('UML mconsole connect 失败');
    const packet = Buffer.alloc(524);
    packet.writeUInt32LE(0xcafebabe, 0);
    packet.writeUInt32LE(2, 4);
    packet.writeUInt32LE(8, 8);
    packet.write('poweroff', 12);
    if (send(fd, packet, packet.length, 0x4000) !== packet.length) throw new Error('UML mconsole send 失败');
  } finally { close(fd); }
}

function releaseShare() {
  clearInterval(grantTimer);
  grantTimer = null;
  if (ownedDownloadFd >= 0) { fs.closeSync(ownedDownloadFd); ownedDownloadFd = -1; }
  if (ownedShareFd >= 0) { fs.closeSync(ownedShareFd); ownedShareFd = -1; }
}


function startUmlExecution(log = () => {}, cwd = '') {
  const requestedCwd = typeof cwd === 'string' && path.isAbsolute(cwd) ? path.normalize(cwd) : preferredCwd;
  const requestedPlan = umlStartupDecision(process.env, requestedCwd);
  /*
   * 冷启动在途（session 尚未建好）：另一个工作区绝不能改 preferredCwd 或停后端，
   * 否则原启动的根身份核验（launchUml 尾部 resolveUmlRoot）会失败并把共享 VM 杀掉。
   * 同根请求共享同一次启动；不同根立即返回可行动错误，不破坏在途启动。
   */
  if (session === null && readyPromise !== null) {
    if (launchingPlan !== null && requestedPlan && launchingPlan.id && requestedPlan.id
        && requestedPlan.id !== launchingPlan.id) {
      return Promise.reject(new Error(`UML 正在为另一个工作区启动（${launchingPlan.root || '未知'}）；请等待就绪后重试，不会中断当前启动`));
    }
    return readyPromise;
  }
  if (session !== null && ['ready', 'busy'].includes(session.state)) {
    const activeId = session.umlRootId || '';
    const requestedId = requestedPlan && requestedPlan.id ? requestedPlan.id : '';
    const differentRoot = activeId.length > 0 && requestedId.length > 0
      && (requestedId !== activeId || requestedPlan.source !== session.umlRootSource);
    const activeBusy = session.state === 'busy'
      || (Array.isArray(session.queue) && session.queue.length > 0);
    if (differentRoot && activeBusy) {
      return Promise.reject(new Error(`UML 当前工作区（${session.authorizedRoot || '未知'}）正在执行任务，不能并行切换到 ${requestedPlan.root || '另一个工作区'}；请等待当前任务完成`));
    }
    if (requestedCwd && path.isAbsolute(requestedCwd)) preferredCwd = requestedCwd;
    if (!differentRoot) {
      syncRootChange();
      return readyPromise !== null ? readyPromise : launchUml({ log, network: true });
    }
    /* 空闲时切换工作区：保持既有行为——先停旧 FD 会话，再按新根启动。 */
    syncRootChange();
    return launchUml({ log, network: true });
  }
  if (requestedCwd && path.isAbsolute(requestedCwd)) preferredCwd = requestedCwd;
  syncRootChange();
  return launchUml({ log, network: true });
}

/**
 * 第17轮：网络关闭的降级分支。
 *
 * `+dshm.6` 真机现场：R73 三件齐备 ⇒ `enable_network=1` ⇒ `UmlWorkerRun` 1 ms 返回、
 * console 零输出、bash 全废。网络后端是新增能力，不该成为"能不能用 bash"的前置条件。
 * 这里只做**一次**关网重试，且只在"真有网络开关"时存在意义：
 *   · 关网后同样失败 ⇒ 直接抛（说明与网络无关，不再瞎试）；
 *   · 已无网络可言（工件非 R73）⇒ 不重试，避免把同一故障跑两遍。
 * 由 `startUmlExecution` 的 `networkRetry` 闸门保证全局只降级一次。
 */
function startUmlExecutionOffline(log = () => {}, cwd = '') {
  if (typeof cwd === 'string' && path.isAbsolute(cwd)) preferredCwd = path.normalize(cwd);
  return launchUml({ log, network: false });
}

function launchUml({ log = () => {}, network = true }) {
  const plan = umlStartupDecision(process.env, preferredCwd);
  if (!plan.enabled) return Promise.reject(new Error(plan.reason));
  // 切根时先等退役流程（旧 FD 命令结算 + 停后端）完成，再用新根启动。保留同步互斥：
  // 未结束时重试本函数，由下面的 readyPromise 闸门保证只创建一个后端。
  if (retiringPromise !== null) {
    return retiringPromise.then(() => launchUml({ log, network }), () => launchUml({ log, network }));
  }
  if (stoppingPromise !== null) {
    return stoppingPromise.then(() => launchUml({ log, network }), () => launchUml({ log, network }));
  }
  if (Date.now() < deadUntil) return Promise.reject(new Error('UML 熔断中（30 s 内不再尝试）'));
  // A console failure during the asynchronous inventory can leave a resolved
  // startup promise pointing at a session which can no longer accept commands.
  if (session?.state === 'failed') {
    return stopUmlExecution().then(() => launchUml({ log, network }));
  }
  if (readyPromise !== null) return readyPromise;
  launchingPlan = plan;
  const wantNetwork = network && !!(plan.artifacts && plan.artifacts.networkReady);
  let beforeHandshake = false;
  readyPromise = (async () => {
    const p = paths();
    // SLiRP uses process-lifetime GLib state which survives a worker thread.
    if (wantNetwork && !networkWorkerLibrary) {
      const libc = require('koffi').load('/lib/ld-musl-aarch64.so.1');
      const dlopen = libc.func('void *dlopen(const char *, int)');
      networkWorkerLibrary = dlopen(p.libPath, 2 | 0x1000); // RTLD_NOW | RTLD_NODELETE
      if (!networkWorkerLibrary) throw new Error('Failed to retain network worker library');
    }
    let shareFd = -1;
    if (!plan.diagnostic) {
      const root = plan.root;
      shareFd = openAuthorizedRoot(root);
      ownedShareFd = shareFd;
      if (plan.download) ownedDownloadFd = openAuthorizedRoot(plan.download);
    }
    /* 【r61 根因 A】cache_dir 必须存在：UmlAppShellRun 的 EINVAL 面会在目录不存在时
     * 4 ms 内静默返回（worker 只留 hilog worker_result）。PoC 有 mkdir，P2  previously 漏了。 */
    require('node:fs').mkdirSync(p.cacheDir, { recursive: true });
    log(`UML 路径：lib=${p.libPath} initramfs=${p.initramfsPath} cache=${p.cacheDir} files=${p.filesDir}`);
    /*
     * 【2026-12-04 动态配额】guest 的 vCPU/内存按宿主当下能力取值（见 uml-resources.cjs），
     * 不再是写死的 1 核 / 512 MiB。这里只算一次、随启动请求下发：启动后不可热改，
     * 而"一进程一 VM"决定了本进程内不重启，所以日志里要留一份可核对的读数。
     */
    const resources = planUmlResources();
    log(`UML 资源配额：${resources.reason}；档位=${resources.tier}` +
      `（宿主 ${resources.hostCpus} 核，MemTotal=${resources.totalMib ?? '?'} MiB` +
      `，MemAvailable=${resources.availableMib ?? '?'} MiB）`);
    const backend = createUmlBackend({
      log,
      workerData: {
        ...p, managementDir: p.cacheDir, shareFd, downloadFd: ownedDownloadFd, diagnostic: plan.diagnostic === true,
        enableNetwork: wantNetwork,
        cpuCount: resources.cpus,
        guestMemoryBytes: resources.bytes,
      },
      requestStop: () => requestPoweroff(p.cacheDir),
      spawnWorker: ({ file, workerData }) => new Worker(file, {
        workerData,
        execArgv: [],
        env: { ...process.env, TMPDIR: path.join(p.filesDir, 'tmp'), TMP: path.join(p.filesDir, 'tmp') },
        stdout: true,
        stderr: true,
      }),
      makeSocket: (fd) => new net.Socket({ fd, readable: true, writable: true }),
    });
    backendInstance = backend;
    beforeHandshake = true;
    try {
      const started = await backend.start();
      if (backendInstance !== backend) throw new Error('UML 启动已取消');
      log(`UML 执行核心：console fd=${started.consoleFd} 就绪`);
      const readyTail = await waitShellReady(backend);
      // 握手命令发出前停止光标响应，避免迟到的 ESC[1;1R 污染脚本输入。
      backend.enterProtocol?.();
      const handshakeTail = await shellHandshake(backend);
      if (backendInstance !== backend) throw new Error('UML 握手已取消');
      log('UML_SHELL_READY + 非交互握手完成；即将核验共享和工具链');
      const combinedTail = readyTail + handshakeTail;

      const sess = new UmlSession({
        channel: {
          write: (s) => backend.write(s),
          onData: (cb) => backend.onData(cb),
          close: () => { /* backend.stop 负责终止 */ },
        },
        /* 【第14轮修复】自检命令超时 15s→60s：真机 hostfs 读一个 2KB 脚本曾耗时
           13–21s，旧 15s 预算被 sh -n 一步吃光 ⇒ "timeout after 0ms"。放行后
           （第 639 行）仍置 0，用户命令由 spec.signal 管 deadline，不受此值影响。 */
        timeoutMs: 60000,
        /* per-call 计时（诊断报告 D-1）：真机 grep `[uml-exec]` 即可看出每条命令
           在「排队」与「UML 往返」上各花多少毫秒。 */
        log,
      });
      sess.diagnostic = plan.diagnostic === true;
      sess.markReady();
      if (!plan.diagnostic) {
        /*
         * 【2026-12-02 解耦：握手成功就放行，工具链自检异步补验】
         *
         * 第 11/12 轮的教训：`UML_SHELL_READY` + 非交互握手已经完成，guest 的 sh/bash
         * 明明能跑，却因为**后面那段自检**抛错，把整个 bash 工具废掉。自检是"能力盘点"，
         * 不该是"准入闸门"。
         *
         * 现在的顺序：
         *   ① 立即把 authorizedRoot / rootId / source 落到会话上 —— 这才是工作区授权的
         *      事实来源（对应 dshm-uml-root.json / workspace-grant），与自检无关；
         *   ② 只 await **挂载**这一条短命令（路径能否用的唯一前提，百毫秒级）；
         *      挂载或身份比对失败直接终止启动；
         *   ③ node/python/bash/git 的盘点改为**异步**补验，成功置 toolchain=ready，
         *      失败只置 toolchain=incomplete（命令照发，错在哪由命令自己报）。
         */
        beforeHandshake = false;
        sess.authorizedRoot = plan.root;
        sess.umlRootId = plan.id || plan.root;
        sess.umlRootSource = plan.source || 'app-download';
        /* 【第14轮 P0 修复】profile 只表示"hostfs 已挂载、授权根在 guest 成立"，
           由 mountHostfs 成功决定；绝不再与工具链自检绑定。旧实现这里先置
           hostfs-pending、等异步自检成功才置 hostfs，而 umlExecutionDecision 只认
           hostfs ⇒ 自检超时（sh -n 吃光预算）时 profile 永远停在 pending ⇒ 首条及
           其后所有命令都以「cwd 不在本次 UML 授权共享内」被拒，会话还不复位。
           授权（mount+cwd）与能力盘点（node/python/bash/git）必须彻底解耦。 */
        sess.profile = 'hostfs-pending';
        sess.toolchain = 'pending';

        if (plan.download) await mountHostfs(sess, plan.download, ownedDownloadFd, 1);
        await mountHostfs(sess, plan.root, shareFd, 0, withinRoot(plan.root, plan.download));
        if (backendInstance !== backend) throw new Error('UML 自检已取消');
        /* 挂载成功即放行：cwd 在 guest 成立，授权事实已具备，与自检结果无关。 */
        sess.profile = 'hostfs';

        /* 【第16轮 N8 真联网】R73 三件（编入 SLiRP 的 worker + 启用 UML 网络后端的内核
           + hostfs initramfs）齐备时 enable_network=1。
           【第17轮】"启用"只是请求，不等于 guest 已有地址与路由；能力声明按实际请求写，
           联网是否成立仍由真机读数决定，不在此处替用户下结论。 */
        if (wantNetwork) {
          const primary = ['10.0.2.3', ...require('node:dns').getServers().filter(ip =>
            require('node:net').isIPv4(ip) && !ip.startsWith('127.') && ip !== '0.0.0.0')];
          const resolvers = [...new Set(primary)].slice(0, 2);
          if (!resolvers.includes('1.1.1.1')) resolvers.push('1.1.1.1');
          const dnsLines = resolvers.map(ip => `'nameserver ${ip}'`).join(' ');
          const netSetup = await sess.exec('busybox ip link set eth0 up && busybox ip addr replace 10.0.2.15/24 dev eth0 && busybox ip route replace default via 10.0.2.2 && printf "%s\\n" ' + dnsLines + ' > /etc/resolv.conf');
          if (netSetup.code !== 0) log('UML guest 网络配置失败，授权工作区仍可用');
          log('UML 能力声明：已按 R73 工件请求 guest 网络后端（SLiRP NAT）；'
            + '联网是否成立需以 guest 内 eth0/路由/DNS 读数为准。共享目录读写仍走 hostfs 授权。');
        } else {
          log('UML 能力声明：guest 网络关闭，远程仓库和网页不可达。'
            + '联网请用宿主 web_fetch / web_search。本地工具链核验结果另报。');
        }

        /* 异步补验：只更新 toolchain（影响 npm/git 的可用性提示），不改 profile、
           不参与"是否放行"判定。失败也绝不回退 profile —— 命令照发。 */
        // Install the command wrappers before exposing the session. Full tool
        // inventory is available through the explicit verifyWorkspace check.
        await verifyWorkspace(sess, wantNetwork, false);
        if (backendInstance !== backend) throw new Error('UML startup cancelled');
        sess.toolchain = 'unchecked';
      }
      // 自检保留 15 秒限时；用户命令的 deadline 由 subprocess spec.signal 管理。
      sess.timeoutMs = 0;
      backend.onExit((error) => {
        /*
         * 【第25轮 P3】退出诊断优先带"实际运行输出尾部"：握手尾（启动时的 console 输出）
         * 只能证明"启动过"，分不清"上一条命令跑到一半挂了"还是"闲置期自己崩了"。
         * 会话没跑过任何命令时（启动后立刻退出）才回退握手尾，两种现场都不丢诊断。
         */
        const runTail = typeof sess.outputTail === 'function' ? sess.outputTail() : '';
        sess.onExit(runTail !== '' ? runTail : combinedTail);
        if (backendInstance !== backend) return;
        log(`UML 会话退出：${error?.message ?? 'guest gone'}；会话与共享已释放，下条命令按需冷启动`);
        session = null;
        readyPromise = null;
        launchingPlan = null;
        deadUntil = Date.now() + 30000;
        void backend.stop().finally(() => { if (backendInstance === backend) releaseShare(); });
      });
      const execute = sess.exec.bind(sess);
      const armIdle = () => {
        clearTimeout(idleTimer);
        /* 【第14轮修复】idle 5 分钟→15 分钟：冷启动约 10s + 自检 13–21s 本身就吃掉
           半分钟，用户看一次文档再执行命令很容易超过 300s，触发自动关机后首条命令
           又要冷启动，形成"冷启动+失败"循环。900s 给正常交互留足余量。 */
        idleTimer = setTimeout(() => { if (sess.state === 'ready') void stopUmlExecution(); }, 900000);
        idleTimer.unref?.();
      };
      sess.exec = (...args) => {
        if (sess.retiring || session !== sess || syncRootChange()) return Promise.reject(new Error('UML session authorization changed or closed'));
        clearTimeout(idleTimer);
        return execute(...args).then((value) => { armIdle(); return value; }, (error) => {
          /*
           * 【第25轮 P2】排队中被取消（cancelQueued 摘除）的命令错误 code='uml-cancelled'：
           * 会话本身健康，绝不能因单条请求的取消停掉共享会话；只把空闲回收表重新上弦。
           * 判据只认错误 code，不认消息文本（文本是给人看的，会随措辞调整漂移）。
           */
          if (!error || error.code !== 'uml-cancelled') void stopUmlExecution();
          else armIdle();
          throw error;
        });
      };
      sess.cancel = () => stopUmlExecution();
      if (!plan.diagnostic) {
        const current = resolveUmlRoot();
        if (current.id !== plan.id || current.source !== plan.source) throw new Error('UML authorization changed during startup');
        grantTimer = setInterval(() => { syncRootChange(); }, 500);
        grantTimer.unref();
      }
      session = sess;
      armIdle();
      deadUntil = 0;
      launchingPlan = null;
      return { session: sess, consoleFd: started.consoleFd };
    } catch (error) {
      if (backendInstance === backend) backendInstance = null;
      await backend.stop();
      releaseShare();
      throw error;
    }
  })().catch((error) => {
    releaseShare();
    readyPromise = null;
    launchingPlan = null;
    /* 第17轮：联网启动失败只在"确实请求过网络"时降级一次；关网也失败就如实抛出。 */
    if (wantNetwork && beforeHandshake && !networkRetryUsed) {
      networkRetryUsed = true;
      log(`UML 联网启动失败（${(error && error.message) || error}），改以离线模式重试一次`);
      return launchUml({ log, network: false });
    }
    throw error;
  });
  return readyPromise;
}

let backendInstance = null;

function stopUmlExecution() {
  if (stoppingPromise !== null) return stoppingPromise;
  const stopping = backendInstance;
  const starting = readyPromise;
  backendInstance = null;
  session?.onExit('UML 会话已停止');
  session = null;
  stoppingPromise = Promise.resolve().then(async () => {
    try { await stopping?.stop(); } catch { /* 继续清理会话引用 */ }
    try { await starting; } catch { /* 启动取消属于正常清理 */ }
    clearTimeout(idleTimer);
    releaseShare();
    readyPromise = null;
    launchingPlan = null;
    deadUntil = 0;
  }).finally(() => { stoppingPromise = null; });
  return stoppingPromise;
}

module.exports = { startUmlExecution, stopUmlExecution, getUmlSession, waitUmlSession, umlExecutionDecision, umlStartupDecision, inspectUmlArtifacts, authorizedRoot, openAuthorizedRoot, withinRoot, verifyWorkspace, readUmlRoot, resolveUmlRoot, syncRootChange, isForbiddenRoot, waitForCommandsSettled };
