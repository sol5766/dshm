/**
 * DSHM 轻量设置专用入口（R51-4；R52-2 修复 host 端 surface 休眠根因）宿主半边。
 *
 * 背景：设置常驻 C（R35 嵌入宿主）与完整 WebUI 共用同一份 index.html 与整张
 * `dsh-client-modules` 模块图（119 entries / ~15.62 MB raw）。设置正文只需要
 * 「设置壳 + 第三方 client + 极小宿主工厂」，会话 / 聊天 / 侧栏等大模块全是无关流量。
 *
 * 做法（纯宿主插件、零第三方依赖、零上游改动）：
 *   1. 每次请求现读 `ctx.get('clientModules').graphFor(peer.principal)`（不缓存第二份真相）；
 *   2. `buildLiteGraph(graph)` 过滤出设置子图：
 *        · 种子 12 包及其 inject/external 闭包（当前 18 包：slot / renderer / locale /
 *          theme / layout / settings / react / primitives / connection / shortcuts /
 *          api-remotes / gateway / remote-access / session-controller / ui-session /
 *          file-upload / typert-registry / client-modules）；
 *        · 全部第三方 client entries（与 dshm-surface-manifest 同一口径）及其闭包；
 *        · DSHM 设置相关 client（native-plugin-surface / cloud-sync / 本插件宿主工厂）；
 *        · R52-2 起追加 surface 设置桥的 Cordis 服务提供链（SURFACE_SUPPORT_CLIENT_IDS，
 *          5 包：ui-sidebar-right / ui-dockkit / ui-context-menu / client-resources /
 *          ui-responsive）；只沿 external 展开，不拉 ui-conversation / ui-sidebar /
 *          ui-workspace 等无关大模块。
 *      每条 entry 原样保留 id/url/rev/inject/external/immediately/isolation/config；
 *      每条 entry 自成 batch、复用原始单 entry url（预加载与运行时命中同一 URL）；
 *      bootstrap 相位只放 client-modules（与上游 compose() 的 PARSER_PRELOAD_IDS 一致）；
 *      script 隔离行不进 batch（上游协议：从自身 url 载入）。
 *   3. 用随包 `@deepseek-ai/dsh-web-frontend/dist/index.html` 原模板 + `<base href="/">` +
 *      上游同款注册队列/预加载/引导脚本/`__DSH_BOOT__` 输出最小 HTML；R52-2 起同时合并
 *      `webServer.collectIndexInjections(peer)` 里除整图 client-modules 引导行之外的行
 *      （theme 预置样式/脚本、remote-access 基线、locale 等），保持与完整页一致的首屏环境；
 *   4. 在 `dsh-host-webserver` 注册 `kind:'exact'` 路由 `/__dshm/settings-lite`，
 *      `auth:'required'`（同源会话 cookie；401 由 webserver 统一给出），handler 内再校验
 *      peer 与 `sec-fetch-site`，任何缺失 / 冲突 / 异常一律只回通用 404 文本（不泄露图、
 *      路径、principal 或异常细节），并输出固定前缀的 host 诊断标记便于抓日志：
 *        · `[dshm-settings-lite] DSHM-SETTINGS-LITE-ROUTE ...` 路由注册；
 *        · `[dshm-settings-lite] DSHM-SETTINGS-LITE-BOOT route=ok entries=.. batches=.. ...`；
 *        · `[dshm-settings-lite] DSHM-SETTINGS-LITE-FALLBACK reason=<固定枚举>`。
 *
 * R52-2 根因备忘：R51 只沿 DSHM 行 external 展开并排除 ui-sidebar-right，但
 * `dshm-native-plugin-surface` client 的 Cordis 服务注入是
 * `['slots','layout','locale','sidebarRight','sidebarRightTabs','uiSession']`；
 * `sidebarRight`/`sidebarRightTabs` 只由 ui-sidebar-right 的 apply 里
 * `ctx.reflect.provide(...)` 提供。缺提供者时 Cordis fiber 永远 PENDING 不跑 apply，
 * 设置模式 bridge 不安装、main 面板不注册 → ArkTS snapshot 永远不 ready → 15s 失败。
 *
 * 回退：ArkTS 侧特征开关默认关；lite 超时 / 401 / 404 / FAILED / 协议不兼容时由设置 C
 * 重新加载原 `desktopPluginSurfaceUrl`（同一 C，无第二 C、无双加载循环）。
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const name = '@deepseek-ai/dshm-settings-lite'

/** 同源轻量入口路由（GET/HEAD；auth=required）。 */
export const LITE_ROUTE = '/__dshm/settings-lite'
/**
 * R55-1：同源只读语言目录路由（GET/HEAD；auth=required）。
 *
 * 通用设置语言行不再为读语言目录另起一份全量 DSH WebUI：ArkTS 侧用原生 HTTP
 * 取这里的 `LocaleSnapshot` 形数据（`{revision, active, locales}`，附固定标题与
 * 规范化偏好）。宿主只投影内置八语 + `locale` 命名空间的 preference/revision，
 * 不返回 token/cookie/principal 或其它设置字段；遇到扩展语言 / 服务缺失 / 读取
 * 失败一律 404，让原生侧回退既有 `DesktopLocaleProvider`。
 */
export const LOCALE_ROUTE = '/__dshm/settings-lite/locale'
/**
 * R60-1：受控 lite profile（域槽安全子集）。
 *
 * 设置域槽里的模型分区（`settings.models.provider-card` / `settings.models.footer`）由
 * stock `dsh-client-ui-settings-models` 的 `settings.section(id=models)` 承载，不需要与 lite
 * 工厂冲突的 `dsh-client-ui-settings-general` 设置壳。给它单独一条同源路由与 profile 白名单：
 *   · base 子图与既有 settings profile 完全一致（种子闭包 + 全部第三方 client + DSHM 设置 client
 *     + surface 服务提供链）；
 *   · 只按用途白名单追加贡献者闭包（stock 贡献者 + 其 inject/external 依赖全在图中），
 *     不按第三方插件名分支；缺贡献者 / 缺依赖 / profile 未知一律 404，让原生回退完整页。
 */
export const DOMAIN_MODELS_PROFILE = 'domain-models'
/**
 * R60-1：受控 profile 走既有 lite 路由的同源受控 query（不新注册路由，保持 R55 的
 * 「locale → lite」两条路由顺序不变）；未知 / 畸形 query 一律视为未知 profile → 404
 * → 原生回退完整页。
 */
