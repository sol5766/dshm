/**
 * DSHM 启动编排插件（2026-11-26）。
 *
 * ───────────────────────── 为什么需要它 ─────────────────────────
 * 端侧冷启动实测 p50 9.27s / p90 15.06s，其中一次同步停顿占 75%–96%；
 * 而同步停顿里包含大量「首屏用不到」的插件初始化（市场、宠物、皮肤等）。
 * 缓存已经热了（编译缓存 143 MB / 解析缓存 17,025 条），继续加缓存收益见顶
 * ⇒ 该做的是「少加载、晚加载」，而不是「加载得更快」。
 *
 * ───────────────────────── 为什么不用 profile 的 deferredBundles ─────────────────────────
 * 上游 0.2.3-alpha.2 的 profile schema **没有** `deferredBundles` 字段
 * （`dsh.profile` 只有 `bundles` / `removeBundles` / `patchReload`）。
 * 但 loader 支持运行时挂载：`ctx.loader.create({ id, name, config })`
 * （见 `dsh-app-boot/lib/index.js` 的 `mountRootInclude`，`Loader extends EntryTree`）。
 * 所以编排放在插件里，靠真实 API 完成，而不是等上游加字段。
 *
 * ───────────────────────── 与 dsh-hmr 的分工（2026-11-27，插件页「异常」根因） ─────────────────────────
 * 宿主 main.js 的启动序列：
 *   ① `deferUserBundles` 把用户 bundle 移出 `dsh.profile.bundles`（runProfile 之前）；
 *   ② `runProfile`：核心 bundle 同步加载；`@deepseek-ai/dsh-hmr` 开始监视
 *      profile 的 `package.json`（dsh-hmr/src/index.ts 的 `watchConfig(manifestPath)`）；
 *   ③ `restoreDeferredBundles` 把用户 bundle 写回 `dsh.profile.bundles`（runProfile
 *      之后，插件页账本恢复）——**这次写盘会触发 dsh-hmr 的 reconcileProfile**：
 *      它重读 manifest，把全部 bundle 的 patch 行重新应用，行挂在 include 根下
 *      （入口 id `include:<行id>`），服务/工具/路由由这一份先注册。
 * 用户 bundle 因此有**两条**加载路径：HMR 重组（include: 孪生）与本插件
 * （根级裸 id）。1.1.8-1010022 真机实测（2026-11-27，活数据 270 入口里 14 个
 * failed、每个都有 active 的 `include:` 孪生）：两条路径赛跑，后到的一份 apply
 * 必然 "service … has been registered" 失败、留下 failed 入口，插件页整排「异常」。
 * 现在的分工：**HMR 重组是第一加载路径**，本插件退居兜底——
 *   · 自动清单行先等 `include:<id>` 孪生出现（TWIN_WAIT_MS 内轮询），出现即让位；
 *   · 兜底 create 前也探测孪生；create 撞上「已注册」型错误时撤掉失败的重复入口；
 *   · 显式 `deferredBundles`（核心树非首屏插件，不在 manifest/HMR 范围内）照旧直接挂载。
 *
 * ───────────────────────── 为什么不默认延迟任何东西 ─────────────────────────
 * 「先延迟谁」必须由实测数据决定（SYNC-COUNT Top12 / REQUIRE-COUNT Top15），
 * 而不是按文件名猜。默认清单为空 ⇒ 插件加载后立即返回，行为与未挂载等价。
 * 数据回来之后，只需在 profile 的 `cordis.patch.yml` 里填 `deferredBundles`，
 * 不改这份代码。
 *
 * ───────────────────────── 纪律 ─────────────────────────
 *   · 每个延迟项独立 try/catch：一个失败只降级该功能，绝不影响壳；
 *   · 每项之间让出事件循环：避免把一个大停顿搬成另一个大停顿；
 *   · 全部 `unref` 定时器：不阻止进程退出；
 *   · 每项打一行 `BOOT-DEFER` 日志（含耗时），与 SYNC-COUNT 同口径可对账。
 *
 * @module @deepseek-ai/dshm-boot-extras
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** 插件名（与 package.json 逐字一致）。 */
const name = '@deepseek-ai/dshm-boot-extras';

/** 默认清单：空 = 不延迟任何插件（零行为变更）。 */
const DEFAULT_DEFERRED = [];

