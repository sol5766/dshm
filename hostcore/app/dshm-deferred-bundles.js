'use strict';
/*
 * dshm-deferred-bundles.js —— 用户安装 bundle 的「延迟挂载」清单生成器
 * （2026-11-26，启动提速第二轮）
 *
 * ── 解决什么 ─────────────────────────────────────────────────────────────
 * 手机端启动实测：BOOT_45_PROFILE_START → SERVER-LISTENING 占 host-ready 的 95%
 * 以上，其中用户从插件市场装的 bundle（当前是 dshmarket）与核心 bundle 一起在
 * profile boot 里**同步**逐个 import。它不在首屏必需路径上，却把整个宿主启动
 * 拖长数秒；而核心容器 SHA-256 缓存 / 延迟 import / 快速轮询（A/B/C）只覆盖
 * 百毫秒级 ⇒ 用户"感受不到优化"。
 *
 * 本模块在 profile boot **之前**做三件事：
 *   ① 用上游 dsh-app-boot 自己的解析器读出每个用户 bundle 的 cordis.patch.yml；
 *   ② 只对"pure insert"的 bundle 生成延迟清单（.dshm-deferred-bundles.json），
 *      并把它们的行（id/name/config/disabled）原样记下来；
 *   ③ 把这些 bundle 从 `dsh.profile.bundles` 里移出（**保留 dependencies**，
 *      插件页/卸载逻辑仍能识别"已安装"）。
 * 随后宿主照常 runProfile（核心 bundle 全量加载，首屏立即可用）。
 * runProfile 返回后 `restoreDeferredBundles` 把 bundle 写回 manifest——
 * `dsh-hmr` 监视着这个文件，写回触发 `reconcileProfile()`：用户 bundle 的
 * patch 行由此（重）应用（`include:` 入口），这是延迟加载的第一路径；
 * `@deepseek-ai/dshm-boot-extras` 只做兜底（等孪生、让位、碰撞撤重）。
 *
 * ── 为什么只处理 pure insert ──────────────────────────────────────────────
 * 上游把 bundle patch 当作"整个 patch 层"应用：除了 `{insert: [...]}`，还可能
 * 用 `- id: <既有行>` 覆盖核心行的 config / disabled。这类层被移出 bundles 会
 * 丢掉覆盖语义。所以只延迟"整份 patch 只有 insert 条目"的 bundle；其余保持
 * 原样（照旧同步加载），并在 diag 里点名——宁可少延迟一个，也不能静默改语义。
 *
 * ── 为什么保留 dependencies ───────────────────────────────────────────────
 * `dependencies` 是"用户装过什么"的唯一真源（卸载、插件页、幂等安装都读它）；
 * `dsh.profile.bundles` 只是 loader 的"立即挂载层"。移出后者不影响前者。
 *
 * ── 幂等 ─────────────────────────────────────────────────────────────────
 * 每次启动都重新解析候选集合 = (现有 bundles 非种子) ∪ (上次清单) ∪ (dependencies
 * 里声明 dsh.bundle 的包)。因此：已在上一轮移出 bundles 的用户 bundle 仍会被
 * 重新解析并写回清单；卸载后包不存在 ⇒ 自动从清单消失；用户禁用的行会把
 * disabled 带进清单，延迟挂载时保持禁用。
 */

const fs = require('node:fs');
const { writeOverlaySync } = require('./dshm-yaml-guard.cjs');
const path = require('node:path');

/** 延迟清单文件名（profile 目录下；种子覆盖不会碰 `.dshm-*`）。 */
const DEFERRED_FILENAME = '.dshm-deferred-bundles.json';

/** 上游诊断前缀（与 dsh-app-boot 的 binName 一致）。 */
const BIN_NAME = 'dsh';

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** 读取 JSON 文件；不存在/损坏都返回 null（调用方按"没有"处理）。 */
function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    return null;
  }
}

/**
 * 原子写 JSON：同目录 temp + rename。
 *
 * 【为什么不用直接 writeFileSync】profile 目录同时在读（loader 还没起，但插件页/
 * 安装队列可能在别的时点读）；半截文件会让"用户插件清单"解析失败。rename 在
 * 同一文件系统内是原子的。
 */