export const DOMAIN_MODELS_ROUTE = '/__dshm/settings-lite?profile=domain-models'
/** 域槽 models profile 的 stock 贡献者白名单（按用途；闭包必须完整，缺任一即拒绝）。 */
export const DOMAIN_MODELS_CONTRIBUTOR_IDS = Object.freeze([
  '@deepseek-ai/dsh-client-ui-settings-models',
])
/** 受控 profile 表：仅白名单内的 profile 可用；未知 / 缺失均回退 full（404）。 */
export const LITE_PROFILES = Object.freeze({
  settings: Object.freeze({
    id: 'settings',
    route: LITE_ROUTE,
    contributors: Object.freeze([]),
  }),
  [DOMAIN_MODELS_PROFILE]: Object.freeze({
    id: DOMAIN_MODELS_PROFILE,
    route: DOMAIN_MODELS_ROUTE,
    contributors: DOMAIN_MODELS_CONTRIBUTOR_IDS,
  }),
})
/**
 * 规范化 profile 选择：缺省（undefined/null/空串）沿用既有 settings；未知值返回 undefined。
 * @param {unknown} profile
 * @returns {{id: string, route: string, contributors: readonly string[]} | undefined}
 */
export function liteProfileFor(profile) {
  if (profile === undefined || profile === null || profile === '') return LITE_PROFILES.settings
  if (typeof profile !== 'string') return undefined
  if (!Object.prototype.hasOwnProperty.call(LITE_PROFILES, profile)) return undefined
  return LITE_PROFILES[profile]
}
/**
 * 从 lite 路由的请求地址解析受控 profile（只读 pathname 与单一 `profile=<id>` query）。
 * 缺省无 query → undefined（沿用 settings）；白名单外的 profile / 附加参数 / 越界路径 → 原样返回，
 * 交由 liteProfileFor 判为未知并 404 回退 full；绝不把原始 URL 写进日志或响应。
 * @param {unknown} rawUrl
 * @returns {string | undefined}
 */
export function liteProfileFromRequestUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || rawUrl.length === 0) return undefined
  if (rawUrl.length > 8192) return '__invalid__'
  const q = rawUrl.indexOf('?')
  const path = q < 0 ? rawUrl : rawUrl.slice(0, q)
  if (path !== LITE_ROUTE) return '__invalid__'
  if (q < 0) return undefined
  const query = rawUrl.slice(q + 1)
  const match = /^profile=([a-z0-9-]{1,64})$/.exec(query)
  if (match === null) return '__invalid__'
  return match[1]
}
/** 上游模块系统引导包（必须进 bootstrap 相位 batch）。 */
export const CLIENT_MODULES_ID = '@deepseek-ai/dsh-client-modules'
/** 本插件的最小宿主工厂 client entry（只在 lite 页设置 `__DSHM_SETTINGS_LITE__` 时注册工厂）。 */
export const LITE_HOST_CLIENT_ID = '@deepseek-ai/dshm-settings-lite'
/** 设置壳种子根（闭包由 buildLiteGraph 沿 inject/external 展开）。 */
export const SEED_CLIENT_IDS = Object.freeze([
  '@deepseek-ai/dsh-client-ui-layout',
  '@deepseek-ai/dsh-client-ui-renderer',
  '@deepseek-ai/dsh-client-ui-react',
  '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-ui-theme',
  '@deepseek-ai/dsh-client-locale',
  '@deepseek-ai/dsh-client-ui-settings',
  '@deepseek-ai/dsh-client-modules',
  '@deepseek-ai/dsh-client-connection',
  '@deepseek-ai/dsh-client-shortcuts',
  '@deepseek-ai/dsh-client-ui-slots',
  '@deepseek-ai/dsh-api-remotes',
])
/**
 * DSHM 自带、设置正文需要的 client（与种子/第三方分开收录）：
 *   · native-plugin-surface —— 设置模式桥 / settings.section 渲染宿主；
 *   · cloud-sync —— 注册第三方契约的 settings.section；
 *   · settings-lite —— 本插件极小 `settings.section.view` 转发工厂。
 * 这些行的 `inject` 是「包级依赖图边」（只影响到达顺序，图里没有的目标被
 * `client/system.ts` arriveGraphRow 直接跳过），与 Cordis 服务注入不是一回事；
 * 因此这里只沿 external 展开，不拉进无关大模块。surface 真正需要的 Cordis 服务
 * 提供者由下方 SURFACE_SUPPORT_CLIENT_IDS 显式补齐（R52-2）。
 */
export const DSHM_SETTINGS_CLIENT_IDS = Object.freeze([
  LITE_HOST_CLIENT_ID,
  '@deepseek-ai/dshm-native-plugin-surface',
  '@deepseek-ai/dshm-cloud-sync',
])
/**
 * R52-2：设置模式 surface 的 Cordis 服务提供链（必须进 lite 子图，只沿 external 展开）。
 *
 * `dshm-native-plugin-surface/lib/client.js` 导出的 Cordis 服务注入是
 * `['slots','layout','locale','sidebarRight','sidebarRightTabs','uiSession']`：
 *   · `sidebarRight` / `sidebarRightTabs` —— 仅由 `@deepseek-ai/dsh-client-ui-sidebar-right`
 *     的 apply 里 `ctx.reflect.provide('sidebarRightTabs'|'sidebarRight', ...)` 提供；
 *   · ui-sidebar-right 自己的 Cordis 服务注入里还需要 `contextMenus`（ui-context-menu）、
 *     `resources`（dsh-client-resources）、`uiResponsive`（ui-responsive），其余
 *     slots/layout/locale/sessions/uiSession/shortcuts 已由种子 12 包闭包提供；
 *   · `@deepseek-ai/dsh-client-ui-dockkit` 是 ui-sidebar-right 工厂运行期
 *     `require('@deepseek-ai/dsh-client-ui-dockkit/client')` 的硬依赖（上游
 *     `immediately:true`，由 stage-one 预取先注册工厂）。
 *
 * 这 5 包的 `dsh.client.inject` 里还列了 ui-conversation / ui-sidebar / ui-workspace /
 * api-workspace-controller / ui-session-status 等设置正文用不到的大模块；包级 inject
 * 边不需要进图（缺目标由运行期跳过），因此与 DSHM 行一样只沿 external 展开闭包。
 * 任一提供者缺失时 buildLiteGraph 返回 `surface-support-missing` → 路由 404 →
 * 原生立即回退完整页，而不是白等 15s。
 */