/** 用户 bundle 延迟清单文件名（与 hostcore/app/dshm-deferred-bundles.js 一致）。 */
const DEFERRED_FILENAME = '.dshm-deferred-bundles.json';

/**
 * 默认延迟起点：从此刻起延迟多久开始挂载，避免与首屏抢 CPU。
 *
 * 【2026-12-01 真机修正】原 3000ms（配合 TWIN_WAIT_MS=15000 最坏 18s）在平板/手机上
 * 表现为「插件装了但不响应、试验性插件一直 waiting」——用户已经把插件市场装完，
 * 却要等十几秒甚至永远等不到。首屏抢 CPU 的收益远小于「插件没加载」的代价 ⇒
 * 缩短为 1000ms。
 */
const DEFAULT_DELAY_MS = 1000;

/** 每项之间的让出间隔：把长任务切片，避免形成新的同步停顿。 */
const YIELD_MS = 16;

/**
 * 【2026-11-27】自动清单行等待 HMR 孪生的最长总时长；超时才走兜底 create。
 *
 * 【2026-12-01 真机修正】15000 → 4000。HMR 不可用/被禁时不该让用户等 15 秒；
 * 4 秒内孪生没出现就自己 create —— 挂载晚一点无所谓，**挂不上**才是故障。
 */
const TWIN_WAIT_MS = 4000;

/** 孪生探测轮询间隔。 */
const TWIN_POLL_MS = 400;

function diag(ctx, line) {
  const text = '[dshm-boot-extras] ' + line;
  /*
   * 【为什么先走 console.log】宿主把插件 stdout 落进 node-output.log；而 Cordis
   * 的 logger.info 在当前日志级别下不落盘 ⇒ 启动编排的 `BOOT-DEFER-*` 会"看起来
   * 没执行"。console.log 与 dshm-boot-rescue 同一条通道，排查时能直接 grep。
   * console 不可用时再退回 ctx.logger（保持原契约）。
   */
  try {
    if (typeof console !== 'undefined' && typeof console.log === 'function') {
      console.log(text);
      return;
    }
  } catch (e) { /* 继续尝试 ctx.logger */ }
  try {
    const logger = ctx && ctx.logger;
    if (logger && typeof logger.info === 'function') {
      logger.info(text);
    }
  } catch (e) { /* 日志失败不影响编排 */ }
}

function sleep(ms) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    if (timer && typeof timer.unref === 'function') { timer.unref(); }
  });
}

/**
 * 探测入口是否已在 loader 树里（`resolve` 对不存在的 id 抛错 = 不在）。
 * 入口 id 可含 `:`（嵌套路径，cordis-plugin-loader 的 `EntryTree.sep`），
 * 所以 `include:<行id>` 孪生用同一 API 探测。
 */
function entryExists(loader, id) {
  if (!loader || typeof loader.resolve !== 'function') {
    return false;
  }
  try {
    loader.resolve(id);
    return true;
  } catch (e) {
    return false;
  }
}

/**
 * 某个**包名**是否已经有活条目（不论 id 是什么）。
 *
 * 【为什么需要（2026-11-27 真机：某用户插件仍报 `service "pluginApi7340" has been registered`）】
 * HMR 重组给条目分配的是树内路径 id（`include:<行id>`），而清单里记的是**行 id**。
 * 两者在多数插件上能对上，但用户 bundle 的行 id 与包名并不总是同构（某用户插件的
 * 若干行就属于这种），于是 `include:<行id>` 探测落空、本插件再 create 一份 ⇒
 * 同名插件的服务二次注册，留下 failed 入口。
 * 这里退一步按 `options.name` 判重：同包名已在树里就绝不再挂第二份。
 *
 * @param loader cordis loader（`entries()` 可选）
 * @param name 插件包名
 * @returns 是否已存在同包名条目
 */
function nameExists(loader, name) {
  if (!loader || typeof name !== 'string' || name.length === 0) {
    return false;
  }
  try {
    const entries = typeof loader.entries === 'function' ? loader.entries() : [];
    for (const entry of entries) {
      const options = entry && entry.options;
      if (options && options.name === name) {
        return true;
      }
      /* 有些版本把 options 挂在 entry.entry.options 上 */
      const nested = entry && entry.entry && entry.entry.options;
      if (nested && nested.name === name) {
        return true;
      }
    }
  } catch (e) {
    /* 拿不到条目列表就退回 id 判重 */
  }
  return false;
}

