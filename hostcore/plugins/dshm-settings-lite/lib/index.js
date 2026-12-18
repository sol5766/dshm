/**
 * DSHM 轻量设置专用入口（R51-4）宿主半边。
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
 *        · DSHM 设置相关 client（native-plugin-surface / cloud-sync / 本插件宿主工厂）。
 *      每条 entry 原样保留 id/url/rev/inject/external/immediately/isolation/config；
 *      每条 entry 自成 batch、复用原始单 entry url（预加载与运行时命中同一 URL）；
 *      bootstrap 相位只放 client-modules（与上游 compose() 的 PARSER_PRELOAD_IDS 一致）；
 *      script 隔离行不进 batch（上游协议：从自身 url 载入）。
 *   3. 用随包 `@deepseek-ai/dsh-web-frontend/dist/index.html` 原模板 + `<base href="/">` +
 *      上游同款注册队列/预加载/引导脚本/`__DSH_BOOT__` 输出最小 HTML；
 *   4. 在 `dsh-host-webserver` 注册 `kind:'exact'` 路由 `/__dshm/settings-lite`，
 *      `auth:'required'`（同源会话 cookie；401 由 webserver 统一给出），handler 内再校验
 *      peer 与 `sec-fetch-site`，任何缺失 / 冲突 / 异常一律只回通用 404 文本（不泄露图、
 *      路径、principal 或异常细节）。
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
 * 这些行的 inject 边是 Cordis 包依赖声明（例如 surface 声明 ui-sidebar-right），
 * 设置正文用不到；运行期模块系统对「图里不存在的 inject 目标」直接跳过
 * （`client/system.ts:433-434`），因此这里只沿 external 展开，不拉进无关大模块。
 */
export const DSHM_SETTINGS_CLIENT_IDS = Object.freeze([
  LITE_HOST_CLIENT_ID,
  '@deepseek-ai/dshm-native-plugin-surface',
  '@deepseek-ai/dshm-cloud-sync',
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
 * 从真实模块图裁剪设置专用子图。
 * @param {unknown} graph `clientModules.graphFor(principal)` 返回的完整图。
 * @returns {{ok: true, graph: object, stats: object} | {ok: false, reason: string}}
 */
export function buildLiteGraph(graph) {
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

  for (const id of CONFLICT_CLIENT_IDS) {
    if (selected.has(id)) return { ok: false, reason: 'settings-provider-conflict' }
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
  return {
    ok: true,
    graph: liteGraph,
    stats: {
      entryCount: entries.length,
      batchCount: batches.length,
      bootstrapCount: batches.filter((batch) => batch.phase === 'bootstrap').length,
      scriptIsolatedCount,
      thirdPartyCount: thirdPartyIds.length,
      thirdPartyIds,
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
 * @returns {string}
 */
export function renderLitePage(template, liteGraph) {
  if (typeof template !== 'string' || template.length === 0) throw new Error('template-missing')
  if (liteGraph === null || typeof liteGraph !== 'object' || !Array.isArray(liteGraph.entries)) {
    throw new Error('lite-graph-invalid')
  }
  const application = liteGraph.batches.filter((batch) => batch.phase === 'application')
  const bootstrap = liteGraph.batches.filter((batch) => batch.phase === 'bootstrap')
  let head = '<base href="/">'
  head += '<script>globalThis["__DSHM_SETTINGS_LITE__"] = true</script>'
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
  const bodyOpen = /<body(?:\s[^>]*)?>/i.exec(out)
  if (bodyOpen === null) {
    const htmlEnd = out.toLowerCase().lastIndexOf('</html>')
    out = htmlEnd >= 0 ? `${out.slice(0, htmlEnd)}${LITE_READY_MARKUP}${out.slice(htmlEnd)}` : `${out}${LITE_READY_MARKUP}`
  } else {
    const at = bodyOpen.index + bodyOpen[0].length
    out = `${out.slice(0, at)}${LITE_READY_MARKUP}${out.slice(at)}`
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

function readClientModules(ctx) {
  try {
    if (ctx === null || ctx === undefined || typeof ctx.get !== 'function') return undefined
    const service = ctx.get('clientModules')
    return service !== null && typeof service === 'object' ? service : undefined
  } catch (_) {
    return undefined
  }
}

/**
 * 处理 `/__dshm/settings-lite` 请求（导出以便门禁自测）。
 * @param {object} req Node IncomingMessage 形对象（method/url/headers）。
 * @param {object} res Node ServerResponse 形对象（writeHead/end）。
 * @param {object|undefined} peer webserver 认证后的 peer（undefined = 未认证）。
 * @param {object} ctx Cordis 上下文（只读 clientModules）。
 * @param {{template?: string, build?: typeof buildLiteGraph}} [options] 仅测试注入。
 */
export function handleLiteRequest(req, res, peer, ctx, options = {}) {
  const method = typeof req?.method === 'string' ? req.method.toUpperCase() : 'GET'
  if (method !== 'GET' && method !== 'HEAD') {
    sendText(res, 405, 'method not allowed', { Allow: 'GET, HEAD' })
    return 405
  }
  // 同源会话 cookie 由 webserver auth=required 校验；这里再挡跨站 fetch 与未认证 peer。
  const headers = req?.headers ?? {}
  const fetchSite = typeof headers['sec-fetch-site'] === 'string' ? headers['sec-fetch-site'].toLowerCase() : ''
  if (fetchSite === 'cross-site') {
    sendText(res, 404, 'not found')
    return 404
  }
  if (peer === null || peer === undefined || typeof peer !== 'object') {
    sendText(res, 401, 'unauthorized')
    return 401
  }
  const clientModules = readClientModules(ctx)
  if (clientModules === undefined) {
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
  const result = build(graph)
  if (result === null || typeof result !== 'object' || result.ok !== true) {
    sendText(res, 404, 'not found')
    return 404
  }
  const template = typeof options.template === 'string' ? options.template : loadFrontendTemplate()
  if (typeof template !== 'string' || template.length === 0) {
    sendText(res, 404, 'not found')
    return 404
  }
  let html
  try {
    html = renderLitePage(template, result.graph)
  } catch (_) {
    sendText(res, 404, 'not found')
    return 404
  }
  try {
    sendHtml(req, res, html)
  } catch (_) {
    return 500
  }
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
      const registerRoute = () => webServer.register({
        kind: 'exact',
        path: LITE_ROUTE,
        auth: 'required',
        handler: (req, res, peer) => {
          try {
            handleLiteRequest(req, res, peer, ctx)
          } catch (_) {
            try { sendText(res, 404, 'not found') } catch (__) { /* ignore */ }
          }
        },
      })
      if (typeof webCtx.effect === 'function') webCtx.effect(registerRoute, 'dshm-settings-lite: route')
      else registerRoute()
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