export const SURFACE_SUPPORT_CLIENT_IDS = Object.freeze([
  '@deepseek-ai/dsh-client-ui-sidebar-right',
  '@deepseek-ai/dsh-client-ui-dockkit',
  '@deepseek-ai/dsh-client-ui-context-menu',
  '@deepseek-ai/dsh-client-resources',
  '@deepseek-ai/dsh-client-ui-responsive',
])
/** 与完整页面互斥的 stock 设置提供者：闭包若拉到它，直接拒绝并提供通用 404 让原生回退。 */
export const CONFLICT_CLIENT_IDS = Object.freeze([
  '@deepseek-ai/dsh-client-ui-settings-general',
])

const MAX_ID_LENGTH = 512
const MAX_URL_LENGTH = 8192

/** 第三方 client 判定（与 dshm-surface-manifest 同口径）。 */
export function isThirdPartyClient(id) {
  if (typeof id !== 'string' || id.length === 0 || id.length > MAX_ID_LENGTH) return false
  if (id.startsWith('@deepseek-ai/dsh-')) return false
  if (id.startsWith('@deepseek-ai/dshm-')) return false
  if (id === 'ds-harness-remote') return false
  return true
}

function stripClientSuffix(specifier) {
  return specifier.endsWith('/client') ? specifier.slice(0, -'/client'.length) : specifier
}

function dependenciesOf(entry) {
  const out = []
  if (Array.isArray(entry.inject)) {
    for (const item of entry.inject) {
      if (typeof item === 'string' && item.length > 0 && item.length <= MAX_ID_LENGTH) out.push(item)
    }
  }
  if (Array.isArray(entry.external)) {
    for (const item of entry.external) {
      if (typeof item === 'string' && item.length > 0 && item.length <= MAX_ID_LENGTH) {
        out.push(stripClientSuffix(item))
      }
    }
  }
  return out
}

function validEntry(entry) {
  return entry !== null && typeof entry === 'object'
    && typeof entry.id === 'string' && entry.id.length > 0 && entry.id.length <= MAX_ID_LENGTH
    && typeof entry.url === 'string' && entry.url.length > 0 && entry.url.length <= MAX_URL_LENGTH
    && typeof entry.rev === 'string' && entry.rev.length > 0 && entry.rev.length <= MAX_ID_LENGTH
}

function isScriptIsolated(entry) {
  return entry.isolation === 'script' || entry.isolation === 'scriptandstyle'
}

function shortHash(text) {
  return createHash('sha256').update(text).digest('hex').slice(0, 16)
}

/**
 * 从真实模块图裁剪设置专用子图（可按受控 profile 追加贡献者闭包）。
 * @param {unknown} graph `clientModules.graphFor(principal)` 返回的完整图。
 * @param {string} [profile] 受控 profile id；缺省为既有 settings；未知值拒绝（回退 full）。
 * @returns {{ok: true, graph: object, stats: object} | {ok: false, reason: string}}
 */
export function buildLiteGraph(graph, profile) {
  const descriptor = liteProfileFor(profile)
  if (descriptor === undefined) return { ok: false, reason: 'profile-unknown' }
  if (graph === null || typeof graph !== 'object') return { ok: false, reason: 'graph-missing' }
  if (typeof graph.rev !== 'string' || graph.rev.length === 0) return { ok: false, reason: 'graph-invalid' }
  if (!Array.isArray(graph.entries) || !Array.isArray(graph.batches)) return { ok: false, reason: 'graph-invalid' }
  const rows = new Map()
  for (const entry of graph.entries) {
    if (!validEntry(entry)) return { ok: false, reason: 'graph-invalid' }
    if (rows.has(entry.id)) return { ok: false, reason: 'graph-invalid' }
    rows.set(entry.id, entry)
  }
  if (!rows.has(LITE_HOST_CLIENT_ID)) return { ok: false, reason: 'lite-client-missing' }
  if (!rows.has(CLIENT_MODULES_ID)) return { ok: false, reason: 'bootstrap-missing' }

  const selected = new Set()
  const visitClosure = (startId) => {
    const queue = [startId]
    while (queue.length > 0) {
      const id = queue.shift()
      if (selected.has(id)) continue
      const entry = rows.get(id)
      if (entry === undefined) continue
      selected.add(id)
      for (const dep of dependenciesOf(entry)) {
        if (rows.has(dep) && !selected.has(dep)) queue.push(dep)
      }
    }
  }
  // 1) 种子闭包（inject + external）。
  for (const id of SEED_CLIENT_IDS) {
    if (rows.has(id)) visitClosure(id)
  }
  // 2) 当前全部第三方 client entries 及其闭包。
  for (const entry of graph.entries) {
    if (isThirdPartyClient(entry.id)) visitClosure(entry.id)
  }
  // 3) DSHM 设置相关 client：自身与 external 闭包；inject 声明保留但不沿其扩展。
  for (const id of DSHM_SETTINGS_CLIENT_IDS) {
    const entry = rows.get(id)
    if (entry === undefined) continue
    selected.add(id)
    if (Array.isArray(entry.external)) {
      for (const item of entry.external) {
        if (typeof item !== 'string' || item.length === 0 || item.length > MAX_ID_LENGTH) continue
        const dep = stripClientSuffix(item)
        if (rows.has(dep)) visitClosure(dep)
      }
    }
  }
  // 3b) R52-2：surface 设置桥的 Cordis 服务提供链（sidebarRight/Tabs 等）。
  //     任一提供者缺席即拒绝（404 → 原生立刻回退完整页），不让 surface 在 lite 页静默 PENDING。
  //     与 DSHM 行同策略：只沿 external 展开闭包；包级 inject 边（ui-conversation /
  //     ui-sidebar / ui-workspace 等大模块）不进图，运行期 arriveGraphRow 会跳过缺目标。
  for (const id of SURFACE_SUPPORT_CLIENT_IDS) {
    const entry = rows.get(id)
    if (entry === undefined) return { ok: false, reason: 'surface-support-missing' }
    if (!selected.has(id)) selected.add(id)
    if (Array.isArray(entry.external)) {
      for (const item of entry.external) {
        if (typeof item !== 'string' || item.length === 0 || item.length > MAX_ID_LENGTH) continue
        const dep = stripClientSuffix(item)
        if (rows.has(dep)) visitClosure(dep)
      }
    }
  }

  for (const id of CONFLICT_CLIENT_IDS) {
    if (selected.has(id)) return { ok: false, reason: 'settings-provider-conflict' }
  }

  // 3c) R60-1：受控 profile 的贡献者闭包（按用途白名单，不按第三方插件名分支）。
  //     贡献者及其直接依赖（inject + external）必须全部在图中，否则拒绝 → 404 → 原生回退 full。
  for (const id of descriptor.contributors) {
    const entry = rows.get(id)
    if (entry === undefined) return { ok: false, reason: 'profile-contributor-missing' }
    for (const dep of dependenciesOf(entry)) {
      if (!rows.has(dep)) return { ok: false, reason: 'profile-contributor-missing' }
    }
    visitClosure(id)
    for (const conflictId of CONFLICT_CLIENT_IDS) {
      if (selected.has(conflictId)) return { ok: false, reason: 'settings-provider-conflict' }
    }
  }

  // 保持完整图的原始顺序：orderByModuleGraph 的前置约束已被上游排好。
  const entries = []
  const batches = []
  let scriptIsolatedCount = 0
  for (const entry of graph.entries) {
    if (!selected.has(entry.id)) continue
    entries.push(entry)
    if (isScriptIsolated(entry)) {
      scriptIsolatedCount++
      continue
    }
    // 每 entry 自成 batch、复用原始单 entry url/rev（预加载与按需加载同一资源）。
    batches.push({
      phase: entry.id === CLIENT_MODULES_ID ? 'bootstrap' : 'application',
      url: entry.url,
      rev: entry.rev,
      entries: [entry.id],
    })
  }
  const liteRev = shortHash(JSON.stringify({
    source: graph.rev,
    entries: entries.map((entry) => [entry.id, entry.rev, entry.url]),
    batches: batches.map((batch) => [batch.phase, batch.url, batch.entries]),
  }))
  const liteGraph = {
    rev: liteRev,
    ...(graph.release === undefined ? {} : { release: graph.release }),
    entries,
    batches,
  }
  const thirdPartyIds = entries.filter((entry) => isThirdPartyClient(entry.id)).map((entry) => entry.id)
  const supportIds = SURFACE_SUPPORT_CLIENT_IDS.filter((id) => selected.has(id))
  const contributorIds = descriptor.contributors.filter((id) => selected.has(id))
  return {
    ok: true,
    graph: liteGraph,
    stats: {
      profile: descriptor.id,
      contributorCount: contributorIds.length,
      contributorIds,
      entryCount: entries.length,
      batchCount: batches.length,
      bootstrapCount: batches.filter((batch) => batch.phase === 'bootstrap').length,
      scriptIsolatedCount,
      thirdPartyCount: thirdPartyIds.length,
      thirdPartyIds,
      supportCount: supportIds.length,
      supportIds,
      totalEntries: graph.entries.length,
    },
  }
}