/**
 * 启用一个**已存在但被禁用**的条目（`entry.update({ disabled: false })`）。
 *
 * 【2026-11-27 为什么必须有它】（真机实证，21 条 `BOOT-DEFER-ENABLE`）
 * hostcore 在 `cordis.patch.yml` 末尾给延迟行写了 `disabled: true`，
 * dsh-hmr 的 reconcile 据此把行挂成 `include:<id>` 孪生 —— **但孪生也是 disabled**。
 * 本插件原先看到「孪生存在」就 `skip`（以为 bundle 已由 patch 路径加载），
 * 于是没有任何人去解除那个 disabled ⇒ 条目停在 `fiberPhase = never started`，
 * 它提供的服务（如 `ptcRuntime`、`pluginApi`）根本不存在，消费者永远 `waiting for …`。
 *
 * 正确的分工：**孪生是加载路径，本插件负责把它点着**。
 *
 * @param loader cordis loader
 * @param id 条目 id（孪生为 `include:<行id>`）
 * @returns 是否已处于启用态
 */
async function enableTwin(loader, id) {
  try {
    const entry = typeof loader.resolve === 'function' ? loader.resolve(id) : undefined;
    if (!entry) {
      return false;
    }
    if (!entry.disabled && entry.fiber) {
      return true;
    }
    if (typeof entry.update !== 'function') {
      return false;
    }
    await entry.update({ disabled: false });
    return !entry.disabled;
  } catch (e) {
    return false;
  }
}

/**
 * 判断错误是否「重复注册」型碰撞（服务/工具/路由/权限/提供方被另一份先注册）。
 * 真机样本（2026-11-27）：
 *   service "pluginApi7340" has been registered at <plugin>
 *   permission: preset "auto" is already registered
 *   connection: exact Fetch route "/api/experimental-inspector/bootstrap" is already registered
 *   Speech provider already registered: sensevoice-local
 */
function isRegistrationCollision(error) {
  const text = String((error && error.message) || error);
  return /already registered|has been registered/.test(text);
}

/**
 * 挂载一个延迟项。
 *
 * @param ctx cordis 上下文（`ctx.loader` 由 loader 服务提供）
 * @param item `{ id, name, config? }`；`name` 是插件包名
 * @returns 是否成功
 */
async function mountOne(ctx, item) {
  const loader = ctx && ctx.loader;
  if (!loader || typeof loader.create !== 'function') {
    diag(ctx, 'BOOT-DEFER-SKIP ' + String(item && item.name) + '（loader 不可用）');
    return false;
  }
  // 行已存在 ⇒ 本次 bundle 仍被同步加载（清单写入与 bundle 移除之间存在竞态，
  // 或用户手动把 bundle 加回了 dsh.profile.bundles）。此时**不能**再 create：
  // 同一个 id 的 create 会更新既有入口（force 重启插件），等于把插件跑两遍。
  if (entryExists(loader, item.id)) {
    diag(ctx, 'BOOT-DEFER-SKIP ' + item.id + '（入口已存在，保持同步加载的那份）');
    return false;
  }
  // 【2026-11-27】include: 孪生已存在 ⇒ 这行已由 bundle/HMR 路径加载（见文件头
  // 「与 dsh-hmr 的分工」）。绝不能再 create：第二份 apply 必然撞「已注册」失败，
  // 留下 failed 入口把插件页染成「异常」（1.1.8-1010022 真机实证）。
  if (entryExists(loader, 'include:' + item.id)) {
    /* 同 run()：孪生存在但可能是 disabled（patch 标的），必须点着它。 */
    if (await enableTwin(loader, 'include:' + item.id)) {
      diag(ctx, 'BOOT-DEFER-ENABLE ' + item.id + '（include: 孪生被 patch 禁用，已启用）');
    } else {
      diag(ctx, 'BOOT-DEFER-SKIP ' + item.id + '（include: 孪生已存在，保持那份）');
    }
    return true;
  }
  /*
   * 【2026-11-27】同包名已在树里 ⇒ 绝不再挂第二份（见 nameExists 头注）。
   * 覆盖"行 id 与 HMR 树内 id 不同构"的情形（用户插件真机实证）。
   */
  if (nameExists(loader, item.name)) {
    diag(ctx, 'BOOT-DEFER-SKIP ' + item.id + '（同包名 ' + item.name + ' 已挂载，避免重复注册）');
    return true;
  }
  const started = Date.now();
  try {
    const options = { id: item.id, name: item.name };
    for (const key of Object.keys(item)) {
      if (key === 'id' || key === 'name' || item[key] === undefined) {
        continue;
      }
      options[key] = item[key];
    }
    if (options.config === undefined) {
      options.config = {};
    }
    /*
     * 【2026-11-27】patch 层给延迟行标了 `disabled: true`（见 dshm-deferred-bundles.js），
     * 而清单里的 `disabled` 才是**用户意图**。用户没禁用时显式写 false，
     * 否则 create 会继承 patch 的禁用态 ⇒ 插件永远挂不上。
     */
    if (options.disabled === undefined) {
      options.disabled = false;
    }
    await loader.create(options);
    diag(ctx, 'BOOT-DEFER ' + item.name + ' +' + String(Date.now() - started) + 'ms');
    return true;
  } catch (error) {
    if (isRegistrationCollision(error)) {
      /*
       * 孪生在「探测之后、create 之前」出现（与 HMR 重组的固有竞态窗口）。
       * create 已把本入口挂进树（fiber failed）；撤掉它，让孪生那一份独占，
       * 不把这场撞车记成插件失败（否则插件页显示「异常」）。
       */
      try {
        if (typeof loader.remove === 'function') {
          loader.remove(item.id);
        }
      } catch (cleanupError) {
        /* 撤不掉只是多一行 failed 入口；孪生照常工作，页面按孪生显示 */
      }
      diag(ctx, 'BOOT-DEFER-SKIP ' + item.id + '（让位 include: 孪生：'
        + String((error && error.message) || error).slice(0, 140) + '）');
      return true;
    }
    /* 单项失败只降级该功能：壳已经起来了，不能因为一个插件把整个启动拖下水 */
    diag(ctx, 'BOOT-DEFER-FAIL ' + item.name + ' ' + String(error && error.message));
    return false;
  }
}

