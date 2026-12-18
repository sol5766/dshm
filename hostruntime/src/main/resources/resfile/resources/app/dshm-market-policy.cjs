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
 * 约束：
 *   · 默认公共目录保持开启（不写 publicCatalog:false，不覆盖用户其它策略）；
 *   · 已存在合法 policy.json 时只追加缺失的目录条目，其余字段原样保留；
 *   · 文件损坏时宁可不动（dshmarket 自行按 fail-closed 处理），也不覆盖用户配置；
 *   · 用户显式指定 DSH_MARKET_POLICY 环境变量时跳过（那个优先级更高）；
 *   · 写文件用同目录临时文件 + rename，失败不破坏旧文件。
 */
const fs = require('node:fs');
const path = require('node:path');

const CATALOG_ID = 'dshm-exclusive';
const CATALOG_URL = 'https://cdn.jsdelivr.net/gh/sol5766/dshm-market@main/plugins.json';
const CATALOG_LABEL = Object.freeze({ zh: 'DSHM 专属插件', en: 'DSHM Exclusive' });
const AUTO_OFF_ENV = 'DSHM_MARKET_DEFAULT_CATALOG';

function defaultCatalogEntry() {
  return {
    id: CATALOG_ID,
    label: { ...CATALOG_LABEL },
    url: CATALOG_URL,
  };
}

/**
 * 确保默认 policy 中存在 DSHM 专属目录。
 *
 * @param {{ homeDir?: string, env?: Record<string, string|undefined> }} [opts]
 * @returns {{ changed: boolean, path: string, reason: string }}
 */
function ensureMarketPolicy(opts) {
  const homeDir = opts && typeof opts.homeDir === 'string' ? opts.homeDir : '';
  const env = (opts && opts.env) || process.env;
  if (!homeDir) return { changed: false, path: '', reason: 'no-home' };
  if (env[`DSH_MARKET_POLICY`]) {
    return { changed: false, path: '', reason: 'env-policy' };
  }
  if (String(env[AUTO_OFF_ENV] || '').toLowerCase() === 'off') {
    return { changed: false, path: '', reason: 'disabled' };
  }

  const dir = path.join(homeDir, 'dsh-market');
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
      return { changed: false, path: file, reason: 'invalid-json' };
    }
    if (!policy || typeof policy !== 'object' || Array.isArray(policy)) {
      return { changed: false, path: file, reason: 'invalid-policy' };
    }
    if (policy.catalogs !== undefined && !Array.isArray(policy.catalogs)) {
      return { changed: false, path: file, reason: 'invalid-catalogs' };
    }
    const catalogs = Array.isArray(policy.catalogs) ? policy.catalogs : [];
    const already = catalogs.some((item) => item && typeof item === 'object'
      && (item.id === CATALOG_ID || item.url === CATALOG_URL));
    if (already) return { changed: false, path: file, reason: 'already-registered' };
    policy = { ...policy, catalogs: [...catalogs, defaultCatalogEntry()] };
    reason = 'merged';
  } else {
    policy = { catalogs: [defaultCatalogEntry()] };
  }

  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const body = JSON.stringify(policy, null, 2) + '\n';
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmp, body, { mode: 0o600 });
    fs.renameSync(tmp, file);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch (ignore) { /* ignore */ }
    throw e;
  }
  return { changed: true, path: file, reason };
}

module.exports = {
  ensureMarketPolicy,
  CATALOG_ID,
  CATALOG_URL,
  CATALOG_LABEL,
  AUTO_OFF_ENV,
};
