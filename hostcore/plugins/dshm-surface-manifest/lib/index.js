/**
 * DSHM 宿主只读远程接口 `dshmSurface/manifest`（R28-2 / M2 主机侧）。
 *
 * 【解决什么】原生工作台当前用 `pluginManager/listBundles` 的 bundle 级启发式判断
 * “是否有可贡献原版 WebUI 槽位的客户端插件”；该清单只有包/宿主入口状态，会把
 * “只带宿主半边”的插件也算进来，而且没有随插件启停/升级变化的稳定版本键。
 * 上游 `@deepseek-ai/dsh-client-modules` 服务已经持有**实际会被浏览器加载的 client
 * 模块图**：`graph()/graphFor(principal)` → `{ rev, release, entries, batches }`
 * （`dsh-client-modules/lib/index.js` 的 `compose()`），但该包没有任何 RPC 端点。
 *
 * 本插件按 R26-4 审计方案 A（纯 DSHM hostcore 插件，零上游改动）：
 *   · `extends TypertRemoteService` 注册 Cordis 服务 `dshmSurface`；
 *   · 在类原型上写入与 `@Remote()` 的 `mark()` 同形的 SRC 方法描述符
 *     （`REMOTE_METHOD_DESCRIPTOR = "@deepseek-ai/dsh-typert-protocol/remote-methods"`），
 *     网关 `resolveSrcDescriptor` 会把它解析成 `dshmSurface/manifest`；
 *   · `async manifest()` 在每次调用时现读 `ctx.get("clientModules")`，不缓存第二份
 *     真相、不建定时器、不订阅事件；只在调用瞬间做一次纯内存遍历。
 *
 * 【调用】ArkTS `host.call('dshmSurface/manifest', {})` → 网关把业务返回值包进
 * `RpcResult.value`；业务返回值自身也带 `ok` 字段（见 `buildManifest`）。
 *
 * 【返回什么 / 不返回什么】
 *   · 返回：`ok`、`schemaVersion`、`rev`、`release{version,commit}`、
 *     `hasThirdPartyClient`、`thirdPartyClientIds`、`clientEntries[]`
 *     （`{id, thirdParty, inject?, immediately?, external?, isolation?}`）、
 *     `batches[]`（`{phase, rev, entries}`）、`entryCount`、`thirdPartyClientCount`。
 *   · 不返回：`url`、bundle 源码路径（`clientPath`/`manifestPath`）、源码/源码映射、
 *     用户数据、运行环境变量、端口/令牌/凭据、Peer principal；也不让调用方指定
 *     principal——方法无参数，永远读 owner 视角（`graphFor(undefined)`，与 owner
 *     首屏 `window.__DSH_BOOT__` 同口径）。
 *
 * 【`hasThirdPartyClient` 口径】基于**实际 entries**判定（只宿主半边/未启用的包不会
 * 出现在 entries 里，自然不计）：
 *   · 过滤 stock 核心 `@deepseek-ai/dsh-*`；
 *   · 过滤 DSHM 自带 `@deepseek-ai/dshm-*`；
 *   · 过滤 DSHM 核心树随包内置分发、包名不带 dshm- 前缀的开源 MIT 客户端
 *     `ds-harness-remote`（`tools/pack-core.mjs` 的 `embedOssRemotePlugin` 落树，
 *     属 DSHM 自带，不是用户安装的第三方）。
 * 其余 id 即视为第三方 client 包，逐项标 `thirdParty: true` 并汇总到
 * `hasThirdPartyClient` / `thirdPartyClientIds`。
 *
 * 【失败面】`clientModules` 服务不可用或图形状异常时**不抛**，返回
 * `{ ok:false, error:{ code, message }, hasThirdPartyClient:false, ...空数组 }`；
 * 调用方（下一轮原生接线）应把 `ok:false` 当作“未知”并保守回退旧启发式，绝不能
 * 把失败当成“没有第三方”。插件构造只注册服务，不读文件、不联网、不写 profile。
 *
 * @module dshm-surface-manifest
 */
import { TypertRemoteService } from "@deepseek-ai/dsh-typert-protocol";