/**
 * 定位 profile 目录：优先用宿主已经发布的 `DSH_HOME` / `DSHM_PROFILE`。
 * 两者缺一就返回空串（此时只走 profile patch 里的显式 deferredBundles）。
 */
function resolveProfileDir() {
  const home = typeof process.env.DSH_HOME === 'string' ? process.env.DSH_HOME : '';
  if (home.length === 0) {
    return '';
  }
  const profile = typeof process.env.DSHM_PROFILE === 'string'
    && process.env.DSHM_PROFILE.length > 0 ? process.env.DSHM_PROFILE : 'ondevice';
  return join(home, 'profiles', profile);
}

/**
 * 读取宿主在 profile boot 前生成的用户 bundle 延迟清单。
 *
 * 文件由 `hostcore/app/dshm-deferred-bundles.js` 写入，行是上游 bundle patch
 * 里原样的 `{ id, name, config?, disabled? }`。读不到/损坏一律当作"没有清单"
 * （不能让一个坏 JSON 把启动编排变成启动失败）。
 */
function readDeferredManifest() {
  const dir = resolveProfileDir();
  if (dir.length === 0) {
    return { rows: [], bundles: [] };
  }
  try {
    const parsed = JSON.parse(readFileSync(join(dir, DEFERRED_FILENAME), 'utf8'));
    return {
      rows: Array.isArray(parsed && parsed.rows) ? parsed.rows : [],
      bundles: Array.isArray(parsed && parsed.bundles) ? parsed.bundles : [],
    };
  } catch (e) {
    return { rows: [], bundles: [] };
  }
}

/**
 * 插件入口。
 *
 * 配置（全部可选）：
 *   deferredBundles: Array<{ id: string, name: string, config?: object }>
 *   delayMs: number   —— 从此刻起延迟多久开始挂载，默认 3000
 *
 * 注意：`apply` 必须是同步返回的（不要 await 挂载），否则会阻塞插件图装载，
 * 反而把「延迟」变成「更慢的启动」。
 */
