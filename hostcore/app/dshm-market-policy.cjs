'use strict';
/*
 * dshm-market-policy.cjs —— 把 DSHM 专属插件目录登记进 dshmarket 的默认 policy。
 *
 * 背景：DSHM 的插件市场仍是上游 dshmarket（不替换），DSHM 专属插件以
 * “附加目录（catalog）”的形式并入。dshmarket 1.78.0 起从
 * `<DSH_HOME>/dsh-market/policy.json` 读取 `catalogs`，但随包没有这个文件；
 * 由宿主在启动、装载核心树之前补一份，做到“装好 dshmarket 就自带 DSHM 专属
 * 收集”。
 *
 * 【为什么目录用本地文件而不是远端 URL —— 2026-12-19 真机证据】
 * 原先条目直接指向 `cdn.jsdelivr.net/gh/sol5766/dshm-market@main/plugins.json`。
 * 真机（手机档）上该主机时通时断：同一时刻连打 4 次只有 1 次 200，其余
 * `read ECONNRESET`；市场日志里因此留下
 * `catalog source "dshm-exclusive" … could not be read — network: read ECONNRESET`，
 * 界面表现为「DSHM 专属插件」整个目录读不出来。同一时刻
 * `gcore.jsdelivr.net`、`raw.githubusercontent.com` 都是 200。
 * 所以这里把目录**落到磁盘**：policy 条目用 dshmarket 支持的绝对路径 `file:`，
 * 市场读盘不受网络抖动影响；内容由宿主在启动后（以及每次启动）从多个镜像
 * 后台刷新，镜像全挂时保留上一次的好副本，全新安装时用内置快照兜底。
 *
 * 约束：
 *   · 默认公共目录保持开启（不写 publicCatalog:false，不覆盖用户其它策略）；
 *   · 已存在合法 policy.json 时只追加/迁移 DSHM 目录条目，其余字段原样保留；
 *     旧版本写下的远端 URL 条目（同 id 或同 url）就地迁移成 file 条目；
 *   · 文件损坏时宁可不动（dshmarket 自行按 fail-closed 处理），也不覆盖用户配置；
 *   · 用户显式指定 DSH_MARKET_POLICY 环境变量时跳过（那个优先级更高）；
 *   · 写文件用同目录临时文件 + rename，失败不破坏旧文件；
 *   · 目录内容刷新是后台任务，`DSHM_MARKET_CATALOG_REFRESH=off` 可关闭（离线门禁用）。
 */
const fs = require('node:fs');
const path = require('node:path');

const CATALOG_ID = 'dshm-exclusive';
const CATALOG_LABEL = Object.freeze({ zh: 'DSHM 专属插件', en: 'DSHM Exclusive' });
const AUTO_OFF_ENV = 'DSHM_MARKET_DEFAULT_CATALOG';
const REFRESH_OFF_ENV = 'DSHM_MARKET_CATALOG_REFRESH';

/**
 * 目录内容的镜像：按可用性排序，刷新时逐个试，第一个成功即停。
 *
 * raw.githubusercontent.com 排第一：jsDelivr 的 @main 入口有独立 CDN 缓存
 * （实测 gcore.jsdelivr.net 在推送后仍回旧版本，purge 也清不掉），刷新时若
 * 命中旧副本，目录会被写回旧版本。raw 直接取 GitHub 默认分支，推送后立即可见。
 */
const CATALOG_MIRRORS = Object.freeze([
  'https://raw.githubusercontent.com/sol5766/dshm-market/main/plugins.json',
  'https://cdn.jsdelivr.net/gh/sol5766/dshm-market@main/plugins.json',
  'https://testingcf.jsdelivr.net/gh/sol5766/dshm-market@main/plugins.json',
  'https://gcore.jsdelivr.net/gh/sol5766/dshm-market@main/plugins.json',
]);

/** 历史版本写进 policy 的远端地址（用于旧条目迁移）。 */
const LEGACY_URLS = new Set([
  'https://cdn.jsdelivr.net/gh/sol5766/dshm-market@main/plugins.json',
  'https://gcore.jsdelivr.net/gh/sol5766/dshm-market@main/plugins.json',
  'https://testingcf.jsdelivr.net/gh/sol5766/dshm-market@main/plugins.json',
  'https://raw.githubusercontent.com/sol5766/dshm-market/main/plugins.json',
]);

const REFRESH_TIMEOUT_MS = 8000;
const REFRESH_DELAY_MS = 1500;