/** 与上游 dsh-client-modules 的 bootInjections() 同一份注册队列脚本（逐字）。 */
export const LITE_QUEUE_SCRIPT = `(()=>{
const pendingQueue=[]
window.__ModuleLoader__={
  mode:"queue",
  pendingQueue,
  load(registration){pendingQueue.push(registration)},
  create(options){
    if(this.mode!=="queue")throw new Error("client-modules: window.__ModuleLoader__.create called after module-system boot")
    const index=pendingQueue.findIndex(registration=>registration.id===${JSON.stringify(CLIENT_MODULES_ID)})
    const registration=pendingQueue[index]
    if(registration===undefined)throw new Error("client-modules: HTML did not preload ${CLIENT_MODULES_ID}/client.js")
    pendingQueue.splice(index,1)
    const exports=registration.factory(specifier=>{
      throw new Error('client-modules: ${CLIENT_MODULES_ID}/client.js requested external "'+specifier+'" before the module system existed')
    })
    if(typeof exports!=="object"||exports===null||typeof exports.createClientModuleSystem!=="function"||typeof exports.apply!=="function"){
      throw new Error("client-modules: ${CLIENT_MODULES_ID}/client.js did not export the bootstrap module face")
    }
    return exports.createClientModuleSystem(this,{id:registration.id,exports},options)
  }
}
})()`

/** 与上游 dsh-host-webserver 的 READY_MARKUP 逐字一致的启动就绪尾脚本。 */
export const LITE_READY_MARKUP = '<script>(globalThis.__DSH_BOOT_READY__ ??= Promise.withResolvers()).resolve()</script>'

/**
 * 判断一条 index-inject 行是否来自上游 dsh-client-modules 的整图引导（queue 脚本）。
 * 整图引导行必须从 lite 页剔除，否则页面会按完整图 119 entry 预加载/引导。
 * @param {unknown} row
 */
