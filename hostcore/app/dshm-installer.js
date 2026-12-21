'use strict';
/**
 * DSHM 进程内插件安装器（D26 运行时安装通道，2026-09-21）。
 *
 * 【解决什么】端侧没有 pnpm/npm/git（E86 硬边界：上游 `dsh plugin add` =
 * spawnSync("pnpm")，第一步就 ENOENT），也没有独立 node 可执行文件跑它们
 * （Node 以 libnode.so 形式嵌入，D6 E15）⇒ web/CLI 的所有安装路径在端侧
 * 都是死路。本模块把「安装」拉回进程内：
 *   spec 解析 → HTTPS 拉 tarball → 纯 JS gunzip + ustar 解包 →
 *   profile node_modules 落位 → package.json merge → 用户插件行追加（E91）
 *
 * 【触发方式】不由本模块决定：hostcore/app/main.js 轮询
 * `$DSH_HOME/install-queue/*.req`（spec 文本文件），调 installSpec(spec)，
 * 结果写回同目录 `<id>.done` / `<id>.fail`（JSON）。写 .req 的一侧可以是
 * ArkUI 设置页（SettingsPlugins 的安装区块）或模型（skill：ohos-plugin-install）。
 *
 * 【spec 支持范围】与上游 dsh-plugin-manager 的 install-spec 三形态对齐：
 *   1. npm 包名（`<name>` / `<name>@<version>` / `@scope/name`）
 *   2. git URL（https://github.com/o/r(.git) / git@github.com:o/r.git）
 *   3. hosted repo URL（github.com/o/r，#branch 可选）
 * 其它 git host 不支持（如实报错，不猜）。
 *
 * 【GitHub 仓库不一定装得上（2026-09-30 用户报"插件入口给 github 地址装不上"）】
 * GitHub 源形态有两类失败，**都不是"装不上"而是"装不对"**（codeload 是可达的，只是慢，
 * 见下）：
 *   ① **monorepo**：根目录只有子目录，每个子包各有一份 package.json（如
 *      `Small-tailqwq/dsh-deep-whale/{maid-atelier,orca-link,skin-manager}/`）。
 *      这类必须由 spec 指明子目录——`&path:/<子目录>`、`?path=<子目录>`、
 *      `#path:/<子目录>` 三种写法都认（最后一种是各仓库自带 INSTALL.md 的写法）；
 *      没指明就如实报错，并告诉用户该往地址后面补什么。
 *   ② **源码树缺构建产物**：根目录有 package.json，但 `main`/`exports` 指向的文件
 *      是由 `npm run build` 生成的、**只随 npm 发布物**存在（如 `dsh-market/dsh-market`
 *      的 `lib/`，`files` 里列着 `lib` 而仓库里没有）。端侧没有 pnpm/tsc（见上），
 *      源码树装下来也起不来 ⇒ 落位校验必然失败。处置见 `repositoryMatchesRequest`
 *      ＋ installSpecInner 里的 githubFallback 一段（改用 registry 上的同名 npm 包）。
 * 判据写在这里，免得下一个人重新发明。
 *
 * 【2026-10-14 订正：codeload 直连"能通"但**慢到不能用**】上一行原文写的是"实测 codeload
 * 直连可用"，那句只验了"拉得下来"、没量速度，结果被当成了"网络没问题"的依据。真机重测：
 * 同一个 4.6MB tarball，直连 **2m39s**、经 `gh-proxy.com`（已有的出网镜像）**16.65s**，
 * 解压后逐字节一致；皮肤市场一次安装要下两遍，直连合计 ~131s。所以下载点（fetchBuffer）
 * 现在过 `mirrorUrlFor()` 这一跳 —— 判据**单份**在 `fetch-shim.js`（那里同时管着
 * `globalThis.fetch` 那条路），本文件不再自己维护第二张镜像表。
 *
 * 【为什么纯 JS 解 tar 而不 spawn busybox tar】busybox 副本虽有 tar 能力，
 * 但 spawn 在端侧始终带平台级不确定性（执行位/权限策略），而 tgz =
 * gzip(ustar)，node:zlib.gunzipSync + 512 字节头解析是零依赖的确定性路径。
 * 沙箱禁止 symlink（真机探针 13900012）：tar 里的 symlink 条目如实跳过并
 * 在结果里列出，不让安装静默残缺。
 *
 * 【依赖递归的边界】只递归 dependencies（devDependencies/peerDependencies
 * 不装，optionalDependencies 尽力装失败不阻断），深度 ≤3，同名单轮去重、
 * 已存在（node_modules 里有 package.json）跳过。版本选择用简化 semver
 * （^ ~ 精确 * latest >=），足够覆盖 dsh 插件生态的常规写法。
 */

const fs = require('node:fs');
const { checkOverlayText } = require('./dshm-yaml-guard.cjs');
const path = require('node:path');
const https = require('node:https');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
// 与启动期预检（composeUserRows/sanitizeDependencies）同判据的入口检查——
// 两边判据不一致就是"装完即被拒拼/隔离"的配方（真机实证见 installSpecInner 落位校验注释）。
const { userRowLoadable, userRowDependencyLoadable } = require('./dshm-user-rows.js');
// 出网镜像改写（**单份判据**在 fetch-shim.js）：本文件用 node:https 直连下载，
// 走不到 fetch 垫片那处改写 ⇒ 下载点必须显式过这一跳（原因与实测数字见文件头注）。
const { mirrorUrlFor } = require('./fetch-shim.js');

/** 默认 registry：npmmirror（大陆 CDN，完整 npm 镜像）；可在 <homeDir>/installer.json 覆盖。 */
const DEFAULT_REGISTRY = 'https://registry.npmmirror.com';
/** 依赖递归最大深度（顶层为 0）。 */
const MAX_DEPTH = 3;
/** Claude Code 子智能体在 OpenHarmony 上改用的纯 JS CLI（官方 native package 是 Linux Bun 二进制，在 OHOS 会 SIGABRT）。 */
const CLAUDE_SUBAGENT_PACKAGE = '@deepseek-ai/dsh-subagent-claude-code';
const CLAUDE_CODE_PACKAGE = '@anthropic-ai/claude-code';
const CLAUDE_CODE_JS_VERSION = '2.1.112';
/** 单包下载超时（ms）。 */
const FETCH_TIMEOUT_MS = 30000;
/**
 * monorepo 自动下探的最大层数（相对仓库根、不含根自身）。
 * 2 层是实测覆盖：`dsh-deep-whale/{maid-atelier,orca-link,skin-manager}/` 都在第 1 层；
 * 再深（packages/foo/bar）属于"要用户明说"的那一类，不猜。
 */
const MONOREPO_SCAN_DEPTH = 2;

// ── 皮肤市场「展示名 → 真实安装 spec」映射 ───────────────────────────────
// 真机实证 2026-09-24：dsh-skin-market 的目录里用 `@dsh-external/dsh-client-ui-skin-*`
// 当展示名，但真实发布到 npm 的包名是作者自己的 scope（如 @smalltailqwq/…），也有的是
// 独立 GitHub 仓库（如 Ewnscat-ya/dsh-client-ui-skin-denia）。展示名在 registry 上
// 查无此包 → 市场的"下载并检查安装包"（pnpm view）就 exit 1，其实与 dsh 版本无关。
// 这里把已知展示名映射到真实安装 spec（npm 真实包名 / github: 源），view 与 install
// 都在 resolveSpec 前先做改写，让市场里的皮肤能真正装上。未知 spec 原样透传。
const SKIN_ALIAS_MAP = {
  '@dsh-external/dsh-client-ui-skin-orca-link': '@smalltailqwq/dsh-client-ui-skin-orca-link',
  '@dsh-external/dsh-client-ui-skin-maid-atelier': '@smalltailqwq/dsh-client-ui-skin-maid-atelier',
  '@dsh-external/dsh-client-ui-skin-dusia': 'github:Ewnscat-ya/dsh-client-ui-skin-denia',
  '@dsh-external/dsh-client-ui-skin-denia': 'github:Ewnscat-ya/dsh-client-ui-skin-denia',
};

/** 把展示名改写为真实安装 spec；无匹配则原样返回。 */
function dshmSkinAlias(spec) {
  const s = (spec || '').trim();
  return typeof s === 'string' ? (Object.prototype.hasOwnProperty.call(SKIN_ALIAS_MAP, s) ? SKIN_ALIAS_MAP[s] : s) : s;
}

// ── HTTP（node:https，手动跟随重定向）──────────────────────────────────

function httpGet(urlStr, redirectsLeft) {
  return new Promise((resolve, reject) => {
    const req = https.get(urlStr, {
      headers: { 'user-agent': 'dshm-installer/1 (+dsh-host)' },
      timeout: FETCH_TIMEOUT_MS,
    }, (res) => {
      const code = res.statusCode || 0;
      if (code >= 300 && code < 400 && res.headers.location) {
        res.resume();
        if (redirectsLeft <= 0) {
          reject(new Error('重定向次数过多：' + urlStr));
          return;
        }
        let next = '';
        try {
          next = new URL(res.headers.location, urlStr).toString();
        } catch (e) {
          reject(new Error('重定向地址非法：' + res.headers.location));
          return;
        }
        httpGet(next, redirectsLeft - 1).then(resolve, reject);
        return;
      }
      if (code !== 200) {
        res.resume();
        // 文案必须带上原因短语：上游 classifyInstallFailure（install-failure.js 的
        // LOG_KINDS：/ERR_PNPM_FETCH_404|\bE404\b|404 Not Found|Not Found - GET/）
        // 就是靠 `404 Not Found` 这类形态把失败判成 not-found 的。只写 `HTTP 404：`
        // 会掉进 unknown ⇒ 用户看到的是通用文案而不是"未找到相关插件"。
        const statusText = res.statusMessage || (code === 404 ? 'Not Found' : '');
        reject(new Error('HTTP ' + code + (statusText ? ' ' + statusText : '') + '：' + urlStr));
        return;
      }
      resolve(res);
    });
    req.on('timeout', () => {
      req.destroy(new Error('请求超时（' + FETCH_TIMEOUT_MS + 'ms）：' + urlStr));
    });
    req.on('error', reject);
  });
}

/*
 * 进程内下载缓存（2026-10-14）。
 *
 * 【为什么需要】市场装一个包会对**同一个 URL** 下两遍：市场的 CLI 链路先做
 * `prefetch()` 隔离预取（`--dir <临时目录>`，见 dshm-market-bridge 的
 * targetDirFromArgv），再对 live profile 正式落位 —— 两跳都落到这个函数。
 * 真机实测（+dshm.49 前的口径）：皮肤 tarball 直连 ~48s / 镜像 ~18s，
 * 一次安装合计 ~131s / ~36s；第二遍纯属重复字节。
 *
 * 【为什么是上限而不是"全缓存"】宿主是内存敏感进程（历史上被 VM 撑爆过），
 * 所以只留最近几次、且总字节封顶；过期即丢，命中即刷新（LRU）。
 */
const DOWNLOAD_CACHE_TTL_MS = 120000;
const DOWNLOAD_CACHE_MAX_BYTES = 32 * 1024 * 1024;
const DOWNLOAD_CACHE_MAX_ITEMS = 8;
const downloadCache = new Map(); // url -> { at: number, buf: Buffer }
let downloadCacheBytes = 0;

function downloadCacheGet(url) {
  const hit = downloadCache.get(url);
  if (hit === undefined) {
    return null;
  }
  if (Date.now() - hit.at > DOWNLOAD_CACHE_TTL_MS) {
    downloadCache.delete(url);
    downloadCacheBytes -= hit.buf.length;
    return null;
  }
  downloadCache.delete(url);
  downloadCache.set(url, hit); // 重排到队尾（LRU）
  // 打一行：这是"同一个包为什么第二次装得快"的唯一直接证据（真机日志里据此分辨
  // 「走了缓存」与「又下了一遍」——两者在用户那里长得一模一样，都是转圈）。
  console.error(`DSHM 下载缓存命中（${hit.buf.length} B，${Math.round((Date.now() - hit.at) / 1000)} s 前下的同上一个 URL）：${url}`);
  return hit.buf;
}

function downloadCachePut(url, buf) {
  if (buf.length > DOWNLOAD_CACHE_MAX_BYTES) {
    return; // 单条就超上限（不该发生）：宁可不下缓存，也不把内存顶起来
  }
  const old = downloadCache.get(url);
  if (old !== undefined) {
    downloadCache.delete(url);
    downloadCacheBytes -= old.buf.length;
  }
  downloadCache.set(url, { at: Date.now(), buf });
  downloadCacheBytes += buf.length;
  while (downloadCache.size > DOWNLOAD_CACHE_MAX_ITEMS || downloadCacheBytes > DOWNLOAD_CACHE_MAX_BYTES) {
    const oldest = downloadCache.keys().next();
    if (oldest.done === true) {
      break;
    }
    const drop = downloadCache.get(oldest.value);
    downloadCache.delete(oldest.value);
    downloadCacheBytes -= drop.buf.length;
  }
}

/**
 * 校验 npm tarball 的完整性（SRI `sha512-…` / `sha1-…`，或旧的 `shasum` 十六进制）。
 *
 * 【为什么必须做（2026-10-29）】npm 客户端装包时会按 `dist.integrity` 校验；本仓的
 * 端侧进程内安装通道此前**只保留 tarball 地址**，下载后直接解包落位 ⇒ registry 镜像、
 * CDN、重定向或被污染的本地缓存给什么就装什么，只要"入口文件在"就算成功。
 * 这条通道装的是要进宿主进程执行的插件，完整性不该只靠 TLS。
 *
 * 【判据】优先 `integrity`（可多段，空格分隔，取任一 supported 算法命中即过）；
 * 没有 integrity 时退回 `shasum`（sha1 十六进制）。两者都没有 ⇒ **拒绝安装**并点名
 * 原因，而不是静默放行 —— 宁可不装，也不装一个来路不明的包（与"半残包宁可不装"同口径）。
 *
 * @param buf 下载到的 tarball 字节
 * @param spec `{ name, version, integrity, shasum }`（`resolveSpec` 的 npm 形态）
 * @returns '' = 通过；否则为可读的失败原因
 */
function verifyTarballIntegrity(buf, spec) {
  const integrity = typeof spec.integrity === 'string' ? spec.integrity.trim() : '';
  const shasum = typeof spec.shasum === 'string' ? spec.shasum.trim().toLowerCase() : '';
  const label = `${spec.name}@${spec.version}`;
  const algos = { sha512: 'sha512', sha384: 'sha384', sha256: 'sha256', sha1: 'sha1' };
  if (integrity.length > 0) {
    const supported = [];
    for (const part of integrity.split(/\s+/)) {
      const m = /^([a-z0-9]+)-([A-Za-z0-9+/=]+)(?:\?.*)?$/.exec(part);
      if (m && algos[m[1]] !== undefined) {
        supported.push({ algo: m[1], digest: m[2] });
      }
    }
    /*
     * 【"读不懂"≠"被篡改"】registry 未来可能声明我们没实现的算法（例如 blake3）。
     * 这种情况按**不可判**处理：退到 `shasum`（若 registry 给了），两者都不可判才拒绝。
     * 反过来，"支持的算法一个都没命中"是**确定的不符**，必须判红。
     */
    if (supported.length > 0) {
      for (const { algo, digest } of supported) {
        const actual = crypto.createHash(algos[algo]).update(buf).digest('base64');
        if (actual === digest) {
          return '';
        }
      }
      return `${label} 的 tarball 与 registry 声明的 integrity 不符（算法 ${supported.map((x) => x.algo).join('/')}）`;
    }
    // 走到这里：integrity 存在但一段 supported 都没有 ⇒ 当作不可判，继续看 shasum
  }
  if (shasum.length > 0) {
    const actual = crypto.createHash('sha1').update(buf).digest('hex');
    if (actual === shasum) {
      return '';
    }
    return `${label} 的 tarball 与 registry 声明的 shasum 不符`;
  }
  if (integrity.length > 0) {
    /*
     * registry 声明了 integrity，但其中**没有我们能算的算法**，且没给 shasum。
     * 这是"我们读不懂"，不是"包被篡改" ⇒ 不误杀：放行并在日志里留一行，
     * 将来新增算法时能一眼看到"这台设备认不出这种 integrity"。
     * （对照：**两者都没有**才算"无据可依"，直接拒绝 —— 见下一行。）
     */
    console.error(`DSHM-INTEGRITY ${label} 的 integrity 只含不支持的算法（${integrity.slice(0, 60)}），`
      + '本端无法校验：按不可判放行');
    return '';
  }
  return `${label} 的 registry 元数据里没有 integrity/shasum，无法校验 tarball 完整性（已拒绝安装）`;
}