/** 全新安装、离线首启时的兜底目录（随包快照，后台刷新成功即被替换）。 */
const BUNDLED_CATALOG = Object.freeze({
  "name": "dshm-exclusive",
  "label": {
    "zh": "DSHM 专属插件",
    "en": "DSHM Exclusive"
  },
  "url": "https://github.com/sol5766/dshm-market",
  "updated": "2026-12-30",
  "count": 5,
  "categories": {
    "theme": {
      "zh": "主题与外观",
      "en": "Themes & Appearance"
    },
    "fun": {
      "zh": "娱乐",
      "en": "Just for Fun"
    }
  },
  "plugins": [
    {
      "name": "dsh-official-brand",
      "owner": "sol5766",
      "url": "https://github.com/sol5766/origin_dshm",
      "category": "theme",
      "description": {
        "zh": "还原上游 dsh 官方品牌面：把 DSHM 品牌垫片替换掉的品牌标、字标、会话 Hero、文档标题与页面图标恢复为官方原版。仅限 DSHM 用户安装；其他 dsh 端形态效果未知，请勿安装。",
        "en": "Restores the upstream dsh official brand surface in DSHM: the logo, wordmark, conversation hero, document title and page icons replaced by the DSHM brand shim return to the official originals. For DSHM users only; do not install on other dsh builds."
      },
      "npm": null,
      "version": "1.0.1",
      "install": "dsh plugin --profile web add github:sol5766/origin_dshm",
      "added": "2026-12-16"
    },
    {
      "name": "dsh-hachimi",
      "owner": "sol5766",
      "url": "https://github.com/sol5766/dsh-hachimi",
      "category": "fun",
      "description": {
        "zh": "DSHM 桌面猫咪桌宠插件：Agent 敲键盘、跑工具时抬爪甩尾，支持 /hachimi 命令与工具主动互动。复用 DSHM 内置桌宠透明浮窗通道（PetAbility / PetWeb / petBridge），只在本地内存维护状态，不联网。",
        "en": "A desktop cat pet for DSHM: it raises a paw and wags its tail while the agent types or runs tools, with a /hachimi command and a tool for interaction. It runs in DSHM's built-in transparent pet window channel (PetAbility / PetWeb / petBridge) and keeps state in memory only — no network."
      },
      "npm": null,
      "version": "0.1.1",
      "install": "dsh plugin --profile web add github:sol5766/dsh-hachimi",
      "added": "2026-12-16"
    },
    {
      "name": "dshm-pet",
      "owner": "sol5766",
      "url": "https://github.com/sol5766/dshm-pet",
      "category": "fun",
      "description": {
        "zh": "DSHM 专属桌宠插件：基于 dsh-pet 的蓝色大肥鱼，开箱适配 DSHM 原生浮窗与 DSH 页面，设置切换显示位置无需重启。请先卸载旧 dsh-pet 插件再安装；仅限 DSHM。",
        "en": "A DSHM-exclusive desktop pet based on dsh-pet: out-of-the-box support for DSHM's native pet window and the DSH page, with no restart needed when switching display targets. Uninstall the old dsh-pet plugin first; DSHM only."
      },
      "npm": null,
      "version": "0.4.14-dshm.2",
      "install": "dsh plugin --profile web add github:sol5766/dshm-pet",
      "added": "2026-12-18"
    },
    {
      "name": "dshm-animal-pet",
      "owner": "sol5766",
      "url": "https://github.com/sol5766/dshm-animal-pet",
      "category": "fun",
      "description": {
        "zh": "DSHM Q 版动物桌宠：把六只动物（虎鲸 / 机械鱼 / 大肥鱼）做成原生桌宠，拖动移动窗口、单击切换动物并记住上次选择。自带 /dsh-pet-native 渲染页与图片，不依赖 dsh-pet；仅限 DSHM 2in1。",
        "en": "A DSHM Q-style animal desktop pet: six animals (orca, robot fish, chubby fish) rendered in the native pet window, with drag-to-move, click-to-switch and remembered selection. Ships its own /dsh-pet-native page and images, no dsh-pet dependency; DSHM 2in1 only."
      },
      "npm": null,
      "version": "0.1.0",
      "install": "dsh plugin --profile web add github:sol5766/dshm-animal-pet",
      "added": "2026-12-24"
    },
    {
      "name": "dsh-purge-community",
      "owner": "sol5766",
      "url": "https://github.com/sol5766/dshm-purge",
      "category": "fun",
      "description": {
        "zh": "DSHM 适配版 dsh-purge Community 1.9.4：状态自检、提示词与规则管理、本机备份与回滚、演练台；已适配鸿蒙端侧宿主定位、Web 布局、冷启动重启与 0.4.0-rc.1 补丁锚点。仅限 DSHM 安装。",
        "en": "DSHM-adapted dsh-purge Community 1.9.4: self-check, prompt and rule management, local backup and rollback, and a redteam playground. Adapted for DSHM's on-device host detection, web layout, cold restart, and 0.4.0-rc.1 patch anchors. DSHM only."
      },
      "npm": null,
      "version": "1.9.4",
      "install": "dsh plugin --profile web add github:sol5766/dshm-purge",
      "added": "2026-12-30"
    }
  ]
});