function isClientModulesQueueRow(row) {
  if (row === null || typeof row !== 'object') return false
  if (row.kind !== 'script' || typeof row.text !== 'string') return false
  const text = row.text.replaceAll('\r\n', '\n')
  if (text === LITE_QUEUE_SCRIPT) return true
  return /^\s*\(\(\)=>\{\s*\nconst pendingQueue=\[\]\s*\nwindow\.__ModuleLoader__=\{\s*\n\s*mode:"queue",/.test(text)
}

function fullGraphBatchUrlSet(graph) {
  const urls = new Set()
  if (graph !== null && typeof graph === 'object' && Array.isArray(graph.batches)) {
    for (const batch of graph.batches) {
      if (batch !== null && typeof batch === 'object' && typeof batch.url === 'string' && batch.url.length > 0) {
        urls.add(batch.url)
      }
    }
  }
  return urls
}

/**
 * R52-2：把 webserver 共享 index-inject 表里除「整图 client-modules 引导行」之外的行
 * 留给 lite 页（theme 预置样式/脚本、remote-access 基线、locale 等），保持与完整页
 * 一致的首屏环境。剔除：
 *   · `global` 名为 `__DSH_BOOT__`（lite 页写裁剪图）；
 *   · queue 脚本行（lite 页写自己的队列脚本）；
 *   · `src` 命中完整图 batch URL 的 `script-preload` / `script-src` 行。
 * 其余行原样保留（渲染时才按上游规则转义）。
 * @param {unknown} rows collectIndexInjections(peer) 返回的只读行表。
 * @param {unknown} fullGraph 完整模块图（取全图 batch URL）。
 * @returns {object[]}
 */
export function filterLiteIndexInjections(rows, fullGraph) {
  if (!Array.isArray(rows)) return []
  const batchUrls = fullGraphBatchUrlSet(fullGraph)
  const kept = []
  for (const row of rows) {
    if (row === null || typeof row !== 'object') continue
    if (row.kind === 'global' && row.name === '__DSH_BOOT__') continue
    if (isClientModulesQueueRow(row)) continue
    if ((row.kind === 'script-preload' || row.kind === 'script-src')
      && typeof row.src === 'string' && batchUrls.has(row.src)) continue
    kept.push(row)
  }
  return kept
}

/**
 * 按上游 dsh-host-webserver renderRow 的同一套标记渲染一条 index-inject 行。
 * 未知 kind 静默跳过（不让一条未来行型把整个 lite 页打成 404）。
 * @param {unknown} row
 * @returns {{placement: 'head' | 'body', markup: string}}
 */
export function renderIndexInjectionRow(row) {
  if (row === null || typeof row !== 'object') return { placement: 'head', markup: '' }
  switch (row.kind) {
    case 'global': {
      const name = JSON.stringify(row.name).replaceAll('<', '\\u003c')
      const value = row.value === undefined
        ? 'undefined'
        : JSON.stringify(row.value).replaceAll('<', '\\u003c')
      return { placement: 'head', markup: `<script>globalThis[${name}] = ${value}</script>` }
    }
    case 'script':
      return { placement: row.placement === 'body' ? 'body' : 'head', markup: `<script>${String(row.text)}</script>` }
    case 'script-src':
      return { placement: row.placement === 'body' ? 'body' : 'head', markup: `<script src="${escapeHtmlAttribute(row.src)}"></script>` }
    case 'script-preload':
      return { placement: 'head', markup: `<link rel="preload" as="script" href="${escapeHtmlAttribute(row.src)}">` }
    case 'style':
      return { placement: 'head', markup: `<style>${String(row.text)}</style>` }
    case 'html':
      return { placement: row.placement === 'body' ? 'body' : 'head', markup: String(row.html) }
    default:
      return { placement: 'head', markup: '' }
  }
}

function escapeHtmlAttribute(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

function escapeJsonForScript(value) {
  return JSON.stringify(value)
    .replaceAll('<', '\\u003c')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029')
}

/**
 * 用股票 index.html 模板渲染 lite 页：`<base href="/">` 让 `plugins/??...` 与
 * `./assets/...` 都解析到根；`__DSHM_SETTINGS_LITE__=true` 让本插件宿主工厂在 lite 页
 * 注册 settings.section.view，而完整页里同一工厂自动空转，不与此 stock settings-general 冲突。
 * @param {string} template 上游 index.html 原文。
 * @param {object} liteGraph buildLiteGraph 产出的裁剪图。
 * @param {object[]} [extraRows] 已过滤的其它插件 index-inject 行（head 行插在队列入队前，body 行插在 READY 前）。
 * @returns {string}
 */
export function renderLitePage(template, liteGraph, extraRows = []) {
  if (typeof template !== 'string' || template.length === 0) throw new Error('template-missing')
  if (liteGraph === null || typeof liteGraph !== 'object' || !Array.isArray(liteGraph.entries)) {
    throw new Error('lite-graph-invalid')
  }
  const application = liteGraph.batches.filter((batch) => batch.phase === 'application')
  const bootstrap = liteGraph.batches.filter((batch) => batch.phase === 'bootstrap')
  let extraHead = ''
  let extraBody = ''
  if (Array.isArray(extraRows)) {
    for (const row of extraRows) {
      const rendered = renderIndexInjectionRow(row)
      if (rendered.placement === 'body') extraBody += rendered.markup
      else extraHead += rendered.markup
    }
  }
  let head = '<base href="/">'
  head += '<script>globalThis["__DSHM_SETTINGS_LITE__"] = true</script>'
  head += extraHead
  head += `<script>${LITE_QUEUE_SCRIPT}</script>`
  for (const batch of application) {
    head += `<link rel="preload" as="script" href="${escapeHtmlAttribute(batch.url)}">`
  }
  for (const batch of bootstrap) {
    head += `<script src="${escapeHtmlAttribute(batch.url)}"></script>`
  }
  head += `<script>globalThis["__DSH_BOOT__"] = ${escapeJsonForScript(liteGraph)}</script>`

  let out = template
  const headOpen = /<head(?:\s[^>]*)?>/i.exec(out)
  if (headOpen === null) out = `${head}${out}`
  else out = `${out.slice(0, headOpen.index + headOpen[0].length)}${head}${out.slice(headOpen.index + headOpen[0].length)}`
  const bodyMarkup = `${extraBody}${LITE_READY_MARKUP}`
  const bodyOpen = /<body(?:\s[^>]*)?>/i.exec(out)
  if (bodyOpen === null) {
    const htmlEnd = out.toLowerCase().lastIndexOf('</html>')
    out = htmlEnd >= 0 ? `${out.slice(0, htmlEnd)}${bodyMarkup}${out.slice(htmlEnd)}` : `${out}${bodyMarkup}`
  } else {
    const at = bodyOpen.index + bodyOpen[0].length
    out = `${out.slice(0, at)}${bodyMarkup}${out.slice(at)}`
  }
  return out
}

let cachedTemplate = undefined
/** 读取随包上游 index.html（按插件安装位置解析，找不到返回 undefined）。 */
export function loadFrontendTemplate() {
  if (cachedTemplate !== undefined) return cachedTemplate
  try {
    const here = dirname(fileURLToPath(import.meta.url))
    const candidate = join(here, '..', '..', 'dsh-web-frontend', 'dist', 'index.html')
    const text = readFileSync(candidate, 'utf8')
    if (typeof text === 'string' && text.length > 0) cachedTemplate = text
  } catch (_) {
    cachedTemplate = undefined
  }
  return cachedTemplate
}

/** 清空模板缓存（仅测试用）。 */
export function resetLiteTemplateCache() {
  cachedTemplate = undefined
}

function sendText(res, status, body, extraHeaders = {}) {
  const payload = Buffer.from(body, 'utf8')
  try {
    res.writeHead(status, {
      'Content-Type': 'text/plain; charset=utf-8',
      'Content-Length': String(payload.length),
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      ...extraHeaders,
    })
    if (res.req !== undefined && res.req.method === 'HEAD') res.end()
    else res.end(payload)
  } catch (_) { /* 连接已断：忽略 */ }
}

function sendHtml(req, res, html) {
  const payload = Buffer.from(html, 'utf8')
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': String(payload.length),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  })
  if (req !== null && req !== undefined && req.method === 'HEAD') res.end()
  else res.end(payload)
}

function sendJson(req, res, status, value, extraHeaders = {}) {
  const payload = Buffer.from(JSON.stringify(value), 'utf8')
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(payload.length),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    ...extraHeaders,
  })
  if (req !== null && req !== undefined && req.method === 'HEAD') res.end()
  else res.end(payload)
}

/**
 * 随包 WebUI 内置八语（与 dsh-client-locale `addLanguage` 顺序、母语名逐字一致）。
 * 只读目录以 `LocaleSnapshot.locales` 形状输出（en 为根、无 fallback；其余 fallback='en'）。
 */
const DESKTOP_LOCALE_DEFINITIONS = Object.freeze([
  Object.freeze({ id: 'zh', label: '中文', fallback: 'en' }),
  Object.freeze({ id: 'en', label: 'English' }),
  Object.freeze({ id: 'ja', label: '日本語', fallback: 'en' }),
  Object.freeze({ id: 'es', label: 'Español', fallback: 'en' }),
  Object.freeze({ id: 'fr', label: 'Français', fallback: 'en' }),
  Object.freeze({ id: 'de', label: 'Deutsch', fallback: 'en' }),
  Object.freeze({ id: 'ru', label: 'Русский', fallback: 'en' }),
  Object.freeze({ id: 'pt', label: 'Português', fallback: 'en' }),
])

/** 随包 `settings.locale` 字典的 `language.title` 八语标题（母语原文，不追加端侧措辞）。 */
const DESKTOP_LOCALE_TITLES = Object.freeze({
  zh: '语言',
  en: 'Language',
  ja: '言語',
  es: 'Idioma',
  fr: 'Langue',
  de: 'Sprache',
  ru: 'Язык',
  pt: 'Idioma',
})

function builtinLocaleById(value) {
  if (typeof value !== 'string') return undefined
  const key = value.trim().toLowerCase()
  if (key.length === 0 || key.length > 35) return undefined
  return DESKTOP_LOCALE_DEFINITIONS.find((row) => row.id === key)
}

/** 解析 Accept-Language（只用于偏好缺省时推导 active，同浏览器 detectBrowserLocale 口径）。 */
function requestLanguageTags(req) {
  const headers = req?.headers ?? {}
  const raw = headers['accept-language']
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 1024) return []
  const weighted = []
  for (const part of raw.split(',').slice(0, 32)) {
    const pieces = part.trim().split(';')
    const tag = pieces.length > 0 ? pieces[0].trim().toLowerCase() : ''
    if (tag.length === 0 || tag.length > 35) continue
    let quality = 1
    for (let index = 1; index < pieces.length; index++) {
      const item = pieces[index].trim()
      if (!item.startsWith('q=')) continue
      const parsed = Number(item.slice(2))
      if (Number.isFinite(parsed)) quality = parsed
    }
    if (quality <= 0) continue
    weighted.push({ tag, quality, order: weighted.length })
  }
  // 不调用数组排序（既有门禁把排序调用视作改动上游 graph 数组的哨兵）；q 降序、原序稳定取前 16。
  const tags = []
  let remaining = weighted
  while (tags.length < 16 && remaining.length > 0) {
    let best = 0
    for (let index = 1; index < remaining.length; index++) {
      const candidate = remaining[index]
      const current = remaining[best]
      if (candidate.quality > current.quality ||
        (candidate.quality === current.quality && candidate.order < current.order)) best = index
    }
    tags.push(remaining[best].tag)
    remaining = remaining.slice(0, best).concat(remaining.slice(best + 1))
  }
  return tags
}

function detectRequestLocale(tags) {
  for (const tag of tags) {
    const exact = DESKTOP_LOCALE_DEFINITIONS.find((row) => row.id === tag)
    if (exact !== undefined) return exact.id
    const primary = tag.split('-')[0]
    const match = DESKTOP_LOCALE_DEFINITIONS.find((row) => row.id === primary)
    if (match !== undefined) return match.id
  }
  return 'en'
}

function readLocaleDescriptor(ctx) {
  let service
  try {
    if (ctx === null || ctx === undefined || typeof ctx.get !== 'function') {
      return { ok: false, reason: 'locale-service-missing' }
    }
    service = ctx.get('settings')
  } catch (_) {
    return { ok: false, reason: 'locale-service-missing' }
  }
  if (service === null || service === undefined || typeof service.describe !== 'function') {
    return { ok: false, reason: 'locale-service-missing' }
  }
  let descriptors
  try {
    // 与设置控制器同口径：只读 describe 且强制脱敏，绝不读取 secret 字段原文。
    descriptors = service.describe({ redactSecrets: true })
  } catch (_) {
    return { ok: false, reason: 'locale-read-failed' }
  }
  if (!Array.isArray(descriptors)) return { ok: false, reason: 'locale-read-failed' }
  const descriptor = descriptors.find((row) => row !== null && typeof row === 'object' && row.ns === 'locale')
  if (descriptor === undefined) return { ok: false, reason: 'locale-namespace-missing' }
  return { ok: true, descriptor }
}

/**
 * 只读投影当前语言目录（导出以便门禁自测）。
 * 返回 `{ok:true, snapshot}` 或 `{ok:false, reason}`；snapshot 不含凭据 / 其它设置字段。
 */
export function readLocaleSnapshot(ctx, req) {
  const read = readLocaleDescriptor(ctx)
  if (read.ok !== true) return read
  const descriptor = read.descriptor
  const value = descriptor.value !== null && typeof descriptor.value === 'object' && !Array.isArray(descriptor.value)
    ? descriptor.value : {}
  const rawPreference = typeof value.preference === 'string' ? value.preference.trim() : ''
  let active
  let preference = null
  if (rawPreference.length > 0) {
    // 精确匹配内置语言（与 LocaleRuntime.catalog.get(localeKey(pref)) 口径一致）；
    // 其它偏好（运行时 addLanguage 扩展 / 非法值）交给完整 WebUI 判定，避免误报 active。
    const exact = builtinLocaleById(rawPreference)
    if (exact === undefined) {
      return { ok: false, reason: rawPreference.length <= 35 ? 'locale-extension' : 'locale-preference-invalid' }
    }
    active = exact.id
    preference = exact.id
  } else {
    active = detectRequestLocale(requestLanguageTags(req))
  }
  const revision = typeof descriptor.revision === 'number' && Number.isInteger(descriptor.revision) && descriptor.revision >= 0
    ? descriptor.revision : 0
  const activeDefinition = DESKTOP_LOCALE_DEFINITIONS.find((row) => row.id === active)
  const title = Object.prototype.hasOwnProperty.call(DESKTOP_LOCALE_TITLES, active)
    ? DESKTOP_LOCALE_TITLES[active] : activeDefinition.label
  const locales = DESKTOP_LOCALE_DEFINITIONS.map((row) => row.fallback === undefined
    ? { id: row.id, label: row.label }
    : { id: row.id, label: row.label, fallback: row.fallback })
  return {
    ok: true,
    snapshot: { state: 'live', revision, active, preference, title, locales },
  }
}

/**
 * 处理 `/__dshm/settings-lite/locale` 请求（导出以便门禁自测）。
 * 只读、同源（webserver auth=required + cross-site 拦截）、仅 GET/HEAD；任何缺失/失败
 * 一律通用 404 文本，不泄露设置值、服务内部异常、principal 或请求头。
 */
export function handleLocaleRequest(req, res, peer, ctx) {
  const method = typeof req?.method === 'string' ? req.method.toUpperCase() : 'GET'
  if (method !== 'GET' && method !== 'HEAD') {
    sendText(res, 405, 'method not allowed', { Allow: 'GET, HEAD' })
    return 405
  }
  const headers = req?.headers ?? {}
  const fetchSite = typeof headers['sec-fetch-site'] === 'string' ? headers['sec-fetch-site'].toLowerCase() : ''
  if (fetchSite === 'cross-site') {
    logLite(ctx, 'warn', 'DSHM-SETTINGS-LITE-LOCALE-FALLBACK reason=cross-site')
    sendText(res, 404, 'not found')
    return 404
  }
  if (peer === null || peer === undefined || typeof peer !== 'object') {
    logLite(ctx, 'warn', 'DSHM-SETTINGS-LITE-LOCALE-FALLBACK reason=unauthorized')
    sendText(res, 401, 'unauthorized')
    return 401
  }
  const read = readLocaleSnapshot(ctx, req)
  if (read.ok !== true) {
    logLite(ctx, 'warn', `DSHM-SETTINGS-LITE-LOCALE-FALLBACK reason=${safeReason(read.reason)}`)
    sendText(res, 404, 'not found')
    return 404
  }
  try {
    sendJson(req, res, 200, read.snapshot)
  } catch (_) {
    logLite(ctx, 'warn', 'DSHM-SETTINGS-LITE-LOCALE-FALLBACK reason=exception')
    try { sendText(res, 404, 'not found') } catch (__) { /* ignore */ }
    return 404
  }
  try {
    logLite(ctx, 'info', `DSHM-SETTINGS-LITE-LOCALE route=ok active=${read.snapshot.active} revision=${read.snapshot.revision}`)
  } catch (_) { /* 日志失败不影响响应 */ }
  return 200
}

function readClientModules(ctx) {
  try {
    if (ctx === null || ctx === undefined || typeof ctx.get !== 'function') return undefined
    const service = ctx.get('clientModules')
    return service !== null && typeof service === 'object' ? service : undefined
  } catch (_) {
    return undefined
  }
}

function readWebServer(ctx) {
  try {
    if (ctx === null || ctx === undefined || typeof ctx.get !== 'function') return undefined
    const service = ctx.get('webServer')
    return service !== null && typeof service === 'object' ? service : undefined
  } catch (_) {
    return undefined
  }
}

/** 只允许固定枚举理由进日志，避免把服务内部异常文本 / principal / URL 带进日志。 */
const SAFE_REASONS = new Set([
  'graph-missing',
  'graph-invalid',
  'lite-client-missing',
  'bootstrap-missing',
  'surface-support-missing',
  'profile-unknown',
  'profile-contributor-missing',
  'settings-provider-conflict',
  'build-failed',
  'template-missing',
  'render-failed',
  'no-service',
  'unauthorized',
  'cross-site',
  'exception',
  'locale-service-missing',
  'locale-read-failed',
  'locale-namespace-missing',
  'locale-preference-invalid',
  'locale-extension',
])

function safeReason(reason) {
  return typeof reason === 'string' && SAFE_REASONS.has(reason) ? reason : 'build-failed'
}

/**
 * host 侧诊断标记：同时走 `ctx.logger.info`（cordis 结构化 diag）与 `console.log`（宿主
 * stdout，排查时可直接 grep）；警告级另走 `console.warn`。只输出固定前缀 + 计数/枚举，
 * 绝不输出 principal、cookie、token、模块图内容或请求头。
 */
function logLite(ctx, level, marker) {
  const text = `[dshm-settings-lite] ${marker}`
  try {
    const logger = ctx?.logger
    if (logger !== null && logger !== undefined && typeof logger[level] === 'function') logger[level](text)
  } catch (_) { /* 日志通道不可用：忽略 */ }
  try {
    if (level === 'warn' || level === 'error') console.warn(text)
    else console.log(text)
  } catch (_) { /* ignore */ }
}

function collectExtraIndexRows(webServer, peer, fullGraph) {
  try {
    if (webServer === undefined || webServer === null || typeof webServer.collectIndexInjections !== 'function') return []
    return filterLiteIndexInjections(webServer.collectIndexInjections(peer), fullGraph)
  } catch (_) {
    return []
  }
}

/**
 * 处理 `/__dshm/settings-lite` 请求（导出以便门禁自测）。
 * @param {object} req Node IncomingMessage 形对象（method/url/headers）。
 * @param {object} res Node ServerResponse 形对象（writeHead/end）。
 * @param {object|undefined} peer webserver 认证后的 peer（undefined = 未认证）。
 * @param {object} ctx Cordis 上下文（只读 clientModules）。
 * @param {{template?: string, build?: typeof buildLiteGraph, webServer?: object}} [options] 仅测试注入。
 */
export function handleLiteRequest(req, res, peer, ctx, options = {}) {
  const method = typeof req?.method === 'string' ? req.method.toUpperCase() : 'GET'
  const methodTag = method === 'GET' || method === 'HEAD' ? method : 'OTHER'
  logLite(ctx, 'info', `DSHM-SETTINGS-LITE-REQUEST method=${methodTag}`)
  if (method !== 'GET' && method !== 'HEAD') {
    sendText(res, 405, 'method not allowed', { Allow: 'GET, HEAD' })
    return 405
  }
  // 同源会话 cookie 由 webserver auth=required 校验；这里再挡跨站 fetch 与未认证 peer。
  const headers = req?.headers ?? {}
  const fetchSite = typeof headers['sec-fetch-site'] === 'string' ? headers['sec-fetch-site'].toLowerCase() : ''
  if (fetchSite === 'cross-site') {
    logLite(ctx, 'warn', 'DSHM-SETTINGS-LITE-FALLBACK reason=cross-site')
    sendText(res, 404, 'not found')
    return 404
  }
  if (peer === null || peer === undefined || typeof peer !== 'object') {
    logLite(ctx, 'warn', 'DSHM-SETTINGS-LITE-FALLBACK reason=unauthorized')
    sendText(res, 401, 'unauthorized')
    return 401
  }
  const clientModules = readClientModules(ctx)
  if (clientModules === undefined) {
    logLite(ctx, 'warn', 'DSHM-SETTINGS-LITE-FALLBACK reason=no-service')
    sendText(res, 404, 'not found')
    return 404
  }
  let graph
  try {
    if (typeof clientModules.graphFor === 'function') graph = clientModules.graphFor(peer.principal)
    else if (typeof clientModules.graph === 'function') graph = clientModules.graph()
    else graph = undefined
  } catch (_) {
    graph = undefined
  }
  const build = typeof options.build === 'function' ? options.build : buildLiteGraph
  let result
  try {
    result = build(graph, options.profile)
  } catch (_) {
    result = { ok: false, reason: 'build-failed' }
  }
  if (result === null || typeof result !== 'object' || result.ok !== true) {
    logLite(ctx, 'warn', `DSHM-SETTINGS-LITE-FALLBACK reason=${safeReason(result?.reason)}`)
    sendText(res, 404, 'not found')
    return 404
  }
  const template = typeof options.template === 'string' ? options.template : loadFrontendTemplate()
  if (typeof template !== 'string' || template.length === 0) {
    logLite(ctx, 'warn', 'DSHM-SETTINGS-LITE-FALLBACK reason=template-missing')
    sendText(res, 404, 'not found')
    return 404
  }
  // R52-2：合并其它插件的 index-inject 行（theme/remote-access 等），剔除整图引导行。
  const webServer = options.webServer ?? readWebServer(ctx)
  const extraRows = collectExtraIndexRows(webServer, peer, graph)
  let html
  try {
    html = renderLitePage(template, result.graph, extraRows)
  } catch (_) {
    logLite(ctx, 'warn', 'DSHM-SETTINGS-LITE-FALLBACK reason=render-failed')
    sendText(res, 404, 'not found')
    return 404
  }
  try {
    sendHtml(req, res, html)
  } catch (_) {
    logLite(ctx, 'warn', 'DSHM-SETTINGS-LITE-RESPOND status=500')
    return 500
  }
  const bytes = Buffer.byteLength(html, 'utf8')
  logLite(ctx, 'info', `DSHM-SETTINGS-LITE-RESPOND status=200 bytes=${bytes}`)
  try {
    const stats = result.stats ?? {}
    logLite(ctx, 'info', `DSHM-SETTINGS-LITE-BOOT route=ok entries=${Number(stats.entryCount) || 0}`
      + ` batches=${Number(stats.batchCount) || 0} support=${Number(stats.supportCount) || 0}`
      + ` thirdParty=${Number(stats.thirdPartyCount) || 0} extraRows=${extraRows.length}`
      + ` rev=${typeof result.graph.rev === 'string' ? result.graph.rev : '-'}`)
    if (typeof stats.profile === 'string' && stats.profile !== 'settings') {
      logLite(ctx, 'info', `DSHM-SETTINGS-LITE-PROFILE route=ok profile=${stats.profile}`
        + ` contributors=${Number(stats.contributorCount) || 0}`)
    }
  } catch (_) { /* 日志失败不影响响应 */ }
  return 200
}

/**
 * Cordis 插件入口。动态等待 webServer（不声明静态 inject，服务晚到也能接上）；
 * 路由在 ctx.effect 里注册，插件卸载 / 停用即回收。启动失败绝不阻断宿主。
 */
export function apply(ctx) {
  const register = (webCtx) => {
    try {
      const webServer = webCtx?.webServer ?? (typeof webCtx?.get === 'function' ? webCtx.get('webServer') : undefined)
      if (webServer === undefined || webServer === null || typeof webServer.register !== 'function') return
      // R55-1：先注册只读 locale 目录路由，再注册 lite 页路由（既有门禁按「最后注册」校验 lite 路由）。
      const registerLocaleRoute = () => webServer.register({
        kind: 'exact',
        path: LOCALE_ROUTE,
        auth: 'required',
        handler: (req, res, peer) => {
          try {
            handleLocaleRequest(req, res, peer, ctx)
          } catch (_) {
            logLite(ctx, 'warn', 'DSHM-SETTINGS-LITE-LOCALE-FALLBACK reason=exception')
            try { sendText(res, 404, 'not found') } catch (__) { /* ignore */ }
          }
        },
      })
      const registerRoute = () => webServer.register({
        kind: 'exact',
        path: LITE_ROUTE,
        auth: 'required',
        handler: (req, res, peer) => {
          try {
            handleLiteRequest(req, res, peer, ctx, {
              webServer,
              profile: liteProfileFromRequestUrl(req?.url),
            })
          } catch (_) {
            logLite(ctx, 'warn', 'DSHM-SETTINGS-LITE-FALLBACK reason=exception')
            try { sendText(res, 404, 'not found') } catch (__) { /* ignore */ }
          }
        },
      })
      const registerRoutes = () => {
        const disposers = []
        try {
          disposers.push(registerLocaleRoute())
          logLite(ctx, 'info', `DSHM-SETTINGS-LITE-LOCALE-ROUTE registered path=${LOCALE_ROUTE}`)
        } catch (_) { /* locale 路由失败不阻断 lite 页 */ }
        disposers.push(registerRoute())
        logLite(ctx, 'info', `DSHM-SETTINGS-LITE-ROUTE registered path=${LITE_ROUTE}`)
        return () => {
          for (const dispose of disposers) {
            try { if (typeof dispose === 'function') dispose() } catch (_) { /* ignore */ }
          }
        }
      }
      if (typeof webCtx.effect === 'function') webCtx.effect(registerRoutes, 'dshm-settings-lite: routes')
      else registerRoutes()
    } catch (error) {
      try { console.warn('[dshm-settings-lite] route registration skipped:', error?.message ?? String(error)) } catch (_) { /* ignore */ }
    }
  }
  try {
    if (typeof ctx?.inject === 'function') ctx.inject(['webServer'], register)
    else register(ctx)
  } catch (error) {
    try { console.warn('[dshm-settings-lite] apply skipped:', error?.message ?? String(error)) } catch (_) { /* ignore */ }
  }
}