async function fetchBuffer(urlStr) {
  const cached = downloadCacheGet(urlStr);
  if (cached !== null) {
    return cached;
  }
  const grab = async (u) => {
    const res = await httpGet(u, 5);
    const chunks = [];
    for await (const c of res) {
      chunks.push(c);
    }
    return Buffer.concat(chunks);
  };
  // 下载地址过镜像（表外主机原样返回，registry 那两条链不受影响）。
  const url = mirrorUrlFor(urlStr);
  let buf = null;
  try {
    buf = await grab(url);
  } catch (error) {
    const message = String(error && error.message ? error.message : error);
    if (url === urlStr) {
      throw new Error(message);
    }
    /*
     * 【镜像失败必须回退直连】（2026-10-14 本机实测）
     *
     * 镜像会按出口 IP 拦人：同一时刻 `https://gh-proxy.com/https://codeload…`
     * 回 `403 Access to this resource is forbidden.`（37 字节，raw 与 codeload 一样），
     * 而 `https://codeload.github.com/...` 直连 200 —— 硬改写会把"能通但慢"
     * 变成"直接装不上"。所以镜像只当**加速**：它给的任何失败（连接层 / 4xx / 5xx）
     * 都退回原地址重下一次；直连的失败才是真失败（`404 Not Found` 那类文案
     * 也就仍然是上游给的，不受镜像杂音污染）。
     */
    console.error(`DSHM-MIRROR 镜像下载失败（${message}），回退直连：${urlStr}`);
    buf = await grab(urlStr);
  }
  downloadCachePut(urlStr, buf);
  return buf;
}

async function fetchJson(urlStr) {
  const buf = await fetchBuffer(urlStr);
  return JSON.parse(buf.toString('utf8'));
}

// ── tar.gz 解包：**单份实现**在 hostcore/app/tar-gz.cjs ──────────────────
//
// 【2026-10-07 合并】本文件原有一份私有的 ustar 解包（只支持 ustar + GNU
// longname，PAX 头直接跳过）。工具链解包（CPython stdlib 25MB tar.gz）在手机 /
// 平板档必须走进程内解包（本档不能 spawn，见 docs/104），于是把 walker 抽成共享
// 模块，两边**不存在第二份解析逻辑**。本文件保留同名同步入口 `extractTar`。
const tarGz = require('./tar-gz.cjs');

/**
 * 解 npm tarball（ustar / GNU / PAX）到 destDir，返回 { written, skipped }。
 * 【与旧实现的三条语义逐字对齐】① 剥 `package/` 根前缀；② 路径含 `..` 段或为绝对
 * 路径 ⇒ **抛出**（tar-slip 防护，不静默跳过）；③ symlink/hardlink 不建链
 * （沙箱禁 link，真机探针 13900012）⇒ 如实跳过并报告。
 * 【唯一的行为变化】PAX `path=` 现在会被采纳 ⇒ 超长路径（≥100 字符）**落到正确位置**，
 * 而不是落在被截断的 ustar 名字上（旧实现忽略 PAX 头）。这是修正，不是回退。
 */
function extractTar(tarBuf, destDir) {
  return tarGz.extractTar(tarBuf, destDir, { stripPrefixes: ['package'] });
}

// ── 简化 semver（^ ~ 精确 * latest >= <）───────────────────────────────

function parseVersion(v) {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(v);
  if (m === null) {
    return null;
  }
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function cmpVersion(a, b) {
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) {
      return a[i] < b[i] ? -1 : 1;
    }
  }
  return 0;
}

/** 在 versions 键列表里选满足 range 的最高稳定版（跳过 prerelease）。 */
function pickVersion(range, versions, latest) {
  const clean = (range || '').trim();
  if (clean.length === 0 || clean === '*' || clean === 'latest' || clean === 'x') {
    return latest || versions[versions.length - 1] || null;
  }
  let m = /^([\^~]?)(\d+)(?:\.(\d+)?)?(?:\.(\d+)?)?$/.exec(clean);
  if (m !== null) {
    const kind = m[1];
    const maj = Number(m[2]);
    const min = m[3] !== undefined ? Number(m[3]) : null;
    const pat = m[4] !== undefined ? Number(m[4]) : null;
    let best = null;
    for (const v of versions) {
      const pv = parseVersion(v);
      if (pv === null) {
        continue;
      }
      if (kind === '^') {
        const upper = maj === 0 ? (min === 0 ? [0, 0, pat === null ? 0 : pat + 1] : [0, min === null ? 1 : min + 1, 0]) : [maj + 1, 0, 0];
        if (cmpVersion(pv, [maj, min === null ? 0 : min, pat === null ? 0 : pat]) >= 0 && cmpVersion(pv, upper) < 0) {
          if (best === null || cmpVersion(pv, best) > 0) {
            best = pv;
          }
        }
      } else if (kind === '~') {
        const upper = [maj, (min === null ? 0 : min) + 1, 0];
        if (cmpVersion(pv, [maj, min === null ? 0 : min, pat === null ? 0 : pat]) >= 0 && cmpVersion(pv, upper) < 0) {
          if (best === null || cmpVersion(pv, best) > 0) {
            best = pv;
          }
        }
      } else {
        // 精确或省略通配：1 / 1.2 / 1.2.3
        if (pv[0] === maj && (min === null || pv[1] === min) && (pat === null || pv[2] === pat)) {
          if (best === null || cmpVersion(pv, best) > 0) {
            best = pv;
          }
        }
      }
    }
    return best === null ? null : best.join('.');
  }
  m = /^>=(\d+\.\d+\.\d+)$/.exec(clean);
  if (m !== null) {
    const floor = parseVersion(m[1]);
    let best = null;
    for (const v of versions) {
      const pv = parseVersion(v);
      if (pv !== null && cmpVersion(pv, floor) >= 0 && (best === null || cmpVersion(pv, best) > 0)) {
        best = pv;
      }
    }
    return best === null ? null : best.join('.');
  }
  // 无法解析的范围：交回 latest（naive，但对 dsh 插件生态的常规写法覆盖足够）
  return latest || null;
}

/**
 * 从 registry 元数据里选目标版本。
 *
 * 【为什么显式版本和 dist-tag 必须先判】npm 的 `dist-tags.latest` 并不保证是最高版本；
 * 例如 `@deepseek-ai/dsh-subagent-codex` 的 latest 长期停在 `0.0.1-rc.1`，而
 * `0.2.1-rc.2` 只在 `next` tag 与 versions 表里。旧逻辑先把 prerelease 全过滤掉，
 * 再用简化 semver 解析 `0.2.1-rc.2`；解析失败后错误回退 latest，导致显式请求
 * `@0.2.1-rc.2` 实际下载 `0.0.1-rc.1`。
 *
 * 判据顺序：
 *   1. range 精确命中 versions 键 ⇒ 原样返回（含 prerelease）；
 *   2. range 命中 dist-tags（latest / next / alpha…）⇒ 返回 tag 指向版本；
 *   3. 其余范围（^ / ~ / 精确稳定版 / *）才进入稳定版选择。
 */
function selectRegistryVersion(range, allVersions, distTags) {
  const versions = Array.isArray(allVersions) ? allVersions.slice() : [];
  const tags = distTags !== null && typeof distTags === 'object' ? distTags : {};
  const clean = String(range || '').trim();
  if (clean.length > 0 && versions.includes(clean)) {
    return clean;
  }
  if (clean.length > 0 && Object.prototype.hasOwnProperty.call(tags, clean)
    && typeof tags[clean] === 'string' && tags[clean].length > 0) {
    return tags[clean];
  }
  const stable = versions.filter((v) => !v.includes('-')).sort(cmpVersionByKey);
  return pickVersion(clean, stable, typeof tags.latest === 'string' ? tags.latest : null);
}

// ── spec 解析（npm 包名 / GitHub 三形态）───────────────────────────────

/**
 * 解析 GitHub 形态的安装 spec，含 **monorepo 子目录**（`&path:`）。
 *
 * 【为什么要有 subpath（2026-09-25 报告 5 §2.1）】皮肤市场里有 36/302 个皮肤是
 * 「一个仓库放多个皮肤、每个皮肤各占一个子目录」（如
 * `Small-tailqwq/dsh-deep-whale` 下的 `maid-atelier/`、`orca-link/`）。市场给这类
 * 皮肤发的 spec 形如：
 *     github:Small-tailqwq/dsh-deep-whale#<commit>&path:/maid-atelier
 * 旧实现**先按 `#` 切分**，于是 `&path:/maid-atelier` 被当成 ref 的一部分 ⇒
 * codeload URL 变成 `…/tar.gz/<commit>&path:/maid-atelier` ⇒ **HTTP 404**（真机原文）。
 *
 * 【修正切分顺序】必须先切 `&path:`、再切 `#`，且**两种先后顺序都要兼容**
 * （市场数据里两种都出现过）。所以不靠"按位置切"，而是各自用正则从整串里**摘出来**：
 *   · `&path:<值>` 或 `?path=<值>`：取到第一个分隔符（`#`/`&`/`?`/空白）为止；
 *   · `#<ref>`：取 `#` 之后到下一个 `&`/`?` 为止。
 * 摘完之后剩下的才是 owner/repo 主体。
 *
 * @returns `{kind, owner, repo, ref, subpath}`；subpath 为空串表示"整仓库即包"。
 */