/**
 * 随包固定、且远端目录可能尚未收录的插件名。
 *
 * 目录文件每次启动都会被远端镜像整份覆盖；远端目录（sol5766/dshm-market）更新有滞后，
 * 如果不补回，随应用发布的本地插件会在刷新后从市场里“消失”。这里只钉名字：
 * 远端一旦收录同名条目就不再重复追加。
 */
const PINNED_BUNDLED_PLUGINS = Object.freeze(['dshm-animal-pet', 'dsh-purge-community']);

/** 把随包固定插件补进远端目录（按 name 去重）；结构不对时原样返回交给校验。 */
function mergePinnedBundled(doc) {
  if (!doc || typeof doc !== 'object' || !Array.isArray(doc.plugins)) return doc;
  const names = new Set(doc.plugins
    .filter((item) => item && typeof item === 'object' && typeof item.name === 'string')
    .map((item) => item.name));
  const missing = BUNDLED_CATALOG.plugins.filter((item) => PINNED_BUNDLED_PLUGINS.includes(item.name) && !names.has(item.name));
  if (missing.length === 0) return doc;
  const plugins = doc.plugins.concat(missing);
  return { ...doc, plugins, count: plugins.length };
}

function marketDir(homeDir) {
  return path.join(homeDir, 'dsh-market');
}

function catalogFilePath(homeDir) {
  return path.join(marketDir(homeDir), 'catalogs', 'dshm-exclusive.json');
}

/** 目录文档至少要能被 dshmarket 的 cleanEntries 接受：plugins 是对象数组且 name/url 齐全。 */
function isValidCatalog(doc) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return false;
  if (!Array.isArray(doc.plugins) || doc.plugins.length === 0) return false;
  return doc.plugins.every((item) => item && typeof item === 'object'
    && typeof item.name === 'string' && item.name.length > 0
    && typeof item.url === 'string' && /^https?:\/\//iu.test(item.url));
}

function readJsonFile(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    return e && e.code === 'ENOENT' ? undefined : null;
  }
}

function writeAtomic(file, body, mode) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmp, body, { mode });
    fs.renameSync(tmp, file);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch (ignore) { /* ignore */ }
    throw e;
  }
}

/**
 * 确保本地目录文件存在且可读；缺文件或内容不合法时用随包快照重建。
 * 不合法但存在的文件会被覆盖——它只由本模块维护，坏了就没有别的用途。
 *
 * @returns {{ path: string, seeded: boolean, refreshed: boolean }}
 */
function ensureCatalogFile(homeDir) {
  const file = catalogFilePath(homeDir);
  const doc = readJsonFile(file);
  if (doc !== undefined && doc !== null && isValidCatalog(doc)) {
    /*
     * 旧版本留下的目录文件没有新加的随包固定插件：这里补一次，
     * 保证离线/刷新关闭的机器也能在市场里看到它。
     */
    const merged = mergePinnedBundled(doc);
    if (merged !== doc) {
      writeAtomic(file, JSON.stringify(merged, null, 2) + '\n', 0o600);
      return { path: file, seeded: false, refreshed: true };
    }
    return { path: file, seeded: false, refreshed: false };
  }
  writeAtomic(file, JSON.stringify(BUNDLED_CATALOG, null, 2) + '\n', 0o600);
  return { path: file, seeded: true, refreshed: false };
}

/**
 * 从镜像刷新目录文件。后台执行、失败静默（保留旧文件），永远不抛。
 * @returns {Promise<boolean>} 是否写入了新内容
 */
async function refreshCatalogFile(homeDir, env) {
  if (String(env[REFRESH_OFF_ENV] || '').toLowerCase() === 'off') return false;
  if (typeof globalThis.fetch !== 'function') return false;
  const file = catalogFilePath(homeDir);
  const previous = readJsonFile(file);
  const previousBody = previous === undefined ? '' : JSON.stringify(previous, null, 2) + '\n';
  for (const url of CATALOG_MIRRORS) {
    try {
      const response = await globalThis.fetch(url, {
        headers: { accept: 'application/json', 'user-agent': 'dshm-host/market-catalog' },
        signal: AbortSignal.timeout(REFRESH_TIMEOUT_MS),
      });
      if (!response.ok) continue;
      const doc = mergePinnedBundled(await response.json());
      if (!isValidCatalog(doc)) continue;
      const body = JSON.stringify(doc, null, 2) + '\n';
      if (body === previousBody) return false;
      writeAtomic(file, body, 0o600);
      return true;
    } catch (e) {
      /* 换下一个镜像；全挂时保留旧副本 */
    }
  }
  return false;
}

