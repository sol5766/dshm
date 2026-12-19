'use strict';
/*
 * DSHM PC（entry / 2in1）登录 shell 环境快照。
 *
 * 【为什么需要】ZCode 在鸿蒙 PC 上启动时会执行一次 `zsh -ilc 'env -0'`，把用户在
 * `.zshenv` / `.zshrc` 里配置的 PATH、`JAVA_HOME`、`DEVECO_*`、Harmonybrew 等变量
 * 带入 Agent Bash 和终端。DSHM 的 Host 进程环境由 ArkTS `buildHostEnv()` 构造，
 * 只有 DSHM 自己的变量与最小 PATH，看不到用户 shell 环境；因此 PC 上的 brew、
 * DevEco CLT 等工具"装着但 PATH 里没有"。
 *
 * 【边界】只在 `DSHM_DEVICE_FORM === 'desktop'` 执行。手机 / 平板不调用、不读快照、
 * 不修改任何环境变量。捕获时只按白名单挑变量，绝不把用户环境的密钥类变量写入
 * 快照或日志；DSHM_* / DSH_* 与 HOME/USER/SHELL/PWD 等由宿主保护的变量不允许被覆盖。
 *
 * 【回退】捕获失败（shell 不存在、超时、退出码非 0）时读取上一次成功的快照继续用，
 * 并在状态里写明回退原因；没有快照则保持现有进程环境不变。
 */

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SNAPSHOT_VERSION = 1;
const SNAPSHOT_FILENAME = 'pc-shell-env.json';

/**
 * 登录环境合并白名单：只收工具链相关、非凭据的变量。
 * 不收 KEY / PASSWORD / SECRET / TOKEN 类名字，也不收 HOME 等宿主保护变量。
 */
const ALLOWED_ENV_KEYS = Object.freeze([
  'PATH',
  'JAVA_HOME',
  'DEVECO_HOME',
  'DEVECO_CLI_CLT_PATH',
  'COMMAND_LINE_TOOL_PATH',
  'DEVECO_SDK_HOME',
  'OHOS_SDK_HOME',
  'OHOS_BASE_SDK_HOME',
  'DEVECO_NODE',
  'DEVECO_CLI',
  'NODE_HOME',
  'NVM_DIR',
  'HARMONYBREW_PREFIX',
  'HOMEBREW_PREFIX',
  'HOMEBREW_CELLAR',
  'HOMEBREW_REPOSITORY',
  'HOMEBREW_BREW_FILE',
  'HOMEBREW_NO_AUTO_UPDATE',
  'LANG',
  'LC_ALL',
  'LC_CTYPE',
  'TZ',
]);
const ALLOWED_SET = new Set(ALLOWED_ENV_KEYS);

const PROTECTED_KEYS = new Set([
  'HOME', 'USER', 'LOGNAME', 'SHELL', 'PWD', 'OLDPWD', 'SHLVL', '_',
]);

function isDesktopForm(env) {
  return String((env && env.DSHM_DEVICE_FORM) || '').trim().toLowerCase() === 'desktop';
}

function isProtectedKey(key) {
  const name = String(key || '');
  return PROTECTED_KEYS.has(name) || name.startsWith('DSHM_') || name.startsWith('DSH_');
}

/** 把 `env -0` 输出解析成键值表（只接受合法的环境变量名）。 */
function parseEnvOutput(text) {
  const out = {};
  for (const entry of String(text || '').split('\0')) {
    const at = entry.indexOf('=');
    if (at <= 0) continue;
    const key = entry.slice(0, at);
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    out[key] = entry.slice(at + 1);
  }
  return out;
}

/** 从完整环境表中只挑白名单变量（空值丢弃；PATH 必须非空才保留）。 */
function pickAllowedEnv(table) {
  const env = {};
  for (const key of ALLOWED_ENV_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(table || {}, key)) continue;
    const value = table[key];
    if (typeof value !== 'string' || value.length === 0) continue;
    if (isProtectedKey(key)) continue;
    env[key] = value;
  }
  return env;
}

/** 合并 PATH：保留 sandbox 内的宿主包装器在最前；其余按用户 shell → 现有路径去重追加。 */
function mergePath(userPath, currentPath, delimiter = ':', preservePrefixes = []) {
  const sep = delimiter || ':';
  const seen = new Set();
  const out = [];
  const add = (value) => {
    const item = String(value || '').trim();
    if (item.length === 0 || seen.has(item)) return;
    seen.add(item);
    out.push(item);
  };
  for (const prefix of preservePrefixes || []) add(prefix);
  for (const item of String(userPath || '').split(sep)) add(item);
  for (const item of String(currentPath || '').split(sep)) add(item);
  return out.join(sep);
}