function writeJsonAtomic(file, value) {
  const tmp = file + '.tmp-' + String(process.pid);
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', 'utf8');
  try {
    fs.renameSync(tmp, file);
  } catch (e) {
    try {
      fs.unlinkSync(tmp);
    } catch (ignored) {
      // 清理失败不影响主错误
    }
    throw e;
  }
}

/**
 * 把一组上游解析好的 patch 条目收敛成"可延迟的行"。
 *
 * @param patches `loadOverlayPatches()` 的返回值：顶层 patch 数组
 * @returns `{ id, name, ... }[]`；只要出现一条非 `insert` 条目，返回 null（不可延迟）
 */
function collectInsertRows(patches) {
  if (!Array.isArray(patches)) {
    return null;
  }
  const rows = [];
  for (const patch of patches) {
    if (!isPlainObject(patch)) {
      return null;
    }
    const keys = Object.keys(patch);
    if (keys.length !== 1 || keys[0] !== 'insert') {
      return null;
    }
    if (!Array.isArray(patch.insert)) {
      return null;
    }
    for (const row of patch.insert) {
      if (!isPlainObject(row)) {
        return null;
      }
      if (typeof row.name !== 'string' || row.name.length === 0) {
        return null;
      }
      if (row.id !== undefined && (typeof row.id !== 'string' || row.id.length === 0)) {
        return null;
      }
      rows.push(row);
    }
  }
  return rows;
}

/**
 * 解析一个 bundle：包目录 → manifest → bundle patch 文件 → 解析后的 patch 数组。
 *
 * @returns `{ packageName, packageDir, patches }`；不是 bundle（没有 dsh.bundle）
 *          或解析失败返回 null
 */
function resolveBundleLayer(appBoot, packageName, installAnchor, profileDir) {
  try {
    const packageDir = appBoot.resolveBundleDir(BIN_NAME, packageName, installAnchor, profileDir);
    const manifest = appBoot.readProfileManifest(BIN_NAME, packageDir);
    const bundle = manifest !== null && isPlainObject(manifest.dsh) ? manifest.dsh.bundle : undefined;
    if (bundle === undefined || bundle === null) {
      return null;
    }
    const patchPaths = appBoot.bundlePatchPaths(packageDir, bundle);
    const patches = [];
    for (const patchPath of patchPaths) {
      patches.push(...appBoot.loadOverlayPatches(BIN_NAME, patchPath));
    }
    return { packageName, packageDir, patches };
  } catch (e) {
    return null;
  }
}

/**
 * 读取 profile 自己的 patch 层里对"行 id"的覆盖（用户禁用 / 改 config）。
 *
 * bundle 被移出 bundles 后，它原本插入的行在 boot 时不存在，用户层写下的
 * `- id: dsh-market disabled: true` 就落不到任何东西上。延迟挂载时必须把这层
 * 意图带上，否则"用户禁用过的插件"会在延迟挂载时被重新启用。
 *
 * @returns Map<id, { disabled?: boolean, config?: any }>
 */
function readPatchOverrides(appBoot, profileDir) {
  const out = new Map();
  /*
   * 【2026-11-27 修正：优先读用户行文件】
   * `.dshm-plugin-rows.yml` 只放用户行（由端侧「插件」页维护），是"用户是否禁用"
   * 的唯一干净来源。`cordis.patch.yml` 是"核心种子 + 用户行"，其中大量
   * `- id: … disabled: true` 是**种子的平台禁用项**（鸿蒙不支持的行），
   * 直接当成用户意图会把用户之前启用的插件误判成"用户禁用"。
   * 用户行文件不存在（从未拨过开关）时回退到 cordis.patch.yml，保持旧行为。
   */
  const userRowsPath = path.join(profileDir, '.dshm-plugin-rows.yml');
  const patchPath = path.join(profileDir, 'cordis.patch.yml');
  const readFrom = (file, includeDisabled) => {
    if (!fs.existsSync(file)) return;
    let patches = [];
    try {
      patches = appBoot.loadOverlayPatches(BIN_NAME, file);
    } catch (e) {
      return;
    }
    for (const patch of Array.isArray(patches) ? patches : []) {
      if (!isPlainObject(patch) || typeof patch.id !== 'string' || patch.id.length === 0) {
        continue;
      }
      const cur = out.get(patch.id) || {};
      if (includeDisabled && typeof patch.disabled === 'boolean') {
        cur.disabled = patch.disabled;
      }
      if (patch.config !== undefined) {
        cur.config = patch.config;
      }
      out.set(patch.id, cur);
    }
  };
  /*
   * 反馈 #16：账本文件在启动时总会存在，不能因此丢掉 profile patch 里的 config 覆盖。
   * disabled 只从用户行账本取（避免把种子平台禁用项误当用户意图）；config 两层都合并，
   * 但让用户行最后覆盖，保持用户显式配置优先。
   */
  readFrom(patchPath, false);
  if (fs.existsSync(userRowsPath)) readFrom(userRowsPath, true);
  else readFrom(patchPath, true);
  return out;
}