/** 延后、且不 keep-alive 的后台刷新（不阻塞启动、不影响进程退出）。 */
function scheduleRefresh(homeDir, env) {
  if (String(env[REFRESH_OFF_ENV] || '').toLowerCase() === 'off') return;
  const timer = setTimeout(() => {
    Promise.resolve()
      .then(() => refreshCatalogFile(homeDir, env))
      .catch(() => { /* 静默：目录刷新失败不影响启动 */ });
  }, REFRESH_DELAY_MS);
  if (typeof timer.unref === 'function') timer.unref();
}

function isOurEntry(item) {
  if (!item || typeof item !== 'object') return false;
  if (item.id === CATALOG_ID) return true;
  return typeof item.url === 'string' && LEGACY_URLS.has(item.url);
}

function fileEntry(file) {
  return { id: CATALOG_ID, label: { ...CATALOG_LABEL }, file };
}

/**
 * 确保默认 policy 中存在 DSHM 专属目录（本地文件源）。
 *
 * @param {{ homeDir?: string, env?: Record<string, string|undefined>, refresh?: boolean }} [opts]
 * @returns {{ changed: boolean, path: string, reason: string, catalogPath?: string }}
 */
function ensureMarketPolicy(opts) {
  const homeDir = opts && typeof opts.homeDir === 'string' ? opts.homeDir : '';
  const env = (opts && opts.env) || process.env;
  const wantRefresh = !opts || opts.refresh !== false;
  if (!homeDir) return { changed: false, path: '', reason: 'no-home' };
  if (env[`DSH_MARKET_POLICY`]) {
    return { changed: false, path: '', reason: 'env-policy' };
  }
  if (String(env[AUTO_OFF_ENV] || '').toLowerCase() === 'off') {
    return { changed: false, path: '', reason: 'disabled' };
  }

  const catalog = ensureCatalogFile(homeDir);
  const entry = fileEntry(catalog.path);

  const dir = marketDir(homeDir);
  const file = path.join(dir, 'policy.json');
  let raw = null;
  let existed = false;
  try {
    raw = fs.readFileSync(file, 'utf8');
    existed = true;
  } catch (e) {
    if (!e || e.code !== 'ENOENT') throw e;
  }

  let policy;
  let reason = 'created';
  if (existed) {
    try {
      policy = JSON.parse(raw);
    } catch (e) {
      return { changed: false, path: file, reason: 'invalid-json', catalogPath: catalog.path };
    }
    if (!policy || typeof policy !== 'object' || Array.isArray(policy)) {
      return { changed: false, path: file, reason: 'invalid-policy', catalogPath: catalog.path };
    }
    if (policy.catalogs !== undefined && !Array.isArray(policy.catalogs)) {
      return { changed: false, path: file, reason: 'invalid-catalogs', catalogPath: catalog.path };
    }
    const catalogs = Array.isArray(policy.catalogs) ? policy.catalogs : [];
    const index = catalogs.findIndex(isOurEntry);
    if (index >= 0) {
      const current = catalogs[index];
      const sameFile = current.file === entry.file;
      const hasUrl = typeof current.url === 'string' && current.url.length > 0;
      if (sameFile && !hasUrl) {
        if (wantRefresh) scheduleRefresh(homeDir, env);
        return { changed: false, path: file, reason: 'already-registered', catalogPath: catalog.path };
      }
      const nextCatalogs = catalogs.slice();
      nextCatalogs[index] = entry;
      policy = { ...policy, catalogs: nextCatalogs };
      reason = 'migrated';
    } else {
      policy = { ...policy, catalogs: [...catalogs, entry] };
      reason = 'merged';
    }
  } else {
    policy = { catalogs: [entry] };
  }

  writeAtomic(file, JSON.stringify(policy, null, 2) + '\n', 0o600);
  if (wantRefresh) scheduleRefresh(homeDir, env);
  return { changed: true, path: file, reason, catalogPath: catalog.path };
}

module.exports = {
  ensureMarketPolicy,
  refreshCatalogFile,
  CATALOG_ID,
  CATALOG_LABEL,
  CATALOG_MIRRORS,
  AUTO_OFF_ENV,
  REFRESH_OFF_ENV,
};