function apply(ctx, config) {
  const conf = config === undefined || config === null ? {} : config;
  const explicit = Array.isArray(conf.deferredBundles) ? conf.deferredBundles : DEFAULT_DEFERRED;
  // 【自动模式（2026-11-26）】宿主在 profile boot 前把"用户自己装的 bundle"写进
  // `.dshm-deferred-bundles.json`；这里默认读取它。false 可关闭（只吃显式清单）。
  /*
   * 【2026-11-30】默认不再自动延迟用户 bundle；只有显式 true 才吃延迟清单。
   * 【反馈 #16 修复】宿主只在 DSHM_DEFER_BUNDLES=1 时才生成延迟清单/标 disabled；
   * 此时 boot-extras 也必须读取该清单，否则对照模式会把所有延迟行永久留在 disabled。
   */
  const auto = conf.autoDeferUserBundles === true
    || String(process.env.DSHM_DEFER_BUNDLES || '') === '1';
  const manifest = auto ? readDeferredManifest() : { rows: [], bundles: [] };

  // 显式清单优先（同名 id 覆盖清单里的行），便于按实测继续微调；
  // 被显式覆盖的行不再等待 HMR 孪生（显式项不在 manifest/HMR 范围内）。
  const byId = new Map();
  const autoIds = new Set();
  for (const item of manifest.rows) {
    if (!item || typeof item.name !== 'string' || item.name.length === 0) { continue; }
    const id = typeof item.id === 'string' && item.id.length > 0 ? item.id : 'deferred-' + item.name;
    byId.set(id, Object.assign({}, item, { id }));
    autoIds.add(id);
  }
  for (const item of explicit) {
    if (!item || typeof item.name !== 'string' || item.name.length === 0) { continue; }
    const id = typeof item.id === 'string' && item.id.length > 0 ? item.id : 'deferred-' + item.name;
    byId.set(id, Object.assign({}, item, { id }));
    autoIds.delete(id);
  }
  const list = Array.from(byId.values());
  if (list.length === 0) {
    /* 空清单：直接返回。保留一行日志，便于确认插件确实被加载（而不是没挂上）。 */
    diag(ctx, 'BOOT-DEFER-IDLE（清单为空，不延迟任何插件）');
    return;
  }
  const delayMs = typeof conf.delayMs === 'number' && conf.delayMs >= 0 ? conf.delayMs : DEFAULT_DELAY_MS;
  diag(ctx, 'BOOT-DEFER-PLAN ' + String(list.length) + ' 项（用户 bundle '
    + String(manifest.bundles.length) + ' 个：' + manifest.bundles.join('、') + '），'
    + String(delayMs) + 'ms 后开始');

  const run = async () => {
    const loader = ctx && ctx.loader;
    const canProbe = !!(loader && typeof loader.resolve === 'function');
    // 全局兜底时限：HMR 不可用/被禁时，自动行等到这一刻就放弃等待、走 create。
    const deadline = Date.now() + TWIN_WAIT_MS;
    for (const row of list) {
      /* eslint-disable no-await-in-loop -- 逐个挂载是有意的：并发会把切片收益吃掉 */
      if (autoIds.has(row.id) && canProbe) {
        /*
         * 【2026-11-27】自动清单行先等 HMR 孪生（见文件头「与 dsh-hmr 的分工」）：
         * restore 写回 manifest 触发的 reconcile 把这些行挂成 include:<id>。
         * 孪生出现 ⇒ 让位（bundle 由 patch 路径加载，语义最全）；
         * TWIN_WAIT_MS 内没出现（HMR 不可用/被禁）⇒ 兜底走 mountOne。
         */
        while (Date.now() < deadline
          && !entryExists(loader, row.id)
          && !entryExists(loader, 'include:' + row.id)) {
          await sleep(TWIN_POLL_MS);
        }
        if (entryExists(loader, 'include:' + row.id)) {
          /*
           * 孪生存在 ≠ 已加载：patch 给行标了 disabled，孪生继承了这个状态。
           * 先把它启用；启用失败才退回"视为已就位"。
           */
          if (await enableTwin(loader, 'include:' + row.id)) {
            diag(ctx, 'BOOT-DEFER-ENABLE ' + row.id + '（HMR 孪生被 patch 禁用，已启用）');
          } else {
            diag(ctx, 'BOOT-DEFER-SKIP ' + row.id + '（HMR 孪生已就位，bundle 走 patch 路径）');
          }
          continue;
        }
      }
      await mountOne(ctx, row);
      await sleep(YIELD_MS);
      /* eslint-enable no-await-in-loop */
    }
    diag(ctx, 'BOOT-DEFER-DONE');
  };

  const timer = setTimeout(() => { void run(); }, delayMs);
  if (timer && typeof timer.unref === 'function') { timer.unref(); }
}

export { apply, name };