function sandboxPathPrefixes(currentPath, sandboxHome) {
  const home = String(sandboxHome || '').trim().replace(/\/+$/, '');
  if (home.length === 0) return [];
  return String(currentPath || '').split(':').filter((item) => {
    const value = String(item || '').trim();
    return value === home || value.startsWith(home + '/');
  });
}

function captureLaunchEnv(env, userHome, shell) {
  /*
   * 只把启动 shell 必需的最小变量交给 zsh，不透传 Host 进程里的 DSHM 变量或凭据。
   * HOME 必须是真实用户 home，否则 zsh 不会读取用户的 .zshenv / .zshrc。
   */
  const base = {
    HOME: userHome,
    USER: String(env.USER || env.LOGNAME || 'sol'),
    LOGNAME: String(env.LOGNAME || env.USER || 'sol'),
    SHELL: shell,
    TERM: 'dumb',
    PATH: String(env.PATH || '/usr/local/bin:/usr/bin:/bin:/system/bin:/vendor/bin'),
  };
  if (typeof env.LANG === 'string' && env.LANG.length > 0) base.LANG = env.LANG;
  return base;
}

/**
 * 执行一次登录 shell 环境捕获。
 * 命令输出前加标记，避免 `.zshrc` 的欢迎文字污染 `env -0` 的第一项。
 */
function captureLoginShellEnv(options = {}) {
  const env = options.env || process.env;
  const shell = String(options.shell || '/usr/bin/zsh');
  const userHome = String(options.userHome || '').trim();
  if (userHome.length === 0) {
    return { ok: false, shell, error: 'userHome 为空，无法读取用户 .zshenv/.zshrc' };
  }
  const timeout = Number.isFinite(options.timeoutMs) ? Math.max(500, Math.floor(options.timeoutMs)) : 8000;
  const launchEnv = captureLaunchEnv(env, userHome, shell);
  let result;
  try {
    result = spawnSync(shell, ['-ilc', 'printf "__DSHM_SHELL_ENV_BEGIN__\\n"; env -0'], {
      encoding: 'utf8',
      maxBuffer: 4 * 1024 * 1024,
      timeout,
      env: launchEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (e) {
    return { ok: false, shell, error: `启动 ${shell} 失败：${e && e.message ? e.message : e}` };
  }
  if (result.error) {
    const code = result.error.code || 'ERROR';
    return { ok: false, shell, error: `启动 ${shell} 失败（${code}）：${String(result.error.message || '').slice(0, 160)}` };
  }
  if (result.signal) {
    return { ok: false, shell, error: `${shell} 被信号中断（${result.signal}）` };
  }
  if (result.status !== 0) {
    return {
      ok: false, shell,
      error: `${shell} 退出码 ${result.status}：${String(result.stderr || '').trim().slice(0, 160)}`,
    };
  }
  const stdout = String(result.stdout || '');
  const marker = '__DSHM_SHELL_ENV_BEGIN__\n';
  const markerAt = stdout.lastIndexOf(marker);
  const payload = markerAt >= 0 ? stdout.slice(markerAt + marker.length) : stdout;
  const picked = pickAllowedEnv(parseEnvOutput(payload));
  if (typeof picked.PATH !== 'string' || picked.PATH.length === 0) {
    return { ok: false, shell, error: `${shell} 环境输出缺少 PATH` };
  }
  return {
    ok: true,
    version: SNAPSHOT_VERSION,
    shell,
    userHome,
    capturedAt: new Date().toISOString(),
    keys: Object.keys(picked).sort(),
    env: picked,
  };
}

function snapshotFilePath(home) {
  const dir = String(home || '').trim();
  return dir.length > 0 ? path.join(dir, SNAPSHOT_FILENAME) : '';
}

function writeSnapshot(file, snapshot) {
  if (!file) return { ok: false, error: '快照路径为空' };
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(snapshot, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
    try { fs.chmodSync(tmp, 0o600); } catch { /* 沙箱/文件系统不支持 chmod 时保持可写 */ }
    fs.renameSync(tmp, file);
    return { ok: true, file };
  } catch (e) {
    return { ok: false, error: String(e && e.message ? e.message : e) };
  }
}

function readSnapshot(file) {
  if (!file) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || parsed.version !== SNAPSHOT_VERSION) return null;
    if (!parsed.env || typeof parsed.env !== 'object') return null;
    const env = pickAllowedEnv(parsed.env);
    if (typeof env.PATH !== 'string' || env.PATH.length === 0) return null;
    return {
      ok: true,
      version: SNAPSHOT_VERSION,
      shell: typeof parsed.shell === 'string' ? parsed.shell : '',
      userHome: typeof parsed.userHome === 'string' ? parsed.userHome : '',
      capturedAt: typeof parsed.capturedAt === 'string' ? parsed.capturedAt : '',
      keys: Object.keys(env).sort(),
      env,
    };
  } catch {
    return null;
  }
}

function snapshotSummary(snapshot) {
  if (!snapshot) return null;
  return {
    ok: snapshot.ok === true,
    shell: snapshot.shell || '',
    userHome: snapshot.userHome || '',
    capturedAt: snapshot.capturedAt || '',
    keys: Array.isArray(snapshot.keys) ? snapshot.keys.slice() : Object.keys(snapshot.env || {}).sort(),
    pathEntries: String((snapshot.env && snapshot.env.PATH) || '').split(':').filter(Boolean),
  };
}

/** 把快照合并进 env；返回 applied / skipped，不修改 HOME、USER 或 DSHM_* / DSH_*。 */
function applySnapshot(env, snapshot, options = {}) {
  const applied = [];
  const skipped = [];
  if (!env || !snapshot || !snapshot.env) return { applied, skipped };
  const delimiter = options.delimiter || path.delimiter || ':';
  const sandboxHome = options.sandboxHome || env.DSHM_SANDBOX_HOME || '';
  for (const key of ALLOWED_ENV_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(snapshot.env, key)) continue;
    const value = snapshot.env[key];
    if (typeof value !== 'string' || value.length === 0 || isProtectedKey(key)) {
      skipped.push(key);
      continue;
    }
    if (key === 'PATH') {
      const preserve = sandboxPathPrefixes(env.PATH || '', sandboxHome);
      const next = mergePath(value, env.PATH || '', delimiter, preserve);
      if (next.length > 0) {
        env.PATH = next;
        applied.push(key);
      }
      continue;
    }
    env[key] = value;
    applied.push(key);
  }
  return { applied, skipped };
}