/**
 * 生成/刷新延迟清单，并把可延迟的 bundle 移出 `dsh.profile.bundles`。
 *
 * @param profileDir `$DSH_HOME/profiles/<name>`
 * @param opts `{ appBoot, installAnchor, seedBundles, log, diag }`
 * @returns `{ bundles: string[], rows: object[] }`
 */
/**
 * 延迟块标记与「只删生成器写出内容」的剥离器（2026-12-04 端侧报告 E/第 4 条）。
 *
 * 旧块只有起始标记、没有结束标记。没有任何延迟行要写时，起始标记会作为一条孤儿
 * 注释永久留在 patch 末尾（报告里 963 行那一条），看起来像"用户块被截断"。
 * 现在成对写、成对删；历史遗留的孤儿起始标记同样清掉。
 */
const DEFERRED_BEGIN = '# >>> dshm-deferred-rows（启动后由 dshm-boot-extras 挂载；请勿手改）';
const DEFERRED_END = '# <<< dshm-deferred-rows';
const reEscape = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const DEFERRED_BLOCK_RE = new RegExp(
  '^' + reEscape(DEFERRED_BEGIN) + '\\r?\\n'
  + '(?:- id: \'(?:[^\'\\r\\n]|\'\')*\'\\r?\\n  disabled: true(?:\\r?\\n|$))*'
  + '(?:' + reEscape(DEFERRED_END) + '\\r?\\n?)?', 'gm');

/** 从 patch 文本里剥掉延迟块（保留其后的用户块与普通配置）。 */
function stripDeferredText(text) {
  return text.replace(DEFERRED_BLOCK_RE, '');
}

/** 原地剥掉 patch 里的延迟块；返回是否真的改过文件。 */
function stripDeferredBlock(patchPath) {
  try {
    const original = fs.readFileSync(patchPath, 'utf8');
    const next = stripDeferredText(original);
    if (next === original) { return false; }
    const guarded = writeOverlaySync(patchPath, next);
    if (!guarded.ok) { return false; }
    return true;
  } catch (e) {
    return false;
  }
}