/** Cordis 服务键 = Typert 线名命名空间（`dshmSurface/manifest` 的前半段）。 */
const SERVICE_KEY = "dshmSurface";
/** 与 `@deepseek-ai/dsh-typert-protocol` 的 `REMOTE_METHOD_DESCRIPTOR` 逐字一致（该常量未导出）。 */
const REMOTE_METHOD_DESCRIPTOR = "@deepseek-ai/dsh-typert-protocol/remote-methods";
/** 返回载荷版本；消费者按此做向后兼容判断。 */
const SCHEMA_VERSION = 1;

/** stock 核心客户端包前缀（`@deepseek-ai/dsh-client-ui-*`、`dsh-client-modules` 等）。 */
const STOCK_CLIENT_PREFIX = "@deepseek-ai/dsh-";
/** DSHM 自带插件前缀（`@deepseek-ai/dshm-*`）。 */
const DSHM_CLIENT_PREFIX = "@deepseek-ai/dshm-";
/** DSHM 随核心树内置分发的非 `dshm-` 前缀客户端（MIT，见 pack-core `embedOssRemotePlugin`）。 */
const BUNDLED_CLIENT_IDS = Object.freeze(new Set(["ds-harness-remote"]));

/** 单字段字符串长度上限（防御异常图把超长串塞进响应；正常包名远小于此）。 */
const MAX_ID_LENGTH = 512;

/**
 * 是否是第三方 client 包（决定 `thirdParty` 与 `hasThirdPartyClient`）。
 * 只看包名，不做文件系统/网络访问。
 * @param {unknown} id client 条目 id（包名）。
 * @returns {boolean} 第三方 client 包为 true。
 */
function isThirdPartyClient(id) {
  if (typeof id !== "string" || id.length === 0 || id.length > MAX_ID_LENGTH) return false;
  if (id.startsWith(STOCK_CLIENT_PREFIX)) return false;
  if (id.startsWith(DSHM_CLIENT_PREFIX)) return false;
  if (BUNDLED_CLIENT_IDS.has(id)) return false;
  return true;
}

/** 字符串数组清洗：只留非空字符串（去重保序、限量），避免把非 JSON 值或超长垃圾带出。 */
function cleanStringList(value, maxItems = 512) {
  if (!Array.isArray(value)) return [];
  const out = [];
  const seen = new Set();
  for (const item of value) {
    if (typeof item !== "string" || item.length === 0 || item.length > MAX_ID_LENGTH) continue;
    if (seen.has(item)) continue;
    seen.add(item);
    out.push(item);
    if (out.length >= maxItems) break;
  }
  return out;
}

/** 读 client-modules 服务当前图：优先 owner 视角 `graphFor(undefined)`，退回 `graph()`。 */
function readClientGraph(clientModules) {
  if (clientModules === null || typeof clientModules !== "object") return undefined;
  let graph;
  if (typeof clientModules.graphFor === "function") graph = clientModules.graphFor(undefined);
  else if (typeof clientModules.graph === "function") graph = clientModules.graph();
  if (graph === null || typeof graph !== "object") return undefined;
  return graph;
}

/** 把一条图行收敛为只含元数据的精简行；缺 id 的坏行丢弃。 */
function normalizeEntry(entry) {
  if (entry === null || typeof entry !== "object") return undefined;
  const id = typeof entry.id === "string" && entry.id.length > 0 && entry.id.length <= MAX_ID_LENGTH ? entry.id : "";
  if (id.length === 0) return undefined;
  const row = { id, thirdParty: isThirdPartyClient(id) };
  const inject = cleanStringList(entry.inject);
  if (inject.length > 0) row.inject = inject;
  if (entry.immediately === true) row.immediately = true;
  const external = cleanStringList(entry.external);
  if (external.length > 0) row.external = external;
  if (typeof entry.isolation === "string" && entry.isolation.length > 0 && entry.isolation.length <= 64) {
    row.isolation = entry.isolation;
  }
  return row;
}

/** 把批次描述符收敛为 `{phase, rev, entries}`（刻意不带 `url`）。 */
function normalizeBatch(batch) {
  if (batch === null || typeof batch !== "object") return undefined;
  if (typeof batch.phase !== "string" || batch.phase.length === 0) return undefined;
  const entries = cleanStringList(batch.entries);
  const rev = typeof batch.rev === "string" && batch.rev.length <= MAX_ID_LENGTH ? batch.rev : "";
  return { phase: batch.phase.slice(0, 64), rev, entries };
}