function parseGitHub(spec) {
  let s = (spec || '').trim();
  let branch = '';
  let subpath = '';
  /*
   * 先摘 path（三种拼法都认）。
   * `[^#&?\s]*` 而不是 `.*`：值到下一个分隔符为止——这样 `#commit&path:/x` 与
   * `&path:/x#commit` 两种顺序都能正确切出。
   *
   * 【`#path:` 也必须认（2026-09-30）】上游仓库自带的 INSTALL.md 写的是
   * `github:o/r#path:/sub`（pnpm github 简写的子目录形态，如
   * `Small-tailqwq/dsh-deep-whale` 的 INSTALL.md）。旧正则只认 `&path:` / `?path=`，
   * 于是 `#path:/sub` 整段被当成 **ref** ⇒ codeload URL 变成 `…/tar.gz/path:/sub`
   * ⇒ **HTTP 404**：用户照着仓库文档抄也装不上，且报错与"仓库不存在"无从区分。
   * 之所以敢收 `#path:`：git ref 名不含 `:`（`refs` 的禁字符集），
   * 故 `#path[:=]` 不会误吞真分支/真 tag 名。
   */
  const pathMatch = /[&?#]path[:=]([^#&?\s]*)/.exec(s);
  if (pathMatch !== null) {
    subpath = pathMatch[1].trim();
    s = s.slice(0, pathMatch.index) + s.slice(pathMatch.index + pathMatch[0].length);
  }
  // 再摘 ref（`#` 之后到下一个分隔符为止）。
  const hashAt = s.indexOf('#');
  if (hashAt >= 0) {
    const rest = s.slice(hashAt + 1);
    const stop = rest.search(/[&?\s]/);
    branch = (stop >= 0 ? rest.slice(0, stop) : rest).trim();
    s = s.slice(0, hashAt) + (stop >= 0 ? rest.slice(stop) : '');
  }
  s = s.trim();
  // 归一化 subpath：去掉前导 `/` 与 `./`，去掉尾部 `/`（后续按 join 用）。
  subpath = subpath.replace(/^\.?\//, '').replace(/\/+$/, '');
  // npm 的 github: 简写（github:owner/repo、github:owner/repo.git）——skin-market
  // 等插件市场传的就是这种。剥掉 github: 前缀后再按 owner/repo 走。
  const githubPrefix = /^github:/.test(s) && !/^github:\//.test(s);
  if (githubPrefix) {
    s = s.slice('github:'.length);
  }
  /*
   * 【GitHub 页面地址归一化（2026-10-13，用户报"插件入口给 github 地址装不上"）】
   * 手打 `owner/repo` 的是少数；多数人是从浏览器**地址栏**复制，而地址栏给的常常不是仓库名
   * 而是页面路径：看分支/子目录是 `/tree/<ref>[/<sub>]`，看某个文件是 `/blob/<ref>/<file>`，
   * 仓库首页点过 README 页签会带 `?tab=readme-ov-file`。旧实现只认两段式 ⇒
   *   · `/tree/…` 直接落进"无法识别的插件标识"；
   *   · `?tab=…` 更隐蔽：`?` 在旧正则的 `[^/\s#]` 里是合法字符，于是它被并进**仓库名**
   *     （`repo?tab=readme-ov-file`），拼出的 codeload 地址必然 404。
   * 这里先把无用的查询串剥掉，再把页面段折回 `owner/repo[#ref][&path:sub]`。
   */
  {
    // `?path=` 已在上面摘走，剩下的 `?` 只可能是页面参数（？tab= / ?q= / ?plain= …）。
    const queryAt = s.indexOf('?');
    if (queryAt >= 0) {
      s = s.slice(0, queryAt).trim();
    }
    const urlPage = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/\s?#]+)\/([^/\s?#]+?)(?:\.git)?\/(.*)$/i.exec(s);
    const shortPage = (urlPage === null && githubPrefix)
      ? /^([^/\s?#]+)\/([^/\s?#]+?)(?:\.git)?\/(.*)$/.exec(s)
      : null;
    const page = urlPage !== null ? urlPage : shortPage;
    if (page !== null) {
      const segments = page[3].split('/').filter((seg) => seg.length > 0);
      const head = (segments[0] || '').toLowerCase();
      let pageRef = '';
      let pagePath = '';
      if (head === 'tree' || head === 'blob') {
        pageRef = segments[1] || '';
        const tail = segments.slice(2).join('/');
        // `/blob/<ref>/<file>` 指的是文件 ⇒ 取它所在目录（子目录装包要的是目录）
        pagePath = head === 'tree' ? tail : tail.replace(/\/?[^/]*$/, '');
      } else if (head === 'releases' && (segments[1] || '').toLowerCase() === 'tag') {
        // `/releases/tag/v1.2.3`：这一段就是 ref，比 default 分支靠谱。
        pageRef = segments[2] || '';
      }
      // 其余段（issues / pulls / actions / wiki / settings…）都不是仓库名的一部分，丢弃。
      s = 'github.com/' + page[1] + '/' + page[2];
      if (pageRef.length > 0) {
        branch = pageRef;
      }
      if (subpath.length === 0 && pagePath.length > 0) {
        subpath = pagePath;
      }
    }
  }
  let m = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/\s]+)\/([^/\s#]+?)(?:\.git)?\/?$/.exec(s);
  if (m === null) {
    m = /^git@github\.com:([^/\s]+)\/([^/\s#]+?)(?:\.git)?$/.exec(s);
  }
  if (m === null) {
    // owner/repo 简写：非 @ 开头且恰好一段斜杠（@开头是 npm scope）
    m = /^([^@\s/]+)\/([^@\s/]+)$/.exec(s);
  }
  if (m === null) {
    return null;
  }
  return {
    kind: 'github',
    owner: m[1],
    repo: m[2],
    ref: branch.length > 0 ? branch : 'HEAD',
    subpath,
  };
}

function parseNpm(spec) {
  const s = (spec || '').trim();
  /*
   * npm alias：dependentName@npm:realName@version。
   * @openai/codex 的 optionalDependencies 使用这种写法把同一平台包发布到
   * `@openai/codex-linux-arm64` 目录。旧解析器只支持 name@version，导致 alias
   * 依赖无法安装；即便装上，落位也必须使用 alias 名而不是 manifest 内的真名。
   */
  const alias = /^((?:@[^/\s]+\/)?[^@\s/]+)@npm:((?:@[^/\s]+\/)?[^@\s/]+)@([^@\s]+)$/.exec(s);
  if (alias !== null) {
    return { kind: 'npm', aliasName: alias[1], name: alias[2], range: alias[3] };
  }
  if (s.includes('://') || s.includes('@') && s.indexOf('@') === 0 && !/^@[^/\s]+\/[^@\s]+(@[^@\s]+)?$/.test(s)) {
    return null;
  }
  const m = /^((?:@[^/\s]+\/)?[^@\s/]+)(?:@([^@\s]+))?$/.exec(s);
  if (m === null) {
    return null;
  }
  return { kind: 'npm', name: m[1], range: m[2] || '' };
}

/** spec → { kind, tarballUrl, name?, version? }。npm 先查 registry，GitHub 直拼 codeload。 */
async function resolveSpec(spec, registry) {
  spec = dshmSkinAlias(spec); // 皮肤市场展示名 → 真实安装 spec
  const gh = parseGitHub(spec);
  if (gh !== null && spec.includes('/')) {
    return {
      kind: 'github',
      name: gh.owner + '--' + gh.repo, // GitHub 包名在落位时读 tarball 内 package.json 修正
      version: gh.ref,
      tarballUrl: 'https://codeload.github.com/' + gh.owner + '/' + gh.repo + '/tar.gz/' + gh.ref,
      // monorepo 子目录（`&path:`）：调用方据此在解包后进入该子目录取包（报告 5 §2.1）。
      subpath: gh.subpath,
    };
  }
  const np = parseNpm(spec);
  if (np === null) {
    throw new Error('无法识别的插件标识：' + spec
      + '（支持 npm 包名；GitHub 仓库地址或页面地址，如 https://github.com/owner/repo/tree/main；'
      + '以及简写 github:owner/repo#分支&path:/子目录）');
  }
  // npm 元数据查询：优先给到的 registry（默认 npmmirror），查不到则回退官方 npmjs。
  // 皮肤/插件市场传的 `@dsh-external/dsh-client-ui-skin-*` 等 scoped 包部分只在官方
  // registry 发布、npmmirror 未同步（真机实证 2026-09-24：$\@scope 在 npmmirror 404）。
  // 让 npm 分录用双 registry 探测，安装源与 pnpm 默认一致（npmjs）。
  let meta = null;
  const fallbackRegistries = [registry].concat(registry.indexOf('registry.npmjs.org') === -1 ? ['https://registry.npmjs.org'] : []);
  for (const reg of fallbackRegistries) {
    try {
      const cand = await fetchJson(reg.replace(/\/+$/, '') + '/' + encodeURIComponent(np.name));
      if (cand && cand.versions && typeof cand.versions === 'object') {
        meta = cand;
        break;
      }
    } catch (e) {
      // 该 registry 404/网络失败：试下一个
    }
  }
  if (meta === null) {
    throw new Error('registry 元数据异常：' + np.name);
  }
  const all = Object.keys(meta.versions);
  const distTags = meta['dist-tags'] || {};
  const version = selectRegistryVersion(np.range, all, distTags);
  if (version === null) {
    throw new Error('registry 上找不到满足「' + np.range + '」的版本：' + np.name);
  }
  const vMeta = meta.versions[version];
  if (!vMeta || !vMeta.dist || !vMeta.dist.tarball) {
    throw new Error('版本缺 tarball 地址：' + np.name + '@' + version);
  }
  return {
    kind: 'npm',
    name: np.name,
    ...np.aliasName !== undefined ? { aliasName: np.aliasName } : {},
    version,
    tarballUrl: vMeta.dist.tarball,
    /*
     * 【2026-10-29 修：带出 registry 的完整性元数据】
     *
     * 此前只取 `dist.tarball`，**丢掉 `dist.integrity` / `dist.shasum`**，下载后直接
     * gunzip + 落位，只校验"入口文件在"。npm 客户端本身会按 SRI 校验 tarball；
     * 我们这条进程内安装通道不校验，等于把"包内容正确"完全托付给传输层
     * （registry 镜像 / CDN / 重定向 / 本地中间缓存任意一环）。
     * 现在把两个字段一起带出去，由 `verifyTarballIntegrity()` 在解包**之前**判死。
     */
    integrity: typeof vMeta.dist.integrity === 'string' ? vMeta.dist.integrity : '',
    shasum: typeof vMeta.dist.shasum === 'string' ? vMeta.dist.shasum : '',
  };
}

function cmpVersionByKey(a, b) {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (pa === null) {
    return 1;
  }
  if (pb === null) {
    return -1;
  }
  return cmpVersion(pa, pb);
}

/**
 * optionalDependency 是否适用于当前 openharmony/arm64 设备。
 * 只过滤包名里明确带平台/架构后缀的 optional 依赖，未知形态仍按“尽力安装”处理。
 */
function optionalDependencyApplies(depName) {
  const name = String(depName || '').toLowerCase();
  /*
   * 带平台/架构后缀的 optionalDependency 是原生资产包：npm 上的 linux-* 是给
   * GNU/Linux（含 glibc / musl 两套 loader）的，OpenHarmony 虽同为 musl 但 ABI
   * 与 loader/系统调用不同，不能当 linux 包直接执行。这里只接受显式标明
   * openharmony-arm64 的包，其余平台资产一律跳过（optional 语义本就允许缺失）。
   * 例如 @anthropic-ai/claude-agent-sdk-linux-arm64(-musl)、@img/sharp-linux-*
   * 在端侧都不下载，Claude 子智能体改用纯 JS cli.js。
   */
  const platform = /(?:^|[-_/])(openharmony|linuxmusl|linux|darwin|win32|android|freebsd)[-_](x64|arm64|ia32|arm|ppc64|s390x)(?:[-_](musl|gnu|glibc))?(?:$|[-_/])/i.exec(name);
  if (platform === null) {
    return true;
  }
  return platform[1].toLowerCase() === 'openharmony' && platform[2].toLowerCase() === 'arm64';
}

/** 把包 manifest 的 dependencies / 适配后的 optionalDependencies 追加到安装队列。 */
function enqueuePackageDependencies(queue, pkgMeta, depth, parentJob) {
  if (depth >= MAX_DEPTH || pkgMeta === null || typeof pkgMeta !== 'object') {
    return;
  }
  const deps = pkgMeta.dependencies || {};
  for (const depName of Object.keys(deps)) {
    queue.push({ spec: depName + '@' + deps[depName], depth: depth + 1 });
  }
  if (parentJob && parentJob.skipOptional === true) {
    return;
  }
  const optional = pkgMeta.optionalDependencies || {};
  for (const depName of Object.keys(optional)) {
    if (optionalDependencyApplies(depName)) {
      queue.push({ spec: depName + '@' + optional[depName], depth: depth + 1 });
    }
  }
}

// ── profile 落位（node_modules / package.json / 用户行）───────────────

function readJsonSafe(p) {
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (e) {
    return null;
  }
}

function ensureProfileDirs(profileDir) {
  fs.mkdirSync(path.join(profileDir, 'node_modules'), { recursive: true });
}

/**
 * 查找鸿蒙 PC 上已有的原生 Codex（brew 安装）。
 *
 * `DSHM_CODEX_USE_BREW=off` 可强制使用 npm 的 @openai/codex；
 * `DSHM_CODEX_BIN` 可覆盖可执行文件位置。
 */
function externalCodexBinary() {
  if (String(process.env.DSHM_CODEX_USE_BREW || '').trim().toLowerCase() === 'off') {
    return '';
  }
  const candidates = [
    String(process.env.DSHM_CODEX_BIN || '').trim(),
    process.env.DSHM_PUBLIC_DOWNLOAD
      ? path.join(String(process.env.DSHM_PUBLIC_DOWNLOAD), 'codex-brew')
      : '',
    '/storage/Users/currentUser/Download/com.dshm.dshclient/codex-brew',
  ].filter((p) => p.length > 0);
  for (const candidate of candidates) {
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      if (fs.statSync(candidate).isFile()) {
        return candidate;
      }
    } catch (e) {
      // 继续找下一个
    }
  }
  return '';
}

/**
 * Codex 原生二进制要复用的 CA 包。
 *
 * 鸿蒙应用的进程 uid 与桌面 shell 不同：后者能从系统证书目录完成 TrustAsia 等站点
 * 校验，Codex 的 Rust TLS 栈却不会自动拿到同一组根证书。真机表现为
 * `Reconnecting... waiting for network`，而同一时刻 Python 访问
 * `https://api.deepseek.com/` 的 TCP/TLS 实际可达。
 *
 * 优先使用应用私有副本（由 tools/setup-codex-for-dshm.mjs 同步），再回退到用户可见
 * Download 目录。空串表示没有显式 CA；patch 会保留宿主原环境，不强行指向坏文件。
 */
function externalCodexCaFile() {
  const appHome = String(process.env.HOME || '').trim();
  const candidates = [
    String(process.env.DSHM_CODEX_CA_FILE || '').trim(),
    String(process.env.SSL_CERT_FILE || '').trim(),
    appHome ? path.join(appHome, '.codex', 'codex-ca.pem') : '',
    process.env.DSHM_PUBLIC_DOWNLOAD
      ? path.join(String(process.env.DSHM_PUBLIC_DOWNLOAD), 'codex-ca.pem')
      : '',
    '/data/storage/el2/base/haps/entry/files/.codex/codex-ca.pem',
    '/storage/Users/currentUser/Download/com.dshm.dshclient/codex-ca.pem',
  ].filter((p) => p.length > 0);
  for (const candidate of candidates) {
    try {
      if (fs.statSync(candidate).isFile()) {
        fs.accessSync(candidate, fs.constants.R_OK);
        return candidate;
      }
    } catch (e) {
      // 继续找下一个
    }
  }
  return '';
}

/**
 * 为 @deepseek-ai/dsh-subagent-codex 生成 npm 形状的 @openai/codex shim。
 *
 * 上游插件会 `require.resolve('@openai/codex/package.json')`，再把 manifest.bin.codex
 * 交给 process.execPath 执行。shim 保持同一形状，但把 app-server 参数原样转发给
 * 原生 brew codex；不下载 npm 平台二进制，也不改第三方插件源码。
 */
function installExternalCodexShim(profileDir, externalBin, requestedVersion) {
  const dest = path.join(profileDir, 'node_modules', '@openai', 'codex');
  const externalCa = externalCodexCaFile();
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(path.join(dest, 'bin'), { recursive: true });
  const version = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(requestedVersion || '')
    ? requestedVersion
    : '0.0.0-dshm-brew';
  fs.writeFileSync(path.join(dest, 'package.json'), JSON.stringify({
    name: '@openai/codex',
    version,
    private: true,
    bin: { codex: 'bin/codex.js' },
  }, null, 2) + '\n', 'utf8');
  const wrapper = `#!/usr/bin/env node
'use strict';
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const candidates = [process.env.DSHM_CODEX_BIN, ${JSON.stringify(externalBin)}].filter(Boolean);
const bin = candidates.find((p) => { try { fs.accessSync(p, fs.constants.X_OK); return true; } catch { return false; } });
if (!bin) {
  console.error('subagent-codex: brew codex binary not found');
  process.exit(127);
}
const childEnv = Object.assign({}, process.env, {
  CODEX_HOME: process.env.CODEX_HOME || (process.env.HOME ? process.env.HOME + '/.codex' : '')
});
const caFile = process.env.DSHM_CODEX_CA_FILE || process.env.SSL_CERT_FILE || ${JSON.stringify(externalCa)};
if (caFile && !childEnv.SSL_CERT_FILE) {
  childEnv.SSL_CERT_FILE = caFile;
  childEnv.SSL_CERT_DIR = childEnv.SSL_CERT_DIR || '/etc/security/certificates';
}
const child = spawn(bin, process.argv.slice(2), { stdio: 'inherit', env: childEnv });
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(sig, () => { try { child.kill(sig); } catch {} });
}
child.on('error', (e) => { console.error('subagent-codex: spawn failed: ' + e.message); process.exit(127); });
child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code === null ? 1 : code);
});
`;
  fs.writeFileSync(path.join(dest, 'bin', 'codex.js'), wrapper, { encoding: 'utf8', mode: 0o755 });
  return { name: '@openai/codex', version: `${version}+dshm-brew`, files: 2, skippedLinks: 0 };
}

/**
 * 把 dsh-subagent-codex 的进程启动方式改成原生 brew Codex。
 *
 * 上游固定执行 `[process.execPath, @openai/codex/bin/codex.js, app-server, --stdio]`。
 * DSHM 的 Node 是嵌入式 libnode，process.execPath 是 appspawn，不是 Node CLI；
 * 因此必须移除第一跳，直接执行 brew 的 OHOS ELF。
 */
function patchCodexSubagentForExternalCodex(profileDir, packageName) {
  if (packageName !== '@deepseek-ai/dsh-subagent-codex') {
    return { patched: false, reason: 'not-subagent-codex' };
  }
  const externalBin = externalCodexBinary();
  if (externalBin.length === 0) {
    return { patched: false, reason: 'external-codex-missing' };
  }
  const modules = path.join(profileDir, 'node_modules');
  const packageDir = path.join(modules, packageName);
  const file = path.join(packageDir, 'lib', 'index.js');
  if (!fs.existsSync(file)) {
    return { patched: false, reason: 'plugin-entry-missing' };
  }
  const realPackage = fs.realpathSync(packageDir);
  if (fs.lstatSync(packageDir).isSymbolicLink() || !pathInside(fs.realpathSync(modules), realPackage)
      || !pathInside(realPackage, fs.realpathSync(file))) {
    return { patched: false, reason: 'plugin-entry-linked' };
  }
  let text = fs.readFileSync(file, 'utf8');
  const externalCa = externalCodexCaFile();
  const marker = '/* DSHM_EXTERNAL_CODEX_BIN: 使用 brew/系统原生 Codex；嵌入式 libnode 的 process.execPath 不是 Node CLI。 */';
  /*
   * 这整段同时负责三件事：
   *   ① 直接 exec 原生 Codex，跳过不存在的 Node CLI；
   *   ② 明确 CODEX_HOME，避免 app-server 与 CLI 看成两个目录；
   *   ③ 给 Rust TLS 显式 CA。应用域默认 CA 为空时 DeepSeek HTTPS 会卡在重连。
   *
   * spec.env 最后覆盖默认值，保留插件配置的手动逃生口。
   */
  const externalBlock = marker + '\n'
    /*
     * 【P0-2（docs/267 §2）】CODEX_HOME 必须真实存在。
     *
     * 补丁把 CODEX_HOME 指向 `$HOME/.codex`，而此前没人创建它 ⇒ 实测 Codex 每次
     * 启动都报 `CODEX_HOME points to "…", but that path does not exist`，登录态 /
     * CA / 会话历史全部落空（2026-10-26 真机原文见 docs/267）。安装器在这里补一次
     * mkdir；用别名 import 是为了不和本模块既有的 node:fs 绑定重名。
     */
    + 'import { mkdirSync as dshmMkdirSync } from "node:fs";\n'
    + `const CODEX_PACKAGE_BIN = process.env.DSHM_CODEX_BIN || ${JSON.stringify(externalBin)};\n`
    + 'const DSHM_CODEX_HOME = process.env.CODEX_HOME || (process.env.HOME ? process.env.HOME + "/.codex" : "/data/storage/el2/base/haps/entry/files/.codex");\n'
    + `const DSHM_CODEX_CA_FILE = process.env.DSHM_CODEX_CA_FILE || process.env.SSL_CERT_FILE || ${JSON.stringify(externalCa)};\n`
    + 'function dshmCodexSpawnEnv(spec) {\n'
    // 必须从 Host 完整环境继承：嵌入 libnode 的 PATH 里才有沙箱 bin，后者再分发
    // python/git/rg 等 DSHM 包装器。只用 spec.env 会让 Codex 的子命令看不到这些工具。
    + '  const env = Object.assign({}, process.env, spec && spec.env ? spec.env : {});\n'
    + '  env.CODEX_HOME = env.CODEX_HOME || DSHM_CODEX_HOME;\n'
    + '  try { dshmMkdirSync(env.CODEX_HOME, { recursive: true }); } catch (e) { /* 建不出来时交给 Codex 自报，不阻断子代理 */ }\n'
    + '  const sandbox = typeof env.DSHM_SANDBOX_HOME === "string" ? env.DSHM_SANDBOX_HOME.trim() : "";\n'
    + '  if (sandbox.length > 0) {\n'
    + '    const toolBin = sandbox + "/bin";\n'
    + '    const pathParts = typeof env.PATH === "string" ? env.PATH.split(":").filter(Boolean) : [];\n'
    + '    env.PATH = [toolBin].concat(pathParts.filter((part) => part !== toolBin)).join(":");\n'
    + '  }\n'
    + '  if (typeof env.CODEX_HOME !== "string" || env.CODEX_HOME.length === 0) env.CODEX_HOME = DSHM_CODEX_HOME;\n'
    + '  if (typeof DSHM_CODEX_CA_FILE === "string" && DSHM_CODEX_CA_FILE.length > 0\n'
    + '    && (typeof env.SSL_CERT_FILE !== "string" || env.SSL_CERT_FILE.length === 0)) {\n'
    + '    env.SSL_CERT_FILE = DSHM_CODEX_CA_FILE;\n'
    + '    if (typeof env.SSL_CERT_DIR !== "string" || env.SSL_CERT_DIR.length === 0) env.SSL_CERT_DIR = "/etc/security/certificates";\n'
    + '  }\n'
    + '  return env;\n'
    + '}\n';
  let refreshedExistingPatch = false;
  if (text.includes(marker)) {
    /*
     * 旧版本已经打过“只换二进制”的补丁：从 marker 到权限模式常量之间整块刷新，
     * 这样升级安装器时不会保留旧版缺少 CA 的 helper。
     */
    const begin = text.indexOf(marker);
    const endAnchor = '\n/** Native non-interactive Codex modes';
    const end = text.indexOf(endAnchor, begin);
    if (end < 0) {
      throw new Error('subagent-codex 启动代码形态变化，拒绝静默不改：旧 DSHM 补丁块边界不匹配');
    }
    text = text.slice(0, begin) + externalBlock + text.slice(end);
    refreshedExistingPatch = true;
  } else {
    const resolveBlock = 'const codexPackageJsonPath = createRequire(import.meta.url).resolve("@openai/codex/package.json");\n'
      + 'const codexPackageManifest = JSON.parse(readFileSync(codexPackageJsonPath, "utf8"));\n'
      + '/** Absolute package-local JavaScript wrapper selected by the package manifest. */\n'
      + 'const CODEX_PACKAGE_BIN = resolve(dirname(codexPackageJsonPath), codexPackageManifest.bin.codex);';
    const argvBlock = 'return [\n\t\tprocess.execPath,\n\t\tCODEX_PACKAGE_BIN,\n\t\t"app-server",\n\t\t"--stdio"\n\t];';
    if (!text.includes(resolveBlock) || !text.includes(argvBlock)) {
      throw new Error('subagent-codex 启动代码形态变化，拒绝静默不改：lib/index.js 的 Codex argv 锚点不匹配');
    }
    text = text.replace(resolveBlock, externalBlock);
    text = text.replace(argvBlock,
      'return [\n\t\tCODEX_PACKAGE_BIN,\n\t\t"app-server",\n\t\t"--stdio"\n\t];');
  }
  /*
   * 上游把插件配置 env 原样交给 spawn。改成经 helper 合并，才能稳定注入
   * CODEX_HOME / SSL_CERT_FILE。锚点不存在时拒绝静默保留“能导入但一采样就断网”的形态。
   */
  const spawnEnvAnchor = /env:\s*spec\.env\b,?/;
  if (spawnEnvAnchor.test(text)) {
    text = text.replace(spawnEnvAnchor, 'env: dshmCodexSpawnEnv(spec),');
  }
  if (!text.includes('env: dshmCodexSpawnEnv(spec),')) {
    throw new Error('subagent-codex 启动代码形态变化，拒绝静默不改：spawn env 锚点不匹配');
  }
  fs.writeFileSync(file, text, 'utf8');
  return {
    patched: true,
    reason: refreshedExistingPatch ? 'already-patched' : 'patched',
    bin: externalBin,
    ca: externalCa,
  };
}

/**
 * 【monorepo 自动下探（2026-09-30）】在一个解包出来的仓库树里找"子包目录"。
 *
 * 返回**相对 baseDir 的 POSIX 路径**数组（如 `['maid-atelier','orca-link']`），已排序。
 * 判据刻意保守——**只认"目录里有 package.json"**，且遇到第一个包就停止往下：
 *   · 顶层（depth 0）不算候选：调用方只在"根目录读不到 package.json"时才来问；
 *   · `node_modules/` 与 `.` 开头的目录跳过（`.github/`、`.agents/` 里没有包，
 *     但 `node_modules` 里可能有几百份 package.json，扫进去毫无意义）；
 *   · 一个目录本身是包就不再往下找它的子目录（嵌套 workspace 属于"要用户明说"）。
 *
 * 【为什么必须"恰好一个才用"】`Small-tailqwq/dsh-deep-whale` 的 maid-atelier /
 * orca-link / skin-manager **三个子包都声明了 `dsh.bundle`**，任何"挑那个像插件的"
 * 启发式在这类仓库上都没有区分度 ⇒ 多候选时如实列给用户，不猜。
 */
/**
 * 落位校验判据（安装器内部 + 门禁共用）。
 *  - 顶层插件（depth 0）：沿用 userRowLoadable，要求根入口可解析；
 *  - Claude 纯 JS CLI 辅助包：只要求 cli.js 存在；
 *  - 其他传递依赖：只要求 package.json 在（合法 npm 包可能只暴露子路径 exports）。
 */
function placementLoadabilityReason(profileDir, packageName, job, dest) {
  if (!job || job.depth === 0) {
    return userRowLoadable(profileDir, packageName);
  }
  if (job.auxiliary === true) {
    return fs.existsSync(path.join(dest, 'cli.js'))
      ? ''
      : '入口文件缺失：node_modules/' + packageName + '/cli.js';
  }
  return fs.existsSync(path.join(dest, 'package.json'))
    ? ''
    : '清单缺失：node_modules/' + packageName + '/package.json';
}

/**
 * 把 dsh-subagent-claude-code 切到纯 JS 的 @anthropic-ai/claude-code cli.js。
 *
 * 【为什么不能在 OpenHarmony 用官方 native package】官方 SDK 默认按系统平台找
 * @anthropic-ai/claude-agent-sdk-<platform>-<arch>/claude；OpenHarmony 上既没有对应
 * 平台包，linux-arm64-musl 的 Bun 二进制实测会以 SIGABRT 崩溃。2.1.112 是最后一个
 * 带 cli.js 的纯 JS 发布物，Node 可直接运行（含 SDK 需要的 stream-json 协议）。
 * 通过 SDK 的 pathToClaudeCodeExecutable + executable 选项改用随包 Node 启动它。
 */
function patchClaudeSubagentForJsCli(profileDir, packageName) {
  if (packageName !== CLAUDE_SUBAGENT_PACKAGE) {
    return { patched: false, reason: 'not-subagent-claude-code' };
  }
  const cliFile = path.join(profileDir, 'node_modules', '@anthropic-ai', 'claude-code', 'cli.js');
  if (!fs.existsSync(cliFile)) {
    return { patched: false, reason: 'claude-cli-missing' };
  }
  const file = path.join(profileDir, 'node_modules', packageName, 'lib', 'index.js');
  if (!fs.existsSync(file)) {
    return { patched: false, reason: 'plugin-entry-missing' };
  }
  let text = fs.readFileSync(file, 'utf8');
  const marker = '/* DSHM_CLAUDE_JS_CLI: OpenHarmony 改用纯 JS cli.js + 随包 Node，避开官方 native Bun 二进制 SIGABRT。 */';
  if (text.includes(marker)) {
    return { patched: false, reason: 'already-patched', cli: cliFile };
  }
  const anchor = 'function claudeQueryOptions(spec, controller, capture, captureDiagnostic) {\n\treturn {\n\t\tabortController: controller,\n\t\tcwd: spec.cwd,';
  if (!text.includes(anchor)) {
    throw new Error('subagent-claude-code 启动代码形态变化，拒绝静默不改：lib/index.js 的 claudeQueryOptions 锚点不匹配');
  }
  if (!text.includes('dshmClaudeExistsSync')) {
    text = 'import { existsSync as dshmClaudeExistsSync } from "node:fs";\n'
      + 'import { fileURLToPath as dshmClaudeFileURLToPath } from "node:url";\n' + text;
  }
  const replacement = marker + '\n'
    + 'function dshmClaudeNodeExecutable() {\n'
    + '  const sandbox = typeof process.env.DSHM_SANDBOX_HOME === "string" ? process.env.DSHM_SANDBOX_HOME.trim() : "";\n'
    + '  const home = typeof process.env.HOME === "string" ? process.env.HOME.trim() : "";\n'
    + '  const candidates = [process.env.DSHM_CLAUDE_CODE_NODE, process.env.DSH_NODE, process.env.DSH_DESKTOP_NODE_EXECUTABLE, sandbox ? sandbox + "/bin/node" : "", home ? home + "/bin/node" : ""];\n'
    + '  for (const candidate of candidates) {\n'
    + '    if (typeof candidate === "string" && candidate.length > 0 && dshmClaudeExistsSync(candidate)) return candidate;\n'
    + '  }\n'
    + '  return "node";\n'
    + '}\n'
    + 'function claudeQueryOptions(spec, controller, capture, captureDiagnostic) {\n'
    + '\treturn {\n'
    + '\t\t' + marker + '\n'
    + '\t\tpathToClaudeCodeExecutable: process.env.DSHM_CLAUDE_CODE_CLI || dshmClaudeFileURLToPath(new URL("../../../@anthropic-ai/claude-code/cli.js", import.meta.url)),\n'
    + '\t\texecutable: dshmClaudeNodeExecutable(),\n'
    + '\t\tabortController: controller,\n'
    + '\t\tcwd: spec.cwd,';
  text = text.replace(anchor, () => replacement);
  fs.writeFileSync(file, text, 'utf8');
  return { patched: true, reason: 'patched', cli: cliFile };
}

function findPackageRoots(baseDir, maxDepth) {
  const out = [];
  const walk = (dir, rel, depth) => {
    if (depth > maxDepth) {
      return;
    }
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (e) {
      return;
    }
    if (depth > 0 && entries.some((e) => e.isFile() && e.name === 'package.json')) {
      out.push(rel);
      return;
    }
    for (const e of entries) {
      if (!e.isDirectory() || e.name === 'node_modules' || e.name.startsWith('.')) {
        continue;
      }
      walk(path.join(dir, e.name), rel.length > 0 ? rel + '/' + e.name : e.name, depth + 1);
    }
  };
  walk(baseDir, '', 0);
  return out.sort();
}

/**
 * 【同一性守卫（2026-09-30）】"回退到 npm 同名包"必须是**同一个仓库**，否则退回就是
 * 装了个无关的包——比失败更糟（用户以为装上了）。
 *
 * 判据：请求 spec 能解析出 `owner/repo`，且包 manifest 的 `repository` 指向同一个
 * `owner/repo`（大小写不敏感）。`repository` 缺失、是别的 host、或指向别的仓库
 * ⇒ 守卫失败，**不回退**、照原样报错。
 *
 * @param pkgMeta 包 manifest 的解析结果
 * @param spec 用户请求的原始 spec
 */
function repositoryMatchesRequest(pkgMeta, spec) {
  const gh = parseGitHub(spec);
  if (gh === null) {
    return false;
  }
  if (pkgMeta === null || typeof pkgMeta !== 'object' || Array.isArray(pkgMeta)) {
    return false;
  }
  let url = '';
  const repo = pkgMeta.repository;
  if (typeof repo === 'string') {
    url = repo;
  } else if (repo !== null && typeof repo === 'object' && typeof repo.url === 'string') {
    url = repo.url;
  }
  if (url.trim().length === 0) {
    return false;
  }
  const m = /github\.com[/:]([^/\s]+)\/([^/\s#?]+?)(?:\.git)?\/?$/i.exec(url.trim());
  if (m === null) {
    return false;
  }
  return m[1].toLowerCase() === gh.owner.toLowerCase()
    && m[2].toLowerCase() === gh.repo.toLowerCase();
}

/**
 * 【幂等分支按仓库找已落位的包（2026-09-30）】GitHub spec 推不出真实包名：占位名是
 * `owner--repo`（如 `dsh-market--dsh-market`），而落位用的是 tarball/manifest 里的
 * `name`（如 `dshmarket`）。于是"用 GitHub 地址装第二次"时 `existsSync(占位名)` 落空，
 * 结果被说成 `包已存在（幂等，无需重装）`——名字还是错的（真机实证：dsh-market 回退
 * 装成 dshmarket 后，再贴一次 GitHub 地址就走到这条）。
 *
 * 判据：`node_modules/<name>/package.json` 的 `repository` 指向请求的 owner/repo
 * （与回退守卫 `repositoryMatchesRequest` 同一把尺子）。只在幂等分支调用——那里本来
 * 就没有别的办法知道包名，扫一遍目录是可接受的代价。
 *
 * @returns 找到的包名，找不到返回 `''`
 */
function findInstalledByRepository(profileDir, spec) {
  const nm = path.join(profileDir, 'node_modules');
  let entries = [];
  try {
    entries = fs.readdirSync(nm, { withFileTypes: true });
  } catch (e) {
    return '';
  }
  const scoped = [];
  for (const e of entries) {
    if (!e.isDirectory()) {
      continue;
    }
    if (e.name.startsWith('@')) {
      let inner = [];
      try {
        inner = fs.readdirSync(path.join(nm, e.name), { withFileTypes: true });
      } catch (err) {
        inner = [];
      }
      for (const i of inner) {
        if (i.isDirectory()) {
          scoped.push(e.name + '/' + i.name);
        }
      }
    } else {
      scoped.push(e.name);
    }
  }
  scoped.sort();
  for (const name of scoped) {
    const meta = readJsonSafe(path.join(nm, name, 'package.json'));
    if (meta !== null && repositoryMatchesRequest(meta, spec)) {
      return name;
    }
  }
  return '';
}

/** 读已落位包的 manifest 版本；读不到/无 version 字段 ⇒ `''`（调用方据此不判漂移）。 */
function readInstalledVersion(destDir) {
  const meta = readJsonSafe(path.join(destDir, 'package.json'));
  return meta && typeof meta.version === 'string' ? meta.version : '';
}

/**
 * 【P1-2（2026-09-28）】磁盘版本 vs 本次解析出的目标版本，是否漂移。
 *
 * 这条判据守的是"清单声明 ≠ 磁盘实际"的静默不一致：profile/package.json 写
 * `dshmarket: 1.66.2`、node_modules 里还是 1.65.1（真机现场）。旧实现只判"入口
 * 可加载"就幂等跳过，于是 `pnpm add <pkg>@<目标>` 永远"成功"却永不收敛；0.2.0
 * 的兼容检查按**磁盘**版本判定 ⇒ 该插件被静默跳过，市场 UI 与实际运行版本长期不符。
 *
 * 判据刻意保守，宁可不判也不误判（误判 = 每次安装都无谓重下整棵依赖树）：
 *   · 两侧都要有可读版本号——任一侧为空（半残包、manifest 无 version）不判漂移，
 *     交回"入口可加载即幂等"的旧语义，由残留自愈那条路径处理；
 *   · 只对 npm 形态比对：GitHub 形态的 `resolved.version` 是 **ref**（`HEAD` /
 *     `dev` / `<commit>`），与 manifest 里的 semver 不同维度，比了就必然误报；
 *   · 必须是"同一个 name"下的比较——调用方用 `resolved.name` 取磁盘版本，同名才进来。
 */
function versionDrifted(resolved, haveVersion) {
  if (!resolved || resolved.kind !== 'npm') {
    return false;
  }
  const want = typeof resolved.version === 'string' ? resolved.version.trim() : '';
  const have = typeof haveVersion === 'string' ? haveVersion.trim() : '';
  if (want.length === 0 || have.length === 0) {
    return false;
  }
  return want !== have;
}

/**
 * merge profile package.json 的 dependencies（只增不改，保留其余字段）。
 *
 * 【2026-09-26 开发端落实 P1】依赖值优先写**请求 spec**，而不是一律 `^version`。
 *
 * 为什么：`dsh-skin-market` 的 `installedSpecMatches()` 会把 profile 里登记的依赖值
 * 与"用户审核过的来源"逐字比对。真机实测（0.1.7-rc.1）：端侧记 `^1.2.0`，而市场
 * 审的是 `github:owner/repo#<commit>` → `does not match the reviewed source/version`
 * → 安装被判"没装上"。
 *
 * 取值规则（与真 pnpm 语义对齐，同时满足市场的比对）：
 *   · 请求是 git/GitHub 形态（github:owner/repo[#ref]、git+https://…、owner/repo）
 *     ⇒ 原样记录该 spec——这正是市场审核比对的字符串；
 *   · 请求是 npm 形态且带显式范围（name@^1.2.3）⇒ 记录该范围；
 *   · 请求是纯包名（pnpm add foo）⇒ 记 `^<解析到的版本>`（pnpm 默认 save-prefix）。
 *
 * @param items 每项 `{ name, version, spec? }`；`spec` 存在时按上面的规则取用。
 */
function mergeDependencies(profileDir, installed) {
  const pkgPath = path.join(profileDir, 'package.json');
  const pkg = readJsonSafe(pkgPath) || {};
  pkg.dependencies = pkg.dependencies || {};
  for (const item of installed) {
    pkg.dependencies[item.name] = dependencyValueFor(item);
  }
  fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');
}

/** 由请求 spec 推出要写进 dependencies 的值（见 mergeDependencies 注释的规则）。 */
function dependencyValueFor(item) {
  const raw = typeof item.spec === 'string' ? item.spec.trim() : '';
  const version = typeof item.version === 'string' ? item.version : '';
  if (raw.length === 0) {
    return item.exact === true ? version : '^' + version;
  }
  if (raw.startsWith('link:')) return raw;
  if (path.isAbsolute(raw)) return 'file:' + raw;
  // git / GitHub 形态：原样记录（市场就是按这个字符串做来源比对）。
  if (parseGitHub(raw) !== null) {
    return raw;
  }
  if (/^(git\+|git:|https?:\/\/.*\.git)/i.test(raw)) {
    return raw;
  }
  const alias = parseNpm(raw);
  if (alias && alias.aliasName) {
    return 'npm:' + alias.name + '@' + (item.exact === true ? version : alias.range);
  }
  if (item.exact === true && version.length > 0) {
    return version;
  }
  // npm 形态：name@range ⇒ 记录 range；纯包名 ⇒ ^version。
  const at = raw.lastIndexOf('@');
  if (at > 0) {
    const range = raw.slice(at + 1);
    if (range.length > 0) {
      return range;
    }
  }
  return item.exact === true ? version : '^' + version;
}

/**
 * 顶层包装完之后该「登记到哪里」—— 由它的 `package.json.dsh` 形态决定。
 *
 * 【为什么需要这个判定】用户行是 `- id: <X>`，而 cordis 的 patch 语义是
 * **"按 id 更新已有条目"**（id 不存在时只告警跳过）。所以一行 `- id: <包名>` 只有在
 * "某个 bundle 的 patch 里恰好插入了**同名** entry"时才有意义，否则就是**孤儿行**。
 *
 * 【2026-09-25 真机证据（报告：billion-context 装了但不生效）】
 * 旧门控把 `dsh.bundle` 当成"真插件 ⇒ 值得写行"的**正**判据，方向正好相反：
 *   · `billion-context` 的 `dsh.bundle.patch = ./dsh.bundle.patch.yml`，
 *     该 patch 里 insert 的 entry id 是 **`bili-native`**（不是包名）；
 *   · 官方皮肤 `dsh-client-ui-skin-denia` 的 patch insert 的 id 是 **`ui-skin-denia`**。
 * ⇒ 对这两个包写 `- id: <包名>` **必然匹配不到任何条目**。后果有两层：
 *   ① 行是死的（挂载不了）；② 插件市场的 toggle 报 `no loader entry matched`，
 *   看起来像"插件坏了"。
 *
 * 【上游的权威口径】`dsh-plugin-manager` 的 `reconcile()`（`lib/index.js:241-250`）：
 * 对每个新装的 dependency，**声明了 `dsh.bundle` 的就 push 进 `dsh.profile.bundles`**
 * （并加载它的 patch）；**没声明的就 warn "installed as a plain dependency, not a
 * profile layer" 后跳过**。注意上游**根本没有"用户行"这个概念**——那是本项目的自有
 * 机制（因为我们的 `cordis.patch.yml` 每次启动被种子覆盖，需要一个旁路文件承载用户
 * 自己的 patch 行）。⇒ 装 bundle 型包时，**正确落点是 `dsh.profile.bundles`**。
 *
 * 【二分类】
 *   · `bundle` —— 声明了 `dsh.bundle`/`dsh.bundles` ⇒ **登记进 `dsh.profile.bundles`**，
 *                 **不写用户行**（它的 entry 由它自己的 patch 插入）。
 *   · `plain`  —— 其余（含纯库与无 `dsh` 字段者）⇒ **什么都不登记**（与上游 reconcile
 *                 一致："plain dependency, not a profile layer"）。
 *                 报告 3 那条"纯库不写行"的意图被**包含**而非推翻。
 *
 * 【为什么不再有"普通插件写用户行"这一支】报告建议里提到"普通插件 → 才写行"，但我在
 * 真实生态里**找不到这样的实例**：官方与社区插件（dshmarket / modlens /
 * dsh-better-sidebar / 各皮肤 / billion-context）**全部**声明 `dsh.bundle`。
 * 而"非 bundle 包"要能被 `- id: <包名>` 挂载，前提是**别处**已有同名 entry —— 那是
 * 无法从包自身推出的外部条件。故不实现该支（**宁可少写，不可写孤儿行**）。
 * 若将来真出现此类插件，判据应是"**该 id 在现有条目里真的存在**"，而不是"它有 dsh 字段"。
 *
 * @param pkg 顶层包的 `package.json` 解析结果
 * @returns {{kind: 'bundle'|'plain'}}
 */
function topPackageDisposition(pkg) {
  const dsh = pkg !== null && typeof pkg === 'object' && !Array.isArray(pkg) ? pkg.dsh : null;
  if (dsh !== null && typeof dsh === 'object' && !Array.isArray(dsh)
    && (dsh.bundle !== undefined || dsh.bundles !== undefined)) {
    return { kind: 'bundle' };
  }
  return { kind: 'plain' };
}

/**
 * 把包名登记进 profile 的 `dsh.profile.bundles`（幂等）。与上游 `reconcile()` 同落点。
 * @returns 是否真的写入（已存在返回 false）
 */
function appendProfileBundle(profileDir, name) {
  const pkgPath = path.join(profileDir, 'package.json');
  let pkg = null;
  try {
    pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  } catch (e) {
    return false;
  }
  if (pkg === null || typeof pkg !== 'object' || Array.isArray(pkg)) {
    return false;
  }
  if (!selectProfileBundle(pkg, name)) return false;
  fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8');
  return true;
}

function selectProfileBundle(pkg, name) {
  pkg.dsh = pkg.dsh !== null && typeof pkg.dsh === 'object' && !Array.isArray(pkg.dsh) ? pkg.dsh : {};
  pkg.dsh.profile = pkg.dsh.profile !== null && typeof pkg.dsh.profile === 'object' && !Array.isArray(pkg.dsh.profile)
    ? pkg.dsh.profile : {};
  const bundles = Array.isArray(pkg.dsh.profile.bundles) ? pkg.dsh.profile.bundles : [];
  if (bundles.includes(name)) {
    return false;
  }
  bundles.push(name);
  pkg.dsh.profile.bundles = bundles;
  return true;
}

/*
 * 【2026-09-25 删除 appendUserRow + yamlRowValue —— 删除本身就是这次的结论】
 *
 * 这两个函数原先负责"把包名写进 `.dshm-plugin-rows.yml` 作为 `- id: <包名>`"。
 * 报告（billion-context 装了但不生效 + 市场 toggle 报 no loader entry matched）让我
 * 把这条机制查到了底，结论是：**安装器写用户行这件事本身就是错的**。
 *
 * 证据链（三条，互相独立）：
 *   ① 用户行是 `- id: <X>`，而 cordis 的 patch 语义是**"按 id 更新已有条目"**
 *      （id 不存在时只告警跳过）⇒ 该行只在"确实存在 id 为 X 的条目"时才有意义。
 *   ② **没有 bundle 用自己做条目 id**。我在核心树里把 8 个声明 `dsh.bundle` 的包
 *      逐个查过：patch 插入的 entry id **恰好等于自己包名的，一个都没有**。
 *      生态里同样如此——`billion-context` 的 entry 是 `bili-native`、
 *      `dsh-client-ui-skin-denia` 的 entry 是 `ui-skin-denia`。
 *      ⇒ 给包写 `- id: <包名>` **必然是孤儿行**。
 *   ③ 上游 `dsh-plugin-manager` 的 `reconcile()`（`lib/index.js:241-250`）对
 *      "新装的依赖"只有两种处置：**声明 `dsh.bundle` ⇒ push 进 `dsh.profile.bundles`**；
 *      否则 warn "installed as a plain dependency, not a profile layer" 后跳过。
 *      **上游根本没有"用户行"这个概念**——那是本项目的自有机制（因为我们的
 *      `cordis.patch.yml` 每次启动被种子覆盖，需要一个旁路文件承载用户自己的 patch 行）。
 *
 * 所以正确落点是 `dsh.profile.bundles`（见 `appendProfileBundle`），而不是用户行。
 *
 * 【`.dshm-plugin-rows.yml` 仍然有用】它由**端侧「插件」页**维护（`CorePane.ets` /
 * `Index.ets` 里写 `- id` + `disabled`），语义是"**用户对已有条目**的启停覆盖"——
 * 即 id 来自**别处已存在的条目**，不是安装器凭空写的包名。两条路径的差别就在这一点上：
 * 前者引用已存在的条目，后者引用不存在的条目。
 *
 * 【若将来真要支持"普通插件写行"】判据必须是"**该 id 在现有条目里真的存在**"
 * （可在 boot 后拿 loader 的条目清单核对），**不能**退回到"它有 dsh 字段就写"——
 * 那正是这次修掉的错误。判据写在这里，免得下一个人重新发明。
 */

function normalizeRegistry(value) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    return '';
  }
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    return '';
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    return '';
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
}

/** 读 <homeDir>/installer.json 的 registry 配置（缺省 npmmirror）。 */
function readRegistry(homeDir) {
  const cfg = readJsonSafe(path.join(homeDir, 'installer.json'));
  const configured = normalizeRegistry(cfg && cfg.registry);
  if (configured.length > 0) {
    return configured;
  }
  return DEFAULT_REGISTRY;
}

// ── 安装主体 ───────────────────────────────────────────────────────────

function packageNameIsSafe(name) {
  return typeof name === 'string' && /^(?:@[A-Za-z0-9._~-]+\/)?[A-Za-z0-9._~-]+$/.test(name)
    && name.split('/').every(part => part !== '.' && part !== '..' && part !== '@.' && part !== '@..')
    && name !== '__proto__';
}

function installRefusal(unmet, message) {
  const error = new Error(message);
  error.unmet = unmet;
  return error;
}

function validateExpectedInstall(expected, pkg, name) {
  if (expected === undefined) return;
  if (name !== expected.name || pkg?.name !== expected.name || pkg?.version !== expected.version) {
    throw installRefusal('unexpected-package', '安装目标与目录记录不一致：需要 '
      + expected.name + '@' + expected.version + '，实际为 ' + String(pkg?.name ?? name)
      + '@' + String(pkg?.version ?? ''));
  }
  const bundle = pkg.dsh?.bundle;
  if (bundle === null || typeof bundle !== 'object' || Array.isArray(bundle)) {
    throw installRefusal('not-bundle', expected.name + ' 未声明可安装的 dsh.bundle');
  }
}

function pathInside(root, child) {
  const rel = path.relative(root, child);
  return rel.length > 0 && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);
}

function catalogLinkDirectory(spec, profileDir, trustedLinkRoot) {
  if (typeof spec !== 'string' || !spec.startsWith('link:') || !path.isAbsolute(spec.slice(5))
      || typeof trustedLinkRoot !== 'string' || !path.isAbsolute(trustedLinkRoot)) return '';
  try {
    const root = fs.realpathSync(trustedLinkRoot);
    const directory = fs.realpathSync(spec.slice(5));
    const profile = fs.realpathSync(profileDir);
    if (!pathInside(root, directory) || directory === profile || pathInside(profile, directory)
      || pathInside(directory, profile) || !fs.statSync(directory).isDirectory()) return '';
    return directory;
  } catch (_) {
    return '';
  }
}

function linkDirectory(source, target) {
  fs.symlinkSync(source, target, process.platform === 'win32' ? 'junction' : 'dir');
}

function linkedPackageFile(directory, name) {
  if (typeof name !== 'string' || !name || path.isAbsolute(name)) return false;
  try {
    const file = fs.realpathSync(path.resolve(directory, name));
    return pathInside(directory, file) && fs.statSync(file).isFile();
  } catch (_) {
    return false;
  }
}

function linkedBundleManifest(directory) {
  return linkedPackageFile(directory, 'package.json') ? readJsonSafe(path.join(directory, 'package.json')) : null;
}

function linkedBundleIsBuilt(directory, pkg) {
  const patch = pkg?.dsh?.bundle?.patch;
  const patches = typeof patch === 'string' ? [patch] : patch;
  return linkedPackageFile(directory, pkg?.main) && Array.isArray(patches) &&
    patches.every(file => linkedPackageFile(directory, file));
}

function canInstallCatalogLink(spec, { profileDir, trustedLinkRoot }) {
  const directory = catalogLinkDirectory(spec, profileDir, trustedLinkRoot);
  if (!directory) return false;
  const pkg = linkedBundleManifest(directory);
  if (!packageNameIsSafe(pkg?.name) || typeof pkg.version !== 'string' || !pkg.version ||
      !linkedBundleIsBuilt(directory, pkg)) return false;
  // Some packaged Hosts can read source trees but deliberately disallow symlinks.
  let probe = '';
  let link = '';
  try {
    const modules = path.join(profileDir, 'node_modules');
    if (fs.lstatSync(modules, { throwIfNoEntry: false }) !== undefined) ownedModuleDestination(profileDir, pkg.name);
    probe = fs.mkdtempSync(path.join(profileDir, '.dshm-link-probe-'));
    link = path.join(probe, 'link');
    linkDirectory(directory, link);
    return fs.realpathSync(link) === directory;
  } catch (_) {
    return false;
  } finally {
    if (link) { try { fs.unlinkSync(link); } catch (_) {} }
    if (probe) { try { fs.rmdirSync(probe); } catch (_) {} }
  }
}

function ownedModuleDestination(profileDir, name) {
  if (!packageNameIsSafe(name)) throw new Error('无效的包名：' + String(name));
  const modules = path.join(profileDir, 'node_modules');
  const profile = fs.realpathSync(profileDir);
  if (!fs.lstatSync(modules).isDirectory() || !pathInside(profile, fs.realpathSync(modules))) {
    throw new Error('插件目标目录超出配置范围');
  }
  const dest = path.join(modules, name);
  const scope = path.dirname(dest);
  const parent = fs.lstatSync(scope, { throwIfNoEntry: false });
  if (parent !== undefined && !parent.isDirectory()) throw new Error('插件 scope 不是配置内的普通目录');
  return dest;
}

function commitExpectedInstall(profileDir, item, enabled) {
  const pkgPath = path.join(profileDir, 'package.json');
  const file = fs.lstatSync(pkgPath, { throwIfNoEntry: false });
  if (file !== undefined && !file.isFile()) throw new Error('配置 package.json 不是普通文件');
  const pkg = file === undefined ? {} : JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  if (pkg === null || typeof pkg !== 'object' || Array.isArray(pkg)) throw new Error('配置 package.json 无效');
  pkg.dependencies = pkg.dependencies || {};
  pkg.dependencies[item.name] = dependencyValueFor(item);
  if (enabled !== false) selectProfileBundle(pkg, item.name);
  const staging = fs.mkdtempSync(path.join(profileDir, '.dshm-manifest-'));
  const next = path.join(staging, 'package.json');
  try {
    fs.writeFileSync(next, JSON.stringify(pkg, null, 2) + '\n', 'utf8');
    fs.renameSync(next, pkgPath);
  } finally {
    try { fs.unlinkSync(next); } catch (_) {}
    try { fs.rmdirSync(staging); } catch (_) {}
  }
}

function installCatalogLink(spec, opts, profileDir) {
  const directory = catalogLinkDirectory(spec, profileDir, opts.trustedLinkRoot);
  if (!directory || opts.expected === undefined) {
    throw new Error('指定目录不是此宿主可用的插件目录链接');
  }
  const { name, version } = opts.expected;
  const pkg = linkedBundleManifest(directory);
  validateExpectedInstall(opts.expected, pkg, name);
  if (!linkedBundleIsBuilt(directory, pkg)) throw new Error('链接插件缺少目录内的构建入口或配置补丁');
  const dest = ownedModuleDestination(profileDir, name);
  opts.signal?.throwIfAborted();
  const existing = fs.lstatSync(dest, { throwIfNoEntry: false });
  const reuse = existing?.isSymbolicLink() && fs.existsSync(dest) && fs.realpathSync(dest) === directory;
  if (!reuse) {
    opts.preserve(dest);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    linkDirectory(directory, dest);
  }
  const loadable = userRowLoadable(profileDir, name);
  if (loadable) throw new Error('链接插件入口不可用：' + loadable);
  opts.signal?.throwIfAborted();
  commitExpectedInstall(profileDir, { name, version, spec, exact: opts.saveExact === true }, opts.enabled);
  return { ok: true, name, version, installed: reuse ? [] : [{ name, version, files: 0, skippedLinks: 0 }],
    note: opts.enabled === false ? '插件目录已链接' : '插件目录已链接并登记，重启应用后生效' };
}

/**
 * 安装一个插件 spec 到 profile。返回结果对象（不抛错：失败也走返回值，
 * 调用方（main.js 队列段）按 ok 字段写 .done/.fail）。
 * opts: { homeDir, profile, log?, enabled?, expected?, saveExact?, signal?, trustedLinkRoot? }
 */
async function installSpec(spec, opts) {
  const writer = require('./dshm-profile-writer.cjs');
  const profileDir = opts.profileDir || path.join(opts.homeDir, 'profiles', opts.profile || 'ondevice');
  fs.mkdirSync(profileDir, { recursive: true });
  writer.assertQueueOwnership(profileDir, opts.writerToken);
  return writer.withProfileWriter(profileDir, () => installSpecOwned(spec, opts), opts.writerToken);
}

// Local imports are snapshots, never live links. Only an explicit top-level
// package in the app's import directory is eligible. Catalog links retain
// their separate checkout and expected-version requirements.
function localImportSpec(spec) {
  return typeof spec === 'string' && path.isAbsolute(spec.trim());
}

function stageLocalPackage(spec, homeDir, profileDir, tmpRoot, signal) {
  const home = fs.realpathSync(homeDir);
  if (path.basename(home) !== 'home' || path.basename(path.dirname(home)) !== 'dsh') {
    throw new Error('本地插件安装需要应用数据目录');
  }
  const root = path.join(path.dirname(path.dirname(home)), 'plugin-imports');
  const source = path.resolve(spec);
  const invalid = () => new Error('请选择应用 plugin-imports 下独立的已构建插件目录');
  if (!pathInside(root, source) || !fs.existsSync(root) || fs.realpathSync(root) !== root ||
      fs.realpathSync(source) !== source || !fs.statSync(source).isDirectory()) throw invalid();
  const profile = fs.realpathSync(profileDir);
  if (profile === source || pathInside(profile, source) || pathInside(source, profile)) throw invalid();
  const staged = path.join(tmpRoot, 'local');
  let written = 0;
  fs.cpSync(source, staged, {
    recursive: true, force: false, errorOnExist: true,
    filter(file) {
      signal?.throwIfAborted();
      const name = path.basename(file);
      if (file !== source && (name === 'node_modules' || name === '.git')) return false;
      const stat = fs.lstatSync(file);
      if (stat.isSymbolicLink() || (!stat.isFile() && !stat.isDirectory()) ||
          fs.realpathSync(file) !== file) throw invalid();
      if (stat.isFile()) written++;
      return true;
    },
  });
  const pkg = linkedBundleManifest(staged);
  const patch = pkg?.dsh?.bundle?.patch;
  const patches = Array.isArray(patch) ? patch : [patch];
  if (!packageNameIsSafe(pkg?.name) || typeof pkg.version !== 'string' || !pkg.version.trim() ||
      !patches.length || !patches.every(file => linkedPackageFile(staged, file))) throw invalid();
  return { kind: 'directory', name: pkg.name, version: pkg.version, staged, written };
}

async function installSpecOwned(spec, opts) {
  const backups = new Map();
  const ownedInstall = opts.expected !== undefined || opts.signal !== undefined || localImportSpec(spec);
  const preserve = (dest) => {
    if (backups.has(dest)) return;
    const exists = ownedInstall ? fs.lstatSync(dest, { throwIfNoEntry: false }) !== undefined : fs.existsSync(dest);
    if (!exists) {
      if (ownedInstall) backups.set(dest, null);
      return;
    }
    const owned = fs.mkdtempSync(path.join(path.dirname(dest), '.dshm-install-'));
    const backup = path.join(owned, 'package');
    fs.renameSync(dest, backup);
    backups.set(dest, { owned, backup });
  };
  let tempRoot = '';
  const allocateTempRoot = () => {
    const base = path.join(opts.homeDir, '.installer-tmp');
    fs.mkdirSync(base, { recursive: true });
    tempRoot = fs.mkdtempSync(path.join(base, 'install-'));
    return tempRoot;
  };
  let succeeded = false;
  let result;
  try {
    opts.signal?.throwIfAborted();
    result = await installSpecInner(spec, { ...opts, preserve, allocateTempRoot });
    succeeded = result.ok === true;
  } catch (e) {
    // 契约：本函数不抛错，失败也走返回值（main.js 队列段按 ok 字段写 .done/.fail）
    result = { ok: false, error: e && e.message ? e.message : String(e) };
    if (e?.unmet) result.unmet = e.unmet;
    if (opts.signal?.aborted) result.cancelled = true;
  } finally {
    for (const [dest, entry] of backups) {
      try {
        if (!succeeded) {
          fs.rmSync(dest, { recursive: true, force: true });
          if (entry !== null) fs.renameSync(entry.backup, dest);
        }
        if (entry !== null) fs.rmSync(entry.owned, { recursive: true, force: true });
      } catch (rollbackError) {
        const diagnostic = `本地${succeeded ? '清理' : '恢复'}失败：${rollbackError.message}；备份=${entry?.owned ?? dest}`;
        if (succeeded) result.note = (result.note || '') + '；' + diagnostic;
        else result.error = (result.error || '') + '；' + diagnostic;
      }
    }
    if (tempRoot) {
      try { fs.rmSync(tempRoot, { recursive: true, force: true }); } catch (_) {}
    }
  }
  return result;
}

async function installSpecInner(spec, opts) {
  const homeDir = opts.homeDir;
  const profile = opts.profile || 'ondevice';
  const log = typeof opts.log === 'function' ? opts.log : () => {};
  if (!homeDir || typeof spec !== 'string' || spec.trim().length === 0) {
    return { ok: false, error: '参数缺失（homeDir/spec）' };
  }
  const profileDir = (typeof opts.profileDir === 'string' && opts.profileDir.length > 0)
    ? opts.profileDir
    : path.join(homeDir, 'profiles', profile);
  const expected = opts.expected;
  if (expected !== undefined && (!packageNameIsSafe(expected?.name) ||
      typeof expected.version !== 'string' || !expected.version || expected.version.trim() !== expected.version)) {
    throw installRefusal('unexpected-package', '目录安装目标缺少有效的包名或版本');
  }
  const ownedInstall = expected !== undefined || opts.signal !== undefined || localImportSpec(spec);
  opts.signal?.throwIfAborted();
  if (spec.trim().startsWith('link:')) {
    ensureProfileDirs(profileDir);
    return installCatalogLink(spec.trim(), opts, profileDir);
  }
  const requestedRegistry = opts.registry == null ? '' : normalizeRegistry(opts.registry);
  if (opts.registry != null && requestedRegistry.length === 0) {
    return { ok: false, error: '无效的 registry：只接受无账号、无 query/hash 的 HTTPS 地址' };
  }
  const registry = requestedRegistry.length > 0 ? requestedRegistry : readRegistry(homeDir);
  ensureProfileDirs(profileDir);
  const tmpRoot = opts.allocateTempRoot();

  const installed = [];
  const seen = new Set();
  let topName = '';
  let topVersion = '';
  // 【P1-2（2026-09-28）】被"版本漂移重装"顶掉的旧版本号：resolved.name → 磁盘上原版本。
  // 结果里带 beforeVersion → afterVersion，让"清单声明 ≠ 磁盘实际"这种静默不一致
  // 在 .done JSON 里可见（真机表现：市场 UI 显示 1.66.2、实际跑 1.65.1）。
  const beforeVersions = new Map();
  let topBeforeVersion = '';
  // 【登记门控（2026-09-25 报告）】顶层包的 manifest 本体，供循环后判定"登记到哪"。
  // 判据与落点见 topPackageDisposition 的注释（声明 dsh.bundle ⇒ 进 dsh.profile.bundles；
  // 否则什么都不登记）。旧写法用一个 `topHasBundle` 布尔并去写**用户行**，方向是反的。
  let topPkgForRow = null;
  let note = opts.enabled === false ? '插件包已安装，启用状态保持不变'
    : '重启应用后生效（bundle 型插件已登记，启动时随 profile 挂载）';
  /* 【GitHub 回退的记账】见落位校验失败那段：回退到 npm 同名包后，把"改用了谁"记下来
   * 进 note（.done JSON 自证），并把 npm 名留给幂等分支用作 id——GitHub spec 推出来的
   * 占位名是 `owner--repo`，与 tarball 内真名（如 `dshmarket`）不同，不记就会在"第二次
   * 安装"时找不到已落位目录、把结果说成"包已存在（幂等，无需重装）"（名字还是错的）。 */
  let githubFallbackNote = '';
  let claudeJsCliQueued = false;
  const queue = [{ spec: spec.trim(), depth: 0 }];
  while (queue.length > 0) {
    opts.signal?.throwIfAborted();
    const job = queue.shift();
    const directNpm = parseNpm(job.spec);
    if ((expected === undefined || job.depth !== 0) && directNpm !== null && directNpm.name === '@openai/codex'
      && directNpm.aliasName === undefined) {
      const externalBin = externalCodexBinary();
      if (externalBin.length > 0) {
        if (ownedInstall) opts.preserve(ownedModuleDestination(profileDir, '@openai/codex'));
        const shim = installExternalCodexShim(profileDir, externalBin, directNpm.range);
        seen.add('@openai/codex');
        installed.push(shim);
        log('复用 brew codex：' + externalBin + ' → @openai/codex shim');
        if (job.depth === 0 && topName.length === 0) {
          topName = '@openai/codex';
          topVersion = shim.version;
        }
        continue;
      }
    }
    let resolved = null;
    try {
      resolved = job.depth === 0 && localImportSpec(job.spec)
        ? stageLocalPackage(job.spec, homeDir, profileDir, tmpRoot, opts.signal)
        : await resolveSpec(job.spec, registry);
    } catch (e) {
      if (job.depth === 0) {
        throw e; // 顶层失败 = 整体失败
      }
      log('依赖解析失败（跳过）：' + job.spec + '：' + (e && e.message));
      continue; // 子依赖失败：如实记录、不阻断
    }
    opts.signal?.throwIfAborted();
    if (!packageNameIsSafe(resolved.name)) throw new Error('无效的包名：' + String(resolved.name));
    if (expected !== undefined && job.depth === 0 && resolved.kind === 'npm' && (resolved.name !== expected.name ||
        resolved.version !== expected.version || (resolved.aliasName !== undefined && resolved.aliasName !== expected.name))) {
      validateExpectedInstall(expected, resolved, resolved.aliasName || resolved.name);
    }
    if (job.depth === 0 && resolved.name === CLAUDE_SUBAGENT_PACKAGE && !claudeJsCliQueued) {
      claudeJsCliQueued = true;
      queue.push({
        spec: CLAUDE_CODE_PACKAGE + '@' + CLAUDE_CODE_JS_VERSION,
        depth: 1,
        skipOptional: true,
        auxiliary: true,
      });
    }
    if (seen.has(resolved.name)) {
      continue;
    }
    const dest = ownedInstall ? ownedModuleDestination(profileDir, resolved.name) : path.join(profileDir, 'node_modules', resolved.name);
    if (resolved.kind !== 'directory' && fs.existsSync(path.join(dest, 'package.json'))) {
      // 【残留自愈（2026-09-24）】市场安装失败"没有新装任何包"的根因：上次安装
      // 留下半残 node_modules/<name>（package.json 在但入口缺失，装完即含不入 UI）。
      // 既有逻辑见目录在就直接 seen+跳过 ⇒ topName 空、installed=[] ⇒ 返回"没有
      // 新装任何包"。这里改为：已存在但**可加载**才跳过（幂等）；存在但判坏（半残
      // 残留）→ 视为未装，走下方重新下载落位（清掉旧目录，装新的）。
      // 【P1-2（2026-09-28）】但"可加载"只证明入口在、**不证明版本对**。真机现场：
      // profile/package.json 声明 dshmarket@1.66.2、磁盘还是 1.65.1（等长改写之外
      // 的另一类静默不一致）。旧写法永远走幂等分支 continue ⇒ 之后任何
      // `pnpm add <pkg>@1.66.2` 都"成功"却永不收敛；而 0.2.0 的兼容检查按**磁盘**
      // 版本判定 ⇒ 该插件被静默跳过、市场 UI 与实际运行版本长期不符。故补一维判据：
      // 磁盘 manifest 的 version 与本次解析出的目标版本不一致 ⇒ 视为未装、重落位。
      const haveVersion = readInstalledVersion(dest);
      const drifted = versionDrifted(resolved, haveVersion);
      const relink = expected !== undefined && job.depth === 0 && fs.lstatSync(dest).isSymbolicLink();
      const existingLoadable = placementLoadabilityReason(profileDir, resolved.name, job, dest);
      if (existingLoadable.length === 0 && !drifted && !relink) {
        /*
         * 【顶层包已在但依赖缺失的修复路径】上次整单在后续依赖失败后可能留下顶层包
         *（例如 Claude 子智能体老版本死在 @modelcontextprotocol/sdk 校验，主包与部分
         * 依赖已经落盘、profile 却没登记）。这里跳过重下顶层包后，必须先把顶层
         * 记账补上：否则后续依赖补齐使 installed 非空，会走到整单收尾分支，用空
         * topName 写 dependencies、且 topPkgForRow=null 导致 bundle 不登记。
         */
        if (job.depth === 0 && topName.length === 0) {
          const existingPkg = readJsonSafe(path.join(dest, 'package.json'));
          topName = typeof resolved.aliasName === 'string' && resolved.aliasName.length > 0
            ? resolved.aliasName
            : (existingPkg && typeof existingPkg.name === 'string' && existingPkg.name.length > 0
              ? existingPkg.name
              : resolved.name);
          topVersion = haveVersion.length > 0
            ? haveVersion
            : (existingPkg && typeof existingPkg.version === 'string'
              ? existingPkg.version
              : String(resolved.version || ''));
          topBeforeVersion = '';
          topPkgForRow = existingPkg;
        }
        seen.add(resolved.name);
        /*
         * 顶层包可能已完整，但上次整单在后续依赖失败后回滚/残留，导致依赖缺失。
         * 幂等分支不能只 continue；要从已装 manifest 继续补齐依赖。
         * 真机现场：subagent-codex 主包已在，@openai/codex 缺失，启动时才报
         * Cannot find module '@openai/codex/package.json'。
         */
        const current = readJsonSafe(path.join(dest, 'package.json'));
        if (expected !== undefined && job.depth === 0) {
          validateExpectedInstall(expected, current, resolved.name);
          topName = expected.name;
          topVersion = expected.version;
          topPkgForRow = current;
        }
        enqueuePackageDependencies(queue, current, job.depth, job);
        continue; // 已装、完整、且版本一致（真幂等）
      }
      if (drifted) {
        log('已装版本漂移（' + resolved.name + '：磁盘 ' + haveVersion + ' ≠ 目标 '
          + resolved.version + '），清除旧目录并重新落位…');
      } else {
        log('已装目录不完整（' + resolved.name + '），清除残留并重新安装…');
      }
      beforeVersions.set(resolved.name, haveVersion);
      if (expected === undefined) opts.preserve(dest);
    }
    const local = resolved.kind === 'directory';
    log((local ? '导入 ' : '下载 ') + resolved.name + '@' + resolved.version + ' …');
    const tgz = local ? null : await fetchBuffer(resolved.tarballUrl);
    opts.signal?.throwIfAborted();
    /*
     * 【解包之前先验完整性（2026-10-29）】npm 形态必须是"registry 声明什么就装什么"；
     * 校验失败直接抛（由外层 job 记成失败），**绝不**把未经验证的字节解包落位。
     * GitHub 源码树（kind='github'）没有 registry 声明的 integrity，按原逻辑只做落位校验。
     */
    if (resolved.kind === 'npm') {
      const integrityError = verifyTarballIntegrity(tgz, resolved);
      if (integrityError.length > 0) {
        throw new Error(integrityError);
      }
    }
    let tmp, ext;
    if (local) {
      tmp = resolved.staged;
      ext = { written: resolved.written, skipped: [] };
    } else {
      const tar = zlib.gunzipSync(tgz);
      tmp = path.join(tmpRoot, resolved.name.replace(/[\/@:]/g, '_') + '-' + Date.now());
      fs.rmSync(tmp, { recursive: true, force: true });
      ext = extractTar(tar, tmp);
    }
    // npm tarball 根是 package/；GitHub codeload 根是 <repo>-<ref>/
    let realRoot = tmp;
    const entries = fs.readdirSync(tmp);
    let soleDir = '';
    if (entries.length === 1) {
      const only = path.join(tmp, entries[0]);
      let isDir = false;
      try { isDir = fs.statSync(only).isDirectory(); } catch (e) { isDir = false; }
      if (isDir) {
        soleDir = only;
      }
      if (fs.existsSync(path.join(only, 'package.json'))) {
        realRoot = only;
      }
    }
    /*
     * 【monorepo 子目录包（报告 5 §2.1）】GitHub 侧还有一层：一个仓库里放多个包，
     * 每个包各占一个子目录（`…/dsh-deep-whale` 下的 `maid-atelier/`、`orca-link/`）。
     * 这类 tarball 的**根目录没有 package.json**（它属于整个 monorepo），真正的包在
     * `<仓库根>/<subpath>/`。
     *
     * 【必须用 soleDir 而不是 realRoot 作基准】codeload 的 tarball 恒有一层
     * `<repo>-<ref>/` 外壳，而该外壳**没有 package.json** ⇒ 上面那段不会把 realRoot
     * 推进去。若直接用 `realRoot + subpath` 就会拼到 `tmp/maid-atelier`（不存在）。
     * 真机实测（本机复现）：报 "试过 …\.installer-tmp\Small-tailqwq--dsh-deep-whale-…\maid-atelier"，
     * 而实际路径多一层 `dsh-deep-whale-HEAD/`。故基准取"唯一顶层目录"（若存在），
     * 否则退回 realRoot（兼容 npm tarball 那种直接是包根的形态）。
     *
     * 判据分两步，避免把"根目录确实缺 package.json 的坏包"误当成子目录包：
     *   ① 只有 spec 明确给了 `&path:` 时才进子目录；
     *   ② 进到那一层后仍要能读到 package.json，否则如实报错（附上试过的路径）。
     */
    const subpath = typeof resolved.subpath === 'string' ? resolved.subpath : '';
    if (subpath.length > 0) {
      const base = soleDir.length > 0 ? soleDir : realRoot;
      const sub = path.join(base, ...subpath.split('/').filter((seg) => seg.length > 0 && seg !== '.'));
      if (fs.existsSync(path.join(sub, 'package.json'))) {
        realRoot = sub;
        log(`已进入 monorepo 子目录：${subpath}`);
      } else {
        fs.rmSync(tmp, { recursive: true, force: true });
        throw new Error(`spec 声明了子目录但该处没有 package.json：${subpath}`
          + `（tarball 根=${tmp}，试过 ${sub}）`);
      }
    }
    /*
     * 【monorepo 自动下探（2026-09-30 用户报"给 github 地址装不上"）】没给 `&path:`
     * 且根目录读不到 package.json 时，先自己找一层，别直接报"没有可识别的
     * package.json"——那句话对用户毫无可操作性（他不知道该往地址后面补什么）。
     *
     * 只认两种结果：**恰好一个包 ⇒ 用它**（等价于自动补 `&path:`）；**多个包 ⇒ 报错
     * 并把候选列出来**。为什么不挑"那个声明了 dsh.bundle 的"：实测
     * `Small-tailqwq/dsh-deep-whale` 的三个子包**全部**声明 dsh.bundle，该启发式在这里
     * 无区分度，瞎猜等于装错包。
     *
     * 基准用 soleDir（codeload 的 `<repo>-<ref>/` 外壳），理由同上面那段注释。
     * 只在 GitHub 形态下探：npm tarball 的包根是约定的 `package/`，缺 manifest 就是坏包。
     */
    if (resolved.kind === 'github' && subpath.length === 0) {
      const probe = readJsonSafe(path.join(realRoot, 'package.json'));
      if (probe === null || typeof probe.name !== 'string') {
        const scanBase = soleDir.length > 0 ? soleDir : realRoot;
        const roots = findPackageRoots(scanBase, MONOREPO_SCAN_DEPTH);
        if (roots.length === 1) {
          realRoot = path.join(scanBase, ...roots[0].split('/'));
          log(`仓库根目录没有 package.json，自动进入唯一的子包目录：${roots[0]}`);
        } else if (roots.length > 1) {
          fs.rmSync(tmp, { recursive: true, force: true });
          throw new Error('该仓库根目录没有 package.json（可能是 monorepo），'
            + '找到多个子包，请在地址后指定其中一个（&path:/<子目录>）：'
            + roots.map((r) => '&path:/' + r).join(' 或 '));
        }
        // roots.length === 0：交给下面原有的"没有可识别的 package.json"报错，文案更准。
      }
    }
    const pkgMeta = readJsonSafe(path.join(realRoot, 'package.json'));
    if (pkgMeta === null || typeof pkgMeta.name !== 'string') {
      fs.rmSync(tmp, { recursive: true, force: true });
      throw new Error('tarball 里没有可识别的 package.json：' + job.spec
        + '（该仓库根目录没有 package.json，且未找到子包目录；'
        + '若它是 monorepo，请在地址后加 &path:/<子目录>）');
    }
    // npm alias 必须落位到 alias 目录（manifest 内仍是真实包名）；其余以 tarball 声明为准。
    const finalName = typeof resolved.aliasName === 'string' && resolved.aliasName.length > 0
      ? resolved.aliasName
      : pkgMeta.name;
    if (job.depth === 0) validateExpectedInstall(expected, pkgMeta, finalName);
    if (!packageNameIsSafe(finalName)) {
      fs.rmSync(tmp, { recursive: true, force: true });
      throw new Error('包名不合法（拒绝落位）：' + String(finalName).slice(0, 80));
    }
    const finalDest = ownedInstall ? ownedModuleDestination(profileDir, finalName) : path.join(profileDir, 'node_modules', finalName);
    if (!path.resolve(finalDest).startsWith(path.resolve(profileDir, 'node_modules') + path.sep)) {
      fs.rmSync(tmp, { recursive: true, force: true });
      throw new Error('落位路径越界（拒绝落位）：' + String(finalName).slice(0, 80));
    }
    if (seen.has(finalName)) {
      fs.rmSync(tmp, { recursive: true, force: true });
      continue;
    }
    opts.preserve(finalDest);
    fs.rmSync(finalDest, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(finalDest), { recursive: true });
    fs.renameSync(realRoot, finalDest);
    // 【落位后校验（2026-09-24）】半残包是端侧反复出现的形态：package.json 在、
    // main 入口缺失（真机 4 轮安装全部如此；本机同代码装同一 registry 的同一版本
    // 却完整——端侧特有，成因未定，取证字段已并入 error）。半残包一旦落位，整条
    // 启用链全灭：用户行预检拒拼（启停失效）→ 半残包隔离改名 → bundles 悬空引用
    // → setBundleEnabled 恒报 cannot resolve profile bundle（用户侧即"装上了但
    // 启用报异常"）。落位即校验，与启动期 userRowLoadable 同判据；不完整直接
    // 回滚删除并整体报失败——宁可不装，不留半残。tgz 字节数与解包文件数进 error
    // （.fail JSON 持久化），下次复现可直接定位是下载截断还是解包丢文件。
    // 顶层插件才做根入口校验；传递依赖只需 manifest 完整（不少合法 npm 包只保留
    // 子路径 exports，例如 @modelcontextprotocol/sdk 1.32.x 的 published tarball 就没有
    // dist/esm/index.js 根入口；缺根入口不应让整个插件安装回滚）。辅助 JS CLI 包只要求 cli.js 存在。
    const loadableReason = placementLoadabilityReason(profileDir, finalName, job, finalDest);
    if (loadableReason.length > 0) {
      fs.rmSync(finalDest, { recursive: true, force: true });
      fs.rmSync(tmp, { recursive: true, force: true });
      /*
       * 【GitHub 源码树缺构建产物 ⇒ 回退 registry 上的同名包（2026-09-30）】
       *
       * 现场：用户在插件入口填 `https://github.com/dsh-market/dsh-market`，装完必失败——
       * `package.json` 的 `main` 指向 `lib/index.js`、`files` 里也列着 `lib`，但 `lib/`
       * 是 `npm run build`（tsc + tsdown）生成的，**只随 npm 发布物存在**，GitHub
       * 源码 tarball 里没有（实测：codeload 4,445,445B / 279 条目，`lib/` 0 条；
       * npm tarball 177 条目里 47 个 `lib/*.js`）。端侧没有 pnpm/tsc（见文件头），
       * 源码树装下来必然起不来 ⇒ 落位校验必然拒绝。
       *
       * 处置：改用 registry 上**同名**的 npm 包。四条纪律：
       *   ① **必须同一性守卫** —— 包 manifest 的 `repository` 要指向请求的
       *      owner/repo（`repositoryMatchesRequest`）。否则"回退"就是装了个无关的
       *      包，比失败更糟（用户以为装上了）。守卫失败照旧报错。
       *   ② **只回退一次** —— 回退后的 job 带 `noFallback`，npm 形态再失败直接报错，
       *      不递归互回退（否则可能来回弹）。
       *   ③ **只在未给 `&path:` 时回退** —— 用户明确指了子目录，说明他要的就是源码树
       *      里那个包，替他换成 npm 包是违背意图的。
       *   ④ 版本取 registry 上的最新（`resolveSpec` 走 `latest`），与上游
       *      `dsh plugin add <name>` 行为一致；profile 里记的依赖值仍是**用户原始
       *      GitHub spec**（见 mergeDependencies 注释：市场按这个字符串做来源比对）。
       */
      if (expected === undefined && resolved.kind === 'github' && subpath.length === 0 && job.noFallback !== true
        && repositoryMatchesRequest(pkgMeta, job.spec)) {
        let npmResolved = null;
        try {
          npmResolved = await resolveSpec(pkgMeta.name, registry);
        } catch (e) {
          npmResolved = null;
        }
        if (npmResolved !== null && npmResolved.kind === 'npm' && npmResolved.name === pkgMeta.name) {
          log('GitHub 源码树缺构建产物（' + loadableReason + '），改用 registry 上的同名包 '
            + npmResolved.name + '@' + npmResolved.version + ' …');
          githubFallbackNote = '（GitHub 仓库的源码树不含构建产物，已改用 npm 上的同名包 '
            + npmResolved.name + '@' + npmResolved.version + '）';
          queue.unshift({
            spec: npmResolved.name + '@' + npmResolved.version,
            depth: job.depth,
            noFallback: true,
          });
          continue;
        }
      }
      fs.rmSync(tmpRoot, { recursive: true, force: true });
      throw new Error('落位校验失败（已回滚，不留半残包）：' + loadableReason
        + '；tgz=' + (tgz?.length ?? 0) + 'B，解包写入 ' + ext.written + ' 文件'
        + (ext.skipped.length > 0 ? '，跳过 ' + ext.skipped.length + ' 个 link 条目' : ''));
    }
    fs.rmSync(tmp, { recursive: true, force: true });
    seen.add(finalName);
    if (job.auxiliary !== true) {
      installed.push({
        name: finalName,
        version: String(pkgMeta.version || resolved.version),
        files: ext.written,
        skippedLinks: ext.skipped.length,
      });
    }
    if (job.depth === 0 && topName.length === 0) {
      topName = finalName;
      topVersion = String(pkgMeta.version || resolved.version);
      // 【P1-2】顶层包若是"被版本漂移顶掉"的那个，把旧版本记下来（首次安装时 map 里没有 ⇒ 空串）。
      topBeforeVersion = beforeVersions.has(finalName) ? beforeVersions.get(finalName) : '';
      // 【为什么要留下 manifest 本体】登记落点（bundles 还是 plain）由**顶层包的
      // manifest** 决定，而判定发生在循环之后 ⇒ 这里把解析结果存下来，
      // 不要在循环末再读一次文件（那会多一次 I/O，也容易读到别的东西）。
      topPkgForRow = pkgMeta;
    }
    enqueuePackageDependencies(queue, pkgMeta, job.depth, job);
  }
  fs.rmSync(tmpRoot, { recursive: true, force: true });
  opts.signal?.throwIfAborted();
  if (expected !== undefined) validateExpectedInstall(expected, topPkgForRow, topName);
  const requestedNpm = parseNpm(spec.trim());
  const topPatchName = topName.length > 0
    ? topName
    : (requestedNpm === null ? '' : (requestedNpm.aliasName || requestedNpm.name));
  if (topPatchName.length > 0) {
    try {
      const patched = patchCodexSubagentForExternalCodex(profileDir, topPatchName);
      if (patched.reason === 'patched' || patched.reason === 'already-patched') {
        log('subagent-codex 已切换到原生 Codex：' + patched.bin);
      }
      const patchedClaude = patchClaudeSubagentForJsCli(profileDir, topPatchName);
      if (patchedClaude.reason === 'patched' || patchedClaude.reason === 'already-patched') {
        log('subagent-claude-code 已切换到纯 JS CLI：' + patchedClaude.cli);
      }
    } catch (e) {
      throw e;
    }
  }
  opts.signal?.throwIfAborted();
  if (expected !== undefined || localImportSpec(spec)) {
    commitExpectedInstall(profileDir, { name: topName, version: topVersion, spec: spec.trim(), exact: opts.saveExact === true },
      opts.enabled);
    return { ok: true, name: topName, version: topVersion, beforeVersion: topBeforeVersion, afterVersion: topVersion,
      installed: installed, registry: registry, note: note };
  }
  if (installed.length === 0) {
    // 之前 "没有新装任何包" 被 web/市场侧判成失败（ok:false + .fail），但真 pnpm add
    // 幂等：包早已装好 → 应视为成功（ok:true）。且【关键是】已有目录不一定登记进了
    // profile（用户插件行/package.json dependencies）——市场安装报"成功但 profile 无
    // 变化"正是这种：node_modules 在、行没写。所以幂等分支也要把顶层包的行 + 依赖补上。
    let topIdRaw = '';
    const gh = parseGitHub(spec.trim());
    const np = parseNpm(spec.trim());
    if (np !== null) {
      topIdRaw = np.name;
    } else if (gh !== null) {
      topIdRaw = gh.owner + '--' + gh.repo; // 与 resolveSpec 的 GitHub 占位名一致（落位后会按 tarball 内名修正，此处仅尽力）
    }
    // 【GitHub 形态补一步】占位名匹配不到时，按 manifest 的 repository 反查真实包名
    // （见 findInstalledByRepository 注释：回退装成 npm 名之后，再贴 GitHub 地址就是
    // 走到这里）。找到就用它——否则下面的幂等返回会把名字说错。
    if (gh !== null && !fs.existsSync(path.join(profileDir, 'node_modules', topIdRaw, 'package.json'))) {
      const byRepo = findInstalledByRepository(profileDir, spec.trim());
      if (byRepo.length > 0) {
        topIdRaw = byRepo;
      }
    }
    if (topIdRaw.length > 0
      && fs.existsSync(path.join(profileDir, 'node_modules', topIdRaw, 'package.json'))) {
      let ver = '';
      const metaPkg = readJsonSafe(path.join(profileDir, 'node_modules', topIdRaw, 'package.json'));
      if (metaPkg && typeof metaPkg.version === 'string') {
        ver = metaPkg.version;
      }
      // 【登记门控（2026-09-25 报告）】幂等分支同样按"登记到哪"的判定走：从**已落位
      // manifest 现读一次**（不能复用 topPkgForRow——那条路径没被走到）。
      const disp2 = topPackageDisposition(metaPkg);
      mergeDependencies(profileDir, [{
        name: topIdRaw, version: ver, spec: spec.trim(), exact: opts.saveExact === true,
      }]);
      if (disp2.kind === 'bundle' && opts.enabled !== false) {
        const added2 = appendProfileBundle(profileDir, topIdRaw);
        log(added2
          ? 'bundle 型包已补登记进 dsh.profile.bundles：' + topIdRaw
          : 'bundle 型包已在 dsh.profile.bundles 中：' + topIdRaw);
      }
      return {
        ok: true,
        name: topIdRaw,
        version: ver,
        installed: [],
        note: opts.enabled === false ? '包已存在，启用状态保持不变' : disp2.kind === 'bundle'
          ? '包已存在，已确认登记进 profile（重启应用后挂载生效）'
          : '包已存在（幂等；plain dependency 不登记为 profile 层）',
      };
    }
    return { ok: true, name: topIdRaw, installed: [], note: '包已存在（幂等，无需重装）' };
  }
  // 只写顶层包一行（对齐真 pnpm add 行为）：上游 installBundle 靠 dependencies
  // 的 diff 确定"装了哪一个包"（dsh-plugin-manager index.js:921-924，新增 key
  // 数 ≠1 即 ManagementFailure("ambiguous-install")）。2026-09-23 真机实测：
  // dshmarket（带依赖树的 bundle）整棵写入 → diff 出 N 个 → web UI 报"无法从
  // 依赖变更中确定装了哪一个包"。真 pnpm add 也只写 spec 一行（依赖树进
  // lock/node_modules）；端侧 dependencies 字段的唯一读者就是该 diff——cordis
  // 挂载认 node_modules 落位 + patch 行，不认它。子包明细仍完整保留在返回值
  // installed 数组（.done JSON → UI 安装详情）。
  mergeDependencies(profileDir, [{
    name: topName, version: topVersion, spec: spec.trim(), exact: opts.saveExact === true,
  }]);
  // 【登记门控（2026-09-25 报告：billion-context 装了不生效）】见 topPackageDisposition
  // 的完整证据：声明 dsh.bundle 的包落点是 **dsh.profile.bundles**（与上游 reconcile 一致），
  // **不写用户行**（它的 entry 由它自己的 patch 插入，行名对不上 ⇒ 孤儿行 + 市场 toggle 报错）。
  const disp = topPackageDisposition(topPkgForRow);
  if (disp.kind === 'bundle' && opts.enabled !== false) {
    const added = appendProfileBundle(profileDir, topName);
    log(added
      ? 'bundle 型包已登记进 dsh.profile.bundles：' + topName + '（重启应用后挂载生效）'
      : 'bundle 型包已在 dsh.profile.bundles 中：' + topName);
  } else if (disp.kind !== 'bundle') {
    log('顶层包未声明 dsh.bundle（plain dependency），只落 node_modules、不登记为 profile 层：' + topName);
  }
  return {
    ok: true,
    name: topName,
    version: topVersion,
    // 【P1-2】漂移重装时把旧版本带出来：`beforeVersion` 仅在"因版本不一致被顶掉"时存在，
    // 让 .done JSON 自证"这次为什么重装"（否则只有 installed 非空，看不出是漂移还是首次装）。
    beforeVersion: topBeforeVersion || (beforeVersions.has(topName) ? beforeVersions.get(topName) : ''),
    afterVersion: topVersion,
    installed: installed,
    registry: registry,
    note: note + githubFallbackNote,
  };
}

// ── 卸载 ──────────────────────────────────────────────────────────────
/**
 * 卸载一个插件 spec（web 插件页「卸载」通过 pnpm rm → 假壳少 .rem 请求 →
 * 本函数）。与 installSpec 同契约：{ ok, name, ... }，失败走返回值不抛。
 *
 * 删除量：node_modules/<name>、package.json 的 dependencies/peerDependencies
 * /dsh.profile.bundles 里的对应条目、.dshm-plugin-rows.yml 的 `- id: <name>` 块、
 * cordis.patch.yml 里对应的 name / - id: 行。幂等：本不存在也返回 ok。
 */
async function removeSpec(spec, opts) {
  const writer = require('./dshm-profile-writer.cjs');
  const profileDir = opts.profileDir || path.join(opts.homeDir, 'profiles', opts.profile || 'ondevice');
  fs.mkdirSync(profileDir, { recursive: true });
  writer.assertQueueOwnership(profileDir, opts.writerToken);
  return writer.withProfileWriter(profileDir, () => removeSpecOwned(spec, opts), opts.writerToken);
}

async function removeSpecOwned(spec, opts) {
  try {
    return await removeSpecInner(spec, opts);
  } catch (e) {
    // 契约同 installSpec：不抛错，失败走返回值
    return { ok: false, error: e && e.message ? e.message : String(e) };
  }
}

/**
 * 从 .dshm-plugin-rows.yml 文本里删掉 `- id: <name>` 这一块（含其缩进续行）。
 *
 * 【必须剥引号再比较（报告 7/8 的 &path: 残留行真根因）】`composeUserRows` 在下次
 * 启动时会把需要引号的 id 回写成**带引号**形式（`@scope/name` 是 YAML 保留指示符开头，
 * 不引会让 profile 起不来——见 dshm-user-rows.js 的 yamlQuote 注释），并且**回写到
 * 本文件**。于是文件里实际是：
 *     - id: '@dsh-external/dsh-client-ui-skin-maid-atelier'
 * 而本函数原先拿 `m[1] === name` 精确比较——`m[1]` 带上引号就**永远不等于**裸名
 * ⇒ 行删不掉。这也解释了报告里的现象：node_modules 与依赖都删干净了（那两处用的是
 * 裸名集合，不受引号影响），**唯独这一行留着**。
 * 修法：剥掉成对的单/双引号（与 dshm-user-rows.js 的 prefilterUserRows 同款处理）。
 */
function removeRowBlockById(rowsText, name) {
  const lines = rowsText.split('\n');
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const m = /^-\s+id:\s*([^\s#]+)/.exec(line);
    if (m !== null) {
      let rawId = m[1];
      if ((rawId.startsWith("'") && rawId.endsWith("'"))
        || (rawId.startsWith('"') && rawId.endsWith('"'))) {
        rawId = rawId.slice(1, -1);
      }
      if (rawId === name) {
        i += 1;
        while (i < lines.length && /^\s/.test(lines[i]) && lines[i].trim().length > 0) {
          i += 1;
        }
        continue;
      }
    }
    out.push(line);
    i += 1;
  }
  return out.join('\n');
}

/**
 * 与 removeRowBlockById 同款，但按**后缀**匹配 id（`&path:` 皮肤专用）。
 *
 * 【为什么需要后缀而不是相等】`&path:` 皮肤在 profile 里登记的是**子目录 manifest 的
 * 完整 name**（带 scope，如 `@dsh-external/dsh-client-ui-skin-maid-atelier`），而卸载时
 * 手上只有 spec 与子目录名 `maid-atelier`。scope 前缀只存在于仓库的 manifest 里——
 * 若那棵树已被删（正是"包与依赖都清了、行还在"的残局），就永远推不出完整名。
 * 但完整名一定**以子目录名结尾**，故用后缀判定。
 *
 * 【边界安全：必须带分隔符或完全相等】
 * 只用 `endsWith(suffix)` 会让子目录名 `link` 误删 `@x/orca-link` 吗？后缀是
 * `-link` 才算词边界——所以要求：要么完全相等，要么后缀前一个字符是 `-`、`/`、`@`
 * 之一（包名里可能出现的分隔符）。这样 `link` 不会匹配 `orca-link`，
 * 而 `maid-atelier` 能匹配 `…-maid-atelier`。宁可少删（可由报告的人工清理兜底），
 * 不可误删（误删会让用户的其他插件静默消失）。
 */
function removeRowBlockByIdSuffix(rowsText, suffix) {
  if (!suffix || suffix.length === 0) {
    return rowsText;
  }
  const lines = rowsText.split('\n');
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const m = /^-\s+id:\s*([^\s#]+)/.exec(line);
    if (m !== null) {
      let rawId = m[1];
      if ((rawId.startsWith("'") && rawId.endsWith("'"))
        || (rawId.startsWith('"') && rawId.endsWith('"'))) {
        rawId = rawId.slice(1, -1);
      }
      const isMatch = rawId === suffix || (rawId.endsWith(suffix)
        && ['-', '/', '@'].includes(rawId.charAt(rawId.length - suffix.length - 1)));
      if (isMatch) {
        i += 1;
        while (i < lines.length && /^\s/.test(lines[i]) && lines[i].trim().length > 0) {
          i += 1;
        }
        continue;
      }
    }
    out.push(line);
    i += 1;
  }
  return out.join('\n');
}

/** 从 spec 文本剥离范围/版本，还原成纯包名（@scope/name 或 name）。 */
/** npm 包名合法性（与 dshm-update-transaction 的 packageName 同口径）。 */
function isSafePackageName(name) {
  return typeof name === 'string'
    && /^(?:@[a-zA-Z0-9._-]+\/)?[a-zA-Z0-9._-]+$/.test(name)
    && name !== '.' && name !== '..';
}

function barePackageName(spec) {
  let s = String(spec || '').trim();
  const slash = s.indexOf('/');
  if (s.startsWith('@') && slash !== -1) {
    const verAt = s.indexOf('@', slash + 1);
    if (verAt !== -1) {
      s = s.slice(0, verAt);
    }
    return s;
  }
  const at = s.indexOf('@');
  if (at > 0) {
    s = s.slice(0, at);
  }
  return s;
}

async function removeSpecInner(spec, opts) {
  const homeDir = opts.homeDir;
  const profile = opts.profile || 'ondevice';
  const log = typeof opts.log === 'function' ? opts.log : () => {};
  if (!homeDir || typeof spec !== 'string' || spec.trim().length === 0) {
    return { ok: false, error: '参数缺失（homeDir/spec）' };
  }
  const name = barePackageName(spec);
  if (!name) {
    return { ok: false, error: '无法识别包名：' + spec };
  }
  const profileDir = (typeof opts.profileDir === 'string' && opts.profileDir.length > 0)
    ? opts.profileDir
    : path.join(homeDir, 'profiles', profile);

  /*
   * 【`&path:` 皮肤卸载后用户行残留】——报告 7 §2 / 报告 8 §1
   *
   * 现象：卸载后包与依赖都删干净了（依赖: 0），`.dshm-plugin-rows.yml` 仍留着
   * `- id: '@dsh-external/dsh-client-ui-skin-maid-atelier'`。
   *
   * 【根因有两层，都要治】
   *   ① **名字来源不同**：安装时写进行的名字来自**子目录 manifest 的 `package.json.name`**
   *      （`&path:` 皮肤的真实包名），而卸载只拿 spec 解析出的一个名字
   *      （GitHub 占位名 `owner--repo`、或市场展示名）⇒ 不是同一个字符串。
   *   ② **引号**（真正的拦路虎，见 removeRowBlockById 注释）：`composeUserRows` 会把
   *      `@scope/name` 回写成带引号的 `- id: '@scope/name'` 并落盘，而比较用的是裸名
   *      ⇒ 永远匹配不上。**只修 ① 不修 ② 仍然删不掉**——这正是报告 7 修过、报告 8
   *      又复现的原因。
   *
   * 【修法】候选名集合（多路匹配）+ removeRowBlockById 剥引号比较：
   *   ① spec 解析出的名字（覆盖 npm 与无 subpath 的 GitHub 包）；
   *   ② **已装 manifest 的 `name`**：从 profile `dependencies` 里找出"值就是这个 spec"
   *      的条目名——这是最可靠的一路，因为安装时写进 dependencies 的正是它；
   *   ③ `&path:` 的子目录名兜底（manifest 已丢但行还在时）。
   */
  const candidates = new Set();
  // ① spec 解析出的名字：**只在它看起来像包名时才收**。GitHub 形态的 spec 整串是
  //    `github:owner/repo#ref&path:/x`，那个串不是包名，收进候选只会让日志噪声
  //    （实测：候选里出现整条 spec）。npm 形态（`name` / `@scope/name`）才收。
  if (parseGitHub(name) === null && isSafePackageName(name)) {
    candidates.add(name);
  }
  // ② 从 profile dependencies 反查真实 name
  try {
    const pkgPath0 = path.join(profileDir, 'package.json');
    const pkg0 = readJsonSafe(pkgPath0);
    const deps0 = pkg0 && typeof pkg0 === 'object' && pkg0.dependencies && typeof pkg0.dependencies === 'object'
      ? pkg0.dependencies : {};
    const specTrim = spec.trim();
    for (const depName of Object.keys(deps0)) {
      const depSpec = String(deps0[depName]);
      // 依赖值就是安装时写的请求 spec（见 mergeDependencies 的 dependencyValueFor）：
      // 与本 spec 相同、或去掉 #ref 后主干相同，即认定是同一个包。
      const sameSpec = depSpec === specTrim
        || depSpec.split('#')[0] === specTrim.split('#')[0];
      if (sameSpec) {
        candidates.add(depName);
      }
    }
  } catch (e) {
    // 读不到就只靠 ①/③
  }
  /*
   * ③ `&path:` 子目录名 —— **按后缀匹配**，不是精确相等。
   *
   * 【为什么后缀】`&path:` 皮肤在 profile 里登记的真实包名是**子目录 manifest 的 name**，
   * 而它是带 scope 的完整名（如 `@dsh-external/dsh-client-ui-skin-maid-atelier`），
   * 光凭子目录名 `maid-atelier` **推不出** scope 前缀（那来自仓库里的 manifest，
   * 此刻可能已被删掉、依赖也已清空——报告实测的正是这种"包与依赖都不在了"的残局）。
   * 但它一定是"以子目录名结尾"的（`…-maid-atelier` / `…/maid-atelier` / `maid-atelier`）。
   * 故对**行 id** 用后缀匹配：能删掉孤儿行，又不会误伤别的包
   * （子目录名本身足够独特；且精确匹配仍走 ①/②）。
   */
  let suffixCandidates = [];
  try {
    const gh = parseGitHub(spec.trim());
    if (gh !== null && typeof gh.subpath === 'string' && gh.subpath.length > 0) {
      const seg = gh.subpath.split('/').filter((s) => s.length > 0 && s !== '.');
      if (seg.length > 0) {
        const base = seg[seg.length - 1];
        candidates.add(base);
        suffixCandidates.push(base);
      }
    }
  } catch (e) {
    // 解析失败不影响其余路径
  }
  /*
   * ④ GitHub 形态的兜底：`github:owner/repo[-#ref]`（无 `&path:`）在 profile 里登记的
   * 真实包名无从预知（是仓库里 manifest 的 name），候选 ② 只能靠 dependencies 反查；
   * 若那一步没命中（例如依赖已被手工清掉），至少还能按 `owner--repo` 占位名清一次。
   * 【为什么必须有这条】报告实测过"包与依赖都删了"的情形——依赖已不在 package.json，
   * ② 就查不到；此时若 names 为空，四次清理**一个都不执行**，卸载变成 no-op。
   */
  try {
    const gh0 = parseGitHub(spec.trim());
    if (gh0 !== null) {
      candidates.add(gh0.owner + '--' + gh0.repo);
    }
  } catch (e) {
    // 忽略
  }
  const names = Array.from(candidates);
  if (names.length === 0) {
    // 极端情况：连占位名都构造不出（spec 形态前所未见）。如实返回，不假装清干净。
    return { ok: false, error: '无法从 spec 推出任何候选包名：' + spec };
  }
  log('卸载候选项（spec 名 / 已装 manifest 名 / 子目录名 / GitHub 占位名）：' + names.join('、'));
  const removed = [];

  for (const name of names) {
    /* 【安全】候选名可能来自 spec 原文、已装 manifest 或子目录名；不是合法 npm 包名
     * 或解析后越出 node_modules 的一律跳过（否则 `..` 会让下面 rmSync 删到 profile/home）。 */
    if (!isSafePackageName(name)) {
      log('卸载候选项不是合法包名，跳过：' + String(name).slice(0, 80));
      continue;
    }
    // 1) node_modules/<name>
    const nmDest = path.join(profileDir, 'node_modules', name);
    if (!path.resolve(nmDest).startsWith(path.resolve(profileDir, 'node_modules') + path.sep)) {
      log('卸载路径越界，跳过：' + String(name).slice(0, 80));
      continue;
    }
    if (fs.existsSync(nmDest)) {
      fs.rmSync(nmDest, { recursive: true, force: true });
      removed.push('node_modules/' + name);
      log('已删除包目录：' + name);
    }
  }

  // 2) profile/package.json：dependencies / peerDependencies / dsh.profile.bundles
  const pkgPath = path.join(profileDir, 'package.json');
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = readJsonSafe(pkgPath);
      let changed = false;
      if (pkg && typeof pkg === 'object' && !Array.isArray(pkg)) {
        for (const field of ['dependencies', 'peerDependencies']) {
          const deps = pkg[field];
          if (deps !== null && typeof deps === 'object' && !Array.isArray(deps)) {
            for (const n of names) {
              if (Object.prototype.hasOwnProperty.call(deps, n)) {
                delete deps[n];
                changed = true;
              }
            }
          }
        }
        const bundles = pkg.dsh && pkg.dsh.profile && Array.isArray(pkg.dsh.profile.bundles)
          ? pkg.dsh.profile.bundles : null;
        if (bundles !== null) {
          const kept = bundles.filter((b) => !names.includes(b));
          if (kept.length !== bundles.length) {
            pkg.dsh.profile.bundles = kept;
            changed = true;
          }
        }
      }
      if (changed) {
        fs.writeFileSync(pkgPath, JSON.stringify(pkg ?? {}, null, 2) + '\n', 'utf8');
        removed.push('package.json 依赖');
      }
    } catch (e) {
      log('更新 package.json 失败（忽略）：' + e.message);
    }
  }

  // 3) 用户插件行 .dshm-plugin-rows.yml —— 对每个候选名都删一次块
  const rowsPath = path.join(profileDir, '.dshm-plugin-rows.yml');
  if (fs.existsSync(rowsPath)) {
    try {
      let rows = fs.readFileSync(rowsPath, 'utf8');
      let hit = false;
      for (const n of names) {
        const next = removeRowBlockById(rows, n);
        if (next !== rows) {
          rows = next;
          hit = true;
        }
      }
      // `&path:` 皮肤：按**后缀**再扫一遍（见 suffixCandidates 注释——scope 前缀推不出来）
      for (const suffix of suffixCandidates) {
        const next = removeRowBlockByIdSuffix(rows, suffix);
        if (next !== rows) {
          rows = next;
          hit = true;
        }
      }
      if (hit) {
        fs.writeFileSync(rowsPath, rows, 'utf8');
        removed.push('用户插件行');
      }
    } catch (e) {
      log('更新用户插件行失败（忽略）：' + e.message);
    }
  }

  // 4) cordis.patch.yml 里对应的 name / - id: 行（同样对每个候选名）
  const patchPath = path.join(profileDir, 'cordis.patch.yml');
  if (fs.existsSync(patchPath)) {
    try {
      const patch = fs.readFileSync(patchPath, 'utf8');
      // 行首可能带缩进（patch 里 name/id 常在列表项内），故用正则而不是全串相等，
      // 同时统一剥掉可选引号——与 removeRowBlockById 的引号口径一致。
      const isTargetLine = (line) => {
        const m = /^\s*(?:name|- id):\s*([^\s#]+)\s*$/.exec(line);
        if (m === null) {
          return false;
        }
        let id = m[1];
        if ((id.startsWith("'") && id.endsWith("'")) || (id.startsWith('"') && id.endsWith('"'))) {
          id = id.slice(1, -1);
        }
        if (names.includes(id)) {
          return true;
        }
        for (const suffix of suffixCandidates) {
          if (id === suffix
            || (id.endsWith(suffix) && ['-', '/', '@'].includes(id.charAt(id.length - suffix.length - 1)))) {
            return true;
          }
        }
        return false;
      };
      const next = patch.split('\n').filter((l) => !isTargetLine(l)).join('\n');
      if (next !== patch) {
        if (checkOverlayText(next).ok) {
          fs.writeFileSync(patchPath, next, 'utf8');
          removed.push('cordis.patch.yml');
        } else {
          log('cordis.patch.yml 移除行后校验失败（保留旧文件）');
        }
      }
    } catch (e) {
      log('更新 cordis.patch.yml 失败（忽略）：' + e.message);
    }
  }

  return {
    ok: true,
    name,
    removed,
    note: removed.length > 0 ? '已卸载（重启应用后正式生效）' : '该插件本不存在（幂等）',
  };
}

module.exports = {
  installSpec,
  canInstallCatalogLink,
  removeSpec,
  extractTar,
  resolveSpec,
  readRegistry,
  normalizeRegistry,
  DEFAULT_REGISTRY,
  dshmSkinAlias,
  readInstalledVersion,
  versionDrifted,
  selectRegistryVersion,
  optionalDependencyApplies,
  parseNpm,
  enqueuePackageDependencies,
  isSafePackageName,
  externalCodexBinary,
  externalCodexCaFile,
  installExternalCodexShim,
  patchCodexSubagentForExternalCodex,
  patchClaudeSubagentForJsCli,
  placementLoadabilityReason,
  // 【为什么导出这两个纯函数】它们的判据是"猜测"性质的（下探哪个目录、回退到哪个包），
  // 靠集成测试只能覆盖到手上恰好有的那几个仓库。导出后可在门禁里用临时目录把边界
  // （多候选、node_modules 干扰、不同仓库、repository 缺失）逐条钉住，零网络。
  findPackageRoots,
  repositoryMatchesRequest,
};