function refreshPcShellEnv(options = {}) {
  const env = options.env || process.env;
  if (!isDesktopForm(env)) {
    return { ok: false, skipped: true, reason: 'desktop only', applied: [], skippedKeys: [], snapshot: null };
  }
  const home = String(options.home || env.DSHM_HOME || '').trim();
  const userHome = String(options.userHome || '').trim();
  const shell = String(options.shell || env.DSHM_USER_SHELL || '/usr/bin/zsh');
  const file = snapshotFilePath(home);
  const captured = captureLoginShellEnv({ env, shell, userHome, timeoutMs: options.timeoutMs });
  let snapshot = captured;
  let source = 'live';
  let error = '';
  if (!captured.ok) {
    error = captured.error || '捕获失败';
    const cached = readSnapshot(file);
    if (cached) {
      snapshot = cached;
      source = 'cache';
    } else {
      return {
        ok: false,
        skipped: false,
        source: 'none',
        error,
        applied: [],
        skippedKeys: [],
        snapshot: null,
      };
    }
  }
  if (source === 'live' && file.length > 0) {
    const written = writeSnapshot(file, snapshot);
    if (!written.ok) {
      // 快照写盘失败不影响本次合并；下次启动会重新捕获。
      if (typeof options.diag === 'function') options.diag(`PC shell env：快照写入失败（忽略）：${written.error}`);
    }
  }
  const merged = applySnapshot(env, snapshot, {
    sandboxHome: env.DSHM_SANDBOX_HOME || options.sandboxHome || '',
  });
  return {
    ok: true,
    skipped: false,
    source,
    error: error || undefined,
    applied: merged.applied,
    skippedKeys: merged.skipped,
    snapshot: snapshotSummary(snapshot),
  };
}

module.exports = {
  ALLOWED_ENV_KEYS,
  SNAPSHOT_FILENAME,
  SNAPSHOT_VERSION,
  applySnapshot,
  captureLoginShellEnv,
  isDesktopForm,
  mergePath,
  parseEnvOutput,
  pickAllowedEnv,
  readSnapshot,
  refreshPcShellEnv,
  snapshotFilePath,
  snapshotSummary,
  writeSnapshot,
};