/** 归一 release：只保留 version/commit 两个字符串。 */
function normalizeRelease(release) {
  if (release === null || typeof release !== "object") return null;
  const version = typeof release.version === "string" ? release.version.slice(0, 128) : "";
  const commit = typeof release.commit === "string" ? release.commit.slice(0, 128) : "";
  if (version.length === 0 && commit.length === 0) return null;
  return { version, commit };
}

/** 失败时的统一空载荷（不抛错，便于消费方区分“未知”与“没有第三方”）。 */
function failure(code, message) {
  return {
    ok: false,
    schemaVersion: SCHEMA_VERSION,
    error: { code, message },
    rev: "",
    release: null,
    hasThirdPartyClient: false,
    thirdPartyClientIds: [],
    clientEntries: [],
    batches: [],
    entryCount: 0,
    thirdPartyClientCount: 0
  };
}

/**
 * 由 client-modules 服务构建只读清单载荷（纯函数，供 RPC 与门禁直接调用）。
 * @param {unknown} clientModules `ctx.get("clientModules")` 拿到的服务实例。
 * @returns {object} `dshmSurface/manifest` 的业务返回值。
 */
function buildManifest(clientModules) {
  if (clientModules === undefined || clientModules === null) {
    return failure("surface-manifest/client-modules-unavailable", "clientModules service is unavailable");
  }
  let graph;
  try {
    graph = readClientGraph(clientModules);
  } catch (error) {
    return failure("surface-manifest/graph-unavailable",
      `clientModules graph could not be read (${error instanceof Error ? error.name : "Error"})`);
  }
  if (graph === undefined || !Array.isArray(graph.entries)) {
    return failure("surface-manifest/graph-invalid", "clientModules graph is missing an entries array");
  }
  const clientEntries = [];
  for (const entry of graph.entries) {
    const row = normalizeEntry(entry);
    if (row !== undefined) clientEntries.push(row);
  }
  const batches = [];
  if (Array.isArray(graph.batches)) {
    for (const batch of graph.batches) {
      const row = normalizeBatch(batch);
      if (row !== undefined) batches.push(row);
    }
  }
  const thirdPartyClientIds = clientEntries.filter((entry) => entry.thirdParty).map((entry) => entry.id);
  return {
    ok: true,
    schemaVersion: SCHEMA_VERSION,
    rev: typeof graph.rev === "string" ? graph.rev : "",
    release: normalizeRelease(graph.release),
    hasThirdPartyClient: thirdPartyClientIds.length > 0,
    thirdPartyClientIds,
    clientEntries,
    batches,
    entryCount: clientEntries.length,
    thirdPartyClientCount: thirdPartyClientIds.length
  };
}

/**
 * Cordis 远程服务：只暴露一个无参只读方法 `manifest`。
 * 构造零副作用（只注册服务）；不声明 static inject，避免 clientModules 缺席时拖成 pending。
 */
class SurfaceManifestGateway extends TypertRemoteService {
  /**
   * @param {import("@deepseek-ai/cordis").Context} ctx owning Cordis Context.
   */
  constructor(ctx) {
    super(ctx, SERVICE_KEY);
  }

  /**
   * `dshmSurface/manifest`：返回 client-modules 当前图的只读元数据摘要。
   * 注意：SRC 网关用 `Function.prototype.toString` 解析形参表 ⇒ 必须保持**无参**。
   * @returns {Promise<object>} 见 `buildManifest`。
   */
  async manifest() {
    return buildManifest(this.ctx.get("clientModules"));
  }
}

/*
 * SRC 远程方法描述符：与 `@deepseek-ai/dsh-typert-protocol` 的 `mark(prototype, "manifest",
 * { kind: "direct" })` 产物同形（该函数与常量未导出）；不依赖 JS 装饰器语法。
 */
Object.defineProperty(SurfaceManifestGateway.prototype, REMOTE_METHOD_DESCRIPTOR, {
  configurable: true,
  value: Object.freeze({
    version: 1,
    methods: Object.freeze([
      Object.freeze({ method: "manifest", invocation: Object.freeze({ kind: "direct" }) })
    ])
  })
});

export {
  BUNDLED_CLIENT_IDS,
  DSHM_CLIENT_PREFIX,
  REMOTE_METHOD_DESCRIPTOR,
  SCHEMA_VERSION,
  SERVICE_KEY,
  STOCK_CLIENT_PREFIX,
  SurfaceManifestGateway,
  buildManifest,
  isThirdPartyClient
};
export default SurfaceManifestGateway;