function deferUserBundles(profileDir, opts) {
  const o = opts || {};
  const log = typeof o.log === 'function' ? o.log : () => {};
  const diag = typeof o.diag === 'function' ? o.diag : log;
  const appBoot = o.appBoot;
  const installAnchor = typeof o.installAnchor === 'string' ? o.installAnchor : '';
  const empty = { bundles: [], rows: [] };
  /*
   * 【标记清理先于能力判定】孤儿起始标记是上一次启动留下的，与本次能否解析 bundle
   * 无关；解析 API 不可用时也要清，否则报告里那条标记会一直"看起来像用户块被截断"。
   */
  if (stripDeferredBlock(path.join(profileDir, 'cordis.patch.yml'))) {
    log('用户插件延迟挂载：已清掉上一轮的延迟块标记');
  }
  if (!appBoot || typeof appBoot.resolveBundleDir !== 'function'
    || typeof appBoot.loadOverlayPatches !== 'function') {
    diag('用户插件延迟挂载：dsh-app-boot 解析 API 不可用，跳过（保持原样）');
    return empty;
  }
  if (installAnchor.length === 0) {
    diag('用户插件延迟挂载：installAnchor 为空，跳过（保持原样）');
    return empty;
  }
  const seedSet = new Set(Array.isArray(o.seedBundles) ? o.seedBundles : []);
  const pkgPath = path.join(profileDir, 'package.json');
  const manifestPath = path.join(profileDir, DEFERRED_FILENAME);
  const profileManifest = readJson(pkgPath) || {};
  const prevManifest = readJson(manifestPath) || {};
  const bundlesNow = isPlainObject(profileManifest.dsh) && isPlainObject(profileManifest.dsh.profile)
    && Array.isArray(profileManifest.dsh.profile.bundles)
    ? profileManifest.dsh.profile.bundles : [];
  const deps = isPlainObject(profileManifest.dependencies)
    ? Object.keys(profileManifest.dependencies) : [];

  // 候选 = 现有 bundles（非种子）∪ 上次清单 ∪ dependencies（是否 bundle 由解析判定）
  const candidates = new Set();
  for (const name of bundlesNow) {
    if (typeof name === 'string' && name.length > 0 && !seedSet.has(name)) {
      candidates.add(name);
    }
  }
  for (const name of Array.isArray(prevManifest.bundles) ? prevManifest.bundles : []) {
    if (typeof name === 'string' && name.length > 0) {
      candidates.add(name);
    }
  }
  for (const name of deps) {
    if (!seedSet.has(name)) {
      candidates.add(name);
    }
  }

  const deferred = [];
  const skipped = [];
  const rowsById = new Map();
  for (const packageName of candidates) {
    if (seedSet.has(packageName)) {
      continue;
    }
    const layer = resolveBundleLayer(appBoot, packageName, installAnchor, profileDir);
    if (layer === null) {
      // plain dependency（没有 dsh.bundle）或包已不在 ⇒ 不是 bundle，跳过
      continue;
    }
    const rows = collectInsertRows(layer.patches);
    if (rows === null || rows.length === 0) {
      skipped.push(packageName);
      continue;
    }
    deferred.push(packageName);
    for (const row of rows) {
      const id = typeof row.id === 'string' && row.id.length > 0
        ? row.id : ('deferred-' + row.name);
      rowsById.set(id, Object.assign({}, row, { id }));
    }
  }

  if (rowsById.size === 0) {
    // 没有可延迟的 bundle：清掉旧清单，避免卸载后残留指向不存在的包
    try {
      fs.rmSync(manifestPath, { force: true });
    } catch (e) {
      // 清理失败不影响启动
    }
    // 旧版会在这里留下只有起始标记的空块；一并清掉（见 stripDeferredBlock 注释）
    if (stripDeferredBlock(path.join(profileDir, 'cordis.patch.yml'))) {
      log('用户插件延迟挂载：无可延迟行，已清掉旧的延迟块标记');
    }
    log('用户插件延迟挂载：无可延迟的用户 bundle（清单已清空）');
    return empty;
  }

  // 用户层意图（禁用 / 改 config）必须跟着延迟行走
  const overrides = readPatchOverrides(appBoot, profileDir);
  for (const [id, row] of rowsById) {
    const override = overrides.get(id);
    if (override === undefined) {
      continue;
    }
    if (typeof override.disabled === 'boolean') {
      row.disabled = override.disabled;
    }
    if (override.config !== undefined) {
      row.config = override.config;
    }
  }

  const rows = Array.from(rowsById.values());
  try {
    writeJsonAtomic(manifestPath, {
      version: 1,
      generatedAt: new Date().toISOString(),
      // 只记录"本次真正延迟的 bundle"；上次清单里已卸载的包不会写回
      bundles: Array.from(new Set(deferred)),
      rows,
    });
  } catch (e) {
    diag('用户插件延迟挂载：写清单失败，本次保持原样（' + String(e && e.message) + '）');
    return empty;
  }

  /*
   * 【2026-11-27 架构回退：不再移出 dsh.profile.bundles】
   *
   * 旧实现：把用户 bundle 从 `dsh.profile.bundles` 移出，壳就绪后再由
   * `restoreDeferredBundles()` 写回。两个后果（真机实证）：
   *   ① 插件页以该数组为账本 ⇒ 移出期间列表为空、开关无效；
   *   ② 写回会触发 dsh-hmr 的 `reconcileProfile()` → `recomposeProfile()`，
   *      后者按"新 patch 列表"重算活条目，把不在列表里的条目 **drop** 掉
   *      —— `ptc-runtime-inproc` 注册的 `ctx.ptcRuntime` 因此被卸载，
   *      所有 inject 它的插件（tool-executor-ptc / workflow-ptc / tool-workflow）
   *      永远 `waiting for ptcRuntime`。
   *
   * 现在：**bundles 原样保留**（账本正确、不触发 HMR），改为在 profile 的
   * `cordis.patch.yml` 末尾追加 `- id: <行id> / disabled: true`。
   * profile boot 因此不挂载这些行（启动仍快），壳就绪后由 `dshm-boot-extras`
   * 按清单 `create`（带用户原意 disabled/config）。下次启动由种子重拼 patch，
   * 本函数再追加一次 —— 幂等。
   */
  const patchPath = path.join(profileDir, 'cordis.patch.yml');
  const MARKER = DEFERRED_BEGIN;
  const MARKER_END = DEFERRED_END;
  try {
    const original = fs.readFileSync(patchPath, 'utf8');
    // 旧块没有结束标记，只消费生成器确实写出的二行记录；保留后续用户块和普通配置。
    const text = stripDeferredText(original);
    /* YAML 的 plain scalar 不能以 `@` 开头（scoped 包名全是这样）⇒ 一律加单引号。 */
    const quote = (value) => "'" + String(value).replace(/'/g, "''") + "'";
    const block = [MARKER];
    /*
     * 【2026-11-27 修：不得覆盖用户的启用意图】
     *
     * 旧实现对本函数收集到的**每一行**都硬编码 `disabled: true`，而这个块追加在
     * patch **末尾**（`composeUserRows` 之后）⇒ YAML 后写覆盖前写 ⇒ 用户在
     * 「设置 → 插件」里显式启用的行（`.dshm-plugin-rows.yml` 写 `disabled: false`）
     * 启动时依旧被禁用，表现为"开关拨了没反应 / 服务没起来"。
     *
     * 现在的语义：
     *   · 用户**显式启用**（override.disabled === false）⇒ 不写延迟块，同步加载，
     *     开关立即生效（代价：这一行不参与延迟提速）；
     *   · 用户未表态或显式禁用 ⇒ 照旧延迟，由 boot-extras 在壳就绪后按清单挂载
     *     （清单里的 disabled 就是用户意图，禁用行不会被挂载）。
     */
    for (const row of rows) {
      const override = overrides.get(row.id);
      if (override !== undefined && override.disabled === false) {
        continue;
      }
      block.push('- id: ' + quote(row.id));
      block.push('  disabled: true');
    }
    if (block.length === 1) {
      /*
       * 没有要延迟的行：不要留下空块（成对标记＋零行同样会被误读成"丢配置"）。
       * 只在确实清掉了历史块/孤儿标记时才回写，避免每次启动都改 patch（会惊动 HMR）。
       */
      if (text !== original) {
        const guardedEmpty = writeOverlaySync(patchPath, text);
        if (guardedEmpty.ok) log('用户插件延迟挂载：无可延迟行，已清掉旧的延迟块标记');
        else diag('用户插件延迟挂载：清块写盘校验失败（保留旧文件）：' + String(guardedEmpty.reason));
      }
    } else {
      const guardedBlock = writeOverlaySync(patchPath, text + '\n' + block.join('\n') + '\n' + MARKER_END + '\n');
      if (!guardedBlock.ok) {
        diag('用户插件延迟挂载：延迟块写盘校验失败（保留旧文件）：' + String(guardedBlock.reason));
        return;
      }
      log('用户插件延迟挂载：' + deferred.join('、')
        + ' 保留在 dsh.profile.bundles（插件页可见），其 ' + String(rows.length)
        + ' 行在 patch 层标 disabled，壳就绪后由 dshm-boot-extras 挂载');
    }
  } catch (e) {
    diag('用户插件延迟挂载：写 profile patch 失败（本次仍会同步加载，不影响正确性）：'
      + String(e && e.message));
  }

  if (skipped.length > 0) {
    diag('用户插件延迟挂载：跳过非 pure-insert bundle（保持同步加载）：' + skipped.join('、'));
  }
  return { bundles: deferred, rows };
}


/**
 * 把延迟清单里的 bundle 写回 `dsh.profile.bundles`（账本恢复 + HMR 扳机，2026-11-27 修订）。
 *
 * ── 为什么必须写回 ─────────────────────────────────────────────────────
 * 端侧「设置 → 插件」页把 `dsh.profile.bundles` 当作"装了哪些插件"的账本：
 *   · 读：列表来自这个数组 ⇒ 被移出后页面显示为空、开关拨了没反应；
 *   · 写：用户拨开关写 `.dshm-plugin-rows.yml`（行级 disabled），但页面仍按
 *     空账本渲染 ⇒ 用户感知为"所有插件都被停用了"。
 *
 * ── 写回的双重身份（修订）───────────────────────────────────────────────
 * 本次启动里它**就是**延迟加载路径的一环：`dsh-hmr` 在 runProfile 期间开始
 * 监视 profile 的 `package.json`，这次写盘触发其 `reconcileProfile()`——
 * 重读 manifest（已含用户 bundle），把 bundle patch 行重新应用（入口挂成
 * `include:<行id>`），服务/工具/路由由此先注册。`dshm-boot-extras` 的自动清单
 * 行等这些孪生出现即让位，等不到才兜底 `loader.create()`（撞"已注册"会撤
 * 重复入口）。下次启动它修正候选集（用户 bundle 仍会被 deferUserBundles
 * 重新移出，循环如常）。
 *
 * ── 为什么只加回"仍可解析"的 ───────────────────────────────────────────
 * 用户可能在本次会话里卸载了某个插件；直接按清单加回会写进一个不存在的包，
 * 下次 `loadProfileDirectory` 会因 resolveBundleDir 失败而抛错。因此逐个
 * `resolveBundleDir` 预检，失败即跳过（与 dshm-user-rows 的 bundle 预检同判据）。
 *
 * @param profileDir `$DSH_HOME/profiles/<name>`
 * @param opts `{ appBoot, installAnchor, log, diag }`
 * @returns `{ restored: string[] }`
 */
function restoreDeferredBundles(profileDir, opts) {
  const o = opts || {};
  const log = typeof o.log === 'function' ? o.log : () => {};
  const diag = typeof o.diag === 'function' ? o.diag : log;
  const appBoot = o.appBoot;
  const installAnchor = typeof o.installAnchor === 'string' ? o.installAnchor : '';
  const manifest = readJson(path.join(profileDir, DEFERRED_FILENAME));
  if (!isPlainObject(manifest) || !Array.isArray(manifest.bundles) || manifest.bundles.length === 0) {
    return { restored: [] };
  }
  const pkgPath = path.join(profileDir, 'package.json');
  const pkg = readJson(pkgPath);
  if (!isPlainObject(pkg) || !isPlainObject(pkg.dsh) || !isPlainObject(pkg.dsh.profile)) {
    return { restored: [] };
  }
  const bundles = Array.isArray(pkg.dsh.profile.bundles) ? pkg.dsh.profile.bundles.slice() : [];
  const present = new Set(bundles);
  const restored = [];
  for (const name of manifest.bundles) {
    if (typeof name !== 'string' || name.length === 0 || present.has(name)) {
      continue;
    }
    if (appBoot && typeof appBoot.resolveBundleDir === 'function' && installAnchor.length > 0) {
      try {
        appBoot.resolveBundleDir(BIN_NAME, name, installAnchor, profileDir);
      } catch (e) {
        continue; // 包已卸载/残缺：不加回，避免下次启动抛错
      }
    }
    bundles.push(name);
    present.add(name);
    restored.push(name);
  }
  if (restored.length === 0) {
    return { restored };
  }
  try {
    pkg.dsh.profile.bundles = bundles;
    writeJsonAtomic(pkgPath, pkg);
    log('用户插件账本已恢复：' + restored.join('、') + ' 写回 dsh.profile.bundles（插件页可见）');
  } catch (e) {
    diag('用户插件账本恢复失败（不影响运行）：' + String(e && e.message));
    return { restored: [] };
  }
  return { restored };
}

module.exports = {
  DEFERRED_FILENAME,
  stripDeferredText,
  collectInsertRows,
  deferUserBundles,
  restoreDeferredBundles,
};
